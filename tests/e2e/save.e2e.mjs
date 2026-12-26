// 【動き】の完了条件のテスト：保存と続きから、名鑑と記録（docs/backlog.md の T-301 の1〜4・6・7・9〜12 と T-302 の1・6、T-639 の途中で閉じたときと前の版の保存、docs/api.md 8節。持ち主：e2e）
// - 閉じて開き直すのは、同じブラウザで app.open をもう一度（ページは作り直され、localStorage だけが残る）
// - 確かめたい所は本物の押し（tap）で、そこまでの道は、ページの中の click() で主ボタンを押して飛ばす（ui.step を通るのは同じ）
// - 1契約を1手ずつ押して「書く時」を数えるのは flow.e2e.mjs。2回押しの連打は tapguard.e2e.mjs
import { readFileSync } from 'node:fs';
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { PAGE, guard, noTapGuard, readRoads, readSelftest, useSeed, waitReady, watchStorage } from './support.mjs';

const KEY = 'dopaekiden.v1';
const BROKEN = '前の記録の一部が読めませんでした';
const CONFIRM = 'はじめると、いまの続きは消えます';
const UNSAVED = 'この端末では保存できません。遊べますが、閉じると消えます';
const SAVED = 'この年の春まで保存しました。途中で閉じても、ここから続けられます';

async function prepare(browser) {
  const net = await guard(browser);
  await watchStorage(browser);
  await browser.addInitScript((key) => {
    const w = window;
    // 読んだ回数（watchStorage は変える操作だけを記録する）
    w.__reads = 0;
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = function (...a) { w.__reads += 1; return get.apply(this, a); };
    // テストが保存を見るときは、数えない道を使う。触れないようにした localStorage では null
    w.__raw = () => { try { return get.call(localStorage, key); } catch { return null; } };
    // 主ボタンを click() で押して、その年のその局面（タイトルは 'title'）まで進む
    w.__skipTo = (phase, year) => {
      const { ui } = globalThis.Dopa;
      for (let i = 0; i < 400; i++) {
        const v = ui.app.state ? ui.view() : null;
        if (v ? v.phase === phase && (!year || v.year === year) : ui.app.screen === phase) return;
        document.querySelector('#app [data-primary]').click();
      }
      throw new Error(`${phase} に着かない`);
    };
  }, KEY);
  return net;
}

async function open({ app, browser }, query = '') {
  await app.open(PAGE + query);
  await waitReady(browser);
  await noTapGuard(browser);
}

// いま見えているもの
const read = (browser) => browser.evaluate((t) => {
  const { ui, save } = globalThis.Dopa;
  const root = document.getElementById('app');
  const text = root.textContent;
  const get = (css) => { const n = root.querySelector(css); return n && n.textContent; };
  const v = ui.app.state ? ui.view() : null;
  const kept = save.unpack(window.__raw());
  return {
    screen: root.getAttribute('data-screen'),
    primary: get('[data-primary]'),
    // 「続きから」のそばの一言（大学名・年・モード）。なければ null
    resume: root.querySelector('[data-key="resume"]') && document.getElementById('note-resume').textContent,
    // はじめる2つの文言（接待、通常）と、2回押しか
    starts: ['easy', 'normal'].map((k) => get(`[data-key="${k}"]`)),
    confirms: root.querySelectorAll('[data-confirm]').length,
    prestige: get('.prestige strong'),
    broken: text.includes(t.BROKEN),
    confirm: text.includes(t.CONFIRM),
    unsaved: text.includes(t.UNSAVED),
    saved: text.includes(t.SAVED),
    at: v && `${v.phase} ${v.year}年目`,
    school: v && v.school.name,
    mode: v && v.mode.label,
    viewPrestige: v && v.prestige,
    after: v && v.contract && v.contract.prestige.after,
    ending: v && v.contract && v.contract.ending,
    view: JSON.stringify(v), // 年・大学・候補・部員を含む、見えてよいもの全部
    html: root.innerHTML,
    raw: window.__raw(),
    kept: { run: Boolean(kept.run), contracts: save.profileView(kept.profile).contracts, prestige: save.profileView(kept.profile).prestige },
    writes: (window.__dopaStorage || []).length, // このページを開いてから
    reads: window.__reads,
    session: sessionStorage.length,
  };
}, { BROKEN, CONFIRM, UNSAVED, SAVED });

