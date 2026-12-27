'use strict';
// 予選会と区間エントリーの画面（T-203）のうち、ブラウザなしで確かめられる所（持ち主：qa）。
// 正は docs/game-design.md 6節・10節、docs/api.md 7節、D-008、docs/backlog.md の T-203 の完了条件。
// 画面のファイルは偽の document に読み込み、要素の木を見て、ボタンを押す。秒の見せ方は、画面の部品を使わずにここで書く。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { withSvg } = require('./fake-svg.js');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');

const UI_FILES = ['dom.js', 'longname.js', 'parts.js', 'parts-people.js', 'face.js', 'parts-play.js', 'face.js', 'flow.js', 'samples.js', 'screen-qualifier.js', 'screen-entry.js'];
const SEEDS = 400;

// 企画書3節の型の表の「向く区間」（key は docs/api.md 7節・9.5節）。卒業生と補欠は、型の代わりに向く区間だけ（T-613 の5）
const SUITS = { sprint: '2・3・6区', distance: '2・7区', marathon: '7区', mountain: '4区', rough: '1・5・8区' };
// 企画書6節の予報の表（型の名前と、天候ごとの％。天候の表の順）
const FORECASTS = {
  clear: ['冬晴れ', [['晴れ', 70], ['寒い', 20], ['雨', 10]]],
  chill: ['冷え込み', [['晴れ', 30], ['寒い', 45], ['雪', 25]]],
  wet: ['雨模様', [['晴れ', 20], ['寒い', 10], ['雨', 55], ['雪', 15]]],
  snowy: ['雪雲', [['晴れ', 10], ['寒い', 25], ['雨', 15], ['雪', 50]]],
  warm: ['季節外れの陽気', [['晴れ', 35], ['暑い', 60], ['雨', 5]]],
};
// 6節「アクシデント」：雪の4区・5区。30% −（悪路 − 50）× 1.0%（2〜60%）
const slipPercent = (rough) => Math.round(Math.min(0.6, Math.max(0.02, 0.3 - (rough - 50) * 0.01)) * 100);

