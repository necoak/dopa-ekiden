// 【動き】の完了条件のテスト：区間エントリーの画面（docs/decisions.md D-059・D-076、T-625 の2・3・6。持ち主：e2e）
// タイトルから入り、本物の操作（tap）で進める。見るのは、故障の部員がいて、補欠が2人以上いる年。
// 画面は「いちばん速い並び」から始まる。走る8人のカードを押すと板が出て、走れる全員から選べる。選んだ人といまの人が、場所を入れ替わる
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { PAGE, findRoad, guard, noTapGuard, useSeed, waitReady } from './support.mjs';

const PRIMARY = '#app [data-primary]';
const COUNT = 8; // 区間の数

const press = (browser, key) => browser.locator(`#app [data-key="${key}"]`).tap();
const noProblems = async (browser, net) => expect.soft([...(await browser.evaluate(() => window.__dopaProblems)), ...net]).toEqual([]);

// タイトルから区間エントリーまで進む。risky：転倒が起きうる区間（'4,5'・'4'・'5'・''）で道を選ぶとき。返すもの：net と、エンジンの見せる値（entry・部員・走れる部員の最初の並び）
async function enter({ app, screen, browser }, risky = null) {
  const net = await guard(browser);
  await app.open(PAGE);
  await waitReady(browser);
  await noTapGuard(browser);
  const fits = (e) => e.out > 0 && e.out < 3 && e.worst > 0 && (risky === null || e.risky.join() === risky); // 補欠は2人より多い
  const road = await findRoad(browser, (r) => r.entries.length > 0 && fits(r.entries[0]), { years: 2 });
  await useSeed(browser, road.seed);
  await screen.getByRole('button', '通常ではじめる').tap();
  await browser.locator(PRIMARY).tap();
  for (let i = 0; i < 40; i++) {
    const at = await browser.evaluate(() => document.getElementById('app').getAttribute('data-screen'));
    if (at === 'entry') break;
    await browser.locator(PRIMARY).tap();
  }
  const data = await browser.evaluate(() => {
    const v = globalThis.Dopa.ui.view();
    return { phase: v.phase, entry: v.entry, members: v.members };
  });
  expect(data.phase).toBe('entry');
  const { best, unavailable } = data.entry;
  expect(unavailable.length).toBeGreaterThan(0);
  const bench = data.members.map((m) => m.id).filter((id) => !best.includes(id) && !unavailable.includes(id));
  expect(bench.length).toBeGreaterThanOrEqual(2);
  return { net, ...data, order: [...best, ...bench], who: Object.fromEntries(data.members.map((m) => [m.id, m])) };
}

// 画面に出ているもの。cards：走る8人のカード（1区から順）。sheet：開いている板（なければ null）
const read = (browser) => browser.evaluate(() => {
  const app = document.getElementById('app');
  const screen = app.querySelector(':scope > .screen:last-child');
  const text = (root, s) => root.querySelector(s)?.textContent ?? null;
  const band = (root) => [text(root, '.change-lead'), text(root, '.change-main'), text(root, '.change-note')];
  const box = app.querySelector('.sheet');
  return {
    ask: text(screen, '.ask h2'),
    days: [...screen.querySelectorAll('.day')].map((n) => [...n.children].map((x) => x.textContent).join(' ')),
    cards: [...screen.querySelectorAll('.opener')].map((n) => ({ key: n.getAttribute('data-key'), name: text(n, '.opt-title'), section: text(n, '.opt-sub'), value: text(n, '.opener-value'), own: n.hasAttribute('data-own') && n.getAttribute('data-own') !== 'false', flag: text(n, '.opener-flag'), like: text(n, '.like'), lit: Boolean(n.querySelector('.like[data-lit]:not([data-lit="false"])')) })),
    looks: [...screen.querySelectorAll('.look')].map((n) => n.textContent),
    band: band(screen),
    reset: screen.querySelectorAll('[data-key="reset"]').length,
    primary: text(screen, '[data-primary]'),
    scroll: scrollY,
    sheet: box && {
      title: text(box, '.sheet-title'),
      look: text(box, '.look'),
      people: [...box.querySelectorAll('.opt')].map((n) => ({ id: n.querySelector('input').value, on: n.querySelector('input').checked, name: n.querySelector('.opt-title').firstChild.textContent, sub: text(n, '.opt-sub'), best: Boolean(n.querySelector('.opt-best')), figure: text(n, '.opt-figure') })),
      band: band(box),
    },
  };
});
// 「全員の能力」の板の、選手の行
const readTable = (browser) => browser.evaluate(() => [...document.querySelectorAll('#app .sheet .person')].map((n) => {
  const text = (s) => n.querySelector(s)?.textContent ?? '';
  return {
    name: text('.person-name'), tag: text('.person-place'), side: text('.person-side'),
    abilities: [...n.querySelectorAll('.person-ability')].map((x) => x.textContent).join('/'),
    marks: [...n.querySelectorAll('.person-ability[data-mark]')].map((x) => x.getAttribute('data-field')).sort().join(),
    slip: n.previousElementSibling?.matches('.slip-note') ? n.previousElementSibling.textContent : '',
  };
}));

