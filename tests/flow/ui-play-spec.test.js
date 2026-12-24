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
// 3節の型の表：名前と、初期値に足す能力（札に添える「高い能力」）。key は docs/api.md 11.1節
const TYPES = {
  sprint: ['短距離型', ['スピード']],
  distance: ['長距離型', ['スピード', 'スタミナ']],
  marathon: ['マラソン型', ['スタミナ']],
  mountain: ['山型', ['山']],
  rough: ['悪路型', ['悪路', '本番力']],
};
// いまの札が出す伸び方は、乗り換えのあいだの別名（docs/api.md 11.1節）：段から決めた値（高い＝早熟、ふつう＝凡才、低い＝晩成）で、本当の素質ではない。
// 名前と説明は、企画書3節の素質の表。T-613 で札を作り直したら、ここも写し直す
const PACES = { early: ['早熟', 'はじめから強いが、伸びは小さい'], normal: ['凡才', '強さも伸びも、ふつう'], late: ['晩成', 'はじめは弱いが、大きく化ける'] };
const OLD_PACE_OF_READ = { finished: 'early', promising: 'early', steady: 'normal', upside: 'late', gamble: 'late' }; // 3節の段と見立ての表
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

function loadUi() {
  const D = loadEngineFast();
  const box = { Dopa: D, scrollTo() {} };
  for (const name of UI_FILES) {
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
      // 見立ての段が変われば、札の別名の伸び方は変わる
      const read = structuredClone(state);
      read.candidates[4].read = OLD_PACE_OF_READ[read.candidates[4].read] === 'normal' ? 'finished' : 'steady';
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

test('T-606 の1・2・6、T-202 の4：札は名前・伸び方・総合・型（高い能力）だけで候補の順のまま。伸び方の意味は1か所に1行。いまの部員は学年・名前・型・総合', () => {
  const { D, ui } = loadUi();
  const seen = { springs: 0, notTotalOrder: 0, early: 0, normal: 0, late: 0 };
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    walk(D, seed, seed % 3 ? 'normal' : 'easy', (state) => {
      if (state.phase !== 'recruit') return;
      ui.app.state = state;
      const view = D.engine.view(state);
      const tree = ui.findScreen('recruit').render({});
      const where = `seed ${seed} ${view.year}年目`;
      assert.equal(view.members.length, 9);
      // 型・総合は本当の値（中の値から作る）。伸び方は段から（素質ではない）。並びは候補の順（index の順）のまま
      assert.deepEqual(texts(tree, 'candidate'), state.candidates.map((c) =>
        `${c.name}${PACES[OLD_PACE_OF_READ[c.read]][0]}${totalRank(c)}${TYPES[c.type][0]}（${TYPES[c.type][1].join('・')}）`), where);
      assert.deepEqual(byClass(tree, 'candidate').map((n) => n.attrs['data-key']), state.candidates.map((c, i) => `candidate-${i}`), where);
      // 伸び方の意味：候補にいる伸び方を1行ずつ。文は view の note のまま
      const notes = {};
      view.recruit.candidates.forEach((c) => { notes[c.pace.key] = c.pace.note; });
      assert.deepEqual(texts(tree, 'pace-notes').length, 1, where);
      assert.deepEqual(byClass(tree, 'pace-notes')[0].childNodes.map((n) => n.textContent).sort(),
        Object.keys(notes).map((k) => PACES[k].join('')).sort(), where);
      for (const [k, note] of Object.entries(notes)) assert.equal(note, PACES[k][1], `${where}：${k} の説明は、素質の表の文`);
      for (const note of Object.values(notes)) assert.equal(tree.textContent.split(note).length, 2, `${where}：説明が2か所にある`);
      // よしあしの判定は出さない。前の見せ方の字もない
      assert.doesNotMatch(dump(tree), /おすすめ|最善|ベスト|有利|不利|お得|狙い目|★|☆|噂|得意|天才|サボり/, where);
      assert.deepEqual(texts(tree, 'member'), state.members.map((m) => `${m.grade}年${m.name}${TYPES[m.type][0]}${totalRank(m)}`), where);
      const totals = state.candidates.map(totalValue);
      if (totals.some((t, i) => i && t > totals[i - 1])) seen.notTotalOrder += 1; // 総合の順に並べ替えると、上の比較が落ちる場面
      seen.springs += 1;
      for (const k of Object.keys(notes)) seen[k] += 1;
    });
  }
  for (const [k, n] of Object.entries(seen)) assert.ok(n > 100, `${k} が ${n} 件しかない`);
});

test('T-606 の3・7：「空く区間」の行は、去年の正月に4年生が走った区間のとおり。1年目と、走らなかった年は出ない', () => {
  const { D, ui } = loadUi();
  const seen = { first: 0, notRan: 0, rows: [0, 0, 0, 0] };
  // 走らせる4年生の人数をシードごとに 0〜3 にした並びを、区間に置く（おまかせのままだと、4年生はほぼ全員走る）
  const fewSeniors = (seed) => (state) => {
    if (state.phase !== 'entry') return null;
    const view = D.engine.view(state);
    const able = view.members.filter((m) => m.canRun);
    const seniors = able.filter((m) => m.grade === 4);
    const rest = able.filter((m) => m.grade !== 4);
    const lineup = [...seniors.slice(0, seed % 4), ...rest, ...seniors.slice(seed % 4)].slice(0, 8).map((m) => m.id);
    return { type: 'enter', lineup: seed % 8 < 4 ? lineup.reverse() : lineup };
  };
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    let last = null; // 今年の正月に4年生が走った区間（走っていなければ null）
    walk(D, seed, seed % 3 ? 'normal' : 'easy', (state) => {
      if (state.phase === 'race') {
        const view = D.engine.view(state);
        const grade = Object.fromEntries(view.members.map((m) => [m.id, m.grade]));
        last = view.race.lineup.flatMap((x, i) => (grade[x.memberId] === 4 ? [`${i + 1}区（${SECTION_ABILITIES[i].join('・')}）`] : []));
        return;
      }
      if (state.phase !== 'recruit') return;
      ui.app.state = state;
      const tree = ui.findScreen('recruit').render({});
      const year = D.engine.view(state).year;
      assert.deepEqual(texts(tree, 'openings'), last && last.length ? [`空く区間：${last.join('・')}`] : [], `seed ${seed} ${year}年目`);
      if (year === 1) seen.first += 1;
      else if (!last) seen.notRan += 1;
      else seen.rows[last.length] += 1;
      last = null;
    }, fewSeniors(seed));
  }
  // 0つ（走ったが4年生はいない）から3つまで、全部の場面を通る
  assert.ok(seen.first > 0 && seen.notRan > 0 && seen.rows.every((n) => n > 0), JSON.stringify(seen));

  // null と []（api.md 11.1節）は、view の写しでも描く。行そのものがない
  const state = D.engine.create({ seed: 1, mode: 'normal', school: D.engine.suggestSchool(1) });
  ui.app.state = state;
  const original = ui.view;
  const view = structuredClone(original());
  try {
    ui.view = () => view;
    for (const openings of [null, []]) {
      view.recruit.openings = openings;
      const tree = ui.findScreen('recruit').render({});
      assert.equal(byClass(tree, 'openings').length, 0, JSON.stringify(openings));
      assert.doesNotMatch(tree.textContent, /空く区間/);
    }
  } finally {
    ui.view = original;
  }
});