const skipTo = (browser, phase, year) => browser.evaluate(([p, y]) => window.__skipTo(p, y), [phase, year ?? null]);
const press = (browser, key) => browser.locator(`#app [data-key="${key}"]`).tap();
const noProblems = async (browser, net) => expect.soft([...(await browser.evaluate(() => window.__dopaProblems)), ...net]).toEqual([]);

// 解任されずに4年を終え、名門度が上がる道
async function takeRoad(browser, not = null) {
  const road = (await readRoads(browser)).find((r) => r.ending !== 'dismissed' && r.seed !== not);
  expect(road).toBeDefined();
  await useSeed(browser, road.seed);
  return road;
}

// 名門度と続きの両方がある保存を作る：1契約を終えて、次の契約の2年目の春まで
async function makeSave({ app, browser }) {
  await open({ app, browser });
  const road = await takeRoad(browser);
  await skipTo(browser, 'contract');
  await skipTo(browser, 'title');
  await takeRoad(browser, road.seed);
  await skipTo(browser, 'recruit', 2);
  const r = await read(browser);
  expect(r.kept).toEqual({ run: true, contracts: 1, prestige: r.viewPrestige });
  expect(r.viewPrestige).toBeGreaterThan(0);
  return r;
}

// T-301 の1・2・12：年の途中で閉じても、その年の春から続けて、契約の終わりまで進める
test('save resume', async ({ app, browser }) => {
  const net = await prepare(browser);
  await open({ app, browser });
  let r = await read(browser);
  expect.soft([r.resume, r.primary, r.confirms, r.raw]).toEqual([null, '通常ではじめる', 0, null]);
  const road = await takeRoad(browser);
  await press(browser, 'normal');
  await press(browser, 'back');
  r = await read(browser);
  expect.soft([r.screen, r.writes, r.raw]).toEqual(['title', 0, null]); // 始めるまでは書かない

  await skipTo(browser, 'recruit', 2);
  const spring = await read(browser);
  expect.soft([spring.writes, spring.kept.run, spring.saved, spring.unsaved]).toEqual([2, true, true, false]); // 1年目の春と、2年目の春

  // 「タイトルへ」と「続きから」。どちらも書かない
  expect.soft(await browser.evaluate(() => {
    const [members, title, go] = ['[data-roster="members"] > [data-person]', '[data-key="title"]', '[data-primary]'].map((css) => [...document.querySelectorAll(`#app ${css}`)].at(-1));
    const after = (x, y) => Boolean(x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING);
    return [after(members, title), after(title, go)];
  })).toEqual([true, true]); // いまの部員のあと、主ボタンより上
  await press(browser, 'title');
  r = await read(browser);
  expect.soft([r.screen, r.at, r.primary, r.writes]).toEqual(['title', null, '続きから', 2]);
  await press(browser, 'resume');
  r = await read(browser);
  expect.soft([r.at, r.view === spring.view, r.html === spring.html, r.writes]).toEqual(['recruit 2年目', true, true, 2]);

  // 年の途中で閉じて、開き直す
  await skipTo(browser, 'train', 2);
  await browser.locator('#app [data-primary]').tap();
  r = await read(browser);
  expect.soft([r.at, r.writes, r.raw === spring.raw]).toEqual(['train 2年目', 2, true]);
  await open({ app, browser });
  r = await read(browser);
  expect.soft([r.screen, r.primary, r.broken, r.writes, r.raw === spring.raw]).toEqual(['title', '続きから', false, 0, true]);
  expect.soft(r.resume).toBe(`${spring.school}2年目の春・${spring.mode}${JSON.parse(spring.view).exempt ? '・シード権あり' : ''}`);
  await press(browser, 'resume');
  r = await read(browser);
  expect.soft([r.at, r.view === spring.view, r.html === spring.html, r.writes]).toEqual(['recruit 2年目', true, true, 0]);

  // 続けたものも、閉じなかったときと同じ終わりに着く。書くのは3年目と4年目の春と、判定だけ
  await skipTo(browser, 'contract');
  r = await read(browser);
  expect.soft([r.ending, r.writes, r.session]).toEqual([road.ending, 3, 0]);
  expect.soft(r.kept).toEqual({ run: false, contracts: 1, prestige: r.after });
  await noProblems(browser, net);
});

