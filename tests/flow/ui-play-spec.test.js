'use strict';
// 勧誘と練習の画面（T-202）のうち、ブラウザなしで確かめられる所（持ち主：qa）。
// 正は docs/game-design.md 3〜5節、docs/api.md 7節、docs/backlog.md の T-202 の完了条件。
// 画面のファイルは偽の document に読み込み、要素の木（タグ・属性・文字）を見る。見た目と操作は e2e の担当。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');

const UI_FILES = ['dom.js', 'longname.js', 'parts.js', 'parts-play.js', 'flow.js', 'samples.js', 'screen-recruit.js', 'screen-train.js'];
const SEEDS = 300;

// ---- 企画書から写した表 ----
// 3節の型の表：向く区間（札の向く区間。型の名前は、どの画面にも出さない）
const SUITS = { sprint: [2, 3, 6], distance: [2, 7], marathon: [7], mountain: [4], rough: [1, 5, 8] };
const TYPE_LABELS = ['短距離型', '長距離型', 'マラソン型', '山型', '悪路型'];
// 6節の区間の表の「性格」の、最初の「。」まで（区間の順）
const SHORT = ['集団走', 'エース区間', '海風のつなぎ', '峠の上り', '朝の峠の下り', '海風の平地', 'いちばん長い区間', 'アンカー'];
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
const STAKE_KEY = { 小: 'small', 中: 'mid', 大: 'big' };
const suitsText = (type) => `${SUITS[type].join('・')}区`;
const weakText = (weak, none) => `いまの弱点：${weak.map((w) => `${w.no}区（${SHORT[w.no - 1]}）`).join('・')}${none ? '今年は、弱点に合う候補がいない' : ''}`;
// 補強の区間：向く区間のうち、弱点に入っているもの（弱点の順）
const marksOf = (type, weak) => weak.filter((w) => SUITS[type].includes(w.no)).map((w) => w.no);
// 札の文字の全部：名前・総合・向く区間（性格を添える）・賭けの大きさ・見立て・素質ごとの％・補強の印
function cardText(c, weak) {
  const marks = marksOf(c.type, weak);
  const [label, stake, odds] = READS[c.read];
  return `${c.name}総合 ${totalRank(c)}向く区間${SUITS[c.type].map((no) => `${no}区${marks.includes(no) ? 'の補強' : ''}${SHORT[no - 1]}`).join('')}` +
    `賭け${stake}${label}${odds.map(([k, pct]) => `${PACES[k][0]}${pct}%`).join('')}`;
}
const RANKS = [['S', 80], ['A', 70], ['B', 60], ['C', 50], ['D', 40], ['E', 30], ['F', 20], ['G', 0]]; // 4節
// 6節の区間の表の「効く能力」（区間の順）
const SECTION_ABILITIES = [['本番力', 'スピード'], ['スピード', 'スタミナ'], ['スピード', '悪路'], ['山'], ['山', '悪路'], ['スピード', '悪路'], ['スタミナ'], ['本番力', 'スタミナ']];

// 4節：総合は5つの平均。見せるときだけ切り捨てる。中の値から、画面に出るはずの「C 58」を作る
const totalValue = (m) => Math.floor(Object.values(m.abilities).reduce((a, b) => a + b, 0) / 5);
const totalRank = (m) => `${RANKS.find(([, min]) => totalValue(m) >= min)[0]} ${totalValue(m)}`;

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
        addEventListener() {},
      };
      Object.defineProperty(node, 'textContent', {
        set(v) { node.childNodes = [{ text: String(v) }]; },
        get() { return node.childNodes.map((c) => ('text' in c ? c.text : c.textContent)).join(''); },
      });
      return node;
    },
    createTextNode: (s) => ({ text: String(s) }),
  };
}

