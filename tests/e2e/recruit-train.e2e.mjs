// 【動き】の完了条件のテスト：勧誘（1人ずつ。D-057）・個人メニューと夏の予算（D-058）・選手の詳細の板（D-064）と、上の帯の大学名（持ち主：e2e）
// タイトルから入り、本物の操作（tap）で進める。環境は動きを減らす設定なので、演出は出ない（演出のあいだのことは motion.e2e.mjs）
// 表に出ているはずの数は、view.recruit.grid・view.train と、エンジンの問い合わせ（recruitBoard・trainBoard）から組み立てる
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { PAGE, findRoad, guard, noTapGuard, useSeed, waitReady } from './support.mjs';

const FIXED_RANDOM = 0.5; // 画面が決めるシードを毎回同じにする（落ちたときに同じ道をたどれるように）
const PRIMARY = '#app [data-primary]';
const COUNT = 8; // 区間の数
const PICK = 3; // 春に取る人数
const LAST = 10; // 契約の最後の年

const press = (browser, key) => browser.locator(`#app [data-key="${key}"]`).tap();
const go = (browser) => browser.locator(PRIMARY).tap();

// タイトルから勧誘の画面に入る。name：大学名（なければおまかせのまま）。road：この条件に合う道（support.mjs の findRoad）のシードで始める。o：findRoad に渡すもの
async function enter({ app, screen, browser }, { name, road, ...o } = {}) {
  const net = await guard(browser);
  await browser.addInitScript((v) => { Math.random = () => v; }, FIXED_RANDOM);
  await app.open(PAGE);
  await waitReady(browser);
  await noTapGuard(browser);
  if (road) await useSeed(browser, (await findRoad(browser, road, o)).seed);
  await screen.getByRole('button', '通常ではじめる').tap();
  if (name !== undefined) await screen.getByLabel('大学名').fill(name);
  await go(browser);
  expect(await screenOf(browser)).toBe('recruit');
  return net;
}

const screenOf = (browser) => browser.evaluate(() => document.getElementById('app').getAttribute('data-screen'));
const noProblems = async (browser, net) => expect.soft([...(await browser.evaluate(() => window.__dopaProblems)), ...net]).toEqual([]);
// ページの中の click() で主ボタンを押して、その年のその局面まで進む
const skipTo = (browser, phase, year) => browser.evaluate(([p, y]) => {
  const { ui } = globalThis.Dopa;
  for (let i = 0; i < 400; i++) {
    const v = ui.view();
    if (v.phase === p && v.year === y) return;
    document.querySelector('#app [data-primary]').click();
  }
  throw new Error(`${y}年目の ${p} に着かない`);
}, [phase, year]);

// ---- 画面に出ているもの ----

