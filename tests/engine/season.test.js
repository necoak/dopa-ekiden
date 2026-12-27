'use strict';
// 年の流れ（企画書2・7節、docs/api.md 3〜6節）：始まり、局面、操作、断り方、イベント、乱数の約束3。
// view の形は season-view.test.js、契約の終わりは season-contract.test.js、漏れは season-secret.test.js。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast, loadEngineEven } = require('../helpers/engine.js');
const { step, randomChooser, play, toSummer, at, deepFreeze, force } = require('../helpers/season.js');

const Dopa = loadEngineFast();
const { season } = Dopa;
const newGame = (over = {}) => season.create({ seed: 1, mode: 'normal', school: { name: '青空大学', color: 'gold' }, ...over });

// ---------------------------------------------------------------------------
// 始まり
// ---------------------------------------------------------------------------

test('create：1年目の春。2〜4年生が9人、予選会の免除なし、候補6人、部費 140万円、スポンサー2社', () => {
  const s = newGame();
  assert.deepEqual([s.phase, s.year, s.exempt, s.failStreak], ['recruit', 1, false, 0]);
  assert.deepEqual(s.members.map((m) => m.grade), [4, 4, 4, 3, 3, 3, 2, 2, 2]);
  assert.equal(s.candidates.length, 6);
  assert.deepEqual([s.money, s.sponsors, s.menus, s.train.base], [140, 2, {}, null]);
  assert.deepEqual(newGame(), s, '同じ options なら同じ state');
  assert.notDeepEqual(newGame({ seed: 2 }).members, s.members);
});

test('create：大学名は前後の空白を取って8文字まで。空ならおまかせ。知らない色は先頭（藍）', () => {
  const school = (v, seed = 7) => newGame({ school: v, seed }).school;
  assert.deepEqual(school({ name: '　あいうえおかきくけこ ', color: 'white' }), { name: 'あいうえおかきく', color: 'white' });
  assert.equal(school({ name: 'あいう 　かきく' }).name, 'あいう 　かきく', '途中の空白は残す');
  for (const name of ['あいうえおかき くけ', ' あいうえおかき　くけ', 'あいうえおかき ']) assert.equal(school({ name }).name, 'あいうえおかき', '切ったあとの末尾の空白');
  for (const name of ['', '   ', undefined, 5]) {
    assert.deepEqual(school({ name, color: 'pink' }), { name: season.suggestSchool(7).name, color: 'indigo' });
  }
  assert.deepEqual(school(undefined), { name: season.suggestSchool(7).name, color: 'indigo' });
  assert.equal(school({ name: '' }, 'abc').name, season.suggestSchool('abc').name, '文字列のシードでも同じおまかせ');
});

test('suggestSchool：同じシードなら同じ。名前は一覧から8文字まで、色は6色から。どれも出る', () => {
  const rows = Array.from({ length: 500 }, (_, seed) => season.suggestSchool(seed));
  assert.deepEqual(season.suggestSchool(3), rows[3]);
  assert.deepEqual(new Set(rows.map((r) => r.name)), new Set(Dopa.names.schools));
  assert.deepEqual(new Set(rows.map((r) => r.color)), new Set(['indigo', 'scarlet', 'gold', 'grass', 'wisteria', 'white']));
  assert.ok(rows.every((r) => Array.from(r.name).length <= 8));
});

test('create：モードと評判は1年目の候補に効く。知らないモードは通常。carry を省くと名門度0・記録なし', () => {
  const mean = (s) => Dopa.util.average(s.candidates.map(Dopa.member.total));
  const plain = newGame();
  const gain = (over) => mean(newGame(over)) - mean(plain);
  assert.ok(Math.abs(gain({ mode: 'easy' }) - 6) < 1e-6);
  assert.ok(Math.abs(gain({ carry: { prestige: 50, bestRank: null, records: new Array(8).fill(null) } }) - 4) < 1e-6);
  assert.equal(newGame({ mode: 'x' }).mode, 'normal');
  assert.deepEqual([plain.prestige, plain.carryBest, plain.records], [0, null, new Array(8).fill(null)]);
});

// ---------------------------------------------------------------------------
// 局面と操作
// ---------------------------------------------------------------------------

