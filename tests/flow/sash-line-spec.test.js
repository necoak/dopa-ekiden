'use strict';
// 襷がつながらない決まりと、その線・知らせ（T-647・T-640、D-048・D-052。持ち主：qa）。
// 正はユーザーの指定（D-052、docs/backlog.md の T-647 の完了条件1〜6）。エンジンの roadOf は読まずに、ここで数え直す。
//   - 往路の4区間では、何も起きない
//   - 5区：往路で先頭から10分（600秒）以上おくれた校は、先頭の10分後にまとめて出る。襷は途切れない
//   - 5→6区・6→7区・7→8区の中継所：先頭が通ってから20分（1200秒）たっても来ない校は、次の走者が先に出て、襷が途切れる
//   - 順位とタイムは、いつも本当の差のまま
//   - 順位表の線は、5・6・7区を走る前だけ。自分は「線まで あと」。1分を切ったら強く。超えたら「襷がつながらない」
// 分の数は、決まりの数（10分・20分）のほか、小さくした2組（5分・10分、5分・8分）でも同じように数え直す。
// 実際の遊びの画面の文字の全部は ui-race-spec と motion-spec が見る。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { withSvg } = require('./fake-svg.js');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');

const UI_FILES = ['dom.js', 'longname.js', 'parts.js', 'parts-people.js', 'face.js', 'parts-play.js', 'parts-choose.js', 'flow.js', 'samples.js', 'race-runner.js', 'race-view.js', 'race-board.js', 'screen-race.js'];
const LOST_TEXT = '襷がつながらない（繰り上げスタート）';
const PAIRS = [[600, 1200], [300, 600], [300, 480]]; // [一斉スタート, 繰り上げ]（秒）
const BASE = [3750, 4080, 3690, 4350, 3600, 3780, 4380, 4140];
const copy = (x) => JSON.parse(JSON.stringify(x));
const sum = (a) => a.reduce((x, y) => x + y, 0);
const span = (sec) => (sec < 60 ? `${sec}秒` : sec % 60 ? `${Math.floor(sec / 60)}分${sec % 60}秒` : `${sec / 60}分`);

function random(seed) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.int = (n) => Math.floor(next() * n);
  return next;
}

// 決まりを、時刻で数え直す。all は [自分, ...ライバル] の8区間の秒、n は走り終えた区間の数（4以上）
// → { mass：一斉スタートの校, lost：校ごとの途切れた区間, gap：いちばんあとの中継所（4なら5区の出発）での、自分の道の上の差 }
function road(all, n, massSec, limitSec) {
  const out = all.map((t) => sum(t.slice(0, 4)));
  const winner = Math.min(...out);
  const mass = out.map((o) => o - winner >= massSec);
  let clock = out.map((o, k) => (mass[k] ? winner + massSec : o)); // 5区を出る時刻
  let gap = clock[0] - Math.min(...clock);
  const lost = all.map(() => []);
  for (let section = 5; section <= n; section += 1) {
    const come = clock.map((c, k) => c + all[k][section - 1]);
    const top = Math.min(...come);
    gap = come[0] - top;
    if (section < 8) come.forEach((c, k) => { if (c - top >= limitSec) lost[k].push(section + 1); });
    clock = come.map((c) => Math.min(c, top + limitSec));
  }
  return { mass, lost, gap };
}

const person = (id, ability) => ({
  id, name: `部員 ${id}`, grade: 1 + (id % 4), abilities: { speed: ability, stamina: ability, mountain: ability, rough: ability, nerve: ability },
  injury: { rest: 0 }, prizes: [],
});

