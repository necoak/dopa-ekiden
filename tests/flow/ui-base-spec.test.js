'use strict';
// 画面の土台（T-201）のうち、ブラウザなしで確かめられる所（持ち主：qa）。
// 正は docs/api.md（1・2・3・8・9節）と docs/backlog.md の T-201 の完了条件。
// 画面のファイルは、偽の document に読み込む（要素の形と文字の入れ方だけを見る。見た目は e2e の担当）。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { withSvg } = require('./fake-svg.js');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');

const UI_DIR = path.join(ROOT, 'src', 'ui');
const HTML_NAME = '<b>&"\''; // 大学名に打てる HTML の文字（8文字以内）

// ---- 偽の document：作った要素の名前と、文字の入り方を残す。innerHTML などを使えば例外にする ----
function fakeDocument(tags) {
  const forbid = (node) => {
    for (const key of ['innerHTML', 'outerHTML']) {
      Object.defineProperty(node, key, { set() { throw new Error(`${key} を使った`); }, get() { throw new Error(`${key} を使った`); } });
    }
    node.insertAdjacentHTML = () => { throw new Error('insertAdjacentHTML を使った'); };
    return node;
  };
  return {
    activeElement: null,
    readyState: 'complete',
    createElement(tag) {
      tags.push(tag);
      const node = {
        tag,
        attrs: {},
        childNodes: [],
        setAttribute(k, v) { this.attrs[k] = String(v); },
        appendChild(c) { this.childNodes.push(c); return c; },
        addEventListener() {},
      };
      Object.defineProperty(node, 'textContent', {
        set(v) { node.childNodes = [{ text: String(v) }]; },
        get() { return node.childNodes.map((c) => ('text' in c ? c.text : c.textContent)).join(''); },
      });
      return forbid(node);
    },
    createTextNode: (s) => ({ text: String(s) }),
  };
}

function loadUi({ params = {}, random = Math.random } = {}) {
  const D = loadEngineFast();
  const tags = [];
  const box = { Dopa: D, scrollTo() {} };
  const math = Object.create(Math);
  math.random = random;
  for (const name of ['dom.js', 'longname.js', 'parts.js', 'flow.js', 'screen-title.js', 'screen-school.js']) {
    const code = fs.readFileSync(path.join(UI_DIR, name), 'utf8');
    vm.compileFunction(code, ['globalThis', 'document', 'Math'], { filename: `src/ui/${name}` })(box, withSvg(fakeDocument(tags)), math);
  }
  const ui = D.ui;
  ui.params = Object.assign({ screen: null, preset: null, seed: null, name: null, selftest: false, guarded: false }, params);
  // 画面の切り替えは、どの画面に何を渡したかだけを残す（描く中身は render を直に呼んで見る）
  ui.show = (name, local) => { ui.app.screen = name; ui.app.local = local || {}; };
  ui.redraw = () => {};
  return { D, ui, tags };
}

const walk = (node, visit) => {
  visit(node);
  (node.childNodes || []).forEach((c) => walk(c, visit));
};

// 1つの契約を、先頭の操作で最後まで進め、途中の state を全部返す
function states(D, seed, mode = 'normal') {
  let state = D.engine.create({ seed, mode, school: D.engine.suggestSchool(seed) });
  const out = [state];
  for (let i = 0; i < 1000; i += 1) {
    const actions = D.engine.actions(state);
    if (!actions.length) return out;
    state = D.engine.apply(state, actions[0]).state;
    out.push(state);
  }
  throw new Error('契約が終わらない');
}

// ---- docs/api.md に足した所（T-201 の完了条件9） ----

test('api 1節・3節：大学名のおまかせは流れ "school" から名前・色の順。create の空の名前も同じ名前になる', () => {
  const D = loadEngineFast();
  for (let seed = 0; seed < 300; seed += 1) {
    const rng = D.rng.stream(seed, 'school');
    const name = rng.pick(D.names.schools);
    const color = rng.pick(D.config.school.colors).key;
    assert.deepEqual(D.engine.suggestSchool(seed), { name, color }, `seed ${seed}`);
    for (const blank of ['', '  ', '　']) {
      const view = D.engine.view(D.engine.create({ seed, school: { name: blank, color: 'white' } }));
      assert.deepEqual(view.school, { name, color: 'white' }, `seed ${seed}：空の名前`);
    }
  }
});

test('api 3節：mode は省いたときと知らない値のとき normal（断らない）', () => {
  const D = loadEngineFast();
  const modeOf = (mode) => D.engine.view(D.engine.create({ seed: 1, mode })).mode.key;
  assert.equal(D.config.modes[0].key, 'normal');
  for (const mode of [undefined, null, '', 'hard', 'NORMAL', 0, {}]) assert.equal(modeOf(mode), 'normal', String(mode));
  assert.equal(modeOf('easy'), 'easy');
});