function loadUi(more = []) {
  const D = loadEngineFast();
  const box = { Dopa: D, scrollTo() {} };
  for (const name of [...UI_FILES, ...more]) {
    const code = fs.readFileSync(path.join(ROOT, 'src', 'ui', name), 'utf8');
    vm.compileFunction(code, ['globalThis', 'document'], { filename: `src/ui/${name}` })(box, fakeDocument());
  }
  D.ui.params = { screen: null, preset: null, seed: null, name: null, selftest: false, guarded: false };
  return { D, ui: D.ui };
}

// 要素の木を、タグ・クラス・属性・値・文字の全部を含む1本の文字列にする
function dump(node) {
  if ('text' in node) return JSON.stringify(node.text);
  return `<${node.tag} ${JSON.stringify([node.className, node.value, node.checked, node.attrs])}>${node.childNodes.map(dump).join('')}</>`;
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
const rankText = (a) => `${a.rank} ${a.value !== undefined ? a.value : a.total}`;

const rngOf = (seed) => {
  let x = (seed * 2654435761 + 1) >>> 0;
  return (n) => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return Math.floor((x / 4294967296) * n);
  };
};

// 契約を最後まで進めて、途中の state を順に渡す。偶数のシードは自動プレイ（シード権の年が出やすい）、奇数はでたらめ
// choose(state)：操作を返せば、それを使う（ないときは、いつもの選び方）
function walk(D, seed, mode, visit, choose) {
  const pick = rngOf(seed);
  const ai = { recruit: 'total', policy: 'random', lineup: 'fit', call: 'none' };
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

test('T-202 の2・api 7節：候補の隠し値（能力）を変えても、勧誘の画面の文字も属性も1つも変わらない', () => {
  const { D, ui } = loadUi();
  let checked = 0;
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    walk(D, seed, seed % 3 ? 'normal' : 'easy', (state) => {
      if (state.phase !== 'recruit') return;
      const view = D.engine.view(state);
      const local = { picks: [0, 3], open: { [view.members[0].id]: true } };
      const render = (s) => {
        ui.app.state = s;
        return dump(ui.findScreen('recruit').render(local));
      };
      const before = render(state);
      // 総合は見せてよい（docs/api.md 11.1節）。総合を変えずに、5つの能力の中身だけを替える：平らにする／大きくばらす
      const shapes = {
        平ら: (mean) => [mean, mean, mean, mean, mean],
        ばらばら: (mean) => { const d = Math.min(mean - 1, 100 - mean); return [mean + d, mean - d, mean + d, mean - d, mean]; },
      };
      for (const [label, shape] of Object.entries(shapes)) {
        const other = structuredClone(state);
        other.candidates.forEach((c) => {
          const mean = D.member.total(c);
          shape(mean).forEach((v, i) => { c.abilities[Object.keys(c.abilities)[i]] = v; });
          assert.equal(Math.floor(D.member.total(c)), Math.floor(mean), '総合が変わっていない');
        });
        assert.equal(render(other), before, `seed ${seed}：能力を${label}にすると画面が変わった`);
      }
      // このテストに検出する力があること：見える値を変えれば画面が変わる
      const visible = structuredClone(state);
      const types = D.config.member.types.map((t) => t.key);
      visible.candidates[2].type = types[(types.indexOf(visible.candidates[2].type) + 1) % types.length];
      assert.notEqual(render(visible), before);
      // 素質は隠した値（企画書3節）：どの候補の素質を、どれに替えても、画面は1文字も変わらない
      for (const pace of ['genius', 'early', 'normal', 'late', 'lazy']) {
        const hidden = structuredClone(state);
        hidden.candidates.forEach((c) => (c.pace = pace));
        assert.equal(render(hidden), before, `seed ${seed}：素質を ${pace} にすると画面が変わった`);
      }
      // 見立ては見える値：変えれば画面が変わる
      const read = structuredClone(state);
      read.candidates[4].read = read.candidates[4].read === 'steady' ? 'finished' : 'steady';
      assert.notEqual(render(read), before);
      checked += 1;
    });
  }
  assert.ok(checked > 500, `勧誘の場面が ${checked} 件しかない`);
});

