'use strict';
// 勧誘と練習の画面のテスト（ui-recruit-spec・ui-train-spec）で使う道具（持ち主：qa）。テストは入っていない。
// 画面のファイルは偽の document に読み込み、要素の木（タグ・属性・文字）を見る。押すと動くもの（カード・字のボタン・主ボタン）は、
// 付けられた関数を覚えておいて呼ぶ（本物の画面でも、押すとこの関数が呼ばれる）。見た目は e2e の担当。

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { withSvg } = require('./fake-svg.js');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');
const { titlesOf } = require('./titles.js');

const UI_FILES = ['dom.js', 'longname.js', 'parts.js', 'parts-people.js', 'face.js', 'parts-play.js', 'parts-choose.js', 'flow.js', 'samples.js', 'screen-recruit.js', 'screen-train.js'];

// ---- 企画書から写した表 ----
// 3節の型の表：向く区間（型の名前は、どの画面にも出さない）
const SUITS = { sprint: [2, 3, 6], distance: [2, 7], marathon: [7], mountain: [4], rough: [1, 5, 8] };
const TYPE_LABELS = ['短距離型', '長距離型', 'マラソン型', '山型', '悪路型'];
// 3節の素質の表（並びは表の順）
const PACES = {
  genius: ['天才', 'はじめから強く、まだ伸びる'], early: ['早熟', 'はじめから強いが、伸びは小さい'], normal: ['凡才', '強さも伸びも、ふつう'],
  late: ['晩成', 'はじめは弱いが、大きく化ける'], lazy: ['サボり癖', 'ほとんど伸びない'],
};
// 3節の段と見立ての表：見立ての名前・賭けの大きさ・素質の確率（素質の表の順）
const READS = {
  finished: ['完成型', '小', [['genius', 10], ['early', 90]]],
  promising: ['大器かも', '中', [['genius', 30], ['early', 70]]],
  steady: ['堅実', '小', [['normal', 100]]],
  upside: ['伸びしろ', '中', [['normal', 40], ['late', 45], ['lazy', 15]]],
  gamble: ['大ばくち', '大', [['late', 50], ['lazy', 50]]],
};
const RANKS = [['S', 80], ['A', 70], ['B', 60], ['C', 50], ['D', 40], ['E', 30], ['F', 20], ['G', 0]]; // 4節
const ABILITY_KEYS = ['speed', 'stamina', 'mountain', 'rough', 'nerve'];

const rankOf = (v) => RANKS.find(([, min]) => v >= min)[0];
const floor = (v) => Math.floor(v + 1e-9);
const rankValue = (v) => `${rankOf(floor(v))} ${floor(v)}`;
const surname = (name) => name.split(' ')[0];
// 4節：総合は5つの平均。見せるときだけ切り捨てる
const totalValue = (m) => Math.floor(Object.values(m.abilities).reduce((a, b) => a + b, 0) / 5);
const totalRank = (m) => `${RANKS.find(([, min]) => totalValue(m) >= min)[0]} ${totalValue(m)}`;

// ---- 偽の画面 ----

function fakeDocument() {
  return {
    activeElement: null,
    createElement(tag) {
      const node = {
        tag,
        attrs: {},
        childNodes: [],
        setAttribute(k, v) { this.attrs[k] = String(v); },
        appendChild(c) { this.childNodes.push(c); return c; },
        addEventListener(type, fn) { this.on[type] = fn; },
      };
      Object.defineProperty(node, 'on', { value: {}, enumerable: false });
      Object.defineProperty(node, 'textContent', {
        set(v) { node.childNodes = [{ text: String(v) }]; },
        get() { return node.childNodes.map((c) => ('text' in c ? c.text : c.textContent)).join(''); },
      });
      return node;
    },
    createTextNode: (s) => ({ text: String(s) }),
  };
}

// → { D, ui, acted: ui.act に渡った操作 }。描き直し・送り・顔の詳細は、記録するだけ（テストが自分で描き直す）
function loadUi(more = []) {
  const D = loadEngineFast();
  const box = { Dopa: D, scrollTo() {} };
  for (const name of [...UI_FILES, ...more]) {
    const code = fs.readFileSync(path.join(ROOT, 'src', 'ui', name), 'utf8');
    vm.compileFunction(code, ['globalThis', 'document'], { filename: `src/ui/${name}` })(box, withSvg(fakeDocument()));
  }
  D.ui.params = { screen: null, preset: null, seed: null, name: null, selftest: false, guarded: false };
  const acted = [];
  D.ui.redraw = () => {};
  D.ui.act = (action) => { acted.push(action); };
  D.ui.tapGuard.start = () => {};
  D.ui.profile = D.ui.profile || {};
  return { D, ui: D.ui, acted };
}