// 人 × 8区の表：段（data-band）ごとの8つの字か1文。rows：組ごとの人の行 { id, head: 左の字, cells: 8つの字, looks, low, frame, flag, on, tone }。off：列が見出しから左右にずれた最大（px）
const readMatrix = (browser) => browser.evaluate(() => {
  const table = document.querySelector('#app .matrix');
  if (!table) return null;
  const strong = (n) => n.querySelector(':scope > .rank')?.textContent ?? n.textContent;
  const cellsOf = (n) => [...n.querySelectorAll('.matrix-cell')];
  const heads = [...table.querySelectorAll('.matrix-no')].map((n) => n.getBoundingClientRect());
  let off = 0;
  for (const row of table.querySelectorAll('.matrix-band, .matrix-row')) cellsOf(row).forEach((n, i) => { const r = n.getBoundingClientRect(); off = Math.max(off, Math.abs((r.left + r.right) / 2 - (heads[i].left + heads[i].right) / 2)); });
  return {
    off,
    bands: Object.fromEntries([...table.querySelectorAll('.matrix-band')].map((b) => [b.getAttribute('data-band'), b.querySelector('.matrix-whole')?.textContent ?? cellsOf(b).map(strong)])),
    gaps: [...table.querySelectorAll('.matrix-no')].map((n, i) => (n.getAttribute('data-gap') === 'true' || n.getAttribute('data-gap') === '' ? i + 1 : 0)).filter(Boolean),
    rows: Object.fromEntries([...table.querySelectorAll('.matrix-group')].map((g) => [g.getAttribute('data-roster'), [...g.querySelectorAll('.matrix-row')].map((r) => ({
      id: r.getAttribute('data-person'),
      head: [...r.querySelectorAll('.matrix-head [data-field]')].map((n) => n.textContent).join('｜'),
      cells: cellsOf(r).map(strong),
      looks: cellsOf(r).map((n) => n.getAttribute('data-look') ?? ''),
      low: cellsOf(r).map((n) => n.querySelector('.matrix-low')?.textContent ?? ''),
      frame: cellsOf(r).map((n, i) => (n.hasAttribute('data-frame') ? i + 1 : 0)).filter(Boolean).join(),
      flag: r.querySelector('.matrix-flag')?.textContent ?? null,
      on: r.getAttribute('aria-pressed') === 'true',
      tone: r.getAttribute('data-tone'),
    }))])),
  };
});
const primaryText = (browser) => browser.evaluate((s) => document.querySelector(s).textContent, PRIMARY);
// 選手の一覧：人ごとの字。札（.show）に隠れていても読む
const readRoster = (browser, name) => browser.evaluate((n) => [...document.querySelectorAll(`#app .roster[data-roster="${n}"] > [data-person]`)].map((row) => {
  const known = ['tag', 'name', 'grade', 'talent', 'total', 'last', 'honor', 'side'];
  return {
    id: row.getAttribute('data-person'), ...Object.fromEntries(known.map((f) => [f, row.querySelector(`[data-field="${f}"]`)?.textContent ?? null])),
    mood: row.querySelector('[data-field="talent"]')?.getAttribute('data-mood') ?? null,
    abilities: [...row.querySelectorAll('.person-abilities > [data-field]')].map((x) => x.textContent),
  };
}), name);
const view = (browser) => browser.evaluate(() => globalThis.Dopa.ui.view());
const boardOf = (browser, picks) => browser.evaluate((p) => globalThis.Dopa.engine.recruitBoard(globalThis.Dopa.ui.app.state, p), picks);
const rookies = async (browser) => (await view(browser)).members.filter((m) => m.isNew).map((m) => m.name).sort();
const named = (v, picks) => picks.map((i) => v.recruit.candidates[i].name).sort();
const surname = (name) => name.split(' ')[0];
const fit = (x) => `${x.rank} ${x.value}`;
const flat = (t) => t.replace(/ /g, '');
const same = (list) => list.map(flat);

// ---- 勧誘（D-057） ----

// 表が、いまの選び（取った picks と、選んでいる chosen）のとおりか
async function checkBoard(browser, v, picks, chosen) {
  const t = await readMatrix(browser);
  const now = await boardOf(browser, picks);
  const then = await boardOf(browser, [...picks, chosen]);
  const { grid, candidates } = v.recruit;
  const text = (n) => (n.id === null ? '抜け' : fit(n));
  expect.soft([same(t.bands.now), same(t.bands.next)]).toEqual([same(grid.now.map(fit)), same(now.next.map(text))]);
  expect.soft(t.gaps).toEqual(now.next.filter((n) => n.id === null).map((n) => n.no));
  // ＋の段：取ると変わる区間だけ
  const plus = then.next.map((n, i) => (n.value === now.next[i].value ? '' : fit(n)));
  if (plus.some(Boolean)) expect.soft(same(t.bands.plus)).toEqual(same(plus));
  else expect.soft(t.bands.plus).toMatch(/控えの見込み$/);
  // 候補の6行
  expect.soft(t.rows.candidates.map((r) => [r.id, same(r.cells)])).toEqual(grid.candidates.map((g) => [String(g.index), same(g.next.map(fit))]));
  expect.soft(t.rows.candidates.filter((r) => r.on).map((r) => r.id)).toEqual([String(chosen)]);
  expect.soft(t.rows.candidates.map((r) => r.flag)).toEqual(candidates.map((c) => (picks.includes(c.index) ? `${picks.indexOf(c.index) + 1}人目（押すと取り消し）` : now.suggest.index === c.index ? 'おすすめ' : null)));
  // いまの部員の9行
  expect.soft(t.rows.mates.map((r) => [r.id, same(r.cells)])).toEqual(grid.members.map((g) => [String(g.memberId), same(g.now.map(fit))]));
  expect.soft([t.rows.mates.length, t.off <= 1]).toEqual([9, true]);
  expect.soft(await primaryText(browser)).toBe(`${surname(candidates[chosen].name)}を取る（${picks.length + 1}人目）`);
  return now;
}

