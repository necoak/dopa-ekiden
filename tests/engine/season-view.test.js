'use strict';
// 画面が読む形（docs/api.md 7節）。項目の名前は文書から写す。
// 大会の中身（順位・区間賞・繰り上げなど）の正しさは race.test.js、契約の終わりは season-contract.test.js。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');
const { step, randomChooser, play, toSummer, at, force } = require('../helpers/season.js');

const Dopa = loadEngineFast();
const { season } = Dopa;
const KEYS = ['speed', 'stamina', 'mountain', 'rough', 'nerve'];
const LABELS = ['スピード', 'スタミナ', '山', '悪路', '本番力'];
const newGame = (over = {}, D = Dopa) => D.season.create({ seed: 1, mode: 'normal', school: { name: '青空大学', color: 'gold' }, ...over });
const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// ---------------------------------------------------------------------------
// 形の突き合わせ。型は、関数（値の検査）・[要素の型]・{ 項目: 型 }・orNull(型)
// ---------------------------------------------------------------------------
const int = (v) => Number.isInteger(v);
const num = (v) => Number.isFinite(v);
const text = (v) => typeof v === 'string' && v.length > 0;
const bool = (v) => typeof v === 'boolean';
const oneOf = (...xs) => (v) => xs.includes(v);
const orNull = (type) => ({ orNull: type });
const mapOf = (type) => ({ mapOf: type });
function check(value, type, path) {
  if (typeof type === 'function') return assert.ok(type(value), `${path}：${JSON.stringify(value)}`);
  if (type.orNull) return value === null ? undefined : check(value, type.orNull, path);
  if (type.mapOf) return Object.entries(value).forEach(([k, v]) => check(v, type.mapOf, `${path}.${k}`));
  if (Array.isArray(type)) {
    assert.ok(Array.isArray(value), path);
    return value.forEach((v, i) => check(v, type[0], `${path}[${i}]`));
  }
  assert.ok(value && typeof value === 'object', path);
  assert.deepEqual(Object.keys(value).sort(), Object.keys(type).sort(), `${path} の項目`);
  return Object.keys(type).forEach((k) => check(value[k], type[k], `${path}.${k}`));
}