// ---- 要素の木を読む ----

// タグ・クラス・属性・値・文字の全部を含む1本の文字列
function dump(node) {
  if (node === null || node === undefined) return 'なし';
  if ('text' in node) return JSON.stringify(node.text);
  return `<${node.tag} ${JSON.stringify([node.className, node.value, node.checked, node.attrs])}>${node.childNodes.map(dump).join('')}</>`;
}
// 下から出す板（{ title, body, foot }）も、1本の文字列に
function dumpSheet(sheet) {
  if (!sheet) return 'なし';
  return JSON.stringify(sheet.title) + [].concat(sheet.body || [], sheet.foot || []).filter(Boolean).map(dump).join('');
}
const hasClass = (node, c) => (node.className || '').split(' ').includes(c);
function find(node, match, out = []) {
  if (!('text' in node)) {
    if (match(node)) out.push(node);
    node.childNodes.forEach((c) => find(c, match, out));
  }
  return out;
}
const byClass = (node, c) => find(node, (n) => hasClass(n, c));
const texts = (node, c) => byClass(node, c).map((n) => n.textContent);
const one = (node, c, where = '') => {
  const hit = byClass(node, c);
  assert.equal(hit.length, 1, `${where} .${c} が ${hit.length} 個`);
  return hit[0];
};
// 板の中身を、1つの木のように扱う
const rootOf = (sheet) => ({ tag: 'sheet', attrs: {}, childNodes: [].concat(sheet.body || [], sheet.foot || []).filter(Boolean) });
const byKey = (node, key) => {
  const hit = find(node, (n) => n.attrs['data-key'] === key);
  assert.equal(hit.length, 1, `data-key ${key} が ${hit.length} 個`);
  return hit[0];
};
const press = (node) => {
  const type = node.tag === 'input' ? 'change' : 'click';
  assert.ok(node.on && node.on[type], `押しても何も起きない：${node.tag} ${node.attrs['data-key']}`);
  node.on[type]({ type, isTrusted: false, target: node });
};
const primaryOf = (tree) => {
  const hit = find(tree, (n) => n.tag === 'button' && 'data-primary' in n.attrs);
  assert.equal(hit.length, 1, `主ボタンが ${hit.length} 個`);
  return hit[0];
};

// 「1つずつ選ぶ」の部品（D-076）：1つの選びの塊
// → { size, label, cards: [{ key, title, sub, bad, best, label, value, checked, input, node }] }
function chooseGroups(tree) {
  return byClass(tree, 'choose').map((box) => ({
    size: box.attrs['data-size'],
    label: box.attrs['aria-label'],
    cards: byClass(box, 'opt').map((node) => {
      const inputs = find(node, (n) => n.tag === 'input');
      assert.equal(inputs.length, 1);
      const input = inputs[0];
      const figure = byClass(node, 'opt-figure');
      const sub = byClass(node, 'opt-sub');
      return {
        group: input.attrs.name,
        key: input.value,
        title: find(node, (n) => hasClass(n, 'opt-title'))[0].childNodes[0].textContent,
        sub: sub.length ? sub[0].textContent : null,
        bad: sub.length ? 'data-bad' in sub[0].attrs : false,
        best: byClass(node, 'opt-best').length + byClass(node, 'opt-tag').filter((t) => t.textContent === 'おすすめ').length > 0,
        label: figure.length ? byClass(figure[0], 'opt-label')[0].textContent : null,
        value: figure.length ? find(figure[0], (n) => n.tag === 'strong')[0].textContent : null,
        figures: figure.length,
        checked: input.checked === true,
        input,
        node,
      };
    }),
  }));
}
const groupOf = (tree, group) => {
  const hit = chooseGroups(tree).filter((g) => g.cards.length && g.cards[0].group === group);
  assert.equal(hit.length, 1, `選びの塊 ${group} が ${hit.length} 個`);
  return hit[0];
};
const checkedOf = (tree, group) => {
  const hit = groupOf(tree, group).cards.filter((c) => c.checked);
  assert.equal(hit.length, 1, `${group}：選ばれているカードが ${hit.length} 枚`);
  return hit[0];
};
// 緑の帯 → { lead, from, to, notes }
function changeOf(tree, where = '') {
  const box = one(tree, 'change', where);
  const from = byClass(box, 'change-from');
  const note = byClass(box, 'change-note');
  return {
    lead: one(box, 'change-lead').textContent,
    from: from.length ? from[0].textContent : null,
    to: one(box, 'change-main').childNodes.filter((n) => n.tag === 'strong').map((n) => n.textContent).join(''),
    notes: note.length ? find(note[0], (n) => n.tag === 'span').map((n) => n.textContent) : [],
  };
}
const askOf = (tree) => byClass(tree, 'ask').map((a) => ({ q: find(a, (n) => n.tag === 'h2')[0].textContent, side: byClass(a, 'ask-side').map((n) => n.textContent)[0] || null }));

