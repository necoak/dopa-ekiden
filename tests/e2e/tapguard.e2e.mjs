// 【動き】の完了条件のテスト：連打よけ（docs/backlog.md の T-304 の1〜3、docs/api.md 9節の tapGuard。持ち主：e2e）
// 本物の押し（マウスの押し・tap・Enter・スペース。どれも isTrusted）で確かめる。長さ（tapGuard.ms）は既定のまま、触らない。
// 途中を飛ばすときだけ、ページの中の click() を使う（人の押しではないので、連打よけに止められない）
// - 押した時刻はページの中で記録する。数え始めは「押した処理の始まり（from）」と「終わり（to）」のあいだのどこかなので、
//   from から400ミリ秒までの押しは必ず止まり、to から400ミリ秒が過ぎた押しは必ず通る
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { PAGE, appHtml as html, guard, readRoads, useSeed, waitReady } from './support.mjs';

const MS = 400; // 約束の長さ（企画の決定 M3-1。既定の値が変わったら、ここで気づけるように書いておく）
const PRIMARY = '#app [data-primary]';
const MASH = 4; // 連打の回数。1回目のほかに3回
const LATE = 250; // 連打のあと、よけている間の終わりごろにもう1回押す時刻（1回目から）。押しても間が延びないことを見る

async function open({ app, browser }, path = PAGE) {
  const net = await guard(browser);
  await browser.addInitScript(() => {
    const w = window;
    // 押した記録。hit：押せる主ボタンか2回押しのボタンに当たったか
    w.__taps = [];
    addEventListener('click', (e) => {
      const on = e.target.closest('[data-primary], [data-confirm]');
      w.__taps.push({ from: performance.now(), to: null, trusted: e.isTrusted, hit: Boolean(on && !on.disabled) });
    }, true);
    addEventListener('click', () => { w.__taps.at(-1).to = performance.now(); });
    // ページの準備ができた時刻（最初の画面は、もう出ている）
    new MutationObserver(() => { w.__readyAt ??= performance.now(); }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-ready'] });
    // どこにいるか：画面、何年目、その画面で進んだ回数、主ボタンの文言
    w.__mark = () => {
      const { ui } = globalThis.Dopa;
      const root = document.getElementById('app');
      const v = ui.app.state ? ui.view() : null;
      const step = { train: () => (v.train.last ? v.train.last.index : 0), race: () => v.race.runs.length }[v && v.phase];
      return [root.getAttribute('data-screen'), v ? `${v.year}年目` : null, step ? `${step()}回` : null, root.querySelector('[data-primary]').textContent].filter((x) => x !== null).join(' ');
    };
    // 主ボタンを click() で押して、until で始まる所まで進む
    w.__skipTo = (until) => {
      for (let i = 0; i < 400; i++) {
        if (w.__mark().startsWith(until)) return;
        // 候補は番号の小さい順に3人。押すたびに描き直されるので、毎回いまの札を探す（古い札を続けて押すと、選んだものが積み上がらない）
        for (const k of [0, 1, 2]) document.querySelector(`#app [data-key="candidate-${k}"][aria-pressed="false"]`)?.click();
        document.querySelector('#app [data-primary]').click();
      }
      throw new Error(`${until} に着かない`);
    };
  });
  await app.open(path);
  await waitReady(browser);
  expect(await browser.evaluate(() => globalThis.Dopa.ui.tapGuard.ms)).toBe(MS);
  return net;
}

// 1年目に予選会を通って正月を走り、最後の年も正月を走って契約が終わる道
async function takeRoad(browser) {
  const first = 'recruit train qualifier entry race result recruit';
  const road = (await readRoads(browser)).find((r) => r.phases.join(' ').startsWith(first) && r.phases.at(-2) === 'result');
  expect(road).toBeDefined();
  await useSeed(browser, road.seed);
}

const mark = (browser) => browser.evaluate(() => window.__mark());
const forget = (browser) => browser.evaluate(() => { window.__taps = []; });
const taps = (browser) => browser.evaluate(() => window.__taps);
const noProblems = async (browser, net) => expect.soft([...(await browser.evaluate(() => window.__dopaProblems)), ...net]).toEqual([]);

// ページの時計が at になるまで待つ
const waitUntil = (browser, at) => browser.evaluate((t) => new Promise((done) => {
  const look = () => (performance.now() >= t ? done(true) : setTimeout(look, Math.max(1, t - performance.now())));
  look();
}), at);
// 飛ばしたあと、よけている間が終わるのを待つ
const calm = async (browser) => waitUntil(browser, (await browser.evaluate(() => performance.now())) + MS + 10);
const skipTo = async (browser, until) => {
  await browser.evaluate((u) => window.__skipTo(u), until);
  await calm(browser);
};

// 押し方。aim：1回目の前と、画面が替わったあとに呼ぶ
const WAYS = {
  // 同じ場所を続けて押す（指は動かない。だから、狙うのは1回目の前だけ）
  mouse: {
    aim: async (browser, css, again) => {
      if (again) return;
      const at = await browser.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, css);
      await browser.mouse.move(...at);
    },
    press: async (browser) => {
      await browser.mouse.down();
      await browser.mouse.up();
    },
  },
  // 画面が替わるとフォーカスは外れるので、次の主ボタンに合わせ直してから続ける
  key: {
    aim: (browser, css) => browser.evaluate((s) => document.querySelector(s).focus(), css),
    press: (browser, i) => browser.keyboard.press(i % 2 ? 'Space' : 'Enter'),
  },
};

