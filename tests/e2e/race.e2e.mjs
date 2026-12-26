// 【動き】の完了条件のテスト：本番の画面（docs/backlog.md の T-649 の1〜3・5・11・14、T-642 の4〜6、T-204 の3〜5、T-403 の4、T-637 の6・9、T-647 の1〜3・5、T-639 の9の2。持ち主：e2e）
// タイトルから入り、本物の操作（tap）で進める。声が渡ったか、何区間走ったかは、エンジンの見せる値（ui.view()）で確かめる。
// ここは動きを減らす設定（札はめくれずに出る）。めくれる途中と、飛ばし方と、連打は hand.e2e.mjs と motion.e2e.mjs
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { PAGE, appHtml, guard, installLine, noTapGuard, readLine, readRoads, readSash, setHandoff, useSeed, waitReady, wantLine } from './support.mjs';

const PRIMARY = '#app [data-primary]';
const COUNT = 8; // 区間の数
const DEALS = 3; // 引き直しの回数（1大会。D-060）
// 声の札（D-060・D-066）。config からは写さない
const NAMES = { push: '行け！', calm: '落ち着け', water: '給水', cheer: '大声援', front: '前に付け', secret: '秘策', zone: 'ゾーン' };
const RARES = { push: '', calm: '', water: '', cheer: 'レア', front: 'レア', secret: '激レア', zone: 'ドパ級' };
const quoted = (key) => `「${NAMES[key]}」`;
const spinLabel = (key) => `${quoted(key)}でスピン`;

const spin = (browser) => browser.locator(PRIMARY).tap();
const call = (browser, key) => browser.locator(`#app [data-key="call-${key}"]`).tap();
const deal = (browser) => browser.locator('#app [data-key="deal"]').tap();

// 画面の様子。places：主ボタンと、札3枚の場所（左・上・右・下）
const read = (browser) => browser.evaluate(() => {
  const app = document.getElementById('app');
  const text = (s, root = app) => { const n = root.querySelector(s); return n ? n.textContent : null; };
  const cards = [...app.querySelectorAll('.pick')];
  const input = (n) => n.querySelector('input');
  const keyOf = (n) => (input(n) ? input(n).getAttribute('data-key').replace('call-', '') : '裏');
  const place = (n) => { const r = n.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round).join(); };
  const v = globalThis.Dopa.ui.view();
  const best = v.race.choices.find((c) => c.best);
  return {
    screen: app.getAttribute('data-screen'),
    phase: v.phase,
    ran: v.race.runs.map((x) => `${x.section} ${x.call}`),
    old: /声なし|残り\d|次に声|線まで/.exec(app.textContent)?.[0] ?? null, // なくなった言葉（T-649 の14）
    band: ['.band-no', '.band-trait', '.band-day', '.view-band .sky-chip'].map((s) => text(s)), // 窓の帯：いまの区間の番号・性格・日・天候
    machine: text('.machine .strip'), // 台の帯：台に出ている役の区間
    out: text('.report-leg'), // 往路の順位
    weather: v.race.weather,
    legs: v.race.legs,
    effect: text('.effect'), // 声が効いた秒
    callSec: v.race.runs.at(-1)?.callSec ?? null,
    primary: text('[data-primary]'),
    cards: cards.map(keyOf),
    labels: cards.map((n) => text('.pick-name', n)),
    rares: cards.map((n) => text('.pick-rare', n) ?? ''),
    picked: cards.filter((n) => input(n)?.checked).map(keyOf).join(),
    best: [cards.filter((n) => n.hasAttribute('data-best')).map(keyOf).join(), best ? best.call : ''], // [画面の札の印, view のおすすめ]
    figures: cards.map((n) => [...n.querySelectorAll('.pick-figure')].map((f) => f.textContent)),
    hand: v.race.choices.map((c) => c.call),
    odds: v.race.choices.map((c) => ({ top8: c.top8, pass: c.pass, passed: c.passed, slip: c.slip })),
    why: best ? best.reason.key : null,
    reason: text('.pick-reason'),
    hint: text('.pick-hint'),
    left: text('.redeal-left'),
    dealsLeft: v.race.dealsLeft,
    swap: [app.querySelectorAll('[data-key="swap-open"]').length, app.textContent.includes('入れ替え'), v.race.advice !== null],
    call: app.querySelector('.screen').getAttribute('data-call'),
    places: { primary: place(app.querySelector('[data-primary]')), cards: cards.map(place).join(' ') },
  };
});