// 1年目のあいだの [局面, 操作] の並び
function trace(D, seed = 1) {
  const rows = [];
  const end = play(D, D.season.create({ seed }), { until: (s) => s.year === 2, visit: (s, a) => rows.push(`${s.phase}:${a.type}`) });
  return { rows, end };
}
const upToTraining = ['recruit:recruit', 'train:train', 'train:train', 'train:train', 'train:next'];
const racing = ['entry:enter', ...new Array(8).fill('race:run'), 'race:next', 'result:next', 'review:next'];

test('局面：突破した年は api.md 4節の並びで、契約の更新を通って翌年の春へ。落ちた年は result に行かず、更新へ', () => {
  const D = loadEngineFast();
  force.pass(D);
  assert.deepEqual(trace(D).rows, [...upToTraining, 'qualifier:qualify', 'qualifier:next', ...racing]);
  force.fail(D);
  const failed = trace(D);
  assert.deepEqual(failed.rows, [...upToTraining, 'qualifier:qualify', 'qualifier:next', 'review:next']);
  assert.deepEqual([failed.end.phase, failed.end.year, failed.end.failStreak], ['recruit', 2, 1]);
});

test('シード権（8位以内）を取った翌年は予選会がない。9位以下ならある', () => {
  const D = loadEngineFast();
  force.pass(D);
  for (const [make, exempt, afterTraining] of [[force.win, true, 'entry'], [force.lose, false, 'qualifier']]) {
    make(D);
    const spring = trace(D).end;
    assert.equal(spring.exempt, exempt);
    const next = play(D, spring, { until: (s) => s.phase !== 'recruit' && s.phase !== 'train' });
    assert.equal(next.phase, afterTraining);
  }
});

test('年が変わると：4年生3人が卒業し、学年が1つ上がり、delta は0に戻る。故障の休みは持ち越す', () => {
  const D = loadEngineFast();
  force.pass(D);
  D.config.train.injury.prob = 0.4;
  let s = play(D, D.season.create({ seed: 4 }), { until: at('entry'), choose: (a) => a.find((x) => x.place === 'sales') || a[0] });
  const hurt = s.members.filter((m) => m.rest > 0 && m.grade < 4).map((m) => m.id);
  assert.ok(hurt.length > 0);
  const old = s.members;
  s = play(D, s, { until: at('recruit') });
  assert.equal(s.train.base, null);
  assert.equal(s.train.last, null);
  assert.deepEqual(s.members.map((m) => [m.id, m.grade]), old.filter((m) => m.grade < 4).map((m) => [m.id, m.grade + 1]));
  for (const m of s.members) {
    assert.deepEqual(Object.values(m.delta), [0, 0, 0, 0, 0]);
    assert.deepEqual(m.abilities, old.find((x) => x.id === m.id).abilities);
  }
  assert.deepEqual(s.members.filter((m) => m.rest > 0).map((m) => m.id), hurt);
  // 翌年の春の1回が伸びない
  s = step(D, s, { type: 'recruit', picks: [0, 1, 2] }).state;
  const spring = step(D, s, { type: 'train', place: 'home' });
  for (const id of hurt) assert.deepEqual(spring.state.members.find((m) => m.id === id).abilities, s.members.find((m) => m.id === id).abilities);
  assert.deepEqual(spring.events.filter((e) => e.type === 'recovered').map((e) => e.memberId), hurt);
});

