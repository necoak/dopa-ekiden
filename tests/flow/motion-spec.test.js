'use strict';
// 本番の演出（T-401）のうち、ブラウザなしで確かめられる所（持ち主：qa）。
// 正は docs/game-design.md 10節、docs/api.md 9節「演出」、D-024、docs/backlog.md の M4（E1〜E7、長さの上限、T-401 の1〜7）。
// 段ごとの画面の文字は、イベントや view を写さず、大会の中の値（state.day の秒）から自分で数え直して、全部の文字を比べる。
// 時間は偽の時計で進める（実際のブラウザでの押し方と見え方は tests/e2e/motion.e2e.mjs が見る）。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');
const { titlesOf } = require('./titles.js');

const UI_FILES = ['dom.js', 'longname.js', 'parts.js', 'parts-play.js', 'flow.js', 'motion.js', 'samples.js', 'screen-race.js'];

// 企画書5・6節、api.md 9節、backlog の M4 から写した値
const TRAITS = ['集団走。出遅れなければよい', 'エース区間', '海風のつなぎ', '峠の上り。いちばん差がつく', '朝の峠の下り。凍りやすい', '海風の平地', 'いちばん長い区間', 'アンカー。シード権争い'];
const TIERS = { brake: ['ブレーキ', 90], hold: ['粘り', 20], good: ['好走', 0], fast: ['快走', -30], blaze: ['激走', -60] };
const CALLS = [
  { key: 'push', label: '行け！', note: '本番力A以上に。低いと大失速しやすい' },
  { key: 'calm', label: '落ち着け', note: '大失速しない。本番力D以下に' },
];
const HANDOFF = 480;
const SKIP = 'タップで飛ばす';
const GUARD = 400; // ミリ秒。D-024
const LIMIT = 1800; // 本番の段の合計の上限
const LIMIT_NO_RANK = 1400;
const EXTRA = 700; // 企画書10節：アクシデントで +0.7秒、天候の発表で +0.7秒（いちばん長い雪の4区で 3.2秒）
const MS = { reel: 600, slip: 700, gap: 400, rank: 400, sash: 400, sky: 700 };
// 企画書6節の天候の表と、アクシデント（雪の4区・5区。30% −（悪路 − 50）× 1.0%、2〜60%、落ち着けで半分。270秒以上は立ち往生）
const SKY = {
  sunny: ['晴れ', '力どおりの日'], cold: ['寒い', '1区と5区で大失速しやすい'], hot: ['暑い', 'スタミナが効く。2・7・8区で大失速しやすい'],
  rain: ['雨', '悪路が効く。5区で大失速しやすい'], snow: ['雪', '悪路が効く。4区と5区で転倒が出る'],
};
const chanceOf = (rough) => Math.min(0.6, Math.max(0.02, 0.3 - (rough - 50) * 0.01));
const fallName = (sec) => (sec >= 270 ? '立ち往生' : '転倒');
const canSlip = (weather, no) => weather === 'snow' && (no === 4 || no === 5);
const legOf = (no) => (no <= 4 ? 'out' : 'back');
// n 区で、自校とライバルに起きたアクシデントの秒（中の値から）
function accidentsAt(state, n) {
  const day = state.day;
  const who = state.members.find((m) => m.id === day.lineup[n - 1]);
  const luck = day.slips[who.id];
  const rate = chanceOf(who.abilities.rough) * (day.calls[n - 1] === 'calm' ? 0.5 : 1);
  const mine = canSlip(day.weather[legOf(n)], n) && luck[0] < rate ? 150 + Math.floor(luck[1] * 211) : null;
  const others = day.rivals.flatMap((t) => t.accidents.filter((a) => a.section === n).map((a) => ({ name: t.name, sec: a.sec })));
  return { mine, others };
}

const span = (sec) => {
  const s = Math.abs(sec);
  const m = Math.floor(s / 60);
  if (!m) return `${s}秒`;
  return s % 60 ? `${m}分${s % 60}秒` : `${m}分`;
};
const diff = (sec) => `${sec < 0 ? '−' : sec > 0 ? '+' : '±'}${span(sec)}`;
const clock = (sec) => `${sec >= 3600 ? `${Math.floor(sec / 3600)}時間` : ''}${Math.floor((sec % 3600) / 60)}分${sec % 60}秒`;
const sum = (a) => a.reduce((x, y) => x + y, 0);
const rankOf = (mine, others) => 1 + others.filter((o) => o < mine).length;
const copy = (x) => JSON.parse(JSON.stringify(x));
const rngOf = (seed) => {
  let x = (seed * 2654435761 + 1) >>> 0;
  return (n) => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return Math.floor((x / 4294967296) * n);
  };
};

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

