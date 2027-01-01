// 【動き】の完了条件のテスト：本番・練習・予選会・大会の結果・契約の判定の演出（docs/backlog.md の M4 の E1〜E6、T-401 の8、T-404 の1〜3、T-614 の1〜6、T-626 の1・2・4・5・7・9、T-627 の6、T-640 の3〜7、T-641 の5、T-649 の4・5・11・12、T-647 の1〜3、T-639 の9の2・14〜16、docs/api.md 9節「演出」と11.1・11.2節。持ち主：e2e）
// - 環境は動きを減らす設定（e2e.config.mjs）。ふつうの設定で見る所だけ、browser.emulateMedia で切り替える（画面は、押すたびに設定を読み直す）
// - 確かめたい押しは本物（マウス・tap・Enter。isTrusted）。そこまでの道は、ページの中の click() で飛ばす（演出は出ない）
// - 同じ区間を何度も見るときは、押す前の state を取っておいて出し直す（エンジンは state を書き換えない）
// - 機械の遅さで揺れないように：途中を見るテストでは、見たい段を長く（LONG）、その前の段を短くして、終わりを待たせない。
//   連打よけの長さも延ばす（SLOW）。既定の値（0.4秒）は open で確かめ、既定のままの間で進めるのは「待てば」（motion wait）のテスト
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { COUNT, DEAL_LIMIT, KEY, LIMIT, MOODS, MS, OPEN_LIMIT, RACE, SHOWN, SKY_LIMIT, SLIP_LIMIT, SLOW, STILL, TRAIN, TRAIN_LIMIT, back, beatNow, beats, bothWays, calm, expected, forget, holdAt, html, keep, keepSpot, lively, log, noProblems, open, page, passGuard, press, ready, remember, setGuard, shorten, skipAll, skipTo, stopAt, taps, waitBeat, waitEnd, waitStep, where } from './motion-kit.mjs';
import { NOTCHED, PAGE, findRoad, guard, installLine, loadTargets, readInsets, readLine, readSash, setDevice, setHandoff, useSeed, waitReady, wantLine } from './support.mjs';

// 待てば、動きを減らす設定と同じ8タップで8区間を走り終え、もう1タップで大会の結果に着く。どの区間のあとも、最後の見た目は同じ
test('motion wait eight', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await browser.evaluate(() => { window.__kept = { start: window.__raceOf('clear').states[1] }; }); // 1区の前。朝の2択のない大会（あれば、そのぶん1タップ増える。2択は motion morning）
  await back(browser, 'start');
  const year = (await where(browser)).split(' ')[1];
  const { at, roads } = await bothWays(browser, 'start', COUNT + 1);
  expect.soft(at).toEqual([...Array.from({ length: COUNT }, (_, n) => `race ${year} ${n + 1}`), `result ${year}`]);
  expect(new Set(roads.slice(0, COUNT)).size).toBeGreaterThan(2); // 順位が動いた区間、動かない区間、8区を全部見ている
  expect.soft(roads[COUNT]).toBe('regret');
  await noProblems(browser, net);
});

// T-626 の7・9：区間エントリーから8区まで、待てば9タップ。天候の発表は、本番に入ったときと4区のあと（1日に1回ずつ）、アクシデントの段は、雪の4区・5区で起きたときだけ。
// 動きを減らす設定では段を1つも通らず、押してすぐ、待ったときと同じ見た目になる
const DAYS = [
  { name: 'snow', slips: (road) => road.at(4).includes('slip') }, // 5区は、2日目の天候しだい
  { name: 'back', slips: (road) => !road.at(4).includes('slip') && road.at(5).includes('slip') },
  { name: 'clear', slips: (road) => !road.join(' ').includes('slip') },
];
for (const { name, slips } of DAYS) {
  test(`motion wait day ${name}`, async ({ app, browser }) => {
    const net = await open({ app, browser });
    await browser.evaluate((n) => { window.__kept = { start: window.__raceOf(n).states[0] }; }, name);
    const { at, roads } = await bothWays(browser, 'start', COUNT + 1);
    const year = at[0].split(' ')[1];
    expect.soft(at).toEqual(Array.from({ length: COUNT + 1 }, (_, n) => `race ${year} ${n}`));
    const road = roads.map((r) => r.split(' '));
    expect.soft(road[0].filter((b) => b !== 'charge')).toEqual(['sky', 'deal']);
    expect.soft(road.map((r, n) => (r.at(-1) === 'deal' ? n : -1)).filter((n) => n >= 0)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]); // 札は、どの区間の前にもめくれる
    expect.soft(road.map((r, n) => (r.includes('sky') ? n : -1)).filter((n) => n >= 0)).toEqual([0, 4]);
    expect.soft(road.filter((_, n) => n !== 4 && n !== 5).join(' ')).not.toContain('slip');
    expect.soft(slips(road)).toBe(true);
    await noProblems(browser, net);
  });
}

// T-404 の1・2：大会の結果は、悔いがあってもなくても同じ段を通る。契約更新は、評判の動く段を1つ。監督のまとめは、名将のときだけ祝いを通る。待てば、押す数は動きを減らす設定と同じ
const ENDS = [
  { name: 'regret', at: ['result', 'review', 'recruit'], road: ['regret', 'rise', ''] },
  { name: 'perfect', at: ['result', 'review', 'recruit'], road: ['regret', 'rise', ''] },
  { name: 'legend', at: ['result', 'contract', 'title'], road: ['regret', 'cheer', ''] },
  { name: 'retired', at: ['result', 'contract', 'title'], road: ['regret', '', ''] },
  { name: 'dismissed', at: ['qualifier', 'review', 'contract', 'title'], road: ['wait', 'rise', '', ''] },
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

// 練習3回と予選会も同じ：待てば9タップで、次の局面に着く。ドパ級のある突破の年と、特大・覚醒のある落選の年で見る
for (const passed of [true, false]) {
  test(`motion wait year ${passed ? 'passed' : 'failed'}`, async ({ app, browser }) => {
    const net = await open({ app, browser }, TRAIN);
    await browser.evaluate((want) => {
      const year = window.__findYear((y) => y.passed === want
        && (want ? y.roads[0].startsWith('reel dopa open') && y.roads[1] === 'reel' : y.roads[2] === 'reel huge awake' && y.roads.includes('reel awake')));
      window.__kept = { start: year.states[0] };
    }, passed);
    const { at, roads } = await bothWays(browser, 'start', 9);
    const year = at[0].split(' ')[1];
    expect.soft(at.slice(0, 8)).toEqual([...[1, 1, 1, 2, 2, 3].map((n) => `train ${year} ${n}`), `qualifier ${year} 0`, `qualifier ${year} 1`]); // 回す・次へ・予算・回す・次へ・回す・次へ・予選会
    expect.soft(at[8]).toMatch(passed ? /^entry / : /^review /);
    expect.soft([1, 2, 4, 6, 7].map((n) => roads[n])).toEqual(['', '', '', '', 'wait']);
    expect.soft(passed ? [''] : ['', 'rise']).toContain(roads[8]); // 評判が 0 のまま落ちた年は、動かない
    await noProblems(browser, net);
  });
}

// E4・E5・E6：1区・4区・8区を、いろいろな段で、いろいろな場所を押して飛ばす。4区は、声を選んで走る。札がめくれる途中（まだ裏の札・もうめくれた札・引き直す）を押しても、選ばれず、引き直さない。
// T-637 の21：結果を見る時の順位表（teams）や、次に札・「引き直す」・「順位表を見る」が出る場所（at…）を押しても、最後の見た目になるだけ
const SKIPS = [
  { no: 1, call: null, tries: [['reel', 'primary'], ['gap', 'window'], ['rank', 'runner'], ['rank', 'teams'], ['deal', 'primary'], ['deal', 'back3', 2]] },
  { no: 4, call: 'hand2', tries: [['reel', 'at1'], ['reel', 'teams', 1], ['reel', 'atDeal', 2], ['gap', 'other'], ['sash', 'primary'], ['sash', 'at2'], ['reel', 'key'], ['deal', 'hand1', 3], ['deal', 'deal', 4]] },
  { no: 8, call: null, tries: [['reel', 'head'], ['gap', 'primary'], ['gap', 'at2'], ['gap', 'atLog']] },
];
for (const { no, call, tries } of SKIPS) {
  test(`motion skip ${no}`, async ({ app, browser }) => {
    const net = await open({ app, browser });
    await browser.evaluate(([n, pick, need]) => { // 見たい段を全部通る大会
      const year = window.__findRace((y) => { const road = window.__expected(y.states[n], pick); return need.every((b) => road.includes(b)); });
      window.__kept = { from: year.states[n] };
    }, [no, call, tries.map(([beat]) => beat)]);
    await back(browser, 'from');
    const year = (await where(browser)).split(' ')[1];
    expect.soft(await skipAll(browser, { call, tries })).toBe(`race ${year} ${no}`);
    await noProblems(browser, net);
  });
}

// T-626 の9：アクシデントの段・天候の発表の段の途中でも、押すと最後の見た目になるだけ。区間エントリーから入ったときの発表も同じ
const WEATHER_SKIPS = [
  { name: 'snow', from: 4, at: /^race \d 4$/, tries: [['reel', 'primary'], ['reel', 'other', 2], ['slip', 'primary'], ['slip', 'report'], ['slip', 'teams'], ['slip', 'at2'], ['gap', 'other'], ['sash', 'head'], ['sky', 'primary'], ['sky', 'sky'], ['sky', 'key']] },
  { name: 'enter', from: 0, at: /^race \d 0$/, tries: [['sky', 'primary'], ['sky', 'sky'], ['sky', 'key'], ['deal', 'primary', 1]] },
];
for (const { name, from, at, tries } of WEATHER_SKIPS) {
  test(`motion skip ${name}`, async ({ app, browser }) => {
    const net = await open({ app, browser });
    await browser.evaluate((n) => { window.__kept = { from: window.__raceOf('snow').states[n] }; }, from);
    expect.soft(await skipAll(browser, { call: null, tries })).toMatch(at);
    await noProblems(browser, net);
  });
}

// 練習の1回目（ドパ級と素質と覚醒）、夏（予算の札を替えて回す。特大と覚醒）、3回目（特大と覚醒。終わると練習の表がなくなる）、予選会の突破と落選
const TRAINS = [
  { index: 1, pick: null, road: 'reel dopa open awake', tries: [['reel', 'primary'], ['reel', 'atMember'], ['reel', 'atMember', 3], ['dopa', 'table'], ['open', 'primary'], ['open', 'show', 1], ['open', 'key', 2], ['awake', 'head']] },
  { index: 2, pick: 'place2', road: 'reel huge awake', tries: [['reel', 'atMember'], ['huge', 'show'], ['awake', 'primary']] },
  { index: 3, pick: null, road: 'reel huge awake', tries: [['reel', 'key'], ['reel', 'atMember', 6], ['huge', 'show'], ['awake', 'primary']] },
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
    expect(await where(browser)).toMatch(/^review /);
    await noProblems(browser, net);
  });
}

// 契約更新：評判の棒が動くあいだに押しても、最後の見た目になるだけで、次の春へは進まない
test('motion skip rise', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await browser.evaluate(() => {
    const { engine } = globalThis.Dopa;
    const last = window.__findSpot('perfect');
    window.__kept = { from: engine.apply(last, window.__next(last)).state }; // 大会の結果から、契約更新へ
  });
  expect.soft(await skipAll(browser, { call: null, tries: [['rise', 'primary'], ['rise', 'top'], ['rise', 'key']] })).toMatch(/^review /);
  expect(await where(browser)).toMatch(/^recruit /);
  await noProblems(browser, net);
});

test('motion skip cheer', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await browser.evaluate(() => {
    const { engine } = globalThis.Dopa;
    const last = window.__findSpot('legend');
    window.__kept = { from: engine.apply(last, engine.actions(last)[0]).state }; // 大会の結果から、契約の判定へ
  });
  expect.soft(await skipAll(browser, { call: null, tries: [['cheer', 'primary'], ['cheer', 'stage'], ['cheer', 'key']] })).toBe('contract 10');
  expect(await where(browser)).toBe('title');
  await noProblems(browser, net);
});

