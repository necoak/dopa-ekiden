// 【動き】の完了条件のテスト：勧誘と練習の画面（docs/backlog.md の T-202 の3・4・6、T-606 の1〜3・5）と、上の帯の大学名（持ち主：e2e）
// タイトルから入り、本物の操作（tap）で進める
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { PAGE, guard, noTapGuard, readRoads, useSeed, waitReady } from './support.mjs';

const FIXED_RANDOM = 0.5; // 画面が決めるシードを毎回同じにする（落ちたときに同じ道をたどれるように）
const PRIMARY = '#app [data-primary]';
const CANDIDATE = '#app button[aria-pressed]'; // 候補の札
const MEMBER = '#app button[aria-expanded]'; // 部員の行

// タイトルから勧誘の画面に入る。name：大学名（なければおまかせのまま）。road：この条件に合う道（support.mjs の readRoads）のシードで始める
async function enter({ app, screen, browser }, { name, road } = {}) {
  const net = await guard(browser);
  await browser.addInitScript((v) => {
    Math.random = () => v;
    // 押した瞬間の、見ている位置（押したあとに動いていないかを見る）
    addEventListener('click', () => { window.__clickedAt = scrollY; }, true);
  }, FIXED_RANDOM);
  await app.open(PAGE);
  await waitReady(browser);
  await noTapGuard(browser);
  if (road) {
    const found = (await readRoads(browser)).find(road);
    expect(found).toBeDefined();
    await useSeed(browser, found.seed);
  }
  await screen.getByRole('button', '通常ではじめる').tap();
  if (name !== undefined) await screen.getByLabel('大学名').fill(name);
  await browser.locator(PRIMARY).tap();
  expect(await screenOf(browser)).toBe('recruit');
  return net;
}

const screenOf = (browser) => browser.evaluate(() => document.getElementById('app').getAttribute('data-screen'));
const noProblems = async (browser, net) => expect.soft([...(await browser.evaluate(() => window.__dopaProblems)), ...net]).toEqual([]);

// 選んでいる候補の番号（上から0始まり）と、主ボタンの文言・押せるか
const readPicks = (browser) => browser.evaluate(([candidate, primary]) => {
  const button = document.querySelector(primary);
  const on = [...document.querySelectorAll(candidate)].map((n, i) => (n.getAttribute('aria-pressed') === 'true' ? i : -1)).filter((i) => i >= 0);
  return `${on.join()} ${button.textContent} ${button.disabled ? '押せない' : '押せる'}`;
}, [CANDIDATE, PRIMARY]);

async function pickThree(browser, list = [0, 1, 2]) {
  for (const i of list) await browser.locator(CANDIDATE).nth(i).tap();
}

// T-202 の3：3人選ぶまで主ボタンが押せず、残りを言う。4人目は入れ替わらない
test('recruit pick', async ({ app, screen, browser }) => {
  const net = await enter({ app, screen, browser });
  expect(await browser.evaluate((s) => document.querySelectorAll(s).length, CANDIDATE)).toBe(6);
  expect.soft(await readPicks(browser)).toBe(' あと3人選ぶ 押せない');
  const steps = [
    [1, '1 あと2人選ぶ 押せない'],
    [4, '1,4 あと1人選ぶ 押せない'],
    [1, '4 あと2人選ぶ 押せない'], // もう一度押すと外れる
    [0, '0,4 あと1人選ぶ 押せない'],
    [5, '0,4,5 この3人を迎える 押せる'],
    [2, '0,4,5 この3人を迎える 押せる'], // 4人目は入らず、入れ替わらない
    [4, '0,5 あと1人選ぶ 押せない'], // そろったあとでも外せる
    [3, '0,3,5 この3人を迎える 押せる'],
  ];
  for (const [i, want] of steps) {
    await browser.locator(CANDIDATE).nth(i).tap();
    expect.soft(await readPicks(browser)).toBe(want);
    if (want.endsWith('押せない')) {
      await browser.evaluate((s) => document.querySelector(s).click(), PRIMARY); // 押せないボタンは tap が待ち続けるので、ページの中で押す
      expect.soft(await screenOf(browser)).toBe('recruit');
    }
  }
  const want = await browser.evaluate(() => {
    const c = globalThis.Dopa.ui.view().recruit.candidates;
    return [c[0], c[3], c[5]].map((x) => x.name).sort();
  });
  await browser.locator(PRIMARY).tap();
  expect.soft(await screenOf(browser)).toBe('train');
  // 見えていた3人が入部する
  expect.soft(await browser.evaluate(() => globalThis.Dopa.ui.view().members.filter((m) => m.isNew).map((m) => m.name).sort())).toEqual(want);
  await noProblems(browser, net);
});