// T-639：練習の途中・結果のあとで閉じて開き直すと、その年の春から始まり（保存するのは春だけ）、同じ札で回せば、同じ結果の画面に着く。
// 途中の state を、保存と同じ書き方（JSON）で書いて読み直しても、結果の画面は1文字も変わらない（last の新しい項目も、そのまま残る）
test('save train reopen', async ({ app, browser }) => {
  const net = await prepare(browser);
  await open({ app, browser });
  await takeRoad(browser);
  await skipTo(browser, 'recruit', 1);
  const { raw } = await read(browser);
  const go = () => browser.locator('#app [data-primary]').tap();
  // 春から n 回、おすすめのまま回す。2回目だけは、おすすめでない札で
  const spins = async (n) => {
    const looks = [];
    await go();
    for (let i = 1; i <= n; i++) {
      if (i === 2) await browser.locator('#app .pick:nth-child(3) input').tap();
      await go();
      looks.push((await read(browser)).html);
    }
    return looks;
  };
  const want = await spins(3);
  for (const n of [1, 2, 3]) {
    expect.soft((await read(browser)).raw).toBe(raw); // 練習のあいだは書かない
    await open({ app, browser });
    await press(browser, 'resume');
    expect.soft((await read(browser)).at).toBe('recruit 1年目');
    const got = await spins(n);
    expect.soft(got.map((x, i) => x === want[i])).toEqual(Array(n).fill(true));
    const again = await browser.evaluate(() => {
      const { ui } = globalThis.Dopa;
      const { last } = ui.app.state.train;
      const before = document.getElementById('app').innerHTML;
      ui.app.state = JSON.parse(JSON.stringify(ui.app.state));
      ui.showState();
      return [last.sections.length, last.sec > 0, last.expected > 0, document.getElementById('app').innerHTML === before];
    });
    expect.soft([n, again]).toEqual([n, [8, true, true, true]]);
  }
  await noProblems(browser, net);
});

// T-639：前の版（段2の、選びを変える前）の保存から続けられる。保存は春のものだけなので、1〜4年目の春の保存を「続きから」で開き、勧誘・練習3回・次の局面まで、主ボタンだけで進む。
// 練習の途中で版が替わったとき（last に、新しい項目がない）も、秒の段が見込みになるだけで、落ちずに続けられる
test('save old version', async ({ app, browser }) => {
  const net = await prepare(browser);
  const { format, profile, runs } = JSON.parse(readFileSync(new URL('../helpers/save-stage2.json', import.meta.url), 'utf8'));
  const go = () => browser.locator('#app [data-primary]').tap();
  for (const year of [1, 2, 3, 4]) {
    await open({ app, browser });
    await browser.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify({ format, profile, run: runs.find((r) => r.year === year) })]);
    await open({ app, browser });
    expect.soft((await read(browser)).broken).toBe(false);
    await press(browser, 'resume');
    expect((await read(browser)).at).toBe(`recruit ${year}年目`);
    await go();
    for (const index of [1, 2, 3]) {
      await go();
      expect.soft(await browser.evaluate(() => /^見込み \d+秒→実際 \d+秒速くなった$/.test(document.querySelector('#app .train-outcome').textContent))).toBe(true);
      const old = await browser.evaluate(() => {
        const { ui } = globalThis.Dopa;
        const own = ui.app.state;
        ui.app.state = structuredClone(own);
        for (const k of ['sections', 'sec', 'expected']) delete ui.app.state.train.last[k];
        ui.showState();
        const rows = [...new Set([...document.querySelectorAll('#app .strength-cell')].map((n) => n.getAttribute('data-row')))];
        const out = [document.querySelector('#app .train-outcome').textContent, rows.includes('gain'), document.querySelectorAll('#app [data-person]').length, /undefined|null|NaN/.test(document.getElementById('app').textContent)];
        document.querySelector('#app [data-primary]').click(); // 続けられる
        const v = ui.view();
        out.push(v.phase === 'train' ? `${v.train.last.index}回目` : v.phase);
        ui.app.state = own;
        ui.showState();
        return out;
      });
      expect.soft([year, index, ...old.slice(1, 4)]).toEqual([year, index, false, 12, false]);
      expect.soft(old[0]).toBe(`${index === 2 ? '夏合宿' : `${index}回目の練習`}の結果`);
      expect.soft(index < 3 ? old[4] === `${index + 1}回目` : ['qualifier', 'entry'].includes(old[4])).toBe(true);
    }
    await go();
    expect.soft((await read(browser)).screen).toMatch(/^(qualifier|entry)$/);
    expect.soft(await browser.evaluate(() => window.__dopaProblems)).toEqual([]);
  }
  await noProblems(browser, net);
});

