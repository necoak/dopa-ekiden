// 【動き】の完了条件のテスト：本番の画面（docs/backlog.md の T-204 の3〜5、T-403 の4、T-627 の1〜6、T-637 の6・9、T-641 の1〜3・5・10、T-647 の1〜3・5、T-639 の9の2。持ち主：e2e）
// タイトルから入り、本物の操作（tap）で進める。声が渡ったか、何区間走ったかは、エンジンの見せる値（ui.view()）で確かめる
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { PAGE, appHtml, guard, installLine, noTapGuard, readLine, readRoads, readSash, setHandoff, useSeed, waitReady, wantLine } from './support.mjs';

const PRIMARY = '#app [data-primary]';
const COUNT = 8; // 区間の数
const ASK = [4, 5, 8]; // 声を聞く区間（企画書5節、D-050）
const CARDS = ['push', 'none', 'calm']; // 3枚の札。左から
const LABEL = { push: '「行け！」でスピン', none: '声なしでスピン', calm: '「落ち着け」でスピン' };

const spin = (browser) => browser.locator(PRIMARY).tap();
const call = (browser, key) => browser.locator(`#app [data-key="call-${key}"]`).tap();

// 画面の様子。places：主ボタンと、あれば声の札3枚の場所（左・上・右・下）
const read = (browser) => browser.evaluate(() => {
  const app = document.getElementById('app');
  const text = (s) => { const n = app.querySelector(s); return n ? n.textContent : null; };
  const cards = [...app.querySelectorAll('.pick')];
  const input = (n) => n.querySelector('input');
  const keyOf = (n) => input(n).getAttribute('data-key').replace('call-', '');
  const place = (n) => { const r = n.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round).join(); };
  const v = globalThis.Dopa.ui.view();
  const best = v.race.choices.find((c) => c.best);
  return {
    screen: app.getAttribute('data-screen'),
    phase: v.phase,
    ran: v.race.runs.map((x) => `${x.section} ${x.call}`),
    remains: app.textContent.includes('残り'), // 声の「残り」は、どこにもない（T-641 の1）
    band: ['.band-no', '.band-trait', '.band-day', '.view-band .sky-chip'].map(text), // 窓の帯：いまの区間の番号・性格・日・天候
    machine: text('.machine .strip'), // 台の帯：台に出ている役の区間
    out: text('.report-leg'), // 往路の順位
    weather: v.race.weather,
    legs: v.race.legs,
    ask: v.race.ask,
    effect: text('.effect'), // 声が効いた秒
    callSec: v.race.runs.at(-1)?.callSec ?? null,
    primary: text('[data-primary]'),
    cards: cards.map(keyOf),
    picked: cards.filter((n) => input(n).checked).map(keyOf).join(),
    best: [cards.filter((n) => n.hasAttribute('data-best')).map(keyOf).join(), best ? best.call ?? 'none' : ''], // [画面の札の印, view のおすすめ]
    figures: cards.map((n) => [...n.querySelectorAll('.pick-figure')].map((f) => f.textContent)),
    want: v.race.choices.map((c) => [c.pass === null ? null : `前を抜く${c.pass}%`, c.passed === null ? null : `抜かれる${c.passed}%`, c.slip === null ? null : `転倒${c.slip}%`].filter(Boolean)),
    reason: text('.pick-reason'),
    places: { primary: place(app.querySelector('[data-primary]')), cards: cards.map(place).join(' ') },
  };
});

// タイトルから本番の1区の前まで進む。want：最初の大会の区間エントリー（readRoads の entries）で道を選ぶとき
async function enter({ app, screen, browser }, want = () => true) {
  const net = await guard(browser);
  await app.open(PAGE);
  await waitReady(browser);
  await noTapGuard(browser);
  const road = (await readRoads(browser)).find((r) => r.phases.includes('race') && want(r.entries[0]));
  expect(road).toBeDefined();
  await useSeed(browser, road.seed);
  await screen.getByRole('button', '通常ではじめる').tap();
  await browser.locator(PRIMARY).tap();
  for (let i = 0; i < 80; i++) {
    const at = await browser.evaluate(() => document.getElementById('app').getAttribute('data-screen'));
    if (at === 'race') break;
    await browser.locator(PRIMARY).tap();
  }
  const start = await read(browser);
  expect(start.screen).toBe('race');
  expect(start.phase).toBe('race');
  expect(start.ran).toEqual([]);
  return { net, start };
}
const noProblems = async (browser, net) => expect.soft([...(await browser.evaluate(() => window.__dopaProblems)), ...net]).toEqual([]);

