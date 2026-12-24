'use strict';
// 予選会と大会（企画書5節「本番のスピン」「声かけ」、6節「大会」）。Dopa.race。
// 数値は config の qualifier・race・call から読む。役の抽選は Dopa.slot、適性は Dopa.member.fit。
//
// 2つに分かれている：
// (1) 中の計算。まだ見せてはいけない値（docs/api.md 7節の表）を扱う
// (2) 見せる形の作り手（名前が view で始まるもの、qualify、qualifyChance、regret、run の events）。
//     docs/api.md 6・7節の形をそのまま返し、走り終えた区間の値しか入れない
//
// 大会の中の値（day）。start が作り、run が進める。JSON にできる素の値だけ。state に入れてよいが、画面には渡さない：
//   { lineup, calls, forms, rivals, records }
//     lineup：1区から順に部員の id。calls：走り終えた区間の声かけ（なしは null。長さ＝走り終えた区間の数）
//     forms：部員の id → 当日の出来（0以上1未満。補欠も）。rivals：[{ name, times: [8区間の秒] }]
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

  // 走れる部員のうち、総合の上位8人の平均。中の値。
  // everyone：故障中の部員も数える（秋の練習が終わるまで。いまの故障は、秋までに治る）
  race.qualifierScore = function (members, everyone) {
    const totals = members.filter((m) => everyone || Dopa.member.canRun(m)).map(Dopa.member.total);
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

  // いまの部員のままなら突破できる見込み（1〜99 の整数、%）。everyone は qualifierScore と同じ
  race.qualifyChance = function (members, everyone) {
    const cfg = Dopa.config.qualifier;
    const chance = Dopa.util.normalCdf((race.qualifierScore(members, everyone) - cfg.line) / cfg.spread);
    return Dopa.util.clamp(Math.round(chance * 100), cfg.chanceRange[0], cfg.chanceRange[1]);
  };

  // =========================================================================
  // 区間のタイム（自分の大学・ライバル・記録の最初の値・悔い・見込みの、すべてがここを通る）
  // =========================================================================

  // 基準のタイム − 係数 ×（適性 − 50）＋ 役の秒数。整数の秒に丸める
  race.sectionTime = function (section, fit, tierSec) {
    return Math.round(section.baseSec - section.secPerPoint * (fit - Dopa.config.race.baseFit) + tierSec);
  };

  // 部員1人が1区間を走る → { tier, time }。form は当日の出来、callKey は声かけ（なしは null）
  race.perform = function (section, person, form, callKey) {
    const tier = Dopa.slot.raceTier(form, person.abilities.nerve, callKey);
    return { tier, time: race.sectionTime(section, Dopa.member.fit(person, section), tier.sec) };
  };

  // 記録の最初の値（1区から順に。秒）
  race.firstRecords = function () {
    const cfg = Dopa.config.race;
    const tier = Dopa.util.find(cfg.tiers, cfg.firstRecord.tier);
    return cfg.sections.map((section) => race.sectionTime(section, cfg.firstRecord.fit, tier.sec));
  };

  // =========================================================================
  // 大会の前に決まっているもの（並べ方と声かけに影響されない）
  // =========================================================================

  // ライバル15校。中の値：{ name, power, fits, tiers, times }。校ごとに別の流れから、いつも同じ数を同じ順に引く
  race.drawRivals = function (seed, year) {
    const cfg = Dopa.config.race;
    return Dopa.names.rivals.slice(0, cfg.rivals.count).map((name, i) => {
      const rng = Dopa.rng.stream(seed, 'rival', year, i);
      const power = cfg.rivals.weakest + cfg.rivals.step * i + rng.normal(0, cfg.rivals.yearSpread);
      const fits = cfg.sections.map(() => power + rng.normal(0, cfg.rivals.sectionSpread));
      const tiers = cfg.sections.map(() => Dopa.slot.raceTier(rng.next(), cfg.rivals.nerve, null));
      const times = cfg.sections.map((section, s) => race.sectionTime(section, fits[s], tiers[s].sec));
      return { name, power, fits, tiers: tiers.map((t) => t.key), times };
    });
  };

  // 当日の出来：部員ごとに0以上1未満の数1つ（補欠も）
  race.drawForms = function (seed, year, members) {
    const forms = {};
    for (const m of members) forms[m.id] = Dopa.rng.stream(seed, 'form', year, m.id).next();
    return forms;
  };

  // 区間エントリーを決めたあとの、大会の始まり → day。
  // options：{ seed, year, members, lineup, records }。records は区間の記録（秒）を1区から順に。null の所は最初の値
  race.start = function (options) {
    const { seed, year, members, lineup, records } = options;
    return {
      lineup: lineup.slice(),
      calls: [],
      forms: race.drawForms(seed, year, members),
      rivals: race.drawRivals(seed, year).map((r) => ({ name: r.name, times: r.times })),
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
    return day.rivals.map((r) => sum(r.times.slice(from, to)));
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

  race.callsLeft = function (day) {
    return Dopa.config.call.max - day.calls.filter((c) => c !== null).length;
  };

  // 次の1区間を走る（声かけは config.call.kinds の key か null。出せるかどうかは呼ぶ側が先に見る）。
  // → { day, events }。渡された day は書き換えない。events は docs/api.md 6節の順
  race.run = function (day, members, callKey) {
    const next = Object.assign({}, day, { calls: day.calls.concat([callKey]) });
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
    if (run.isRecord) events.push({ type: 'sectionRecord', section: run.section, time: run.time, previous: day.records[n - 1] });
    const { leg } = sectionsOf()[n - 1];
    const finished = race.viewLegs(next, runs)[leg];
    if (finished) events.push({ type: 'legFinished', leg, rank: finished.rank, won: finished.won });
    const lost = race.viewHandoffsLost(runs);
    if (lost.includes(run.section + 1)) events.push({ type: 'handoffLost', section: run.section + 1 });
    if (race.isDone(next)) events.push({ type: 'raceFinished', rank: run.rankAfter, seeded: race.isSeeded(run.rankAfter), won: run.rankAfter === 1 });
    return { day: next, events };
  };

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

  // 走れる部員の id → 区間ごとの { value, rank, sec }。sec は適性50との差の見込み（負が速い。役は入れない）
  race.viewFits = function (members) {
    const out = {};
    for (const m of members.filter(Dopa.member.canRun)) {
      out[m.id] = sectionsOf().map((section) => {
        const fit = Dopa.member.fit(m, section);
        return { value: Dopa.util.show(fit), rank: Dopa.util.rankOf(fit), sec: race.sectionTime(section, fit, 0) - section.baseSec };
      });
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
  // いまの弱点（企画書3節「いまの弱点」）
  // =========================================================================

  // 部員たちの弱点の区間（config.race.sections のうちのもの）。伸びしろの大きい順に、0〜recruit.weak.max つ。
  // 伸びしろ＝ いまの最良の並びの合計 −（その区間に、向く型の「部員なみの選手」を1人置き、残りをいまの部員で最良に並べた合計）。
  // 故障中の部員も数える。使うのは部員の能力だけ（ライバルの力や、開いていない素質は使わない）
  race.weakSections = function (members) {
    const { util, member, config } = Dopa;
    const { max, secondFrom } = config.recruit.weak;
    const sections = sectionsOf();
    // 適性50・好走との差の秒（50 の分はどの並びでも同じなので、引かない）
    const secOf = (abilities, section) => -section.secPerPoint * member.fit({ abilities }, section);
    const best = members.reduce((table, m) => util.addPerson(table, sections.map((s) => secOf(m.abilities, s))).best, util.emptyBest(sections.length));
    const all = best.length - 1;

    const total = util.average(members.map(member.total));
    const rookies = config.member.types.map((type) => ({ suits: member.suitSections(type), abilities: member.typical(type, total) }));
    const gains = sections.map((section, i) => {
      const put = Math.min(...rookies.filter((r) => r.suits.includes(section)).map((r) => secOf(r.abilities, section)));
      // 足す順による小数の誤差を落とす（同じ伸びしろの区間を、番号の順にするため。ゲームの数値ではない）
      return { section, sec: util.round(best[all] - (put + best[all ^ (1 << i)]), 6) };
    });
    gains.sort((a, b) => b.sec - a.sec || a.section.no - b.section.no);
    return gains.filter((g) => g.sec > 0 && (g === gains[0] || g.sec >= gains[0].sec * secondFrom)).slice(0, max).map((g) => g.section);
  };

  // =========================================================================
  // 見せる形：本番（docs/api.md 7節 race）。走り終えた区間の値だけを読む
  // =========================================================================

  // 走り終えた区間の Run
  race.viewRuns = function (day, members) {
    const times = [];
    return day.calls.map((call, i) => {
      const section = sectionsOf()[i];
      const person = byId(members, day.lineup[i]);
      const { tier, time } = race.perform(section, person, day.forms[person.id], call);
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
        tier: tier.key,
        tierLabel: tier.label,
        tierSec: tier.sec,
        time,
        sectionRank,
        isPrize,
        isRecord: isPrize && time < day.records[i],
        rankAfter: place.rank,
        gapAfter: place.gap,
      };
    });
  };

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

  // 襷がつながらず、繰り上げスタートになる区間（まだ走っていない、次の区間も入る）
  race.viewHandoffsLost = function (runs) {
    const cfg = Dopa.config.race;
    return runs
      .filter((r) => r.gapAfter >= cfg.handoff.limitSec)
      .map((r) => r.section + 1)
      .filter((no) => no <= cfg.sections.length && !cfg.handoff.exemptSections.includes(no));
  };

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

  // view.race の全部
  race.viewRace = function (day, members, schoolName) {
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
    const handoffsLost = race.viewHandoffsLost(runs);
    const next = done ? null : sectionsOf()[n].no;
    return {
      done,
      sections: race.viewSections(),
      lineup: day.lineup.map((id, i) => {
        const m = byId(members, id);
        return { section: sectionsOf()[i].no, memberId: id, name: m.name, grade: m.grade };
      }),
      next,
      nextHandoffLost: handoffsLost.includes(next),
      callsLeft: race.callsLeft(day),
      callsMax: Dopa.config.call.max,
      calls: Dopa.config.call.kinds.map((c) => ({ key: c.key, label: c.label, note: c.note })),
      runs,
      rank: last ? last.rankAfter : null,
      leaderGap: last ? last.gapAfter : null,
      ahead: neighbor(-1),
      behind: neighbor(1),
      standings,
      rankHistory: runs.map((r) => r.rankAfter),
      legs: race.viewLegs(day, runs),
      handoffsLost,
    };
  };

  // =========================================================================
  // 見せる形：結果（docs/api.md 7節 result）。8区間を走り終えてから呼ぶ
  // =========================================================================

  // 悔いの1区間：部員どうし（28通り）→ 走った部員と走れる補欠、の順に全部試し、いちばん速い1つ。
  // 当日の出来とライバルのタイムはそのまま、声かけは区間に付いたまま。1秒も速くならなければ null
  race.regret = function (day, members) {
    const sections = sectionsOf();
    const runners = day.lineup.map((id) => byId(members, id));
    const bench = members.filter((m) => Dopa.member.canRun(m) && !day.lineup.includes(m.id)).sort(compareId);
    const timeOf = (person, i) => race.perform(sections[i], person, day.forms[person.id], day.calls[i]).time;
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
    };
  };

  // view.result のうち、大会だけで決まるもの（isLastYear・newBestRank・graduates は season.js が足す）
  race.viewResult = function (day, members) {
    const times = race.viewRuns(day, members).map((r) => r.time);
    const { total, rank } = placeOf(day, times, 0, times.length);
    return { rank, total, seeded: race.isSeeded(rank), won: rank === 1, regret: race.regret(day, members) };
  };

  Dopa.race = race;
})(typeof globalThis !== 'undefined' ? globalThis : this);