// 素質が開くのは最初の春の練習（企画書3節）。その前の練習の画面も、素質を替えて1文字も変わらない
test('T-610 の7：最初の練習の前の練習の画面は、新入生の素質を替えても変わらない', () => {
  const { D, ui } = loadUi();
  let checked = 0;
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    walk(D, seed, seed % 3 ? 'normal' : 'easy', (state) => {
      if (state.phase !== 'train' || state.train.done !== 0) return;
      const rookies = state.members.filter((m) => m.grade === 1);
      assert.equal(rookies.length, 3);
      const local = () => ({ open: Object.fromEntries(rookies.map((m) => [m.id, true])) });
      const render = (s) => {
        ui.app.state = s;
        return dump(ui.findScreen('train').render(local()));
      };
      const before = render(state);
      for (const pace of ['genius', 'early', 'normal', 'late', 'lazy']) {
        const other = structuredClone(state);
        other.members.filter((m) => m.grade === 1).forEach((m) => (m.pace = pace));
        assert.equal(render(other), before, `seed ${seed}：素質を ${pace} にすると画面が変わった`);
      }
      // このテストに検出する力があること：新入生の見える値を変えれば画面が変わる
      const visible = structuredClone(state);
      const types = D.config.member.types.map((t) => t.key);
      const first = visible.members.find((m) => m.grade === 1);
      first.type = types[(types.indexOf(first.type) + 1) % types.length];
      assert.notEqual(render(visible), before);
      checked += 1;
    });
  }
  assert.ok(checked > 500, `最初の練習の前の場面が ${checked} 件しかない`);
});

test('T-613 の1・3・5・6：札は名前・向く区間・総合・見立て（％と賭け）・補強の印だけで、候補の順のまま。素質の説明は1行ずつ。いまの部員は学年・名前・向く区間・素質・総合', () => {
  const { D, ui } = loadUi();
  const seen = { springs: 0, notTotalOrder: 0, marked: 0, twoMarks: 0, small: 0, mid: 0, big: 0, three: 0 };
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    walk(D, seed, seed % 3 ? 'normal' : 'easy', (state) => {
      if (state.phase !== 'recruit') return;
      ui.app.state = state;
      const view = D.engine.view(state);
      const weak = view.recruit.weak;
      const tree = ui.findScreen('recruit').render({});
      const where = `seed ${seed} ${view.year}年目`;
      assert.equal(view.members.length, 9);
      // 総合は本当の値（中の値から作る）。向く区間・％・賭けは、企画書の表から。並びは候補の順（index の順）のまま
      assert.deepEqual(texts(tree, 'candidate'), state.candidates.map((c) => cardText(c, weak)), where);
      const cards = byClass(tree, 'candidate');
      assert.deepEqual(cards.map((n) => n.attrs['data-key']), state.candidates.map((c, i) => `candidate-${i}`), where);
      cards.forEach((card, i) => {
        const c = state.candidates[i];
        const [, stake, odds] = READS[c.read];
        const marks = marksOf(c.type, weak);
        // 賭けの大きさは、券の見た目の印（data-stake）になる。印の板だけに data-mark
        assert.deepEqual(byClass(card, 'ticket').map((n) => n.attrs['data-stake']), [STAKE_KEY[stake]], where);
        assert.deepEqual(byClass(card, 'plate').filter((n) => 'data-mark' in n.attrs).map((n) => n.childNodes[0].textContent), [...marks].sort((a, b) => a - b).map((no) => `${no}区の補強`), where); // 板は区間の順
        if (marks.length) seen.marked += 1;
        if (marks.length === 2) seen.twoMarks += 1;
        if (odds.length === 3) seen.three += 1;
        seen[STAKE_KEY[stake]] += 1;
      });
      // 素質の説明：候補の見立てにありうる素質を、表の順に1行ずつ。同じ説明は画面に1回
      const keys = Object.keys(PACES).filter((k) => state.candidates.some((c) => READS[c.read][2].some(([x]) => x === k)));
      assert.deepEqual(byClass(tree, 'talent-notes').length, 1, where);
      assert.deepEqual(byClass(tree, 'talent-notes')[0].childNodes.map((n) => n.textContent), keys.map((k) => PACES[k].join('')), where);
      for (const k of keys) assert.equal(tree.textContent.split(PACES[k][1]).length, 2, `${where}：説明が2か所にある`);
      // 型の名前・空く区間・前の見せ方の字は、文字にも属性にもない。どの候補がよいかの判定も出さない
      assert.doesNotMatch(dump(tree), new RegExp(`${TYPE_LABELS.join('|')}|空く区間|★|☆|噂|得意|おすすめ|最善|ベスト|有利|不利|お得|狙い目`), where);
      // いまの部員（前の年の新入生も、もう素質が開いている）
      assert.deepEqual(texts(tree, 'member'), state.members.map((m) => `${m.grade}年${m.name}${suitsText(m.type)}${PACES[m.pace][0]}${totalRank(m)}`), where);
      const totals = state.candidates.map(totalValue);
      if (totals.some((t, i) => i && t > totals[i - 1])) seen.notTotalOrder += 1; // 総合の順に並べ替えると、上の比較が落ちる場面
      seen.springs += 1;
    });
  }
  for (const [k, n] of Object.entries(seen)) assert.ok(n > 100, `${k} が ${n} 件しかない`);
});