test('actions：勧誘は20通りを番号順、練習の春と秋は自校だけ、夏は自校が先頭で、部費の足りる行き先を表の順、エントリーはおまかせの1つ、本番は声なし → 札の3枚 → 引き直し → 入れ替え', () => {
  let s = newGame();
  const picks = season.actions(s).map((a) => a.picks);
  assert.equal(picks.length, 20);
  assert.deepEqual([picks[0], picks[1], picks[19]], [[0, 1, 2], [0, 1, 3], [3, 4, 5]]);
  s = step(Dopa, s, season.actions(s)[0]).state;
  assert.deepEqual(season.actions(s), [{ type: 'train', place: 'home' }], '春');
  s = toSummer(Dopa, s);
  for (const [money, places] of [[60, ['home', 'sales']], [99, ['home', 'sales']], [100, ['home', 'cross', 'altitude', 'sales']], [329, ['home', 'cross', 'altitude', 'sales']], [330, ['home', 'cross', 'altitude', 'abroad', 'sales']]]) {
    assert.deepEqual(season.actions({ ...s, money }), places.map((place) => ({ type: 'train', place })), `${money}万円`);
  }
  s = step(Dopa, s, { type: 'train', place: 'cross' }).state;
  assert.deepEqual(season.actions({ ...s, money: 900 }), [{ type: 'train', place: 'home' }], '秋');
  const D = loadEngineFast();
  force.pass(D);
  s = play(D, D.season.create({ seed: 1 }), { until: at('entry') });
  assert.deepEqual(D.season.actions(s), [{ type: 'enter', lineup: D.race.autoLineup(s.members) }]);
  s = step(D, s, D.season.actions(s)[0]).state;
  for (let i = 0; i < 3; i += 1) {
    const runs = [null, ...s.day.hand].map((call) => ({ type: 'run', call }));
    assert.equal(runs.length, 4);
    const swaps = [1, 2, 3, 4].flatMap((section) => s.members.filter((m) => m.rest === 0 && !s.day.lineup.includes(m.id)).map((m) => ({ type: 'swap', section, memberId: m.id })));
    assert.ok(swaps.length > 0 && swaps.length <= 16);
    assert.deepEqual(D.season.actions(s), [...runs, { type: 'deal' }, ...(i === 0 ? swaps : [])]);
    s = step(D, step(D, s, { type: 'deal' }).state, { type: 'run', call: null }).state;
  }
  assert.deepEqual(D.season.actions(s), [null, ...s.day.hand].map((call) => ({ type: 'run', call })), '残り0なら引き直しがない');
});

test('actions が返すものは、どの局面でもそのまま apply に渡せる。終わったら空', () => {
  for (let seed = 0; seed < 6; seed += 1) {
    const end = play(Dopa, newGame({ seed }), {
      choose: randomChooser(Dopa, seed),
      visit: (s) => {
        for (const a of season.actions(s)) step(Dopa, s, a);
      },
    });
    assert.equal(end.phase, 'contract');
    assert.deepEqual(season.actions(end), []);
  }
});

test('勧誘：選んだ3人だけが1年生で入る。選ぶ順は結果に影響しない', () => {
  const s = newGame();
  const a = step(Dopa, s, { type: 'recruit', picks: [5, 0, 2] });
  assert.deepEqual(a.state.members.slice(9).map((m) => m.id), [0, 2, 5].map((i) => s.candidates[i].id));
  assert.ok(a.state.members.slice(9).every((m) => m.grade === 1 && !('index' in m)));
  assert.equal(a.state.candidates, null);
  assert.deepEqual(step(Dopa, s, { type: 'recruit', picks: [0, 2, 5] }), a);
});

// ---------------------------------------------------------------------------
// 断る
// ---------------------------------------------------------------------------

