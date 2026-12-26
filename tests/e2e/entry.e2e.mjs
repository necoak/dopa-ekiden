// 【動き】の完了条件のテスト：区間エントリーの画面（docs/backlog.md の T-642 の1〜3・7、T-625 の2・3・6。docs/decisions.md D-059。持ち主：e2e）
// タイトルから入り、本物の操作（tap）で進める。見るのは、故障の部員がいて、補欠が2人以上いる年。
// 画面は「いちばん速い並び」から始まる。1人を押すと、ほかの全員の右に「入れ替えたら、8人の合計が何秒変わるか」が出る
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { PAGE, findRoad, guard, noTapGuard, useSeed, waitReady } from './support.mjs';

const PRIMARY = '#app [data-primary]';
const COUNT = 8; // 区間の数

const row = (browser, i) => browser.locator(`#app .person-press[data-key="slot-${i}"]`);
const reset = (browser) => browser.locator('#app .foot .desk [data-key="reset"]');
const noProblems = async (browser, net) => expect.soft([...(await browser.evaluate(() => window.__dopaProblems)), ...net]).toEqual([]);

// タイトルから区間エントリーまで進む。risky：転倒が起きうる区間（'4,5'・'4'・'5'・''）で道を選ぶとき。返すもの：net と、エンジンの見せる値（entry・部員・走れる部員の最初の並び）
async function enter({ app, screen, browser }, risky = null) {
  const net = await guard(browser);
  await browser.addInitScript(() => {
    // 押した瞬間の、見ている位置と、行と主ボタンの場所（押したあとに動いていないかを見る。帯は、主ボタンの上に重なって出るので、行も主ボタンも動かない）
    window.__places = () => ({ scroll: scrollY, tops: [...document.querySelectorAll('#app .person, #app [data-primary]')].map((n) => Math.round(n.getBoundingClientRect().top)) });
    addEventListener('click', () => { window.__clickedAt = window.__places(); }, true);
  });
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

// 画面の様子。上から、走れる部員の行の順
const read = (browser) => browser.evaluate(() => {
  const app = document.getElementById('app');
  const rows = [...app.querySelectorAll('.person')].filter((n) => n.querySelector('.person-press')); // 押せる行（走れる部員）。押す所は、行に重ねたボタン
  const text = (root, s) => { const n = root.querySelector(s); return n ? n.textContent : ''; };
  const above = (r) => (r.previousElementSibling?.matches('.slip-note') ? r.previousElementSibling.textContent : '');
  return {
    names: rows.map((r) => text(r, '.person-name')),
    tags: rows.map((r) => text(r, '.person-place')),
    abilities: [...app.querySelectorAll('.person')].map((r) => [...r.querySelectorAll('.person-ability')].map((n) => n.textContent).join('/')), // 故障の人も
    marks: rows.map((r) => [...r.querySelectorAll('.person-ability[data-mark]')].map((n) => n.getAttribute('data-field')).join()),
    sides: rows.map((r) => text(r, '.person-side')),
    picked: rows.map((r, i) => (r.querySelector('.person-press').getAttribute('aria-pressed') === 'true' ? i : -1)).filter((i) => i >= 0).join(),
    chips: rows.map((r, i) => (r.querySelector('.swap-diff.best-chip') ? i : -1)).filter((i) => i >= 0),
    slips: rows.map(above),
    head: text(app, '.lead h2'),
    desk: text(app, '.foot .desk-no') + text(app, '.foot .desk-who strong'),
    titles: [...app.querySelectorAll('.foot .desk .honor')].map((n) => n.textContent),
    say: text(app, '.foot .desk-say'),
    total: text(app, '.foot .desk-diff'),
    canReset: app.querySelectorAll('.foot [data-key="reset"]').length,
    primary: text(app, '[data-primary]'),
  };
});

// 秒の見せ方。画面の部品（ui.span・ui.diff）を使わずに書き、文字から秒へ戻すほうも持つ
const span = (sec) => {
  const s = Math.abs(sec);
  if (s < 60) return `${s}秒`;
  return s % 60 ? `${Math.floor(s / 60)}分${s % 60}秒` : `${s / 60}分`;
};
const diff = (sec) => (sec < 0 ? '−' : sec > 0 ? '+' : '±') + span(sec);
const swapText = (sec) => (sec ? `${span(sec)}${sec < 0 ? '速い' : 'おそい'}` : '同じ速さ');
const parse = (text) => {
  const [, sign, min, sec] = /^([−+±])(?:(\d+)分)?(?:(\d+)秒)?$/.exec(text);
  return (sign === '−' ? -1 : 1) * (Number(min || 0) * 60 + Number(sec || 0));
};
const totalText = (sec) => (sec > 0 ? `${span(sec)}おそくなる` : 'はじめと同じ速さ');
const swapped = (list, a, b) => list.map((x, i) => (i === a ? list[b] : i === b ? list[a] : x));

// 行を押し、見ている位置も、行と主ボタンの場所も動かないことを確かめる
async function press(browser, i) {
  await row(browser, i).tap();
  const at = await browser.evaluate(() => ({ clicked: window.__clickedAt, now: window.__places() }));
  expect.soft(at.now).toEqual(at.clicked);
}

// T-642 の1〜3：いちばん速い並びで開く。全員に5つの能力。区間に効く能力だけに印。1人を押すと、ほかの全員に、入れ替えたときの合計の差が出て、いちばんよい相手に印が付く（だれと替えてもおそくなるなら、付かない）
test('entry pick', async ({ app, screen, browser }) => {
  const { net, entry, order, who } = await enter({ app, screen, browser });
  const names = order.map((id) => who[id].name);
  const sum = (ids) => ids.slice(0, COUNT).reduce((s, id, i) => s + entry.fits[id][i].sec, 0);
  const keys = (i) => entry.sections[i].abilities.map((a) => a.key);
  const marked = (list) => ['speed', 'stamina', 'distance', 'hill', 'nerve'].concat(list).filter((k, i, all) => list.includes(k) && all.indexOf(k) === i);
  const start = await read(browser);
  expect.soft([start.names, start.head, start.picked, start.desk, start.total, start.canReset]).toEqual([names, 'いちばん速い並びにしてある', '', '', '', 0]);
  expect.soft(start.tags).toEqual(order.map((_, i) => (i < COUNT ? `${i + 1}区` : '補欠')));
  expect.soft(start.sides).toEqual(order.map((id, i) => (i < COUNT ? diff(entry.fits[id][i].sec) : '—')));
  // 走者も補欠も故障の人も、5つの能力が全部見える
  expect.soft(start.abilities).toEqual([...order, ...entry.unavailable].map((id) => who[id].abilities.map((a) => `${a.rank} ${a.value}`).join('/')));
  expect(start.abilities.every((x) => x.split('/').length === 5)).toBe(true);
  expect.soft(start.marks.map((x) => x.split(',').sort().join())).toEqual(order.map((_, i) => (i < COUNT ? marked(keys(i)).sort().join() : '')));

  for (const p of [0, 3, 7, COUNT, order.length - 1]) {
    await press(browser, p);
    const now = await read(browser);
    const me = who[order[p]];
    const diffs = order.map((_, i) => (i === p || (i >= COUNT && p >= COUNT) ? null : Math.max(0, sum(swapped(order, p, i)) - sum(order)))); // いちばん速い並びからは、速くならない
    const best = Math.min(...diffs.filter((d) => d !== null));
    expect.soft([now.picked, now.names, now.canReset]).toEqual([String(p), names, 0]);
    expect.soft(now.desk).toBe(`${p < COUNT ? `${p + 1}区` : '補欠'}${me.name}`);
    expect.soft(now.titles).toEqual(me.titles.map((t) => t.label)); // 称号の全部は、選んだときに
    expect.soft(now.say).toBe(best > 0 ? 'だれと替えても、おそくなる' : '替えても、速くならない');
    expect.soft(now.sides).toEqual(order.map((id, i) => {
      if (i === p) return '選択中';
      if (diffs[i] === null) return '—';
      const slip = p < COUNT ? entry.fits[id][p].slip : null;
      return (slip === null ? '' : `${slip}%`) + swapText(diffs[i]);
    }));
    expect.soft([p, now.chips]).toEqual([p, best > 0 ? [] : order.map((_, i) => i).filter((i) => diffs[i] === best)]); // だれと替えてもおそくなるなら、印は付かない
    if (p < COUNT) expect.soft(new Set(now.marks).size).toBe(1); // 板は、押した人の区間の能力の列に
    await press(browser, p); // 同じ行をもう一度押すと外れる
    expect.soft(await read(browser)).toEqual(start);
  }
  await noProblems(browser, net);
});

// T-642 の3：続けて別の行を押すと入れ替わる。補欠どうしは選び直し。故障の部員は選べない
test('entry swap', async ({ app, screen, browser }) => {
  const { net, entry, order, who } = await enter({ app, screen, browser });
  let names = order.map((id) => who[id].name);
  const check = async (picked) => {
    const now = await read(browser);
    expect.soft(now.names).toEqual(names);
    expect.soft(now.picked).toBe(picked);
    return now;
  };
  // 区間どうし（上から・下から）、区間 → 補欠、補欠 → 区間
  for (const [a, b] of [[0, 3], [7, 2], [1, COUNT], [order.length - 1, 5]]) {
    await press(browser, a);
    await check(String(a));
    await press(browser, b);
    names = swapped(names, a, b);
    const now = await check('');
    expect.soft(now.head).toBe('自分で替えた並び');
  }
  // 補欠どうしは選び直し。そのまま区間を押せば、選び直したほうが入る
  await press(browser, COUNT);
  await press(browser, COUNT + 1);
  await check(String(COUNT + 1));
  await press(browser, 6);
  names = swapped(names, COUNT + 1, 6);
  await check('');

  // 故障の部員：「故障」と出て、何も選んでいないときも、相手を選んだあとも、押しても変わらない
  const outs = () => browser.evaluate(() => [...document.querySelectorAll('#app .person')].filter((n) => !n.querySelector('.person-press')).map((n) => {
    n.scrollIntoView({ block: 'center' });
    n.click();
    return `${n.querySelector('.person-place').textContent} ${n.querySelector('.person-name').textContent} ${n.querySelector('.person-side').textContent}`;
  }));
  const wantOuts = entry.unavailable.map((id) => `故障 ${who[id].name} —`);
  expect.soft(await outs()).toEqual(wantOuts);
  await check('');
  await press(browser, 4);
  expect.soft(await outs()).toEqual(wantOuts);
  await check('4');
  await noProblems(browser, net);
});

// T-625 の2・3・6：予報に雪がある日の4区・5区の行のすぐ上にだけ「雪なら転倒 ○%」。入れ替えると、新しい部員の値に替わる。秒には混ざらない。
// 選んでいるあいだは、その区間を走ったときの見込みが、ほかの全員の右にも出る
for (const [name, risky] of [['both days', '4,5'], ['day 1', '4'], ['day 2', '5'], ['no snow', '']]) {
  test(`entry slip ${name}`, async ({ app, screen, browser }) => {
    const { net, entry, order } = await enter({ app, screen, browser }, risky);
    const days = [entry.forecast.out, entry.forecast.back].map((f) => f.odds.some((o) => o.label === '雪'));
    expect(days).toEqual([risky.includes('4'), risky.includes('5')]);
    // 上の予報の行：雪がありうる日は、その％
    expect.soft(await browser.evaluate(() => [...document.querySelectorAll('#app .lead-day')].map((n) => n.textContent))).toEqual([entry.forecast.out, entry.forecast.back].map((f, i) => {
      const snow = f.odds.find((o) => o.label === '雪');
      return `${i + 1}日目 ${snow ? `雪 ${snow.percent}%` : f.label}`;
    }));
    const rowsOf = risky ? risky.split(',').map((no) => Number(no) - 1) : [];
    let ids = order;
    const check = async () => {
      const now = await read(browser);
      expect.soft(now.slips).toEqual(ids.map((id, i) => (rowsOf.includes(i) ? `雪なら転倒 ${entry.fits[id][i].slip}%` : '')));
      expect.soft(now.sides.slice(0, COUNT)).toEqual(ids.slice(0, COUNT).map((id, i) => diff(entry.fits[id][i].sec)));
      return now;
    };
    const change = async (a, b) => {
      await press(browser, a);
      const { sides } = await read(browser);
      if (rowsOf.includes(a)) expect.soft(sides[b].startsWith(`${entry.fits[ids[b]][a].slip}%`)).toBe(true); // 相手を選ぶ前から、替えたあとの見込みが出ている
      else expect.soft(sides.join()).not.toContain('%');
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

// T-642 の3：1人押す → 損得が出る → 替える →「おそくなる」→ 戻す → 何も触らないときと同じ。替えた並びからは「速い」相手も出る。
// 見えていた損得のとおりに、合計が変わる
test('entry total', async ({ app, screen, browser }) => {
  const { net, entry, order } = await enter({ app, screen, browser });
  const sum = (ids) => ids.slice(0, COUNT).reduce((s, id, i) => s + entry.fits[id][i].sec, 0);
  const base = sum(order);
  const start = await read(browser);
  const secsOf = (now) => now.sides.slice(0, COUNT).map(parse).reduce((a, b) => a + b, 0); // 見えている秒を、読む人のように足す
  expect.soft(secsOf(start)).toBe(base);

  // いちばん速い並びから、いちばん損な入れ替え
  const pairs = Array.from({ length: COUNT }, (_, a) => order.map((_x, b) => [a, b]).slice(a + 1)).flat();
  const [a, b] = pairs.reduce((x, y) => (sum(swapped(order, ...y)) > sum(swapped(order, ...x)) ? y : x));
  const loss = sum(swapped(order, a, b)) - base;
  expect(loss).toBeGreaterThan(0);
  const change = async () => {
    await press(browser, a);
    const { sides } = await read(browser);
    await press(browser, b);
    return { told: sides[b].replace(/^\d+%/, ''), now: await read(browser) };
  };
  const one = await change();
  expect.soft([one.told, one.now.head, one.now.total, one.now.canReset]).toEqual([swapText(loss), '自分で替えた並び', totalText(loss), 1]);
  expect.soft(secsOf(one.now) - secsOf(start)).toBe(loss);
  // 替えた並びで同じ人を押すと、元の相手が「速い」で、印が付く
  await press(browser, a);
  const picking = await read(browser);
  expect.soft([picking.sides[b].replace(/^\d+%/, ''), picking.chips.includes(b), picking.say]).toEqual([swapText(-loss), true, '替えると、速くなる']);
  await press(browser, a);
  // 手で元に戻しても、戻すボタンでも、はじめと1文字も同じ
  const two = await change();
  expect.soft([two.told, two.now]).toEqual([swapText(-loss), start]);
  await change();
  await reset(browser).tap();
  const at = await browser.evaluate(() => ({ clicked: window.__clickedAt, now: window.__places() }));
  expect.soft(at.now).toEqual(at.clicked);
  expect.soft(await read(browser)).toEqual(start);
  // 2つ続けて入れ替えても、差ははじめとの差のまま。まとめて戻る
  let ids = order;
  for (const [x, y] of [[0, 7], [COUNT, 3]]) {
    await press(browser, x);
    await press(browser, y);
    ids = swapped(ids, x, y);
  }
  expect.soft((await read(browser)).total).toBe(totalText(sum(ids) - base));
  await reset(browser).tap();
  expect.soft(await read(browser)).toEqual(start);
  // 戻してから1タップで正月へ。何も触らないときと同じ、いちばん速い8人
  await browser.locator(PRIMARY).tap();
  const race = await browser.evaluate(() => { const v = globalThis.Dopa.ui.view(); return [v.phase, v.race?.lineup.map((x) => x.memberId)]; });
  expect.soft(race).toEqual(['race', entry.best]);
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