// T-649・T-642：試遊③（T-639 まで。声の札が3回だけだった版）の保存から、続けられる。save-trial3.json は、その版のエンジン（コミット b2794fb）で作った、1〜4年目の春と、周回で残るもの。
// 続きから入り、主ボタンだけで、その年の本番（8区間。新しい声の札）を走り終えて、次の春か契約の判定まで進める。次の年の春の保存も書かれる
test('save trial version', async ({ app, browser }) => {
  const net = await prepare(browser);
  const { format, profile, runs } = JSON.parse(readFileSync(new URL('./save-trial3.json', import.meta.url), 'utf8'));
  expect(runs.map((r) => r.year)).toEqual([1, 2, 3, 4]);
  let raced = 0;
  for (const run of runs) {
    await open({ app, browser });
    await browser.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify({ format, profile, run })]);
    await open({ app, browser });
    const title = await read(browser);
    expect.soft([title.broken, title.resume?.includes(run.school.name), title.kept.contracts]).toEqual([false, true, profile.contracts]);
    await press(browser, 'resume');
    expect((await read(browser)).at).toBe(`recruit ${run.year}年目`);
    const hands = [];
    let now = null;
    for (let i = 0; i < 40; i++) {
      await browser.locator('#app [data-primary]').tap();
      now = await browser.evaluate(() => { const v = globalThis.Dopa.ui.view(); const root = document.getElementById('app'); return { phase: v.phase, year: v.year, cards: root.querySelectorAll('.pick input[data-key^="call-"]').length, bad: /undefined|null|NaN/.exec(root.textContent)?.[0] ?? null }; });
      expect.soft([run.year, i, now.bad]).toEqual([run.year, i, null]);
      if (now.phase === 'race') hands.push(now.cards);
      if (now.phase === 'contract' || (now.phase === 'recruit' && now.year > run.year)) break;
    }
    if (hands.length) { raced += 1; expect.soft([run.year, hands]).toEqual([run.year, [3, 3, 3, 3, 3, 3, 3, 3, 0]]); } // 8区間の前に3枚ずつ
    expect.soft([run.year, now.phase]).toEqual([run.year, run.year === 4 ? 'contract' : 'recruit']);
    const kept = await read(browser);
    expect.soft([run.year, kept.kept.run, kept.kept.contracts]).toEqual([run.year, run.year !== 4, profile.contracts + (run.year === 4 ? 1 : 0)]);
  }
  expect(raced).toBeGreaterThan(2);
  await noProblems(browser, net);
});

// T-301 の3：契約が終わったら一度だけ足し、続きは消える。次の契約は、足したあとの名門度で始まる
test('save contract once', async ({ app, browser }) => {
  const net = await prepare(browser);
  await open({ app, browser });
  const road = await takeRoad(browser);
  await skipTo(browser, 'contract');
  const end = await read(browser);
  expect.soft(end.kept).toEqual({ run: false, contracts: 1, prestige: end.after });
  expect(end.after).toBeGreaterThan(0);

  // 結果カードの画面で開き直す
  await open({ app, browser });
  let r = await read(browser);
  expect.soft([r.resume, r.prestige, r.confirms, r.writes, r.raw === end.raw]).toEqual([null, `名門度 ${end.after}`, 0, 0, true]);

  // 次の契約。続きがないので、はじめるは1回
  await takeRoad(browser, road.seed);
  await press(browser, 'normal');
  await browser.locator('#app [data-primary]').tap();
  r = await read(browser);
  expect.soft([r.at, r.viewPrestige, r.writes]).toEqual(['recruit 1年目', end.after, 1]);
  expect.soft(r.kept).toEqual({ run: true, contracts: 1, prestige: end.after });

  // 「タイトルへ」で戻る。そのあと開き直しても、足したのは2契約分
  await skipTo(browser, 'contract');
  const two = await read(browser);
  expect.soft(two.kept).toEqual({ run: false, contracts: 2, prestige: two.after });
  expect.soft(two.after).toBeGreaterThan(end.after);
  await browser.locator('#app [data-primary]').tap();
  r = await read(browser);
  expect.soft([r.screen, r.resume, r.prestige, r.writes, r.raw === two.raw]).toEqual(['title', null, `名門度 ${two.after}`, two.writes, true]);
  await open({ app, browser });
  r = await read(browser);
  expect.soft([r.resume, r.prestige, r.raw === two.raw]).toEqual([null, `名門度 ${two.after}`, true]);
  await noProblems(browser, net);
});