// 秒の見せ方。画面の部品（ui.span・ui.diff）を使わずに書く
const span = (sec) => {
  const s = Math.abs(sec);
  if (s < 60) return `${s}秒`;
  return s % 60 ? `${Math.floor(s / 60)}分${s % 60}秒` : `${s / 60}分`;
};
const diff = (sec) => (sec < 0 ? '−' : sec > 0 ? '+' : '±') + span(sec);
const flat = (t) => t.replace(/ /g, '');
const surname = (name) => name.split(' ')[0];
const crossed = (list, a, b) => list.map((x, i) => (i === a ? list[b] : i === b ? list[a] : x));
const place = (i) => (i < COUNT ? `${i + 1}区` : '補欠');
const sum = (entry, ids) => ids.slice(0, COUNT).reduce((s, id, i) => s + entry.fits[id][i].sec, 0);
const isBest = (entry, ids) => ids.slice(0, COUNT).join() === entry.best.join();
const speed = (entry, ids) => {
  const late = sum(entry, ids) - sum(entry, entry.best);
  return isBest(entry, ids) ? 'いちばん速い' : late > 0 ? `${span(late)} おそくなる` : 'いちばんと同じ速さ';
};

// いまの並び ids（先頭の8人が1区から順の走者、残りが補欠）のとおりの画面か
function checkCards(now, { entry, who }, ids) {
  const changed = !isBest(entry, ids);
  expect.soft(now.cards).toEqual(ids.slice(0, COUNT).map((id, i) => {
    const fit = entry.fits[id][i];
    return { key: `slot-${i}`, name: surname(who[id].name), section: `${i + 1}区`, value: `${fit.rank} ${fit.value}`, own: entry.best[i] !== id, flag: fit.slip === null ? null : `転倒 ${fit.slip}%`, like: who[id].like ? who[id].like.mark : null, lit: Boolean(who[id].like) && entry.lit.includes(id) };
  }));
  expect.soft([now.ask, now.primary, now.reset]).toEqual(['この並びで走る？', 'この並びで走る', changed ? 1 : 0]);
  expect.soft(now.band).toEqual([changed ? '自分で替えた並びは、全体で' : 'この並びは', speed(entry, ids), null]);
}
// 区間 at の板（開いたときの並びは base、いまは ids）のとおりか
function checkSheet(now, { entry, who }, at, base, ids) {
  const was = base[at];
  const chosen = ids[at];
  const list = [...base].sort((a, b) => (b === was) - (a === was) || entry.fits[b][at].value - entry.fits[a][at].value || base.indexOf(a) - base.indexOf(b));
  expect.soft(now.sheet.title).toBe(`${at + 1}区を、だれに走らせる？`);
  for (const a of entry.sections[at].abilities) expect.soft(now.sheet.look).toContain(a.label); // 効く能力
  expect.soft(now.sheet.people.map((x) => ({ ...x, figure: flat(x.figure) }))).toEqual(list.map((id) => { // 走れる全員。いまの人が先頭で、あとは、その区間の力の順
    const fit = entry.fits[id][at];
    const more = fit.slip !== null ? `・転倒 ${fit.slip}%` : who[id].like ? `・${who[id].like.label}` : '';
    return { id, on: id === chosen, name: surname(who[id].name), sub: `${id === was ? 'いまの' : ''}${place(base.indexOf(id))}${more}`, best: id === entry.best[at], figure: flat(`${at + 1}区の力${fit.rank}${fit.value}`) };
  }));
  expect.soft(now.sheet.band).toEqual(chosen === was
    ? ['いまの並びは、全体で', speed(entry, ids), null]
    : [`${surname(who[chosen].name)}に替えると、全体で`, speed(entry, ids), `${surname(who[was].name)}は ${place(ids.indexOf(was))}へ`]);
}
// 区間 at を、id に替える。板を開いて、選んで、とじる。→ 新しい並び。見ている位置は動かない
async function change(browser, data, ids, at, id) {
  await press(browser, `slot-${at}`);
  const { scroll } = await read(browser);
  checkSheet(await read(browser), data, at, ids, ids);
  await press(browser, `runner-${id}`);
  const next = crossed(ids, at, ids.indexOf(id));
  const picked = await read(browser);
  checkSheet(picked, data, at, ids, next);
  checkCards(picked, data, next); // 後ろの画面も、もう替わっている
  await press(browser, 'sheet-close');
  const now = await read(browser);
  expect.soft([now.sheet, now.scroll]).toEqual([null, scroll]);
  checkCards(now, data, next);
  return next;
}

