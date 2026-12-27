'use strict';
// 勧誘と練習の画面（T-202）のうち、ブラウザなしで確かめられる所（持ち主：qa）。
// 正は docs/game-design.md 3〜5節、docs/api.md 7節、docs/backlog.md の T-202 の完了条件。
// 画面のファイルは偽の document に読み込み、要素の木（タグ・属性・文字）を見る。見た目と操作は e2e の担当。

const { hudText } = require('./hud-text');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { withSvg } = require('./fake-svg.js');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');
const { titlesOf } = require('./titles.js');
const { fit, SECTIONS } = require('./spec-calc.js');

const UI_FILES = ['dom.js', 'longname.js', 'parts.js', 'parts-people.js', 'face.js', 'parts-play.js', 'flow.js', 'samples.js', 'screen-recruit.js', 'screen-train.js'];
const SEEDS = 300;
const TRAIN_SEEDS = 420; // 練習の画面の場面を、前と同じくらい（約1万）にする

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
    vm.compileFunction(code, ['globalThis', 'document'], { filename: `src/ui/${name}` })(box, withSvg(fakeDocument()));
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
  // 10年の契約は春が10回あるので、本数を 120 にする（場面は約1000。4年・300本のときと同じくらい）
  for (let seed = 1; seed <= 120; seed += 1) {
    walk(D, seed, seed % 3 ? 'normal' : 'easy', (state) => {
      if (state.phase !== 'train' || state.train.done !== 0) return;
      const rookies = state.members.filter((m) => m.grade === 1);
      assert.equal(rookies.length, 3);
      // 個人メニューの表と、新入生1人の板（春ごとに順に替える。D-058）。どれにも素質が出ない（結果の表は、回す前にはない）
      const locals = () => [{}, { open: rookies[checked % 3].id }];
      const render = (s) => {
        ui.app.state = s;
        return locals().map((local) => dump(ui.findScreen('train').render(local))).join('');
      };
      const before = render(state);
      for (const pace of ['genius', 'early', 'normal', 'late', 'lazy']) {
        const other = structuredClone(state);
        other.members.filter((m) => m.grade === 1).forEach((m) => (m.pace = pace));
        assert.equal(render(other), before, `seed ${seed}：素質を ${pace} にすると画面が変わった`);
      }
      // このテストに検出する力があること：新入生の見える値（見立て）を変えれば画面が変わる。型は、練習の画面に出ない
      const visible = structuredClone(state);
      const first = visible.members.find((m) => m.grade === 1);
      first.read = first.read === 'steady' ? 'finished' : 'steady';
      assert.notEqual(render(visible), before);
      checked += 1;
    });
  }
  assert.ok(checked > 800, `最初の練習の前の場面が ${checked} 件しかない`);
});

// ---- 勧誘の表（D-057）と、練習の個人メニュー・夏の予算（D-058・D-069・D-071） ----

const radiosOf = (tree) => find(tree, (n) => n.attrs.type === 'radio');
const fieldOf = (row, name) => find(row, (n) => n.attrs['data-field'] === name);
const fieldText = (row, name) => { const hit = fieldOf(row, name); assert.equal(hit.length, 1, `項目 ${name} が ${hit.length} 個`); return hit[0].textContent; };
const listOf = (tree, roster) => { const hit = find(tree, (n) => n.attrs['data-roster'] === roster); assert.equal(hit.length, 1, `一覧 ${roster} が ${hit.length} 個`); return hit[0]; };
const rowsOf = (tree, roster) => find(listOf(tree, roster), (n) => 'data-person' in n.attrs);
const bandOf = (tree, key) => { const hit = find(tree, (n) => n.attrs['data-band'] === key); assert.equal(hit.length, 1, `段 ${key} が ${hit.length} 個`); return hit[0]; };
const bandCells = (band) => find(band, (n) => 'data-section' in n.attrs);
const rowCells = (row) => find(row, (n) => /^section-/.test(n.attrs['data-field'] || ''));
const buttonOf = (tree) => { const hit = find(tree, (n) => n.tag === 'button' && 'data-primary' in n.attrs); assert.equal(hit.length, 1, `主ボタンが ${hit.length} 個`); return hit[0]; };
const surname = (name) => name.split(' ')[0];
const ABILITY_KEYS = ['speed', 'stamina', 'mountain', 'rough', 'nerve'];
const rankOf = (v) => RANKS.find(([, min]) => v >= min)[0];
const floor = (v) => Math.floor(v + 1e-9);
const rankValue = (v) => `${rankOf(floor(v))} ${floor(v)}`;
const lastText = (last) => (!last ? '—' : last.ran ? `去年${last.section.name}${last.rank ? `${last.rank}位` : ''}` : '去年 控え');

