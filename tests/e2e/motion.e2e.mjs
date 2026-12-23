// 【動き】の完了条件のテスト：本番・練習・予選会の演出（docs/backlog.md の M4 の E1〜E6 と T-401 の8、docs/api.md 9節「演出」。持ち主：e2e）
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
const REELS = 5; // 練習のリールの数
const COUNT = 8; // 区間の数
const LONG = 3_600_000; // 見たい段の長さ。テストの間には終わらない
const SLOW = 600; // 延ばした連打よけ
const KEY = 'dopaekiden.v1';
const PRIMARY = '#app [data-primary]';
const RACE = `${PAGE}?screen=race`; // 1区の前。確認用の URL なので、保存は読み書きしない
const TRAIN = `${PAGE}?screen=train`; // 同じく、1年目の1回目の前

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
      const on = e.target.closest('button, input');
      w.__taps.push({ from: performance.now(), on: on && on.getAttribute('data-key') });
    }, true);
    // data-beat の移り変わり。付けてすぐ消しても、書き換えがあれば残る。段の名前に、data-live と aria-busy を添える。同じ段の描き直しは1つに
    w.__beats = [];
    w.__reels = [];
    new MutationObserver(() => {
      const root = document.getElementById('app');
      const now = root.getAttribute('data-beat') ? ['data-beat', 'data-live', 'aria-busy'].map((n) => root.getAttribute(n)).join(' ') : 'なし';
      if (w.__beats.at(-1) !== now) w.__beats.push(now);
      // 練習のリールの段の、左からの窓の様子（回：回っている、止：止まった）
      if (root.getAttribute('data-screen') !== 'train' || root.getAttribute('data-beat') !== 'reel') return;
      const windows = [...root.querySelectorAll('.window')].map((n) => (n.getAttribute('data-tier') === 'spin' ? '回' : '止')).join('');
      if (w.__reels.at(-1) !== windows) w.__reels.push(windows);
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-beat'] });
    // 主ボタンを click() で押して、until（"局面 年 走った区間の数か、練習の回数か、予選会を済ませた数"。後ろは省ける）で始まる所まで進む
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
      const step = { race: () => v.race.runs.length, train: () => (v.train.last ? v.train.last.index : 0), qualifier: () => Number(v.qualifier.done) }[v.phase];
      return [v.phase, v.year, ...(step ? [step()] : [])].join(' ');
    };
    // state で、いまの局面の1回（pick：選ぶ声か方針。なければ、画面が渡すもの）を渡したら通るはずの段（docs/api.md 9節の表）を、エンジンが返すイベントから数える
    w.__expected = (state, pick = null) => {
      const { engine } = globalThis.Dopa;
      const v = engine.view(state);
      if (!['race', 'train', 'qualifier'].includes(v.phase) || engine.actions(state)[0].type === 'next') return []; // 次の局面へ進むだけの押し
      const action = { race: { type: 'run', call: pick }, train: { type: 'train', policy: pick ?? v.train?.policy }, qualifier: { type: 'qualify' } }[v.phase];
      const events = engine.apply(state, action).events;
      const of = (type) => events.filter((e) => e.type === type);
      if (v.phase === 'race') {
        const [run] = of('sectionRun');
        return ['reel', 'gap', ...(run.rankBefore === run.rankAfter ? [] : ['rank']), ...(run.run.section === 8 ? [] : ['sash'])];
      }
      if (v.phase === 'qualifier') return ['wait'];
      const tiers = of('reelStopped').map((e) => e.tier);
      return ['reel', ...['dopa', 'huge'].filter((t) => tiers.includes(t)).slice(0, 1), ...(of('awakened').length ? ['awake'] : [])];
    };
    // 「何も選ばずに進む」道を、シード1から順にエンジンだけで進んで、練習と予選会のある年を集める。look(年) が true を返したら、その年で止める。
    // 数値の調整でシードごとの道が変わっても、見たい場面を選び直せるように、シードを直書きしない
    // 年：{ states: [1回目・2回目・3回目・予選会の前の state], roads: [それぞれで通る段], passed: 突破したか }
    w.__findYear = (look) => {
      const { engine } = globalThis.Dopa;
      for (let seed = 1; seed <= 3000; seed++) {
        let state = engine.create({ seed, mode: 'normal', school: engine.suggestSchool(seed) });
        let year = null;
        for (;;) {
          const action = engine.actions(state)[0];
          if (!action) break;
          if (action.type === 'train') {
            if (engine.view(state).train.index === 1) year = { states: [], roads: [], passed: null };
            year.states.push(state);
          }
          if (action.type === 'qualify') year.states.push(state);
          state = engine.apply(state, action).state;
          if (action.type !== 'qualify') continue;
          year.passed = engine.view(state).qualifier.result.passed;
          year.roads = year.states.map((s) => w.__expected(s).join(' '));
          if (look(year)) return year;
        }
      }
      throw new Error('見たい場面のある年が見つからない');
    };
  });
  await app.open(path);
  await waitReady(browser);
  // 既定の長さ（E2）
  const { guardMs, race, train, qualifier } = await browser.evaluate(() => ({ guardMs: globalThis.Dopa.ui.tapGuard.ms, ...globalThis.Dopa.ui.motion.ms }));
  expect(guardMs).toBe(MS);
  expect(Object.keys(race)).toEqual(['reel', 'gap', 'rank', 'sash']);
  expect(Object.values(race).reduce((a, b) => a + b)).toBeLessThanOrEqual(LIMIT);
  expect(Object.keys(train)).toEqual(['reel', 'huge', 'dopa', 'awake']);
  expect(train.reel).toBeLessThanOrEqual(1000);
  expect(train.reel + train.huge).toBeLessThanOrEqual(1500);
  expect(train.reel + train.dopa + train.awake).toBeLessThanOrEqual(2400);
  expect(Object.keys(qualifier)).toEqual(['wait']);
  expect(qualifier.wait).toBeLessThanOrEqual(800);
  expect([race, train, qualifier].flatMap(Object.values).every((x) => x > 0)).toBe(true);
  return net;
}

