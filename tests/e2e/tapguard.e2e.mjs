// 【動き】の完了条件のテスト：連打よけ（docs/backlog.md の T-304 の1〜3、docs/api.md 9節の tapGuard。持ち主：e2e）
// 本物の押し（マウスの押し・tap・Enter・スペース。どれも isTrusted）で確かめる。長さ（tapGuard.ms）は既定のまま、触らない。
// 途中を飛ばすときだけ、ページの中の click() を使う（人の押しではないので、連打よけに止められない）
// - 押した時刻はページの中で記録する。数え始めは「押した処理の始まり（from）」と「終わり（to）」のあいだのどこかなので、
//   from から400ミリ秒までの押しは必ず止まり、to から400ミリ秒が過ぎた押しは必ず通る
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { PAGE, appHtml as html, findRoad, guard, useSeed, waitReady } from './support.mjs';

const MS = 400; // 約束の長さ（企画の決定 M3-1。既定の値が変わったら、ここで気づけるように書いておく）
const PRIMARY = '#app [data-primary]';
const MASH = 4; // 連打の回数。1回目のほかに3回
const TAKE = (year, n) => new RegExp(`^recruit ${year}年目 ${n}人目 .+を取る$`); // 1人ずつ。主ボタンは、選んでいる候補の名前
// 練習（D-076）：選ぶ所（予算・個人メニュー）と、結果。n：回し終えた回数。主ボタンの言葉は、選んでいる行き先と季節しだい
const TRAIN = (n, step) => new RegExp(`^train 1年目 ${n}回 ${step} (?!タップで飛ばす).+$`);
const TRAINS = [TRAIN(0, '個人メニュー'), TRAIN(1, '結果'), TRAIN(1, '予算'), TRAIN(1, '個人メニュー'), TRAIN(2, '結果'), TRAIN(2, '個人メニュー'), 'train 1年目 3回 結果 予選会へ'];
const SPIN = (year, n) => new RegExp(`^race ${year}年目 ${n}回 「(行け！|落ち着け|給水|大声援|前に付け|秘策|ゾーン)」で走る$`); // 8区間のどれも、おすすめの声の札が選ばれている（T-649）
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
      // どの選びの所か：勧誘は何人目、練習は予算・個人メニュー・結果
      const stage = { recruit: () => `${(ui.app.local.picks ?? []).length + 1}人目`, train: () => (root.querySelector('.reels') ? '結果' : root.querySelector('[data-key^="place-"]') ? '予算' : '個人メニュー') }[v && v.phase];
      return [root.getAttribute('data-screen'), v ? `${v.year}年目` : null, step ? `${step()}回` : null, stage ? stage() : null, root.querySelector('[data-primary]').textContent].filter((x) => x !== null).join(' ');
    };
    // 主ボタンを click() で押して、until で始まる所まで進む
    w.__skipTo = (until) => {
      for (let i = 0; i < 400; i++) {
        if (w.__mark().startsWith(until)) return;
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

// 1年目に予選会を通って正月を走り（朝の2択はない年）、最後の年も正月を走って契約が終わる道。morning：1年目の1区の前に、朝の2択がある道
async function takeRoad(browser, { morning = false } = {}) {
  const first = 'recruit train qualifier entry race result review recruit';
  const road = await findRoad(browser, (r) => r.phases.join(' ').startsWith(first) && r.phases.at(-2) === 'result' && r.entries[0].advice.join() === (morning ? '1' : ''));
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
// want が正規表現なら、合っていればよい（練習と本番の主ボタンは、おすすめしだいで言葉が違う）
async function mash(browser, way, want, { css = PRIMARY, first = 0, now = mark } = {}) {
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
  expect(list.map((t) => t.hit)).toEqual(Array(MASH + 1).fill(true));
  await waitUntil(browser, one.to + MS + 1);
  expect.soft(await now(browser)).toBe(got); // 止めた押しが、あとから効くこともない
  expect.soft(await html(browser)).toBe(look); // よけている間と、過ぎたあとで、画面は同じ
}

// T-304 の1・3：1年を通して、どの主ボタンを連打しても1つずつしか進まない。0.4秒が過ぎれば、次の1回で進む
test('tapguard mash year', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await takeRoad(browser);
  await mash(browser, 'mouse', 'school この大学ではじめる');
  const road = [
    TAKE(1, 1), // 1人ずつ。次の子まで取らない
    TAKE(1, 2),
    TAKE(1, 3),
    ...TRAINS, // 回す前で止まる。結果も、予算も、個人メニューも飛ばさない
    'qualifier 1年目 予選会に挑む',
    'qualifier 1年目 区間エントリーへ',
    'entry 1年目 この並びで走る',
    ...[0, 1, 2, 3, 4, 5, 6, 7].map((n) => SPIN(1, n)), // 1区間ずつ
    'race 1年目 8回 結果へ', // 8区の結果を飛ばさない
    'result 1年目 契約更新へ',
    'review 1年目 来年の春へ',
    TAKE(2, 1),
  ];
  for (const want of road) await mash(browser, 'mouse', want);
  await noProblems(browser, net);
});

// 朝の2択（D-062）：区間エントリーを連打しても、答えずに止まる。答えを連打しても、1区は走らない
test('tapguard mash morning', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await takeRoad(browser, { morning: true });
  await skipTo(browser, 'entry 1年目');
  await mash(browser, 'mouse', /^race 1年目 0回 .+に替える$/);
  await mash(browser, 'mouse', SPIN(1, 0));
  await mash(browser, 'mouse', SPIN(1, 1));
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
  await mash(browser, 'key', 'school この大学ではじめる', { first: 1 });
  const steps = [TAKE(1, 1), TAKE(1, 2), TAKE(1, 3), ...TRAINS];
  for (const [i, want] of steps.entries()) await mash(browser, 'key', want, { first: i }); // 進む1回も、Enter とスペースの両方で
  await skipTo(browser, 'race 1年目 0回');
  await mash(browser, 'key', SPIN(1, 1));
  await skipTo(browser, 'race 1年目 7回');
  await mash(browser, 'key', 'race 1年目 8回 結果へ', { first: 1 });
  await mash(browser, 'key', 'result 1年目 契約更新へ');
  await mash(browser, 'key', 'review 1年目 来年の春へ', { first: 1 });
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
const OTHER = (group) => `#app .opt input[data-key^="${group}-"]:not(:checked)`;
const OTHERS = [
  // ラジオの札：もとのおすすめでない札に替わったか（best：おすすめの印のない札が選ばれている数）
  { name: '区間', from: 'school', to: 'recruit 1年目', press: OTHER('section'), done: '.opt:has(input[data-key^="section-"]:checked):not(:has(.opt-best))' },
  { name: '候補', from: 'school', to: 'recruit 1年目', press: OTHER('candidate'), done: '.opt:has(input[data-key^="candidate-"]:checked):not(:has(.opt-best))' },
  { name: '全員の表', from: 'school', to: 'recruit 1年目', press: '#app [data-key="table"]', done: '#app .sheet [data-roster="candidates"]' },
  { name: '個人メニュー', from: 'train 1年目 2回 結果', to: 'train 1年目 2回 個人メニュー', press: '#app [data-key^="member-"]', done: '#app .sheet .aims' },
  { name: '夏の予算', from: 'train 1年目 1回 結果', to: 'train 1年目 1回 予算', press: OTHER('place'), done: '#app .opt:has(input[data-key^="place-"]:checked):not(:has(.opt-tag))' }, // おすすめでない札に替える
  { name: '区間のカード', from: 'qualifier 1年目 区間エントリーへ', to: 'entry 1年目', press: '#app [data-key="slot-0"]', done: '#app .sheet .runners' },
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
    expect.soft([o.name, await browser.evaluate((s) => document.querySelectorAll(s).length, o.done)]).toEqual([o.name, 1]);
  }
  await noProblems(browser, net);
});

// 声の札だけは、主ボタンと同じに、替わって0.4秒は押しても選ばれない（結果を見る時に飛ばす押しが、そのまま札に当たるため。2026-12-27 の PO の決定）。
// 動きを減らす設定で、走ったあとと、引き直したあと。ふつうの設定の、自動で替わる所は hand.e2e.mjs の hand turn
test('tapguard cards', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await takeRoad(browser);
  for (const [name, css] of [['走ったあと', PRIMARY], ['引き直したあと', '#app [data-key="deal"]']]) {
    await skipTo(browser, 'race 1年目 1回');
    await browser.locator(css).tap();
    const now = () => browser.evaluate(() => { const { choices } = globalThis.Dopa.ui.view().race; return [document.querySelector('#app .calling input:checked').value, choices.find((c) => c.best).call]; });
    const other = await browser.evaluate(() => document.querySelector('#app .calling input:not(:checked)').getAttribute('data-key'));
    await browser.locator(`#app [data-key="${other}"]`).tap();
    const [a, b] = (await taps(browser)).slice(-2);
    expect(b.from - a.from).toBeLessThan(MS); // ここで落ちたら、機械が遅い
    const [picked, best] = await now();
    expect.soft([name, picked]).toEqual([name, best]);
    await calm(browser);
    expect.soft((await now())[0]).toBe(best); // あとから効くこともない
    await browser.locator(`#app [data-key="${other}"]`).tap();
    expect.soft([name, `call-${(await now())[0]}`]).toEqual([name, other]); // 過ぎれば、1回で選べる
    await browser.evaluate(() => globalThis.Dopa.ui.toTitle());
  }
  await noProblems(browser, net);
});

