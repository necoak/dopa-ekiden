'use strict';
// 保存と続きから（T-301）のうち、ブラウザなしで確かめられる所（持ち主：qa）。
// 正は docs/game-design.md 7節、docs/api.md 8節（表と「UI の手順」）、docs/backlog.md の T-301 の完了条件。
// 画面のファイルを全部（自己テストを除く）読み込み、作り物の document と localStorage の上で、本物の boot から起動して、ボタンを押して進める。
// 「閉じて開き直す」は、同じ localStorage を持つ新しいページを作る。
// 書く時（はじめる・翌年の春・契約の判定）、壊れた保存の行ごとの扱い、前の保存が残ったまま書けない端末を見る。
// 期待する値は、壊し方と企画書の表からこちらで決める（unpack の結果を写さない）。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { withSvg } = require('./fake-svg.js');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');
const { titlesOf } = require('./titles.js');

const KEY = 'dopaekiden.v1';
const BROKEN = '前の記録の一部が読めませんでした。読めた分だけ残しています';
const UNSAVED = 'この端末では保存できません。遊べますが、閉じると消えます';
const SAVED = 'この年の春まで、保存してある';
// 企画書7節（D-061）：評判は毎年の成績で動く。2年続けて落ちて評判が40以上なら、20使って続投
const REPUTATION = { failed: -8, ran: 1, seeded: 4, top3: 7, won: 12 };
const ENDINGS = ['dismissed', 'legend', 'retired'];
function reputationAfter(start, contract) {
  let value = start;
  let streak = 0;
  contract.years.forEach((y, i) => {
    const key = !y.ran ? 'failed' : y.rank === 1 ? 'won' : y.rank <= 3 ? 'top3' : y.rank <= 8 ? 'seeded' : 'ran';
    streak = y.ran ? 0 : streak + 1;
    const spared = streak >= 2 && value >= 40 && i < 9; // 10年目は、契約更新がない
    value = Math.max(0, Math.min(100, value + REPUTATION[key])) - (spared ? 20 : 0);
  });
  return value;
}
// 企画書3節の型の表の「向く区間」（key は docs/api.md 7節・9.5節）。名鑑の卒業生は、型の代わりに向く区間だけ（T-613 の5）
// 企画書3節の型の表の「向く区間」
const SUITS = { sprint: '2・3・6区', distance: '2・7区', marathon: '7区', mountain: '4区', rough: '1・5・8区' };

const UI_DIR = path.join(ROOT, 'src', 'ui');
const UI = JSON.parse(fs.readFileSync(path.join(UI_DIR, 'order.json'), 'utf8'))
  .filter((name) => !/^selftest/.test(name))
  .map((name) => vm.compileFunction(fs.readFileSync(path.join(UI_DIR, name), 'utf8'), ['globalThis', 'document', 'Math'], { filename: `src/ui/${name}` }));

function fakeDocument() {
  const make = (tag) => {
    const node = {
      tag,
      attrs: {},
      on: {},
      childNodes: [],
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
      appendChild(c) { this.childNodes.push(c); return c; },
      addEventListener(type, fn) { this.on[type] = fn; },
      contains: () => false,
    };
    Object.defineProperty(node, 'textContent', {
      set(v) { node.childNodes = v === '' ? [] : [{ text: String(v) }]; },
      get() { return node.childNodes.map((c) => ('text' in c ? c.text : c.textContent)).join(''); },
    });
    return node;
  };
  const app = make('div');
  return {
    app,
    activeElement: null,
    readyState: 'complete',
    documentElement: Object.assign(make('html'), { scrollHeight: 0 }),
    createElement: make,
    createTextNode: (s) => ({ text: String(s) }),
    getElementById: (id) => (id === 'app' ? app : null),
  };
}

// localStorage の代わり。fail で壊れ方を選ぶ。writes は setItem が呼ばれた回数（書けなかったものも数える）
function fakeStorage(initial) {
  const s = {
    data: new Map(initial === undefined || initial === null ? [] : [[KEY, initial]]),
    writes: 0,
    reads: 0,
    keys: new Set(),
    fail: null,
    api: {
      getItem(k) {
        s.reads += 1;
        if (s.fail === 'read') throw new Error('読めない');
        return s.data.has(k) ? s.data.get(k) : null;
      },
      setItem(k, v) {
        s.writes += 1;
        s.keys.add(k);
        if (s.fail === 'write') { const e = new Error('いっぱい'); e.name = 'QuotaExceededError'; throw e; }
        s.data.set(k, String(v));
      },
      removeItem() { assert.fail('保存を消した'); },
      clear() { assert.fail('保存を全部消した'); },
    },
    get raw() { return s.data.has(KEY) ? s.data.get(KEY) : null; },
  };
  return s;
}

