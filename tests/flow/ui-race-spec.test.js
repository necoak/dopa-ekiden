'use strict';
// 本番の画面（T-204）のうち、ブラウザなしで確かめられる所（持ち主：qa）。
// 正は docs/game-design.md 5・6・10節、docs/api.md 7節 race、D-013・D-016・D-018、docs/backlog.md の T-204 の完了条件。
// 順位・秒差・区間順位・繰り上げ・残りの回数は、view を写さず、大会の中の値（state.day のライバルの秒）から自分で数え直し、
// 画面の文字の全部を、こちらで組み立てた1本の文字と比べる（余計な文字があれば落ちる）。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');
const { titlesOf } = require('./titles.js');

const UI_FILES = ['dom.js', 'longname.js', 'parts.js', 'parts-play.js', 'flow.js', 'samples.js', 'screen-race.js'];
const SEEDS = 1200; // 4区の繰り上げ（3区までに8分差）はまれなので、この数で見る

// 企画書5・6節から写した値
const TRAITS = ['集団走。出遅れなければよい', 'エース区間', '海風のつなぎ', '峠の上り。いちばん差がつく', '朝の峠の下り。凍りやすい', '海風の平地', 'いちばん長い区間', 'アンカー。シード権争い'];
const TIER_SEC = { ブレーキ: 90, 粘り: 20, 好走: 0, 快走: -30, 激走: -60 };
const CALLS = [
  { key: 'push', label: '行け！', note: '本番力A以上に。低いと大失速しやすい' },
  { key: 'calm', label: '落ち着け', note: '大失速しない。本番力D以下に' },
];
const CALL_MAX = 3;
const HANDOFF = 480; // 秒
const SEED_RANK = 8;
// 企画書6節の天候の表（名前と画面の一言）と、アクシデント（雪の4区・5区。30% −（悪路 − 50）× 1.0%、2〜60%、落ち着けで半分。270秒以上は立ち往生）
const SKY = {
  sunny: ['晴れ', '力どおりの日'], cold: ['寒い', '1区と5区で大失速しやすい'], hot: ['暑い', 'スタミナが効く。2・7・8区で大失速しやすい'],
  rain: ['雨', '悪路が効く。5区で大失速しやすい'], snow: ['雪', '悪路が効く。4区と5区で転倒が出る'],
};
const chanceOf = (rough) => Math.min(0.6, Math.max(0.02, 0.3 - (rough - 50) * 0.01));
const fallName = (sec) => (sec >= 270 ? '立ち往生' : '転倒');
const canSlip = (weather, no) => weather === 'snow' && (no === 4 || no === 5);
const legOf = (no) => (no <= 4 ? 'out' : 'back');
const surname = (name) => name.split(' ')[0];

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
const byKey = (node, key) => find(node, (n) => n.attrs['data-key'] === key)[0];
const dump = (node, skip) => {
  if ('text' in node) return node.text;
  if (skip && (node.className || '').split(' ').includes(skip)) return '<skip>';
  return `<${node.tag} ${node.className || ''} ${JSON.stringify(node.attrs)}>${node.childNodes.map((c) => dump(c, skip)).join('')}</>`;
};

const span = (sec) => {
  const s = Math.abs(sec);
  const m = Math.floor(s / 60);
  if (!m) return `${s}秒`;
  return s % 60 ? `${m}分${s % 60}秒` : `${m}分`;
};
const diff = (sec) => `${sec < 0 ? '−' : sec > 0 ? '+' : '±'}${span(sec)}`;
// docs/backlog.md の M2 共通の6：「1時間3分12秒」、1時間を切るときは「58分38秒」
const clock = (sec) => `${sec >= 3600 ? `${Math.floor(sec / 3600)}時間` : ''}${Math.floor((sec % 3600) / 60)}分${sec % 60}秒`;

const rngOf = (seed) => {
  let x = (seed * 2654435761 + 1) >>> 0;
  return (n) => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return Math.floor((x / 4294967296) * n);
  };
};

const sum = (a) => a.reduce((x, y) => x + y, 0);
const rankOf = (mine, others) => 1 + others.filter((o) => o < mine).length;

