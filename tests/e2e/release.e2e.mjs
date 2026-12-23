// 【動き】の完了条件のテスト：本番の1枚（docs/backlog.md の T-502 の2。持ち主：e2e）
// - ほかのテストは検査用の1枚（support.mjs の PAGE）を開く。このファイルだけが、公開する dist/index.html そのものを開く
// - 本番の1枚には自己テストが入らないので、読み込みは html[data-ready]（waitReady）だけで待つ
// - 本番のページに手を入れるのは、次のシードを決めること（useSeed）だけ。連打よけは切らず、既定の間（0.4秒）を待って、本物の tap で押す
// - 見た目は撮らない（画面のファイルは検査用の1枚と同じで、見た目は screens.e2e.mjs が見る）
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { guard, readRoads, useSeed, waitReady } from './support.mjs';

const RELEASE = 'index.html';
const TARGETS = ['chromium-360', 'webkit-390']; // 1契約が長いので、この2つの環境だけで回す（docs/backlog.md「M5」割り当て表の回6）
const KEY = 'dopaekiden.v1';
const MAX_PRESSES = 400; // この回数までに終わる約束（T-006 の5）
const PHASES = ['recruit', 'train', 'qualifier', 'entry', 'race', 'result', 'contract']; // 7つの局面
const GAP = 420; // 連打よけの約束の長さ（0.4秒。D-024）より少し長く

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function onTarget(browser) {
  await browser.goto('about:blank');
  return TARGETS.includes(await browser.evaluate(() => `${/Chrome\//.test(navigator.userAgent) ? 'chromium' : 'webkit'}-${innerWidth}`));
}

// 開いて、本番の1枚であることを確かめる。記録（__dopaProblems）はページごとなので、開き直す前にも checkClean を呼ぶ
async function open({ app, browser }, query = '') {
  await app.open(RELEASE + query);
  await waitReady(browser);
  expect(await browser.evaluate(() => [location.protocol, location.pathname.split('/').at(-1), typeof globalThis.Dopa.ui.runSelfTest])).toEqual(['file:', RELEASE, 'undefined']);
}

const read = (browser) => browser.evaluate((key) => {
  const { ui, save } = globalThis.Dopa;
  const root = document.getElementById('app');
  const view = ui.app.state ? ui.view() : null;
  const kept = save.unpack(localStorage.getItem(key));
  const resume = root.querySelector('[data-key="resume"]');
  return {
    screen: root.getAttribute('data-screen'),
    phase: view && view.phase,
    year: view && view.year,
    school: view && view.school.name,
    ending: view && view.contract && view.contract.ending,
    primary: [...root.querySelectorAll('[data-primary]')].map((n) => n.textContent).join('｜'),
    resume: resume && resume.parentElement.textContent,
    view: JSON.stringify(view),
    kept: { run: Boolean(kept.run), contracts: save.profileView(kept.profile).contracts },
    selftest: [document.documentElement.getAttribute('data-selftest'), document.getElementById('selftest-result')],
  };
}, KEY);

// 例外・console.error・外部への通信が0。押した直後に始まる通信も拾えるように、少し待ってから見る
async function checkClean(browser, net) {
  await pause(500);
  expect.soft([...(await browser.evaluate(() => window.__dopaProblems)), ...net]).toEqual([]);
}

// 通る局面が全部ある、解任されない道
async function takeRoad(browser) {
  const road = (await readRoads(browser, { count: 200 })).find((r) => PHASES.every((p) => r.phases.includes(p)) && r.ending !== 'dismissed');
  expect(road).toBeDefined();
  await useSeed(browser, road.seed);
  return road;
}

// 主ボタンを1回押す（勧誘では、先に候補を上から3人）→ 押したあとの様子
async function step(browser) {
  if ((await read(browser)).screen === 'recruit') for (const k of [0, 1, 2]) await browser.locator(`#app [data-key="candidate-${k}"]`).tap();
  await pause(GAP);
  await browser.locator('#app [data-primary]').tap(); // 主ボタンが2つあれば、ここで落ちる
  return read(browser);
}