// 連打する。1回だけ進んで want で止まり、400ミリ秒が過ぎるまで動かず、見た目も変わらない。
// 終わったときには400ミリ秒が過ぎているので、続けて呼べば、その1回目が「過ぎたら1タップで進む」を確かめる
// want が正規表現なら、合っていればよい（声を聞く区間の主ボタンは、おすすめしだいで言葉が違う）
// stuck：着いた先の主ボタンが、もともと押せない（勧誘の「あと3人選ぶ」）
async function mash(browser, way, want, { css = PRIMARY, stuck = false, first = 0, now = mark } = {}) {
  const { aim, press } = WAYS[way];
  await aim(browser, css, false);
  await forget(browser);
  await press(browser, first);
  await aim(browser, css, true);
  for (let i = 1; i < MASH; i++) await press(browser, first + i);
  const [one] = await taps(browser);
  expect(one).toBeDefined();
  await waitUntil(browser, one.from + LATE);
  await press(browser, first);
  const list = await taps(browser);
  const told = (x) => (want instanceof RegExp && want.test(x) ? String(want) : x);
  const got = await now(browser);
  const look = await html(browser);
  // 人の押しで、よけている間に押している（ここで落ちたら、機械が遅い）。止めた押しは、どれも主ボタンに当たっている（空振りで合格しない）
  expect(list.every((t) => t.trusted)).toBe(true);
  expect(list.at(-1).from - one.from).toBeLessThan(MS);
  expect(told(got)).toBe(String(want));
  if (!stuck) expect(list.map((t) => t.hit)).toEqual(Array(MASH + 1).fill(true));
  await waitUntil(browser, one.to + MS + 1);
  expect.soft(await now(browser)).toBe(got); // 止めた押しが、あとから効くこともない
  expect.soft(await html(browser)).toBe(look); // よけている間と、過ぎたあとで、画面は同じ
}

// T-304 の1・3：1年を通して、どの主ボタンを連打しても1つずつしか進まない。0.4秒が過ぎれば、次の1回で進む
test('tapguard mash year', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await takeRoad(browser);
  await mash(browser, 'mouse', 'school この大学ではじめる');
  await mash(browser, 'mouse', 'recruit 1年目 あと3人選ぶ', { stuck: true });
  for (const i of [0, 1, 2]) await browser.locator('#app .candidate').nth(i).tap();
  const road = [
    'train 1年目 0回 スピン', // 1回目を回す前で止まる
    'train 1年目 1回 スピン',
    'train 1年目 2回 スピン',
    'train 1年目 3回 予選会へ', // 3回目の結果を飛ばさない
    'qualifier 1年目 予選会に挑む',
    'qualifier 1年目 区間エントリーへ',
    'entry 1年目 この並びで走る',
    'race 1年目 0回 スピン',
    ...[1, 2, 3, 4, 5, 6, 7].map((n) => ([3, 4, 7].includes(n) ? new RegExp(`^race 1年目 ${n}回 (「行け！」|「落ち着け」|声なし)でスピン$`) : `race 1年目 ${n}回 スピン`)), // 1区間ずつ。4・5・8区の前だけは、声の札が選ばれている
    'race 1年目 8回 結果へ', // 8区の結果を飛ばさない
    'result 1年目 来年の春へ',
  ];
  for (const want of road) await mash(browser, 'mouse', want);
  await mash(browser, 'mouse', 'recruit 2年目 あと3人選ぶ', { stuck: true });
  await noProblems(browser, net);
});