// T-641 の1〜3・5・10：1〜3区は、スピンだけで進む（1区間1タップ）。4区・5区・8区の前だけ、3枚の札が出て、おすすめの1枚がはじめから選ばれている。
// 札は選ぶだけ（走らない・ほかは変わらない）。主ボタンの言葉で、選んだ声が分かる。走ると、選んだ声が渡り、効いた秒が下の帯に出る
const span = (sec) => (sec < 60 ? `${sec}秒` : sec % 60 ? `${Math.floor(sec / 60)}分${sec % 60}秒` : `${sec / 60}分`);
const effectOf = (key, sec) => {
  if (key === 'none') return null;
  if (sec === 0) return '声がなくても同じだった';
  const name = { push: '「行け！」', calm: '「落ち着け」' }[key];
  return sec < 0 ? `${name}で ${span(-sec)}速くなった` : `${name}が裏目。${span(sec)}おそくなった`;
};
// no 区の前の画面：札があるのは聞く区間だけ
const checkAsk = (now, no) => {
  const asks = ASK.includes(no);
  expect.soft([no, now.ask, now.cards, now.remains]).toEqual([no, asks, asks ? CARDS : [], false]);
  expect.soft(now.figures).toEqual(asks ? now.want : []);
  if (!asks) expect.soft([no, now.picked, now.primary, now.reason, now.best]).toEqual([no, '', 'スピン', null, ['', '']]);
  else {
    expect.soft([no, now.best[0], now.primary]).toEqual([no, now.best[1], LABEL[now.picked]]);
    expect.soft(now.reason).toMatch(/^おすすめ.{4,}/); // 理由が、短く付いている
  }
  return asks;
};
// おすすめが、3回とも声なしではない大会（声なしばかりだと、「おすすめを選ばずに始める」画面と見分けられない）
const ADVISED = (e) => e.asked.filter((c) => c !== 'none').length >= 2 && new Set(e.asked).size >= 2;
test('race call pick', async ({ app, screen, browser }) => {
  const { net, start } = await enter({ app, screen, browser }, ADVISED);
  let now = start;
  for (const no of [1, 2, 3]) {
    checkAsk(now, no);
    await spin(browser);
    now = await read(browser);
    expect.soft([now.ran.length, now.ran.at(-1), now.effect]).toEqual([no, `${no} null`, null]);
  }
  for (let no = 4; no <= COUNT; no++) {
    if (!checkAsk(now, no)) {
      await spin(browser);
      now = await read(browser);
      expect.soft([now.ran.at(-1), now.effect]).toEqual([`${no} null`, null]);
      continue;
    }
    const best = now.best[1];
    expect.soft([no, now.picked]).toEqual([no, best]); // はじめから選ばれている
    // 別の札に替える。同じ札をもう一度押しても、外れない。ほかは何も変わらない：走らず、％も、札も主ボタンの場所も同じ
    const others = CARDS.filter((k) => k !== best);
    const pick = no === 5 ? 'none' : others.find((k) => k !== 'none'); // 走るのは、おすすめでない声（5区は声なし）
    for (const key of [others[0], others[0], best, others[1], pick]) {
      await call(browser, key);
      expect.soft(await read(browser)).toEqual({ ...now, picked: key, primary: LABEL[key] });
    }
    await spin(browser);
    now = await read(browser);
    expect.soft([now.ran.length, now.ran.at(-1)]).toEqual([no, `${no} ${pick === 'none' ? null : pick}`]);
    if (pick !== 'none') expect(Number.isInteger(now.callSec)).toBe(true);
    expect.soft([no, now.effect]).toEqual([no, effectOf(pick, now.callSec)]);
  }
  await noProblems(browser, net);
});