// タイトルから本番の1区の前まで進む。want：最初の大会の区間エントリー（readRoads の entries）で道を選ぶとき。count：探すシードの数
async function enter({ app, screen, browser }, want = () => true, count = 60) {
  const net = await guard(browser);
  await app.open(PAGE);
  await waitReady(browser);
  await noTapGuard(browser);
  const road = (await readRoads(browser, { count })).find((r) => r.phases.includes('race') && want(r.entries[0]));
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
  return { net, start, road: road.entries[0] };
}
const noProblems = async (browser, net) => expect.soft([...(await browser.evaluate(() => window.__dopaProblems)), ...net]).toEqual([]);

// T-649 の1〜3・5・14：8区間の全部で、走る前に3枚の札が出て、おすすめの1枚がはじめから選ばれている。
// 札は選ぶだけ（走らない・ほかは変わらない）。主ボタンの言葉で、選んだ声が分かる。走ると、選んだ声が渡り、効いた秒が下の帯に出る
const span = (sec) => (sec < 60 ? `${sec}秒` : sec % 60 ? `${Math.floor(sec / 60)}分${sec % 60}秒` : `${sec / 60}分`);
const effectOf = (key, sec) => (sec === 0 ? '声がなくても同じだった' : sec < 0 ? `${quoted(key)}で ${span(-sec)}速くなった` : `${quoted(key)}が裏目。${span(sec)}おそくなった`);
// おすすめの理由と、札に見えている％が食い違わない（T-649 の2、D-066 の (2)）。best：おすすめの札の％、all：3枚の％
const SAYS = {
  chase: (best, all, no) => (no === 1 ? best.top8 === Math.max(...all.map((c) => c.top8)) : best.pass === Math.max(...all.map((c) => c.pass))),
  guard: (best, all) => best.passed === Math.min(...all.map((c) => c.passed)),
  slip: (best, all) => best.slip === Math.min(...all.map((c) => c.slip)),
};
// no 区の前の画面
const checkHand = (now, no) => {
  expect.soft([no, now.cards, now.cards.length, new Set(now.cards).size, now.old]).toEqual([no, now.hand, 3, 3, null]);
  expect.soft([no, now.labels, now.rares]).toEqual([no, now.hand.map((k) => NAMES[k]), now.hand.map((k) => RARES[k])]);
  const line = (label, n) => (n === null ? null : `${label}${n}%`);
  expect.soft([no, now.figures]).toEqual([no, now.odds.map((c) => [line('8位以内で渡す', c.top8), line('前を抜く', c.pass), line('抜かれる', c.passed), line('転倒', c.slip)].filter(Boolean))]);
  expect.soft([no, now.figures.every((f) => f.length >= 1)]).toEqual([no, true]);
  expect.soft([no, now.best[0], now.picked, now.primary]).toEqual([no, now.best[1], now.best[1], spinLabel(now.best[1])]);
  expect.soft([no, now.reason?.slice(0, 4), now.reason.length > 6, now.hint]).toEqual([no, 'おすすめ', true, null]); // 理由が、短く付いている
  const best = now.odds[now.hand.indexOf(now.best[1])];
  expect.soft([no, now.why, now.why in SAYS ? SAYS[now.why](best, now.odds, no) : true, now.odds]).toEqual([no, now.why, true, now.odds]);
  expect.soft([no, now.left]).toEqual([no, now.dealsLeft ? `あと${now.dealsLeft}回` : null]);
  expect.soft([no, now.swap]).toEqual([no, [now.swap[2] ? 1 : 0, now.swap[2], now.swap[2]]]); // 入れ替えのボタンも字も、すすめのある朝だけ（T-642 の4）
};
test('race call pick', async ({ app, screen, browser }) => {
  const { net, start } = await enter({ app, screen, browser });
  let now = start;
  for (let no = 1; no <= COUNT; no++) {
    checkHand(now, no);
    const best = now.best[1];
    // 別の札に替える。同じ札をもう一度押しても、外れない。替わるのは、選んだ印・主ボタンの言葉・札の説明の1行だけ：走らず、％も、札も主ボタンの場所も同じ
    const others = now.cards.filter((k) => k !== best);
    for (const key of [others[0], others[0], best, others[1]]) {
      await call(browser, key);
      const { reason, hint, call: tone, ...rest } = await read(browser);
      const { reason: r, hint: h, call: c, ...was } = now;
      expect.soft(rest).toEqual({ ...was, picked: key, primary: spinLabel(key) });
      expect.soft([no, key === best ? reason : hint]).toEqual([no, key === best ? r : quoted(key)]);
      if (key !== best) expect.soft(reason.length).toBeGreaterThan(quoted(key).length + 4); // 選んだ札が何をするかの1行
      expect(tone).not.toBe(null);
    }
    await spin(browser);
    now = await read(browser);
    expect.soft([now.ran.length, now.ran.at(-1)]).toEqual([no, `${no} ${others[1]}`]);
    expect(Number.isInteger(now.callSec)).toBe(true);
    expect.soft([no, now.effect]).toEqual([no, effectOf(others[1], now.callSec)]);
  }
  await noProblems(browser, net);
});

