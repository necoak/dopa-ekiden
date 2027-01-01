'use strict';
// 公開版（src/simple/）の通しのテスト。偽の画面と時計で、人の押し方（演出を全部見る・飛ばす・動きを減らす設定）を最後まで続ける。
// 見た目（重なり・はみ出し）は、ここでは分からない。
//   node --test tests/simple/simple.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { withSvg } = require('../flow/fake-svg.js');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');

function element(tag) {
  const node = {
    tag, attrs: {}, on: {}, childNodes: [],
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    removeAttribute(k) { delete this.attrs[k]; },
    appendChild(c) { this.childNodes.push(c); return c; },
    removeChild(c) { this.childNodes.splice(this.childNodes.indexOf(c), 1); return c; },
    addEventListener(type, fn) { this.on[type] = fn; },
  };
  Object.defineProperty(node, 'textContent', {
    set(v) { node.childNodes = v === '' ? [] : [{ text: String(v) }]; },
    get() { return node.childNodes.map((c) => ('text' in c ? c.text : c.textContent)).join(''); },
  });
  return node;
}

// page：公開の1枚（dist/index.html）に埋め込まれた、小さくしたあとのスクリプトを使う
function embedded(name) {
  const html = fs.readFileSync(path.join(ROOT, 'dist/index.html'), 'utf8');
  const head = `<script>\n/* ---- ${name} ---- */\n`;
  const at = html.indexOf(head);
  assert.ok(at > 0, name + ' が、公開の1枚にない');
  return html.slice(at + head.length, html.indexOf('</script>', at)).replace(/<\\\//g, '</');
}
function load({ calm = false, storage = new Map(), page = false, audio, navigator } = {}) {
  const D = loadEngineFast();
  const env = { now: 1000, timers: [], seq: 0, listeners: {}, captures: {}, root: element('div'), storage };
  const doc = {
    activeElement: null, hidden: false, createElement: element, createTextNode: (s) => ({ text: String(s) }),
    documentElement: element('html'), getElementById: () => env.root,
    addEventListener(type, fn) { (env.listeners[type] = env.listeners[type] || []).push(fn); },
  };
  env.doc = doc;
  const box = {
    Dopa: D, AudioContext: audio, navigator, btoa, Blob, URL: { createObjectURL: () => 'blob:x' }, scrollTo() {}, addEventListener(type, fn) { (env.captures[type] = env.captures[type] || []).push(fn); }, matchMedia: () => ({ matches: calm }),
    localStorage: { getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, v) },
  };
  const timeout = (fn, ms) => { env.seq += 1; env.timers.push({ id: env.seq, at: env.now + ms, fn }); return env.seq; };
  const clear = (id) => { env.timers = env.timers.filter((t) => t.id !== id); };
  const wrapped = withSvg(doc);
  const order = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/ui/order.json'), 'utf8')).filter((n) => !/^selftest|^boot/.test(n));
  for (const file of [...order.map((n) => 'src/ui/' + n), ...JSON.parse(fs.readFileSync(path.join(ROOT, 'src/simple/order.json'), 'utf8')).map((n) => 'src/simple/' + n)]) {
    vm.compileFunction(page ? embedded(file) : fs.readFileSync(path.join(ROOT, file), 'utf8'), ['globalThis', 'document', 'setTimeout', 'clearTimeout', 'performance'], { filename: file })(box, wrapped, timeout, clear, { now: () => env.now });
  }
  D.ui.params = { screen: null, preset: null, seed: null, name: null, selftest: false, guarded: false };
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
function tap(env, node) {
  let stopped = false;
  const event = { isTrusted: true, type: 'click', target: node, preventDefault() {}, stopPropagation() { stopped = true; } };
  if (!node.closest) node.closest = (sel) => (sel === `[data-key="${node.attrs['data-key']}"]` ? node : null);
  for (const fn of env.captures.click || []) if (!stopped) fn(event);
  for (const fn of env.listeners.click || []) if (!stopped) fn(event);
  if (!stopped && node.on.click) node.on.click(event);
}
const all = (env, cls) => env.root.querySelectorAll('.' + cls);
const primary = (env) => env.root.querySelector('[data-primary]');

const SCHOOL = { name: '試験大', color: 'indigo' };
// 並びの案の選び方：年と日で、3つを順に回す
const KEYS = ['usual', 'sky', 'burst'];
const pickOf = (year, leg) => (year + (leg === 'all' ? 0 : Math.floor(year / 3))) % 3;
// 券の使い方：奇数の年は、手持ちのいちばんよい券をすぐ使う。偶数の年は貯める
const spendOf = (when, view, have) => (view.year % 2 === 0 ? 'normal' : have.super ? 'super' : have.rare ? 'rare' : 'normal');
const handOf = (env) => Object.fromEntries(['rare', 'super'].map((k) => [k, parseInt(env.root.querySelector(`[data-key="ticket-${k}"]`).querySelector('i').textContent.replace('券 ', '').replace('券がない', '0'), 10)]));
const popup = (env) => env.root.querySelector('.g-pop');
// 終わりまで、主ボタンを押す（並びの案だけは、pickOf のものを選ぶ）。走っている間は、押さずに待つ（skip なら「飛ばす」を押す）。
// look(ui, env, 場面)：押す前と、演出の段ごとに見る。→ { taps: 年ごとの押した数, races: [本番1回の、走っている時間のミリ秒], state }
function play(t, seed, { skip = false, look = () => {}, until = () => false } = {}) {
  const { ui, env } = t;
  if (!t.resumed) ui.begin({ seed, mode: 'normal', school: SCHOOL });
  ui.showState();
  const taps = {};
  const races = {};
  let year = 1;
  const cues = () => {
    for (let g = 0; ui.app.cue; g += 1) {
      assert.ok(g < 500, '演出が終わらない');
      assert.equal(popup(env), null, '演出のあいだは、ポップアップを出さない');
      look(ui, env, ui.app.cue);
      if (ui.app.screen === 'race') {
        assert.equal(primary(env), null, '走っている間に、押させるボタンがある');
        races[year] = (races[year] || 0) + 50;
        if (skip) {
          advance(env, 410);
          if (!ui.app.cue) return;
          taps[year] += 1;
          tap(env, all(env, 'btn').find((n) => n.attrs['data-key'] === 'skip-day'));
          assert.equal(ui.app.cue, null);
          continue;
        }
      } else {
        assert.equal(primary(env).textContent, 'タップで飛ばす');
        if (skip) { advance(env, 410); if (ui.app.cue) tap(env, primary(env)); continue; }
      }
      advance(env, 50);
    }
  };
  for (let i = 0; i < 20000; i += 1) {
    const view = ui.view();
    if (view.phase === 'contract' || until(view)) return { taps, races: Object.values(races), state: ui.app.state };
    year = view.year;
    if (!primary(env)) { // 走っている間の、区間と区間のあいだ
      if (!i || !t.resting) look(ui, env, null);
      t.resting = true;
      races[year] = (races[year] || 0) + 50;
      advance(env, 50);
      if (ui.app.cue) { t.resting = false; cues(); }
      continue;
    }
    t.resting = false;
    advance(env, 450);
    const plans = env.root.querySelector('.g-plans');
    if (plans && !popup(env)) {
      const key = KEYS[pickOf(view.year, view.phase === 'entry' ? 'all' : 'back')];
      const button = plans.querySelector(`[data-key="plan-${key}"]`);
      if (button.attrs['aria-pressed'] !== 'true') {
        look(ui, env, null, 'opening');
        tap(env, button);
        taps[year] += 1;
        while (ui.app.local.mix) { look(ui, env, null, 'mixing'); advance(env, 25); }
      }
    }
    look(ui, env, null);
    const kind = env.root.querySelector('.g-pulls') && !popup(env) ? spendOf(view.phase, view, handOf(env)) : 'normal';
    taps[year] = (taps[year] || 0) + 1;
    tap(env, kind === 'normal' ? primary(env) : env.root.querySelector(`[data-key="ticket-${kind}"]`)); // 券のボタンは、押したらそのまま引く
    cues();
  }
  assert.fail('契約の終わりに着かない');
}
function career(D, seed) {
  const s = D.engine.create({ seed, mode: 'normal', school: SCHOOL, carry: D.save.carry(D.save.emptyProfile()) });
  return D.simple.policy.play({ view: D.engine.view, apply: (x, a) => D.engine.apply(x, a).state, recruitBoard: D.engine.recruitBoard }, s, (leg, plans, view) => pickOf(view.year, leg), spendOf);
}
// 一覧の1〜8区の人（空きは null）
const runners = (env) => all(env, 'g-row').filter((r) => /^[1-8]区/.test(r.textContent)).map((r) => r.attrs['data-person'] || null);

for (const [name, load_, options] of [['演出を全部見る', {}, {}], ['演出を飛ばす', {}, { skip: true }], ['動きを減らす設定', { calm: true }, {}], ['公開の1枚（dist/index.html）', { page: true }, { skip: true }]]) {
  test(`${name}：契約の終わりに着き、決め方（policy.js）どおりの結果になる`, () => {
    for (const seed of [1, 2, 3]) {
      const t = load(load_);
      const { state } = play(t, seed, options);
      assert.deepEqual(JSON.parse(JSON.stringify(t.ui.view().history)), JSON.parse(JSON.stringify(t.D.engine.view(career(t.D, seed)).history)));
      assert.ok(state);
    }
  });
}

test('春と練習は、同じ一覧：8区間の総合力と、部員の全員の5つの能力と称号が、開かなくても出ている', () => {
  let titled = 0;
  let seen = 0;
  const t = load();
  play(t, 4, {
    look(ui, env, cue) {
      if (cue || !['recruit', 'train'].includes(ui.app.screen)) return;
      const rows = all(env, 'g-row');
      const members = ui.view().members;
      const filled = rows.filter((r) => r.attrs['data-person']);
      assert.deepEqual(filled.map((r) => r.attrs['data-person']).sort(), members.map((m) => m.id).sort());
      rows.forEach((r, i) => {
        assert.ok(r.textContent.startsWith(i < 8 ? `${i + 1}区` : '控え'));
        if (!r.attrs['data-person']) { assert.ok(ui.view().phase === 'recruit' || popup(env)); assert.ok(r.textContent.includes('空き')); return; }
        assert.equal(r.querySelector('.g-abilities').childNodes.length, 5);
      });
      rows.filter((r) => r.attrs['data-person']).forEach((r, i) => assert.ok((r.textContent.startsWith('控え') ? /[1-8]区なら/ : /予想\d+位/).test(r.textContent) && /[A-GS] \d+$/.test(r.querySelector('.g-value').textContent), r.textContent));
      filled.forEach((r) => { // 称号は、あれば順の先頭の1つだけ
        const m = members.find((x) => x.id === r.attrs['data-person']);
        assert.deepEqual(r.querySelectorAll('.honor').map((n) => n.textContent), m.titles.slice(0, 1).map((x) => x.label));
        titled += m.titles.length > 0;
      });
      assert.ok(!/強い|弱い/.test(env.root.querySelector('.g-team').textContent.replace(/[雨雪暑寒]さ?に強い/g, '')), env.root.querySelector('.g-team').textContent);
      assert.ok(!/undefined|NaN|null/.test(env.root.textContent), env.root.textContent);
      seen += 1;
    },
  });
  assert.ok(seen > 20 && titled > 0, `${seen} ${titled}`);
});

// 引いたあとの演出で、その段までにめくれている人。画面とは別に、前とあとの部員から数える。当たり：meet（新入生）は天才の全員か、いなければ晩成の1人。練習は、伸び22以上の2人までか、いなければ14以上の1人
function turnedIn(rows, cue, scoreOf, meet) {
  const [great, good, most] = meet ? [4, 3, 3] : [22, 14, 2];
  const people = rows.map((id) => ({ id, score: scoreOf(id) }));
  const from = (least) => people.filter((p) => p.score >= least).sort((a, b) => a.score - b.score);
  const hits = from(great).length ? from(great).slice(-most) : from(good).slice(-1);
  const first = people.filter((p) => !hits.includes(p));
  if (meet) first.sort((a, b) => a.score - b.score);
  const n = { spin: 0, open: cue.step + 1, grow: cue.step + 1, hit: first.length + cue.step + 1 }[cue.name];
  return { ids: new Set([...first, ...hits].slice(0, n).map((p) => p.id)), hits, count: people.length };
}
const gainOf = (before, now) => (id) => {
  if (now.train.last.injured.some((x) => x.memberId === id)) return -1;
  const at = (v) => v.members.find((m) => m.id === id).abilities;
  return Math.max(...at(now).map((a, i) => a.value - at(before)[i].value));
};
const paceScore = (D, state) => (id) => ({ genius: 4, late: 3, early: 2, normal: 1, lazy: 0 })[D.member.viewPace(state.members.find((m) => m.id === id).pace).key];

test('練習：1行ずつめくれ、まだの人は前の数のまま。伸びは、前とあとの差。行の順は途中で動かない。当たりの人は最後', () => {
  const t = load();
  let checked = 0;
  let before = null;
  let order = null;
  const people = (rows) => rows.map((r) => r.attrs['data-person']).join();
  const numbers = (r) => r.querySelector('.g-abilities').childNodes.map((c) => c.textContent).join('|');
  play(t, 8, {
    look(ui, env, cue) {
      if (ui.app.screen !== 'train') return;
      const rows = all(env, 'g-row');
      if (cue && ['spin', 'grow', 'hit'].includes(cue.name) && !env.root.querySelector('.g-cards')) {
        if (cue.name === 'spin') order = people(rows);
        assert.equal(people(rows), order);
        before = cue.before;
        const ids = rows.map((r) => r.attrs['data-person']).filter(Boolean);
        const turned = turnedIn(ids, cue, gainOf(before, ui.view()), false);
        rows.filter((r) => turned.ids.has(r.attrs['data-person'])).forEach((r) => assert.ok(!('data-wait' in r.attrs)));
        rows.filter((r) => r.attrs['data-person'] && !turned.ids.has(r.attrs['data-person'])).forEach((r) => {
          const m = before.members.find((x) => x.id === r.attrs['data-person']);
          assert.equal(numbers(r), m.abilities.map((a) => a.value).join('|'));
          assert.equal(r.querySelector('em'), null);
        });
      } else if (!cue && before && !env.root.querySelector('.g-cards')) {
        if (popup(env)) assert.equal(people(rows), order); // ポップアップを閉じるまで、並びは前のまま
        rows.filter((r) => r.attrs['data-person']).forEach((r) => {
          if (env.root.querySelector('.g-pulls')) { // 次を引く画面では、いまの力だけ
            assert.equal(numbers(r), ui.view().members.find((x) => x.id === r.attrs['data-person']).abilities.map((x) => x.value).join('|'));
            return;
          }
          const old = before.members.find((x) => x.id === r.attrs['data-person']);
          const now = ui.view().members.find((x) => x.id === old.id);
          assert.equal(numbers(r), now.abilities.map((a, i) => a.value + (a.value > old.abilities[i].value ? `+${a.value - old.abilities[i].value}` : '')).join('|'));
        });
        checked += 1;
      }
    },
  });
  assert.ok(checked > 10);
});

test('素質も、春の練習の結果も、めくれる前には出ない', () => {
  const t = load();
  let checked = 0;
  play(t, 5, {
    look(ui, env, cue) {
      if (!cue || !env.root.querySelector('.g-cards') || ui.app.screen !== 'train') return;
      const opened = Object.values(ui.app.state.members).filter((m) => m.grade === 1).map((m) => ({ memberId: m.id, pace: t.D.member.viewPace(m.pace) }));
      const cards = env.root.querySelector('.g-cards').childNodes;
      const turned = turnedIn(opened.map((x) => x.memberId), cue, paceScore(t.D, ui.app.state), true);
      cards.forEach((c, i) => {
        if (turned.ids.has(opened[i].memberId)) assert.ok(c.textContent.includes(opened[i].pace.label));
        else { assert.equal(c.textContent, ''); assert.equal(c.attrs['data-rare'], undefined); }
      });
      assert.equal(all(env, 'g-row').filter((r) => r.attrs['data-person'] && r.querySelector('.g-abilities').querySelector('i')).length, 0);
      const row = all(env, 'g-row').find((r) => r.attrs['data-person'] === opened[2].memberId);
      assert.ok(!row.textContent.includes(opened[2].pace.label), row.textContent);
      checked += 1;
    },
  });
  assert.ok(checked > 10);
});

test('区間は、ポップアップで見せたときだけ変わる。ポップアップの行は、前とあとの差に、過不足なく一致する', () => {
  for (const seed of [6, 11]) {
    const t = load();
    let last = null; // 最後に見えた、いつもの並び
    let told = null; // 直前のポップアップ
    let count = 0;
    let years = 0;
    play(t, seed, {
      look(ui, env, cue) {
        if (!['recruit', 'train'].includes(ui.app.screen)) return;
        const now = runners(env);
        if (now.length !== 8) return;
        const alive = new Set(ui.view().members.map((m) => m.id));
        const before = last && last.map((id) => (alive.has(id) ? id : null));
        if (before && now.join() !== before.join()) {
          assert.ok(told, '知らせずに変わった');
          const spot = (list, id) => (list.includes(id) ? `${list.indexOf(id) + 1}区` : '控え');
          const want = [...alive].filter((id) => spot(before, id) !== spot(now, id)).map((id) => [ui.view().members.find((m) => m.id === id), spot(before, id), spot(now, id)]);
          assert.equal(told.length, want.length);
          want.forEach(([m, from, to]) => {
            const row = told.find((x) => x.includes(ui.surname(m.name)) && x.startsWith(m.grade + '年の'));
            assert.ok(row && row.endsWith(to) && (row.includes(from + '→') || (m.isNew && from === '控え')), `${row} / ${from}→${to}`);
          });
          count += 1;
        }
        if (ui.app.screen === 'recruit' && !cue) years += 1;
        last = now;
        told = env.root.querySelector('.g-moves') ? env.root.querySelector('.g-moves').childNodes.map((n) => n.textContent) : cue ? told && null : null;
      },
    });
    assert.ok(count > 5);
    t.shown = count / years;
    console.log(`# seed ${seed}：並びの変更 1年あたり ${t.shown.toFixed(1)}回`);
  }
});

test('本番：天気予報を見て、おすすめを押すと並びが入れ替わり、決定で決まる。どちらの日も、天候が出る前。決めたとおりに走り、走り終えた人は動かない', () => {
  const seen = { all: 0, back: 0, sky: 0, burst: 0, crossed: 0, mixing: 0, spun: 0, running: 0, titled: 0 };
  for (const seed of [6, 9, 5]) {
    const t = load();
    let plan = null;
    let first = null;
    play(t, seed, {
      look(ui, env, cue, when) {
        const view = ui.view();
        const words = env.root.textContent;
        if (ui.app.screen === 'race' && cue && cue.find('sectionRun') && cue.find('sectionRun').run.section === 4) assert.notEqual(cue.name, 'sky');
        if (cue && cue.name === 'sky') { seen.sky += 1; return; }
        if (!['entry', 'race'].includes(ui.app.screen)) return;
        assert.ok(!/undefined|NaN|null/.test(words), words);
        assert.ok(!/ガチャ/.test(words), words);
        if (env.root.querySelector('.g-plans')) {
          const leg = view.phase === 'entry' ? 'all' : 'back';
          assert.equal(popup(env), null);
          const sky = env.root.querySelector('.g-sky').textContent;
          assert.ok(sky.startsWith('天気予報') && sky.includes('2日目') && sky.includes('1日目') === (leg === 'all'), sky);
          assert.equal(env.root.querySelectorAll('.sky-chip').length, 0);
          assert.equal(all(env, 'g-plan').length, 3);
          assert.equal(primary(env).textContent, 'この並びに決定');
          const field = env.root.querySelector('.g-field').textContent;
          assert.ok(field.startsWith(leg === 'all' ? '下馬評' : '1日目を終えて') && field.includes('自分') && field.includes('1位') && field.includes('2位'), field);
          for (const b of all(env, 'g-plan')) assert.match(b.textContent, /ふつう \d+位大当たり \d+位$/);
          assert.match(env.root.querySelector('.g-say').textContent, /^優勝 (\d+%|1%未満)・シード権 (\d+%|1%未満)/);
          if (when === 'opening') { first = runners(env); return; }
          if (when === 'mixing') { // 止まった行は、もう動かない
            seen.mixing += 1;
            seen.spun += all(env, 'g-row').filter((r) => 'data-spin' in r.attrs).length;
            return;
          }
          seen[leg] += 1;
          assert.equal(all(env, 'g-row').filter((r) => 'data-spin' in r.attrs).length, 0);
          plan = { leg, key: KEYS[pickOf(view.year, leg)], ids: runners(env), rest: leg === 'back' ? view.race.lineup.slice(0, 4).map((r) => r.memberId) : [] };
          assert.equal(plan.ids.length, leg === 'all' ? 8 : 4);
          if (leg === 'all' && plan.key !== 'usual') {
            seen.crossed += plan.ids.filter((id, i) => first.includes(id) && (first.indexOf(id) < 4) !== (i < 4)).length;
            // 動いた人には「前→あと」の札。動いていない人には付かない
            all(env, 'g-row').filter((r) => r.attrs['data-person']).forEach((r) => {
              const at = (list) => (list.includes(r.attrs['data-person']) ? `${list.indexOf(r.attrs['data-person']) + 1}区` : '控え');
              assert.equal(r.textContent.includes(`${at(first)}→${at(plan.ids)}`), at(first) !== at(plan.ids), r.textContent);
            });
          }
          return;
        }
        if (cue && cue.find('sectionRun') && ['reel', 'slip', 'gap', 'rank'].includes(cue.name)) { // 走っている間は、その人の能力と総合力が、ずっと出ている
          const run = cue.find('sectionRun').run;
          const m = view.members.find((x) => x.id === run.memberId);
          const card = env.root.querySelector('.g-runner').textContent;
          assert.ok(card.startsWith(`${run.section}区${ui.surname(m.name)}`), card);
          for (const a of m.abilities) assert.ok(card.includes(a.label + a.value), card);
          assert.match(card, /総合力[A-GS] \d+$/);
          assert.equal(env.root.querySelector('.g-runner').querySelectorAll('.g-burst').length, plan.key === 'burst' ? 1 : 0);
          const plus = t.D.simple.policy.plusOf(m.won, view.year, run.section);
          assert.equal(card.includes('称号+' + plus), plus > 0, card);
          seen.titled += plus > 0;
          seen.running += 1;
          return;
        }
        if (cue || view.race.done) return;
        assert.deepEqual(view.race.lineup.map((x) => x.memberId), [...plan.rest, ...plan.ids]);
        assert.ok(!/入れ替えた|声をかける|激走 ?\d+%/.test(words), words);
        const next = view.members.find((x) => x.id === view.race.lineup[view.race.next - 1].memberId);
        assert.ok(env.root.querySelector('.g-runner').textContent.startsWith(`${view.race.next}区${ui.surname(next.name)}`));
        if (plan.key === 'burst') seen.burst += 1;
      },
    });
  }
  assert.ok(seen.all > 9 && seen.back === seen.all && seen.sky >= seen.all * 2 && seen.burst > 8 && seen.crossed > 5 && seen.mixing > 50 && seen.spun > 100 && seen.running > 300 && seen.titled > 0, JSON.stringify(seen));
});

test('練習は、春・夏・秋とも「季節の1枚 → 引く画面 → 引く → すぐ結果」の順。季節の1枚を押しても、続けて押しても、ガチャは引かれない', () => {
  const NAMES = ['春', '夏', '秋'];
  const { D, ui, env } = load();
  const calm = load({ calm: true });
  play(calm, 6, { until: (v) => v.year === 3 }); // 動きを減らす設定でも、引く画面を通って進む
  ui.begin({ seed: 6, mode: 'normal', school: SCHOOL });
  ui.showState();
  advance(env, 450);
  tap(env, env.root.querySelector('[data-key="sheet-close"]')); // はじめの春の、スポンサーの券
  tap(env, primary(env)); // すぐ続けて押しても、ガチャは引かれない
  assert.equal(ui.view().phase, 'recruit');
  advance(env, 450);
  tap(env, primary(env));
  const settle = () => {
    while (ui.app.cue) advance(env, 50);
    advance(env, 450);
    if (popup(env)) { tap(env, env.root.querySelector('[data-key="sheet-close"]')); advance(env, 450); }
  };
  for (let i = 0; i < 3; i += 1) {
    settle();
    assert.equal(primary(env).textContent, NAMES[i] + 'の練習へ');
    assert.equal(all(env, 'g-pull').length, 0);
    const before = JSON.stringify(ui.app.state);
    tap(env, primary(env));
    assert.equal(ui.app.cue.name, 'season');
    assert.ok(env.root.querySelector('.g-season').textContent.includes(NAMES[i] + 'の練習'));
    if (i === 1) advance(env, 3000); // 待っていても進む
    else {
      advance(env, 450);
      tap(env, primary(env)); // 季節の1枚を押す
    }
    assert.equal(ui.app.cue, null);
    assert.equal(all(env, 'g-pull').length, 3);
    assert.ok(env.root.textContent.includes(NAMES[i] + 'の練習ガチャ'));
    if (i !== 1) for (const b of all(env, 'g-pull')) { tap(env, b); advance(env, 90); } // 続けて押した
    assert.equal(JSON.stringify(ui.app.state), before);
    assert.equal(all(env, 'g-pull').length, 3);
    advance(env, 450);
    tap(env, primary(env));
    assert.notEqual(JSON.stringify(ui.app.state), before);
    assert.equal(ui.app.cue.name, 'spin'); // 引いたら、すぐ回る
    if (i === 2) { advance(env, 450); tap(env, primary(env)); assert.equal(ui.app.cue, null); } // 1回押せば、結果まで飛ぶ
    assert.equal(ui.view().train.last.index, i + 1);
  }
  assert.ok(D);
});

test('見込み：下馬評と2日目の差は16校ぶんで、いまの順位と一致。見込みを出しても結果は変わらない', () => {
  const { D } = load();
  const P = D.simple.policy;
  let seen = 0;
  let now = null;
  const api = { view: (s) => D.engine.view((now = s)), recruitBoard: D.engine.recruitBoard, apply: (s, a) => D.engine.apply(s, a).state };
  for (const seed of [1, 2, 3]) P.play(api, D.engine.create({ seed, mode: 'normal', school: SCHOOL, carry: D.save.carry(D.save.emptyProfile()) }), (leg, plans, view, forecast) => {
    const ask = () => P.prospect(view, plans, { leg, forecast, rng: D.rng.stream(now.seed, 'simple-odds', view.year, leg), rivals: P.rivalsOf(now.seed, view.year), standings: leg === 'back' ? view.race.standings : null });
    const kept = JSON.stringify(now);
    const a = ask();
    assert.deepEqual(JSON.stringify(ask()), JSON.stringify(a)); // 同じ年は、いつも同じ見込み
    assert.equal(JSON.stringify(now), kept);
    assert.equal(a.teams.length, 16);
    assert.deepEqual([...a.teams].map((t) => t.rank), Array.from({ length: 16 }, (_, i) => i + 1));
    assert.equal(a.teams.find((t) => t.isMine).gapSec, 0);
    if (leg === 'back') {
      const mine = view.race.standings.find((t) => t.isMine);
      assert.equal(a.teams.find((t) => t.isMine).rank, view.race.rank);
      a.teams.forEach((t, i) => assert.equal(t.gapSec, view.race.standings[i].total - mine.total));
    }
    for (const p of a.plans) {
      assert.ok(p.great <= p.usual && p.great >= 1 && p.usual <= 16);
      assert.ok(p.win >= 0 && p.win <= p.seed && p.seed <= 1);
    }
    seen += 1;
    return seen % 3;
  });
  assert.ok(seen > 10, String(seen));
});

test('見込みは、本番の結果とおおよそ合う（シード権の見込みの平均と、取れた割合の差が、12ポイント以内）', () => {
  const { D } = load();
  const P = D.simple.policy;
  let want = 0;
  let got = 0;
  let n = 0;
  for (let seed = 1; seed <= 25; seed += 1) {
    let now = null;
    const told = {};
    const S = D.season;
    const api = { view: (s) => S.view((now = s), { lazy: true }), recruitBoard: S.recruitBoard, apply: (s, a) => S.apply(s, a, { brief: true }).state };
    const end = P.play(api, S.create({ seed, mode: 'normal', carry: { prestige: 0 } }), (leg, plans, view, forecast) => {
      if (leg === 'all') told[view.year] = P.prospect(view, plans, { leg, forecast, rng: D.rng.stream(now.seed, 'simple-odds', view.year, leg), rivals: P.rivalsOf(now.seed, view.year), standings: null }).plans[seed % 3].seed;
      return seed % 3;
    });
    S.view(end).history.filter((y) => y.ran).forEach((y) => { want += told[y.year]; got += y.rank <= D.config.race.seedRank; n += 1; });
  }
  console.log(`# 見込み ${(100 * want / n).toFixed(1)}% 実際 ${(100 * got / n).toFixed(1)}%（${n}回）`);
  assert.ok(Math.abs(want - got) / n < 0.12);
});

test('おすすめの切りかえ：何度でも替えられて、いつもの並びに戻る。回っている途中の「決定」は、止めて見せるだけ。動きを減らす設定では、すぐ替わる', () => {
  for (const calm of [false, true]) {
    const t = load({ calm });
    play(t, 6, { until: (v) => v.phase === 'entry' });
    const { ui, env } = t;
    advance(env, 450);
    const press = (key) => tap(env, env.root.querySelector(`[data-key="plan-${key}"]`));
    const usual = runners(env);
    press('burst');
    assert.equal(!!ui.app.local.mix, !calm);
    if (!calm) {
      tap(env, primary(env));
      assert.equal(ui.view().phase, 'entry');
      assert.equal(ui.app.local.mix, null);
    }
    const burst = runners(env);
    assert.notDeepEqual(burst, usual);
    press('sky');
    press('usual'); // 続けて押しても、最後に押したものになる
    advance(env, 3000);
    assert.deepEqual(runners(env), usual);
    press('burst');
    advance(env, 3000);
    assert.deepEqual(runners(env), burst);
    tap(env, primary(env));
    assert.equal(ui.view().phase, 'race');
    assert.deepEqual(ui.view().race.lineup.map((x) => x.memberId), burst);
  }
});

test('ガチャ券：成績とスポンサーの分が春に増え、使った分だけ減る。契約更新の画面の数と一致する。足りない券は選べない', () => {
  const t = load();
  let told = null; // 契約更新の画面に出た、来年の手持ち
  let last = null; // 直前の画面の手持ちと、そこで使う券
  const seen = { rare: 0, super: 0, told: 0 };
  play(t, 13, {
    look(ui, env, cue) {
      if (cue || popup(env)) return;
      const words = env.root.textContent;
      if (ui.app.screen === 'review') {
        assert.ok(!/評判|予算|万円/.test(words), words);
        if (ui.view().review.verdict !== 'dismissed') { const m = words.match(/来年の手持ち　レア (\d+)枚　スーパー (\d+)枚/); told = { rare: +m[1], super: +m[2] }; }
        return;
      }
      if (!env.root.querySelector('.g-pulls')) return;
      const have = handOf(env);
      if (ui.view().phase === 'recruit') {
        if (told) { assert.deepEqual(have, told); seen.told += 1; }
      } else if (last) assert.deepEqual(have, last);
      for (const k of ['rare', 'super']) assert.equal('disabled' in env.root.querySelector(`[data-key="ticket-${k}"]`).attrs, !have[k]);
      assert.equal(all(env, 'g-pull').length, 3); // 引くボタンは3つだけ。どれも、押したらそのまま引く
      assert.ok(primary(env).textContent.startsWith('通常で引く'));
      const on = spendOf(ui.view().phase, ui.view(), have);
      if (on !== 'normal') { have[on] -= 1; seen[on] += 1; }
      last = have;
    },
  });
  assert.ok(seen.rare > 3 && seen.super > 0 && seen.told > 5, JSON.stringify(seen));
});

test('ガチャ券をもらった春は、何でどの券をもらったかと、手持ちの増え方が、ポップアップで1回だけ出る。もらわない春は出ない', () => {
  const t = load();
  const seen = { got: 0, none: 0 };
  let shown = {};
  let left = { rare: 0, super: 0 };
  play(t, 13, {
    look(ui, env, cue) {
      const view = ui.view();
      if (cue || !view) return;
      if (view.phase === 'recruit') {
        const got = t.D.simple.policy.award(view.history.at(-1) || null, view.money.sponsors);
        const card = env.root.querySelector('.g-gets');
        if (card) {
          const words = popup(env).textContent;
          assert.equal(shown[view.year] || 0, 0);
          shown[view.year] = 1;
          seen.got += 1;
          const label = { rare: 'レア', super: 'スーパー' };
          assert.deepEqual(card.childNodes.map((n) => n.textContent), got.map((a) => `${a.from}で${label[a.kind]}券${a.n > 1 ? ' ×' + a.n : ''}`));
          for (const k of ['rare', 'super']) {
            const plus = got.filter((a) => a.kind === k).reduce((n, a) => n + a.n, 0);
            assert.ok(words.includes(`${label[k]} ${plus ? left[k] + '→' : ''}${left[k] + plus}枚`), words);
          }
        } else {
          assert.equal(shown[view.year] || 0, got.length ? 1 : 0);
          if (!got.length) seen.none += 1;
        }
      }
      if (env.root.querySelector('.g-pulls') && !popup(env)) {
        assert.ok(env.root.querySelector('.g-pulls-how').textContent === 'シード権でレア券、3位以内でスーパー券');
        left = handOf(env);
        const on = spendOf(view.phase, view, left);
        if (on !== 'normal') left[on] -= 1;
      }
    },
  });
  assert.ok(seen.got > 3, JSON.stringify(seen));
});

test('引く演出：当たりのない1回は約2秒まで。当たりがあれば、名前と数が結果と同じ1枚が出る。券が違っても、結果は演出の前に決まっている', () => {
  const t = load();
  const length = { plain: [], hit: [] };
  let now = null;
  play(t, 4, {
    look(ui, env, cue) {
      if (!cue || ui.app.screen !== 'train' || cue.name === 'season') { now = null; return; }
      if (!now) { now = { state: JSON.stringify(ui.app.state), ms: cue.beats.reduce((n, b) => n + ui.motion.ms.train[b], 0) }; length[cue.beats.includes('hit') ? 'hit' : 'plain'].push(now.ms); }
      assert.equal(JSON.stringify(ui.app.state), now.state);
      const stage = env.root.querySelector('.g-stage');
      assert.equal(!!stage, ['spin', 'hit'].includes(cue.name));
      if (cue.name !== 'hit') return;
      const meet = !!env.root.querySelector('.g-cards');
      const ids = meet ? ui.app.state.members.filter((m) => m.grade === 1).map((m) => m.id) : all(env, 'g-row').map((r) => r.attrs['data-person']).filter(Boolean);
      const score = meet ? paceScore(t.D, ui.app.state) : gainOf(cue.before, ui.view());
      const { hits } = turnedIn(ids, cue, score, meet);
      const m = ui.view().members.find((x) => x.id === hits[cue.step].id);
      const words = stage.textContent;
      assert.ok(words.includes(ui.surname(m.name)), words);
      assert.equal(stage.attrs['data-best'], hits[cue.step].score >= (meet ? 4 : 22) ? 'dopa' : 'super');
      if (!meet) assert.ok(words.includes('+' + hits[cue.step].score), words);
    },
  });
  assert.ok(length.plain.length > 5 && length.hit.length > 5, JSON.stringify(length));
  assert.ok(Math.max(...length.plain) <= 2100, JSON.stringify(length));
  assert.ok(Math.max(...length.hit) <= 6400, JSON.stringify(length));
  console.log(`# 引く演出：当たりなし ${length.plain.length}回・最長 ${Math.max(...length.plain)}ms ／ 当たり ${length.hit.length}回・平均 ${Math.round(length.hit.reduce((a, b) => a + b) / length.hit.length)}ms`);
});

test('引退：契約更新の画面に、春と同じ一覧が出る。引退の札は4年生だけに付き、空く区間が、次の春の空きと一致する', () => {
  const t = load();
  let want = null;
  const seen = { years: 0, open: 0, dismissed: 0 };
  play(t, 3, {
    look(ui, env, cue) {
      if (cue) return;
      const view = ui.view();
      if (view.phase === 'review') {
        const rows = all(env, 'g-row');
        if (view.review.verdict === 'dismissed') { seen.dismissed += 1; return assert.equal(rows.length, 0); }
        assert.deepEqual(rows.map((r) => r.attrs['data-person']).filter(Boolean).sort(), view.members.map((m) => m.id).sort());
        const out = rows.filter((r) => 'data-leave' in r.attrs);
        assert.deepEqual(out.map((r) => r.attrs['data-person']).sort(), view.members.filter((m) => m.grade === 4).map((m) => m.id).sort());
        assert.equal(out.length, view.review.next.leaves.length);
        for (const r of rows) assert.equal(r.textContent.includes('引退'), out.includes(r));
        for (const r of rows) assert.equal(r.querySelector('.g-abilities').childNodes.length, 5);
        want = out.map((r) => r.textContent.match(/^([1-8])区/)).filter(Boolean).map((m) => +m[1]).sort();
        assert.ok(env.root.querySelector('.g-retire').textContent.startsWith(`4年生${out.length}人が引退${want.length ? want.map((n) => n + '区').join('・') + 'が空く' : '空く区間はない'}`));
        seen.years += 1;
        seen.open += want.length;
      } else if (view.phase === 'recruit' && want) {
        assert.deepEqual(runners(env).map((id, i) => (id ? null : i + 1)).filter(Boolean), want);
        want = null;
      }
    },
  });
  assert.ok(seen.years > 5 && seen.open > 5, JSON.stringify(seen));
});

test('ガチャ券は、同じ部員・同じ運で、伸びと新入生を強くするだけ。素質は変わらず、config は元に戻る', () => {
  const { D } = load();
  const P = D.simple.policy;
  const before = JSON.stringify(D.config);
  const fresh = D.engine.create({ seed: 3, mode: 'normal', school: SCHOOL, carry: D.save.carry(D.save.emptyProfile()) });
  const total = (s) => s.members.reduce((a, m) => a + D.member.total(m), 0);
  const scouted = ['normal', 'rare', 'super'].map((k) => P.scout(fresh, k));
  assert.equal(scouted[0], fresh);
  const power = scouted.map((s) => s.candidates.reduce((a, m) => a + D.member.total(m), 0));
  assert.ok(power[0] < power[1] && power[1] < power[2], power.join());
  const joined = D.engine.apply(fresh, { type: 'recruit', picks: [0, 1, 2] }).state;
  const a = P.train(D.engine.view(joined));
  const trained = ['normal', 'rare', 'super'].map((k) => P.boost(k, () => D.engine.apply(joined, a)));
  const grown = trained.map((x) => total(x.state) - total(joined));
  assert.ok(grown[0] < grown[1] && grown[1] < grown[2], grown.join());
  const paces = trained.map((x) => x.events.filter((e) => e.type === 'opened').map((e) => e.memberId + e.pace.key).join());
  assert.equal(new Set(paces).size, 1);
  assert.equal(JSON.stringify(D.config), before);
});

test('券のなかった版のセーブと、こわれた記録からも、続けられる', () => {
  const storage = new Map();
  const a = load({ storage });
  play(a, 7, { until: (v) => v.year === 4 && v.phase === 'train' });
  const kept = JSON.parse(storage.get('dopaekiden.simple.lineup'));
  assert.equal(kept.year, 4);
  for (const old of [JSON.stringify({ year: 4, lineup: kept.lineup }), null, '{', 'null', JSON.stringify({ year: 4, lineup: ['x'], tickets: { rare: -1, super: 'a' } }), JSON.stringify({ year: 4, lineup: Array(8).fill('nobody'), tickets: { rare: 1 } })]) {
    const copy = new Map(storage);
    if (old === null) copy.delete('dopaekiden.simple.lineup'); else copy.set('dopaekiden.simple.lineup', old);
    const b = load({ storage: copy });
    assert.equal(b.ui.restore(), false);
    b.ui.resume();
    b.resumed = true;
    const award = b.D.simple.policy.award(b.ui.view().history.at(-1), b.ui.view().money.sponsors);
    assert.deepEqual(handOf(b.env), Object.fromEntries(['rare', 'super'].map((k) => [k, award.filter((x) => x.kind === k).reduce((n, x) => n + x.n, 0)])));
    play(b, 7, { skip: true, until: (v) => v.year === 6 });
  }
});

test('称号の効果：取った次の年から、その区間・その天候の日だけ効く。走り終えた区間のタイムは変わらない。どこでも同じ数', () => {
  const { D } = load();
  const P = D.simple.policy;
  const T = P.titles;
  const win = (year, section, more) => ({ year, section, time: 3600, isRecord: false, weather: 'sunny', ...more });
  const plus = (prizes, year, no) => P.plusOf(prizes, year, no);
  assert.equal(plus([win(2, 2)], 2, 2), 0); // 取った年は、まだ
  assert.equal(plus([win(2, 2)], 3, 2), T.section);
  assert.equal(plus([win(2, 2)], 3, 3), 0);
  assert.equal(plus([win(2, 2, { isRecord: true })], 3, 2), T.section + T.record);
  assert.equal(plus([win(2, 2), win(3, 2)], 4, 2), T.section + T.face);
  assert.equal(plus([win(2, 2), win(3, 5)], 4, 7), T.all);
  assert.deepEqual(P.effectsOf([win(2, 1, { weather: 'snow' })], 3, null).filter((e) => e.weather).map((e) => e.sec), [T.weather]);
  assert.deepEqual(P.effectsOf([win(2, 1, { weather: 'snow' })], 3, 'snow').filter((e) => e.weather).map((e) => e.sec), [T.liked]);
  assert.deepEqual(JSON.stringify(P.effectsOf(3, 5, null)), '[]');

  // 通しで：タイムは、走ったあとに区間賞が付いても動かない。並びの力は、画面と本番で同じ
  const start = (seed) => D.engine.create({ seed, mode: 'normal', school: SCHOOL, carry: D.save.carry(D.save.emptyProfile()) });
  let titled = 0;
  let ran = [];
  const api = {
    view: D.engine.view, recruitBoard: D.engine.recruitBoard,
    apply(s, a) {
      const next = D.engine.apply(s, a).state;
      const v = D.engine.view(next);
      if (a.type === 'enter') ran = [];
      if (a.type === 'run') {
        assert.deepEqual(v.race.runs.slice(0, -1).map((r) => r.time), ran);
        ran = v.race.runs.map((r) => r.time);
        const run = v.race.runs.at(-1);
        const m = v.members.find((x) => x.id === run.memberId);
        const n = plus(m.won, v.year, run.section);
        if (n) {
          titled += 1;
          const section = D.config.race.sections[run.section - 1];
          const raw = next.members.find((x) => x.id === m.id);
          const bare = section.weights.reduce((t, w) => t + raw.abilities[w.ability] * w.weight, 0);
          assert.ok(Math.abs(D.member.fit(raw, section) - (bare + n)) < 1e-9);
          assert.equal(D.race.viewFits([raw], D.race.viewForecasts(next.sky))[m.id][run.section - 1].value, Math.floor(D.member.fit(raw, section)));
          const plain = D.race.perform(section, { ...raw, prizes: [] }, next.day.forms[m.id], run.call, run.weather, next.day.slips[m.id], next.day.likes[m.id]).time;
          assert.ok(run.time <= plain, `${run.time} ${plain}`);
        }
      }
      return next;
    },
  };
  for (let seed = 1; seed <= 6; seed += 1) P.play(api, start(seed), () => 0, (when, view, have) => (have.super ? 'super' : have.rare ? 'rare' : 'normal'));
  assert.ok(titled > 3, String(titled));
});

test('いまの版には、称号の効果もガチャ券も入らない', () => {
  const D = loadEngineFast();
  assert.equal(D.member.fit.titled, undefined);
  const m = { abilities: { speed: 50, stamina: 50, mountain: 50, rough: 50, nerve: 50 }, prizes: [{ year: 1, section: 4, time: 1, isRecord: true, weather: 'snow' }] };
  assert.equal(D.member.fit(m, D.config.race.sections[3]), 50);
  assert.ok(!/policy|simple/.test(fs.readFileSync(path.join(ROOT, 'src/engine/order.json'), 'utf8')));
});

test('走っている間は、1回も押さずに進む。1年の押す数と、本番1回の長さ', () => {
  const t = load();
  const { taps, races } = play(t, 6);
  const sec = races.map((ms) => ms / 1000);
  assert.ok(sec.every((x) => x > 20 && x < 50), sec.join());
  const ran = t.ui.view().history.filter((y) => y.ran && y.year < 10).map((y) => taps[y.year]);
  console.log(`# 本番1回 ${Math.min(...sec).toFixed(0)}〜${Math.max(...sec).toFixed(0)}秒、本番のある年の押す数 ${Math.min(...ran)}〜${Math.max(...ran)}回（平均 ${(ran.reduce((a, b) => a + b, 0) / ran.length).toFixed(1)}）`);
});

test('裏に回っている間は、進まない', () => {
  const t = load();
  play(t, 6, { until: (v) => v.phase === 'race' && v.race.runs.length === 2 });
  const { ui, env } = t;
  while (ui.app.cue) advance(env, 50);
  const n = () => ui.view().race.runs.length;
  const at = n();
  env.doc.hidden = true;
  advance(env, 8000);
  assert.equal(n(), at);
  env.doc.hidden = false;
  advance(env, 4000);
  assert.ok(n() > at);
});

test('爆発ねらいの人だけ声の仕組みを使い、本番力が高いほど激走が多くブレーキが少ない', () => {
  const { D } = load();
  const at = (nerve, call) => Object.fromEntries(D.slot.raceProbabilities(nerve, call).map((o) => [o.tier.key, o.prob]));
  const of = (nerve) => at(nerve, D.simple.policy.burstOf({ abilities: [{ key: 'nerve', value: nerve }] }));
  for (const [low, high] of [[45, 65], [65, 80]]) { assert.ok(of(high).blaze > of(low).blaze); assert.ok(of(high).brake < of(low).brake); }
  for (const n of [45, 65, 80]) { assert.ok(of(n).blaze > 4 * at(n, null).blaze); assert.ok(of(n).brake > at(n, null).brake); }
});

// 偽の音の出口。鳴らした音の数と、止める・始めるを数える
function speaker({ fails = false } = {}) {
  const log = { closed: 0, made: 0, started: 0, resumed: 0, suspended: 0, ctx: null };
  const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime(v) { assert.ok(v > 0); }, setTargetAtTime() {}, cancelScheduledValues() {} });
  const node = () => ({ gain: param(), frequency: param(), connect() {}, disconnect() {}, start(at) { assert.ok(Number.isFinite(at)); log.started += 1; }, stop(at) { assert.ok(Number.isFinite(at)); } });
  log.Context = function () {
    if (fails) throw new Error('使えない');
    log.made += 1;
    log.ctx = this;
    Object.assign(this, {
      state: 'suspended', currentTime: 0, sampleRate: 100, destination: {}, createBuffer: (c, n) => ({ getChannelData: () => new Float32Array(n) }),
      resume() { log.resumed += 1; this.state = 'running'; return Promise.resolve(); }, suspend() { log.suspended += 1; this.state = 'suspended'; return Promise.resolve(); },
      close() { log.closed += 1; return Promise.resolve(); },
    });
    for (const k of ['Gain', 'Oscillator', 'BiquadFilter', 'BufferSource', 'DynamicsCompressor']) this['create' + k] = node;
  };
  return log;
}

