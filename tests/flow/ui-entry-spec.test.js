'use strict';
// 予選会と区間エントリーの画面（T-203）のうち、ブラウザなしで確かめられる所（持ち主：qa）。
// 正は docs/game-design.md 6節・10節、docs/api.md 7節、D-008、docs/backlog.md の T-203 の完了条件。
// 画面のファイルは偽の document に読み込み、要素の木を見て、ボタンを押す。秒の見せ方は、画面の部品を使わずにここで書く。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');

const UI_FILES = ['dom.js', 'longname.js', 'parts.js', 'parts-people.js', 'parts-play.js', 'flow.js', 'samples.js', 'screen-qualifier.js', 'screen-entry.js'];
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
    vm.compileFunction(code, ['globalThis', 'document'], { filename: `src/ui/${name}` })(box, fakeDocument());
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
  const ai = { recruit: 'total', policy: 'random', lineup: 'fit', call: 'none' };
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

test('T-203 の4〜6・8・9：エントリーの秒・合計の差・適性は view.entry.fits を足したものと合い、並べた8人がエンジンに渡る', () => {
  const { D, ui } = loadUi();
  const count = D.config.race.sections ? D.config.race.sections.length : 8;
  const seen = { screens: 0, out: 0, faster: 0, slower: 0, same: 0, swaps: 0, slip: 0, noSlip: 0 };
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    walk(D, seed, (state, pick) => {
      if (state.phase !== 'entry') return;
      ui.app.state = state;
      const view = D.engine.view(state);
      const { fits, auto, sections, unavailable } = view.entry;
      const by = Object.fromEntries(view.members.map((m) => [m.id, m]));
      const local = {};
      const render = () => ui.findScreen('entry').render(local);
      const rows = (tree) => byClass(tree, 'slot').filter((n) => !('disabled' in n.attrs));
      const names = (tree) => rows(tree).map((n) => text(n, 'slot-name'));
      const sum = (ids) => ids.slice(0, count).reduce((s, id, i) => s + fits[id][i].sec, 0);
      const totalWant = (d) => `並びの合計${d ? `おまかせより ${span(d)}${d < 0 ? '速い' : '遅い'}` : 'おまかせと同じ'}`;
      // T-625：区間 i（0始まり）で、部員 id が雪なら転倒する見込み。その日の予報に雪がある4区・5区だけ（中の値から）
      const forecastOf = (i) => FORECASTS[state.sky[i < 4 ? 'out' : 'back'].forecast];
      const slipAt = (id, i) => ((i === 3 || i === 4) && forecastOf(i)[1].some(([w]) => w === '雪')
        ? slipPercent(state.members.find((m) => m.id === id).abilities.rough) : null);
      const tail = (id, i) => (slipAt(id, i) === null ? '' : `転倒 ${slipAt(id, i)}%`);
      const slipLines = (ids) => ids.slice(0, count).map((id, i) => (slipAt(id, i) === null ? '' : `雪なら転倒 ${slipAt(id, i)}%`));

      let order = [...auto, ...view.members.filter((m) => m.canRun && !auto.includes(m.id)).map((m) => m.id)];
      let tree = render();
      const all = dump(tree);
      assert.doesNotMatch(all, /おすすめ|最善|ベスト/);
      assert.ok(all.includes('晴れでふつうに走ったときの目安'));
      // T-625 の1：日ごとの見出しに、予報の型と、ありうる天候の％
      assert.deepEqual(byClass(tree, 'day').map((n) => n.textContent), [['1日目（往路）', 0], ['2日目（復路）', 4]].map(([day, i]) =>
        `${day}予報 ${forecastOf(i)[0]}${forecastOf(i)[1].map(([w, p]) => `${w}${p}%`).join('')}`), `seed ${seed}：予報`);
      assert.deepEqual(rows(tree).slice(0, count).map((n) => text(n, 'slot-slip')), slipLines(order), `seed ${seed}：雪なら転倒`);
      assert.equal(byClass(tree, 'slot-slip').length, slipLines(order).filter(Boolean).length, '4区・5区のほかには出ない');
      seen[slipLines(order).some(Boolean) ? 'slip' : 'noSlip'] += 1;
      assert.deepEqual(names(tree), order.map((id) => by[id].name));
      assert.equal(text(tree, 'desk-total'), totalWant(0));
      // T-613 の5：補欠の行は向く区間（型の名前は出さない）
      assert.deepEqual(rows(tree).slice(count).map((n) => text(n, 'slot-top')), order.slice(count).map((id) => `向く区間 ${SUITS[state.members.find((m) => m.id === id).type]}`), `seed ${seed}`);
      const out = byClass(tree, 'slot').filter((n) => 'disabled' in n.attrs);
      assert.deepEqual(out.map((n) => text(n, 'slot-name')), unavailable.map((id) => by[id].name));
      out.forEach((n) => assert.ok(!n.on.click && text(n, 'badge') === '故障'));
      seen.screens += 1;
      seen.out += unavailable.length;

      const press = (i) => { rows(tree)[i].on.click(); tree = render(); };
      for (let k = 0; k < 8; k += 1) {
        const a = pick(order.length);
        let b = pick(order.length - 1);
        if (b >= a) b += 1;
        press(a);
        // 選んだ行があるあいだの、ほかの行の「○区なら」
        const want = order.map((id, i) => {
          if (i === a) return '';
          if (a < count) return `${sections[a].name}なら${fits[id][a].rank} ${fits[id][a].value}${diff(fits[id][a].sec)}${tail(id, a)}`;
          return i < count ? `${by[order[a]].name.split(' ')[0]}なら${fits[order[a]][i].rank} ${fits[order[a]][i].value}${diff(fits[order[a]][i].sec)}${tail(order[a], i)}` : '';
        });
        assert.deepEqual(rows(tree).map((n) => text(n, 'trial')), want, `seed ${seed}：${a}行目を選んだとき`);
        assert.equal(text(tree, 'desk-name'), by[order[a]].name);
        assert.equal(byClass(tree, 'ability').map((n) => n.textContent).join(), by[order[a]].abilities.map((x) => `${x.label}${x.rank} ${x.value}`).join());
        press(b);
        if (a >= count && b >= count) {
          assert.equal(text(tree, 'desk-name'), by[order[b]].name, '補欠どうしは選び直し');
          press(b);
        } else {
          [order[a], order[b]] = [order[b], order[a]];
          seen.swaps += 1;
        }
        const d = sum(order) - sum(auto);
        if (d < 0) seen.faster += 1;
        else if (d > 0) seen.slower += 1;
        else seen.same += 1;
        assert.deepEqual(names(tree), order.map((id) => by[id].name), `seed ${seed}`);
        assert.equal(text(tree, 'desk-total'), totalWant(d), `seed ${seed}`);
        // T-625 の6：入れ替えると、4区・5区の見込みは新しい部員のもの
        assert.deepEqual(rows(tree).slice(0, count).map((n) => text(n, 'slot-slip')), slipLines(order), `seed ${seed}：入れ替えのあとの雪なら転倒`);
        // 各行の目安の秒
        assert.deepEqual(rows(tree).slice(0, count).map((n) => text(n, 'slot-sec')), order.slice(0, count).map((id, i) => diff(fits[id][i].sec)));
      }

      // 並べたとおりの8人が、1区から順に渡る
      byKey(tree, 'go').on.click();
      assert.equal(ui.app.state.phase, 'race');
      assert.deepEqual(D.engine.view(ui.app.state).race.lineup.map((x) => x.memberId), order.slice(0, count), `seed ${seed}`);

      // おまかせに戻す
      ui.app.state = state;
      tree = render();
      if (!('disabled' in byKey(tree, 'reset').attrs)) {
        byKey(tree, 'reset').on.click();
        tree = render();
        assert.deepEqual(names(tree).slice(0, count), auto.map((id) => by[id].name));
        assert.equal(text(tree, 'desk-total'), totalWant(0));
      }
    });
  }
  for (const [k, n] of Object.entries(seen)) assert.ok(n > 0, `${k} の場面がない`);
  assert.ok(seen.screens > 300, `エントリーの場面が ${seen.screens} 件しかない`);
});

test('D-008・api 7節：本番の1枚に「最善」「ベスト」の言葉がない。区間エントリーの「おまかせ」は「おすすめ」と呼ばない', () => {
  const dist = fs.readFileSync(path.join(ROOT, 'dist', 'index.html'), 'utf8');
  assert.doesNotMatch(dist, /最善|ベスト/);
  // 「おすすめ」は、3択の札（D-049）の言葉。区間エントリーの画面には使わない（おまかせは、いちばん速い並びではない。D-008）
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'src', 'ui', 'screen-entry.js'), 'utf8'), /おすすめ|parts\.picks/);
});

