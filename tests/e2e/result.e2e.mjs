// 【動き】の完了条件のテスト：大会の結果の画面（D-076。持ち主：e2e）。順位・悔い・選んだことの答えだけが出て、くわしい記録は「くわしく見る」の板にある
// タイトルから入り、本物の操作（tap）で進める。悔いの演出は motion.e2e.mjs、称号の中身は titles.e2e.mjs が見る
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { PAGE, findRoad, guard, noTapGuard, useSeed, waitReady } from './support.mjs';

const PRIMARY = '#app [data-primary]';
const COUNT = 8;
const press = (browser, key) => browser.locator(`#app [data-key="${key}"]`).tap();

const read = (browser) => browser.evaluate(() => {
  const app = document.getElementById('app');
  const main = app.querySelector(':scope > .screen:last-child');
  const box = app.querySelector('.sheet');
  const all = (root, s) => [...root.querySelectorAll(s)];
  const text = (root, s) => root.querySelector(s)?.textContent ?? null;
  return {
    rank: text(main, '.outcome-rank'), verdict: text(main, '.verdict'), legs: all(main, '.outcome-value').map((n) => n.textContent),
    regret: all(main, '.regret-text, .regret-none').length,
    answers: Object.fromEntries(all(main, '.chosen-rows > div').map((n) => [n.querySelector('dt').textContent, n.querySelector('dd').textContent])),
    details: all(main, '.log, .grads, .honors-card').length,
    primary: text(main, '[data-primary]'), inert: main.hasAttribute('inert'),
    bad: /undefined|null|NaN/.exec(app.textContent)?.[0] ?? null,
    sheet: box && { title: text(box, '.sheet-title'), rows: all(box, '.log-row').map((n) => [text(n, '.log-no'), text(n, '.log-name'), n.querySelector('.log-time').lastChild.textContent, text(n, '.log-tier')]), prizes: all(box, '.log-row').filter((n) => all(n, '.medal').some((m) => m.textContent === '区間賞')).length, grads: all(box, '.grad-name').map((n) => n.textContent), honors: all(box, '.honors-name').map((n) => n.textContent) },
  };
});
const look = (browser) => browser.evaluate(() => ({ html: document.querySelector('#app > .screen:last-child').outerHTML, y: scrollY, state: JSON.stringify(globalThis.Dopa.ui.app.state), sheets: document.querySelectorAll('#app .sheet').length }));

// 最初の大会と、区間賞のある大会で
for (const [name, prized] of [['first', false], ['prize', true]]) test(`result details ${name}`, async ({ app, screen, browser }) => {
  const net = await guard(browser);
  await app.open(PAGE);
  await waitReady(browser);
  await noTapGuard(browser);
  const road = await findRoad(browser, (r) => r.phases.includes('result'), { years: 2 });
  await useSeed(browser, road.seed);
  await screen.getByRole('button', '通常ではじめる').tap();
  // 着くまでは click() で飛ばす
  await browser.evaluate((need) => {
    const { ui } = globalThis.Dopa;
    for (let i = 0; i < 400; i++) {
      const v = ui.app.state ? ui.view() : null;
      if (v && v.phase === 'race' && v.race.done && (!need || v.race.runs.some((r) => r.isPrize))) return;
      document.querySelector('#app [data-primary]').click();
    }
    throw new Error('見たい結果の手前に着かない');
  }, prized);
  await browser.locator(PRIMARY).tap();
  const v = await browser.evaluate(() => globalThis.Dopa.ui.view());
  expect(v.phase).toBe('result');
  const { result, race } = v;
  let now = await read(browser);
  expect.soft([now.rank, now.legs, now.regret]).toEqual([`総合${result.rank}位`, [`${race.legs.out.rank}位`, `${race.legs.back.rank}位`], 1]);
  expect.soft(now.verdict).toBe(result.won ? '総合優勝' : result.seeded ? 'シード権獲得' : 'シード権を逃した');
  expect.soft([now.details, now.sheet, now.bad]).toEqual([0, null, null]); // くわしい記録は、板の中だけ
  // 選んだことの答え：4つの行（あるときだけ）
  const sec = (n) => `${Math.abs(n)}秒${n > 0 ? '速くなった' : 'おそくなった'}`;
  expect.soft([now.answers['個人メニュー'] ?? null, now.answers['声の札'] ?? null]).toEqual([result.menus && result.menus.sec > 0 ? `${COUNT}人で ${sec(result.menus.sec)}` : null, result.calls && result.calls.sec ? sec(result.calls.sec) : null]);
  for (const h of result.honors) for (const t of [h.name.split(' ')[0], ...h.titles.map((x) => x.label)]) expect.soft(now.answers['今年の称号']).toContain(t);
  expect.soft('今年の称号' in now.answers).toBe(result.honors.length > 0);
  if (prized) expect(result.honors.length).toBeGreaterThan(0);

  // 「くわしく見る」
  await browser.evaluate(() => document.querySelector('#app [data-key="table"]').scrollIntoView({ block: 'center' }));
  const before = await look(browser);
  await press(browser, 'table');
  now = await read(browser);
  expect.soft([now.sheet.title, now.inert, now.bad]).toEqual(['今年の、くわしい結果', true, null]);
  expect.soft(now.sheet.rows).toEqual(race.runs.map((r) => [`${r.section}区`, r.name, `区間${r.sectionRank}位`, r.tierLabel]));
  expect.soft([now.sheet.rows.length, now.sheet.prizes]).toEqual([COUNT, race.runs.filter((r) => r.isPrize).length]);
  expect.soft([now.sheet.grads, now.sheet.honors]).toEqual([result.graduates.map((m) => m.name), result.honors.map((h) => h.name)]);
  // いちばん下（卒業する4年生）まで送れて、後ろの画面は動かない
  const end = await browser.evaluate(() => { const box = document.querySelector('#app .sheet-body'); box.scrollTop = box.scrollHeight; const last = [...box.querySelectorAll('.grad-name')].at(-1).getBoundingClientRect(); return last.bottom <= document.querySelector('#app .sheet .foot').getBoundingClientRect().top && last.top >= box.getBoundingClientRect().top; });
  expect.soft(end).toBe(true);
  await press(browser, 'sheet-close');
  expect.soft(await look(browser)).toEqual(before); // 位置も、中身も、エンジンの state も同じ
  // 外を押してとじる
  await press(browser, 'table');
  await browser.mouse.move(8, 8);
  await browser.mouse.down();
  await browser.mouse.up();
  expect.soft(await look(browser)).toEqual(before);
  expect.soft((await read(browser)).primary).toBe('契約更新へ');
  await browser.locator(PRIMARY).tap();
  expect.soft(await browser.evaluate(() => globalThis.Dopa.ui.view().phase)).toBe('review');
  expect.soft([...(await browser.evaluate(() => window.__dopaProblems)), ...net]).toEqual([]);
});