function find(node, match, out = []) {
  if (!('text' in node)) {
    if (match(node)) out.push(node);
    node.childNodes.forEach((c) => find(c, match, out));
  }
  return out;
}

// ページを1枚開く（本物の boot を通る）。seed：「はじめる」で画面が作るシード
function openPage(storage, { search = '' } = {}) {
  const D = loadEngineFast();
  const doc = withSvg(fakeDocument());
  const box = { Dopa: D, scrollTo() {}, location: { search, hostname: '' }, document: doc };
  if (storage.fail === 'touch') Object.defineProperty(box, 'localStorage', { get() { throw new Error('触れない'); } });
  else box.localStorage = storage.api;
  let next = 1;
  const math = Object.create(Math);
  math.random = () => (next + 0.5) / 4294967296;
  for (const file of UI) file(box, doc, math);

  const page = {
    D,
    ui: D.ui,
    text: () => doc.app.textContent,
    screen: () => doc.app.attrs['data-screen'],
    all: (match) => find(doc.app, match),
    useSeed(seed) { next = seed; },
    button(key) { return page.all((n) => n.attrs['data-key'] === key)[0]; },
    click(node) { assert.ok(node, `押すものがない（${page.screen()}）`); node.on.click(); },
    press(key) { page.click(page.button(key)); },
    primary() { return page.all((n) => 'data-primary' in n.attrs)[0]; },
    view: () => (D.ui.app.state ? D.engine.view(D.ui.app.state) : null),
    at: () => (D.ui.app.state ? D.engine.view(D.ui.app.state).phase : page.screen()),
    weak: false, // true なら、札の総合の低い順に選ぶ（予選落ち・解任の道も通すため）
    advance() {
      // D-076：おすすめがはじめから選ばれているので、ふつうは主ボタンだけ（3人なら3回）。
      // weak のときは「全員の表で見る」の板で、総合の低い子を選ぶ（総合は、顔を押した詳細の板に出る）
      if (page.screen() === 'recruit' && page.weak) {
        const view = page.view();
        const taken = (D.ui.app.local.picks || []).slice();
        const low = view.recruit.candidates.filter((c) => !taken.includes(c.index)).sort((a, b) => a.total - b.total)[0];
        page.press('table');
        page.press(`row-${low.index}`);
        page.press('sheet-close');
        assert.ok(page.text().includes(`${low.name.split(' ')[0]}を取る`), '表で選んだ子が、主ボタンにない');
      }
      page.click(page.primary());
    },
    // その局面（と年）まで、主ボタンで進む。onPress(前, 後) は1回押すごと
    until(at, year, onPress) {
      for (let i = 0; i < 300; i += 1) {
        if (page.at() === at && (!year || page.view().year === year)) return;
        const before = page.at();
        page.advance();
        if (onPress) onPress(before, page.at());
      }
      assert.fail(`${at} に着かない（いまは ${page.at()}）`);
    },
    startNew(seed, key = 'normal') {
      page.useSeed(seed);
      const two = Boolean(D.ui.app.run);
      page.press(key);
      if (two) {
        assert.equal(page.screen(), 'title', '続きがあるのに、1回ではじまった');
        page.press(key);
      }
      assert.equal(page.screen(), 'school');
    },
    prestige: () => { const n = page.all((x) => x.className === 'prestige')[0]; return n ? find(n, (x) => x.tag === 'strong')[0].textContent : null; },
    resume: () => { const n = page.all((x) => x.attrs.id === 'note-resume')[0]; return n ? n.textContent : null; },
    broken: () => page.text().includes(BROKEN),
    unsaved: () => page.text().includes(UNSAVED),
  };
  assert.equal(doc.documentElement.attrs['data-ready'], '1');
  return page;
}

const PHASES_THAT_SAVE = ['recruit', 'contract'];

