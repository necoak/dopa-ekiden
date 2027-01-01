'use strict';
// 段2の画面（T-625〜T-628）のうち、ブラウザなしで確かめられる所（持ち主：qa）。
// 正は docs/game-design.md 6・7・10節、docs/api.md 9・11.2節、docs/backlog.md の T-625〜T-628 の完了条件。
// - 漏れ：まだ見せない値（天候・アクシデント・区間の結果・称号）だけを替えた state で、画面の要素の全部（文字・属性・クラス・aria）が同じ
// - 朝の入れ替え：札の秒と転倒の％を、企画書6節の表から手で計算した値と比べる
// - 称号：view の区間賞から、企画書7節の表（titles.js）で組み立てた名前・順・本番力と比べる
// 本物のブラウザでの押し方と見え方は tests/e2e/ が見る。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { withSvg } = require('./fake-svg.js');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');
const { titlesOf } = require('./titles.js');

const UI_FILES = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'ui', 'order.json'), 'utf8'))
  .filter((name) => !name.startsWith('selftest') && name !== 'boot.js');

const GUARD = 400; // ミリ秒。D-024
const WEATHERS = ['sunny', 'cold', 'hot', 'rain', 'snow'];
const span = (sec) => {
  const s = Math.abs(sec);
  const m = Math.floor(s / 60);
  if (!m) return `${s}秒`;
  return s % 60 ? `${m}分${s % 60}秒` : `${m}分`;
};
const diff = (sec) => `${sec < 0 ? '−' : sec > 0 ? '+' : '±'}${span(sec)}`;
const plain = (v) => structuredClone(v);

// ---- 企画書6節の表（朝の入れ替えの秒と見込みを、手で計算するために写す） ----
const BASE = [3750, 4080, 3690, 4350, 3600, 3780, 4380, 4140];
const COEF = [1.0, 2.5, 1.5, 4.0, 2.5, 1.5, 2.5, 2.0];
const USES = [
  { nerve: 0.6, speed: 0.4 }, { speed: 0.5, stamina: 0.5 }, { speed: 0.6, rough: 0.4 }, { mountain: 1 },
  { mountain: 0.5, rough: 0.5 }, { speed: 0.6, rough: 0.4 }, { stamina: 1 }, { nerve: 0.5, stamina: 0.5 },
];
function mixOf(weather, no) {
  if (weather === 'hot') return [2, 7, 8].includes(no) ? ['stamina', 0.3] : null;
  if (weather === 'rain') return ['rough', no === 4 || no === 5 ? 0.15 : 0.1];
  if (weather === 'snow') return ['rough', no === 4 || no === 5 ? 0.35 : 0.2];
  return null;
}
function secUnder(abilities, no, weather) {
  let fit = Object.entries(USES[no - 1]).reduce((s, [k, w]) => s + abilities[k] * w, 0);
  const mix = mixOf(weather, no);
  if (mix) fit = fit * (1 - mix[1]) + abilities[mix[0]] * mix[1];
  return Math.round(BASE[no - 1] - COEF[no - 1] * (fit - 50)) - BASE[no - 1];
}
const slipUnder = (abilities, no, weather) =>
  (weather === 'snow' && (no === 4 || no === 5) ? Math.round(Math.min(0.6, Math.max(0.02, 0.3 - (abilities.rough - 50) * 0.01)) * 100) : null);

// ---- 偽の画面と時計 ----

function element(tag) {
  const node = {
    tag,
    attrs: {},
    on: {},
    childNodes: [],
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    removeAttribute(k) { delete this.attrs[k]; },
    appendChild(c) { this.childNodes.push(c); return c; },
    addEventListener(type, fn) { this.on[type] = fn; },
    contains: () => false,
  };
  Object.defineProperty(node, 'textContent', {
    set(v) { node.childNodes = v === '' ? [] : [{ text: String(v) }]; },
    get() { return node.childNodes.map((c) => ('text' in c ? c.text : c.textContent)).join(''); },
  });
  return node;
}

