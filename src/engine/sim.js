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
  // 同じ seed なら、部員の名前・並べ方・声の札・勧誘の決め方が違っても、同じ抽選になる（docs/api.md 9.5節）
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

  // 部員の、見えている能力 → { speed, … }
  const valuesOf = (person) => Object.fromEntries(person.abilities.map((a) => [a.key, a.value]));

  // =========================================================================
  // 天候の見込み（docs/backlog.md「段2の不変条件と、自動プレイ」）。
  // 使うのは config の表と、見えている能力・見込みだけ。まだ来ていない天候や、起きるかの数は読まない
  // =========================================================================

  // 声なしのときの、役の秒数の平均。nerve：本番力、weather：天候の key
  function tierSec(section, nerve, weather) {
    const { tierTimes } = Dopa.race.effectOn(section, weather);
    return Dopa.slot.raceProbabilities(nerve, null, tierTimes).reduce((sum, { tier, prob }) => sum + prob * tier.sec, 0);
  }

  // アクシデントの秒数の平均。percent：起きる見込み（%）。起きない所は null
  const slipSec = (percent) => (percent === null ? 0 : (percent / 100) * Dopa.util.average(Dopa.config.race.accident.sec));

  // 天候で適性が変わるぶんの秒（晴れなら0）
  function mixSec(section, abilities, weather) {
    const fit = Dopa.member.fit({ abilities }, section);
    return -section.secPerPoint * (Dopa.race.fitUnder(section, fit, abilities, weather) - fit);
  }

  // 1日が、それぞれの天候になる割合（予報の型の重み × その型の確率）→ [{ key, share }]
  function weatherShares() {
    const { forecasts, weathers } = Dopa.config.race;
    const total = forecasts.reduce((sum, f) => sum + f.weight, 0);
    const shareOf = (key) => forecasts.reduce((sum, f) => sum + f.weight * f.odds.filter((o) => o.key === key).reduce((x, o) => x + o.prob, 0), 0) / total;
    return weathers.map(({ key }) => ({ key, share: shareOf(key) }));
  }

  // =========================================================================
  // 勧誘
  // =========================================================================

  // この春の1年生が4年の正月（契約の終わりが先なら、最後の正月）になるまでに、1つの能力（総合も同じ）がどれだけ伸びるかの目安。候補を並べるためのもの（見せる見込みは Dopa.advice.grow）
  const growthLeft = (view, person) => Dopa.config.sim.growthPerYear * Dopa.advice.rookieYears(view.year) * Dopa.advice.paceTimes(person);
  // 候補の見積もり：目安の伸びを足した総合
  const estimate = (view) => (c) => c.total + growthLeft(view, c);

  // 候補を、scores の1つ目の高い順（同じなら2つ目の高い順…）に並べる。最後まで同じなら番号の小さいほう
  function ranked(view, ...scores) {
    const compare = (a, b) => scores.reduce((diff, score) => diff || score(b) - score(a), 0) || a.index - b.index;
    return view.recruit.candidates.slice().sort(compare);
  }
  const topPicks = (view, ...scores) => ranked(view, ...scores).slice(0, view.recruit.pick).map((c) => c.index);

  // その正月（growthLeft）の、区間ごとの、適性 × 係数の見積もり（小さいほど速いように、負で返す）。
  // 天候の平均の効きも入れる：shares（weatherShares）の割合で、天候込みの適性と、アクシデントの見込み × 平均の長さを足し合わせる
  function lastYearCosts(view, person, now, shares) {
    const grown = growthLeft(view, person);
    const abilities = Dopa.member.perAbility((key) => Dopa.member.clampAbility(now[key] + grown));
    const slip = slipSec(100 * Dopa.race.slipChance(abilities.rough, null));
    return Dopa.config.race.sections.map((s) =>
      shares.reduce((sum, { key, share }) => sum + share * (mixSec(s, abilities, key) + (Dopa.race.canSlip(s, key) ? slip : 0)), -s.secPerPoint * Dopa.member.fit({ abilities }, s)));
  }

  // board(picks)：勧誘の表の「来年」の段と、次のおすすめ（画面が読むのと同じ Dopa.season.recruitBoard）
  const recruiters = {
    // 見えている総合の高い順
    total: (view) => topPicks(view, (c) => c.total),
    // いつもおすすめ（suggest）を、1人ずつ
    advised(view, draw, board) {
      const picks = [];
      while (picks.length < view.recruit.pick) picks.push(board(picks).suggest.index);
      return picks;
    },
    // 見積もりの高い順
    pace: (view) => topPicks(view, estimate(view)),
    // 向く区間も見る：この春の1年生が4年の正月（契約の終わりが先なら、最後の正月）に、まだ残っている部員と合わせて、区間の適性 × 係数の合計がいちばん大きくなる3人。
    // 残る部員ぶんの最適化は1回だけ済ませ、候補は1人ずつ足して、組どうしで途中の表を使い回す。
    // 部員が足りなければ、置ける区間だけの合計になる（適性の分はアクシデントの分よりずっと大きいので、置けるだけ置くのがいちばん大きい）
    type(view) {
      const { pick, candidates } = view.recruit;
      const { member, race } = Dopa.config;
      const stays = view.members.filter((m) => m.grade + Dopa.advice.rookieYears(view.year) - 1 <= member.grades);
      const shares = weatherShares();
      const settled = stays.reduce((best, m) => Dopa.util.addCosts(best, lastYearCosts(view, m, valuesOf(m), shares)), Dopa.util.emptyBest(race.sections.length));
      const costs = candidates.map((c) => lastYearCosts(view, c, Dopa.member.typical(Dopa.member.typeOfSections(c.sections), c.total), shares));
      let top = { sum: Infinity, picks: null };
      const choose = (best, from, picks) => {
        if (picks.length === pick) {
          const sum = Math.min(...best);
          if (sum < top.sum) top = { sum, picks: picks.map((i) => candidates[i].index) };
          return;
        }
        for (let i = from; i < candidates.length; i += 1) choose(Dopa.util.addCosts(best, costs[i]), i + 1, [...picks, i]);
      };
      choose(settled, 0, []);
      return top.picks;
    },
    // 補強の印に従う：弱点の順に、その印の付いた候補から1人ずつ（もう取った人が持っていれば、次の弱点へ）。残りは見積もりの高い順
    mark(view) {
      const { pick, weak } = view.recruit;
      const isMarked = (c, no) => c.marks.some((m) => m.no === no);
      const order = ranked(view, estimate(view));
      const chosen = [];
      for (const { no } of weak) {
        const found = chosen.length < pick && !chosen.some((c) => isMarked(c, no)) && order.find((c) => isMarked(c, no));
        if (found) chosen.push(found);
      }
      return [...chosen, ...order.filter((c) => !chosen.includes(c))].slice(0, pick).map((c) => c.index);
    },
    // 賭けの大きい順・小さい順。同じ大きさなら、見積もりの高いほう
    gamble: (view) => topPicks(view, (c) => c.read.stake.level, estimate(view)),
    safe: (view) => topPicks(view, (c) => -c.read.stake.level, estimate(view)),
    // 参考だけ：向く区間が悪路型の候補を先に。残りと、その中の順は、見積もりの高い順
    rough: (view) => topPicks(view, (c) => (Dopa.member.typeOfSections(c.sections).key === 'rough' ? 1 : 0), estimate(view)),
    random(view, draw) {
      const { pick, candidates } = view.recruit;
      return draw('recruit', 0).shuffle(candidates.map((c) => c.index)).slice(0, pick);
    },
  };

  // 個人メニュー（docs/api.md 11.6節「自動プレイ」）→ { 部員の id: めざす区間の番号 }。いつも12人ぶん
  const menusFrom = (rows, noOf) => Object.fromEntries(rows.map((row) => [row.memberId, noOf(row)]));
  const planners = {
    // いつもおすすめ
    advised: (view) => menusFrom(view.train.menus, (m) => m.suggested.no),
    // メニューなし（参考だけ。画面からは、だれもできない）
    none: () => ({}),
    // 得意を伸ばす：いまの適性がいちばん高い区間。同じなら番号の小さいほう
    suit: (view) => menusFrom(view.train.grid, ({ now }) => 1 + now.reduce((top, cell, i) => (cell.value > now[top].value ? i : top), 0)),
    // 12人とも、でたらめな区間
    random(view, draw) {
      const rng = draw('menu', view.train.index);
      return menusFrom(view.train.menus, () => rng.pick(Dopa.config.race.sections).no);
    },
    // 来年に向けて育てる：1〜3年は、来年の並び（いまの1〜3年を、区間ごとに「その区間のメニューで育てたら」で並べたもの）で走る区間。
    // 並びに入らない人と、4年と、契約の最後の年は、おすすめ
    next(view) {
      const menus = planners.advised(view);
      const stays = view.train.board.members.filter((m) => m.options[0].next);
      if (!stays.length) return menus;
      const { sections } = Dopa.config.race;
      const fits = Object.fromEntries(stays.map((m) => [m.memberId, m.options.map((o, i) => ({ sec: -sections[i].secPerPoint * o.next.value }))]));
      bestLineup(fits, sections.length).forEach((id, i) => (menus[id] = sections[i].no));
      return menus;
    },
  };

  // 練習の行き先（docs/api.md 11.6節「自動プレイ」）→ 行き先の key。効くのは夏だけ（春と秋は、自校しか受けない）。
  // 部費が入る行き先（営業）は、sell・sellAlways と、すすめられたときだけ選ぶ。board()：その個人メニューでの見込み（Dopa.engine.trainBoard）
  const isSales = (place) => place.income > 0;
  const placers = {
    // 同じ確率で。営業を除く全部を混ぜて、いま受ける先頭を取る（部費が違って選べるものが違っても、なるべく同じ所になる。同じシードどうしの差を測るため）
    random(view, draw) {
      const open = view.train.places.map((p) => p.key);
      return draw('place', view.train.index).shuffle(Dopa.config.train.places.filter((p) => !isSales(p)).map((p) => p.key)).find((key) => open.includes(key));
    },
    // 営業を除いて、費用がいちばん高い所。同じなら、速くなる見込みの大きいほう（それも同じなら、表の先）
    use(view, draw, board) {
      const open = view.train.places.filter((p) => !isSales(p));
      const top = Math.max(...open.map((p) => p.cost));
      const secOf = ({ key }) => board().places.find((p) => p.key === key).sec;
      return open.filter((p) => p.cost === top).reduce((a, b) => (secOf(b) > secOf(a) ? b : a)).key;
    },
    // 1年目の夏だけ営業。ほかは use
    sell: (view, draw, board) => placers[view.year === 1 ? 'sellAlways' : 'use'](view, draw, board),
    // 毎年の夏に営業
    sellAlways: (view) => view.train.places.find(isSales).key,
    // いつもおすすめ
    advised: (view, draw, board) => board().places.find((p) => p.best).key,
    // いつも合宿の札。払えなければ、おすすめ
    camp(view, draw, board) {
      const card = board().places.find((p) => p.order !== null && Dopa.config.train.advice.camps.includes(p.key));
      return card ? card.key : placers.advised(view, draw, board);
    },
  };

  const isSameMenus = (a, b) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((id) => a[id] === b[id]);

  // 決め方の表から1つ。省いたり、知らない名前を渡したりしたら例外（既定に落とすと、測ったものの中身が分からなくなる）
  function known(table, kind, what) {
    if (!Object.hasOwn(table, kind)) throw new Error('知らない' + what + '：' + kind);
    return table[kind];
  }

  // 練習の操作。place は placers のどれかか、行き先の key（いつもそこ。受けない回は自校）
  function trainAction(view, state, ai, draw) {
    const menus = known(planners, ai.menu, '個人メニューの決め方')(view, draw);
    const always = Object.fromEntries(Dopa.config.train.places.map(({ key }) => [key, () => (view.train.places.some((p) => p.key === key) ? key : view.train.places[0].key)]));
    const placer = known({ ...always, ...placers }, ai.place, '行き先の決め方');
    const [home, ...others] = view.train.places;
    // はじめの選びのままなら、画面にはじめから出ているものと同じ
    const boardOf = () => (isSameMenus(menus, view.train.board.menus) ? view.train.board : Dopa.season.trainBoard(state, { menus }, { lazy: true }));
    return { type: 'train', place: others.length ? placer(view, draw, boardOf) : home.key, menus, keep: [] };
  }

  const lineups = {
    // 見えている秒（整数）の合計がいちばん小さい並び
    fit: (view) => bestLineup(view.entry.fits, view.entry.sections.length),
    advised: (view) => view.entry.best, // いつもおすすめ（はじめから入っている並び）
    // 予報の確率での、秒の期待値（晴れのときの秒 ＋ 天候で変わる分・役の平均・アクシデントの見込み × 平均の長さ）の合計がいちばん小さい並び
    forecast(view) {
      const { fits, forecast } = view.entry;
      const { sections } = Dopa.config.race;
      const expected = {};
      for (const m of view.members.filter((m) => fits[m.id])) {
        const abilities = valuesOf(m);
        const extra = (section, slip, weather) =>
          mixSec(section, abilities, weather) + tierSec(section, abilities.nerve, weather) + (Dopa.race.canSlip(section, weather) ? slipSec(slip) : 0);
        expected[m.id] = fits[m.id].map(({ sec, slip }, i) => ({
          sec: forecast[sections[i].leg].odds.reduce((sum, o) => sum + (o.percent / 100) * extra(sections[i], slip, o.key), sec),
        }));
      }
      return bestLineup(expected, sections.length);
    },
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

  const bestCall = (view) => view.race.choices.find((c) => c.best).call;
  const rarity = (key) => Dopa.config.call.rares.indexOf(key);

  // 配られた3枚から選ぶ → 札の key か、声なしの null
  const callers = {
    none: () => null,
    advised: bestCall, // いつもおすすめ。引き直さない
    dealer: bestCall, // おすすめ。引き直しは redeals
    early: bestCall,
    // レア度のいちばん高い札。同じなら左
    rarest: (view) => view.race.choices.reduce((a, b) => (rarity(b.rare) > rarity(a.rare) ? b : a)).call,
    random: (view, draw) => draw('call', view.race.next).pick(view.race.choices).call,
    left: (view) => view.race.choices[0].call, // いつも左の札
    // 雪の4・5区で「落ち着け」が手にあれば、それ。ほかはおすすめ
    snow: (view) => (view.race.nextSlip && view.race.choices.some((c) => c.call === 'calm') ? 'calm' : bestCall(view)),
  };

  // 札の key を渡すと、手にあれば必ずそれ。なければおすすめ
  const callerOf = (kind) => {
    const always = Object.fromEntries(Dopa.config.call.kinds.map(({ key }) => [key, (view) => (view.race.choices.some((c) => c.call === key) ? key : bestCall(view))]));
    return known({ ...always, ...callers }, kind, '声の札の決め方');
  };

  // 引き直すか（config.sim.deal に決まりのある決め方だけ）
  function redeals(view, kind) {
    const { rare, [kind]: rule } = Dopa.config.sim.deal;
    const { next, dealsLeft, choices } = view.race;
    return Boolean(rule) && dealsLeft > 0 && next >= rule.fromSection && choices.every((c) => rarity(c.rare) < rarity(rare));
  }

  // 朝の入れ替え → { section, memberId } か null
  const swappers = {
    none: () => null,
    // すすめ（view.race.advice）があれば従う
    advised({ race: { advice } }) {
      return advice && { section: advice.section, memberId: advice.in.id };
    },
    // すすめを聞かれたら、半々で従う
    random(view, draw) {
      return view.race.advice && draw('swap', view.race.next).pick([true, false]) ? swappers.advised(view) : null;
    },
    // 発表された天候で、秒の期待値が minGainSec 以上よくなる入れ替えのうち、いちばんよい1つ（同じなら、前の区間、一覧で先の補欠）
    morning(view) {
      const { swap, weather, lineup } = view.race;
      if (!swap) return null;
      const expected = (id, no) => {
        const { sec, slip } = swap.fits[id].find((f) => f.section === no);
        const { nerve } = valuesOf(view.members.find((m) => m.id === id));
        return sec + tierSec(Dopa.config.race.sections.find((s) => s.no === no), nerve, weather[swap.leg].key) + slipSec(slip);
      };
      const { minGainSec } = Dopa.config.sim.morning;
      let best = null;
      for (const no of swap.sections) {
        const now = expected(lineup[no - 1].memberId, no);
        for (const id of swap.bench) {
          const gain = Dopa.util.round(now - expected(id, no), 6); // 小数の誤差を落とす（同じ秒なら、前の区間が残るように）
          if (gain >= minGainSec && (!best || gain > best.gain)) best = { gain, section: no, memberId: id };
        }
      }
      return best && { section: best.section, memberId: best.memberId };
    },
  };

  // 次の操作を1つ。終わっていれば null。
  // ai：{ recruit: 'total' | 'pace' | 'type' | 'mark' | 'gamble' | 'safe' | 'rough' | 'random' | 'advised',
  //       place: 'random' | 'use' | 'sell' | 'sellAlways' | 'advised' | 'camp' | 行き先の key, menu: 'advised' | 'none' | 'suit' | 'next' | 'random',
  //       lineup: 'fit' | 'forecast' | 'total' | 'random' | 'auto' | 'advised', call: 'none' | 'advised' | 'dealer' | 'early' | 'rarest' | 'random' | 'left' | 'snow' | 札の key, swap: 'none' | 'morning' | 'advised' | 'random'（省いたら 'none'）,
  //       reader: true（読む人：勧誘は config.sim.reader.gambleUntil 年目まで 'gamble'、声の札は 'dealer' に替える。省いてよい） }
  sim.choose = (state, ai) => decide(viewOf(state), state, ai);

  // 中身は画面が読む view と同じ。どの決め方も一部しか読まないので、読んだ所だけを作らせる
  const viewOf = (state) => Dopa.season.view(state, { lazy: true });

  // view と、画面からも呼べる問い合わせ（recruitBoard・trainBoard）だけから決める。state は、それと抽選の種にだけ使う
  function decide(view, state, options) {
    const draw = drawerOf(state, view.year);
    const isReader = options.reader === true;
    const ai = isReader ? { ...options, call: 'dealer', recruit: view.year <= Dopa.config.sim.reader.gambleUntil ? 'gamble' : options.recruit } : options;
    switch (view.phase) {
      case 'recruit':
        return { type: 'recruit', picks: recruiters[ai.recruit](view, draw, (picks) => Dopa.season.recruitBoard(state, picks)) };
      case 'train':
        return view.train.done ? { type: 'next' } : trainAction(view, state, ai, draw);
      case 'qualifier':
        return { type: view.qualifier.done ? 'next' : 'qualify' };
      case 'entry':
        return { type: 'enter', lineup: lineups[ai.lineup](view, draw) };
      case 'race': {
        if (view.race.done) return { type: 'next' };
        const swap = swappers[ai.swap || 'none'](view, draw);
        if (swap) return { type: 'swap', ...swap };
        return redeals(view, ai.call) ? { type: 'deal' } : { type: 'run', call: callerOf(ai.call)(view, draw) };
      }
      case 'result':
      case 'review':
        return { type: 'next' };
      default:
        return null;
    }
  }

  // =========================================================================
  // 1つの契約、n 個の契約、まとめ
  // =========================================================================

  const SPINS = ['train', 'qualify', 'run']; // 1スピンに数える操作（docs/api.md 5節）

  const RIVALS_ON_TOP = 3; // 参考の「上位3校」（いつも力の強い順にうしろから。人数はゲームの数値ではなく、数え方）

  // 実力順位：天候も役もアクシデントもないときの合計で、16校を並べた順位。まだ見せてはいけない値も使う（測るためだけ。choose には渡さない）
  function powerRank({ seed, year, members, day }) {
    const calm = (fits) => Dopa.config.race.sections.reduce((sum, section, i) => sum + Dopa.race.sectionTime(section, fits[i], 0), 0);
    const pace = Dopa.config.race.rivals.paceSec * day.lineup.length;
    const mine = day.lineup.map((id, i) => Dopa.member.fit(members.find((m) => m.id === id), Dopa.config.race.sections[i]));
    return Dopa.race.rankAmong(calm(mine), Dopa.race.rivalFits(seed, year).map((fits) => calm(fits) - pace));
  }

  // 正月の数え。イベントから足していく
  const emptyRace = () => ({ weather: null, power: null, calls: [], slips: 0, swaps: 0, rivalSlips: 0, topSlip: false });
  function countRace(count, events, state) {
    const { rivals } = Dopa.config.race;
    const top = Dopa.names.rivals.slice(rivals.count - RIVALS_ON_TOP, rivals.count);
    for (const e of events) {
      if (e.type === 'swapped') count.swaps += 1;
      if (e.type === 'accident' && e.isMine) count.slips += 1;
      if (e.type === 'accident' && !e.isMine) {
        count.rivalSlips += 1;
        count.topSlip = count.topSlip || top.includes(e.name);
      }
      if (e.type === 'raceFinished') Object.assign(count, { weather: { ...state.day.weather }, power: powerRank(state), calls: state.day.calls.map((key, i) => ({ key, deals: state.day.deals[i] })) });
    }
  }

  // options：{ seed, mode, prestige, ai }。
  // years の passed は、予選会が免除の年は null。ended は、契約の終わりに着いたか。
  // picked は、その春に選んだ3人（pace は本当の素質。測るために state から取る。choose には渡さない）。
  // weak はその春の弱点の区間の番号、marked は印の付いた候補の数。fitSec は、enter で渡した並びの entry.fits の sec の合計（走らなかった年は null）。
  // weather は2日の天候（{ out, back }）、power は実力順位（どちらも、走らなかった年は null）。slips・rivalSlips は自校・ライバルのアクシデントの数、
  // topSlip は力の上位3校のどれかに起きたか、swaps は朝の入れ替えの数、calls は1区から順の声の札（key は声なしなら null）と引き直した回数、handoffsLost は繰り上げの数。
  // prestige はその年の評判の前と後、spared は評判で続投した年か。places は3回の行き先の key（1つ目と3つ目は、いつも自校）、menuSec は個人メニューで8人が速くなった秒（season.menuSec。走らなかった年は null）、huge は特大以上が1本でも出たか（回ごと）、income はその春の収入。
  // money・sponsors は、その年を終える直前（成績で動く前）の部費と社数。moneyLeft は契約の終わりの部費の残り
  sim.career = function (options) {
    const { seed, mode, prestige, ai } = options;
    let state = Dopa.season.create({ seed, mode, carry: { prestige } });
    const spins = {}; // 年 → スピンの数
    const springs = {}; // 年 → { picked, weak, marked }
    const fitSec = {}; // 年 → 並びの秒の合計
    const races = {}; // 年 → 正月の数え
    const menuSec = {}; // 年 → 個人メニューで速くなった秒
    const funds = { [state.year]: { places: [], huge: [], income: state.money, money: state.money, sponsors: state.sponsors } }; // 年 → 部費と行き先
    // 上限は無限ループの歯止め（ゲームの数値ではない）
    for (let guard = 0; guard < 10000; guard += 1) {
      const view = viewOf(state);
      const action = decide(view, state, ai);
      if (!action) break;
      const { year } = state;
      const out = Dopa.season.apply(state, action, { brief: true });
      if (out.state === state) break; // 断られた
      if (action.type === 'recruit') {
        const { weak, candidates } = view.recruit;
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
        const { fits } = view.entry;
        fitSec[year] = action.lineup.reduce((sum, id, i) => sum + fits[id][i].sec, 0);
      }
      if (state.phase === 'result') menuSec[year] = Dopa.season.menuSec(state);
      if (action.type === 'train') {
        funds[year].places.push(action.place);
        funds[year].huge.push(out.state.train.last.reels.some((r) => Dopa.slot.tierIndex(r.tier) >= Dopa.slot.tierIndex(Dopa.config.reel.hugeTierFrom)));
        Object.assign(funds[year], { money: out.state.money, sponsors: out.state.sponsors });
      }
      const started = out.events.find((e) => e.type === 'yearStarted');
      if (started) funds[started.year] = { places: [], huge: [], income: started.income, money: started.money, sponsors: out.state.sponsors };
      if (SPINS.includes(action.type)) spins[year] = (spins[year] || 0) + 1;
      races[year] = races[year] || emptyRace();
      countRace(races[year], out.events, out.state);
      state = out.state;
    }
    const { phase, history, contract } = viewOf(state);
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
        ...races[y.year],
        handoffsLost: y.handoffsLost,
        prestige: y.prestige,
        spared: y.spared,
        ...funds[y.year],
        menuSec: y.ran ? menuSec[y.year] : null,
      })),
      moneyLeft: state.money,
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

  // 率は 0〜1。平均順位は正月を走った年だけで数える（1つもなければ null）。
  // yearWinRate は、優勝の数 ÷ 務めた年の数。ByYear は年ごと（n：その年を務めた契約の数、winRate はその中での割合）
  sim.summary = function (rows) {
    const rate = (test) => (rows.length ? rows.filter(test).length / rows.length : 0);
    const years = rows.flatMap((r) => r.years);
    const meanRank = (list) => (list.length ? Dopa.util.average(list.map((y) => y.rank)) : null);
    const ran = years.filter((y) => y.ran);
    const winRateOf = (list) => (list.length ? list.filter((y) => y.rank === 1).length / list.length : 0);
    const byYear = (valueOf) => Array.from({ length: Dopa.config.contract.years }, (_, i) => valueOf(years.filter((y) => y.year === i + 1)));
    return {
      n: rows.length,
      winRate: rate((r) => r.wins > 0),
      noSeedRate: rate((r) => r.seeds === 0),
      dismissedRate: rate((r) => r.ending === 'dismissed'),
      firstQualifierFailRate: rate((r) => r.years.length > 0 && r.years[0].passed === false),
      meanRank: meanRank(ran),
      yearWinRate: winRateOf(years),
      meanRankByYear: byYear((list) => meanRank(list.filter((y) => y.ran))),
      winsByYear: byYear((list) => ({ n: list.length, winRate: winRateOf(list) })),
      unfinished: rows.filter((r) => !r.ended).length,
      spinsOk: years.every((y) => y.spins === spinsOfYear(y)),
    };
  };

  Dopa.sim = sim;
})(typeof globalThis !== 'undefined' ? globalThis : this);