// T-301 の4・11：確認用の URL では、先にある保存を読まず、遊んでも書かない。書けたものとして描く
test('save preview urls', async ({ app, browser }) => {
  const net = await prepare(browser);
  const kept = await makeSave({ app, browser });
  const untouched = async (label) => {
    const r = await read(browser);
    expect.soft([label, r.reads, r.writes, r.raw === kept.raw, r.session]).toEqual([label, 0, 0, true, 0]);
    return r;
  };
  for (const query of ['?seed=3', '?seed=', '?name=long', '?screen=title', '?screen=recruit', '?screen=title&preset=broken', '?screen=result&seed=2']) {
    await open({ app, browser }, query);
    const r = await untouched(query);
    if (r.screen === 'title') expect.soft([query, r.resume, r.prestige]).toEqual([query, null, null]);
    // 春を越え、契約の判定まで遊ぶ
    await skipTo(browser, 'recruit');
    const spring = await untouched(`${query} の春`);
    expect.soft([query, spring.saved, spring.unsaved]).toEqual([query, true, false]);
    await skipTo(browser, 'contract');
    await untouched(`${query} の判定`);
  }
  for (const query of ['?selftest', '?screen=title&preset=full&selftest', '?screen=recruit&preset=unsaved&selftest']) {
    await app.open(PAGE + query);
    expect.soft((await readSelftest(browser)).failed).toEqual([]);
    await untouched(query);
  }
  // 引数なしに戻ると、もとの続きから遊べる
  await open({ app, browser });
  expect.soft((await read(browser)).reads).toBeGreaterThan(0); // 対照：引数なしなら、読んだ回数が数えられている
  await press(browser, 'resume');
  const r = await read(browser);
  expect.soft([r.view === kept.view, r.writes]).toEqual([true, 0]);
  await noProblems(browser, net);
});

// T-301 の6・7：続きがあるときの2回押しと、続きが消える時
test('save confirm', async ({ app, browser }) => {
  const net = await prepare(browser);
  await open({ app, browser });
  await takeRoad(browser);
  await skipTo(browser, 'recruit', 2);
  await open({ app, browser });
  const first = await read(browser);
  expect.soft([first.starts, first.confirms, first.confirm]).toEqual([['接待ではじめる', '通常ではじめる'], 2, false]);
  const see = async (screen, starts, confirm) => {
    const r = await read(browser);
    expect.soft([r.screen, r.starts, r.confirm, r.writes, r.raw === first.raw]).toEqual([screen, starts, confirm, 0, true]);
  };
  await press(browser, 'normal');
  await see('title', ['接待ではじめる', 'もう一度押してはじめる'], true);
  await press(browser, 'easy'); // もう片方は、そちらの1回目
  await see('title', ['もう一度押してはじめる', '通常ではじめる'], true);
  await press(browser, 'easy');
  await see('school', [null, null], false);

  // 「もどる」なら、続きは残っている。1回目からやり直し
  await press(browser, 'back');
  await see('title', ['接待ではじめる', '通常ではじめる'], false);
  expect.soft((await read(browser)).resume).toBe(first.resume);
  await open({ app, browser });
  expect.soft((await read(browser)).resume).toBe(first.resume);

  // 「この大学ではじめる」で、前の続きは消えて、新しい続きになる
  await press(browser, 'easy');
  await press(browser, 'easy');
  await browser.locator('#app [data-primary]').tap();
  const next = await read(browser);
  expect.soft([next.at, next.mode, next.writes]).toEqual(['recruit 1年目', '接待', 1]);
  await open({ app, browser });
  expect.soft((await read(browser)).resume).toBe(`${next.school}1年目の春・接待`);
  await noProblems(browser, net);
});