test('T-647 の1〜4：600大会×分の数3組で、一斉スタート・途切れた区間・線まで・イベントが、決まりから数え直した値と合う。順位とタイムは、分の数で1つも変わらない', () => {
  const D = loadEngineFast();
  const { race, config } = D;
  const seen = { mass: 0, mine: 0, lost: { 6: 0, 7: 0, 8: 0 }, twice: 0, massThenLost: 0, negative: 0, otherOnly: 0 };
  for (let seed = 1; seed <= 600; seed += 1) {
    const rnd = random(seed);
    const members = Array.from({ length: 12 }, (_, i) => person(i + 1, 30 + rnd.int(60)));
    const start = race.start({ seed, year: 1 + (seed % 4), members, lineup: members.slice(0, 8).map((m) => m.id) });
    // ライバルの秒を散らす。大会ごとの散らし方の幅を替えて、近い大会と離れた大会の両方を作る
    const spread = [60, 200, 500, 900][seed % 4];
    const shift = rnd.int(900) - 500;
    start.rivals.forEach((r) => (r.times = BASE.map((b) => b + shift + rnd.int(spread) - spread / 3 + (rnd() < 0.02 ? 1500 : 0)).map(Math.round)));
    const base = [];
    for (const [massSec, limitSec] of PAIRS) {
      Object.assign(config.race.handoff, { massStartSec: massSec, limitSec });
      let day = copy(start);
      const table = [];
      for (let n = 1; n <= 8; n += 1) {
        const ran = race.run(day, members, null, '自分大学');
        day = ran.day;
        const v = race.viewRace(day, members, '自分大学');
        table.push({ times: v.runs.map((r) => r.time), standings: v.standings, rank: v.rank });
        const all = [v.runs.map((r) => r.time), ...day.rivals.map((r) => r.times)];
        const where = `シード${seed} ${n}区のあと（${massSec}・${limitSec}）`;
        const want = n >= 4 ? road(all, n, massSec, limitSec) : { mass: all.map(() => false), lost: all.map(() => []), gap: null };
        assert.deepEqual(v.handoffsLost, want.lost[0], where);
        assert.equal(v.nextHandoffLost, want.lost[0].includes(n + 1), where);
        const counts = n >= 4 && n <= 6; // 次に走るのが5・6・7区
        const mine = v.standings.find((t) => t.isMine).gapSec;
        const left = counts ? limitSec - want.gap : null;
        assert.deepEqual(v.handoff, { limitSec, leftSec: left, lineSec: counts ? mine + left : null, counts }, where);
        const names = ['自分大学', ...day.rivals.map((r) => r.name)].filter((_, k) => want.mass[k]);
        assert.deepEqual(v.massStart, n === 4 && names.length ? { limitSec: massSec, names, mine: want.mass[0] } : null, where);
        assert.deepEqual(ran.events.filter((e) => e.type === 'handoffLost').map((e) => e.section), want.lost[0].filter((s) => s === n + 1), where);
        if (n === 4 && names.length) { seen.mass += 1; if (want.mass[0]) seen.mine += 1; }
        if (left !== null && left <= 0) seen.negative += 1;
        if (n === 8) {
          want.lost[0].forEach((s) => (seen.lost[s] += 1));
          if (want.lost[0].length > 1) seen.twice += 1;
          if (want.mass[0] && want.lost[0].length) seen.massThenLost += 1;
          if (!want.lost[0].length && want.lost.some((x) => x.length)) seen.otherOnly += 1;
        }
      }
      base.push(table);
    }
    assert.deepEqual(base[1], base[0], `シード${seed}：分の数で、順位・タイムは変わらない`);
    assert.deepEqual(base[2], base[0], `シード${seed}`);
  }
  for (const [key, count] of Object.entries({ ...seen, ...seen.lost })) if (key !== 'lost') assert.ok(count >= 10, `${key} が ${count} 回`);
});

// どの区間も基準の秒で走る大会。1校だけ、差を付ける
function flat(D) {
  const members = Array.from({ length: 12 }, (_, i) => person(i + 1, 50));
  const day = D.race.start({ seed: 9, year: 1, members, lineup: members.slice(0, 8).map((m) => m.id) });
  for (const m of members) day.forms[m.id] = 0.5; // 好走 ＝ 基準の秒
  return { members, day };
}