// T-649 の11：何も触らずに進むと、おすすめの声が、そのまま渡る。札は、引き直さなければ、だれが見ても同じ（エンジンだけで進めた道と同じ3枚）
test('race call run', async ({ app, screen, browser }) => {
  const { net, start, road } = await enter({ app, screen, browser });
  let now = start;
  for (let no = 1; no <= COUNT; no++) {
    checkHand(now, no);
    expect.soft([no, now.hand, now.dealsLeft]).toEqual([no, road.hands[no - 1].map((x) => x.split(' ')[0]), DEALS]);
    const key = now.best[1];
    await spin(browser);
    now = await read(browser);
    expect.soft(now.ran).toEqual(road.advised.slice(0, no).map((k, i) => `${i + 1} ${k}`));
    expect.soft([no, now.effect]).toEqual([no, effectOf(key, now.callSec)]);
  }
  await noProblems(browser, net);
});

// T-649 の3・11：引き直す。3枚の組が替わり、残りが1つ減り、おすすめが選び直される。区間も、前後の校も、窓も、順位表も動かない。3回で、ボタンがなくなる。
// 引き直した区間より先の札は、引き直さなかったときと同じ（先の札に響かない）
test('race redeal', async ({ app, screen, browser }) => {
  const { net, start, road } = await enter({ app, screen, browser });
  // 札と、引き直すボタンと、主ボタンの言葉のほかの全部
  const around = () => browser.evaluate(() => {
    const root = document.querySelector('#app .screen').cloneNode(true);
    for (const n of root.querySelectorAll('.picks, .redeal')) n.remove();
    root.querySelector('[data-primary]').textContent = '';
    for (const n of root.querySelectorAll('.relay')) for (const a of ['data-glow', 'data-redeal']) n.removeAttribute(a);
    root.removeAttribute('data-call');
    const boxes = ['.road', '.machine', '.teams', '.relay', '.relay-runner', '.neighbors', '[data-primary]'].map((s) => { const r = document.querySelector(`#app ${s}`)?.getBoundingClientRect(); return r ? [s, r.left, r.top, ...(/runner|neighbors/.test(s) ? [] : [r.width, r.height])].join(' ') : s; }); // 走者と前後の校の行は、ボタンがなくなると、右へ広がる（左上は同じ）
    return [...root.outerHTML.split('<'), ...boxes];
  });
  let now = start;
  let left = DEALS;
  for (let no = 1; no <= COUNT; no++) {
    checkHand(now, no);
    for (const _ of Array(no === 2 ? 2 : no === 5 ? 1 : 0)) {
      const was = await around();
      const before = now;
      const other = now.cards.find((k) => k !== now.best[1]);
      await call(browser, other); // 別の札を選んでいても、引き直すと、新しいおすすめに
      await deal(browser);
      left -= 1;
      now = await read(browser);
      checkHand(now, no);
      expect.soft([no, now.dealsLeft, now.ran]).toEqual([no, left, before.ran]);
      expect.soft([no, [...now.hand].sort().join() !== [...before.hand].sort().join()]).toEqual([no, true]); // 前と同じ3枚の組にはならない
      const after = await around();
      expect.soft([no, after.length, after.filter((x, i) => x !== was[i])]).toEqual([no, was.length, []]);
      expect.soft(now.places).toEqual(before.places);
      console.log(`race redeal: ${no}区 ${before.hand.join('・')} → ${now.hand.join('・')}（あと${left}回）`);
    }
    expect.soft([no, await browser.evaluate(() => document.querySelectorAll('#app [data-key="deal"]').length)]).toEqual([no, left ? 1 : 0]);
    if (![2, 5].includes(no)) expect.soft([no, now.hand]).toEqual([no, road.hands[no - 1].map((x) => x.split(' ')[0])]);
    await spin(browser);
    now = await read(browser);
    expect.soft([no, now.ran.length, now.dealsLeft]).toEqual([no, no, left]);
  }
  expect(left).toBe(0);
  await noProblems(browser, net);
});