test('T-613 の2・10：「いまの弱点」の行は view の弱点のとおりで、印の付く候補がいない春だけ一言を足す。弱点がなければ行も印もない', () => {
  const { D, ui } = loadUi();
  const seen = { rows: [0, 0, 0], noneMarked: 0, someMarked: 0, firstYear: 0 };
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    walk(D, seed, seed % 3 ? 'normal' : 'easy', (state) => {
      if (state.phase !== 'recruit') return;
      ui.app.state = state;
      const view = D.engine.view(state);
      const weak = view.recruit.weak;
      const tree = ui.findScreen('recruit').render({});
      const where = `seed ${seed} ${view.year}年目`;
      const none = !state.candidates.some((c) => marksOf(c.type, weak).length);
      assert.deepEqual(texts(tree, 'weak'), weak.length ? [weakText(weak, none)] : [], where);
      assert.doesNotMatch(tree.textContent, /空く区間/, where);
      seen.rows[weak.length] += 1;
      if (weak.length) seen[none ? 'noneMarked' : 'someMarked'] += 1;
      if (view.year === 1 && weak.length) seen.firstYear += 1;
    });
  }
  assert.ok(seen.rows[1] > 0 && seen.rows[2] > 0 && seen.noneMarked > 0 && seen.someMarked > 0 && seen.firstYear > 0, JSON.stringify(seen));
  console.log(`弱点の行：${JSON.stringify(seen)}`);

  // view の写しで、弱点0・印なし・印2つを作る（画面が自分で数え直していないことも分かる：view のとおりに変わる）
  const state = D.engine.create({ seed: 1, mode: 'normal', school: D.engine.suggestSchool(1) });
  ui.app.state = state;
  const original = ui.view;
  const view = structuredClone(original());
  const render = () => ui.findScreen('recruit').render({});
  const ref = (no) => ({ no, name: `${no}区`, short: SHORT[no - 1] });
  try {
    ui.view = () => view;
    view.recruit.weak = [];
    view.recruit.candidates.forEach((c) => (c.marks = []));
    let tree = render();
    assert.deepEqual([byClass(tree, 'weak').length, byClass(tree, 'plate').filter((n) => 'data-mark' in n.attrs).length], [0, 0]);
    assert.doesNotMatch(tree.textContent, /いまの弱点|弱点に合う|の補強/);
    view.recruit.weak = [ref(4), ref(7)];
    tree = render();
    assert.deepEqual(texts(tree, 'weak'), ['いまの弱点：4区（峠の上り）・7区（いちばん長い区間）今年は、弱点に合う候補がいない']);
    assert.doesNotMatch(tree.textContent, /の補強/);
    view.recruit.candidates[2].sections = [ref(4), ref(7)];
    view.recruit.candidates[2].marks = [ref(4), ref(7)];
    tree = render();
    assert.deepEqual(texts(tree, 'weak'), ['いまの弱点：4区（峠の上り）・7区（いちばん長い区間）']);
    assert.deepEqual(byClass(tree, 'candidate')[2].textContent.match(/[0-9]区の補強/g), ['4区の補強', '7区の補強']);
    assert.equal((tree.textContent.match(/の補強/g) || []).length, 2, '印は marks のある札にだけ');
  } finally {
    ui.view = original;
  }
});