// 自校（基準の秒）から見て、速い1校を置く。gaps[s] は、s+1区のあとの、道の上の自校の遅れ（本当の差）
function runFlat(D, leaderTimes) {
  const { members, day } = flat(D);
  day.rivals.forEach((r, i) => (r.times = i === 3 ? leaderTimes.slice() : BASE.slice()));
  let at = day;
  const views = [];
  const events = [];
  for (let n = 1; n <= 8; n += 1) {
    const ran = D.race.run(at, members, null, '自分大学');
    at = ran.day;
    events.push(...ran.events);
    views.push(D.race.viewRace(at, members, '自分大学'));
  }
  return { views, events };
}

test('T-647 の2：一斉スタートの境目。往路の差が599秒は入らず、600秒は入る。往路の中では、どんなにおくれても途切れない', () => {
  const D = loadEngineFast();
  for (const [gap, inMass] of [[599, false], [600, true], [5000, true]]) {
    const { views, events } = runFlat(D, BASE.map((b, s) => b - (s === 0 ? gap : 0) + (s > 3 ? 0 : 0)));
    const v4 = views[3];
    assert.equal(v4.massStart !== null && v4.massStart.mine, inMass, `差${gap}`);
    if (inMass) assert.deepEqual([v4.massStart.names, v4.massStart.limitSec], [['自分大学', ...views[0].standings.filter((t) => !t.isMine && t.gapSec === gap).map((t) => t.name)].filter((x, i) => i === 0 || v4.massStart.names.includes(x)), 600], `差${gap}`);
    assert.equal(v4.handoff.leftSec, 1200 - Math.min(gap, 600), `差${gap}：道の上の差は、10分まで`);
    assert.equal(v4.handoff.lineSec, gap + 1200 - Math.min(gap, 600), `差${gap}：順位表の線は、本当の差の中の位置`);
    for (const v of views.slice(0, 4)) assert.deepEqual(v.handoffsLost, [], `差${gap}：往路`);
    assert.ok(!events.slice(0, events.findIndex((e) => e.type === 'legFinished') + 1).some((e) => e.type === 'handoffLost'), '往路のイベント');
  }
});

test('T-647 の3：中継所の境目。1199秒はつながり、1200秒は途切れる（5→6区・6→7区・7→8区）。一斉スタートの校は10分差から数え、8区のあとは数えない', () => {
  const D = loadEngineFast();
  for (const at of [5, 6, 7, 8]) {
    for (const [gap, late] of [[1199, false], [1200, true]]) {
      // 往路は同じ。at 区だけ、相手が gap 秒速い
      const { views, events } = runFlat(D, BASE.map((b, s) => b - (s === at - 1 ? gap : 0)));
      const want = late && at < 8 ? [at + 1] : [];
      assert.deepEqual(views[at - 1].handoffsLost, want, `${at}区で${gap}秒`);
      // その次の中継所：繰り上げで20分に縮んだ差は、そのままなら次も途切れる（20分以上）。1199秒は、1度も途切れない
      const rest = late && at < 8 ? [6, 7, 8].filter((s) => s > at) : [];
      assert.deepEqual(views[7].handoffsLost, rest, `${at}区で${gap}秒：このあと`);
      assert.deepEqual(events.filter((e) => e.type === 'handoffLost').map((e) => e.section), rest);
    }
  }
  // 往路で 3000秒おくれ（一斉スタート）→ 道の上では600秒差から。5区で599秒ひらくと1199でつながり、600秒で1200になって途切れる
  for (const [more, want] of [[599, []], [600, [6, 7, 8]]]) {
    const { views } = runFlat(D, BASE.map((b, s) => b - (s === 0 ? 3000 : s === 4 ? more : 0)));
    assert.deepEqual(views[7].handoffsLost, want, `一斉スタートのあと ${more}秒`);
  }
  // 途切れた次の区間で1秒でも詰めれば、次の中継所はつながる
  const { views } = runFlat(D, BASE.map((b, s) => b - (s === 4 ? 1500 : s === 5 ? -1 : 0)));
  assert.deepEqual(views[7].handoffsLost, [6], '6区で1秒詰めた');
});