test('音：場面ごとに1回だけ、結果に合った音が鳴る。鳴らしても、結果は変わらない', () => {
  const t = load();
  const { sound } = t.D.simple;
  const heard = [];
  sound.play = (name, value) => { assert.ok(sound.names.includes(name), name); heard.push([name, value, t.ui.app.cue && t.ui.app.cue.name]); };
  const scenes = new Set();
  sound.scene = (name) => { assert.ok(sound.songs.includes(name)); scenes.add(name); };
  play(t, 1);
  const { history } = t.ui.view();
  const count = (name) => heard.filter((x) => x[0] === name).length;
  const ran = history.filter((h) => h.ran).length;
  const years = history.length;
  assert.deepEqual([...scenes].sort(), ['day', 'race', 'think']);
  assert.equal(count('pull'), years * 4);
  assert.equal(count('spin'), years * 4);
  assert.equal(count('card') + count('grow') + count('hit'), years * (3 + 3 * 12)); // 1人に1回
  assert.ok(count('hit') > 5 && count('hit') < years * 4, `当たりの演出 ${count('hit')}回`);
  heard.forEach((x, i) => { if (x[0] === 'spin') assert.equal(x[1].best !== null, heard.slice(i + 1).find((y) => ['spin', 'hit'].includes(y[0]))?.[0] === 'hit', '前ぶれが、結果と食い違う'); });
  assert.equal(count('season'), years * 3);
  assert.equal(count('decide'), ran * 2);
  assert.equal(count('sky'), ran * 2);
  assert.equal(count('run'), ran * 8);
  assert.equal(count('place'), ran * 8);
  assert.ok(heard.filter((x) => x[0] === 'place').every((x) => x[1] >= 1 && x[1] <= 16));
  assert.equal(count('win'), history.filter((h) => h.won).length);
  assert.ok(count('win') > 0 && count('ticket') > 0 && count('land') > 0);
  assert.deepEqual(JSON.parse(JSON.stringify(history)), JSON.parse(JSON.stringify(t.D.engine.view(career(t.D, 1)).history)));
});