// 画面に出るはずの文字の全部と、主ボタンの文言。times は自分の走った区間の秒
function expected(D, state, view, chosen) {
  const r = view.race;
  const day = state.day;
  const n = day.calls.length;
  const times = r.runs.map((x) => x.time);
  assert.equal(times.length, n);
  const done = n === 8;
  const lastSum = (from, to) => sum(times.slice(from, to));
  const rivalSum = (from, to) => day.rivals.map((t) => sum(t.times.slice(from, to)));
  const history = times.map((_, i) => rankOf(lastSum(0, i + 1), rivalSum(0, i + 1)));

  const hud = `${view.school.name}正月${view.year}年目（全4年）` +
    (view.exempt ? 'シード権あり' : view.failStreak === 1 && view.year !== 4 ? '次に予選会で落ちたら解任' : '');
  // docs/backlog.md の T-403 の4：台の帯の日は、下に出ている結果の区間の日（4区のあとも1日目）。1区の前は1日目。
  // T-626 の1：その日の天候も帯に。直前の区間でほかの校にアクシデントがあれば、大会の名前の場所は「他校 転倒○」
  const fallen = n ? day.rivals.flatMap((t) => t.accidents.filter((a) => a.section === n)) : [];
  const counts = new Map();
  for (const a of fallen) counts.set(fallName(a.sec), (counts.get(fallName(a.sec)) || 0) + 1);
  const head = fallen.length ? `他校 ${[...counts].map(([k, v]) => `${k}${v}`).join('・')}` : '初日峠駅伝';
  const shownDay = legOf(n || 1);
  const strip = `${head}${shownDay === 'back' ? '2日目（復路）' : '1日目（往路）'}${SKY[day.weather[shownDay]][0]}`;

  let window = '？';
  let run = SKY[day.weather.out].join(''); // 1区の前：今日の天候と、何が効くか
  let slipped = null;
  let sectionRank = null;
  if (n) {
    const i = n - 1;
    const x = r.runs[i];
    window = `${x.tierLabel}${diff(TIER_SEC[x.tierLabel])}`;
    assert.equal(x.tierSec, TIER_SEC[x.tierLabel]);
    sectionRank = rankOf(times[i], day.rivals.map((t) => t.times[i]));
    const prize = sectionRank === 1;
    const record = prize && times[i] < day.records[i];
    const who = state.members.find((m) => m.id === day.lineup[i]);
    const luck = day.slips[who.id];
    const rate = chanceOf(who.abilities.rough) * (day.calls[i] === 'calm' ? 0.5 : 1);
    slipped = canSlip(day.weather[legOf(n)], n) && luck[0] < rate ? 150 + Math.floor(luck[1] * 211) : null;
    run = `${n}区${who.name}${slipped ? `${fallName(slipped)} ${diff(slipped)}` : ''}${clock(times[i])}区間${sectionRank}位${prize ? '区間賞' : ''}${record ? '区間新' : ''}`;
  }

  let teams = null;
  if (n) {
    teams = [{ name: view.school.name, total: lastSum(0, n), mine: true }, ...day.rivals.map((t) => ({ name: t.name, total: sum(t.times.slice(0, n)), mine: false }))];
    teams.sort((a, b) => a.total - b.total);
  }
  const at = teams ? teams.findIndex((t) => t.mine) : -1;
  const near = (label, t) => (t ? `${label}${t.name}${span(t.total - teams[at].total)}` : `${label}${n ? 'なし' : '—'}`);
  const rank = n ? at + 1 : null;
  if (n) assert.equal(rank, history[n - 1]);
  const gapTop = !n ? '—' : rank === 1 ? 'なし（首位）' : span(teams[at].total - teams[0].total);
  const standing = `総合${n ? `${rank}位` : '—'}シード権は${SEED_RANK}位以内先頭との差${gapTop}` +
    near('前', teams ? teams[at - 1] : null) + near('後ろ', teams ? teams[at + 1] : null);

  const half = (label, from) => {
    const fin = n >= from + 4;
    const legRank = fin ? rankOf(lastSum(from, from + 4), rivalSum(from, from + 4)) : null;
    const cells = [0, 1, 2, 3].map((k) => `${from + k + 1}区${history[from + k] === undefined ? '—' : `${history[from + k]}位`}`).join('');
    return { legRank, text: `${label} ${fin ? `${legRank}位` : '—'}${legRank === 1 ? `${label}優勝` : ''}${cells}` };
  };
  const out = half('往路', 0);
  const back = half('復路', 4);

  const used = day.calls.filter((c) => c !== null).length;
  const left = CALL_MAX - used;
  let lower;
  let primary;
  let lost = false;
  if (done) {
    lower = `8区間を走り終えた総合${rank}位合計 ${clock(lastSum(0, 8))}`;
    primary = '結果へ';
  } else {
    const next = n + 1;
    // 4区から5区は翌日の出発なので、繰り上げはない
    lost = n > 0 && next !== 5 && teams[at].total - teams[0].total >= HANDOFF;
    const m = state.members.find((x) => x.id === day.lineup[n]);
    const nerve = view.members.find((x) => x.id === m.id).abilities.find((a) => a.key === 'nerve');
    assert.equal(nerve.value, Math.floor(m.abilities.nerve));
    // T-403 の4：4区のあとは、次の走者の見出しで、2日目に変わることと、その日の天候が分かる
    const heading = next === 5 ? `次の走者（2日目）${SKY[day.weather.back][0]}` : '次の走者';
    // T-626 の3：雪の4区・5区の前は、声のすぐ上に見込み。2日目の朝で見込みがなければ、天候の一言
    const sky = day.weather[legOf(next)];
    const percent = (x) => Math.round(x * 100);
    const band = canSlip(sky, next)
      ? `転倒 ${percent(chanceOf(m.abilities.rough))}%（落ち着けなら ${percent(chanceOf(m.abilities.rough) * 0.5)}%）`
      : next === 5 && !lost ? SKY[sky][1] : '';
    // T-627：その日にした入れ替えは「入れ替えた：姓→姓」。できる所（その日の最初の区間の前・1日1回・走れる補欠がいる）にはボタン
    const done1 = day.swaps.find((w) => w.leg === legOf(next));
    const note = done1 ? `入れ替えた：${surname(state.members.find((x) => x.id === done1.out).name)}→${surname(state.members.find((x) => x.id === done1.in).name)}` : '';
    const offer = (next === 1 || next === 5) && !done1 && state.members.some((x) => x.rest === 0 && !day.lineup.includes(x.id));
    const title = titlesOf(m.prizes)[0]; // T-628 の1：称号は1つだけ
    lower = `${lost ? '襷がつながらない（繰り上げスタート）' : heading}${next}区${lost && note ? note : TRAITS[n]}${m.name}${m.grade}年${title ? title.label : ''}本番力 ${nerve.rank} ${nerve.value}` +
      band + CALLS.map((c) => `${c.note}${c.label}`).join('') + `残り${left}回` +
      (offer ? '補欠と入れ替える' : lost ? '' : note);
    primary = chosen ? `「${CALLS.find((c) => c.key === chosen).label}」でスピン` : 'スピン';
  }
  return {
    text: hud + strip + window + run + standing + out.text + back.text + lower + primary,
    primary,
    facts: {
      n, rank, sectionRank, lost, left, outRank: out.legRank, backRank: back.legRank, record: n > 0 && run.includes('区間新'),
      slipped: !!slipped, rivalSlips: fallen.length, band: !done && lower.includes('落ち着けなら'), swapped: !done && lower.includes('入れ替えた：'),
      titled: !done && titlesOf(state.members.find((x) => x.id === day.lineup[n]).prizes).length > 0,
    },
  };
}

