// 【動き】の完了条件のテスト：タイトルから始めて主ボタンを押し続けると、1回の遊びが最後まで進んでタイトルに戻る（T-006 の5。持ち主：e2e）
// エンジンが差し替わっても（T-106）直さずに使う。だから、終わるまでの回数や局面の名前など、エンジンによって変わるものを前提にしない
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { PAGE, guard, waitReady, watchStorage } from './support.mjs';

const MAX_PRESSES = 400; // この回数までに終わる約束（docs/backlog.md の T-006 の5）
const FIXED_RANDOM = 0.5; // 画面が決める1回ごとのシードを毎回同じにする（落ちたときに同じ道をたどれるように）

const MODES = [
  { name: 'flow normal', start: '通常ではじめる' },
  { name: 'flow easy', start: '接待ではじめる' },
];

for (const m of MODES) {
  test(m.name, async ({ app, screen, browser }) => {
    const net = await guard(browser);
    await watchStorage(browser);
    await browser.addInitScript((v) => {
      Math.random = () => v;
    }, FIXED_RANDOM);
    // 引数なしで開く。?seed などを付けると画面が保存を止めるので、「何も書かれない」を確かめたことにならない
    await app.open(PAGE);
    await waitReady(browser);
    const now = () => browser.evaluate(() => document.getElementById('app').getAttribute('data-screen'));
    expect(await now()).toBe('title');

    await screen.getByRole('button', m.start).tap();
    expect(await now()).toBe('play');

    let presses = 0;
    let at = 'play';
    while (at === 'play' && presses < MAX_PRESSES) {
      await screen.getByRole('button', '進む').tap();
      presses += 1;
      at = await now();
    }
    console.log(`${m.name}: 「進む」${presses}回で ${at}`);
    expect.soft(at).toBe('title'); // 400回以内にタイトルへ戻る
    expect.soft(presses).toBeGreaterThan(1); // 始めた直後に終わっていない

    const r = await browser.evaluate(() => ({ problems: window.__dopaProblems, writes: window.__dopaStorage, stored: localStorage.length }));
    expect.soft([...r.problems, ...net]).toEqual([]); // 例外・console.error・外部への通信
    expect.soft(r.writes).toEqual([]); // 書く・消す操作
    expect.soft(r.stored).toBe(0); // 残っているもの
  });
}
