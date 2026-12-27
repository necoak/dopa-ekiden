'use strict';
// 練習と予選会の演出（T-402）のうち、ブラウザなしで確かめられる所（持ち主：qa）。
// 正は docs/game-design.md 3節・5節・10節、docs/api.md 9節「演出」、D-024・D-036、docs/backlog.md の M4（E1・E2・E5〜E7、T-402 の1〜6）と T-614。
// 段ごとの値は、エンジンが返すイベントと、押す前の view・画面から組み立てて、画面の全部の文字と比べる。
// 時間は偽の時計で進める（実際のブラウザでの押し方は tests/e2e/motion.e2e.mjs、見え方は自己テストと基準画像）。

const { hudText } = require('./hud-text');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { withSvg } = require('./fake-svg.js');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');
const { fit, SECTIONS, show: floor, rankOf } = require('./spec-calc.js');

const UI_FILES = ['dom.js', 'longname.js', 'parts.js', 'parts-people.js', 'face.js', 'parts-play.js', 'flow.js', 'motion.js', 'samples.js', 'screen-train.js', 'screen-qualifier.js'];
const LENGTH = { reel: 1000, huge: 500, dopa: 1000, open: 1200, awake: 400, wait: 800 }; // open は 1200 以下（api.md 9節「演出」）
const STEPS = { reel: 7, open: 3 }; // 段の区切りの数（素質は1人ずつ）
// 3節の素質の表と見立ての表。mood は api.md 9.5節（天才・晩成が当たり、早熟・凡才がふつう、サボり癖がはずれ）
const PACE_LABEL = { genius: '天才', early: '早熟', normal: '凡才', late: '晩成', lazy: 'サボり癖' };
const MOOD = { genius: 'hit', late: 'hit', early: 'even', normal: 'even', lazy: 'miss' };
const READ_LABEL = { finished: '完成型', promising: '大器かも', steady: '堅実', upside: '伸びしろ', gamble: '大ばくち' };
const SKIP = 'タップで飛ばす';
const GUARD = 400; // ミリ秒。D-024
const SEASONS = { spring: '春', summer: '夏', autumn: '秋', winter: '12月', newyear: '正月' };

const copy = (x) => JSON.parse(JSON.stringify(x));
// 契約が10年になったので、本数は前の4割（回数は前と同じくらい）
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, k) => a + k);

// ---- 偽の画面と時計（motion-spec.test.js と同じ形） ----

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
    vm.compileFunction(code, ['globalThis', 'document', 'setTimeout', 'clearTimeout', 'performance'], { filename: `src/ui/${name}` })(box, withSvg(doc), setTimeoutFake, clearTimeoutFake, performance);
  }
  D.ui.params = { screen: null, preset: null, seed: null, name: null, selftest: false, guarded: false };
  D.ui.store = { save: () => true }; // 保存は、ここでは見ない
  for (const name of ['recruit', 'entry', 'race', 'result', 'review', 'contract']) D.ui.registerScreen(name, { render: () => element('div') });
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
const dump = (node) => ('text' in node ? node.text : `<${node.tag} ${node.className || ''} ${node.checked ? 'checked ' : ''}${JSON.stringify(node.attrs)}>${node.childNodes.map(dump).join('')}</>`);
const textOf = (node, c) => byClass(node, c).map((n) => n.textContent);
// 3択の札は、選んでいる札を押し直しても呼ぶので、click で受ける（parts.picks の again）
function pressRadio(env, key) {
  const node = byKey(env.root, key);
  assert.ok(node, `札がない：${key}`);
  if (node.on.click) node.on.click({ target: node });
  else node.on.change();
}

// ---- 1回を人が押して、段ごとの画面を全部取る ----

function watch(ui, env) {
  const stages = [];
  const t0 = env.now;
  click(env, byKey(env.root, 'go'), true);
  while (ui.app.cue) {
    const cue = ui.app.cue;
    assert.equal(env.timers.length, 1, '演出のタイマーはいつも1つ');
    stages.push({ beat: cue.name, step: cue.step, at: env.now - t0, tree: env.root.childNodes[0], dump: dump(env.root), attrs: copy(env.root.attrs) });
    advance(env, env.timers[0].at - env.now);
  }
  return { stages, end: env.now - t0, final: dump(env.root) };
}

