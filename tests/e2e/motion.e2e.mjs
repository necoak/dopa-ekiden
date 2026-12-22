// 【動き】の完了条件のテスト：本番の演出（docs/backlog.md の M4 の E1〜E6 と T-401 の8、docs/api.md 9節「演出」。持ち主：e2e）
// - 環境は動きを減らす設定（e2e.config.mjs）。ふつうの設定で見る所だけ、browser.emulateMedia で切り替える（画面は、押すたびに設定を読み直す）
// - 確かめたい押しは本物（マウス・tap・Enter。isTrusted）。そこまでの道は、ページの中の click() で飛ばす（演出は出ない）
// - 同じ区間を何度も見るときは、押す前の state を取っておいて出し直す（エンジンは state を書き換えない）
// - 機械の遅さで揺れないように：途中を見るテストでは、見たい段を長く（LONG）、その前の段を短くして、終わりを待たせない。
//   連打よけの長さも延ばす（SLOW）。既定の値（0.4秒）は open で確かめ、既定のままの間で進めるのは「待てば8タップ」のテスト
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { PAGE, guard, readRoads, useSeed, waitReady } from './support.mjs';

const MS = 400; // 連打よけの約束の長さ（D-024。既定の値が変わったら、ここで気づけるように書いておく）
const LIMIT = 1800; // 本番の段の合計の上限（docs/backlog.md「長さの上限」）
const COUNT = 8; // 区間の数
const LONG = 3_600_000; // 見たい段の長さ。テストの間には終わらない
const SLOW = 600; // 延ばした連打よけ
const KEY = 'dopaekiden.v1';
const PRIMARY = '#app [data-primary]';
const RACE = `${PAGE}?screen=race`; // 1区の前。確認用の URL なので、保存は読み書きしない

const calm = { reducedMotion: 'reduce' };
const lively = { reducedMotion: 'no-preference' };

