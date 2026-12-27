// 演出のテスト（motion.e2e.mjs・hand.e2e.mjs）の共通の道具（持ち主：e2e）。テストそのものは置かない
import { expect } from 'e2e';
import { NOTCHED, PAGE, appHtml, guard, waitReady } from './support.mjs';

const MS = 400; // 連打よけの約束の長さ（D-024。既定の値が変わったら、ここで気づけるように書いておく）
const LIMIT = 1800; // 本番の段の合計の上限（企画書10節）。アクシデントの段と天候の発表の段は、これに足してよいぶん
const SLIP_LIMIT = 700;
const SKY_LIMIT = 700;
const DEAL_LIMIT = 600; // 次の区間の札がめくれる段（T-649 の4）
const DOPA_LIMIT = 1200; // ドパ級があるときだけ、めくれる前の一拍と合わせて
const SHOWN = ['charge', 'deal']; // 押して飛ばしても、ここからは見せる段（札がめくれる所）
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
      const on = e.target.closest('button, input') ?? e.target.closest('.opt')?.querySelector('input') ?? null;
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
    // state で、いまの局面の1回（pick：選ぶ声の札の場所（hand1〜hand3。左から）か、夏の予算の2枚目の札（place2）。なければ、画面が渡すもの）を渡したら通るはずの段（docs/api.md 9節の表）を、エンジンが返すイベントから数える
    w.__expected = (state, pick = null) => {
      const { engine } = globalThis.Dopa;
      if (!state) return []; // 契約の外（タイトル）
      const v = engine.view(state);
      const first = w.__next(state);
      if (!first) return []; // 契約の判定のあとは、タイトルへ戻るだけ
      if (first.type === 'next') { // 次の局面へ進む押し：大会の結果に着くときと、名将の判定に着くときだけ、段がある
        const done = engine.apply(state, first);
        const after = engine.view(done.state);
        if (after.phase === 'result') return ['regret'];
        if (after.phase === 'review') return after.review.reputation.delta ? ['rise'] : []; // 契約更新：評判が動いた年だけ
        return done.events.some((e) => e.type === 'contractEnded' && e.cleared) ? ['cheer'] : [];
      }
      // 走る前の札が配られたら、deal（めくれる）。ドパ級があるときだけ、その前に charge。朝の2択（すすめのある朝）があれば、答えるまで、めくれない
      const dealt = (done) => { const { race } = engine.view(done.state); return race.done || race.advice ? [] : [...(race.choices.some((c) => c.rare === 'dopa') ? ['charge'] : []), 'deal']; };
      if (v.phase === 'entry') { // 区間エントリーから本番へ：1日目の天候の発表と、1区の札
        const done = engine.apply(state, first);
        return [...(done.events.some((e) => e.type === 'weatherSet') ? ['sky'] : []), ...dealt(done)];
      }
      if (first.type === 'swap') return dealt(engine.apply(state, first)); // 朝の2択に答えたところ
      if (!['race', 'train', 'qualifier'].includes(v.phase)) return [];
      const action = { race: pick ? { type: 'run', call: v.race?.choices[Number(pick.replace('hand', '')) - 1]?.call } : first, train: pick ? { ...first, place: v.train?.board.places.find((p) => p.order === 2)?.key } : first, qualifier: { type: 'qualify' } }[v.phase];
      const done = engine.apply(state, action);
      const { events } = done;
      const of = (type) => events.filter((e) => e.type === type);
      if (v.phase === 'race') {
        const [run] = of('sectionRun');
        const slip = of('accident').some((e) => e.section === run.run.section); // だれか（自分の大学か、ほかの校）に起きた
        return ['reel', ...(slip ? ['slip'] : []), 'gap', ...(run.rankBefore === run.rankAfter ? [] : ['rank']), ...(run.run.section === 8 ? [] : ['sash']), ...(of('weatherSet').length ? ['sky'] : []), ...dealt(done)];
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
          const action = w.__next(state);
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
    // 「何も選ばずに進む」道の、大会のある年を集める。look(年) が true を返したら、その年で止める。朝の2択（D-062）が出る大会は、押す数が変わるので飛ばす（2択は __findMorning）
    // 年：{ states: [区間エントリー, 1区の前, 2区の前, …, 8区の前], roads: [それぞれで主ボタンを押したら通る段], weather: { out, back }（天候の key）, accidents: その大会で起きたもの }
    w.__findRace = (look) => {
      const { engine } = globalThis.Dopa;
      for (let seed = 1; seed <= 3000; seed++) {
        let state = engine.create({ seed, mode: 'normal', school: engine.suggestSchool(seed) });
        let states = [];
        let swapped = false;
        for (let a; (a = w.__next(state));) {
          if (a.type === 'enter') { states = []; swapped = false; }
          if (a.type === 'swap') swapped = true;
          if (a.type === 'enter' || a.type === 'run') states.push(state);
          state = engine.apply(state, a).state;
          if (a.type !== 'run' || states.length !== 9 || swapped) continue;
          const { weather, accidents } = engine.view(state).race;
          const year = { states, roads: states.map((s) => w.__expected(s).join(' ')), weather: { out: weather.out.key, back: weather.back.key }, accidents };
          if (look(year)) return year;
        }
      }
      throw new Error('見たい場面のある大会が見つからない');
    };
    // 朝の2択が出る朝（leg：'out' は1区の前、'back' は5区の前）：{ before: その前の1回を押す前, ask: 2択が出ている所 }
    w.__findMorning = (leg) => {
      const { engine } = globalThis.Dopa;
      for (let seed = 1; seed <= 3000; seed++) {
        let state = engine.create({ seed, mode: 'normal', school: engine.suggestSchool(seed) });
        for (let a; (a = w.__next(state));) {
          const next = engine.apply(state, a).state;
          const v = engine.view(next);
          if (v.phase === 'race' && a.type !== 'swap' && v.race.advice && v.race.runs.length === (leg === 'out' ? 0 : 4)) return { before: state, ask: next };
          state = next;
        }
      }
      throw new Error('朝の2択が見つからない');
    };
    // 本番のテストが見る大会。どれも「何も選ばずに進む」道
    const of = (year, section, isMine) => year.accidents.filter((a) => a.section === section && a.isMine === isMine).length;
    const chasing = (year, n) => { const { engine } = globalThis.Dopa; return engine.view(engine.apply(year.states[n], w.__next(year.states[n])).state).race.rank > 3; };
    const RACES = {
      // 雪の4区で、自分の大学とほかの校が転倒し、順位も動く（ドパ級の一拍のほかの、7つの段が全部そろう。いちばん長い1回）。4区の襷はつながる
      snow: (y) => y.weather.out === 'snow' && of(y, 4, true) === 1 && of(y, 4, false) > 0 && y.roads[4] === 'reel slip gap rank sash sky deal',
      // 1日目は雪でなく、2日目が雪。5区で転倒があり、自分の大学は転ばず、走ったあと4位より下
      back: (y) => y.weather.out !== 'snow' && y.weather.back === 'snow' && of(y, 5, true) === 0 && of(y, 5, false) > 0 && chasing(y, 5),
      // 2日とも晴れ。4区で順位が動く。自分の大学は、3区・4区・8区を走ったあと4位より下（先頭との差を変えずに順位を動かすテストが、空振りしないように）
      clear: (y) => y.weather.out === 'sunny' && y.weather.back === 'sunny' && y.roads[4] === 'reel gap rank sash sky deal' && [3, 4, 8].every((n) => chasing(y, n)),
    };
    w.__raceOf = (name) => w.__findRace(RACES[name]);
    // 見たい結果・終わり方の、手前の state。見本と同じ決め方で、シード1から順に進んで探す。
    // 並べ方は適性のいちばん合うもの（fit）。部員どうしを入れ替える悔いは、それでは出ないので、「何も選ばない」並び（auto）で探す
    w.__findSpot = (name) => {
      const { engine, sim } = globalThis.Dopa;
      const ai = { recruit: 'total', place: 'random', menu: 'advised', lineup: name === 'regret' ? 'auto' : 'fit', call: 'advised' }; // 声は、主ボタンだけで進むときと同じ
      const toResult = (v, next) => v.phase === 'race' && next.phase === 'result'; // 8区を走り終えた所
      let views = [];
      const want = {
        regret: (v, next) => toResult(v, next) && !next.result.isLastYear && next.result.regret?.kind === 'swap',
        perfect: (v, next) => toResult(v, next) && !next.result.isLastYear && next.result.regret === null,
        legend: (v, next) => toResult(v, next) && next.result.isLastYear,
        retired: (v, next) => toResult(v, next) && next.result.isLastYear,
        dismissed: (v, next, i) => v.phase === 'qualifier' && views[i + 2]?.review?.verdict === 'dismissed' && views[i + 2].review.reputation.delta !== 0, // 2年続けての落選が決まる予選会の前。評判も動く年
      }[name];
      for (let seed = 1; seed <= 3000; seed++) {
        const states = [engine.create({ seed, mode: 'normal', school: engine.suggestSchool(seed) })];
        for (let a; (a = sim.choose(states.at(-1), ai));) states.push(engine.apply(states.at(-1), a).state);
        views = states.map((s) => engine.view(s));
        const { ending } = views.at(-1).contract;
        if (['legend', 'retired', 'dismissed'].includes(name) && ending !== name) continue;
        const at = views.findIndex((v, i) => i + 1 < views.length && want(v, views[i + 1], i));
        if (at >= 0) return states[at];
      }
      throw new Error(`${name} の手前が見つからない`);
    };
  });
  await app.open(path);
  await waitReady(browser);
  // 既定の長さ（E2）
  const { guardMs, race, train, qualifier, result, review, contract } = await browser.evaluate(() => ({ guardMs: globalThis.Dopa.ui.tapGuard.ms, ...globalThis.Dopa.ui.motion.ms }));
  expect(guardMs).toBe(MS);
  expect(Object.keys(race)).toEqual(['reel', 'slip', 'gap', 'rank', 'sash', 'sky', 'charge', 'deal']);
  expect(race.reel + race.gap + race.rank + race.sash).toBeLessThanOrEqual(LIMIT);
  expect(race.slip).toBeLessThanOrEqual(SLIP_LIMIT);
  expect(race.sky).toBeLessThanOrEqual(SKY_LIMIT);
  expect(race.deal).toBeLessThanOrEqual(DEAL_LIMIT);
  expect(race.charge + race.deal).toBeLessThanOrEqual(DOPA_LIMIT);
  expect(Object.keys(train)).toEqual(['reel', 'huge', 'dopa', 'open', 'awake']);
  expect(train.reel).toBeLessThanOrEqual(1000);
  expect(train.reel + train.huge).toBeLessThanOrEqual(1500);
  expect(train.reel + train.dopa + train.awake).toBeLessThanOrEqual(TRAIN_LIMIT);
  expect(train.open).toBeLessThanOrEqual(OPEN_LIMIT);
  expect(Object.keys(qualifier)).toEqual(['wait']);
  expect(qualifier.wait).toBeLessThanOrEqual(800);
  expect(Object.keys(result)).toEqual(['regret']);
  expect(result.regret).toBeLessThanOrEqual(800);
  expect(Object.keys(review)).toEqual(['rise']);
  expect(review.rise).toBeLessThanOrEqual(600);
  expect(Object.keys(contract)).toEqual(['cheer']);
  expect(contract.cheer).toBeLessThanOrEqual(1200);
  expect([race, train, qualifier, result, review, contract].flatMap(Object.values).every((x) => x > 0)).toBe(true);
  return net;
}