// 練習と予選会の前まで画面の操作と同じエンジンで進め、そのたびに fn を呼ぶ（fn は state を進めない。進めるのはここ）
function eachSpin(D, ui, env, seeds, fn) {
  for (const seed of seeds) {
    // 総合の順（total）は低い段をほとんど選ばないので、大ばくち（gamble）も混ぜて、当たりとはずれを出す
    const ai = { recruit: ['random', 'total', 'gamble'][seed % 3], place: 'random', menu: 'advised', lineup: 'fit', call: 'none' };
    const mode = seed % 3 ? 'normal' : 'easy';
    ui.app.state = D.engine.create({ seed, mode, school: D.engine.suggestSchool(seed) });
    for (let guard = 0; D.engine.actions(ui.app.state).length; guard += 1) {
      assert.ok(guard < 1000, '契約が終わらない');
      const state = ui.app.state;
      const first = D.engine.actions(state)[0];
      const next = D.engine.apply(state, D.sim.choose(state, ai)).state;
      // 偽の時計の小数（1000/7 の足し算）で「ちょうど 0.4秒」が 0.39999… にならないように、整数のミリ秒から始める
      if (first.type === 'train' || first.type === 'qualify') {
        env.now = Math.ceil(env.now) + 5000;
        ui.show(state.phase);
        advance(env, GUARD);
        fn({ seed, state, type: first.type, where: `seed ${seed}・${state.year}年目・${first.type === 'train' ? `${D.engine.view(state).train.index}回目` : '予選会'}` });
      }
      ui.app.state = next;
    }
  }
}

const hud = (view) => hudText(view, SEASONS[view.season]);
// 夏の行き先の札（おすすめから順）。春と秋はない
const cardsOf = (train) => (train.board ? train.board.places.filter((p) => p.order).sort((a, b) => a.order - b.order).map((p) => p.key) : []);
const actionOf = (train, place) => ({ type: 'train', place, menus: Object.fromEntries(train.menus.map((m) => [m.memberId, m.suggested.no])), keep: [] });
const rankValue = (v) => `${rankOf(floor(v))} ${floor(v)}`;

