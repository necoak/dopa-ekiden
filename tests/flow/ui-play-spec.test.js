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
const { titlesOf } = require('./titles.js');

const UI_FILES = ['dom.js', 'longname.js', 'parts.js', 'parts-people.js', 'parts-play.js', 'flow.js', 'samples.js', 'screen-recruit.js', 'screen-train.js'];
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
// 補強の区間：向く区間のうち、弱点に入っているもの（弱点の順）
const marksOf = (type, weak) => weak.filter((w) => SUITS[type].includes(w.no)).map((w) => w.no);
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
      // 総合は見せてよい（docs/api.md 7節）。総合を変えずに、5つの能力の中身だけを替える：平らにする／大きくばらす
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

// ---- T-639：選びの画面（D-049・D-051・D-053。docs/backlog.md「共通の選手の行」） ----

const radiosOf = (tree) => find(tree, (n) => n.attrs.type === 'radio');
const fieldOf = (row, name) => find(row, (n) => n.attrs['data-field'] === name);
const fieldText = (row, name) => { const hit = fieldOf(row, name); assert.equal(hit.length, 1, `項目 ${name} が ${hit.length} 個`); return hit[0].textContent; };
const rowsOf = (tree, roster) => find(find(tree, (n) => n.attrs['data-roster'] === roster)[0], (n) => 'data-person' in n.attrs);
const cellsOf = (tree, row) => Object.fromEntries(find(tree, (n) => n.attrs['data-row'] === row && 'data-section' in n.attrs).map((n) => [Number(n.attrs['data-section']), n.textContent]));
const weakColumns = (tree) => find(tree, (n) => hasClass(n, 'strength-no') && 'data-weak' in n.attrs).map((n) => Number(n.textContent.replace('区', '')));
const FIELDS = ['tag', 'name', 'grade', 'talent', 'total', 'suits', 'honor', 'side', 'speed', 'stamina', 'mountain', 'rough', 'nerve'];
const surname = (name) => name.split(' ')[0];
const ABILITY_KEYS = ['speed', 'stamina', 'mountain', 'rough', 'nerve'];
const rankOf = (v) => RANKS.find(([, min]) => v >= min)[0];

// 共通の行：全員が同じ13項目を同じ順に持ち、学年・名前・素質・総合・向く区間・称号・5つの能力は、state と企画書の表から作った文字と合う
function checkRoster(rows, members, where, extra) {
  assert.equal(rows.length, members.length, `${where}：全員`);
  rows.forEach((row, i) => {
    const m = members[i];
    assert.deepEqual(find(row, (n) => 'data-field' in n.attrs).map((n) => n.attrs['data-field']), FIELDS, `${where} ${m.name}`);
    const titles = titlesOf(m.prizes);
    assert.equal(fieldText(row, 'name'), m.name, where);
    assert.equal(fieldText(row, 'grade'), `${m.grade}年`, where);
    assert.equal(fieldText(row, 'total'), `総合${totalRank(m)}`, `${where} ${m.name}`);
    assert.equal(fieldText(row, 'suits'), suitsText(m.type), `${where} ${m.name}`);
    assert.equal(fieldText(row, 'honor'), titles.length ? `${titles[0].label}${titles.length > 1 ? `+${titles.length - 1}` : ''}` : '—', `${where} ${m.name}`);
    for (const key of ABILITY_KEYS) {
      const v = Math.floor(m.abilities[key] + 1e-9);
      const gain = extra.gain ? extra.gain(m, key) : 0;
      assert.equal(fieldText(row, key), `${rankOf(v)} ${v}${gain ? `+${gain}` : ''}`, `${where} ${m.name} ${key}`);
    }
  });
}