test('T-301 の2・3：書くのは、はじめる・翌年の春・契約の判定だけ。開き直しても同じ春から同じ画面になり、足すのは1回', () => {
  let storage = fakeStorage();
  let page = openPage(storage);
  assert.equal(storage.writes, 0);
  const keys = new Set();
  let prestige = 0;
  let contracts = 0;
  const seen = new Set();
  let reopened = 0;
  // 予選に落ちた回数と、解任になった契約の数（総合の低い順に選んだ契約 weak と、上から選んだ契約 top で分ける）
  const failed = { weak: 0, top: 0 };
  const dismissed = { weak: 0, top: 0 };
  for (let seed = 1; seed <= 80; seed += 1) {
    if (seed % 4 === 0) {
      // 保存のない端末からやり直す（評判が上がり続けると、予選に落ちる道を通らない）
      storage = fakeStorage();
      page = openPage(storage);
      prestige = 0;
      contracts = 0;
    }
    page.weak = seed % 4 < 2;
    const startWrites = storage.writes;
    page.startNew(seed, seed % 3 ? 'normal' : 'easy');
    let spring = null; // { view, raw }
    let presses = 0;
    const reopenAt = 3 + (seed % 37);
    let writes = storage.writes;
    assert.equal(writes, startWrites);
    for (let i = 0; page.at() !== 'contract'; i += 1) {
      assert.ok(i < 300, '終わらない');
      const before = page.at();
      page.advance();
      presses += 1;
      const after = page.at();
      if (before === 'qualifier' && after === 'review') failed[page.weak ? 'weak' : 'top'] += 1; // 落ちた予選会のあとは、契約更新
      const should = after !== before && PHASES_THAT_SAVE.includes(after) ? 1 : 0;
      assert.equal(storage.writes - writes, should, `seed ${seed}：${before} → ${after} で ${storage.writes - writes} 回書いた`);
      writes = storage.writes;
      if (after === 'recruit') {
        assert.equal(page.view().prestige, reputationAfter(prestige, { years: page.view().history }), `seed ${seed}：評判`);
        assert.ok(page.text().includes(SAVED) && !page.unsaved(), `seed ${seed}：保存の一言`);
        spring = { view: JSON.stringify(page.view()), raw: storage.raw, year: page.view().year };
      } else if (after !== 'contract' && presses === reopenAt) {
        // 年の途中で閉じて開き直す
        page = openPage(storage);
        reopened += 1;
        assert.equal(storage.writes, writes, '開いただけで書いた');
        assert.equal(storage.raw, spring.raw);
        assert.ok(page.resume().includes(`${spring.year}年目の春`), page.resume());
        assert.equal(page.broken(), false);
        assert.equal(page.primary().textContent, '続きから');
        page.press('resume');
        assert.equal(JSON.stringify(page.view()), spring.view, `seed ${seed}：続きから`);
        assert.equal(storage.writes, writes, '続きからで書いた');
      }
    }
    const view = page.view();
    seen.add(view.contract.ending);
    assert.equal(view.contract.prestige.before, prestige, `seed ${seed}：始まりの評判`);
    if (view.contract.ending === 'dismissed') dismissed[page.weak ? 'weak' : 'top'] += 1;
    prestige = reputationAfter(prestige, view.contract);
    assert.equal(view.contract.prestige.after, prestige, `seed ${seed}：終わりの評判`);
    contracts += 1;
    assert.equal(page.D.save.profileView(page.ui.app.profile).prestige, prestige, `seed ${seed}：手元の評判`);
    if (seed % 2) {
      page = openPage(storage); // 結果カードの画面で閉じて開き直す
    } else {
      page.click(page.primary());
    }
    assert.equal(page.screen(), 'title');
    assert.equal(storage.writes, writes, '判定のあとで書いた');
    assert.equal(page.resume(), null, '続きが残っている');
    assert.equal(page.primary().textContent, '通常ではじめる');
    assert.equal(page.prestige(), `評判 ${prestige}`);
    const kept = page.D.save.unpack(storage.raw);
    assert.deepEqual([kept.broken, kept.run, page.D.save.profileView(kept.profile).contracts, page.D.save.profileView(kept.profile).prestige], [false, null, contracts, prestige]);
    storage.keys.forEach((k) => keys.add(k));
  }
  assert.ok(reopened > 20, `開き直しが ${reopened} 回`);
  // 総合の低い順に選ぶ道で、予選落ちと解任を本当に通っている（低い順は晩成が多く、上から選ぶより弱いとは限らないので、回数は比べない）
  assert.ok(failed.weak > 0 && dismissed.weak > 0, JSON.stringify({ failed, dismissed }));
  assert.deepEqual([...seen].sort(), ENDINGS);
  assert.deepEqual([...keys], [KEY]);
});

