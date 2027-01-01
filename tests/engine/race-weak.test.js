'use strict';
// いまの弱点（企画書3節「いまの弱点」）。Dopa.race.weakSections。期待する値は、企画書の決まりを別の書き方で計算したもの。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');
const { randomChooser, play } = require('../helpers/season.js');

const Dopa = loadEngineFast();
const KEYS = ['speed', 'stamina', 'mountain', 'rough', 'nerve'];
const weak = (members, D = Dopa) => D.race.weakSections(members).map((s) => s.no);
// 能力を [スピード, スタミナ, 山, 悪路, 本番力] で書いた部員たち
const team = (rows, over = {}) => rows.map((row, i) => ({ id: `m${i}`, type: 'sprint', rest: 0, abilities: Object.fromEntries(KEYS.map((k, n) => [k, row[n]])), ...over }));
const nine = (row) => Array.from({ length: 9 }, () => row);

// 企画書の表から写した、区間の [係数, 能力の重み] と、型の [足す数, 向く区間]
const SECTIONS = [
  [1, { nerve: 0.6, speed: 0.4 }], [2.5, { speed: 0.5, stamina: 0.5 }], [1.5, { speed: 0.6, rough: 0.4 }], [4, { mountain: 1 }],
  [2.5, { mountain: 0.5, rough: 0.5 }], [1.5, { speed: 0.6, rough: 0.4 }], [2.5, { stamina: 1 }], [2, { nerve: 0.5, stamina: 0.5 }],
];
const TYPES = [
  [{ speed: 28 }, [2, 3, 6]], [{ speed: 16, stamina: 16 }, [2, 7]], [{ stamina: 28 }, [7]], [{ mountain: 28 }, [4]], [{ rough: 16, nerve: 16 }, [1, 5, 8]],
];
const secOf = (abilities, [k, weights]) => -k * (Object.entries(weights).reduce((sum, [key, w]) => sum + abilities[key] * w, 0) - 50);

// members を rows の区間に1人ずつ置く、全部の並べ方の中の、合計のいちばん小さいもの
function smallest(members, sections) {
  const cost = members.map((m) => sections.map((s) => secOf(m.abilities, s)));
  const used = members.map(() => false);
  let best = Infinity;
  const place = (at, sum) => {
    if (at === sections.length) {
      if (sum < best) best = sum;
      return;
    }
    for (let m = 0; m < members.length; m += 1) {
      if (used[m]) continue;
      used[m] = true;
      place(at + 1, sum + cost[m][at]);
      used[m] = false;
    }
  };
  place(0, 0);
  return best;
}

// 素朴な計算：区間ごとの伸びしろ（秒）
function gainsOf(members) {
  const now = smallest(members, SECTIONS);
  const mean = members.reduce((sum, m) => sum + KEYS.reduce((x, k) => x + m.abilities[k], 0) / 5, 0) / members.length;
  return SECTIONS.map((section, i) => {
    const rest = smallest(members, SECTIONS.filter((_, j) => j !== i));
    const rookies = TYPES.filter(([, suits]) => suits.includes(i + 1)).map(([bonus]) => {
      const base = mean - Object.values(bonus).reduce((a, b) => a + b, 0) / 5;
      return secOf(Object.fromEntries(KEYS.map((k) => [k, base + (bonus[k] || 0)])), section);
    });
    return now - (Math.min(...rookies) + rest);
  });
}
function weakBySlow(members) {
  const rows = gainsOf(members).map((sec, i) => ({ no: i + 1, sec: Math.round(sec * 1e6) / 1e6 }));
  const first = rows.reduce((a, b) => (b.sec > a.sec ? b : a));
  if (first.sec <= 0) return [];
  const second = rows.filter((r) => r !== first).reduce((a, b) => (b.sec > a.sec ? b : a));
  return second.sec > 0 && second.sec >= first.sec / 2 ? [first.no, second.no] : [first.no];
}

test('9人 × 8区間の全部の並べ方を試す素朴な計算と、20の春（1〜10年目）で同じ', () => {
  const springs = [];
  for (let seed = 1; springs.length < 20; seed += 1) {
    play(Dopa, Dopa.season.create({ seed }), { choose: randomChooser(Dopa, seed), visit: (s) => s.phase === 'recruit' && springs.length < 20 && springs.push(s) });
  }
  assert.equal(new Set(springs.map((s) => s.year)).size, 10);
  const kinds = new Set();
  for (const s of springs) {
    const got = weak(s.members);
    assert.deepEqual(got, weakBySlow(s.members), `${s.year}年目`);
    kinds.add(got.join());
  }
  assert.ok(kinds.size >= 4, [...kinds].join(' / '));
});

