// 【動き】の完了条件のテスト：区間エントリーの画面（docs/backlog.md の T-203 の5〜9、T-625 の2・3・6。持ち主：e2e）
// タイトルから入り、本物の操作（tap）で進める。見るのは、故障の部員がいて、入れ替えで合計が速くも遅くもなる年
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { PAGE, guard, noTapGuard, readRoads, useSeed, waitReady } from './support.mjs';

const PRIMARY = '#app [data-primary]';
const COUNT = 8; // 区間の数
const FASTER = -1;
const SLOWER = 1;

const row = (browser, i) => browser.locator(`#app .slot[data-key="slot-${i}"]`);
const reset = (browser) => browser.locator('#app [data-key="reset"]');
const noProblems = async (browser, net) => expect.soft([...(await browser.evaluate(() => window.__dopaProblems)), ...net]).toEqual([]);

// タイトルから区間エントリーまで進む。risky：転倒が起きうる区間（'4,5'・'4'・'5'・''）で道を選ぶとき。返すもの：net と、エンジンの見せる値（entry・部員・走れる部員の最初の並び）
async function enter({ app, screen, browser }, risky = null) {
  const net = await guard(browser);
  await browser.addInitScript(() => {
    // 押した瞬間の、見ている位置と、行と下の帯の場所（押したあとに動いていないかを見る）
    window.__places = () => ({ scroll: scrollY, tops: [...document.querySelectorAll('#app .slot, #app .foot')].map((n) => Math.round(n.getBoundingClientRect().top)) });
    addEventListener('click', () => { window.__clickedAt = window.__places(); }, true);
  });
  await app.open(PAGE);
  await waitReady(browser);
  await noTapGuard(browser);
  const fits = (e) => e.out > 0 && e.out < 3 && e.best < 0 && e.worst > 0 && (risky === null || e.risky.join() === risky); // 補欠は2人より多い
  const road = (await readRoads(browser, { count: 200 })).find((r) => r.entries.length > 0 && fits(r.entries[0]));
  expect(road).toBeDefined();
  await useSeed(browser, road.seed);
  await screen.getByRole('button', '通常ではじめる').tap();
  await browser.locator(PRIMARY).tap();
  for (let i = 0; i < 40; i++) {
    const at = await browser.evaluate(() => document.getElementById('app').getAttribute('data-screen'));
    if (at === 'entry') break;
    if (at === 'recruit') for (const n of [0, 1, 2]) await browser.locator('#app button[aria-pressed]').nth(n).tap();
    await browser.locator(PRIMARY).tap();
  }
  const data = await browser.evaluate(() => {
    const v = globalThis.Dopa.ui.view();
    return { phase: v.phase, entry: v.entry, members: v.members };
  });
  expect(data.phase).toBe('entry');
  const { auto, unavailable } = data.entry;
  expect(unavailable.length).toBeGreaterThan(0);
  const bench = data.members.map((m) => m.id).filter((id) => !auto.includes(id) && !unavailable.includes(id));
  expect(bench.length).toBeGreaterThanOrEqual(2);
  return { net, ...data, order: [...auto, ...bench], who: Object.fromEntries(data.members.map((m) => [m.id, m])) };
}

// 画面の様子。names：上から走れる部員の名前、picked：選んだ行、trials：行ごとの「○区なら」、slips：行ごとの「雪なら転倒 ○%」（なければ空）、detail：下の帯に出た部員と能力、total：合計の文
const read = (browser) => browser.evaluate(() => {
  const rows = [...document.querySelectorAll('#app .slot:not([disabled])')];
  const text = (root, s) => { const n = root.querySelector(s); return n ? n.textContent : ''; };
  const app = document.getElementById('app');
  return {
    names: rows.map((r) => text(r, '.slot-name')),
    secs: rows.map((r) => text(r, '.slot-sec')),
    picked: rows.map((r, i) => (r.getAttribute('aria-pressed') === 'true' ? i : -1)).filter((i) => i >= 0).join(),
    trials: rows.map((r) => text(r, '.trial')),
    slips: rows.map((r) => text(r, '.slot-slip')),
    detail: text(app, '.desk-name') + text(app, '.desk .abilities'),
    total: text(app, '.desk-total strong'),
    canReset: app.querySelector('[data-key="reset"]') ? !app.querySelector('[data-key="reset"]').disabled : null,
  };
});