test('T-639 の2・6・7（T-613 の引き継ぎ）：案の札・戦力の表・1人ずつ選ぶ札・いまの部員の行が、view と企画書の表のとおりで、能力と素質は候補に出ない', () => {
  const { D, ui } = loadUi();
  const seen = { springs: 0, two: 0, three: 0, fill: 0, fillNext: 0, now: 0, gamble: 0, half: 0, rate: 0, idle: 0, marked: 0, titled: 0, honors2: 0, talent3: 0, small: 0, mid: 0, big: 0 };
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    walk(D, seed, seed % 3 ? 'normal' : 'easy', (state) => {
      if (state.phase !== 'recruit') return;
      ui.app.state = state;
      const view = D.engine.view(state);
      const { plans, weak, candidates, sections } = view.recruit;
      const where = `seed ${seed} ${view.year}年目`;
      const last = view.year === view.years;
      const render = (local) => ui.findScreen('recruit').render(local || {});
      const tree = render();
      assert.equal(view.members.length, 9);
      // 問いは1つ。札は2〜3枚で、はじめの1枚（おすすめ）が選ばれている。「おすすめ」は1か所
      const radios = radiosOf(tree);
      assert.deepEqual(radios.map((r) => r.value), plans.map((p) => p.key), where);
      assert.deepEqual(radios.filter((r) => r.checked).map((r) => r.value), [plans[0].key], where);
      assert.deepEqual(texts(tree, 'pick-best'), ['おすすめ'], where);
      assert.equal(texts(tree, 'question')[0], 'どの3人を取る？＝補強がいちばん効く区間', where);
      assert.equal(find(tree, (n) => n.tag === 'button' && 'data-primary' in n.attrs)[0].textContent, 'この3人を取る', where);
      // 戦力の表：8区の適性と、補強がいちばん効く区間の列。「いまの弱点」の行はない
      assert.deepEqual(cellsOf(tree, 'now'), Object.fromEntries(sections.map((x) => [x.no, `${x.runner.rank} ${x.runner.value}`])), where);
      assert.deepEqual(weakColumns(tree), weak.map((w) => w.no).sort((a, b) => a - b), where);
      assert.doesNotMatch(tree.textContent, /弱点|弱い|空く区間|来年 —|★|☆|噂|得意|最善|ベスト|有利|不利|お得|狙い目/, where);
      assert.doesNotMatch(dump(tree), new RegExp(TYPE_LABELS.join('|')), where);
      // 札：理由（D-053 の言い方）・3人の姓と向く区間・来年（正月）・契約の終わりの見込み
      const inner = (i) => state.candidates[i];
      const cards = byClass(tree, 'pick');
      plans.forEach((p, n) => {
        const sec = p.reason.section;
        const head = p.reason.key === 'fill' ? `補強したい${sec.no}区に向く子を入れる`
          : p.reason.key === 'fillNext' ? `${weak[0].no}区に向く子がいない。次に補強したい${sec.no}区に向く子を入れる`
            : p.reason.key === 'now' ? `総合の高い3人${last && !p.next.length ? '。この正月は控え' : ''}` : '大化けに賭ける';
        assert.equal(texts(cards[n], 'pick-name')[0], head, where);
        assert.deepEqual(texts(cards[n], 'trio-one'), p.picks.map((i) => surname(inner(i).name) + suitsText(inner(i).type)), where);
        const when = last ? '正月' : '来年';
        assert.equal(find(cards[n], (x) => x.attrs['data-line'] === 'next')[0].textContent,
          p.next.length ? `${when}約${p.next.map((x) => `${x.no}区${x.rank} ${x.value}`).join('')}` : `${when}3人とも控えの見込み`, where);
        const grade = 4 - view.year + 1;
        const label = grade > 1 ? `${grade}年生で` : '総合';
        const sp = p.spread;
        const want = sp ? `${label}${sp.hit.rank} ${sp.hit.value} か ${sp.miss.rank} ${sp.miss.value}${sp.percent === 50 ? '（半々）' : `（当たり${sp.percent}%）`}${surname(inner(sp.index).name)}`
          : `${label}約${p.grown.rank} ${p.grown.value}`;
        assert.equal(find(cards[n], (x) => x.attrs['data-line'] === 'grown')[0].textContent, want, where);
        if (sp) seen[sp.percent === 50 ? 'half' : 'rate'] += 1;
        if (!p.next.length) seen.idle += 1;
        seen[p.reason.key] += 1;
      });
      seen[plans.length === 2 ? 'two' : 'three'] += 1;
      // 案の段は、選んでいる案のもの
      for (const p of plans) {
        const other = render({ plan: p.key });
        assert.deepEqual(cellsOf(other, 'next'), Object.fromEntries(p.next.map((x) => [x.no, `${x.rank} ${x.value}`])), where);
        assert.deepEqual(radiosOf(other).filter((r) => r.checked).map((r) => r.value), [p.key], where);
      }
      // 案の画面には、1人ずつ選ぶ札はない。押すと6人の札（候補の順のまま）。おすすめの3人が入っている
      assert.equal(byClass(tree, 'candidate').length, 0, where);
      const single = render({ picks: plans[0].picks.slice() });
      const list = byClass(single, 'candidate');
      assert.deepEqual(list.map((n) => n.attrs['data-key']), state.candidates.map((c, i) => `candidate-${i}`), where);
      assert.deepEqual(list.map((n) => n.attrs['aria-pressed']), state.candidates.map((c, i) => String(plans[0].picks.includes(i))), where);
      list.forEach((card, i) => {
        const c = state.candidates[i];
        const [label, stake, odds] = READS[c.read];
        const marks = marksOf(c.type, weak);
        assert.equal(fieldText(card, 'name'), c.name, where);
        assert.equal(fieldText(card, 'total'), `総合${totalRank(c)}`, where);
        assert.equal(fieldText(card, 'read'), label, where);
        assert.equal(fieldText(card, 'stake'), `賭け${stake}`, where);
        assert.equal(fieldText(card, 'odds'), odds.map(([k, pct]) => `${PACES[k][0]}${pct}%`).join(''), where);
        for (let no = 1; no <= 8; no += 1) assert.equal(fieldText(card, `section-${no}`), marks.includes(no) ? '補強' : SUITS[c.type].includes(no) ? `${no}区` : '', `${where} ${c.name} ${no}区`);
        assert.equal(card.textContent, `${c.name}総合${totalRank(c)}向く${[1, 2, 3, 4, 5, 6, 7, 8].map((no) => (marks.includes(no) ? '補強' : SUITS[c.type].includes(no) ? `${no}区` : '')).join('')}${label}賭け${stake}${odds.map(([k, pct]) => `${PACES[k][0]}${pct}%`).join('')}`, `${where}：札にほかの字（能力・素質）がある`);
        if (marks.length) seen.marked += 1;
        if (odds.length === 3) seen.talent3 += 1;
        seen[STAKE_KEY[stake]] += 1;
      });
      assert.equal(radiosOf(single).length, 0, where);
      // 素質の説明：候補の見立てにありうる素質を、表の順に1行ずつ。同じ説明は画面に1回
      const keys = Object.keys(PACES).filter((k) => state.candidates.some((c) => READS[c.read][2].some(([x]) => x === k)));
      assert.deepEqual(byClass(single, 'talent-notes')[0].childNodes.map((n) => n.textContent), keys.map((k) => PACES[k].join('')), where);
      for (const k of keys) assert.equal(single.textContent.split(PACES[k][1]).length, 2, `${where}：説明が2か所にある`);
      // いまの部員9人（共通の行）。案の画面でも、1人ずつの画面でも同じ
      for (const t of [tree, single]) {
        const rows = rowsOf(t, 'members');
        checkRoster(rows, state.members, where, {});
        rows.forEach((row, i) => {
          const m = state.members[i];
          const run = sections.find((x) => x.runner.memberId === m.id);
          assert.equal(fieldText(row, 'tag'), run ? `${run.no}区` : '控え', where);
          assert.equal(fieldText(row, 'side'), run ? `適性${run.runner.rank} ${run.runner.value}` : '—', where);
          assert.equal(fieldText(row, 'talent'), PACES[m.pace][0], where);
        });
      }
      if (state.members.some((m) => m.prizes.length)) seen.titled += 1;
      if (state.members.some((m) => titlesOf(m.prizes).length > 1)) seen.honors2 += 1;
      // 区間ごとの速い3人
      assert.deepEqual(find(tree, (n) => hasClass(n, 'fits-row') && 'data-section' in n.attrs).map((n) => n.textContent),
        sections.map((x) => `${x.no}区${x.ranking.slice(0, 3).map((r) => surname(state.members.find((m) => m.id === r.memberId).name) + `${r.rank} ${r.value}`).join('')}${x.gain ? `${x.gain}秒` : '—'}`), where);
      seen.springs += 1;
    });
  }
  for (const [k, n] of Object.entries(seen)) assert.ok(n > 0, `${k} の場面がない`);
  console.log(`勧誘の画面：${JSON.stringify(seen)}`);
});