function load() {
  const D = loadEngineFast();
  const env = { now: 1000, timers: [], seq: 0, calm: false, listeners: {}, root: element('div') };
  const doc = {
    activeElement: null,
    hidden: false,
    createElement: element,
    createTextNode: (s) => ({ text: String(s) }),
    getElementById: () => env.root,
    addEventListener(type, fn) { (env.listeners[type] = env.listeners[type] || []).push(fn); },
  };
  env.doc = doc;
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
  D.ui.registerScreen('result', { render: () => element('div') }); // 結果の画面は、着いたことだけを見る
  return { D, ui: D.ui, env };
}

// 時計を ms だけ進めて、そのあいだのタイマーを順に動かす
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

// ブラウザの押しのまね：document（capture）の順に呼び、止められなければボタンに届く
function click(env, node, isTrusted) {
  let stopped = false;
  const event = { isTrusted, target: node, preventDefault() {}, stopPropagation() { stopped = true; } };
  for (const fn of env.listeners.click || []) fn(event);
  if (!stopped && node && node.on.click) node.on.click(event);
}

function find(node, match, out = []) {
  if (!('text' in node)) {
    if (match(node)) out.push(node);
    node.childNodes.forEach((c) => find(c, match, out));
  }
  return out;
}
const byClass = (node, c) => find(node, (n) => (n.className || '').split(' ').includes(c));
const byKey = (node, key) => find(node, (n) => n.attrs['data-key'] === key)[0];
const dump = (node) => ('text' in node ? node.text : `<${node.tag} ${node.className || ''} ${JSON.stringify(node.attrs)}>${node.childNodes.map(dump).join('')}</>`);

// ---- 期待する文字（大会の中の値から数え直す） ----

function facts(state) {
  const day = state.day;
  const n = day.calls.length;
  return { day, n };
}

// state：1区間走ったあとの state。view：そのときの view（大学名・年・部員の能力の表示にだけ使う）。times：走った区間の秒
function counted(state, view, times) {
  const { day } = facts(state);
  const rivalSum = (from, to) => day.rivals.map((t) => sum(t.times.slice(from, to)));
  const at = (m) => {
    const history = Array.from({ length: m }, (_, i) => rankOf(sum(times.slice(0, i + 1)), rivalSum(0, i + 1)));
    let teams = null;
    if (m) {
      teams = [{ name: view.school.name, total: sum(times.slice(0, m)), mine: true }, ...day.rivals.map((t) => ({ name: t.name, total: sum(t.times.slice(0, m)), mine: false }))];
      teams.sort((a, b) => a.total - b.total);
    }
    const me = teams ? teams.findIndex((t) => t.mine) : -1;
    const rank = m ? me + 1 : null;
    const gap = m ? teams[me].total - teams[0].total : null;
    const near = (label, t) => (t ? `${label}${t.name}${span(t.total - teams[me].total)}` : `${label}${m ? 'なし' : '—'}`);
    const neighbors = near('前', teams ? teams[me - 1] : null) + near('後ろ', teams ? teams[me + 1] : null);
    const half = (label, from) => {
      const fin = m >= from + 4;
      const legRank = fin ? rankOf(sum(times.slice(from, from + 4)), rivalSum(from, from + 4)) : null;
      const cells = [0, 1, 2, 3].map((k) => `${from + k + 1}区${history[from + k] === undefined ? '—' : `${history[from + k]}位`}`).join('');
      return `${label} ${fin ? `${legRank}位` : '—'}${legRank === 1 ? `${label}優勝` : ''}${cells}`;
    };
    return { rank, gap, neighbors, course: half('往路', 0) + half('復路', 4) };
  };
  return at;
}