test('断るべき操作は rejected を返し、state は渡されたものそのまま（例外は投げない）', () => {
  const D = loadEngineFast();
  force.pass(D);
  D.config.train.injury.prob = 0.4;
  const refuse = (s, action, label) => {
    const before = JSON.stringify(s);
    const out = D.season.apply(s, action);
    assert.equal(out.state, s, label);
    assert.equal(JSON.stringify(s), before, label);
    assert.deepEqual(out.events.map((e) => Object.keys(e)), [['type', 'reason']], label);
    assert.equal(out.events[0].type, 'rejected', label);
    assert.ok(typeof out.events[0].reason === 'string' && out.events[0].reason.length > 0, label);
  };

  const all = [
    { type: 'recruit', picks: [0, 1, 2] }, { type: 'train', place: 'home' }, { type: 'qualify' }, { type: 'enter', lineup: [] },
    { type: 'run', call: null }, { type: 'next' }, { type: 'swap', section: 1, memberId: 'm001' },
  ];
  // 局面違い、知らない種類、操作でないもの。すべての局面で
  const seen = {};
  const end = play(D, D.season.create({ seed: 4 }), {
    choose: (a, s) => {
      if (s.phase === 'race' && s.day.calls.length === 3) seen.race = s;
      const key = `${s.phase}:${a[0].type}`;
      if (!seen[key]) seen[key] = s;
      return a[0];
    },
  });
  seen['contract:なし'] = end;
  assert.equal(Object.keys(seen).length, 12); // 「局面：操作」11通り（race の途中を含む）＋ 契約の終わり
  for (const [key, s] of Object.entries(seen)) {
    const now = D.season.actions(s).map((a) => a.type);
    for (const a of all) if (!now.includes(a.type)) refuse(s, a, `${key} に ${a.type}`);
    for (const a of [undefined, null, {}, 'next', { type: 'spin' }, { type: 'toString' }, { type: null }]) refuse(s, a, `${key} に ${JSON.stringify(a)}`);
  }

  const recruit = seen['recruit:recruit'];
  for (const picks of [undefined, null, 3, 'abc', [], [0, 1], [0, 1, 2, 3], [0, 0, 1], [0, 1, 6], [-1, 0, 1], [0, 1, '2'], [0, 1, 1.5], [0, 1, null]]) {
    refuse(recruit, { type: 'recruit', picks }, `picks ${JSON.stringify(picks)}`);
  }
  // 穴のある配列。JSON にすると穴が null になるので、中身は位置で書く
  const sparse = (size, entries) => entries.reduce((list, [i, v]) => ((list[i] = v), list), new Array(size));
  for (const at3 of [[[0, 0], [1, 1]], [[1, 0], [2, 1]], [[0, 0], [2, 1]], [[1, 0]], []]) {
    refuse(recruit, { type: 'recruit', picks: sparse(3, at3) }, `穴のある picks ${JSON.stringify(at3)}`);
  }
  refuse(recruit, { type: 'recruit', picks: [0, 1, undefined] }, 'undefined のある picks');
  for (const place of [undefined, null, 'run', '', 0, 'speed', 'toString']) refuse(seen['train:train'], { type: 'train', place }, `place ${place}`);

  const entry = seen['entry:enter'];
  const auto = D.race.autoLineup(entry.members);
  const hurt = entry.members.find((m) => m.rest > 0).id;
  for (const lineup of [undefined, null, 'abcdefgh', [], auto.slice(1), [...auto, auto[0]], [...auto.slice(1), auto[1]], [...auto.slice(1), 'm999'], [...auto.slice(1), null], [...auto.slice(1), hurt]]) {
    refuse(entry, { type: 'enter', lineup }, `lineup ${JSON.stringify(lineup)}`);
  }
  for (let hole = 0; hole < 8; hole += 1) {
    refuse(entry, { type: 'enter', lineup: sparse(8, auto.map((id, i) => [i, id]).filter(([i]) => i !== hole)) }, `${hole + 1}区が穴の lineup`);
  }

  let race = seen['race:run'];
  const missing = D.config.call.kinds.map((k) => k.key).filter((key) => !race.day.hand.includes(key));
  assert.equal(missing.length, 4);
  for (const call of ['', 'go', 0, false, {}, ...missing]) refuse(race, { type: 'run', call }, `札にない ${JSON.stringify(call)}`);
  assert.deepEqual(D.season.apply(race, { type: 'run', call: missing[0] }).events, [{ type: 'rejected', reason: '配られていない札' }]);
  for (let i = 0; i < 3; i += 1) race = step(D, race, { type: 'deal' }).state;
  refuse(race, { type: 'deal' }, '引き直しの残り0');
  assert.deepEqual(D.season.apply(race, { type: 'deal' }).events, [{ type: 'rejected', reason: 'いまは出せない操作' }]);
  assert.deepEqual(D.season.apply(race, { type: 'run' }), D.season.apply(race, { type: 'run', call: null }), '省いたら声なし');
});

test('apply は渡された state と操作を書き換えない。state は JSON に出して戻しても同じで、そこから同じ続きになる', () => {
  for (let seed = 0; seed < 4; seed += 1) {
    play(Dopa, deepFreeze(newGame({ seed, mode: seed % 2 ? 'easy' : 'normal' })), {
      choose: randomChooser(Dopa, seed),
      visit: (s, a, out) => {
        const back = JSON.parse(JSON.stringify(s));
        assert.deepEqual(back, s);
        assert.deepEqual(season.apply(back, a), out);
        deepFreeze(a);
        deepFreeze(out); // 次の1歩は、凍らせた state から
        season.view(out.state);
      },
    });
  }
});

// ---------------------------------------------------------------------------
// イベント（docs/api.md 6節）
// ---------------------------------------------------------------------------