// T-404 の1：画面の送りは動かさない。待っているあいだに下へ送っても、文と秒が出たとき・終わったとき・飛ばしたときに、その場所のまま
test('motion result scroll', async ({ app, browser }) => {
  const DOWN = 60; // 結果の画面は短いので（D-076。くわしい記録は板の中）、送れるのは100px ほど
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
    await browser.evaluate(() => scrollTo(0, 60));
    expect(await y()).toBe(DOWN);
  };
  // 待っているあいだに送ってから、残りの演出を自分で進ませる
  await back(browser, 'from');
  await browser.evaluate(() => { globalThis.Dopa.ui.motion.ms.result.regret = 3000; });
  await press(browser, 'primary');
  await waitStep(browser, 'regret', 0);
  await browser.evaluate(() => scrollTo(0, 60));
  expect((await browser.evaluate(() => window.__steps)).length).toBe(1); // 文と秒はまだ
  await waitStep(browser, 'regret', 1);
  expect.soft(await y()).toBe(DOWN);
  await waitEnd(browser);
  expect.soft(await y()).toBe(DOWN);
  // 飛ばす
  for (const step of [0, 1]) {
    await start(step);
    await press(browser, 'primary');
    expect.soft([await beatNow(browser), await y()]).toEqual([null, DOWN]);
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
const countWaits = (browser) => browser.evaluate(() => {
  const original = window.setTimeout;
  window.setTimeout = (fn, ms, ...a) => {
    if (globalThis.Dopa.ui.app.cue && fn.name !== 'look') window.__waits.push(ms); // look は、このテストの待ち
    return original(fn, ms, ...a);
  };
});
test('motion train length', async ({ app, browser }) => {
  const net = await open({ app, browser }, TRAIN);
  await browser.emulateMedia(lively);
  await countWaits(browser);
  for (const [index, road, limit] of [[1, 'reel dopa open awake', TRAIN_LIMIT + OPEN_LIMIT], [2, 'reel dopa awake', TRAIN_LIMIT]]) {
    await browser.evaluate(([i, r]) => { window.__kept = { from: window.__findYear((y) => y.roads[i - 1] === r).states[i - 1] }; }, [index, road]);
    await back(browser, 'from');
    await ready(browser);
    await forget(browser);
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

// 企画書10節・T-626 の9：本番の1回にかかる長さ。測り方は練習と同じ（頼んだ時間の合計を上限と比べ、実際の時間は記録に出すだけ）。
// ふつうの区間は 1.8秒、アクシデントと天候の発表で 0.7秒ずつ、次の札がめくれるのに 0.6秒（T-649 の4）足してよい。いちばん長いのは、雪の4区の 3.8秒
test('motion race length', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await browser.emulateMedia(lively);
  await countWaits(browser);
  const CASES = [
    { race: 'snow', from: 0, road: 'sky deal', limit: SKY_LIMIT + DEAL_LIMIT },
    { race: 'snow', from: 1, road: 'reel gap rank sash deal', limit: LIMIT + DEAL_LIMIT },
    { race: 'snow', from: 4, road: 'reel slip gap rank sash sky deal', limit: LIMIT + SLIP_LIMIT + SKY_LIMIT + DEAL_LIMIT },
    { race: 'clear', from: 4, road: 'reel gap rank sash sky deal', limit: LIMIT + SKY_LIMIT + DEAL_LIMIT },
  ];
  for (const { race, from, road, limit } of CASES) {
    await browser.evaluate(([r, n]) => { window.__kept = { from: window.__raceOf(r).states[n] }; }, [race, from]);
    await back(browser, 'from');
    await browser.evaluate(() => { window.__waits = []; });
    await press(browser, 'primary');
    await waitEnd(browser);
    const { waits, spent } = await browser.evaluate(() => ({ waits: window.__waits, spent: performance.now() - window.__taps[0].from }));
    const sum = Math.round(waits.reduce((a, b) => a + b, 0));
    console.log(`motion race length: ${road} ${sum}ミリ秒（実際 ${Math.round(spent)}ミリ秒、待ち ${waits.length}回）`);
    expect.soft(await beats(browser)).toEqual(log(road.split(' ')));
    expect.soft(sum).toBeLessThanOrEqual(limit);
    expect.soft(sum).toBeGreaterThan(limit / 2); // 待ちを拾えている
    expect.soft(Math.ceil(spent)).toBeGreaterThanOrEqual(sum - 20);
  }
  await noProblems(browser, net);
});

// T-626 の2：2日目の天候は、4区のあとの発表の段まで、文字にも属性にも aria にもない。1日目の天候も、本番に入るまでない。
// 天候だけを5通りに替えた state で同じ操作をして、ページの中身が1文字も変わらないことで見る（エンジンの中を触るのは、ここと次のテストだけ）
test('motion sky secret', async ({ app, browser }) => {
  const net = await open({ app, browser });
  const keys = await browser.evaluate(() => {
    const { states } = window.__raceOf('snow');
    const all = globalThis.Dopa.config.race.weathers.map((w) => w.key);
    window.__kept = {};
    for (const key of all) {
      const entry = structuredClone(states[0]);
      entry.sky.out.weather = key;
      entry.sky.back.weather = key;
      window.__kept[`entry ${key}`] = entry;
      for (const n of [1, 2, 3, 4]) {
        const race = structuredClone(states[n]);
        race.day.weather.back = key;
        window.__kept[`race${n} ${key}`] = race;
      }
    }
    return all;
  });
  expect(keys.length).toBe(5);
  const same = async (name, look) => {
    const seen = [];
    for (const key of keys) seen.push(await look(`${name} ${key}`));
    return new Set(seen).size;
  };
  const still = async (name) => { await back(browser, name); return page(browser); };
  const pressed = async (name) => { await back(browser, name); await press(browser, 'primary'); return page(browser); };

  // 動きを減らす設定：区間エントリー、1〜4区の前、1〜3区のあと
  await browser.emulateMedia(calm);
  for (const name of ['entry', 'race1', 'race2', 'race3', 'race4']) expect.soft([name, await same(name, still)]).toEqual([name, 1]);
  for (const name of ['race1', 'race2', 'race3']) expect.soft([name, await same(name, pressed)]).toEqual([name, 1]);
  expect.soft(await same('entry', pressed)).toBe(5); // 替えた天候は、発表のあとなら画面に出る（見分けられている）
  expect.soft(await same('race4', pressed)).toBe(5);

  // 4区の演出：発表の段より前は、どの段でも同じ
  await browser.emulateMedia(lively);
  for (const [beat, step] of [['reel', 0], ['reel', 2], ['slip', 0], ['gap', 0], ['rank', 0], ['sash', 0]]) {
    expect.soft([beat, step, await same('race4', async (name) => { await stopAt(browser, name, beat, step); return page(browser); })]).toEqual([beat, step, 1]);
  }
  // 発表の段：名前と一言
  for (const key of keys) {
    const want = await browser.evaluate((k) => { const w = globalThis.Dopa.config.race.weathers.find((x) => x.key === k); return ['2日目（復路）の天候', w.label, w.note]; }, key);
    await stopAt(browser, `race4 ${key}`, 'sky');
    expect.soft(await browser.evaluate(() => ['.sky-day', '.sky-name', '.sky-note'].map((s) => document.querySelector(`#app ${s}`).textContent))).toEqual(want);
  }
  await noProblems(browser, net);
});

// T-626 の5：雪の4区・5区で、リールが止まるまで、アクシデントが起きたかどうかが、文字にも属性にも aria にもない（タイムと区間順位も出ない）。
// 起きるかどうかだけを替えた state（全員に起きた・自分の大学だけ・ほかの校だけ・だれにも起きない）で、リールの段のあいだ、ページの中身が1文字も変わらないことで見る
test('motion slip secret', async ({ app, browser }) => {
  const net = await open({ app, browser });
  const sections = [{ race: 'snow', no: 4 }, { race: 'back', no: 5 }];
  await browser.evaluate((list) => {
    window.__kept = {};
    for (const { race, no } of list) {
      const from = window.__raceOf(race).states[no];
      const id = from.day.lineup[no - 1];
      for (const [name, mine, rivals] of [['both', true, true], ['mine', true, false], ['others', false, true], ['none', false, false]]) {
        const state = structuredClone(from);
        state.day.slips[id] = mine ? [0, 0.5] : [1 - 1e-9, 0.5];
        if (!rivals) {
          for (const r of state.day.rivals) {
            for (const a of r.accidents.filter((x) => x.section === no)) r.times[no - 1] -= a.sec;
            r.accidents = r.accidents.filter((x) => x.section !== no);
          }
        }
        window.__kept[`${no} ${name}`] = state;
      }
    }
  }, sections);
  // 走ったあとの、エンジンの見せる値：[自分の大学に起きたか, ほかの校に起きたか]
  const happened = (no) => browser.evaluate((n) => { const list = globalThis.Dopa.ui.view().race.accidents.filter((a) => a.section === n); return [list.some((a) => a.isMine), list.some((a) => !a.isMine)]; }, no);
  const VARIANTS = { both: [true, true], mine: [true, false], others: [false, true], none: [false, false] };

  await browser.emulateMedia(lively);
  for (const { no } of sections) {
    for (const step of [0, 1, 2]) {
      const seen = [];
      for (const [name, want] of Object.entries(VARIANTS)) {
        await stopAt(browser, `${no} ${name}`, 'reel', step);
        expect(await happened(no)).toEqual(want);
        seen.push(await page(browser));
        const text = await browser.evaluate(() => document.querySelector('#app .report').innerText);
        expect.soft(text).toContain('走っている');
        expect.soft(text).not.toMatch(/\d+分|\d+秒|区間\d+位|区間賞|区間新/);
      }
      expect.soft([no, step, new Set(seen).size]).toEqual([no, step, 1]);
    }
    // そのあと：だれかに起きたときだけ slip の段があり、起きた校だけが出る
    for (const [name, [mine, others]] of Object.entries(VARIANTS)) {
      await stopAt(browser, `${no} ${name}`, mine || others ? 'slip' : 'gap');
      expect.soft((await beats(browser)).map((b) => b.split(' ')[0])).toEqual(mine || others ? ['reel', 'slip'] : ['reel', 'gap']);
      const told = await browser.evaluate(() => {
        const { accidents, runs } = globalThis.Dopa.ui.view().race;
        const last = accidents.filter((a) => a.section === runs.at(-1).section);
        const text = (n) => (n ? n.textContent : null);
        const all = (s) => [...document.querySelectorAll(`#app ${s}`)];
        const span = (sec) => (sec % 60 ? `${Math.floor(sec / 60)}分${sec % 60}秒` : `${sec / 60}分`);
        const kinds = (l) => l.map((a) => a.label).filter((x, i, xs) => xs.indexOf(x) === i).map((x) => `${x}${l.filter((a) => a.label === x).length}`).join('・');
        const down = last.map((a) => [a.name, a.key]);
        const inWindow = all('.racer').filter((n) => !n.matches('.leaving')).map((n) => n.getAttribute('data-runner'));
        const rivals = last.filter((a) => !a.isMine);
        return {
          // 下の帯（自分の大学の秒と、ほかの校の数）・順位表の行の印と秒（16校ぶん）・窓の姿と札
          got: {
            mine: text(document.querySelector('#app .report-slip')),
            others: text(document.querySelector('#app .report-others')),
            rows: all('.row[data-slip]').map((n) => [text(n.querySelector('.row-name')), n.getAttribute('data-slip'), text(n.querySelector('.row-slip'))]).sort(),
            racers: all('.racer .fig:is([data-pose="fall"], [data-pose="stuck"])').map((n) => [n.closest('.racer').getAttribute('data-runner'), n.getAttribute('data-pose')]).sort(),
            pins: all('.pin[data-down]').length,
          },
          want: {
            mine: last.filter((a) => a.isMine).map((a) => `${a.label} +${span(a.sec)}`)[0] ?? null,
            others: rivals.length ? `他校 ${kinds(rivals)}` : null,
            rows: last.map((a) => [a.name, a.key, `+${span(a.sec)}`]).sort(),
            racers: down.filter(([n]) => inWindow.includes(n)).sort(),
            pins: down.filter(([n]) => inWindow.includes(n)).length,
          },
          happened: [last.some((a) => a.isMine), rivals.length > 0],
        };
      });
      // だれにも起きていなければ、止まっているのは gap の段。印も姿もどこにもない
      expect.soft([no, name, told.happened, told.got]).toEqual([no, name, [mine, others], told.want]);
    }
  }
  await noProblems(browser, net);
});

// T-626 の7：動きを減らす設定の最後の見た目に、演出で見せるはずのもの（その日の天候、転倒の秒、ほかの校、次の日の天候）が残っている。ふつうの設定で待っても同じ。
// 下の帯の1行目は、転倒の秒。2行目は、声が効いた秒（T-641 の5）。ほかの校は、順位表の印で見る
test('motion snow calm', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await browser.evaluate(() => { const { states } = window.__raceOf('snow'); window.__kept = { enter: states[0], four: states[4] }; });
  const span = (sec) => (sec % 60 ? `${Math.floor(sec / 60)}分${sec % 60}秒` : `${sec / 60}分`);
  for (const media of [calm, lively]) {
    await browser.emulateMedia(media);
    const go = async (name, call = null) => {
      await back(browser, name);
      await shorten(browser, 10);
      if (call) await press(browser, call);
      await press(browser, 'primary');
      if (media === lively) await waitEnd(browser);
      else expect.soft(await beats(browser)).toEqual([]);
      return browser.evaluate(() => {
        const text = (s) => document.querySelector(`#app ${s}`)?.textContent ?? null;
        const { weather, accidents, runs } = globalThis.Dopa.ui.view().race;
        const band = ['.band-no', '.band-day', '.view-band .sky-chip'].map(text);
        // くわしい字は、「順位表を見る」の板の中
        const more = document.createElement('div');
        more.append(...globalThis.Dopa.ui.findScreen('race').sheet({ log: true }).body.filter(Boolean));
        const deep = (s) => more.querySelector(s)?.textContent ?? null;
        const rows = [...more.querySelectorAll('.row')].filter((n) => n.querySelector('.row-slip')).map((n) => n.querySelector('.row-name').textContent).sort();
        return { band, brief: text('.report.brief .report-slip'), report: deep('.lately .report-name'), effect: deep('.lately .effect'), slip: deep('.lately .report-slip'), rows, weather, accidents, run: runs.at(-1) ?? null };
      });
    };
    const enter = await go('enter');
    expect.soft(enter.weather.back).toBe(null);
    expect.soft(enter.band).toEqual(['1区', '1日目', enter.weather.out.label]);
    expect.soft([enter.report, enter.slip, enter.brief, enter.rows]).toEqual([null, null, null, []]); // まだだれも走っていない（台の右は、16校の強さ。T-641 の4）
    for (const pick of ['hand1', 'hand2', 'hand3']) {
      const four = await go('four', pick);
      expect(four.run.callSec).not.toBe(null);
      expect.soft(four.effect).toMatch(four.run.callSec === 0 ? /^声がなくても/ : four.run.callSec < 0 ? /^「.+」で .+速くなった$/ : /^「.+」が裏目。.+おそくなった$/);
      if (four.run.accident) expect.soft([four.slip, four.brief]).toEqual(Array(2).fill(`${four.run.accident.label} +${span(four.run.accident.sec)}`)); // 「落ち着け」なら、転ばないことがある
      expect.soft(four.report).toBe(four.run.name); // 走り終えた4区
      expect(four.accidents.some((a) => !a.isMine)).toBe(true);
      expect.soft(four.rows).toEqual(four.accidents.map((a) => a.name).sort()); // 順位表の印は、次に走るまで残る
      expect.soft(four.band).toEqual(['5区', '2日目', four.weather.back.label]); // 窓の帯は、次の区間と、2日目の天候
    }
    expect((await go('four')).run.accident).not.toBe(null); // おすすめのままなら、転ぶ大会
  }
  await noProblems(browser, net);
});

// 朝の2択（D-062）：天候の発表を飛ばす押しが、あとから札のある場所に当たっても、選びは替わらない。答えるまで、声の札はめくれず、答えたら、めくれる。
// 決めた勢いで同じ場所をもう一度押しても、走らない
for (const leg of ['out', 'back']) test(`motion morning ${leg}`, async ({ app, browser }) => {
  const net = await open({ app, browser });
  await browser.evaluate((l) => { window.__kept = window.__findMorning(l); }, leg);
  const now = () => browser.evaluate(() => {
    const { lineup, runs, swaps } = globalThis.Dopa.ui.view().race;
    return { morning: document.querySelectorAll('#app .morning').length, picked: [...document.querySelectorAll('#app .morning input:checked')].map((n) => n.value).join(), calls: document.querySelectorAll('#app .opt input[data-key^="call-"]').length, ran: runs.length, swaps: swaps.length, lineup: lineup.map((x) => x.memberId) };
  });
  const places = await (async () => { await browser.emulateMedia(calm); await back(browser, 'ask'); return browser.evaluate(() => { const r = document.querySelector('#app [data-key="morning-keep"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }); })();
  const start = await now();
  expect(start).toEqual({ ...start, morning: 1, picked: 'swap', calls: 0, ran: leg === 'out' ? 0 : 4 });
  const tapAt = async ([x, y]) => { await browser.mouse.move(x, y); await browser.mouse.down(); await browser.mouse.up(); };

  await browser.emulateMedia(lively);
  await back(browser, 'before');
  const list = await expected(browser);
  expect([list.at(-1), list.filter((b) => SHOWN.includes(b))]).toEqual(['sky', []]); // 2択の朝は、天候の発表まで
  await holdAt(browser, 'sky');
  await press(browser, 'primary');
  await setGuard(browser, SLOW);
  await waitBeat(browser, 'sky');
  await passGuard(browser);
  await tapAt(places); // 飛ばす。2択の札の場所に当たっても、選びは替わらない
  expect.soft([await beatNow(browser), await now()]).toEqual([null, start]);
  await tapAt(places); // すぐは、選ばれない
  expect.soft(await now()).toEqual(start);
  await passGuard(browser);
  await tapAt(places); // 過ぎれば、選べる
  expect.soft(await now()).toEqual({ ...start, picked: 'keep' });
  await press(browser, 'morningSwap');
  await passGuard(browser);

  // 答える → 声の札がめくれる
  const advice = await browser.evaluate(() => { const { section, in: into } = globalThis.Dopa.ui.view().race.advice; return { section, id: into.id }; });
  const deal = await expected(browser);
  expect(deal.at(-1)).toBe('deal');
  await browser.evaluate((long) => { for (const k of ['charge', 'deal']) Object.defineProperty(globalThis.Dopa.ui.motion.ms.race, k, { value: long, configurable: true, enumerable: true, writable: true }); }, 60_000);
  await forget(browser);
  await press(browser, 'primary');
  expect.soft(await beatNow(browser)).toBe(deal[0]);
  await press(browser, 'primary'); // すぐもう一度：何も起きない
  expect.soft(await beatNow(browser)).toBe(deal[0]);
  const t = await taps(browser);
  expect(t.at(-1).from - t.at(-2).from).toBeLessThan(SLOW);
  await passGuard(browser);
  await press(browser, 'primary'); // 全部めくれる
  const after = await now();
  expect.soft([await beatNow(browser), after]).toEqual([null, { ...start, morning: 0, picked: '', calls: 3, swaps: start.swaps + 1, lineup: start.lineup.map((id, i) => (i === advice.section - 1 ? advice.id : id)) }]);
  await press(browser, 'primary'); // すぐもう一度：走らない
  expect.soft((await now()).ran).toBe(start.ran);
  await noProblems(browser, net);
});

// T-614 の1・2・3・5・6：まだ開いていない人の素質が、画面の文字にも属性にもない。途中で押すと3人の素質が一覧に残り、続けて押しても次の練習は始まらない。
// 動きを減らす設定では段がなく、押してすぐ同じ一覧になる
test('motion train talent', async ({ app, browser }) => {
  const net = await open({ app, browser }, TRAIN);
  // 大当たりとはずれが両方いて、覚醒もある1回目。開くはずの素質は、画面を通さずエンジンから
  const opened = await browser.evaluate((moods) => {
    const { engine } = globalThis.Dopa;
    const opens = (state) => engine.apply(state, window.__next(state)).events.filter((e) => e.type === 'opened');
    const year = window.__findYear((y) => {
      if (y.roads[0] !== 'reel open awake') return false;
      const seen = opens(y.states[0]).map((e) => moods[e.pace.label]);
      return seen.includes('hit') && seen.includes('miss');
    });
    window.__kept = { from: year.states[0] };
    return opens(year.states[0]).map((e) => ({ name: e.name, read: e.read.label, pace: e.pace.label }));
  }, MOODS);
  expect(opened.length).toBe(3);

  // いまページの中にある、新しく入った3人の素質：名前・説明・key のどれかが、文字か属性にあるもの。前からいる部員の素質は、一覧の行に出ていてよいので、その行を除いて見る。
  // 当たり外れの印（data-mood）と、札ごとの文字・印も
  const look = () => browser.evaluate((names) => {
    const body = document.body.cloneNode(true);
    for (const n of body.querySelectorAll('script, style')) n.remove();
    for (const n of body.querySelectorAll('[data-person]')) if (!names.some((x) => x.split(' ')[0] === n.querySelector('[data-field="name"]').textContent)) n.remove(); // 結果の表の行（姓だけ）
    const page = body.outerHTML;
    const cards = [...document.querySelectorAll('#app .stage[data-stage="open"] li')];
    return {
      rows: body.querySelectorAll('[data-person]').length,
      talents: globalThis.Dopa.config.member.paces.filter((p) => page.includes(p.label) || page.includes(p.note) || new RegExp(`["\\s-]${p.key}["\\s-]`).test(page)).map((p) => p.label),
      moods: [...body.querySelectorAll('[data-mood]')].map((n) => n.getAttribute('data-mood')),
      cards: cards.map((n) => [...n.children].map((x) => x.textContent).join('｜')),
      attributes: cards.map((n) => [n, ...n.querySelectorAll('*')].flatMap((x) => [...x.attributes].map((a) => `${a.name}=${a.value}`)).filter((a) => !/^(class|data-(name|nowrap|stake|new|next))=/.test(a)).join()),
    };
  }, opened.map((m) => m.name));
  // 演出のあと：「部員の一覧」の板の、当たり外れの色の付いた行（いま開いた3人）
  const news = () => browser.evaluate(() => globalThis.Dopa.ui.findScreen('train').sheet({ table: true }).body.flatMap((b) => [...b.querySelectorAll('[data-roster="train"] [data-field="talent"][data-mood]')]).map((n) => [n.getAttribute('data-mood'), n.closest('[data-person]').querySelector('[data-field="name"]').textContent, n.textContent].join('｜')).sort());
  const wantNews = opened.map((m) => `${MOODS[m.pace]}｜${m.name}｜${m.pace}`).sort();

  // 動きを減らす設定
  await browser.emulateMedia(calm);
  await back(browser, 'from');
  const start = await where(browser);
  expect.soft(await look()).toEqual({ rows: 0, talents: [], moods: [], cards: [], attributes: [] }); // 回す前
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
    expect.soft(await look()).toEqual({ rows: 3, talents: [], moods: [], cards: [], attributes: [] });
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

    // 飛ばすと、3人とも一覧に残る。すぐ続けて3回押しても、次の練習は始まらない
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

  // 間が過ぎれば、1回押すと2回目が始まる。2回目に、素質の段も、開いた色もない
  await passGuard(browser);
  await browser.evaluate(() => { // holdAt が決めた長さを、短い値に置き換える
    const ms = globalThis.Dopa.ui.motion.ms.train;
    for (const k of Object.keys(ms)) Object.defineProperty(ms, k, { value: 100, configurable: true, enumerable: true, writable: true });
  });
  await forget(browser);
  await ready(browser); // 次へ → 予算 → 個人メニュー
  await passGuard(browser);
  await forget(browser);
  const list = await expected(browser);
  expect.soft(list).not.toContain('open');
  await press(browser, 'primary');
  await waitEnd(browser);
  expect.soft([await where(browser), await beats(browser), await news()]).toEqual([after.replace(/1$/, '2'), log(list), []]);
  await noProblems(browser, net);
});

// T-614 の4・7、T-639 の14：改心は、演出の段を足さず、最後の見た目の一覧の左の札にだけ出る（覚醒と重なったら、改心）。サボり癖が凡才に替わる
test('motion train reform', async ({ app, browser }) => {
  const net = await open({ app, browser }, TRAIN);
  const who = await browser.evaluate(() => {
    const { engine } = globalThis.Dopa;
    let found = null;
    const year = window.__findYear((y) => {
      const { events } = engine.apply(y.states[1], window.__next(y.states[1]));
      const of = (type) => events.filter((e) => e.type === type);
      found = of('reformed').length === 1 && of('awakened').length > 0 && !of('injured').some((e) => e.memberId === of('reformed')[0].memberId) ? of('reformed')[0] : null;
      return found !== null;
    });
    window.__kept = { from: year.states[1] };
    return { id: found.memberId };
  });
  const row = () => browser.evaluate((id) => { const n = globalThis.Dopa.ui.findScreen('train').sheet({ table: true }).body.map((b) => b.querySelector(`.person[data-person="${id}"]`)).find(Boolean); return ['.person-place', '[data-field="talent"]'].map((s) => n.querySelector(s).textContent); }, who.id); // 部員の一覧の板
  await browser.emulateMedia(calm);
  await back(browser, 'from');
  const before = await row();
  expect.soft(before[1]).toBe('サボり癖');
  await ready(browser);
  await forget(browser);
  await press(browser, 'primary');
  expect.soft(await row()).toEqual(['改心', '凡才']);
  const want = await html(browser);

  await browser.emulateMedia(lively);
  await back(browser, 'from');
  await ready(browser);
  await forget(browser);
  const list = await expected(browser);
  expect(list).toContain('awake');
  await holdAt(browser, 'awake');
  await press(browser, 'primary');
  await waitBeat(browser, 'awake');
  expect.soft(await browser.evaluate(() => /改心|凡才/.exec(document.getElementById('app').outerHTML)?.[0] ?? null)).toBe(null); // 途中では、まだ言わない
  await browser.evaluate(() => { document.querySelector('#app .hud').click(); }); // click() は、演出を終わらせる
  expect.soft(await beats(browser)).toEqual(log(list));
  expect.soft(await html(browser)).toBe(want);
  await noProblems(browser, net);
});

// 結果を見る時と、次の選びは別（D-076）。演出を飛ばす押しでは、部員の板も開かず、次の選びへも進まない。
// 次へ進んだすぐあとでも、札と部員のカードは選べる（よけるのは主ボタンだけ）。選んだ行き先で次の回が回る。演出中に click() が来たら、終わらせるだけ
test('motion train after', async ({ app, browser }) => {
  const net = await open({ app, browser }, TRAIN);
  await keep(browser, 'from');
  await browser.emulateMedia(lively);
  // [段, どこ, 回した行き先, 出ているもの, 選んでいる札]
  const now = () => browser.evaluate(() => {
    const { last } = globalThis.Dopa.ui.view().train;
    const on = (s) => document.querySelector(`#app ${s}`);
    return [document.getElementById('app').getAttribute('data-beat'), window.__where(), last && last.place, on('.sheet') ? '板' : on('.reels') ? '結果' : on('[data-key^="place-"]') ? '予算' : '個人メニュー', on('.opt input:checked')?.value ?? null];
  });
  const spin = async () => {
    await holdAt(browser, 'reel');
    await remember(browser);
    await press(browser, 'primary');
    await setGuard(browser, SLOW);
    await waitBeat(browser, 'reel');
  };

  await back(browser, 'from');
  await spin();
  expect.soft(await now()).toEqual(['reel', 'train 1 1', 'home', '結果', null]);
  await passGuard(browser);
  for (let n = 0; n < 2; n++) await press(browser, 'atMember'); // 飛ばす。すぐもう一度
  expect.soft(await now()).toEqual([null, 'train 1 1', 'home', '結果', null]);
  await passGuard(browser);
  await press(browser, 'primary'); // 次は、夏の練習
  const cards = await browser.evaluate(() => [...document.querySelectorAll('#app .opt input')].map((n) => n.value)); // 夏の札。おすすめが先頭
  expect(cards.length).toBeGreaterThan(1);
  expect.soft(await now()).toEqual([null, 'train 1 1', 'home', '予算', cards[0]]);
  await press(browser, 'primary'); // すぐもう一度：決まらない
  expect.soft((await now())[3]).toBe('予算');
  await press(browser, 'place2');
  expect.soft(await now()).toEqual([null, 'train 1 1', 'home', '予算', cards[1]]);
  const t = await taps(browser);
  expect(t.at(-1).from - t.at(-3).from).toBeLessThan(SLOW);
  await passGuard(browser);
  await press(browser, 'primary');
  expect.soft((await now())[3]).toBe('個人メニュー');
  await browser.locator('#app [data-key^="member-"]').first().tap(); // すぐに、部員を押せる
  expect.soft((await now())[3]).toBe('板');
  await passGuard(browser);
  await press(browser, 'primary'); // とじる
  await passGuard(browser);
  await spin();
  expect.soft(await now()).toEqual(['reel', 'train 1 2', cards[1], '結果', null]);
  await browser.evaluate(() => document.querySelector('#app .hud').click()); // 終わるだけ
  expect.soft(await now()).toEqual([null, 'train 1 2', cards[1], '結果', null]);
  await noProblems(browser, net);
});

// T-639 の15：リールが止まるまで、伸びも秒も素質も、文字にも属性にも出ない。止まったあとも、結果の表・夏の札・一覧は、演出が終わるまで押す前の数。
// 結果だけが違う（シードを替えた）state で同じ札を回して、リールの窓のほかは1文字も変わらないことで見る。止まっていない窓の中身も同じ。
// 続けて、既定の長さの演出を流して、全部のコマで、窓と見せ場のほかが1文字も変わらず、終わったコマで初めて変わることを見る。3回とも
test('motion train secret', async ({ app, browser }) => {
  const net = await open({ app, browser }, TRAIN);
  await browser.evaluate(() => {
    const year = window.__findYear((y) => /huge|dopa/.test(y.roads[1]));
    window.__kept = {};
    year.states.slice(0, 3).forEach((s, i) => {
      for (const k of [0, 1, 2, 3]) window.__kept[`${i + 1} ${k}`] = { ...structuredClone(s), seed: s.seed + k * 1000 };
    });
    // 窓と見せ場のほかの全部。段の名前と時計は除く
    window.__quiet = () => {
      const root = document.getElementById('app').cloneNode(true);
      for (const n of root.querySelectorAll('.show')) n.remove();
      for (const n of root.querySelectorAll('.face-pic, .like')) n.remove(); // 顔と、天候に強い印は、シードで決まる（ここではシードを替えて、結果だけの違う state を作っている）
      for (const n of root.querySelectorAll('.reels')) n.replaceChildren();
      for (const name of ['data-beat', 'data-live', 'aria-busy', 'style']) root.removeAttribute(name);
      for (const n of root.querySelectorAll('[data-covered]')) n.removeAttribute('data-covered');
      return root.outerHTML;
    };
    window.__spinning = () => [...document.querySelectorAll('#app .reel')].filter((n) => n.querySelector('[data-tier="spin"]')).map((n) => n.outerHTML).join('\n');
  });
  for (const index of [1, 2, 3]) {
    // 替えた4つは、押す前は同じ画面で、結果は違う
    await browser.emulateMedia(calm);
    const ends = [];
    const starts = [];
    for (const k of [0, 1, 2, 3]) {
      await back(browser, `${index} ${k}`);
      await ready(browser);
      starts.push(await browser.evaluate(() => window.__quiet()));
      await press(browser, 'primary');
      ends.push(await browser.evaluate(() => { const { last } = globalThis.Dopa.ui.view().train; return `${last.sec} ${last.sections.map((s) => s.sec).join()}`; }));
    }
    expect([new Set(starts).size, new Set(ends).size]).toEqual([1, 4]);
    await browser.emulateMedia(lively);
    for (const step of [0, 1, 2, 4, 6]) {
      const seen = new Set();
      for (const k of [0, 1, 2, 3]) {
        await stopAt(browser, `${index} ${k}`, 'reel', step);
        seen.add(await browser.evaluate(() => `${window.__quiet()}\n${window.__spinning()}`));
      }
      expect.soft([index, step, seen.size]).toEqual([index, step, 1]);
    }

    // 流す
    await browser.evaluate(() => { // holdAt が決めた長さを、既定に戻す
      const { ms } = globalThis.Dopa.ui.motion;
      for (const [k, value] of Object.entries({ reel: 1000, huge: 500, dopa: 1000, open: 1200, awake: 400 })) Object.defineProperty(ms.train, k, { value, configurable: true, enumerable: true, writable: true });
    });
    await back(browser, `${index} 0`);
    await ready(browser);
    await forget(browser);
    const list = await expected(browser);
    await browser.evaluate(() => {
      window.__frames = [];
      const look = () => {
        if (!window.__frames) return;
        window.__frames.push([document.getElementById('app').getAttribute('data-beat'), window.__quiet()]);
        requestAnimationFrame(look);
      };
      look();
    });
    await press(browser, 'primary');
    await waitEnd(browser);
    const { all, shown, last } = await browser.evaluate(async () => {
      await new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); });
      const frames = window.__frames;
      window.__frames = null;
      const text = (h, css) => [...new DOMParser().parseFromString(h, 'text/html').querySelectorAll(css)].map((n) => n.textContent).join();
      const running = frames.filter(([beat]) => beat !== null);
      const looks = [...new Set(running.map(([, h]) => h))];
      const v = globalThis.Dopa.ui.view().train.last;
      return {
        all: { beats: [...new Set(running.map(([beat]) => beat))], count: running.length, looks: looks.length },
        shown: { gains: text(looks[0], '.person-gain, .growth b'), outcome: text(looks[0], '.train-outcome'), cells: new DOMParser().parseFromString(looks[0], 'text/html').querySelectorAll('.growth-cell').length },
        last: { outcome: text(frames.at(-1)[1], '.train-outcome'), gain: text(frames.at(-1)[1], '.growth-cell b'), want: globalThis.Dopa.ui.view().members.flatMap((m) => m.abilities.map((a) => v.members.find((x) => x.memberId === m.id).abilities.find((x) => x.key === a.key).gain)).filter(Boolean).map((n) => `+${n}`).join(), name: `${v.index}回目の練習` },
      };
    });
    expect.soft([index, all.beats, all.looks]).toEqual([index, list, 1]); // どの段のコマも記録できていて、どれも同じ
    expect(all.count).toBeGreaterThan(20);
    expect.soft([shown.gains, shown.outcome, shown.cells]).toEqual(['', `${last.name}中`, 12 * 5]);
    expect.soft([last.outcome.includes('速くなった'), last.gain]).toEqual([true, last.want]);
    console.log(`motion train secret: ${index}回目 ${list.join(' ')}、${all.count}コマ、結果 ${ends.map((x) => x.split(' ')[0]).join('・')}秒`);
  }
  await noProblems(browser, net);
});

// docs/api.md 9節：飛ばしたすぐあとは、主ボタンも声の札も効かず、よける間が過ぎれば選べる。演出中に click() が来たら、終わらせてそのまま効く。裏に回ったら、最後の見た目になる。
// 飛ばす押しが、次の区間のおすすめでない札に当たっても、選びは替わらない
test('motion after', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await browser.evaluate(() => { window.__kept = { from: window.__raceOf('clear').states[4] }; });
  await browser.emulateMedia(lively);
  await holdAt(browser, 'gap');
  const start = async () => {
    await back(browser, 'from');
    await remember(browser);
    await press(browser, 'primary');
    await setGuard(browser, SLOW);
    await waitBeat(browser, 'gap');
  };
  const picked = () => browser.evaluate(() => [...document.querySelectorAll('#app .calling .opt input:checked')].map((n) => n.getAttribute('data-key')).join());

  await start();
  const [year, next, at, other] = await browser.evaluate(() => { const v = globalThis.Dopa.ui.view(); const { choices } = v.race; const i = choices.findIndex((c) => !c.best); return [v.year, `call-${choices.find((c) => c.best).call}`, i + 1, `call-${choices[i].call}`]; }); // 5区のおすすめと、おすすめでない札
  await passGuard(browser);
  await press(browser, `at${at}`); // 飛ばす：札がめくれる所へ
  expect.soft([await beatNow(browser), await picked()]).toEqual(['deal', '']);
  await passGuard(browser);
  await press(browser, `hand${at}`); // 全部めくれる
  expect.soft([await beatNow(browser), await picked()]).toEqual([null, next]);
  await press(browser, `hand${at}`); // すぐは、選ばれない
  expect.soft([await where(browser), await picked()]).toEqual([`race ${year} 4`, next]);
  await passGuard(browser);
  await press(browser, `hand${at}`); // 選ぶ
  expect.soft([await where(browser), await picked()]).toEqual([`race ${year} 4`, other]);
  const t = await taps(browser);
  expect(t.at(-2).from - t.at(-3).from).toBeLessThan(SLOW);

  await start();
  await browser.evaluate(() => document.querySelector('#app [data-primary]').click());
  expect.soft([await beatNow(browser), await where(browser)]).toEqual([null, `race ${year} 5`]);

  // 裏に回るのは、ブラウザでは起こせないので、知らせだけを作る
  await start();
  await browser.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.hidden;
  });
  expect.soft([await beatNow(browser), await where(browser)]).toEqual([null, `race ${year} 4`]);
  await noProblems(browser, net);
});

// T-401 の8：演出の途中で閉じて開き直しても、続きは動きを減らす設定のときと同じ所（その年の春）から始まる。保存の中身も同じ
test('motion reopen', async ({ app, browser }) => {
  const net = await open({ app, browser }, PAGE);
  const road = await findRoad(browser, (r) => r.phases.includes('result') && r.entries[0].advice.length === 0, { years: 2 }); // 朝の2択のない大会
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
  for (const [no, beat] of [[1, 'rank'], [4, 'reel'], [4, 'deal'], [8, 'gap']]) {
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
  const road = await findRoad(browser, (r) => r.ending === 'legend');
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
  // 10年目の大会の結果：続きは10年目の春から。監督のまとめ：もう終わっていて、続きはない
  for (const [until, beat, closed, next] of [['race 10 8', 'regret', 'result 10', 'recruit 10'], ['result 10', 'cheer', 'contract 10', 'title']]) {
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
  // 8つの局面を全部通って、名将で終わる道
  const road = await findRoad(browser, (r) => r.ending === 'legend' && r.phases.includes('qualifier'));
  const play = async (media) => {
    await browser.emulateMedia(media);
    await app.open(`${PAGE}?seed=${road.seed}`); // シードを決めて開くと、保存は読み書きしない
    await waitReady(browser);
    await shorten(browser, 10);
    await setGuard(browser, 60);
    const out = { at: [], looks: [], beats: [], wrong: [] };
    do {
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
    } while (out.at.at(-1) !== 'title' && out.at.length < 400);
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
  expect.soft(got.at.slice(-2)).toEqual(['contract 10', 'title']);
  // 本番・天候の発表・悔い・祝い・予選会・練習のリールと素質を、どれも通った（特大・ドパ級・覚醒・アクシデントは、道しだい）
  expect.soft(['reel', 'open', 'gap', 'rank', 'sash', 'sky', 'deal', 'wait', 'regret', 'rise', 'cheer'].filter((b) => !got.beats.some((x) => x.startsWith(`${b} `)))).toEqual([]);
  expect.soft(net).toEqual([]);
});

// ---- 本番の中継（T-637 の19〜22） ----

// 「何も選ばずに進む」道の、本番の1区間ごとに look を呼ぶ。true を返した区間の、走る前の state（どれだけ探しても出ない場面なら、例外）。
// look に渡すもの：{ no: 区間, state: 走る前の state, before・after: 走る前と後の view.race, passed: 抜いた校・lost: 抜かれた校（名前）,
//   inView: その校のどれかが、走る前か後の窓の4校にいるか（passed と lost のそれぞれ）}
const seekRun = (browser) => browser.evaluate(() => {
  const { engine } = globalThis.Dopa;
  const front = (standings) => new Set(standings ? standings.slice(0, standings.findIndex((t) => t.isMine)).map((t) => t.name) : []);
  // 窓に出る校の名前：1位・自分・すぐ前・すぐ後ろ。重なったら、順位が自分に近い校（docs/backlog.md T-637 の2）
  const four = (standings) => {
    const me = standings.findIndex((t) => t.isMine);
    const near = [0, me, me - 1, me + 1, ...[2, 3, 4].flatMap((d) => [me - d, me + d])];
    return near.filter((i, n) => i >= 0 && i < standings.length && near.indexOf(i) === n).slice(0, 4).map((i) => standings[i].name);
  };
  window.__run = (state) => engine.view(engine.apply(state, window.__next(state)).state).race;
  window.__look = (state) => {
    const before = engine.view(state).race;
    const after = window.__run(state);
    const [was, now] = [front(before.standings), front(after.standings)];
    const passed = [...was].filter((n) => !now.has(n));
    const lost = before.standings ? [...now].filter((n) => !was.has(n)) : [];
    const seen = before.standings ? [...four(before.standings), ...four(after.standings)] : [];
    return { no: before.next, state, before, after, passed, lost, inView: [passed, lost].map((l) => l.some((n) => seen.includes(n))) };
  };
  window.__findRun = (look) => {
    let found = null;
    window.__findRace((year) => {
      found = year.states.slice(1).map(window.__look).find(look) ?? null;
      return found !== null;
    });
    return found;
  };
});

// 窓の走者と札。x：窓の左端からの、走者の真ん中（px）。leaving：gap の段で、窓から出ていく校（名前はない）
const readRoad = (browser) => browser.evaluate(() => {
  const left = document.querySelector('#app .road').getBoundingClientRect().left;
  const x = (n) => { const r = n.getBoundingClientRect(); return r.left + r.width / 2 - left; };
  return {
    racers: [...document.querySelectorAll('#app .racers:not(.pack) .racer:not(.leaving)')].map((n) => ({ name: n.getAttribute('data-runner'), mine: n.hasAttribute('data-mine'), x: x(n.querySelector('.fig')) })).sort((a, b) => a.x - b.x),
    leaving: [...document.querySelectorAll('#app .racer.leaving')].map((n) => x(n.querySelector('.fig'))),
    pins: [...document.querySelectorAll('#app .pin')].map((n) => ({ name: n.querySelector('.pin-name')?.textContent ?? '', mine: n.hasAttribute('data-mine'), rank: n.querySelector('.pin-rank')?.textContent ?? null, x: x(n) })).sort((a, b) => a.x - b.x),
  };
});
// 演出の動き（1回で終わるもの）を、始まりの形で止める・終わりの形にする・始まりから to ミリ秒の形で止める。足や景色の、終わらない動きには触らない
const wind = (browser, to) => browser.evaluate((at) => {
  const once = document.getAnimations().filter((a) => a.effect.getComputedTiming().iterations !== Infinity);
  for (const a of once) {
    a.pause();
    a.currentTime = at === 'start' ? 0 : at === 'end' ? a.effect.getComputedTiming().endTime : Math.min(at, a.effect.getComputedTiming().endTime);
  }
  return once.length;
}, to);

// 19：gap の終わりに、走者が新しい順位の順（右ほど前）に並ぶ。上がった回は、前にいた校を抜き、下がった回は、後ろの校に抜かれ、変わらない回は、だれも入れ替わらない。
// outside の2つは、抜いた校（抜かれた校）が、走る前の窓にも後の窓にもいない回（上がった回の約5%、下がった回の約3%）。このときも、少なくとも1校を抜く（抜かれる）のが見える（T-637 の14）。
// gap の始まりは、リールの段の場所のまま。gap の終わりの場所は、番号が付いたあと・演出が終わったあとも同じ
const TURNS = {
  first: (r) => r.no === 1 && r.after.rank > 2 && r.after.rank < 15,
  up: (r) => r.before.rank - r.after.rank === 1 && r.after.rank > 1 && r.inView[0],
  'up outside': (r) => r.before.rank > r.after.rank && !r.inView[0],
  climb: (r) => r.before.rank - r.after.rank >= 3 && r.after.rank > 2,
  lead: (r) => r.before.rank > 1 && r.after.rank === 1,
  down: (r) => r.before.rank && r.after.rank - r.before.rank === 1 && r.inView[1],
  'down outside': (r) => r.before.rank && r.after.rank > r.before.rank && !r.inView[1],
  drop: (r) => r.before.rank && r.after.rank - r.before.rank >= 3,
  dethroned: (r) => r.before.rank === 1 && r.after.rank > 1,
  bottom: (r) => r.before.rank && r.before.rank < 16 && r.after.rank === 16,
  same: (r) => r.before.rank === r.after.rank && r.after.rank > 2 && !r.passed.length && !r.lost.length,
};
const WAYS = { first: 0, up: 1, 'up outside': 1, climb: 1, lead: 1, down: -1, 'down outside': -1, drop: -1, dethroned: -1, bottom: -1, same: 0 };
for (const [name, look] of Object.entries(TURNS)) {
  test(`motion relay pass ${name}`, async ({ app, browser }) => {
    const net = await open({ app, browser });
    await seekRun(browser);
    const run = await browser.evaluate((src) => {
      const found = window.__findRun(Function(`return (${src})`)()); // eslint-disable-line no-new-func
      window.__kept = { from: found.state };
      const { state, ...rest } = found;
      return rest;
    }, String(look));
    const now = run.after.standings;
    const rankOf = (list, x) => list.find((t) => (x.mine ? t.isMine : t.name === x.name)).rank;
    await browser.emulateMedia(lively);
    // リールの段の終わり（起きうる転倒は、まだ出ない）
    await stopAt(browser, 'from', 'reel', 2);
    const old = await readRoad(browser);
    // gap の始まりと終わり
    await stopAt(browser, 'from', 'gap');
    expect(await wind(browser, 'start')).toBeGreaterThan(3);
    const start = await readRoad(browser);
    await wind(browser, 'end');
    const end = await readRoad(browser);
    // 演出のあと
    await browser.evaluate(() => globalThis.Dopa.ui.motion.finish());
    const last = await readRoad(browser);

    // 番号が付いたあとの窓：1位・自分・前・後ろがいて、右ほど順位が前。走者も札も同じ順
    const shown = last.racers.map((x) => rankOf(now, x));
    const me = run.after.rank;
    expect.soft(shown).toEqual([...shown].sort((a, b) => b - a));
    expect.soft([shown.length, new Set(shown).size, [1, me, me - 1, me + 1].filter((n) => n >= 1 && n <= 16 && !shown.includes(n))]).toEqual([4, 4, []]);
    expect.soft(last.pins.map((p) => p.rank)).toEqual(shown.map((n) => `${n}位`));
    // gap の終わり：同じ走者が、同じ場所にいる。番号はない
    const at = (list) => list.map((x) => [x.mine, Math.round(x.x)]);
    expect.soft(at(end.racers)).toEqual(at(last.racers));
    expect.soft(end.pins.map((p) => p.rank)).toEqual([null, null, null, null]);
    if (name === 'first') { // 1区は、番号が付くまで校名がない
      expect.soft([old.racers, end.racers.map((x) => x.name), end.pins.filter((p) => !p.mine).map((p) => p.name)]).toEqual([[], ['', '', '', ''], ['', '', '']]);
    } else {
      const was = run.before.standings;
      expect.soft(end.racers.map((x) => x.name)).toEqual(last.racers.map((x) => x.name));
      // リールの段は、前の区間が終わった並びと番号のまま
      expect.soft(old.pins.map((p) => p.rank)).toEqual(old.racers.map((x) => `${rankOf(was, x)}位`));
      expect.soft(old.racers.map((x) => rankOf(was, x))).toEqual(old.racers.map((x) => rankOf(was, x)).sort((a, b) => b - a));
      // 始まりの場所は、前の場所のまま（足を止めた校だけは、流れた所から）
      const slipped = run.after.accidents.filter((a) => a.section === run.no).map((a) => a.name);
      for (const x of start.racers.filter((r) => !slipped.includes(r.name))) {
        const same = old.racers.find((o) => o.name === x.name);
        if (same) expect.soft([x.name, Math.abs(x.x - same.x) < 1]).toEqual([x.name, true]);
      }
      // 自分の大学との前後が入れ替わった校
      const side = (list) => Object.fromEntries(list.filter((x) => !x.mine).map((x) => [x.name, Math.sign(x.x - list.find((r) => r.mine).x)]));
      const [a, b] = [side(start.racers), side(end.racers)];
      const passed = Object.keys(b).filter((n) => a[n] === 1 && b[n] === -1);
      const lost = Object.keys(b).filter((n) => a[n] === -1 && b[n] === 1);
      expect.soft(passed.filter((n) => !run.passed.includes(n))).toEqual([]); // 本当に抜いた校だけ
      expect.soft(lost.filter((n) => !run.lost.includes(n))).toEqual([]);
      // 窓から出ていく校も、自分の大学の横を通り過ぎる
      const mine = (r) => r.racers.find((x) => x.mine).x;
      const gone = start.leaving.map((x, i) => Math.sign(x - mine(start)) - Math.sign(end.leaving[i] - mine(end)));
      const [passes, losses] = [passed.length + gone.filter((d) => d > 0).length, lost.length + gone.filter((d) => d < 0).length];
      const way = WAYS[name];
      expect.soft([name, way > 0 ? passes > 0 : way < 0 ? losses > 0 : passes + losses === 0]).toEqual([name, true]);
      expect.soft([passes <= run.passed.length, losses <= run.lost.length]).toEqual([true, true]);
      console.log(`motion relay pass ${name}: ${run.no}区 ${run.before.rank}位→${me}位、抜いた ${run.passed.length}校（窓で見えた ${passes}校 ${passed.join('・')}）、抜かれた ${run.lost.length}校（窓で見えた ${losses}校 ${lost.join('・')}）`);
    }
    await noProblems(browser, net);
  });
}

// 20：先に漏れない。これからの結果だけを変えた state で同じ1回を押し、その段までのページの中身（文字・属性・style・class・aria）が1文字も変わらないことで見る。
// - 回っているあいだ：役も、タイムも、ライバルの秒も、アクシデントも何でもよい
// - 止まったところ・slip の段：自分の役と区間順位までは同じで、総合順位・差・前後の校が違う
// - gap の段：先頭との差と、窓の4校は同じで、総合順位だけが違う（窓の場所と差は、もう新しい。番号だけが、どこにもない）
const RUNS = [
  { name: 'first', race: 'clear', no: 1 },
  { name: 'plain', race: 'clear', no: 3 },
  { name: 'clear four', race: 'clear', no: 4 },
  { name: 'snow four', race: 'snow', no: 4 },
  { name: 'snow five', race: 'back', no: 5 },
  { name: 'last', race: 'clear', no: 8 },
];
for (const { name, race, no } of RUNS) {
  test(`motion relay secret ${name}`, async ({ app, browser }) => {
    const net = await open({ app, browser });
    await seekRun(browser);
    const risky = name.startsWith('snow');
    const plan = await browser.evaluate(([raceName, n]) => {
      const base = window.__raceOf(raceName).states[n];
      const i = n - 1;
      const id = base.day.lineup[i];
      const from = window.__run(base);
      const mine = from.runs[i].time;
      // 決まった並びの乱数（テストのたびに同じ）
      let x = 12345 + n;
      const pick = (max) => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return Math.floor((x / 4294967296) * max); };
      const clone = (fn) => { const s = structuredClone(base); fn(s.day); return s; };
      const fell = (r) => r.accidents.some((a) => a.section === n);
      const total = (r, upto) => r.times.slice(0, upto).reduce((a, b) => a + b, 0);
      const kept = { base };
      const out = { spin: ['base'], stop: ['base'], slip: ['base'], gap: ['base'] };
      const add = (list, state) => { const key = `${list} ${out[list].length}`; kept[key] = state; out[list].push(key); };
      for (const form of [0, 0.4, 0.999]) {
        add('spin', clone((day) => {
          day.forms[id] = form;
          day.slips[id] = [1 - 1e-9, 0.5];
          for (const r of day.rivals) { // だれも転ばない
            for (const a of r.accidents.filter((q) => q.section === n)) r.times[i] -= a.sec;
            r.accidents = r.accidents.filter((q) => q.section !== n);
            r.times[i] += pick(1200) - 600;
          }
        }));
      }
      // 区間順位は同じ：自分より速い校は速いまま、遅い校は遅いまま
      for (let k = 0; k < 6; k++) {
        const far = [30, 900, 150, 500, 60, 300][k];
        const state = clone((day) => { for (const r of day.rivals) r.times[i] = r.times[i] < mine ? mine - 1 - pick(far) : mine + pick(far); });
        add('stop', state);
        add('slip', state);
      }
      // 先頭との差は同じ：先頭のほかの校の秒だけを、先頭を抜かないように変える
      const me = from.standings.find((t) => t.isMine).total;
      const lead = Math.min(...base.day.rivals.map((r) => total(r, n)));
      if (lead < me) {
        const top = base.day.rivals.findIndex((r) => total(r, n) === lead);
        for (const far of [60, 200, 600, 120, 400]) {
          add('gap', clone((day) => day.rivals.forEach((r, k) => { if (k !== top) r.times[i] = Math.max(me + pick(far * 2) - far, lead) - total(r, i); })));
        }
      }
      window.__kept = kept;
      const faces = (list) => list.map((key) => { const r = window.__run(kept[key]); return [r.rank, r.ahead?.name, r.ahead?.gapSec, r.behind?.name, r.behind?.gapSec].join(); });
      return { out, faces: Object.fromEntries(Object.entries(out).map(([k, list]) => [k, new Set(faces(list)).size])), ranks: new Set(out.gap.map((k) => window.__run(kept[k]).rank)).size, slips: base.day.rivals.some(fell), rivals: base.day.rivals.map((r) => r.name) };
    }, [race, no]);
    // 変えた値は、走ったあとの順位か差か前後の校を、ちゃんと変えている
    expect(plan.faces.spin).toBeGreaterThan(2);
    expect(plan.faces.stop).toBeGreaterThan(3);
    if (plan.out.gap.length > 1) expect(plan.ranks).toBeGreaterThan(1);
    else expect(name).toBe('自分の大学が先頭でない区間を選ぶ');

    await browser.emulateMedia(lively);
    const sizes = async (list, beat, step, without) => {
      const seen = new Set();
      for (const key of list) {
        await stopAt(browser, key, beat, step);
        seen.add(await page(browser, without));
      }
      return seen.size;
    };
    for (const step of [0, 1]) expect.soft([name, 'reel', step, await sizes(plan.out.spin, 'reel', step)]).toEqual([name, 'reel', step, 1]);
    expect.soft([name, 'reel', 2, await sizes(plan.out.stop, 'reel', 2)]).toEqual([name, 'reel', 2, 1]);
    if (risky) expect.soft([name, 'slip', 0, await sizes(plan.out.slip, 'slip', 0)]).toEqual([name, 'slip', 0, 1]);
    // gap の段：窓の走者と札のほかは、1文字も変わらない
    expect.soft([name, 'gap', 0, await sizes(plan.out.gap, 'gap', 0, '.racers, .pins')]).toEqual([name, 'gap', 0, 1]);

    // 窓の走者と札：文字は校名だけ、印と style は決まったものだけ（順位や差を思わせる名前も数もない）
    const road = await browser.evaluate(() => {
      const nodes = [...document.querySelectorAll('#app :is(.racers, .pins)')].flatMap((n) => [n, ...n.querySelectorAll(':not(svg, svg *)')]);
      return {
        texts: [...document.querySelectorAll('#app .road')].map((n) => n.textContent).join(''),
        names: [...document.querySelectorAll('#app .pin-name')].map((n) => n.textContent).join(''),
        attrs: [...new Set(nodes.flatMap((n) => n.getAttributeNames()))].filter((a) => !['class', 'style', 'aria-hidden', 'data-runner', 'data-mine', 'data-sash', 'data-pose', 'data-name', 'data-bare', 'data-enter', 'data-over', 'data-slip'].includes(a)),
        props: [...new Set(nodes.flatMap((n) => [...n.style]))].filter((p) => !['--lag', '--x', '--from', '--surge', '--at', '--size', '--depth'].includes(p)),
      };
    });
    expect.soft([road.texts, road.attrs, road.props]).toEqual([road.names, [], []]);
    expect.soft(road.names).not.toMatch(/[0-9０-９]/);

    // 番号の側（順位表）と上の帯は、押す前と1文字も違わない（アクシデントの印は別）。首位・上がった・下がったも、どこにも出ない
    const still = () => browser.evaluate(() => ({
      teams: [...(document.querySelector('#app .live .teams') ?? globalThis.Dopa.ui.findScreen('race').sheet({ log: true }).body.filter(Boolean).at(document.querySelector('#app .report.brief') ? 1 : -1)).querySelectorAll('.row')].map((n) => [n.getAttribute('data-mine'), n.querySelector('.row-rank').textContent, n.querySelector('.row-name').textContent].join()), // 選ぶ時は、板の中の表
      hud: document.querySelector('#app .hud').outerHTML,
      told: /首位|[▲▼]/.exec(document.getElementById('app').outerHTML)?.[0] ?? null,
      // 校名。1区の前から見せてよい「16校の強さ」は除く
      names: (() => {
        const root = document.getElementById('app').cloneNode(true);
        for (const n of root.querySelectorAll('.teams.field')) n.remove();
        return globalThis.Dopa.names.rivals.map((r) => r.name ?? r).filter((n) => root.outerHTML.includes(n)).length;
      })(),
    }));
    await back(browser, 'base');
    const before = await still();
    expect(before.teams.length).toBe(16); // 1区の前は、順位表と同じ場所に、16校の強さ
    for (const [beat, step] of [['reel', 0], ['reel', 2], ...(risky ? [['slip', 0]] : []), ['gap', 0]]) {
      await stopAt(browser, 'base', beat, step);
      const seen = await still();
      expect.soft([beat, step, seen.teams, seen.hud, seen.told]).toEqual([beat, step, before.teams, before.hud, null]);
      if (no === 1) expect.soft([beat, step, seen.names]).toEqual([beat, step, 0]); // 1区を走り終えて番号が付くまで、強さの一覧のほかに、校の名前はどこにもない
    }
    await noProblems(browser, net);
  });
}

// 20（gap の段だけ）：窓の4校も、その差も、抜く向きも同じで、順位だけが違う（前の校と先頭のあいだに、もう1校・2校いる）。
// 窓も含めて、ページの中身が1文字も変わらない＝ 順位は、文字でも番号でも場所でも、まだ分からない。次の段では変わる
for (const [name, way, race] of [['up', 1], ['down', -1], ['snow', 0, 'snow']]) {
  test(`motion relay secret rank ${name}`, async ({ app, browser }) => {
    const net = await open({ app, browser });
    await seekRun(browser);
    const ranks = await browser.evaluate(([dir, snowy]) => {
      const total = (r, n) => r.times.slice(0, n).reduce((a, b) => a + b, 0);
      const four = (s) => { const me = s.findIndex((t) => t.isMine); return [s[0], s[me - 1], s[me], s[me + 1]].map((t) => t?.name); };
      let kept = null;
      window.__findRun((r) => {
        const { no, state, before, after } = r;
        const gain = (before.rank ?? 0) - after.rank;
        if (no < 2 || after.rank < 3 || after.rank > 13 || before.rank < 3 || before.rank > 15) return false;
        if (dir > 0 && gain < 3) return false;
        if (dir < 0 && gain > -1) return false;
        if (snowy && !(no === 4 && state.day.rivals.some((x) => x.accidents.some((a) => a.section === 4)) && Math.abs(gain) >= 3)) return false;
        const [top, ahead] = [after.standings[0], after.standings[after.rank - 2]];
        if (ahead.total - top.total < 4) return false;
        // 窓に出ていない（前も後も）、後ろのほうの校を、先頭と前の校のあいだへ移す
        const seen = new Set([...four(before.standings), ...four(after.standings)]);
        const free = after.standings.slice(after.rank + 1).filter((t) => !seen.has(t.name) && !after.accidents.some((a) => a.section === no && a.name === t.name));
        if (free.length < 2) return false;
        const move = (n) => {
          const s = structuredClone(state);
          free.slice(-n).forEach((t, k) => {
            const rival = s.day.rivals.find((x) => x.name === t.name);
            rival.times[no - 1] += top.total + 1 + k - total(rival, no);
          });
          return s;
        };
        kept = { 'rank 0': state, 'rank 1': move(1), 'rank 2': move(2) };
        return true;
      });
      window.__kept = kept;
      return Object.values(kept).map((s) => { const r = window.__look(s); return { rank: r.after.rank, beats: window.__expected(s), rest: JSON.stringify([four(r.after.standings), r.after.ahead, r.after.behind, r.after.leaderGap]) }; });
    }, [way, Boolean(race)]);
    expect(ranks.map((r) => r.rank)).toEqual([0, 1, 2].map((n) => ranks[0].rank + n));
    expect(new Set(ranks.map((r) => r.rest)).size).toBe(1);
    expect(ranks.every((r) => r.beats.includes('rank'))).toBe(true);
    await browser.emulateMedia(lively);
    const seen = async (beat, step = 0) => {
      const list = [];
      for (const n of [0, 1, 2]) {
        await stopAt(browser, `rank ${n}`, beat, step);
        list.push(await page(browser));
      }
      return new Set(list).size;
    };
    // 晴れの区間のリールの段は、区間順位が出るので、ここでは見ない（区間順位をそろえた state で、上のテストが見る）
    for (const [beat, step] of [['reel', 1], ...(race ? [['reel', 2], ['slip', 0]] : []), ['gap', 0]]) expect.soft([beat, step, await seen(beat, step)]).toEqual([beat, step, 1]);
    expect.soft(await seen('rank')).toBe(3); // 番号は、次の段で出る（見分けられている）
    await noProblems(browser, net);
  });
}

// 21：順位表を押すと「これまで」が開き、主ボタンでもどる。進みも、選んだ声も、見た目も変わらない。1区の前は、押せるものがない
const readLog = (browser) => browser.evaluate(() => {
  const all = (s, root = document) => [...root.querySelectorAll(s)];
  return {
    open: all('#app .sheet .past').length,
    primary: document.querySelector('#app [data-primary]').textContent,
    cells: all('#app .past .cell').map((n) => n.textContent),
    halves: all('#app .past .half-title').map((n) => n.firstChild.textContent),
    rows: all('#app .past-rows .row').map((n) => all('.row-rank, .row-name, .row-gap', n).map((x) => x.textContent).join(' ')),
    slips: all('#app .past-rows .row').filter((n) => n.querySelector('.row-slip')).map((n) => `${n.querySelector('.row-name').textContent} ${n.querySelector('.row-slip').textContent}`).sort(),
  };
});
const wantLog = (browser) => browser.evaluate(() => {
  const { race } = globalThis.Dopa.ui.view();
  const span = (sec) => (sec < 60 ? `${sec}秒` : sec % 60 ? `${Math.floor(sec / 60)}分${sec % 60}秒` : `${sec / 60}分`);
  return {
    open: 1,
    primary: 'とじる',
    cells: race.sections.map((s, i) => s.name + (race.rankHistory[i] === undefined ? '—' : `${race.rankHistory[i]}位`)),
    halves: [['往路', race.legs.out], ['復路', race.legs.back]].map(([n, l]) => `${n} ${l ? `${l.rank}位` : '—'}`),
    rows: race.standings.map((t) => `${t.rank} ${t.name} ${span(t.gapSec)}`),
    slips: race.accidents.filter((a) => a.section === race.runs.length).map((a) => `${a.name} ${a.label} +${span(a.sec)}`).sort(),
  };
});
test('motion relay log', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await browser.evaluate(() => {
    const { engine } = globalThis.Dopa;
    const { states } = window.__raceOf('snow');
    window.__kept = Object.fromEntries(states.slice(1).map((s, i) => [`after ${i}`, s]));
    window.__kept['after 8'] = engine.apply(states[8], engine.actions(states[8])[0]).state;
  });
  const same = () => browser.evaluate(() => globalThis.Dopa.ui.app.state === window.__state);
  for (const media of [lively, calm]) {
    await browser.emulateMedia(media);
    await back(browser, 'after 0');
    await press(browser, 'log'); // 1区の前は、16校の強さだけ
    expect.soft(await browser.evaluate(() => [document.querySelectorAll('#app .sheet .past').length, document.querySelectorAll('#app .sheet .teams.field .row').length])).toEqual([0, 16]);
    for (const [n, call, way] of [[1, null, 'primary'], [3, 'hand1', 'primary'], [4, 'hand2', 'key'], [7, 'hand3', 'primary'], [8, null, 'primary']]) {
      await back(browser, `after ${n}`);
      if (call) await press(browser, call);
      await browser.evaluate(() => { window.__state = globalThis.Dopa.ui.app.state; });
      await forget(browser);
      const before = [await where(browser), await html(browser)];
      for (let twice = 0; twice < 2; twice++) {
        await press(browser, 'log');
        expect.soft(await readLog(browser)).toEqual(await wantLog(browser));
        expect.soft([await where(browser), await same(), await beatNow(browser)]).toEqual([before[0], true, null]);
        await press(browser, 'primary', way);
        expect.soft([await where(browser), await html(browser)]).toEqual(before); // 選んだ声も、そのまま
        expect.soft([await same(), await beats(browser)]).toEqual([true, []]);
      }
      expect((await taps(browser)).map((x) => x.on)).toEqual(['log-open', 'sheet-close', 'log-open', 'sheet-close']);
    }
  }
  // もどってから走ると、選んだ声が渡る
  await back(browser, 'after 3');
  const other = await browser.evaluate(() => { const { choices } = globalThis.Dopa.ui.view().race; const i = choices.findIndex((c) => !c.best); return [`hand${i + 1}`, choices[i].call]; });
  await press(browser, other[0]);
  await press(browser, 'log');
  await press(browser, 'primary');
  await press(browser, 'primary');
  expect.soft(await browser.evaluate(() => { const { runs } = globalThis.Dopa.ui.view().race; return [runs.length, runs.at(-1).call]; })).toEqual([4, other[1]]);
  await noProblems(browser, net);
});

// 21：演出を飛ばしたすぐあとに開いても、主ボタンの「とじる」は 0.4秒 効かない。過ぎれば、1回でもどる
test('motion relay log guard', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await browser.evaluate(() => { window.__kept = { from: window.__raceOf('clear').states[3] }; });
  await browser.emulateMedia(lively);
  await back(browser, 'from');
  await holdAt(browser, 'sash');
  await press(browser, 'primary');
  await setGuard(browser, SLOW);
  await waitBeat(browser, 'sash');
  const after = await where(browser);
  await passGuard(browser);
  const open_ = async () => (await readLog(browser)).open;
  await press(browser, 'teams'); // 飛ばすだけ：札がめくれる所へ
  expect.soft([await beatNow(browser), await open_()]).toEqual(['deal', 0]);
  await passGuard(browser);
  await press(browser, 'log'); // 全部めくれるだけ
  expect.soft([await beatNow(browser), await open_()]).toEqual([null, 0]);
  await press(browser, 'log'); // 開く
  await press(browser, 'primary'); // まだ効かない
  expect.soft([await open_(), await where(browser)]).toEqual([1, after]);
  const t = await taps(browser);
  expect(t.map((x) => x.on)).toEqual(['go', null, 'log-open', 'log-open', 'sheet-close']);
  expect(t[4].from - t[2].from).toBeLessThan(SLOW); // ここで落ちたら、機械が遅い
  await passGuard(browser);
  await press(browser, 'primary'); // もどる
  expect.soft([await open_(), await where(browser)]).toEqual([0, after]);
  await noProblems(browser, net);
});

// 21：「順位表」も「とじる」も、続けて押して余分なことが起きない。「とじる」と「走る」は同じ場所にあるので、
// 2度押しで次の区間が走ると取り返せない（連打よけ。docs/api.md 9節）
test('motion relay log mash', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await browser.evaluate(() => { window.__kept = { from: window.__raceOf('clear').states[3] }; });
  for (const media of [lively, calm]) {
    await browser.emulateMedia(media);
    await back(browser, 'from');
    await setGuard(browser, SLOW);
    await passGuard(browser);
    const at = await where(browser);
    for (let n = 0; n < 3; n++) await press(browser, 'window'); // 窓は押しても何も起きない
    const [x, y] = await browser.evaluate(() => { const r = document.querySelector('#app [data-key="log-open"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    await browser.mouse.move(x, y);
    for (let n = 0; n < 3; n++) { await browser.mouse.down(); await browser.mouse.up(); }
    expect.soft([(await readLog(browser)).open, await where(browser)]).toEqual([1, at]);
    await passGuard(browser);
    await forget(browser);
    await press(browser, 'primary'); // もどる
    await press(browser, 'primary'); // 同じ場所を、すぐもう一度
    const t = await taps(browser);
    expect(t[1].from - t[0].from).toBeLessThan(MS); // ここで落ちたら、機械が遅い
    expect.soft([(await readLog(browser)).open, await where(browser)]).toEqual([0, at]);
  }
  await noProblems(browser, net);
});

// 22：人が1回押すと、待っているあいだも足が動く。声を選んでも、「これまで」を開け閉めしても、次の区間へ進んでも、動きは最初に戻らない。
// 動きを減らす設定では、何も動かない。本番の画面を出ると、印も動きも消える
const readFeet = (browser) => browser.evaluate(async () => {
  const frame = () => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); });
  await frame();
  const root = document.getElementById('app');
  const legs = document.getAnimations().filter((a) => root.contains(a.effect.target) && a.effect.getComputedTiming().iterations === Infinity && a.playState === 'running');
  const mine = legs.find((a) => a.effect.target.closest('.racer[data-mine]') && a.effect.target.matches('.shank'));
  const pose = () => (mine ? getComputedStyle(mine.effect.target).transform : null);
  const first = pose();
  await new Promise((done) => { setTimeout(done, 60); });
  await frame();
  return {
    running: root.getAttribute('data-running'),
    all: document.getAnimations().length,
    count: legs.length,
    legs: new Set(legs.filter((a) => a.effect.target.matches('.shank')).map((a) => a.effect.target.closest('.racer'))).size, // 足が動いている走者の数
    moved: mine ? first !== pose() : null,
    // 足の動きの通し時間（遅れの分を引いたもの）から、ページの時計を引いたもの。動きが最初に戻ると、大きく変わる
    clock: mine ? mine.currentTime - mine.effect.getTiming().delay - document.timeline.currentTime : null,
  };
});
const DRIFT = 150; // 描き直してから、最初のコマが出るまでの遅れとして許す長さ（ミリ秒。足の1周は 640）
test('motion relay feet', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await browser.evaluate(() => { const { ui } = globalThis.Dopa; ui.app.state = window.__raceOf('clear').states[1]; ui.showState(); }); // 朝の2択のない大会の、1区の前
  await browser.emulateMedia(lively);
  expect.soft(await readFeet(browser)).toEqual({ running: null, all: 0, count: 0, legs: 0, moved: null, clock: null }); // まだ1回も押していない
  await browser.evaluate(() => { for (let n = 0; n < 3; n++) document.querySelector('#app [data-primary]').click(); });
  expect.soft((await readFeet(browser)).all).toBe(0); // 人の押しでなければ、動かない（3区を走り終えて、4区の札を選ぶところ）
  await browser.evaluate(() => { globalThis.Dopa.ui.tapGuard.ms = 0; for (const k of ['reel', 'slip', 'gap', 'rank', 'sash', 'sky', 'charge', 'deal']) globalThis.Dopa.ui.motion.ms.race[k] = 100; });
  const others = () => browser.evaluate(() => { // おすすめでない札2枚と、おすすめ
    const { choices } = globalThis.Dopa.ui.view().race;
    return [...choices.filter((c) => !c.best), choices.find((c) => c.best)].map((c) => `hand${choices.indexOf(c) + 1}`);
  });

  const check = async (name, was) => {
    const now = await readFeet(browser);
    expect.soft([name, now.running, now.legs, now.moved]).toEqual([name, 'true', 4, true]);
    if (was) expect.soft([name, Math.abs(now.clock - was.clock) < DRIFT ? '続いている' : now.clock - was.clock]).toEqual([name, '続いている']);
    return now;
  };
  const [one, two, best] = await others();
  await press(browser, one);
  const base = await check('声を選ぶ');
  await browser.evaluate(() => new Promise((done) => { setTimeout(done, 1000); })); // 戻っていれば分かるだけ、時間をおく
  await check('待つ', base);
  for (const [name, place] of [['声を替える', two], ['おすすめに戻す', best], ['もう一度選ぶ', one]]) {
    await press(browser, place);
    await check(name, base);
  }
  await press(browser, 'log');
  await press(browser, 'primary');
  await check('もどる', base);
  await press(browser, 'primary'); // 4区を走る
  await browser.evaluate(() => new Promise((done) => { const look = () => (document.getElementById('app').hasAttribute('data-beat') ? setTimeout(look, 5) : done(true)); look(); }));
  await check('走り終える', base);
  // 動きを減らす設定にすると、次に描いたところから止まる
  const [next, last] = await others();
  await browser.emulateMedia(calm);
  await press(browser, next);
  expect.soft(await readFeet(browser)).toEqual({ running: null, all: 0, count: 0, legs: 0, moved: null, clock: null });
  // 本番を出る
  await browser.emulateMedia(lively);
  await press(browser, last);
  await check('ふつうに戻す', base);
  await browser.evaluate(() => { for (let i = 0; i < 20 && document.getElementById('app').getAttribute('data-screen') === 'race'; i++) document.querySelector('#app [data-primary]').click(); });
  expect.soft(await browser.evaluate(() => { const root = document.getElementById('app'); return [root.getAttribute('data-screen'), root.getAttribute('data-running'), root.getAttribute('style'), document.getAnimations().length]; })).toEqual(['result', null, null, 0]);
  expect.soft([...(await browser.evaluate(() => window.__dopaProblems)), ...net]).toEqual([]);
});