test('T-202 の1・5〜10：練習の画面と上の帯の数が view と合う（delta は画面に出た値の増え方とも合う）', () => {
  const { D, ui } = loadUi();
  const seen = { spins: 0, camp: 0, exempt: 0, warned: 0, out: 0, overflow: 0, overflowTwice: 0, done: 0, rookies: 0 };
  const overflowExamples = [];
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
      if (!last) {
        const rookies = view.members.filter((m) => m.isNew);
        assert.equal(t.index, 1, where);
        assert.equal(rookies.length, 3, where);
        assert.deepEqual(items.map((n) => n.textContent),
          ['新しく入った3人', ...rookies.map((m) => {
            const inner = state.members.find((x) => x.id === m.id);
            return `${inner.name}${TYPES[inner.type][0]}総合 ${totalRank(inner)}`;
          })], where);
        seen.rookies += 1;
      } else {
        assert.ok(items.length <= 5, `${where}：知らせが ${items.length} 行`);
        const shown = items.map((n) => n.textContent);
        for (const m of last.injured.filter((x) => x.outForRace)) {
          assert.ok(shown.includes(`故障${m.name}今年は走れない`), `${where}：${m.name} の「今年は走れない」がない`);
          seen.out += 1;
        }
        const total = last.awakened.length + last.injured.length + last.recovered.length;
        const more = shown.find((s) => s.startsWith('ほか'));
        if (more) {
          const hidden = total - (items.length - 1);
          assert.equal(more, `ほか${hidden}人`, where);
          seen.overflow += 1;
          // 「ほか○人」は行の数。同じ人が覚醒と故障の2行になっていると、人数より多く出る
          const nameOf = (e) => e.name;
          const all = [...last.injured.filter((x) => x.outForRace), ...last.awakened, ...last.injured.filter((x) => !x.outForRace), ...last.recovered].map(nameOf);
          const hiddenNames = all.slice(items.length - 1);
          if (new Set(hiddenNames).size !== hiddenNames.length) {
            seen.overflowTwice += 1;
            if (overflowExamples.length < 3) overflowExamples.push(where);
          }
        } else if (total) {
          assert.equal(items.length, total, where);
        } else {
          assert.deepEqual(shown, ['覚醒も故障もなかった'], where);
        }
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
  for (const key of ['spins', 'camp', 'exempt', 'warned', 'out', 'done', 'rookies']) assert.ok(seen[key] > 0, `${key} の場面が出ていない`);
  console.log(`練習の画面：${JSON.stringify(seen)} ${overflowExamples.join('、')}`);
});

test('T-606 の1：本番の1枚に、なくした見せ方の字（★・☆・噂・得意）がない', () => {
  const dist = fs.readFileSync(path.join(ROOT, 'dist', 'index.html'), 'utf8');
  assert.doesNotMatch(dist, /[★☆]|噂|得意/);
});
