'use strict';
// 画面が読む形（docs/api.md 7節）。項目の名前は文書から写す。
// 大会の中身（順位・区間賞・繰り上げなど）の正しさは race.test.js、契約の終わりは season-contract.test.js。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');
const { step, randomChooser, play, at, force } = require('../helpers/season.js');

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
const Type = { key: oneOf('sprint', 'distance', 'marathon', 'mountain', 'rough'), label: text, abilities: [Named] };
const Pace = { key: oneOf('genius', 'early', 'normal', 'late', 'lazy'), label: oneOf('天才', '早熟', '凡才', '晩成', 'サボり癖'), note: text };
const Stake = { key: oneOf('small', 'mid', 'big'), label: oneOf('小', '中', '大'), level: oneOf(1, 2, 3) };
const ReadName = { key: oneOf('finished', 'promising', 'steady', 'upside', 'gamble'), label: oneOf('完成型', '大器かも', '堅実', '伸びしろ', '大ばくち') };
const Read = { ...ReadName, stake: Stake, odds: [{ ...Pace, percent: (v) => int(v) && v >= 1 && v <= 100 }] };
const SectionRef = { no: oneOf(1, 2, 3, 4, 5, 6, 7, 8), name: text, short: text };
const OldType = { specialty: Type }; // 古い項目の別名（docs/api.md 11.1節「乗り換えのあいだだけ」）
const OldStars = { stars: oneOf(1, 2, 3, 4, 5), starsMax: oneOf(5), starsLabel: text };
const Member = { id: text, name: text, grade: oneOf(1, 2, 3, 4), sections: [SectionRef], type: Type, ...OldType, pace: orNull(Pace), read: orNull(Read), total: int, rank: Rank, abilities: [Ability], isNew: bool, injured: bool, canRun: bool, prizes: int };
const Margin = { passed: bool, marginSec: (v) => int(v) && v !== 0 };
const Year = {
  year: int, exempt: bool, qualifier: orNull(Margin), ran: bool, rank: orNull(int), outRank: orNull(int), backRank: orNull(int),
  seeded: bool, won: bool, prizes: int, records: int, handoffsLost: int,
};
const Section = { no: int, name: text, leg: oneOf('out', 'back'), trait: text, short: text, abilities: [Named], secPerPoint: num };
const Run = {
  section: int, memberId: text, name: text, grade: int, call: orNull(text), tier: text, tierLabel: text, tierSec: int, time: int,
  sectionRank: int, isPrize: bool, isRecord: bool, rankAfter: int, gapAfter: int,
};
const Leg = { rank: int, time: int, won: bool };
const Near = orNull({ name: text, gapSec: int });
const School = { name: text, color: text };
const Alumnus = {
  id: text, name: text, school: School, mode: oneOf('normal', 'easy'), sections: [SectionRef], type: Type, ...OldType, total: int, rank: Rank,
  prizes: [{ year: int, section: int, time: int, isRecord: bool }],
};
const PARTS = {
  recruit: {
    pick: int, weak: [SectionRef], candidates: [{ index: int, id: text, name: text, sections: [SectionRef], marks: [SectionRef], type: Type, read: Read, total: int, rank: Rank, ...OldType, ...OldStars, pace: Pace }], // pace は、段から作る古い項目の別名
    openings: orNull([{ section: int, name: text, abilities: [Named] }]),
  },
  train: {
    done: bool, index: int, count: int, camp: bool, policy: text,
    policies: [{ key: text, label: text, effects: [{ ability: oneOf(...KEYS), times: num }], injuryTimes: num }],
    reels: [Named],
    last: orNull({
      index: int, camp: bool, policy: text,
      reels: [{ ability: text, tier: text, tierLabel: text, base: int, gain: num }],
      opened: [{ memberId: text, name: text, pace: Pace, mood: oneOf('hit', 'even', 'miss'), read: ReadName, stake: Stake }],
      awakened: [{ memberId: text, name: text, abilities: [text], gain: int }],
      reformed: [{ memberId: text, name: text, pace: Pace }],
      injured: [{ memberId: text, name: text, outForRace: bool }],
      recovered: [{ memberId: text, name: text }],
    }),
  },
  qualifier: { done: bool, runners: int, result: orNull(Margin), dismissed: bool, isLastYear: bool, graduates: orNull([Member]) },
  entry: { sections: [Section], fits: mapOf([{ value: int, rank: Rank, sec: int }]), auto: [text], unavailable: [text] },
  race: {
    done: bool, sections: [Section], lineup: [{ section: int, memberId: text, name: text, grade: int }], next: orNull(int), nextHandoffLost: bool,
    callsLeft: int, callsMax: int, calls: [{ key: text, label: text, note: text }], runs: [Run], rank: orNull(int), leaderGap: orNull(int),
    ahead: Near, behind: Near, standings: orNull([{ rank: int, name: text, isMine: bool, total: int, gapSec: int }]), rankHistory: [int],
    legs: { out: orNull(Leg), back: orNull(Leg) }, handoffsLost: [int],
  },
  result: {
    rank: int, total: int, seeded: bool, won: bool, isLastYear: bool, newBestRank: bool,
    regret: orNull({
      kind: oneOf('swap', 'bench'), a: { section: int, memberId: text, name: text }, b: { section: orNull(int), memberId: text, name: text },
      gainSec: int, rank: int, reach: oneOf('win', 'seed', null),
    }),
    graduates: [Member],
  },
  contract: {
    ending: oneOf('legend', 'renewal', 'expired', 'dismissed'), endingLabel: text, cleared: bool, years: [Year], bestRank: orNull(int),
    wins: int, seeds: int, prizes: int, records: int, prestige: { before: num, delta: num, after: num }, alumni: [Alumnus],
  },
};
const COMMON = {
  phase: oneOf('recruit', 'train', 'qualifier', 'entry', 'race', 'result', 'contract'), version: text, raceName: oneOf('初日峠駅伝'), mode: Named, school: School,
  year: oneOf(1, 2, 3, 4), years: oneOf(4), season: oneOf('spring', 'summer', 'autumn', 'winter', 'newyear'), prestige: num, exempt: bool,
  failStreak: oneOf(0, 1, 2), members: [Member], team: { abilities: [Ability], total: int, rank: Rank }, qualifyChance: orNull((v) => int(v) && v >= 1 && v <= 99), history: [Year],
};