test('イベント：種類ごとの項目が文書のとおりで、出る操作も合っている', () => {
  const fields = {
    yearStarted: ['next', 'year exempt income money'],
    joined: ['recruit', 'members'],
    reelStopped: ['train', 'ability tier tierLabel base gain'],
    sponsored: ['train', 'before after income'],
    opened: ['train', 'memberId name pace mood read stake'],
    awakened: ['train', 'memberId name abilities gain'],
    reformed: ['train', 'memberId name pace'],
    injured: ['train', 'memberId name outForRace'],
    recovered: ['train', 'memberId name'],
    rankUp: ['train', 'memberId name rank'],
    qualified: ['qualify', 'passed marginSec'],
    raceStarted: ['enter', 'lineup'],
    weatherSet: ['enter run', 'leg weather'],
    sectionRun: ['run', 'run rankBefore rankAfter gapBefore gapAfter'],
    dealt: ['enter run deal', 'section cards again left'],
    swapped: ['swap', 'leg section in out'],
    accident: ['run', 'section name isMine key label sec'],
    sectionRecord: ['run', 'section time previous'],
    legFinished: ['run', 'leg rank won'],
    handoffLost: ['run', 'section'],
    raceFinished: ['run', 'rank seeded won'],
    graduated: ['next', 'members'],
    contractEnded: ['next', 'ending cleared'],
  };
  const seen = new Set();
  // 118：襷が途切れる契約（20分おくれるのは、個人メニューのない弱い並びでも、ごくまれ）
  const weak = (_, s) => {
    const action = Dopa.sim.choose(s, { recruit: 'random', place: 'random', menu: 'none', lineup: 'random', call: 'none' });
    return action.picks ? { ...action, picks: [...action.picks].sort((a, b) => a - b) } : action;
  };
  for (const seed of [...Array(30).keys(), 118]) {
    play(Dopa, newGame({ seed }), {
      choose: seed === 118 ? weak : randomChooser(Dopa, seed),
      visit: (s, a, { state, events }) => {
        for (const e of events) {
          assert.ok(fields[e.type], e.type);
          assert.ok(fields[e.type][0].split(' ').includes(a.type), e.type);
          assert.deepEqual(Object.keys(e), ['type', ...fields[e.type][1].split(' ')], e.type);
          seen.add(e.type);
          if (e.type === 'joined') {
            assert.deepEqual(e.members, a.picks.map((i) => s.candidates[i]).map((c) => {
              const total = Dopa.member.total(c);
              const { sections, marks, read, like, face } = Dopa.season.view(s).recruit.candidates[c.index];
              return { id: c.id, name: c.name, sections, marks, read, total: Math.floor(total), rank: Dopa.util.rankOf(total), like, face };
            }));
          }
          if (e.type === 'graduated') {
            const old = s.members.filter((m) => m.grade === 4);
            assert.deepEqual(e.members, old.map((m) => ({ id: m.id, name: m.name, prizes: m.prizes.length })));
          }
          if (e.type === 'yearStarted') assert.deepEqual([e.year, e.exempt, e.money, e.money - e.income], [state.year, state.exempt, state.money, s.money]);
          if (e.type === 'sectionRecord') assert.equal(e.previous, s.day.records[e.section - 1]);
        }
        if (a.type === 'next') {
          const kinds = events.map((e) => e.type);
          const want = { recruit: ['graduated', 'yearStarted'], contract: ['graduated', 'contractEnded'] }[state.phase] || [];
          assert.deepEqual(kinds, want);
        }
        if (a.type === 'train') assert.equal(events.filter((e) => e.type === 'reelStopped').length, 5);
      },
    });
  }
  assert.deepEqual([...seen].sort(), Object.keys(fields).sort(), '全部の種類が1回以上出る');
});