// T-301 の9：壊れた保存。読めたものは残り、開いた直後のタイトルにだけ知らせが出る
const BREAKS = [
  { name: 'all', spoil: (raw) => raw.slice(0, -10), prestige: false, resume: false },
  { name: 'run', spoil: (raw) => { const d = JSON.parse(raw); d.run.members.pop(); return JSON.stringify(d); }, prestige: true, resume: false },
  { name: 'profile', spoil: (raw) => { const d = JSON.parse(raw); d.profile = 'x'; return JSON.stringify(d); }, prestige: false, resume: true },
];
test('save broken', async ({ app, browser }) => {
  const net = await prepare(browser);
  const kept = await makeSave({ app, browser });
  await open({ app, browser });
  const healthy = await read(browser);
  expect.soft([healthy.broken, healthy.prestige]).toEqual([false, `名門度 ${kept.kept.prestige}`]);

  for (const b of BREAKS) {
    const raw = b.spoil(kept.raw);
    await browser.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, raw]);
    await open({ app, browser });
    const want = [b.name, b.prestige ? healthy.prestige : null, b.resume ? healthy.resume : null];
    let r = await read(browser);
    expect.soft([b.name, r.prestige, r.resume, r.broken]).toEqual([...want, true]);
    expect.soft([b.name, r.writes, r.raw === raw]).toEqual([b.name, 0, true]); // 開いただけでは、直して書き戻さない

    // ほかの画面へ行って戻ると、知らせは消える。残ったものはそのまま
    if (b.resume) {
      await press(browser, 'resume');
      expect.soft((await read(browser)).at).toBe('recruit 2年目');
      await press(browser, 'title');
    } else {
      await press(browser, 'normal');
      await press(browser, 'back');
    }
    r = await read(browser);
    expect.soft([b.name, r.prestige, r.resume, r.broken]).toEqual([...want, false]);

    // 次に書いたとき、保存は直る
    if (!b.resume) {
      await skipTo(browser, 'recruit', 1);
      await open({ app, browser });
      r = await read(browser);
      expect.soft([b.name, r.prestige, r.broken, r.primary]).toEqual([b.name, want[1], false, '続きから']);
    }
  }
  await noProblems(browser, net);
});

