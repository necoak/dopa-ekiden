'use strict';
// 状態と操作（docs/api.md 3節〜7節）。Dopa.engine。
// 純粋な関数：DOM、localStorage、Date.now()、Math.random() に触らない。
// apply は渡された state を書き換えず、新しい state とイベントを返す。
//
// テンプレートの見本のゲーム：config.game.turns 回スピンして、最後の総合が config.game.goalTotal 以上ならクリア。
// 新しいゲームでは、この形（create / apply / view / actions と phase・events）を残して中身を書き直す。

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const engine = {};

  function modeOf(key) {
    return Dopa.util.find(Dopa.config.modes, key) || Dopa.config.modes[0];
  }

  function cleanName(name) {
    const cfg = Dopa.config.player;
    const text = typeof name === 'string' ? name.trim() : '';
    if (!text) return cfg.defaultName;
    return Array.from(text).slice(0, cfg.nameMaxLength).join('');
  }

  function totalOf(abilities) {
    return Dopa.util.show(Dopa.util.total(abilities));
  }

  // options: { seed, mode, name }
  engine.create = function (options) {
    const opts = options || {};
    const config = Dopa.config;
    const seed = Dopa.rng.toSeed(opts.seed === undefined ? 1 : opts.seed);
    const rng = Dopa.rng.create(seed);
    const abilities = {};
    for (const key of config.abilityKeys) abilities[key] = rng.between(config.player.startAbility[0], config.player.startAbility[1]);
    return {
      v: 1,
      seed,
      rng: rng.save(),
      mode: modeOf(opts.mode).key,
      name: cleanName(opts.name),
      phase: 'play',
      turn: 0,
      abilities,
      start: Object.assign({}, abilities),
      cleared: null,
      finished: false,
    };
  };

  engine.actions = function (state) {
    if (state.phase === 'play') return [{ type: 'spin' }];
    if (state.phase === 'result' && !state.finished) return [{ type: 'finish' }];
    return [];
  };

  function reject(state, reason) {
    return { state, events: [{ type: 'rejected', reason }] };
  }

  engine.apply = function (input, action) {
    const config = Dopa.config;
    const type = action && action.type;
    const allowed = engine.actions(input).some((a) => a.type === type);
    if (!allowed) return reject(input, 'いまは出せない操作: ' + type);

    const state = Dopa.util.clone(input);
    const events = [];

    if (type === 'spin') {
      const rng = Dopa.rng.create(state.rng);
      const mode = modeOf(state.mode);
      state.turn += 1;
      for (const key of config.abilityKeys) {
        const tier = Dopa.slot.drawTier(rng, { mode });
        const growth = Dopa.slot.drawGrowth(rng, tier);
        const before = state.abilities[key];
        const after = Dopa.util.clamp(before + growth, 0, config.player.abilityCap);
        state.abilities[key] = after;
        const rankUp = Dopa.util.rankOf(after) !== Dopa.util.rankOf(before);
        events.push({ type: 'reelStopped', ability: key, tier: tier.key, growth: after - before, before, after, rankUp });
      }
      state.rng = rng.save();
      if (state.turn >= config.game.turns) {
        const total = totalOf(state.abilities);
        state.cleared = total >= config.game.goalTotal;
        state.phase = 'result';
        events.push({ type: 'gameOver', cleared: state.cleared, total });
      }
      return { state, events };
    }

    if (type === 'finish') {
      state.finished = true;
      events.push({ type: 'finished' });
      return { state, events };
    }
    return reject(input, '知らない操作: ' + type);
  };

  engine.view = function (state) {
    const config = Dopa.config;
    const total = totalOf(state.abilities);
    const mode = modeOf(state.mode);
    return {
      phase: state.phase,
      version: config.version,
      mode: mode.key,
      modeLabel: mode.label,
      name: state.name,
      turn: state.turn,
      turns: config.game.turns,
      turnsLeft: config.game.turns - state.turn,
      abilities: config.abilities.map((a) => ({
        key: a.key,
        label: a.label,
        value: Dopa.util.show(state.abilities[a.key]),
        rank: Dopa.util.rankOf(state.abilities[a.key]),
        delta: Dopa.util.show(state.abilities[a.key]) - Dopa.util.show(state.start[a.key]),
      })),
      total,
      totalRank: Dopa.util.rankOf(total),
      goalTotal: config.game.goalTotal,
      result: state.phase === 'result' ? { cleared: state.cleared, total, totalRank: Dopa.util.rankOf(total) } : null,
    };
  };

  Dopa.engine = engine;
})(typeof globalThis !== 'undefined' ? globalThis : this);