test('T-402 の1〜4・6と E1・E2・E5・E7：どの練習も予選会も、段の順と長さが決まりのとおりで、画面の文字はその段までの値だけ、終わると演出のない画面と同じ', () => {
  const { D, ui, env } = load();
  const seen = { open: 0, noOpen: 0, openHuge: 0, openAwake: 0, hit: 0, even: 0, miss: 0, train: 0, plain: 0, huge: 0, dopa: 0, dopaAndHuge: 0, awake: 0, three: 0, more: 0, summer: 0, third: 0, passed: 0, failed: 0, dismissed: 0, graduates: 0, injured: 0, hadDelta: 0, places: new Set() };
  const shouts = {}; // mood ごとの掛け声（画面の言葉）。同じ mood はいつも同じで、3つは違う
  eachSpin(D, ui, env, range(1, 250), ({ state, type, where }) => {
    const view0 = D.engine.view(state);
    let place = null;
    let action = { type };
    if (type === 'train') {
      // 夏は、行き先の札をいろいろに選んでから回す
      const keys = cardsOf(view0.train);
      if (keys.length) {
        place = keys[(state.year + view0.train.index) % keys.length];
        pressRadio(env, `place-${place}`);
        seen.places.add(place);
      }
      action = actionOf(view0.train, place || view0.train.board.place);
    }
    const before = env.root.childNodes[0];
    const done = D.engine.apply(state, action);
    const view1 = D.engine.view(done.state);
    const of = (t) => done.events.filter((e) => e.type === t);
    const tiers = of('reelStopped').map((e) => e.tier);
    const awakened = of('awakened');
    const big = tiers.includes('dopa') ? 'dopa' : tiers.includes('huge') ? 'huge' : null;
    // 素質が開くのは、その年の1回目の練習だけ（回す前の回の番号で決まる。イベントからは決めない）
    const first = type === 'train' && view0.train.index === 1;
    const rookies = first ? view0.members.filter((m) => m.isNew) : [];
    if (first) assert.equal(rookies.length, 3, where);
    const beats = type === 'qualify' ? ['wait'] : ['reel', ...(big ? [big] : []), ...(first ? ['open'] : []), ...(awakened.length ? ['awake'] : [])];

    const got = watch(ui, env);
    assert.deepEqual(copy(ui.app.state), copy(done.state), `${where}：エンジンへの渡し方`);
    // 段の順と長さ（E1・E2）。reel は7つの区切り
    const want = beats.flatMap((b) => Array.from({ length: STEPS[b] || 1 }, (_, k) => `${b}${k}`));
    assert.deepEqual(got.stages.map((s) => `${s.beat}${s.step}`), want, `${where}：段の順`);
    const ats = got.stages.map((s) => s.at).concat(got.end);
    const lengths = {};
    got.stages.forEach((s, k) => { lengths[s.beat] = (lengths[s.beat] || 0) + ats[k + 1] - ats[k]; });
    for (const b of beats) assert.ok(Math.abs(lengths[b] - LENGTH[b]) < 1e-6, `${where}：${b} が ${lengths[b]}`);
    // 上限（D-024・D-036 (7)）：その年の1回目は 3.6秒、そのほかは 2.4秒
    assert.ok(got.end <= (first ? 3600 : 2400) + 1e-6, `${where}：合計 ${got.end}`);
    // 5本が同じ間で止まる
    if (type === 'train') for (let k = 0; k < 7; k += 1) assert.ok(Math.abs(ats[k + 1] - ats[k] - LENGTH.reel / 7) < 1e-6, `${where}：区切り ${k} の長さ`);

    for (const s of got.stages) {
      const at = `${where}・${s.beat}${s.step}`;
      assert.deepEqual([s.attrs['data-screen'], s.attrs['data-beat'], s.attrs['data-live'], s.attrs['aria-busy']], [state.phase, s.beat, 'true', 'true'], at);
      const primary = find(s.tree, (x) => 'data-primary' in x.attrs);
      assert.equal(primary.length, 1, at);
      assert.equal(primary[0].textContent, SKIP, at);
      if (type === 'qualify') {
        // 押す前の画面から、窓の中身とボタンの文字だけが変わる（突破でも落選でも同じ文字）
        const expected = before.textContent
          .replace(`突破の見込み${view0.qualifyChance}%`, '結果は…ラインとの差を計測中')
          .replace('予選会に挑む', SKIP);
        assert.notEqual(expected, before.textContent, at);
        assert.equal(s.tree.textContent, expected, at);
        assert.equal(byClass(s.tree, 'board')[0].attrs['data-result'], 'wait', at);
        assert.equal(byClass(s.tree, 'leavers').length + byClass(s.tree, 'outcome').length + byClass(s.tree, 'notice').length, 0, at);
        continue;
      }
      const label = (key) => view0.train.reels.find((r) => r.key === key).label;
      const stopped = s.beat === 'reel' ? Math.max(0, s.step - 1) : 5;
      assert.equal(textOf(s.tree, 'hud').join(), hud(view0), at);
      assert.equal(textOf(s.tree, 'train-outcome').join(), `${view0.train.index}回目の練習中`, at);
      const reels = view0.train.reels.map((r, i) => r.label + (i < stopped ? `${of('reelStopped')[i].tierLabel}+${of('reelStopped')[i].gain.toFixed(1)}` : ''));
      assert.deepEqual(textOf(s.tree, 'reel'), reels, at);
      assert.equal(byClass(s.tree, 'spin').length, 5 - stopped, at);
      // T-639 の15・D-072：伸びの表と部員12人の行は、押す前の値だけ。伸びた数・結果の秒はまだ1つもない。夏の札・部費・突破の見込みも押す前のまま
      const sections = view0.train.sections;
      const surname = (id) => view0.members.find((m) => m.id === id).name.split(' ')[0];
      assert.equal(byClass(s.tree, 'person-gain').length + byClass(s.tree, 'side-sec').length + byClass(s.tree, 'side-from').length, 0, `${at}：結果が出ている`);
      for (const c of ['fund', 'chance', 'plan-yen', 'plan-sec', 'pick-reason']) assert.deepEqual(textOf(s.tree, c), textOf(before, c), `${at}：${c} が先に変わった`);
      const lines = find(find(s.tree, (x) => x.attrs['data-roster'] === 'growth')[0], (x) => 'data-person' in x.attrs);
      assert.equal(lines.length, view0.members.length, at);
      lines.forEach((line, i) => {
        const m = view0.members[i];
        const inner = state.members.find((x) => x.id === m.id);
        const field = (name) => find(line, (x) => x.attrs['data-field'] === name)[0].textContent;
        assert.equal(field('name'), surname(m.id), at);
        assert.equal(field('tag'), `${m.grade}年`, `${at}：出来事が先に出ている`);
        for (const x of m.abilities) assert.equal(field(x.key), `${x.rank}${x.value}`, `${at}：${m.name} ${x.key}`);
        const no = view0.train.menus.find((x) => x.memberId === m.id).suggested.no;
        const was = fit(inner.abilities, SECTIONS[no - 1]);
        assert.equal(field('aim'), `${no}区${rankOf(floor(was))}${floor(was)}`, `${at}：${m.name} の育てた区間`);
        assert.equal(find(line, (x) => x.tag === 'b').length, 0, `${at}：伸びた数が先に出ている`);
      });
      const rows = find(find(s.tree, (x) => x.attrs['data-roster'] === 'train')[0], (x) => 'data-person' in x.attrs);
      assert.equal(rows.length, view0.members.length, at);
      rows.forEach((row, i) => {
        const m = view0.members[i];
        const field = (name) => find(row, (x) => x.attrs['data-field'] === name)[0].textContent;
        const run = sections.find((x) => x.runner.memberId === m.id);
        assert.equal(field('tag'), m.injured ? '故障' : run ? `${run.no}区` : '控え', at);
        assert.equal(field('talent'), m.pace ? m.pace.label : m.read.label, `${at}：素質は open の段より前に出ない（一覧）`);
        assert.equal(field('total'), `総合${m.rank} ${m.total}`, at);
        assert.equal(field('side'), run ? `適性${rankValue(fit(state.members.find((x) => x.id === m.id).abilities, SECTIONS[run.no - 1]))}` : '—', at);
        for (const x of m.abilities) assert.equal(field(x.key), `${x.rank} ${x.value}`, `${at}：${m.name} ${x.key}`);
      });
      // 当たりの印：止まったばかりの1本か、大当たりの段の当たった窓だけ
      const hits = byClass(s.tree, 'reel').map((n) => n.attrs['data-hit'] || '-');
      assert.deepEqual(hits, tiers.map((t, i) => (s.beat === 'reel' ? (i === stopped - 1 ? t : '-') : (s.beat === 'huge' || s.beat === 'dopa') && (t === 'huge' || t === 'dopa') ? t : '-')), at);
      // 見せ場の場所：reel はまだない。そのあとは、札と一覧の上に重なる（下のものは消さない）
      const stage = byClass(s.tree, 'stage');
      const covered = byClass(s.tree, 'lower')[0].attrs['data-covered'] !== undefined;
      if (s.beat === 'reel') {
        assert.deepEqual([stage.length, covered], [0, false], at);
      } else {
        assert.deepEqual([stage.length, covered], [1, true], at);
        assert.equal(stage[0].attrs['data-stage'], s.beat, at);
        let text;
        if (s.beat === 'open') {
          // 1人ずつ：区切り k で k 人目まで開く。まだの人は「？」と見立てだけ（素質も当たり外れの印もない）
          const inner = rookies.map((r) => done.state.members.find((m) => m.id === r.id));
          const rows = find(stage[0], (x) => x.tag === 'li');
          assert.deepEqual(rows.map((n) => n.textContent),
            inner.map((m, i) => `${m.name}${i <= s.step ? PACE_LABEL[m.pace] : '？'}${READ_LABEL[m.read]}`), at);
          assert.deepEqual(rows.map((n) => n.attrs['data-mood'] || null), inner.map((m, i) => (i <= s.step ? MOOD[m.pace] : null)), at);
          // 掛け声は、いま開いた人の mood で決まる
          const title = byClass(stage[0], 'stage-title')[0];
          const mood = MOOD[inner[s.step].pace];
          assert.equal(title.attrs['data-mood'], mood, at);
          if (!shouts[mood]) shouts[mood] = title.textContent;
          assert.equal(title.textContent, shouts[mood], `${at}：同じ当たり外れで言葉が違う`);
          seen[mood] += 1;
          text = byClass(stage[0], 'stage-sub')[0].textContent + title.textContent + rows.map((n) => n.textContent).join('');
        } else if (s.beat === 'awake') {
          const shown = awakened.length > 4 ? awakened.slice(0, 3) : awakened;
          text = `${awakened.length > 1 ? `${awakened.length}人が` : ''}覚醒！` +
            shown.map((m) => `${m.name}${m.abilities.map(label).join('・')}+${m.gain}`).join('') +
            (shown.length < awakened.length ? `ほか${awakened.length - shown.length}人` : '');
        } else {
          text = `${{ huge: '特大', dopa: 'ドパ級' }[s.beat]}！全員の伸び` +
            of('reelStopped').filter((e) => e.tier === s.beat).map((e) => `${label(e.ability)} +${e.gain.toFixed(1)}`).join('');
        }
        assert.equal(stage[0].textContent, text, at);
      }
      // 夏の札：選んだ札が選ばれたまま、選べない見た目。春と秋は、札がない
      assert.equal(byClass(s.tree, 'finished').length, 0, at);
      const inputs = find(s.tree, (x) => x.tag === 'input');
      assert.deepEqual(inputs.map((n) => [n.attrs['aria-disabled'], 'disabled' in n.attrs]), inputs.map(() => ['true', false]), at);
      assert.deepEqual(inputs.filter((n) => n.checked).map((n) => n.value), place ? [place] : [], at);
    }

    // 終わったあと（E5・T-402 の2）：演出なしで出したものと1属性も違わない
    ui.show(view1.phase);
    assert.equal(got.final, dump(env.root), `${where}：最後の見た目`);
    assert.doesNotMatch(got.final, /data-beat|data-live|aria-busy|aria-disabled|data-hit|"stage|タップで飛ばす/, where);

    if (type === 'qualify') {
      seen[view1.qualifier.result.passed ? 'passed' : 'failed'] += 1;
      if (view1.qualifier.dismissed) seen.dismissed += 1;
      if (view1.qualifier.graduates) seen.graduates += 1;
      return;
    }
    seen.train += 1;
    if (first) seen.open += 1;
    else seen.noOpen += 1;
    if (first && big) seen.openHuge += 1;
    if (first && awakened.length) seen.openAwake += 1;
    if (!big && !awakened.length && !first) seen.plain += 1;
    if (big) seen[big] += 1;
    if (tiers.includes('dopa') && tiers.includes('huge')) seen.dopaAndHuge += 1;
    if (awakened.length) seen.awake += 1;
    if (awakened.length >= 3) seen.three += 1;
    if (awakened.length > 4) seen.more += 1;
    if (place) seen.summer += 1;
    if (view0.train.index === 3) seen.third += 1;
    if (of('injured').length) seen.injured += 1;
    // 押す前の画面に前の回の数（0でない伸び）が出ていた回があること（なければ、上の「−」の確かめに意味がない）
    if (view0.train.last && view0.train.last.members.some((m) => m.abilities.some((a) => a.gain > 0))) seen.hadDelta += 1;
  });
  seen.places = seen.places.size;
  assert.deepEqual(Object.keys(shouts).sort(), ['even', 'hit', 'miss']);
  assert.equal(new Set(Object.values(shouts)).size, 3, `当たりとはずれの言葉が同じ：${JSON.stringify(shouts)}`);
  assert.ok(seen.train > 3000, `${seen.train} 回`);
  assert.ok(seen.places >= 3, `押した行き先が ${seen.places} 種類`);
  // 覚醒5人以上（「ほか○人」）は、このシードの範囲ではほぼ出ない。出なければ、自己テストの多い人数の見本に任せる
  for (const [k, v] of Object.entries(seen)) if (k !== 'more') assert.ok(v > 0, `${k} の場面がない`);
});

test('T-402 の E7：あとの段の値を何に変えても、前の段の画面は1文字も1属性も変わらない（エンジンの返し方を差し替えて確かめる）', () => {
  const { D, ui, env } = load();
  const real = D.engine.apply;
  const count = { reel: 0, team: 0, wait: 0, open: 0 };
  eachSpin(D, ui, env, range(1001, 1016), ({ state, type, where }) => {
    const start = copy(state);
    const base = watch(ui, env);
    const rerun = (change) => {
      D.engine.apply = (s, a) => {
        const done = real(s, a);
        change(done.state, done.events);
        return done;
      };
      ui.app.state = copy(start);
      env.now += 5000;
      ui.show(start.phase);
      advance(env, GUARD);
      try {
        return watch(ui, env);
      } finally {
        D.engine.apply = real;
      }
    };
    const stagesOf = (got, keep) => got.stages.filter(keep).map((s) => s.dump);
    if (type === 'qualify') {
      // 突破と落選を入れ替え、秒も解任も変える
      const got = rerun((s, events) => {
        s.qualifier.passed = !s.qualifier.passed;
        s.qualifier.marginSec = -s.qualifier.marginSec + (s.qualifier.marginSec > 0 ? -7 : 7);
        s.failStreak = s.qualifier.passed ? 0 : 2;
      });
      assert.deepEqual(stagesOf(got, () => true), stagesOf(base, () => true), `${where}：待っている間に結果が出ている`);
      assert.notEqual(got.final, base.final, `${where}：書き換えが効いていない`);
      count.wait += 1;
      return;
    }
    // 1) まだ止まっていないリール：k 本目から先の役と伸びを変える（その本が止まる前の区切りは同じ）
    for (const k of [0, 2, 4]) {
      const got = rerun((s, events) => {
        s.train.last.reels.forEach((r, i) => {
          if (i >= k) Object.assign(r, { tier: 'dopa', tierLabel: 'ドパ級', gain: 44.8 });
        });
      });
      const keep = (s) => s.beat === 'reel' && s.step < k + 2;
      assert.deepEqual(stagesOf(got, keep), stagesOf(base, keep), `${where}：${k + 1}本目が止まる前に出ている`);
      count.reel += 1;
    }
    // 2) まだ開いていない素質：k 人目から先の素質を、ほかのどれに替えても、その人が開く前の段と区切りは1文字も1属性も変わらない
    if (base.stages.some((s) => s.beat === 'open')) {
      for (const k of [0, 1, 2]) {
        for (const pace of ['genius', 'early', 'lazy']) {
          const got = rerun((s, events) => {
            const swap = (m) => Object.assign(m, { pace: { key: pace, label: PACE_LABEL[pace], note: '別' }, mood: MOOD[pace] });
            s.train.last.opened.slice(k).forEach(swap);
            s.train.last.opened.slice(k).forEach((o) => { s.members.find((m) => m.id === o.memberId).pace = pace; });
            events.filter((e) => e.type === 'opened').slice(k).forEach(swap);
          });
          const keep = (s) => s.beat === 'reel' || s.beat === 'huge' || s.beat === 'dopa' || (s.beat === 'open' && s.step < k);
          assert.deepEqual(stagesOf(got, keep), stagesOf(base, keep), `${where}：${k + 1}人目が開く前に、素質が出ている`);
          count.open += 1;
        }
      }
    }
    // 3) 覚醒・故障・治った・部員と平均：覚醒より前の段には出ない
    const got = rerun((s) => {
      const m = s.members[0];
      s.train.last.awakened = s.train.last.awakened.length ? s.train.last.awakened.map((a) => Object.assign({}, a, { name: '別 人', gain: 99 })) : [{ memberId: m.id, name: m.name, abilities: ['speed', 'nerve'], gain: 99 }];
      s.train.last.injured = [{ memberId: m.id, name: m.name, outForRace: true }];
      s.train.last.recovered = [{ memberId: m.id, name: m.name }];
      s.members.forEach((x) => { for (const key of Object.keys(x.abilities)) x.abilities[key] = 99; });
    });
    const keep = (s) => s.beat !== 'awake';
    assert.deepEqual(stagesOf(got, keep), stagesOf(base, keep), `${where}：平均・見込み・知らせ・覚醒が先に出ている`);
    assert.notEqual(got.final, base.final, `${where}：書き換えが効いていない`);
    count.team += 1;
    ui.app.state = copy(start);
  });
  for (const [k, v] of Object.entries(count)) assert.ok(v > 30, `${k}: ${v}`);
});

test('T-402 の E3・E4：始まって0.4秒は何も起きない→どこを押しても飛ぶだけ→0.4秒は主ボタンが効かない→1回で進む（方針の札も同じ）', () => {
  const { D, ui, env } = load();
  const real = D.engine.apply;
  let applied = 0;
  D.engine.apply = (s, a) => real(s, a);
  const seen = { train: 0, qualify: 0 };
  let turn = 0;
  eachSpin(D, ui, env, range(2001, 2005), ({ state, type, where }) => {
    const start = copy(state);
    D.engine.apply = (s, a) => { applied += 1; return real(s, a); };
    const whole = watch(ui, env);
    const restart = () => {
      ui.app.state = copy(start);
      env.now = Math.ceil(env.now) + 5000;
      ui.show(start.phase);
      advance(env, GUARD);
      click(env, byKey(env.root, 'go'), true);
      applied = 0;
      assert.ok(ui.app.cue, where);
    };
    const keys = type === 'train' ? ['go', 'tab-menu', 'place-home', null] : ['go', null];
    const key = keys[turn % keys.length];
    turn += 1;
    const press = (k) => {
      const node = k === null ? env.root : byKey(env.root, k);
      click(env, node, true);
    };
    // 早い押し
    restart();
    let shown = dump(env.root);
    advance(env, 0);
    press(key);
    advance(env, 1);
    press(key);
    assert.ok(ui.app.cue, `${where}：早い押しで飛んだ`);
    assert.equal(applied, 0, where);
    // そのあとの押し：最後の見た目になるだけ
    advance(env, GUARD);
    press(key);
    assert.equal(ui.app.cue, null, `${where}：飛ばない`);
    assert.equal(dump(env.root), whole.final, `${where}：飛ばしたあと`);
    assert.equal(applied, 0, `${where}：飛ばすと同時に進んだ`);
    assert.equal(env.timers.length, 0, where);
    // 0.4秒は主ボタンが効かず、過ぎれば1回で進む
    advance(env, GUARD - 1);
    press('go');
    assert.equal(applied, 0, `${where}：飛ばしてすぐ進んだ`);
    advance(env, 1);
    press('go');
    assert.equal(applied, 1, `${where}：進まない`);
    // 終わるまで待っても同じ
    restart();
    // 区切りの長さ（1000/7）の足し算は端数が出るので、境目は 1 ミリ秒の幅で見る
    advance(env, whole.end + GUARD - 1);
    press('go');
    assert.equal(applied, 0, `${where}：終わってすぐ進んだ`);
    advance(env, 1.5);
    press('go');
    assert.equal(applied, 1, `${where}：待っても進まない`);
    D.engine.apply = real;
    ui.app.state = copy(start);
    seen[type] += 1;
  });
  assert.ok(seen.train > 40 && seen.qualify > 5, JSON.stringify(seen));
});

test('T-402 の E6：動きを減らす設定と click() では、段を1つも通らず、タップの数は変わらない', () => {
  const { D, ui, env } = load();
  let n = 0;
  eachSpin(D, ui, env, range(3001, 3006), ({ state, where }) => {
    const start = copy(state);
    for (const [calm, trusted] of [[true, true], [false, false]]) {
      env.calm = calm;
      ui.app.state = copy(start);
      env.now += 5000;
      ui.show(start.phase);
      advance(env, GUARD);
      click(env, byKey(env.root, 'go'), trusted);
      assert.deepEqual([ui.app.cue, env.timers.length, env.root.getAttribute('data-beat')], [null, 0, null], where);
      const shown = dump(env.root);
      ui.show(ui.app.state.phase);
      assert.equal(shown, dump(env.root), where);
    }
    env.calm = false;
    ui.app.state = copy(start);
    n += 1;
  });
  assert.ok(n > 100);
});