const Rank = oneOf('S', 'A', 'B', 'C', 'D', 'E', 'F', 'G');
const Named = { key: text, label: text };
const Ability = { key: oneOf(...KEYS), label: oneOf(...LABELS), value: int, rank: Rank, delta: int };
const Pace = { key: oneOf('genius', 'early', 'normal', 'late', 'lazy'), label: oneOf('天才', '早熟', '凡才', '晩成', 'サボり癖'), note: text };
const Stake = { key: oneOf('small', 'mid', 'big'), label: oneOf('小', '中', '大'), level: oneOf(1, 2, 3) };
const ReadName = { key: oneOf('finished', 'promising', 'steady', 'upside', 'gamble'), label: oneOf('完成型', '大器かも', '堅実', '伸びしろ', '大ばくち') };
const Read = { ...ReadName, stake: Stake, odds: [{ ...Pace, percent: (v) => int(v) && v >= 1 && v <= 100 }] };
const SectionRef = { no: oneOf(1, 2, 3, 4, 5, 6, 7, 8), name: text, short: text };
const Title = {
  key: oneOf(...[1, 2, 3, 4, 5, 6, 7, 8].flatMap((no) => [`section${no}`, `face${no}`]), 'snow', 'rain', 'record', 'all'), label: text,
};
const Like = { key: oneOf('rain', 'snow', 'hot', 'cold'), label: oneOf('雨に強い', '雪に強い', '暑さに強い', '寒さに強い'), mark: oneOf('雨', '雪', '暑', '寒') };
const Last = (v) => v === null || (v.ran === false ? Object.keys(v).length === 1 : check(v, { ran: oneOf(true), section: SectionRef, rank: (r) => int(r) && r >= 1 && r <= 16 }, 'last') === undefined);
const Face = { hair: text, color: text, brow: text, eye: text, mouth: text, extra: orNull(text) };
const Member = { id: text, face: Face, name: text, grade: oneOf(1, 2, 3, 4), sections: [SectionRef], pace: orNull(Pace), read: orNull(Read), total: int, rank: Rank, abilities: [Ability], isNew: bool, injured: bool, canRun: bool, prizes: int, titles: [Title], like: orNull(Like), last: Last };
const Margin = { passed: bool, marginSec: (v) => int(v) && v !== 0 };
const Year = {
  year: int, exempt: bool, qualifier: orNull(Margin), ran: bool, rank: orNull(int), outRank: orNull(int), backRank: orNull(int),
  seeded: bool, won: bool, prizes: int, records: int, handoffsLost: int,
  prestige: { before: int, after: int }, income: orNull(int), spared: bool,
};
const Section = { no: int, name: text, leg: oneOf('out', 'back'), trait: text, short: text, abilities: [Named], secPerPoint: num };
const WeatherKey = oneOf('sunny', 'cold', 'hot', 'rain', 'snow');
const Weather = { key: WeatherKey, label: oneOf('晴れ', '寒い', '暑い', '雨', '雪'), note: text };
const Forecast = {
  key: oneOf('clear', 'chill', 'wet', 'snowy', 'warm'), label: oneOf('冬晴れ', '冷え込み', '雨模様', '雪雲', '季節外れの陽気'), odds: [{ key: WeatherKey, label: text, percent: (v) => int(v) && v >= 1 && v <= 100 }],
};
const Percent = (v) => int(v) && v >= 1 && v <= 60;
const Score = (v) => int(v) && v >= 0 && v <= 100;
const Card = oneOf('push', 'calm', 'water', 'cheer', 'front', 'secret', 'zone');
const Rare = oneOf('normal', 'rare', 'super', 'dopa');
const Outlook = { pass: orNull(Score), passed: orNull(Score), top8: orNull(Score), slip: orNull(Percent) };
const Accident = { key: oneOf('fall', 'stuck'), label: oneOf('転倒', '立ち往生'), sec: (v) => int(v) && v >= 150 && v <= 360 };
const Run = {
  section: int, memberId: text, name: text, grade: int, call: orNull(Card), callSec: orNull(int), tier: text, tierLabel: text, tierSec: int, time: int,
  sectionRank: int, isPrize: bool, isRecord: bool, rankAfter: int, gapAfter: int,
  weather: WeatherKey, accident: orNull(Accident), like: orNull({ key: Like.key, label: Like.label, sec: oneOf(60) }),
};
const Leg = { rank: int, time: int, won: bool };
const Near = orNull({ name: text, gapSec: int });
const School = { name: text, color: text };
const Alumnus = {
  id: text, name: text, school: School, mode: oneOf('normal', 'easy'), sections: [SectionRef], total: int, rank: Rank,
  prizes: [{ year: int, section: int, time: int, isRecord: bool, weather: WeatherKey }], titles: [Title],
};
const Leg4 = oneOf('out', 'back');
const Person = { id: text, name: text };
const Runner = { memberId: text, value: int, rank: Rank };
const ChancePercent = (v) => int(v) && v >= 1 && v <= 99;
const Budget = {
  income: int, items: [{ key: oneOf('base', 'reputation', 'result', 'sponsor'), label: oneOf('大学から', '評判', '今年の成績', 'スポンサー'), amount: int }],
  sponsors: { before: int, after: int, max: oneOf(5) },
};
const Strength = [{ no: int, name: text, short: text, gain: int, weak: bool, runner: Runner, ranking: [Runner] }];
const Grown = { value: Score, rank: Rank };
const PARTS = {
  recruit: {
    pick: int, weak: [SectionRef],
    sections: Strength,
    candidates: [{ index: int, id: text, name: text, sections: [SectionRef], marks: [SectionRef], read: Read, total: int, rank: Rank, like: orNull(Like), face: Face }],
    grid: {
      isLastYear: bool, now: [{ no: int, memberId: text, value: Score, rank: Rank, leaves: bool }],
      members: [{ memberId: text, grade: oneOf(2, 3, 4), leaves: bool, at: orNull(int), now: [Grown], next: orNull([Grown]) }],
      candidates: [{ index: int, next: [Grown], grown: Grown, spread: orNull({ hit: Grown, miss: Grown, percent: (v) => int(v) && v >= 1 && v <= 99 }) }],
    },
  },
  train: {
    sections: Strength,
    done: bool, index: int, count: int,
    places: [{
      key: text, label: text, name: text, cost: int, income: int, effects: [{ ability: oneOf(...KEYS), times: num }], injuryTimes: num,
      jackpot: ChancePercent, sponsors: oneOf(0, 1),
    }],
    grid: [{ memberId: text, grade: oneOf(1, 2, 3, 4), leaves: bool, at: orNull(int), now: [Grown] }],
    menus: [{ memberId: text, own: orNull(int), suggested: { no: int, reason: { key: oneOf('run', 'next', 'near'), section: SectionRef } } }],
    board: orNull({
      place: text, menus: mapOf(int),
      members: [{ memberId: text, section: orNull(int), then: orNull(Grown), next: orNull(Grown), runs: orNull(int), options: [{ no: int, then: Grown, next: orNull(Grown) }] }],
      team: [{ no: int, memberId: text, then: Grown, sec: int }], sec: int, diffSec: int,
      places: [{ key: text, sec: int, sections: [int], order: oneOf(1, 2, 3, null), best: bool, reason: orNull({ key: oneOf('home', 'weak', 'fast', 'save'), section: orNull(SectionRef), place: oneOf('home', 'cross', 'altitude', 'abroad', 'sales', null) }), chance: orNull(ChancePercent) }],
    }),
    reels: [Named],
    last: orNull({
      index: int, place: text, sponsor: orNull({ before: int, after: int }),
      reels: [{ ability: text, tier: text, tierLabel: text, base: int, gain: num }],
      opened: [{ memberId: text, name: text, pace: Pace, mood: oneOf('hit', 'even', 'miss'), read: ReadName, stake: Stake }],
      awakened: [{ memberId: text, name: text, abilities: [text], gain: int }],
      reformed: [{ memberId: text, name: text, pace: Pace }],
      injured: [{ memberId: text, name: text, outForRace: bool }],
      recovered: [{ memberId: text, name: text }],
      members: [{ memberId: text, abilities: [{ key: oneOf(...KEYS), before: int, value: int, rank: Rank, gain: int }], menu: orNull({ section: SectionRef, before: Grown, value: Score, rank: Rank, extraSec: int }) }],
      sections: [{ no: int, memberId: text, before: Grown, value: Score, rank: Rank, sec: int }], sec: int, expected: int, extraSec: int,
    }),
  },
  qualifier: { done: bool, runners: int, result: orNull(Margin), dismissed: bool, isLastYear: bool, graduates: orNull([Member]), budget: orNull(Budget) },
  entry: { sections: [Section], forecast: { out: Forecast, back: Forecast }, fits: mapOf([{ value: int, rank: Rank, sec: int, slip: orNull(Percent) }]), auto: [text], best: [text], unavailable: [text], lit: [text] },
  race: {
    done: bool, sections: [Section], lineup: [{ section: int, memberId: text, name: text, grade: int }], next: orNull(int), nextHandoffLost: bool,
    handoff: { limitSec: oneOf(1200), leftSec: orNull(int), lineSec: orNull(int), counts: bool }, massStart: orNull({ limitSec: oneOf(600), names: [text], mine: bool }),
    dealsLeft: oneOf(0, 1, 2, 3), dealsMax: oneOf(3), calls: [{ key: Card, label: text, note: text, rare: Rare }], runs: [Run], rank: orNull(int), leaderGap: orNull(int),
    ahead: Near, behind: Near,
    field: orNull({ section: int, order: int, rows: [{ order: int, name: text, isMine: bool, value: Score, rank: Rank }] }),
    ours: [{ section: int, memberId: text, value: Score, rank: Rank, order: int }],
    choices: [{ call: Card, label: text, rare: Rare, ...Outlook, best: bool, reason: orNull({ key: oneOf('sure', 'slip', 'chase', 'guard', 'both', 'even'), section: SectionRef }) }],
    plain: orNull(Outlook),
    standings: orNull([{ rank: int, name: text, isMine: bool, total: int, gapSec: int }]), rankHistory: [int],
    legs: { out: orNull(Leg), back: orNull(Leg) }, handoffsLost: [int],
    weather: { out: Weather, back: orNull(Weather) }, nextSlip: orNull({ percent: Percent, calm: Percent }), accidents: [{ section: oneOf(4, 5), name: text, isMine: bool, ...Accident }],
    swap: orNull({ leg: Leg4, bench: [text], sections: [int], fits: mapOf([{ section: int, value: int, rank: Rank, sec: int, slip: orNull(Percent) }]) }),
    swaps: [{ leg: Leg4, section: int, in: Person, out: Person }],
    advice: orNull({ section: int, out: Person, in: Person, sec: (v) => int(v) && v >= 15, slip: orNull({ out: Percent, in: Percent }), like: orNull(Like), reason: { key: oneOf('slip', 'weather', 'like', 'fast'), section: SectionRef } }),
  },
  result: {
    rank: int, total: int, seeded: bool, won: bool, isLastYear: bool, newBestRank: bool,
    regret: orNull({
      kind: oneOf('swap', 'bench'), a: { section: int, memberId: text, name: text }, b: { section: orNull(int), memberId: text, name: text },
      gainSec: int, rank: int, reach: oneOf('win', 'seed', null), avoided: orNull({ name: text, label: Accident.label, sec: Accident.sec }),
    }),
    honors: [{ memberId: text, name: text, section: int, titles: [Title], nerveGain: oneOf(0, 3) }],
    graduates: [Member],
    budget: orNull(Budget),
    menus: orNull({
      sec: int,
      pick: orNull({
        memberId: text, name: text, isOwn: bool, section: SectionRef, from: Grown, to: Grown,
        ran: orNull({ section: SectionRef, rank: int, sec: int }), out: orNull(oneOf('injured', 'bench')),
      }),
    }),
    rookies: [{ memberId: text, name: text, pace: Pace, mood: oneOf('hit', 'even', 'miss') }],
    calls: orNull({ count: int, sec: int }),
  },
  review: {
    verdict: oneOf('renewed', 'spared', 'dismissed'), result: oneOf('failed', 'ran', 'seeded', 'top3', 'won'), rank: orNull(int), reputation: { before: int, delta: int, after: int },
    budget: orNull(Budget), next: orNull({ year: int, left: int, exempt: bool, leaves: [{ memberId: text, name: text, section: orNull(int) }] }),
  },
  contract: {
    ending: oneOf('legend', 'retired', 'dismissed'), endingLabel: text, cleared: bool, years: [Year], bestRank: orNull(int),
    wins: int, seeds: int, prizes: int, records: int, prestige: { before: num, delta: num, after: num }, alumni: [Alumnus],
  },
};
const COMMON = {
  phase: oneOf('recruit', 'train', 'qualifier', 'entry', 'race', 'result', 'review', 'contract'), version: text, raceName: oneOf('初日峠駅伝'), mode: Named, school: School,
  year: oneOf(1, 2, 3, 4, 5, 6, 7, 8, 9, 10), years: oneOf(10), stake: orNull({ key: oneOf('free', 'spare', 'must'), reputation: int }), season: oneOf('spring', 'summer', 'autumn', 'winter', 'newyear'), prestige: num, exempt: bool,
  failStreak: int, members: [Member], team: { abilities: [Ability], total: int, rank: Rank }, money: { amount: int, sponsors: int, sponsorsMax: oneOf(5) }, qualifyChance: orNull(ChancePercent), history: [Year],
};

