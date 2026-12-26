// 【動き】の完了条件のテスト：本番の画面（docs/backlog.md の T-204 の3〜5、T-403 の4、T-627 の1〜6、T-637 の6・9、T-640 の4・5。持ち主：e2e）
// タイトルから入り、本物の操作（tap）で進める。声が渡ったか、何区間走ったかは、エンジンの見せる値（ui.view()）で確かめる
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { PAGE, appHtml, guard, noTapGuard, readRoads, useSeed, waitReady } from './support.mjs';

const PRIMARY = '#app [data-primary]';
const COUNT = 8; // 区間の数
const CALLS = 3; // 1回の大会で使える声（企画書5節）
const LABEL = { push: '「行け！」でスピン', calm: '「落ち着け」でスピン' };

const spin = (browser) => browser.locator(PRIMARY).tap();
const call = (browser, key) => browser.locator(`#app [data-key="call-${key}"]`).tap();

// 画面の様子。places：主ボタンと、あれば声のボタン2つの場所（左・上・右・下）
const read = (browser) => browser.evaluate(() => {
  const app = document.getElementById('app');
  const text = (s) => { const n = app.querySelector(s); return n ? n.textContent : null; };
  const calls = [...app.querySelectorAll('[data-key^="call-"]')];
  const place = (n) => { const r = n.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round).join(); };
  const v = globalThis.Dopa.ui.view();
  return {
    screen: app.getAttribute('data-screen'),
    phase: v.phase,
    ran: v.race.runs.map((x) => `${x.section} ${x.call}`),
    left: text('.calls-left'),
    band: ['.band-no', '.band-trait', '.band-day', '.view-band .sky-chip'].map(text), // 窓の帯：いまの区間の番号・性格・日・天候
    machine: text('.machine .strip'), // 台の帯：台に出ている役の区間
    out: text('.report-leg'), // 往路の順位
    title: [text('.relay-what'), text('.margin'), app.querySelector('.margin[data-hurry]') !== null], // 次の走者の見出し：文字・襷がつながらない線まで・1分を切った印
    heading: text('.relay-title'), // 見出しの全部
    line: [...app.querySelectorAll('.rows > *')].findIndex((n) => n.matches('.cutoff')), // 順位表の、線の上にいる校の数（線がなければ -1）
    gaps: (v.race.standings ?? []).map((t) => t.gapSec), // 先頭との差（順位の順）
    mine: (v.race.standings ?? []).findIndex((t) => t.isMine),
    lost: v.race.nextHandoffLost,
    weather: v.race.weather,
    legs: v.race.legs,
    primary: text('[data-primary]'),
    picked: calls.filter((n) => n.getAttribute('aria-pressed') === 'true').map((n) => n.getAttribute('data-key').slice(5)).join(),
    off: calls.filter((n) => n.disabled).length,
    places: { primary: place(app.querySelector('[data-primary]')), calls: calls.map(place).join(' ') },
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
    if (at === 'recruit') for (const n of [0, 1, 2]) await browser.locator('#app button[aria-pressed]').nth(n).tap();
    await browser.locator(PRIMARY).tap();
  }
  const start = await read(browser);
  expect(start.screen).toBe('race');
  expect(start.phase).toBe('race');
  expect(start.ran).toEqual([]);
  return { net, start };
}
const noProblems = async (browser, net) => expect.soft([...(await browser.evaluate(() => window.__dopaProblems)), ...net]).toEqual([]);

// T-204 の3：声のボタンは選ぶだけ。もう一度で外れ、もう片方で替わる。主ボタンの文言でも分かり、走ると外れる
test('race call pick', async ({ app, screen, browser }) => {
  const { net, start } = await enter({ app, screen, browser });
  expect.soft([start.picked, start.primary, start.left, start.off]).toEqual(['', 'スピン', `残り${CALLS}回`, 0]);
  const steps = [['push', 'push'], ['push', ''], ['calm', 'calm'], ['calm', ''], ['push', 'push'], ['calm', 'calm'], ['push', 'push']];
  for (const [key, want] of steps) {
    await call(browser, key);
    // ほかは何も変わらない：走らず、残りも減らず、ボタンも動かない
    expect.soft(await read(browser)).toEqual({ ...start, picked: want, primary: want ? LABEL[want] : 'スピン' });
  }
  await spin(browser);
  const after = await read(browser);
  expect.soft([after.ran.length, after.picked, after.primary]).toEqual([1, '', 'スピン']);
  await noProblems(browser, net);
});