// T-641 の3・10：何も触らずに進むと、おすすめの声が、そのまま渡る（3回とも）。3回かけても、断られない
test('race call run', async ({ app, screen, browser }) => {
  const { net, start } = await enter({ app, screen, browser }, ADVISED);
  let now = start;
  const ran = [];
  for (let no = 1; no <= COUNT; no++) {
    const key = checkAsk(now, no) ? now.best[1] : 'none';
    ran.push(`${no} ${key === 'none' ? null : key}`);
    await spin(browser);
    now = await read(browser);
    expect.soft(now.ran).toEqual(ran);
    expect.soft([no, now.effect]).toEqual([no, effectOf(key, now.callSec)]);
  }
  // 3回とも声をかける道も、最後まで走れる
  await browser.evaluate(() => {
    const { engine, ui } = globalThis.Dopa;
    let state = ui.app.state;
    for (let seed = 1; ; seed++) {
      state = engine.create({ seed, mode: 'normal', school: engine.suggestSchool(seed) });
      for (let a; (a = engine.actions(state)[0]) && engine.view(state).phase !== 'race';) state = engine.apply(state, a).state;
      if (engine.view(state).phase === 'race') break;
    }
    ui.app.state = state;
    ui.showState();
  });
  for (let no = 1; no <= COUNT; no++) {
    if (ASK.includes(no)) await call(browser, 'calm');
    await spin(browser);
  }
  expect.soft((await read(browser)).ran).toEqual(Array.from({ length: COUNT }, (_, i) => `${i + 1} ${ASK.includes(i + 1) ? 'calm' : null}`));
  await noProblems(browser, net);
});

// T-641 の10：キーボードの矢印でも、札を替えられる。フォーカスは札に残るので、続けて替えられる（端から反対の端へ回るかは、ブラウザで違うので見ない：WebKit は回らない）。Enter の主ボタンで、その声が渡る
test('race call keys', async ({ app, screen, browser }) => {
  const { net } = await enter({ app, screen, browser }, (e) => e.asked[0] === 'push'); // おすすめが、左の端の札
  for (let no = 1; no <= 3; no++) await spin(browser);
  const start = await read(browser);
  const focused = () => browser.evaluate(() => document.activeElement?.getAttribute('data-key') ?? null);
  await browser.evaluate(() => document.querySelector('#app .pick input:checked').focus());
  let at = CARDS.indexOf(start.best[1]);
  for (const [press, step] of [['ArrowRight', 1], ['ArrowRight', 1], ['ArrowLeft', -1], ['ArrowLeft', -1], ['ArrowDown', 1], ['ArrowDown', 1], ['ArrowUp', -1], ['ArrowUp', -1], ['ArrowRight', 1]]) {
    await browser.keyboard.press(press);
    at += step;
    expect.soft(await read(browser)).toEqual({ ...start, picked: CARDS[at], primary: LABEL[CARDS[at]] });
    expect.soft(await focused()).toBe(`call-${CARDS[at]}`);
  }
  await browser.evaluate((s) => document.querySelector(s).focus(), PRIMARY);
  await browser.keyboard.press('Enter');
  expect.soft((await read(browser)).ran.at(-1)).toBe(`4 ${CARDS[at] === 'none' ? null : CARDS[at]}`);
  await noProblems(browser, net);
});