// ---- 表（parts.matrix）と、共通の選手の行（parts.roster） ----

const fieldOf = (row, name) => find(row, (n) => n.attrs['data-field'] === name);
const fieldText = (row, name) => { const hit = fieldOf(row, name); assert.equal(hit.length, 1, `項目 ${name} が ${hit.length} 個`); return hit[0].textContent; };
const listOf = (tree, roster) => { const hit = find(tree, (n) => n.attrs['data-roster'] === roster); assert.equal(hit.length, 1, `一覧 ${roster} が ${hit.length} 個`); return hit[0]; };
const rowsOf = (tree, roster) => find(listOf(tree, roster), (n) => 'data-person' in n.attrs);
const bandOf = (tree, key) => { const hit = find(tree, (n) => n.attrs['data-band'] === key); assert.equal(hit.length, 1, `段 ${key} が ${hit.length} 個`); return hit[0]; };
const bandCells = (band) => find(band, (n) => 'data-section' in n.attrs);
const rowCells = (row) => find(row, (n) => /^section-/.test(n.attrs['data-field'] || ''));
const lastText = (last) => (!last ? '—' : last.ran ? `去年${last.section.name}${last.rank ? `${last.rank}位` : ''}` : '去年 控え');
const FIELDS = ['tag', 'name', 'grade', 'talent', 'like', 'total', 'last', 'honor', 'side', 'speed', 'stamina', 'mountain', 'rough', 'nerve'];
// 共通の行（D-045・D-063）：全員が同じ項目を同じ順に持ち、state と企画書の表から作った文字と合う
function checkRoster(rows, members, seenMembers, where, extra = {}) {
  assert.equal(rows.length, members.length, `${where}：全員`);
  rows.forEach((row, i) => {
    const m = members[i];
    const v = seenMembers[i];
    assert.deepEqual(find(row, (n) => 'data-field' in n.attrs).map((n) => n.attrs['data-field']), FIELDS, `${where} ${m.name}`);
    const titles = titlesOf(m.prizes);
    assert.equal(fieldText(row, 'name'), m.name, where);
    assert.equal(fieldText(row, 'grade'), `${m.grade}年`, where);
    assert.equal(fieldText(row, 'like'), v.like ? v.like.mark : '', `${where} ${m.name}`);
    assert.equal(fieldText(row, 'total'), `総合${totalRank(m)}`, `${where} ${m.name}`);
    assert.equal(fieldText(row, 'last'), lastText(v.last), `${where} ${m.name}`);
    assert.equal(fieldText(row, 'honor'), titles.length ? `${titles[0].label}${titles.length > 1 ? `+${titles.length - 1}` : ''}` : '—', `${where} ${m.name}`);
    for (const key of ABILITY_KEYS) {
      const gain = extra.gain ? extra.gain(m, key) : 0;
      assert.equal(fieldText(row, key), `${rankValue(m.abilities[key])}${gain ? `+${gain}` : ''}`, `${where} ${m.name} ${key}`);
    }
  });
}

// ---- 通しプレイ ----

const rngOf = (seed) => {
  let x = (seed * 2654435761 + 1) >>> 0;
  return (n) => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return Math.floor((x / 4294967296) * n);
  };
};
// 契約を最後まで進めて、途中の state を順に渡す。偶数のシードは自動プレイ（シード権の年が出やすい）、奇数はでたらめ
function walk(D, seed, mode, visit, choose) {
  const pick = rngOf(seed);
  const ai = { recruit: 'total', place: 'random', menu: 'advised', lineup: 'fit', call: 'none' };
  let state = D.engine.create({ seed, mode, school: D.engine.suggestSchool(seed) });
  for (let i = 0; i < 1000; i += 1) {
    visit(state);
    const actions = D.engine.actions(state);
    if (!actions.length) return;
    const action = (choose && choose(state)) || (seed % 2 === 0 ? D.sim.choose(state, ai) : actions[pick(actions.length)]);
    state = D.engine.apply(state, action).state;
  }
  throw new Error('契約が終わらない');
}

module.exports = {
  UI_FILES, SUITS, TYPE_LABELS, PACES, READS, RANKS, ABILITY_KEYS, FIELDS, ROOT,
  rankOf, floor, rankValue, surname, totalValue, totalRank,
  loadUi, dump, dumpSheet, hasClass, find, byClass, texts, one, rootOf, byKey, press, primaryOf,
  chooseGroups, groupOf, checkedOf, changeOf, askOf,
  fieldOf, fieldText, listOf, rowsOf, bandOf, bandCells, rowCells, checkRoster, walk,
};