// 22：演出のどの段でも、足は動き続ける。足を止めた校だけは、足が動かない。動きを減らす設定では、押す前も後も、動いているものが0
test('motion relay feet beats', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await browser.evaluate(() => { const { states } = window.__raceOf('snow'); window.__kept = { four: states[4], one: states[1] }; });
  await browser.emulateMedia(calm);
  for (const name of ['four', 'one']) {
    await back(browser, name);
    await press(browser, 'hand1');
    expect.soft((await readFeet(browser)).all).toBe(0);
    await press(browser, 'primary');
    expect.soft((await readFeet(browser)).all).toBe(0);
  }
  await browser.emulateMedia(lively);
  let base = null;
  for (const [beat, step] of [['reel', 0], ['reel', 2], ['slip', 0], ['gap', 0], ['rank', 0], ['sash', 0], ['deal', 0], ['deal', 2]]) {
    await stopAt(browser, 'four', beat, step);
    const now = await readFeet(browser);
    const poses = await browser.evaluate(() => [...document.querySelectorAll('#app .racer:not(.leaving) .fig')].map((n) => n.getAttribute('data-pose')));
    const down = poses.filter((p) => p === 'fall' || p === 'stuck').length;
    expect.soft([beat, step, now.running, down > 0]).toEqual([beat, step, 'true', beat === 'slip']);
    const leaving = beat === 'gap' ? await browser.evaluate(() => document.querySelectorAll('#app .racer.leaving').length) : 0;
    expect.soft([beat, step, now.legs]).toEqual([beat, step, 4 - down + leaving]);
    if (now.clock === null) continue; // 自分の大学が足を止めている段
    base ??= now.clock;
    expect.soft([beat, step, Math.abs(now.clock - base) < DRIFT ? '続いている' : now.clock - base]).toEqual([beat, step, '続いている']);
  }
  // 1区：スタートを待つ16人（息）と、走り出した16人
  await back(browser, 'one');
  const wait = await readFeet(browser);
  expect.soft([wait.running, wait.legs, wait.count > 0]).toEqual(['true', 0, true]);
  await stopAt(browser, 'one', 'reel');
  expect.soft((await readFeet(browser)).legs).toBe(16);
  await noProblems(browser, net);
});

