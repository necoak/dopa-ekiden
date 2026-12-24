// 【動き】の完了条件のテスト：勧誘と練習の画面（docs/backlog.md の T-202 の3・4・6、T-613 の1・2・4・5・8・10、T-614 の4・7）と、上の帯の大学名（持ち主：e2e）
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

// ---- 企画書3節・6節の表の写し（画面や config からは写さない。値が変わったら、ここで気づけるように） ----

// 見立て：賭けの大きさと、素質ごとの％（config の表の順ではなく、素質の名前で引く）
const READS = {
  完成型: { stake: '小', odds: { 早熟: 90, 天才: 10 } },
  大器かも: { stake: '中', odds: { 早熟: 70, 天才: 30 } },
  堅実: { stake: '小', odds: { 凡才: 100 } },
  伸びしろ: { stake: '中', odds: { 晩成: 45, 凡才: 40, サボり癖: 15 } },
  大ばくち: { stake: '大', odds: { 晩成: 50, サボり癖: 50 } },
};
const TIERS = [['完成型', '大器かも'], ['堅実'], ['伸びしろ', '大ばくち']]; // 毎年、段ごとに2人ずつ
const TALENTS = {
  天才: 'はじめから強く、まだ伸びる',
  早熟: 'はじめから強いが、伸びは小さい',
  凡才: '強さも伸びも、ふつう',
  晩成: 'はじめは弱いが、大きく化ける',
  サボり癖: 'ほとんど伸びない',
};
const SUITS = ['2・3・6区', '2・7区', '7区', '4区', '1・5・8区']; // 5つの型の向く区間
const SHORTS = ['集団走', 'エース区間', '海風のつなぎ', '峠の上り', '朝の峠の下り', '海風の平地', 'いちばん長い区間', 'アンカー']; // 性格の最初の「。」まで
const suits = (nos) => `${nos.join('・')}区`;

// いまの view から、確かめに使う値だけを取り出す（言葉と％は、上の表から作る）
const readRecruit = (browser) => browser.evaluate(() => {
  const nos = (list) => list.map((x) => x.no);
  const { weak, candidates } = globalThis.Dopa.ui.view().recruit;
  return { weak: nos(weak), list: candidates.map((c) => ({ name: c.name, total: `${c.rank} ${c.total}`, nos: nos(c.sections), marks: nos(c.marks), read: c.read.label })) };
});
const oddsOf = (text) => Object.fromEntries([...text.matchAll(/([^\d%]+)(\d+)%/g)].map((m) => [m[1], Number(m[2])]));
// 札に、目に見えているはずのもの
const cardOf = (c, weak) => ({
  name: c.name, total: `総合 ${c.total}`, read: c.read, ...READS[c.read],
  plates: c.nos.map((no) => `${no}区${weak.includes(no) ? 'の補強' : ''} ${SHORTS[no - 1]}`),
});
// 札に、いま目に見えているもの（innerText は、隠した文字を含まない）。rest：ここで拾わなかった文字
const readCards = async (browser) => (await browser.evaluate((s) => [...document.querySelectorAll(s)].map((card) => {
  const flat = (t) => t.replace(/\s+/g, '');
  const text = (css) => card.querySelector(css).innerText;
  const plates = [...card.querySelectorAll('.plate')].map((p) => [p.querySelector('.plate-no'), p.querySelector('.plate-short')].map((n) => flat(n.innerText)).join(' '));
  const got = { name: text('.candidate-name'), total: text('.candidate-total'), read: text('.ticket-read'), stake: text('.wheel-hub'), odds: flat(text('.odds')), plates };
  const known = [got.name, got.total, '向く区間', ...plates, '賭け', got.stake, got.read, got.odds].map(flat).join('');
  return { ...got, whole: flat(card.innerText) === known ? null : card.innerText };
}), CANDIDATE)).map(({ odds, whole, ...x }) => ({ ...x, odds: oddsOf(odds), ...(whole === null ? {} : { whole }) }));
// 弱点の行（なければ空の配列）と、あるべき文
const readWeak = (browser) => browser.evaluate(() => [...document.querySelectorAll('#app .weak')].map((n) => n.innerText.replace(/\s+/g, '')));
const NO_MARKS = '今年は、弱点に合う候補がいない';
const weakRow = ({ weak, list }) => (weak.length
  ? [`いまの弱点：${weak.map((no) => `${no}区（${SHORTS[no - 1]}）`).join('・')}${list.some((c) => c.nos.some((no) => weak.includes(no))) ? '' : NO_MARKS}`]
  : []);
