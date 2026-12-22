// 【動き】の完了条件のテスト：名鑑と記録の画面の、名鑑へ送るボタン（docs/backlog.md の T-403 の5。持ち主：e2e）
// 開いた直後に送らずに見え、押すと名鑑の見出しが見える所まで送る。1人もいなければ出ない
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { guard, noTapGuard, pathOf, waitReady, watchStorage } from './support.mjs';

const JUMP = '#app [data-key="alumni"]';

async function open({ app, browser }, preset) {
  const net = await guard(browser);
  await watchStorage(browser);
  await app.open(pathOf({ screen: 'records', preset }, { selftest: false }));
  await waitReady(browser);
  await noTapGuard(browser);
  return net;
}

// 画面の様子。top・bottom は見えている範囲から測る。floor：主ボタンの置き場の上端（ここから下は隠れる）
const read = (browser) => browser.evaluate((jump) => {
  const app = document.getElementById('app');
  const box = (n) => { const r = n.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; };
  const button = app.querySelector(jump);
  const heading = [...app.querySelectorAll('h2')].find((n) => n.textContent.includes('名鑑'));
  const row = app.querySelector('.grads li');
  return {
    screen: app.getAttribute('data-screen'),
    text: app.textContent,
    y: scrollY,
    height: innerHeight,
    floor: app.querySelector('.foot').getBoundingClientRect().top,
    alumni: globalThis.Dopa.ui.profileView().alumni.length,
    label: button && button.textContent,
    button: button && box(button),
    heading: heading && box(heading),
    row: row && box(row),
    wrote: window.__dopaStorage.length,
    problems: window.__dopaProblems,
  };
}, JUMP);

const seen = (b, floor) => b.top >= 0 && b.bottom <= floor; // まるごと見えている

test('records jump', async ({ app, browser }) => {
  const net = await open({ app, browser }, null);
  const before = await read(browser);
  expect(before.alumni).toBeGreaterThan(0);
  expect.soft([before.y, before.label]).toEqual([0, `卒業生の名鑑（${before.alumni}人）を見る`]);
  expect.soft(seen(before.button, before.floor)).toBe(true); // 送らずに見える
  if (before.height <= 640) expect.soft(seen(before.heading, before.floor)).toBe(false); // 低い画面では、名鑑は下に隠れている（ボタンの出番がある）

  await browser.locator(JUMP).tap();
  const after = await read(browser);
  expect.soft(after.y).toBeGreaterThan(0);
  expect.soft(after.heading.top).toBeLessThan(before.heading.top);
  expect.soft(seen(after.heading, after.floor)).toBe(true); // 名鑑の見出しが見える
  expect.soft(seen(after.row, after.floor)).toBe(true); // 1人目の行も見える
  expect.soft([after.screen, after.text, after.wrote]).toEqual(['records', before.text, before.wrote]); // 送るだけ。画面も保存も変わらない
  expect.soft([...after.problems, ...net]).toEqual([]);
});

test('records jump none', async ({ app, browser }) => {
  const net = await open({ app, browser }, 'new');
  const now = await read(browser);
  expect.soft([now.alumni, now.label]).toEqual([0, null]);
  expect.soft([...now.problems, ...net]).toEqual([]);
});