// 22：見本は、開いただけでは（ふつうの設定でも）何も動かない。段で止めた見本も
test('motion relay samples still', async ({ app, browser }) => {
  const net = await guard(browser);
  await browser.emulateMedia(lively);
  const list = loadTargets().filter((t) => t.screen === 'race');
  expect(list.length).toBe(27); // 画面と、26の見本
  for (const t of list) {
    await app.open(t.path.replace('&selftest', ''));
    await waitReady(browser);
    const now = await readFeet(browser);
    expect.soft([t.name, now.running, now.all]).toEqual([t.name, null, 0]);
  }
  expect.soft([...(await browser.evaluate(() => window.__dopaProblems)), ...net]).toEqual([]);
});

// ---- 使えない場所のあるスマホの中継と、襷がつながらない線（T-640 の3〜7。どれもユーザーの iPhone の大きさで見る） ----

const ROAD = 92; // 窓の道の高さの下限（T-640 の1。残りの高さが 424px のときだけ 76。ここの残りは 588px）
const span = (sec) => (sec < 60 ? `${sec}秒` : sec % 60 ? `${Math.floor(sec / 60)}分${sec % 60}秒` : `${sec / 60}分`);
const BODY = 36; // 走っている人の、頭から足までの高さの下限（自己テストの「走る姿が」と同じ。倒れている段では見ない）