test('音：押すまでは用意しない。切りかえは「音あり → 効果音 → 音なし」で、端末に残る。裏に回ると止まる', () => {
  const storage = new Map();
  const out = speaker();
  const t = load({ storage, audio: out.Context });
  const { ui, env } = t;
  const { sound } = t.D.simple;
  ui.app.profile = t.D.save.emptyProfile();
  ui.show('title');
  sound.play('win');
  assert.equal(out.made, 0);
  const button = () => env.root.querySelector('[data-key="sound"]');
  assert.equal(button().textContent, '音あり');
  tap(env, env.root); // どこを押しても、用意できる
  assert.equal(out.made, 1);
  assert.ok(out.started > 0, '曲が始まらない');
  for (const name of sound.names) { const n = out.started; sound.play(name, { grow: { i: 3, tier: 'rare' }, spin: { kind: 'super', best: 'dopa', sec: 1.4 }, hit: { tier: 'dopa', i: 2 }, season: 1, place: 1, mix: 1, land: 1 }[name]); assert.ok(out.started > n, name); }
  env.doc.hidden = true;
  env.listeners.visibilitychange.forEach((fn) => fn());
  assert.equal(out.ctx.state, 'suspended');
  env.doc.hidden = false;
  env.listeners.visibilitychange.forEach((fn) => fn());
  assert.equal(out.ctx.state, 'running');
  advance(env, 450);
  tap(env, button());
  assert.equal(button().textContent, '効果音');
  advance(env, 2000);
  const n = out.started;
  out.ctx.currentTime += 30;
  advance(env, 2000);
  assert.equal(out.started, n, '曲が止まっていない');
  sound.play('tap');
  assert.equal(out.started, n + 1);
  tap(env, button());
  assert.equal(button().textContent, '音なし');
  sound.play('win');
  assert.equal(out.started, n + 1);
  assert.equal(out.ctx.state, 'suspended');
  const again = load({ storage, audio: out.Context });
  assert.equal(again.D.simple.sound.mode(), 'off');
  tap(again.env, again.env.root);
  assert.equal(out.made, 1, '音なしなのに、用意した');
});

