// 【動き】の完了条件のテスト：本番・練習・予選会・大会の結果・契約の判定の演出（docs/backlog.md の M4 の E1〜E6、T-401 の8、T-404 の1〜3、T-614 の1〜6、docs/api.md 9節「演出」と11.1節。持ち主：e2e）
// - 環境は動きを減らす設定（e2e.config.mjs）。ふつうの設定で見る所だけ、browser.emulateMedia で切り替える（画面は、押すたびに設定を読み直す）
// - 確かめたい押しは本物（マウス・tap・Enter。isTrusted）。そこまでの道は、ページの中の click() で飛ばす（演出は出ない）
// - 同じ区間を何度も見るときは、押す前の state を取っておいて出し直す（エンジンは state を書き換えない）
// - 機械の遅さで揺れないように：途中を見るテストでは、見たい段を長く（LONG）、その前の段を短くして、終わりを待たせない。
//   連打よけの長さも延ばす（SLOW）。既定の値（0.4秒）は open で確かめ、既定のままの間で進めるのは「待てば」（motion wait）のテスト
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { PAGE, guard, readRoads, useSeed, waitReady } from './support.mjs';

const MS = 400; // 連打よけの約束の長さ（D-024。既定の値が変わったら、ここで気づけるように書いておく）
const LIMIT = 1800; // 本番の段の合計の上限（docs/backlog.md「長さの上限」）
const REELS = 5; // 練習のリールの数
const TRAIN_LIMIT = 2400; // 練習の段の合計の上限（企画書10節）
const OPEN_LIMIT = 1200; // その年の1回目だけ、素質が開くぶん
// 素質と、開いたときの当たり外れ（docs/api.md 11.1節の mood）。画面と config からは写さない
const MOODS = { 天才: 'hit', 早熟: 'even', 凡才: 'even', 晩成: 'hit', サボり癖: 'miss' };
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
    w.__steps = [];
    new MutationObserver(() => {
      const root = document.getElementById('app');
      const now = root.getAttribute('data-beat') ? ['data-beat', 'data-live', 'aria-busy'].map((n) => root.getAttribute(n)).join(' ') : 'なし';
      if (w.__beats.at(-1) !== now) w.__beats.push(now);
      // 区切りのある段の中の移り変わり
      const look = {
        // 練習のリール：左からの窓の様子（回：回っている、止：止まった）
        'train reel': () => [...root.querySelectorAll('.window')].map((n) => (n.getAttribute('data-tier') === 'spin' ? '回' : '止')).join(''),
        // 素質：左からの札の様子（開：開いた、？：まだ）
        'train open': () => [...root.querySelectorAll('.stage-list strong')].map((n) => (n.textContent === '？' ? '？' : '開')).join(''),
        // 悔いの1区間：見えている総合順位と、悔いの文か秒が出たか
        'result regret': () => {
          const told = root.querySelector('.regret-text, .regret-none') || /\d/.test(root.querySelector('.regret .digits').textContent);
          return `${root.querySelector('.outcome-rank').textContent}・悔いは${told ? '出た' : 'まだ'}`;
        },
      }[`${root.getAttribute('data-screen')} ${root.getAttribute('data-beat')}`];
      if (look && w.__steps.at(-1) !== look()) w.__steps.push(look());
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
      if (!state) return []; // 契約の外（タイトル）
      const v = engine.view(state);
      const [first] = engine.actions(state);
      if (!first) return []; // 契約の判定のあとは、タイトルへ戻るだけ
      if (first.type === 'next') { // 次の局面へ進む押し：大会の結果に着くときと、名将の判定に着くときだけ、段がある
        const done = engine.apply(state, first);
        if (engine.view(done.state).phase === 'result') return ['regret'];
        return done.events.some((e) => e.type === 'contractEnded' && e.cleared) ? ['cheer'] : [];
      }
      if (!['race', 'train', 'qualifier'].includes(v.phase)) return [];
      const action = { race: { type: 'run', call: pick }, train: { type: 'train', policy: pick ?? v.train?.policy }, qualifier: { type: 'qualify' } }[v.phase];
      const events = engine.apply(state, action).events;
      const of = (type) => events.filter((e) => e.type === type);
      if (v.phase === 'race') {
        const [run] = of('sectionRun');
        return ['reel', 'gap', ...(run.rankBefore === run.rankAfter ? [] : ['rank']), ...(run.run.section === 8 ? [] : ['sash'])];
      }
      if (v.phase === 'qualifier') return ['wait'];
      const tiers = of('reelStopped').map((e) => e.tier);
      return ['reel', ...['dopa', 'huge'].filter((t) => tiers.includes(t)).slice(0, 1), ...(v.train.index === 1 ? ['open'] : []), ...(of('awakened').length ? ['awake'] : [])];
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
    // 見たい結果・終わり方の、手前の state。見本と同じ決め方で、シード1から順に進んで探す。
    // 並べ方は適性のいちばん合うもの（fit）。部員どうしを入れ替える悔いは、それでは出ないので、「何も選ばない」並び（auto）で探す
    w.__findSpot = (name) => {
      const { engine, sim } = globalThis.Dopa;
      const ai = { recruit: 'total', policy: 'random', lineup: name === 'regret' ? 'auto' : 'fit', call: 'none' };
      const toResult = (v, next) => v.phase === 'race' && next.phase === 'result'; // 8区を走り終えた所
      const want = {
        regret: (v, next) => toResult(v, next) && !next.result.isLastYear && next.result.regret?.kind === 'swap',
        perfect: (v, next) => toResult(v, next) && !next.result.isLastYear && next.result.regret === null,
        legend: (v, next) => toResult(v, next) && next.result.isLastYear,
        renewal: (v, next) => toResult(v, next) && next.result.isLastYear,
        expired: (v, next) => toResult(v, next) && next.result.isLastYear,
        dismissed: (v, next) => v.phase === 'qualifier' && next.qualifier?.dismissed, // 2年目の落選が決まる予選会の前
      }[name];
      for (let seed = 1; seed <= 3000; seed++) {
        const states = [engine.create({ seed, mode: 'normal', school: engine.suggestSchool(seed) })];
        for (let a; (a = sim.choose(states.at(-1), ai));) states.push(engine.apply(states.at(-1), a).state);
        const views = states.map((s) => engine.view(s));
        const { ending } = views.at(-1).contract;
        if (['legend', 'renewal', 'expired', 'dismissed'].includes(name) && ending !== name) continue;
        const at = views.findIndex((v, i) => i + 1 < views.length && want(v, views[i + 1]));
        if (at >= 0) return states[at];
      }
      throw new Error(`${name} の手前が見つからない`);
    };
  });
  await app.open(path);
  await waitReady(browser);
  // 既定の長さ（E2）
  const { guardMs, race, train, qualifier, result, contract } = await browser.evaluate(() => ({ guardMs: globalThis.Dopa.ui.tapGuard.ms, ...globalThis.Dopa.ui.motion.ms }));
  expect(guardMs).toBe(MS);
  expect(Object.keys(race)).toEqual(['reel', 'gap', 'rank', 'sash']);
  expect(Object.values(race).reduce((a, b) => a + b)).toBeLessThanOrEqual(LIMIT);
  expect(Object.keys(train)).toEqual(['reel', 'huge', 'dopa', 'open', 'awake']);
  expect(train.reel).toBeLessThanOrEqual(1000);
  expect(train.reel + train.huge).toBeLessThanOrEqual(1500);
  expect(train.reel + train.dopa + train.awake).toBeLessThanOrEqual(TRAIN_LIMIT);
  expect(train.open).toBeLessThanOrEqual(OPEN_LIMIT);
  expect(Object.keys(qualifier)).toEqual(['wait']);
  expect(qualifier.wait).toBeLessThanOrEqual(800);
  expect(Object.keys(result)).toEqual(['regret']);
  expect(result.regret).toBeLessThanOrEqual(800);
  expect(Object.keys(contract)).toEqual(['cheer']);
  expect(contract.cheer).toBeLessThanOrEqual(1200);
  expect([race, train, qualifier, result, contract].flatMap(Object.values).every((x) => x > 0)).toBe(true);
  return net;
}