// T-204 の4：選んだ声がその区間に渡る。使ったぶんだけ残りが減り、0になると押せない
test('race call run', async ({ app, screen, browser }) => {
  const { net } = await enter({ app, screen, browser });
  const plan = ['push', null, 'calm', null, 'push', null, null, null]; // 声なしの区間は、残りが減らない
  const ran = [];
  let left = CALLS;
  for (const [i, key] of plan.entries()) {
    if (key) await call(browser, key);
    await spin(browser);
    ran.push(`${i + 1} ${key}`);
    if (key) left -= 1;
    const now = await read(browser);
    expect.soft(now.ran).toEqual(ran);
    if (i + 1 === COUNT) break;
    expect.soft([now.left, now.off, now.picked]).toEqual([`残り${left}回`, left === 0 ? 2 : 0, '']);
    if (left > 0) continue;
    // 残り0：押しても選ばれない（押せないボタンは tap が待ち続けるので、ページの中で押す）
    await browser.evaluate(() => document.querySelectorAll('#app [data-key^="call-"]').forEach((n) => n.click()));
    expect.soft(await read(browser)).toEqual(now);
  }
  await noProblems(browser, net);
});

// T-204 の5：1タップで1区間。4区（1日目）と5区（2日目）のあいだでも止まらず、8タップで終わる。主ボタンも声のボタンも動かない
// T-403 の4・T-637 の6：窓の帯は、これから走る区間（番号・性格・日・天候）。4区のあとは、ここが2日目とその日の天候に変わる。
// 台の帯は、出ている役の区間（4区のあとも「4区の走り」）。往路の順位は、5区の前だけ
const legOf = (section) => (section <= 4 ? 'out' : 'back');
const dayOf = (section) => (section <= 4 ? '1日目' : '2日目');
// T-640 の4・5：線は先頭から8分。1区の前と、4区・8区の走者のときは、線も「あと」も出ない。1分を切ると強く、超えると「襷がつながらない」。
// 5区だけは、超えていても襷がつながるので「線の後ろ」。ここで見るのは演出のない画面で、線の場所の途中は motion.e2e.mjs
const LIMIT_SEC = 480;
const span = (sec) => (sec < 60 ? `${sec}秒` : sec % 60 ? `${Math.floor(sec / 60)}分${sec % 60}秒` : `${sec / 60}分`);
const handoffOf = (now, section) => {
  if (section === 1 || section === 4 || section === 8) return { line: -1, title: [now.lost ? '襷がつながらない（繰り上げスタート）' : '次の走者', null, false] };
  const left = LIMIT_SEC - now.gaps[now.mine];
  const line = now.gaps.filter((sec) => sec < LIMIT_SEC).length;
  if (left <= 0 && section !== 5) return { line, title: ['襷がつながらない（繰り上げスタート）', null, false] };
  return { line, title: ['次の走者', left > 0 ? `線まであと ${span(left)}` : `線の後ろ ${span(-left)}`, left < 60] };
};
test('race eight spins', async ({ app, screen, browser }) => {
  const { net, start } = await enter({ app, screen, browser });
  const { sections, raceName } = await browser.evaluate(() => { const v = globalThis.Dopa.ui.view(); return { sections: v.race.sections.map((s) => [s.name, s.trait]), raceName: v.raceName }; });
  expect(sections.length).toBe(COUNT);
  let now = start;
  for (let n = 1; n <= COUNT; n++) {
    expect.soft(now.primary).toBe('スピン');
    expect.soft(now.band).toEqual([...sections[n - 1], dayOf(n), now.weather[legOf(n)].label]);
    expect.soft(now.machine).toBe(`${Math.max(1, n - 1)}区の走り`); // 1区の前だけは、これから走る区間
    const { out } = now.legs;
    expect.soft(now.out).toBe(n === 5 ? `往路${out.won ? '優勝' : `${out.rank}位`}` : null);
    if (n === 5) expect(now.lost).toBe(false); // 5区は翌日の出発なので、繰り上げは付かない（企画書）
    expect.soft({ line: now.line, title: now.title }).toEqual(handoffOf(now, n));
    expect.soft(now.heading).toBe(now.title[0] + (now.title[1] ?? '')); // ほかの文字はない
    if (n > 1 && n !== 5) expect.soft([n, now.lost]).toEqual([n, now.gaps[now.mine] >= LIMIT_SEC]);
    expect.soft(now.places).toEqual(start.places);
    await spin(browser);
    now = await read(browser);
    expect.soft([now.screen, now.ran.length]).toEqual(['race', n]);
  }
  expect.soft([now.primary, now.left, now.out]).toEqual(['結果へ', null, null]);
  expect.soft([now.line, now.title]).toEqual([-1, [null, null, false]]);
  expect.soft([now.band, now.machine]).toEqual([[null, raceName, dayOf(COUNT), now.weather.back.label], `${COUNT}区の走り`]);
  expect.soft(now.places.primary).toBe(start.places.primary);
  await spin(browser);
  expect.soft(await browser.evaluate(() => globalThis.Dopa.ui.view().phase)).toBe('result');
  await noProblems(browser, net);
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
  return {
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
// 押せるボタンの全部：場所と、ふちの近くを押したときに、自分でないものに当たる所（四つの辺の内側2pxと、まん中は自分に当たる。
// 四すみは丸いので、何にも当たらなくてよいが、ほかのボタンに当たってはいけない）
const buttons = (browser) => browser.evaluate(() => [...document.querySelectorAll('#app button:not([disabled])')].map((n) => {
  const r = n.getBoundingClientRect();
  const on = ([x, y]) => document.elementFromPoint(x, y)?.closest('button') ?? null;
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
    expect.soft([before.button, before.open, before.primary]).toEqual([1, 0, ['スピン', false]]);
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
    expect.soft([now.open, now.button, now.option, now.primary]).toEqual([0, 0, null, ['スピン', false]]);
    expect.soft(now.note).toBe(`入れ替えた：${surname(now, out)}→${surname(now, into)}`);
    return { now, out, into };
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
  await run(1, 4, day1.now.lineup, day1.now.note);
  // 2日目：1日目に外れた部員が補欠にいて、1日目に走った部員はいない
  const night = await readSwap(browser);
  expect.soft(night.option.sections).toEqual([5, 6, 7, 8]);
  expect.soft(night.option.bench).toContain(day1.out);
  expect.soft(night.option.bench.filter((id) => night.lineup.includes(id))).toEqual([]);
  expect.soft(night.note).toBe(null); // 1日目の印は残らない
  const day2 = await swap(7, night.option.bench.indexOf(day1.out), 'in'); // 補欠を先に選んでも同じ
  await run(5, 8, day2.now.lineup, day2.now.note);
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

// 「補欠と入れ替える」は、小さく見えても押せる場所が44px以上で、すぐ下の声のボタンとも主ボタンとも取り違えない（ふちの内と外を、本物の押しで）
test('race swap button', async ({ app, screen, browser }) => {
  const { net } = await enter({ app, screen, browser }, FULL);
  const state = async () => { const now = await readSwap(browser); return [now.open, (await read(browser)).picked, now.ran.length]; };
  const list = await checkButtons(browser);
  const by = Object.fromEntries(list.map((b) => [b.key, b]));
  const open = by['swap-open'];
  const nearest = Math.min(...['call-push', 'call-calm', 'go'].map((k) => by[k].top - open.bottom));
  console.log(`race swap button: 押せる場所 ${Math.round(open.right - open.left)}×${Math.round(open.bottom - open.top)}、下のボタンまで ${Math.round(nearest)}px`);
  expect.soft(nearest).toBeGreaterThanOrEqual(0);
  // 四つの辺の内側（2px）では開く
  const [cx, cy] = [(open.left + open.right) / 2, (open.top + open.bottom) / 2];
  for (const [x, y] of [[cx, open.top + 2], [cx, open.bottom - 2], [open.left + 2, cy], [open.right - 2, cy]]) {
    await tapAt(browser, x, y);
    expect.soft(await state()).toEqual([1, '', 0]);
    await key(browser, 'swap-close').tap();
  }
  // すぐ下の声のボタンの上のふち（2px 内側）：開かずに、声が選ばれる
  const calm = by['call-calm'];
  await tapAt(browser, (Math.max(calm.left, open.left) + Math.min(calm.right, open.right)) / 2, calm.top + 2);
  expect.soft(await state()).toEqual([0, 'calm', 0]);
  await call(browser, 'calm');
  // 左どなり（走者の名前の側）を押しても開かない
  await tapAt(browser, open.left - 3, open.top + (open.bottom - open.top) / 2);
  expect.soft(await state()).toEqual([0, '', 0]);
  await noProblems(browser, net);
});

// いちばん詰まった形（転倒の見込みの帯・繰り上げの知らせ・補欠4人）と、低い画面・狭い画面でも同じ
test('race swap sizes', async ({ app, browser }) => {
  const net = await guard(browser);
  for (const [width, height] of [[390, 844], [360, 560], [320, 560]]) {
    await browser.setViewport({ width, height });
    for (const preset of ['top', 'snow', 'swap']) {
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