// T-204 の5・T-641 の10：何も触らずに、1タップで1区間。4区（1日目）と5区（2日目）のあいだでも止まらず、8タップで終わる。主ボタンも、札も動かない
// T-403 の4・T-637 の6：窓の帯は、これから走る区間（番号・性格・日・天候）。4区のあとは、ここが2日目とその日の天候に変わる。
// 台の帯は、出ている役の区間（4区のあとも「4区の走り」）。往路の順位は、5区の前だけ
// T-647 の1〜3・5：線と「あと」と「襷がつながらない」と一斉スタートは、決まりから数え直したものと同じ（support.mjs の installLine）。
// ふつうの分の数と、線の近くの場面がたくさん出る小さな数（画面に分の直書きがあれば、ここで食い違う）で見る。ここは演出のない画面で、途中は motion.e2e.mjs
const legOf = (section) => (section <= 4 ? 'out' : 'back');
const dayOf = (section) => (section <= 4 ? '1日目' : '2日目');
for (const [name, limits] of [['', null], [' near', [150, 240]], [' late', [60, 90]]]) {
  test(`race eight spins${name}`, async ({ app, screen, browser }) => {
    const { net, start } = await enter({ app, screen, browser });
    if (limits) await setHandoff(browser, ...limits);
    await installLine(browser);
    const { sections, raceName } = await browser.evaluate(() => { const v = globalThis.Dopa.ui.view(); return { sections: v.race.sections.map((s) => [s.name, s.trait]), raceName: v.raceName }; });
    expect(sections.length).toBe(COUNT);
    let now = start;
    const seen = [];
    const cards = {}; // 札の場所。一斉スタートの知らせのある朝だけ、上の行が2px高く、札がそのぶん低い
    for (let n = 1; n <= COUNT; n++) {
      checkAsk(now, n);
      expect.soft(now.band).toEqual([...sections[n - 1], dayOf(n), now.weather[legOf(n)].label]);
      expect.soft(now.machine).toBe(`${Math.max(1, n - 1)}区の走り`); // 1区の前だけは、これから走る区間
      const { out } = now.legs;
      expect.soft(now.out).toBe(n === 5 ? `往路${out.won ? '優勝' : `${out.rank}位`}` : null);
      const line = await readLine(browser);
      expect.soft([n, line]).toEqual([n, await wantLine(browser)]);
      // 往路の4区間では、どんなにおくれても出ない。線があるのは5・6・7区の前だけ
      expect.soft([n, line.at !== null]).toEqual([n, [5, 6, 7].includes(n)]);
      if (n <= 4) {
        const told = await browser.evaluate(() => /線まで|あと|つながらない|繰り上げ|一斉/.exec(document.getElementById('app').textContent)?.[0] ?? null);
        expect.soft([n, told, line.margin, line.late, line.mass]).toEqual([n, null, null, null, null]);
      }
      seen.push([line.cut, line.margin, line.late, line.mass].filter(Boolean).join('／'));
      expect.soft(now.places.primary).toBe(start.places.primary);
      if (now.cards.length) expect.soft(now.places.cards).toBe(cards[line.mass ?? ''] ??= now.places.cards);
      await spin(browser);
      now = await read(browser);
      expect.soft([now.screen, now.ran.length]).toEqual(['race', n]);
    }
    console.log(`race eight spins${name}: ${seen.map((x, i) => `${i + 1}区の前 ${x || 'なし'}`).join('｜')}`);
    expect.soft([now.primary, now.cards, now.remains, now.out]).toEqual(['結果へ', [], false, null]);
    const end = await readLine(browser);
    expect.soft(end).toEqual(await wantLine(browser));
    expect.soft([end.at, end.margin, end.late, end.mass]).toEqual([null, null, null, null]);
    expect.soft([now.band, now.machine]).toEqual([[null, raceName, dayOf(COUNT), now.weather.back.label], `${COUNT}区の走り`]);
    expect.soft(now.places.primary).toBe(start.places.primary);
    await spin(browser);
    expect.soft(await browser.evaluate(() => globalThis.Dopa.ui.view().phase)).toBe('result');
    await noProblems(browser, net);
  });
}