// 自分の走者が、本当に見えているか。頭から足までの絵の、どの点でも、いちばん手前にあるのが自分の走者か（雨と雪は透けるので除く）を、2px おきに見る。
// 見えるはずの点：ほかのものを全部消して、窓の切り取りも外したときに、自分の走者に当たる点。画面は書き換える前に戻すので、絵は変わらない。
// 返すもの：{ road: 道の高さ, tall: 絵の高さ, points: 見えるはずの点の数, hidden: 隠れている点の数（隠しているもの → 数）, faint: 薄いか }。窓がなければ null
const seeMine = (browser) => browser.evaluate(() => {
  const road = document.querySelector('#app .road');
  if (!road) return null;
  const fig = road.querySelector('.racer[data-mine] .fig-body');
  const rects = [...fig.querySelectorAll('path, ellipse')].map((n) => n.getBoundingClientRect());
  const [left, top, right, bottom] = [Math.min(...rects.map((r) => r.left)), Math.min(...rects.map((r) => r.top)), Math.max(...rects.map((r) => r.right)), Math.max(...rects.map((r) => r.bottom))];
  const sheet = document.head.appendChild(document.createElement('style'));
  sheet.textContent = `#app, #app * { pointer-events: auto !important; visibility: hidden !important; }
    #app .road, #app .racers { overflow: visible !important; }
    #app .racer[data-mine] .fig-body, #app .racer[data-mine] .fig-body * { visibility: visible !important; }`;
  const points = [];
  for (let y = top + 0.5; y < bottom; y += 2) for (let x = left + 0.5; x < right; x += 2) if (fig.contains(document.elementFromPoint(x, y))) points.push([x, y]);
  sheet.textContent = '#app, #app * { pointer-events: auto !important; }';
  // そこを塗っていないもの（透ける入れ物と、雨・雪と、まだ現れていないもの）
  const opacity = (n) => { let all = 1; for (let k = n; k; k = k.parentElement) all *= Number(getComputedStyle(k).opacity); return all; };
  const clear = (n) => {
    if (n.closest('.sky-fall') || n.matches('svg') || opacity(n) === 0) return true;
    if (n.closest('svg')) return false;
    const { backgroundColor, backgroundImage } = getComputedStyle(n);
    const inked = [...n.childNodes].some((c) => c.nodeType === 3 && c.nodeValue.trim());
    return !inked && backgroundImage === 'none' && /^rgba\(.*, 0\)$|^transparent$/.test(backgroundColor);
  };
  const hidden = {};
  for (const [x, y] of points) {
    const front = document.elementsFromPoint(x, y).find((n) => fig.contains(n) || !clear(n));
    if (fig.contains(front ?? null)) continue;
    const by = front ? (front.closest('.racer, .pin, .teams, .relay, .calling, .foot') ?? front) : null;
    const name = by ? by.getAttribute('class') || by.tagName : '窓の外';
    hidden[name] = (hidden[name] ?? 0) + 1;
  }
  sheet.remove();
  const ys = points.map((p) => p[1]);
  return { road: road.getBoundingClientRect().height, tall: points.length ? Math.max(...ys) - Math.min(...ys) + 1 : 0, points: points.length, hidden, faint: opacity(fig) < 0.99 };
});