// 何も触らずに主ボタンを3回押すと、そのつど1人ずつ、次のおすすめが入る。1・2年目と、契約の最後の春で
test('recruit three taps', async ({ app, screen, browser }) => {
  const net = await enter({ app, screen, browser }, { road: (r) => r.springs.length === LAST });
  for (const year of [1, 2, LAST]) {
    await skipTo(browser, 'recruit', year);
    const v = await view(browser);
    expect(v.recruit.grid.isLastYear).toBe(year === LAST);
    const picks = [];
    for (let n = 0; n < PICK; n++) {
      const { suggest } = await boardOf(browser, picks);
      await checkBoard(browser, v, picks, suggest.index);
      expect.soft(await screenOf(browser)).toBe('recruit');
      picks.push(suggest.index);
      await go(browser);
    }
    expect.soft([await screenOf(browser), await rookies(browser)]).toEqual(['train', named(v, picks)]);
    console.log(`recruit three taps: ${year}年目 ${picks.map((i) => v.recruit.candidates[i].name).join('・')}`);
  }
  await noProblems(browser, net);
});

// 別の候補を押すと表が替わる → 取る → 取った子を押すと取り消し → 取り直す → 進む → 入った3人が合っている。押すだけでは、だれも入らない
test('recruit choose', async ({ app, screen, browser }) => {
  const net = await enter({ app, screen, browser });
  const v = await view(browser);
  const all = v.recruit.candidates.map((c) => c.index);
  const raw = await browser.evaluate(() => JSON.stringify(globalThis.Dopa.ui.app.state));
  const looks = new Set();
  for (const i of all) {
    await press(browser, `candidate-${i}`);
    await checkBoard(browser, v, [], i);
    looks.add(JSON.stringify((await readMatrix(browser)).bands.plus));
  }
  expect(looks.size).toBeGreaterThan(1); // 替わらなくても合格、にならない
  const first = (await boardOf(browser, [])).suggest.index;
  const [a, b, c] = all.filter((i) => i !== first); // どれも、はじめのおすすめでない子
  await press(browser, `candidate-${a}`);
  await go(browser);
  await checkBoard(browser, v, [a], (await boardOf(browser, [a])).suggest.index); // 次のおすすめが選ばれている
  await press(browser, `candidate-${b}`);
  await go(browser);
  await press(browser, `candidate-${a}`); // 1人目を取り消す
  await checkBoard(browser, v, [b], a);
  await press(browser, `candidate-${c}`);
  await go(browser);
  await press(browser, `candidate-${a}`);
  await checkBoard(browser, v, [b, c], a);
  expect.soft(await browser.evaluate(() => JSON.stringify(globalThis.Dopa.ui.app.state))).toBe(raw); // 3人そろうまで、エンジンは動かない
  await go(browser);
  expect.soft([await screenOf(browser), await rookies(browser)]).toEqual(['train', named(v, [a, b, c])]);
  await noProblems(browser, net);
});