function load(tune) {
  const D = loadEngineFast();
  if (tune) tune(D);
  const env = { now: 1000, timers: [], seq: 0, calm: false, listeners: {}, root: element('div') };
  const doc = {
    activeElement: null,
    hidden: false,
    createElement: element,
    createTextNode: (s) => ({ text: String(s) }),
    getElementById: () => env.root,
    addEventListener(type, fn) { (env.listeners[type] = env.listeners[type] || []).push(fn); },
  };
  withSvg(doc);
  const box = { Dopa: D, scrollTo() {}, matchMedia: () => ({ matches: env.calm }) };
  const setTimeoutFake = (fn, ms) => {
    env.seq += 1;
    env.timers.push({ id: env.seq, at: env.now + ms, fn });
    return env.seq;
  };
  const clearTimeoutFake = (id) => { env.timers = env.timers.filter((t) => t.id !== id); };
  const performance = { now: () => env.now };
  for (const name of UI_FILES) {
    const code = fs.readFileSync(path.join(ROOT, 'src', 'ui', name), 'utf8');
    vm.compileFunction(code, ['globalThis', 'document', 'setTimeout', 'clearTimeout', 'performance'], { filename: `src/ui/${name}` })(box, doc, setTimeoutFake, clearTimeoutFake, performance);
  }
  D.ui.params = { screen: null, preset: null, seed: null, name: null, selftest: false, guarded: false };
  D.ui.app.profile = D.save.emptyProfile();
  return { D, ui: D.ui, env };
}

function advance(env, ms) {
  const until = env.now + ms;
  for (;;) {
    env.timers.sort((a, b) => a.at - b.at || a.id - b.id);
    const next = env.timers[0];
    if (!next || next.at > until) break;
    env.timers.shift();
    env.now = next.at;
    next.fn();
  }
  env.now = until;
}

function click(env, node, isTrusted) {
  let stopped = false;
  let prevented = false; // 連打よけ（parts-choose.js の guard）は、ラジオの click を止めて、選びを変えない
  const event = { isTrusted, target: node, preventDefault() { prevented = true; }, stopPropagation() { stopped = true; } };
  for (const fn of env.listeners.click || []) fn(event);
  if (stopped || !node || 'disabled' in node.attrs) return;
  if (node.on.click) node.on.click(event);
  if (!prevented && node.tag === 'input' && node.on.change) node.on.change(event);
}

function find(node, match, out = []) {
  if (node && !('text' in node)) {
    if (match(node)) out.push(node);
    node.childNodes.forEach((c) => find(c, match, out));
  }
  return out;
}
const byClass = (node, c) => find(node, (n) => (n.className || '').split(' ').includes(c));
const byKey = (node, key) => find(node, (n) => n.attrs['data-key'] === key)[0];
const primary = (node) => find(node, (n) => 'data-primary' in n.attrs);
const dump = (node) => ('text' in node ? node.text : `<${node.tag} ${node.className || ''} ${JSON.stringify(node.attrs)}>${node.childNodes.map(dump).join('')}</>`);
const texts = (node, c) => byClass(node, c).map((n) => n.textContent);
// 名鑑の卒業生の1件（名前の行を持つ li）
const alumniCards = (node) => find(node, (n) => n.tag === 'li' && byClass(n, 'alumnus-line').length === 1);

// state の画面を、演出なしで出す
function show({ ui, env }, state, keys = []) {
  env.timers = [];
  ui.app.state = state;
  env.now += 5000;
  ui.showState();
  if (keys.length) advance(env, GUARD);
  for (const key of keys) click(env, byKey(env.root, key), true);
  return dump(env.root);
}

// state の画面で主ボタンを人が押して、段ごとの画面を全部取る。最後の1枚は演出のあと（beat は null）
function frames(one, state, keys = []) {
  const { ui, env } = one;
  show(one, state, keys);
  advance(env, GUARD);
  click(env, primary(env.root)[0], true);
  const out = [];
  while (ui.app.cue) {
    out.push({ beat: ui.app.cue.name, step: ui.app.cue.step, dump: dump(env.root), tree: env.root.childNodes[0] });
    assert.equal(env.timers.length, 1);
    advance(env, env.timers[0].at - env.now);
  }
  out.push({ beat: null, step: 0, dump: dump(env.root), tree: env.root.childNodes[0] });
  return out;
}