// なくした見せ方（★・噂・得意・空く区間・型の名前）の字が、いまの画面に残っている所（読み上げの文も見る）
const oldWords = (browser) => browser.evaluate(() => {
  const app = document.getElementById('app');
  const texts = [app.textContent, ...[...app.querySelectorAll('[aria-label]')].map((n) => n.getAttribute('aria-label'))];
  return texts.flatMap((t) => t.match(/.{0,8}(?:[★☆]|噂|得意|空く区間|短距離型|長距離型|マラソン型|山型|悪路型).{0,8}/g) ?? []).map((t) => `${app.getAttribute('data-screen')}: ${t}`);
});

// T-613 の1・2・4・5・8：札に見えるのは、名前・総合・向く区間（補強の印）・見立てだけ。候補の順のまま。選んでも変わらない。
// 入部しても、1回目の練習までは、素質でなく見立てが出る
test('recruit cards', async ({ app, screen, browser }) => {
  const net = await enter({ app, screen, browser }, { road: (r) => r.springs[0].weak > 0 && r.springs[0].marked > 0 });
  const now = await readRecruit(browser);
  expect.soft(TIERS.map((labels) => now.list.filter((c) => labels.includes(c.read)).length)).toEqual([2, 2, 2]);
  for (const c of now.list) {
    expect.soft(SUITS).toContain(suits(c.nos));
    expect.soft(c.marks).toEqual(now.weak.filter((no) => c.nos.includes(no))); // 印＝向く区間のうち、弱点に入っているもの
  }
  const want = now.list.map((c) => cardOf(c, now.weak));
  expect.soft(await readCards(browser)).toEqual(want);
  expect.soft(await readWeak(browser)).toEqual(weakRow(now));
  // ありうる素質の意味も、同じ画面で読める
  const notes = await browser.evaluate(() => [...document.querySelectorAll('#app .talent-notes li')].map((n) => n.innerText.replace(/\s+/g, '')));
  const possible = Object.keys(TALENTS).filter((t) => want.some((c) => t in c.odds));
  expect.soft(notes.sort()).toEqual(possible.map((t) => t + TALENTS[t]).sort());
  expect.soft(await oldWords(browser)).toEqual([]);

  const picks = [1, 3, 5];
  await pickThree(browser, picks);
  expect.soft(await readPicks(browser)).toBe('1,3,5 この3人を迎える 押せる');
  expect.soft(await readCards(browser)).toEqual(want);
  await browser.locator(PRIMARY).tap();
  expect.soft(await screenOf(browser)).toBe('train');
  const rookies = await browser.evaluate(() => [...document.querySelectorAll('#app [data-news="rookie"]')].map((n) => [...n.children].map((x) => x.innerText).join('｜')));
  expect.soft(rookies.sort()).toEqual(picks.map((i) => now.list[i]).map((c) => [c.name, suits(c.nos), c.read, c.total].join('｜')).sort());
  const train = await browser.evaluate(() => document.getElementById('app').outerHTML);
  expect.soft(Object.keys(TALENTS).filter((t) => train.includes(t))).toEqual([]); // 素質は、まだどこにもない
  await noProblems(browser, net);
});

// T-613 の2・8・10：弱点の行と印は、どの春も view のとおり。弱点があるのに印の付いた候補がいない春だけ、そのことを言う。
// あわせて T-613 の1：1契約を遊んで通る画面と、名鑑と記録のどこにも、なくした見せ方の字がない
test('recruit weak', async ({ app, screen, browser }) => {
  // 印のある春とない春、予選会で落ちた年の翌春があり、本番も走って、名鑑に入る卒業生もいる道
  const net = await enter({ app, screen, browser }, {
    road: (r) => r.springs.some((s) => s.weak && s.marked) && r.springs.some((s) => s.weak && !s.marked) && r.phases.some((p, i) => p === 'qualifier' && r.phases[i + 1] === 'recruit') && r.alumni > 0,
  });
  const springs = new Set();
  const seen = new Set();
  for (let i = 0; i < 200; i++) {
    const at = await screenOf(browser);
    seen.add(at);
    expect.soft(await oldWords(browser)).toEqual([]);
    if (at === 'contract') break;
    if (at === 'recruit') {
      const now = await readRecruit(browser);
      const row = await readWeak(browser);
      expect.soft(row).toEqual(weakRow(now));
      expect.soft(await readCards(browser)).toEqual(now.list.map((c) => cardOf(c, now.weak)));
      springs.add(!row.length ? '弱点なし' : row[0].includes(NO_MARKS) ? '印なし' : '印あり');
      // いまの部員は、去年までに素質が開いているか、最初から見えている。見立てはもう出ない
      const members = await browser.evaluate(() => [...document.querySelectorAll('#app .member .talent')].map((n) => n.innerText));
      expect.soft(members.length).toBe(9);
      expect.soft(members.filter((t) => !(t in TALENTS))).toEqual([]);
      await pickThree(browser);
    }
    await browser.locator(PRIMARY).tap();
  }
  // 見たかった春を、本当に通ったこと
  expect(await screenOf(browser)).toBe('contract');
  expect.soft([springs.has('印あり'), springs.has('印なし')]).toEqual([true, true]);
  expect.soft([...seen].sort()).toEqual(['contract', 'entry', 'qualifier', 'race', 'recruit', 'result', 'train']);

  await browser.locator(PRIMARY).tap();
  expect.soft(await oldWords(browser)).toEqual([]);
  await browser.locator('#app [data-key="records"]').tap();
  expect.soft(await screenOf(browser)).toBe('records');
  const alumni = await browser.evaluate(() => [...document.querySelectorAll('#app .alumnus-suits')].map((n) => n.innerText));
  expect.soft(alumni.length).toBeGreaterThan(0);
  expect.soft(alumni.filter((t) => !SUITS.includes(t.replace(/向き$/, '')))).toEqual([]);
  expect.soft(await oldWords(browser)).toEqual([]);
  await noProblems(browser, net);
});

