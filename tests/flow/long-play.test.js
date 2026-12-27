'use strict';
// 通しプレイと保存の往復（持ち主：qa）。中身は long-play.js（`node tests/flow/long-play.js` で1万回）。
// ここでは同じ関数を、シード1から250契約だけ回す（10年制では解任が1%前後で、100契約では出ない）（docs/backlog.md の T-303 の完了条件4）。

const test = require('node:test');
const assert = require('node:assert/strict');
const { longPlay, wantedPrestiges } = require('./long-play.js');

test('通しプレイ250契約と保存の往復：例外も約束の外れもなく、終わり方3つと評判0・100が出る', () => {
  const { passed, failures, missing } = longPlay({ n: 250, from: 1 });
  const first = failures[0] ? `シード ${failures[0].seed}、${failures[0].step} 手目：${failures[0].message}（${failures[0].repro}）` : '';
  assert.deepEqual([failures.length, first, missing, passed], [0, '', [], 250]);
});

test('名門度0・100の契約は、その名門度で始めるシード（1〜25、26〜50）が範囲にあるときだけ求める', () => {
  const cases = [
    [10000, 1, [0, 100]], // 既定の1万回
    [250, 1, [0, 100]], // 上の250契約
    [100, 25, [0, 100]],
    [100, 26, [100]],
    [100, 50, [100]],
    [100, 51, []],
    [300, 501, []],
  ];
  for (const [n, from, want] of cases) assert.deepEqual(wantedPrestiges(n, from), want, `--n ${n} --from ${from}`);
});