test('音：iPhone のマナーモードでも鳴るように、音楽と同じ扱いにする。効かない枠と古い iPhone では、無音の音声を流す。音なしで手放す', async () => {
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';
  const fixed = { get type() { return 'auto'; }, set type(v) { /* 枠の中では、無視される */ } };
  for (const [name, navigator, silent] of [['新しい iPhone', { userAgent: IPHONE, audioSession: { type: 'auto' } }, false], ['枠の中', { userAgent: IPHONE, audioSession: fixed }, true], ['古い iPhone', { userAgent: IPHONE }, true], ['ほか', { userAgent: 'Mozilla/5.0 (Linux; Android 15)' }, false]]) {
    const out = speaker();
    const t = load({ audio: out.Context, navigator });
    const made = [];
    const create = t.env.doc.createElement;
    t.env.doc.createElement = (tag) => {
      const n = create(tag);
      if (tag === 'audio') { made.push(n); Object.assign(n, { paused: true, play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; } }); }
      return n;
    };
    tap(t.env, t.env.root);
    assert.equal(out.ctx.state, 'running', name);
    assert.equal(made.length, silent ? 1 : 0, name);
    if (silent) { assert.equal(made[0].paused, false); assert.equal(made[0].loop, true); assert.equal(Buffer.from(made[0].src.split(',')[1], 'base64').length, 4044); }
    if (name === '新しい iPhone') assert.equal(navigator.audioSession.type, 'playback');
    t.D.simple.sound.next();
    t.D.simple.sound.next(); // 音なし
    assert.equal(out.ctx.state, 'suspended');
    if (silent) assert.equal(made[0].paused, true);
    if (name === '新しい iPhone') assert.equal(navigator.audioSession.type, 'auto');
  }
});