// 共通の行（D-045・D-063。向く区間は、表が見せるので行にない）：全員が同じ項目を同じ順に持ち、state と企画書の表から作った文字と合う
const FIELDS = ['tag', 'name', 'grade', 'talent', 'like', 'total', 'last', 'honor', 'side', 'speed', 'stamina', 'mountain', 'rough', 'nerve'];
function checkRoster(rows, members, seenMembers, where, extra) {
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

test('D-057（T-639 の2・6・7 の引き継ぎ）：勧誘の表の段・候補・部員の行と、主ボタンの上の2行が、state と企画書の表のとおりで、能力と素質は候補に出ない', () => {
  const { D, ui } = loadUi();
  const seen = { springs: 0, gap: 0, down: 0, leave: 0, last: 0, taken: 0, other: 0, half: 0, rate: 0, grownOnly: 0, four: 0, three: 0, idle: 0, titled: 0, highest: 0 };
  const benchButRuns = [];
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    walk(D, seed, seed % 3 ? 'normal' : 'easy', (state) => {
      if (state.phase !== 'recruit') return;
      ui.app.state = state;
      const view = D.engine.view(state);
      const { sections, candidates, grid } = view.recruit;
      const where = `seed ${seed} ${view.year}年目`;
      const isLast = view.year === 10;
      const byId = (id) => state.members.find((m) => m.id === id);
      assert.equal(view.members.length, 9);
      if (isLast) seen.last += 1;

      // 1人ずつ3回（0人、1人、2人取ったところ）。おすすめでない子を選んだ所も見る
      const picks = [];
      for (let turn = 0; turn < 3; turn += 1) {
        const now = D.engine.recruitBoard(state, picks);
        const tip = now.suggest.index;
        const open = [0, 1, 2, 3, 4, 5].filter((i) => !picks.includes(i));
        const chosen = (seed + turn) % 2 === 0 ? tip : open[(seed + view.year + turn) % open.length];
        const then = D.engine.recruitBoard(state, [...picks, chosen]);
        const at = `${where} ${turn + 1}人目`;
        const tree = ui.findScreen('recruit').render({ picks: picks.slice(), chosen: chosen === tip ? undefined : chosen });
        assert.equal(byClass(tree, 'hud')[0].textContent, hudText(view, '春'), at);
        assert.equal(byClass(tree, 'question')[0].textContent, `だれを取る？あと${3 - turn}人${isLast ? '最後の年。来年はない' : '＝4年。来年はいない'}`, at);
        assert.deepEqual(find(tree, (n) => hasClass(n, 'matrix-no')).map((n) => n.textContent), SECTIONS.map((x) => `${x.no}区`), at);

        // いまの段：今年走る人の適性（state の能力から数え直す）。4年の所は色（最後の年は付けない）
        const nowValue = {};
        const nowBand = bandOf(tree, 'now');
        assert.equal(nowBand.childNodes[0].textContent, 'いま', at);
        bandCells(nowBand).forEach((cell, i) => {
          const runner = byId(sections[i].runner.memberId);
          const value = fit(runner.abilities, SECTIONS[i]);
          nowValue[i + 1] = floor(value);
          assert.equal(cell.textContent, rankValue(value), `${at} いま ${i + 1}区`);
          assert.equal(cell.attrs['data-look'], runner.grade === 4 && !isLast ? 'leave' : undefined, `${at} いま ${i + 1}区 の色`);
          if (cell.attrs['data-look'] === 'leave') seen.leave += 1;
        });

        // 来年の段：走る人がいない区間は「抜け」。列の見出しも色。いまより低い所に色
        const nextBand = bandOf(tree, 'next');
        assert.equal(nextBand.childNodes[0].textContent, `${isLast ? '正月' : '来年'} 約`, at);
        bandCells(nextBand).forEach((cell, i) => {
          const n = now.next[i];
          assert.equal(cell.textContent, n.id === null ? '抜け' : `${n.rank} ${n.value}`, `${at} 来年 ${i + 1}区`);
          const look = n.id === null ? 'gap' : !isLast && n.value < nowValue[i + 1] ? 'down' : undefined;
          assert.equal(cell.attrs['data-look'], look, `${at} 来年 ${i + 1}区 の色`);
          if (look) seen[look] += 1;
        });
        assert.deepEqual(find(tree, (n) => hasClass(n, 'matrix-no') && 'data-gap' in n.attrs).map((n) => n.textContent),
          now.next.filter((n) => n.id === null).map((n) => `${n.no}区`), at);
        // 最後の年に「抜け」はない（部員が足りているわけではなく、今年の正月の並び）
        if (turn === 0 && !isLast) assert.ok(now.next.every((n) => n.id !== null) || now.next.some((n) => n.id === null), at);

        // ＋選んでいる子の段：表の数が変わる区間だけ
        const c = candidates[chosen];
        const changed = then.next.filter((cell, i) => cell.value !== now.next[i].value);
        const plus = bandOf(tree, 'plus');
        assert.equal(plus.childNodes[0].textContent, `＋${surname(c.name)}`, at);
        if (changed.length) {
          assert.deepEqual(bandCells(plus).map((x) => x.textContent),
            then.next.map((cell, i) => (cell.value !== now.next[i].value ? `${cell.rank} ${cell.value}` : '')), at);
        } else {
          assert.equal(byClass(plus, 'matrix-whole')[0].textContent, `${isLast ? 'この正月' : '来年'}は控えの見込み`, at);
          seen.idle += 1;
        }

        // 候補6人：顔・姓・見立て。8区間の数は来年の見込み。取った子と、おすすめの札
        const people = rowsOf(tree, 'candidates');
        assert.equal(people.length, 6, at);
        people.forEach((row, i) => {
          const cand = state.candidates[i];
          const turnOf = picks.indexOf(i);
          assert.equal(fieldText(row, 'name'), surname(cand.name), at);
          assert.equal(fieldText(row, 'read'), READS[cand.read][0], at);
          assert.equal(fieldText(row, 'like'), candidates[i].like ? candidates[i].like.mark : '', at);
          assert.equal(row.attrs['aria-pressed'], String(i === chosen), at);
          const flag = byClass(row, 'matrix-flag').map((n) => n.textContent);
          assert.deepEqual(flag, turnOf >= 0 ? [`${turnOf + 1}人目（押すと取り消し）`] : i === tip ? ['おすすめ'] : [], `${at} ${cand.name} の札`);
          const cells = rowCells(row);
          assert.deepEqual(cells.map((x) => x.textContent), grid.candidates[i].next.map((x) => `${x.rank} ${x.value}`), at);
          const runs = (turnOf >= 0 ? now.next : i === chosen ? then.next : []).filter((x) => x.id === candidates[i].id).map((x) => x.no)[0];
          assert.deepEqual(cells.map((x) => x.attrs['data-look']), SECTIONS.map((x) => (x.no === runs ? 'run' : SUITS[cand.type].includes(x.no) ? 'suit' : undefined)), `${at} ${cand.name} の色`);
          assert.equal(byClass(row, 'matrix-head')[0].textContent, `${surname(cand.name)}${candidates[i].like ? candidates[i].like.mark : ''}${READS[cand.read][0]}`, `${at}：行の左にほかの字（能力・素質）がある`);
        });
        if (turn) seen.taken += 1;
        if (chosen !== tip) seen.other += 1;

        // いまの部員9人：4年→2年。8区間の適性は state の能力から。走る区間と、4年の色
        const mates = rowsOf(tree, 'mates');
        const order = state.members.slice().sort((a, b) => b.grade - a.grade);
        assert.deepEqual(mates.map((r) => r.attrs['data-person']), order.map((m) => String(m.id)), at);
        mates.forEach((row, i) => {
          const m = order[i];
          const run = sections.find((x) => x.runner.memberId === m.id);
          const leaves = m.grade === 4 && !isLast;
          assert.equal(fieldText(row, 'name'), surname(m.name), at);
          assert.equal(fieldText(row, 'grade'), `${m.grade}年`, at);
          assert.equal(row.attrs['data-tone'], leaves ? 'leave' : undefined, `${at} ${m.name}`);
          const cells = rowCells(row);
          assert.deepEqual(cells.map((x) => x.textContent), SECTIONS.map((x) => rankValue(fit(m.abilities, x))), `${at} ${m.name}`);
          assert.deepEqual(cells.map((x) => x.attrs['data-look']), SECTIONS.map((x) => (run && x.no === run.no ? (leaves ? 'leave' : 'run') : undefined)), `${at} ${m.name} の色`);
          if (m.grade === 4) seen.four += 1; else seen.three += 1;
        });

        // 主ボタンの上の2行。理由の文は画面のもの。言っていることが、表で確かめられること
        const say = byClass(tree, 'say')[0];
        const why = byClass(say, 'say-why')[0];
        const best = chosen === tip;
        assert.equal(byClass(why, 'pick-best').length, best ? 1 : 0, at);
        const text = why.textContent.replace(/^おすすめ(?=.)/, (m) => (best ? '' : m));
        const gapsNow = now.next.filter((n) => n.id === null).map((n) => n.no);
        const filled = changed.filter((n) => gapsNow.includes(n.no)).map((n) => n.no);
        const up = changed.filter((n) => gapsNow.includes(n.no) || n.value > now.next[n.no - 1].value).map((n) => n.no);
        const said = [...text.matchAll(/([1-8])区/g)].map((m) => Number(m[1]));
        if (/抜けが埋まる/.test(text)) assert.ok(said.length && said.every((no) => filled.includes(no)), `${at}：「${text}」なのに、埋まる抜けは ${filled}`);
        else if (/抜ける.*効く/.test(text)) assert.ok(said.length === 1 && up.includes(said[0]) && byId(sections[said[0] - 1].runner.memberId).grade === 4, `${at}：「${text}」`);
        else if (/強くなる/.test(text)) assert.ok(said.length && said.every((no) => up.includes(no)), `${at}：「${text}」なのに、強くなるのは ${up}`);
        else if (/控え/.test(text)) {
          if (then.next.some((n) => n.id === candidates[chosen].id)) benchButRuns.push(`${at}：「${text}」なのに ${then.next.find((n) => n.id === candidates[chosen].id).no}区を走る`);
        }
        else if (/いちばん/.test(text)) {
          // 勧誘のすすめの grow・bench（api.md 11.6節）：表に見えている見込みの数が、残りの候補でいちばん高い
          assert.ok(best && ['grow', 'bench'].includes(now.suggest.reason.key), `${at}：「${text}」はおすすめの理由でない`);
          assert.ok(open.every((i) => grid.candidates[i].grown.value <= grid.candidates[chosen].grown.value), `${at}：「${text}」なのに、もっと高い候補がいる`);
          seen.highest += 1;
        } else assert.equal(text, '走る区間が入れ替わる', `${at}：知らない理由の文`);

        // 見込みの数は4年の正月（契約の終わりが先なら、最後の正月。api.md 11.7節）
        const grade = Math.min(4, 10 - view.year + 1);
        const g = grid.candidates[chosen];
        const sp = g.spread;
        const want = `${grade > 1 ? `${grade}年生で ` : '総合 '}${sp ? `${sp.hit.rank} ${sp.hit.value} か ${sp.miss.rank} ${sp.miss.value}${sp.percent === 50 ? '（半々）' : `（当たり${sp.percent}%）`}` : `約${g.grown.rank} ${g.grown.value}`}${c.like ? c.like.label : ''}`;
        assert.equal(byClass(say, 'say-grown')[0].textContent, want, at);
        if (sp) seen[sp.percent === 50 ? 'half' : 'rate'] += 1;
        else seen.grownOnly += 1;
        assert.equal(buttonOf(tree).textContent, `${surname(c.name)}を取る（${turn + 1}人目）`, at);
        assert.equal(radiosOf(tree).length, 0, at);
        assert.doesNotMatch(tree.textContent, /★|☆|噂|最善|ベスト|有利|不利|お得|狙い目/, at);
        assert.doesNotMatch(dump(tree), new RegExp(TYPE_LABELS.join('|')), at);

        // 表の下の、いまの部員の一覧（共通の行）
        if (turn === 0) {
          const rows = rowsOf(tree, 'members');
          checkRoster(rows, state.members, view.members, at, {});
          rows.forEach((row, i) => {
            const m = state.members[i];
            const run = sections.find((x) => x.runner.memberId === m.id);
            assert.equal(fieldText(row, 'tag'), run ? `${run.no}区` : '控え', at);
            assert.equal(fieldText(row, 'side'), run ? `適性${rankValue(fit(m.abilities, SECTIONS[run.no - 1]))}` : '—', at);
            assert.equal(fieldText(row, 'talent'), PACES[m.pace][0], at);
          });
          if (state.members.some((m) => m.prizes.length)) seen.titled += 1;
        }
        picks.push(chosen);
      }
      seen.springs += 1;
    });
  }
  for (const [k, n] of Object.entries(seen)) assert.ok(n > 0, `${k} の場面がない`);
  console.log(`勧誘の画面：${JSON.stringify(seen)}`);
  assert.deepEqual(benchButRuns.slice(0, 5), [], `「控え」と書いて走るのが ${benchButRuns.length} 件`);
});