// ---- 企画書3節の表の写し（画面や config からは写さない。値が変わったら、ここで気づけるように） ----

// 見立てと、ありうる素質
const READS = {
  完成型: ['早熟', '天才'], 大器かも: ['早熟', '天才'], 堅実: ['凡才'], 伸びしろ: ['晩成', '凡才', 'サボり癖'], 大ばくち: ['晩成', 'サボり癖'],
};
const TIERS = [['完成型', '大器かも'], ['堅実'], ['伸びしろ', '大ばくち']]; // 毎年、段ごとに2人ずつ
const TALENTS = ['天才', '早熟', '凡才', '晩成', 'サボり癖'];
const SUITS = ['2・3・6区', '2・7区', '7区', '4区', '1・5・8区']; // 5つの型の向く区間
// なくした見せ方（★・噂・空く区間・型の名前）の字が、いまの画面に残っている所（読み上げの文も見る）
const oldWords = (browser) => browser.evaluate(() => {
  const app = document.getElementById('app');
  const texts = [app.textContent, ...[...app.querySelectorAll('[aria-label]')].map((n) => n.getAttribute('aria-label'))];
  return texts.flatMap((t) => t.match(/.{0,8}(?:[★☆]|噂|空く区間|短距離型|長距離型|マラソン型|山型|悪路型|undefined|NaN).{0,8}/g) ?? []).map((t) => `${app.getAttribute('data-screen')}: ${t}`);
});