const where = (browser) => browser.evaluate(() => window.__where());
// #app の中身。選んである方針の札（印ではなく、部品の状態）も添える
const html = (browser) => browser.evaluate(() => [document.getElementById('app').outerHTML, ...[...document.querySelectorAll('#app input:checked')].map((n) => n.getAttribute('data-key'))].join('\n選んだ札 '));
const beatNow = (browser) => browser.evaluate(() => document.getElementById('app').getAttribute('data-beat'));
const beats = (browser) => browser.evaluate(() => window.__beats);
const taps = (browser) => browser.evaluate(() => window.__taps);
const forget = (browser) => browser.evaluate(() => { window.__taps = []; window.__beats = []; window.__reels = []; });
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

// いまの局面の演出が、段 beat で止まるように長さを決める。その前の段はすぐ過ぎる
const holdAt = (browser, beat) => browser.evaluate(([b, long]) => {
  const { ui } = globalThis.Dopa;
  const ms = ui.motion.ms[ui.view().phase];
  const order = Object.keys(ms);
  for (const k of order) ms[k] = order.indexOf(k) < order.indexOf(b) ? 1 : long;
}, [beat, LONG]);

// 次の1回で通るはずの段
const expected = (browser, pick = null) => browser.evaluate((p) => window.__expected(globalThis.Dopa.ui.app.state, p), pick);
const log = (list) => [...list.map((b) => `${b} true true`), 'なし'];