function fakeDocument() {
  return {
    activeElement: null,
    createElement(tag) {
      const node = {
        tag,
        attrs: {},
        on: {},
        childNodes: [],
        setAttribute(k, v) { this.attrs[k] = String(v); },
        appendChild(c) { this.childNodes.push(c); return c; },
        addEventListener(type, fn) { this.on[type] = fn; },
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
    vm.compileFunction(code, ['globalThis', 'document'], { filename: `src/ui/${name}` })(box, withSvg(fakeDocument()));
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
const text = (node, c) => byClass(node, c).map((n) => n.textContent).join('｜');
const byKey = (node, key) => find(node, (n) => n.attrs['data-key'] === key)[0];
const dump = (node) => ('text' in node ? node.text : `<${node.tag} ${node.className || ''} ${JSON.stringify(node.attrs)}>${node.childNodes.map(dump).join('')}`);

const span = (sec) => {
  const s = Math.abs(sec);
  const m = Math.floor(s / 60);
  if (!m) return `${s}秒`;
  return s % 60 ? `${m}分${s % 60}秒` : `${m}分`;
};
const diff = (sec) => `${sec < 0 ? '−' : sec > 0 ? '+' : '±'}${span(sec)}`;

const rngOf = (seed) => {
  let x = (seed * 2654435761 + 1) >>> 0;
  return (n) => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return Math.floor((x / 4294967296) * n);
  };
};

function walk(D, seed, visit) {
  const pick = rngOf(seed);
  const ai = { recruit: 'total', place: 'random', menu: 'advised', lineup: 'fit', call: 'none' };
  let state = D.engine.create({ seed, mode: seed % 3 ? 'normal' : 'easy', school: D.engine.suggestSchool(seed) });
  for (let i = 0; i < 1000; i += 1) {
    visit(state, pick);
    const actions = D.engine.actions(state);
    if (!actions.length) return;
    const action = seed % 2 === 0 ? D.sim.choose(state, ai) : actions[pick(actions.length)];
    state = D.engine.apply(state, action).state;
  }
  throw new Error('契約が終わらない');
}

test('T-203 の1〜3・api 7節：予選会の画面の秒と見込みと卒業生は view のとおり。突破ラインの点数は画面にも属性にもない', () => {
  const { D, ui } = loadUi();
  const line = String(D.config.qualifier.line);
  const seen = { before: 0, passed: 0, failed: 0, dismissed: 0, lastYear: 0, injured: 0 };
  for (let seed = 1; seed <= SEEDS * 3; seed += 1) {
    walk(D, seed, (state) => {
      if (state.phase !== 'qualifier') return;
      ui.app.state = state;
      const view = D.engine.view(state);
      const q = view.qualifier;
      const tree = ui.findScreen('qualifier').render({});
      const all = dump(tree);
      assert.ok(!all.includes(line), `seed ${seed}：突破ラインの点数 ${line} が出ている`);
      assert.doesNotMatch(all, /[0-9]点/, `seed ${seed}：点数が出ている`);
      // 突破ラインの数は小さいので、画面のほかの数と重なると見落とし・誤検知になる。目立つ数に差し替えても、画面に出ないことを見る
      const kept = D.config.qualifier.line;
      D.config.qualifier.line = 987654.5;
      try {
        assert.doesNotMatch(dump(ui.findScreen('qualifier').render({})), /98765/, `seed ${seed}：突破ラインを読んで画面に出している`);
      } finally {
        D.config.qualifier.line = kept;
      }
      assert.doesNotMatch(all, /おすすめ|最善|ベスト/);
      const primary = find(tree, (n) => 'data-primary' in n.attrs);
      assert.equal(primary.length, 1);
      assert.match(tree.childNodes.at(-1).textContent, new RegExp(`${primary[0].textContent}$`), '主ボタンがいちばん下');
      assert.ok(!('data-allow-scroll' in tree.attrs), '予選会は1画面に収める');
      assert.match(text(tree, 'board-rule'), /走れる部員のうち、総合の上位8人で競う/);
      if (view.members.some((m) => !m.canRun)) seen.injured += 1;
      if (!q.done) {
        seen.before += 1;
        assert.equal(text(tree, 'board-window'), `突破の見込み${view.qualifyChance}%`);
        assert.equal(primary[0].textContent, '予選会に挑む');
      } else {
        const r = q.result;
        assert.equal(r.passed, r.marginSec > 0);
        assert.equal(text(tree, 'board-window'), r.passed ? `突破！ラインより ${span(r.marginSec)}速い` : `落選突破ラインまで あと${span(r.marginSec)}`);
        const want = r.passed ? '区間エントリーへ' : q.dismissed || q.isLastYear ? '契約の判定へ' : '来年の春へ';
        assert.equal(primary[0].textContent, want, `seed ${seed}`);
        if (r.passed) seen.passed += 1;
        else {
          seen.failed += 1;
          if (q.dismissed) seen.dismissed += 1;
          if (q.isLastYear) seen.lastYear += 1;
          const fourth = view.members.filter((m) => m.grade === 4);
          assert.equal(fourth.length, 3);
          const leavers = byClass(tree, 'leavers')[0].childNodes.map((n) => n.textContent);
          assert.deepEqual(leavers, fourth.map((m) => `${m.name}${SUITS[state.members.find((x) => x.id === m.id).type]}向き総合 ${m.rank} ${m.total}`));
          assert.equal(all.includes('2年続けて落ちたため、解任'), q.dismissed);
        }
      }
      // 「走れる部員（○人）」の数と、一覧の中の故障の数
      if (!q.graduates) {
        const able = view.members.filter((m) => m.canRun).length;
        const out = view.members.length - able;
        // 見出しの人数は、下に並ぶ中身（走れる部員と故障）と合う
        assert.deepEqual(find(tree, (n) => n.tag === 'h2').map((n) => n.textContent), [`走れる部員（${able}人）${out ? `と故障（${out}人）` : ''}`], `seed ${seed}`);
        assert.equal(byClass(tree, 'squad-out').length, out);
        assert.equal(find(tree, (n) => n.tag === 'li').length, view.members.length);
        assert.ok(able >= 8 && out <= 4);
      }
    });
  }
  for (const [k, n] of Object.entries(seen)) assert.ok(n > 0, `${k} の場面がない`);
});

// 企画書6節の区間ごとに効く能力
const MIX = [['nerve', 'speed'], ['speed', 'stamina'], ['speed', 'rough'], ['mountain'], ['mountain', 'rough'], ['speed', 'rough'], ['stamina'], ['nerve', 'stamina']];

test('T-642 の1〜3：区間エントリーは、いちばん速い並びで始まり、全員に5つの能力（走る区間のものを強調）。1人を押すと、ほかの全員に入れ替えたときの差。全員が遅くなるなら印なし', () => {
  const { D, ui } = loadUi();
  const count = 8;
  const seen = { screens: 0, out: 0, faster: 0, slower: 0, swaps: 0, slip: 0, allSlower: 0, someFaster: 0, bench: 0 };
  const bad = []; // 条件3の「全員が遅くなるなら、印なし」を破った場面
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    walk(D, seed, (state, pick) => {
      if (state.phase !== 'entry') return;
      ui.app.state = state;
      const view = D.engine.view(state);
      const { fits, best, sections, unavailable } = view.entry;
      const by = Object.fromEntries(view.members.map((m) => [m.id, m]));
      const local = {};
      const render = () => ui.findScreen('entry').render(local);
      let tree = render();
      let order = [...best, ...view.members.filter((m) => m.canRun && !best.includes(m.id)).map((m) => m.id)];
      const personRows = () => find(tree, (n) => n.tag === 'div' && (n.className || '') === 'person');
      const rows = () => order.map((id, i) => personRows().find((row) => byKey(row, `slot-${i}`)));
      const field = (row, key) => find(row, (n) => n.attrs['data-field'] === key)[0];
      const marks = (row) => find(row, (n) => 'data-mark' in n.attrs && String(n.attrs['data-mark']) !== 'false').map((n) => n.attrs['data-field']).sort();
      const sum = (ids) => ids.slice(0, count).reduce((t, id, i) => t + fits[id][i].sec, 0);
      const slipLines = () => order.slice(0, count).map((id, i) => (fits[id][i].slip === null ? '' : `雪なら転倒 ${fits[id][i].slip}%`)).filter(Boolean).join('｜');
      const check = (where) => {
        assert.equal(find(tree, (n) => n.tag === 'h2')[0].textContent, order.slice(0, count).join() === best.join() ? 'いちばん速い並びにしてある' : '自分で替えた並び', where);
        rows().forEach((row, i) => {
          const m = by[order[i]];
          assert.equal(field(row, 'name').textContent, m.name, `${where}：${i}行目`);
          // 全員に5つの能力
          assert.deepEqual(m.abilities.map((a) => field(row, a.key).textContent), m.abilities.map((a) => `${a.rank} ${a.value}`), `${where}：${m.name} の能力`);
        });
        assert.equal(text(tree, 'slip-note'), slipLines(), where);
      };
      check(`seed ${seed}：はじめ`);
      rows().forEach((row, i) => {
        assert.deepEqual(marks(row), i < count ? [...MIX[i]].sort() : [], `seed ${seed}：${i}行目の強調`);
        if (i < count) assert.equal(field(row, 'side').textContent, diff(fits[order[i]][i].sec), `seed ${seed}`);
      });
      assert.ok(byClass(tree, 'lead')[0].textContent.includes('予報'), `seed ${seed}`);
      assert.doesNotMatch(dump(tree), /最善|ベスト/);
      // 故障の部員も、全員に能力
      const hurt = personRows().filter((row) => !find(row, (n) => /^slot-/.test(n.attrs['data-key'] || '')).length);
      assert.equal(hurt.length, unavailable.length, `seed ${seed}`);
      for (const row of hurt) {
        const m = view.members.find((x) => x.name === field(row, 'name').textContent);
        assert.deepEqual(m.abilities.map((a) => field(row, a.key).textContent), m.abilities.map((a) => `${a.rank} ${a.value}`));
        assert.equal(field(row, 'side').textContent, '—');
      }
      seen.screens += 1;
      seen.out += unavailable.length;

      const press = (i) => { byKey(tree, `slot-${i}`).on.click(); tree = render(); };
      for (let k = 0; k < 4; k += 1) {
        const a = pick(order.length);
        let b = pick(order.length - 1);
        if (b >= a) b += 1;
        press(a);
        const where = `seed ${seed}：${a}行目を選んだとき`;
        const changed = order.slice(0, count).join() !== best.join();
        const diffs = order.map((id, i) => {
          if (i === a || (i >= count && a >= count)) return null;
          const next = order.slice();
          [next[a], next[i]] = [next[i], next[a]];
          const d = sum(next) - sum(order);
          return changed ? d : Math.max(d, 0);
        });
        const least = Math.min(...diffs.filter((d) => d !== null));
        rows().forEach((row, i) => {
          if (a < count) assert.deepEqual(marks(row), [...MIX[a]].sort(), `${where}：${i}行目の強調`);
          if (i === a) return assert.equal(field(row, 'side').textContent, '選択中', where);
          const d = diffs[i];
          const slip = d !== null && a < count ? fits[order[i]][a].slip : null;
          assert.equal(field(row, 'side').textContent, d === null ? '—' : `${slip === null ? '' : `${slip}%`}${d ? `${span(d)}${d < 0 ? '速い' : 'おそい'}` : '同じ速さ'}`, `${where}：${i}行目`);
          const marked = byClass(row, 'best-chip').length > 0;
          if (least <= 0) assert.equal(marked, d === least, `${where}：${i}行目の印`);
          else if (marked) bad.push(`seed ${seed}・${state.year}年目・${a}行目（いちばんよい相手でも ${least}秒おそい）`);
        });
        if (least > 0) seen.allSlower += 1; else seen.someFaster += 1;
        press(b);
        if (a >= count && b >= count) {
          seen.bench += 1;
          press(b);
        } else {
          [order[a], order[b]] = [order[b], order[a]];
          seen.swaps += 1;
        }
        check(`seed ${seed}：入れ替えのあと`);
        const d = sum(order) - sum(best);
        const changedNow = order.slice(0, count).join() !== best.join();
        assert.equal(text(tree, 'desk-diff'), changedNow ? (d > 0 ? `${span(d)}おそくなる` : 'はじめと同じ速さ') : '', `seed ${seed}`);
        assert.equal(Boolean(byKey(tree, 'reset')), changedNow, `seed ${seed}：戻すボタン`);
        if (changedNow) seen.slower += 1;
        if (slipLines()) seen.slip += 1;
      }

      // 並べたとおりの8人が、1区から順に渡る
      byKey(tree, 'go').on.click();
      assert.equal(ui.app.state.phase, 'race');
      assert.deepEqual(D.engine.view(ui.app.state).race.lineup.map((x) => x.memberId), order.slice(0, count), `seed ${seed}`);

      // いちばん速い並びに戻す
      ui.app.state = state;
      tree = render();
      if (byKey(tree, 'reset')) {
        byKey(tree, 'reset').on.click();
        tree = render();
        order = [...best, ...view.members.filter((m) => m.canRun && !best.includes(m.id)).map((m) => m.id)];
        check(`seed ${seed}：戻したあと`);
      }
    });
  }
  delete seen.faster;
  for (const [k, n] of Object.entries(seen)) assert.ok(n > 0, `${k} の場面がない`);
  assert.ok(seen.screens > 300, `エントリーの場面が ${seen.screens} 件しかない`);
  assert.deepEqual(bad.slice(0, 3), [], `条件3「全員が遅くなるなら、印なし」を破った場面が ${bad.length} 件（全員が遅くなる選び方は ${seen.allSlower} 件）`);
});

test('D-008・api 7節：本番の1枚に「最善」「ベスト」の言葉がない。区間エントリーの「おまかせ」は「おすすめ」と呼ばない', () => {
  const dist = fs.readFileSync(path.join(ROOT, 'dist', 'index.html'), 'utf8');
  assert.doesNotMatch(dist, /最善|ベスト/);
  // 「おすすめ」は、3択の札（D-049）の言葉。区間エントリーの画面には使わない（おまかせは、いちばん速い並びではない。D-008）
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'src', 'ui', 'screen-entry.js'), 'utf8'), /おすすめ|parts\.picks/);
});