test('T-647 の3：途切れた回数は、年の記録（契約の終わり「繰り上げ○回」）にも、決まりのとおりに入る', () => {
  const D = loadEngineFast();
  Object.assign(D.config.race.handoff, { massStartSec: 300, limitSec: 600 });
  const ai = { recruit: 'total', place: 'random', menu: 'advised', lineup: 'fit', call: 'none' };
  const counts = new Set();
  for (let seed = 1; seed <= 40; seed += 1) {
    let state = D.engine.create({ seed, mode: 'normal', school: D.engine.suggestSchool(seed) });
    const want = {};
    for (let guard = 0; D.engine.actions(state).length; guard += 1) {
      assert.ok(guard < 1000);
      state = D.engine.apply(state, D.sim.choose(state, ai)).state;
      if (state.phase === 'race' && state.day.calls.length === 0) {
        // 走る前に、相手を速くする（年ごとに幅を替える）
        state = copy(state);
        const faster = [0, 100, 200, 400][(seed + state.year) % 4];
        state.day.rivals.forEach((r) => (r.times = r.times.map((t) => t - faster)));
      }
      if (state.phase === 'race' && state.day.calls.length === 8) {
        const v = D.engine.view(state).race;
        const lost = road([v.runs.map((r) => r.time), ...state.day.rivals.map((r) => r.times)], 8, 300, 600).lost[0];
        assert.deepEqual(v.handoffsLost, lost, `シード${seed} ${state.year}年目`);
        want[state.year] = lost.length;
        counts.add(lost.length);
      }
    }
    for (const row of state.history) assert.equal(row.handoffsLost, want[row.year] ?? 0, `シード${seed} ${row.year}年目`);
  }
  assert.ok([0, 1, 2, 3].every((n) => counts.has(n)), `出た回数 ${[...counts]}`);
});

// ---- 画面 ----

function element(tag) {
  const node = {
    tag,
    attrs: {},
    on: {},
    childNodes: [],
    setAttribute(k, v) { this.attrs[k] = String(v); },
    appendChild(c) { this.childNodes.push(c); return c; },
    get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; },
    insertBefore(c, ref) { this.childNodes.splice(this.childNodes.indexOf(ref), 0, c); return c; },
    addEventListener(type, fn) { this.on[type] = fn; },
  };
  Object.defineProperty(node, 'textContent', {
    set(v) { node.childNodes = [{ text: String(v) }]; },
    get() { return node.childNodes.map((c) => ('text' in c ? c.text : c.textContent)).join(''); },
  });
  return node;
}

