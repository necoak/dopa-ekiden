'use strict';
// シード付き乱数のテスト。docs/api.md 1節「同じシードと同じ操作の並びなら同じ結果」。

const test = require('node:test');
const assert = require('node:assert');
const { loadEngine } = require('../helpers/engine.js');

const Dopa = loadEngine();

test('同じシードなら同じ並びが出る', () => {
  const a = Dopa.rng.create(12345);
  const b = Dopa.rng.create(12345);
  for (let i = 0; i < 200; i += 1) assert.strictEqual(a.next(), b.next());
});

test('違うシードなら違う並びになる', () => {
  const a = Dopa.rng.create(1);
  const b = Dopa.rng.create(2);
  let same = 0;
  for (let i = 0; i < 100; i += 1) if (a.next() === b.next()) same += 1;
  assert.ok(same < 5, '違うシードなのに並びがほぼ同じ');
});

test('next は 0 以上 1 未満', () => {
  const r = Dopa.rng.create(7);
  for (let i = 0; i < 5000; i += 1) {
    const v = r.next();
    assert.ok(v >= 0 && v < 1, '範囲外: ' + v);
  }
});

test('between は両端を含み、範囲の外に出ない', () => {
  const r = Dopa.rng.create(3);
  const seen = {};
  for (let i = 0; i < 4000; i += 1) {
    const v = r.between(2, 5);
    assert.ok(v >= 2 && v <= 5, '範囲外: ' + v);
    seen[v] = true;
  }
  assert.deepStrictEqual(Object.keys(seen).map(Number).sort(), [2, 3, 4, 5]);
});

test('between は max <= min でも min を返す', () => {
  const r = Dopa.rng.create(4);
  assert.strictEqual(r.between(5, 5), 5);
  assert.strictEqual(r.between(5, 3), 5);
});

test('weighted は重みに比例して選ぶ', () => {
  const r = Dopa.rng.create(13);
  const list = [
    { key: 'a', rate: 0.7 },
    { key: 'b', rate: 0.2 },
    { key: 'c', rate: 0.1 },
  ];
  const count = { a: 0, b: 0, c: 0 };
  const n = 30000;
  for (let i = 0; i < n; i += 1) count[r.weighted(list).key] += 1;
  assert.ok(Math.abs(count.a / n - 0.7) < 0.02, 'a: ' + count.a / n);
  assert.ok(Math.abs(count.b / n - 0.2) < 0.02, 'b: ' + count.b / n);
  assert.ok(Math.abs(count.c / n - 0.1) < 0.02, 'c: ' + count.c / n);
});

test('weighted は重みが0のものを選ばない', () => {
  const r = Dopa.rng.create(17);
  const list = [
    { key: 'a', rate: 1 },
    { key: 'zero', rate: 0 },
  ];
  for (let i = 0; i < 500; i += 1) assert.strictEqual(r.weighted(list).key, 'a');
});

test('shuffle は元の配列を書き換えず、中身を保つ', () => {
  const r = Dopa.rng.create(19);
  const src = [1, 2, 3, 4, 5, 6, 7, 8];
  const out = r.shuffle(src);
  assert.deepStrictEqual(src, [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepStrictEqual(out.slice().sort((a, b) => a - b), src);
});

test('文字列のシードも使える', () => {
  const a = Dopa.rng.create('ドパ襷');
  const b = Dopa.rng.create('ドパ襷');
  assert.strictEqual(a.next(), b.next());
  assert.notStrictEqual(Dopa.rng.toSeed('a'), Dopa.rng.toSeed('b'));
});