// 契約を何回か終えて名鑑が2人以上、次の契約が2年目の春、という保存。区間の記録は2区間ぶん手で足す
let cached = null;
function goodSave() {
  if (cached) return JSON.parse(cached);
  const storage = fakeStorage();
  const page = openPage(storage);
  for (let seed = 1; page.D.save.profileView(page.ui.app.profile).alumni.length < 3 || page.D.save.profileView(page.ui.app.profile).prestige < 20; seed += 1) {
    page.startNew(seed);
    page.until('contract');
    page.click(page.primary());
  }
  page.startNew(1000);
  page.until('recruit', 2);
  const data = JSON.parse(storage.raw);
  data.profile.records[1] = { time: 3000, holder: { name: '甲野 一', school: '丙丁大学' } };
  data.profile.records[4] = { time: 3100, holder: { name: '乙山 二', school: '丙丁大学' } };
  cached = JSON.stringify(data);
  return JSON.parse(cached);
}

const spoil = (change) => () => {
  const d = goodSave();
  const r = change(d);
  return r === undefined ? JSON.stringify(d) : r;
};

// どの行も：raw（保存の中身）、notice（知らせ）、resume（続きが残る）、profile（'kept' / 'empty' / 直し方の関数）
const whole = [
  ['保存なし', () => null, false, false, 'empty'],
  ['空文字', () => '', false, false, 'empty'],
  ['途中で切れた JSON', () => JSON.stringify(goodSave()).slice(0, -5), true, false, 'empty'],
  ['JSON でない', () => 'こわれた', true, false, 'empty'],
  ['null', () => 'null', true, false, 'empty'],
  ['配列', () => '[]', true, false, 'empty'],
  ['数', () => '5', true, false, 'empty'],
  ['形の版が違う', spoil((d) => { d.format = 99; }), true, false, 'empty'],
  ['形の版がない', spoil((d) => { delete d.format; }), true, false, 'empty'],
  ['版1（改造の前の試遊版。能力が上り・下り）', spoil((d) => {
    d.format = 1;
    d.run.v = 1;
    const rename = { mountain: 'climb', rough: 'descent' };
    return JSON.stringify(d).replace(/"(mountain|rough)"/g, (_, k) => `"${rename[k]}"`);
  }), true, false, 'empty'],
  ['直さない：そのまま', spoil(() => {}), false, true, 'kept'],
  ['直さない：続きが null', spoil((d) => { d.run = null; }), false, false, 'kept'],
];
const runOnly = [
  ['部員が1人足りない', (r) => { r.members.pop(); }],
  ['部員が1人多い', (r) => { r.members.push({ ...r.members[0], id: 'm999' }); }],
  ['候補が足りない', (r) => { r.candidates.pop(); }],
  ['state の版が違う', (r) => { r.v += 1; }],
  ['能力が文字列', (r) => { r.members[0].abilities.speed = '50'; }],
  ['能力が範囲の外', (r) => { r.members[0].abilities.speed = 1000; }],
  ['部員の id が重なる', (r) => { r.members[1].id = r.members[0].id; }],
  ['局面が年の区切りでない', (r) => { r.phase = 'train'; }],
  ['年が合わない', (r) => { r.year = 4; }],
  ['大学名が空', (r) => { r.school.name = ''; }],
  ['色が知らない値', (r) => { r.school.color = 'zzz'; }],
  ['モードが知らない値', (r) => { r.mode = 'hard'; }],
  ['run が文字列', null],
].map(([name, change]) => [`続きだけ壊れた：${name}`, spoil((d) => { if (change) change(d.run); else d.run = 'x'; }), true, false, 'kept']);

const profileOnly = ['x', null, [], 7].map((v) => [`profile だけ壊れた：${JSON.stringify(v)}`, spoil((d) => { d.profile = v; }), true, true, 'empty']);