const where = (browser) => browser.evaluate(() => window.__where());
// #app の中身。選んである方針の札（印ではなく、部品の状態）も添える
const html = (browser) => browser.evaluate(() => [document.getElementById('app').outerHTML, ...[...document.querySelectorAll('#app input:checked')].map((n) => n.getAttribute('data-key'))].join('\n選んだ札 '));
const beatNow = (browser) => browser.evaluate(() => document.getElementById('app').getAttribute('data-beat'));
const beats = (browser) => browser.evaluate(() => window.__beats);
const taps = (browser) => browser.evaluate(() => window.__taps);
const forget = (browser) => browser.evaluate(() => { window.__taps = []; window.__beats = []; window.__steps = []; });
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
// 周回で残るもの（profile と続き）も、最初の出し直しのときのものに戻す（契約の判定に着くたびに足されるので、比べる2つの道が食い違わないように）。
// 出し直したあとは、連打よけを0にしておく（次の押しを待たせない）。よける長さは、押したあとで setGuard で決める（よけるかどうかは、押すたびに、始まりからの時間と比べて決まる）
const keep = (browser, name) => browser.evaluate((n) => { (window.__kept ??= {})[n] = globalThis.Dopa.ui.app.state; }, name);
const back = async (browser, name) => {
  await browser.evaluate((n) => { const { ui } = globalThis.Dopa; ui.app.state = window.__kept[n]; window.__carry ??= { profile: ui.app.profile, run: ui.app.run }; Object.assign(ui.app, window.__carry); ui.tapGuard.ms = 0; ui.showState(); }, name);
  await forget(browser);
};