async function open({ app, browser }, path = RACE) {
  const net = await guard(browser);
  await browser.addInitScript(() => {
    const w = window;
    // 人の押しの記録（document で止められる前に、window で書く）。演出中の押しは bubble には届かない。on：当たったボタンの data-key
    w.__taps = [];
    addEventListener('click', (e) => {
      if (!e.isTrusted) return;
      const button = e.target.closest('button');
      w.__taps.push({ from: performance.now(), on: button && button.getAttribute('data-key') });
    }, true);
    // data-beat の移り変わり。付けてすぐ消しても、書き換えがあれば残る。段の名前に、data-live と aria-busy を添える。同じ段の描き直しは1つに
    w.__beats = [];
    new MutationObserver(() => {
      const root = document.getElementById('app');
      const now = root.getAttribute('data-beat') ? ['data-beat', 'data-live', 'aria-busy'].map((n) => root.getAttribute(n)).join(' ') : 'なし';
      if (w.__beats.at(-1) !== now) w.__beats.push(now);
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-beat'] });
    // 主ボタンを click() で押して、until（"局面 年 走った区間の数"。後ろは省ける）で始まる所まで進む
    w.__skipTo = (until) => {
      const { ui } = globalThis.Dopa;
      for (let i = 0; i < 400; i++) {
        if (w.__where().startsWith(until)) return;
        for (const k of [0, 1, 2]) document.querySelector(`#app [data-key="candidate-${k}"][aria-pressed="false"]`)?.click();
        document.querySelector('#app [data-primary]').click();
      }
      throw new Error(`${until} に着かない（いま ${ui.app.screen}）`);
    };
    w.__where = () => {
      const { ui } = globalThis.Dopa;
      if (!ui.app.state) return ui.app.screen;
      const v = ui.view();
      return [v.phase, v.year, ...(v.phase === 'race' ? [v.race.runs.length] : [])].join(' ');
    };
  });
  await app.open(path);
  await waitReady(browser);
  // 既定の長さ（E2）
  const ms = await browser.evaluate(() => [globalThis.Dopa.ui.tapGuard.ms, globalThis.Dopa.ui.motion.ms.race]);
  expect(ms[0]).toBe(MS);
  expect(Object.keys(ms[1])).toEqual(['reel', 'gap', 'rank', 'sash']);
  expect(Object.values(ms[1]).reduce((a, b) => a + b)).toBeLessThanOrEqual(LIMIT);
  expect(Object.values(ms[1]).every((x) => x > 0)).toBe(true);
  return net;
}

const where = (browser) => browser.evaluate(() => window.__where());
const html = (browser) => browser.evaluate(() => document.getElementById('app').outerHTML);
const beatNow = (browser) => browser.evaluate(() => document.getElementById('app').getAttribute('data-beat'));
const beats = (browser) => browser.evaluate(() => window.__beats);
const taps = (browser) => browser.evaluate(() => window.__taps);
const forget = (browser) => browser.evaluate(() => { window.__taps = []; window.__beats = []; });
const skipTo = (browser, until) => browser.evaluate((u) => window.__skipTo(u), until);
const setGuard = (browser, ms) => browser.evaluate((v) => { globalThis.Dopa.ui.tapGuard.ms = v; }, ms);
const noProblems = async (browser, net) => expect.soft([...(await browser.evaluate(() => window.__dopaProblems)), ...net]).toEqual([]);

// よけている間（いまの tapGuard.ms）が過ぎるのを、ページの時計で待つ。数え始めは押しの中なので、押し終わったいまから数えれば足りる
const passGuard = (browser) => browser.evaluate(() => new Promise((done) => {
  const until = performance.now() + globalThis.Dopa.ui.tapGuard.ms + 10;
  const look = () => (performance.now() >= until ? done(true) : setTimeout(look, Math.max(1, until - performance.now())));
  look();
}));

// 段 beat になるまで待つ（null：演出が終わるまで）
const waitBeat = (browser, beat) => browser.evaluate((want) => new Promise((done, fail) => {
  const root = document.getElementById('app');
  const until = performance.now() + 20_000;
  const look = () => {
    if (root.getAttribute('data-beat') === want) return done(true);
    if (performance.now() > until) return fail(new Error(`段が ${want} にならない（いま ${root.getAttribute('data-beat')}）`));
    setTimeout(look, 5);
  };
  look();
}), beat);

// いまの所を name で取っておく・取っておいた所の画面を出し直す（人の押しではないので、演出は出ない）。
// 出し直したあとは、連打よけを0にしておく（次の押しを待たせない）。よける長さは、押したあとで setGuard で決める（よけるかどうかは、押すたびに、始まりからの時間と比べて決まる）
const keep = (browser, name) => browser.evaluate((n) => { (window.__kept ??= {})[n] = globalThis.Dopa.ui.app.state; }, name);
const back = async (browser, name) => {
  await browser.evaluate((n) => { const { ui } = globalThis.Dopa; ui.app.state = window.__kept[n]; ui.tapGuard.ms = 0; ui.showState(); }, name);
  await forget(browser);
};

// 段 beat で止まるように長さを決める。その前の段はすぐ過ぎる
const holdAt = (browser, beat) => browser.evaluate(([b, long]) => {
  const ms = globalThis.Dopa.ui.motion.ms.race;
  const order = Object.keys(ms);
  for (const k of order) ms[k] = order.indexOf(k) < order.indexOf(b) ? 1 : long;
}, [beat, LONG]);

// 次の1区間で通るはずの段（docs/api.md 9節の表）を、エンジンが返すイベントから数える
const expected = (browser, call = null) => browser.evaluate((c) => {
  const { engine, ui } = globalThis.Dopa;
  const run = engine.apply(ui.app.state, { type: 'run', call: c }).events.find((e) => e.type === 'sectionRun');
  return ['reel', 'gap', ...(run.rankBefore === run.rankAfter ? [] : ['rank']), ...(run.run.section === 8 ? [] : ['sash'])];
}, call);
const log = (list) => [...list.map((b) => `${b} true true`), 'なし'];

// 押す場所と、当たるはずのボタン。どれも本物の押し
const PLACES = {
  primary: { css: PRIMARY, on: 'go' },
  push: { css: '#app [data-key="call-push"]', on: 'call-push' },
  calm: { css: '#app [data-key="call-calm"]', on: 'call-calm' },
  other: { css: '#app .strip', on: null }, // ボタンではない所
  head: { css: '#app .hud', on: null },
  key: { css: PRIMARY, on: 'go', key: 'Enter' },
};
async function press(browser, name) {
  const { css, key } = PLACES[name];
  if (key) {
    await browser.evaluate((s) => document.querySelector(s).focus(), css);
    await browser.keyboard.press(key);
    return;
  }
  const at = await browser.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, css);
  await browser.mouse.move(...at);
  await browser.mouse.down();
  await browser.mouse.up();
}

// 1つの区間を、段 beat の途中で place を押して見る（E4・E5）。want：動きを減らす設定で同じ1回を押したあとの #app
async function interrupt(browser, { from, beat, place, call, want }) {
  await holdAt(browser, beat);
  await back(browser, from);
  if (call) await press(browser, call);
  const before = await where(browser);
  const list = await expected(browser, call);
  expect(list).toContain(beat);
  await forget(browser);
  await press(browser, 'primary');
  await setGuard(browser, SLOW);
  await waitBeat(browser, beat);
  const after = await where(browser);
  expect.soft(after).not.toBe(before); // 操作はもう渡っている
  const during = await html(browser);
  expect.soft(during).not.toBe(want);

  // 始まってすぐ：何も起きない。間が過ぎても、止めた押しがあとから効くことはない
  await press(browser, place);
  expect.soft(await html(browser)).toBe(during);
  await passGuard(browser);
  expect.soft(await html(browser)).toBe(during);

  // そのあと：最後の見た目になるだけ（進まない・選ばれない）
  await press(browser, place);
  expect.soft([await beatNow(browser), await where(browser)]).toEqual([null, after]);
  expect.soft(await html(browser)).toBe(want);

  // 最後の見た目になってすぐ：主ボタンは効かない
  await press(browser, 'primary');
  expect.soft(await where(browser)).toBe(after);
  expect.soft(await html(browser)).toBe(want);
  await passGuard(browser);
  expect.soft([await where(browser), await html(browser)]).toEqual([after, want]);
  expect.soft(await beats(browser)).toEqual(log(list.slice(0, list.indexOf(beat) + 1)));

  // 過ぎれば、1タップで進む
  await press(browser, 'primary');
  expect.soft(await where(browser)).not.toBe(after);

  // 押しは5つ。狙った所に当たっていて、「すぐ」の2つは間の中（ここで落ちたら、機械が遅い）
  const t = await taps(browser);
  expect(t.map((x) => x.on)).toEqual(['go', PLACES[place].on, PLACES[place].on, 'go', 'go']);
  expect(t[1].from - t[0].from).toBeLessThan(SLOW);
  expect(t[3].from - t[2].from).toBeLessThan(SLOW);
}

// E3・E5・E6・E1：待てば、動きを減らす設定と同じ8タップで8区間を走り終える。どの区間のあとも、最後の見た目は同じ
test('motion wait eight', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await keep(browser, 'start');

  // 動きを減らす設定：段を1つも通らず、押してすぐ最後の見た目になる（ここは連打よけ0で押す。間を守る8タップは race・tapguard が見る）
  await browser.emulateMedia(calm);
  await back(browser, 'start');
  const want = [];
  for (let n = 1; n <= COUNT; n++) {
    await press(browser, 'primary');
    expect.soft(await where(browser)).toBe(`race 4 ${n}`);
    want.push(await html(browser));
  }
  await setGuard(browser, MS);
  await passGuard(browser);
  expect.soft(await html(browser)).toBe(want.at(-1)); // あとから変わらない
  expect.soft(await beats(browser)).toEqual([]);
  expect((await taps(browser)).length).toBe(COUNT);

  // ふつうの設定：演出が終わるのを待って押す。段の長さは5分の1にして回す（連打よけは既定のまま）
  await browser.emulateMedia(lively);
  await browser.evaluate(() => { const ms = globalThis.Dopa.ui.motion.ms.race; for (const k of Object.keys(ms)) ms[k] /= 5; });
  await back(browser, 'start');
  await setGuard(browser, MS);
  await passGuard(browser);
  const roads = [];
  for (let n = 1; n <= COUNT; n++) {
    const list = await expected(browser);
    roads.push(list.join(' '));
    await browser.evaluate(() => { window.__beats = []; });
    await press(browser, 'primary');
    // 段は順に進んで、自分で終わる
    await browser.evaluate(() => new Promise((done, fail) => {
      const until = performance.now() + 20_000;
      const look = () => {
        if (window.__beats.at(-1) === 'なし') return done(true);
        if (performance.now() > until) return fail(new Error(`演出が終わらない（通った段：${window.__beats.join('、')}）`));
        setTimeout(look, 5);
      };
      look();
    }));
    expect.soft(await beats(browser)).toEqual(log(list));
    expect.soft(await where(browser)).toBe(`race 4 ${n}`);
    expect.soft(await html(browser)).toBe(want[n - 1]);
    await passGuard(browser);
  }
  expect((await taps(browser)).length).toBe(COUNT);
  expect(new Set(roads).size).toBeGreaterThan(2); // 順位が動いた区間、動かない区間、8区を全部見ている
  await press(browser, 'primary');
  expect.soft(await where(browser)).toBe('result 4');
  await noProblems(browser, net);
});

