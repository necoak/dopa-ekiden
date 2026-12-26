// 【動き】の完了条件のテスト：勧誘と練習の画面（docs/backlog.md の T-639 の3〜7・9〜14・16、T-613 の1・2・5・8・10、T-614 の4・7）と、上の帯の大学名（持ち主：e2e）
// タイトルから入り、本物の操作（tap）で進める。環境は動きを減らす設定なので、演出は出ない（演出のあいだのことは motion.e2e.mjs）
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { PAGE, guard, noTapGuard, readRoads, useSeed, waitReady } from './support.mjs';

const FIXED_RANDOM = 0.5; // 画面が決めるシードを毎回同じにする（落ちたときに同じ道をたどれるように）
const PRIMARY = '#app [data-primary]';
const COUNT = 8; // 区間の数
const TAKE = 'この3人を取る';

const press = (browser, key) => browser.locator(`#app [data-key="${key}"]`).tap();
const go = (browser) => browser.locator(PRIMARY).tap();

// タイトルから勧誘の画面に入る。name：大学名（なければおまかせのまま）。road：この条件に合う道（support.mjs の readRoads）のシードで始める
async function enter({ app, screen, browser }, { name, road } = {}) {
  const net = await guard(browser);
  await browser.addInitScript((v) => { Math.random = () => v; }, FIXED_RANDOM);
  await app.open(PAGE);
  await waitReady(browser);
  await noTapGuard(browser);
  if (road) {
    const found = (await readRoads(browser, { count: 200 })).find(road);
    expect(found).toBeDefined();
    await useSeed(browser, found.seed);
  }
  await screen.getByRole('button', '通常ではじめる').tap();
  if (name !== undefined) await screen.getByLabel('大学名').fill(name);
  await go(browser);
  expect(await screenOf(browser)).toBe('recruit');
  return net;
}

const screenOf = (browser) => browser.evaluate(() => document.getElementById('app').getAttribute('data-screen'));
const noProblems = async (browser, net) => expect.soft([...(await browser.evaluate(() => window.__dopaProblems)), ...net]).toEqual([]);

// ---- 画面に出ているもの ----

// 戦力の表：段の名前（data-row）→ 1〜8区の文字（ない所は ''。8列をまたぐ1文の段は、その文）。marked：枠と色の付いた列の区間
const readTable = (browser) => browser.evaluate((count) => {
  const table = document.querySelector('#app .strength');
  if (!table) return null;
  const rows = {};
  for (const n of table.querySelectorAll('.strength-whole')) rows[n.getAttribute('data-row')] = n.textContent;
  for (const n of table.querySelectorAll('.strength-cell')) (rows[n.getAttribute('data-row')] ??= Array(count).fill(''))[Number(n.getAttribute('data-section')) - 1] = n.textContent || n.firstElementChild?.getAttribute('aria-label');
  const nos = (css) => [...table.querySelectorAll(css)];
  return {
    rows,
    marked: [nos('.strength-weak').map((n) => Number(n.getAttribute('data-weak'))), nos('.strength-no').map((n, i) => (n.hasAttribute('data-weak') ? i + 1 : 0)).filter(Boolean)],
  };
}, COUNT);
// 札：[key, 選んであるか, おすすめの印, 見出し（勧誘）か名前（練習）]
const readPicks = (browser) => browser.evaluate(() => [...document.querySelectorAll('#app .pick')].map((n) => {
  const input = n.querySelector('input');
  return [input.value, input.checked, n.hasAttribute('data-best') && Boolean(n.querySelector('.pick-best')), n.querySelector('.pick-name').textContent];
}));
// 「1人ずつ選ぶ」：選んでいる候補の番号と、主ボタンの文言・押せるか
const readSingle = (browser) => browser.evaluate((primary) => {
  const button = document.querySelector(primary);
  const on = [...document.querySelectorAll('#app [data-roster="candidates"] > [aria-pressed="true"]')].map((n) => n.getAttribute('data-person'));
  return `${on.join()} ${button.textContent} ${button.disabled ? '押せない' : '押せる'}`;
}, PRIMARY);
// 選手の一覧：人ごとに { id, tag, name, grade, talent, total, suits, honor, side, abilities: 5つの文字 }。札（.show）に隠れていても読む
const readRoster = (browser, name) => browser.evaluate((n) => [...document.querySelectorAll(`#app [data-roster="${n}"] > [data-person]`)].map((row) => {
  const text = (f) => row.querySelector(`[data-field="${f}"]`)?.textContent ?? null;
  const known = ['tag', 'name', 'grade', 'talent', 'total', 'suits', 'honor', 'side'];
  return { id: row.getAttribute('data-person'), ...Object.fromEntries(known.map((f) => [f, text(f)])), mood: row.querySelector('[data-field="talent"]')?.getAttribute('data-mood') ?? null, abilities: [...row.querySelectorAll('.person-abilities > [data-field]')].map((x) => x.textContent) };
}), name);
const view = (browser) => browser.evaluate(() => globalThis.Dopa.ui.view());
const rookies = async (browser) => (await view(browser)).members.filter((m) => m.isNew).map((m) => m.name).sort();
const named = (v, picks) => picks.map((i) => v.recruit.candidates[i].name).sort();