// 見たい結果・終わり方（__findSpot の名前）の手前を、name で取っておく
const keepSpot = (browser, name, spot) => browser.evaluate(([n, s]) => { (window.__kept ??= {})[n] = window.__findSpot(s); }, [name, spot]);

// 次の押しの演出が、段 beat（の step 番目の区切り）で止まるように長さを決める。その前の段と区切りはすぐ過ぎる
const holdAt = (browser, beat, step = 0) => browser.evaluate(([b, s, long]) => {
  const { ui } = globalThis.Dopa;
  const all = ui.motion.ms;
  // 段は、いまの局面の画面のものか、これから着く画面（大会の結果・契約の判定）のもの
  const ms = [all[ui.view().phase], ...Object.values(all)].find((x) => x && b in x);
  const order = Object.keys(ms);
  for (const k of order) {
    const get = () => (order.indexOf(k) < order.indexOf(b) || (k === b && ui.app.cue && ui.app.cue.step < s) ? 1 : long);
    Object.defineProperty(ms, k, { get, configurable: true, enumerable: true });
  }
}, [beat, step, LONG]);
const waitStep = async (browser, beat, step) => {
  await waitBeat(browser, beat);
  await browser.evaluate((s) => new Promise((done, fail) => {
    const until = performance.now() + 20_000;
    const look = () => {
      const { cue } = globalThis.Dopa.ui.app;
      if (cue && cue.step === s) return done(true);
      if (performance.now() > until) return fail(new Error(`${s} 番目の区切りにならない（いま ${cue && cue.step}）`));
      setTimeout(look, 5);
    };
    look();
  }), step);
};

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
  regret: { css: '#app .regret', on: null }, // 悔いの1区間の札
  stage: { css: '#app .cheer', on: null }, // 名将の祝い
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

// 1回（区間・練習・予選会）を、段 beat（の step 番目の区切り）の途中で place を押して見る（E4・E5）。call：先に選ぶ声か方針。want：動きを減らす設定で同じ1回を押したあとの #app
async function interrupt(browser, { from, beat, step, place, call, want }) {
  await back(browser, from);
  await holdAt(browser, beat, step);
  if (call) await press(browser, call);
  const before = await where(browser);
  const list = await expected(browser, call);
  expect(list).toContain(beat);
  await forget(browser);
  await press(browser, 'primary');
  await setGuard(browser, SLOW);
  await waitStep(browser, beat, step);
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

// 取っておいた所 'from' から1回押す演出を、tries（段と、押す場所。0番目でない区切りを見るなら、その番号）の数だけ飛ばす。→ 押したあとにいる所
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
  for (const [beat, place, step = 0] of tries) await interrupt(browser, { from: 'from', beat, step, place, call, want });
  return at;
}

// 段の長さを、どれも既定の by 分の1にする（何度呼んでも同じ）
const shorten = (browser, by) => browser.evaluate((n) => {
  const { ms } = globalThis.Dopa.ui.motion;
  window.__ms ??= structuredClone(ms);
  for (const [name, all] of Object.entries(window.__ms)) for (const k of Object.keys(all)) ms[name][k] = all[k] / n;
}, by);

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
  await shorten(browser, 5);
  await back(browser, from);
  await setGuard(browser, MS);
  await passGuard(browser);
  const roads = [];
  for (let n = 1; n <= count; n++) {
    const list = await expected(browser);
    const spins = list.length > 0 && (await where(browser)).startsWith('train');
    roads.push(list.join(' '));
    await browser.evaluate(() => { window.__beats = []; window.__steps = []; });
    await press(browser, 'primary');
    if (list.length) await waitEnd(browser); // 段は順に進んで、自分で終わる
    expect.soft(await beats(browser)).toEqual(list.length ? log(list) : []);
    const { steps, rank } = await browser.evaluate(() => ({ steps: window.__steps, rank: (globalThis.Dopa.ui.app.state && globalThis.Dopa.ui.view().result?.rank) ?? null }));
    expect.soft(steps).toEqual(spins ? [...STOPS, ...(list.includes('open') ? OPENS : [])] : list[0] === 'regret' ? [`総合${rank}位・悔いはまだ`, `総合${rank}位・悔いは出た`] : []);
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
// 素質は、その年の1回目に、左から1人ずつ開く
const OPENS = ['開？？', '開開？', '開開開'];

// 待てば、動きを減らす設定と同じ8タップで8区間を走り終え、もう1タップで大会の結果に着く。どの区間のあとも、最後の見た目は同じ
test('motion wait eight', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await keep(browser, 'start');
  const { at, roads } = await bothWays(browser, 'start', COUNT + 1);
  expect.soft(at).toEqual([...Array.from({ length: COUNT }, (_, n) => `race 4 ${n + 1}`), 'result 4']);
  expect(new Set(roads.slice(0, COUNT)).size).toBeGreaterThan(2); // 順位が動いた区間、動かない区間、8区を全部見ている
  expect.soft(roads[COUNT]).toBe('regret');
  await noProblems(browser, net);
});