test('T-202 の1・5〜10：練習の画面と上の帯の数が view と合う（delta は画面に出た値の増え方とも合う）', () => {
  const { D, ui } = loadUi();
  const seen = { spins: 0, camp: 0, exempt: 0, warned: 0, out: 0, overflow: 0, twoLines: 0, opened: 0, reformed: 0, quiet: 0, done: 0, rookies: 0 };
  const shownAlready = []; // 「ほか○人」の中に、上の行にもう出ている人がいた回
  for (let seed = 1; seed <= SEEDS * 3; seed += 1) {
    let previous = null; // 直前に描いた練習の画面の平均（同じ年）
    walk(D, seed, seed % 3 ? 'normal' : 'easy', (state) => {
      const view = D.engine.view(state);
      if (view.phase !== 'train') { previous = null; return; }
      ui.app.state = state;
      const tree = ui.findScreen('train').render({});
      const t = view.train;
      const last = t.last;
      const where = `seed ${seed} ${view.year}年目 ${t.index}回目`;

      // 上の帯
      const warning = view.exempt ? 'シード権あり' : view.failStreak === 1 && view.year < 4 ? '次に予選会で落ちたら解任' : '';
      const season = { spring: '春', summer: '夏', autumn: '秋' }[view.season];
      assert.equal(byClass(tree, 'hud')[0].textContent, `${view.school.name}${season}${view.year}年目（全4年）${warning}`, where);
      if (view.exempt) seen.exempt += 1;
      if (warning.startsWith('次に')) seen.warned += 1;

      // T-403 の1：リールの下の数に覚醒の分が入っていないことを、台の帯の言葉で言う
      const kind = last && (last.camp ? '夏合宿' : `${last.index}回目の練習`);
      assert.equal(texts(tree, 'strip')[0], last ? `${kind}の結果平均の伸び（覚醒は別）` : `${view.year}年目の練習`, where);

      // リール5本
      assert.deepEqual(texts(tree, 'reel'), t.reels.map((r, i) =>
        r.label + (last ? `${last.reels[i].tierLabel}+${last.reels[i].gain.toFixed(1)}` : '？')), where);

      // 平均と総合。delta は「画面に出ていた値の増え方」と一致する
      const values = view.team.abilities.map((a) => a.value);
      if (last) {
        assert.ok(previous, `${where}：回す前の画面がない`);
        assert.deepEqual(texts(tree, 'average'), view.team.abilities.map((a, i) => `${a.rank} ${a.value}+${a.value - previous[i]}`), where);
        seen.spins += 1;
      } else {
        assert.deepEqual(texts(tree, 'average'), view.team.abilities.map((a) => `${a.rank} ${a.value}−`), where);
      }
      previous = values;
      const chance = view.exempt ? '' : `突破の見込み ${view.qualifyChance}%`;
      assert.equal(texts(tree, 'strip')[1], `チームの平均　総合 ${rankText(view.team)}${chance}`, where);
      if (!view.exempt) assert.ok(Number.isInteger(view.qualifyChance), where);

      // 知らせ
      const items = byClass(tree, 'news-line');
      const shown = items.map((n) => n.textContent);
      if (!last) {
        const rookies = view.members.filter((m) => m.isNew);
        assert.equal(t.index, 1, where);
        assert.equal(rookies.length, 3, where);
        // 素質が開く前は、素質の代わりに見立て（T-613 の5）
        assert.deepEqual(shown,
          ['新しく入った3人総合', ...rookies.map((m) => {
            const inner = state.members.find((x) => x.id === m.id);
            return `${inner.name}${suitsText(inner.type)}${READS[inner.read][0]}${totalRank(inner)}`;
          }), '1回目の練習で、3人の素質が分かる'], where);
        seen.rookies += 1;
      } else {
        // T-614 の3・7：走れない → 素質 → 改心 → 覚醒 → 故障 → 回復。走れないと素質は全員。5行に入らなければ「ほか○人」（人の数）
        const label = (key) => t.reels.find((r) => r.key === key).label;
        const member = (id) => state.members.find((m) => m.id === id);
        // 素質が開くのは、その年の1回目の結果だけ（新入生3人ぶん）
        assert.equal(last.opened.length, last.index === 1 ? 3 : 0, where);
        const top = [
          ...last.injured.filter((x) => x.outForRace).map((m) => [m.memberId, `故障${m.name}今年は走れない`]),
          ...last.opened.map((m) => [m.memberId, `素質${m.name}${READS[member(m.memberId).read][0]} → ${PACES[member(m.memberId).pace][0]}`]),
        ];
        const rest = [
          ...last.reformed.map((m) => [m.memberId, `改心${m.name}凡才になった`]),
          ...last.awakened.map((m) => [m.memberId, `覚醒${m.name}${m.abilities.map(label).join('・')} +${m.gain}`]),
          ...last.injured.filter((x) => !x.outForRace).map((m) => [m.memberId, `故障${m.name}次の練習は伸びない`]),
          ...last.recovered.map((m) => [m.memberId, `回復${m.name}けがが治った`]),
        ];
        let want = [...top, ...rest].map((x) => x[1]);
        if (!rest.length && !last.injured.some((x) => x.outForRace)) { want.push('覚醒も故障もなかった'); seen.quiet += 1; }
        if (want.length > 5) {
          const keep = 4 - top.length;
          assert.ok(keep >= 0, `${where}：走れないと素質だけで5行を超える`);
          const hidden = rest.slice(keep).map((x) => x[0]);
          const visible = [...top, ...rest.slice(0, keep)].map((x) => x[0]);
          const people = new Set(hidden);
          want = [...top, ...rest.slice(0, keep)].map((x) => x[1]).concat(`ほか${people.size}人`);
          seen.overflow += 1;
          if (people.size !== hidden.length) seen.twoLines += 1;
          if ([...people].some((id) => visible.includes(id))) shownAlready.push(where);
        }
        assert.ok(items.length <= 5, `${where}：知らせが ${items.length} 行`);
        assert.deepEqual(shown, want, where);
        seen.out += last.injured.filter((x) => x.outForRace).length;
        if (last.opened.length) seen.opened += 1;
        if (last.reformed.length) seen.reformed += 1;
      }

      // 方針と主ボタン
      const radios = find(tree, (n) => n.attrs.type === 'radio');
      const buttons = find(tree, (n) => n.tag === 'button' && 'data-primary' in n.attrs);
      assert.equal(buttons.length, 1, where);
      const plan = byClass(tree, 'plan')[0].textContent;
      if (t.done) {
        assert.equal(radios.length, 0, where);
        assert.equal(buttons[0].textContent, view.exempt ? '区間エントリーへ' : '予選会へ', where);
        assert.ok(plan.includes(`走れる部員は${view.members.filter((m) => m.canRun).length}人`), where);
        seen.done += 1;
      } else {
        assert.deepEqual(radios.filter((r) => r.checked).map((r) => r.value), [t.policy], `${where}：前回の方針が選ばれていない`);
        assert.equal(radios.length, 4, where);
        assert.equal(buttons[0].textContent, 'スピン', where);
        assert.equal(plan.startsWith('次は夏合宿よく伸びるが、故障も増える'), t.camp, where);
        assert.ok(!/1\.4倍/.test(plan), `${where}：合宿の倍率が出ている`);
        if (t.camp) seen.camp += 1;
      }
    });
  }
  for (const key of Object.keys(seen)) assert.ok(seen[key] > 0, `${key} の場面が出ていない`);
  console.log(`練習の画面：${JSON.stringify(seen)}、「ほか○人」に上の行の人も数えた回 ${shownAlready.length}：${shownAlready.slice(0, 3).join('、')}`);
});