test('api 2節：race.seedRank は8で、view の seeded は「順位が seedRank 以内」と同じ', () => {
  const D = loadEngineFast();
  assert.equal(D.config.race.seedRank, 8);
  let results = 0;
  for (let seed = 1; seed <= 120; seed += 1) {
    for (const state of states(D, seed)) {
      const view = D.engine.view(state);
      if (view.phase !== 'result') continue;
      results += 1;
      const { rank, seeded } = view.result;
      assert.equal(seeded, rank <= D.config.race.seedRank, `seed ${seed}：${rank}位`);
    }
  }
  assert.ok(results > 30, `大会の結果が ${results} 件しかない`);
});

test('api 8節：名鑑の同じ id は古いほうを残し、contracts は残った id の番号まで引き上げる（どちらも broken）', () => {
  const D = loadEngineFast();
  const one = (id, name) => ({
    id, name, school: { name: '大学', color: 'white' }, mode: 'normal', type: { key: 'sprint', label: '短距離型' },
    total: 50, rank: D.config.ranks[0].rank, prizes: [{ year: 1, section: 1, time: 3600, isRecord: false }],
  });
  const read = (patch) => {
    const profile = Object.assign(D.save.emptyProfile(), patch);
    return D.save.unpack(D.save.pack({ profile, run: null }));
  };
  const ok = read({ contracts: 3, alumni: [one('c3-m001', '甲')] });
  assert.deepEqual([ok.broken, ok.profile.contracts, ok.profile.alumni.length], [false, 3, 1]);
  const dup = read({ contracts: 3, alumni: [one('c3-m001', '甲'), one('c3-m001', '乙'), one('c2-m001', '丙')] });
  assert.equal(dup.broken, true);
  assert.deepEqual(dup.profile.alumni.map((a) => a.name), ['甲', '丙']);
  const low = read({ contracts: 1, alumni: [one('c7-m002', '甲'), one('c4-m003', '乙')] });
  assert.deepEqual([low.broken, low.profile.contracts, low.profile.alumni.length], [true, 7, 2]);
  const high = read({ contracts: 9, alumni: [one('c7-m002', '甲')] });
  assert.deepEqual([high.broken, high.profile.contracts], [false, 9]);
});

test('api 9節 ?name=long：view の写しに元の名前が1つも残らず、部員は7文字・大学は8文字。state は変わらない', () => {
  const { D, ui } = loadUi({ params: { name: 'long' } });
  assert.equal(ui.longName.on(), true);
  let checked = 0;
  for (const seed of [1, 4, 8, 16, 48]) {
    for (const state of states(D, seed)) {
      const before = JSON.stringify(state);
      const plain = D.engine.view(state);
      ui.app.state = state;
      const long = ui.view();
      assert.equal(JSON.stringify(state), before);
      const people = (v) => [...v.members, ...(v.recruit ? v.recruit.candidates : []), ...(v.contract ? v.contract.alumni : [])];
      const originals = new Set([plain.school.name, ...people(plain).map((p) => p.name)]);
      const left = [];
      (function scan(value, where) {
        if (typeof value === 'string') { if (originals.has(value)) left.push(`${where}=${value}`); return; }
        if (value && typeof value === 'object') Object.entries(value).forEach(([k, v]) => scan(v, `${where}.${k}`));
      })(long, plain.phase);
      assert.deepEqual(left, [], `seed ${seed} ${plain.phase}`);
      assert.equal(Array.from(long.school.name).length, D.config.school.nameMaxLength);
      for (const p of people(long)) assert.match(p.name, /^\S{3} \S{3}$/, `seed ${seed} ${plain.phase}：${p.name}`);
      const names = long.members.map((p) => p.name);
      assert.equal(new Set(names).size, names.length);
      checked += 1;
    }
  }
  assert.ok(checked > 100, `${checked} 局面しか見ていない`);
});

// ---- 大学名の HTML の文字 ----

test('大学名の HTML の文字は、エンジンと保存を通っても変わらない', () => {
  const D = loadEngineFast();
  const state = D.engine.create({ seed: 3, school: { name: HTML_NAME, color: 'gold' } });
  assert.equal(D.engine.view(state).school.name, HTML_NAME);
  const back = D.save.unpack(D.save.pack({ profile: D.save.emptyProfile(), run: state }));
  assert.equal(back.broken, false);
  assert.equal(D.save.runView(back.run).school.name, HTML_NAME);
});

test('大学名の HTML の文字は、画面の部品にそのまま文字として入る（要素にならない）', () => {
  const { ui, tags } = loadUi();
  const node = ui.el('p', { text: HTML_NAME }, []);
  assert.equal(node.textContent, HTML_NAME);
  assert.equal(ui.el('p', {}, [HTML_NAME]).textContent, HTML_NAME);
  assert.equal(ui.parts.head({ title: HTML_NAME }).textContent, HTML_NAME);
  tags.length = 0;
  const screen = ui.findScreen('school').render({ mode: 'normal', seed: 1, name: HTML_NAME, color: 'gold', tries: 0 });
  const inputs = [];
  walk(screen, (n) => { if (n.tag === 'input' && n.attrs.type === 'text') inputs.push(n); });
  assert.equal(inputs.length, 1);
  assert.equal(inputs[0].value, HTML_NAME);
  assert.ok(!tags.includes('b'));
});