// 秒の見せ方。画面の部品（ui.span・ui.diff）を使わずに書き、文字から秒へ戻すほうも持つ
const span = (sec) => {
  const s = Math.abs(sec);
  if (s < 60) return `${s}秒`;
  return s % 60 ? `${Math.floor(s / 60)}分${s % 60}秒` : `${s / 60}分`;
};
const diff = (sec) => (sec < 0 ? '−' : sec > 0 ? '+' : '±') + span(sec);
const parse = (text) => {
  const [, sign, min, sec] = /^([−+±])(?:(\d+)分)?(?:(\d+)秒)?$/.exec(text);
  return (sign === '−' ? -1 : 1) * (Number(min || 0) * 60 + Number(sec || 0));
};
const totalText = (sec) => (sec === 0 ? 'おまかせと同じ' : `おまかせより ${span(sec)}${sec < 0 ? '速い' : '遅い'}`);

// 行を押し、見ている位置も、行と下の帯の場所も動かないことを確かめる（T-203 の7）
async function press(browser, i) {
  await row(browser, i).tap();
  const at = await browser.evaluate(() => ({ clicked: window.__clickedAt, now: window.__places() }));
  expect.soft(at.now).toEqual(at.clicked);
}
const swapped = (list, a, b) => list.map((x, i) => (i === a ? list[b] : i === b ? list[a] : x));

// T-203 の5：行を押すと、その部員の5つの能力と、ほかの行にその区間の適性と秒が出る
test('entry pick', async ({ app, screen, browser }) => {
  const { net, entry, order, who } = await enter({ app, screen, browser });
  const names = order.map((id) => who[id].name);
  const shown = (label, f) => `${label}なら${f.rank} ${f.value}${diff(f.sec)}${f.slip === null ? '' : `転倒 ${f.slip}%`}`; // その日の予報に雪があれば、替えたあとの見込みも
  const start = await read(browser);
  expect.soft(start.names).toEqual(names); // おまかせの並びで開く
  expect.soft([start.picked, start.trials.join(''), start.detail]).toEqual(['', '', '']);

  for (const p of [0, 3, 7, COUNT, order.length - 1]) {
    await press(browser, p);
    const now = await read(browser);
    const me = who[order[p]];
    expect(me.abilities.length).toBe(5);
    expect.soft(now.picked).toBe(String(p));
    expect.soft(now.names).toEqual(names);
    expect.soft(now.detail).toBe(me.name + me.abilities.map((a) => `${a.label}${a.rank} ${a.value}`).join(''));
    expect.soft(now.trials).toEqual(order.map((id, i) => {
      if (i === p) return '';
      if (p < COUNT) return shown(entry.sections[p].name, entry.fits[id][p]); // その行の部員が、選んだ区間を走ったら
      return i < COUNT ? shown(me.name.split(' ')[0], entry.fits[me.id][i]) : ''; // 選んだ補欠が、その区間を走ったら
    }));
    await press(browser, p); // 同じ行をもう一度押すと外れる
    expect.soft(await read(browser)).toEqual(start);
  }
  await noProblems(browser, net);
});