function loadUi() {
  const D = loadEngineFast();
  const box = { Dopa: D, scrollTo() {} };
  const doc = withSvg({ activeElement: null, createElement: element, createTextNode: (s) => ({ text: String(s) }) });
  for (const name of UI_FILES) {
    const code = fs.readFileSync(path.join(ROOT, 'src', 'ui', name), 'utf8');
    vm.compileFunction(code, ['globalThis', 'document'], { filename: `src/ui/${name}` })(box, doc);
  }
  D.ui.params = { screen: null, preset: null, seed: null, name: null, selftest: false, guarded: false };
  D.ui.redraw = () => {};
  D.ui.show = () => {};
  return { D, ui: D.ui };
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

// 次に走る区間が next（1〜8。9 は全部走り終えた）の大会の state を、本当に遊んで作る
function statesByNext(D) {
  const out = {};
  const ai = { recruit: 'total', place: 'random', menu: 'advised', lineup: 'fit', call: 'none' };
  let state = D.engine.create({ seed: 1, mode: 'normal', school: D.engine.suggestSchool(1) });
  for (let guard = 0; D.engine.actions(state).length && Object.keys(out).length < 9; guard += 1) {
    assert.ok(guard < 1000);
    if (state.phase === 'race') out[state.day.calls.length + 1] = out[state.day.calls.length + 1] || copy(state);
    state = D.engine.apply(state, D.sim.choose(state, ai)).state;
  }
  assert.deepEqual(Object.keys(out).map(Number), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  return out;
}

// 走り終えた区間の合計で、自分が先頭からちょうど gap 秒後ろになるように、ライバルの秒を書き換える。
// 差は at 区（1から）で付ける。others は、先頭から何秒後ろの校を置くか（先頭の校は 0）。残りの校は、1〜2秒後ろに固める
function withGap(D, state, gap, { others = [], at = 1 } = {}) {
  const changed = copy(state);
  const n = changed.day.calls.length;
  const mine = D.engine.view(state).race.runs.map((r) => r.time);
  const behind = [0, ...others];
  changed.day.rivals.forEach((t, i) => {
    const target = i < behind.length ? behind[i] : 1 + (i % 15 === 0 ? 1 : 0);
    const times = mine.slice(); // 区間ごとに自分と同じ秒から始めて、at 区で先頭との差を作る
    times[at - 1] += -gap + target;
    for (let s = 0; s < n; s += 1) t.times[s] = times[s];
    t.accidents = [];
  });
  const view = D.engine.view(changed);
  assert.equal(view.race.standings.find((t) => t.isMine).gapSec, gap, '局面の作り方（自分と先頭の差）');
  return { state: changed, view };
}

function screen(ui, state) {
  ui.app.state = state;
  const local = {};
  const render = () => ui.findScreen('race').render(local);
  const tree = render();
  return { tree, render };
}

// 順位表（または「これまで」の全16校）の、線の上の校・下の校・印の付いた行・線の字
function lineOf(container) {
  const out = { lines: 0, above: [], below: [], marked: [], cut: null };
  (function walk(node) {
    if ('text' in node) return;
    const cls = (node.className || '').split(' ');
    if (cls.includes('cutoff')) { out.cut = node.textContent; out.lines += 1; return; }
    if (cls.includes('row')) {
      const name = byClass(node, 'row-name')[0].textContent;
      out[out.lines ? 'below' : 'above'].push(name);
      if ('data-over' in node.attrs) out.marked.push(name);
      return;
    }
    node.childNodes.forEach(walk);
  })(container);
  return out;
}
const marginOf = (tree) => {
  const found = byClass(tree, 'margin');
  assert.ok(found.length <= 1);
  return found[0] ? { text: found[0].textContent, hurry: 'data-hurry' in found[0].attrs } : null;
};

// 分の数ごとに、次の区間が next の場面で、出ているはずのもの
function wantScreen(view, state, next, massSec, limitSec) {
  const all = [view.race.runs.map((r) => r.time), ...state.day.rivals.map((r) => r.times)];
  const r = next > 4 ? road(all, next - 1, massSec, limitSec) : null;
  const counts = [5, 6, 7].includes(next);
  // T-649（D-060）：8区間の全部に声の札が出るので、「線まであと」の行の場所はない。1分を切ったら、線の一言が「あと○秒で」になる
  const left = counts ? limitSec - r.gap : null;
  const mine = view.race.standings.find((t) => t.isMine).gapSec;
  const lineSec = counts ? mine + left : null;
  const below = counts ? view.race.standings.filter((t) => t.gapSec >= lineSec).map((t) => t.name) : [];
  const near = counts && left > 0 && left < 60;
  return {
    below,
    cut: !counts ? null : `${near ? `あと${span(left)}で` : lineSec === limitSec ? `先頭から${span(limitSec)}で` : 'ここから'}襷がつながらない`,
    hurry: Boolean(near), // 線の一言を強く見せる印（data-hurry）
    lost: !!r && r.lost[0].includes(next),
    head: r && next === 5 && r.mass.some(Boolean) ? `${r.mass.filter(Boolean).length}校が一斉スタート` : null,
    mine: next === 5 && !!r && r.mass[0],
  };
}

test('T-647 の1〜5・T-640：順位表の線・1分を切ったときの「あと○秒で」・一斉スタートの知らせ・「襷がつながらない」が、分の数3組と、場面ごとの差で、決まりのとおり', () => {
  const seen = { line: 0, hurry: 0, near: 0, lost: 0, mass: 0, mine: 0, shifted: 0 };
  for (const [massSec, limitSec] of PAIRS) {
    const { D, ui } = loadUi();
    Object.assign(D.config.race.handoff, { massStartSec: massSec, limitSec });
    const states = statesByNext(D);
    const gaps = [0, 99, massSec - 1, massSec, massSec + 1, limitSec - 60, limitSec - 59, limitSec - 1, limitSec, limitSec + 1, limitSec + massSec + 100];
    for (let next = 2; next <= 9; next += 1) {
      for (const gap of [...new Set(gaps)].filter((g) => g >= 0)) {
        for (const at of next > 4 ? [1, next - 1] : [1]) { // 往路で付いた差と、直前の区間で付いた差
          const where = `${massSec}・${limitSec}：${next}区の前・差${gap}秒（${at}区で）`;
          const { state, view } = withGap(D, states[next], gap, { others: [massSec, limitSec - 1, limitSec, limitSec + 1], at });
          const want = wantScreen(view, state, next, massSec, limitSec);
          const { tree } = screen(ui, state);
          const body = tree.textContent;
          // D-076：選ぶ時（2〜8区の前）は順位表を出さない（線は板の中）。走り終えたあと（9）は、順位表が画面に出る（線は数えない）
          assert.equal(byClass(tree, 'rows').length, next <= 8 ? 0 : 1, `${where}：画面の順位表`);
          assert.equal(marginOf(tree), null, where);
          assert.doesNotMatch(body, /線まで|先頭から[0-9]+分|ここから襷がつながらない/, where);
          // 次に走る人の上の知らせ：襷がつながらない ＞ 1分を切った ＞ 一斉スタート
          const lost = want.lost && next <= 8;
          const near = !lost && want.cut !== null && want.cut.startsWith('あと');
          assert.equal(body.includes(LOST_TEXT), lost, where);
          assert.equal(body.includes('おくれると、襷がつながらない'), near, where);
          if (near) assert.ok(body.includes(`あと${want.cut.match(/^あと(.*)で襷/)[1]}おくれると、襷がつながらない`), `${where}：${want.cut}`);
          if (lost) seen.lost += 1;
          if (near) seen.near += 1;
          assert.equal(body.includes(`一斉スタート（先頭の${span(massSec)}あと）`), want.mine && !lost && !near, where);
          if (want.mine) seen.mine += 1;
          // 板（順位表と、これまでの走り）の全16校に、線
          const sheet = ui.findScreen('race').sheet({ log: true });
          const parts = sheet.body.filter(Boolean);
          const past = parts.find((x) => (x.className || '') === 'past');
          const log = lineOf(byClass(past, 'past-rows')[0]);
          if (want.cut === null) assert.deepEqual([log.lines, log.marked, byClass(past, 'cutoff').length], [0, [], 0], `${where}・板`);
          else {
            seen.line += 1;
            assert.deepEqual([log.lines, log.below, log.marked, log.cut], [1, want.below, want.below, want.cut], `${where}・板`);
            assert.equal(log.above.length + log.below.length, 16, where);
            assert.equal(byClass(past, 'cutoff').every((node) => ('data-hurry' in node.attrs) === want.hurry), true, `${where}：線の一言の強さ`);
            if (want.hurry) seen.hurry += 1;
            if (want.cut.startsWith('ここから')) seen.shifted += 1;
          }
          assert.equal(past.textContent.includes(`${want.head ?? ''}`) && byClass(past, 'past-mass').length, want.head ? 1 : 0, `${where}：一斉スタートの知らせ`);
          if (want.head) { seen.mass += 1; assert.equal(byClass(past, 'past-mass')[0].textContent, `2日目の朝に、${want.head}`, where); }
        }
      }
    }
    const { tree } = screen(ui, states[1]);
    assert.deepEqual([byClass(tree, 'cutoff').length, byClass(tree, 'margin').length], [0, 0]);
    assert.doesNotMatch(tree.textContent, /線まで|襷がつながらない|一斉スタート/);
  }
  for (const [key, count] of Object.entries(seen)) assert.ok(count >= 3, `${key} が ${count} 回`);
});