// 1回のスピンのあいだ、窓の道の高さが変わらず、自分の走者が、頭から足まで隠れずに見えている（T-640 の1・7）。
// 1区・2区（晴れ）と、雪の4区（段が全部そろい、自分の走者も転ぶ）。4区のあとの天候の発表には、窓がない。
// ただし gap の段の途中だけは、すれ違うほかの校の走者と札が、一瞬だけ手前を通ってよい（抜かれるのを見せる動き）。
// 100ミリ秒おきに見て、重なっているのは1回まで。転んで何校にも抜かれる雪の4区だけは、2回まで（2校が続けて前を通る。PO が認めた。2026-12-26）
// はじめに、既定の長さの演出をそのまま流して、全部のコマの高さを記録する。次に、段ごとに止めて、走者を見る
for (const [no, race] of [[1, 'clear'], [2, 'clear'], [4, 'snow']]) {
  test(`motion relay notched view ${no}`, async ({ app, browser }) => {
    await setDevice(browser, NOTCHED);
    const net = await open({ app, browser });
    expect((await readInsets(browser))[0]).toBe(NOTCHED.top);
    await browser.evaluate(([r, n]) => { window.__kept = { from: window.__raceOf(r).states[n] }; }, [race, no]);
    await browser.emulateMedia(lively);

    // 流す。コマごとの、段と道の高さ
    await back(browser, 'from');
    const list = await expected(browser);
    const still = await seeMine(browser);
    await browser.evaluate(() => {
      window.__frames = [];
      const look = () => {
        if (!window.__frames) return;
        const road = document.querySelector('#app .road');
        window.__frames.push([document.getElementById('app').getAttribute('data-beat'), road && road.getBoundingClientRect().height]);
        requestAnimationFrame(look);
      };
      look();
    });
    await press(browser, 'primary');
    await waitEnd(browser);
    const frames = await browser.evaluate(async () => {
      await new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); });
      const all = window.__frames;
      window.__frames = null;
      return all;
    });
    expect.soft([...new Set(frames.map(([beat]) => beat))]).toEqual([null, ...list]); // どの段のコマも記録できている（最後の null は、はじめと同じ値）
    expect.soft(frames.filter(([beat, tall]) => tall === null && beat !== 'sky')).toEqual([]);
    const heights = frames.map(([, tall]) => tall).filter((x) => x !== null);
    expect.soft(Math.max(...heights) - Math.min(...heights)).toBeLessThan(0.5);
    expect.soft(Math.min(...heights)).toBeGreaterThanOrEqual(ROAD);

    // 段ごとに見る。1回で終わる動きは、100ミリ秒おきと、終わりの形で
    const crossed = []; // すれ違うほかの校が、手前に重なっていた所
    const check = (at, now, { down = false, passing = false } = {}) => {
      console.log(`motion relay notched view ${no}: ${at} 道 ${now.road}px、走者 ${Math.round(now.tall)}px、隠れた点 ${JSON.stringify(now.hidden)}/${now.points}`);
      const by = Object.entries(now.hidden).filter(([name]) => !passing || !/^(racer|pin)/.test(name));
      expect.soft([at, Math.abs(now.road - still.road) < 0.5, by, now.faint]).toEqual([at, true, [], false]);
      if (Object.keys(now.hidden).length) crossed.push(at);
      if (!down) expect.soft([at, now.tall >= BODY]).toEqual([at, true]);
      expect.soft(now.points).toBeGreaterThan(100); // 点を拾えている
    };
    check('待っているあいだ', still);
    for (const [beat, step] of list.filter((b) => b !== 'sky').flatMap((b) => (b === 'reel' ? [[b, 0], [b, 1], [b, 2]] : [[b, 0]]))) {
      await stopAt(browser, 'from', beat, step);
      const pose = await browser.evaluate(() => document.querySelector('#app .racer[data-mine] .fig').getAttribute('data-pose'));
      for (const to of [0, 100, 200, 300, 400, 500, 'end']) {
        await wind(browser, to);
        check(`${beat}${step} ${to}`, await seeMine(browser), { down: pose === 'fall' || pose === 'stuck', passing: beat === 'gap' && to > 0 }); // 'end' > 0 は false
      }
    }
    await browser.evaluate(() => globalThis.Dopa.ui.motion.finish());
    check('終わったあと', await seeMine(browser));
    expect.soft(crossed.slice(no === 4 ? 2 : 1)).toEqual([]);
    await noProblems(browser, net);
  });
}