// 契約を自動で進め、state を1つずつ fn に渡す。fn が 'stop' を返したら、その契約はそこまで
const AI = { recruit: 'total', place: 'random', menu: 'advised', lineup: 'fit', call: 'none' };
function walk(D, seeds, fn, ai = AI) {
  for (const seed of seeds) {
    let state = D.engine.create({ seed, mode: seed % 3 ? 'normal' : 'easy', school: D.engine.suggestSchool(seed) });
    for (let guard = 0; D.engine.actions(state).length; guard += 1) {
      assert.ok(guard < 1000);
      if (fn(state, seed) === 'stop') break;
      state = D.engine.apply(state, D.sim.choose(state, ai)).state;
    }
  }
}
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, k) => a + k);

// 本番の state を、走った区間の数ごとに集める（各 perKind 個まで）。区間エントリーの state も
function collect(D, seeds, perKind, accept = () => true) {
  const out = { entry: [], race: range(0, 7).map(() => []) };
  walk(D, seeds, (state) => {
    if (state.phase === 'entry' && out.entry.length < perKind && accept(state)) out.entry.push(state);
    if (state.phase === 'race' && state.day.calls.length < 8) {
      const list = out.race[state.day.calls.length];
      if (list.length < perKind && accept(state)) list.push(state);
    }
  });
  return out;
}

const D0 = (one) => one.D.engine;
const answeredAs = (one, s) => { one.ui.app.answered = `${s.year}${s.day.calls.length < 4 ? 'out' : 'back'}`; };
const skyed = (state, out, back) => {
  const s = plain(state);
  s.sky.out.weather = out;
  s.sky.back.weather = back;
  return s;
};
const dayed = (state, out, back) => {
  const s = plain(state);
  s.day.weather = { out, back };
  return s;
};

test('T-626 の2：まだ来ていない天候は、区間エントリーでも本番でも、どの段でも、文字・属性・クラスのどれにも出ない', () => {
  const one = load();
  const got = collect(one.D, range(1, 40), 6);
  assert.ok(got.entry.length === 6 && got.race.every((list) => list.length === 6));
  let compared = 0;
  const seenAsk = { entry: 0, back: 0, plain: 0 };
  // 区間エントリー：2日ぶんの天候を25通りに替えても同じ（行を選んでいるあいだも）
  for (const state of got.entry) {
    for (const keys of [[], ['slot-3'], ['slot-4'], ['table']]) { // 板（区間の走者を選ぶ・全員の能力）も
      const seen = new Set();
      for (const out of WEATHERS) for (const back of WEATHERS) seen.add(show(one, skyed(state, out, back), keys));
      assert.equal(seen.size, 1, `区間エントリー ${keys}`);
      compared += 1;
    }
    // 押したあと：1日目の天候は発表の段で出る。2日目は替えても、どの段も同じ
    for (const out of WEATHERS) {
      const all = WEATHERS.map((back) => frames(one, skyed(state, out, back)));
      // T-649：天候の発表のあと、1区の札が配られる（ドパ級なら、一拍が入る）。朝の2択がある朝は、答えるまで配らない（D-070）
      const s0 = skyed(state, out, 'sunny');
      const advice = one.D.engine.view(one.D.engine.apply(s0, { type: 'enter', lineup: one.D.engine.view(s0).entry.best }).state).race.advice;
      const beats = all[0].map((f) => f.beat).filter((b) => b !== 'charge');
      assert.deepEqual(beats, advice ? ['sky', null] : ['sky', 'deal', 'deal', 'deal', 'deal', 'deal', null]);
      assert.equal(byClass(all[0][all[0].length - 1].tree, 'morning').length, advice ? 1 : 0, `enter ${out}`);
      if (advice) seenAsk.entry += 1; else seenAsk.plain += 1;
      for (let i = 0; i < all[0].length; i += 1) assert.equal(new Set(all.map((f) => f[i].dump)).size, 1, `enter ${out} ${i}`);
    }
    // 1日目の天候を替えると、発表の段では違う（見分けられていることの確かめ）
    assert.equal(new Set(WEATHERS.map((out) => frames(one, skyed(state, out, 'sunny'))[0].dump)).size, 5);
  }
  // 1〜4区の前とそのあと：2日目の天候を替える
  for (let n = 0; n <= 3; n += 1) {
    for (const state of got.race[n]) {
      const out = state.day.weather.out;
      assert.equal(new Set(WEATHERS.map((back) => show(one, dayed(state, out, back)))).size, 1, `${n + 1}区の前`);
      answeredAs(one, state);
      const all = WEATHERS.map((back) => frames(one, dayed(state, out, back)));
      const beats = all[0].map((f) => f.beat);
      // 4区のあとだけ、2日目の天候の発表がある。発表の段より前は、どの天候でも同じ
      const cut = n === 3 ? beats.indexOf('sky') : beats.length;
      assert.ok(cut > 0, `${n + 1}区：${beats}`);
      for (let i = 0; i < cut; i += 1) {
        assert.equal(new Set(all.map((f) => f[i].dump)).size, 1, `${n + 1}区・${beats[i]}${all[0][i].step}`);
        compared += 1;
      }
      if (n === 3) {
        assert.equal(new Set(all.map((f) => f[cut].dump)).size, 5, '発表の段は、天候ごとに違う');
        all.forEach((f, w) => {
          const s0 = dayed(state, out, WEATHERS[w]);
          const call = D0(one).view(s0).race.choices.find((c) => c.best).call;
          const advice = D0(one).view(D0(one).apply(s0, { type: 'run', call }).state).race.advice;
          assert.deepEqual([...new Set(f.slice(cut).map((x) => x.beat))].filter((b) => b !== 'charge'), advice ? ['sky', null] : ['sky', 'deal', null], `5区の前（${WEATHERS[w]}）`);
          assert.equal(byClass(f[f.length - 1].tree, 'morning').length, advice ? 1 : 0, `5区の前（${WEATHERS[w]}）`);
          if (advice) seenAsk.back += 1; else seenAsk.plain += 1;
        });
      }
    }
  }
  assert.ok(compared > 100 && seenAsk.entry > 0 && seenAsk.back > 0 && seenAsk.plain > 0, JSON.stringify({ compared, seenAsk }));
});