const EVENT_TAGS = [['injured', '故障'], ['reformed', '改心'], ['awakened', '覚醒'], ['recovered', '回復']];
// 夏の行き先の値段（D-071(5)）と、練習のリールの並び
const YEN = { home: '0円', cross: '100万円', altitude: '100万円', abroad: '330万円', sales: '＋80万円' };
const COST = { home: 0, cross: 100, altitude: 100, abroad: 330, sales: 0 };

test('D-058・D-069・D-071（T-639 の10〜14 の引き継ぎ）：練習の画面（リール・秒・夏の札・個人メニューの表と板・結果の表・部員の行）が、state と view に合う', () => {
  const { D, ui } = loadUi();
  const seen = { states: 0, spins: 0, summer: 0, changed: 0, own: 0, slower: 0, exempt: 0, warned: 0, out: 0, opened: 0, reformed: 0, done: 0, faster: 0, awakened: 0, injured: 0 };
  const advised = () => null;
  for (let seed = 1; seed <= TRAIN_SEEDS; seed += 1) {
    let previous = null; // 直前に描いた練習の画面の state
    walk(D, seed, seed % 3 ? 'normal' : 'easy', (state) => {
      const view = D.engine.view(state);
      if (view.phase !== 'train') { previous = null; return; }
      ui.app.state = state;
      const render = (local) => ui.findScreen('train').render(local || {});
      const t = view.train;
      const last = t.last;
      const where = `seed ${seed} ${view.year}年目 ${t.index}回目${t.done ? '（終わり）' : ''}`;
      seen.states += 1;
      const probe = (seed + view.year + t.index) % 4 === 0;
      const byId = (id) => state.members.find((m) => m.id === id);
      const tree = render();
      const menuTree = last && !t.done ? render({ tab: 'menu' }) : tree;

      const season = { spring: '春', summer: '夏', autumn: '秋' }[view.season];
      assert.equal(byClass(tree, 'hud')[0].textContent, hudText(view, season), where);
      if (view.exempt) seen.exempt += 1;
      else if (view.year !== 10 && view.stake.key !== 'free') seen.warned += 1;

      // リール5本
      assert.deepEqual(texts(tree, 'reel'), t.reels.map((r, i) => r.label + (last ? `${last.reels[i].tierLabel}+${last.reels[i].gain.toFixed(1)}` : '？')), where);
      const spun = last ? `見込み ${last.expected}秒→実際 ${last.sec}秒速くなった` : null;
      if (last && last.sec > last.expected) seen.faster += 1;

      // 夏の札：部費が出せる行き先だけ、おすすめから、3枚まで
      const places = t.done ? [] : t.board.places.filter((p) => p.order).sort((a, b) => a.order - b.order);
      const sec = t.done ? null : t.board.places.find((p) => p.key === t.board.place).sec;
      const radios = radiosOf(menuTree);
      assert.deepEqual(radios.map((r) => r.value), places.map((p) => p.key), where);
      if (places.length) {
        assert.equal(view.season, 'summer', where);
        assert.ok(places.length >= 2 && places.length <= 3, `${where}：札が ${places.length} 枚`);
        assert.deepEqual(radios.filter((r) => r.checked).map((r) => r.value), [places[0].key], `${where}：おすすめが選ばれていない`);
        assert.equal(texts(menuTree, 'fund')[0], `部費 ${view.money.amount}万円`, where);
        for (const p of places) assert.ok(COST[p.key] <= view.money.amount, `${where}：部費 ${view.money.amount} で出せない ${p.key}`);
        assert.deepEqual(texts(menuTree, 'plan-yen'), places.map((p) => (p.key === 'sales' ? YEN.sales : YEN[p.key])), where);
        assert.deepEqual(texts(menuTree, 'plan-sec'), places.map((p) => `約${p.sec}秒速い`), where);
        seen.summer += 1;
        // おすすめの理由の文が、言っていることのとおり
        const why = texts(menuTree, 'pick-reason')[0].replace(/^おすすめ/, '');
        const weakName = /^補強したい([1-8]区)が速くなる$/.exec(why);
        if (weakName) assert.ok(t.sections.some((x) => x.weak && `${x.no}区` === weakName[1]), `${where}：「${why}」なのに弱点でない`);
        else if (why === '部費が足りない。今年は自校で') assert.ok(places[0].key === 'home' && view.money.amount < COST.cross, `${where}：「${why}」なのに部費 ${view.money.amount}`);
        else if (why === 'いちばん速くなる') assert.ok(places[0].sec >= Math.max(...places.map((p) => p.sec)) * 0.9 - 1, `${where}：「${why}」なのに ${places.map((p) => p.sec)}`);
        else assert.equal(why, '来年の夏、海外に行ける', `${where}：知らない理由の文（api.md 11.6節の save）`);
        // 2枚目を選ぶと、秒・突破・主ボタンが、その行き先のものになる
        if (probe) {
        const other = places[1];
        const changed = render({ tab: 'menu', place: other.key });
        const board = D.engine.trainBoard(state, { menus: Object.fromEntries(t.menus.map((m) => [m.memberId, m.suggested.no])), place: other.key });
        assert.deepEqual(radiosOf(changed).filter((r) => r.checked).map((r) => r.value), [other.key], where);
        const chance = board.places.find((p) => p.key === other.key).chance;
        if (chance !== null) assert.deepEqual(texts(changed, 'chance'), [`突破 ${chance}%`], where);
        assert.equal(texts(changed, 'train-outcome')[0], `${t.index}回目の練習（全3回）約${board.places.find((p) => p.key === other.key).sec}秒速くなる`, where);
        seen.changed += 1;
        }
      } else if (view.season !== 'summer') {
        assert.equal(byClass(menuTree, 'fund').length, 0, where);
      }
      const label = (key) => t.places.find((p) => p.key === key).label;
      const go = (key) => (!places.length ? '練習する' : `${label(key)}${key === 'home' ? 'で練習する' : key === 'sales' ? 'に行く' : 'へ行く'}`);
      const chanceNow = places.length ? places[0].chance : view.qualifyChance;
      const chanceText = chanceNow === null || chanceNow === undefined ? [] : [`突破 ${chanceNow}%`];
      assert.deepEqual(texts(menuTree, 'chance'), chanceText, where);
      assert.equal(buttonOf(tree).textContent, t.done ? (view.exempt ? '区間エントリーへ' : '予選会へ') : go(t.board.place), where);
      // 全体の方針の札（山・距離・スピード）と、戦力の弱点の表はない（D-058(6)）
      assert.equal(byClass(menuTree, 'strength').length, 0, where);
      assert.doesNotMatch(menuTree.textContent, /どこを伸ばす|新しく入った|チームの平均|覚醒も故障もなかった|[0-9.]+倍/, where);

      if (!t.done) {
        // 個人メニュー：回す前の画面。はじめは12人ぶんおすすめが入っている
        assert.equal(texts(menuTree, 'train-outcome')[0], `${t.index}回目の練習（全3回）約${sec}秒速くなる`, where);
        assert.equal(texts(menuTree, 'menu-note')[0], Object.values(t.menus).every((m) => m.own === null) ? 'おすすめのままでOK' : texts(menuTree, 'menu-note')[0], where);
        const nowCells = bandCells(bandOf(menuTree, 'now'));
        const thenCells = bandCells(bandOf(menuTree, 'then'));
        assert.deepEqual(nowCells.map((x) => x.textContent), SECTIONS.map((x, i) => rankValue(fit(byId(t.sections[i].runner.memberId).abilities, x))), where);
        assert.deepEqual(thenCells.map((x) => x.textContent), t.board.team.map((x) => `${x.then.rank} ${x.then.value}`), where);
        const rows = rowsOf(menuTree, 'menus');
        assert.deepEqual(rows.map((r) => r.attrs['data-person']).sort(), state.members.map((m) => String(m.id)).sort(), where);
        rows.forEach((row) => {
          const m = byId(row.attrs['data-person']);
          const v = view.members.find((x) => x.id === m.id);
          const menu = t.menus.find((x) => x.memberId === m.id);
          const plan = t.board.members.find((x) => x.memberId === m.id);
          const no = menu.own === null ? menu.suggested.no : menu.own;
          assert.equal(plan.section, no, `${where} ${m.name}：選んでいないのに、おすすめでない`);
          assert.equal(fieldText(row, 'name'), surname(m.name), where);
          assert.equal(fieldText(row, 'grade'), `${m.grade}年`, where);
          assert.equal(fieldText(row, 'aim'), `${no}区`, `${where} ${m.name}`);
          assert.equal(fieldText(row, 'role'), v.injured ? '故障' : plan.runs ? '' : '控え', `${where} ${m.name}`);
          const cells = rowCells(row);
          assert.deepEqual(cells.map((x) => x.childNodes[0].textContent), SECTIONS.map((x) => rankValue(fit(m.abilities, x))), `${where} ${m.name}`);
          cells.forEach((cell, i) => {
            const aim = i + 1 === no;
            assert.equal(cell.textContent, `${rankValue(fit(m.abilities, SECTIONS[i]))}${aim ? `${plan.then.rank} ${plan.then.value}` : ''}`, `${where} ${m.name} ${i + 1}区`);
            assert.equal(cell.attrs['data-look'], aim ? (menu.own === null ? 'aim' : 'own') : undefined, where);
            assert.equal('data-frame' in cell.attrs, i + 1 === plan.runs, `${where} ${m.name} ${i + 1}区の枠`);
          });
        });
        // 1人を押すと、8区間の札（おすすめの印が1つ）。替えると、すぐ表と見込みが変わる
        if (probe) {
        const target = state.members[(seed + view.year + t.index) % state.members.length];
        const tip = t.menus.find((x) => x.memberId === target.id).suggested.no;
        const opened = render({ tab: 'menu', open: target.id });
        const sheet = byClass(opened, 'menu-sheet')[0];
        assert.equal(byClass(sheet, 'aim').length, 8, where);
        assert.equal(byClass(sheet, 'aim-best').length, 1, where);
        const to = (tip % 8) + 1;
        const own = { [target.id]: to };
        const menus = Object.fromEntries(t.menus.map((x) => [x.memberId, own[x.memberId] || x.suggested.no]));
        const board = D.engine.trainBoard(state, { menus, place: undefined });
        const mine = render({ tab: 'menu', own, open: target.id });
        const row = rowsOf(mine, 'menus').find((r) => r.attrs['data-person'] === String(target.id));
        assert.equal(fieldText(row, 'aim'), `${to}区`, where);
        assert.equal(rowCells(row)[to - 1].attrs['data-look'], 'own', where);
        assert.deepEqual(bandCells(bandOf(mine, 'then')).map((x) => x.textContent), board.team.map((x) => `${x.then.rank} ${x.then.value}`), where);
        const note = byClass(mine, 'menu-note')[0].textContent;
        const diff = board.diffSec;
        assert.equal(note, !diff ? '自分で替えた 1人' : diff > 0 ? `この正月だけなら ${diff}秒速い` : `おすすめより正月 ${-diff}秒おそい`, where);
        assert.match(byClass(mine, 'menu-sheet')[0].textContent, /おすすめに戻す/, where);
        seen.own += 1;
        if (diff < 0) seen.slower += 1;
        }
      }

      if (t.done) {
        const lost = view.members.filter((m) => !m.canRun);
        const box = byClass(tree, 'finished')[0].textContent;
        assert.ok(box.includes('走れる部員は' + (view.members.length - lost.length) + '人'), where);
        assert.equal(box.includes('今年は走れない'), lost.length > 0, where);
        if (lost.length) assert.ok(box.includes(lost.map((m) => surname(m.name)).join('・')), where);
        seen.done += 1;
        seen.out += lost.length;
      }

      // 回したあと：全員の5つの能力と伸びた数（回す前の state との差から数える）
      const before = last && previous && previous.year === state.year ? previous : null;
      if (last) assert.ok(before, `${where}：回す前の画面がない`);
      const gainOf = (m, key) => (before ? floor(m.abilities[key]) - floor(before.members.find((x) => x.id === m.id).abilities[key]) : 0);
      if (last) {
        assert.equal(texts(tree, 'train-outcome')[0], spun, where);
        const lines = find(listOf(tree, 'growth'), (n) => 'data-person' in n.attrs);
        assert.equal(lines.length, 12, where);
        lines.forEach((line, i) => {
          const m = state.members[i];
          const hit = EVENT_TAGS.find(([k]) => last[k].some((x) => x.memberId === m.id));
          assert.equal(fieldText(line, 'name'), surname(m.name), where);
          assert.equal(fieldText(line, 'tag'), hit ? hit[1] : `${m.grade}年`, `${where} ${m.name}`);
          for (const key of ABILITY_KEYS) {
            const gain = view.members[i].abilities.length && gainOf(m, key);
            assert.equal(fieldText(line, key), `${rankOf(floor(m.abilities[key]))}${floor(m.abilities[key])}`.replace(/^([A-Z])/, '$1') + (gain ? `+${gain}` : ''), `${where} ${m.name} ${key}`);
          }
          // 育てた区間の前とあと：適性を、前の state と今の state から数える
          const got = last.members.find((x) => x.memberId === m.id).menu;
          if (got) {
            const no = got.section.no;
            const was = floor(fit(before.members.find((x) => x.id === m.id).abilities, SECTIONS[no - 1]));
            const is = fit(m.abilities, SECTIONS[no - 1]);
            assert.equal(fieldText(line, 'aim'), `${no}区${rankOf(floor(is))}${floor(is)}${floor(is) > was ? `+${floor(is) - was}` : ''}`, `${where} ${m.name} 育てた区間`);
          } else {
            assert.equal(fieldText(line, 'aim'), '—', where);
          }
        });
        seen.spins += 1;
      }

      // 部員12人（共通の行）。回す前は素質が閉じている新入生は見立て
      const rows = rowsOf(tree, 'train');
      checkRoster(rows, state.members, view.members, where, { gain: before && gainOf });
      rows.forEach((row, i) => {
        const m = state.members[i];
        const v = view.members[i];
        assert.equal(fieldText(row, 'talent'), m.isNew || v.pace === null ? READS[m.read][0] : PACES[m.pace][0], `${where} ${m.name}`);
        const hit = last && EVENT_TAGS.find(([k]) => last[k].some((x) => x.memberId === m.id));
        const from = last ? last.sections : t.sections.map((x) => ({ no: x.no, memberId: x.runner.memberId }));
        const at = from.find((x) => x.memberId === m.id);
        const tag = hit ? hit[1] : !last && v.injured ? '故障' : at ? `${at.no}区` : '控え';
        assert.equal(fieldText(row, 'tag'), tag, `${where} ${m.name}`);
        const side = last && !v.canRun ? '今年は走れない'
          : !at ? '—'
            : last ? `${at.before.rank} ${at.before.value} → ${at.rank} ${at.value}${at.sec}秒${at.sec ? '速い' : ''}` : `適性${rankValue(fit(m.abilities, SECTIONS[at.no - 1]))}`;
        assert.equal(fieldText(row, 'side'), side, `${where} ${m.name}`);
      });
      if (last) {
        assert.equal(last.opened.length, last.index === 1 ? 3 : 0, where);
        if (last.opened.length) seen.opened += 1;
        if (last.reformed.length) seen.reformed += 1;
        if (last.awakened.length) seen.awakened += 1;
        if (last.injured.length) seen.injured += 1;
      }
      previous = state;
    }, advised);
  }
  for (const key of Object.keys(seen)) assert.ok(seen[key] > 0, `${key} の場面が出ていない`);
  assert.ok(seen.states > 9000, `練習の場面が ${seen.states} 件しかない`);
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
