// 【動き】の完了条件のテスト：本番の画面（docs/backlog.md の T-204 の3〜5、T-403 の4。持ち主：e2e）
// タイトルから入り、本物の操作（tap）で進める。声が渡ったか、何区間走ったかは、エンジンの見せる値（ui.view()）で確かめる
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { PAGE, guard, noTapGuard, readRoads, useSeed, waitReady } from './support.mjs';

const PRIMARY = '#app [data-primary]';
const COUNT = 8; // 区間の数
const CALLS = 3; // 1回の大会で使える声（企画書5節）
const LABEL = { push: '「行け！」でスピン', calm: '「落ち着け」でスピン' };

const spin = (browser) => browser.locator(PRIMARY).tap();
const call = (browser, key) => browser.locator(`#app [data-key="call-${key}"]`).tap();

// 画面の様子。places：主ボタンと、あれば声のボタン2つの場所（左・上・右・下）
const read = (browser) => browser.evaluate(() => {
  const app = document.getElementById('app');
  const text = (s) => { const n = app.querySelector(s); return n ? n.textContent : null; };
  const calls = [...app.querySelectorAll('[data-key^="call-"]')];
  const place = (n) => { const r = n.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round).join(); };
  const v = globalThis.Dopa.ui.view();
  return {
    screen: app.getAttribute('data-screen'),
    phase: v.phase,
    ran: v.race.runs.map((x) => `${x.section} ${x.call}`),
    left: text('.calls-left'),
    day: text('.strip'),
    title: text('.relay-title'),
    lost: v.race.nextHandoffLost,
    next: text('.relay-section'),
    primary: text('[data-primary]'),
    picked: calls.filter((n) => n.getAttribute('aria-pressed') === 'true').map((n) => n.getAttribute('data-key').slice(5)).join(),
    off: calls.filter((n) => n.disabled).length,
    places: { primary: place(app.querySelector('[data-primary]')), calls: calls.map(place).join(' ') },
  };
});

// タイトルから本番の1区の前まで進む
async function enter({ app, screen, browser }) {
  const net = await guard(browser);
  await app.open(PAGE);
  await waitReady(browser);
  await noTapGuard(browser);
  const road = (await readRoads(browser)).find((r) => r.phases.includes('race'));
  expect(road).toBeDefined();
  await useSeed(browser, road.seed);
  await screen.getByRole('button', '通常ではじめる').tap();
  await browser.locator(PRIMARY).tap();
  for (let i = 0; i < 80; i++) {
    const at = await browser.evaluate(() => document.getElementById('app').getAttribute('data-screen'));
    if (at === 'race') break;
    if (at === 'recruit') for (const n of [0, 1, 2]) await browser.locator('#app button[aria-pressed]').nth(n).tap();
    await browser.locator(PRIMARY).tap();
  }
  const start = await read(browser);
  expect(start.screen).toBe('race');
  expect(start.phase).toBe('race');
  expect(start.ran).toEqual([]);
  return { net, start };
}
const noProblems = async (browser, net) => expect.soft([...(await browser.evaluate(() => window.__dopaProblems)), ...net]).toEqual([]);

// T-204 の3：声のボタンは選ぶだけ。もう一度で外れ、もう片方で替わる。主ボタンの文言でも分かり、走ると外れる
test('race call pick', async ({ app, screen, browser }) => {
  const { net, start } = await enter({ app, screen, browser });
  expect.soft([start.picked, start.primary, start.left, start.off]).toEqual(['', 'スピン', `残り${CALLS}回`, 0]);
  const steps = [['push', 'push'], ['push', ''], ['calm', 'calm'], ['calm', ''], ['push', 'push'], ['calm', 'calm'], ['push', 'push']];
  for (const [key, want] of steps) {
    await call(browser, key);
    // ほかは何も変わらない：走らず、残りも減らず、ボタンも動かない
    expect.soft(await read(browser)).toEqual({ ...start, picked: want, primary: want ? LABEL[want] : 'スピン' });
  }
  await spin(browser);
  const after = await read(browser);
  expect.soft([after.ran.length, after.picked, after.primary]).toEqual([1, '', 'スピン']);
  await noProblems(browser, net);
});

// T-204 の4：選んだ声がその区間に渡る。使ったぶんだけ残りが減り、0になると押せない
test('race call run', async ({ app, screen, browser }) => {
  const { net } = await enter({ app, screen, browser });
  const plan = ['push', null, 'calm', null, 'push', null, null, null]; // 声なしの区間は、残りが減らない
  const ran = [];
  let left = CALLS;
  for (const [i, key] of plan.entries()) {
    if (key) await call(browser, key);
    await spin(browser);
    ran.push(`${i + 1} ${key}`);
    if (key) left -= 1;
    const now = await read(browser);
    expect.soft(now.ran).toEqual(ran);
    if (i + 1 === COUNT) break;
    expect.soft([now.left, now.off, now.picked]).toEqual([`残り${left}回`, left === 0 ? 2 : 0, '']);
    if (left > 0) continue;
    // 残り0：押しても選ばれない（押せないボタンは tap が待ち続けるので、ページの中で押す）
    await browser.evaluate(() => document.querySelectorAll('#app [data-key^="call-"]').forEach((n) => n.click()));
    expect.soft(await read(browser)).toEqual(now);
  }
  await noProblems(browser, net);
});

// T-204 の5：1タップで1区間。4区（1日目）と5区（2日目）のあいだでも止まらず、8タップで終わる。主ボタンも声のボタンも動かない
// T-403 の4：台の帯の日は、下に出ている結果の区間の日（4区のあとも1日目）。次から2日目になることは、次の走者の見出しで分かる
const DAY1 = '1日目（往路）';
const DAY2 = '2日目（復路）';
const dayOf = (section) => (section <= 4 ? DAY1 : DAY2);
test('race eight spins', async ({ app, screen, browser }) => {
  const { net, start } = await enter({ app, screen, browser });
  const sections = await browser.evaluate(() => globalThis.Dopa.ui.view().race.sections.map((s) => s.name + s.trait));
  expect(sections.length).toBe(COUNT);
  let now = start;
  for (let n = 1; n <= COUNT; n++) {
    expect.soft([now.primary, now.next]).toEqual(['スピン', sections[n - 1]]);
    expect.soft(now.day).toContain(dayOf(Math.max(1, n - 1))); // 1区の前だけは、これから走る区間の日
    if (n === 5) expect(now.lost).toBe(false); // 5区は翌日の出発なので、繰り上げは付かない（企画書）
    if (!now.lost) expect.soft(now.title).toBe(n === 5 ? '次の走者（ここから2日目の復路）' : '次の走者');
    expect.soft(now.places).toEqual(start.places);
    await spin(browser);
    now = await read(browser);
    expect.soft([now.screen, now.ran.length]).toEqual(['race', n]);
  }
  expect.soft([now.primary, now.next, now.left]).toEqual(['結果へ', null, null]);
  expect.soft(now.day).toContain(dayOf(COUNT));
  expect.soft(now.places.primary).toBe(start.places.primary);
  await spin(browser);
  expect.soft(await browser.evaluate(() => globalThis.Dopa.ui.view().phase)).toBe('result');
  await noProblems(browser, net);
});