// 押す場所と、当たるはずのボタン。どれも本物の押し
const PLACES = {
  primary: { css: PRIMARY, on: 'go' },
  push: { css: '#app [data-key="call-push"]', on: 'call-push' },
  calm: { css: '#app [data-key="call-calm"]', on: 'call-calm' },
  hill: { css: '#app [data-key="policy-hill"]', on: 'policy-hill' }, // 方針の札（1つを選ぶボタンが、札いっぱいに広がっている）
  tune: { css: '#app [data-key="policy-tune"]', on: 'policy-tune' },
  arrow: { css: '#app [data-key="policy-hill"]', on: 'policy-tune', key: 'ArrowRight' }, // 矢印キーで、となりの札を選ぶ
  other: { css: '#app .strip', on: null }, // ボタンではない所
  head: { css: '#app .hud', on: null },
  title: { css: '#app .board-title', on: null },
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

// 1回（区間・練習・予選会）を、段 beat の途中で place を押して見る（E4・E5）。call：先に選ぶ声か方針。want：動きを減らす設定で同じ1回を押したあとの #app
async function interrupt(browser, { from, beat, place, call, want }) {
  await back(browser, from);
  await holdAt(browser, beat);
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

// 取っておいた所 'from' から1回押す演出を、tries（段と、押す場所）の数だけ飛ばす。→ 押したあとにいる所
async function skipAll(browser, { call, tries }) {
  // 動きを減らす設定の見た目を、先に取っておく（演出が何かを残しても、比べる側に混ざらない）
  await browser.emulateMedia(calm);
  await back(browser, 'from');
  if (call) await press(browser, call);
  await press(browser, 'primary');
  const want = await html(browser);
  const at = await where(browser);
  expect.soft(await beats(browser)).toEqual([]);

  await browser.emulateMedia(lively);
  for (const [beat, place] of tries) await interrupt(browser, { from: 'from', beat, place, call, want });
  return at;
}

// 取っておいた所 from から主ボタンだけを taps 回、動きを減らす設定と、ふつうの設定（演出が終わるのを待って押す）の両方で押して比べる（E1・E3・E5・E6）。
// → 押したあとにいる所（at）と、通った段（roads）
async function bothWays(browser, from, count) {
  // 動きを減らす設定：段を1つも通らず、押してすぐ最後の見た目になる（ここは連打よけ0で押す。間を守る押しは race・tapguard が見る）
  await browser.emulateMedia(calm);
  await back(browser, from);
  const want = [];
  const at = [];
  for (let n = 1; n <= count; n++) {
    await press(browser, 'primary');
    want.push(await html(browser));
    at.push(await where(browser));
  }
  await setGuard(browser, MS);
  await passGuard(browser);
  expect.soft(await html(browser)).toBe(want.at(-1)); // あとから変わらない
  expect.soft(await beats(browser)).toEqual([]);
  expect((await taps(browser)).length).toBe(count);

  // ふつうの設定：段の長さは5分の1にして回す（連打よけは既定のまま）
  await browser.emulateMedia(lively);
  await browser.evaluate(() => { for (const ms of Object.values(globalThis.Dopa.ui.motion.ms)) for (const k of Object.keys(ms)) ms[k] /= 5; });
  await back(browser, from);
  await setGuard(browser, MS);
  await passGuard(browser);
  const roads = [];
  for (let n = 1; n <= count; n++) {
    const list = await expected(browser);
    const spins = list.length > 0 && (await where(browser)).startsWith('train');
    roads.push(list.join(' '));
    await browser.evaluate(() => { window.__beats = []; window.__reels = []; });
    await press(browser, 'primary');
    if (list.length) await waitEnd(browser); // 段は順に進んで、自分で終わる
    expect.soft(await beats(browser)).toEqual(list.length ? log(list) : []);
    expect.soft(await browser.evaluate(() => window.__reels)).toEqual(spins ? STOPS : []);
    expect.soft(await where(browser)).toBe(at[n - 1]);
    expect.soft(await html(browser)).toBe(want[n - 1]);
    await passGuard(browser);
  }
  expect((await taps(browser)).length).toBe(count);
  return { at, roads };
}

const waitEnd = (browser) => browser.evaluate(() => new Promise((done, fail) => {
  const until = performance.now() + 20_000;
  const look = () => {
    if (window.__beats.at(-1) === 'なし') return done(true);
    if (performance.now() > until) return fail(new Error(`演出が終わらない（通った段：${window.__beats.join('、')}）`));
    setTimeout(look, 5);
  };
  look();
}));

// 練習のリールは、結果によらず左から1本ずつ止まる
const STOPS = Array.from({ length: REELS + 1 }, (_, n) => '止'.repeat(n) + '回'.repeat(REELS - n));

// 待てば、動きを減らす設定と同じ8タップで8区間を走り終える。どの区間のあとも、最後の見た目は同じ
test('motion wait eight', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await keep(browser, 'start');
  const { at, roads } = await bothWays(browser, 'start', COUNT + 1);
  expect.soft(at).toEqual([...Array.from({ length: COUNT }, (_, n) => `race 4 ${n + 1}`), 'result 4']);
  expect(new Set(roads.slice(0, COUNT)).size).toBeGreaterThan(2); // 順位が動いた区間、動かない区間、8区を全部見ている
  await noProblems(browser, net);
});

// 練習3回と予選会も同じ：待てば6タップで、次の局面に着く。ドパ級のある突破の年と、特大・覚醒のある落選の年で見る
for (const passed of [true, false]) {
  test(`motion wait year ${passed ? 'passed' : 'failed'}`, async ({ app, browser }) => {
    const net = await open({ app, browser }, TRAIN);
    await browser.evaluate((want) => {
      const year = window.__findYear((y) => y.passed === want
        && (want ? y.roads[0].startsWith('reel dopa') && y.roads[1] === 'reel' : y.roads[2] === 'reel huge awake' && y.roads.includes('reel awake')));
      window.__kept = { start: year.states[0] };
    }, passed);
    const { at, roads } = await bothWays(browser, 'start', 6);
    const year = at[0].split(' ')[1];
    expect.soft(at.slice(0, 5)).toEqual([`train ${year} 1`, `train ${year} 2`, `train ${year} 3`, `qualifier ${year} 0`, `qualifier ${year} 1`]);
    expect.soft(at[5]).toMatch(passed ? /^entry / : /^(recruit|contract) /);
    expect.soft([roads[3], roads[4], roads[5]]).toEqual(['', 'wait', '']);
    await noProblems(browser, net);
  });
}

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
    expect.soft(await skipAll(browser, { call, tries })).toBe(`race 4 ${no}`);
    await noProblems(browser, net);
  });
}