const where = (browser) => browser.evaluate(() => window.__where());
// #app の中身。選んである方針の札（印ではなく、部品の状態）も添える
const html = async (browser) => [await appHtml(browser), ...(await browser.evaluate(() => [...document.querySelectorAll('#app input:checked')].map((n) => n.getAttribute('data-key'))))].join('\n選んだ札 ');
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
  await browser.evaluate((n) => { const { ui } = globalThis.Dopa; ui.app.state = window.__kept[n]; window.__carry ??= { profile: ui.app.profile, run: ui.app.run }; Object.assign(ui.app, window.__carry); ui.app.answered = null; ui.tapGuard.ms = 0; ui.showState(); }, name);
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
// （練習は、個人メニューの所で押したときだけ回る。予算を決める押しと、結果から次へ行く押しには、段がない）
const expected = (browser, pick = null) => browser.evaluate((p) => {
  const { ui } = globalThis.Dopa;
  if (ui.app.state && ui.view().phase === 'train' && !ui.view().train.done && !ui.app.cue && !document.querySelector('#app [data-key^="member-"]')) return [];
  return window.__expected(ui.app.state, p);
}, pick);
// 練習を回せる所（個人メニュー）まで進む。結果が出ていれば次へ、夏は予算を決めて。pick：先に選ぶ予算の札
async function ready(browser, pick = null) {
  const at = () => browser.evaluate(() => { const { ui } = globalThis.Dopa; const v = ui.app.state && ui.view(); return !v || v.phase !== 'train' || v.train.done ? null : document.querySelector('#app .reels') ? 'result' : document.querySelector('#app [data-key^="place-"]') ? 'budget' : null; });
  const go = () => browser.evaluate(() => document.querySelector('#app [data-primary]').click());
  if ((await at()) === 'result') await go();
  if ((await at()) === 'budget') {
    if (pick === 'place2') await press(browser, pick);
    await go();
  }
}
const log = (list) => [...list.map((b) => `${b} true true`), 'なし'];

