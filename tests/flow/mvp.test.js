'use strict';
// M1 の確かめ（持ち主：qa）。企画書12節の MVP のうち、エンジンに要る項目を1つずつ、
// 画面が使う入口（Dopa.engine と Dopa.save。docs/api.md 3節・8節）だけで通す。規則の細かい突き合わせは spec.test.js ほか。

const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./entry.js');

const { D } = load();
const { engine, save } = D;

function step(state, action) {
  const out = engine.apply(state, action);
  assert.ok(!out.events.some((e) => e.type === 'rejected'), `${state.phase} で断られた：${JSON.stringify(action)}`);
  return out;
}
const refused = (state, action) => {
  const out = engine.apply(state, action);
  assert.equal(out.state, state, `通ってしまった：${JSON.stringify(action)}`);
  assert.equal(out.events[0].type, 'rejected');
};
const phase = (state) => engine.view(state).phase;

// done が真になるか契約が終わるまで、pick（省けば「何も選ばずに進む」操作）で進める
function drive(state, done = () => false, pick = (actions) => actions[0], see = () => {}) {
  for (let n = 0; n < 500; n += 1) {
    const actions = engine.actions(state);
    if (!actions.length || done(state)) return state;
    const action = pick(actions, state);
    const out = step(state, action);
    see(state, action, out);
    state = out.state;
  }
  throw new Error('終わらない');
}
const create = (seed, over = {}) => engine.create({ seed, mode: 'normal', school: { name: '遠野', color: 'gold' }, ...over });
const until = (seed, name, over) => drive(create(seed, over), (s) => phase(s) === name);
// name の局面に着く最初の契約
function first(name, over) {
  for (let seed = 1; seed <= 200; seed += 1) {
    const s = until(seed, name, over);
    if (phase(s) === name) return s;
  }
  throw new Error(`${name} に着く契約がない`);
}

test('MVP 勧誘：6人から3人。入ると12人（各学年3人）になる', () => {
  const s = create(1);
  const v = engine.view(s);
  assert.equal(v.phase, 'recruit');
  assert.equal(v.recruit.candidates.length, 6);
  assert.equal(v.members.length, 9);
  refused(s, { type: 'recruit', picks: [0, 1] });
  refused(s, { type: 'recruit', picks: [0, 1, 2, 3] });
  const out = step(s, { type: 'recruit', picks: [5, 0, 3] });
  assert.equal(out.events.find((e) => e.type === 'joined').members.length, 3);
  const after = engine.view(out.state);
  assert.deepEqual([1, 2, 3, 4].map((g) => after.members.filter((m) => m.grade === g).length), [3, 3, 3, 3]);
});

test('MVP 練習の3スピン：行き先を選んで3回（選べるのは夏だけ）。4回目はなく、3回の前に先へは進めない', () => {
  let s = until(2, 'train');
  for (const [i, place] of ['home', 'cross', 'home'].entries()) {
    refused(s, { type: 'next' });
    if (i !== 1) refused(s, { type: 'train', place: 'cross' });
    const before = engine.view(s);
    assert.equal(before.train.index, i + 1);
    const menus = { [before.members[0].id]: 4 };
    const out = step(s, { type: 'train', place, menus, keep: [] });
    assert.equal(out.events.filter((e) => e.type === 'reelStopped').length, 5);
    const after = engine.view(out.state);
    assert.equal(after.train.last.place, place);
    for (const m of after.members) {
      const was = before.members.find((x) => x.id === m.id);
      m.abilities.forEach((a, k) => assert.ok(a.value >= was.abilities[k].value && a.value <= 100));
    }
    s = out.state;
  }
  assert.equal(engine.view(s).train.done, true);
  refused(s, { type: 'train', place: 'home' });
  assert.equal(phase(step(s, { type: 'next' }).state), 'qualifier');
});

test('MVP 予選会：秒の差が出て、突破すれば区間エントリー、落ちれば走らずに翌年の春', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 100 && seen.size < 2; seed += 1) {
    const s = until(seed, 'qualifier');
    const out = step(s, { type: 'qualify' });
    const { result, graduates } = engine.view(out.state).qualifier;
    assert.ok(Number.isInteger(result.marginSec) && result.marginSec !== 0);
    assert.equal(result.passed, result.marginSec > 0);
    const next = engine.view(step(out.state, { type: 'next' }).state);
    if (result.passed) assert.equal(next.phase, 'entry');
    else {
      assert.equal(graduates.length, 3);
      // 落ちた年も、契約更新の画面を通って翌年の春（1年目の落選は、続投）
      assert.equal(next.phase, 'review');
      const spring = engine.view(step(step(out.state, { type: 'next' }).state, { type: 'next' }).state);
      assert.deepEqual([spring.phase, spring.year, spring.history[0].ran], ['recruit', 2, false]);
    }
    seen.add(result.passed);
  }
  assert.equal(seen.size, 2);
});