// T-203 の6・7：続けて別の行を押すと入れ替わる。補欠どうしは選び直し。故障の部員は選べない
test('entry swap', async ({ app, screen, browser }) => {
  const { net, entry, order, who } = await enter({ app, screen, browser });
  let names = order.map((id) => who[id].name);
  const check = async (picked) => {
    const now = await read(browser);
    expect.soft(now.names).toEqual(names);
    expect.soft(now.picked).toBe(picked);
  };
  // 区間どうし（上から・下から）、区間 → 補欠、補欠 → 区間
  for (const [a, b] of [[0, 3], [7, 2], [1, COUNT], [order.length - 1, 5]]) {
    await press(browser, a);
    await check(String(a));
    await press(browser, b);
    names = swapped(names, a, b);
    await check('');
  }
  // 補欠どうしは選び直し。そのまま区間を押せば、選び直したほうが入る
  await press(browser, COUNT);
  await press(browser, COUNT + 1);
  await check(String(COUNT + 1));
  await press(browser, 6);
  names = swapped(names, COUNT + 1, 6);
  await check('');

  // 故障の部員：「故障」と出て、何も選んでいないときも、相手を選んだあとも、押しても変わらない
  const outs = () => browser.evaluate(() => [...document.querySelectorAll('#app .slot[disabled]')].map((n) => {
    n.scrollIntoView({ block: 'center' });
    n.click(); // 押せない行は tap が待ち続けるので、ページの中で押す
    return `${n.querySelector('.badge').textContent} ${n.querySelector('.slot-name').textContent}`;
  }));
  const wantOuts = entry.unavailable.map((id) => `故障 ${who[id].name}`);
  expect.soft(await outs()).toEqual(wantOuts);
  await check('');
  await press(browser, 4);
  expect.soft(await outs()).toEqual(wantOuts);
  await check('4');
  await noProblems(browser, net);
});

// T-625 の2・3・6：予報に雪がある日の4区・5区にだけ「雪なら転倒 ○%」。入れ替えると、新しい部員の値に替わる。秒と合計には混ざらない
for (const [name, risky] of [['both days', '4,5'], ['day 1', '4'], ['day 2', '5'], ['no snow', '']]) {
  test(`entry slip ${name}`, async ({ app, screen, browser }) => {
    const { net, entry, order } = await enter({ app, screen, browser }, risky);
    const days = [entry.forecast.out, entry.forecast.back].map((f) => f.odds.some((o) => o.label === '雪'));
    expect(days).toEqual([risky.includes('4'), risky.includes('5')]);
    const rowsOf = risky ? risky.split(',').map((no) => Number(no) - 1) : [];
    let ids = order;
    const check = async () => {
      const now = await read(browser);
      expect.soft(now.slips).toEqual(ids.map((id, i) => (rowsOf.includes(i) ? `雪なら転倒 ${entry.fits[id][i].slip}%` : '')));
      expect.soft(now.secs.slice(0, COUNT)).toEqual(ids.slice(0, COUNT).map((id, i) => diff(entry.fits[id][i].sec)));
      return now;
    };
    const change = async (a, b) => {
      await press(browser, a);
      // 相手を選ぶ前から、替えたあとの見込みが出ている
      const trials = (await read(browser)).trials;
      const at = rowsOf.includes(a) ? entry.fits[ids[b]][a] : rowsOf.includes(b) && a >= COUNT ? entry.fits[ids[a]][b] : null;
      if (at) expect.soft(trials[b]).toContain(`転倒 ${at.slip}%`);
      await press(browser, b);
      ids = swapped(ids, a, b);
      return check();
    };
    const start = await check();
    for (const i of rowsOf) {
      const slip = (k) => entry.fits[ids[k]][i].slip;
      // 見込みの違う補欠・違う区間の部員を、その行に入れる
      const bench = ids.findIndex((_, k) => k >= COUNT && slip(k) !== slip(i));
      expect(bench).toBeGreaterThan(0);
      const before = (await read(browser)).slips[i];
      const after = (await change(i, bench)).slips[i]; // 区間 → 補欠
      expect.soft(after).not.toBe(before);
      expect.soft((await change(bench, i)).slips[i]).toBe(before); // 補欠 → 区間で、元どおり
      const other = ids.findIndex((_, k) => k < 3 && slip(k) !== slip(i));
      expect(other).toBeGreaterThanOrEqual(0);
      expect.soft((await change(other, i)).slips[i]).not.toBe(before);
    }
    await change(3, 4); // 4区と5区どうし
    await change(COUNT, 6); // 転倒の起きない区間を替えても、ほかの行は変わらない
    await reset(browser).tap();
    ids = order;
    expect.soft(await check()).toEqual(start);
    await noProblems(browser, net);
  });
}