// T-647 の1〜3：大会をたくさん替えて、走る前の8つの画面と、走り終えた画面の、線・「あと」・途切れた知らせ・一斉スタートが、決まりどおりか。
// 演出を通さず、弱い並びも混ぜて、エンジンの道だけで場面を作る。見たい場面が全部そろったことも確かめる
test('race handoff scenes', async ({ app, browser }) => {
  const net = await guard(browser);
  await app.open(`${PAGE}?screen=race`);
  await waitReady(browser);
  await installLine(browser);
  const scenes = {};
  for (const [massSec, limitSec] of [[150, 240], [300, 330], [60, 90]]) {
    await setHandoff(browser, massSec, limitSec);
    const states = await browser.evaluate(() => {
      const { engine, sim, ui } = globalThis.Dopa;
      window.__states = [];
      for (let seed = 1; window.__states.length < 6 * 9; seed++) {
        let state = engine.create({ seed, mode: 'normal', school: engine.suggestSchool(seed) });
        const ai = { recruit: 'total', policy: 'random', lineup: 'fit', call: 'advised', ...(seed % 2 ? ui.sample.WEAK : {}) };
        for (let a; (a = sim.choose(state, ai)) && engine.view(state).phase !== 'result';) {
          if (engine.view(state).phase === 'race') window.__states.push(state);
          state = engine.apply(state, a).state;
        }
      }
      return window.__states.length;
    });
    for (let i = 0; i < states; i++) {
      const no = await browser.evaluate((n) => { const { ui } = globalThis.Dopa; ui.app.state = window.__states[n]; ui.showState(); return ui.view().race.runs.length; }, i);
      const now = await read(browser);
      if (no < COUNT && checkAsk(now, no + 1)) { // 開いたときに選ばれているのは、いつもおすすめ
        expect.soft([i, no, now.picked]).toEqual([i, no, now.best[1]]);
        (scenes[`おすすめ ${now.picked}`] ??= []).push(no + 1);
      }
      const line = await readLine(browser);
      expect.soft([massSec, i, no, line]).toEqual([massSec, i, no, await wantLine(browser)]);
      for (const [key, on] of [['near', line.hurry], ['margin', line.margin], ['lost', line.late], ['head', line.head?.includes('一斉')], ['mass', line.mass], ['moved', line.cut?.startsWith('ここから')], ['near card', line.cut?.startsWith('あと')]]) if (on) (scenes[key] ??= []).push(no + 1);
      // T-639 の9の2：繰り上げでスタートした区間から最後まで、自分の走者の襷は白。途切れていなければ、いつも母校の色
      const running = Math.min(no + 1, COUNT);
      const spare = (await browser.evaluate(() => window.__line(globalThis.Dopa.ui.app.state).lost)).some((n) => n <= running);
      expect.soft([massSec, i, no, await readSash(browser)]).toEqual([massSec, i, no, { mine: spare ? '白' : '母校', others: 0 }]);
      if (spare) (scenes['白い襷'] ??= []).push(running);
      if (no + 1 <= 4) expect.soft([line.at, line.margin, line.late, line.mass]).toEqual([null, null, null, null]);
    }
  }
  const count = Object.fromEntries(Object.entries(scenes).map(([k, list]) => [k, [...new Set(list)].sort().map((n) => `${n}区の前${list.filter((x) => x === n).length}`).join(' ')]));
  console.log(`race handoff scenes: ${JSON.stringify(count)}`);
  expect.soft(Object.keys(scenes).sort()).toEqual(['head', 'lost', 'margin', 'mass', 'moved', 'near', 'near card', 'おすすめ calm', 'おすすめ none', 'おすすめ push', '白い襷']);
  expect.soft([...new Set(scenes.lost)].sort()).toEqual([6, 7, 8]); // 途切れるのは、復路の中継所だけ
  expect.soft([...(await browser.evaluate(() => window.__dopaProblems)), ...net]).toEqual([]);
});

// ---- 朝の入れ替え（T-627） ----

