'use strict';
// 保存の形と、周回で残るもの（docs/api.md 8節、企画書7節）。Dopa.save。
// localStorage には触らない（読み書きは UI 側で try/catch に包む。CLAUDE.md）。
//
// 保存は1つの文字列。中身は { format, profile, run }：
//   profile：周回で残るもの（評判、記録、名鑑）。run：途中の契約（毎年の春の state）か null
// 読むときは「確かめてから使う」。profile は壊れた項目だけを直すか捨て、run は1か所でもおかしければ全部捨てる
// （run は途中から直すと、契約の途中で止まるおそれがあるため）。
// ただし、1つ前の版の run（改造の段2まで）は、読み替えて続けられる（下の upgraded）

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const save = {};

  const FORMAT = 2; // 保存データの形の版。読めない版は broken にする（1：能力が「上り・下り」だったときのもの）

  // =========================================================================
  // 形の確かめ：値が正しい形なら true を返す関数を作る小道具
  // =========================================================================

  const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const whole = (min, max = Number.MAX_SAFE_INTEGER) => (v) => Number.isInteger(v) && v >= min && v <= max;
  const real = (min, max) => (v) => typeof v === 'number' && v >= min && v <= max; // NaN はどちらの比較でも false
  const same = (value) => (v) => v === value;
  const text = (v) => typeof v === 'string' && v.trim() !== '';
  const flag = (v) => typeof v === 'boolean';
  const orNull = (test) => (v) => v === null || test(v);
  const keyIn = (list) => (v) => list.some((item) => item.key === v);
  const listOf = (test, size) => (v) => Array.isArray(v) && (size === undefined || v.length === size) && v.every(test);
  const shape = (tests) => (v) => isObject(v) && Object.keys(tests).every((key) => tests[key](v[key]));
  const unique = (list) => new Set(list).size === list.length;

  // profile と run の両方に出てくるもの
  function commonForms() {
    const { race, contract, member, school, modes, ranks } = Dopa.config;
    const prize = shape({
      year: whole(1, contract.years),
      section: whole(1, race.sections.length),
      time: whole(1),
      isRecord: flag,
      weather: (v) => v === undefined || keyIn(race.weathers)(v), // 改造の段1で保存した区間賞にはない
    });
    const schoolForm = shape({ name: text, color: keyIn(school.colors) });
    return {
      teamRank: whole(1, race.rivals.count + 1), // 大会の順位
      prize,
      school: schoolForm,
      record: shape({ time: whole(1), holder: shape({ name: text, school: text }) }),
      alumnus: shape({
        id: text,
        name: text,
        school: schoolForm,
        mode: keyIn(modes),
        type: shape({ key: keyIn(member.types), label: text }),
        total: whole(member.range[0], member.range[1]),
        rank: (v) => ranks.some((r) => r.rank === v),
        prizes: (v) => listOf(prize)(v) && v.length > 0, // 名鑑に入るのは、区間賞のある部員だけ
      }),
    };
  }

  // 続きから遊べる run か（毎年の春の state。形は season.js の先頭）
  function isRun(run) {
    const { contract, member, recruit, train, money, prestige, modes, race } = Dopa.config;
    const form = commonForms();
    const reputation = real(prestige.range[0], prestige.range[1]);
    const perAbility = (test) => shape(Dopa.member.perAbility(() => test));
    const person = {
      id: text,
      name: text,
      type: keyIn(member.types),
      read: keyIn(member.tiers.flatMap((t) => t.reads)),
      pace: keyIn(member.paces),
      abilities: perAbility(real(member.range[0], member.range[1])),
      delta: perAbility(Number.isInteger),
      rest: whole(0, train.injury.restTurns),
      prizes: listOf(form.prize),
    };
    const year = shape({
      year: whole(1, contract.years),
      exempt: flag,
      qualifier: orNull(shape({ passed: flag, marginSec: Number.isInteger })),
      ran: flag,
      rank: orNull(form.teamRank),
      outRank: orNull(form.teamRank),
      backRank: orNull(form.teamRank),
      seeded: flag,
      won: flag,
      prizes: whole(0),
      records: whole(0),
      handoffsLost: whole(0),
      prestige: shape({ before: reputation, after: reputation }),
      income: whole(0), // 途中の契約の年なので、次の春がある
      spared: flag,
    });
    const ok = shape({
      v: same(Dopa.season.FORMAT),
      seed: whole(0),
      mode: keyIn(modes),
      school: form.school,
      prestige: reputation,
      prestigeStart: reputation,
      carryBest: orNull(form.teamRank),
      records: listOf(orNull(form.record), race.sections.length),
      phase: same('recruit'),
      year: whole(1, contract.years),
      exempt: flag,
      failStreak: whole(0), // 評判で続投した年のあとは dismissFails 以上のこともある
      members: listOf(shape(Object.assign({ grade: whole(2, member.grades) }, person)), (member.grades - 1) * member.perGrade),
      candidates: listOf(shape(Object.assign({ grade: same(1), index: whole(0) }, person)), recruit.candidates),
      money: whole(0),
      sponsors: whole(money.sponsor.range[0], money.sponsor.range[1]),
      menus: (v) => isObject(v) && Object.values(v).every(whole(1, race.sections.length)),
      train: shape({ done: same(0), base: same(null), last: same(null), teamDelta: perAbility(Number.isInteger) }),
      qualifier: same(null),
      lastLineup: orNull(listOf(text, race.sections.length)),
      lastRanks: orNull(listOf(form.teamRank, race.sections.length)),
      day: same(null),
      history: listOf(year),
      alumni: listOf(form.alumnus),
      ending: same(null),
    })(run);
    if (!ok) return false;

    // 項目どうしのつじつま
    const { history, members, candidates, lastLineup, lastRanks } = run;
    const last = history[history.length - 1];
    const ranYears = history.map((y) => y.ran);
    return (
      history.length === run.year - 1 &&
      history.every((y, i) => y.year === i + 1 && [y.rank, y.outRank, y.backRank].every((r) => (r !== null) === y.ran)) &&
      run.exempt === (last ? last.seeded : false) &&
      history.every((y, i) => y.prestige.before === (i ? history[i - 1].prestige.after : run.prestigeStart) && !(y.spared && y.ran)) &&
      run.prestige === (last ? last.prestige.after : run.prestigeStart) &&
      run.failStreak === history.length - (ranYears.lastIndexOf(true) + 1) &&
      members.every((m, i) => m.grade === member.grades - Math.floor(i / member.perGrade)) && // 学年の高い順に、3人ずつ
      candidates.every((c, i) => c.index === i) &&
      unique([...members, ...candidates].map((m) => m.id)) &&
      Object.keys(run.menus).every((id) => members.some((m) => m.id === id)) &&
      (lastLineup === null) === !(last && last.ran) &&
      (lastLineup === null || isLastLineup(lastLineup, members, candidates)) &&
      (lastRanks === null || (lastLineup !== null && lastRanks.filter((r) => r === 1).length === last.prizes)) // 版4 から読んだ年は、並びだけがある
    );
  }

  // 去年の並びとして合うか：重なりがなく、いまいない部員は卒業した人数まで、今年の候補は入っていない
  function isLastLineup(lineup, members, candidates) {
    const has = (list, id) => list.some((m) => m.id === id);
    const gone = lineup.filter((id) => !has(members, id));
    return unique(lineup) && gone.length <= Dopa.config.member.perGrade && !gone.some((id) => has(candidates, id));
  }

  // 続きから遊べる run か、読み替えればそうなる1つ前の版の run → 続きから遊べる run。どちらでもなければ null
  function readRun(raw) {
    if (isRun(raw)) return raw;
    return isObject(raw) && raw.v === OLD_RUN && isObject(raw.train) ? upgraded(raw) : null;
  }

  // 版4（部費と行き先と、毎年の契約更新が入る前。改造の段2まで）→ 版5。ほかにおかしな所があれば null。
  // 4年契約の途中だったものは、年も部員も記録もそのままで、最長10年まで続く。
  // スポンサーと評判は、契約の始まりの数から、終わった年の成績を順に当てて数え直す。部費は、その春の収入だけ。前回の方針（train.policy）は捨てる。
  // 去年の区間順位（lastRanks）は残っていないので null。個人メニュー（menus）は、まだだれも替えていない
  const OLD_RUN = 4;
  function upgraded(raw) {
    const { policy, ...train } = raw.train;
    if (!Array.isArray(raw.history) || !raw.history.every(isObject)) return null;
    const { prestige } = raw;
    const history = raw.history.map((row) => ({ ...row, prestige: { before: prestige, after: prestige }, income: 0, spared: false })); // 仮の数。下で数え直す
    const run = { ...raw, v: Dopa.season.FORMAT, prestigeStart: prestige, history, money: 0, sponsors: Dopa.config.money.sponsor.start, lastRanks: null, menus: {}, train: { ...train, base: null } };
    if (!isRun(run)) return null; // 成績を数える前に、history の形を確かめる
    const start = { prestige, failStreak: 0, rows: [], budget: Dopa.money.budget(run.sponsors, null, prestige) };
    const now = run.history.reduce((before, row) => {
      const failStreak = row.ran ? 0 : before.failStreak + 1;
      const settled = Dopa.season.settleYear({ year: row.year, failStreak, prestige: before.prestige, sponsors: before.budget.sponsors.after }, row);
      return { prestige: settled.prestige.after, failStreak, rows: [...before.rows, Dopa.season.settledRow(row, settled)], budget: settled.budget };
    }, start);
    return { ...run, prestige: now.prestige, history: now.rows, money: now.budget.income, sponsors: now.budget.sponsors.after };
  }

  // =========================================================================
  // 周回で残るもの
  // =========================================================================

  save.emptyProfile = function () {
    return {
      prestige: Dopa.config.prestige.range[0],
      contracts: 0,
      wins: 0,
      bestRank: null,
      records: Dopa.config.race.sections.map(() => null),
      alumni: [],
      lastSeed: null,
    };
  };

  // 名鑑の id：契約の番号と部員の id（部員の id は、契約ごとに同じものが出るため）
  const alumnusId = (contract, memberId) => 'c' + contract + '-' + memberId;
  const contractOfId = (id) => {
    const found = /^c([1-9]\d*)-./.exec(id);
    return found ? Number(found[1]) : 0;
  };

  // 数か、数の文字列（"50"）→ 数。ほかは NaN
  const toNumber = (value) => (typeof value === 'number' ? value : text(value) ? Number(value) : NaN);

  // 確かめた profile の写しを作る → { profile, broken }。どんな値を渡しても例外を投げない。
  // 壊れた項目は、直せるなら直し、直せなければその項目だけ最初の値にする（broken: true）
  function cleanProfile(raw) {
    const empty = save.emptyProfile();
    if (!isObject(raw)) return { profile: empty, broken: true };
    const { range } = Dopa.config.prestige;
    const form = commonForms();
    let broken = false;
    const keep = (value, fixed) => {
      if (fixed !== value) broken = true;
      return fixed;
    };
    // 数えるもの：範囲に収める
    const counted = (value, min, max) => {
      const n = toNumber(value);
      return keep(value, Number.isFinite(n) ? Dopa.util.clamp(Math.floor(n), min, max) : min);
    };
    // 範囲に収めると意味が変わるもの（0位 → 1位 など）：合わなければ捨てる
    const orDrop = (value, test) => keep(value, value === null || !test(toNumber(value)) ? null : toNumber(value));

    const records = Array.isArray(raw.records) ? raw.records : [];
    if (records.length !== empty.records.length) broken = true;
    const profile = {
      prestige: counted(raw.prestige, range[0], range[1]),
      contracts: counted(raw.contracts, 0, Number.MAX_SAFE_INTEGER),
      wins: counted(raw.wins, 0, Number.MAX_SAFE_INTEGER),
      bestRank: orDrop(raw.bestRank, form.teamRank),
      records: empty.records.map((none, i) => {
        const record = records[i] === undefined ? none : records[i];
        return Dopa.util.clone(keep(record, form.record(record) ? record : none));
      }),
      alumni: [],
      lastSeed: orDrop(raw.lastSeed, whole(0)),
    };

    // 名鑑：壊れた1件と、同じ id の2件目を捨てる
    const alumni = Array.isArray(raw.alumni) ? raw.alumni : [];
    const seen = new Set();
    for (const a of alumni) {
      if (!form.alumnus(a) || !contractOfId(a.id) || seen.has(a.id)) continue;
      seen.add(a.id);
      profile.alumni.push(Dopa.util.clone(a));
    }
    if (!Array.isArray(raw.alumni) || profile.alumni.length !== alumni.length) broken = true;
    profile.alumni = profile.alumni.slice(-Dopa.config.storage.maxAlumni);
    // 契約の回数だけが失われても、次に足す id が、残っている名鑑と重ならないようにする
    profile.contracts = keep(profile.contracts, Math.max(profile.contracts, ...profile.alumni.map((a) => contractOfId(a.id))));
    return { profile, broken };
  }

  // 次の契約に渡すもの（create の options.carry）
  save.carry = function (profile) {
    const { prestige, bestRank, records } = cleanProfile(profile).profile;
    return { prestige, bestRank, records };
  };

  // いま保存してよい state（毎年の春、勧誘の画面に着いたとき）なら、その state。ほかは null
  save.checkpoint = function (state) {
    return state && state.phase === 'recruit' ? state : null;
  };

  // 終わった契約の結果を足した、新しい profile。終わっていない契約と、最後に足したのと同じ契約（seed が同じ）では何も足さない
  save.settle = function (profile, state) {
    const next = cleanProfile(profile).profile;
    if (!state || state.phase !== 'contract' || state.seed === next.lastSeed) return next;
    const { wins, bestRank } = Dopa.season.view(state).contract;
    next.contracts += 1;
    next.wins += wins;
    next.prestige = state.prestige; // 次の監督に、契約の終わりの評判をそのまま引き継ぐ
    if (bestRank !== null && (next.bestRank === null || bestRank < next.bestRank)) next.bestRank = bestRank;
    // state.records は、carry で渡した記録か、この契約での区間新
    next.records = next.records.map((mine, i) => {
      const theirs = state.records[i];
      return theirs && (!mine || theirs.time < mine.time) ? Dopa.util.clone(theirs) : mine;
    });
    const added = state.alumni.map((a) => Object.assign({}, a, { id: alumnusId(next.contracts, a.id) }));
    next.alumni = [...next.alumni, ...added].slice(-Dopa.config.storage.maxAlumni);
    next.lastSeed = state.seed;
    return next;
  };

  // =========================================================================
  // 文字列にする・読む
  // =========================================================================

  save.pack = function (data) {
    return JSON.stringify({ format: FORMAT, profile: data.profile, run: data.run || null });
  };

  // → { profile, run, broken }。例外を投げない。broken は、捨てたか直したものが1つでもあれば true（1つ前の版の run を読み替えただけなら false）
  save.unpack = function (packed) {
    if (packed === null || packed === undefined || packed === '') return { profile: save.emptyProfile(), run: null, broken: false };
    let data = null;
    try {
      data = JSON.parse(packed);
    } catch (e) {
      // 下で「壊れている」になる
    }
    if (!isObject(data) || data.format !== FORMAT) return { profile: save.emptyProfile(), run: null, broken: true };
    const { profile, broken } = cleanProfile(data.profile);
    const run = readRun(data.run);
    return { profile, run, broken: broken || (run === null && data.run !== null) };
  };

  // =========================================================================
  // 画面が読む形
  // =========================================================================

  save.profileView = function (profile) {
    const { prestige, contracts, wins, bestRank, records, alumni } = cleanProfile(profile).profile;
    const first = Dopa.race.firstRecords();
    return {
      prestige,
      contracts,
      wins,
      bestRank,
      sections: Dopa.config.race.sections.map(({ no, name }, i) => ({ no, name, time: first[i], holder: null, ...records[i] })),
      alumni: alumni.reverse().map(Dopa.member.viewAlumnus), // 新しい順
      alumniMax: Dopa.config.storage.maxAlumni,
    };
  };

  // 「続きから」の1行。続きがなければ null
  save.runView = function (run) {
    if (!run) return null;
    const { school, mode, year, years, exempt } = Dopa.season.view(run);
    return { school, mode, year, years, exempt };
  };

  Dopa.save = save;
})(typeof globalThis !== 'undefined' ? globalThis : this);