test('src/ui は、文字を HTML として読ませる書き方を使わない（大学名は人が打つ）', () => {
  const bad = [];
  for (const name of fs.readdirSync(UI_DIR).filter((f) => f.endsWith('.js'))) {
    const code = fs.readFileSync(path.join(UI_DIR, name), 'utf8').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
    const m = /innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser|createContextualFragment|srcdoc/.exec(code);
    if (m) bad.push(`${name}: ${m[0]}`);
  }
  assert.deepEqual(bad, []);
});

// 本番の走者は自作の SVG。名前空間の URL は成果物に書けないので、index.html の空の <svg> から読む。これがないと本番の画面が描けない
test('T-637：index.html に、何も出さない空の <svg id="svg"> が1つある', () => {
  const html = fs.readFileSync(path.join(ROOT, 'src', 'index.html'), 'utf8');
  assert.equal((html.match(/<svg/g) || []).length, 1);
  assert.match(html, /<svg id="svg" display="none"><\/svg>/);
});

// ---- シード、契約の始まり、画面の切り替え（T-201 の2・7） ----

test('T-201 の7：seed は school に入るたびに新しい。?seed= があればそれ', () => {
  let n = 0;
  const { ui } = loadUi({ random: () => (n += 1) / 1000 });
  ui.toSchool('normal');
  const first = ui.app.local.seed;
  ui.toSchool('normal');
  assert.notEqual(ui.app.local.seed, first);
  ui.toSchool('easy');
  assert.equal(ui.app.local.mode, 'easy');
  const fixed = loadUi({ params: { seed: '178' } }).ui;
  fixed.toSchool('normal');
  assert.equal(fixed.app.local.seed, 178);
  fixed.toSchool('normal');
  assert.equal(fixed.app.local.seed, 178);
});

test('T-201 の7：create に渡すのは seed・mode・school と、空の carry', () => {
  const { D, ui } = loadUi();
  const calls = [];
  const create = D.engine.create;
  D.engine.create = (o) => { calls.push(o); return create(o); };
  ui.create({ seed: 5, mode: 'easy', school: { name: 'あ', color: 'white' } });
  assert.deepEqual(calls, [{ seed: 5, mode: 'easy', school: { name: 'あ', color: 'white' }, carry: D.save.carry(D.save.emptyProfile()) }]);
  assert.equal(calls[0].carry.prestige, 0);
});

// T-205 で仮の play を消したあとの約束（docs/api.md 4節：phase と画面は1対1。エンジンの外の画面は title・school と、T-302 の records）。
// 画面は本番の読み込み順のとおりに全部読む
test('T-201 の2・T-205 の8：どの局面でも同じ名前の画面が出て、描ける。画面は title・school・records と8つの局面の11だけ（仮の play はない。review は D-061）', () => {
  const D = loadEngineFast();
  const tags = [];
  const box = { Dopa: D, scrollTo() {} };
  const order = JSON.parse(fs.readFileSync(path.join(UI_DIR, 'order.json'), 'utf8'));
  for (const name of order.filter((f) => !/^(selftest|testapi|boot|storage)/.test(f))) {
    const code = fs.readFileSync(path.join(UI_DIR, name), 'utf8');
    vm.compileFunction(code, ['globalThis', 'document'], { filename: `src/ui/${name}` })(box, withSvg(fakeDocument(tags)));
  }
  const ui = D.ui;
  ui.params = { screen: null, preset: null, seed: null, name: null, selftest: false, guarded: false };
  ui.show = (name, local) => { ui.app.screen = name; ui.app.local = local || {}; };
  ui.redraw = () => {};
  assert.deepEqual(ui.listScreens(), ['title', 'school', 'recruit', 'train', 'qualifier', 'entry', 'race', 'result', 'review', 'contract', 'records']);
  ui.app.state = null;
  assert.ok(ui.findScreen('records').render({}), 'records は、契約の state がなくても描ける');
  const seen = new Set();
  for (const [seed, mode] of [[2, 'normal'], [16, 'normal'], [48, 'normal'], [72, 'normal'], [3, 'easy']]) {
    for (const state of states(D, seed, mode)) {
      const phase = D.engine.view(state).phase;
      ui.app.state = state;
      ui.showState();
      assert.equal(ui.app.screen, phase, `seed ${seed}：局面 ${phase}`);
      assert.ok(ui.findScreen(ui.app.screen).render(ui.app.local), `seed ${seed}：局面 ${phase} が描けない`);
      seen.add(phase);
    }
  }
  assert.deepEqual([...seen].sort(), ['contract', 'entry', 'qualifier', 'race', 'recruit', 'result', 'review', 'train']);
});
