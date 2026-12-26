'use strict';
// 改造の段1（コミット 790f331）で保存したデータが、そのまま読めて、続けられる（docs/api.md 11.2節「称号」、docs/backlog.md T-623 完了条件6）。
// 途中の契約は state の版4 なので、段3で足した部費とスポンサーを数えて、版5 に読み替える（docs/api.md 11.3節「state と保存」。T-631 完了条件7）。
//
// tests/helpers/save-stage1.json は、そのコミットのエンジンで作った本物の保存の文字列。
// 接待のシード 1〜6 の契約を settle した名鑑20人と、シード 1002 の4年目の春（区間賞のある部員が3人いる途中の契約）。
// 決め方は { recruit: 'type', policy: 'random', lineup: 'fit', call: 'smart' }。区間賞には、まだ天候（weather）がない。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadEngineFast } = require('../helpers/engine.js');
const { randomChooser, play, deepFreeze } = require('../helpers/season.js');

const Dopa = loadEngineFast();
const { save, season } = Dopa;
const OLD = fs.readFileSync(path.join(__dirname, '..', 'helpers', 'save-stage1.json'), 'utf8').trim();
const raw = JSON.parse(OLD);
// 読み替えた途中の契約：終わった3年は 3位・優勝・優勝。スポンサーは 1 → 2 → 4 → 5社（上限）、評判は契約の始まりから +7・+12・+12、
// この春の部費は 大学100 ＋ 評判 ＋ 優勝80 ＋ 20 × 5社
const { policy, ...oldTrain } = raw.run.train;
const START = raw.run.prestige;
const REPUTATION = [0, 7, 19, 31].map((n) => Math.min(100, START + n));
const incomeOf = (i, result, sponsors) => 100 + Math.floor(REPUTATION[i] / 2) + result + 20 * sponsors;
const HISTORY = raw.run.history.map((y, i) => ({ ...y, prestige: { before: REPUTATION[i], after: REPUTATION[i + 1] }, income: [incomeOf(1, 60, 2), incomeOf(2, 80, 4), incomeOf(3, 80, 5)][i], spared: false }));
const MONEY = HISTORY[2].income;
const RUN = { ...raw.run, v: 5, prestige: REPUTATION[3], prestigeStart: START, history: HISTORY, lastRanks: null, money: MONEY, sponsors: 5, menus: {}, train: { ...oldTrain, base: null } };
const change = (edit) => {
  const data = JSON.parse(OLD);
  edit(data);
  return save.unpack(JSON.stringify(data));
};

test('段1の保存データ（名鑑20人と途中の契約）が broken なしで読める。名鑑・記録・評判は1文字も変わらず、途中の契約は部費・スポンサー・評判を数えて版5 になる', () => {
  assert.deepEqual([raw.format, raw.run.v, raw.profile.alumni.length], [2, 4, 20]);
  assert.ok(!OLD.includes('weather') && raw.run.members.filter((m) => m.prizes.length).length === 3);
  const read = save.unpack(OLD);
  assert.deepEqual(raw.run.history.map((y) => y.rank), [3, 1, 1]);
  assert.deepEqual(read, { profile: raw.profile, run: RUN, broken: false });
  // 書き直しても、profile は1文字も変わらず、途中の契約は部費・スポンサーと練習のほかは変わらない。もう一度読んでも同じ
  const packed = save.pack(read);
  assert.equal(JSON.stringify(JSON.parse(packed).profile), JSON.stringify(raw.profile));
  const { v, money, sponsors, train, lastRanks, menus, prestige, prestigeStart, history, ...kept } = JSON.parse(packed).run;
  const { v: oldVersion, train: before, prestige: start, history: rows, ...was } = raw.run;
  assert.deepEqual([prestige, prestigeStart, history], [REPUTATION[3], start, HISTORY]);
  assert.equal(JSON.stringify(kept), JSON.stringify(was));
  assert.deepEqual([v, lastRanks, menus, money, sponsors, train, before.last, policy], [5, null, {}, MONEY, 5, { done: 0, last: null, teamDelta: before.teamDelta, base: null }, null, before.policy]);
  assert.deepEqual(save.unpack(packed), read);
  assert.equal(season.FORMAT, 5);
  // 天候の称号は付かず、ほかは区間賞から付く
  const view = save.profileView(read.profile);
  assert.equal(view.alumni.length, 20);
  const keys = view.alumni.flatMap((a) => a.titles.map((t) => t.key));
  assert.ok(view.alumni.every((a) => a.titles.length > 0) && keys.includes('record') && !keys.includes('snow') && !keys.includes('rain'));
  assert.equal(save.runView(read.run).year, 4);
});

test('途中の契約を、そのまま契約の終わりまで続けられる。天候のある区間賞と混ざっても、往復で同じ', () => {
  let mixed = 0;
  for (let seed = 0; seed < 25; seed += 1) {
    const { profile, run } = deepFreeze(save.unpack(OLD));
    const end = play(Dopa, run, { choose: randomChooser(Dopa, seed), visit: (s, a, { state }) => season.view(state) });
    assert.equal(end.phase, 'contract');
    const after = save.settle(profile, end);
    assert.deepEqual([after.contracts, after.alumni.length], [profile.contracts + 1, Math.min(40, 20 + end.alumni.length)]);
    const packed = save.pack({ profile: after, run: null });
    assert.deepEqual(save.unpack(packed), { profile: after, run: null, broken: false });
    if (packed.includes('"weather":')) mixed += 1;
  }
  assert.ok(mixed > 5, `${mixed}`);
});

test('いまのエンジンの、天候のある区間賞も、保存して同じに戻る。知らない天候なら、名鑑はその1件だけ、途中の契約は全部を捨てる', () => {
  const good = change((d) => {
    d.profile.alumni[3].prizes[0].weather = 'snow';
    d.run.members[0].prizes[0].weather = 'rain';
  });
  assert.deepEqual([good.broken, good.profile.alumni[3].prizes[0].weather, good.run.members[0].prizes[0].weather], [false, 'snow', 'rain']);
  assert.ok(Dopa.member.titles(good.profile.alumni[3].prizes).some((t) => t.label === '雪将軍'));
  for (const bad of ['fog', '', null, 3, 'toString', {}]) {
    const one = change((d) => (d.profile.alumni[3].prizes[0].weather = bad));
    assert.equal(one.broken, true);
    assert.deepEqual([one.profile.alumni, one.run], [raw.profile.alumni.filter((a, i) => i !== 3), RUN], JSON.stringify(bad));
    const run = change((d) => (d.run.members[0].prizes[0].weather = bad));
    assert.deepEqual(run, { profile: raw.profile, run: null, broken: true }, JSON.stringify(bad));
  }
});
