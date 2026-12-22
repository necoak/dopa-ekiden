// 【動き】の完了条件のテスト：大学を決める画面（docs/backlog.md の T-201 の5・6。持ち主：e2e）
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { PAGE, guard, noTapGuard, waitReady } from './support.mjs';

const START = 'この大学ではじめる';
const SUGGEST = 'おまかせ';
const MAX = 8; // 大学名の文字数の上限（企画書。config の値が変わったら、ここで気づけるように書いておく）

const FIXED_RANDOM = 0.5; // 画面が決めるシードを毎回同じにする（落ちたときに同じ道をたどれるように）

// ページを開く前の下ごしらえ。1つのテストで何度も開き直すので、開くたびに保存を消して、いつも続きのないタイトルから始める（続きがあると、はじめるは2回押し）
async function prepare(browser) {
  const net = await guard(browser);
  await browser.addInitScript((v) => {
    Math.random = () => v;
    localStorage.clear();
  }, FIXED_RANDOM);
  return net;
}

// タイトルから大学を決める画面に入る
async function enter({ app, screen, browser }) {
  await app.open(PAGE);
  await waitReady(browser);
  await noTapGuard(browser);
  await screen.getByRole('button', '通常ではじめる').tap();
  expect((await read(browser)).screen).toBe('school');
}

// 見えている名前と色。suggested：この契約のシードのおまかせ。started：始まった契約の大学（まだなら null）
const read = (browser) => browser.evaluate(() => {
  const { ui, engine, names } = globalThis.Dopa;
  const input = document.querySelector('#app input[type="text"]');
  const on = [...document.querySelectorAll('#app input[type="radio"]:checked')].map((n) => n.value);
  return {
    screen: document.getElementById('app').getAttribute('data-screen'),
    name: input && input.value,
    color: on.join('、'), // 1つだけ選ばれているはず。2つあれば「、」でつながって落ちる
    typing: !!input && document.activeElement === input,
    listed: !!input && names.schools.includes(input.value),
    suggested: input && engine.suggestSchool(ui.app.local.seed).name,
    started: ui.app.state && engine.view(ui.app.state).school,
  };
});

const noProblems = async (browser, net) => expect.soft([...(await browser.evaluate(() => window.__dopaProblems)), ...net]).toEqual([]);

test('school suggest', async ({ app, screen, browser }) => {
  const net = await prepare(browser);
  await enter({ app, screen, browser });
  let before = await read(browser);
  expect(before.name).toBe(before.suggested);
  for (let i = 0; i < 5; i++) {
    await screen.getByRole('button', SUGGEST).tap();
    const after = await read(browser);
    expect.soft(after.name).not.toBe(before.name);
    expect.soft(after.color).not.toBe(before.color);
    expect.soft(after.listed).toBe(true);
    before = after;
  }
  await screen.getByRole('button', START).tap();
  expect.soft((await read(browser)).started).toEqual({ name: before.name, color: before.color }); // 最後に見えていた名前と色で始まる
  await noProblems(browser, net);
});

test('school empty name', async ({ app, screen, browser }) => {
  const net = await prepare(browser);
  for (const blank of ['', ' ', '　 　']) {
    await enter({ app, screen, browser });
    await screen.getByRole('button', SUGGEST).tap(); // 色を、始めの色から変えておく
    await screen.getByLabel('大学名').fill(blank);
    const before = await read(browser);
    expect.soft(before.name).toBe(blank);
    await screen.getByRole('button', START).tap();
    const after = await read(browser);
    expect.soft(after.screen).not.toBe('school');
    expect.soft(after.started).toEqual({ name: before.suggested, color: before.color });
  }
  await noProblems(browser, net);
});

test('school long name', async ({ app, screen, browser }) => {
  const net = await prepare(browser);
  const typed = 'あいうえおかきくけこ'; // 10文字
  const kept = typed.slice(0, MAX);
  // まとめて入れる（貼り付け）のと、1文字ずつ打つのと
  for (const put of [(field) => field.fill(typed), async (field) => { await field.fill(''); await field.pressSequentially(typed); }]) {
    await enter({ app, screen, browser });
    await put(screen.getByLabel('大学名'));
    expect.soft((await read(browser)).name).toBe(kept);
    await screen.getByRole('button', START).tap();
    expect.soft((await read(browser)).started?.name).toBe(kept);
  }
  await noProblems(browser, net);
});

// 日本語入力の変換の途中で、色・おまかせ・はじめるを押す。
// 本物の日本語入力は e2e から動かせないので、同じ順の出来事をページの中で起こす：変換中の文字が欄に入る → 欄から離れると変換が決まる（compositionend）。
// 押し方は2つ：tap（ふつうに押す）と click（iPhone のように、押しても入力欄からフォーカスが動かない）。実機の入力そのものは docs/qa/device-check.md で見る
const COMPOSING = 'やまびこだいがくぶ'; // 9文字。変換の途中は上限を超えてもよい
const startComposing = (browser) => browser.evaluate((text) => {
  const input = document.querySelector('#app input[type="text"]');
  input.focus();
  input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
  for (let i = 1; i <= text.length; i++) {
    input.value = text.slice(0, i);
    input.dispatchEvent(new CompositionEvent('compositionupdate', { bubbles: true, data: input.value }));
    input.dispatchEvent(new InputEvent('input', { bubbles: true, data: input.value, inputType: 'insertCompositionText', isComposing: true }));
  }
  input.addEventListener('blur', () => input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: input.value })), { once: true });
}, COMPOSING);

const WAYS = {
  tap: (browser, css) => browser.locator(css).tap(),
  click: (browser, css) => browser.evaluate((s) => document.querySelector(s).click(), css),
};

for (const [way, press] of Object.entries(WAYS)) {
  test(`school composing ${way}`, async ({ app, screen, browser }) => {
    const net = await prepare(browser);
    const kept = COMPOSING.slice(0, MAX);

    // 色：打った名前は残り（決まったところで8文字に切られる）、色だけが替わる
    await enter({ app, screen, browser });
    const other = await browser.evaluate(() => document.querySelector('#app input[type="radio"]:not(:checked)').value);
    await startComposing(browser);
    const during = await read(browser);
    expect.soft(during.name).toBe(COMPOSING); // 変換の途中の文字に、画面が触らない
    expect.soft(during.typing).toBe(true);
    await press(browser, `#app input[value="${other}"]`);
    const colored = await read(browser);
    expect.soft([colored.name, colored.color, colored.typing]).toEqual([kept, other, false]);
    await screen.getByRole('button', START).tap();
    expect.soft((await read(browser)).started).toEqual({ name: kept, color: other });

    // おまかせ：変換の途中の文字は残らず、おまかせの名前と色になる
    await enter({ app, screen, browser });
    const first = await read(browser);
    await startComposing(browser);
    await press(browser, '#app button[data-key="おまかせ"]');
    const suggested = await read(browser);
    expect.soft([suggested.listed, suggested.typing]).toEqual([true, false]);
    expect.soft(suggested.color).not.toBe(first.color);
    await screen.getByRole('button', START).tap();
    expect.soft((await read(browser)).started).toEqual({ name: suggested.name, color: suggested.color });

    // はじめる：打った名前で始まる
    await enter({ app, screen, browser });
    const { color } = await read(browser);
    await startComposing(browser);
    await press(browser, '#app [data-primary]');
    expect.soft((await read(browser)).started).toEqual({ name: kept, color });

    await noProblems(browser, net);
  });
}