const TAP = 44; // 押せる場所の下限（px）
const key = (browser, k) => browser.locator(`#app [data-key="${k}"]`);
// 並び・した入れ替え・画面の様子。html は #app の中身
const readSwap = async (browser) => ({ ...(await swapParts(browser)), html: await appHtml(browser) });
const swapParts = (browser) => browser.evaluate(() => {
  const app = document.getElementById('app');
  const text = (s) => { const n = app.querySelector(s); return n ? n.textContent : null; };
  const { race, members } = globalThis.Dopa.ui.view();
  const primary = app.querySelector('[data-primary]');
  const best = race.choices.find((c) => c.best);
  return {
    go: [best ? `${best.call ? `「${race.calls.find((c) => c.key === best.call).label}」` : '声なし'}でスピン` : 'スピン', false], // 入れ替えを開いていないときの主ボタン（5区の前は、おすすめの声）
    lineup: race.lineup.map((x) => x.memberId),
    swaps: race.swaps.map((s) => `${s.leg} ${s.section} ${s.out.id} ${s.in.id}`),
    ran: race.runs.map((r) => `${r.section} ${r.memberId}`),
    callsLeft: race.callsLeft,
    option: race.swap,
    names: Object.fromEntries(members.map((m) => [m.id, m.name])),
    open: app.querySelectorAll('.swap').length,
    button: app.querySelectorAll('[data-key="swap-open"]').length,
    note: text('.swap-note'),
    guide: text('.swap-guide'),
    picked: [...app.querySelectorAll('.swap [aria-pressed="true"]')].map((n) => n.getAttribute('data-key')).join(),
    primary: [primary.textContent, primary.disabled],
    runner: text('.relay-name'),
  };
});
// 押せるボタン（声の札も）の全部：場所と、ふちの近くを押したときに、自分でないものに当たる所（四つの辺の内側2pxと、まん中は自分に当たる。
// 四すみは丸いので、何にも当たらなくてよいが、ほかのボタンに当たってはいけない）
const buttons = (browser) => browser.evaluate(() => [...document.querySelectorAll('#app :is(button:not([disabled]), .pick input)')].map((n) => {
  const r = n.getBoundingClientRect();
  const on = ([x, y]) => document.elementFromPoint(x, y)?.closest('button, input') ?? null;
  const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
  const edges = [[x, y], [x, r.top + 2], [x, r.bottom - 2], [r.left + 2, y], [r.right - 2, y]].map(on).filter((b) => b !== n);
  const corners = [[r.left + 2, r.top + 2], [r.right - 2, r.top + 2], [r.left + 2, r.bottom - 2], [r.right - 2, r.bottom - 2]].map(on).filter((b) => b !== null && b !== n);
  const hits = [...edges, ...corners].map((b) => (b ? b.getAttribute('data-key') : 'ボタンでない所'));
  return { key: n.getAttribute('data-key'), left: r.left, top: r.top, right: r.right, bottom: r.bottom, hits };
}));
// 全部のボタンが 44px 以上で、重ならず、ふちの近くを押しても、ほかのボタンに当たらない
async function checkButtons(browser) {
  const list = await buttons(browser);
  const bad = [];
  for (const [i, a] of list.entries()) {
    if (a.right - a.left < TAP - 0.01 || a.bottom - a.top < TAP - 0.01) bad.push(`${a.key} が小さい（${a.right - a.left}×${a.bottom - a.top}）`);
    if (a.hits.length) bad.push(`${a.key} のふちを押すと ${a.hits.join('・')}`);
    for (const b of list.slice(i + 1)) if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.01 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.01) bad.push(`${a.key} と ${b.key} が重なる`);
  }
  expect.soft(bad).toEqual([]);
  return list;
}
const tapAt = async (browser, x, y) => { await browser.mouse.move(x, y); await browser.mouse.down(); await browser.mouse.up(); };
const FULL = (e) => e.out === 0; // 故障がいない：補欠4人

