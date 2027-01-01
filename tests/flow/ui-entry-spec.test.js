'use strict';
// 予選会と区間エントリーの画面（T-203・T-642）のうち、ブラウザなしで確かめられる所（持ち主：qa）。
// 正は docs/game-design.md 6節・10節（1つずつ選ぶ）、docs/api.md 7節・11.7節、D-008・D-059・D-061・D-076・D-077、docs/backlog.md の T-203 の完了条件。
// 画面のファイルは偽の document に読み込み、要素の木を見て、ボタンを押す。秒の見せ方は、画面の部品を使わずにここで書く。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { withSvg } = require('./fake-svg.js');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');

const UI_FILES = ['dom.js', 'longname.js', 'parts.js', 'parts-people.js', 'face.js', 'parts-play.js', 'parts-choose.js', 'flow.js', 'samples.js', 'screen-qualifier.js', 'screen-entry.js'];
const SEEDS = 400; // 区間エントリー。予選会は、10年の契約で、4年で1200契約のときと同じくらいの場面（480契約）を見る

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
  D.ui.profile = D.ui.profile || {};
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
  for (let seed = 1; seed <= SEEDS * 1.2; seed += 1) {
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
        const want = r.passed ? '区間エントリーへ' : q.isLastYear ? '監督のまとめへ' : '契約更新へ'; // 解任も、契約更新の画面で告げる（api 11.7節）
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
          assert.equal(all.includes(`${view.failStreak}年続けて落ちたため、解任`), q.dismissed);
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

test('T-642・D-059・D-076：区間エントリーは、いちばん速い並びで始まり、区間のカードに区間の力。カードを押すと全員から選べて、帯が全体の損得を言い、全員の能力の板には5つの能力（走る区間のものを強調）', () => {
  const { D, ui } = loadUi();
  const count = 8;
  const seen = { screens: 0, out: 0, slower: 0, swaps: 0, slip: 0, lit: 0, reset: 0, sheets: 0, abilities: 0, bench: 0, moved: 0, stayAfterChange: 0, onBest: 0, oldRuleWouldMiss: 0, notFastest: 0, roundingOnly: 0 };
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    walk(D, seed, (state, pick) => {
      if (state.phase !== 'entry') return;
      ui.app.state = state;
      const view = D.engine.view(state);
      const { fits, best, sections, unavailable, lit, forecast } = view.entry;
      const by = Object.fromEntries(view.members.map((m) => [m.id, m]));
      const surname = (id) => by[id].name.split(' ')[0];
      const bench = view.members.filter((m) => m.canRun && !best.includes(m.id)).map((m) => m.id);
      const local = {};
      const screen = () => ui.findScreen('entry').render(local);
      const sheet = () => ui.findScreen('entry').sheet(local);
      const sum = (ids) => ids.slice(0, count).reduce((t, id, i) => t + fits[id][i].sec, 0);
      const speed = (ids) => (ids.slice(0, count).join() === best.join() ? 'いちばん速い' : sum(ids) > sum(best) ? `${span(sum(ids) - sum(best))} おそくなる` : 'いちばんと同じ速さ');
      const crossed = (ids, i, j) => { const next = ids.slice(); next[i] = ids[j]; next[j] = ids[i]; return next; };
      const where = `seed ${seed} ${view.year}年目`;
      const bandOf = (tree) => {
        const box = byClass(tree, 'change')[0];
        assert.equal(byClass(box, 'change-from').length, 0, where);
        return [byClass(box, 'change-lead')[0].textContent, byClass(box, 'change-main')[0].textContent, byClass(box, 'change-note').map((n) => n.textContent).join('')];
      };
      let order = [...best, ...bench];
      const check = (tree, at) => {
        const lineup = order.slice(0, count);
        const changed = lineup.join() !== best.join();
        assert.deepEqual(find(tree, (n) => n.tag === 'h2').map((n) => n.textContent), ['この並びで走る？', '1日目', '2日目'], at);
        assert.equal(byClass(tree, 'look')[0].textContent, lit.length ? '光る印の人は、予報の天候に強い' : '替えたい区間があれば、押す', at);
        byClass(tree, 'day').forEach((node, i) => {
          const f = forecast[i ? 'back' : 'out'];
          const snow = f.odds.find((o) => o.key === 'snow');
          assert.equal(node.textContent, `${i + 1}日目${snow ? `${snow.label} ${snow.percent}%` : f.label}`, at);
        });
        const cards = byClass(tree, 'opener');
        assert.deepEqual(cards.map((c) => c.attrs['data-key']), sections.map((x, i) => `slot-${i}`), at);
        cards.forEach((node, i) => {
          const m = by[lineup[i]];
          const fit = fits[m.id][i];
          assert.equal(byClass(node, 'opt-title')[0].textContent, surname(m.id), `${at} ${i + 1}区`);
          assert.equal(byClass(node, 'opt-sub')[0].textContent, sections[i].name, at);
          assert.equal(byClass(node, 'opener-value')[0].textContent, `${fit.rank} ${fit.value}`, `${at} ${i + 1}区の力`);
          assert.equal('data-own' in node.attrs, best[i] !== m.id, `${at} ${i + 1}区の「自分で替えた」印`);
          assert.equal(text(node, 'opener-flag'), fit.slip === null ? '' : `転倒 ${fit.slip}%`, `${at} ${i + 1}区の転倒`);
          const like = byClass(node, 'like');
          assert.equal(like.length, m.like ? 1 : 0, at);
          if (m.like) assert.equal('data-lit' in like[0].attrs, lit.includes(m.id), `${at} ${m.name} の光る印`);
          if (fit.slip !== null) seen.slip += 1;
          if (m.like && lit.includes(m.id)) seen.lit += 1;
        });
        const hurt = unavailable.map(surname);
        assert.equal(byClass(tree, 'look').map((n) => n.textContent).filter((t) => t.startsWith('故障')).join(''), hurt.length ? `故障で走れない：${hurt.join('・')}` : '', at);
        assert.deepEqual(bandOf(tree), [changed ? '自分で替えた並びは、全体で' : 'この並びは', speed(order), ''], at);
        assert.equal(Boolean(byKey(tree, 'reset')), changed, `${at}：戻すボタン`);
        assert.equal(byKey(tree, 'table').textContent, '全員の能力を見る', at);
        const go = find(tree, (n) => 'data-primary' in n.attrs);
        assert.deepEqual([go.length, go[0].textContent, go[0].attrs['data-key']], [1, 'この並びで走る', 'go'], at);
        assert.doesNotMatch(dump(tree), /最善|ベスト/);
        if (changed && sum(order) > sum(best)) seen.slower += 1;
      };
      check(screen(), `${where}：はじめ`);
      assert.equal(sheet(), null, `${where}：板が勝手に開いている`);
      seen.screens += 1;
      seen.out += unavailable.length;

      // 区間のカードを押すと、走れる全員から選ぶ板。だれを選んでも、帯が全体の損得を言う
      for (let k = 0; k < 3; k += 1) {
        const at = pick(count);
        byKey(screen(), `slot-${at}`).on.click();
        assert.equal(local.at, at, where);
        const base = order.slice();
        const now = base[at];
        const s = sections[at];
        const options = () => {
          const sh = sheet();
          assert.equal(sh.title, `${s.name}を、だれに走らせる？`, where);
          return { attrs: {}, childNodes: [...sh.body, ...sh.foot] };
        };
        let tree = options();
        const radios = () => find(tree, (n) => n.tag === 'input');
        const idOf = (n) => base.find((id) => String(id) === String(n.value));
        // D-077 の(2)：「おすすめ」は、板を開いたときの並びから替えて、全体がいちばん速くなる人。だれに替えても速くならなければ、いまの走者。
        // いちばん速い並びのときは、いつもいまの走者。数は、ここで view の秒を足して数え直す（画面の関数は使わない）。同じ秒の人が何人もいれば、どれでもよい
        const swapped = (id) => sum(crossed(base, at, base.indexOf(id)));
        const least = Math.min(...base.map(swapped));
        const onBest = base.slice(0, count).join() === best.join();
        const allowed = !onBest && least < sum(base) ? base.filter((id) => swapped(id) === least) : [now];
        // 走れる全員。いまの走者が先頭、おすすめがほかの人なら、そのすぐ下。残りは区間の力の高い順
        const ids = radios().map(idOf);
        assert.deepEqual(ids.slice().sort(), base.slice().sort(), `${where}：板の全員`);
        assert.equal(ids[0], now, `${where}：いまの人が先頭`);
        const tagged = byClass(tree, 'opt').map((node, i) => (byClass(node, 'opt-best').length ? ids[i] : null)).filter((x) => x !== null);
        assert.equal(tagged.length, 1, `${where}：「おすすめ」が ${tagged.length} 人`);
        const tip = tagged[0];
        assert.ok(allowed.includes(tip), `${where}：「おすすめ」は ${by[tip].name}（全体 ${swapped(tip)}秒）。${onBest ? 'いちばん速い並びなので、いまの人' : `いまの並び ${sum(base)}秒、いちばん速い替え方 ${least}秒`}`);
        if (tip !== now) assert.equal(ids[1], tip, `${where}：「おすすめ」が、いまの走者のすぐ下にない`);
        const rest = ids.filter((id) => id !== now && id !== tip);
        for (let i = 1; i < rest.length; i += 1) assert.ok(fits[rest[i - 1]][at].value >= fits[rest[i]][at].value, `${where}：力の順`);
        if (onBest) seen.onBest += 1;
        else {
          if (swapped(tip) > least) seen.notFastest += 1;
          if (swapped(best[at]) > least) seen.oldRuleWouldMiss += 1; // 直す前の決まり（いちばん速い並びでその区間を走る人）なら、もっと速い人がいた板
          if (tip === now) seen.stayAfterChange += 1; else { seen.moved += 1; assert.ok(swapped(tip) < sum(base), `${where}：速くならない人が「おすすめ」`); }
        }
        if (onBest && least < sum(base)) seen.roundingOnly += 1; // 秒は整数の目安なので、まれに、足し算だけが小さくなる
        byClass(tree, 'opt').forEach((node, i) => {
          const id = ids[i];
          const place = (p) => (p < count ? sections[p].name : '補欠');
          const fit = fits[id][at];
          assert.equal(byClass(node, 'opt-title')[0].childNodes[0].textContent, surname(id), where);
          assert.equal(byClass(node, 'opt-sub')[0].textContent, [`${id === now ? 'いまの' : ''}${place(base.indexOf(id))}`, fit.slip !== null ? `転倒 ${fit.slip}%` : by[id].like ? by[id].like.label : null].filter(Boolean).join('・'), `${where} ${by[id].name}`);
          assert.equal(byClass(node, 'opt-label')[0].textContent, `${s.name}の力`, where);
          assert.equal(find(byClass(node, 'opt-figure')[0], (n) => n.tag === 'strong')[0].textContent, `${fit.rank} ${fit.value}`, `${where} ${by[id].name}`);
        });
        assert.deepEqual(radios().filter((n) => n.checked).map(idOf), [now], `${where}：いまの人が選ばれている`);
        assert.deepEqual(bandOf(tree), ['いまの並びは、全体で', speed(base), ''], where);
        seen.sheets += 1;
        for (const id of ids) {
          radios().find((n) => String(n.value) === String(id)).on.change();
          tree = options();
          // 板の中で選んでも、並びと「おすすめ」は動かない（開いたときの並びから数える）
          assert.deepEqual(radios().map(idOf), ids, `${where}：選んだら、板の並びが動いた`);
          assert.deepEqual(byClass(tree, 'opt').map((node, i) => (byClass(node, 'opt-best').length ? ids[i] : null)).filter((x) => x !== null), [tip], `${where}：選んだら「おすすめ」が動いた`);
          const next = crossed(base, at, base.indexOf(id));
          assert.deepEqual(local.slots || base, next, `${where}：${by[id].name} を選ぶと、いまの人と場所が入れ替わる`);
          const to = next.indexOf(now);
          assert.deepEqual(bandOf(tree), [`${id === now ? 'いまの並びは、' : `${surname(id)}に替えると、`}全体で`, speed(next), id === now ? '' : `${surname(now)}は ${to < count ? sections[to].name : '補欠'}へ`], `${where} ${by[id].name}`);
        }
        const chosen = ids[pick(ids.length)];
        radios().find((n) => String(n.value) === String(chosen)).on.change();
        order = crossed(base, at, base.indexOf(chosen));
        if (chosen !== now) seen.swaps += 1;
        if (base.indexOf(chosen) >= count) seen.bench += 1;
        sheet().onclose();
        assert.equal(sheet(), null, `${where}：板が閉じない`);
        check(screen(), `${where}：入れ替えのあと`);
      }

      // 全員の能力の板：走る8人（区間の順）と、走らない部員と、故障の部員。全員に5つの能力
      byKey(screen(), 'table').on.click();
      const all = sheet();
      assert.equal(all.title, '全員の能力', where);
      const tree = { attrs: {}, childNodes: all.body.filter(Boolean) };
      const rows = find(tree, (n) => n.tag === 'div' && (n.className || '') === 'person');
      const want = [...order, ...unavailable];
      assert.deepEqual(rows.map((r) => r.attrs['data-person']), want.map(String), `${where}：全員`);
      const field = (row, key) => find(row, (n) => n.attrs['data-field'] === key)[0];
      const marks = (row) => find(row, (n) => 'data-mark' in n.attrs && String(n.attrs['data-mark']) !== 'false').map((n) => n.attrs['data-field']).sort();
      rows.forEach((row, i) => {
        const id = want[i];
        const m = by[id];
        const running = i < count;
        const injured = unavailable.includes(id);
        assert.equal(field(row, 'name').textContent, m.name, `${where}：${i}行目`);
        assert.deepEqual(m.abilities.map((a) => field(row, a.key).textContent), m.abilities.map((a) => `${a.rank} ${a.value}`), `${where}：${m.name} の能力`);
        assert.equal(field(row, 'tag').textContent, injured ? '故障' : running ? sections[i].name : '補欠', where);
        assert.equal(field(row, 'side').textContent, running ? diff(fits[id][i].sec) : '—', where);
        assert.deepEqual(marks(row), running ? [...MIX[i]].sort() : [], `${where}：${i}行目の強調`);
        seen.abilities += 1;
      });
      assert.equal(text(tree, 'slip-note'), order.slice(0, count).map((id, i) => (fits[id][i].slip === null ? '' : `雪なら転倒 ${fits[id][i].slip}%`)).filter(Boolean).join('｜'), where);
      all.onclose();
      assert.equal(sheet(), null, where);

      // いちばん速い並びに戻す
      const reset = byKey(screen(), 'reset');
      if (reset && pick(2)) {
        reset.on.click();
        order = [...best, ...bench];
        check(screen(), `${where}：戻したあと`);
        seen.reset += 1;
      }

      // 並べたとおりの8人が、1区から順に渡る
      byKey(screen(), 'go').on.click();
      assert.equal(ui.app.state.phase, 'race', where);
      assert.deepEqual(D.engine.view(ui.app.state).race.lineup.map((x) => x.memberId), order.slice(0, count), where);
      ui.app.state = state;
    });
  }
  assert.equal(seen.notFastest, 0, '「おすすめ」より速くなる人がいる板');
  for (const [k, n] of Object.entries(seen)) if (!['notFastest', 'roundingOnly'].includes(k)) assert.ok(n > 0, `${k} の場面がない`);
  assert.ok(seen.screens > 300, `エントリーの場面が ${seen.screens} 件しかない`);
  console.log(`区間エントリー：${JSON.stringify(seen)}`);
});

test('D-008・api 7節：本番の1枚に「最善」「ベスト」の言葉がない。区間エントリーの「おまかせ」は「おすすめ」と呼ばない', () => {
  const dist = fs.readFileSync(path.join(ROOT, 'dist', 'index.html'), 'utf8');
  assert.doesNotMatch(dist, /最善|ベスト/);
  // 「おすすめ」は、3択の札（D-049）の言葉。区間エントリーの画面には使わない（おまかせは、いちばん速い並びではない。D-008）
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'src', 'ui', 'screen-entry.js'), 'utf8'), /おすすめ|parts\.picks/);
});