test('view：いつも入っているものと、局面ごとの部分の項目が api.md 7節のとおり。ほかの局面の部分は null', () => {
  const seen = new Set();
  const nulls = new Set();
  for (let seed = 0; seed < 12; seed += 1) {
    const look = (s) => {
      const v = season.view(s);
      seen.add(s.phase);
      const inside = { result: ['race', 'result'] }[s.phase] || [s.phase];
      const type = { ...COMMON };
      for (const key of Object.keys(PARTS)) type[key] = inside.includes(key) ? PARTS[key] : (x) => x === null;
      check(v, type, `シード${seed} ${s.phase}`);
      assert.deepEqual(JSON.parse(JSON.stringify(v)), v, 'JSON にできる素の値だけ');
      assert.equal(v.members.length, s.phase === 'recruit' ? 9 : 12);
      const order = v.members.map((m) => [4 - m.grade, m.id].join());
      assert.deepEqual(order, order.slice().sort(), '学年の高い順、同じ学年は id の順');
      if (v.result) nulls.add(v.result.regret === null);
    };
    look(play(Dopa, newGame({ seed, mode: seed % 2 ? 'easy' : 'normal' }), { visit: look }));
  }
  assert.equal(seen.size, 8);
  assert.ok(nulls.has(false));
});

test('view の値を書き換えても、state と config は変わらない', () => {
  const config = JSON.stringify(Dopa.config);
  const scribble = (v) => {
    for (const key of Object.keys(v)) {
      if (v[key] && typeof v[key] === 'object') scribble(v[key]);
      v[key] = 'x';
    }
  };
  const look = (s) => {
    const before = JSON.stringify(s);
    scribble(season.view(s));
    assert.equal(JSON.stringify(s), before, s.phase);
  };
  for (const seed of [0, 1, 2]) look(play(Dopa, newGame({ seed }), { visit: look }));
  assert.equal(JSON.stringify(Dopa.config), config);
});