test('素質が開くのは、その年の1回目の練習だけ：新入生3人ぶんの opened が出て、view の read が pace に替わる。スピンの数は同じ', () => {
  let years = 0;
  for (let seed = 0; seed < 20; seed += 1) {
    const spins = {};
    play(Dopa, newGame({ seed }), {
      choose: randomChooser(Dopa, seed),
      visit: (s, a, { state, events }) => {
        if (['train', 'qualify', 'run'].includes(a.type)) spins[s.year] = (spins[s.year] || 0) + 1;
        const opened = events.filter((e) => e.type === 'opened');
        const shown = season.view(state).members;
        // pace と read は、いつもどちらか一方だけが null。閉じているのは、その年に入って、まだ練習していない3人だけ
        for (const m of shown) assert.equal(m.pace === null, m.read !== null, m.name);
        assert.equal(shown.filter((m) => m.pace === null).length, state.phase === 'train' && state.train.done === 0 ? 3 : 0);
        if (a.type !== 'train' || s.train.done > 0) return assert.deepEqual(opened, []);
        years += 1;
        const rookies = state.members.filter((m) => m.grade === 1);
        assert.deepEqual(opened.map((e) => [e.memberId, e.name, e.pace.key]), rookies.map((m) => [m.id, m.name, m.pace]));
        const before = season.view(s).members;
        for (const e of opened) {
          const was = before.find((m) => m.id === e.memberId);
          assert.deepEqual([e.read, e.stake], [{ key: was.read.key, label: was.read.label }, was.read.stake]);
          assert.ok(was.read.odds.some((o) => o.key === e.pace.key));
          assert.deepEqual(shown.find((m) => m.id === e.memberId).pace, e.pace);
        }
        return assert.deepEqual(season.view(state).train.last.opened, opened.map(({ type, ...o }) => o));
      },
    });
    for (const n of Object.values(spins)) assert.ok([12, 11, 4].includes(n), `${n}スピン`);
  }
  assert.ok(years > 50);
});

// ---------------------------------------------------------------------------
// 乱数の約束（docs/api.md 1節「守ること」3）
// ---------------------------------------------------------------------------

test('今年の並べ方と声を変えても、翌年からの候補（能力・型・見立て・素質・名前）と練習のリールは変わらない', () => {
  // 去年の区間賞で増える本番力だけは、並べ方で変わり、伸びの平均と秒に出る（上限の 100 で止まるぶん）。抽選ではないので、0 にして比べる
  const D = loadEngineEven(); // 強さ合わせの手を外す（でたらめな並びでも、シード権の年が出るように）
  D.config.title.nerveGain = 0;
  D.config.prestige.rookieBonusMax = 0; // 評判も、成績で動いて候補の能力に足される
  // 勧誘と行き先は同じにして（毎年の春に 100万円は入るので、夏はいつでも行ける3つ）、並べ方と声だけを変える
  const chooser = (style, seed) => {
    const rng = D.rng.stream(seed, 'test-lineup', style);
    return (actions, s) => {
      const type = actions[0].type;
      if (type === 'recruit') return { type, picks: [1, 3, 5] };
      if (type === 'train') return { type, place: s.train.done === 1 ? ['cross', 'altitude', 'home'][s.year % 3] : 'home' };
      if (style === 0) return actions[0];
      if (type === 'enter') return { type, lineup: rng.shuffle(s.members.filter((m) => m.rest === 0)).slice(0, 8).map((m) => m.id) };
      return rng.pick(actions);
    };
  };
  let pairs = 0;
  let exemptDiffers = 0;
  for (let seed = 0; seed < 80; seed += 1) {
    const plays = [0, 1, 2].map((style) => {
      const springs = {};
      play(D, newGame({ seed }), {
        choose: chooser(style, seed),
        visit: (s, a, { state }) => {
          if (a.type === 'recruit') springs[s.year] = { exempt: s.exempt, candidates: s.candidates, reels: [] };
          if (a.type === 'train') springs[s.year].reels.push(state.train.last);
        },
      });
      return springs;
    });
    for (const other of plays.slice(1)) {
      for (const year of [2, 3, 4, 7, 10]) {
        const [a, b] = [plays[0][year], other[year]];
        if (!a || !b) continue; // 解任の年は、並べ方で変わる
        assert.deepEqual(b.candidates, a.candidates, `シード${seed} ${year}年目の候補`);
        assert.deepEqual(b.reels, a.reels, `シード${seed} ${year}年目の練習`);
        pairs += 1;
        if (a.exempt !== b.exempt) exemptDiffers += 1;
      }
    }
  }
  assert.ok(pairs > 200 && exemptDiffers > 20, `${pairs}組、うち免除が違うもの ${exemptDiffers}`);
});