// T-641 の10・T-649：キーボードの矢印でも、札を替えられる。フォーカスは札に残るので、続けて替えられる（端から反対の端へ回るかは、ブラウザで違うので見ない：WebKit は回らない）。
// 引き直すボタンも Enter で押せる。読み上げの名前：札は、名前・レア度・おすすめ・％、まとまりは「声の札」、ボタンは「引き直す あと○回」
test('race call keys', async ({ app, screen, browser }) => {
  const { net, start } = await enter({ app, screen, browser }, (e) => e.hands[0].findIndex((x) => x.startsWith(e.advised[0])) === 0); // おすすめが、左の端の札
  const focused = () => browser.evaluate(() => document.activeElement?.getAttribute('data-key') ?? null);
  // 読み上げの名前（ブラウザが作るもの）で、札とボタンを選べる
  await expect(screen.getByRole('radiogroup', { name: '声の札' })).toBeVisible();
  const named = async (now) => {
    for (const [i, key] of now.cards.entries()) {
      const radio = screen.getByRole('radio', { name: new RegExp(`^${RARES[key]} ?${key === now.best[1] ? 'おすすめ' : ''} ?${NAMES[key]} ?${now.figures[i].map((f) => f.replace(/(\d+%)/, ' ?$1')).join(' ?')}$`) });
      await expect(radio).toHaveCount(1);
    }
  };
  await named(start);
  await expect(screen.getByRole('button', { name: /^引き直す ?あと3回$/ })).toHaveCount(1);
  await browser.evaluate(() => document.querySelector('#app .pick input:checked').focus());
  const { reason, hint, call: tone, ...rest } = start;
  let at = 0;
  for (const [press, step] of [['ArrowRight', 1], ['ArrowRight', 1], ['ArrowLeft', -1], ['ArrowLeft', -1], ['ArrowDown', 1], ['ArrowDown', 1], ['ArrowUp', -1], ['ArrowUp', -1], ['ArrowRight', 1]]) {
    await browser.keyboard.press(press);
    at += step;
    const { reason: _r, hint: h, call: _c, ...now } = await read(browser);
    expect.soft(now).toEqual({ ...rest, picked: start.cards[at], primary: spinLabel(start.cards[at]) });
    expect.soft(h).toBe(at === 0 ? null : quoted(start.cards[at]));
    expect.soft(await focused()).toBe(`call-${start.cards[at]}`);
  }
  await browser.evaluate((s) => document.querySelector(s).focus(), PRIMARY);
  await browser.keyboard.press('Enter');
  let now = await read(browser);
  expect.soft(now.ran).toEqual([`1 ${start.cards[at]}`]);
  // 引き直す
  await browser.evaluate(() => document.querySelector('#app [data-key="deal"]').focus());
  await browser.keyboard.press('Enter');
  const again = await read(browser);
  expect.soft([again.ran, again.dealsLeft, again.hand.join() !== now.hand.join()]).toEqual([now.ran, DEALS - 1, true]);
  checkHand(again, 2);
  await named(again);
  await expect(screen.getByRole('button', { name: /^引き直す ?あと2回$/ })).toHaveCount(1);
  await noProblems(browser, net);
});