// いちばん速い並びで開く。故障の人の名前が出る。「全員の能力を見る」には、走者・補欠・故障の全員の5つの能力があり、走る区間に効く能力だけに印が付く。開けてとじても、何も替わらない
test('entry open', async ({ app, screen, browser }) => {
  const data = await enter({ app, screen, browser });
  const { net, entry, order, who } = data;
  const start = await read(browser);
  checkCards(start, data, order);
  expect.soft(start.looks).toContain(`故障で走れない：${entry.unavailable.map((id) => surname(who[id].name)).join('・')}`);
  const html = await browser.evaluate(() => document.getElementById('app').innerHTML);
  await press(browser, 'table');
  const rows = await readTable(browser);
  const all = [...order, ...entry.unavailable];
  expect.soft(rows.map((r) => [r.name, r.tag])).toEqual(all.map((id, i) => [who[id].name, i < order.length ? place(i) : '故障']));
  expect.soft(rows.map((r) => r.abilities)).toEqual(all.map((id) => who[id].abilities.map((a) => `${a.rank} ${a.value}`).join('/')));
  expect(rows.every((r) => r.abilities.split('/').length === 5)).toBe(true);
  expect.soft(rows.map((r) => r.marks)).toEqual(all.map((_, i) => (i < COUNT ? entry.sections[i].abilities.map((a) => a.key).sort().join() : '')));
  expect.soft(rows.map((r) => r.side)).toEqual(all.map((id, i) => (i < COUNT ? diff(entry.fits[id][i].sec) : '—')));
  await press(browser, 'sheet-close');
  expect.soft((await browser.evaluate(() => document.getElementById('app').innerHTML)) === html).toBe(true);
  await noProblems(browser, net);
});