// view から作る、表の段のあるべき文字
const line = (list, put) => { const out = Array(COUNT).fill(''); for (const x of list) out[x.no - 1] = put(x); return out; };
const fit = (x) => `${x.rank} ${x.value}`;
const surname = (name) => name.split(' ')[0];
const nextRow = (v, plan) => (plan.next.length ? line(plan.next, fit) : '3人とも控え');
const squadRow = (v) => line(v.recruit.sections, (s) => fit(s.runner));

// ---- 勧誘（T-639 の3〜7・9） ----

// 9：何も触らずに主ボタンを1回押すと、おすすめの3人が入る。4回の春のどれでも
test('recruit one tap', async ({ app, screen, browser }) => {
  const net = await enter({ app, screen, browser }, { road: (r) => r.springs.length === 4 && r.springs.some((s) => s.plans === 2) && r.springs.some((s) => s.plans === 3) });
  for (let year = 1; year <= 4; year++) {
    const v = await view(browser);
    expect([v.phase, v.year]).toEqual(['recruit', year]);
    const best = v.recruit.plans.find((p) => p.best);
    const picks = await readPicks(browser);
    expect.soft(picks.map(([key, on, mark]) => [key, on, mark])).toEqual(v.recruit.plans.map((p, i) => [p.key, i === 0, i === 0])); // 先頭がおすすめで、はじめから選ばれている
    expect.soft(best.key).toBe(picks[0][0]);
    expect.soft((await readTable(browser)).rows).toEqual({ now: squadRow(v), next: nextRow(v, best) });
    expect.soft(await browser.evaluate((s) => document.querySelector(s).textContent, PRIMARY)).toBe(TAKE);
    await go(browser);
    expect.soft([await screenOf(browser), await rookies(browser)]).toEqual(['train', named(v, best.picks)]);
    for (let i = 0; i < 40 && year < 4 && (await screenOf(browser)) !== 'recruit'; i++) await go(browser);
  }
  await noProblems(browser, net);
});

