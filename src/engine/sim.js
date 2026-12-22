'use strict';
// 多数回の自動プレイ。Dopa.sim。
// `?sim`（ブラウザ）と `tools/sim.mjs`（Node）が同じこのコードを使う（docs/dev-plan.md 8節）。

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const sim = {};

  // 1人分。options: { seed, mode }
  sim.playOne = function (options) {
    let state = Dopa.engine.create({ seed: options.seed, mode: options.mode, name: 'sim' });
    let spins = 0;
    // 上限は無限ループの歯止め（ゲームの数値ではない）
    for (let guard = 0; guard < 10000 && state.phase === 'play'; guard += 1) {
      state = Dopa.engine.apply(state, { type: 'spin' }).state;
      spins += 1;
    }
    const view = Dopa.engine.view(state);
    return { seed: options.seed, mode: options.mode, cleared: !!state.cleared, total: view.total, spins, ended: state.phase === 'result' };
  };

  // n 人分。options: { n, mode, seedFrom }
  sim.many = function (options) {
    const rows = [];
    const from = options.seedFrom || 1;
    for (let i = 0; i < options.n; i += 1) rows.push(sim.playOne({ seed: from + i, mode: options.mode }));
    return rows;
  };

  sim.stats = function (rows) {
    const n = rows.length;
    let cleared = 0;
    let total = 0;
    let spinsMin = Infinity;
    let spinsMax = 0;
    let unfinished = 0;
    for (const r of rows) {
      if (r.cleared) cleared += 1;
      total += r.total;
      spinsMin = Math.min(spinsMin, r.spins);
      spinsMax = Math.max(spinsMax, r.spins);
      if (!r.ended) unfinished += 1;
    }
    return { n, clearRate: n ? cleared / n : 0, totalMean: n ? total / n : 0, spinsMin: n ? spinsMin : 0, spinsMax, unfinished };
  };

  Dopa.sim = sim;
})(typeof globalThis !== 'undefined' ? globalThis : this);