function check(D, state, tree, chosen, where) {
  const view = D.engine.view(state);
  const want = expected(D, state, view, chosen);
  assert.equal(tree.textContent, want.text, where);
  const primary = find(tree, (x) => 'data-primary' in x.attrs);
  assert.equal(primary.length, 1, where);
  assert.equal(primary[0].textContent, want.primary, where);
  assert.ok(tree.textContent.endsWith(want.primary), `${where}：主ボタンがいちばん下`);
  assert.ok(!('data-allow-scroll' in tree.attrs), '本番は1画面に収める');
  assert.equal(find(tree, (x) => 'data-allow-overflow' in x.attrs || 'data-allow-scroll' in x.attrs).length, 0);
  // D-013（日付を出さない）、D-018（得・賭け・損を言わない）、悔いは結果まで出さない
  assert.doesNotMatch(dump(tree), /[0-9]+月[0-9]+日|賭け|得|損|逆なら|速くて|これ以上の並び|悔い/, where);
  const buttons = CALLS.map((c) => byKey(tree, `call-${c.key}`));
  if (view.race.done) assert.deepEqual(buttons, [undefined, undefined], where);
  else {
    buttons.forEach((b, i) => {
      assert.equal(b.attrs['aria-pressed'], String(CALLS[i].key === chosen), where);
      assert.equal('disabled' in b.attrs, want.facts.left === 0, where);
    });
  }
  return want.facts;
}