// T-301 の10・11：保存が使えない端末。どの壊れ方でも1契約を最後まで遊べて、開いているあいだは続きと名門度が残る
const setItemFails = () => {
  const set = Storage.prototype.setItem;
  window.__full = true;
  Storage.prototype.setItem = function (...a) {
    if (window.__full) throw new DOMException('わざと', 'QuotaExceededError');
    return set.apply(this, a);
  };
};
const UNUSABLE = [
  // 触るだけで例外（Cookie を止めた端末など）
  { name: 'touch', saves: false, init: () => { Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('わざと', 'SecurityError'); } }); } },
  { name: 'read', saves: true, init: () => { Storage.prototype.getItem = () => { throw new DOMException('わざと', 'SecurityError'); }; } },
  { name: 'write', saves: false, init: setItemFails },
  // 本物の「いっぱい」：上限まで詰め物をする
  { name: 'full', saves: false, fill: true },
];
for (const u of UNUSABLE) {
  test(`save unusable ${u.name}`, async ({ app, browser }) => {
    const net = await prepare(browser);
    if (u.init) await browser.addInitScript(u.init);
    await open({ app, browser });
    if (u.fill) {
      await browser.evaluate(() => {
        let n = 0;
        for (let size = 1 << 22; size >= 64; size >>= 1) {
          for (;;) {
            try { localStorage.setItem(`詰め物${n}`, 'x'.repeat(size)); n += 1; } catch { break; }
          }
        }
      });
      await open({ app, browser });
    }
    // 壊し方が効いている（素通りで合格しない）
    expect(await browser.evaluate((key) => {
      const fails = (f) => { try { f(); return false; } catch { return true; } };
      return { read: fails(() => localStorage.getItem(key)), write: fails(() => localStorage.setItem(key, 'x'.repeat(1000))) };
    }, KEY)).toEqual({ touch: { read: true, write: true }, read: { read: true, write: false }, write: { read: false, write: true }, full: { read: false, write: true } }[u.name]);

    const notice = async () => { const r = await read(browser); return [r.unsaved, r.saved]; };
    const road = await takeRoad(browser);
    await press(browser, 'normal');
    await browser.locator('#app [data-primary]').tap();
    for (const year of [1, 2]) {
      await skipTo(browser, 'recruit', year);
      const spring = await read(browser);
      expect.soft([year, spring.unsaved, spring.saved]).toEqual([year, !u.saves, u.saves]);
      if (!u.saves) {
        // 知らせは、案の札のすぐ下（札は、送らずに見える所に置く。T-639 の17）。「1人ずつ選ぶ」より上
        expect.soft(await browser.evaluate((t) => {
          const p = [...document.querySelectorAll('#app .notice')].find((n) => n.textContent === t);
          return [p.previousElementSibling.matches('.picks'), p.nextElementSibling.getAttribute('data-key')];
        }, UNSAVED)).toEqual([true, 'mode']);
      }
      // 「タイトルへ」で戻っても、続きは手元に残っている
      await press(browser, 'title');
      expect.soft((await read(browser)).resume).toContain(`${year}年目の春`);
      await press(browser, 'resume');
      expect.soft((await read(browser)).view === spring.view).toBe(true);
    }
    await skipTo(browser, 'contract');
    const end = await read(browser);
    expect.soft(end.ending).toBe(road.ending);
    await browser.locator('#app [data-primary]').tap();
    expect.soft((await read(browser)).prestige).toBe(`名門度 ${end.after}`);

    // 次の契約も、足したあとの名門度で始まる
    await skipTo(browser, 'recruit', 1);
    expect.soft((await read(browser)).viewPrestige).toBe(end.after);
    expect.soft(await notice()).toEqual([!u.saves, u.saves]);
    if (u.name === 'write') {
      // 途中で書けるようになったら、次の春から知らせは消え、手元のものが残る
      await browser.evaluate(() => { window.__full = false; });
      await skipTo(browser, 'recruit', 2);
      expect.soft(await notice()).toEqual([false, true]);
      expect.soft((await read(browser)).kept).toEqual({ run: true, contracts: 1, prestige: end.after });
    }
    await noProblems(browser, net);
  });
}

// T-302 の1：「名鑑と記録」は、契約を1回終えるまで出ない。行き来で書かれず、続きも消えない
test('records button', async ({ app, browser }) => {
  const net = await prepare(browser);
  const buttons = () => browser.evaluate(() => [...document.querySelectorAll('#app button')].map((n) => n.getAttribute('data-key')));
  await open({ app, browser });
  expect.soft(await buttons()).toEqual(['easy', 'normal']);

  // 1回目の契約の途中では、続きがあっても、開き直しても、まだ出ない。解任で終える道を選ぶ（名門度0・名鑑なしでも、終えれば出る）
  const road = (await readRoads(browser)).find((r) => r.ending === 'dismissed' && r.alumni === 0 && r.phases.filter((p) => p === 'recruit').length >= 2);
  expect(road).toBeDefined();
  await useSeed(browser, road.seed);
  await skipTo(browser, 'recruit', 2);
  await press(browser, 'title');
  expect.soft(await buttons()).toEqual(['easy', 'normal', 'resume']);
  await open({ app, browser });
  expect.soft(await buttons()).toEqual(['easy', 'normal', 'resume']);
  await skipTo(browser, 'contract');
  const end = await read(browser);
  expect.soft([end.ending, end.kept.contracts]).toEqual(['dismissed', 1]);
  await browser.locator('#app [data-primary]').tap();
  expect.soft(await buttons()).toEqual(['records', 'easy', 'normal']);

  // 行って戻る。続きがないときと、次の契約の途中（2回押しの1回目のあとも）
  const visit = async (label, keys) => {
    const before = await read(browser);
    await press(browser, 'records');
    let r = await read(browser);
    expect.soft([label, r.screen, r.primary, r.writes, r.raw === before.raw]).toEqual([label, 'records', 'タイトルへ', before.writes, true]);
    await browser.locator('#app [data-primary]').tap();
    r = await read(browser);
    expect.soft([label, r.screen, r.resume, r.prestige, r.confirm, r.writes, r.raw === before.raw]).toEqual([label, 'title', before.resume, before.prestige, false, before.writes, true]);
    expect.soft([label, ...(await buttons())]).toEqual([label, ...keys]);
  };
  await visit('続きなし', ['records', 'easy', 'normal']);
  await takeRoad(browser);
  await skipTo(browser, 'recruit', 2);
  const spring = await read(browser);
  await press(browser, 'title');
  const keys = ['records', 'easy', 'normal', 'resume'];
  await visit('続きあり', keys);
  await press(browser, 'normal');
  await visit('2回押しの1回目のあと', keys);
  await open({ app, browser });
  expect.soft(await buttons()).toEqual(keys);
  await visit('開き直したあと', keys);
  await press(browser, 'resume');
  const r = await read(browser);
  expect.soft([r.at, r.view === spring.view, r.writes, r.raw === spring.raw, r.session]).toEqual(['recruit 2年目', true, 0, true, 0]);
  await noProblems(browser, net);
});