// その区間のアクシデントの数だけを替える。kind：[自校に起きるか, ほかの校に起きるか]
function slipped(D, state, no, mine, others, luck = 0.2) {
  const s = plain(state);
  const id = s.day.lineup[no - 1];
  s.day.slips[id] = mine ? [0, luck] : [1 - 1e-9, luck];
  s.day.rivals.forEach((r, k) => {
    for (const a of r.accidents.filter((x) => x.section === no)) r.times[no - 1] -= a.sec;
    r.accidents = r.accidents.filter((x) => x.section !== no);
    if (others && k < 3) {
      const sec = 150 + k * 60;
      r.accidents.push({ section: no, sec });
      r.times[no - 1] += sec;
    }
  });
  return s;
}

test('T-626 の5：雪の4区・5区で、起きるかどうかと長さは、走る前にも、リールの段のあいだにも分からない', () => {
  const one = load();
  const got = collect(one.D, range(1, 60), 12);
  let looked = 0;
  for (const n of [3, 4]) {
    for (const base of got.race[n]) {
      const state = dayed(base, 'snow', 'snow');
      answeredAs(one, state); // 朝の2択には「そのまま」と答えたことにする
      const variants = [];
      for (const mine of [false, true]) for (const others of [false, true]) for (const luck of [0, 0.999]) variants.push(slipped(one.D, state, n + 1, mine, others, luck));
      assert.equal(new Set(variants.map((v) => show(one, v))).size, 1, `${n + 1}区の前`);
      for (const call of [[], ['call-calm']]) {
        const all = variants.map((v) => frames(one, v, call));
        for (let step = 0; step < 3; step += 1) {
          assert.ok(all.every((f) => f[step].beat === 'reel' && f[step].step === step));
          assert.equal(new Set(all.map((f) => f[step].dump)).size, 1, `${n + 1}区・reel${step}`);
          looked += 1;
        }
        // 起きた組と起きない組は、そのあとで違いが出る（見分けられていることの確かめ）
        assert.ok(new Set(all.map((f) => f[3].dump)).size > 1);
        assert.deepEqual(all.map((f) => f[3].beat), ['gap', 'gap', 'slip', 'slip', 'slip', 'slip', 'slip', 'slip']); // 先の2組だけ、だれにも起きない
      }
      // まだ走らない区間の数（ほかの部員、次の区間）は、どの段の画面にも出ない
      const other = plain(state);
      const done = new Set(state.day.lineup.slice(0, n + 1)); // 走り終えた区間と、これから走る区間の部員は替えない
      for (const id of Object.keys(other.day.slips)) if (!done.has(id)) other.day.slips[id] = [0, 0.9];
      const a = frames(one, state);
      const b = frames(one, other);
      assert.deepEqual(a.map((f) => f.dump), b.map((f) => f.dump), `${n + 1}区：ほかの部員の数`);
    }
  }
  assert.ok(looked > 100);
});