// 押す → 走者 → 補欠 → 決める、の4タップで替わる。替わるのはその区間の走者だけ。その日はもう出ず、5区の前にもう一度出て、済めば出ない
test('race swap', async ({ app, screen, browser }) => {
  const { net } = await enter({ app, screen, browser }, FULL);
  const surname = (now, id) => now.names[id].split(' ')[0];
  // section 区の走者を、補欠の n 番目に替える。first：先に押すほう
  const swap = async (section, n, first) => {
    const before = await readSwap(browser);
    expect.soft([before.button, before.open, before.primary]).toEqual([1, 0, before.go]);
    const out = before.lineup[section - 1];
    const into = before.option.bench[n];
    await key(browser, 'swap-open').tap();
    let now = await readSwap(browser);
    expect.soft([now.open, now.guide, now.picked, now.primary]).toEqual([1, '走者を選ぶ', '', ['入れ替える', true]]);
    await checkButtons(browser);
    const steps = first === 'out' ? [`swap-out-${section}`, `swap-in-${into}`] : [`swap-in-${into}`, `swap-out-${section}`];
    await key(browser, steps[0]).tap();
    now = await readSwap(browser);
    expect.soft([now.picked, now.primary]).toEqual([steps[0], ['入れ替える', true]]); // 片方だけでは決められない
    await key(browser, steps[1]).tap();
    now = await readSwap(browser);
    expect.soft([now.picked, now.primary]).toEqual([`swap-out-${section},swap-in-${into}`, ['入れ替える', false]]);
    expect.soft([now.lineup, now.swaps, now.ran]).toEqual([before.lineup, before.swaps, before.ran]); // 決めるまでは何も替わらない
    await checkButtons(browser);
    await spin(browser); // 主ボタン「入れ替える」
    now = await readSwap(browser);
    expect.soft(now.lineup).toEqual(before.lineup.map((id, i) => (i === section - 1 ? into : id)));
    expect.soft(now.swaps).toEqual([...before.swaps, `${section <= 4 ? 'out' : 'back'} ${section} ${out} ${into}`]);
    expect.soft([now.ran, now.callsLeft]).toEqual([before.ran, before.callsLeft]); // 走らない。声の残りも減らない
    expect.soft([now.open, now.button, now.option, now.primary]).toEqual([0, 0, null, now.go]);
    const note = `入れ替えた：${surname(now, out)}→${surname(now, into)}`;
    expect.soft([section, now.note]).toEqual([section, note]); // その日は、何を入れ替えたかが分かる（T-627 の4）。声を聞く5区の前でも
    return { now, out, into, note };
  };
  // no 区から last 区まで走る。lineup のとおりに走り、入れ替えのボタンは出ない
  const run = async (from, last, lineup, note) => {
    for (let no = from; no <= last; no++) {
      expect.soft((await readSwap(browser)).runner).toBe((await readSwap(browser)).names[lineup[no - 1]]);
      await spin(browser);
      const now = await readSwap(browser);
      expect.soft(now.ran).toEqual(lineup.slice(0, no).map((id, i) => `${i + 1} ${id}`));
      if (no === last) continue;
      expect.soft([no, now.button, now.option]).toEqual([no, 0, null]);
      if (now.note !== null) expect.soft(now.note).toBe(note);
    }
  };

  const day1 = await swap(1, 2, 'out'); // これから走る1区の走者を替える
  expect.soft(day1.now.runner).toBe(day1.now.names[day1.into]);
  expect.soft(day1.now.option).toBe(null);
  await run(1, 4, day1.now.lineup, day1.note);
  // 2日目：1日目に外れた部員が補欠にいて、1日目に走った部員はいない
  const night = await readSwap(browser);
  expect.soft(night.option.sections).toEqual([5, 6, 7, 8]);
  expect.soft(night.option.bench).toContain(day1.out);
  expect.soft(night.option.bench.filter((id) => night.lineup.includes(id))).toEqual([]);
  expect.soft(night.note).toBe(null); // 1日目の印は残らない
  const day2 = await swap(7, night.option.bench.indexOf(day1.out), 'in'); // 補欠を先に選んでも同じ
  await run(5, 8, day2.now.lineup, day2.note);
  await noProblems(browser, net);
});

// 「やめる」で、何も替わらずに元の画面に戻る（どこまで選んでいても）。使わずに走っても、1区を走ったあとは出ない。5区の前には出る
test('race swap cancel', async ({ app, screen, browser }) => {
  const { net } = await enter({ app, screen, browser }, FULL);
  const cancel = async (no) => {
    const before = await readSwap(browser);
    const [a, b] = before.option.bench;
    // 選び直し・選び外しも混ぜる
    for (const [steps, picked] of [
      [[], ''],
      [[`swap-out-${no}`], `swap-out-${no}`],
      [[`swap-in-${a}`], `swap-in-${a}`],
      [[`swap-out-${no}`, `swap-in-${a}`], `swap-out-${no},swap-in-${a}`],
      [[`swap-out-${no}`, `swap-in-${a}`, `swap-out-${no + 1}`, `swap-in-${b}`], `swap-out-${no + 1},swap-in-${b}`],
      [[`swap-out-${no}`, `swap-in-${a}`, `swap-in-${a}`], `swap-out-${no}`],
    ]) {
      await key(browser, 'swap-open').tap();
      expect.soft((await readSwap(browser)).picked).toBe(''); // 前の選びは残っていない
      for (const s of steps) await key(browser, s).tap();
      expect.soft((await readSwap(browser)).picked).toBe(picked);
      await key(browser, 'swap-close').tap();
      expect.soft(await readSwap(browser)).toEqual(before);
    }
  };
  await cancel(1);
  for (let no = 1; no <= COUNT; no++) {
    const { lineup } = await readSwap(browser);
    await spin(browser);
    const now = await readSwap(browser);
    expect.soft([now.lineup, now.swaps, now.note]).toEqual([lineup, [], null]);
    expect.soft([no, now.button, now.option !== null]).toEqual([no, no === 4 ? 1 : 0, no === 4]);
    if (no === 4) await cancel(5);
  }
  await noProblems(browser, net);
});