test('T-606 の1：本番の1枚に、なくした見せ方の字（★・☆・噂・得意）がない', () => {
  const dist = fs.readFileSync(path.join(ROOT, 'dist', 'index.html'), 'utf8');
  assert.doesNotMatch(dist, /[★☆]|噂|得意/);
});

// T-613 の4・9（画面の決まり）：素質・見立て・型の言葉や％を、画面のファイルが持たない。コメントは数えない
test('T-613 の1・4：src/ui の画面のコードに、素質・見立て・型の名前と％・倍率の直書きがなく、「空く区間」もない', () => {
  const dir = path.join(ROOT, 'src', 'ui');
  const words = [...Object.values(PACES).map((p) => p[0]), ...Object.values(READS).map((r) => r[0]), ...TYPE_LABELS, '空く区間'];
  let files = 0;
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.js') && !f.startsWith('selftest'))) {
    const code = fs.readFileSync(path.join(dir, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1');
    assert.doesNotMatch(code, new RegExp(words.join('|')), name);
    assert.doesNotMatch(code, /[0-9]+%['"]|[0-9]+(\.[0-9]+)?倍|growthTimes|member\.tiers/, name);
    files += 1;
  }
  assert.ok(files > 15, `${files} ファイル`);
});

// T-613 の9：乗り換えのあいだの別名（docs/api.md 11.1節の表）を、画面が1つも読まない。view から別名を抜いても、画面が1文字も変わらない
test('T-613 の9：別名（型・specialty・stars・候補の pace・openings）を view から抜いても、どの画面も変わらない', () => {
  const { D, ui } = loadUi(['screen-qualifier.js', 'screen-entry.js', 'screen-race.js', 'screen-result.js', 'screen-contract.js']);
  let removed = 0;
  const strip = (view) => {
    const v = structuredClone(view);
    const drop = (o, keys) => keys.forEach((k) => { if (k in o) { delete o[k]; removed += 1; } });
    const aliases = ['type', 'specialty', 'stars', 'starsMax', 'starsLabel'];
    v.members.forEach((m) => drop(m, aliases));
    if (v.recruit) { v.recruit.candidates.forEach((c) => drop(c, [...aliases, 'pace'])); drop(v.recruit, ['openings']); }
    if (v.contract) v.contract.alumni.forEach((m) => drop(m, aliases));
    return v;
  };
  const real = ui.view;
  const seen = {};
  for (let seed = 1; seed <= 60; seed += 1) {
    walk(D, seed, seed % 3 ? 'normal' : 'easy', (state) => {
      ui.app.state = state;
      const screen = ui.findScreen(state.phase);
      const local = () => ({ open: Object.fromEntries(D.engine.view(state).members.map((m) => [m.id, true])) });
      ui.view = real;
      const before = dump(screen.render(local()));
      const stripped = strip(real());
      ui.view = () => stripped;
      try {
        assert.equal(dump(screen.render(local())), before, `seed ${seed}：${state.phase}`);
      } finally {
        ui.view = real;
      }
      seen[state.phase] = (seen[state.phase] || 0) + 1;
    });
  }
  // 別名は T-621 で消す。消したら、この行は要らなくなる
  assert.ok(removed > 0, '抜く別名がなかった');
  for (const phase of ['recruit', 'train', 'qualifier', 'entry', 'race', 'result', 'contract']) assert.ok(seen[phase] > 0, `${phase} を通っていない`);
});
