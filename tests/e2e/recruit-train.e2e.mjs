// 【動き】の完了条件のテスト：勧誘と練習の画面（docs/backlog.md の T-202 の3・4・6）と、上の帯の大学名（持ち主：e2e）
// タイトルから入り、本物の操作（tap）で進める
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { PAGE, guard, noTapGuard, waitReady } from './support.mjs';

const FIXED_RANDOM = 0.5; // 画面が決めるシードを毎回同じにする（落ちたときに同じ道をたどれるように）
const PRIMARY = '#app [data-primary]';
const CANDIDATE = '#app button[aria-pressed]'; // 候補の札
const MEMBER = '#app button[aria-expanded]'; // 部員の行

// タイトルから勧誘の画面に入る。name：大学名（なければおまかせのまま）
async function enter({ app, screen, browser }, { name } = {}) {
  const net = await guard(browser);
  await browser.addInitScript((v) => {
    Math.random = () => v;
    // 押した瞬間の、見ている位置（押したあとに動いていないかを見る）
    addEventListener('click', () => { window.__clickedAt = scrollY; }, true);
  }, FIXED_RANDOM);
  await app.open(PAGE);
  await waitReady(browser);
  await noTapGuard(browser);
  await screen.getByRole('button', '通常ではじめる').tap();
  if (name !== undefined) await screen.getByLabel('大学名').fill(name);
  await browser.locator(PRIMARY).tap();
  expect(await screenOf(browser)).toBe('recruit');
  return net;
}

const screenOf = (browser) => browser.evaluate(() => document.getElementById('app').getAttribute('data-screen'));
const noProblems = async (browser, net) => expect.soft([...(await browser.evaluate(() => window.__dopaProblems)), ...net]).toEqual([]);

// 選んでいる候補の番号（上から0始まり）と、主ボタンの文言・押せるか
const readPicks = (browser) => browser.evaluate(([candidate, primary]) => {
  const button = document.querySelector(primary);
  const on = [...document.querySelectorAll(candidate)].map((n, i) => (n.getAttribute('aria-pressed') === 'true' ? i : -1)).filter((i) => i >= 0);
  return `${on.join()} ${button.textContent} ${button.disabled ? '押せない' : '押せる'}`;
}, [CANDIDATE, PRIMARY]);

async function pickThree(browser, list = [0, 1, 2]) {
  for (const i of list) await browser.locator(CANDIDATE).nth(i).tap();
}

// T-202 の3：3人選ぶまで主ボタンが押せず、残りを言う。4人目は入れ替わらない
test('recruit pick', async ({ app, screen, browser }) => {
  const net = await enter({ app, screen, browser });
  expect(await browser.evaluate((s) => document.querySelectorAll(s).length, CANDIDATE)).toBe(6);
  expect.soft(await readPicks(browser)).toBe(' あと3人選ぶ 押せない');
  const steps = [
    [1, '1 あと2人選ぶ 押せない'],
    [4, '1,4 あと1人選ぶ 押せない'],
    [1, '4 あと2人選ぶ 押せない'], // もう一度押すと外れる
    [0, '0,4 あと1人選ぶ 押せない'],
    [5, '0,4,5 この3人を迎える 押せる'],
    [2, '0,4,5 この3人を迎える 押せる'], // 4人目は入らず、入れ替わらない
    [4, '0,5 あと1人選ぶ 押せない'], // そろったあとでも外せる
    [3, '0,3,5 この3人を迎える 押せる'],
  ];
  for (const [i, want] of steps) {
    await browser.locator(CANDIDATE).nth(i).tap();
    expect.soft(await readPicks(browser)).toBe(want);
    if (want.endsWith('押せない')) {
      await browser.evaluate((s) => document.querySelector(s).click(), PRIMARY); // 押せないボタンは tap が待ち続けるので、ページの中で押す
      expect.soft(await screenOf(browser)).toBe('recruit');
    }
  }
  const want = await browser.evaluate(() => {
    const c = globalThis.Dopa.ui.view().recruit.candidates;
    return [c[0], c[3], c[5]].map((x) => x.name).sort();
  });
  await browser.locator(PRIMARY).tap();
  expect.soft(await screenOf(browser)).toBe('train');
  // 見えていた3人が入部する
  expect.soft(await browser.evaluate(() => globalThis.Dopa.ui.view().members.filter((m) => m.isNew).map((m) => m.name).sort())).toEqual(want);
  await noProblems(browser, net);
});

