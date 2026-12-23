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
function walk(D, seed, mode, visit) {
  const pick = rngOf(seed);
  const ai = { recruit: 'rumor', policy: 'random', lineup: 'fit', call: 'none' };
  let state = D.engine.create({ seed, mode, school: D.engine.suggestSchool(seed) });
  for (let i = 0; i < 1000; i += 1) {
    visit(state);
    const actions = D.engine.actions(state);
    if (!actions.length) return;
    const action = seed % 2 === 0 ? D.sim.choose(state, ai) : actions[pick(actions.length)];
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
      checked += 1;
    });
  }
  assert.ok(checked > 500, `勧誘の場面が ${checked} 件しかない`);
});

test('T-202 の2・4：候補の札は view の名前・得意・★の数・言葉、いまの部員は学年・名前・得意・総合', () => {
  const { D, ui } = loadUi();
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    walk(D, seed, seed % 3 ? 'normal' : 'easy', (state) => {
      if (state.phase !== 'recruit') return;
      ui.app.state = state;
      const view = D.engine.view(state);
      const tree = ui.findScreen('recruit').render({});
      assert.equal(view.members.length, 9);
      assert.deepEqual(texts(tree, 'candidate'), view.recruit.candidates.map((c) =>
        `${c.name}得意 ${c.specialty.label}${'★'.repeat(c.stars)}${'☆'.repeat(5 - c.stars)}噂は「${c.starsLabel}」`));
      assert.deepEqual(texts(tree, 'member'), view.members.map((m) => `${m.grade}年${m.name}${m.specialty.label}${m.rank} ${m.total}`));
    });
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
          ['新しく入った3人', ...rookies.map((m) => `${m.name}得意 ${m.specialty.label}総合 ${m.rank} ${m.total}`)], where);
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