// T-204 の5・T-649 の11：何も触らずに、1タップで1区間。4区（1日目）と5区（2日目）のあいだでも止まらず、8タップで終わる。主ボタンも、札も動かない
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
    const cards = {};
    const seen = [];
    for (let n = 1; n <= COUNT; n++) {
      checkHand(now, n);
      expect.soft(now.band).toEqual([...sections[n - 1], dayOf(n), now.weather[legOf(n)].label]);
      expect.soft(now.machine).toBe(`${Math.max(1, n - 1)}区の走り`); // 1区の前だけは、これから走る区間
      const { out } = now.legs;
      expect.soft(now.out).toBe(n === 5 ? `往路${out.won ? '優勝' : `${out.rank}位`}` : null);
      const line = await readLine(browser);
      expect.soft([n, line]).toEqual([n, await wantLine(browser)]);
      // 往路の4区間では、どんなにおくれても出ない。線があるのは5・6・7区の前だけ
      expect.soft([n, line.at !== null]).toEqual([n, [5, 6, 7].includes(n)]);
      if (n <= 4) {
        const told = await browser.evaluate(() => /線まで|あと|つながらない|繰り上げ|一斉/.exec(document.getElementById('app').textContent.replace(/引き直すあと\d回/, ''))?.[0] ?? null);
        expect.soft([n, told, line.late, line.mass]).toEqual([n, null, null, null]);
      }
      seen.push([line.cut, line.late, line.mass].filter(Boolean).join('／'));
      expect.soft(now.places.primary).toBe(start.places.primary);
      const told = line.mass ?? line.late ?? ''; // 札は、8区間の全部で同じ場所。知らせ（一斉スタート・襷がつながらない）のある前だけ、上の行が2px高い
      expect.soft([n, now.places.cards]).toEqual([n, cards[told] ??= now.places.cards]);
      const tops = Object.values(cards).map((x) => Number(x.split(',')[1]));
      expect.soft(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(2);
      await spin(browser);
      now = await read(browser);
      expect.soft([now.screen, now.ran.length]).toEqual(['race', n]);
    }
    console.log(`race eight spins${name}: ${seen.map((x, i) => `${i + 1}区の前 ${x || 'なし'}`).join('｜')}`);
    expect.soft([now.primary, now.cards, now.old, now.out, now.left, now.swap]).toEqual(['結果へ', [], null, null, null, [0, false, false]]);
    const end = await readLine(browser);
    expect.soft(end).toEqual(await wantLine(browser));
    expect.soft([end.at, end.late, end.mass]).toEqual([null, null, null]);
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
      if (no < COUNT) { // 開いたときに選ばれているのは、いつもおすすめ
        checkHand(now, no + 1);
        for (const k of [`おすすめ ${now.picked}`, `理由 ${now.why}`]) (scenes[k] ??= []).push(no + 1);
      }
      const line = await readLine(browser);
      expect.soft([massSec, i, no, line]).toEqual([massSec, i, no, await wantLine(browser)]);
      for (const [key, on] of [['near', line.hurry], ['lost', line.late], ['head', line.head?.includes('一斉')], ['mass', line.mass], ['moved', line.cut?.startsWith('ここから')]]) if (on) (scenes[key] ??= []).push(no + 1);
      // T-639 の9の2：繰り上げでスタートした区間から最後まで、自分の走者の襷は白。途切れていなければ、いつも母校の色
      const running = Math.min(no + 1, COUNT);
      const spare = (await browser.evaluate(() => window.__line(globalThis.Dopa.ui.app.state).lost)).some((n) => n <= running);
      expect.soft([massSec, i, no, await readSash(browser)]).toEqual([massSec, i, no, { mine: spare ? '白' : '母校', others: 0 }]);
      if (spare) (scenes['白い襷'] ??= []).push(running);
      if (no + 1 <= 4) expect.soft([line.at, line.late, line.mass]).toEqual([null, null, null]);
    }
  }
  const count = Object.fromEntries(Object.entries(scenes).map(([k, list]) => [k, [...new Set(list)].sort().map((n) => `${n}区の前${list.filter((x) => x === n).length}`).join(' ')]));
  console.log(`race handoff scenes: ${JSON.stringify(count)}`);
  const want = ['head', 'lost', 'mass', 'moved', 'near', '白い襷', ...['push', 'calm', 'water', 'cheer', 'front', 'secret'].map((k) => `おすすめ ${k}`), ...['sure', 'slip', 'chase', 'guard', 'both', 'even'].map((k) => `理由 ${k}`)]; // ドパ級は、まれ（2.8%）なので、出なくてもよい
  expect.soft(want.filter((k) => !scenes[k])).toEqual([]);
  expect.soft([...new Set(scenes.lost)].sort()).toEqual([6, 7, 8]); // 途切れるのは、復路の中継所だけ
  expect.soft([...(await browser.evaluate(() => window.__dopaProblems)), ...net]).toEqual([]);
});

// ---- 朝の入れ替え（T-642 の4〜6、T-627、D-056） ----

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
    go: best ? [`「${best.label}」でスピン`, false] : null, // 入れ替えを開いていないときの主ボタン（おすすめの声）
    lineup: race.lineup.map((x) => x.memberId),
    swaps: race.swaps.map((s) => `${s.leg} ${s.section} ${s.out.id} ${s.in.id}`),
    ran: race.runs.map((r) => `${r.section} ${r.memberId}`),
    hand: race.choices.map((c) => c.call),
    dealsLeft: race.dealsLeft,
    option: race.swap,
    advice: race.advice && { section: race.advice.section, in: race.advice.in.id, out: race.advice.out.id, sec: race.advice.sec, why: race.advice.reason.key },
    names: Object.fromEntries(members.map((m) => [m.id, m.name])),
    open: app.querySelectorAll('.swap').length,
    button: app.querySelectorAll('[data-key="swap-open"]').length,
    word: app.textContent.includes('入れ替え'),
    note: text('.swap-note'),
    guide: text('.swap-guide'),
    reason: text('.swap-reason'),
    picked: [...app.querySelectorAll('.swap [aria-pressed="true"]')].map((n) => n.getAttribute('data-key')).join(),
    primary: [primary.textContent, primary.disabled],
    runner: text('.relay-name'),
  };
});
// 押せるボタン（声の札も）の全部：場所と、ふちの近くを押したときに、自分でないものに当たる所（四つの辺の内側2pxと、まん中は自分に当たる。
// 四すみは丸いので、何にも当たらなくてよいが、ほかのボタンに当たってはいけない）
const buttons = (browser) => browser.evaluate(() => [...document.querySelectorAll('#app :is(button:not([disabled]), .pick input)')].map((n) => {
  const r = n.getBoundingClientRect();
  const on = ([x, y]) => { const hit = document.elementFromPoint(x, y); return hit?.closest('button, input') ?? hit?.closest('label.pick')?.querySelector('input') ?? null; }; // 札の字の上を押しても、その札が選ばれる
  const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
  const edges = [[x, y], [x, r.top + 2], [x, r.bottom - 2], [r.left + 2, y], [r.right - 2, y]].map(on).filter((b) => b !== n);
  const corners = [[r.left + 2, r.top + 2], [r.right - 2, r.top + 2], [r.left + 2, r.bottom - 2], [r.right - 2, r.bottom - 2]].map(on).filter((b) => b !== null && b !== n);
  const hits = [...edges, ...corners].map((b) => (b ? b.getAttribute('data-key') : 'ボタンでない所'));
  return { key: n.getAttribute('data-key'), left: r.left, top: r.top, right: r.right, bottom: r.bottom, hits };
}));
// 全部のボタンが 44px 以上で、重ならず、ふちの近くを押しても、ほかのボタンに当たらない
async function checkButtons(browser, at = '') {
  const list = await buttons(browser);
  const bad = [];
  for (const [i, a] of list.entries()) {
    if (a.right - a.left < TAP - 0.01 || a.bottom - a.top < TAP - 0.01) bad.push(`${a.key} が小さい（${a.right - a.left}×${a.bottom - a.top}）`);
    if (a.hits.length) bad.push(`${a.key} のふちを押すと ${a.hits.join('・')}`);
    for (const b of list.slice(i + 1)) if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.01 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.01) bad.push(`${a.key} と ${b.key} が重なる`);
  }
  expect.soft([at, bad]).toEqual([at, []]);
  return list;
}
const tapAt = async (browser, x, y) => { await browser.mouse.move(x, y); await browser.mouse.down(); await browser.mouse.up(); };

