'use strict';
// 多数回の自動プレイ（docs/api.md 9.5節、docs/backlog.md「自動プレイの決め方」）。Dopa.sim。
// tools/sim.mjs と、画面の見本づくりが使う。決め方の数は config.sim から読む。
//
// 見本（playOne・many・stats）は、テンプレートの見本のゲームだけが使う。T-106 で消す。

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const sim = {};

  // =========================================================================
  // 見本
  // =========================================================================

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

  // =========================================================================
  // 決め方。どれも view だけを読む（人が見られない値を使わない）
  // =========================================================================

  // AI の抽選の流れ。ゲームの流れとは別のもの。種も view から作る：部員の名前は契約ごとに違い、
  // 並べ方や声かけを変えても変わらないので、同じ seed なら AI が違っても同じ抽選になる
  function lottery(view, use, index) {
    return Dopa.rng.stream(view.members.map((m) => m.name).join(), 'ai', use, view.year, index);
  }

  const recruiters = {
    // ★の多い順。同じなら番号の小さいほう
    rumor(view) {
      const { pick, candidates } = view.recruit;
      const sorted = candidates.slice().sort((a, b) => b.stars - a.stars || a.index - b.index);
      return sorted.slice(0, pick).map((c) => c.index);
    },
    random(view) {
      const { pick, candidates } = view.recruit;
      return lottery(view, 'recruit', 0).shuffle(candidates.map((c) => c.index)).slice(0, pick);
    },
  };

  const policies = {
    random: (view) => lottery(view, 'policy', view.train.index).pick(view.train.policies).key,
  };

  // sec の合計がいちばん小さい並び（組み合わせの最適化）。fits は view.entry.fits、size は区間の数。
  // 部員を1人ずつ見て、「埋まった区間の組」ごとに、いちばん小さい合計を覚えていく
  function bestLineup(fits, size) {
    const ids = Object.keys(fits).sort();
    const full = (1 << size) - 1; // 区間の組は、ビットで表す
    let best = new Array(full + 1).fill(Infinity);
    best[0] = 0;
    const chosen = []; // chosen[部員の番号][組] ＝ その組の最後に、この部員を置いた区間（置かないなら -1）
    ids.forEach((id, n) => {
      const next = best.slice();
      const put = new Array(full + 1).fill(-1);
      for (let filled = 0; filled < full; filled += 1) {
        if (best[filled] === Infinity) continue;
        for (let s = 0; s < size; s += 1) {
          if (filled & (1 << s)) continue;
          const to = filled | (1 << s);
          const sec = best[filled] + fits[id][s].sec;
          if (sec < next[to]) {
            next[to] = sec;
            put[to] = s;
          }
        }
      }
      best = next;
      chosen[n] = put;
    });
    const lineup = new Array(size);
    let filled = full;
    for (let n = ids.length - 1; n >= 0; n -= 1) {
      const s = chosen[n][filled];
      if (s < 0) continue;
      lineup[s] = ids[n];
      filled ^= 1 << s;
    }
    return lineup;
  }

  const lineups = {
    fit: (view) => bestLineup(view.entry.fits, view.entry.sections.length),
    // 総合の高い順に、1区から。同じなら一覧の順（学年の高い順）
    total(view) {
      const sorted = view.members.filter((m) => m.canRun).sort((a, b) => b.total - a.total);
      return sorted.slice(0, view.entry.sections.length).map((m) => m.id);
    },
    random(view) {
      const ids = view.members.filter((m) => m.canRun).map((m) => m.id);
      return lottery(view, 'lineup', 0).shuffle(ids).slice(0, view.entry.sections.length);
    },
    auto: (view) => view.entry.auto,
  };

  const callers = {
    none: () => null,
    push(view) {
      const { next, callsLeft } = view.race;
      return callsLeft > 0 && next >= Dopa.config.sim.push.fromSection ? 'push' : null;
    },
    // 使い分け：首位の終盤なら守る。2位以下なら、残りの回数で、いちばん本番力の高い走者たちに「行け！」
    smart(view) {
      const { calm, push } = Dopa.config.sim.smart;
      const { next, callsLeft, rank, lineup } = view.race;
      if (callsLeft === 0 || rank === null) return null;
      if (rank === 1) return next >= calm.fromSection ? 'calm' : null;
      if (next < push.fromSection) return null;
      const nerves = lineup
        .filter((l) => l.section >= next)
        .map((l) => view.members.find((m) => m.id === l.memberId).abilities.find((a) => a.key === 'nerve').value);
      const higher = nerves.filter((nerve) => nerve > nerves[0]).length;
      return nerves[0] >= push.minNerve && higher < callsLeft ? 'push' : null;
    },
  };

  // 次の操作を1つ。終わっていれば null。
  // ai：{ recruit: 'rumor' | 'random', policy: 'random', lineup: 'fit' | 'total' | 'random' | 'auto', call: 'none' | 'smart' | 'push' }
  sim.choose = function (state, ai) {
    const view = Dopa.season.view(state);
    switch (view.phase) {
      case 'recruit':
        return { type: 'recruit', picks: recruiters[ai.recruit](view) };
      case 'train':
        return view.train.done ? { type: 'next' } : { type: 'train', policy: policies[ai.policy](view) };
      case 'qualifier':
        return { type: view.qualifier.done ? 'next' : 'qualify' };
      case 'entry':
        return { type: 'enter', lineup: lineups[ai.lineup](view) };
      case 'race':
        return view.race.done ? { type: 'next' } : { type: 'run', call: callers[ai.call](view) };
      case 'result':
        return { type: 'next' };
      default:
        return null;
    }
  };

  // =========================================================================
  // 1つの契約、n 個の契約、まとめ
  // =========================================================================

  const SPINS = ['train', 'qualify', 'run']; // 1スピンに数える操作（docs/api.md 5節）

  // options：{ seed, mode, prestige, ai }。
  // years の passed は、予選会が免除の年は null。ended は、契約の終わりに着いたか
  sim.career = function (options) {
    const { seed, mode, prestige, ai } = options;
    let state = Dopa.season.create({ seed, mode, carry: { prestige } });
    const spins = {}; // 年 → スピンの数
    // 上限は無限ループの歯止め（ゲームの数値ではない）
    for (let guard = 0; guard < 10000; guard += 1) {
      const action = sim.choose(state, ai);
      if (!action) break;
      const { year } = state;
      const out = Dopa.season.apply(state, action);
      if (out.state === state) break; // 断られた
      if (SPINS.includes(action.type)) spins[year] = (spins[year] || 0) + 1;
      state = out.state;
    }
    const { phase, history, contract } = Dopa.season.view(state);
    const ranks = history.filter((y) => y.ran).map((y) => y.rank);
    return {
      seed,
      mode: state.mode,
      ending: contract ? contract.ending : null,
      wins: history.filter((y) => y.won).length,
      seeds: history.filter((y) => y.seeded).length,
      bestRank: ranks.length ? Math.min(...ranks) : null,
      years: history.map((y) => ({
        year: y.year,
        exempt: y.exempt,
        passed: y.qualifier ? y.qualifier.passed : null,
        ran: y.ran,
        rank: y.rank,
        spins: spins[y.year] || 0,
      })),
      spins: Object.values(spins).reduce((a, b) => a + b, 0),
      ended: phase === 'contract',
    };
  };

  // options：{ n, mode, prestige, ai, seedFrom }。seed は seedFrom（省いたら 1）から順に
  sim.careers = function (options) {
    const { n, mode, prestige, ai, seedFrom = 1 } = options;
    return Array.from({ length: n }, (_, i) => sim.career({ seed: seedFrom + i, mode, prestige, ai }));
  };

  // その年のスピンの数の決まり：練習 ＋ 予選会（免除でない年）＋ 区間（走った年）
  function spinsOfYear(row) {
    return Dopa.config.train.count + (row.exempt ? 0 : 1) + (row.ran ? Dopa.config.race.sections.length : 0);
  }

  // 率は 0〜1。平均順位は正月を走った年だけで数える（1つもなければ null）
  sim.summary = function (rows) {
    const rate = (test) => (rows.length ? rows.filter(test).length / rows.length : 0);
    const years = rows.flatMap((r) => r.years);
    const meanRank = (list) => (list.length ? Dopa.util.average(list.map((y) => y.rank)) : null);
    const ran = years.filter((y) => y.ran);
    return {
      n: rows.length,
      winRate: rate((r) => r.wins > 0),
      noSeedRate: rate((r) => r.seeds === 0),
      dismissedRate: rate((r) => r.ending === 'dismissed'),
      firstQualifierFailRate: rate((r) => r.years.length > 0 && r.years[0].passed === false),
      meanRank: meanRank(ran),
      meanRankByYear: Array.from({ length: Dopa.config.contract.years }, (_, i) => meanRank(ran.filter((y) => y.year === i + 1))),
      unfinished: rows.filter((r) => !r.ended).length,
      spinsOk: years.every((y) => y.spins === spinsOfYear(y)),
    };
  };

  Dopa.sim = sim;
})(typeof globalThis !== 'undefined' ? globalThis : this);