// E4・E5・E6：1区・4区・8区を、いろいろな段で、いろいろな場所を押して飛ばす。4区は、声を選んで走る
const SKIPS = [
  { no: 1, call: null, tries: [['reel', 'primary'], ['gap', 'other'], ['rank', 'calm']] },
  { no: 4, call: 'push', tries: [['reel', 'push'], ['gap', 'other'], ['sash', 'primary'], ['reel', 'key']] },
  { no: 8, call: null, tries: [['reel', 'head'], ['gap', 'primary'], ['gap', 'calm']] },
];
for (const { no, call, tries } of SKIPS) {
  test(`motion skip ${no}`, async ({ app, browser }) => {
    const net = await open({ app, browser });
    await skipTo(browser, `race 4 ${no - 1}`);
    await keep(browser, 'from');
    // 動きを減らす設定の見た目を、先に取っておく（演出が何かを残しても、比べる側に混ざらない）
    await browser.emulateMedia(calm);
    await back(browser, 'from');
    if (call) await press(browser, call);
    await press(browser, 'primary');
    const want = await html(browser);
    expect.soft(await where(browser)).toBe(`race 4 ${no}`);
    expect.soft(await beats(browser)).toEqual([]);

    await browser.emulateMedia(lively);
    for (const [beat, place] of tries) await interrupt(browser, { from: 'from', beat, place, call, want });
    await noProblems(browser, net);
  });
}

