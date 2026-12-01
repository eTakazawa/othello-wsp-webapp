const PASS = 36;
const BLACK = 1;
let engine;
let game;

function actions(mask) {
  const moves = [];
  for (let action = 0; action <= PASS; action++) {
    if (mask & (1n << BigInt(action))) moves.push(action);
  }
  return moves;
}

function apply(action) {
  if (!engine.move(game.black, game.white, game.turn, action)) {
    throw new Error("合法手を適用できませんでした。");
  }
  game.black = engine.black_after();
  game.white = engine.white_after();
  game.history.push({ side: game.turn, action });
  if (action !== PASS) game.lastMove = action;
  game.turn = -game.turn;
}

function publish(phase, legal, pass, thinkingMs = null) {
  const cells = Array.from({ length: PASS }, (_, action) => {
    const bit = 1n << BigInt(action);
    return game.black & bit ? 1 : game.white & bit ? -1 : 0;
  });
  self.postMessage({
    type: "state", phase, cells, legal, pass, thinkingMs,
    turn: game.turn, human: game.human, history: game.history, lastMove: game.lastMove,
  });
}

function advance() {
  let pass = null;
  let thinkingMs = null;
  for (;;) {
    const legal = actions(engine.legal(game.black, game.white, game.turn));
    if (!legal.length) {
      game.phase = "finished";
      publish(game.phase, [], pass, thinkingMs);
      return;
    }
    if (legal[0] === PASS) {
      pass = game.turn;
      apply(PASS);
      continue;
    }
    if (game.turn === game.human) {
      game.phase = "human";
      publish(game.phase, legal, pass, thinkingMs);
      return;
    }
    game.phase = "thinking";
    publish(game.phase, [], pass);
    pass = null;
    const started = performance.now();
    const best = actions(engine.best_moves(game.black, game.white, game.turn));
    if (!best.length) throw new Error("AIの着手を取得できませんでした。");
    apply(best[Math.floor(Math.random() * best.length)]);
    thinkingMs = performance.now() - started;
  }
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === "start") {
      engine = (await WebAssembly.instantiate(data.module)).exports;
      game = {
        black: (1n << 15n) | (1n << 20n),
        white: (1n << 14n) | (1n << 21n),
        turn: BLACK, human: data.human, history: [], lastMove: null, phase: "start",
      };
      advance();
    } else if (data.type === "move" && game?.phase === "human") {
      if (!Number.isInteger(data.action) || data.action < 0 || data.action >= PASS) return;
      const legal = engine.legal(game.black, game.white, game.turn);
      if (!(legal & (1n << BigInt(data.action)))) return;
      apply(data.action);
      advance();
    }
  } catch (error) {
    self.postMessage({ type: "error", message: error.message });
  }
};