test('view：いつも入っているものと、局面ごとの部分の項目が api.md 7節のとおり。ほかの局面の部分は null', () => {
  const seen = new Set();
  const nulls = new Set();
  for (let seed = 0; seed < 25; seed += 1) {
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
  assert.equal(seen.size, 7);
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

test('season：局面と、次に回す練習の時期', () => {
  const D = loadEngineFast();
  force.pass(D);
  const rows = [];
  const look = (s) => rows.push(D.season.view(s).season);
  play(D, newGame({}, D), { until: at('recruit', 2), visit: look });
  // 勧誘・練習3回・練習の終わり・予選会の前と後・エントリー・本番8回と終わり・結果
  assert.deepEqual(rows, ['spring', 'spring', 'summer', 'autumn', 'autumn', 'autumn', 'autumn', 'winter', ...new Array(10).fill('newyear')]);
  force.fail(D);
  assert.equal(D.season.view(play(D, newGame({}, D))).season, 'newyear', '契約の終わり');
});

test('部員：値は切り捨て、delta は直前の練習で見える数が増えた分、isNew は1年生、総合とランク', () => {
  let s = play(Dopa, newGame({ seed: 3 }), { until: at('train') });
  const before = season.view(s);
  assert.ok(before.members.every((m) => m.abilities.every((a) => a.delta === 0)));
  assert.ok(before.team.abilities.every((a) => a.delta === 0));
  s = step(Dopa, s, { type: 'train', policy: 'distance' }).state;
  const after = season.view(s);
  after.members.forEach((m, i) => {
    const raw = s.members[i];
    assert.deepEqual(m.abilities.map((a) => [a.key, a.label]), KEYS.map((k, j) => [k, LABELS[j]]));
    assert.deepEqual(m.abilities.map((a) => a.value), KEYS.map((k) => Math.floor(raw.abilities[k])));
    assert.deepEqual(m.abilities.map((a) => a.delta), m.abilities.map((a, j) => a.value - before.members[i].abilities[j].value));
    assert.equal(m.total, Math.floor(avg(KEYS.map((k) => raw.abilities[k]))));
    assert.equal(m.isNew, m.grade === 1);
    assert.deepEqual([m.type.key, m.pace.key], [raw.type, raw.pace]);
    assert.deepEqual(m.specialty, m.type, '古い項目の別名');
  });
  // チームは部員全員の平均
  assert.deepEqual(after.team.abilities.map((a) => a.value), KEYS.map((k) => Math.floor(avg(s.members.map((m) => m.abilities[k])))));
  assert.deepEqual(after.team.abilities.map((a) => a.delta), after.team.abilities.map((a, j) => a.value - before.team.abilities[j].value));
  assert.equal(after.team.total, Math.floor(avg(s.members.map((m) => avg(KEYS.map((k) => m.abilities[k]))))));
  assert.ok(after.team.abilities.some((a) => a.delta > 0));
});

test('型は高い能力つき、残っている部員の素質は説明の1文つきで見える。候補は見立てだけで、別名の pace は段から決まる', () => {
  const abilities = { sprint: ['スピード'], distance: ['スピード', 'スタミナ'], marathon: ['スタミナ'], mountain: ['山'], rough: ['悪路', '本番力'] };
  const labels = { sprint: '短距離型', distance: '長距離型', marathon: 'マラソン型', mountain: '山型', rough: '悪路型' };
  const oldPace = { finished: 'early', promising: 'early', steady: 'normal', upside: 'late', gamble: 'late' };
  const seen = new Set();
  for (let seed = 0; seed < 60; seed += 1) {
    const s = newGame({ seed });
    const v = season.view(s);
    for (const { type } of [...v.members, ...v.recruit.candidates]) {
      assert.deepEqual([type.label, type.abilities.map((a) => a.label)], [labels[type.key], abilities[type.key]]);
      assert.deepEqual(type.abilities.map((a) => LABELS[KEYS.indexOf(a.key)]), abilities[type.key]);
      seen.add(type.key);
    }
    v.members.forEach((m, i) => {
      assert.deepEqual([m.pace, m.read], [Dopa.member.viewPace(s.members[i].pace), null], '始めから開いている');
      seen.add(m.pace.key);
    });
    v.recruit.candidates.forEach((c, i) => {
      assert.deepEqual(c.read, Dopa.member.viewRead(s.candidates[i].read));
      assert.deepEqual(c.pace, Dopa.member.viewPace(oldPace[c.read.key]), '古い項目の別名');
      seen.add(c.read.key);
    });
  }
  assert.equal(seen.size, 15);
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

test('候補：総合とランクは本当の値で、番号の順のまま。古い項目の★は、総合から決めた値（ずれなし）', () => {
  let unsorted = 0;
  for (let seed = 0; seed < 100; seed += 1) {
    const s = newGame({ seed, mode: seed % 2 ? 'easy' : 'normal', carry: { prestige: seed } });
    const { candidates, openings } = season.view(s).recruit;
    assert.equal(openings, null, '1年目');
    candidates.forEach((c, i) => {
      const total = avg(KEYS.map((k) => s.candidates[i].abilities[k]));
      assert.deepEqual([c.index, c.id, c.total, c.rank], [i, s.candidates[i].id, Math.floor(total), Dopa.util.rankOf(total)]);
      assert.deepEqual(c.specialty, c.type);
      const stars = [20, 24, 28, 32].filter((min) => total >= min).length + 1;
      assert.deepEqual([c.stars, c.starsMax, c.starsLabel], [stars, 5, ['素材', 'まずまず', '有望', '逸材', '大物'][stars - 1]]);
      if (i && c.total > candidates[i - 1].total) unsorted += 1;
    });
  }
  assert.ok(unsorted > 100, '総合の順に並べ替えない');
});

test('空く区間：去年の正月に、卒業した4年生が走った区間だけ（区間の順）。1年目と、走らなかった年の翌年は null、4年生がみんな補欠なら []', () => {
  const D = loadEngineFast();
  const abilitiesOf = [
    ['本番力', 'スピード'], ['スピード', 'スタミナ'], ['スピード', '悪路'], ['山'], ['山', '悪路'], ['スピード', '悪路'], ['スタミナ'], ['本番力', 'スタミナ'],
  ];
  force.lose(D); // 毎年、予選会から
  D.config.train.injury.prob = 0;
  const openings = (s) => D.season.view(s).recruit.openings;
  // 4年生を走らせる区間を決めて、翌年の春まで進める
  const nextSpring = (s, sections) => {
    force.pass(D);
    s = play(D, s, { until: at('entry') });
    const old = s.members.filter((m) => m.grade === 4).map((m) => m.id);
    const young = s.members.filter((m) => m.grade < 4).map((m) => m.id);
    const lineup = Array.from({ length: 8 }, (_, i) => (sections.includes(i + 1) ? old : young).pop());
    return play(D, step(D, s, { type: 'enter', lineup }).state, { until: at('recruit') });
  };
  const shown = (sections) => sections.map((n) => ({ section: n, name: `${n}区`, abilities: abilitiesOf[n - 1] }));
  const labels = (list) => list.map((o) => ({ ...o, abilities: o.abilities.map((a) => a.label) }));

  for (const sections of [[4, 7], [1, 2, 3], [5, 6, 8], [8], []]) {
    let s = newGame({ seed: 2 }, D);
    assert.equal(openings(s), null, '1年目');
    s = nextSpring(s, sections);
    assert.equal(s.year, 2);
    assert.deepEqual(labels(openings(s)), shown(sections));
    assert.deepEqual(openings(s).flatMap((o) => o.abilities.map((a) => LABELS[KEYS.indexOf(a.key)])), shown(sections).flatMap((o) => o.abilities));
    // 走らなかった年の翌年は、おととしの並びを出さない
    force.fail(D);
    s = play(D, s, { until: at('recruit', 3) });
    assert.equal(openings(s), null, '走らなかった年の翌年');
    // もう一度走れば、また出る
    s = nextSpring(s, [2, 4]);
    assert.deepEqual(labels(openings(s)), shown([2, 4]));
    assert.equal(D.season.view(step(D, s, D.season.actions(s)[0]).state).recruit, null);
  }
});

test('練習：次の回・合宿・前回の方針・倍率・直前の結果', () => {
  let s = play(Dopa, newGame(), { until: at('train') });
  const rows = [];
  for (const policy of ['hill', 'tune', 'distance']) {
    const { done, index, camp, policy: shown, last } = season.view(s).train;
    rows.push([done, index, camp, shown, last && last.policy]);
    s = step(Dopa, s, { type: 'train', policy }).state;
  }
  const { done, index, count, camp, policy, last, policies, reels } = season.view(s).train;
  rows.push([done, index, camp, policy, last.policy]);
  assert.deepEqual(rows, [
    [false, 1, false, 'speed', null],
    [false, 2, true, 'hill', 'hill'],
    [false, 3, false, 'tune', 'tune'],
    [true, 3, false, 'distance', 'distance'],
  ]);
  assert.equal(count, 3);
  assert.equal(last.index, 3);
  assert.deepEqual(reels, KEYS.map((key, i) => ({ key, label: LABELS[i] })));
  assert.deepEqual(policies.map((p) => [p.key, p.label, p.effects, p.injuryTimes]), [
    ['speed', 'スピード', [{ ability: 'speed', times: 2 }], 1],
    ['distance', '距離', [{ ability: 'stamina', times: 2 }], 1],
    ['hill', '山', [{ ability: 'mountain', times: 1.5 }, { ability: 'rough', times: 1.5 }], 1],
    ['tune', '調整', KEYS.map((ability) => ({ ability, times: 0.7 })), 0.25],
  ]);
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
    // 上位の4人（総合63.7）が故障中、残りは総合53.7
    members: s.members.map((m, i) => ({ ...m, rest: i < 4 ? 1 : 0, abilities: Object.fromEntries(KEYS.map((k) => [k, i < 4 ? 63.7 : 53.7])) })),
  });
  // (58.7 − 55.2) ÷ 3 ＝ +1.17σ → 88%、(53.7 − 55.2) ÷ 3 ＝ −0.5σ → 31%
  assert.equal(season.view(withStars(base, 1)).qualifyChance, 88);
  assert.equal(season.view(withStars(base, 2)).qualifyChance, 88);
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
      const before = ['recruit', 'train'].includes(state.phase) || (state.phase === 'qualifier' && !state.qualifier);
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
  const before = { done: false, runners: 8, result: null, dismissed: false, isLastYear: false, graduates: null };
  let s = play(D, newGame({}, D), { until: at('qualifier') });
  assert.deepEqual(look(s), { ...before, failStreak: 0 });
  s = step(D, s, { type: 'qualify' }).state;
  assert.deepEqual(look(s), { ...before, done: true, result: s.qualifier, graduates: [4, 4, 4], failStreak: 1 });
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
  s = play(D, s, { until: at('qualifier', 4) });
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
      if (v.race) assert.deepEqual(v.race, D.race.viewRace(state.day, state.members, '青空大学'));
      if (state.phase === 'race') assert.equal(v.result, null, '悔いは結果に着くまで出さない');
      if (!v.result) return;
      const last = v.race.standings.find((t) => t.isMine);
      assert.deepEqual([v.result.rank, v.result.total], [last.rank, last.total]);
      assert.deepEqual([v.result.seeded, v.result.won], [last.rank <= 8, last.rank === 1]);
      assert.deepEqual(v.result.regret, D.race.regret(state.day, state.members));
      assert.deepEqual(v.result.graduates, v.members.filter((m) => m.grade === 4));
      assert.equal(v.result.isLastYear, state.year === 4);
      assert.equal(v.history.length, state.year - 1, '終わった年だけ');
      seen.add(state.year);
    },
  });
  assert.deepEqual([...seen], [1, 2, 3, 4]);
});