const maxContract = (alumni) => Math.max(0, ...alumni.map((a) => Number(/^c(\d+)-/.exec(a.id)[1])));
// profile の一部：壊し方と、直ったあとの view に期待する変化（元の view を書き換える）
const partial = [
  ['名門度が数の文字列', (p) => { p.prestige = '50'; }, (v) => { v.prestige = 50; }],
  ['名門度が数でない', (p) => { p.prestige = 'abc'; }, (v) => { v.prestige = 0; }],
  ['名門度が null', (p) => { p.prestige = null; }, (v) => { v.prestige = 0; }],
  ['名門度が上に外れた', (p) => { p.prestige = 500; }, (v) => { v.prestige = 100; }],
  ['名門度が下に外れた', (p) => { p.prestige = -3; }, (v) => { v.prestige = 0; }],
  ['名門度がない', (p) => { delete p.prestige; }, (v) => { v.prestige = 0; }],
  ['回数が数の文字列', (p) => { p.contracts = String(p.contracts); }, () => {}],
  ['回数が数でない（名鑑の番号まで引き上げる）', (p) => { p.contracts = {}; }, (v, p) => { v.contracts = maxContract(p.alumni); }],
  ['回数が名鑑より小さい', (p) => { p.contracts = 0; }, (v, p) => { v.contracts = maxContract(p.alumni); }],
  ['優勝が数でない', (p) => { p.wins = 'x'; }, (v) => { v.wins = 0; }],
  ['最高順位が0', (p) => { p.bestRank = 0; }, (v) => { v.bestRank = null; }],
  ['最高順位が大きすぎる', (p) => { p.bestRank = 999; }, (v) => { v.bestRank = null; }],
  ['最高順位が数の文字列', (p) => { p.bestRank = '3'; }, (v) => { v.bestRank = 3; }],
  ['lastSeed が負', (p) => { p.lastSeed = -1; }, () => {}],
  ['lastSeed が文字', (p) => { p.lastSeed = 'x'; }, () => {}],
  ['区間の記録が1つだけ壊れた', (p) => { p.records[1] = { time: 'x' }; }, (v) => { v.sections[1] = 'first'; }],
  ['区間の記録が配列でない', (p) => { p.records = 'x'; }, (v) => { v.sections = v.sections.map(() => 'first'); }],
  ['区間の記録が短い', (p) => { p.records.length = 3; }, (v) => { v.sections = v.sections.map((s, i) => (i < 3 ? s : 'first')); }],
  ['名鑑の1件が壊れた', (p) => { p.alumni[1].total = 'x'; }, (v) => { v.alumni.splice(v.alumni.length - 2, 1); }],
  ['名鑑の1件が null', (p) => { p.alumni[0] = null; }, (v) => { v.alumni.pop(); }],
  ['名鑑の id の形が違う', (p) => { p.alumni[0].id = 'm001'; }, (v) => { v.alumni.pop(); }],
  ['名鑑の id が重なる（先のものを残す）', (p) => { p.alumni.push({ ...p.alumni[0], name: '後の 一件' }); }, () => {}],
  ['名鑑が配列でない', (p) => { p.alumni = {}; }, (v) => { v.alumni = []; }],
].map(([name, change, expect]) => [`profile の一部：${name}`, spoil((d) => { change(d.profile); }), true, true, expect]);

test('T-301 の9（api.md 8節の表の行ごと）：起動して遊べて、知らせの出方と残るものが合う。次に書くと直る', () => {
  const good = goodSave();
  const ref = openPage(fakeStorage(JSON.stringify(good)));
  const goodView = ref.D.save.profileView(ref.ui.app.profile);
  assert.ok(goodView.contracts >= 1 && goodView.prestige > 0 && goodView.alumni.length >= 3);
  const emptyView = ref.D.save.profileView(ref.D.save.emptyProfile());
  const goodResume = ref.resume();
  assert.ok(goodResume.includes('2年目の春'));

  for (const [name, make, notice, resume, profile] of [...whole, ...runOnly, ...profileOnly, ...partial]) {
    const raw = make();
    const storage = fakeStorage(raw);
    const page = openPage(storage);
    let want = profile === 'empty' ? structuredClone(emptyView) : structuredClone(goodView);
    if (typeof profile === 'function') {
      // 期待の関数には、壊す前の profile を渡す
      profile(want, goodSave().profile);
      want.sections = want.sections.map((s, i) => (s === 'first' ? emptyView.sections[i] : s));
    }
    const got = page.D.save.profileView(page.ui.app.profile);
    assert.deepEqual(got, want, `${name}：残ったもの`);
    assert.equal(page.screen(), 'title', name);
    assert.equal(page.broken(), notice, `${name}：知らせ`);
    assert.equal(page.resume(), resume ? goodResume : null, `${name}：続き`);
    const shown = want.contracts ? `評判 ${want.prestige}` : null;
    assert.equal(page.prestige(), shown, `${name}：評判の表示`);
    assert.equal(storage.writes, 0, `${name}：開いただけで書いた`);
    assert.equal(storage.raw, raw, name);

    // ほかの画面へ行って戻ると、知らせは出ない
    if (resume) {
      page.press('resume');
      page.press('title');
    } else {
      page.press('normal');
      page.press('back');
    }
    assert.equal(page.broken(), false, `${name}：戻っても知らせ`);
    assert.equal(page.prestige(), shown, name);

    // 最後まで遊べて、書いたあとは壊れていない
    if (resume) page.press('resume');
    else page.startNew(2000);
    page.until('contract');
    const view = page.view();
    const after = page.D.save.unpack(storage.raw);
    assert.equal(after.broken, false, `${name}：書いたあとも壊れている`);
    assert.equal(after.run, null, name);
    const kept = page.D.save.profileView(after.profile);
    assert.equal(kept.contracts, want.contracts + 1, `${name}：回数`);
    // 続きから遊んだ契約は、その契約の始まりの評判から数える。はじめた契約は、残った評判から。終わりの値を次の監督がそのまま引き継ぐ（企画書7節）
    const start = resume ? good.run.prestigeStart : want.prestige;
    assert.equal(view.contract.prestige.before, start, `${name}：始まりの評判`);
    assert.equal(kept.prestige, reputationAfter(start, view.contract), `${name}：評判`);
    const reopened = openPage(storage);
    assert.equal(reopened.broken(), false, `${name}：開き直して知らせ`);
  }
});