// 目に見えている、空く区間の行（なければ空の配列）
const readOpenings = (browser) => browser.evaluate(() => [...document.querySelectorAll('#app .openings')].map((n) => n.innerText));
// 「4区（山）」「マラソン型（スタミナ）」
const withAbilities = (label, abilities) => `${label}（${abilities.map((a) => a.label).join('・')}）`;
// なくした見せ方（★・噂・得意）の字が、いまの画面に残っている所（読み上げの文も見る）
const oldWords = (browser) => browser.evaluate(() => {
  const app = document.getElementById('app');
  const texts = [app.textContent, ...[...app.querySelectorAll('[aria-label]')].map((n) => n.getAttribute('aria-label'))];
  return texts.flatMap((t) => t.match(/.{0,8}(?:[★☆]|噂|得意).{0,8}/g) ?? []).map((t) => `${app.getAttribute('data-screen')}: ${t}`);
});

// T-606 の1・2：札に見えるのは、名前・伸び方・総合・型（高い能力）だけ。候補の順のまま。選んでも変わらず、入部した部員もその型と総合
test('recruit cards', async ({ app, screen, browser }) => {
  const net = await enter({ app, screen, browser });
  const candidates = await browser.evaluate(() => globalThis.Dopa.ui.view().recruit.candidates);
  const want = candidates.map((c) => [c.name, c.pace.label, `${c.rank} ${c.total}`, withAbilities(c.type.label, c.type.abilities)]);
  expect(want.flat().join()).not.toContain('undefined');
  // 札の中の、目に見えている文字（innerText は、隠した文字を含まない）
  const cards = () => browser.evaluate((s) => [...document.querySelectorAll(s)].map((n) => [...n.children].map((x) => x.innerText).filter(Boolean)), CANDIDATE);
  expect.soft(await cards()).toEqual(want);
  // 伸び方の意味も、同じ画面で読める
  const text = await browser.evaluate(() => document.getElementById('app').innerText);
  for (const { pace } of candidates) expect.soft(text).toContain(pace.note);
  expect.soft(await oldWords(browser)).toEqual([]);

  const picks = [1, 3, 5];
  await pickThree(browser, picks);
  expect.soft(await readPicks(browser)).toBe('1,3,5 この3人を迎える 押せる');
  expect.soft(await cards()).toEqual(want);
  await browser.locator(PRIMARY).tap();
  expect.soft(await screenOf(browser)).toBe('train');
  const joined = await browser.evaluate(() => globalThis.Dopa.ui.view().members.filter((m) => m.isNew).map((m) => [m.name, m.pace.label, `${m.rank} ${m.total}`, m.type.label]));
  expect.soft(joined.sort()).toEqual(picks.map((i) => [...want[i].slice(0, 3), candidates[i].type.label]).sort());
  await noProblems(browser, net);
});