// docs/api.md 9節：飛ばしたすぐあとでも、声は選べる（よけるのは主ボタンだけ）。演出中に click() が来たら、終わらせてそのまま効く。裏に回ったら、最後の見た目になる
test('motion after', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await keep(browser, 'from');
  await browser.emulateMedia(lively);
  await holdAt(browser, 'gap');
  const start = async () => {
    await back(browser, 'from');
    await press(browser, 'primary');
    await setGuard(browser, SLOW);
    await waitBeat(browser, 'gap');
  };
  const picked = () => browser.evaluate(() => [...document.querySelectorAll('#app .calls [aria-pressed="true"]')].map((n) => n.getAttribute('data-key')).join());

  await start();
  await passGuard(browser);
  await press(browser, 'push'); // 飛ばす
  expect.soft([await beatNow(browser), await picked()]).toEqual([null, '']);
  await press(browser, 'push'); // 選ぶ
  expect.soft([await where(browser), await picked()]).toEqual(['race 4 1', 'call-push']);
  const t = await taps(browser);
  expect(t.at(-1).from - t.at(-2).from).toBeLessThan(SLOW);

  await start();
  await browser.evaluate(() => document.querySelector('#app [data-primary]').click());
  expect.soft([await beatNow(browser), await where(browser)]).toEqual([null, 'race 4 2']);

  // 裏に回るのは、ブラウザでは起こせないので、知らせだけを作る
  await start();
  await browser.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.hidden;
  });
  expect.soft([await beatNow(browser), await where(browser)]).toEqual([null, 'race 4 1']);
  await noProblems(browser, net);
});

// T-401 の8：演出の途中で閉じて開き直しても、続きは動きを減らす設定のときと同じ所（その年の春）から始まる。保存の中身も同じ
test('motion reopen', async ({ app, browser }) => {
  const net = await open({ app, browser }, PAGE);
  const road = (await readRoads(browser)).find((r) => r.phases.includes('race'));
  expect(road).toBeDefined();
  await useSeed(browser, road.seed);
  await skipTo(browser, 'race');
  const year = (await where(browser)).split(' ')[1];
  const raw = () => browser.evaluate((key) => localStorage.getItem(key), KEY);
  const saved = await raw();
  expect(typeof saved).toBe('string');

  // no 区を押したところで閉じて、開き直して「続きから」。→ 閉じる前と後の保存、続きの画面
  const reopen = async (no, beat) => {
    await skipTo(browser, `race ${year} ${no - 1}`);
    await passGuard(browser);
    if (beat) await holdAt(browser, beat);
    await forget(browser);
    await press(browser, 'primary');
    if (beat) await waitBeat(browser, beat);
    const closed = { at: await where(browser), beat: await beatNow(browser), raw: await raw() };
    await app.open(PAGE);
    await waitReady(browser);
    const title = { beats: await beats(browser), html: await html(browser), raw: await raw() };
    await browser.locator('#app [data-key="resume"]').tap();
    const spring = { at: await where(browser), beats: await beats(browser), html: await html(browser), raw: await raw() };
    return { closed, title, spring };
  };

  const want = {};
  for (const no of [1, 4, 8]) want[no] = await reopen(no, null);
  await browser.emulateMedia(lively);
  for (const [no, beat] of [[1, 'rank'], [4, 'reel'], [8, 'gap']]) {
    const got = await reopen(no, beat);
    expect.soft(got.closed.beat).toBe(beat); // 途中で閉じた
    expect.soft(got).toEqual({ ...want[no], closed: { ...want[no].closed, beat } });
    expect.soft([got.closed.at, got.spring.at]).toEqual([`race ${year} ${no}`, `recruit ${year}`]);
    expect.soft([got.closed.raw, got.title.raw, got.spring.raw]).toEqual([saved, saved, saved]); // 本番のあいだは書かない
  }
  await noProblems(browser, net);
});