test('T-301 の10・11：書けない・読めない端末でも、例外なく遊べる。前の保存は壊れず、知らせは次の勧誘に出る', () => {
  const prior = JSON.stringify(goodSave());

  // 前の保存が残ったまま、いっぱいになった
  for (const how of ['resume', 'new']) {
    const storage = fakeStorage(prior);
    storage.fail = 'write';
    const page = openPage(storage);
    const prestige = page.prestige();
    assert.equal(page.broken(), false);
    assert.ok(page.resume());
    if (how === 'resume') {
      page.press('resume');
      assert.equal(page.unsaved(), false, 'まだ書こうとしていないのに、知らせが出る');
      page.until('recruit', 3);
    } else {
      page.startNew(3000);
      page.until('recruit', 1);
    }
    assert.ok(page.unsaved(), '書けなかった知らせがない');
    assert.ok(!page.text().includes(SAVED), '書けていないのに「保存しました」');
    assert.equal(storage.raw, prior);
    page.press('title');
    assert.equal(page.prestige(), prestige);
    page.press('resume');
    assert.ok(page.unsaved());
    page.until('contract');
    const view = page.view();
    page.click(page.primary());
    assert.equal(page.resume(), null);
    assert.equal(page.prestige(), `評判 ${view.contract.prestige.after}`);
    assert.equal(storage.raw, prior, '前の保存が変わった');
    // 閉じて開き直すと、前の保存のまま
    const again = openPage(storage);
    assert.deepEqual([again.broken(), again.prestige(), again.resume() !== null], [false, prestige, true]);
  }

  for (const fail of ['touch', 'read', 'write']) {
    const storage = fakeStorage();
    storage.fail = fail;
    const page = openPage(storage);
    assert.equal(page.broken(), false, fail);
    page.startNew(5);
    page.until('recruit', 1);
    assert.equal(page.unsaved(), fail !== 'read', `${fail}：知らせ`);
    page.until('contract');
    const after = page.view().contract.prestige.after;
    page.click(page.primary());
    page.startNew(6);
    page.until('recruit', 1);
    assert.equal(page.view().prestige, after, `${fail}：次の契約の評判`);
  }
});

test('T-301 の4：確認用の URL では、保存を読まず、遊んでも書かない', () => {
  const prior = JSON.stringify(goodSave());
  for (const search of ['?seed=3', '?seed=', '?name=long', '?screen=title', '?screen=recruit', '?screen=title&preset=full', '?screen=recruit&preset=unsaved', '?selftest']) {
    const storage = fakeStorage(prior);
    const page = openPage(storage, { search });
    if (page.screen() === 'title' && !page.ui.app.run) page.startNew(7);
    else if (page.screen() === 'title') page.press('resume');
    page.until('contract');
    assert.deepEqual([storage.reads, storage.writes, storage.raw === prior], [0, 0, true], search);
  }
});

// ---- 名鑑と記録（T-302。企画書7節、docs/backlog.md の T-302 の1〜5、docs/api.md 4節・8節） ----
// 画面の文字を2つと比べる：Dopa.save.profileView の返すもの（画面は数え直さない）と、
// 契約ごとの終わりの view から、ここで企画書の表のとおりに足した帳面（名鑑は40人まで・区間は速いほう・評判は毎年の成績で動く）