// 「補欠と入れ替える」は、小さく見えても押せる場所が44px以上で、すぐ下のもの（1区の前は主ボタン、5区の前は声の札）と取り違えない（ふちの内と外を、本物の押しで）
test('race swap button', async ({ app, screen, browser }) => {
  const { net } = await enter({ app, screen, browser }, FULL);
  for (const no of [1, 5]) {
    const { picked, ran } = await read(browser);
    expect(ran.length).toBe(no - 1);
    const state = async () => { const now = await readSwap(browser); return [now.open, now.open ? null : (await read(browser)).picked, now.ran.length]; };
    const list = await checkButtons(browser);
    const by = Object.fromEntries(list.map((b) => [b.key, b]));
    const open = by['swap-open'];
    const below = no === 1 ? ['go'] : ['call-push', 'call-none', 'call-calm', 'go'];
    const nearest = Math.min(...below.map((k) => by[k].top - open.bottom));
    console.log(`race swap button: ${no}区の前 押せる場所 ${Math.round(open.right - open.left)}×${Math.round(open.bottom - open.top)}、下のボタンまで ${Math.round(nearest)}px`);
    expect.soft(nearest).toBeGreaterThanOrEqual(0);
    // 四つの辺の内側（2px）では開く
    const [cx, cy] = [(open.left + open.right) / 2, (open.top + open.bottom) / 2];
    for (const [x, y] of [[cx, open.top + 2], [cx, open.bottom - 2], [open.left + 2, cy], [open.right - 2, cy]]) {
      await tapAt(browser, x, y);
      expect.soft(await state()).toEqual([1, null, no - 1]);
      await key(browser, 'swap-close').tap();
    }
    // すぐ下の声の札の上のふち（2px 内側）：開かずに、声が選ばれる
    if (no === 5) {
      const other = picked === 'calm' ? 'none' : 'calm';
      const card = by[`call-${other}`];
      await tapAt(browser, Math.max(card.left + 6, Math.min(card.right - 6, cx)), card.top + 2);
      expect.soft(await state()).toEqual([0, other, no - 1]);
      await call(browser, picked);
    }
    // 左どなり（走者の名前の側）を押しても開かない
    await tapAt(browser, open.left - 3, cy);
    expect.soft(await state()).toEqual([0, picked, no - 1]);
    if (no === 1) for (let n = 1; n <= 4; n++) await spin(browser);
  }
  await noProblems(browser, net);
});

// いちばん詰まった形（転倒の見込みの帯・一斉スタートの知らせ・補欠4人）と、低い画面・狭い画面でも同じ
test('race swap sizes', async ({ app, browser }) => {
  const net = await guard(browser);
  for (const [width, height] of [[390, 844], [360, 560], [320, 560]]) {
    await browser.setViewport({ width, height });
    for (const preset of ['top', 'snow', 'mass', 'swap']) {
      await app.open(`${PAGE}?screen=race&preset=${preset}`);
      await waitReady(browser);
      if (preset !== 'swap') {
        const list = await checkButtons(browser);
        const open = list.find((b) => b.key === 'swap-open');
        expect(open).toBeDefined();
        console.log(`race swap sizes: ${width}×${height} ${preset} 押せる場所 ${Math.round(open.right - open.left)}×${Math.round(open.bottom - open.top)}、下のボタンまで ${Math.round(Math.min(...list.filter((b) => b !== open && b.top > open.top).map((b) => b.top - open.bottom)))}px`);
        await key(browser, 'swap-open').tap();
      }
      expect.soft((await checkButtons(browser)).filter((b) => /^swap-(out|in)-/.test(b.key)).length).toBeGreaterThan(4); // 走者4人と、補欠1人以上
      const page = await browser.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight]);
      expect.soft([width, height, preset, ...page.map((x) => Math.max(0, x))]).toEqual([width, height, preset, 0, 0]); // 開いているあいだも、横にも縦にもはみ出さない
      await key(browser, 'swap-close').tap();
      expect.soft((await readSwap(browser)).open).toBe(0);
      expect.soft([...(await browser.evaluate(() => window.__dopaProblems)), ...net]).toEqual([]);
    }
  }
});