// 襷がつながらない線（T-640 の6、T-641 の13、T-647 の1〜3）。出ているはずのものは、決まりから数え直す（support.mjs の installLine）。
// 線の近くの場面が出るように、分の数をテストの中だけ小さくする（画面は view から作るだけなので、数を替えても同じに動く）
const HANDOFF = [150, 240]; // 一斉スタート・繰り上げ（秒）
// 結果が出る段（rank。順位が変わらない回は、その次の sash）より前に、線の場所・超えた校・並び・線の文字・「あと」・「襷がつながらない」・一斉スタートが、
// 新しい値に変わらない（T-640 の6）。変わらないことが偶然でないように、線の場所が変わる回を選ぶ。5・6・7区のそれぞれと、順位の動き方と、途切れる回
const LINES = {
  five: (r) => r.no === 5,
  six: (r) => r.no === 6 && r.before.rank !== r.after.rank,
  seven: (r) => r.no === 7,
  up: (r) => r.before.rank > r.after.rank,
  down: (r) => r.before.rank < r.after.rank,
  same: (r) => r.before.rank === r.after.rank,
  lost: (r) => r.no !== 5 && !r.before.nextHandoffLost && r.after.nextHandoffLost,
};
for (const [name, look] of Object.entries(LINES)) {
  test(`motion relay line secret ${name}`, async ({ app, browser }) => {
    await setDevice(browser, NOTCHED);
    const net = await open({ app, browser });
    await setHandoff(browser, ...HANDOFF);
    await installLine(browser);
    await seekRun(browser);
    const run = await browser.evaluate((src) => {
      const pick = Function(`return (${src})`)(); // eslint-disable-line no-new-func
      const { engine } = globalThis.Dopa;
      let ends = null;
      const { state, no, before, after } = window.__findRun((r) => {
        if (![5, 6, 7].includes(r.no) || !pick(r)) return false;
        const next = engine.apply(r.state, window.__next(r.state)).state;
        ends = [window.__line(r.state), window.__line(next)];
        return r.no === 7 || ends[0].at !== ends[1].at; // 7区のあとは、線そのものがなくなる
      });
      window.__kept = { from: state };
      const [was, last] = ends.map(({ lost, ...rest }) => rest);
      return { no, rank: [before.rank, after.rank], lost: after.nextHandoffLost, was, last };
    }, String(look));
    const { was, last } = run;
    await browser.emulateMedia(lively);
    await back(browser, 'from');
    expect.soft(await readLine(browser)).toEqual(was);
    const list = await expected(browser);
    const turn = list.indexOf(list.includes('rank') ? 'rank' : 'sash');
    const mid = [];
    for (const [i, beat] of list.entries()) {
      for (const step of beat === 'reel' ? [0, 1, 2] : [0]) {
        await stopAt(browser, 'from', beat, step);
        const seen = await readLine(browser);
        const { hurry: _h, late, warn, mass, cut, ...board } = seen;
        if (SHOWN.includes(beat)) { // 札がめくれるときは、もう次の区間の線
          expect.soft([beat, seen.rows, seen.at, seen.over, seen.cut]).toEqual([beat, last.rows, last.at, last.over, last.cut]); // 赤い字の知らせは、めくれ終わってから
          continue;
        }
        if (i >= turn) { // 順位表は新しい。線は、走った区間の襷渡しで数えているあいだ、まだある
          expect.soft([beat, board.rows, cut !== null]).toEqual([beat, last.rows, true]);
          mid.push(`${beat} ${board.at}校「${cut}」`);
          continue;
        }
        // 順位表と線は、走る前のまま（「あと○秒で」とは、もう言わない）。「あと」と、途切れた知らせは、どこにもない
        expect.soft([beat, step, board]).toEqual([beat, step, { rows: was.rows, at: was.at, over: was.over, head: was.head }]);
        if (!was.cut.startsWith('あと')) expect.soft([beat, step, cut]).toEqual([beat, step, was.cut]);
        expect.soft([beat, step, late, warn, mass]).toEqual([beat, step, null, null, null]);
        const text = await browser.evaluate(() => document.getElementById('app').outerHTML);
        for (const word of [last.hurry ? /^あと.+で/.exec(last.cut)[0] : null, '繰り上げ'].filter((w) => w && !was.cut.startsWith(w))) expect.soft([beat, step, word, text.includes(word)]).toEqual([beat, step, word, false]);
      }
    }
    await browser.evaluate(() => globalThis.Dopa.ui.motion.finish());
    expect.soft(await readLine(browser)).toEqual(last);
    if (name === 'lost') expect.soft(last.late).toContain('襷がつながらない');
    console.log(`motion relay line secret ${name}: ${run.no}区 ${run.rank.join('位→')}位、線の上 ${was.at}校→（${mid.join('、')}）→${last.at}校、${was.cut}→${last.cut}／${last.late}`);
    await noProblems(browser, net);
  });
}

// T-639 の9の2（H-024）：自分の大学の襷が途切れた回。次の走者に替わる段（sash）までは、走っている人の襷のまま（母校の色か、もう白か）で、替わった所から白い。
// 途切れる演出は、左が母校の色、右が白。そのあとは、最後の区間まで、どの段でも、もう母校の色には戻らない。3つの中継所のどれで初めて途切れた大会でも
for (const no of [5, 6, 7]) {
  test(`motion relay spare ${no}`, async ({ app, browser }) => {
    const net = await open({ app, browser });
    await setHandoff(browser, 60, 90); // 途切れる場面が出るように、分の数を小さくする
    await browser.evaluate((n) => {
      const { engine } = globalThis.Dopa;
      const lost = (s) => engine.view(s).race.handoffsLost;
      const { states } = window.__findRace((y) => !lost(y.states[n]).length && lost(engine.apply(y.states[n], window.__next(y.states[n])).state).length === 1);
      window.__kept = Object.fromEntries(states.slice(1).map((s, i) => [`before ${i + 1}`, s]));
    }, no);
    await browser.emulateMedia(lively);
    const want = (section) => (section > no ? '白' : '母校');
    const same = async (at, section) => {
      const now = await readSash(browser);
      if (now) expect.soft([at, now]).toEqual([at, { mine: want(section), others: 0 }]); // 天候の発表の段には、窓がない
    };
    let seen = 0;
    for (let k = no - 1; k <= COUNT; k++) {
      await back(browser, `before ${k}`);
      await same(`${k}区の前`, k);
      for (const beat of await expected(browser)) {
        await stopAt(browser, `before ${k}`, beat);
        const over = ['sash', 'sky', ...SHOWN].includes(beat); // 襷が渡ったあと
        await same(`${k}区 ${beat}`, over ? k + 1 : k);
        if (beat === 'sash') {
          const bands = await browser.evaluate(() => [...document.querySelectorAll('#app .baton-band')].map((n) => getComputedStyle(n).backgroundColor));
          const own = await browser.evaluate(() => { // 母校の襷の色。上の帯の襷は、紺だけ、暗い地で見えるように明るくしてあるので、比べる見本にしない
            const probe = document.body.appendChild(document.createElement('span'));
            probe.setAttribute('data-sash', globalThis.Dopa.ui.view().school.color);
            probe.style.color = 'var(--sash)';
            const { color } = getComputedStyle(probe);
            probe.remove();
            return color;
          });
          const lost = await browser.evaluate(() => globalThis.Dopa.ui.view().race.nextHandoffLost);
          const white = 'rgb(255, 255, 255)';
          expect.soft([k, lost, bands]).toEqual([k, k === no || lost, lost ? [k > no ? white : own, white] : [k > no ? white : own]]); // 途切れたあとに渡るのは、予備の白い襷
          seen += lost;
        }
      }
      await browser.evaluate(() => globalThis.Dopa.ui.motion.finish());
      await same(`${k}区のあと`, Math.min(k + 1, COUNT));
    }
    console.log(`motion relay spare ${no}: ${no}区のあとで途切れた大会。途切れた中継所 ${seen}`);
    expect(seen).toBeGreaterThan(0);
    await noProblems(browser, net);
  });
}

