'use strict';
// 通しプレイと保存の往復（持ち主：qa）。中身は long-play.js（`node tests/flow/long-play.js` で1万回）。
// ここでは同じ関数を、シード1から450契約だけ回す（T-645 の強さでは解任が0.4%前後で、はじめて出るのはシード427）（docs/backlog.md の T-303 の完了条件4）。

const test = require('node:test');
const assert = require('node:assert/strict');
const { longPlay, wantedPrestiges } = require('./long-play.js');

test('通しプレイ450契約と保存の往復：例外も約束の外れもなく、終わり方3つと評判0・100が出る', () => {
  const { passed, failures, missing } = longPlay({ n: 450, from: 1 });
  const first = failures[0] ? `シード ${failures[0].seed}、${failures[0].step} 手目：${failures[0].message}（${failures[0].repro}）` : '';
  assert.deepEqual([failures.length, first, missing, passed], [0, '', [], 450]);
});

test('名門度0・100の契約は、その名門度で始めるシード（1〜25、26〜50）が範囲にあるときだけ求める', () => {
  const cases = [
    [10000, 1, [0, 100]], // 既定の1万回
    [450, 1, [0, 100]], // 上の450契約
    [100, 25, [0, 100]],
    [100, 26, [100]],
    [100, 50, [100]],
    [100, 51, []],
    [300, 501, []],
  ];
  for (const [n, from, want] of cases) assert.deepEqual(wantedPrestiges(n, from), want, `--n ${n} --from ${from}`);
});