// 練習の1回目（方針を選んで回す。ドパ級と覚醒）と3回目（特大と覚醒。終わると方針の札がなくなる）、予選会の突破と落選
const TRAINS = [
  { index: 1, pick: 'hill', road: 'reel dopa awake', tries: [['reel', 'primary'], ['reel', 'tune'], ['dopa', 'other'], ['awake', 'arrow']] },
  { index: 3, pick: null, road: 'reel huge awake', tries: [['reel', 'key'], ['huge', 'tune'], ['awake', 'primary']] },
];
for (const { index, pick, road, tries } of TRAINS) {
  test(`motion skip train ${index}`, async ({ app, browser }) => {
    const net = await open({ app, browser }, TRAIN);
    await browser.evaluate(([i, p, r]) => {
      const year = window.__findYear((y) => window.__expected(y.states[i - 1], p).join(' ') === r);
      window.__kept = { from: year.states[i - 1] };
    }, [index, pick, road]);
    await skipAll(browser, { call: pick, tries });
    expect((await where(browser)).split(' ')[0]).toBe(index === 3 ? 'qualifier' : 'train');
    await noProblems(browser, net);
  });
}

test('motion skip qualifier', async ({ app, browser }) => {
  const net = await open({ app, browser }, TRAIN);
  for (const [passed, tries] of [[true, [['wait', 'primary'], ['wait', 'title']]], [false, [['wait', 'key']]]]) {
    await browser.evaluate((want) => { window.__kept = { from: window.__findYear((y) => y.passed === want).states[3] }; }, passed);
    await skipAll(browser, { call: null, tries });
    expect(/^entry /.test(await where(browser))).toBe(passed);
  }
  await noProblems(browser, net);
});

// 方針の札も声と同じ：演出を飛ばす押しでは選ばれず、飛ばしたすぐあとの押しで選べて、選んだ方針で次の回が回る。演出中に札へ click() が来たら、終わらせてから選ばれる
test('motion train after', async ({ app, browser }) => {
  const net = await open({ app, browser }, TRAIN);
  await keep(browser, 'from');
  await browser.emulateMedia(lively);
  const now = () => browser.evaluate(() => {
    const { last } = globalThis.Dopa.ui.view().train;
    return [document.getElementById('app').getAttribute('data-beat'), window.__where(), last.policy, [...document.querySelectorAll('#app input:checked')].map((n) => n.value).join()];
  });
  const start = async () => {
    await back(browser, 'from');
    await holdAt(browser, 'reel');
    await press(browser, 'primary');
    await setGuard(browser, SLOW);
    await waitBeat(browser, 'reel');
  };

  await start();
  await passGuard(browser);
  await press(browser, 'tune'); // 飛ばす
  expect.soft(await now()).toEqual([null, 'train 1 1', 'speed', 'speed']);
  await press(browser, 'tune'); // 選ぶ
  expect.soft(await now()).toEqual([null, 'train 1 1', 'speed', 'tune']);
  const t = await taps(browser);
  expect(t.at(-1).from - t.at(-2).from).toBeLessThan(SLOW);
  await passGuard(browser);
  await press(browser, 'primary');
  expect.soft(await now()).toEqual(['reel', 'train 1 2', 'tune', 'tune']);

  await start();
  await browser.evaluate(() => document.querySelector('#app [data-key="policy-tune"]').click());
  expect.soft(await now()).toEqual([null, 'train 1 1', 'speed', 'tune']);
  await noProblems(browser, net);
});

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