test('音：時計が止まったままなら、次に押したときに作り直す。1つの音が失敗しても、次は鳴る', () => {
  const out = speaker();
  const t = load({ audio: out.Context });
  const { sound } = t.D.simple;
  for (let i = 0; i < 3; i += 1) { tap(t.env, t.env.root); out.ctx.currentTime += 1; advance(t.env, 600); } // 進んでいる間は、作り直さない
  assert.equal(out.made, 1);
  for (let i = 0; i < 2; i += 1) { tap(t.env, t.env.root); advance(t.env, 600); }
  assert.equal(out.made, 2);
  assert.equal(out.closed, 1);
  assert.equal(out.ctx.state, 'running');
  const make = out.ctx.createOscillator;
  out.ctx.createOscillator = () => { throw new Error('いちどだけ'); };
  sound.play('tap');
  out.ctx.createOscillator = make;
  const n = out.started;
  sound.play('tap');
  assert.equal(out.started, n + 1);
});

test('名前は「ドパ襷」だけ：公開の1枚に、作っている間の呼び名が出ない', () => {
  const html = fs.readFileSync(path.join(ROOT, 'dist/index.html'), 'utf8');
  assert.match(html, /<title>ドパ襷<\/title>/);
  assert.ok(!/かんたん版|簡単版|試遊版|公開版/.test(html));
});