// 押す場所と、当たるはずのボタン。どれも本物の押し
const PLACES = {
  primary: { css: PRIMARY, on: 'go' },
  hand1: { css: '#app .calling .opt:nth-child(1)', on: /^call-/ }, // 本番の声の札（左から）。めくれる前の札は、ボタンではない
  hand2: { css: '#app .calling .opt:nth-child(2)', on: /^call-/ },
  hand3: { css: '#app .calling .opt:nth-child(3)', on: /^call-/ },
  back3: { css: '#app .calling .opt.turned:nth-child(3)', on: null }, // まだめくれていない札
  // 結果を見る時は、選ぶ物がない（D-076）。押す前にあった場所（次の選ぶ時にも、同じ場所に出る）を押す
  at1: { spot: '#app .calling .opt:nth-child(1)', on: null },
  at2: { spot: '#app .calling .opt:nth-child(2)', on: null },
  at3: { spot: '#app .calling .opt:nth-child(3)', on: null },
  atDeal: { spot: '#app [data-key="deal"]', on: null },
  atLog: { spot: '#app [data-key="log-open"]', on: null },
  atMember: { spot: '#app [data-key^="member-"]', on: null }, // 練習の、部員のカード
  deal: { css: '#app [data-key="deal"]', on: 'deal' }, // 引き直す
  place2: { css: '#app .opt:nth-child(2) input', on: /^place-/ }, // 夏の予算の、2枚目の札（1つを選ぶボタンが、札いっぱいに広がっている）
  show: { css: '#app .show', on: null }, // 練習の見せ場（札と一覧の上に重なっている）
  table: { css: '#app .growth-top', on: null }, // 結果の表の見出し
  other: { css: '#app .strip', on: null }, // ボタンではない所
  head: { css: '#app .hud', on: null },
  top: { css: '#app .renewal', on: null }, // 契約更新の、続投か解任か
  title: { css: '#app .board-title', on: null },
  regret: { css: '#app .regret', on: null }, // 悔いの1区間の札
  stage: { css: '#app .cheer', on: null }, // 名将の祝い
  key: { css: PRIMARY, on: 'go', key: 'Enter' },
  morningKeep: { css: '#app [data-key="morning-keep"]', on: 'morning-keep' }, // 朝の2択の「そのまま」
  morningSwap: { css: '#app [data-key="morning-swap"]', on: 'morning-swap' },
  sky: { css: '#app .sky', on: null }, // 天候の発表
  window: { css: '#app .road', on: null }, // 中継の窓
  runner: { css: '#app .next-up', on: null }, // 走っている人・次に走る人の行
  report: { css: '#app .report', on: null }, // 窓の下の帯（アクシデントの秒と数が出る）
  teams: { css: '#app .teams', on: null }, // 結果を見る時の順位表（押せない）
  log: { css: '#app [data-key="log-open"]', on: 'log-open' }, // 「順位表を見る」（選ぶ時と、走り終えたあと）
};
// 場所を覚える（spot の付いた場所を、あとで物がなくなってから押すため）
const remember = (browser) => browser.evaluate((list) => {
  window.__spots ??= {};
  for (const [name, css] of list) { const r = document.querySelector(css)?.getBoundingClientRect(); if (r) window.__spots[name] = [r.left + r.width / 2, r.top + r.height / 2]; }
}, Object.entries(PLACES).filter(([, p]) => p.spot).map(([name, p]) => [name, p.spot]));
async function press(browser, name) {
  const { css, key, spot } = PLACES[name];
  if (spot) {
    const at = await browser.evaluate((n) => window.__spots[n], name);
    await browser.mouse.move(...at);
    await browser.mouse.down();
    await browser.mouse.up();
    return;
  }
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

// 1回（区間・練習・予選会）を、段 beat（の step 番目の区切り）の途中で place を押して見る（E4・E5）。
// 本番で、札がめくれる段（SHOWN）がまだ先にあれば、1回目の押しではそこへ飛び、もう1回で全部めくれて終わる（T-649）。飛んだすぐあとの押しも、よける。
// call：先に選ぶ声か、夏の予算の札。want：動きを減らす設定で同じ1回を押したあとの #app
async function interrupt(browser, { from, beat, step, place, call, want }) {
  await back(browser, from);
  await holdAt(browser, beat, step);
  await ready(browser, call);
  if (call && call !== 'place2') await press(browser, call);
  await remember(browser);
  const before = await where(browser);
  const list = await expected(browser, call);
  expect(list).toContain(beat);
  await forget(browser);
  await press(browser, 'primary');
  await waitStep(browser, beat, step);
  // 押してからここまでにかかった時間（描き直しの遅さ。段と機械で違う）を足して、「始まってすぐ」の押しが、必ず間の中に入るようにする
  const slow = SLOW * 2 + Math.ceil(await browser.evaluate(() => performance.now() - window.__taps[0].from));
  await setGuard(browser, slow);
  const after = await where(browser);
  expect.soft(after).not.toBe(before); // 操作はもう渡っている
  const during = await html(browser);
  expect.soft(during).not.toBe(want);

  // 始まってすぐ：何も起きない。間が過ぎても、止めた押しがあとから効くことはない
  await press(browser, place);
  expect.soft(await html(browser)).toBe(during);
  await passGuard(browser);
  expect.soft(await html(browser)).toBe(during);

  // そのあと：最後の見た目になるだけ（進まない・選ばれない）。札がめくれる段が先にあれば、そこから見せる
  await press(browser, place);
  const shown = SHOWN.includes(beat) ? [] : list.slice(list.indexOf(beat) + 1).filter((b) => SHOWN.includes(b)).slice(0, 1); // 飛び先は1つだけ。ドパ級の一拍があっても、押すのは多くて2回（H-030）
  for (const target of shown) {
    expect.soft([await beatNow(browser), await where(browser)]).toEqual([target, after]);
    const now = await html(browser);
    expect.soft(now).not.toBe(want);
    expect.soft(await browser.evaluate(() => document.querySelectorAll('#app .opt.turned').length)).toBe(3); // 1枚目から
    await press(browser, 'primary');
    await passGuard(browser);
    expect.soft(await html(browser)).toBe(now);
    await press(browser, 'head');
  }
  expect.soft([await beatNow(browser), await where(browser)]).toEqual([null, after]);
  expect.soft(await html(browser)).toBe(want);

  // 最後の見た目になってすぐ：主ボタンは効かない
  await press(browser, 'primary');
  expect.soft(await where(browser)).toBe(after);
  expect.soft(await html(browser)).toBe(want);
  await passGuard(browser);
  expect.soft([await where(browser), await html(browser)]).toEqual([after, want]);
  expect.soft(await beats(browser)).toEqual(log([...list.slice(0, list.indexOf(beat) + 1), ...shown]));

  // 過ぎれば、1タップで進む
  await press(browser, 'primary');
  expect.soft([await where(browser), await html(browser)]).not.toEqual([after, want]); // 練習の結果からは、同じ回数のまま、次の選びへ

  // 押しは5つ（札がめくれる所を通れば、1段ごとに2つずつ増える）。狙った所に当たっていて、「すぐ」の2つは間の中（ここで落ちたら、機械が遅い）
  const t = await taps(browser);
  const { on } = PLACES[place];
  expect(t.map((x) => (on instanceof RegExp && on.test(x.on) ? on : x.on))).toEqual(['go', on, on, ...shown.flatMap(() => ['go', null]), 'go', 'go']);
  expect(t[1].from - t[0].from).toBeLessThan(slow);
  for (let i = 3; i < t.length - 1; i += 2) expect(t[i].from - t[i - 1].from).toBeLessThan(slow);
}

// 取っておいた所 'from' から1回押す演出を、tries（段と、押す場所。0番目でない区切りを見るなら、その番号）の数だけ飛ばす。→ 押したあとにいる所
async function skipAll(browser, { call, tries }) {
  // 動きを減らす設定の見た目を、先に取っておく（演出が何かを残しても、比べる側に混ざらない）
  await browser.emulateMedia(calm);
  await back(browser, 'from');
  await ready(browser, call);
  if (call && call !== 'place2') await press(browser, call);
  await forget(browser);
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

// 画面に出ているものと、出ていなくても読めるもの（属性・style・aria）の全部。自己テストの結果などの script・style の要素と、描き直すたびに変わる時計（#app の --clock）は除く。
// without：そこだけを除くとき（CSS の選び方）
const page = (browser, without = null) => browser.evaluate((css) => {
  const root = document.documentElement.cloneNode(true);
  for (const n of root.querySelectorAll('script, style')) n.remove();
  root.querySelector('#app').style.removeProperty('--clock');
  if (css) for (const n of root.querySelectorAll(css)) n.replaceChildren();
  return root.outerHTML;
}, without);
// 取っておいた所 name から主ボタンを押し、段 beat（の step 番目の区切り）で止める
async function stopAt(browser, name, beat, step = 0) {
  await back(browser, name);
  await holdAt(browser, beat, step);
  await ready(browser);
  await press(browser, 'primary');
  await waitStep(browser, beat, step);
}

// 場所が動かないことを見る端末
const STILL = { notched: NOTCHED, low: { width: 360, height: 560 } };

export { COUNT, DEAL_LIMIT, DOPA_LIMIT, KEY, LIMIT, LONG, MOODS, MS, OPENS, OPEN_LIMIT, PLACES, PRIMARY, RACE, REELS, SHOWN, SKY_LIMIT, SLIP_LIMIT, SLOW, STILL, STOPS, TRAIN, TRAIN_LIMIT, back, beatNow, beats, bothWays, calm, expected, forget, holdAt, html, interrupt, keep, keepSpot, lively, log, noProblems, open, page, passGuard, press, ready, remember, setGuard, shorten, skipAll, skipTo, stopAt, taps, waitBeat, waitEnd, waitStep, where };