test('T-204 の1・2・4・6〜9：大会の画面の文字は、中の値から数え直した順位・秒差・区間賞・繰り上げ・残りの回数と合い、選んだ声がその区間に渡る', () => {
  const { D, ui } = loadUi();
  const seen = { screens: 0, races: 0, first: 0, last: 0, lost: 0, lostNo: {}, none: 0, prize: 0, record: 0, outWin: 0, backWin: 0, used: 0, zero: 0, easy: 0, underHour: 0, overHour: 0, slipped: 0, rivalSlips: 0, band: 0, swapped: 0, titled: 0 };
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const pick = rngOf(seed);
    const ai = { recruit: 'total', policy: 'random', lineup: seed % 4 === 0 ? 'random' : 'fit', call: 'none' };
    const mode = seed % 3 ? 'normal' : 'easy';
    ui.app.state = D.engine.create({ seed, mode, school: D.engine.suggestSchool(seed) });
    for (let guard = 0; D.engine.actions(ui.app.state).length; guard += 1) {
      assert.ok(guard < 1000, '契約が終わらない');
      if (ui.app.state.phase !== 'race') {
        ui.app.state = D.engine.apply(ui.app.state, D.sim.choose(ui.app.state, ai)).state;
        continue;
      }
      // 大会は、画面のボタンだけで進める
      seen.races += 1;
      const local = {};
      const render = () => ui.findScreen('race').render(local);
      for (let n = 0; n < 8; n += 1) {
        const where = `seed ${seed}・${ui.app.state.year}年目・${n + 1}区の前`;
        // 朝の入れ替えは、3回に1回だけしておく（画面の操作は ui-stage2-spec が見る）
        const offer = D.engine.view(ui.app.state).race.swap;
        if (offer && seed % 3 === 0) ui.app.state = D.engine.apply(ui.app.state, { type: 'swap', section: offer.sections[pick(4)], memberId: offer.bench[0] }).state;
        let tree = render();
        const facts = check(D, ui.app.state, tree, local.call || null, where);
        seen.screens += 1;
        const ran = ui.app.state.day.calls.length;
        if (ran) seen[ui.view().race.runs[ran - 1].time < 3600 ? 'underHour' : 'overHour'] += 1;
        if (facts.rank === 1) seen.first += 1;
        if (facts.rank === 16) seen.last += 1;
        if (facts.lost) { seen.lost += 1; seen.lostNo[n + 1] = true; }
        if (facts.sectionRank === 1) seen.prize += 1;
        if (facts.record) seen.record += 1;
        if (facts.outRank === 1) seen.outWin += 1;
        if (facts.left === 0) seen.zero += 1;
        if (facts.slipped) seen.slipped += 1;
        if (facts.rivalSlips) seen.rivalSlips += 1;
        if (facts.band) seen.band += 1;
        if (facts.swapped) seen.swapped += 1;
        if (facts.titled) seen.titled += 1;
        if (mode === 'easy') seen.easy += 1;

        // 声を何度か押し替える（選ぶだけで、走らない）
        let chosen = null;
        const presses = seed % 2 ? pick(4) : 1;
        for (let k = 0; k < presses; k += 1) {
          const c = CALLS[pick(2)];
          const button = byKey(tree, `call-${c.key}`);
          if ('disabled' in button.attrs) continue;
          button.on.click();
          chosen = chosen === c.key ? null : c.key;
          tree = render();
          check(D, ui.app.state, tree, chosen, `${where}・${k + 1}回押した`);
          assert.equal(ui.app.state.day.calls.length, n);
        }
        byKey(tree, 'go').on.click();
        assert.deepEqual(ui.app.state.day.calls.slice(n), [chosen], `${where}：渡った声`);
        if (chosen) seen.used += 1;
        else seen.none += 1;
        delete local.call; // 走ると画面が出し直される（flow.js の show が local を作り直す）
      }
      const tree = render();
      const facts = check(D, ui.app.state, tree, null, `seed ${seed}：8区のあと`);
      if (facts.backRank === 1) seen.backWin += 1;
      if (facts.sectionRank === 1) seen.prize += 1;
      byKey(tree, 'go').on.click();
      assert.equal(ui.app.state.phase, 'result', `seed ${seed}：「結果へ」`);
    }
  }
  assert.ok(seen.races > 700, `大会が ${seen.races} 件しかない`);
  // 2・3区の繰り上げは、この数ではまず起きないので、数は問わない。5区は決まりでない
  for (const no of [4, 6, 7, 8]) assert.ok(seen.lostNo[no], `${no}区の繰り上げの場面がない`);
  assert.ok(!seen.lostNo[5]);
  for (const [k, v] of Object.entries(seen)) if (k !== 'lostNo') assert.ok(v > 0, `${k} の場面がない`);
});