test('MVP 区間エントリーとおまかせ：おまかせの8人はそのまま走れ、並べ替えても出せる。重なりは断る', () => {
  const s = first('entry');
  const v = engine.view(s);
  const { auto } = v.entry;
  assert.equal(new Set(auto).size, 8);
  assert.ok(auto.every((id) => v.members.find((m) => m.id === id).canRun));
  for (const lineup of [auto, auto.slice().reverse()]) {
    const race = engine.view(step(s, { type: 'enter', lineup }).state);
    assert.deepEqual(race.race.lineup.map((l) => l.memberId), lineup);
  }
  refused(s, { type: 'enter', lineup: [...auto.slice(0, 7), auto[0]] });
  refused(s, { type: 'enter', lineup: auto.slice(0, 7) });
});

test('MVP 本番と声の札：8区間を1つずつ走る。毎区間3枚から選ぶ。引き直しは1大会3回。「落ち着け」の区間はブレーキなし', () => {
  let brakes = 0;
  let calm = 0;
  for (let seed = 1; seed <= 60; seed += 1) {
    let s = until(seed, 'race');
    if (phase(s) !== 'race') continue;
    // 1区で3回引き直すと、残りは0。4回目は断る
    for (let left = 2; left >= 0; left -= 1) {
      const was = s.day.hand;
      s = step(s, { type: 'deal' }).state;
      assert.equal(engine.view(s).race.dealsLeft, left);
      assert.notDeepEqual([...s.day.hand].sort(), [...was].sort(), `seed ${seed}：引き直して同じ組`);
    }
    refused(s, { type: 'deal' });
    for (let section = 1; section <= 8; section += 1) {
      const hand = engine.view(s).race.choices.map((c) => c.call);
      assert.equal(new Set(hand).size, 3);
      const call = hand.includes('calm') ? 'calm' : hand[(seed + section) % 3];
      refused(s, { type: 'run', call: ['push', 'calm', 'water', 'cheer', 'front'].find((k) => !hand.includes(k)) });
      const out = step(s, { type: 'run', call });
      const { run } = out.events.find((e) => e.type === 'sectionRun');
      assert.deepEqual([run.section, run.call], [section, call]);
      if (call === 'calm') {
        calm += 1;
        assert.notEqual(run.tier, 'brake');
      }
      brakes += run.tier === 'brake' ? 1 : 0;
      s = out.state;
    }
    const race = engine.view(s).race;
    assert.deepEqual([race.done, race.standings.length, race.choices.length, race.dealsLeft], [true, 16, 0, 0]);
    refused(s, { type: 'deal' });
  }
  assert.ok(calm > 50, `落ち着けで走った ${calm}`);
  assert.ok(brakes > 0, 'ブレーキが一度も出ていない');
});

test('MVP 悔いの1区間：言われたとおりに入れ替えて走り直すと、言われた秒だけ速くなり、その順位になる', () => {
  const seen = { swap: 0, bench: 0 };
  for (let seed = 1; seed <= 150; seed += 1) {
    const entry = until(seed, 'entry');
    if (phase(entry) !== 'entry') continue;
    const lineup = engine.view(entry).entry.auto;
    const race = (order) => {
      let s = step(entry, { type: 'enter', lineup: order }).state;
      // 2区は手の1枚目の札。札は並びによらないので、走り直しても同じ
      for (let section = 1; section <= 8; section += 1) s = step(s, { type: 'run', call: section === 2 ? s.day.hand[0] : null }).state;
      return engine.view(step(s, { type: 'next' }).state).result;
    };
    const mine = race(lineup);
    if (!mine.regret) continue;
    const { kind, a, b, gainSec, rank } = mine.regret;
    const order = lineup.slice();
    order[a.section - 1] = b.memberId;
    if (kind === 'swap') order[b.section - 1] = a.memberId;
    const fixed = race(order);
    assert.deepEqual([mine.total - fixed.total, fixed.rank], [gainSec, rank], `seed ${seed}`);
    seen[kind] += 1;
  }
  assert.ok(seen.swap > 0 && seen.bench > 0, JSON.stringify(seen));
});