// 4・6・9：別の案 →「来年」の段が替わる → 1人ずつ → 1人替える → 進む → 入った3人が合っている。
// 3人選ぶまで主ボタンは押せず、残りを言う。4人目は入れ替わらない（T-202 の3）。いまの部員の段は、ずっと同じ
test('recruit plans', async ({ app, screen, browser }) => {
  const net = await enter({ app, screen, browser }, { road: (r) => r.springs[0].plans === 3 });
  const v = await view(browser);
  const { plans } = v.recruit;
  expect(new Set(plans.map((p) => JSON.stringify(nextRow(v, p)))).size).toBeGreaterThan(1); // 替わらなくても合格、にならない
  for (const plan of [plans[1], plans[2], plans[0], plans[2]]) {
    await press(browser, `plan-${plan.key}`);
    expect.soft((await readPicks(browser)).filter((x) => x[1]).map((x) => x[0])).toEqual([plan.key]);
    expect.soft((await readTable(browser)).rows).toEqual({ now: squadRow(v), next: nextRow(v, plan) });
    // 札の中の「来年」も同じ区間と値
    const inCard = await browser.evaluate((k) => [...document.querySelector(`#app [data-key="plan-${k}"]`).closest('.pick').querySelectorAll('.plan-run')].map((n) => n.textContent), plan.key);
    expect.soft(inCard).toEqual(plan.next.map((n) => `${n.no}区${fit(n)}`));
  }

  const chosen = [...plans[2].picks].sort();
  await browser.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await press(browser, 'mode');
  expect.soft(await browser.evaluate(() => scrollY)).toBe(0); // 開くと、上から見せる
  expect.soft(await readSingle(browser)).toBe(`${chosen.join()} ${TAKE} 押せる`);
  const suitRow = (picks) => line(v.recruit.sections.map((s) => ({ no: s.no, n: picks.filter((i) => v.recruit.candidates[i].sections.some((x) => x.no === s.no)).length })).filter((x) => x.n), (x) => `${x.n}人`);
  expect.soft((await readTable(browser)).rows).toEqual({ now: squadRow(v), suit: suitRow(chosen) });
  const [a, b, c] = chosen;
  const [x, y, z] = [0, 1, 2, 3, 4, 5].filter((i) => !chosen.includes(i));
  const steps = [
    [x, [a, b, c]], // 4人目は入らず、入れ替わらない
    [b, [a, c]], // もう一度押すと外れる
    [y, [a, c, y]],
    [a, [c, y]],
    [c, [y]],
    [y, []],
    [z, [z]],
    [a, [a, z]],
    [x, [a, x, z]],
  ];
  for (const [i, want] of steps) {
    await press(browser, `candidate-${i}`);
    const left = 3 - want.length;
    expect.soft(await readSingle(browser)).toBe(`${[...want].sort().join()} ${left ? `あと${left}人選ぶ 押せない` : `${TAKE} 押せる`}`);
    expect.soft((await readTable(browser)).rows.suit).toEqual(want.length ? suitRow(want) : undefined);
    if (left) {
      await browser.evaluate((s) => document.querySelector(s).click(), PRIMARY); // 押せないボタンは tap が待ち続けるので、ページの中で押す
      expect.soft(await screenOf(browser)).toBe('recruit');
    }
  }
  await go(browser);
  expect.soft([await screenOf(browser), await rookies(browser)]).toEqual(['train', named(v, [a, x, z])]);
  await noProblems(browser, net);
});