test('lazy（自動プレイ用。読まれた項目だけを作る）でも、読んだ中身は画面の view と全部同じ', () => {
  const seen = new Set();
  for (let seed = 0; seed < 4; seed += 1) {
    play(Dopa, newGame({ seed }), {
      choose: randomChooser(Dopa, seed),
      visit: (s, a, { state }) => {
        seen.add(state.phase);
        const lazy = season.view(state, { lazy: true });
        assert.deepEqual(JSON.parse(JSON.stringify(lazy)), season.view(state));
        assert.equal(lazy.members, lazy.members, '2回読んでも、作るのは1度だけ');
      },
    });
  }
  assert.equal(seen.size, 8);
});

test('season：局面と、次に回す練習の時期', () => {
  const D = loadEngineFast();
  force.pass(D);
  const rows = [];
  const look = (s) => rows.push(D.season.view(s).season);
  play(D, newGame({}, D), { until: at('recruit', 2), visit: look });
  // 勧誘・練習3回・練習の終わり・予選会の前と後・エントリー・本番8回と終わり・結果・契約の更新
  assert.deepEqual(rows, ['spring', 'spring', 'summer', 'autumn', 'autumn', 'autumn', 'autumn', 'winter', ...new Array(11).fill('newyear')]);
  force.fail(D);
  assert.equal(D.season.view(play(D, newGame({}, D))).season, 'newyear', '契約の終わり');
});