// 候補の行と詳細に出るのは、見えてよいものだけ。見せていない能力と素質だけを替えても、画面は1文字も変わらない。
// 入部しても、1回目の練習までは、素質でなく見立てが出る
test('recruit secret', async ({ app, screen, browser }) => {
  const net = await enter({ app, screen, browser });
  const v = await view(browser);
  const list = v.recruit.candidates;
  expect.soft(TIERS.map((labels) => list.filter((c) => labels.includes(c.read.label)).length)).toEqual([2, 2, 2]);
  for (const c of list) expect.soft(SUITS).toContain(`${c.sections.map((s) => s.no).join('・')}区`);
  const heads = (await readMatrix(browser)).rows.candidates.map((r) => r.head.split('｜').filter(Boolean));
  expect.soft(heads.map((h) => [h.includes(surname(list[heads.indexOf(h)].name)), h.at(-1)])).toEqual(list.map((c) => [true, c.read.label]));
  expect.soft(TALENTS.filter((t) => heads.flat().includes(t))).toEqual([]);

  const looks = await browser.evaluate(() => {
    const { ui, config, member } = globalThis.Dopa;
    const own = ui.app.state;
    const app = document.getElementById('app');
    const all = () => ui.view().recruit.candidates.flatMap((c) => [{ chosen: c.index }, { picks: [c.index] }, { profile: c.id }].map((local) => { ui.show('recruit', local); const html = app.outerHTML; ui.profile.close(); return html; })).join('\n');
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

  const { suggest } = await boardOf(browser, []);
  const names = [];
  for (let n = 0; n < PICK; n++) await go(browser);
  expect.soft(await screenOf(browser)).toBe('train');
  names.push(...(await rookies(browser)));
  expect.soft(names).toContain(list[suggest.index].name);
  const rows = (await readRoster(browser, 'train')).filter((r) => names.includes(r.name));
  expect.soft(rows.map((r) => [r.name, r.talent, flat(r.total)].join('｜')).sort()).toEqual(list.filter((c) => names.includes(c.name)).map((c) => [c.name, c.read.label, flat(`総合${fit({ rank: c.rank, value: c.total })}`)].join('｜')).sort());
  // 新しく入った3人の素質は、まだどこにもない（ほかの部員の行を除いた全部で見る）
  const train = await browser.evaluate((mine) => {
    const root = document.getElementById('app').cloneNode(true);
    for (const n of root.querySelectorAll('.person[data-person]')) if (!mine.includes(n.querySelector('[data-field="name"]').textContent)) n.remove();
    return root.outerHTML;
  }, names);
  expect.soft(names.every((n) => train.includes(n))).toBe(true);
  expect.soft(TALENTS.filter((t) => train.includes(t))).toEqual([]);
  await noProblems(browser, net);
});

// 1契約を遊んで通る画面と、名鑑と記録のどこにも、なくした見せ方の字がない
test('recruit old words', async ({ app, screen, browser }) => {
  // 予選会で落ちた年の翌春があり、本番も走って、名鑑に入る卒業生もいる道
  const net = await enter({ app, screen, browser }, { road: (r) => r.phases.some((p, i) => p === 'qualifier' && r.phases[i + 1] === 'review') && r.entries.length > 0 && r.alumni > 0 });
  const seen = new Set();
  for (let i = 0; i < 300; i++) {
    const at = await screenOf(browser);
    seen.add(at);
    expect.soft(await oldWords(browser)).toEqual([]);
    if (at === 'contract') break;
    await go(browser);
  }
  expect(await screenOf(browser)).toBe('contract');
  expect.soft([...seen].sort()).toEqual(['contract', 'entry', 'qualifier', 'race', 'recruit', 'result', 'review', 'train']);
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

// ---- 練習：個人メニューと、夏の予算（D-058） ----

const readTrain = (browser) => browser.evaluate((primary) => {
  const app = document.getElementById('app');
  const text = (css) => app.querySelector(css)?.textContent ?? null;
  return {
    primary: document.querySelector(primary).textContent, outcome: text('.train-outcome'), y: scrollY,
    places: [...app.querySelectorAll('.pick input[data-key^="place-"]')].map((n) => [n.value, n.checked, Boolean(n.closest('.pick').querySelector('.pick-best')), Number(/約(\d+)秒/.exec(n.closest('.pick').textContent)[1])]),
    tabs: [...app.querySelectorAll('.tab')].map((n) => `${n.getAttribute('data-key')} ${n.getAttribute('aria-pressed')}`),
    keys: ['menu-close', 'menu-back', 'reset'].filter((k) => app.querySelector(`[data-key="${k}"]`)),
    aims: [...app.querySelectorAll('.aim')].map((n) => [n.getAttribute('data-key'), n.getAttribute('aria-pressed') === 'true', n.querySelector('.aim-grow').textContent, Boolean(n.querySelector('.aim-best'))]),
    growth: [...app.querySelectorAll('[data-roster="growth"] > [data-person]')].map((r) => [r.getAttribute('data-person'), ...[...r.querySelectorAll('.growth-cell')].map((n) => n.textContent)]),
    windows: app.querySelectorAll('.window').length,
  };
}, PRIMARY);
const trainBoard = (browser, o) => browser.evaluate((x) => globalThis.Dopa.engine.trainBoard(globalThis.Dopa.ui.app.state, x), o);
const menusOf = (v, own) => Object.fromEntries(v.train.menus.map((m) => [m.memberId, own[m.memberId] ?? m.suggested.no]));
const secOf = (board) => board.places.find((p) => p.key === board.place).sec;

// 個人メニューの表と札が、選び（own：自分で替えた人、place：行き先）のとおりか
async function checkMenus(browser, v, own, place, open = null) {
  const board = await trainBoard(browser, { menus: menusOf(v, own), ...(place ? { place } : {}) });
  const t = await readMatrix(browser);
  const now = await readTrain(browser);
  expect.soft([same(t.bands.now), same(t.bands.then)]).toEqual([same(v.train.sections.map((s) => fit(s.runner))), same(board.team.map((x) => fit(x.then)))]);
  expect.soft(t.rows.menus.map((r) => [r.id, same(r.cells)])).toEqual(v.train.grid.map((g) => [String(g.memberId), same(g.now.map(fit))]));
  expect.soft(t.rows.menus.map((r) => [r.looks.map((x, i) => (x === 'aim' || x === 'own' ? `${i + 1}${x}` : '')).join(''), r.low.map(flat).join(''), r.frame])).toEqual(v.train.grid.map((g) => {
    const m = board.members.find((x) => x.memberId === g.memberId);
    return [`${m.section}${own[g.memberId] ? 'own' : 'aim'}`, flat(fit(m.then)), m.runs ? String(m.runs) : ''];
  }));
  expect.soft([t.off <= 1, now.outcome.includes(`約${secOf(board)}秒速くなる`)]).toEqual([true, true]);
  expect.soft(now.keys).toEqual([...(open ? ['menu-close'] : []), ...(open && own[open] ? ['menu-back'] : []), ...(Object.keys(own).length ? ['reset'] : [])]);
  if (open) {
    const m = board.members.find((x) => x.memberId === open);
    const g = v.train.grid.find((x) => x.memberId === open);
    const tip = v.train.menus.find((x) => x.memberId === open).suggested.no;
    expect.soft(now.aims.map(([k, on, grow, best]) => [k, on, flat(grow), best])).toEqual(m.options.map((x, i) => [`aim-${x.no}`, x.no === m.section, flat(`${fit(g.now[i])}→${fit(x.then)}`), x.no === tip]));
  } else expect.soft(now.aims).toEqual([]);
  // 夏の札（おすすめから順）
  expect.soft(now.places).toEqual(board.places.filter((p) => p.order).sort((a, b) => a.order - b.order).map((p) => [p.key, p.key === board.place, p.best, p.sec]));
  return board;
}

// 何も触らずに回せる → 2人のメニューを替える → 1人を戻す → 夏は予算の札も替える → 回す → 見込みと実際の秒・伸びた数 → 自分で替えた人は、次の回も来年も残る。「全員をおすすめに戻す」で、元に戻る
test('train menus', async ({ app, screen, browser }) => {
  const net = await enter({ app, screen, browser }, { road: (r) => r.springs.length > 1 && r.phases[2] === 'qualifier', years: 2 });
  let better = 0;
  let own = {};
  for (const year of [1, 2]) {
    await skipTo(browser, 'train', year);
    for (const index of [1, 2, 3]) {
      const v = await view(browser);
      expect([v.year, v.train.index]).toEqual([year, index]);
      own = Object.fromEntries(v.train.menus.filter((m) => m.own !== null).map((m) => [m.memberId, m.own]));
      let now = await readTrain(browser);
      expect.soft(now.tabs).toEqual(index === 1 ? [] : ['tab-result true', 'tab-menu false']); // 回したあとは、結果が先
      if (index > 1) await press(browser, 'tab-menu');
      let board = await checkMenus(browser, v, own, null);
      expect.soft(now.places.length > 0).toBe(index === 2); // 夏だけ、予算の札
      let place = null;

      if (!(year === 1 && index === 1)) { // 1年目の1回目は、何も触らずに回す
        const pickOther = async (id) => {
          await press(browser, `member-${id}`);
          board = await checkMenus(browser, v, own, place, id);
          const m = board.members.find((x) => x.memberId === id);
          const tip = v.train.menus.find((x) => x.memberId === id).suggested.no;
          const no = m.options.map((x) => x.no).find((n) => n !== m.section && n !== tip);
          await press(browser, `aim-${no}`);
          own = { ...own, [id]: no };
          await checkMenus(browser, v, own, place, id);
        };
        const free = v.train.grid.map((g) => g.memberId).filter((id) => !own[id]);
        await pickOther(free[0]);
        await press(browser, 'menu-close');
        await pickOther(free.at(-1));
        await press(browser, 'menu-back'); // 1人は、おすすめに戻す
        delete own[free.at(-1)];
        await checkMenus(browser, v, own, place, free.at(-1));
        await press(browser, `member-${free.at(-1)}`); // 同じ人をもう一度押すと、とじる
        if (index === 2) {
          for (const p of (await readTrain(browser)).places.filter((x) => !x[1]).map((x) => x[0])) {
            await press(browser, `place-${p}`);
            place = p;
            await checkMenus(browser, v, own, place);
          }
        }
        expect.soft((await view(browser)).train.index).toBe(index); // 選ぶだけでは回らない
      }

      board = await checkMenus(browser, v, own, place);
      const before = Object.fromEntries(v.members.map((m) => [String(m.id), m.abilities.map((a) => a.value)]));
      const money = v.money.amount;
      await browser.evaluate(() => document.querySelector('#app [data-roster="train"] > [data-person]:last-child').scrollIntoView());
      await go(browser);
      now = await readTrain(browser);
      const after = await view(browser);
      const { last, done } = after.train;
      expect.soft([last.index, last.place, now.y, now.windows]).toEqual([index, board.place, 0, 5]); // 選んだ行き先で1回だけ回り、上に戻る
      expect.soft(Object.fromEntries(last.members.map((m) => [m.memberId, m.menu?.section.no]))).toEqual(menusOf(v, own));
      expect.soft(now.outcome).toBe(`見込み ${secOf(board)}秒→実際 ${last.sec}秒速くなった`);
      const spent = v.train.places.find((p) => p.key === board.place);
      expect.soft(after.money.amount).toBe(money - (spent.cost || 0) + (spent.income || 0));
      // 結果の表：12人。伸びた数は、回す前の数との差
      expect.soft(now.growth.length).toBe(12);
      for (const [id, ...cells] of now.growth) {
        const m = after.members.find((x) => String(x.id) === id);
        expect.soft([id, same(cells)]).toEqual([id, m.abilities.map((a, k) => { const up = a.value - before[id][k]; better += up > 0; return `${a.rank}${a.value}${up ? `+${up}` : ''}`; })]);
      }
      // 部員の一覧の左の札。2つ重なったら、故障 → 改心 → 覚醒 → 回復の順で1つ
      const EVENTS = [['injured', '故障'], ['reformed', '改心'], ['awakened', '覚醒'], ['recovered', '回復']];
      const roster = await readRoster(browser, 'train');
      const tagOf = (id) => EVENTS.find(([k]) => last[k].some((m) => String(m.memberId) === id))?.[1] ?? (last.sections.find((s) => String(s.memberId) === id) ? `${last.sections.find((s) => String(s.memberId) === id).no}区` : '控え');
      expect.soft(roster.map((r) => r.tag)).toEqual(roster.map((r) => tagOf(r.id)));
      // 素質が開くのは、その年の1回目の3人だけ
      expect.soft(roster.filter((r) => r.mood).map((r) => r.id).sort()).toEqual(last.opened.map((m) => String(m.memberId)).sort());
      expect.soft([last.opened.length, roster.filter((r) => !TALENTS.includes(r.talent)).length, done]).toEqual([index === 1 ? 3 : 0, 0, index === 3]);
      if (!done) expect.soft(Object.fromEntries(after.train.menus.filter((m) => m.own !== null).map((m) => [m.memberId, m.own]))).toEqual(own); // 自分で替えた人は、残る
      console.log(`train menus: ${year}年目 ${index}回目 ${board.place} 自分で替えた ${Object.keys(own).length}人 ${now.outcome}`);
    }
    expect.soft(await primaryText(browser)).toBe((await view(browser)).exempt ? '区間エントリーへ' : '予選会へ');
  }
  expect(better).toBeGreaterThan(50);
  // 3年目があれば、残っている人を、まとめて戻す
  await noProblems(browser, net);
});

// 「全員をおすすめに戻す」。表・秒・札が、はじめと同じになる
test('train reset', async ({ app, screen, browser }) => {
  const net = await enter({ app, screen, browser });
  await skipTo(browser, 'train', 1);
  const v = await view(browser);
  const html = await browser.evaluate(() => document.getElementById('app').innerHTML);
  const own = {};
  for (const m of v.train.menus.slice(0, 3)) {
    const no = m.suggested.no === 1 ? 2 : 1;
    await press(browser, `member-${m.memberId}`);
    await press(browser, `aim-${no}`);
    await press(browser, 'menu-close');
    own[m.memberId] = no;
    await checkMenus(browser, v, own, null);
  }
  await press(browser, 'reset');
  await checkMenus(browser, v, {}, null);
  const back = (t) => t.replace(/ data-fresh="[^"]*"/g, ''); // いま替わった数を光らせる印だけは、違ってよい
  expect.soft(back(await browser.evaluate(() => document.getElementById('app').innerHTML)) === back(html)).toBe(true);
  await noProblems(browser, net);
});

// ---- 選手の詳細の板（D-064） ----

// 勧誘の「くわしく」・部員の一覧・練習・区間エントリー・本番の前の年までのどこから開いても、とじると、選びかけも、見ている位置も、エンジンの state も、そのまま
test('profile open close', async ({ app, screen, browser }) => {
  const net = await enter({ app, screen, browser }, { road: (r) => r.entries.length > 0 && r.entries[0].year === 1, years: 1 });
  const look = () => browser.evaluate(() => ({ html: document.querySelector('#app > .screen:last-child').innerHTML, y: scrollY, state: JSON.stringify(globalThis.Dopa.ui.app.state), sheets: document.querySelectorAll('#app .sheet').length }));
  let opened = 0;
  const person = (n) => browser.evaluate((i) => `#app [data-key="${[...document.querySelectorAll('#app .person-open')].at(-i).getAttribute('data-key')}"]`, n); // 一覧の、下から n 人目
  const visit = async (css, close) => {
    await browser.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'center' }), css);
    const before = await look();
    expect.soft(before.sheets).toBe(0);
    await browser.locator(css).tap();
    const sheet = await browser.evaluate(() => { const n = document.querySelector('#app .sheet'); return n && { name: n.querySelector('.sheet-name').textContent, text: n.textContent, inert: document.querySelector('#app > .screen:last-child').hasAttribute('inert') }; });
    expect(sheet).not.toBe(null);
    const about = await browser.evaluate((name) => {
      const { ui, engine } = globalThis.Dopa;
      const v = ui.view();
      const m = [...v.members, ...(v.recruit ? v.recruit.candidates : [])].find((x) => x.name === name);
      return m && engine.profile(ui.app.state, m.id);
    }, sheet.name);
    expect.soft([sheet.inert, sheet.text.includes(about.phrase), sheet.text.includes(about.food), /undefined|null|NaN/.test(sheet.text)]).toEqual([true, true, true, false]);
    if (close === 'button') await press(browser, 'profile-close');
    else if (close === 'escape') await browser.keyboard.press('Escape');
    else { await browser.mouse.move(5, 5); await browser.mouse.down(); await browser.mouse.up(); } // 板の外
    expect.soft([css, await look()]).toEqual([css, before]);
    opened += 1;
  };
  const other = (await view(browser)).recruit.candidates.find((c) => c.index !== 0).index;
  await press(browser, `candidate-${other}`); // 選びかけ
  await visit('#app [data-key="more"]', 'button');
  await visit(await person(1), 'escape');
  await skipTo(browser, 'train', 1);
  const first = (await view(browser)).train.grid[0].memberId;
  await press(browser, `member-${first}`);
  await visit(await person(2), 'button');
  await go(browser);
  await visit(await person(1), 'outside');
  await skipTo(browser, 'entry', 1);
  await visit(await person(1), 'button');
  expect(opened).toBe(5);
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
    expect.soft(READS[m.read.label]).toContain(m.pace.label); // 見立てにある素質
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
  for (let n = 0; n < PICK; n++) await go(browser);
  await check('train');
  await noProblems(browser, net);
});