// until になるまで主ボタンを押し続ける。返すもの：着いた様子、通った局面（同じものが続くあいだは1つ）、終わり方、契約の判定での保存
async function play(browser, until) {
  let now = await read(browser);
  const out = { path: now.phase ? [now.phase] : [], ending: null, kept: null, wrong: [] };
  for (let i = 0; i < MAX_PRESSES && !until(now); i++) {
    now = await step(browser);
    if (now.phase && out.path.at(-1) !== now.phase) out.path.push(now.phase);
    if (now.phase && now.phase !== now.screen) out.wrong.push(`局面 ${now.phase} で画面 ${now.screen}`);
    if (now.phase === 'contract') Object.assign(out, { ending: now.ending, kept: now.kept });
  }
  expect(until(now)).toBe(true); // 400回以内に着く
  expect.soft(out.wrong).toEqual([]);
  return { ...out, now };
}

const atTitle = (r) => r.screen === 'title';
const FRESH = ['title', '通常ではじめる', null, { run: false, contracts: 0 }];
const titleOf = (r) => [r.screen, r.primary, r.resume, r.kept];

// 「通常ではじめる」から契約の終わりまで進んで、タイトルに戻る
test('release contract', async ({ app, screen, browser }) => {
  if (!(await onTarget(browser))) return;
  const net = await guard(browser);
  await open({ app, browser });
  expect.soft(titleOf(await read(browser))).toEqual(FRESH);
  const road = await takeRoad(browser);
  await screen.getByRole('button', '通常ではじめる').tap();
  expect((await read(browser)).screen).toBe('school');
  const end = await play(browser, atTitle);
  expect.soft([end.path, end.ending]).toEqual([road.phases, road.ending]);
  expect.soft([end.kept, end.now.kept, end.now.resume]).toEqual([{ run: false, contracts: 1 }, { run: false, contracts: 1 }, null]);
  await checkClean(browser, net);
});

// 年の途中で開き直すと「続きから」が出て、その年の春から契約の終わりまで遊べる
test('release resume', async ({ app, screen, browser }) => {
  if (!(await onTarget(browser))) return;
  const net = await guard(browser);
  await open({ app, browser });
  const road = await takeRoad(browser);
  await screen.getByRole('button', '通常ではじめる').tap();
  const { now: spring } = await play(browser, (r) => r.phase === 'recruit' && r.year === 2);
  await play(browser, (r) => r.phase === 'train' && r.year === 2);
  await checkClean(browser, net);

  await open({ app, browser });
  const title = await read(browser);
  expect.soft([title.screen, title.phase, title.primary.startsWith('続きから'), title.kept]).toEqual(['title', null, true, { run: true, contracts: 0 }]);
  expect.soft(title.resume).toContain(`${spring.school}2年目の春・通常`);
  await browser.locator('#app [data-key="resume"]').tap();
  expect.soft((await read(browser)).view).toBe(spring.view); // 2年目の春と、年・大学・候補・部員まで同じ
  const end = await play(browser, atTitle);
  expect.soft([end.path, end.ending]).toEqual([road.phases.slice(road.phases.indexOf('recruit', 1)), road.ending]); // 閉じなかったときと同じ道
  expect.soft([end.kept, end.now.kept, end.now.resume]).toEqual([{ run: false, contracts: 1 }, { run: false, contracts: 1 }, null]);
  await checkClean(browser, net);
});

// ?selftest を付けても自己テストは走らず、ふつうに始められる（検査用の1枚で走ることは harness selftest page が見る）
test('release no selftest', async ({ app, screen, browser }) => {
  if (!(await onTarget(browser))) return;
  const net = await guard(browser);
  await open({ app, browser }, '?selftest');
  await pause(1000); // 走るなら、読み込みと同じところで印が付く（src/ui/boot.js）。遅れて付くものがないことも見る
  const r = await read(browser);
  expect.soft([titleOf(r), r.selftest]).toEqual([FRESH, [null, null]]);
  await screen.getByRole('button', '通常ではじめる').tap();
  expect.soft((await read(browser)).screen).toBe('school');
  await checkClean(browser, net);
});