test('部員：値は切り捨て、delta は直前の練習で見える数が増えた分、isNew は1年生、総合とランク', () => {
  let s = play(Dopa, newGame({ seed: 3 }), { until: at('train') });
  const before = season.view(s);
  assert.ok(before.members.every((m) => m.abilities.every((a) => a.delta === 0)));
  assert.ok(before.team.abilities.every((a) => a.delta === 0));
  s = step(Dopa, s, { type: 'train', place: 'home' }).state;
  const after = season.view(s);
  after.members.forEach((m, i) => {
    const raw = s.members[i];
    assert.deepEqual(m.abilities.map((a) => [a.key, a.label]), KEYS.map((k, j) => [k, LABELS[j]]));
    assert.deepEqual(m.abilities.map((a) => a.value), KEYS.map((k) => Math.floor(raw.abilities[k])));
    assert.deepEqual(m.abilities.map((a) => a.delta), m.abilities.map((a, j) => a.value - before.members[i].abilities[j].value));
    assert.equal(m.total, Math.floor(avg(KEYS.map((k) => raw.abilities[k]))));
    assert.equal(m.isNew, m.grade === 1);
    assert.equal(m.pace.key, raw.pace);
  });
  // チームは部員全員の平均
  assert.deepEqual(after.team.abilities.map((a) => a.value), KEYS.map((k) => Math.floor(avg(s.members.map((m) => m.abilities[k])))));
  assert.deepEqual(after.team.abilities.map((a) => a.delta), after.team.abilities.map((a, j) => a.value - before.team.abilities[j].value));
  assert.equal(after.team.total, Math.floor(avg(s.members.map((m) => avg(KEYS.map((k) => m.abilities[k]))))));
  assert.ok(after.team.abilities.some((a) => a.delta > 0));
});

test('残っている部員の素質は、説明の1文つきで始めから見える。候補は見立てだけ', () => {
  const seen = new Set();
  for (let seed = 0; seed < 60; seed += 1) {
    const s = newGame({ seed });
    const v = season.view(s);
    v.members.forEach((m, i) => {
      assert.deepEqual([m.pace, m.read], [Dopa.member.viewPace(s.members[i].pace), null], '始めから開いている');
      seen.add(m.pace.key);
    });
    v.recruit.candidates.forEach((c, i) => {
      assert.deepEqual(c.read, Dopa.member.viewRead(s.candidates[i].read));
      seen.add(c.read.key);
    });
  }
  assert.equal(seen.size, 10);
});