test('T-204 の3：走る前の画面は、当日の出来・ライバルのこれからのタイム・シードを書き換えても、1文字も1属性も変わらない', () => {
  const { D, ui } = loadUi();
  const render = (state) => {
    ui.app.state = state;
    return dump(ui.findScreen('race').render({}));
  };
  let screens = 0;
  let effective = 0;
  for (let seed = 1; seed <= 80; seed += 1) {
    const pick = rngOf(seed + 9000);
    let state = D.engine.create({ seed, mode: 'normal', school: D.engine.suggestSchool(seed) });
    const ai = { recruit: 'total', policy: 'random', lineup: 'fit', call: 'smart' };
    while (D.engine.actions(state).length) {
      if (state.phase === 'race') {
        const n = state.day.calls.length;
        const changed = JSON.parse(JSON.stringify(state));
        const ran = new Set(changed.day.lineup.slice(0, n));
        for (const id of Object.keys(changed.day.forms)) if (!ran.has(id)) changed.day.forms[id] = pick(1000) / 1000;
        for (const r of changed.day.rivals) for (let i = n; i < 8; i += 1) r.times[i] += pick(1200) - 600;
        changed.seed = seed + 123456;
        assert.equal(render(changed), render(state), `seed ${seed}・${n + 1}区の前`);
        screens += 1;
        // 書き換えが効くものであること（走ると違いが出る）
        if (n < 8 && render(D.engine.apply(changed, { type: 'run', call: null }).state) !== render(D.engine.apply(state, { type: 'run', call: null }).state)) effective += 1;
      }
      state = D.engine.apply(state, D.sim.choose(state, ai)).state;
    }
  }
  assert.ok(screens > 500 && effective > 400, `${screens} 画面、効いた書き換え ${effective}`);
});

test('H-006・D-018：次の走者の本番力をどう変えても、本番力の表示のほかは何も変わらない（画面は得か損かを決めない）', () => {
  const { D, ui } = loadUi();
  const render = (state, chosen) => {
    ui.app.state = state;
    return ui.findScreen('race').render(chosen ? { call: chosen } : {});
  };
  let screens = 0;
  for (let seed = 1; seed <= 40; seed += 1) {
    let state = D.engine.create({ seed, mode: 'normal', school: D.engine.suggestSchool(seed) });
    while (D.engine.actions(state).length) {
      if (state.phase === 'race' && state.day.calls.length < 8) {
        const id = state.day.lineup[state.day.calls.length];
        const at = (nerve) => {
          const s = JSON.parse(JSON.stringify(state));
          s.members.find((m) => m.id === id).abilities.nerve = nerve;
          return s;
        };
        for (const chosen of [null, 'push', 'calm']) {
          const low = render(at(5), chosen);
          const high = render(at(100), chosen);
          assert.equal(dump(low, 'relay-nerve'), dump(high, 'relay-nerve'), `seed ${seed}`);
          assert.notEqual(byClass(low, 'relay-nerve')[0].textContent, byClass(high, 'relay-nerve')[0].textContent);
          screens += 1;
        }
      }
      state = D.engine.apply(state, D.engine.actions(state)[0]).state;
    }
  }
  assert.ok(screens > 300, `${screens} 画面`);
});

test('M2 共通の6：区間のタイムと合計は「1時間3分12秒」、1時間を切ると「58分38秒」（1秒〜10時間を全部）', () => {
  const { ui } = loadUi();
  assert.deepEqual([3518, 3599, 3600, 3792, 31430].map(ui.time), ['58分38秒', '59分59秒', '1時間0分0秒', '1時間3分12秒', '8時間43分50秒']);
  for (let sec = 60; sec <= 36000; sec += 1) assert.equal(ui.time(sec), clock(sec), String(sec));
});