// T-404 の1・2：大会の結果は、悔いがあってもなくても同じ段を通る。契約の判定は、名将のときだけ祝いを通る。待てば、押す数は動きを減らす設定と同じ
const ENDS = [
  { name: 'regret', at: ['result', 'recruit'], road: ['regret', ''] },
  { name: 'perfect', at: ['result', 'recruit'], road: ['regret', ''] },
  { name: 'legend', at: ['result', 'contract', 'title'], road: ['regret', 'cheer', ''] },
  { name: 'renewal', at: ['result', 'contract', 'title'], road: ['regret', '', ''] },
  { name: 'expired', at: ['result', 'contract', 'title'], road: ['regret', '', ''] },
  { name: 'dismissed', at: ['qualifier', 'contract', 'title'], road: ['wait', '', ''] },
];
for (const { name, at: want, road } of ENDS) {
  test(`motion wait end ${name}`, async ({ app, browser }) => {
    const net = await open({ app, browser });
    await keepSpot(browser, 'start', name);
    const { at, roads } = await bothWays(browser, 'start', want.length);
    expect.soft([at.map((x) => x.split(' ')[0]), roads]).toEqual([want, road]);
    await noProblems(browser, net);
  });
}

// 練習3回と予選会も同じ：待てば6タップで、次の局面に着く。ドパ級のある突破の年と、特大・覚醒のある落選の年で見る
for (const passed of [true, false]) {
  test(`motion wait year ${passed ? 'passed' : 'failed'}`, async ({ app, browser }) => {
    const net = await open({ app, browser }, TRAIN);
    await browser.evaluate((want) => {
      const year = window.__findYear((y) => y.passed === want
        && (want ? y.roads[0].startsWith('reel dopa open') && y.roads[1] === 'reel' : y.roads[2] === 'reel huge awake' && y.roads.includes('reel awake')));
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

// 練習の1回目（方針を選んで回す。ドパ級と素質と覚醒）と3回目（特大と覚醒。終わると方針の札がなくなる）、予選会の突破と落選
const TRAINS = [
  { index: 1, pick: 'hill', road: 'reel dopa open awake', tries: [['reel', 'primary'], ['reel', 'tune'], ['dopa', 'other'], ['open', 'primary'], ['open', 'tune', 1], ['open', 'key', 2], ['awake', 'arrow']] },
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

// 大会の結果（悔いあり・悔いなし）は、文と秒が出る前（0番目の区切り）でも、出たあと（1番目）でも同じ。名将の祝いも同じ
const RESULTS = [
  { name: 'regret', tries: [['regret', 'primary'], ['regret', 'regret', 1], ['regret', 'head']] },
  { name: 'perfect', tries: [['regret', 'regret'], ['regret', 'key', 1]] },
];
for (const { name, tries } of RESULTS) {
  test(`motion skip result ${name}`, async ({ app, browser }) => {
    const net = await open({ app, browser });
    await keepSpot(browser, 'from', name);
    expect.soft(await skipAll(browser, { call: null, tries })).toMatch(/^result /);
    expect(await where(browser)).toMatch(/^recruit /);
    await noProblems(browser, net);
  });
}

test('motion skip cheer', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await browser.evaluate(() => {
    const { engine } = globalThis.Dopa;
    const last = window.__findSpot('legend');
    window.__kept = { from: engine.apply(last, engine.actions(last)[0]).state }; // 大会の結果から、契約の判定へ
  });
  expect.soft(await skipAll(browser, { call: null, tries: [['cheer', 'primary'], ['cheer', 'stage'], ['cheer', 'key']] })).toBe('contract 4');
  expect(await where(browser)).toBe('title');
  await noProblems(browser, net);
});

// T-404 の1：画面の送りは動かさない。待っているあいだに下へ送っても、文と秒が出たとき・終わったとき・飛ばしたときに、その場所のまま
test('motion result scroll', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await keepSpot(browser, 'from', 'regret');
  await browser.emulateMedia(lively);
  const y = () => browser.evaluate(() => Math.round(scrollY));
  const start = async (step) => {
    await back(browser, 'from');
    await holdAt(browser, 'regret', step);
    await press(browser, 'primary');
    await waitStep(browser, 'regret', step);
    expect.soft(await y()).toBe(0); // いちばん上から見せる
    await browser.evaluate(() => scrollTo(0, 150));
    expect(await y()).toBe(150);
  };
  // 待っているあいだに送ってから、残りの演出を自分で進ませる
  await back(browser, 'from');
  await browser.evaluate(() => { globalThis.Dopa.ui.motion.ms.result.regret = 3000; });
  await press(browser, 'primary');
  await waitStep(browser, 'regret', 0);
  await browser.evaluate(() => scrollTo(0, 150));
  expect((await browser.evaluate(() => window.__steps)).length).toBe(1); // 文と秒はまだ
  await waitStep(browser, 'regret', 1);
  expect.soft(await y()).toBe(150);
  await waitEnd(browser);
  expect.soft(await y()).toBe(150);
  // 飛ばす
  for (const step of [0, 1]) {
    await start(step);
    await press(browser, 'primary');
    expect.soft([await beatNow(browser), await y()]).toEqual([null, 150]);
  }
  await noProblems(browser, net);
});

// docs/api.md 9節：ページを開いた直後は、演出を出さない（名将の結果カードも、大会の結果も）。段で止めた見本を押すと、その場の最後の見た目になる
test('motion samples', async ({ app, browser }) => {
  const net = await guard(browser);
  await browser.emulateMedia(lively);
  const show = async (query) => {
    await app.open(`${PAGE}?${query}`);
    await waitReady(browser);
    return browser.evaluate(() => { const app_ = document.getElementById('app'); return [app_.getAttribute('data-beat'), app_.getAttribute('data-live')]; });
  };
  for (const [last, held, beat] of [['screen=result', 'screen=result&preset=regret', 'regret'], ['screen=contract&preset=legend', 'screen=contract&preset=cheer', 'cheer']]) {
    expect.soft(await show(last)).toEqual([null, null]);
    const want = await html(browser);
    expect.soft(await show(held)).toEqual([beat, null]);
    expect.soft(await html(browser)).not.toBe(want);
    await press(browser, 'primary');
    expect.soft(await html(browser)).toBe(want);
  }
  expect.soft([...(await browser.evaluate(() => window.__dopaProblems)), ...net]).toEqual([]);
});

// 企画書10節・T-614 の1：練習の1回にかかる長さ。全部の段がそろっても、その年の1回目は 3.6秒、2回目からは 2.4秒まで。2回目からは素質の段がない。
// 機械の遅さで揺れないように、待った長さは、画面が頼んだ時間（setTimeout に渡した値）の合計で見る。実際の時間は記録に出すだけ
test('motion train length', async ({ app, browser }) => {
  const net = await open({ app, browser }, TRAIN);
  await browser.emulateMedia(lively);
  await browser.evaluate(() => {
    const original = window.setTimeout;
    window.setTimeout = (fn, ms, ...a) => {
      if (globalThis.Dopa.ui.app.cue && fn.name !== 'look') window.__waits.push(ms); // look は、このテストの待ち
      return original(fn, ms, ...a);
    };
  });
  for (const [index, road, limit] of [[1, 'reel dopa open awake', TRAIN_LIMIT + OPEN_LIMIT], [2, 'reel dopa awake', TRAIN_LIMIT]]) {
    await browser.evaluate(([i, r]) => { window.__kept = { from: window.__findYear((y) => y.roads[i - 1] === r).states[i - 1] }; }, [index, road]);
    await back(browser, 'from');
    await browser.evaluate(() => { window.__waits = []; });
    await press(browser, 'primary');
    await waitEnd(browser);
    const { waits, spent } = await browser.evaluate(() => ({ waits: window.__waits, spent: performance.now() - window.__taps[0].from }));
    const sum = Math.round(waits.reduce((a, b) => a + b, 0));
    console.log(`motion train length: ${index}回目 ${sum}ミリ秒（実際 ${Math.round(spent)}ミリ秒）`);
    expect.soft(await beats(browser)).toEqual(log(road.split(' ')));
    expect.soft(sum).toBeLessThanOrEqual(limit);
    expect.soft(sum).toBeGreaterThan(limit / 2); // 待ちを拾えている
    expect.soft(Math.ceil(spent)).toBeGreaterThanOrEqual(sum - 20);
  }
  await noProblems(browser, net);
});

// T-614 の1・2・3・5・6：まだ開いていない人の素質が、画面の文字にも属性にもない。途中で押すと3人の知らせが残り、続けて押しても次の練習は始まらない。
// 動きを減らす設定では段がなく、押してすぐ同じ知らせになる
test('motion train talent', async ({ app, browser }) => {
  const net = await open({ app, browser }, TRAIN);
  // 大当たりとはずれが両方いて、覚醒もある1回目。開くはずの素質は、画面を通さずエンジンから
  const opened = await browser.evaluate((moods) => {
    const { engine } = globalThis.Dopa;
    const opens = (state) => engine.apply(state, engine.actions(state)[0]).events.filter((e) => e.type === 'opened');
    const year = window.__findYear((y) => {
      if (y.roads[0] !== 'reel open awake') return false;
      const seen = opens(y.states[0]).map((e) => moods[e.pace.label]);
      return seen.includes('hit') && seen.includes('miss');
    });
    window.__kept = { from: year.states[0] };
    return opens(year.states[0]).map((e) => ({ name: e.name, read: e.read.label, pace: e.pace.label }));
  }, MOODS);
  expect(opened.length).toBe(3);

  // いまページの中にある素質：名前・説明・key のどれかが、文字か属性にあるもの。当たり外れの印（data-mood）と、札ごとの文字・印も
  const look = () => browser.evaluate(() => {
    const body = document.body.cloneNode(true);
    for (const n of body.querySelectorAll('script, style')) n.remove();
    const page = body.outerHTML;
    const cards = [...document.querySelectorAll('#app .stage[data-stage="open"] li')];
    return {
      talents: globalThis.Dopa.config.member.paces.filter((p) => page.includes(p.label) || page.includes(p.note) || new RegExp(`["\\s-]${p.key}["\\s-]`).test(page)).map((p) => p.label),
      moods: [...body.querySelectorAll('[data-mood]')].map((n) => n.getAttribute('data-mood')),
      cards: cards.map((n) => [...n.children].map((x) => x.textContent).join('｜')),
      attributes: cards.map((n) => [n, ...n.querySelectorAll('*')].flatMap((x) => [...x.attributes].map((a) => `${a.name}=${a.value}`)).filter((a) => !/^(class|data-(name|nowrap|stake|new|next))=/.test(a)).join()),
    };
  });
  const news = () => browser.evaluate(() => [...document.querySelectorAll('#app [data-news="opened"]')].map((n) => [n.querySelector('[data-mood]').getAttribute('data-mood'), ...[...n.children].map((x) => x.innerText)].join('｜')));
  const wantNews = opened.map((m) => `${MOODS[m.pace]}｜素質｜${m.name}｜${m.read} → ${m.pace}`);

  // 動きを減らす設定
  await browser.emulateMedia(calm);
  await back(browser, 'from');
  const start = await where(browser);
  expect.soft((await look()).talents).toEqual([]); // 回す前
  await press(browser, 'primary');
  expect.soft([await beats(browser), await news()]).toEqual([[], wantNews]);
  const want = await html(browser);
  const after = await where(browser);
  expect(after).toBe(start.replace(/0$/, '1'));

  // リールの段：回り始め・途中・5本とも止まったところ
  await browser.emulateMedia(lively);
  const stopAt = async (beat, step) => {
    await back(browser, 'from');
    await holdAt(browser, beat, step);
    await press(browser, 'primary');
    await waitStep(browser, beat, step);
  };
  for (const step of [0, 3, 6]) {
    await stopAt('reel', step);
    expect.soft(await look()).toEqual({ talents: [], moods: [], cards: [], attributes: [] });
  }

  for (const step of [0, 1, 2]) {
    await stopAt('open', step);
    const done = opened.slice(0, step + 1);
    const seen = await look();
    expect.soft(seen.cards).toEqual(opened.map((m, i) => [m.name, i <= step ? m.pace : '？', m.read].join('｜')));
    expect.soft([...seen.talents].sort()).toEqual([...new Set(done.map((m) => m.pace))].sort());
    expect.soft(seen.moods).toEqual([MOODS[opened[step].pace], ...done.map((m) => MOODS[m.pace])]); // 掛け声と、開いた札だけ
    expect.soft(seen.attributes.slice(0, step + 1).filter((a) => !a.includes('data-mood='))).toEqual([]); // 開いた札には印がある（見分けられている）
    expect.soft(seen.attributes.slice(step + 1)).toEqual(Array(2 - step).fill('')); // まだの札に、知らない印がない

    // 飛ばすと、3人とも知らせに残る。すぐ続けて3回押しても、次の練習は始まらない
    await setGuard(browser, SLOW);
    await passGuard(browser);
    await press(browser, 'primary');
    expect.soft([await beatNow(browser), await where(browser), await news()]).toEqual([null, after, wantNews]);
    for (let n = 0; n < 3; n++) await press(browser, 'primary');
    const t = await taps(browser);
    expect(t.length).toBe(5);
    expect(t[4].from - t[1].from).toBeLessThan(SLOW); // ここで落ちたら、機械が遅い
    expect.soft([await beatNow(browser), await where(browser)]).toEqual([null, after]);
    expect.soft(await html(browser)).toBe(want);
  }

  // 間が過ぎれば、1回押すと2回目が始まる。2回目に、素質の段も知らせもない
  await passGuard(browser);
  await browser.evaluate(() => { // holdAt が決めた長さを、短い値に置き換える
    const ms = globalThis.Dopa.ui.motion.ms.train;
    for (const k of Object.keys(ms)) Object.defineProperty(ms, k, { value: 100, configurable: true, enumerable: true, writable: true });
  });
  await forget(browser);
  const list = await expected(browser);
  expect.soft(list).not.toContain('open');
  await press(browser, 'primary');
  await waitEnd(browser);
  expect.soft([await where(browser), await beats(browser), await news()]).toEqual([after.replace(/1$/, '2'), log(list), []]);
  await noProblems(browser, net);
});

// T-614 の4・7：改心は、演出の段を足さず、最後の見た目の知らせにだけ、覚醒より先に出る。サボり癖が凡才に替わる
test('motion train reform', async ({ app, browser }) => {
  const net = await open({ app, browser }, TRAIN);
  const who = await browser.evaluate(() => {
    const { engine } = globalThis.Dopa;
    let found = null;
    const year = window.__findYear((y) => {
      const e = engine.apply(y.states[1], engine.actions(y.states[1])[0]).events.filter((x) => x.type === 'reformed');
      found = e.length === 1 ? e[0] : null;
      return found !== null;
    });
    window.__kept = { from: year.states[1] };
    return { id: found.memberId, name: found.name };
  });
  const pace = () => browser.evaluate((id) => globalThis.Dopa.ui.view().members.find((m) => m.id === id).pace.label, who.id);
  const lines = () => browser.evaluate((name) => [...document.querySelectorAll('#app .news-line')].map((n) => [...n.children].map((x) => x.innerText)).filter((x) => x[1] === name).map((x) => x.join('｜')), who.name);
  const reformed = `改心｜${who.name}｜凡才になった`;
  await browser.emulateMedia(calm);
  await back(browser, 'from');
  expect.soft(await pace()).toBe('サボり癖');
  await press(browser, 'primary');
  expect.soft([await pace(), (await lines())[0]]).toEqual(['凡才', reformed]);
  const want = await html(browser);

  await browser.emulateMedia(lively);
  await back(browser, 'from');
  const list = await expected(browser);
  expect(list).toContain('awake');
  await holdAt(browser, 'awake');
  await press(browser, 'primary');
  await waitBeat(browser, 'awake');
  expect.soft(await browser.evaluate(() => /改心|凡才/.test(document.getElementById('app').outerHTML))).toBe(false); // 途中では、まだ言わない
  await browser.evaluate(() => { document.querySelector('#app .strip').click(); }); // click() は、演出を終わらせる
  expect.soft(await beats(browser)).toEqual(log(list));
  expect.soft(await html(browser)).toBe(want);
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

// T-404：悔いの1区間・名将の祝いの途中で閉じて開き直しても、動きを減らす設定のときと同じ。演出はもう一度は出ない
test('motion reopen end', async ({ app, browser }) => {
  const net = await open({ app, browser }, PAGE);
  const road = (await readRoads(browser)).find((r) => r.ending === 'legend');
  expect(road).toBeDefined();
  const raw = () => browser.evaluate((key) => localStorage.getItem(key), KEY);
  // 保存を空にして始め、until まで進んで1回押したところで閉じて、開き直す
  const run = async (until, beat) => {
    await browser.evaluate(() => localStorage.clear());
    await app.open(PAGE);
    await waitReady(browser);
    await useSeed(browser, road.seed);
    await skipTo(browser, until);
    await passGuard(browser);
    if (beat) await holdAt(browser, beat);
    await press(browser, 'primary');
    if (beat) await waitBeat(browser, beat);
    const closed = { at: await where(browser), beat: await beatNow(browser), raw: await raw() };
    await app.open(PAGE);
    await waitReady(browser);
    const title = { at: await where(browser), beats: await beats(browser), html: await html(browser), raw: await raw() };
    const resume = await browser.evaluate(() => document.querySelectorAll('#app [data-key="resume"]').length);
    if (resume) await browser.locator('#app [data-key="resume"]').tap();
    return { closed, title, resume, next: { at: await where(browser), beats: await beats(browser), html: await html(browser), raw: await raw() } };
  };
  // 4年目の大会の結果：続きは4年目の春から。契約の判定：もう終わっていて、続きはない
  for (const [until, beat, closed, next] of [['race 4 8', 'regret', 'result 4', 'recruit 4'], ['result 4', 'cheer', 'contract 4', 'title']]) {
    await browser.emulateMedia(calm);
    const want = await run(until, null);
    await browser.emulateMedia(lively);
    const got = await run(until, beat);
    expect.soft(got).toEqual({ ...want, closed: { ...want.closed, beat } });
    expect.soft([got.closed.at, got.next.at, got.resume, got.title.beats, got.next.beats]).toEqual([closed, next, next === 'title' ? 0 : 1, [], []]);
    expect.soft(got.title.raw).toBe(got.closed.raw); // 途中で閉じても、保存は済んでいる
  }
  await noProblems(browser, net);
});

// T-404 の3（M4 の完了条件）：待てば1期＝1タップ。タイトルから、演出が終わるのを待ちながら1契約を最後まで進めると、主ボタンを押した数・着いた所・見た目が、
// 動きを減らす設定と同じ。長いので Chromium の390×844 だけで回し（docs/backlog.md 割り当て表の回15）、段の長さと連打よけは短くする（既定の連打よけで待つのは motion wait）
test('motion contract', async ({ app, browser }) => {
  await browser.goto('about:blank');
  if ((await browser.evaluate(() => `${/Chrome\//.test(navigator.userAgent) ? 'chromium' : 'webkit'}-${innerWidth}`)) !== 'chromium-390') return;
  const net = await open({ app, browser }, PAGE);
  // 7つの局面を全部通って、名将で終わる道
  const road = (await readRoads(browser, { count: 200 })).find((r) => r.ending === 'legend' && r.phases.includes('qualifier'));
  expect(road).toBeDefined();
  const play = async (media) => {
    await browser.emulateMedia(media);
    await app.open(`${PAGE}?seed=${road.seed}`); // シードを決めて開くと、保存は読み書きしない
    await waitReady(browser);
    await shorten(browser, 10);
    await setGuard(browser, 60);
    const out = { at: [], looks: [], beats: [], wrong: [] };
    do {
      await browser.evaluate(() => { for (const k of [0, 1, 2]) document.querySelector(`#app [data-key="candidate-${k}"][aria-pressed="false"]`)?.click(); });
      const list = await expected(browser);
      await browser.evaluate(() => { window.__beats = []; });
      await press(browser, 'primary');
      if (media === lively && list.length) await waitEnd(browser);
      const seen = await beats(browser);
      out.at.push(await where(browser));
      out.looks.push(await html(browser));
      out.beats.push(...seen);
      const want = media === lively && list.length ? log(list) : [];
      if (seen.join() !== want.join()) out.wrong.push(`${out.at.length}回目（${out.at.at(-1)}）：${seen.join('、')}（${want.join('、')} のはず）`);
      await passGuard(browser);
    } while (out.at.at(-1) !== 'title' && out.at.length < 200);
    expect((await taps(browser)).length).toBe(out.at.length);
    expect.soft(await browser.evaluate(() => window.__dopaProblems)).toEqual([]);
    return out;
  };
  const want = await play(calm);
  const got = await play(lively);
  console.log(`motion contract: シード${road.seed}、主ボタン ${want.at.length}回（動きを減らす設定）・${got.at.length}回（待ちながら）`);
  expect.soft(got.at.length).toBe(want.at.length);
  expect.soft(got.at).toEqual(want.at);
  expect.soft(got.looks.map((x, i) => (x === want.looks[i] ? '同じ' : got.at[i])).filter((x) => x !== '同じ')).toEqual([]);
  expect.soft([want.wrong, want.beats, got.wrong]).toEqual([[], [], []]);
  expect.soft(got.at.slice(-2)).toEqual(['contract 4', 'title']);
  // 本番・悔い・祝い・予選会・練習のリールと素質を、どれも通った（特大・ドパ級・覚醒は、道しだい）
  expect.soft(['reel', 'open', 'gap', 'rank', 'sash', 'wait', 'regret', 'cheer'].filter((b) => !got.beats.some((x) => x.startsWith(`${b} `)))).toEqual([]);
  expect.soft(net).toEqual([]);
});