function expectedStage(D, state, view, call, beat, step) {
  const { day, n } = facts(state);
  const times = view.race.runs.map((x) => x.time);
  const at = counted(state, view, times);
  const before = at(n - 1);
  const after = at(n);
  const i = n - 1;
  const member = (k) => state.members.find((m) => m.id === day.lineup[k]);
  const hud = `${view.school.name}正月${view.year}年目（全4年）` +
    (view.exempt ? 'シード権あり' : view.failStreak === 1 && view.year !== 4 ? '次に予選会で落ちたら解任' : '');
  const spin = beat === 'reel' && step < 2;
  const acc = accidentsAt(state, n);
  const sky = day.weather[legOf(n)];
  // T-626 の5：転倒が起きうる区間は、起きても起きなくても、リールの段のあいだはタイムと区間順位を出さない
  const veiled = beat === 'reel' && canSlip(sky, n);
  // ほかの校のまとめは、アクシデントの段が来てから
  const counts = new Map();
  for (const a of acc.others) counts.set(fallName(a.sec), (counts.get(fallName(a.sec)) || 0) + 1);
  const head = beat !== 'reel' && acc.others.length ? `他校 ${[...counts].map(([k, v]) => `${k}${v}`).join('・')}` : '初日峠駅伝';
  const strip = `${head}${n >= 5 ? '2日目（復路）' : '1日目（往路）'}${SKY[sky][0]}`;
  const x = view.race.runs[i];
  const [label, sec] = TIERS[x.tier];
  const sectionRank = rankOf(times[i], day.rivals.map((t) => t.times[i]));
  const prize = sectionRank === 1;
  const record = prize && times[i] < day.records[i];
  const window = spin ? '' : `${label}${diff(sec)}`;
  const run = `${n}区${member(i).name}` + (spin || veiled
    ? `${call ? `「${CALLS.find((c) => c.key === call).label}」` : ''}走っている`
    : `${acc.mine ? `${fallName(acc.mine)} ${diff(acc.mine)}` : ''}${clock(times[i])}区間${sectionRank}位${prize ? '区間賞' : ''}${record ? '区間新' : ''}`);

  const placed = beat === 'rank' || beat === 'sash' ? after : before;
  const gapTop = placed.rank === null ? '—' : placed.rank === 1 ? 'なし（首位）' : span(placed.gap);
  let under = 'シード権は8位以内';
  if (beat === 'rank' && before.rank !== null) under = `${after.rank < before.rank ? '▲' : '▼'}${Math.abs(after.rank - before.rank)}${before.rank}位から`;
  let gaps = `先頭との差${gapTop}${placed.neighbors}`;
  if (beat === 'gap') {
    gaps = `先頭との差${span(after.gap)}` + (before.gap === null
      ? before.neighbors
      : `${span(before.gap)}から${after.gap > before.gap ? '広がった' : after.gap < before.gap ? '縮んだ' : '変わらない'}`);
  }
  // T-626 の4：アクシデントの段は、順位の札の場所に。自校は大きく、ほかの校は2校まで（あとは「ほか○校」）
  const slips = beat !== 'slip' ? null :
    (acc.mine ? `${fallName(acc.mine)}${diff(acc.mine)}` : '') + acc.others.slice(0, 2).map((a) => `${a.name}${fallName(a.sec)}${diff(a.sec)}`).join('') +
    (acc.others.length > 2 ? `ほか${acc.others.length - 2}校` : '');
  const standing = `総合${placed.rank === null ? '—' : `${placed.rank}位`}${under}${gaps}`;

  const left = 3 - day.calls.filter((c) => c !== null).length;
  const callsText = CALLS.map((c) => `${c.note}${c.label}`).join('') + `残り${left}回`;
  const lost = n < 8 && n + 1 !== 5 && after.gap >= HANDOFF;
  // T-626 の1：天候の発表の段は、上の帯の下が全部これになる
  if (beat === 'sky') {
    const w = SKY[day.weather.back];
    return { text: `${hud}2日目（復路）の天候${w[0]}${w[1]}${SKIP}`, lost, before, after, tier: x.tier };
  }
  // 走る前に見せていた見込み（雪の4区・5区）は、走っているあいだも残る
  const rough = member(i).abilities.rough;
  const band = canSlip(sky, n) ? `転倒 ${Math.round(chanceOf(rough) * 100)}%（落ち着けなら ${Math.round(chanceOf(rough) * 50)}%）` : '';
  // T-628 の1：走っている部員の行の称号は、走る前のもの（この区間の区間賞は入れない）
  const title = titlesOf(member(i).prizes.filter((p) => !(p.year === view.year && p.section === n)))[0];
  let lower;
  if (beat === 'sash') {
    lower = `${lost ? '襷がつながらない（繰り上げスタート）' : `襷をつなぐ${n + 1 === 5 ? '（ここから2日目の復路）' : ''}`}` +
      `${n}区${member(i).name}${n < 8 ? `${n + 1}区${member(i + 1).name}` : ''}${callsText}`;
  } else {
    const nerve = view.members.find((m) => m.id === member(i).id).abilities.find((a) => a.key === 'nerve');
    lower = `${spin || veiled || beat === 'slip' ? 'いま走っている' : '走り終えた'}${n}区${TRAITS[i]}${member(i).name}${member(i).grade}年${title ? title.label : ''}本番力 ${nerve.rank} ${nerve.value}${band}${callsText}`;
  }
  return {
    text: hud + strip + window + run + (slips === null ? standing + placed.course : slips) + lower + SKIP,
    lost,
    before,
    after,
    tier: x.tier,
  };
}