// どこからどこへでも替えられる：同じ日の区間どうし・1日目と2日目・補欠から・区間から補欠へ。続けて替えても、いまの並びから。
// 板の中で何人か選び直しても、替わるのは最後に選んだ1組だけで、いまの人を選べば元に戻る。故障の人は、選ぶ所に出ない
test('entry change', async ({ app, screen, browser }) => {
  const data = await enter({ app, screen, browser });
  const { net, entry, order } = data;
  let ids = order;
  for (const [at, from] of [[0, 3], [2, 6], [7, 1], [1, COUNT], [5, order.length - 1]]) ids = await change(browser, data, ids, at, ids[from]);
  // 選び直し
  await press(browser, 'slot-4');
  for (const id of [ids[0], ids[COUNT], ids[6]]) {
    await press(browser, `runner-${id}`);
    checkSheet(await read(browser), data, 4, ids, crossed(ids, 4, ids.indexOf(id)));
  }
  await press(browser, `runner-${ids[4]}`);
  checkSheet(await read(browser), data, 4, ids, ids);
  await press(browser, 'sheet-close');
  checkCards(await read(browser), data, ids);
  // 8区間 × 走れる全員の、全部の組み合わせ（ページの中の click() で）
  const wrong = await browser.evaluate(([start, count, out]) => {
    const { ui } = globalThis.Dopa;
    const bad = [];
    const on = (key) => document.querySelector(`#app [data-key="${key}"]`);
    for (let at = 0; at < count; at++) for (const id of start) {
      ui.show('entry');
      on(`slot-${at}`).click();
      if (out.some((x) => on(`runner-${x}`))) bad.push(`${at + 1}区の板に、故障の人がいる`);
      on(`runner-${id}`).click();
      on('sheet-close').click();
      const want = start.slice();
      const from = start.indexOf(id);
      [want[at], want[from]] = [want[from], want[at]];
      const slots = ui.app.local.slots ?? start;
      if (slots.join() !== want.join()) bad.push(`${at + 1}区を ${id} に：${slots.join()}`);
    }
    ui.show('entry');
    return bad;
  }, [order, COUNT, entry.unavailable]);
  expect.soft(wrong).toEqual([]);
  await noProblems(browser, net);
});

// T-625 の2・3・6：予報に雪がある日の4区・5区のカードにだけ「転倒 ○%」。替えると、新しい部員の値に替わる。秒には混ざらない。板でも、全員の見込みが出る（checkSheet）
for (const [name, risky] of [['both days', '4,5'], ['day 1', '4'], ['day 2', '5'], ['no snow', '']]) {
  test(`entry slip ${name}`, async ({ app, screen, browser }) => {
    const data = await enter({ app, screen, browser }, risky);
    const { net, entry, order, who } = data;
    const rowsOf = risky ? risky.split(',').map((no) => Number(no) - 1) : [];
    const days = [entry.forecast.out, entry.forecast.back].map((f) => f.odds.some((o) => o.label === '雪'));
    expect(days).toEqual([risky.includes('4'), risky.includes('5')]);
    const start = await read(browser);
    checkCards(start, data, order);
    expect.soft(start.cards.map((c, i) => (c.flag ? i : -1)).filter((i) => i >= 0)).toEqual(rowsOf);
    // 見出しの予報：雪がありうる日は、その％
    expect.soft(start.days).toEqual([entry.forecast.out, entry.forecast.back].map((f, i) => {
      const snow = f.odds.find((o) => o.label === '雪');
      return `${i + 1}日目 ${snow ? `雪 ${snow.percent}%` : f.label}`;
    }));
    let ids = order;
    for (const i of rowsOf) { // 見込みの違う人を入れると、その人の値になる
      const other = ids.find((id) => entry.fits[id][i].slip !== entry.fits[ids[i]][i].slip);
      expect(other).toBeDefined();
      const before = (await read(browser)).cards[i].flag;
      ids = await change(browser, data, ids, i, other);
      expect.soft((await read(browser)).cards[i].flag).not.toBe(before);
    }
    ids = await change(browser, data, ids, 6, ids[COUNT]); // 転倒の起きない区間を替えても、ほかのカードは変わらない
    // 「全員の能力」では、雪なら転ぶ区間の行のすぐ上にだけ
    await press(browser, 'table');
    const rows = await readTable(browser);
    expect.soft(rows.map((r) => r.slip)).toEqual([...ids, ...entry.unavailable].map((id, i) => (rowsOf.includes(i) ? `雪なら転倒 ${entry.fits[id][i].slip}%` : '')));
    expect.soft(rows.slice(0, COUNT).map((r) => r.name)).toEqual(ids.slice(0, COUNT).map((id) => who[id].name));
    await press(browser, 'sheet-close');
    await noProblems(browser, net);
  });
}