test('T-626 の5・T-628：リールが止まるまで、その区間のタイム・区間順位・区間賞・区間新・称号は分からない。部員の行の称号は、走る前のまま', () => {
  const one = load();
  const { D } = one;
  const seen = { states: 0, prize: 0, gained: 0 };
  walk(D, range(1, 150), (state) => {
    if (state.phase !== 'race' || state.day.calls.length >= 8 || seen.states >= 240) return;
    const n = state.day.calls.length;
    const no = n + 1;
    // ライバルのこの区間の秒を大きくずらすと、区間1位（区間新）と16位を作れる。自校の記録も、区間新になる側とならない側に
    const make = (shift, record) => {
      const s = plain(state);
      s.day.rivals.forEach((r) => { r.times[n] += shift; });
      s.day.records[n] = record;
      return s;
    };
    const variants = [make(100000, 100000), make(100000, 1), make(-3000, 100000)];
    const after = variants.map((v) => D.engine.apply(v, { type: 'run', call: null }).state);
    const views = after.map((s) => D.engine.view(s));
    assert.equal(views[0].race.runs[n].isRecord, true);
    assert.equal(views[2].race.runs[n].isPrize, false);
    const snow = !!D.engine.view(state).race.nextSlip;
    answeredAs(one, state); // 朝の2択には「そのまま」と答えたことにする
    const all = variants.map((v) => frames(one, v));
    const upto = snow ? 3 : 2; // 転倒が起きうる区間は、止まった区切りでもタイムを出さない
    for (let step = 0; step < upto; step += 1) assert.equal(new Set(all.map((f) => f[step].dump)).size, 1, `${no}区・reel${step}`);
    if (snow) assert.ok(!all[0][2].tree.textContent.includes(one.ui.time(views[0].race.runs[n].time)), `${no}区：止まる前にタイムが出ている`);
    const before = D.engine.view(state);
    const runner = before.members.find((m) => m.id === state.day.lineup[n]);
    const want = []; // D-070(3)：次の走者には顔を出し、称号は省く
    for (const list of all) {
      for (const f of list) {
        if (!['reel', 'slip', 'gap', 'rank'].includes(f.beat)) continue;
        const relay = byClass(f.tree, 'relay')[0];
        assert.deepEqual(texts(relay, 'honor'), want, `${no}区・${f.beat}${f.step}`);
      }
    }
    const newTitle = views[0].members.find((m) => m.id === runner.id).titles[0];
    if (newTitle && newTitle.label !== runner.titles.map((t) => t.label)[0]) seen.gained += 1;
    seen.states += 1;
    seen.prize += views[0].race.runs[n].isPrize ? 1 : 0;
  });
  assert.ok(seen.states >= 240 && seen.gained > 50, JSON.stringify(seen));
});

// ---- 朝の入れ替え ----

const member = (state, id) => state.members.find((m) => m.id === id);
test('T-627 の1・6・T-642 の4（朝の2択。D-062）：聞くのは、すすめ（view.race.advice）がある朝（1区・5区の前）だけ。演出のあいだは出ない', () => {
  const one = load();
  const { D } = one;
  const seen = { shown: 0, hidden: 0 };
  walk(D, range(1, 40), (state) => {
    if (state.phase !== 'race') return;
    const race = D.engine.view(state).race;
    const n = state.day.calls.length;
    one.ui.app.answered = null;
    show(one, state);
    assert.equal(byClass(one.env.root, 'morning').length, race.advice && n < 8 ? 1 : 0, `${n + 1}区の前`);
    if (race.advice) { seen.shown += 1; assert.ok(n === 0 || n === 4); } else seen.hidden += 1;
    // 走っている段には出ない（2択は、演出が終わった画面にだけ）
    if (n < 8 && !race.advice) for (const f of frames(one, state)) if (f.beat) assert.equal(byClass(f.tree, 'morning').length, 0, `${n + 1}区・${f.beat}`);
  });
  assert.ok(seen.shown > 20 && seen.hidden > 100, JSON.stringify(seen));
});