// T-613 の2：見本 recruit:marks では、弱点2つの行が候補の札より上に見え、印の板だけが、弱点の行の区間と同じ色で塗られている
test('recruit marks preset', async ({ app, browser }) => {
  const net = await guard(browser);
  await app.open(`${PAGE}?screen=recruit&preset=marks`);
  await waitReady(browser);
  const now = await readRecruit(browser);
  expect(now.weak.length).toBe(2);
  expect.soft(await readWeak(browser)).toEqual(weakRow(now));
  expect.soft(await readCards(browser)).toEqual(now.list.map((c) => cardOf(c, now.weak)));
  const r = await browser.evaluate((s) => {
    const color = (n, name) => getComputedStyle(n)[name];
    return {
      bottom: document.querySelector('#app .weak').getBoundingClientRect().bottom,
      card: document.querySelector(s).getBoundingClientRect().top,
      weak: color(document.querySelector('#app .weak strong'), 'color'),
      plates: [...document.querySelectorAll('#app .plate')].map((n) => [n.innerText.includes('の補強'), color(n, 'backgroundColor')]),
    };
  }, CANDIDATE);
  expect.soft(r.bottom).toBeLessThanOrEqual(r.card);
  expect.soft(r.plates.filter(([marked]) => marked).length).toBeGreaterThanOrEqual(4); // 3人以上、1人は2つ
  expect.soft(r.plates.filter(([marked, color]) => marked !== (color === r.weak))).toEqual([]);
  await noProblems(browser, net);
});

// T-614 の4・7：改心の知らせ。見本 train:reform では、3人の素質 → 改心 → 覚醒 の5行。改心するのは、前からいる部員だけ
test('train reform preset', async ({ app, browser }) => {
  const net = await guard(browser);
  await app.open(`${PAGE}?screen=train&preset=reform`);
  await waitReady(browser);
  const r = await browser.evaluate(() => {
    const v = globalThis.Dopa.ui.view();
    const { opened, reformed, awakened } = v.train.last;
    return {
      lines: [...document.querySelectorAll('#app .news-line')].map((n) => [...n.children].map((x) => x.innerText).join('｜')),
      opened: opened.map((m) => [m.name, m.read.label, m.pace.label]),
      reformed: reformed.map((m) => m.name),
      awakened: awakened.map((m) => m.name),
      old: v.members.filter((m) => !m.isNew).map((m) => [m.name, m.pace.label]),
    };
  });
  expect([r.opened.length, r.reformed.length]).toEqual([3, 1]);
  expect.soft(r.lines.slice(0, 4)).toEqual([...r.opened.map(([name, read, pace]) => `素質｜${name}｜${read} → ${pace}`), `改心｜${r.reformed[0]}｜凡才になった`]);
  for (const [, read, pace] of r.opened) expect.soft(Object.keys(READS[read].odds)).toContain(pace); // 見立てにある素質
  expect.soft([r.lines.length, r.lines[4].startsWith(`覚醒｜${r.reformed[0]}｜`)]).toEqual([5, true]);
  expect.soft(r.awakened).toEqual(r.reformed);
  expect.soft(r.old.filter(([name]) => name === r.reformed[0])).toEqual([[r.reformed[0], '凡才']]);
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