// 替える →「おそくなる」→ 戻す → はじめと1文字も同じ。手で元の人に戻しても、戻すボタンでも。おそくなる秒は、「全員の能力」に見えている秒の合計の差と同じ。戻してから走ると、いちばん速い8人
test('entry reset', async ({ app, screen, browser }) => {
  const data = await enter({ app, screen, browser });
  const { net, entry, order } = data;
  const look = () => browser.evaluate(() => document.getElementById('app').innerHTML);
  const start = await look();
  const parse = (text) => { const [, sign, min, sec] = /^([−+±])(?:(\d+)分)?(?:(\d+)秒)?$/.exec(text); return (sign === '−' ? -1 : 1) * (Number(min || 0) * 60 + Number(sec || 0)); };
  const seen = async () => { // 見えている秒を、読む人のように足す
    await press(browser, 'table');
    const total = (await readTable(browser)).slice(0, COUNT).map((r) => parse(r.side)).reduce((a, b) => a + b, 0);
    await press(browser, 'sheet-close');
    return total;
  };
  const base = await seen();
  // いちばん損な入れ替え
  const pairs = Array.from({ length: COUNT }, (_, a) => order.map((_x, b) => [a, b]).slice(a + 1)).flat();
  const [a, b] = pairs.reduce((x, y) => (sum(entry, crossed(order, ...y)) > sum(entry, crossed(order, ...x)) ? y : x));
  const loss = sum(entry, crossed(order, a, b)) - sum(entry, order);
  expect(loss).toBeGreaterThan(0);
  let ids = await change(browser, data, order, a, order[b]);
  expect.soft([(await read(browser)).band[1], (await seen()) - base]).toEqual([`${span(loss)} おそくなる`, loss]);
  ids = await change(browser, data, ids, a, order[a]); // 手で戻す
  expect.soft([ids, (await look()) === start]).toEqual([order, true]);
  for (const [x, y] of [[0, 7], [COUNT - 1, COUNT]]) ids = await change(browser, data, ids, x, ids[y]);
  await press(browser, 'reset');
  expect.soft((await look()) === start).toBe(true);
  await browser.locator(PRIMARY).tap();
  const race = await browser.evaluate(() => { const v = globalThis.Dopa.ui.view(); return [v.phase, v.race?.lineup.map((x) => x.memberId)]; });
  expect.soft(race).toEqual(['race', entry.best]);
  await noProblems(browser, net);
});

// T-203 の9：画面で並べたとおりの8人が、1区から順にエンジンに渡る
test('entry go', async ({ app, screen, browser }) => {
  const data = await enter({ app, screen, browser });
  const { net, order, who } = data;
  let ids = order;
  for (const [at, from] of [[0, 6], [3, COUNT], [5, 1]]) ids = await change(browser, data, ids, at, ids[from]);
  await browser.locator(PRIMARY).tap();
  const race = await browser.evaluate(() => {
    const v = globalThis.Dopa.ui.view();
    return { phase: v.phase, lineup: v.race && v.race.lineup.map((x) => `${x.section} ${x.memberId} ${x.name}`) };
  });
  expect.soft(race).toEqual({ phase: 'race', lineup: ids.slice(0, COUNT).map((id, i) => `${i + 1} ${id} ${who[id].name}`) });
  await noProblems(browser, net);
});