// T-647 の1：往路の4区間は、走る前も、演出のどの段でも、「これまで」でも、線も「あと」も途切れた知らせも出ない（1区のあとから、線の秒数を超えている大会で）。
// 5〜7区の前には線が出る。8区の前と、8区の演出のあいだと、走り終えたあとは、線も「あと」も出ない
test('motion relay line legs', async ({ app, browser }) => {
  await setDevice(browser, NOTCHED);
  const net = await open({ app, browser });
  await setHandoff(browser, 40, 60);
  await installLine(browser);
  await browser.evaluate((limit) => {
    const { engine } = globalThis.Dopa;
    const { states } = window.__findRace((y) => [2, 3, 4, 5].every((n) => { const s = engine.view(y.states[n]).race.standings; return s.find((t) => t.isMine).gapSec >= limit; })
      && !engine.view(engine.apply(y.states[7], window.__next(y.states[7])).state).race.nextHandoffLost);
    window.__kept = Object.fromEntries(states.slice(1).map((s, i) => [`before ${i + 1}`, s]));
  }, 60);
  await browser.emulateMedia(lively);
  const told = () => browser.evaluate(() => /線まで|あと|つながらない|繰り上げ|一斉/.exec(document.getElementById('app').textContent.replace(/引き直す（あと\d回）/, ''))?.[0] ?? null);
  const none = async (at) => {
    const { cut, at: line, over, late, mass } = await readLine(browser);
    expect.soft([at, cut, line, over, late, mass, await told()]).toEqual([at, null, null, 0, null, null, null]);
  };
  for (let no = 1; no <= COUNT; no++) {
    await back(browser, `before ${no}`);
    const quiet = no <= 4 || no === 8;
    const line = await readLine(browser);
    if (quiet) await none(`${no}区の前`);
    else expect.soft([no, line]).toEqual([no, await wantLine(browser)]);
    expect.soft([no, line.at !== null]).toEqual([no, !quiet]);
    if (!quiet) continue;
    if (no > 1) {
      await press(browser, 'log');
      expect.soft((await readLog(browser)).open).toBe(1);
      await none(`${no}区の前の「これまで」`);
    }
    for (const beat of await expected(browser)) {
      await stopAt(browser, `before ${no}`, beat);
      if (no !== 4 || !SHOWN.includes(beat)) await none(`${no}区 ${beat}`); // 4区のあとで5区の札がめくれるときは、もう線が出る
    }
    await browser.evaluate(() => globalThis.Dopa.ui.motion.finish());
    if (no !== 4) await none(`${no}区のあと`);
    else expect.soft(await readLine(browser)).toEqual(await wantLine(browser)); // 5区の前には、出る
  }
  await noProblems(browser, net);
});

// ---- 本番の声の札（T-641 の5、T-649） ----

// 声が効いた秒は、gap の段（先頭との差が動く）を過ぎるまで、文字にも属性にも出ない。過ぎたら出て、演出のあとも、動きを減らす設定でも同じ。
// 1・4・5・8区と、速くなった回・裏目の回・同じだった回で見る。はじめの値は、選んだ声と、エンジンの run.callSec
test('motion relay call effect', async ({ app, browser }) => {
  const net = await open({ app, browser });
  const cases = await browser.evaluate(() => {
    const { engine } = globalThis.Dopa;
    const want = Object.fromEntries([1, 4, 5, 8].flatMap((no) => [[`${no} 速い`, null], [`${no} 裏目`, null]]));
    want['同じ'] = null;
    window.__kept = {};
    window.__findRace((y) => {
      for (const no of [1, 4, 5, 8]) {
        const state = y.states[no];
        engine.view(state).race.choices.forEach(({ call, label }, i) => {
          const run = engine.view(engine.apply(state, { type: 'run', call }).state).race.runs.at(-1);
          const name = run.callSec === 0 ? '同じ' : `${no} ${run.callSec < 0 ? '速い' : '裏目'}`;
          if (want[name] || run.like) return; // 天候に強い人の1文が並ぶ回は、文が短くなる（race.e2e.mjs が見る）
          want[name] = { no, pick: `hand${i + 1}`, label, sec: run.callSec };
          window.__kept[name] = state;
        });
      }
      return Object.values(want).every(Boolean);
    });
    return want;
  });
  const effect = () => browser.evaluate(() => { // 結果を見る時は、窓の下に。選ぶ時は、「順位表を見る」の板に（窓の下は、短い形）
    const n = document.querySelector('#app .live .middle') ? document.querySelector('#app .effect') : globalThis.Dopa.ui.findScreen('race').sheet({ log: true }).body.filter(Boolean)[0].querySelector('.effect');
    return n && n.textContent;
  });
  const told = () => browser.evaluate(() => /速くなった|裏目|おそくなった|声がなくても|effect/.exec(document.getElementById('app').outerHTML)?.[0] ?? null);
  for (const [name, { no, pick, label, sec }] of Object.entries(cases)) {
    const last = sec === 0 ? '声がなくても同じだった' : sec < 0 ? `「${label}」で ${span(-sec)}速くなった` : `「${label}」が裏目。${span(sec)}おそくなった`;
    await browser.emulateMedia(lively);
    await back(browser, name);
    const list = await expected(browser, pick);
    expect(list.indexOf('gap')).toBeGreaterThan(0);
    for (const [i, beat] of list.entries()) {
      for (const step of beat === 'reel' ? [0, 1, 2] : [0]) {
        await back(browser, name);
        await holdAt(browser, beat, step);
        await press(browser, pick);
        await press(browser, 'primary');
        await waitStep(browser, beat, step);
        if (i <= list.indexOf('gap')) expect.soft([name, beat, step, await told()]).toEqual([name, beat, step, null]);
        else if (beat !== 'sky') expect.soft([name, beat, await effect()]).toEqual([name, beat, last]); // 天候の発表の段には、下の帯がない
      }
    }
    await browser.evaluate(() => globalThis.Dopa.ui.motion.finish());
    expect.soft([name, await effect()]).toEqual([name, last]);
    await browser.emulateMedia(calm);
    await back(browser, name);
    await press(browser, pick);
    await press(browser, 'primary');
    expect.soft([name, await effect()]).toEqual([name, last]);
    console.log(`motion relay call effect ${name}: ${no}区 ${last}`);
  }
  await noProblems(browser, net);
});

// 窓の道と主ボタンの場所と高さが、選ぶ時も、結果を見る時も、1コマも動かない（8区間を、既定の長さの演出のまま、続けて走る）。
// 主ボタンは、指で押し込んでいるあいだのコマだけ、見た目が2px 沈む（ボタンの決まり）ので数えない。
// 結果を見る時（走り始めから襷を渡すまで）は、札も緑の帯もなく、台と順位表が、8区間とも同じ場所にある（D-076）。
// 次の区間の札は、同じ場所でめくれる（札の場所は、めくれる動きの形ではなく、置き場所で見る）
for (const [name, device] of Object.entries(STILL)) {
  test(`motion relay still ${name}`, async ({ app, browser }) => {
    await setDevice(browser, device);
    const net = await open({ app, browser });
    expect((await readInsets(browser))[0]).toBe(device.top ?? 0);
    await browser.evaluate(() => {
      window.__kept = { from: window.__raceOf('snow').states[1] };
      const box = (s) => [...document.querySelectorAll(`#app ${s}`)].map((n) => { const r = n.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((x) => Math.round(x * 2) / 2).join(' '); }).join('｜');
      // 置き場所（めくれる動きの transform を含まない）
      const spot = (n) => { let [x, y] = [0, 0]; for (let k = n; k; k = k.offsetParent) { x += k.offsetLeft; y += k.offsetTop; } return [x, y, n.offsetWidth, n.offsetHeight].join(' '); };
      const spots = (s) => [...document.querySelectorAll(`#app ${s}`)].map(spot).join('｜');
      window.__boxes = () => ({ road: box('.road'), relay: box('.relay'), cards: ['.opt', '.next-up', '.change', '.calling .ask'].map(spots).join('／'), teams: spots('.teams'), machine: spots('.machine'), primary: box('[data-primary]'), picked: [...document.querySelectorAll('#app .opt input:checked')].map((n) => n.value).join() });
    });
    await browser.emulateMedia(lively);
    await back(browser, 'from');
    let first = null;
    let result = null; // 結果を見る時の、最初のコマ
    for (let no = 1; no <= COUNT; no++) {
      const list = await expected(browser);
      const was = await browser.evaluate(() => window.__boxes());
      first ??= was;
      expect.soft([no, was.road, was.primary, was.cards]).toEqual([no, first.road, first.primary, first.cards]);
      await forget(browser);
      await browser.evaluate(() => {
        window.__frames = [];
        const look = () => {
          if (!window.__frames) return;
          window.__frames.push({ beat: document.getElementById('app').getAttribute('data-beat'), down: Boolean(document.querySelector('#app [data-primary]:active')), ...window.__boxes() });
          requestAnimationFrame(look);
        };
        look();
      });
      await press(browser, 'primary');
      await waitEnd(browser);
      const frames = await browser.evaluate(async () => {
        await new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); });
        const all = window.__frames;
        window.__frames = null;
        return all;
      });
      expect.soft([no, [...new Set(frames.map((f) => f.beat))]]).toEqual([no, [null, ...list]]); // どの段のコマも記録できている
      const moved = new Set();
      for (const f of frames) {
        const running = f.beat !== null && !['sky', ...SHOWN].includes(f.beat);
        if (f.beat !== 'sky' && f.road !== was.road) moved.add(`${f.beat} 道 ${was.road}→${f.road}`); // 天候の発表には、窓がない
        if (!f.down && f.primary !== was.primary) moved.add(`${f.beat} 主ボタン ${was.primary}→${f.primary}`);
        if (SHOWN.includes(f.beat) && (f.cards !== was.cards || f.picked !== '')) moved.add(`${f.beat} めくれる札 ${was.cards}→${f.picked} ${f.cards}`);
        if (running) { // 結果を見る時の、台と順位表
          result ??= f;
          for (const key of ['machine', 'teams']) if (f[key] !== result[key]) moved.add(`${f.beat} ${key} ${result[key]}→${f[key]}`);
          if (f.picked !== '') moved.add(`${f.beat} 選ぶ物が出ている`);
        }
      }
      expect.soft([no, [...moved]]).toEqual([no, []]);
    }
    await noProblems(browser, net);
  });
}

// 練習も同じ（T-639 の15、D-049）：3回とも、既定の長さの演出のあいだ、台・結果の表・夏の札・一覧・主ボタンの場所と高さが、1コマも動かない。
// 台と主ボタンは、押す前も、終わったあとも同じ場所。ほかは、終わると、夏の札が出る・なくなるので、そこで1回だけ動く
for (const [name, device] of Object.entries(STILL)) {
  test(`motion train still ${name}`, async ({ app, browser }) => {
    await setDevice(browser, device);
    const net = await open({ app, browser }, TRAIN);
    expect((await readInsets(browser))[0]).toBe(device.top ?? 0);
    await browser.evaluate(() => {
      const year = window.__findYear((y) => y.roads[0] === 'reel dopa open awake' && /huge/.test(y.roads.slice(1, 3).join()));
      window.__kept = { from: year.states[0] };
      const box = (s) => [...document.querySelectorAll(`#app ${s}`)].map((n) => { const r = n.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((x) => Math.round(x * 2) / 2).join(' '); }).join('｜');
      window.__boxes = () => ({ machine: box('.machine'), table: box('.growth-line'), note: box('.look.extra'), primary: box('[data-primary]') });
    });
    await browser.emulateMedia(lively);
    await back(browser, 'from');
    const first = await browser.evaluate(() => window.__boxes());
    // 12人のカードの全部と主ボタンが、送らずに見える
    expect.soft(await browser.evaluate(() => { const foot = document.querySelector('#app .foot').getBoundingClientRect(); return [[...document.querySelectorAll('#app [data-key^="member-"]')].every((n) => n.getBoundingClientRect().bottom <= foot.top), scrollY]; })).toEqual([true, 0]);
    for (const index of [1, 2, 3]) {
      await ready(browser);
      await passGuard(browser);
      const list = await expected(browser);
      await forget(browser);
      await browser.evaluate(() => {
        window.__frames = [];
        const look = () => {
          if (!window.__frames) return;
          window.__frames.push({ beat: document.getElementById('app').getAttribute('data-beat'), down: Boolean(document.querySelector('#app [data-primary]:active')), ...window.__boxes() });
          requestAnimationFrame(look);
        };
        look();
      });
      await press(browser, 'primary');
      await waitEnd(browser);
      const frames = await browser.evaluate(async () => {
        await new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); });
        const all = window.__frames;
        window.__frames = null;
        return all;
      });
      expect.soft([index, [...new Set(frames.map((f) => f.beat))]]).toEqual([index, [null, ...list]]);
      const moved = new Set();
      const running = frames.find((f) => f.beat !== null); // 押すと、個人メニューが、結果に替わる。そこから終わるまでは、動かない
      for (const f of frames) {
        for (const key of ['machine', 'table', 'note', 'primary']) {
          if (key === 'primary' && f.down) continue; // 押し込んでいるあいだだけ、2px 沈む
          const always = key === 'primary'; // 主ボタンは、押す前も、終わったあとも、次の回も、同じ場所
          if (!always && f.beat === null) continue; // 押す前は、個人メニュー
          const want = always ? first[key] : running[key];
          if (f[key] !== want) moved.add(`${f.beat} ${key} ${want}→${f[key]}`);
        }
      }
      expect.soft([index, [...moved].slice(0, 4)]).toEqual([index, []]);
      await passGuard(browser);
    }
    await noProblems(browser, net);
  });
}

// 1回のスピンで走るのは1区間だけ（次の区間が勝手に走らない）。演出が終わったあと、押さずに置いても、終わるまでのあいだに続けて押しても
test('motion relay notched one spin', async ({ app, browser }) => {
  await setDevice(browser, NOTCHED);
  const net = await open({ app, browser });
  await browser.evaluate(() => { window.__kept = Object.fromEntries(window.__raceOf('snow').states.map((s, i) => [`before ${i}`, s])); });
  const ran = () => browser.evaluate(() => globalThis.Dopa.ui.view().race.runs.length);
  const rest = (ms) => browser.evaluate((t) => new Promise((done) => { setTimeout(done, t); }), ms);
  for (const [media, sections] of [[lively, [1, 4]], [calm, [2, 5]]]) {
    await browser.emulateMedia(media);
    for (const no of sections) {
      for (const times of [1, 3]) {
        await back(browser, `before ${no}`);
        await setGuard(browser, SLOW);
        await passGuard(browser);
        await forget(browser);
        for (let n = 0; n < times; n++) await press(browser, 'primary');
        const t = await taps(browser);
        expect(t.map((x) => x.on)).toEqual(Array(times).fill('go'));
        expect(t.at(-1).from - t[0].from).toBeLessThan(SLOW); // ここで落ちたら、機械が遅い
        expect.soft([no, times, await ran()]).toEqual([no, times, no]);
        await waitBeat(browser, null);
        await rest(SLOW + 100); // 止めた押しが、間のあとで効くこともない
        expect.soft([no, times, await ran(), await beatNow(browser)]).toEqual([no, times, no, null]);
      }
    }
  }
  await noProblems(browser, net);
});
