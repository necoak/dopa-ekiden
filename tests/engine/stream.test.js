'use strict';
// 名前付きの流れと正規分布。docs/api.md 1節「乱数の約束」。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngine } = require('../helpers/engine.js');

const { rng } = loadEngine();
const take = (r, n) => Array.from({ length: n }, () => r.next());

test('stream：同じシードと同じ名前なら同じ並び。シードは create と同じく文字列でもよい', () => {
  assert.deepEqual(take(rng.stream(7, 'form', 1, 'm001'), 20), take(rng.stream(7, 'form', 1, 'm001'), 20));
  assert.deepEqual(take(rng.stream('襷', 'form'), 20), take(rng.stream(rng.toSeed('襷'), 'form'), 20));
});

test('stream：シード・名前・数・区切りの位置のどれが違っても、別の並び', () => {
  const streams = [
    rng.stream(7, 'form', 1, 'm001'), rng.stream(8, 'form', 1, 'm001'), rng.stream(7, 'reel', 1, 'm001'),
    rng.stream(7, 'form', 2, 'm001'), rng.stream(7, 'form', 1, 'm002'), rng.stream(7, 'form', 1),
    rng.stream(7, 'form', 11), rng.stream(7, 'form1', 1), rng.stream(7, 'ab', 'c'), rng.stream(7, 'a', 'bc'),
  ].map((r) => take(r, 50));
  const all = streams.flat();
  assert.equal(new Set(all).size, all.length, '別の流れに同じ数が出ている');
});

test('stream：ほかの流れを何回引いても変わらない', () => {
  const want = take(rng.stream(3, 'b'), 10);
  const a = rng.stream(3, 'a');
  const b = rng.stream(3, 'b');
  const got = Array.from({ length: 10 }, (_, i) => {
    take(a, i);
    return b.next();
  });
  assert.deepEqual(got, want);
});

test('stream：番号だけが続く流れの最初の数が、0〜1にむらなく散り、となりと似ない', () => {
  const n = 20000;
  const first = Array.from({ length: n }, (_, i) => rng.stream(1, 'form', i).next());
  const bins = new Array(10).fill(0);
  for (const v of first) bins[Math.floor(v * 10)] += 1;
  for (const c of bins) assert.ok(Math.abs(c - n / 10) < 200, `かたより ${bins}`);
  let cov = 0;
  for (let i = 1; i < n; i += 1) cov += (first[i] - 0.5) * (first[i - 1] - 0.5);
  assert.ok(Math.abs((cov / (n - 1)) * 12) < 0.03, `となりとの相関 ${(cov / (n - 1)) * 12}`);
});

test('normal：平均と標準偏差が合い、1σの外が約32%、2σの外が約4.6%。いつも2回だけ引く', () => {
  const r = rng.create(21);
  const n = 50000;
  const xs = Array.from({ length: n }, () => r.normal(24, 5));
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / n);
  assert.ok(Math.abs(mean - 24) < 0.1, `平均 ${mean}`);
  assert.ok(Math.abs(sd - 5) < 0.1, `標準偏差 ${sd}`);
  const outside = (k) => xs.filter((x) => Math.abs(x - 24) > 5 * k).length / n;
  assert.ok(Math.abs(outside(1) - 0.3173) < 0.01, `1σの外 ${outside(1)}`);
  assert.ok(Math.abs(outside(2) - 0.0455) < 0.005, `2σの外 ${outside(2)}`);

  const a = rng.create(5);
  const b = rng.create(5);
  a.normal(0, 1);
  take(b, 2);
  assert.equal(a.next(), b.next(), '2回引いたあとと同じ所にいる');
  assert.equal(rng.create(5).normal(10, 0), 10);
});