// T-304 の3：契約の終わり。判定を飛ばしてタイトルへ行かず、タイトルを飛ばして次の契約を始めない
test('tapguard mash contract', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await takeRoad(browser);
  const last = await browser.evaluate(() => globalThis.Dopa.config.contract.years);
  await skipTo(browser, `result ${last}年目`);
  await mash(browser, 'mouse', `contract ${last}年目 タイトルへ`);
  await mash(browser, 'mouse', 'title 通常ではじめる');
  await mash(browser, 'mouse', 'school この大学ではじめる');
  await noProblems(browser, net);
});

// T-304 の1・3：キーボード（Enter とスペースを交互に）でも同じ
test('tapguard mash keyboard', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await takeRoad(browser);
  const last = await browser.evaluate(() => globalThis.Dopa.config.contract.years);
  await mash(browser, 'key', 'school この大学ではじめる');
  await skipTo(browser, 'recruit 1年目');
  for (const i of [0, 1, 2]) await browser.locator('#app .candidate').nth(i).tap();
  const steps = ['train 1年目 0回 スピン', 'train 1年目 1回 スピン', 'train 1年目 2回 スピン', 'train 1年目 3回 予選会へ'];
  for (const [i, want] of steps.entries()) await mash(browser, 'key', want, { first: i }); // 進む1回も、Enter とスペースの両方で
  await skipTo(browser, 'race 1年目 0回');
  await mash(browser, 'key', 'race 1年目 1回 スピン');
  await skipTo(browser, 'race 1年目 7回');
  await mash(browser, 'key', 'race 1年目 8回 結果へ', { first: 1 });
  await mash(browser, 'key', 'result 1年目 来年の春へ');
  await skipTo(browser, `result ${last}年目`);
  await mash(browser, 'key', `contract ${last}年目 タイトルへ`, { first: 1 });
  await mash(browser, 'key', 'title 通常ではじめる');
  await noProblems(browser, net);
});

// T-304 の1：2回押しのボタンの部品（parts.button）。画面が替わらない押しを何度も続けて見るために、部品だけを置いて本物で押す
test('tapguard confirm', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await browser.evaluate(() => {
    window.__sure = 0;
    const button = globalThis.Dopa.ui.parts.button({ label: '確かめ', key: 'sure', confirm: true, onclick: () => { window.__sure += 1; } });
    document.querySelector('#app .foot').prepend(button);
  });
  const css = '#app [data-key="sure"]';
  const count = (b) => b.evaluate(() => `${window.__sure}回`);
  // 画面が替わらなくても、押すたびに数え直す：1回目のすぐあとの2回目は受け付けず、過ぎれば受け付ける
  for (const [i, way] of ['mouse', 'mouse', 'key', 'key'].entries()) await mash(browser, way, `${i + 1}回`, { css, now: count });
  await noProblems(browser, net);
});

// T-301 の6：続きがあるタイトルの「はじめる」。連打しても1回目で止まり、もう片方の1回目にも飛ばない。0.4秒が過ぎた1回で進む
test('tapguard confirm title', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await skipTo(browser, 'recruit 1年目');
  await app.open(PAGE); // 開き直して、続きのあるタイトルへ
  await waitReady(browser);
  const now = (b) => b.evaluate(() => [document.getElementById('app').getAttribute('data-screen'), ...[...document.querySelectorAll('#app [data-confirm]')].map((n) => n.textContent)].join(' '));
  expect(await now(browser)).toBe('title 接待ではじめる 通常ではじめる');
  await mash(browser, 'mouse', 'title 接待ではじめる もう一度押してはじめる', { css: '#app [data-key="normal"]', now });
  await mash(browser, 'key', 'title もう一度押してはじめる 通常ではじめる', { css: '#app [data-key="easy"]', now });
  await browser.locator('#app [data-key="easy"]').tap();
  expect(await mark(browser)).toBe('school この大学ではじめる');
  await noProblems(browser, net);
});