// T-606 の3：空く区間の行は、去年の正月に4年生が走った区間のとおり。1年目と、去年の正月を走らなかった年は出ない。
// あわせて T-606 の1：1契約を遊んで通る画面と、名鑑と記録のどこにも、★・噂・得意の字がない
test('recruit openings', async ({ app, screen, browser }) => {
  const follows = (list, a, b) => list.some((p, i) => p === a && list[i + 1] === b);
  // 走った年の翌春と、予選会で落ちた年の翌春の両方があり、名鑑に入る卒業生もいる道
  const net = await enter({ app, screen, browser }, { road: (r) => follows(r.phases, 'result', 'recruit') && follows(r.phases, 'qualifier', 'recruit') && r.alumni > 0 });
  let last = null; // 去年の正月に4年生が走った区間（走らなかった年と1年目は null）
  const springs = [];
  const seen = new Set();
  for (let i = 0; i < 200; i++) {
    const at = await screenOf(browser);
    seen.add(at);
    expect.soft(await oldWords(browser)).toEqual([]);
    if (at === 'contract') break;
    if (at === 'recruit') {
      expect.soft(await readOpenings(browser)).toEqual(last?.length ? [`空く区間：${last.join('・')}`] : []);
      springs.push(last && last.length);
      last = null;
      await pickThree(browser);
    }
    if (at === 'entry') { // おまかせの並びのまま走る
      const e = await browser.evaluate(() => {
        const v = globalThis.Dopa.ui.view();
        return { sections: v.entry.sections, grades: v.entry.auto.map((id) => v.members.find((m) => m.id === id).grade) };
      });
      last = e.sections.filter((_, k) => e.grades[k] === 4).map((s) => withAbilities(s.name, s.abilities));
    }
    await browser.locator(PRIMARY).tap();
  }
  // 見たかった春を、本当に通ったこと
  expect(await screenOf(browser)).toBe('contract');
  expect.soft(springs[0]).toBe(null);
  expect.soft(springs.slice(1).includes(null)).toBe(true);
  expect.soft(springs.some((n) => n > 0)).toBe(true);
  expect.soft([...seen].sort()).toEqual(['contract', 'entry', 'qualifier', 'race', 'recruit', 'result', 'train']);

  await browser.locator(PRIMARY).tap();
  expect.soft(await oldWords(browser)).toEqual([]);
  await browser.locator('#app [data-key="records"]').tap();
  expect.soft(await screenOf(browser)).toBe('records');
  expect.soft(await browser.evaluate(() => document.querySelectorAll('#app .alumnus-type').length)).toBeGreaterThan(0);
  expect.soft(await oldWords(browser)).toEqual([]);
  await noProblems(browser, net);
});

// T-606 の3：見本 recruit:openings では、3つの空く区間が候補の札より上に見える。1年目の春（見本なし）では出ない
test('recruit openings preset', async ({ app, browser }) => {
  const net = await guard(browser);
  await app.open(`${PAGE}?screen=recruit&preset=openings`);
  await waitReady(browser);
  const r = await browser.evaluate((s) => ({
    openings: globalThis.Dopa.ui.view().recruit.openings,
    bottom: document.querySelector('#app .openings')?.getBoundingClientRect().bottom,
    card: document.querySelector(s).getBoundingClientRect().top,
  }), CANDIDATE);
  expect(r.openings.length).toBe(3);
  expect.soft(await readOpenings(browser)).toEqual([`空く区間：${r.openings.map((o) => withAbilities(o.name, o.abilities)).join('・')}`]);
  expect.soft(r.bottom).toBeLessThanOrEqual(r.card);
  await noProblems(browser, net);

  await app.open(`${PAGE}?screen=recruit`);
  await waitReady(browser);
  expect.soft(await browser.evaluate(() => globalThis.Dopa.ui.view().year)).toBe(1);
  expect.soft(await readOpenings(browser)).toEqual([]);
  await noProblems(browser, net);
});