// 「3人組の案にもどる」で、選んでいた案に戻る。戻って押せば、その案の3人が入る
test('recruit back to plans', async ({ app, screen, browser }) => {
  const net = await enter({ app, screen, browser }, { road: (r) => r.springs[0].plans === 3 });
  const v = await view(browser);
  const plan = v.recruit.plans[1];
  await press(browser, `plan-${plan.key}`);
  await press(browser, 'mode');
  await press(browser, `candidate-${plan.picks[0]}`);
  await press(browser, 'mode');
  expect.soft((await readPicks(browser)).filter((x) => x[1]).map((x) => x[0])).toEqual([plan.key]);
  expect.soft((await readTable(browser)).rows.next).toEqual(nextRow(v, plan));
  await go(browser);
  expect.soft([await screenOf(browser), await rookies(browser)]).toEqual(['train', named(v, plan.picks)]);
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
const suits = (nos) => `${nos.join('・')}区`;
const oddsOf = (text) => Object.fromEntries([...text.matchAll(/([^\d%]+)(\d+)%/g)].map((m) => [m[1], Number(m[2])]));

// 「1人ずつ選ぶ」の札に、目に見えているはずのもの（言葉と％は、上の表から作る）
const cardOf = (c, weak) => {
  const nos = c.sections.map((s) => s.no);
  return {
    name: c.name, total: `総合${fit({ rank: c.rank, value: c.total })}`, read: c.read.label, ...READS[c.read.label],
    cells: Array.from({ length: COUNT }, (_, i) => (!nos.includes(i + 1) ? '' : weak.includes(i + 1) ? '補強' : `${i + 1}区`)),
  };
};
// いま目に見えているもの（innerText は、隠した文字を含まない）。whole：ここで拾わなかった文字があるとき
const readCards = async (browser) => (await browser.evaluate((count) => [...document.querySelectorAll('#app [data-roster="candidates"] > [data-person]')].map((card) => {
  const flat = (t) => t.replace(/\s+/g, '');
  const text = (f) => card.querySelector(`[data-field="${f}"]`).innerText;
  const cells = Array.from({ length: count }, (_, i) => text(`section-${i + 1}`));
  const got = { name: text('name'), total: text('total').replace(/\n/g, ''), read: text('read'), stake: text('stake').replace('賭け', ''), odds: flat(text('odds')), cells };
  const known = [got.name, got.total, '向く', ...cells, got.read, '賭け', got.stake, got.odds].map(flat).join('');
  return { ...got, whole: flat(card.innerText) === known ? null : card.innerText };
}), COUNT)).map(({ odds, whole, ...x }) => ({ ...x, odds: oddsOf(odds), ...(whole === null ? {} : { whole }) }));
// なくした見せ方（★・噂・得意・空く区間・型の名前）の字が、いまの画面に残っている所（読み上げの文も見る）
const oldWords = (browser) => browser.evaluate(() => {
  const app = document.getElementById('app');
  const texts = [app.textContent, ...[...app.querySelectorAll('[aria-label]')].map((n) => n.getAttribute('aria-label'))];
  return texts.flatMap((t) => t.match(/.{0,8}(?:[★☆]|噂|得意|空く区間|短距離型|長距離型|マラソン型|山型|悪路型).{0,8}/g) ?? []).map((t) => `${app.getAttribute('data-screen')}: ${t}`);
});

// 札の見出し＝選ぶ理由（docs/backlog.md T-639 の9の1、D-053）
const REASONS = {
  fill: (v, p) => `補強したい${p.reason.section.name}に向く子を入れる`,
  fillNext: (v, p) => `${v.recruit.weak[0].name}に向く子がいない。次に補強したい${p.reason.section.name}に向く子を入れる`,
  now: (v, p) => `総合の高い3人${v.year === v.years && !p.next.length ? '。この正月は控え' : ''}`,
  gamble: () => '大化けに賭ける',
};

// 春の画面が view のとおりか：表の印（補強したい区間）、見出し、「1人ずつ選ぶ」の6人の札、いまの部員9人の行（送ると見える。押さなくても5つの能力が出ている）
async function checkSpring(browser) {
  const v = await view(browser);
  const weak = v.recruit.weak.map((s) => s.no);
  const { marked } = await readTable(browser);
  expect.soft(marked).toEqual([[...weak].sort(), [...weak].sort()]);
  expect.soft((await readPicks(browser)).map((x) => x[3])).toEqual(v.recruit.plans.map((p) => REASONS[p.reason.key](v, p)));
  const roster = await readRoster(browser, 'members');
  expect.soft(roster.map((r) => [r.id, r.name, r.grade, r.total, r.suits, r.abilities])).toEqual(v.members.map((m) => [m.id, m.name, `${m.grade}年`, `総合${fit({ rank: m.rank, value: m.total })}`, suits(m.sections.map((s) => s.no)), m.abilities.map(fit)]));
  // いまの部員は、去年までに素質が開いているか、最初から見えている。見立てはもう出ない
  expect.soft([roster.length, roster.filter((r) => !(r.talent in TALENTS))]).toEqual([9, []]);
  expect.soft(await oldWords(browser)).toEqual([]);
  await press(browser, 'mode');
  expect.soft(await readCards(browser)).toEqual(v.recruit.candidates.map((c) => cardOf(c, weak)));
  // ありうる素質の意味も、同じ画面で読める
  const notes = await browser.evaluate(() => [...document.querySelectorAll('#app .talent-notes li')].map((n) => n.innerText.replace(/\s+/g, '')));
  const possible = Object.keys(TALENTS).filter((t) => v.recruit.candidates.some((c) => t in READS[c.read.label].odds));
  expect.soft(notes.sort()).toEqual(possible.map((t) => t + TALENTS[t]).sort());
  expect.soft(await oldWords(browser)).toEqual([]);
  return v;
}

// T-639 の3・5〜7、T-613 の1・2・5・8：札に見えるのは、名前・総合・向く区間（補強の印）・見立てだけ。選んでも変わらない。
// 入部しても、1回目の練習までは、素質でなく見立てが出る
test('recruit cards', async ({ app, screen, browser }) => {
  const net = await enter({ app, screen, browser }, { road: (r) => r.springs[0].marked > 0 });
  const v = await checkSpring(browser);
  const list = v.recruit.candidates;
  expect.soft(TIERS.map((labels) => list.filter((c) => labels.includes(c.read.label)).length)).toEqual([2, 2, 2]);
  for (const c of list) expect.soft(SUITS).toContain(suits(c.sections.map((s) => s.no)));
  const want = await readCards(browser);
  for (const i of v.recruit.plans[0].picks) await press(browser, `candidate-${i}`);
  const picks = [1, 3, 5];
  for (const i of picks) await press(browser, `candidate-${i}`);
  expect.soft(await readSingle(browser)).toBe(`1,3,5 ${TAKE} 押せる`);
  expect.soft(await readCards(browser)).toEqual(want);

  // 8：見せていない能力と素質だけを替えても、画面は1文字も変わらない（3つの案・1人ずつの両方で）
  const looks = await browser.evaluate(() => {
    const { ui, config, member } = globalThis.Dopa;
    const own = ui.app.state;
    const all = () => ui.view().recruit.plans.map((p) => { ui.show('recruit', { plan: p.key }); return document.getElementById('app').outerHTML; }).concat([(ui.show('recruit', { picks: [1, 3, 5] }), document.getElementById('app').outerHTML)]).join('\n');
    const kept = ui.app.local;
    const out = [all()];
    for (const pace of config.member.paces.map((p) => p.key)) {
      ui.app.state = structuredClone(own);
      for (const c of ui.app.state.candidates) {
        c.pace = pace;
        // 2つの能力を入れ替える（総合は、そのまま）
        const [a, b] = config.member.abilities.map((x) => x.key);
        [c.abilities[a], c.abilities[b]] = [c.abilities[b], c.abilities[a]];
      }
      const totals = [own, ui.app.state].map((s) => s.candidates.map((c) => Math.floor(member.total(c))).join());
      out.push(totals[0] === totals[1] ? all() : `総合が変わった：${totals.join(' / ')}`);
    }
    ui.app.state = own;
    ui.show('recruit', kept);
    return [out.length, new Set(out).size];
  });
  expect.soft(looks).toEqual([6, 1]);

  await go(browser);
  expect.soft(await screenOf(browser)).toBe('train');
  const names = picks.map((i) => list[i].name);
  const rows = (await readRoster(browser, 'train')).filter((r) => names.includes(r.name));
  expect.soft(rows.map((r) => [r.name, r.suits, r.talent, r.total].join('｜')).sort()).toEqual(picks.map((i) => list[i]).map((c) => [c.name, suits(c.sections.map((s) => s.no)), c.read.label, `総合${fit({ rank: c.rank, value: c.total })}`].join('｜')).sort());
  // 新しく入った3人の素質は、まだどこにもない（ほかの部員の行を除いた全部で見る）
  const train = await browser.evaluate((mine) => {
    const root = document.getElementById('app').cloneNode(true);
    for (const n of root.querySelectorAll('[data-person]')) if (!mine.includes(n.querySelector('[data-field="name"]').textContent)) n.remove();
    return root.outerHTML;
  }, names);
  expect.soft(names.every((n) => train.includes(n))).toBe(true);
  expect.soft(Object.keys(TALENTS).filter((t) => train.includes(t))).toEqual([]);
  await noProblems(browser, net);
});

// T-613 の2・8・10、T-639 の5・9の1：どの春も、印と見出しは view のとおり。補強したい区間に向く子がいない春だけ、そのことを言う。
// あわせて T-613 の1：1契約を遊んで通る画面と、名鑑と記録のどこにも、なくした見せ方の字がない
test('recruit weak', async ({ app, screen, browser }) => {
  // 向く子のいる春といない春、予選会で落ちた年の翌春、3人とも控えの最後の春があり、本番も走って、名鑑に入る卒業生もいる道
  const net = await enter({ app, screen, browser }, {
    road: (r) => ['fill', 'fillNext', 'now'].every((k) => r.springs.some((s) => s.reason === k)) && r.springs.at(-1).runs === 0 && r.phases.some((p, i) => p === 'qualifier' && r.phases[i + 1] === 'recruit') && r.alumni > 0,
  });
  const reasons = new Set();
  const seen = new Set();
  for (let i = 0; i < 200; i++) {
    const at = await screenOf(browser);
    seen.add(at);
    expect.soft(await oldWords(browser)).toEqual([]);
    if (at === 'contract') break;
    if (at === 'recruit') {
      reasons.add((await checkSpring(browser)).recruit.plans[0].reason.key);
      await press(browser, 'mode'); // 案にもどす。選んでいるのは、おすすめのまま
    }
    await go(browser);
  }
  // 見たかった春を、本当に通ったこと
  expect(await screenOf(browser)).toBe('contract');
  expect.soft([...reasons].sort()).toEqual(['fill', 'fillNext', 'now']);
  expect.soft([...seen].sort()).toEqual(['contract', 'entry', 'qualifier', 'race', 'recruit', 'result', 'train']);

  await go(browser);
  expect.soft(await oldWords(browser)).toEqual([]);
  await press(browser, 'records');
  expect.soft(await screenOf(browser)).toBe('records');
  const alumni = await browser.evaluate(() => [...document.querySelectorAll('#app .alumnus-suits')].map((n) => n.innerText));
  expect.soft(alumni.length).toBeGreaterThan(0);
  expect.soft(alumni.filter((t) => !SUITS.includes(t.replace(/向き$/, '')))).toEqual([]);
  expect.soft(await oldWords(browser)).toEqual([]);
  await noProblems(browser, net);
});

// T-639 の5・6：見本 recruit:pick では、補強したい区間が2つ。表の印の列と、候補の「補強」のマスだけが同じ色で塗られ、8マスは表の8列と左右 1px 以内でそろう
test('recruit pick preset', async ({ app, browser }) => {
  const net = await guard(browser);
  await app.open(`${PAGE}?screen=recruit&preset=pick`);
  await waitReady(browser);
  const v = await view(browser);
  const weak = v.recruit.weak.map((s) => s.no);
  expect(weak.length).toBe(2);
  expect.soft(await readCards(browser)).toEqual(v.recruit.candidates.map((c) => cardOf(c, weak)));
  const r = await browser.evaluate((count) => {
    const GAP = 1; // マスのまわりのすき間
    const side = (n) => { const b = n.getBoundingClientRect(); return [b.left, b.right]; };
    const columns = [...document.querySelectorAll('#app .strength-no')];
    const cells = [...document.querySelectorAll('#app .suit-cell')];
    return {
      cells: cells.length,
      off: Math.max(...cells.map((n, i) => { const [a, b] = [side(n), side(columns[i % count])]; return Math.max(Math.abs(a[0] - GAP - b[0]), Math.abs(a[1] + GAP - b[1])); })),
      head: columns.map((n) => getComputedStyle(n).color), // 印の列の、区の字の色
      plates: cells.map((n) => [n.textContent === '補強', getComputedStyle(n).backgroundColor]),
    };
  }, COUNT);
  expect.soft([r.cells, r.off <= 1]).toEqual([6 * COUNT, true]);
  const [color, ...rest] = [...new Set(weak.map((no) => r.head[no - 1]))];
  expect.soft([rest, r.head.filter((c) => c === color).length]).toEqual([[], 2]);
  expect.soft(r.plates.filter(([marked]) => marked).length).toBe(v.recruit.candidates.reduce((n, c) => n + c.marks.length, 0));
  expect.soft(r.plates.filter(([marked, c]) => marked !== (c === color))).toEqual([]);
  await noProblems(browser, net);
});

// ---- 練習（T-639 の10〜14・16） ----

// 練習の画面の、選びと結果
const readTrain = async (browser) => ({
  picks: await readPicks(browser),
  table: (await readTable(browser)).rows,
  roster: await readRoster(browser, 'train'),
  ...(await browser.evaluate((primary) => {
    const text = (css) => document.querySelector(`#app ${css}`)?.textContent ?? null;
    return {
      screen: document.getElementById('app').getAttribute('data-screen'),
      primary: document.querySelector(primary).textContent, outcome: text('.train-outcome'), ask: text('.train-ask h2'), reason: text('.pick-reason'), y: scrollY,
      secs: [...document.querySelectorAll('#app .pick')].map((n) => Number(/約(\d+)秒/.exec(n.textContent)[1])),
      windows: [...document.querySelectorAll('#app .window')].map((n) => n.textContent),
    };
  }, PRIMARY)),
});
const secRow = (list) => list.map((sec) => `${sec}秒`);
const ORDINAL = [null, '1回目の練習', '夏合宿', '3回目の練習'];

// 16：何も触らずに回せる → 別の札 → 見込みの秒が替わる → 回す → 実際の秒 → 次の回の札。一覧まで送ってから回すと、上に戻る。3回と、予選会へ。
// 2年続けて見る：2年目の1回目も、前の年の方針ではなく、おすすめから始まる
test('train choose', async ({ app, screen, browser }) => {
  const net = await enter({ app, screen, browser }, { road: (r) => r.springs.length > 1 && r.phases[2] === 'qualifier' });
  let changed = 0; // 札を替えて、見込みの段が本当に替わった回
  let better = 0; // 数が増えた能力の数
  for (const year of [1, 2]) {
    for (let i = 0; i < 30 && (await screenOf(browser)) !== 'train'; i++) await go(browser);
    for (const index of [1, 2, 3]) {
      const v = await view(browser);
      expect([v.year, v.train.index]).toEqual([year, index]);
      const cards = v.train.policies.filter((p) => p.order).sort((a, b) => a.order - b.order);
      let now = await readTrain(browser);
      expect.soft(now.picks).toEqual(cards.map((p, i) => [p.key, i === 0, i === 0, p.label])); // 3枚。先頭がおすすめで、はじめから選ばれている
      expect.soft([now.picks.length, now.secs]).toEqual([3, cards.map((p) => p.sec)]);
      expect.soft(now.reason).toBe(`おすすめ${cards[0].reason.key === 'weak' ? `補強したい${cards[0].reason.section.name}が速くなる` : 'いちばん速くなる'}`);
      expect.soft(now.primary).toBe(`${cards[0].label}を伸ばす`);
      // 開いたときの秒の段：1回目の前は、おすすめの見込み。2回目からは、直前の回の結果
      expect.soft([now.table.plan, now.table.gain]).toEqual(index === 1 ? [secRow(cards[0].sections), undefined] : [undefined, secRow(v.train.last.sections.map((s) => s.sec))]);

      // 1年目の1回目と、2年目の3回目は、何も触らずに回す。ほかは、別の札に替える
      const plain = (year === 1 && index === 1) || (year === 2 && index === 3);
      let policy = cards[0];
      if (!plain) {
        for (const p of [cards[2], cards[1]]) {
          await press(browser, `policy-${p.key}`);
          now = await readTrain(browser);
          expect.soft([now.primary, now.picks.filter((x) => x[1]).map((x) => x[0])]).toEqual([`${p.label}を伸ばす`, [p.key]]);
          expect.soft([now.table.plan, now.table.gain]).toEqual([secRow(p.sections), undefined]);
          expect.soft(now.table.fit).toEqual(line(v.train.sections, (s) => fit(s.runner)));
          if (p.sections.join() !== policy.sections.join()) changed += 1;
          policy = p;
        }
        expect.soft((await view(browser)).train.index).toBe(index); // 選ぶだけでは回らない
      }

      await browser.evaluate(() => document.querySelector('#app [data-roster="train"] > [data-person]:last-child').scrollIntoView());
      expect(await browser.evaluate(() => scrollY)).toBeGreaterThan(0);
      await go(browser);
      const after = await readTrain(browser);
      const { last, done } = (await view(browser)).train;
      expect.soft([last.index, last.policy, after.y]).toEqual([index, policy.key, 0]); // 選んだ方針で1回だけ回り、上に戻る
      // 12：見込みは、押す前の札の秒。実際の秒と、区間ごとの秒
      expect.soft(after.outcome).toBe(`見込み ${policy.sec}秒→実際 ${last.sec}秒速くなった`);
      expect.soft([after.table.plan, after.table.gain]).toEqual([undefined, secRow(last.sections.map((s) => s.sec))]);
      expect.soft(after.table.fit).toEqual(line(last.sections, fit));
      expect.soft(after.table.runner).toEqual(line(last.sections, (s) => surname(v.members.find((m) => m.id === s.memberId).name)));
      expect.soft(after.windows.length).toBe(5);
      // 13：12人の一覧。伸びた数は、回す前に画面に出ていた数との差
      expect.soft(after.roster.map((r) => r.id)).toEqual(now.roster.map((r) => r.id));
      expect.soft(after.roster.length).toBe(12);
      for (const [k, row] of after.roster.entries()) {
        const num = (t) => Number(/^[A-Z]+ (\d+)/.exec(t)[1]);
        const want = row.abilities.map((t, a) => { const up = num(t) - num(now.roster[k].abilities[a]); return /^[A-Z]+ \d+/.exec(t)[0] + (up ? `+${up}` : ''); });
        expect.soft([row.name, row.abilities]).toEqual([row.name, want]);
        better += row.abilities.filter((t) => t.includes('+')).length;
      }
      // 14：左の札。2つ重なったら、故障 → 改心 → 覚醒 → 回復の順で1つ
      const EVENTS = [['injured', '故障'], ['reformed', '改心'], ['awakened', '覚醒'], ['recovered', '回復']];
      const tagOf = (id) => EVENTS.find(([k]) => last[k].some((m) => m.memberId === id))?.[1] ?? (last.sections.find((s) => s.memberId === id) ? `${last.sections.find((s) => s.memberId === id).no}区` : '控え');
      expect.soft(after.roster.map((r) => r.tag)).toEqual(after.roster.map((r) => tagOf(r.id)));
      // 素質が開くのは、その年の1回目の3人だけ
      expect.soft(after.roster.filter((r) => r.mood).map((r) => r.id).sort()).toEqual(last.opened.map((m) => m.memberId).sort());
      expect.soft([last.opened.length, after.roster.filter((r) => !(r.talent in TALENTS)).length]).toEqual([index === 1 ? 3 : 0, 0]);
      // 次の回の問いか、終わり
      expect.soft([done, after.picks.length]).toEqual([index === 3, index === 3 ? 0 : 3]);
      if (index < 3) expect.soft([after.ask, after.picks[0][1]]).toEqual([`${index === 1 ? '夏合宿' : ''}次はどこを伸ばす？`, true]);
      console.log(`train choose: ${year}年目 ${ORDINAL[index]} ${plain ? 'そのまま' : '札を替えて'}「${policy.label}」 ${after.outcome}`);
    }
    const { exempt } = await view(browser);
    expect.soft(await browser.evaluate((s) => document.querySelector(s).textContent, PRIMARY)).toBe(exempt ? '区間エントリーへ' : '予選会へ');
    await go(browser);
    expect.soft(await screenOf(browser)).toBe(exempt ? 'entry' : 'qualifier');
  }
  expect(changed).toBeGreaterThan(3);
  expect(better).toBeGreaterThan(50);
  await noProblems(browser, net);
});

// T-614 の4・7、T-639 の13・14：見本 train:reform では、3人の素質が開き（当たり外れの色つき）、1人の左の札が「改心」。改心するのは、前からいる部員だけ
test('train reform preset', async ({ app, browser }) => {
  const net = await guard(browser);
  await app.open(`${PAGE}?screen=train&preset=reform`);
  await waitReady(browser);
  const v = await view(browser);
  const { opened, reformed } = v.train.last;
  expect([opened.length, reformed.length]).toEqual([3, 1]);
  const roster = await readRoster(browser, 'train');
  const row = (id) => roster.find((r) => r.id === id);
  for (const m of opened) {
    expect.soft([row(m.memberId).name, row(m.memberId).talent, row(m.memberId).mood !== null]).toEqual([m.name, m.pace.label, true]);
    expect.soft(Object.keys(READS[m.read.label].odds)).toContain(m.pace.label); // 見立てにある素質
  }
  expect.soft(roster.filter((r) => r.mood).length).toBe(3);
  expect.soft(roster.filter((r) => r.tag === '改心').map((r) => [r.name, r.talent])).toEqual([[reformed[0].name, '凡才']]);
  expect.soft(v.members.find((m) => m.id === reformed[0].memberId).isNew).toBe(false);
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
  await browser.locator(PRIMARY).tap();
  await check('train');
  await noProblems(browser, net);
});