// 1区間を「人が押して」走らせ、段ごとの画面を全部取る。返すもの：{ stages: [{ beat, step, tree, dump, at }], end（終わった時刻）, final }
function watch(D, ui, env, call) {
  const stages = [];
  const t0 = env.now;
  const take = () => {
    const cue = ui.app.cue;
    stages.push({ beat: cue.name, step: cue.step, at: env.now - t0, tree: env.root.childNodes[0], dump: dump(env.root), root: copyAttrs(env.root) });
  };
  if (call) click(env, byKey(env.root, `call-${call}`), true);
  click(env, byKey(env.root, 'go'), true);
  while (ui.app.cue) {
    take();
    assert.equal(env.timers.length, 1, '演出のタイマーはいつも1つ');
    advance(env, env.timers[0].at - env.now);
  }
  return { stages, end: env.now - t0, final: dump(env.root) };
}
const copyAttrs = (node) => Object.assign({}, node.attrs);

// 画面の操作で大会まで進める。fn は大会の区間の前ごとに呼ぶ（fn が走らせる）
function eachSection(D, ui, env, seeds, fn) {
  for (const seed of seeds) {
    const pick = rngOf(seed + 77);
    const ai = { recruit: 'total', policy: 'random', lineup: seed % 4 === 0 ? 'random' : 'fit', call: 'none' };
    const mode = seed % 3 ? 'normal' : 'easy';
    ui.app.state = D.engine.create({ seed, mode, school: D.engine.suggestSchool(seed) });
    for (let guard = 0; D.engine.actions(ui.app.state).length; guard += 1) {
      assert.ok(guard < 1000, '契約が終わらない');
      if (ui.app.state.phase !== 'race' || ui.app.state.day.calls.length === 8) {
        ui.app.state = D.engine.apply(ui.app.state, D.sim.choose(ui.app.state, ai)).state;
        continue;
      }
      const left = 3 - ui.app.state.day.calls.filter((c) => c !== null).length;
      const call = left && pick(3) === 0 ? CALLS[pick(2)].key : null;
      env.now += 5000;
      ui.show('race');
      advance(env, GUARD);
      fn({ seed, call, where: `seed ${seed}・${ui.app.state.year}年目・${ui.app.state.day.calls.length + 1}区`, pick });
    }
  }
}
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, k) => a + k);