const NO_ALUMNI = 'なし区間賞を取った部員が、卒業すると入る';
const MAX_ALUMNI = 40; // 企画書7節
const clock = (sec) => `${sec >= 3600 ? `${Math.floor(sec / 3600)}時間` : ''}${Math.floor((sec % 3600) / 60)}分${sec % 60}秒`;
const squash = (text) => text.replace(/\s+/g, '');
const byClass = (node, name) => find(node, (n) => String(n.className || '').split(' ').includes(name));
// T-628 の4：卒業生には称号の全部（企画書7節の順。区間賞から組み立てる）
const gradLine = (m, school, mode) => squash(
  `${m.name}${m.sections.map((s) => s.no).join('・')}区向き総合${m.rank}${m.total}${titlesOf(m.prizes).map((t) => t.label).join('')}${school.name}${mode === 'easy' ? '接待' : ''}区間賞`
  + m.prizes.map((p) => `${p.year}年目の${p.section}区${p.isRecord ? '区間新' : ''}`).join(''),
) + `/${school.color}`;

function readRecords(page) {
  const root = page.all((n) => String(n.className || '').split(' ').includes('screen'))[0];
  assert.ok(root && String(root.className).split(' ').includes('records'), '名鑑と記録の画面でない');
  const one = (name) => byClass(root, name);
  const items = (name) => one(name).flatMap((list) => list.childNodes);
  return {
    totals: one('total').map((n) => squash(n.textContent)),
    // T-403 の5（M4-7）：まとめのすぐ下の、名鑑へ送るボタン。1人もいなければ出さない
    jump: find(root, (n) => n.attrs['data-key'] === 'alumni').map((n) => squash(n.textContent)),
    cards: page.all((n) => n.tag === 'h2').map((n) => squash(n.textContent)),
    max: one('alumni-max').map((n) => squash(n.textContent)),
    sections: items('section-records').map((n) => squash(n.textContent)),
    alumni: items('grads').map((n) => `${squash(n.textContent)}/${find(n, (x) => x.attrs.class === 'sash' || x.className === 'sash')[0].attrs['data-sash']}`),
    none: one('no-alumni').map((n) => squash(n.textContent)),
  };
}

// まとめ・区間・名鑑の値 → 画面に出るはずの文字
function written(v) {
  return {
    totals: [`評判${v.prestige}（100まで）`, `総合の最高順位${v.bestRank === null ? '—' : `${v.bestRank}位`}`, `務めた契約${v.contracts}回`, `優勝${v.wins}回`],
    cards: ['区間の記録', `卒業生の名鑑（${v.alumni.length}人）`],
    jump: v.alumni.length ? [`卒業生の名鑑（${v.alumni.length}人）を見る`] : [],
    max: [`${MAX_ALUMNI}人まで。超えると古い順に消える`],
    sections: v.sections.map((s) => squash(`${s.name}${clock(s.time)}${s.holder ? `${s.holder.name}${s.holder.school}` : '前からの大会記録'}`)),
    alumni: v.alumni.map((m) => gradLine(m, m.school, m.mode)),
    none: v.alumni.length ? [] : [NO_ALUMNI],
  };
}

function ledger(D) {
  const first = D.race.firstRecords();
  return {
    prestige: 0,
    contracts: 0,
    wins: 0,
    bestRank: null,
    sections: D.config.race.sections.map((s, i) => ({ name: s.name, time: first[i], holder: null })),
    grads: [], // 契約ごとの卒業生の行。新しい契約が先
  };
}

function enter(book, page) {
  const view = page.view();
  const c = view.contract;
  book.contracts += 1;
  book.wins += c.wins;
  book.prestige = reputationAfter(book.prestige, c);
  if (c.bestRank !== null && (book.bestRank === null || c.bestRank < book.bestRank)) book.bestRank = c.bestRank;
  page.ui.app.state.records.forEach((r, i) => {
    if (r && r.time < book.sections[i].time) book.sections[i] = { name: book.sections[i].name, time: r.time, holder: r.holder };
  });
  // 向く区間は、state が持つ型から企画書3節の表で出したものと合う（画面の文字は view の sections から組み立てる）
  for (const m of c.alumni) {
    const kept = page.ui.app.state.alumni.find((a) => a.id === m.id);
    assert.equal(`${m.sections.map((s) => s.no).join('・')}区`, SUITS[kept.type.key], `${m.id} の向く区間`);
  }
  book.grads.unshift(c.alumni.map((m) => gradLine(m, view.school, view.mode.key)));
}