// T-304 の2：ほかのボタン・札・行は、進んだ直後でもすぐに押せる。
// from：ここまで飛ばして、本物の1回で進める。to：着いた先。press：すぐに押すもの。done：押せたと分かる所
const on = (css, name, value) => [`${css}[${name}="${value}"]`, css];
const OTHERS = [
  { name: '候補', from: 'school', to: 'recruit 1年目', press: '#app .candidate', done: on('#app .candidate', 'aria-pressed', 'true') },
  { name: '部員の行', from: 'school', to: 'recruit 1年目', press: '#app .member-row', done: on('#app .member-row', 'aria-expanded', 'true') },
  { name: '方針', from: 'train 1年目 0回', to: 'train 1年目 1回', press: '#app input[value="hill"]', done: ['#app input[value="hill"]:checked'] },
  { name: '区間の行', from: 'qualifier 1年目 区間エントリーへ', to: 'entry 1年目', press: '#app [data-key="slot-0"]', done: on('#app [data-key="slot-0"]', 'aria-pressed', 'true') },
  { name: '声', from: 'race 1年目 3回', to: 'race 1年目 4回', press: '#app .pick:not([data-best]) input', done: ['#app .pick:not([data-best]) input:checked'] }, // 5区の前。おすすめでない札に替える
];

test('tapguard others', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await takeRoad(browser);
  // すぐに押せたか：1つ前の押しで進んでから400ミリ秒までに押している
  const soon = async () => {
    const [a, b] = (await taps(browser)).slice(-2);
    expect(b.trusted).toBe(true);
    expect(b.from - a.from).toBeLessThan(MS);
  };

  // タイトル → 大学 →「もどる」→「接待ではじめる」→「おまかせ」。どれも前の押しのすぐあと
  await browser.locator(PRIMARY).tap();
  expect(await mark(browser)).toBe('school この大学ではじめる');
  await browser.locator('#app [data-key="back"]').tap();
  await soon();
  expect(await mark(browser)).toBe('title 通常ではじめる');
  await browser.locator('#app [data-key="easy"]').tap();
  await soon();
  expect(await mark(browser)).toBe('school この大学ではじめる');
  const name = () => browser.evaluate(() => document.querySelector('#app input[type="text"]').value);
  const before = await browser.evaluate(() => { const { ui, engine } = globalThis.Dopa; return engine.suggestSchool(ui.app.local.seed).name; });
  await browser.locator('#app [data-key="おまかせ"]').tap();
  await soon();
  expect(await name()).not.toBe(before);

  for (const o of OTHERS) {
    await browser.evaluate(() => globalThis.Dopa.ui.toTitle());
    await skipTo(browser, o.from);
    await browser.locator(PRIMARY).tap();
    await browser.locator(o.press).first().tap();
    await soon();
    expect.soft((await mark(browser)).startsWith(o.to)).toBe(true);
    expect.soft([o.name, await browser.evaluate((s) => document.querySelectorAll(s).length, o.done[0])]).toEqual([o.name, 1]);
  }
  await noProblems(browser, net);
});

// T-304 の2：ページを開いた直後は、主ボタンもすぐに押せる
for (const [name, path, want] of [
  ['title', PAGE, 'school この大学ではじめる'],
  ['train', `${PAGE}?screen=train`, 'train 1年目 1回 スピン'],
]) {
  test(`tapguard opening ${name}`, async ({ app, browser }) => {
    const net = await open({ app, browser }, path);
    await browser.locator(PRIMARY).tap();
    const r = await browser.evaluate(() => ({ tap: window.__taps[0], ready: window.__readyAt }));
    expect(r.tap.trusted).toBe(true);
    expect(r.tap.from - r.ready).toBeLessThan(MS); // 開いてから400ミリ秒までに押している
    expect(await mark(browser)).toBe(want);
    await noProblems(browser, net);
  });
}