// T-302 の6：契約を終えて「タイトルへ」→「名鑑と記録」で、終えた契約の卒業生が入っている。開き直しても同じ
test('records alumni', async ({ app, browser }) => {
  const net = await prepare(browser);
  // 契約の判定の画面で、名鑑に入る卒業生（あるべき行。エンジンの view から）
  const graduates = () => browser.evaluate(() => {
    const v = globalThis.Dopa.ui.view();
    return v.contract.alumni.map((m) => [
      m.name, `${m.sections.map((s) => s.no).join('・')}区向き`, `総合 ${m.rank} ${m.total}`, v.school.color, v.school.name,
      ...m.prizes.map((p) => `${p.year}年目の${p.section}区${p.isRecord ? '区間新' : ''}`),
    ].join('｜'));
  });
  // 名鑑と記録の画面に、いま出ているもの（文字と襷の色）
  const shown = () => browser.evaluate(() => {
    const all = (n, css) => [...n.querySelectorAll(css)];
    const app = document.getElementById('app');
    return {
      totals: all(app, '.total-value').map((n) => n.textContent),
      rows: all(app, '.grads li').map((n) => [
        n.querySelector('.grad-name').textContent, ...all(n, '.grad-line > span:not(.grad-name)').map((x) => x.textContent),
        n.querySelector('.sash').getAttribute('data-sash'), n.querySelector('.alumnus-from [data-name]').textContent,
        ...all(n, '.alumnus-prize').map((x) => x.textContent),
      ].join('｜')),
      html: app.innerHTML,
    };
  });
  await open({ app, browser });
  const kept = []; // 契約ごとの卒業生。新しい契約が先
  const used = [];
  for (const count of [1, 2]) {
    const road = (await readRoads(browser)).find((r) => r.alumni > 0 && !used.includes(r.seed));
    expect(road).toBeDefined();
    used.push(road.seed);
    await useSeed(browser, road.seed);
    await skipTo(browser, 'contract');
    const end = await read(browser);
    const entered = await graduates();
    expect(entered.length).toBe(road.alumni);
    kept.unshift(entered);
    await browser.locator('#app [data-primary]').tap();
    await press(browser, 'records');
    const first = await shown();
    expect.soft([first.totals[0], first.totals[2]]).toEqual([`${end.after}（100まで）`, `${count}回`]);
    // 新しい契約が上。1つの契約の中の並びは問わない
    let at = 0;
    for (const list of kept) {
      expect.soft(first.rows.slice(at, at + list.length).sort()).toEqual([...list].sort());
      at += list.length;
    }
    expect.soft(first.rows.length).toBe(at);

    await open({ app, browser });
    await press(browser, 'records');
    const again = await shown();
    expect.soft(again.rows).toEqual(first.rows);
    expect.soft(again.html === first.html).toBe(true); // まとめと区間の記録も同じ
    const r = await read(browser);
    expect.soft([r.writes, r.raw === end.raw, r.session]).toEqual([0, true, 0]);
    await browser.locator('#app [data-primary]').tap();
  }
  await noProblems(browser, net);
});