test('音が使えない端末・音の用意で失敗する端末でも、最後まで遊べる。演出の途中で音を切りかえても、演出は終わらない', () => {
  for (const audio of [undefined, speaker({ fails: true }).Context, speaker().Context]) {
    const t = load({ audio });
    let turned = 0;
    play(t, 2, {
      look(ui, env, cue) {
        const button = cue && env.root.querySelector('[data-key="sound"]');
        if (!button || turned > 5) return;
        const at = [cue.name, cue.step];
        tap(env, button);
        turned += 1;
        assert.deepEqual([ui.app.cue.name, ui.app.cue.step], at);
      },
    });
    assert.equal(turned, 6);
  }
});

test('春の保存から続けられ、いまの版の保存には触らない', () => {
  const storage = new Map([['dopaekiden.v1', 'いまの版の記録']]);
  const a = load({ storage });
  play(a, 7, { until: (v) => v.year === 3 && v.phase === 'train' }); // 3年目の、新入生を引いたあとで閉じる
  const b = load({ storage });
  assert.equal(b.ui.restore(), false);
  b.ui.resume();
  b.resumed = true;
  play(b, 7);
  assert.deepEqual(JSON.parse(JSON.stringify(b.ui.view().history)), JSON.parse(JSON.stringify(b.D.engine.view(career(b.D, 7)).history)));
  assert.equal(storage.get('dopaekiden.v1'), 'いまの版の記録');
});