// 型は画面に出さない（docs/api.md 7節。D-036）。段1の乗り換えのあいだだけあった項目も、もうない
test('view とイベントに、型と、なくなった項目（type・specialty・stars・openings・候補の pace）がない', () => {
  const gone = /"(specialty|stars|starsMax|starsLabel|openings)":|"type":\{/;
  const keys = Object.keys(Dopa.member.createCandidates({ seed: 1, year: 1, mode: Dopa.config.modes[0], prestige: 0, members: [] })[0]);
  assert.ok(keys.includes('type'), 'state の部員は型を持つ');
  let looked = 0;
  for (let seed = 0; seed < 12; seed += 1) {
    play(Dopa, newGame({ seed }), {
      choose: randomChooser(Dopa, seed),
      visit: (s, a, { state, events }) => {
        const v = season.view(state);
        assert.ok(!gone.test(JSON.stringify([v, events])), state.phase);
        if (v.recruit) assert.ok(v.recruit.candidates.every((c) => !('pace' in c)));
        looked += 1;
      },
    });
  }
  assert.ok(looked > 300 && !('rumor' in Dopa.config.recruit));
});

test('向く区間・いまの弱点・補強の印：marks は sections と weak の重なり（弱点の順）。joined も同じ。1年目の春から出る', () => {
  const nos = (list) => list.map((s) => s.no);
  const suits = { sprint: [2, 3, 6], distance: [2, 7], marathon: [7], mountain: [4], rough: [1, 5, 8] };
  const seen = { both: 0, one: 0, none: 0, first: 0 };
  for (let seed = 0; seed < 40; seed += 1) {
    const look = (s, a, out) => {
      const v = season.view(s);
      s.members.forEach((m, i) => assert.deepEqual(nos(v.members[i].sections), suits[m.type]));
      if (v.contract) v.contract.alumni.forEach((m, i) => assert.deepEqual(nos(m.sections), suits[s.alumni[i].type.key]));
      if (s.phase !== 'recruit') return;
      const { weak, candidates } = v.recruit;
      assert.deepEqual(nos(weak), nos(Dopa.race.weakSections(s.members)));
      assert.ok(weak.length <= 2);
      if (s.year === 1 && weak.length) seen.first += 1;
      const sections = Dopa.race.viewSections();
      for (const c of candidates) {
        assert.deepEqual(nos(c.sections), suits[s.candidates[c.index].type]);
        assert.deepEqual(c.marks, weak.filter((w) => nos(c.sections).includes(w.no)));
        for (const x of [...c.sections, ...weak]) {
          const { no, name, short, trait } = sections[x.no - 1];
          assert.deepEqual(x, { no, name, short });
          assert.equal(trait.split('。')[0], short);
        }
        seen[['none', 'one', 'both'][c.marks.length]] += 1;
      }
      const joined = out.events.find((e) => e.type === 'joined').members;
      const picked = candidates.filter((c) => a.picks.includes(c.index));
      assert.deepEqual(joined.map((m) => [m.id, m.sections, m.marks, m.read]), picked.map((c) => [c.id, c.sections, c.marks, c.read]));
      assert.ok(joined.every((m) => !('pace' in m)), '素質は入れない');
    };
    look(play(Dopa, newGame({ seed }), { choose: randomChooser(Dopa, seed), visit: look }));
  }
  assert.ok(seen.both > 0 && seen.one > 0 && seen.none > 0, JSON.stringify(seen));
  assert.equal(seen.first, 40);
});

test('候補：総合とランクは本当の値で、番号の順のまま', () => {
  let unsorted = 0;
  for (let seed = 0; seed < 100; seed += 1) {
    const s = newGame({ seed, mode: seed % 2 ? 'easy' : 'normal', carry: { prestige: seed } });
    const { candidates } = season.view(s).recruit;
    candidates.forEach((c, i) => {
      const total = avg(KEYS.map((k) => s.candidates[i].abilities[k]));
      assert.deepEqual([c.index, c.id, c.total, c.rank], [i, s.candidates[i].id, Math.floor(total), Dopa.util.rankOf(total)]);
      if (i && c.total > candidates[i - 1].total) unsorted += 1;
    });
  }
  assert.ok(unsorted > 100, '総合の順に並べ替えない');
});

test('練習：次の回・受ける行き先（春と秋は自校だけ、夏は部費の足りるもの）の値段と倍率・部費・直前の結果。3回終わったら、行き先は出さない', () => {
  let s = { ...play(Dopa, newGame(), { until: at('train') }), money: 340 };
  const rows = [];
  const look = () => {
    const { money, train } = season.view(s);
    const { done, index, places, board, last } = train;
    rows.push([done, index, money.amount, money.sponsors, places.map((p) => p.key).join(' '), board && board.places.map((p) => p.key).join(' '), last && last.place, last && last.sponsor]);
  };
  for (const place of ['home', 'sales', 'home']) {
    look();
    if (place === 'sales') {
      // 5つの行き先の中身。先頭は、いつも自校
      const { places } = season.view(s).train;
      assert.deepEqual(places.map((p) => [p.key, p.label, p.name, p.cost, p.income, p.injuryTimes, p.jackpot, p.sponsors]), [
        ['home', '自校', '自校グラウンド', 0, 0, 1, 18, 0],
        ['cross', 'クロカン', 'クロカン合宿', 100, 0, 1, 18, 0],
        ['altitude', '高所', '高所トレ', 100, 0, 2, 18, 0],
        ['abroad', '海外', '海外トレ', 330, 0, 1, 45, 0],
        ['sales', '営業', '営業', 0, 80, 1, 18, 1],
      ]);
      assert.deepEqual(places.map((p) => p.effects), [
        [],
        [{ ability: 'mountain', times: 1.8 }, { ability: 'rough', times: 1.8 }],
        [{ ability: 'stamina', times: 2.2 }, { ability: 'speed', times: 1.6 }],
        KEYS.map((ability) => ({ ability, times: 1.6 })),
        KEYS.map((ability) => ({ ability, times: 0.9 })),
      ]);
    }
    s = step(Dopa, s, { type: 'train', place }).state;
  }
  look();
  const all = 'home cross altitude abroad sales';
  assert.deepEqual(rows, [
    [false, 1, 340, 2, 'home', 'home', null, null],
    [false, 2, 340, 2, all, all, 'home', null],
    [false, 3, 420, 3, 'home', 'home', 'sales', { before: 2, after: 3 }],
    [true, 3, 420, 3, '', null, 'home', null],
  ]);
  const { count, last, reels } = season.view(s).train;
  assert.equal(count, 3);
  assert.equal(last.index, 3);
  assert.deepEqual(reels, KEYS.map((key, i) => ({ key, label: LABELS[i] })));
  // 接待の「大当たり」は、海外だけ 80%。ほかは 45%
  const easy = { ...toSummer(Dopa, newGame({ mode: 'easy' })), money: 340 };
  assert.deepEqual(season.view(easy).train.places.map((p) => p.jackpot), [45, 45, 45, 80, 45]);
});

// ---------------------------------------------------------------------------
// 走れるかどうかと、突破の見込み
// ---------------------------------------------------------------------------

test('秋の練習が終わるまでは、故障中でも全員 canRun: true。終わったあとは、秋に故障した部員だけが false', () => {
  const D = loadEngineFast();
  force.pass(D);
  D.config.train.injury.prob = 0.4;
  const found = { early: 0, spring: 0, out: 0 };
  for (let seed = 0; seed < 10; seed += 1) {
    let autumn = null;
    play(D, newGame({ seed }, D), {
      visit: (s, a, { state, events }) => {
        if (a.type === 'train') autumn = events.filter((e) => e.type === 'injured' && e.outForRace).map((e) => e.memberId);
        const v = D.season.view(state);
        const out = v.members.filter((m) => !m.canRun).map((m) => m.id);
        assert.deepEqual(v.members.filter((m) => m.injured).map((m) => m.id), state.members.filter((m) => m.rest > 0).map((m) => m.id));
        if (state.phase === 'recruit' || (state.phase === 'train' && !v.train.done)) {
          assert.deepEqual(out, []);
          found[state.phase === 'recruit' ? 'spring' : 'early'] += v.members.filter((m) => m.injured).length;
        } else {
          assert.deepEqual(out.sort(), autumn.slice().sort());
          found.out += out.length;
          if (v.entry) {
            assert.deepEqual(v.entry.unavailable.slice().sort(), out);
            assert.deepEqual(Object.keys(v.entry.fits).sort(), v.members.filter((m) => m.canRun).map((m) => m.id).sort());
            assert.ok(v.entry.auto.every((id) => !out.includes(id)));
          }
        }
      },
    });
  }
  assert.ok(found.early > 0 && found.spring > 0 && found.out > 0, JSON.stringify(found));
});

test('突破の見込み：秋の練習が終わるまでは故障中の部員も数え、終わったら走れる部員だけ。免除の年と予選会のあとは null', () => {
  const base = play(Dopa, newGame({ seed: 5 }), { until: (s) => s.train.done === 1 });
  const withStars = (s, done) => ({
    ...s,
    train: { ...s.train, done },
    // 上位の4人（総合62）が故障中、残りは総合52
    members: s.members.map((m, i) => ({ ...m, rest: i < 4 ? 1 : 0, abilities: Object.fromEntries(KEYS.map((k) => [k, i < 4 ? 62 : 52])) })),
  });
  // (57 − 53.5) ÷ 3 ＝ +1.17σ → 88%、(52 − 53.5) ÷ 3 ＝ −0.5σ → 31%
  // 残りの練習で伸びも覚醒も故障もないエンジンなら、いまの力のままの見込みになる
  const still = loadEngineFast();
  for (const t of still.config.reel.tiers) t.growth = [0, 0];
  still.config.train.awakening.prob = 0;
  still.config.train.injury.prob = 0;
  assert.equal(still.season.view(withStars(base, 1)).qualifyChance, 88);
  assert.equal(still.season.view(withStars(base, 2)).qualifyChance, 88);
  // 練習で伸びるぶんだけ高くなる（当たり具合は outlook.test.js）
  assert.ok(season.view(withStars(base, 1)).qualifyChance > season.view(withStars(base, 2)).qualifyChance);
  assert.ok(season.view(withStars(base, 2)).qualifyChance > 88);
  assert.equal(season.view(withStars(base, 3)).qualifyChance, 31);
  assert.equal(season.view({ ...withStars(base, 3), phase: 'qualifier' }).qualifyChance, 31);
  assert.equal(season.view({ ...withStars(base, 1), exempt: true }).qualifyChance, null);

  const D = loadEngineFast();
  force.pass(D);
  play(D, newGame({}, D), {
    until: at('recruit', 2),
    visit: (s, a, { state }) => {
      const chance = D.season.view(state).qualifyChance;
      if (state.year > 1) return;
      const before = state.phase === 'train' || (state.phase === 'qualifier' && !state.qualifier);
      assert.equal(chance === null, !before, state.phase);
    },
  });
});

// ---------------------------------------------------------------------------
// 予選会・本番・結果
// ---------------------------------------------------------------------------

test('予選会：回す前と後。落ちた年だけ、走らずに卒業する4年生。2回続けて落ちたら failStreak 2 で解任', () => {
  const D = loadEngineFast();
  force.fail(D);
  const look = (s) => {
    const v = D.season.view(s);
    return { ...v.qualifier, graduates: v.qualifier.graduates && v.qualifier.graduates.map((m) => m.grade), failStreak: v.failStreak };
  };
  const before = { done: false, runners: 8, result: null, dismissed: false, isLastYear: false, graduates: null, budget: null };
  let s = play(D, newGame({}, D), { until: at('qualifier') });
  assert.deepEqual(look(s), { ...before, failStreak: 0 });
  s = step(D, s, { type: 'qualify' }).state;
  const budget = {
    income: 120, sponsors: { before: 2, after: 1, max: 5 },
    items: [{ key: 'base', label: '大学から', amount: 100 }, { key: 'reputation', label: '評判', amount: 0 }, { key: 'result', label: '今年の成績', amount: 0 }, { key: 'sponsor', label: 'スポンサー', amount: 20 }],
  };
  assert.deepEqual(look(s), { ...before, done: true, result: s.qualifier, graduates: [4, 4, 4], budget, failStreak: 1 });
  s = play(D, s, { until: at('qualifier', 2) });
  assert.deepEqual(look(s), { ...before, failStreak: 1 });
  const fell = step(D, s, { type: 'qualify' }).state;
  assert.deepEqual(look(fell), { ...before, done: true, result: fell.qualifier, dismissed: true, graduates: [4, 4, 4], failStreak: 2 });
  assert.equal(D.season.view(play(D, fell)).failStreak, 2, '契約の終わりでも 2');
  // 2年目は突破：数えなおし
  force.pass(D);
  s = step(D, s, { type: 'qualify' }).state;
  assert.deepEqual(look(s), { ...before, done: true, result: s.qualifier, failStreak: 0 });
  force.lose(D);
  s = play(D, s, { until: at('qualifier', 10) });
  assert.equal(look(s).isLastYear, true);
});

test('本番と結果：race は大会の値のまま。結果は総合・悔い・卒業生・最後の年か', () => {
  const D = loadEngineFast();
  force.pass(D);
  const seen = new Set();
  play(D, newGame({ seed: 6 }, D), {
    choose: randomChooser(D, 6),
    visit: (s, a, { state }) => {
      const v = D.season.view(state);
      if (v.race) assert.deepEqual(v.race, D.race.viewRace(state.day, state.members, '青空大学', D.race.rivalFits(state.seed, state.year)));
      if (state.phase === 'race') assert.equal(v.result, null, '悔いは結果に着くまで出さない');
      if (!v.result) return;
      const last = v.race.standings.find((t) => t.isMine);
      assert.deepEqual([v.result.rank, v.result.total], [last.rank, last.total]);
      assert.deepEqual([v.result.seeded, v.result.won], [last.rank <= 8, last.rank === 1]);
      assert.deepEqual(v.result.regret, D.race.regret(state.day, state.members));
      assert.deepEqual(v.result.graduates, v.members.filter((m) => m.grade === 4));
      assert.equal(v.result.isLastYear, state.year === 10);
      assert.equal(v.history.length, state.year - 1, '終わった年だけ');
      seen.add(state.year);
    },
  });
  assert.deepEqual([...seen], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});