// records の画面へ行って、profileView と帳面の両方と比べ、タイトルへ戻る。戻り値は profileView
function checkRecords(page, storage, book, label) {
  const [writes, raw, run] = [storage.writes, storage.raw, page.resume()];
  page.press('records');
  assert.equal(page.screen(), 'records', label);
  assert.equal(page.primary().textContent, 'タイトルへ', label);
  const shown = readRecords(page);
  const kept = page.D.save.profileView(page.ui.app.profile);
  assert.deepEqual(shown, written(kept), `${label}：profileView と違う`);

  const total = book.grads.reduce((n, g) => n + g.length, 0);
  const own = written({ ...book, alumni: [] });
  assert.deepEqual([shown.totals, shown.sections], [own.totals, own.sections], `${label}：まとめか区間の記録`);
  assert.equal(shown.alumni.length, Math.min(total, MAX_ALUMNI), `${label}：名鑑の人数`);
  assert.deepEqual(shown.cards, ['区間の記録', `卒業生の名鑑（${Math.min(total, MAX_ALUMNI)}人）`], label);
  // 新しい契約が上。あふれた古い契約は、残りの枠に入るぶんだけ
  let at = 0;
  for (const block of book.grads) {
    const part = shown.alumni.slice(at, at + block.length);
    if (part.length === block.length) assert.deepEqual([...part].sort(), [...block].sort(), `${label}：${at + 1}人目から`);
    else part.forEach((row) => assert.ok(block.includes(row), `${label}：古い契約の残りに ${row}`));
    at += block.length;
  }
  page.click(page.primary());
  assert.deepEqual([page.screen(), storage.writes, storage.raw === raw, page.resume()], ['title', writes, true, run], `${label}：行き来で変わった`);
  return kept;
}

test('T-302 の1〜5：名鑑と記録の文字は profileView のとおりで、契約を重ねた帳面とも合う（0回から40回まで）', () => {
  const storage = fakeStorage();
  let page = openPage(storage);
  assert.equal(page.button('records'), undefined, '契約を終える前にボタンがある');
  const book = ledger(page.D);
  const seen = new Set();
  for (let seed = 1; seed <= 40; seed += 1) {
    page.weak = seed % 7 === 0;
    page.startNew(seed, seed % 3 ? 'normal' : 'easy');
    assert.equal(page.button('records'), undefined);
    page.until('contract');
    enter(book, page);
    page.click(page.primary());
    assert.ok(page.button('records'), `seed ${seed}：ボタンがない`);
    const kept = checkRecords(page, storage, book, `${seed}回`);
    if (!kept.alumni.length) seen.add('名鑑なし');
    if (book.grads.reduce((n, g) => n + g.length, 0) > MAX_ALUMNI) seen.add('あふれた');
    if (kept.alumni.some((m) => m.mode === 'easy')) seen.add('接待');
    if (kept.alumni.some((m) => m.prizes.some((p) => p.isRecord))) seen.add('区間新');
    if (kept.alumni.some((m) => m.prizes.length > 1)) seen.add('区間賞が2つ以上');
    if (kept.sections.some((s) => s.holder) && kept.sections.some((s) => !s.holder)) seen.add('破った区間と前からの区間');
    if (kept.wins > 0) seen.add('優勝');
    if (seed === 3) {
      // 次の契約の途中（続きあり）でも行き来できて、開き直しても同じ
      page.startNew(500);
      page.until('recruit', 2);
      page.press('title');
      checkRecords(page, storage, book, '続きあり');
      page.press('records');
      const before = readRecords(page);
      page = openPage(storage);
      page.press('records');
      assert.deepEqual(readRecords(page), before, '開き直して変わった');
      page.click(page.primary());
    }
  }
  for (const want of ['あふれた', '接待', '区間新', '区間賞が2つ以上', '破った区間と前からの区間', '優勝']) assert.ok(seen.has(want), `一度も通らない：${want}`);
});

test('T-302 の2〜4：走らずに解任されただけなら、最高順位は「—」、区間はどれも前からの大会記録、名鑑は「なし」', () => {
  const storage = fakeStorage();
  const page = openPage(storage);
  page.startNew(59); // 弱い3人を選び続けると、1度も走らずに解任されるシード（強さの値を替えたら探し直す。下の2行が落ちて知らせる）
  page.weak = true;
  const book = ledger(page.D);
  page.until('contract');
  assert.equal(page.view().contract.ending, 'dismissed');
  assert.equal(page.view().contract.bestRank, null, '正月を走ってしまった');
  enter(book, page);
  page.click(page.primary());
  checkRecords(page, storage, book, '解任1回');
  page.press('records');
  const shown = readRecords(page);
  assert.equal(shown.totals[1], '総合の最高順位—');
  assert.ok(shown.sections.length === 8 && shown.sections.every((s) => s.endsWith('前からの大会記録')));
  assert.deepEqual([shown.alumni, shown.none, shown.cards[1], shown.jump], [[], [NO_ALUMNI], '卒業生の名鑑（0人）', []]);
});