// T-202 の4：部員の行を押すと、その人の5つの能力が開き、もう一度押すと閉じる
test('recruit members', async ({ app, screen, browser }) => {
  const net = await enter({ app, screen, browser });
  // 開いている行ごとに、その行のまとまりの中の文字（行そのものの文字は除く）
  const opened = () => browser.evaluate((s) => [...document.querySelectorAll(s)].map((row, i) => {
    const text = row.parentElement.textContent.slice(row.textContent.length);
    return row.getAttribute('aria-expanded') === 'true' || text ? `${i}:${text}` : null;
  }).filter((x) => x !== null), MEMBER);
  const abilities = await browser.evaluate(() => globalThis.Dopa.ui.view().members.map((m) => m.abilities.map((a) => `${a.label}${a.rank} ${a.value}`)));
  expect(abilities.map((a) => a.length)).toEqual(Array(9).fill(5));
  const want = (i) => `${i}:${abilities[i].join('')}`;
  const tapRow = async (i) => {
    await browser.locator(MEMBER).nth(i).tap();
    const at = await browser.evaluate(() => ({ clicked: window.__clickedAt, now: scrollY, max: document.documentElement.scrollHeight - innerHeight }));
    // 見ている位置は動かない。いちばん下で閉じたときだけは、画面が短くなった分、新しい下端で止まる
    expect.soft(at.now).toBe(Math.min(at.clicked, at.max));
  };

  expect.soft(await opened()).toEqual([]);
  await pickThree(browser);
  await tapRow(2);
  expect.soft(await opened()).toEqual([want(2)]);
  await tapRow(6);
  expect.soft(await opened()).toEqual([want(2), want(6)]);
  await tapRow(2);
  expect.soft(await opened()).toEqual([want(6)]);
  await tapRow(6);
  expect.soft(await opened()).toEqual([]);
  expect.soft(await readPicks(browser)).toBe('0,1,2 この3人を迎える 押せる'); // 選んだ候補はそのまま
  await noProblems(browser, net);
});

// T-202 の6：前回の方針が選ばれた状態で開き、変えなければ1タップで1回進む
test('train policy', async ({ app, screen, browser }) => {
  const net = await enter({ app, screen, browser });
  await pickThree(browser);
  await browser.locator(PRIMARY).tap();
  // 画面の様子と、エンジンが受け取った方針（last.policy）
  const read = () => browser.evaluate(() => {
    const v = globalThis.Dopa.ui.view();
    return {
      screen: document.getElementById('app').getAttribute('data-screen'),
      year: v.year,
      chosen: [...document.querySelectorAll('#app input[type="radio"]:checked')].map((n) => n.value).join('、'),
      spun: v.train && v.train.last ? `${v.train.last.index} ${v.train.last.policy}` : null,
      primary: document.querySelector('#app [data-primary]').textContent,
    };
  });
  const choose = (key) => browser.locator(`#app input[type="radio"][value="${key}"]`).tap();
  const spin = () => browser.locator(PRIMARY).tap();

  const start = { screen: 'train', year: 1, chosen: 'speed', spun: null, primary: 'スピン' };
  expect.soft(await read()).toEqual(start);
  await spin(); // 何も選ばずに1タップ
  expect.soft(await read()).toEqual({ ...start, spun: '1 speed' });
  await choose('hill');
  expect.soft(await read()).toEqual({ ...start, chosen: 'hill', spun: '1 speed' }); // 選ぶだけでは回らない
  await spin();
  expect.soft(await read()).toEqual({ ...start, chosen: 'hill', spun: '2 hill' });
  await spin(); // 前回の方針のまま1タップ
  expect.soft(await read()).toEqual({ ...start, chosen: '', spun: '3 hill', primary: '予選会へ' }); // 終わると方針は出ない

  // 次の年の1回目も、前の年の最後の方針で開く
  for (let i = 0; i < 100 && (await screenOf(browser)) !== 'recruit'; i++) await spin();
  await pickThree(browser);
  await spin();
  expect.soft(await read()).toEqual({ ...start, year: 2, chosen: 'hill' });
  await spin();
  expect.soft(await read()).toEqual({ ...start, year: 2, chosen: 'hill', spun: '1 hill' });
  await noProblems(browser, net);
});

// 大学名は人が打つので、HTML の記号も文字のまま出る（HTML として読まれない）
test('hud markup name', async ({ app, screen, browser }) => {
  const name = '<b>&"\'大'; // 8文字
  const net = await enter({ app, screen, browser }, { name });
  const check = async (want) => {
    const r = await browser.evaluate(() => ({
      screen: document.getElementById('app').getAttribute('data-screen'),
      school: document.querySelector('#app .hud-school').textContent,
      tags: document.querySelectorAll('#app b').length,
    }));
    expect.soft(r).toEqual({ screen: want, school: name, tags: 0 });
    await expect.soft(screen.getByText(name)).toBeVisible(); // 目に見えている
  };
  await check('recruit');
  await pickThree(browser);
  await browser.locator(PRIMARY).tap();
  await check('train');
  await noProblems(browser, net);
});
