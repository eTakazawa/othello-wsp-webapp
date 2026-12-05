const board = document.querySelector("#board");
const restart = document.querySelector("#restart");
const status = document.querySelector("#status");
const statusTitle = document.querySelector("#status-title");
const statusDetail = document.querySelector("#status-detail");
const historyList = document.querySelector("#history-list");
const historyEmpty = document.querySelector("#history-empty");
const blackScore = document.querySelector("#black-score");
const whiteScore = document.querySelector("#white-score");
const blackCount = document.querySelector("#black-count");
const whiteCount = document.querySelector("#white-count");
const blackOwner = document.querySelector("#black-owner");
const whiteOwner = document.querySelector("#white-owner");
const colorChoices = document.querySelectorAll('input[name="color"]');

const PASS = 36;
let worker;
let resourcesPromise;
let revision = 0;
let state;
let focusIndex = 0;

function colorName(side) {
  return side === 1 ? "黒" : "白";
}

function position(action) {
  return action === PASS ? "パス" : `${"ABCDEF"[action % 6]}${Math.floor(action / 6) + 1}`;
}

function setStatus(title, detail, phase = "") {
  status.classList.toggle("thinking", phase === "thinking");
  status.classList.toggle("error", phase === "error");
  statusTitle.textContent = title;
  statusDetail.textContent = detail;
}

function disc(side) {
  const span = document.createElement("span");
  span.className = `disc ${side === 1 ? "black" : "white"}`;
  span.setAttribute("aria-hidden", "true");
  return span;
}

const cells = Array.from({ length: PASS }, (_, action) => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "cell";
  button.classList.toggle("shade", (Math.floor(action / 6) + action % 6) % 2 !== 0);
  button.tabIndex = action === focusIndex ? 0 : -1;
  button.setAttribute("aria-disabled", "true");
  button.setAttribute("aria-label", position(action));
  button.addEventListener("focus", () => {
    cells[focusIndex].tabIndex = -1;
    focusIndex = action;
    button.tabIndex = 0;
  });
  button.addEventListener("click", () => {
    if (state?.phase !== "human" || !state.legal.includes(action)) return;
    state = { ...state, phase: "thinking", legal: [], pass: null, thinkingMs: null };
    render(state);
    worker.postMessage({ type: "move", action });
  });
  board.append(button);
  return button;
});

board.addEventListener("keydown", (event) => {
  let row = Math.floor(focusIndex / 6);
  let column = focusIndex % 6;
  switch (event.key) {
    case "ArrowLeft": column = Math.max(0, column - 1); break;
    case "ArrowRight": column = Math.min(5, column + 1); break;
    case "ArrowUp": row = Math.max(0, row - 1); break;
    case "ArrowDown": row = Math.min(5, row + 1); break;
    case "Home": column = 0; break;
    case "End": column = 5; break;
    default: return;
  }
  event.preventDefault();
  cells[row * 6 + column].focus();
});

function render(next) {
  const legal = new Set(next.legal);
  let black = 0;
  let white = 0;
  for (let action = 0; action < PASS; action++) {
    const side = next.cells[action];
    const button = cells[action];
    if (side === 1) black++;
    if (side === -1) white++;
    button.classList.toggle("legal", legal.has(action));
    button.classList.toggle("last", side !== 0 && next.lastMove === action);
    button.setAttribute("aria-disabled", String(!legal.has(action)));
    const content = side ? colorName(side) : legal.has(action) ? "着手できます" : "空き";
    button.setAttribute("aria-label", `${position(action)}・${content}`);
    if (button.dataset.side !== String(side)) {
      button.replaceChildren(...(side ? [disc(side)] : []));
      button.dataset.side = String(side);
    }
  }
  blackCount.textContent = black;
  whiteCount.textContent = white;
  blackOwner.textContent = next.human === 1 ? "あなた" : "Astra";
  whiteOwner.textContent = next.human === -1 ? "あなた" : "Astra";
  blackScore.classList.toggle("active", next.turn === 1 && next.phase !== "finished");
  whiteScore.classList.toggle("active", next.turn === -1 && next.phase !== "finished");

  if (historyList.children.length !== next.history.length) {
    historyList.replaceChildren(...next.history.map(({ side, action }, index) => {
      const item = document.createElement("li");
      const number = document.createElement("span");
      const move = document.createElement("strong");
      number.textContent = String(index + 1);
      move.textContent = `${colorName(side)}・${position(action)}`;
      item.append(number, disc(side), move);
      return item;
    }));
    historyList.scrollTop = historyList.scrollHeight;
  }
  historyEmpty.hidden = next.history.length > 0;
  const pass = next.pass === null ? "" : `${colorName(next.pass)}はパスしました。`;
  if (next.phase === "finished") {
    const margin = (black - white) * next.human;
    setStatus(margin > 0 ? "あなたの勝ち" : margin < 0 ? "Astraの勝ち" : "引き分け",
      `対局終了 · 黒 ${black} 対 白 ${white}`);
  } else if (next.phase === "thinking") {
    setStatus("Astraが思考中", pass || "6手先まで読んでいます。", "thinking");
  } else {
    const seconds = next.thinkingMs === null ? "" : ` · AIの着手 ${(next.thinkingMs / 1000).toFixed(2)}秒`;
    setStatus("あなたの番", `${pass}印のあるマスに置けます${seconds}。`);
  }
}

async function asset(name) {
  const url = new URL(name, import.meta.url);
  if (name === "./engine.wasm") url.search = new URL(import.meta.url).search;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`AIの読み込みに失敗しました（HTTP ${response.status}）。`);
  return response;
}

function loadResources() {
  if (!resourcesPromise) {
    resourcesPromise = Promise.all([
      asset("./engine.wasm").then((response) => response.arrayBuffer()).then(WebAssembly.compile),
      asset("./worker.js").then((response) => response.text()),
    ]).then(([module, source]) => {
      const workerUrl = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
      return { module, workerUrl };
    }).catch((error) => {
        resourcesPromise = null;
        throw error;
    });
  }
  return resourcesPromise;
}

async function start() {
  const attempt = ++revision;
  worker?.terminate();
  worker = undefined;
  state = undefined;
  cells.forEach((cell) => {
    cell.classList.remove("legal", "last");
    cell.setAttribute("aria-disabled", "true");
  });
  historyList.replaceChildren();
  historyEmpty.hidden = false;
  const human = Number(document.querySelector('input[name="color"]:checked').value);
  setStatus("準備中", "AIの重みを読み込んでいます。");
  try {
    const { module, workerUrl } = await loadResources();
    if (attempt !== revision) return;
    const current = new Worker(workerUrl);
    worker = current;
    current.onmessage = ({ data }) => {
      if (worker !== current) return;
      if (data.type === "error") {
        state = undefined;
        setStatus("対局を続けられません", data.message, "error");
      } else if (data.type === "state") {
        state = data;
        render(state);
      }
    };
    current.onerror = () => {
      if (worker === current) {
        state = undefined;
        setStatus("AIを起動できません", "ページを再読み込みしてください。", "error");
      }
    };
    current.postMessage({ type: "start", module, human });
  } catch (error) {
    if (attempt === revision) {
      setStatus("AIを起動できません", `${error.message} 「新しい対局」で再試行できます。`, "error");
    }
  }
}

restart.addEventListener("click", start);
colorChoices.forEach((choice) => choice.addEventListener("change", start));
start();