test('T-627：入れ替えたあとで閉じても、続きから（その年の春）で終わりまで遊べる', () => {
  const one = load();
  const { D, ui } = one;
  for (const seed of range(1, 8)) {
    ui.app.profile = D.save.emptyProfile();
    ui.begin({ seed, mode: 'normal', school: D.engine.suggestSchool(seed) });
    let swapped = false;
    for (let i = 0; i < 1000 && !swapped; i += 1) {
      const state = ui.app.state;
      if (!D.engine.actions(state).length) break;
      const offer = state.phase === 'race' && D.engine.view(state).race.swap;
      if (offer) {
        ui.step({ type: 'swap', section: offer.sections[0], memberId: offer.bench[0] });
        swapped = true;
      } else ui.step(D.sim.choose(state, AI));
    }
    assert.ok(swapped);
    ui.resume();
    assert.equal(ui.app.state.phase, 'recruit');
    for (let i = 0; i < 1000 && D.engine.actions(ui.app.state).length; i += 1) ui.step(D.sim.choose(ui.app.state, AI));
    assert.equal(ui.app.state.phase, 'contract');
  }
});

// ---- 称号 ----

test('T-628 の2・3・4・7：結果の札・区間の行・翌年の一覧・名鑑の称号と本番力は、区間賞から企画書7節の表で組み立てた値と合う', () => {
  const one = load();
  const { D, env, ui } = one;
  const seen = { results: 0, noPrize: 0, gain: 0, again: 0, senior: 0, last: 0, rows: 0, desk: 0, alumni: 0, many: 0 };
  for (let seed = 1; seed <= 120; seed += 1) {
    const prizes = new Map(); // id → [{ year, section, isRecord, weather }]
    let want = null; // 前の結果で増えるはずの部員
    ui.app.profile = D.save.emptyProfile();
    let state = D.engine.create({ seed, mode: seed % 3 ? 'normal' : 'easy', school: D.engine.suggestSchool(seed) });
    for (let guard = 0; D.engine.actions(state).length; guard += 1) {
      assert.ok(guard < 1000);
      const view = D.engine.view(state);
      if (view.phase === 'result') {
        const list = [];
        for (const run of view.race.runs.filter((r) => r.isPrize)) {
          const had = prizes.get(run.memberId) || [];
          const oldKeys = titlesOf(had).map((t) => t.key);
          const now = had.concat({ year: view.year, section: run.section, isRecord: run.isRecord, weather: run.weather });
          prizes.set(run.memberId, now);
          const grade = view.members.find((m) => m.id === run.memberId).grade;
          const gain = had.length === 0 && grade < 4 && view.year < 10; // 企画書8節：10年目は、だれも増えない
          if (had.length) seen.again += 1;
          if (!had.length && grade === 4) seen.senior += 1;
          if (!had.length && view.year === 10 && grade < 4) seen.last += 1;
          if (gain) seen.gain += 1;
          list.push({ id: run.memberId, name: run.name, section: run.section, titles: titlesOf(now).filter((t) => !oldKeys.includes(t.key)).map((t) => t.label), gain });
        }
        show(one, state, ['table']); // 「くわしく見る」の板
        const card = byClass(env.root, 'honors-card')[0];
        if (!list.length) {
          assert.equal(card, undefined);
          assert.ok(!env.root.textContent.includes('今年の称号'));
          seen.noPrize += 1;
        } else {
          const rows = find(card, (x) => x.tag === 'li').map((li) => ({
            medal: texts(li, 'medal'), name: texts(li, 'honors-name'), titles: texts(li, 'honor'), gain: texts(li, 'honors-gain'),
          }));
          assert.deepEqual(rows, list.map((h) => ({ medal: [`${h.section}区 区間賞`], name: [h.name], titles: h.titles, gain: h.gain ? ['来年から本番力 +3'] : [] })), `seed ${seed} ${view.year}年目`);
          assert.equal(env.root.textContent.split('来年から').length - 1, list.filter((h) => h.gain).length);
        }
        // 区間ごとの記録の行：名前の横に1つだけ
        const log = byClass(env.root, 'log-row');
        view.race.runs.forEach((run, i) => {
          assert.deepEqual(texts(log[i], 'honor'), titlesOf(prizes.get(run.memberId) || []).slice(0, 1).map((t) => t.label));
        });
        want = { view, gains: new Set(list.filter((h) => h.gain).map((h) => h.id)) };
        seen.results += 1;
      }
      if (view.phase === 'recruit' && want) {
        show(one, state, ['table']); // 「全員の表で見る」の板の、部員の一覧
        for (const old of want.view.members.filter((m) => m.grade < 4)) {
          const titles = titlesOf(prizes.get(old.id) || []).map((t) => t.label);
          // T-639：部員の行は共通の行（開くしくみはない）。称号は先頭の1つと「+残りの数」
          const list = find(env.root, (x) => x.attrs['data-roster'] === 'members')[0];
          const row = find(list, (x) => x.attrs['data-person'] === old.id)[0];
          const field = (name) => find(row, (x) => x.attrs['data-field'] === name)[0];
          assert.deepEqual(texts(field('honor'), 'honor'), titles.slice(0, 1), `seed ${seed} 称号は先頭の1つ`);
          assert.equal(field('honor').textContent, titles.length ? `${titles[0]}${titles.length > 1 ? `+${titles.length - 1}` : ''}` : '—', `seed ${seed} 残りの数`);
          if (titles.length || want.gains.has(old.id)) {
            const nerveBefore = old.abilities.find((a) => a.key === 'nerve').value;
            const nerveNow = view.members.find((m) => m.id === old.id).abilities.find((a) => a.key === 'nerve').value;
            assert.equal(nerveNow, Math.min(100, nerveBefore + (want.gains.has(old.id) ? 3 : 0)), `seed ${seed} 本番力`);
            assert.equal(Number(field('nerve').textContent.split(' ')[1]), nerveNow, `seed ${seed} 一覧の本番力`);
            seen.rows += titles.length ? 1 : 0;
          }
        }
        want = null;
      }
      if (view.phase === 'entry') {
        // 全員の能力の板の行は、称号の先頭の1つと「+残りの数」。顔から開く詳細の板には、称号の全部
        const lineup = D.engine.actions(state)[0].lineup;
        const i = lineup.findIndex((id) => (prizes.get(id) || []).length);
        if (i >= 0 && i < 8) {
          const titles = titlesOf(prizes.get(lineup[i])).map((t) => t.label);
          show(one, state, ['table']);
          const row = find(env.root, (x) => (x.className || '').split(' ').includes('person') && x.attrs['data-person'] === String(lineup[i]))[0];
          const honor = find(row, (x) => x.attrs['data-field'] === 'honor')[0];
          assert.equal(honor.textContent, `${titles[0]}${titles.length > 1 ? `+${titles.length - 1}` : ''}`, `seed ${seed} 区間エントリーの称号`);
          show(one, state);
          ui.app.local.profile = lineup[i];
          ui.redraw();
          const sheet = byClass(env.root, 'sheet-back')[0];
          assert.ok(sheet, `seed ${seed}：詳細の板が出ない`);
          assert.deepEqual(texts(sheet, 'honor'), titles, `seed ${seed} 詳細の称号`);
          seen.desk += 1;
        }
      }
      if (view.phase === 'race' && state.day.calls.length < 8) {
        show(one, state);
        const id = state.day.lineup[state.day.calls.length];
        // D-070(3)：次の走者には顔を出し、称号は省く（朝の2択の札にも出ない）
        const box = byClass(env.root, 'calling')[0];
        assert.ok(box, `次の走者の場所がない ${id}`);
        assert.deepEqual(texts(box, 'honor'), [], `次の走者 ${id}`);
      }
      const done = D.engine.apply(state, D.sim.choose(state, AI));
      state = done.state;
    }
    // 契約の結果の卒業生と、名鑑と記録
    const alumni = D.engine.view(state).contract.alumni;
    if (alumni.length) {
      show(one, state);
      const cards = alumniCards(env.root);
      assert.equal(cards.length, alumni.length);
      cards.forEach((card, i) => {
        const titles = titlesOf(prizes.get(alumni[i].id)).map((t) => t.label);
        assert.deepEqual(texts(card, 'honor'), titles, `seed ${seed} 契約の卒業生`);
        seen.alumni += 1;
        if (titles.length >= 3) seen.many += 1;
      });
      ui.app.profile = D.save.settle(D.save.emptyProfile(), state);
      env.timers = [];
      ui.show('records');
      const kept = alumniCards(env.root);
      const listed = ui.profileView().alumni;
      assert.equal(kept.length, listed.length);
      kept.forEach((card, i) => {
        const src = alumni.find((a) => a.name === listed[i].name);
        assert.deepEqual(texts(card, 'honor'), titlesOf(prizes.get(src.id)).map((t) => t.label), `seed ${seed} 名鑑`);
      });
    }
  }
  for (const [key, count] of Object.entries(seen)) assert.ok(count > 0, `${key} を1度も通っていない：${JSON.stringify(seen)}`);
});