// T-203 の8：合計の差（速い・遅い・同じ）と「おまかせに戻す」
test('entry total', async ({ app, screen, browser }) => {
  const { net, entry, order } = await enter({ app, screen, browser });
  const sum = (ids) => ids.slice(0, COUNT).reduce((s, id, i) => s + entry.fits[id][i].sec, 0);
  const base = sum(order);
  const start = await read(browser);
  expect.soft([start.total, start.canReset]).toEqual(['おまかせと同じ', false]);
  const secsOf = (now) => now.secs.slice(0, COUNT).map(parse).reduce((a, b) => a + b, 0); // 見えている秒を、読む人のように足す
  expect.soft(secsOf(start)).toBe(base);

  // おまかせから1回の入れ替えで、向きが sign になるもの
  const find = (sign) => {
    for (let a = 0; a < COUNT; a++) for (let b = a + 1; b < order.length; b++) if (Math.sign(sum(swapped(order, a, b)) - base) === sign) return [a, b];
    throw new Error('入れ替えが見つからない');
  };
  for (const sign of [FASTER, SLOWER]) {
    const [a, b] = find(sign);
    const change = async () => {
      await press(browser, a);
      await press(browser, b);
      return read(browser);
    };
    const now = await change();
    const want = sum(swapped(order, a, b)) - base;
    expect.soft([now.total, now.canReset]).toEqual([totalText(want), true]);
    expect.soft(secsOf(now) - secsOf(start)).toBe(want);
    expect.soft(await change()).toEqual(start); // 手で元に戻しても「同じ」
    await change();
    await reset(browser).tap();
    const at = await browser.evaluate(() => ({ clicked: window.__clickedAt, now: window.__places() }));
    expect.soft(at.now).toEqual(at.clicked);
    expect.soft(await read(browser)).toEqual(start);
  }
  // 2つ続けて入れ替えても、差はおまかせとの差のまま。まとめて戻る
  let ids = order;
  for (const [a, b] of [[0, 7], [COUNT, 3]]) {
    await press(browser, a);
    await press(browser, b);
    ids = swapped(ids, a, b);
  }
  expect.soft((await read(browser)).total).toBe(totalText(sum(ids) - base));
  await reset(browser).tap();
  expect.soft(await read(browser)).toEqual(start);
  await noProblems(browser, net);
});

// T-203 の9：画面で並べたとおりの8人が、1区から順にエンジンに渡る
test('entry go', async ({ app, screen, browser }) => {
  const { net, order, who } = await enter({ app, screen, browser });
  let ids = order;
  for (const [a, b] of [[0, 6], [COUNT, 3], [5, 1]]) {
    await press(browser, a);
    await press(browser, b);
    ids = swapped(ids, a, b);
  }
  const { names } = await read(browser);
  expect.soft(names).toEqual(ids.map((id) => who[id].name));
  await press(browser, 2); // 行を選んだままでも、並びは変わらずに進む
  await browser.locator(PRIMARY).tap();
  const race = await browser.evaluate(() => {
    const v = globalThis.Dopa.ui.view();
    return { phase: v.phase, lineup: v.race && v.race.lineup.map((x) => `${x.section} ${x.memberId} ${x.name}`) };
  });
  expect.soft(race).toEqual({ phase: 'race', lineup: ids.slice(0, COUNT).map((id, i) => `${i + 1} ${id} ${names[i]}`) });
  await noProblems(browser, net);
});