// T-202 の4：部員の行を押すと、その人の5つの能力が開き、もう一度押すと閉じる
test('recruit members', async ({ app, screen, browser }) => {
  const net = await enter({ app, screen, browser });
  // 開いている行ごとに、その行のまとまりの中の文字（行そのものの文字は除く）
  const opened = () => browser.evaluate((s) => [...document.querySelectorAll(s)].map((row, i) => {
    const text = row.parentElement.textContent.slice(row.textContent.length);
    return row.getAttribute('aria-expanded') === 'true' || text ? `${i}:${text}` : null;
  }).filter((x) => x !== null), MEMBER);
  const abilities = await browser.evaluate(() => globalThis.Dopa.ui.view().members.map((m) => m.abilities.map((a) => `${a.label}${a.rank} ${a.value}`)));
  expect(abilities.map((a) => a.length)).toEqual(Array(9).fill(5));
  const want = (i) => `${i}:${abilities[i].join('')}`;
  const tapRow = async (i) => {
    await browser.locator(MEMBER).nth(i).tap();
    const at = await browser.evaluate(() => ({ clicked: window.__clickedAt, now: scrollY, max: document.documentElement.scrollHeight - innerHeight }));
    // 見ている位置は動かない。いちばん下で閉じたときだけは、画面が短くなった分、新しい下端で止まる
    expect.soft(at.now).toBe(Math.min(at.clicked, at.max));
  };

  expect.soft(await opened()).toEqual([]);
  await pickThree(browser);
  await tapRow(2);
  expect.soft(await opened()).toEqual([want(2)]);
  await tapRow(6);
  expect.soft(await opened()).toEqual([want(2), want(6)]);
  await tapRow(2);
  expect.soft(await opened()).toEqual([want(6)]);
  await tapRow(6);
  expect.soft(await opened()).toEqual([]);
  expect.soft(await readPicks(browser)).toBe('0,1,2 この3人を迎える 押せる'); // 選んだ候補はそのまま
  await noProblems(browser, net);
});

// T-202 の6：前回の方針が選ばれた状態で開き、変えなければ1タップで1回進む
test('train policy', async ({ app, screen, browser }) => {
  const net = await enter({ app, screen, browser });
  await pickThree(browser);
  await browser.locator(PRIMARY).tap();
  // 画面の様子と、エンジンが受け取った方針（last.policy）
  const read = () => browser.evaluate(() => {
    const v = globalThis.Dopa.ui.view();
    return {
      screen: document.getElementById('app').getAttribute('data-screen'),
      year: v.year,
      chosen: [...document.querySelectorAll('#app input[type="radio"]:checked')].map((n) => n.value).join('、'),
      spun: v.train && v.train.last ? `${v.train.last.index} ${v.train.last.policy}` : null,
      primary: document.querySelector('#app [data-primary]').textContent,
    };
  });
  const choose = (key) => browser.locator(`#app input[type="radio"][value="${key}"]`).tap();
  const spin = () => browser.locator(PRIMARY).tap();

  const start = { screen: 'train', year: 1, chosen: 'speed', spun: null, primary: 'スピン' };
  expect.soft(await read()).toEqual(start);
  await spin(); // 何も選ばずに1タップ
  expect.soft(await read()).toEqual({ ...start, spun: '1 speed' });
  await choose('hill');
  expect.soft(await read()).toEqual({ ...start, chosen: 'hill', spun: '1 speed' }); // 選ぶだけでは回らない
  await spin();
  expect.soft(await read()).toEqual({ ...start, chosen: 'hill', spun: '2 hill' });
  await spin(); // 前回の方針のまま1タップ
  expect.soft(await read()).toEqual({ ...start, chosen: '', spun: '3 hill', primary: '予選会へ' }); // 終わると方針は出ない

  // 次の年の1回目も、前の年の最後の方針で開く
  for (let i = 0; i < 100 && (await screenOf(browser)) !== 'recruit'; i++) await spin();
  await pickThree(browser);
  await spin();
  expect.soft(await read()).toEqual({ ...start, year: 2, chosen: 'hill' });
  await spin();
  expect.soft(await read()).toEqual({ ...start, year: 2, chosen: 'hill', spun: '1 hill' });
  await noProblems(browser, net);
});

// 大学名は人が打つので、HTML の記号も文字のまま出る（HTML として読まれない）
test('hud markup name', async ({ app, screen, browser }) => {
  const name = '<b>&"\'大'; // 8文字
  const net = await enter({ app, screen, browser }, { name });
  const check = async (want) => {
    const r = await browser.evaluate(() => ({
      screen: document.getElementById('app').getAttribute('data-screen'),
      school: document.querySelector('#app .hud-school').textContent,
      tags: document.querySelectorAll('#app b').length,
    }));
    expect.soft(r).toEqual({ screen: want, school: name, tags: 0 });
    await expect.soft(screen.getByText(name)).toBeVisible(); // 目に見えている
  };
  await check('recruit');
  await pickThree(browser);
  await browser.locator(PRIMARY).tap();
  await check('train');
  await noProblems(browser, net);
});
