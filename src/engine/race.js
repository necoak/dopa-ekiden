'use strict';
// 予選会と大会（企画書5節「本番のスピン」「声の札」、6節「大会」）。Dopa.race。
// 数値は config の qualifier・race・call から読む。役の抽選は Dopa.slot、適性は Dopa.member.fit。
//
// 2つに分かれている：
// (1) 中の計算。まだ見せてはいけない値（docs/api.md 7節の表）を扱う
// (2) 見せる形の作り手（名前が view で始まるもの、qualify、qualifyChance、regret、run の events）。
//     docs/api.md 6・7節の形をそのまま返し、走り終えた区間の値しか入れない
//
// 大会の中の値（day）。start が作り、run が進める。JSON にできる素の値だけ。state に入れてよいが、画面には渡さない：
//   { lineup, calls, hand, deals, swaps, weather, forms, slips, likes, rivals, records }
//     lineup：1区から順に部員の id（朝の入れ替えで変わる）。swaps：した朝の入れ替え [{ leg, section, in, out }]（in・out は部員の id）。
//     calls：走り終えた区間の声の札（なしは null。長さ＝走り終えた区間の数）
//     hand：次の区間に配った札 [key × config.call.hand]（配った順。配る前と、8区間を走り終えたあとは null）。先の区間の札は、ここにも持たない
//     deals：区間ごとの、引き直した回数 [回数 × 8]
//     weather：{ out, back }（1日目・2日目の天候の key）
//     forms：部員の id → 当日の出来（0以上1未満。補欠も）。slips：部員の id → アクシデントの数 [起きるか, 長さ]（どちらも0以上1未満。補欠も）
//     likes：部員の id → 得意な天候の key か null（補欠も。seed から決まるものの写し。ここの関数が seed を受け取らなくて済むように）
//     rivals：[{ name, times: [8区間の秒], accidents: [{ section, sec }] }]
//     records：この大会の前の、区間の記録（秒）
// members には、いつも state の部員（大会のあいだ能力が変わらない）を渡す。

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const race = {};

  const sum = (values) => values.reduce((a, b) => a + b, 0);
  const sectionsOf = () => Dopa.config.race.sections;
  const byId = (members, id) => members.find((m) => m.id === id);
  const compareId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

  // =========================================================================
  // 予選会（企画書6節「予選会・シード権・繰り上げ」）
  // =========================================================================

  // 走れる部員のうち、総合の上位8人の平均。中の値
  race.qualifierScore = function (members) {
    const totals = members.filter(Dopa.member.canRun).map(Dopa.member.total);
    totals.sort((a, b) => b - a);
    return Dopa.util.average(totals.slice(0, Dopa.config.qualifier.runners));
  };

  // 予選会の1スピン → { passed, marginSec }。点数とぶれは返さない
  race.qualify = function (options) {
    const { seed, year, members } = options;
    const cfg = Dopa.config.qualifier;
    const luck = Dopa.rng.stream(seed, 'qualifier', year).normal(0, cfg.spread);
    const diff = race.qualifierScore(members) + luck - cfg.line;
    const passed = diff > 0; // ぴったりは落選
    const sec = Math.max(cfg.minMarginSec, Math.round(Math.abs(diff) * cfg.secPerPoint));
    return { passed, marginSec: passed ? sec : -sec };
  };

  // 確率 → 見せる形（1〜99 の整数、%）
  race.showChance = function (prob) {
    const { chanceRange } = Dopa.config.qualifier;
    return Dopa.util.clamp(Math.round(prob * 100), chanceRange[0], chanceRange[1]);
  };

  // 秋の練習が終わったあとの、突破の見込み（1〜99 の整数、%）。終わるまでは Dopa.outlook.chance
  race.qualifyChance = function (members) {
    const cfg = Dopa.config.qualifier;
    return race.showChance(Dopa.util.normalCdf((race.qualifierScore(members) - cfg.line) / cfg.spread));
  };

  // =========================================================================
  // 天候とアクシデント（企画書6節）
  // =========================================================================

  // 日（1日目 'out'・2日目 'back'）ごとに fn(leg) を入れたもの
  const perLeg = (fn) => Object.fromEntries([...new Set(sectionsOf().map((s) => s.leg))].map((leg) => [leg, fn(leg)]));
  // 晴れ（何も効かない天候。表の先頭）の key
  const fine = () => Dopa.config.race.weathers[0].key;
  const findWeather = (key) => Dopa.util.find(Dopa.config.race.weathers, key);

  // その天候の、その区間での効き方。表に書いていなければ、何も効かない
  const NO_EFFECT = { mix: null, tierTimes: {} };
  race.effectOn = (section, weather) => findWeather(weather).effects.find((e) => e.sections.includes(section.no)) || NO_EFFECT;

  const percentOf = (prob) => Math.round(prob * 100);

  // 予報の確率の書きまちがい（--set で片方だけを動かしたときなど）は、測る前に止める
  function checkForecasts() {
    for (const { key, odds } of Dopa.config.race.forecasts) {
      if (Math.abs(sum(odds.map((o) => o.prob)) - 1) > 1e-9) throw new Error('天候の確率の合計が 1 でない：' + key);
      if (odds.some((o) => o.prob < 0 || Math.abs(o.prob * 100 - percentOf(o.prob)) > 1e-9)) throw new Error('天候の確率が 0.01 の倍数でない：' + key);
      if (odds.some((o) => !findWeather(o.key))) throw new Error('知らない天候：' + key);
    }
  }

  // アクシデントが起きうる所か（雪の4区と5区）
  race.canSlip = function (section, weather) {
    const { accident } = Dopa.config.race;
    return weather === accident.weather && accident.sections.includes(section.no);
  };

  // race.canSlip の所で、アクシデントが起きる見込み（0〜1）。rough：悪路（小数のまま）。callKey は声の札（なしは null）
  race.slipChance = function (rough, callKey) {
    const { base, baseRough, slope, range } = Dopa.config.race.accident;
    const chance = Dopa.util.clamp(base - (rough - baseRough) * slope, range[0], range[1]);
    return callKey === null ? chance : chance * Dopa.util.find(Dopa.config.call.kinds, callKey).accidentTimes;
  };

  // 長さの数（0以上1未満）→ 秒（幅の両端を含む整数）
  function slipSec(luck) {
    const [min, max] = Dopa.config.race.accident.sec;
    return min + Math.floor(luck * (max - min + 1));
  }

  // 秒 → { key, label, sec }。長さで呼び名が変わる
  function viewAccident(sec) {
    const { key, label } = Dopa.config.race.accident.kinds.filter((k) => sec >= k.from).pop();
    return { key, label, sec };
  }

  // =========================================================================
  // 区間のタイム（自分の大学・ライバル・記録の最初の値・悔い・見込みの、すべてがここを通る）
  // =========================================================================

  // 得意な天候の日に、速くなる秒数（そうでなければ 0）。like は得意な天候の key か null
  const likeSec = (like, weather) => (like === weather ? Dopa.config.race.likes.sec : 0);

  // ライバルの走者が、天候 weather に得意な天候で速くなる秒の、ありうるもの [{ sec, prob }]（だれが得意かは分からないので、割合だけ。見込みに使う）
  function likeOdds(weather) {
    const { kinds, sec } = Dopa.config.race.likes;
    const kind = Dopa.util.find(kinds, weather);
    return kind && kind.share > 0 && sec > 0 ? [{ sec: 0, prob: 1 - kind.share }, { sec, prob: kind.share }] : [{ sec: 0, prob: 1 }];
  }

  // 基準のタイム − 係数 ×（天候込みの適性 − 50）＋ 足す秒数（役・アクシデント・得意な天候）。整数の秒に丸める
  race.sectionTime = function (section, fit, addSec) {
    return Math.round(section.baseSec - section.secPerPoint * (fit - Dopa.config.race.baseFit) + addSec);
  };

  // 天候込みの適性。abilities は、天候で混ざる能力
  race.fitUnder = function (section, fit, abilities, weather) {
    const { mix } = race.effectOn(section, weather);
    return mix ? fit * (1 - mix.weight) + abilities[mix.ability] * mix.weight : fit;
  };

  // 1人が、天候 weather（config.race.weathers の key）の日に、1区間を走る → { tier, accident, time }。accident は { key, label, sec } か null。
  // runner：{ fit：天候を見ない適性, abilities：本番力と、天候で混ざる能力, form：当日の出来, slip：[起きるかの数, 長さの数],
  //   like：得意な天候の key か null }。callKey は声の札（なしは null）
  race.outcome = function (section, runner, callKey, weather) {
    const fit = race.fitUnder(section, runner.fit, runner.abilities, weather);
    const tier = Dopa.slot.raceTier(runner.form, runner.abilities.nerve, callKey, race.effectOn(section, weather).tierTimes, weather);
    const slips = race.canSlip(section, weather) && runner.slip[0] < race.slipChance(runner.abilities.rough, callKey);
    const accident = slips ? viewAccident(slipSec(runner.slip[1])) : null;
    return { tier, accident, time: race.sectionTime(section, fit, tier.sec + (accident ? accident.sec : 0) - likeSec(runner.like, weather)) };
  };

  // 部員1人が1区間を走る（outcome と同じ形）。weather と slip は、省いたら晴れの日。like は得意な天候の key か null
  race.perform = function (section, person, form, callKey, weather = fine(), slip = null, like = null) {
    return race.outcome(section, { fit: Dopa.member.fit(person, section), abilities: person.abilities, form, slip, like }, callKey, weather);
  };

  // 記録の最初の値（1区から順に。秒）
  race.firstRecords = function () {
    const cfg = Dopa.config.race;
    const tier = Dopa.util.find(cfg.tiers, cfg.firstRecord.tier);
    return cfg.sections.map((section) => race.sectionTime(section, cfg.firstRecord.fit, tier.sec));
  };

  // =========================================================================
  // 大会の前に決まっているもの（並べ方と声の札に影響されない）
  // =========================================================================

  // 天候と予報。1日ごとに別の流れから、型 → 天候の順に引く → { out: { forecast, weather }, back: { … } }（どちらも key）。
  // weather は、その日が来るまで見せてはいけない値
  race.drawSky = function (seed, year) {
    checkForecasts();
    return perLeg((leg) => {
      const rng = Dopa.rng.stream(seed, 'weather', year, leg);
      const forecast = rng.weighted(Dopa.config.race.forecasts, (f) => f.weight);
      return { forecast: forecast.key, weather: rng.weighted(forecast.odds).key };
    });
  };

  // ライバル i 校目の、その年の力と、区間ごとの適性。rng は校ごとの流れ（'rival'）の先頭
  function drawStrength(rng, i) {
    const { rivals } = Dopa.config.race;
    const power = rivals.weakest + rivals.step * i + rng.normal(0, rivals.yearSpread);
    return { power, fits: sectionsOf().map(() => power + rng.normal(0, rivals.sectionSpread)) };
  }
  const rivalStream = (seed, year, i) => Dopa.rng.stream(seed, 'rival', year, i);
  const rivalNames = () => Dopa.names.rivals.slice(0, Dopa.config.race.rivals.count);

  // ライバル15校の、区間ごとの適性だけ [[適性 × 8] × 15]。drawRivals の fits と同じ（天候を見ない）。
  // 大会（day）には入れていない。本番の相手の強さ（view.race の field など）に使う
  race.rivalFits = (seed, year) => rivalNames().map((_, i) => drawStrength(rivalStream(seed, year, i), i).fits);

  // ライバル15校。中の値：{ name, power, fits, tiers, rough, stamina, likes, times, accidents }。校ごとに別の流れから、いつも同じ数を同じ順に引く
  //（天候にだけ使う数と、走者の得意な天候は、また別の流れから。晴れでも引く）。だれが何を得意かは、どこにも出さない。weather：{ out, back }（天候の key）。省いたら2日とも晴れ
  race.drawRivals = function (seed, year, weather = perLeg(fine)) {
    const cfg = Dopa.config.race;
    return rivalNames().map((name, i) => {
      const rng = rivalStream(seed, year, i);
      const { power, fits } = drawStrength(rng, i);
      const forms = cfg.sections.map(() => rng.next());

      const sky = Dopa.rng.stream(seed, 'rival-weather', year, i);
      const { base, pull, spread } = cfg.rivals.rough;
      const rough = base + pull * (power - base) + sky.normal(0, spread);
      const stamina = power + sky.normal(0, cfg.rivals.staminaSpread);
      const slips = {};
      for (const no of cfg.accident.sections) slips[no] = [sky.next(), sky.next()];

      const liking = Dopa.rng.stream(seed, 'rival-like', year, i);
      const likes = cfg.sections.map(() => Dopa.member.drawLike(liking));

      const abilities = { nerve: cfg.rivals.nerve, rough, stamina };
      const runs = cfg.sections.map((section, s) =>
        race.outcome(section, { fit: fits[s], abilities, form: forms[s], slip: slips[section.no], like: likes[s] }, null, weather[section.leg]));
      return {
        name, power, fits, rough, stamina, likes,
        tiers: runs.map((r) => r.tier.key),
        times: runs.map((r) => r.time - cfg.rivals.paceSec),
        accidents: runs.flatMap((r, s) => (r.accident ? [{ section: cfg.sections[s].no, sec: r.accident.sec }] : [])),
      };
    });
  };

  // 当日の出来：部員ごとに0以上1未満の数1つ（補欠も）
  race.drawForms = function (seed, year, members) {
    const forms = {};
    for (const m of members) forms[m.id] = Dopa.rng.stream(seed, 'form', year, m.id).next();
    return forms;
  };

  // アクシデントの数：部員ごとに [起きるか, 長さ]（補欠も。雪でなくても引く）
  race.drawSlips = function (seed, year, members) {
    const slips = {};
    for (const m of members) {
      const rng = Dopa.rng.stream(seed, 'accident', year, m.id);
      slips[m.id] = [rng.next(), rng.next()];
    }
    return slips;
  };

  // 区間エントリーを決めたあとの、大会の始まり → day。
  // options：{ seed, year, members, lineup, records, weather }。records は区間の記録（秒）を1区から順に。null の所は最初の値。
  // weather は { out, back }（天候の key）。省いたら2日とも晴れ
  race.start = function (options) {
    const { seed, year, members, lineup, records, weather = perLeg(fine) } = options;
    return {
      lineup: lineup.slice(),
      calls: [],
      hand: null,
      deals: sectionsOf().map(() => 0),
      swaps: [],
      weather: { ...weather },
      forms: race.drawForms(seed, year, members),
      slips: race.drawSlips(seed, year, members),
      likes: Object.fromEntries(members.map((m) => [m.id, Dopa.member.likeOf(seed, m.id)])),
      rivals: race.drawRivals(seed, year, weather).map(({ name, times, accidents }) => ({ name, times, accidents })),
      records: race.firstRecords().map((first, i) => (records && records[i] ? records[i] : first)),
    };
  };

  // =========================================================================
  // 順位（同じ秒なら自分の大学が上、ライバルどうしは一覧の順）
  // =========================================================================

  race.rankAmong = function (mine, rivals) {
    return 1 + rivals.filter((r) => r < mine).length;
  };

  race.isSeeded = function (rank) {
    return rank <= Dopa.config.race.seedRank;
  };

  // from 番目から to 番目の手前までの区間（0から数える）の、ライバルの合計
  function rivalTotals(day, from, to) {
    return day.rivals.map(({ times }) => {
      let total = 0;
      for (let i = from; i < to; i += 1) total += times[i];
      return total;
    });
  }

  // 走り終えた区間の合計での、順位と先頭との秒差
  function placeOf(day, times, from, to) {
    const mine = sum(times.slice(from, to));
    const rivals = rivalTotals(day, from, to);
    return { total: mine, rank: race.rankAmong(mine, rivals), gap: Math.max(0, mine - Math.min(...rivals)) };
  }

  // =========================================================================
  // 走る
  // =========================================================================

  race.isDone = function (day) {
    return day.calls.length === sectionsOf().length;
  };

  // =========================================================================
  // 声の札（企画書5節「声の札」、docs/api.md 11.5節）
  // =========================================================================

  // 引き直しの残り
  race.dealsLeft = (day) => Dopa.config.call.deals - sum(day.deals);

  // 札を1組引く → [key]（引いた順）。出やすさの重みで1枚ずつ、同じ札は入れない。
  // before：引き直す前の札（なければ null）。それと同じ組になったら、同じ流れの続きから引き直す
  function drawHand(rng, before) {
    const { kinds, hand } = Dopa.config.call;
    for (;;) {
      const keys = [];
      while (keys.length < hand) keys.push(rng.weighted(kinds.filter((k) => !keys.includes(k.key)), (k) => k.share).key);
      if (!before || keys.some((key) => !before.includes(key))) return keys;
    }
  }

  // 次の区間の札を配る（もう配ってあれば、引き直し。残りがあるかどうかは呼ぶ側が先に見る）→ { day, events }。渡された day は書き換えない。
  // 流れは、年・区間・その区間で何回目の配りか（1から）で決まる。ほかの抽選とは混ざらない
  race.deal = function (day, seed, year) {
    const at = day.calls.length;
    const section = sectionsOf()[at].no;
    const again = day.hand !== null;
    const deals = day.deals.map((n, i) => (i === at && again ? n + 1 : n));
    const hand = drawHand(Dopa.rng.stream(seed, 'call', year, section, deals[at] + 1), day.hand);
    const next = { ...day, hand, deals };
    return { day: next, events: [{ type: 'dealt', section, cards: hand.slice(), again, left: race.dealsLeft(next) }] };
  };

  const firstOfLeg = (leg) => sectionsOf().findIndex((s) => s.leg === leg);

  // 走れて、並びに入っていない部員（members の順）
  const benchOf = (day, members) => members.filter((m) => Dopa.member.canRun(m) && !day.lineup.includes(m.id));

  // 朝の入れ替え（企画書6節）：いま入れ替えられるもの → { leg, bench: [部員の id], sections: [区間の番号] }。
  // その日の最初の区間の前で、その日にまだ入れ替えていなくて、補欠がいるときだけ。ほかは null
  race.swapOptions = function (day, members) {
    const next = sectionsOf()[day.calls.length];
    if (!next || firstOfLeg(next.leg) !== day.calls.length) return null;
    if (day.swaps.filter((s) => s.leg === next.leg).length >= Dopa.config.race.swapsPerDay) return null;
    const bench = benchOf(day, members).map((m) => m.id);
    return bench.length ? { leg: next.leg, bench, sections: sectionsOf().filter((s) => s.leg === next.leg).map((s) => s.no) } : null;
  };

  // 区間 sectionNo の走者を、補欠の memberId と入れ替える（出せるかどうかは呼ぶ側が先に見る）→ { day, events }。
  // 変わるのは並びだけ（天候・出来・アクシデントの数・ライバル・声の札は、day の中のまま）。渡された day は書き換えない
  race.swap = function (day, members, sectionNo, memberId) {
    const at = sectionsOf().findIndex((s) => s.no === sectionNo);
    const swap = { leg: sectionsOf()[at].leg, section: sectionNo, in: memberId, out: day.lineup[at] };
    const lineup = day.lineup.map((id, i) => (i === at ? memberId : id));
    return { day: { ...day, lineup, swaps: [...day.swaps, swap] }, events: [{ type: 'swapped', ...viewSwap(swap, members) }] };
  };

  // 1人が、声なしで1区間にかかる秒の期待値。わけごと → { fit, weather, tier, slip }。足して比べるためのもの（基準のタイムは入れない）。
  // fit：天候を見ない適性、weather：天候で混ざる能力、tier：役の平均、slip：アクシデントの見込み × 平均の長さ、like：得意な天候。
  // like のほかは、その部員の能力（と本番力・悪路）が高いほど小さい
  function expectedParts(section, person, weather, like) {
    const { mix } = race.effectOn(section, weather);
    const fit = Dopa.member.fit(person, section);
    const own = fit * (1 - (mix ? mix.weight : 0));
    const { tiers, slip } = expectedSecs(oddsOf(section, weather, person.abilities, null));
    return {
      fit: -section.secPerPoint * own,
      weather: -section.secPerPoint * (race.fitUnder(section, fit, person.abilities, weather) - own),
      tier: tiers,
      slip,
      like: -likeSec(like, weather),
    };
  }

  // すすめる入れ替え（企画書6節）：いま入れ替えられる組から、発表した天候での秒の期待値がいちばんよくなる1つ → { section, out, in, sec, parts }。
  // out・in は部員の id、sec は何秒よくなるか（小数のまま）、parts はそのわけ（expectedParts の差）。
  // config.race.advice.minGainSec に届かなければ null。同じなら、前の区間、一覧で先の補欠。出来・アクシデントの数・ライバルは読まない
  race.swapAdvice = function (day, members) {
    const options = race.swapOptions(day, members);
    if (!options) return null;
    let best = null;
    for (const section of sectionsOf().filter((s) => options.sections.includes(s.no))) {
      const out = day.lineup[sectionsOf().indexOf(section)];
      const partsOf = (id) => expectedParts(section, byId(members, id), day.weather[options.leg], day.likes[id]);
      const now = partsOf(out);
      for (const id of options.bench) {
        const next = partsOf(id);
        const parts = Object.fromEntries(Object.keys(now).map((key) => [key, now[key] - next[key]]));
        const sec = sum(Object.values(parts));
        if (sec >= Dopa.config.race.advice.minGainSec && (!best || sec > best.sec)) best = { section: section.no, out, in: id, sec, parts };
      }
    }
    return best;
  };

  // 次の1区間を走る（callKey は声の札の key か、声なしの null。出せるかどうかは呼ぶ側が先に見る）。次の札は配らない（race.deal）。
  // schoolName はイベント accident に入れる自校の名前。→ { day, events }。渡された day は書き換えない。events は docs/api.md 6節・11.2節の順
  race.run = function (day, members, callKey, schoolName) {
    const next = Object.assign({}, day, { calls: day.calls.concat([callKey]), hand: null });
    const n = next.calls.length;
    const runs = race.viewRuns(next, members);
    const run = runs[n - 1];
    const before = n > 1 ? runs[n - 2] : null;
    const events = [
      {
        type: 'sectionRun',
        run,
        rankBefore: before ? before.rankAfter : null,
        rankAfter: run.rankAfter,
        gapBefore: before ? before.gapAfter : null,
        gapAfter: run.gapAfter,
      },
    ];
    events.push(...race.viewAccidents(next, runs, schoolName).filter((a) => a.section === run.section).map((a) => ({ type: 'accident', ...a })));
    if (run.isRecord) events.push({ type: 'sectionRecord', section: run.section, time: run.time, previous: day.records[n - 1] });
    const { leg } = sectionsOf()[n - 1];
    const finished = race.viewLegs(next, runs)[leg];
    if (finished) events.push({ type: 'legFinished', leg, rank: finished.rank, won: finished.won });
    const lost = race.viewHandoffsLost(next, runs);
    if (lost.includes(run.section + 1)) events.push({ type: 'handoffLost', section: run.section + 1 });
    const following = sectionsOf()[n];
    if (following && following.leg !== leg) events.push(race.weatherEvent(next, following.leg));
    if (race.isDone(next)) events.push({ type: 'raceFinished', rank: run.rankAfter, seeded: race.isSeeded(run.rankAfter), won: run.rankAfter === 1 });
    return { day: next, events };
  };

  // その日の天候の発表（1日目は区間エントリーのあと、2日目は4区のあと）
  race.weatherEvent = function (day, leg) {
    return { type: 'weatherSet', leg, weather: viewWeather(day.weather[leg]) };
  };

  // =========================================================================
  // 見せる形：天候と予報（docs/api.md 11.2節）
  // =========================================================================

  // 天候の key → { key, label, note }
  function viewWeather(key) {
    const { label, note } = findWeather(key);
    return { key, label, note };
  }

  // 予報の型の key → { key, label, odds: [{ key, label, percent }] }。odds は、ありうる天候だけ（天候の表の順）
  function viewForecast(key) {
    const { label, odds } = Dopa.util.find(Dopa.config.race.forecasts, key);
    const percents = new Map(odds.map((o) => [o.key, percentOf(o.prob)]));
    return {
      key,
      label,
      odds: Dopa.config.race.weathers.filter((w) => percents.get(w.key) > 0).map((w) => ({ key: w.key, label: w.label, percent: percents.get(w.key) })),
    };
  }

  // 2日ぶんの予報。sky は drawSky の戻り値（読むのは forecast だけ）
  race.viewForecasts = function (sky) {
    return perLeg((leg) => viewForecast(sky[leg].forecast));
  };

  // 決まって、発表した天候。その日の最初の区間の番が来るまで null
  function viewWeathers(day) {
    return perLeg((leg) => (day.calls.length >= firstOfLeg(leg) ? viewWeather(day.weather[leg]) : null));
  }

  // =========================================================================
  // 見せる形：区間エントリー（docs/api.md 7節 entry）
  // =========================================================================

  // Section × 8
  race.viewSections = function () {
    return sectionsOf().map((s) => ({
      no: s.no,
      name: s.name,
      leg: s.leg,
      trait: s.trait,
      short: Dopa.member.viewSection(s).short,
      abilities: s.weights.map((w) => ({ key: w.ability, label: Dopa.util.find(Dopa.config.member.abilities, w.ability).label })),
      secPerPoint: s.secPerPoint,
    }));
  };

  // 区間の適性 → { value, rank, sec, slip }。sec は適性50との差の見込み（負が速い。役は入れない）。slip は見込み（0〜1）か、起きない所は null。
  // faster：ほかに速くなる秒数（得意な天候の日）
  function viewFit(section, fit, slip, faster = 0) {
    return {
      value: Dopa.util.show(fit),
      rank: Dopa.util.rankOf(fit),
      sec: race.sectionTime(section, fit, -faster) - section.baseSec,
      slip: slip === null ? null : percentOf(slip),
    };
  }

  // 走れる部員の id → 区間ごとの viewFit。value・rank・sec は天候を見ない。
  // slip は、その日が雪だったときにアクシデントが起きる見込み（整数の%）。forecasts（viewForecasts の戻り値）に雪がない日と、起きない区間は null
  race.viewFits = function (members, forecasts) {
    const maySlip = (section) => forecasts[section.leg].odds.some((o) => race.canSlip(section, o.key));
    const out = {};
    for (const m of members.filter(Dopa.member.canRun)) {
      out[m.id] = sectionsOf().map((section) =>
        viewFit(section, Dopa.member.fit(m, section), maySlip(section) ? race.slipChance(m.abilities.rough, null) : null));
    }
    return out;
  };

  // おまかせの並び（id × 8）。1区から順に、残っている走れる部員の中で、その区間の適性がいちばん高い人。
  // 同じなら総合の高いほう、それも同じなら id の順。いちばん速い並びではない（D-008）
  race.autoLineup = function (members) {
    const rest = members.filter(Dopa.member.canRun).sort(compareId);
    return sectionsOf().map((section) => {
      let best = 0;
      for (let i = 1; i < rest.length; i += 1) {
        const diff = Dopa.member.fit(rest[i], section) - Dopa.member.fit(rest[best], section);
        if (diff > 0 || (diff === 0 && Dopa.member.total(rest[i]) > Dopa.member.total(rest[best]))) best = i;
      }
      return rest.splice(best, 1)[0].id;
    });
  };

  // =========================================================================
  // いまの弱点と、区間ごとの戦力（企画書3節「いまの弱点」、docs/api.md 7節 recruit）
  // =========================================================================

  // 区間ごとの伸びしろ [{ section, sec }]（1区から順に）。
  // 伸びしろ＝ いまの最良の並びの合計 −（その区間に、向く型の「部員なみの選手」を1人置き、残りをいまの部員で最良に並べた合計）。
  // 故障中の部員も数える。使うのは部員の能力だけ（ライバルの力や、開いていない素質は使わない）
  function sectionGains(members) {
    const { util, member, config } = Dopa;
    const sections = sectionsOf();
    // 適性50・好走との差の秒（50 の分はどの並びでも同じなので、引かない）
    const secOf = (abilities, section) => -section.secPerPoint * member.fit({ abilities }, section);
    const best = members.reduce((table, m) => util.addCosts(table, sections.map((s) => secOf(m.abilities, s))), util.emptyBest(sections.length));
    const all = best.length - 1;

    const total = util.average(members.map(member.total));
    const rookies = config.member.types.map((type) => ({ suits: member.suitSections(type), abilities: member.typical(type, total) }));
    return sections.map((section, i) => {
      const put = Math.min(...rookies.filter((r) => r.suits.includes(section)).map((r) => secOf(r.abilities, section)));
      // 足す順による小数の誤差を落とす（同じ伸びしろの区間を、番号の順にするため。ゲームの数値ではない）
      return { section, sec: util.round(best[all] - (put + best[all ^ (1 << i)]), 6) };
    });
  }

  // sectionGains の戻り値 → 弱点の区間。伸びしろの大きい順に、0〜recruit.weak.max つ
  function weakOf(gains) {
    const { max, secondFrom } = Dopa.config.recruit.weak;
    const sorted = gains.slice().sort((a, b) => b.sec - a.sec || a.section.no - b.section.no);
    return sorted.filter((g) => g.sec > 0 && (g === sorted[0] || g.sec >= sorted[0].sec * secondFrom)).slice(0, max).map((g) => g.section);
  }

  // 部員たちの弱点の区間（config.race.sections のうちのもの）
  race.weakSections = (members) => weakOf(sectionGains(members));

  // 区間ごとの適性 [適性 × 8]
  race.fitsOf = (person) => sectionsOf().map((section) => Dopa.member.fit(person, section));
  // 並べるときの、部員の形
  const sheetOf = (m) => ({ id: m.id, total: Dopa.member.total(m), fits: race.fitsOf(m) });

  // 区間ごとの、全員 [[{ at, id, fit, total }]]。適性の高い順、同じなら総合の高い順、それも同じなら id の順（autoLineup と同じ）。
  // sheets は [{ id, total, fits: 区間ごとの適性 }]、at はその何番目か
  function rankings(sheets) {
    return sectionsOf().map((_, i) =>
      sheets.map(({ id, total, fits }, at) => ({ at, id, total, fit: fits[i] })).sort((a, b) => b.fit - a.fit || b.total - a.total || compareId(a, b)));
  }

  // 組（ビットで表す）の人数。大きさごとに1度だけ作る
  const countsBySize = new Map();
  function bitCounts(size) {
    if (!countsBySize.has(size)) {
      const counts = new Uint8Array(1 << size);
      for (let used = 1; used < counts.length; used += 1) counts[used] = counts[used & (used - 1)] + 1;
      countsBySize.set(size, counts);
    }
    return countsBySize.get(size);
  }

  // いちばん速い並び（ranked の1件 × 8）。ranked は rankings の戻り値、size は部員の数。
  // 2通り以上あれば、1区から順に、ranked で先にいる部員を置いた並び（3区と6区は、いつも入れ替えても同じ速さ）
  function fastestLineup(ranked, size) {
    const bits = ranked.map((rows) => rows.map((r) => 1 << r.at));
    const secs = ranked.map((rows, i) => rows.map((r) => -sectionsOf()[i].secPerPoint * r.fit)); // sectionGains の secOf と同じ秒
    const costs = new Float64Array(ranked.length * size); // 同じ秒を、区間 × 部員の番号で引けるように並べたもの
    ranked.forEach((rows, i) => rows.forEach((r, n) => (costs[i * size + r.at] = secs[i][n])));
    // rest[組] ＝ 1区から順に、組（部員をビットで表す）の人数ぶんの区間を埋めたあとの、残りの区間の、いちばん小さい合計
    const counts = bitCounts(size);
    const rest = new Float64Array(1 << size);
    const everyone = rest.length - 1;
    for (let used = everyone; used >= 0; used -= 1) {
      const i = counts[used];
      if (i >= ranked.length) continue;
      let least = Infinity;
      for (let left = everyone & ~used; left; left &= left - 1) {
        const bit = left & -left;
        const sec = costs[i * size + 31 - Math.clz32(bit)] + rest[used | bit];
        if (sec < least) least = sec;
      }
      rest[used] = least;
    }
    let used = 0;
    return ranked.map((rows, i) => {
      // 足す順による小数の誤差を落として比べる
      const k = bits[i].findIndex((bit, n) => !(used & bit) && Dopa.util.round(secs[i][n] + rest[used | bit] - rest[used], 6) <= 0);
      used |= bits[i][k];
      return rows[k];
    });
  }

  // いちばん速い並び（id × 8。1区から順に）。sheets は [{ id, total, fits }]（適性が、区間ごとに別の育て方をしたときのものでもよい）
  race.fastestSheets = (sheets) => fastestLineup(rankings(sheets), sheets.length).map((r) => r.id);
  // members は { id, abilities } があればよい。故障中の部員も数え、天候を見ない
  race.fastestRunners = (members) => race.fastestSheets(members.map(sheetOf));

  // 区間ごとの戦力 [{ no, name, short, gain, weak, runner, ranking }]（1区から順に）。どれも故障中の部員を数え、天候を見ない
  race.viewStrength = function (members) {
    const gains = sectionGains(members);
    const weak = weakOf(gains);
    const ranked = rankings(members.map(sheetOf));
    const lineup = fastestLineup(ranked, members.length);
    const viewRunner = ({ id, fit }) => ({ memberId: id, value: Dopa.util.show(fit), rank: Dopa.util.rankOf(fit) });
    return gains.map(({ section, sec }, i) => ({
      ...Dopa.member.viewSection(section),
      gain: Math.max(0, Math.round(sec)),
      weak: weak.includes(section),
      runner: viewRunner(lineup[i]),
      ranking: ranked[i].map(viewRunner),
    }));
  };

  // =========================================================================
  // 見せる形：本番（docs/api.md 7節 race）。走り終えた区間の値だけを読む
  // =========================================================================

  // 部員が、この大会の i 番目の区間（0から数える）を走る。天候・声の札は区間のもの、出来とアクシデントの数は部員のもの
  function performIn(day, person, i, callKey = day.calls[i]) {
    const section = sectionsOf()[i];
    return race.perform(section, person, day.forms[person.id], callKey, day.weather[section.leg], day.slips[person.id], day.likes[person.id]);
  }

  // 得意な天候の日に走ったので、何秒速くなったか → { key, label, sec }。そうでなければ null
  function viewLikeRun(day, id, weather) {
    if (day.likes[id] !== weather) return null;
    const { key, label } = Dopa.member.viewLike(weather);
    return { key, label, sec: likeSec(weather, weather) };
  }

  // 走り終えた区間の Run
  race.viewRuns = function (day, members) {
    const times = [];
    return day.calls.map((call, i) => {
      const section = sectionsOf()[i];
      const person = byId(members, day.lineup[i]);
      const { tier, accident, time } = performIn(day, person, i);
      times.push(time);
      const place = placeOf(day, times, 0, i + 1);
      const sectionRank = placeOf(day, times, i, i + 1).rank;
      const isPrize = sectionRank === 1;
      return {
        section: section.no,
        memberId: person.id,
        name: person.name,
        grade: person.grade,
        call,
        callSec: call === null ? null : time - performIn(day, person, i, null).time, // 声なしだったら、との差（負が速い）
        tier: tier.key,
        tierLabel: tier.label,
        tierSec: tier.sec,
        time,
        sectionRank,
        isPrize,
        isRecord: isPrize && time < day.records[i],
        rankAfter: place.rank,
        gapAfter: place.gap,
        weather: day.weather[section.leg],
        accident,
        like: viewLikeRun(day, person.id, day.weather[section.leg]),
      };
    });
  };

  // 走り終えた区間で起きたアクシデント（16校ぶん）。区間の順、同じ区間では自校 → 一覧の順
  race.viewAccidents = function (day, runs, schoolName) {
    return runs.flatMap((run) => {
      const mine = run.accident ? [{ section: run.section, name: schoolName, isMine: true, ...run.accident }] : [];
      const rivals = day.rivals.flatMap((r) =>
        r.accidents.filter((a) => a.section === run.section).map((a) => ({ section: a.section, name: r.name, isMine: false, ...viewAccident(a.sec) })));
      return [...mine, ...rivals];
    });
  };

  // 次に走る区間（i 番目）で、アクシデントが起きる見込み（整数の%）。calm は「落ち着け」のとき。起きない所は null
  function viewNextSlip(day, members, i) {
    const section = sectionsOf()[i];
    if (!section || !race.canSlip(section, day.weather[section.leg])) return null;
    const { rough } = byId(members, day.lineup[i]).abilities;
    return { percent: percentOf(race.slipChance(rough, null)), calm: percentOf(race.slipChance(rough, 'calm')) };
  }

  // した入れ替えの1件（day.swaps の形 → 名前の付いた形）
  function viewSwap(swap, members) {
    const nameOf = (id) => ({ id, name: byId(members, id).name });
    return { leg: swap.leg, section: swap.section, in: nameOf(swap.in), out: nameOf(swap.out) };
  }

  // いま入れ替えられるもの（race.swapOptions）に、補欠とその日の走者の、その日の区間だけの viewFit を付けたもの。
  // 適性も秒（得意な天候のぶんも）も転倒の見込みも、発表した天候でのもの。入れ替えられないときは null
  function viewSwapOptions(day, members) {
    const options = race.swapOptions(day, members);
    if (!options) return null;
    const sections = sectionsOf().filter((s) => s.leg === options.leg);
    const weather = day.weather[options.leg];
    const runners = sections.map((s) => day.lineup[sectionsOf().indexOf(s)]);
    const fits = {};
    for (const { id, abilities } of [...options.bench, ...runners].map((id) => byId(members, id))) {
      fits[id] = sections.map((s) => ({
        section: s.no,
        ...viewFit(s, race.fitUnder(s, Dopa.member.fit({ abilities }, s), abilities, weather), race.canSlip(s, weather) ? race.slipChance(abilities.rough, null) : null, likeSec(day.likes[id], weather)),
      }));
    }
    return { ...options, fits };
  }

  // すすめる理由の key。よくなる秒のわけのうち、いちばん大きいもの。
  // 適性か役の平均がいちばん大きいとき（並べ方を変えたときなど）は、まとめて「この区間が速い」
  const SWAP_REASONS = { slip: 'slip', weather: 'weather', like: 'like', fit: 'fast', tier: 'fast' };

  // すすめる入れ替え（race.swapAdvice）を、見せる形にしたもの。なければ null
  function viewAdvice(day, members) {
    const advice = race.swapAdvice(day, members);
    if (!advice) return null;
    const section = sectionsOf().find((s) => s.no === advice.section);
    const weather = day.weather[section.leg];
    const [out, sub] = [advice.out, advice.in].map((id) => byId(members, id));
    const slipOf = (person) => percentOf(race.slipChance(person.abilities.rough, null));
    const top = Object.keys(advice.parts).reduce((a, b) => (advice.parts[b] > advice.parts[a] ? b : a));
    return {
      section: section.no,
      out: { id: out.id, name: out.name },
      in: { id: sub.id, name: sub.name },
      sec: Math.round(advice.sec),
      slip: race.canSlip(section, weather) ? { out: slipOf(out), in: slipOf(sub) } : null,
      like: day.likes[sub.id] === weather ? Dopa.member.viewLike(weather) : null, // 入る人が、この天候を得意なとき
      reason: { key: SWAP_REASONS[top], section: Dopa.member.viewSection(section) },
    };
  }

  // 往路・復路。まだ終わっていなければ null
  race.viewLegs = function (day, runs) {
    const times = runs.map((r) => r.time);
    const legOf = (leg) => {
      const nos = sectionsOf().map((s, i) => (s.leg === leg ? i : -1)).filter((i) => i >= 0);
      const from = nos[0];
      const to = nos[nos.length - 1] + 1;
      if (times.length < to) return null;
      const place = placeOf(day, times, from, to);
      return { rank: place.rank, time: place.total, won: place.rank === 1 };
    };
    return { out: legOf('out'), back: legOf('back') };
  };

  // 復路の、道の上での差。[自分, ...ライバル] の順。往路を走り終えるまでは null。
  // 道の上の差は、一斉スタートと繰り上げで縮む。順位とタイム（本当の差）は、ここでは変えない
  // → { gaps：いまの道の上の、先頭との差（秒。中継所に着いたとき。繰り上げで縮むのは、次の区間から）, mass：一斉スタートになったか, lost：[襷が途切れた区間 no] }（どれも校ごと）
  function roadOf(day, runs) {
    const { leg, massStartSec, limitSec } = Dopa.config.race.handoff;
    const from = sectionsOf().findIndex((s) => s.leg === leg);
    if (runs.length < from) return null;
    const behind = (totals) => {
      const top = Math.min(...totals);
      return totals.map((t) => t - top);
    };
    const times = [runs.map((r) => r.time), ...day.rivals.map((r) => r.times)];
    const start = behind(times.map((t) => sum(t.slice(0, from))));
    const mass = start.map((gap) => gap >= massStartSec);
    const lost = times.map(() => []);
    let gaps = start.map((gap) => Math.min(gap, massStartSec));
    for (let i = from; i < runs.length; i += 1) {
      gaps = behind(gaps.map((gap, k) => Math.min(gap, limitSec) + times[k][i]));
      if (i + 1 === sectionsOf().length) break; // 最後の区間のあとは、渡す相手がいない
      gaps.forEach((gap, k) => {
        if (gap >= limitSec) lost[k].push(sectionsOf()[i + 1].no);
      });
    }
    return { gaps, mass, lost };
  }

  // 自分の大学の襷が途切れて、繰り上げスタートになった区間（まだ走っていない、次の区間も入る）
  race.viewHandoffsLost = function (day, runs) {
    const road = roadOf(day, runs);
    return road ? road.lost[0] : [];
  };

  // 襷がつながらない線。counts：次に走る区間のあとの中継所で、襷が途切れることがあるか。ないときは leftSec・lineSec は null
  // leftSec：自分の大学が線まであと何秒か（道の上の差で。0以下なら、線に届いて途切れた）。lineSec：合計の差の表の中で、自分の大学にとっての線の位置
  function viewHandoff(day, runs) {
    const { leg, limitSec } = Dopa.config.race.handoff;
    const [next, after] = sectionsOf().slice(runs.length);
    const counts = Boolean(after) && next.leg === leg;
    const leftSec = counts ? limitSec - roadOf(day, runs).gaps[0] : null;
    return { limitSec, leftSec, lineSec: counts ? runs[runs.length - 1].gapAfter + leftSec : null, counts };
  }

  // 復路の一斉スタート。復路の最初の区間の前だけ。だれもいなければ null
  function viewMassStart(day, runs, schoolName) {
    const { leg, massStartSec } = Dopa.config.race.handoff;
    if (runs.length !== sectionsOf().findIndex((s) => s.leg === leg)) return null;
    const { mass } = roadOf(day, runs);
    const names = [schoolName, ...day.rivals.map((r) => r.name)].filter((_, i) => mass[i]);
    return names.length ? { limitSec: massStartSec, names, mine: mass[0] } : null;
  }

  // 走り終えた区間までの16校。1区の前は null
  race.viewStandings = function (day, runs, schoolName) {
    if (!runs.length) return null;
    const rivals = rivalTotals(day, 0, runs.length);
    const teams = [
      { name: schoolName, isMine: true, total: sum(runs.map((r) => r.time)) },
      ...day.rivals.map((r, i) => ({ name: r.name, isMine: false, total: rivals[i] })),
    ];
    teams.sort((a, b) => a.total - b.total); // 同じ秒なら、いまの並び（自分 → 一覧の順）のまま
    return teams.map((t, i) => ({ rank: i + 1, name: t.name, isMine: t.isMine, total: t.total, gapSec: t.total - teams[0].total }));
  };

  // =========================================================================
  // 見せる形：本番の選びの材料（docs/api.md 11.5節「本番」）。
  // 相手のことで読むのは、区間ごとの適性の見せる値（strengthOf）と、いまの秒差だけ
  // =========================================================================

  // 区間の強さの見せる値：能力の範囲に収めた整数
  const strengthOf = (fit) => Dopa.util.show(Dopa.member.clampAbility(fit));

  // i 番目の区間を走る16校の強さ → { mine, rivals: [15校。一覧の順], order }。order は自分が何番目か（同じなら自分が先）
  function strengthsAt(day, members, rivalFits, i) {
    const mine = strengthOf(Dopa.member.fit(byId(members, day.lineup[i]), sectionsOf()[i]));
    const rivals = rivalFits.map((fits) => strengthOf(fits[i]));
    return { mine, rivals, order: 1 + rivals.filter((value) => value > mine).length };
  }

  // i 番目の区間を走る16校の強さの表。強い順、同じなら自分 → 一覧の順
  function viewField(day, schoolName, strengths, i) {
    const rows = [
      { name: schoolName, isMine: true, value: strengths.mine },
      ...day.rivals.map((r, k) => ({ name: r.name, isMine: false, value: strengths.rivals[k] })),
    ].sort((a, b) => b.value - a.value);
    return { section: sectionsOf()[i].no, order: strengths.order, rows: rows.map((r, at) => ({ order: at + 1, ...r, rank: Dopa.util.rankOf(r.value) })) };
  }

  // 走者の、役とアクシデントの見込み → { tiers: [{ tier, prob }], slip（0〜1。起きない所は 0） }
  function oddsOf(section, weather, { nerve, rough }, callKey) {
    return {
      tiers: Dopa.slot.raceProbabilities(nerve, callKey, race.effectOn(section, weather).tierTimes, weather),
      slip: race.canSlip(section, weather) ? race.slipChance(rough, callKey) : 0,
    };
  }

  // 走者の見込み（oddsOf の戻り値）→ 秒の平均 { tiers：役のぶん, slip：アクシデントのぶん }
  function expectedSecs({ tiers, slip }) {
    return {
      tiers: sum(tiers.map(({ tier, prob }) => prob * tier.sec)),
      slip: slip * Dopa.util.average(Dopa.config.race.accident.sec),
    };
  }

  // アクシデントの長さの差（自分 − 相手）が limit 秒以下になる確率。slip は起きる見込み
  function slipDiffAtMost(limit, mine, theirs) {
    const [min, max] = Dopa.config.race.accident.sec;
    const count = max - min + 1;
    const lengthAtMost = (sec) => Dopa.util.clamp((Math.floor(sec) - min + 1) / count, 0, 1); // 長さが sec 以下になる割合
    let chance = (1 - mine) * (1 - theirs) * (limit >= 0 ? 1 : 0);
    if (mine > 0) chance += mine * (1 - theirs) * lengthAtMost(limit);
    if (theirs > 0) chance += (1 - mine) * theirs * (1 - lengthAtMost(Math.ceil(-limit) - 1));
    if (mine > 0 && theirs > 0) {
      let both = 0;
      for (let sec = min; sec <= max; sec += 1) both += lengthAtMost(limit + sec);
      chance += (mine * theirs * both) / count;
    }
    return chance;
  }

  // この区間のタイムの差（自分 − ライバル）が limit 秒以下になる確率。lead：見えている強さの差（自分 − ライバル）。
  // theirs は rivalOdds の戻り値
  function diffAtMost(limit, section, lead, mine, theirs) {
    let chance = 0;
    for (const a of mine.tiers) {
      for (const b of theirs.tiers) {
        for (const { sec, prob } of theirs.fasters) {
          const rest = limit + section.secPerPoint * lead - a.tier.sec + b.tier.sec - sec;
          chance += a.prob * b.prob * prob * slipDiffAtMost(rest, mine.slip, theirs.slip);
        }
      }
    }
    return Dopa.util.clamp(chance, 0, 1); // 足す順による小数の誤差のぶん
  }

  // 相手の走者の見込み → oddsOf の形に、役とアクシデントのほかに速くなる秒 fasters [{ sec, prob }] を足したもの。
  // fasters は、強さ合わせの paceSec に、得意な天候の秒（likeOdds。得意なら速い・ほかは 0秒の2通り。平均の秒にすると、％がずれる）を足したもの。声なし・ライバルの本番力で、悪路は、見えている強さから見込んだもの（本当の悪路は使わない）
  function rivalOdds(section, weather, strength) {
    const { nerve, rough, paceSec } = Dopa.config.race.rivals;
    const fasters = likeOdds(weather).map(({ sec, prob }) => ({ sec: paceSec + sec, prob }));
    return { ...oddsOf(section, weather, { nerve, rough: rough.base + rough.pull * (strength - rough.base) }, null), fasters };
  }

  // 走者の見込み mine で、シード圏（race.seedRank 位以内）で1区を終える確率。faster：ほかに速くなる秒数（得意な天候）。自分の役ごとに、自分より速い校の数の分布を1校ずつ足して作る。
  // rivals：[{ lead, odds }]（15校）。同じ秒なら自分が上なので、速い校だけを数える。1区だけのもの（秒差がまだない）
  function seedChance(section, mine, rivals, faster) {
    const { seedRank } = Dopa.config.race;
    return sum(mine.tiers.filter((own) => own.prob > 0).map((own) => {
      let counts = [1]; // counts[n] ＝ 自分より速い校が n 校の確率（シード圏に入る n だけを持つ）
      for (const { lead, odds } of rivals) {
        const ahead = 1 - diffAtMost(faster, section, lead, { tiers: [{ tier: own.tier, prob: 1 }], slip: mine.slip }, odds);
        const next = [...counts, 0].map((p, n) => p * (1 - ahead) + (n > 0 ? counts[n - 1] * ahead : 0));
        counts = next.slice(0, seedRank);
      }
      return own.prob * sum(counts);
    }));
  }

  // 理由の key。上から見て、最初に当てはまるもの。best はおすすめの札、plain は声をかけないときの見込み、all は3枚の見込み。
  // いない相手の見込み（null）は 0 と同じに数える。chase と guard は、その見込みが3枚の中でいちばんよく、3枚とも同じではないときだけ（ほかの札の数と食い違わないように）
  function reasonKey(best, plain, all, isSure) {
    if (isSure) return 'sure'; // 快走以上が、かならず出る
    if (best.slip !== null && best.slip < plain.slip) return 'slip';
    const [chase, guard] = [best.pass - plain.pass + (best.top8 - plain.top8), plain.passed - best.passed];
    const isTop = (worth) => all.every((c) => worth(c) <= worth(best)) && all.some((c) => worth(c) < worth(best));
    const leads = isTop((c) => c.pass + c.top8);
    const holds = isTop((c) => -c.passed);
    if (chase > 0 && leads && (chase >= guard || !holds)) return 'chase';
    if (guard > 0 && holds) return 'guard';
    return chase > 0 || guard > 0 ? 'both' : 'even';
  }

  // 次の区間（i 番目）の、札3枚と、声をかけないときの見込み → { choices, plain }。
  // ahead・behind は view.race のもの（すぐ前・すぐ後ろの校と、いまの秒差）
  function viewChoices(day, members, strengths, i, ahead, behind) {
    const section = sectionsOf()[i];
    const weather = day.weather[section.leg];
    const { abilities } = byId(members, day.lineup[i]);
    const faster = likeSec(day.likes[day.lineup[i]], weather);
    const slips = race.canSlip(section, weather);
    const against = (value) => ({ lead: strengths.mine - value, odds: rivalOdds(section, weather, value) });
    const [front, back] = [ahead, behind].map((near) => near && { gapSec: near.gapSec, ...against(strengths.rivals[day.rivals.findIndex((r) => r.name === near.name)]) });
    const all = i === 0 ? strengths.rivals.map(against) : null; // 1区の前は、順位がない
    const outlook = (mine) => ({
      // 同じ秒なら自分が上なので、前には追いつけば抜いたことに、後ろには追いつかれただけなら抜かれていないことになる
      pass: front && percentOf(diffAtMost(faster - front.gapSec, section, front.lead, mine, front.odds)),
      passed: back && percentOf(1 - diffAtMost(faster + back.gapSec, section, back.lead, mine, back.odds)),
      top8: all && percentOf(seedChance(section, mine, all, faster)),
      slip: slips ? percentOf(mine.slip) : null,
    });
    const plain = outlook(oddsOf(section, weather, abilities, null));
    const cards = day.hand.map((key) => {
      const mine = oddsOf(section, weather, abilities, key);
      const shown = outlook(mine);
      return {
        shown,
        kind: Dopa.util.find(Dopa.config.call.kinds, key),
        score: shown.top8 + shown.pass - shown.passed, // ない見込み（null）は 0 と同じ
        sec: sum(Object.values(expectedSecs(mine))),
        isSure: mine.tiers.every(({ tier, prob }) => prob === 0 || tier.sec < 0),
      };
    });

    // おすすめ：抜く見込み − 抜かれる見込み（1区は、シード圏の見込み）がいちばん大きい札。
    // それと adviceMargin より差がない札どうしなら、平均の秒がいちばん速い札（同じなら左）
    const top = Math.max(...cards.map((c) => c.score));
    const best = cards.filter((c) => top - c.score <= Dopa.config.call.adviceMargin).reduce((a, b) => (b.sec < a.sec ? b : a));
    return {
      choices: cards.map((c) => ({
        call: c.kind.key,
        label: c.kind.label,
        rare: c.kind.rare,
        ...c.shown,
        best: c === best,
        reason: c === best ? { key: reasonKey(c.shown, plain, cards.map((x) => x.shown), c.isSure), section: Dopa.member.viewSection(section) } : null,
      })),
      plain,
    };
  }

  // 選びの材料 → { field, ours, choices, plain }。rivalFits は race.rivalFits の戻り値。なければ（相手の強さが分からないので）材料は空
  function viewMaterials(day, members, schoolName, rivalFits, ahead, behind) {
    const none = { choices: [], plain: null };
    if (!rivalFits) return { field: null, ours: [], ...none };
    const n = day.calls.length;
    const strengths = sectionsOf().map((_, i) => strengthsAt(day, members, rivalFits, i));
    return {
      field: race.isDone(day) ? null : viewField(day, schoolName, strengths[n], n),
      ours: sectionsOf().map((s, i) => ({ section: s.no, memberId: day.lineup[i], value: strengths[i].mine, rank: Dopa.util.rankOf(strengths[i].mine), order: strengths[i].order })),
      ...(day.hand ? viewChoices(day, members, strengths[n], n, ahead, behind) : none),
    };
  }

  // view.race の全部。rivalFits：ライバルの区間ごとの適性（race.rivalFits の戻り値）。省いたら、選びの材料（field・ours・choices・plain）だけ空
  race.viewRace = function (day, members, schoolName, rivalFits = null) {
    const runs = race.viewRuns(day, members);
    const n = runs.length;
    const done = race.isDone(day);
    const standings = race.viewStandings(day, runs, schoolName);
    const last = n ? runs[n - 1] : null;
    const neighbor = (offset) => {
      const at = standings ? standings.findIndex((t) => t.isMine) : -1;
      const team = at < 0 ? undefined : standings[at + offset];
      return team ? { name: team.name, gapSec: Math.abs(team.total - standings[at].total) } : null;
    };
    const handoffsLost = race.viewHandoffsLost(day, runs);
    const next = done ? null : sectionsOf()[n].no;
    const [ahead, behind] = [neighbor(-1), neighbor(1)];
    return {
      done,
      sections: race.viewSections(),
      lineup: day.lineup.map((id, i) => {
        const m = byId(members, id);
        return { section: sectionsOf()[i].no, memberId: id, name: m.name, grade: m.grade };
      }),
      next,
      nextHandoffLost: handoffsLost.includes(next),
      handoff: viewHandoff(day, runs),
      massStart: viewMassStart(day, runs, schoolName),
      dealsLeft: race.dealsLeft(day),
      dealsMax: Dopa.config.call.deals,
      calls: Dopa.config.call.kinds.map(({ key, label, note, rare }) => ({ key, label, note, rare })),
      runs,
      rank: last ? last.rankAfter : null,
      leaderGap: last ? last.gapAfter : null,
      ahead,
      behind,
      ...viewMaterials(day, members, schoolName, rivalFits, ahead, behind),
      standings,
      rankHistory: runs.map((r) => r.rankAfter),
      legs: race.viewLegs(day, runs),
      handoffsLost,
      weather: viewWeathers(day),
      nextSlip: viewNextSlip(day, members, n),
      accidents: race.viewAccidents(day, runs, schoolName),
      swap: viewSwapOptions(day, members),
      advice: viewAdvice(day, members),
      swaps: day.swaps.map((s) => viewSwap(s, members)),
    };
  };

  // =========================================================================
  // 見せる形：結果（docs/api.md 7節 result）。8区間を走り終えてから呼ぶ
  // =========================================================================

  // 悔いの1区間：部員どうし（28通り）→ 走った部員と走れる補欠、の順に全部試し、いちばん速い1つ。
  // 天候・当日の出来・アクシデントの数・ライバルのタイムはそのまま、声の札は区間に付いたまま、入れ替えた先の区間の決まりで計算し直す。
  // 1秒も速くならなければ null
  race.regret = function (day, members) {
    const sections = sectionsOf();
    const runners = day.lineup.map((id) => byId(members, id));
    const bench = benchOf(day, members).sort(compareId);
    const timeOf = (person, i) => performIn(day, person, i).time;
    const times = runners.map(timeOf);

    let best = null;
    const consider = (gainSec, kind, i, person, j) => {
      if (gainSec > 0 && (!best || gainSec > best.gainSec)) best = { gainSec, kind, i, person, j };
    };
    for (let i = 0; i < sections.length; i += 1) {
      for (let j = i + 1; j < sections.length; j += 1) {
        consider(times[i] + times[j] - timeOf(runners[j], i) - timeOf(runners[i], j), 'swap', i, runners[j], j);
      }
    }
    for (let i = 0; i < sections.length; i += 1) {
      for (const person of bench) consider(times[i] - timeOf(person, i), 'bench', i, person, null);
    }
    if (!best) return null;

    const rivals = rivalTotals(day, 0, sections.length);
    const total = sum(times);
    const actual = race.rankAmong(total, rivals);
    const rank = race.rankAmong(total - best.gainSec, rivals);
    let reach = null;
    if (rank === 1 && actual !== 1) reach = 'win';
    else if (race.isSeeded(rank) && !race.isSeeded(actual)) reach = 'seed';
    const a = runners[best.i];
    return {
      kind: best.kind,
      a: { section: sections[best.i].no, memberId: a.id, name: a.name },
      b: { section: best.j === null ? null : sections[best.j].no, memberId: best.person.id, name: best.person.name },
      gainSec: best.gainSec,
      rank,
      reach,
      avoided: avoidedBy(day, runners, best),
    };
  };

  // 入れ替え（regret の best）でなくなるアクシデント → { name, label, sec }（転ばずに済む部員と、実際に起きたもの）。
  // 動く部員のだれか1人でも、入れ替えた先で転ぶなら「転倒がなく」とは言えないので null。2つともなくなるなら、長いほう
  function avoidedBy(day, runners, { i, person, j }) {
    const accidentOf = (who, at) => performIn(day, who, at).accident;
    if (accidentOf(person, i) || (j !== null && accidentOf(runners[i], j))) return null;
    const gone = [i, j].filter((at) => at !== null).map((at) => ({ name: runners[at].name, ...accidentOf(runners[at], at) }));
    const longest = gone.filter((a) => a.sec).sort((a, b) => b.sec - a.sec)[0];
    return longest ? { name: longest.name, label: longest.label, sec: longest.sec } : null;
  }

  // view.result のうち、大会だけで決まるもの（isLastYear・newBestRank・honors・graduates は season.js が足す）
  race.viewResult = function (day, members) {
    const times = race.viewRuns(day, members).map((r) => r.time);
    const { total, rank } = placeOf(day, times, 0, times.length);
    return { rank, total, seeded: race.isSeeded(rank), won: rank === 1, regret: race.regret(day, members) };
  };

  Dopa.race = race;
})(typeof globalThis !== 'undefined' ? globalThis : this);