// 企画書7節（D-061）：評判は毎年の成績で動く
const BY_YEAR = { failed: -8, ran: 1, seeded: 4, top3: 7, won: 12 };
const reputationOf = (years, start = 0) =>
  years.reduce((r, y) => Math.max(0, Math.min(100, r + BY_YEAR[!y.ran ? 'failed' : y.rank === 1 ? 'won' : y.rank <= 3 ? 'top3' : y.rank <= 8 ? 'seeded' : 'ran'] - (y.spared ? 20 : 0))), start);

test('MVP 契約の判定：3つの終わり方（名将・勇退・解任）がどれも出て、年の記録と合う', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 3000 && seen.size < 3; seed += 1) {
    const s = drive(create(seed, { mode: seed % 2 ? 'normal' : 'easy' }));
    const c = engine.view(s).contract;
    const fails = c.years.map((y) => y.qualifier !== null && !y.qualifier.passed);
    // 続けて落ちて、評判（その年に画面に出ていた数）が40に届かなければ解任。10年目は勇退
    const dismissed = fails.some((f, i) => i > 0 && i < 9 && f && fails[i - 1] && c.years[i].prestige.before < 40);
    const want = dismissed ? 'dismissed' : c.wins > 0 ? 'legend' : 'retired';
    assert.equal(c.ending, want, `seed ${seed}`);
    if (!dismissed) assert.equal(c.years.length, 10);
    seen.add(c.ending);
  }
  assert.equal(seen.size, 3, [...seen].join(','));
});

// 1番目の候補が入ったときの総合
const firstJoined = (over) => step(create(77, over), { type: 'recruit', picks: [0, 1, 2] }).events.find((e) => e.type === 'joined').members.map((m) => m.total);

test('MVP 評判：毎年の成績で動き、契約の終わりに保存へ入り、次の契約の新入生に乗る', () => {
  const done = drive(create(5));
  const profile = save.settle(save.emptyProfile(), done);
  assert.equal(profile.prestige, reputationOf(engine.view(done).contract.years));
  assert.equal(engine.view(create(6, { carry: save.carry(profile) })).prestige, profile.prestige);
  const plain = firstJoined();
  assert.deepEqual(firstJoined({ carry: { prestige: 100 } }), plain.map((t) => t + 8)); // 企画書7節：評判 ÷ 100 × 8
});

test('MVP 名鑑と記録：契約を重ねると、卒業生の名鑑（40人まで）と区間の記録が残り、読み戻せる', () => {
  let profile = save.emptyProfile();
  for (let seed = 1; seed <= 60; seed += 1) profile = save.settle(profile, drive(create(seed, { mode: 'easy', carry: save.carry(profile) })));
  const read = save.unpack(save.pack({ profile, run: null }));
  assert.equal(read.broken, false);
  const view = save.profileView(read.profile);
  assert.deepEqual([view.contracts, view.alumni.length, view.sections.length], [60, 40, 8]);
  assert.ok(view.wins > 0 && view.bestRank === 1);
  assert.ok(view.alumni.every((a) => a.prizes.length > 0 && a.school.name === '遠野'));
  assert.ok(view.sections.some((s) => s.holder && s.holder.school === '遠野'), '区間新が1つも残っていない');
});

test('MVP 続きから：春に保存した文字列から読んで遊ぶと、そのまま遊んだのと同じ結果になる', () => {
  for (const year of [1, 2, 3, 7]) {
    const spring = drive(create(8, { mode: 'easy' }), (s) => phase(s) === 'recruit' && engine.view(s).year === year);
    assert.equal(engine.view(spring).year, year);
    const read = save.unpack(save.pack({ profile: save.emptyProfile(), run: save.checkpoint(spring) }));
    assert.equal(read.broken, false);
    assert.deepEqual(save.runView(read.run), { school: { name: '遠野', color: 'gold' }, mode: { key: 'easy', label: '接待' }, year, years: 10, exempt: engine.view(spring).exempt });
    assert.deepEqual(drive(read.run), drive(spring));
  }
  assert.equal(save.checkpoint(until(8, 'train')), null);
});

test('MVP 通常と接待：接待は新入生の総合が +6 で、契約の終わりまで通る', () => {
  const plain = firstJoined();
  assert.deepEqual(firstJoined({ mode: 'easy' }), plain.map((t) => t + 6));
  const s = drive(create(9, { mode: 'easy' }));
  assert.deepEqual([phase(s), engine.view(s).mode.label], ['contract', '接待']);
});