// 入れ替えにすすめのある朝（leg：'out' は1区の前、'back' は5区の前）を、「何も選ばずに進む」道から探して出す。まれ（約23契約に1回）なので、タイトルからは入らない。
// want：すすめの理由の key など（view.race を渡す）
async function openAdvice(browser, leg, want = () => true) {
  const found = await browser.evaluate(([l, src]) => {
    const { engine, season, ui } = globalThis.Dopa;
    const pick = Function(`return (${src})`)(); // eslint-disable-line no-new-func
    for (let seed = 1; seed <= 3000; seed++) {
      let state = engine.create({ seed, mode: 'normal', school: engine.suggestSchool(seed) });
      for (let a; (a = window.__next(state)); state = season.apply(state, a, { brief: true }).state) {
        const v = season.view(state, { lazy: true });
        if (v.phase !== 'race' || v.race.runs.length !== (l === 'out' ? 0 : 4) || !v.race.advice || !pick(v.race)) continue;
        ui.app.state = state;
        ui.showState();
        return [seed, v.year, v.race.advice.reason.key];
      }
    }
    return null;
  }, [leg, String(want)]);
  expect(found).not.toBe(null);
  return found;
}
async function openRace({ app, browser }) {
  const net = await guard(browser);
  await app.open(`${PAGE}?screen=race`);
  await waitReady(browser);
  await noTapGuard(browser);
  return net;
}

// ボタン → すすめの組が選ばれている → 主ボタン、の2タップで替わる。替わるのは、その区間の走者だけ。札は同じ3枚・残りも同じ。その日はもう出ない
for (const leg of ['out', 'back']) {
  test(`race swap ${leg}`, async ({ app, browser }) => {
    const net = await openRace({ app, browser });
    const [seed, year, why] = await openAdvice(browser, leg);
    const from = leg === 'out' ? 0 : 4;
    const before = await readSwap(browser);
    const { advice } = before;
    console.log(`race swap ${leg}: シード${seed} ${year}年目、${advice.section}区、理由 ${why}`);
    expect.soft([before.button, before.open, before.note, before.primary, before.ran.length]).toEqual([1, 0, null, before.go, from]);
    await checkButtons(browser);
    await key(browser, 'swap-open').tap();
    let now = await readSwap(browser);
    const surname = (id) => now.names[id].split(' ')[0];
    expect.soft([now.open, now.picked, now.primary]).toEqual([1, `swap-out-${advice.section},swap-in-${advice.in}`, ['入れ替える', false]]); // すぐ決められる
    expect.soft(now.guide).toBe(`約${span(advice.sec)}速くなる見込み`);
    // 理由の1行に、すすめた人（転倒なら、外れる人と区間）の名前がある
    const named = why === 'slip' ? `${advice.section}区の${surname(advice.out)}は、` : surname(advice.in);
    expect.soft(now.reason.startsWith(`おすすめ${named}`)).toBe(true);
    expect.soft([now.lineup, now.swaps, now.ran]).toEqual([before.lineup, before.swaps, before.ran]); // 決めるまでは何も替わらない
    await checkButtons(browser);
    await spin(browser); // 主ボタン「入れ替える」
    now = await readSwap(browser);
    expect.soft(now.lineup).toEqual(before.lineup.map((id, i) => (i === advice.section - 1 ? advice.in : id)));
    expect.soft(now.swaps).toEqual([...before.swaps, `${leg} ${advice.section} ${advice.out} ${advice.in}`]);
    expect.soft([now.ran, now.hand, now.dealsLeft]).toEqual([before.ran, before.hand, before.dealsLeft]); // 走らない。札も、引き直しの残りも同じ
    expect.soft([now.open, now.button, now.option, now.primary]).toEqual([0, 0, null, now.go]);
    expect.soft(now.note).toBe(`入れ替えた：${surname(advice.out)}→${surname(advice.in)}`); // その朝は、何を入れ替えたかが分かる
    checkHand({ ...(await read(browser)), swap: [0, false, false] }, from + 1);
    // 替えた並びのとおりに走る。入れ替えのボタンは、その日はもう出ない
    for (let no = from + 1; no <= COUNT; no++) {
      const at = await readSwap(browser);
      expect.soft([no, at.runner]).toEqual([no, at.names[now.lineup[no - 1]]]);
      if (no > from + 1 && (leg === 'back' || no !== 5)) expect.soft([no, at.button, at.word]).toEqual([no, 0, false]);
      await spin(browser);
      expect.soft((await readSwap(browser)).ran.at(-1)).toBe(`${no} ${now.lineup[no - 1]}`);
    }
    await noProblems(browser, net);
  });
}