test('手計算：全員がすべて50なら、4区（22.4 × 4 ＝ 89.6秒）と7区（22.4 × 2.5 ＝ 56秒。半分以上）', () => {
  const flat = team(nine([50, 50, 50, 50, 50]));
  const want = [3.2, 24, 16.8, 89.6, 4, 16.8, 56, 3.2]; // 企画書の「部員なみの選手」：総合50で、短距離型ならスピード 72.4・ほかは 44.4
  gainsOf(flat).forEach((sec, i) => assert.ok(Math.abs(sec - want[i]) < 1e-9, `${i + 1}区 ${sec}`));
  assert.deepEqual(weak(flat), [4, 7]);
});

test('手計算：2つ目は、1つ目の半分以上あるときだけ', () => {
  // 1人だけ山100：4区は足りている。7区 2.5 ×（51.11 ＋ 22.4 − 50）＝ 58.8秒、2つ目の2区は 26.8秒で、半分の 29.4秒に届かない
  const climber = team([...nine([50, 50, 50, 50, 50]).slice(1), [50, 50, 100, 50, 50]]);
  assert.deepEqual(weak(climber), [7]);
  const gains = gainsOf(climber);
  assert.ok(Math.abs(gains[6] - 58.7778) < 0.001 && Math.abs(gains[1] - 26.7778) < 0.001 && gains[3] < 0, gains.join());
});

test('手計算：伸びしろが同じなら、番号の小さい区間から（3区と6区は、同じ能力・同じ係数）。1つまでにすると3区だけ', () => {
  const strong = team(nine([50, 75, 75, 50, 50])); // 総合60。3区と6区が 1.5 ×（71.2 − 50）＝ 31.8秒、4区が 4 ×（82.4 − 75）＝ 29.6秒
  assert.deepEqual(gainsOf(strong).map((x) => Math.round(x * 10) / 10).slice(2, 6), [31.8, 29.6, -2.2, 31.8]);
  assert.deepEqual(weak(strong), [3, 6]);
  const D = loadEngineFast();
  D.config.recruit.weak.max = 1;
  assert.deepEqual(weak(strong, D), [3]);
});

test('手計算：どの区間も伸びしろが0秒以下なら、1つも出ない', () => {
  // 区間ごとに、その区間の能力だけが100の8人（と、もう1人）。部員なみの選手は総合36くらいなので、だれにも勝てない
  const experts = team(SECTIONS.map(([, weights]) => KEYS.map((k) => (weights[k] ? 100 : 1))).concat([[1, 1, 1, 1, 1]]));
  assert.ok(gainsOf(experts).every((sec) => sec < 0));
  assert.deepEqual(weak(experts), []);
});

test('故障中の部員も数え、型・素質・学年は使わない', () => {
  const rows = [...nine([50, 50, 50, 50, 50]).slice(1), [50, 50, 100, 50, 50]];
  for (const over of [{ rest: 1 }, { type: 'mountain' }, { pace: 'lazy', read: 'gamble' }, { grade: 4 }]) assert.deepEqual(weak(team(rows, over)), [7]);
});

test('ライバルの力・突破ライン・候補・素質を替えても、弱点は変わらない', () => {
  const D = loadEngineFast();
  D.config.race.rivals.weakest = 90;
  D.config.qualifier.line = 10;
  for (let seed = 1; seed <= 30; seed += 1) {
    const s = Dopa.season.create({ seed });
    const shown = Dopa.season.view(s).recruit.weak;
    assert.ok(shown.length >= 1, '1年目の春から出る');
    assert.deepEqual(D.season.view(s).recruit.weak, shown);
    const other = structuredClone(s);
    other.candidates.reverse().forEach((c, i) => Object.assign(c, { index: i, type: 'rough', pace: 'late' }));
    for (const m of other.members) m.pace = 'lazy';
    assert.deepEqual(Dopa.season.view(other).recruit.weak, shown);
  }
});