// ---- 名前の直書きと、日付 ----

test('T-625 の4・T-628 の3：天候・予報・アクシデント・称号の名前は config のもの（差し替えると、画面の言葉も替わる）。日付は出ない', () => {
  const swapped = [];
  const mark = (obj, key, value) => { swapped.push(obj[key]); obj[key] = value; };
  const one = load((D) => {
    const cfg = D.config;
    cfg.race.weathers.forEach((w, i) => { mark(w, 'label', `W${i}`); mark(w, 'note', `N${i}`); });
    cfg.race.forecasts.forEach((f, i) => mark(f, 'label', `F${i}`));
    cfg.race.likes.kinds.forEach((k, i) => { mark(k, 'label', `L${i}`); mark(k, 'mark', `M${i}`); });
    cfg.race.accident.kinds.forEach((k, i) => mark(k, 'label', `A${i}`));
    cfg.title.kinds.forEach((kind, i) => {
      if (kind.labels) kind.labels = kind.labels.map((label, j) => { swapped.push(label); return `T${j}`; });
      else if (kind.suffix) mark(kind, 'suffix', 'S');
      else mark(kind, 'label', `K${i}`);
    });
  });
  const { D, env, ui } = one;
  // 1文字の「雨」は部員の姓にもあるので、2文字以上の言葉で見る
  const words = swapped.filter((w) => w.length >= 2);
  assert.ok(words.length >= 20);
  let screens = 0;
  let marked = 0;
  const check = () => {
    const out = dump(env.root);
    for (const w of words) assert.ok(!out.includes(w), `${w} が画面に直書き`);
    assert.doesNotMatch(out, /\d+月\d+日/);
    assert.ok(!/[>」]雪[<なの]|>雨<|>晴れ<|>寒い<|>暑い</.test(out), out.match(/.{40}(>雪[<なの]|>雨<|>晴れ<|>寒い<|>暑い<).{40}/)?.[0]);
    screens += 1;
    if (/[WFATK]\d|区S/.test(out)) marked += 1;
  };
  walk(D, range(1, 30), (state) => {
    show(one, state);
    check();
    // 下から出す板（全員の表・くわしい結果・順位表）の言葉も
    const open = { recruit: 'table', train: 'table', entry: 'table', result: 'table', race: 'log-open' }[state.phase];
    if (open) { show(one, state, [open]); check(); show(one, state); }
    if (state.phase === 'entry') { show(one, state, ['slot-3']); check(); for (const f of frames(one, state)) { assert.ok(f); } show(one, state); }
    if (state.phase === 'race' && state.day.calls.length < 8) {
      for (const f of frames(one, state)) { ui.app.cue = null; env.root.childNodes = [f.tree]; check(); }
      if (D.engine.view(state).race.advice) { ui.app.answered = null; show(one, state); check(); } // 朝の2択の画面
    }
  });
  assert.ok(screens > 500 && marked > 200);
});