// 下から出す板（D-076）と、選手の詳細の板：「とじる」は、後ろの主ボタンと同じ場所にある。
// - 続けて2回押しても、後ろの主ボタンまでは効かない（人を取らない・回さない・走らない）。板の外を2回押しても同じ
// - 開いているあいだは、後ろの画面の物は押せず、Tab でも後ろへ行けない。Esc でもとじる
const SHEETS = [
  { name: '勧誘の全員の表', from: 'recruit 1年目 1人目', open: ['table'] },
  { name: '勧誘の詳細', from: 'recruit 1年目 1人目', open: ['face'] },
  { name: '練習の1人の板', from: 'train 1年目 0回 個人メニュー', open: ['member'] },
  { name: '練習の全員の表', from: 'train 1年目 0回 個人メニュー', open: ['table'] },
  { name: '練習の結果の一覧', from: 'train 1年目 1回 結果', open: ['table'] },
  { name: '本番の16校の強さ', from: 'race 1年目 0回', open: ['log-open'] },
  { name: '本番の順位表', from: 'race 1年目 3回', open: ['log-open'] },
  { name: '走り終えたあとの順位表', from: 'race 1年目 8回', open: ['log-open'] },
  { name: '区間エントリーの1区の板', from: 'entry 1年目', open: ['slot-0'] },
  { name: '区間エントリーの全員の能力', from: 'entry 1年目', open: ['table'] },
  { name: '結果のくわしい板', from: 'result 1年目', open: ['table'] },
];
for (const sheet of SHEETS) test(`tapguard sheet ${sheet.name}`, async ({ app, browser }) => {
  const net = await open({ app, browser });
  await takeRoad(browser);
  await skipTo(browser, sheet.from);
  // 進み具合の全部：エンジンの state と、画面の途中の選び（板の開け閉めのほか）
  const now = () => browser.evaluate(() => { const { state, local, screen } = globalThis.Dopa.ui.app; return JSON.stringify([screen, state, local.picks ?? [], local.step ?? null, local.own ?? null, local.slots ?? null]); });
  const sheets = () => browser.evaluate(() => document.querySelectorAll('#app .sheet').length);
  const start = await now();
  const openIt = async () => {
    for (const key of sheet.open) await browser.locator(`#app .screen:not([inert]) [data-key^="${key}"]`).first().tap();
    expect(await sheets()).toBe(1);
    await calm(browser);
  };
  const twice = async ([x, y]) => {
    await browser.mouse.move(x, y);
    await forget(browser);
    for (let i = 0; i < 2; i++) { await browser.mouse.down(); await browser.mouse.up(); }
    const list = await taps(browser);
    expect(list.length).toBe(2);
    expect(list[1].from - list[0].from).toBeLessThan(MS); // ここで落ちたら、機械が遅い
    await calm(browser);
  };
  // 「とじる」を2回
  await openIt();
  const at = await browser.evaluate(() => { const r = document.querySelector('#app .sheet [data-primary]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  await twice(at);
  expect.soft([`${sheet.name}：とじるを2回`, await sheets(), (await now()) === start ? '進まない' : `進んだ（${await mark(browser)}）`]).toEqual([`${sheet.name}：とじるを2回`, 0, '進まない']);
  await browser.evaluate(() => globalThis.Dopa.ui.toTitle());
  await skipTo(browser, sheet.from);
  // 開いているあいだ：後ろは全部 inert で、後ろの主ボタンの場所を押しても、当たるのは板の中
  await openIt();
  const behind = await browser.evaluate(() => {
    const top = document.querySelector('#app .sheet-back');
    const others = [...top.parentElement.children].filter((n) => n !== top);
    const primary = others.map((n) => n.querySelector('[data-primary]')).find(Boolean).getBoundingClientRect();
    const hit = document.elementFromPoint(primary.left + primary.width / 2, primary.top + primary.height / 2);
    return [others.length > 0 && others.every((n) => n.hasAttribute('inert')), top.contains(hit)];
  });
  expect.soft([sheet.name, behind]).toEqual([sheet.name, [true, true]]);
  const outside = [];
  for (let i = 0; i < 6; i++) {
    await browser.keyboard.press('Tab');
    outside.push(await browser.evaluate(() => { const n = document.activeElement; return n && n !== document.body && !n.closest('.sheet-back') ? n.getAttribute('data-key') : null; }));
  }
  expect.soft([sheet.name, outside.filter(Boolean)]).toEqual([sheet.name, []]);
  // 板の外を2回
  await twice([8, 8]);
  expect.soft([`${sheet.name}：外を2回`, await sheets(), (await now()) === start]).toEqual([`${sheet.name}：外を2回`, 0, true]);
  // キーボードだけで：Enter で開いて、そのまま Esc でとじる
  await browser.evaluate((k) => document.querySelector(`#app .screen:not([inert]) [data-key^="${k}"]`).focus(), sheet.open[0]);
  await browser.keyboard.press('Enter');
  expect(await sheets()).toBe(1);
  await browser.keyboard.press('Escape');
  expect.soft([`${sheet.name}：Esc`, await sheets(), (await now()) === start]).toEqual([`${sheet.name}：Esc`, 0, true]);
  await noProblems(browser, net);
});

// T-304 の2：ページを開いた直後は、主ボタンもすぐに押せる
for (const [name, path, want] of [
  ['title', PAGE, 'school この大学ではじめる'],
  ['train', `${PAGE}?screen=train`, TRAIN(1, '結果')],
]) {
  test(`tapguard opening ${name}`, async ({ app, browser }) => {
    const net = await open({ app, browser }, path);
    await browser.locator(PRIMARY).tap();
    const r = await browser.evaluate(() => ({ tap: window.__taps[0], ready: window.__readyAt }));
    expect(r.tap.trusted).toBe(true);
    expect(r.tap.from - r.ready).toBeLessThan(MS); // 開いてから400ミリ秒までに押している
    expect(await mark(browser)).toMatch(want);
    await noProblems(browser, net);
  });
}