const EVENT_TAGS = [['injured', '故障'], ['reformed', '改心'], ['awakened', '覚醒'], ['recovered', '回復']];

test('T-639 の10〜14（T-202 の引き継ぎ）：練習の画面と上の帯が view と合う（リール・見込みと実際の秒・戦力の表・3枚の札・12人の行と伸び）', () => {
  const { D, ui } = loadUi();
  const seen = { spins: 0, camp: 0, exempt: 0, warned: 0, out: 0, opened: 0, reformed: 0, done: 0, weak: 0, fast: 0, faster: 0, awakened: 0, injured: 0 };
  const advised = () => null;
  for (let seed = 1; seed <= SEEDS * 3; seed += 1) {
    let previous = null; // 直前に描いた練習の画面の state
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

      // リール5本と、その下の1行
      assert.deepEqual(texts(tree, 'reel'), t.reels.map((r, i) => r.label + (last ? `${last.reels[i].tierLabel}+${last.reels[i].gain.toFixed(1)}` : '？')), where);
      const round = last && (last.camp ? '夏合宿' : `${last.index}回目の練習`);
      assert.equal(texts(tree, 'train-outcome')[0], last ? `見込み ${last.expected}秒→実際 ${last.sec}秒速くなった` : `${t.camp ? '夏合宿' : `${t.index}回目の練習`}（全3回）`, `${where} ${round}`);
      if (last && last.sec > last.expected) seen.faster += 1;

      // 戦力の表：回す前はおすすめの札の見込み、回したあとは実際に速くなった秒（並びは回す前のまま）
      const name = (id) => surname(state.members.find((m) => m.id === id).name);
      const cards = t.policies.filter((p) => p.order).sort((a, b) => a.order - b.order);
      const from = last ? last.sections : t.sections.map((x, i) => ({ no: x.no, memberId: x.runner.memberId, rank: x.runner.rank, value: x.runner.value, sec: cards[0].sections[i] }));
      assert.deepEqual(cellsOf(tree, 'fit'), Object.fromEntries(from.map((x) => [x.no, `${x.rank} ${x.value}`])), where);
      assert.deepEqual(cellsOf(tree, 'runner'), Object.fromEntries(from.map((x) => [x.no, name(x.memberId)])), where);
      assert.deepEqual(cellsOf(tree, last ? 'gain' : 'plan'), Object.fromEntries(from.map((x) => [x.no, `${x.sec}秒`])), where);
      assert.deepEqual(weakColumns(tree), t.sections.filter((x) => x.weak).map((x) => x.no), where);
      if (last) seen.spins += 1;
      if (view.qualifyChance === null) assert.equal(byClass(tree, 'chance').length, 0, where);
      else assert.equal(texts(tree, 'chance')[0], `突破 ${view.qualifyChance}%`, where);

      // 問いと札
      const radios = radiosOf(tree);
      const buttons = find(tree, (n) => n.tag === 'button' && 'data-primary' in n.attrs);
      assert.equal(buttons.length, 1, where);
      const heading = byClass(tree, 'train-ask')[0].childNodes[0].textContent;
      if (t.done) {
        assert.equal(radios.length, 0, where);
        assert.equal(heading, '今年の練習は終わり', where);
        assert.equal(buttons[0].textContent, view.exempt ? '区間エントリーへ' : '予選会へ', where);
        const lost = view.members.filter((m) => !m.canRun);
        const box = byClass(tree, 'finished')[0].textContent;
        assert.ok(box.includes(`走れる部員は${view.members.length - lost.length}人`), where);
        assert.equal(box.includes('今年は走れない'), lost.length > 0, where);
        if (lost.length) assert.ok(box.includes(lost.map((m) => surname(m.name)).join('・')), where);
        seen.done += 1;
        seen.out += lost.length;
      } else {
        assert.equal(heading, `${t.camp ? '夏合宿' : ''}${last ? '次は' : ''}どこを伸ばす？`, where);
        assert.deepEqual(radios.map((r) => r.value), cards.map((p) => p.key), `${where}：3枚（おすすめから順）`);
        assert.deepEqual(radios.filter((r) => r.checked).map((r) => r.value), [cards[0].key], `${where}：おすすめが選ばれていない`);
        assert.equal(radios.length, 3, where);
        const weak = cards[0].reason.key === 'weak' ? cards[0].reason.section : null;
        assert.deepEqual(byClass(tree, 'pick').map((n) => n.textContent),
          cards.map((p, i) => `${i ? '' : 'おすすめ'}${p.label}約${p.sec}秒速い${weak ? `${weak.no}区 ${p.sections[weak.no - 1]}秒` : ''}`), where);
        assert.equal(texts(tree, 'pick-reason')[0], `おすすめ${weak ? `補強したい${weak.no}区が速くなる` : 'いちばん速くなる'}`, where);
        assert.equal(buttons[0].textContent, `${cards[0].label}を伸ばす`, where);
        seen[weak ? 'weak' : 'fast'] += 1;
        if (t.camp) seen.camp += 1;
      }

      // 部員12人（共通の行）。回す前は素質が閉じている新入生は見立て。回したあとは伸びた数（state の増え方から数える）
      const rows = rowsOf(tree, 'train');
      const before = last && previous && previous.year === state.year ? previous : null;
      if (last) assert.ok(before, `${where}：回す前の画面がない`);
      checkRoster(rows, state.members, where, {
        gain: before && ((m, key) => Math.floor(m.abilities[key] + 1e-9) - Math.floor(before.members.find((x) => x.id === m.id).abilities[key] + 1e-9)),
      });
      rows.forEach((row, i) => {
        const m = state.members[i];
        const v = view.members[i];
        assert.equal(fieldText(row, 'talent'), m.isNew || v.pace === null ? READS[m.read][0] : PACES[m.pace][0], `${where} ${m.name}`);
        const hit = last && EVENT_TAGS.find(([k]) => last[k].some((x) => x.memberId === m.id));
        const at = from.find((x) => x.memberId === m.id);
        const tag = hit ? hit[1] : !last && v.injured ? '故障' : at ? `${at.no}区` : '控え';
        assert.equal(fieldText(row, 'tag'), tag, `${where} ${m.name}`);
        const side = last && !v.canRun ? '今年は走れない'
          : !at ? '—'
            : last ? `${at.before.rank} ${at.before.value} → ${at.rank} ${at.value}${at.sec}秒${at.sec ? '速い' : ''}` : `適性${at.rank} ${at.value}`;
        assert.equal(fieldText(row, 'side'), side, `${where} ${m.name}`);
      });
      if (last) {
        assert.equal(last.opened.length, last.index === 1 ? 3 : 0, where);
        if (last.opened.length) seen.opened += 1;
        if (last.reformed.length) seen.reformed += 1;
        if (last.awakened.length) seen.awakened += 1;
        if (last.injured.length) seen.injured += 1;
      }
      // 知らせの枠・新しく入った3人・平均の箱・倍率の文は、ない
      assert.doesNotMatch(tree.textContent, /新しく入った|チームの平均|覚醒も故障もなかった|[0-9.]+倍/, where);
      previous = state;
    }, advised);
  }
  for (const key of Object.keys(seen)) assert.ok(seen[key] > 0, `${key} の場面が出ていない`);
  console.log(`練習の画面：${JSON.stringify(seen)}`);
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

// T-613 の9 → T-621：段1の別名（型・specialty・stars・openings）は view から消えた（view に無いことは spec.test.js）。
// 画面のコードが、消えた項目を読んだままだと undefined が出るので、読んでいないことを見る。
// 前にあった「view から別名を抜いても画面が変わらない」は、抜く別名がなくなったので、この形に置きかえた
test('T-621：src/ui の画面のコードは、段1の別名（specialty・stars・openings・rumor）を読まない', () => {
  const dir = path.join(ROOT, 'src', 'ui');
  let files = 0;
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.js') && !f.startsWith('selftest'))) {
    const code = fs.readFileSync(path.join(dir, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1');
    assert.doesNotMatch(code, /\.(specialty|stars|starsMax|starsLabel|openings)\b|rumor/, name);
    files += 1;
  }
  assert.ok(files > 15, `${files} ファイル`);
});
