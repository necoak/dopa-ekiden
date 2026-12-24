'use strict';
// 多数回の自動プレイ（docs/api.md 9.5節、docs/backlog.md「自動プレイの決め方」）。Dopa.sim。
// tools/sim.mjs と、画面の見本づくりが使う。決め方の数は config.sim から読む。

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const sim = {};

  // =========================================================================
  // 決め方。どれも view だけを読む（人が見られない値を使わない）。
  // draw(use, index)：抽選で決めるもの（random）だけが呼ぶ、AI の抽選の流れ
  // =========================================================================

  // AI の抽選の流れ。種は state.seed で、ゲームの流れとは名前（'ai'）が違う。用途・年・番号だけで決まるので、
  // 同じ seed なら、部員の名前・並べ方・声かけ・勧誘の決め方が違っても、同じ抽選になる（docs/api.md 9.5節）
  function drawerOf(state, year) {
    return (use, index) => Dopa.rng.stream(state.seed, 'ai', use, year, index);
  }

  // sec の合計がいちばん小さい並び（組み合わせの最適化）。fits は view.entry.fits、size は区間の数
  function bestLineup(fits, size) {
    const ids = Object.keys(fits).sort();
    let best = Dopa.util.emptyBest(size);
    const chosen = ids.map((id) => {
      const added = Dopa.util.addPerson(best, fits[id].map((f) => f.sec));
      best = added.best;
      return added.put;
    });
    const lineup = new Array(size);
    let filled = best.length - 1;
    for (let n = ids.length - 1; n >= 0; n -= 1) {
      const s = chosen[n][filled];
      if (s < 0) continue;
      lineup[s] = ids[n];
      filled ^= 1 << s;
    }
    return lineup;
  }

  // =========================================================================
  // 勧誘
  // =========================================================================

  // 候補を、scores の1つ目の高い順（同じなら2つ目の高い順…）に並べる。最後まで同じなら番号の小さいほう
  function ranked(view, ...scores) {
    const compare = (a, b) => scores.reduce((diff, score) => diff || score(b) - score(a), 0) || a.index - b.index;
    return view.recruit.candidates.slice().sort(compare);
  }
  const topPicks = (view, ...scores) => ranked(view, ...scores).slice(0, view.recruit.pick).map((c) => c.index);

  // 素質の伸びの倍率。開いていなければ、見立ての確率からの期待値（候補の pace は古い項目の別名なので、読まない）
  function growthTimes(person) {
    const timesOf = (key) => Dopa.util.find(Dopa.config.member.paces, key).growthTimes;
    if (!person.read) return timesOf(person.pace.key);
    return person.read.odds.reduce((sum, o) => sum + o.percent * timesOf(o.key), 0) / 100;
  }

  // 契約の最後の正月までに、1つの能力（総合も同じ）がどれだけ伸びるかの見積もり。その年の春から数える
  function growthLeft(view, person) {
    const years = Dopa.config.contract.years - view.year + 1;
    return Dopa.config.sim.growthPerYear * years * growthTimes(person);
  }

  // 候補の見積もり：契約の最後の正月までの伸びを足した総合
  const estimate = (view) => (c) => c.total + growthLeft(view, c);

  // 契約の最後の正月の、区間ごとの、適性 × 係数の見積もり（小さいほど速いように、負で返す）
  function lastYearCosts(view, person, now) {
    const grown = growthLeft(view, person);
    const abilities = Dopa.member.perAbility((key) => Dopa.member.clampAbility(now[key] + grown));
    return Dopa.config.race.sections.map((s) => -s.secPerPoint * Dopa.member.fit({ abilities }, s));
  }

  const recruiters = {
    // 見えている総合の高い順
    total: (view) => topPicks(view, (c) => c.total),
    // 見積もりの高い順
    pace: (view) => topPicks(view, estimate(view)),
    // 向く区間も見る：契約の最後の正月に残っている部員と合わせて、区間の適性 × 係数の合計がいちばん大きくなる3人。
    // 残る部員ぶんの最適化は1回だけ済ませ、候補は1人ずつ足して、組どうしで途中の表を使い回す。
    // 部員が足りなければ、置ける区間だけの合計になる（適性はいつも正なので、置けるだけ置くのがいちばん大きい）
    type(view) {
      const { pick, candidates } = view.recruit;
      const { contract, member, race } = Dopa.config;
      const stays = view.members.filter((m) => m.grade + contract.years - view.year <= member.grades);
      const valueOf = (m) => Object.fromEntries(m.abilities.map((a) => [a.key, a.value]));
      const settled = stays.reduce((best, m) => Dopa.util.addPerson(best, lastYearCosts(view, m, valueOf(m))).best, Dopa.util.emptyBest(race.sections.length));
      const costs = candidates.map((c) => lastYearCosts(view, c, Dopa.member.typical(Dopa.member.typeOfSections(c.sections), c.total)));
      let top = { sum: Infinity, picks: null };
      const choose = (best, from, picks) => {
        if (picks.length === pick) {
          const sum = Math.min(...best);
          if (sum < top.sum) top = { sum, picks: picks.map((i) => candidates[i].index) };
          return;
        }
        for (let i = from; i < candidates.length; i += 1) choose(Dopa.util.addPerson(best, costs[i]).best, i + 1, [...picks, i]);
      };
      choose(settled, 0, []);
      return top.picks;
    },
    // 補強の印に従う：弱点の順に、その印の付いた候補から1人ずつ（もう取った人が持っていれば、次の弱点へ）。残りは見積もりの高い順
    mark(view) {
      const { pick, weak } = view.recruit;
      const order = ranked(view, estimate(view));
      const chosen = [];
      for (const { no } of weak) {
        const has = (c) => c.marks.some((m) => m.no === no);
        const found = chosen.length < pick && !chosen.some(has) && order.find(has);
        if (found) chosen.push(found);
      }
      return [...chosen, ...order.filter((c) => !chosen.includes(c))].slice(0, pick).map((c) => c.index);
    },
    // 賭けの大きい順・小さい順。同じ大きさなら、見積もりの高いほう
    gamble: (view) => topPicks(view, (c) => c.read.stake.level, estimate(view)),
    safe: (view) => topPicks(view, (c) => -c.read.stake.level, estimate(view)),
    random(view, draw) {
      const { pick, candidates } = view.recruit;
      return draw('recruit', 0).shuffle(candidates.map((c) => c.index)).slice(0, pick);
    },
  };

  recruiters.rumor = recruiters.total; // 古い名前。画面の見本が使わなくなったら消す（T-621）

  // 方針の抽選。ほかに方針の key も受け取り、いつもその方針を選ぶ
  const policies = {
    random: (view, draw) => draw('policy', view.train.index).pick(view.train.policies).key,
  };
  const policyOf = (kind, view, draw) => (policies[kind] ? policies[kind](view, draw) : Dopa.util.find(view.train.policies, kind).key);

  const lineups = {
    fit: (view) => bestLineup(view.entry.fits, view.entry.sections.length),
    // 総合の高い順に、1区から。同じなら一覧の順（学年の高い順）
    total(view) {
      const sorted = view.members.filter((m) => m.canRun).sort((a, b) => b.total - a.total);
      return sorted.slice(0, view.entry.sections.length).map((m) => m.id);
    },
    random(view, draw) {
      const ids = view.members.filter((m) => m.canRun).map((m) => m.id);
      return draw('lineup', 0).shuffle(ids).slice(0, view.entry.sections.length);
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
  // ai：{ recruit: 'total' | 'pace' | 'type' | 'mark' | 'gamble' | 'safe' | 'random', policy: 'random' | 方針の key,
  //       lineup: 'fit' | 'total' | 'random' | 'auto', call: 'none' | 'smart' | 'push' }
  sim.choose = function (state, ai) {
    const view = Dopa.season.view(state);
    const draw = drawerOf(state, view.year);
    switch (view.phase) {
      case 'recruit':
        return { type: 'recruit', picks: recruiters[ai.recruit](view, draw) };
      case 'train':
        return view.train.done ? { type: 'next' } : { type: 'train', policy: policyOf(ai.policy, view, draw) };
      case 'qualifier':
        return { type: view.qualifier.done ? 'next' : 'qualify' };
      case 'entry':
        return { type: 'enter', lineup: lineups[ai.lineup](view, draw) };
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
  // years の passed は、予選会が免除の年は null。ended は、契約の終わりに着いたか。
  // picked は、その春に選んだ3人（pace は本当の素質。測るために state から取る。choose には渡さない）。
  // weak はその春の弱点の区間の番号、marked は印の付いた候補の数。fitSec は、enter で渡した並びの entry.fits の sec の合計（走らなかった年は null）
  sim.career = function (options) {
    const { seed, mode, prestige, ai } = options;
    let state = Dopa.season.create({ seed, mode, carry: { prestige } });
    const spins = {}; // 年 → スピンの数
    const springs = {}; // 年 → { picked, weak, marked }
    const fitSec = {}; // 年 → 並びの秒の合計
    // 上限は無限ループの歯止め（ゲームの数値ではない）
    for (let guard = 0; guard < 10000; guard += 1) {
      const action = sim.choose(state, ai);
      if (!action) break;
      const { year } = state;
      const out = Dopa.season.apply(state, action);
      if (out.state === state) break; // 断られた
      if (action.type === 'recruit') {
        const { weak, candidates } = Dopa.season.view(state).recruit;
        const isMarked = (index) => candidates.find((c) => c.index === index).marks.length > 0;
        springs[year] = {
          picked: action.picks.map((index) => {
            const { type, read, pace } = state.candidates.find((c) => c.index === index);
            return { type, read, pace, marked: isMarked(index) };
          }),
          weak: weak.map((s) => s.no),
          marked: candidates.filter((c) => isMarked(c.index)).length,
        };
      }
      if (action.type === 'enter') {
        const { fits } = Dopa.season.view(state).entry;
        fitSec[year] = action.lineup.reduce((sum, id, i) => sum + fits[id][i].sec, 0);
      }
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
        picked: springs[y.year].picked,
        fitSec: y.ran ? fitSec[y.year] : null,
        weak: springs[y.year].weak,
        marked: springs[y.year].marked,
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