// すすめと違う組にも替えられる：選び直し、片方だけでは決められない。「やめる」で、何も替わらずに元の画面に戻る（どこまで選んでいても、次に開くと、すすめの組に戻っている）
test('race swap cancel', async ({ app, browser }) => {
  const net = await openRace({ app, browser });
  await openAdvice(browser, 'out', (race) => race.swap.bench.length > 1);
  const before = await readSwap(browser);
  const { section, in: sub } = before.advice;
  const [otherNo, otherIn] = [before.option.sections.find((n) => n !== section), before.option.bench.find((id) => id !== sub)];
  const [O, I, O2, I2] = [`swap-out-${section}`, `swap-in-${sub}`, `swap-out-${otherNo}`, `swap-in-${otherIn}`];
  for (const [steps, picked, guide] of [
    [[], `${O},${I}`, /^約.*速くなる見込み$/],
    [[O], I, /^走者を選ぶ$/],
    [[I], O, /^補欠を選ぶ$/],
    [[O, I], '', /^走者を選ぶ$/],
    [[O2], `${O2},${I}`, /^いま(より .*(速い|遅い)|と同じ速さ)$/],
    [[I2, O2], `${O2},${I2}`, /^いま(より .*(速い|遅い)|と同じ速さ)$/],
    [[I2, I], `${O},${I}`, /^約.*速くなる見込み$/],
  ]) {
    await key(browser, 'swap-open').tap();
    expect.soft((await readSwap(browser)).picked).toBe(`${O},${I}`); // 前の選びは残っていない
    for (const s of steps) await key(browser, s).tap();
    const now = await readSwap(browser);
    expect.soft([steps, now.picked, guide.test(now.guide) ? '合う' : now.guide, now.primary]).toEqual([steps, picked, '合う', ['入れ替える', picked.split(',').length < 2]]);
    await key(browser, 'swap-close').tap();
    expect.soft(await readSwap(browser)).toEqual(before);
  }
  // 選び直した組で決める
  await key(browser, 'swap-open').tap();
  await key(browser, O2).tap();
  await key(browser, I2).tap();
  await spin(browser);
  const now = await readSwap(browser);
  expect.soft(now.lineup).toEqual(before.lineup.map((id, i) => (i === otherNo - 1 ? otherIn : id)));
  expect.soft([now.hand, now.dealsLeft, now.ran]).toEqual([before.hand, before.dealsLeft, []]);
  await noProblems(browser, net);
});

// 使わずに走っても、1区を走ったあとは出ない
test('race swap pass', async ({ app, browser }) => {
  const net = await openRace({ app, browser });
  await openAdvice(browser, 'out');
  const { lineup } = await readSwap(browser);
  for (let no = 1; no <= COUNT; no++) {
    await spin(browser);
    const now = await readSwap(browser);
    expect.soft([no, now.lineup, now.swaps, now.note]).toEqual([no, lineup, [], null]);
    if (no !== 4) expect.soft([no, now.button, now.word]).toEqual([no, 0, false]);
    else expect.soft([no, now.button]).toEqual([no, now.advice ? 1 : 0]);
  }
  await noProblems(browser, net);
});