test('T-401 の E1・E2・E5・1〜7：どの区間も、段は決まりの順と長さで進み、画面の文字はその段までの値だけ、終わると演出のない画面と同じ', () => {
  const { D, ui, env } = load();
  const seen = { sections: 0, noRank: 0, up: 0, down: 0, lost: 0, close: 0, wide: 0, same: 0, lead: 0, after4: 0, last: 0, first: 0, record: 0, call: 0, slipMine: 0, slipOthers: 0, slipMany: 0, veiled: 0 };
  eachSection(D, ui, env, range(1, 120), ({ call, where }) => {
    const n = ui.app.state.day.calls.length + 1;
    const got = watch(D, ui, env, call);
    const state = ui.app.state;
    assert.equal(state.day.calls.length, n, where);
    assert.equal(state.day.calls[n - 1], call, `${where}：渡った声`);
    const view = D.engine.view(state);
    const probe = expectedStage(D, state, view, call, 'reel', 2);
    const moved = probe.before.rank !== probe.after.rank;
    const acc = accidentsAt(state, n);
    const fell = !!acc.mine || acc.others.length > 0;
    const order = ['reel', 'reel', 'reel', ...(fell ? ['slip'] : []), 'gap', ...(moved ? ['rank'] : []), ...(n === 8 ? [] : ['sash']), ...(n === 4 ? ['sky'] : [])];
    assert.deepEqual(got.stages.map((s) => s.beat), order, `${where}：段の順`);
    // 長さ（E2）
    const ats = got.stages.map((s) => s.at).concat(got.end);
    const lengths = {};
    got.stages.forEach((s, k) => { lengths[s.beat] = (lengths[s.beat] || 0) + ats[k + 1] - ats[k]; });
    for (const [beat, ms] of Object.entries(lengths)) assert.ok(Math.abs(ms - MS[beat]) < 1e-6, `${where}：${beat} が ${ms}`);
    const limit = (moved ? LIMIT : LIMIT_NO_RANK) + (fell ? EXTRA : 0) + (n === 4 ? EXTRA : 0);
    assert.ok(got.end <= limit + 1e-6, `${where}：合計 ${got.end}`);

    for (const s of got.stages) {
      const at = `${where}・${s.beat}${s.step}`;
      const want = expectedStage(D, state, view, call, s.beat, s.step);
      assert.equal(s.tree.textContent, want.text, at);
      assert.deepEqual([s.root['data-screen'], s.root['data-beat'], s.root['data-live'], s.root['aria-busy']], ['race', s.beat, 'true', 'true'], at);
      const primary = find(s.tree, (x) => 'data-primary' in x.attrs);
      assert.equal(primary.length, 1, at);
      if (s.beat === 'sky') { // 発表だけ。リールも声もない
        assert.deepEqual([byClass(s.tree, 'reel').length, byKey(s.tree, 'call-push'), byKey(s.tree, 'call-calm')], [0, undefined, undefined], at);
        continue;
      }
      for (const c of CALLS) {
        const b = byKey(s.tree, `call-${c.key}`);
        assert.deepEqual([b.attrs['aria-disabled'], 'disabled' in b.attrs, b.attrs['aria-pressed']], ['true', false, 'false'], at);
      }
      const hit = byClass(s.tree, 'reel')[0].attrs['data-hit'];
      const stopped = (s.beat === 'reel' && s.step === 2) || s.beat === 'slip' || s.beat === 'gap';
      assert.equal(hit, stopped ? want.tier : undefined, at);
      assert.equal(byClass(s.tree, 'spin').length, s.beat === 'reel' && s.step < 2 ? 1 : 0, at);
      assert.equal(byClass(s.tree, 'baton-band').length, s.beat !== 'sash' ? 0 : want.lost ? 2 : 1, at);
      if (s.beat === 'sash') assert.equal(byClass(s.tree, 'baton')[0].attrs['data-sash'], view.school.color, at);
      const move = find(s.tree, (x) => 'data-move' in x.attrs).map((x) => x.attrs['data-move']);
      if (s.beat === 'gap' && want.before.gap !== null) assert.deepEqual(move, [want.after.gap > want.before.gap ? 'wide' : want.after.gap < want.before.gap ? 'close' : 'same'], at);
      else if (s.beat === 'rank' && want.before.rank !== null) assert.deepEqual(move, [want.after.rank < want.before.rank ? 'up' : 'down'], at);
      else assert.deepEqual(move, [], at);
    }

    // 終わったあと（E5）：同じ state の画面を、演出なしで出したものと1属性も違わない
    ui.show('race');
    assert.equal(got.final, dump(env.root), `${where}：最後の見た目`);
    assert.doesNotMatch(got.final, /data-beat|data-live|aria-busy|aria-disabled|data-hit|data-move|class="?baton|タップで飛ばす/, where);

    seen.sections += 1;
    const sash = expectedStage(D, state, view, call, 'sash', 0);
    if (!moved) seen.noRank += 1;
    else if (probe.before.rank !== null) seen[probe.after.rank < probe.before.rank ? 'up' : 'down'] += 1;
    if (sash.lost) seen.lost += 1;
    if (probe.before.gap !== null) seen[probe.after.gap > probe.before.gap ? 'wide' : probe.after.gap < probe.before.gap ? 'close' : 'same'] += 1;
    if (probe.after.gap === 0) seen.lead += 1;
    if (n === 4) { seen.after4 += 1; assert.equal(sash.lost, false, `${where}：4区のあとは途切れない`); }
    if (n === 8) seen.last += 1;
    if (n === 1) seen.first += 1;
    if (view.race.runs[n - 1].isRecord) seen.record += 1;
    if (call) seen.call += 1;
    if (acc.mine) seen.slipMine += 1;
    if (acc.others.length) seen.slipOthers += 1;
    if (acc.others.length > 2) seen.slipMany += 1;
    if (canSlip(state.day.weather[legOf(n)], n)) seen.veiled += 1;
    env.seen = seen;
  });
  assert.ok(seen.sections > 1200, `${seen.sections} 区間`);
  for (const [k, v] of Object.entries(seen)) assert.ok(v > 0, `${k} の場面がない`);
});

test('T-401 の E7：あとの段の結果をどう変えても、前の段の画面は1文字も1属性も変わらない', () => {
  const { D, ui, env } = load();
  const count = { spin: 0, spinDiff: 0, stop: 0, stopDiff: 0, gap: 0, gapDiff: 0 };
  eachSection(D, ui, env, range(1001, 1050), ({ call, where, pick }) => {
    const start = copy(ui.app.state);
    const i = start.day.calls.length;
    const base = watch(D, ui, env, call);
    const after = copy(ui.app.state);
    const mine = D.engine.view(after).race.runs[i].time;
    const rerun = (changed) => {
      ui.app.state = changed;
      env.now += 5000;
      ui.show('race');
      advance(env, GUARD);
      return watch(D, ui, env, call);
    };
    const stageOf = (got, beat, step) => got.stages.find((s) => s.beat === beat && (step === undefined || s.step === step));
    const sameAs = (got, beat, step) => stageOf(got, beat, step).dump === stageOf(base, beat, step).dump;

    // 1) 回っている間：当日の出来も、ライバルのその区間の秒も、何でもよい
    const a = copy(start);
    a.day.forms[a.day.lineup[i]] = pick(1000) / 1000;
    for (const r of a.day.rivals) r.times[i] += pick(1200) - 600;
    const gotA = rerun(a);
    for (const step of [0, 1]) assert.ok(sameAs(gotA, 'reel', step), `${where}：回っている間に結果が出ている`);
    count.spin += 1;
    if (gotA.final !== base.final) count.spinDiff += 1;

    // 2) 止まった所：区間順位は変えず、ライバルのその区間の秒を変える（秒差・順位は変わってよい）
    const b = copy(start);
    for (const r of b.day.rivals) r.times[i] = r.times[i] < mine ? mine - 1 - pick(400) : mine + pick(400);
    const gotB = rerun(b);
    assert.ok(sameAs(gotB, 'reel', 2), `${where}：リールの段に、秒差か順位が出ている`);
    count.stop += 1;
    if (gotB.final !== base.final) count.stopDiff += 1;

    // 3) 秒差の段：先頭との秒差と区間順位は変えず、順位だけを変える
    const totals = after.day.rivals.map((r) => sum(r.times.slice(0, i + 1)));
    const ran = D.engine.view(after).race.runs.map((x) => x.time);
    const me = sum(ran);
    const lead = Math.min(me, ...totals);
    if (lead < me) {
      const top = totals.indexOf(lead);
      const c = copy(start);
      c.day.rivals.forEach((r, k) => {
        if (k === top) return;
        const prev = sum(r.times.slice(0, i));
        const faster = after.day.rivals[k].times[i] < mine;
        for (let t = 0; t < 40; t += 1) {
          const sec = faster ? mine - 1 - pick(600) : mine + pick(600);
          if (prev + sec >= lead) { r.times[i] = sec; break; }
        }
      });
      const gotC = rerun(c);
      assert.ok(sameAs(gotC, 'gap'), `${where}：秒差の段に、順位か前後の校が出ている`);
      count.gap += 1;
      if (gotC.final !== base.final) count.gapDiff += 1;
    }
    ui.app.state = after;
  });
  for (const [k, v] of Object.entries(count)) assert.ok(v > 120, `${k}: ${v}（書き換えが効いていない）`);
});

test('T-401 の E3・E4：押したときの決まり（始まって0.4秒は何も起きない→飛ばすだけ→0.4秒は主ボタンが効かない→1回で進む）', () => {
  const { D, ui, env } = load();
  const seen = { early: 0, skip: 0, edge: 0, wait: 0, untrusted: 0, call: 0, hidden: 0 };
  let turn = 0;
  eachSection(D, ui, env, range(2001, 2024), ({ call, where, pick }) => {
    const start = copy(ui.app.state);
    const n = start.day.calls.length + 1;
    const runs = () => ui.app.state.day.calls.length;
    const whole = watch(D, ui, env, call);
    const total = whole.end;
    const plain = whole.final;
    const restart = () => {
      ui.app.state = copy(start);
      env.now += 5000;
      ui.show('race');
      advance(env, GUARD);
      if (call) click(env, byKey(env.root, `call-${call}`), true);
      click(env, byKey(env.root, 'go'), true);
      assert.equal(runs(), n, where);
    };
    const press = (key) => click(env, key === 'none' ? env.root : byKey(env.root, key), true);
    const keys = ['go', 'call-push', 'call-calm', 'none'];
    const KEY = keys[turn % 4];
    turn += 1;

    // 早い押し：何も起きない。あとから効くこともない
    restart();
    const early = [0, 1, 200, GUARD - 1][pick(4)];
    advance(env, early);
    let shown = dump(env.root);
    press(KEY);
    assert.equal(dump(env.root), shown, `${where}：${early}ms の押しで変わった`);
    advance(env, total - early);
    assert.equal(dump(env.root), plain, where);
    assert.equal(runs(), n, where);
    seen.early += 1;

    // そのあと：どこを押しても、最後の見た目になるだけ
    restart();
    const mid = [GUARD, GUARD + 1, Math.floor((GUARD + total) / 2), total - 1][pick(4)];
    advance(env, mid);
    press(KEY);
    assert.equal(ui.app.cue, null, `${where}：${mid}ms の押しで飛ばない`);
    assert.equal(dump(env.root), plain, `${where}：飛ばしたあとの見た目`);
    assert.equal(runs(), n, `${where}：飛ばすと同時に進んだ`);
    assert.equal(env.timers.length, 0, where);
    seen.skip += 1;

    // 飛ばしてすぐ：主ボタンは効かない。0.4秒で効く
    const d = [0, 1, GUARD - 1][pick(3)];
    advance(env, d);
    press('go');
    assert.equal(runs(), n, `${where}：飛ばして${d}ms で進んだ`);
    assert.equal(ui.app.state.phase, 'race', where);
    advance(env, GUARD - d);
    press('go');
    if (n === 8) assert.equal(ui.app.state.phase, 'result', where);
    else assert.equal(runs(), n + 1, `${where}：0.4秒のあとに進まない`);
    seen.edge += 1;

    // 終わるまで待っても同じ：終わって0.4秒は効かない
    restart();
    advance(env, total + GUARD - 1);
    press('go');
    assert.equal(ui.app.state.phase, 'race', where);
    assert.equal(runs(), n, `${where}：終わってすぐの押しで進んだ`);
    advance(env, 1);
    press('go');
    if (n === 8) assert.equal(ui.app.state.phase, 'result', where);
    else assert.equal(runs(), n + 1, where);
    seen.wait += 1;

    // 飛ばしたすぐあとでも、声は選べる
    if (n < 8 && 3 - ui.app.state.day.calls.filter((c) => c !== null).length > 1) {
      restart();
      if (3 - ui.app.state.day.calls.filter((c) => c !== null).length > 0) {
        advance(env, GUARD);
        press('call-push');
        press('call-push');
        assert.equal(byKey(env.root, 'call-push').attrs['aria-pressed'], 'true', `${where}：飛ばしたあとに声が選べない`);
        seen.call += 1;
      }
    }

    // click()（isTrusted でない）は、終わらせてから、そのまま効く
    restart();
    click(env, byKey(env.root, 'go'), false);
    if (n === 8) assert.equal(ui.app.state.phase, 'result', where);
    else assert.deepEqual([runs(), ui.app.cue], [n + 1, null], where);
    seen.untrusted += 1;

    // 裏に回ったら、最後の見た目
    restart();
    env.doc.hidden = true;
    for (const fn of env.listeners.visibilitychange || []) fn();
    env.doc.hidden = false;
    assert.equal(dump(env.root), plain, `${where}：裏に回った`);
    assert.equal(env.timers.length, 0, where);
    seen.hidden += 1;

    // 次の区間へ（画面の操作で進めた state にそろえる）
    ui.app.state = copy(start);
    ui.app.state = D.engine.apply(ui.app.state, { type: 'run', call }).state;
  });
  for (const [k, v] of Object.entries(seen)) assert.ok(v > 60, `${k}: ${v}`);
});

test('T-401 の E6：動きを減らす設定と、click() で進むときは、段を1つも通らない', () => {
  const { D, ui, env } = load();
  let calm = 0;
  let script = 0;
  eachSection(D, ui, env, range(3001, 3020), ({ call, where }) => {
    const start = copy(ui.app.state);
    env.calm = true;
    if (call) click(env, byKey(env.root, `call-${call}`), true);
    click(env, byKey(env.root, 'go'), true);
    assert.deepEqual([ui.app.cue, env.timers.length, env.root.getAttribute('data-beat')], [null, 0, null], where);
    const want = dump(env.root);
    ui.show('race');
    assert.equal(dump(env.root), want, where);
    calm += 1;
    env.calm = false;
    ui.app.state = copy(start);
    ui.show('race');
    if (call) click(env, byKey(env.root, `call-${call}`), false);
    click(env, byKey(env.root, 'go'), false);
    assert.deepEqual([ui.app.cue, env.timers.length, env.root.getAttribute('data-beat')], [null, 0, null], where);
    assert.equal(dump(env.root), want, where);
    script += 1;
  });
  assert.ok(calm > 100 && script > 100);
});

test('T-401：段の長さは1か所にだけ書かれ、どの画面の合計も上限の中（E2）', () => {
  const { ui } = load();
  const ms = ui.motion.ms;
  assert.deepEqual(JSON.parse(JSON.stringify(ms)), {
    train: { reel: 1000, huge: 500, dopa: 1000, open: 1200, awake: 400 },
    qualifier: { wait: 800 },
    race: { reel: 600, slip: 700, gap: 400, rank: 400, sash: 400, sky: 700 },
    result: { regret: 800 },
    contract: { cheer: 1200 },
  });
  // 企画書10節：本番 1.8秒。アクシデントと天候の発表は、それぞれ +0.7秒まで（雪の4区で 3.2秒）
  assert.ok(ms.race.reel + ms.race.gap + ms.race.rank + ms.race.sash <= LIMIT && ms.race.slip <= EXTRA && ms.race.sky <= EXTRA);
  assert.deepEqual(Object.keys(ms.race), ['reel', 'slip', 'gap', 'rank', 'sash', 'sky']);
  // 段の順は表の並びで決まる（api.md 9節「演出」）：素質が開くのは、大当たりのあと・覚醒の前
  assert.deepEqual(Object.keys(ms.train), ['reel', 'huge', 'dopa', 'open', 'awake']);
  // D-024 の上限は 2.4秒。その年の1回目だけ、素質が開くぶん +1.2秒まで（D-036 (7)）
  assert.ok(ms.train.open <= 1200);
  assert.ok(ms.train.reel + ms.train.dopa + ms.train.awake <= 2400 && ms.train.reel + ms.train.huge <= 1500);
  assert.ok(ms.train.reel + ms.train.dopa + ms.train.open + ms.train.awake <= 3600);
  assert.equal(ui.tapGuard.ms, GUARD);
  // 時間を扱う所が、ほかのファイルにない（演出のタイマーは motion.js だけ）
  const dir = path.join(ROOT, 'src', 'ui');
  for (const name of fs.readdirSync(dir)) {
    if (name === 'motion.js' || name.startsWith('selftest') || name === 'testapi.js') continue;
    assert.doesNotMatch(fs.readFileSync(path.join(dir, name), 'utf8'), /setTimeout|setInterval|requestAnimationFrame/, name);
  }
});