// 小さく見える「入れ替え」と「引き直す」は、押せる場所が44px以上で、となりのもの（声の札・順位表・主ボタン）と取り違えない（ふちの内と外を、本物の押しで）
test('race swap button', async ({ app, browser }) => {
  const net = await openRace({ app, browser });
  for (const leg of ['out', 'back']) {
    await openAdvice(browser, leg);
    const home = await browser.evaluate(() => { window.__home = globalThis.Dopa.ui.app.state; return window.__home.day.hand.length; });
    expect(home).toBe(3);
    const reset = () => browser.evaluate(() => { const { ui } = globalThis.Dopa; ui.app.state = window.__home; ui.showState(); });
    const { picked, ran, dealsLeft } = await read(browser);
    const state = async () => { const now = await readSwap(browser); return [now.open, now.open ? null : (await read(browser)).picked, now.dealsLeft, now.ran.length]; };
    const by = Object.fromEntries((await checkButtons(browser)).map((b) => [b.key, b]));
    const [open, again] = [by['swap-open'], by.deal];
    const inside = (b) => { const [cx, cy] = [(b.left + b.right) / 2, (b.top + b.bottom) / 2]; return [[cx, b.top + 2], [cx, b.bottom - 2], [b.left + 2, cy], [b.right - 2, cy]]; };
    console.log(`race swap button: ${leg} 入れ替え ${Math.round(open.right - open.left)}×${Math.round(open.bottom - open.top)}、引き直す ${Math.round(again.right - again.left)}×${Math.round(again.bottom - again.top)}`);
    for (const [x, y] of inside(open)) { // 四つの辺の内側（2px）では開く
      await tapAt(browser, x, y);
      expect.soft(await state()).toEqual([1, null, dealsLeft, ran.length]);
      await key(browser, 'swap-close').tap();
    }
    for (const [x, y] of inside(again)) {
      await tapAt(browser, x, y);
      expect.soft((await state()).slice(2)).toEqual([dealsLeft - 1, ran.length]);
      expect.soft((await readSwap(browser)).open).toBe(0);
      await reset();
    }
    // 札の上のふち（2px 内側）：開かず、引き直さずに、声が選ばれる
    for (const k of ['push', 'calm', 'water', 'cheer', 'front', 'secret', 'zone'].filter((x) => by[`call-${x}`])) {
      const card = by[`call-${k}`];
      await tapAt(browser, (card.left + card.right) / 2, card.top + 2);
      expect.soft([k, await state()]).toEqual([k, [0, k, dealsLeft, ran.length]]);
    }
    await call(browser, picked);
    // 左どなり（走者の名前の側）を押しても、何も起きない
    const left = Math.min(open.left, again.left);
    await tapAt(browser, left - 3, (open.top + open.bottom) / 2);
    expect.soft(await state()).toEqual([0, picked, dealsLeft, ran.length]);
  }
  await noProblems(browser, net);
});

// いちばん詰まった形（転倒の見込みの行・一斉スタートの知らせ・ドパ級・補欠4人）と、低い画面・狭い画面でも、札と主ボタンと引き直すが、送らずに見えて押せる
test('race swap sizes', async ({ app, browser }) => {
  const net = await guard(browser);
  for (const [width, height] of [[390, 844], [360, 560], [320, 568], [320, 560]]) {
    await browser.setViewport({ width, height });
    for (const preset of ['', 'mid', 'rare', 'dopa', 'again', 'snow', 'mass', 'near', 'late', 'advice', 'swap']) {
      await app.open(`${PAGE}?screen=race${preset && `&preset=${preset}`}`);
      await waitReady(browser);
      const at = `${width}×${height} ${preset}`;
      const fits = async () => {
        const list = await checkButtons(browser, at);
        expect.soft([at, list.filter((b) => b.top < 0 || b.bottom > height || b.left < 0 || b.right > width).map((b) => b.key)]).toEqual([at, []]);
        const page = await browser.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight]);
        expect.soft([at, ...page.map((x) => Math.max(0, x))]).toEqual([at, 0, 0]); // 横にも縦にもはみ出さない
        return list.map((b) => b.key);
      };
      if (preset !== 'swap') {
        const keys = await fits();
        expect.soft([at, keys.filter((k) => k.startsWith('call-')).length, keys.includes('deal'), keys.includes('swap-open'), keys.includes('go')]).toEqual([at, 3, preset !== 'again', await browser.evaluate(() => globalThis.Dopa.ui.view().race.advice !== null), true]);
        if (preset !== 'advice') continue;
        await key(browser, 'swap-open').tap();
      }
      expect.soft((await fits()).filter((k) => /^swap-(out|in)-/.test(k)).length).toBeGreaterThan(4); // 走者4人と、補欠1人以上
      await key(browser, 'swap-close').tap();
      expect.soft((await readSwap(browser)).open).toBe(0);
    }
    expect.soft([...(await browser.evaluate(() => window.__dopaProblems)), ...net]).toEqual([]);
  }
});
