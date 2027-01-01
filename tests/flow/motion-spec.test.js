'use strict';
// 本番の演出（T-401）のうち、ブラウザなしで確かめられる所（持ち主：qa）。
// 正は docs/game-design.md 10節、docs/api.md 9節「演出」、D-024、docs/backlog.md の M4（E1〜E7、長さの上限、T-401 の1〜7）。
// 段ごとの画面の文字は、イベントや view を写さず、大会の中の値（state.day の秒）から自分で数え直して、全部の文字を比べる。
// 時間は偽の時計で進める（実際のブラウザでの押し方と見え方は tests/e2e/motion.e2e.mjs が見る）。

const { hudText } = require('./hud-text');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { withSvg } = require('./fake-svg.js');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');
const { titlesOf } = require('./titles.js');
const { teamsAt, mineIndex, windowOf, shortName, pinsText, boardText, road, allTimes, countsLine, leftOf, lineAt, RULE } = require('./relay-expected.js');

const UI_FILES = ['dom.js', 'longname.js', 'parts.js', 'parts-people.js', 'face.js', 'parts-play.js', 'parts-choose.js', 'flow.js', 'motion.js', 'samples.js', 'race-runner.js', 'race-view.js', 'race-board.js', 'screen-race.js'];

// 企画書5・6節、api.md 9節、backlog の M4 から写した値
const TRAITS = ['集団走。出遅れなければよい', 'エース区間', '海風のつなぎ', '峠の上り。いちばん差がつく', '朝の峠の下り。凍りやすい', '海風の平地', 'いちばん長い区間', 'アンカー。シード権争い'];
const TIERS = { brake: ['ブレーキ', 90], hold: ['粘り', 20], good: ['好走', 0], fast: ['快走', -30], blaze: ['激走', -60] };
// 声の札（D-060）。8区間の全部で3枚。名前と、いちばん高いレア度（ドパ級）の札
const CALLS = [['push', '行け！'], ['calm', '落ち着け'], ['water', '給水'], ['cheer', '大声援'], ['front', '前に付け'], ['secret', '秘策'], ['zone', 'ゾーン']].map(([key, label]) => ({ key, label }));
const labelOf = (key) => CALLS.find((c) => c.key === key).label;
const rareOf = (key) => ({ cheer: 'レア', front: 'レア', secret: '激レア', zone: 'ドパ級' }[key] || ''); // D-060
const DEALS = 3; // 引き直しは1大会に3回
const DOPA = 'zone';
const RANKS = [['S', 80], ['A', 70], ['B', 60], ['C', 50], ['D', 40], ['E', 30], ['F', 20], ['G', 0]];
const MIX = [{ nerve: 0.6, speed: 0.4 }, { speed: 0.5, stamina: 0.5 }, { speed: 0.6, rough: 0.4 }, { mountain: 1 }, { mountain: 0.5, rough: 0.5 }, { speed: 0.6, rough: 0.4 }, { stamina: 1 }, { nerve: 0.5, stamina: 0.5 }];
const SKIP = 'タップで飛ばす';
const GUARD = 400; // ミリ秒。D-024
const LIMIT = 1800; // 本番の段の合計の上限
const LIMIT_NO_RANK = 1400;
const EXTRA = 700; // 企画書10節：アクシデントで +0.7秒、天候の発表で +0.7秒（いちばん長い雪の4区で 3.2秒）
const MS = { reel: 600, slip: 700, gap: 400, rank: 360, sash: 360, sky: 700, charge: 600, deal: 600 };
const DEAL_STEPS = 5; // 裏の3枚 → 1枚目 → 2枚目 → 3枚目 → そのまま見せる
const DEAL_MS = 600; // T-649 の4：配る演出は 0.6秒以内
const CHARGE_MS = 600; // ドパ級のときだけ一拍（配るのと合わせて 1.2秒まで）
// 企画書6節の天候の表と、アクシデント（雪の4区・5区。30% −（悪路 − 50）× 1.0%、2〜60%、落ち着けで半分。270秒以上は立ち往生）
const SKY = {
  sunny: ['晴れ', '力どおりの日'], cold: ['寒い', '1区と5区で大失速しやすい'], hot: ['暑い', 'スタミナが効く。2・7・8区で大失速しやすい'],
  rain: ['雨', '悪路が効く。5区で大失速しやすい'], snow: ['雪', '悪路が効く。峠で転倒が出る'],
};
const chanceOf = (rough) => Math.min(0.6, Math.max(0.02, 0.3 - (rough - 50) * 0.01));
const fallName = (sec) => (sec >= 270 ? '立ち往生' : '転倒');
const canSlip = (weather, no) => weather === 'snow' && (no === 4 || no === 5);
const legOf = (no) => (no <= 4 ? 'out' : 'back');
// n 区で、自校とライバルに起きたアクシデントの秒（中の値から）
function accidentsAt(state, n) {
  const day = state.day;
  const who = state.members.find((m) => m.id === day.lineup[n - 1]);
  const luck = day.slips[who.id];
  const rate = chanceOf(who.abilities.rough) * (day.calls[n - 1] === 'calm' ? 0.5 : 1);
  const mine = canSlip(day.weather[legOf(n)], n) && luck[0] < rate ? 150 + Math.floor(luck[1] * 211) : null;
  const others = day.rivals.flatMap((t) => t.accidents.filter((a) => a.section === n).map((a) => ({ name: t.name, sec: a.sec })));
  return { mine, others };
}

const span = (sec) => {
  const s = Math.abs(sec);
  const m = Math.floor(s / 60);
  if (!m) return `${s}秒`;
  return s % 60 ? `${m}分${s % 60}秒` : `${m}分`;
};
const diff = (sec) => `${sec < 0 ? '−' : sec > 0 ? '+' : '±'}${span(sec)}`;
const clock = (sec) => `${sec >= 3600 ? `${Math.floor(sec / 3600)}時間` : ''}${Math.floor((sec % 3600) / 60)}分${sec % 60}秒`;
const sum = (a) => a.reduce((x, y) => x + y, 0);
const rankOf = (mine, others) => 1 + others.filter((o) => o < mine).length;
const copy = (x) => JSON.parse(JSON.stringify(x));
const rngOf = (seed) => {
  let x = (seed * 2654435761 + 1) >>> 0;
  return (n) => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return Math.floor((x / 4294967296) * n);
  };
};

// ---- 偽の画面と時計 ----

function element(tag) {
  const node = {
    tag,
    attrs: {},
    on: {},
    childNodes: [],
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    removeAttribute(k) { delete this.attrs[k]; },
    appendChild(c) { this.childNodes.push(c); return c; },
    addEventListener(type, fn) { this.on[type] = fn; },
    contains: () => false,
  };
  Object.defineProperty(node, 'textContent', {
    set(v) { node.childNodes = v === '' ? [] : [{ text: String(v) }]; },
    get() { return node.childNodes.map((c) => ('text' in c ? c.text : c.textContent)).join(''); },
  });
  return node;
}

function load() {
  const D = loadEngineFast();
  const env = { now: 1000, timers: [], seq: 0, calm: false, listeners: {}, root: element('div') };
  const doc = {
    activeElement: null,
    hidden: false,
    createElement: element,
    createTextNode: (s) => ({ text: String(s) }),
    getElementById: () => env.root,
    addEventListener(type, fn) { (env.listeners[type] = env.listeners[type] || []).push(fn); },
  };
  env.doc = withSvg(doc);
  const box = { Dopa: D, scrollTo() {}, matchMedia: () => ({ matches: env.calm }) };
  const setTimeoutFake = (fn, ms) => {
    env.seq += 1;
    env.timers.push({ id: env.seq, at: env.now + ms, fn });
    return env.seq;
  };
  const clearTimeoutFake = (id) => { env.timers = env.timers.filter((t) => t.id !== id); };
  const performance = { now: () => env.now };
  for (const name of UI_FILES) {
    const code = fs.readFileSync(path.join(ROOT, 'src', 'ui', name), 'utf8');
    vm.compileFunction(code, ['globalThis', 'document', 'setTimeout', 'clearTimeout', 'performance'], { filename: `src/ui/${name}` })(box, doc, setTimeoutFake, clearTimeoutFake, performance);
  }
  D.ui.params = { screen: null, preset: null, seed: null, name: null, selftest: false, guarded: false };
  D.ui.registerScreen('result', { render: () => element('div') }); // 結果の画面は、着いたことだけを見る
  return { D, ui: D.ui, env };
}

// 時計を ms だけ進めて、そのあいだのタイマーを順に動かす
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

// ブラウザの押しのまね：document（capture）の順に呼び、止められなければボタンに届く
function click(env, node, isTrusted) {
  let stopped = false;
  const event = { isTrusted, target: node, preventDefault() { if (node && node.tag === 'input') stopped = true; }, stopPropagation() { stopped = true; } };
  for (const fn of env.listeners.click || []) fn(event);
  if (!stopped && node && node.tag === 'input' && node.on.change) node.on.change(event);
  else if (!stopped && node && node.on.click) node.on.click(event);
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
const dump = (node) => ('text' in node ? node.text : `<${node.tag} ${node.className || ''} ${JSON.stringify(node.attrs)}>${node.childNodes.map(dump).join('')}</>`);

// ---- 期待する文字（大会の中の値から数え直す） ----

function facts(state) {
  const day = state.day;
  const n = day.calls.length;
  return { day, n };
}

// めくれている途中の札（T-649 の4・8）：turn 枚目までは名前が出て、残りは裏（文字も属性も中身がない）。理由・おすすめ・数は出ない
function dealtRelay(shown, hand, turn, member, at) {
  const cards = byClass(shown, 'opt');
  assert.equal(cards.length, 3, `${at}：札が3枚でない`);
  cards.forEach((card, k) => {
    if (k < turn) assert.equal(byClass(card, 'opt-title')[0].textContent, labelOf(hand[k]), `${at}：${k + 1}枚目の名前`);
    else {
      assert.equal(card.textContent, '', `${at}：裏の札に文字がある`);
      assert.doesNotMatch(dump(card), new RegExp(`call-|data-rare|${CALLS.map((c) => `${c.key}\\b|${c.label}`).join('|')}|[0-9]+%`), `${at}：裏の札の属性に中身がある`);
    }
  });
  assert.deepEqual([shown.textContent.includes('おすすめ'), byClass(shown, 'look').length], [false, 0], `${at}：めくれ終わる前に、くらべた結果が出ている`);
  assert.doesNotMatch(shown.textContent.replace(/引き直す（あと[0-9]回）/, ''), /%/, `${at}：めくれ終わる前に、％が出ている`);
  assert.equal(find(shown, (x) => x.tag === 'input' && x.checked === true).length, 0, `${at}：めくれ終わる前に、選んでいる`);
  assert.equal(byClass(shown, 'next-name')[0].textContent, member, at);
  return shown.textContent;
}

// 段ごとに出るはずの文字の全部（完了条件14の表）。state・view は1区間走ったあとのもの。
// 番号・順位表・往路の順位は rank の段から、走者の場所と先頭との差は gap の段から新しい値。それより前は、走る前の値
function expectedStage(D, state, view, call, beat, step, rule, shown) {
  const { day, n } = facts(state);
  const times = view.race.runs.map((x) => x.time);
  const rivalSum = (from, to) => day.rivals.map((t) => sum(t.times.slice(from, to)));
  const at = (m) => {
    const teams = teamsAt(state, view.school.name, times, m);
    const rank = m ? mineIndex(teams) + 1 : null;
    const gap = m ? teams[rank - 1].total - teams[0].total : null;
    if (m) assert.equal(rank, rankOf(sum(times.slice(0, m)), rivalSum(0, m)));
    return { teams, rank, gap };
  };
  const before = at(n - 1);
  const after = at(n);
  const i = n - 1;
  const member = (k) => state.members.find((m) => m.id === day.lineup[k]);
  const settled = beat === 'charge' || beat === 'deal'; // 次の区間の札を配る段。順位表の線と帯は、次の区間のもの
  const hud = hudText(view, '正月');
  const spin = beat === 'reel' && step < 2;
  const acc = accidentsAt(state, n);
  const sky = day.weather[legOf(n)];
  // T-626 の5：転倒が起きうる区間は、起きても起きなくても、リールの段のあいだはタイムと区間順位を出さない
  const veiled = beat === 'reel' && canSlip(sky, n);
  const x = view.race.runs[i];
  const [label, sec] = TIERS[x.tier];
  const way = n >= 4 ? road(allTimes(state, times, n), n, rule) : null;
  const lost = !!way && way.lost[0].includes(n + 1);
  // 走る前の線（この区間の終わりの中継所のもの）。演出のあいだは、これ
  const leftBefore = countsLine(n) ? leftOf(state, times.slice(0, n - 1), n - 1, rule) : null;
  const lineBefore = leftBefore === null ? null : lineAt(before.teams, leftBefore, { rule });
  const massBefore = n === 5 ? road(allTimes(state, times, 4), 4, rule).mass.filter(Boolean).length : 0;
  const leftAfter = countsLine(n + 1) ? leftOf(state, times.slice(0, n), n, rule) : null;
  const lineShown = settled ? null : lineBefore;
  const massShown = massBefore;
  const massAfter = n === 4 ? road(allTimes(state, times, 4), 4, rule).mass.filter(Boolean).length : 0;
  assert.ok(leftAfter === null || Number.isFinite(leftAfter));
  const rankLetter = (v) => RANKS.find(([, min]) => v >= min)[0];
  const fieldText = () => {
    const mine = member(i);
    const shown = (fit) => Math.floor(Math.min(100, Math.max(1, fit)));
    const rows = [{ name: view.school.name, value: shown(Object.entries(MIX[i]).reduce((a, [k, w]) => a + mine.abilities[k] * w, 0)) }, ...D.race.rivalFits(state.seed, state.year).map((f, k) => ({ name: day.rivals[k].name, value: shown(f[i]) }))];
    return `${n}区を走る人の強さ強い順` + rows.sort((a, b) => b.value - a.value).map((t, k) => `${k + 1}${t.name}${rankLetter(t.value)} ${t.value}`).join('');
  };
  // T-626 の1：天候の発表の段は、上の帯の下が全部これになる
  if (beat === 'sky') {
    const w = SKY[day.weather.back];
    return { text: `${hud}2日目（復路）の天候${w[0]}${w[1]}${SKIP}`, over: [], lost, before, after, tier: x.tier }; // 発表に順位表はない
  }

  // 帯：sash より前は走っている区間、sash は次の区間。2日目の天候は、発表の段まで言わない
  const no = beat === 'sash' || settled ? n + 1 : n;
  const weather = legOf(no) === legOf(n) ? SKY[sky][0] : settled ? SKY[day.weather[legOf(no)]][0] : ''; // 2日目の天候は、発表の段のあと
  const band = `${no}区${TRAITS[no - 1]}${legOf(no) === 'out' ? '1日目' : '2日目'}${weather}`;

  // 窓の4校
  const old = beat === 'reel' || beat === 'slip';
  const down = new Map();
  if (beat === 'slip') {
    if (acc.mine) down.set(view.school.name, fallName(acc.mine));
    for (const a of acc.others) down.set(a.name, fallName(a.sec));
  }
  const placed = beat === 'rank' || beat === 'sash' || settled ? after : before;
  const pins = pinsText(old ? before.teams : after.teams, { bare: beat === 'gap', unnamed: !placed.teams, down });

  // 下の帯
  const callText = call ? `「${labelOf(call)}」` : '';
  const head = `${n}区${member(i).name}${callText}`;
  const callSec = view.race.runs[i].callSec; // 値は race-spec が数え直す
  const like = view.race.runs[i].like;
  if (like) assert.equal(like.sec, 60);
  const liked = like && (beat === 'rank' || beat === 'sash' || settled) ? `${like.label}：${span(like.sec)}速く走った` : '';
  const effect = !call ? '' : !callSec ? '声がなくても同じだった'
    : callSec < 0 ? `${callText}で ${span(callSec)}${like ? '速い' : '速くなった'}`
      : like ? `${callText}が裏目 ${diff(callSec)}` : `${callText}が裏目。${span(callSec)}おそくなった`;
  const counts = new Map();
  for (const a of acc.others) counts.set(fallName(a.sec), (counts.get(fallName(a.sec)) || 0) + 1);
  const others = acc.others.length ? `他校 ${[...counts].map(([k, v]) => `${k}${v}`).join('・')}` : '';
  const mineFall = acc.mine ? `${fallName(acc.mine)} ${diff(acc.mine)}` : '';
  const sectionRank = rankOf(times[i], day.rivals.map((t) => t.times[i]));
  const prize = sectionRank === 1;
  const record = prize && times[i] < day.records[i];
  let report;
  if (spin || veiled) report = `${head}走っている`;
  else if (beat === 'slip') report = head + mineFall + others;
  else if (beat === 'gap') {
    report = head + clock(times[i]) + '先頭との差' + (before.gap === null
      ? span(after.gap)
      : `${span(before.gap)}${span(after.gap)}${after.gap > before.gap ? '広がった' : after.gap < before.gap ? '縮んだ' : '変わらない'}`);
  } else {
    const outRank = rankOf(sum(times.slice(0, 4)), rivalSum(0, 4));
    const outward = n === 4 && placed === after ? `往路${outRank === 1 ? '優勝' : `${outRank}位`}` : '';
    // 声をかけた区間（T-641 の5）：順位の段からは、順位（区間賞・区間新はその印、足を止めたら秒）とタイム、その下に効いた秒。gap の段より前には出ない
    report = call && (beat === 'rank' || beat === 'sash' || settled)
      ? outward + `${n}区${member(i).name}` + (mineFall || (record ? '区間新' : prize ? '区間賞' : `区間${sectionRank}位`)) + clock(times[i]) + liked + effect
      : outward + head + clock(times[i]) + (acc.mine && prize ? '' : `区間${sectionRank}位`) + (prize ? '区間賞' : '') + (record ? '区間新' : '') + mineFall + (liked && !acc.mine ? liked : others);
  }

  const machine = `${n}区の走り` + (spin ? '' : `${label}${diff(sec)}`);
  // 順位表：1区の順位が出るまでは、天候と一言
  let board;
  if (!placed.teams) board = fieldText();
  else {
    const secs = new Map();
    if (beat === 'slip') {
      if (acc.mine) secs.set(view.school.name, acc.mine);
      for (const a of acc.others) secs.set(a.name, a.sec);
    }
    const move = beat === 'rank' && before.rank !== null ? `${after.rank < before.rank ? '▲' : '▼'}${Math.abs(after.rank - before.rank)}` : '';
    // 線は、演出のあいだは、走った区間（n区）の襷渡しのもの。場所は走る前の線、行の並びは、いま表に出しているもの（rank より前は、走る前の並び）
    board = boardText(placed.teams, { secs, move, line: lineShown, mass: massShown });
  }

  let lower;
  let screenText;
  if (beat === 'sash') {
    lower = `${lost ? '襷がつながらない（繰り上げスタート）' : `襷をつなぐ${n + 1 === 5 ? '（ここから2日目の復路）' : ''}`}` +
      `${n}区${member(i).name}${n < 8 ? `${n + 1}区${member(i + 1).name}` : ''}`;
    screenText = hud + band + pins + report + machine + board + lower + SKIP;
  } else if (settled) {
    // 次の区間の札を配る段（D-076：台と順位表はしまって、選ぶ形に替わる）：直前の結果の1行・次に走る人・問い・札・順位表の板へ・空の緑の帯
    const up = before.rank === null ? 0 : before.rank - after.rank;
    const outRank = n === 4 ? rankOf(sum(times.slice(0, 4)), rivalSum(0, 4)) : null;
    const brief = `${n}区${member(i).name.split(' ')[0]}` + (acc.mine ? mineFall : `${label} ${diff(sec)}`) +
      (record ? '区間新' : prize ? '区間賞' : `区間${sectionRank}位`) + (up ? `${up > 0 ? '▲' : '▼'}${Math.abs(up)}` : '') +
      (outRank ? (outRank === 1 ? '往路優勝' : `往路${outRank}位`) : '') +
      (call && callSec ? `${callText}${diff(callSec)}` : '') + (like ? `${like.label} −${span(like.sec)}` : '');
    const next = n + 1;
    const nextMember = member(i + 1);
    const fitAfter = (abilities) => Math.floor(Math.min(100, Math.max(1, Object.entries(MIX[n]).reduce((a, [k, w]) => a + abilities[k] * w, 0))));
    const rows = [{ name: view.school.name, mine: true, value: fitAfter(nextMember.abilities) }, ...D.race.rivalFits(state.seed, state.year).map((f, k) => ({ name: day.rivals[k].name, mine: false, value: Math.floor(Math.min(100, Math.max(1, f[n]))) }))];
    const sorted = rows.slice().sort((a, b) => b.value - a.value);
    const me = sorted.find((t) => t.mine);
    const swap = day.swaps.find((w) => w.leg === legOf(next));
    const note = swap && (next === 1 || next === 5) ? `入れ替えた：${state.members.find((x) => x.id === swap.out).name.split(' ')[0]}→${state.members.find((x) => x.id === swap.in).name.split(' ')[0]}` : '';
    const way4 = n >= 4 ? road(allTimes(state, times, n), n, rule) : null;
    const mass = !note && way4 && n === 4 && way4.mass[0] ? `一斉スタート（先頭の${span(rule.massSec)}あと）` : '';
    const nextUp = `${note || mass || `${next}区を走る`}${nextMember.name}力 ${rankLetter(me.value)} ${me.value}16校で ${sorted.indexOf(me) + 1}番目`;
    const left3 = DEALS - day.deals.reduce((a, b) => a + b, 0);
    const turn = beat === 'deal' ? Math.min(step, 3) : 0;
    const cards = state.day.hand.slice(0, turn).map((k) => `${rareOf(k)}${labelOf(k)}  `).join('');
    lower = shown ? dealtRelay(shown, state.day.hand, turn, nextMember.name, `${n}区のあと・${beat}${step}`) : '';
    const hand = `${nextUp}どう声をかける？${left3 ? `引き直す（あと${left3}回）` : ''}${cards}順位表を見る`;
    if (shown) assert.equal(lower, hand, `${n}区のあと・${beat}${step}：次の区間の欄`);
    screenText = hud + band + pins + brief + hand + '  ' + SKIP;
  } else {
    // 走っているあいだは、走っている人と、かけた声だけ（札はない。D-076）
    lower = `${n}区を走る${member(i).name}${callText}`;
    if (shown) assert.equal(shown.textContent, lower, `${n}区・${beat}${step}`);
    screenText = hud + band + pins + report + machine + board + lower + SKIP;
  }
  assert.ok(massAfter >= 0);
  // 線を超えた行の印（data-over）も、表に出している並び（rank より前は、走る前の並び）のもの（T-640 の6。文字に出ない属性）
  const over = !settled && placed.teams && lineShown ? placed.teams.filter((t) => t.total - placed.teams[0].total >= lineShown.sec).map((t) => t.name) : [];
  return {
    text: screenText,
    over,
    lineSec: lineBefore && lineBefore.sec,
    lost,
    before,
    after,
    tier: x.tier,
  };
}

// 段の画面を、番号の側の値だけを別のものに書き換えた view で描き直す（順位・番号・往路の順位。順の並びと秒は同じ）。
// rank より前の段では、描いた結果が1文字も1属性も変わらないはず（完了条件15：番号が、文字にも属性にも出ない）
function renumbered(D, ui, env, cue) {
  if (!['reel', 'slip', 'gap'].includes(cue.name)) return null;
  const view = D.engine.view;
  D.engine.view = (state) => {
    const v = copy(view(state));
    const r = v.race;
    if (r.standings) r.standings.forEach((t, i) => { t.rank = 50 + i; });
    Object.assign(r, { rank: 99, rankHistory: r.rankHistory.map(() => 99), legs: { out: null, back: null } });
    Object.assign(r.runs[r.runs.length - 1], { rankAfter: 99 });
    return v;
  };
  try {
    ui.redraw();
    return dump(env.root);
  } finally {
    D.engine.view = view;
    ui.redraw();
  }
}
// 画面のうち、走者の道（.road）を抜いた残り
const withoutRoad = (node) => ('text' in node ? node.text : (node.className === 'road' ? '<road/>' : `<${node.tag} ${node.className || ''} ${JSON.stringify(node.attrs)}>${node.childNodes.map(withoutRoad).join('')}</>`));
// 道の中の文字と、属性の名前と値の全部（絵の座標を持つ svg の中は除く）
function roadWords(tree) {
  const out = [];
  (function walk(node) {
    if ('text' in node) { out.push(node.text); return; }
    if (node.tag === 'svg') return;
    for (const [k, v] of Object.entries(node.attrs)) if (k !== 'style') out.push(`${k}=${v}`);
    node.childNodes.forEach(walk);
  })(byClass(tree, 'road')[0]);
  return out.join(' ');
}

// 配られた3枚のうち、call の札を押す（null は押さない＝おすすめのまま）
function choose(env, call, isTrusted = true) {
  const radio = call && byKey(env.root, `call-${call}`);
  if (radio) click(env, radio, isTrusted);
}

// 1区間を「人が押して」走らせ、段ごとの画面を全部取る。返すもの：{ stages: [{ beat, step, tree, dump, at }], end（終わった時刻）, final }
function watch(D, ui, env, call, probe) {
  const stages = [];
  const t0 = env.now;
  const take = () => {
    const cue = ui.app.cue;
    stages.push({ beat: cue.name, step: cue.step, at: env.now - t0, tree: env.root.childNodes[0], dump: dump(env.root), root: copyAttrs(env.root), renumbered: probe ? renumbered(D, ui, env, cue) : null });
  };
  choose(env, call);
  const pre = env.root.childNodes[0];
  click(env, byKey(env.root, 'go'), true);
  while (ui.app.cue) {
    take();
    assert.equal(env.timers.length, 1, '演出のタイマーはいつも1つ');
    advance(env, env.timers[0].at - env.now);
  }
  return { stages, end: env.now - t0, final: dump(env.root), pre };
}
const copyAttrs = (node) => Object.assign({}, node.attrs);

// 画面の操作で大会まで進める。fn は大会の区間の前ごとに呼ぶ（fn が走らせる）
function eachSection(D, ui, env, seeds, fn, ruleOf = () => RULE) {
  for (const seed of seeds) {
    const pick = rngOf(seed + 77);
    const ai = { recruit: 'total', place: 'random', menu: 'advised', lineup: seed % 4 === 0 ? 'random' : 'fit', call: 'none' };
    const mode = seed % 3 ? 'normal' : 'easy';
    const rule = ruleOf(seed);
    Object.assign(D.config.race.handoff, { massStartSec: rule.massSec, limitSec: rule.limitSec });
    ui.app.state = D.engine.create({ seed, mode, school: D.engine.suggestSchool(seed) });
    for (let guard = 0; D.engine.actions(ui.app.state).length; guard += 1) {
      assert.ok(guard < 1000, '契約が終わらない');
      if (ui.app.state.phase !== 'race' || ui.app.state.day.calls.length === 8) {
        ui.app.state = D.engine.apply(ui.app.state, D.sim.choose(ui.app.state, ai)).state;
        continue;
      }
      // 3回に1回は、引き直してから選ぶ
      if (D.engine.actions(ui.app.state).some((a) => a.type === 'deal') && pick(3) === 0) ui.app.state = D.engine.apply(ui.app.state, { type: 'deal' }).state;
      const call = D.engine.view(ui.app.state).race.choices[pick(3)].call;
      // 朝の2択には「そのまま」と答えたことにする（2択の画面と、答えるまで札を配らないことは ui-race-spec・ui-stage2-spec が見る）。
      // 4区の前から「復路」にしておくと、4区を走ったあとの画面は、札を配る段まで通る
      ui.app.answered = `${ui.app.state.year}${ui.app.state.day.calls.length < 3 ? 'out' : 'back'}`;
      env.now += 5000;
      ui.show('race');
      advance(env, GUARD);
      fn({ seed, rule, call, where: `seed ${seed}・${ui.app.state.year}年目・${ui.app.state.day.calls.length + 1}区`, pick });
    }
  }
}
// 契約が10年になったので、本数は前の4割（区間の数は前と同じくらい）
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, k) => a + k);

test('T-401 の E1・E2・E5・1〜7：どの区間も、段は決まりの順と長さで進み、画面の文字はその段までの値だけ、終わると演出のない画面と同じ', () => {
  const { D, ui, env } = load();
  const seen = { dopa: 0, sections: 0, noRank: 0, up: 0, down: 0, lost: 0, close: 0, wide: 0, same: 0, lead: 0, after4: 0, last: 0, first: 0, record: 0, call: 0, slipMine: 0, slipOthers: 0, slipMany: 0, veiled: 0, overEarly: 0, lineMoves: 0 };
  // ふつうの分の数（10分・20分）では、繰り上げはまず起きない。4契約に1つは小さくして、線を超える場面・線が動く場面を作る
  const small = { massSec: 120, limitSec: 240 };
  eachSection(D, ui, env, range(1, 50), ({ call, where, rule }) => {
    const n = ui.app.state.day.calls.length + 1;
    const got = watch(D, ui, env, call, n % 2 === 1 || n === 4); // 番号の書き換えは、奇数の区間と4区で
    assert.equal(find(got.pre, (x) => x.tag === 'input').length, 3, `${where}：8区間の全部で、札が3枚`);
    const state = ui.app.state;
    assert.equal(state.day.calls.length, n, where);
    assert.equal(state.day.calls[n - 1], call, `${where}：渡った声`);
    const view = D.engine.view(state);
    const probe = expectedStage(D, state, view, call, 'reel', 2, rule);
    const great = n < 8 && state.day.hand.includes(DOPA);
    const moved = probe.before.rank !== probe.after.rank;
    const acc = accidentsAt(state, n);
    const fell = !!acc.mine || acc.others.length > 0;
    const order = ['reel', 'reel', 'reel', ...(fell ? ['slip'] : []), 'gap', ...(moved ? ['rank'] : []), ...(n === 8 ? [] : ['sash']), ...(n === 4 ? ['sky'] : []), ...(great ? ['charge'] : []), ...(n === 8 ? [] : Array(DEAL_STEPS).fill('deal'))];
    assert.deepEqual(got.stages.map((s) => s.beat), order, `${where}：段の順`);
    // 長さ（E2）
    const ats = got.stages.map((s) => s.at).concat(got.end);
    const lengths = {};
    got.stages.forEach((s, k) => { lengths[s.beat] = (lengths[s.beat] || 0) + ats[k + 1] - ats[k]; });
    for (const [beat, ms] of Object.entries(lengths)) assert.ok(Math.abs(ms - MS[beat]) < 1e-6, `${where}：${beat} が ${ms}`);
    const limit = (moved ? LIMIT : LIMIT_NO_RANK) + (fell ? EXTRA : 0) + (n === 4 ? EXTRA : 0) + (n < 8 ? DEAL_MS : 0) + (great ? CHARGE_MS : 0);
    if (great) seen.dopa += 1;
    assert.ok(got.end <= limit + 1e-6, `${where}：合計 ${got.end}`);

    for (const s of got.stages) {
      const at = `${where}・${s.beat}${s.step}`;
      const settledBeat = s.beat === 'charge' || s.beat === 'deal';
      const relay = s.beat === 'sash' || s.beat === 'sky' ? null : byClass(s.tree, settledBeat ? 'calling' : 'relay')[0];
      const want = expectedStage(D, state, view, call, s.beat, s.step, rule, relay);
      assert.equal(s.tree.textContent, want.text, at);
      const overRows = byClass(s.tree, 'row').filter((x) => 'data-over' in x.attrs).map((x) => byClass(x, 'row-name')[0].textContent);
      assert.deepEqual(overRows, want.over, `${at}：線を超えた行の印`);
      if (want.over.length && ['reel', 'slip', 'gap'].includes(s.beat)) seen.overEarly += 1;
      // 新しい差なら線の下の校の数が変わる区間で、rank より前の段を見ている（先に漏れない、の場面）
      const lineCount = (side) => side.teams.filter((t) => t.total - side.teams[0].total >= want.lineSec).length;
      if (s.beat === 'gap' && countsLine(n) && want.before.teams && lineCount(want.before) !== lineCount(want.after)) seen.lineMoves += 1;
      if (s.renumbered !== null) assert.equal(s.renumbered, s.dump, `${at}：番号の段より前に、順位の番号が画面に出ている（か、属性に入っている）`);
      assert.deepEqual([s.root['data-screen'], s.root['data-beat'], s.root['data-live'], s.root['aria-busy']], ['race', s.beat, 'true', 'true'], at);
      const primary = find(s.tree, (x) => 'data-primary' in x.attrs);
      assert.equal(primary.length, 1, at);
      if (s.beat === 'sky') { // 発表だけ。リールも声もない
        assert.deepEqual([byClass(s.tree, 'reel').length, find(s.tree, (x) => x.tag === 'input').length], [0, 0], at);
        continue;
      }
      // 走っているあいだと襷の段は、札がない（D-076）。配る段は、めくれた札だけで、どれも選ばれていない
      const radios = find(s.tree, (x) => x.tag === 'input');
      const wantRadios = s.beat === 'deal' ? state.day.hand.slice(0, Math.min(s.step, 3)).map((k) => [`call-${k}`, undefined, false]) : [];
      assert.deepEqual(radios.map((x) => [x.attrs['data-key'], x.attrs['aria-disabled'], x.checked === true]), wantRadios, at);
      // 配る段は、台をしまって選ぶ形（D-076）。台の光りの印は、走っているあいだだけ
      assert.equal(byClass(s.tree, 'reel').length, settledBeat ? 0 : 1, at);
      const hit = settledBeat ? undefined : byClass(s.tree, 'reel')[0].attrs['data-hit'];
      const stopped = (s.beat === 'reel' && s.step === 2) || s.beat === 'slip' || s.beat === 'gap';
      assert.equal(hit, stopped ? want.tier : undefined, at);
      assert.equal(byClass(s.tree, 'spin').length, s.beat === 'reel' && s.step < 2 ? 1 : 0, at);
      assert.equal(byClass(s.tree, 'baton-band').length, s.beat !== 'sash' ? 0 : want.lost ? 2 : 1, at);
      if (s.beat === 'sash') assert.equal(byClass(s.tree, 'baton')[0].attrs['data-sash'], view.school.color, at);
      // 差の向きは gap の段だけ、番号が上がった・下がったの印と順位表の▲▼は rank の段だけ
      const way = byClass(s.tree, 'gap-way').map((x) => x.className.split(' ')[1]);
      if (s.beat === 'gap' && want.before.gap !== null) assert.deepEqual(way, [want.after.gap > want.before.gap ? 'wide' : want.after.gap < want.before.gap ? 'close' : 'same'], at);
      else assert.deepEqual(way, [], at);
      const moved2 = find(s.tree, (x) => 'data-way' in x.attrs);
      const rankMoved = s.beat === 'rank' && want.before.rank !== null;
      assert.deepEqual(moved2.map((x) => x.attrs['data-way']), rankMoved ? [want.after.rank < want.before.rank ? 'up' : 'down'] : [], at);
      assert.ok(moved2.every((x) => 'data-mine' in x.attrs), at);
      assert.equal(byClass(s.tree, 'row-move').length, rankMoved ? 1 : 0, at);
      // gap の段は、窓に番号の札がない（完了条件14）
      assert.equal(byClass(s.tree, 'pin-rank').length, s.beat === 'gap' || (n === 1 && (s.beat === 'reel' || s.beat === 'slip')) ? 0 : 4, at);
      // 足を止めた姿は slip の段だけ。印は slip の段から
      const poses = find(s.tree, (x) => ['fall', 'stuck'].includes(x.attrs['data-pose']));
      if (s.beat !== 'slip') assert.equal(poses.length, 0, at);
      if (s.beat === 'reel') assert.equal(find(s.tree, (x) => x.attrs['data-slip'] !== undefined).length, 0, at);
      // 走者の前の場所（--from）は、gap の段だけ
      const from = find(s.tree, (x) => /--from: /.test(x.attrs.style || ''));
      if (s.beat === 'gap') assert.ok(from.length >= 4, at);
      else assert.equal(from.length, 0, at);
    }

    // 終わったあと（E5）：同じ state の画面を、演出なしで出したものと1属性も違わない
    ui.show('race');
    assert.equal(got.final, dump(env.root), `${where}：最後の見た目`);
    assert.doesNotMatch(got.final, /data-beat|data-live|aria-busy|aria-disabled|data-hit|data-way|data-enter|data-bare|--from|--surge|--sag|gap-way|row-move|leaving|pin-slip|row-slip|baton|タップで飛ばす/, where);
    // data-over は、追い抜いていく走者（演出のあいだだけ）と、襷がつながらない線を超えた行（残る。T-640）の2つの印。走者には残らない
    assert.equal(find(env.root, (x) => 'data-over' in x.attrs && !(x.className || '').split(' ').includes('row')).length, 0, `${where}：行のほかに data-over が残っている`);

    seen.sections += 1;
    const sash = expectedStage(D, state, view, call, 'sash', 0, rule);
    if (!moved) seen.noRank += 1;
    else if (probe.before.rank !== null) seen[probe.after.rank < probe.before.rank ? 'up' : 'down'] += 1;
    if (sash.lost) seen.lost += 1;
    if (probe.before.gap !== null) seen[probe.after.gap > probe.before.gap ? 'wide' : probe.after.gap < probe.before.gap ? 'close' : 'same'] += 1;
    if (probe.after.gap === 0) seen.lead += 1;
    if (n === 4) { seen.after4 += 1; assert.equal(sash.lost, false, `${where}：4区のあとは途切れない`); }
    if (n === 8) seen.last += 1;
    if (n === 1) seen.first += 1;
    if (view.race.runs[n - 1].isRecord) seen.record += 1;
    if (call) seen.call += 1;
    if (acc.mine) seen.slipMine += 1;
    if (acc.others.length) seen.slipOthers += 1;
    if (acc.others.length > 2) seen.slipMany += 1;
    if (canSlip(state.day.weather[legOf(n)], n)) seen.veiled += 1;
    env.seen = seen;
  }, (seed) => (seed % 4 === 2 ? small : RULE));
  assert.ok(seen.sections > 1200, `${seen.sections} 区間`);
  for (const [k, v] of Object.entries(seen)) assert.ok(v > 0, `${k} の場面がない`);
});

test('T-401 の E7：あとの段の結果をどう変えても、前の段の画面は1文字も1属性も変わらない', () => {
  const { D, ui, env } = load();
  const count = { spin: 0, spinDiff: 0, stop: 0, stopDiff: 0, gap: 0, gapDiff: 0, slip: 0, snow: 0 };
  eachSection(D, ui, env, range(1001, 1020), ({ call, where, pick }) => {
    const start = copy(ui.app.state);
    const i = start.day.calls.length;
    const base = watch(D, ui, env, call);
    const after = copy(ui.app.state);
    const mine = D.engine.view(after).race.runs[i].time;
    const rerun = (changed) => {
      ui.app.state = changed;
      env.now += 5000;
      ui.show('race');
      advance(env, GUARD);
      return watch(D, ui, env, call);
    };
    const stageOf = (got, beat, step) => got.stages.find((s) => s.beat === beat && (step === undefined || s.step === step));
    const sameAs = (got, beat, step) => stageOf(got, beat, step).dump === stageOf(base, beat, step).dump;

    // 1) 回っている間：当日の出来も、ライバルのその区間の秒も、何でもよい
    const a = copy(start);
    a.day.forms[a.day.lineup[i]] = pick(1000) / 1000;
    for (const r of a.day.rivals) r.times[i] += pick(1200) - 600;
    const gotA = rerun(a);
    for (const step of [0, 1]) assert.ok(sameAs(gotA, 'reel', step), `${where}：回っている間に結果が出ている`);
    count.spin += 1;
    if (gotA.final !== base.final) count.spinDiff += 1;

    // 2) 止まった所：区間順位は変えず、ライバルのその区間の秒を変える（秒差・順位は変わってよい）
    const b = copy(start);
    for (const r of b.day.rivals) r.times[i] = r.times[i] < mine ? mine - 1 - pick(400) : mine + pick(400);
    const gotB = rerun(b);
    assert.ok(sameAs(gotB, 'reel', 2), `${where}：リールの段に、秒差か順位が出ている`);
    count.stop += 1;
    if (gotB.final !== base.final) count.stopDiff += 1;

    // 3) 秒差の段：先頭との秒差と区間順位は変えず、順位だけを変える。
    // T-637 の14・15：走者の場所と、道を走る4校は、この段から新しい並びになる（変わってよい）。道の外は1文字も変わらず、道の中にも番号は出ない
    const totals = after.day.rivals.map((r) => sum(r.times.slice(0, i + 1)));
    const ran = D.engine.view(after).race.runs.map((x) => x.time);
    const me = sum(ran);
    const lead = Math.min(me, ...totals);
    if (lead < me) {
      const top = totals.indexOf(lead);
      const c = copy(start);
      c.day.rivals.forEach((r, k) => {
        if (k === top) return;
        const prev = sum(r.times.slice(0, i));
        const faster = after.day.rivals[k].times[i] < mine;
        for (let t = 0; t < 40; t += 1) {
          const sec = faster ? mine - 1 - pick(600) : mine + pick(600);
          if (prev + sec >= lead) { r.times[i] = sec; break; }
        }
      });
      const gotC = rerun(c);
      const one = stageOf(gotC, 'gap');
      const two = stageOf(base, 'gap');
      assert.equal(withoutRoad(one.tree), withoutRoad(two.tree), `${where}：秒差の段の、道の外に、順位か前後の校が出ている`);
      for (const s of [one, two]) assert.doesNotMatch(roadWords(s.tree), /位|首位|▲|▼|[0-9]+秒|[0-9]+分/, `${where}：秒差の段の道に、番号か差が出ている`);
      count.gap += 1;
      if (gotC.final !== base.final) count.gapDiff += 1;
    }

    // 4) 秒差の段より前の slip の段も、2）と同じ書き換え（区間順位は同じで、秒差と順位が変わる）で変わらない
    for (const s of gotB.stages.filter((x) => x.beat === 'slip')) {
      assert.ok(sameAs(gotB, 'slip', s.step), `${where}：走者が動く段より前（slip）に、新しい秒が効いている`);
      count.slip += 1;
    }

    // 5) 雪の4区・5区：起きる・起きないと長さを何に変えても、リールが回って止まるまでは同じ
    if (canSlip(start.day.weather[legOf(i + 1)], i + 1)) {
      const e = copy(start);
      const id = start.day.lineup[i];
      e.day.slips[id] = [accidentsAt(after, i + 1).mine ? 0.999999 : 0, pick(1000) / 1000];
      for (const r of e.day.rivals) {
        const had = r.accidents.find((a) => a.section === i + 1);
        if (had) { r.accidents = r.accidents.filter((a) => a !== had); r.times[i] -= had.sec; } else if (pick(2)) { const sec = 150 + pick(210); r.accidents.push({ section: i + 1, sec }); r.times[i] += sec; }
      }
      const gotE = rerun(e);
      for (const step of [0, 1, 2]) assert.ok(sameAs(gotE, 'reel', step), `${where}：リールが止まる前に、転倒が分かる`);
      count.snow += 1;
    }
    ui.app.state = after;
  });
  for (const [k, v] of Object.entries(count)) assert.ok(v > (k === 'slip' || k === 'snow' ? 30 : 120), `${k}: ${v}（書き換えが効いていない）`);
});

test('T-401 の E3・E4：押したときの決まり（始まって0.4秒は何も起きない→飛ばすだけ→0.4秒は主ボタンが効かない→1回で進む）', () => {
  const { D, ui, env } = load();
  const seen = { toDeal: 0, early: 0, skip: 0, edge: 0, wait: 0, untrusted: 0, call: 0, hidden: 0 };
  let turn = 0;
  eachSection(D, ui, env, range(2001, 2010), ({ call, where, pick }) => {
    const start = copy(ui.app.state);
    const n = start.day.calls.length + 1;
    const runs = () => ui.app.state.day.calls.length;
    const whole = watch(D, ui, env, call);
    const total = whole.end;
    const plain = whole.final;
    const restart = () => {
      ui.app.state = copy(start);
      env.now += 5000;
      ui.show('race');
      advance(env, GUARD);
      choose(env, call);
      click(env, byKey(env.root, 'go'), true);
      assert.equal(runs(), n, where);
    };
    // 段が進んで札がないときは、地の所を押す
    const press = (key) => click(env, key === 'none' ? env.root : byKey(env.root, key) || env.root, true);
    const keys = ['go', `call-${call}`, 'none'];
    const KEY = keys[turn % keys.length];
    turn += 1;

    // 早い押し：何も起きない。あとから効くこともない
    restart();
    const early = [0, 1, 200, GUARD - 1][pick(4)];
    advance(env, early);
    let shown = dump(env.root);
    press(KEY);
    assert.equal(dump(env.root), shown, `${where}：${early}ms の押しで変わった`);
    advance(env, total - early);
    assert.equal(dump(env.root), plain, where);
    assert.equal(runs(), n, where);
    seen.early += 1;

    // そのあと：どこを押しても、最後の見た目になるだけ
    restart();
    const mid = [GUARD, GUARD + 1, Math.floor((GUARD + total) / 2), total - 1][pick(4)];
    advance(env, mid);
    // 札をめくる段（charge・deal）がまだ先なら、そこへ飛んで続ける。なければ、最後の見た目
    const now = ui.app.cue.name;
    // H-030（押すのは多くて2回）：札の段（charge・deal）にいるあいだの押しは、最後の見た目へ
    const ahead = now === 'charge' || now === 'deal' ? undefined : ui.app.cue.beats.slice(ui.app.cue.beats.indexOf(now) + 1).find((b) => b === 'charge' || b === 'deal');
    press(KEY);
    if (ahead) {
      const stage = whole.stages.find((x) => x.beat === ahead);
      assert.equal(ui.app.cue.name, ahead, `${where}：${mid}ms（${now}）の押しで、札の段へ行かない`);
      assert.equal(dump(env.root), stage.dump, `${where}：飛んだ先が、待ったときの段と違う`);
      assert.equal(env.timers.length, 1, where);
      assert.equal(runs(), n, `${where}：飛ばすと同時に進んだ`);
      seen.toDeal += 1;
      // 飛んだ直後の 0.4秒は、押しても何も起きない
      advance(env, GUARD - 1);
      const held = dump(env.root);
      press('go');
      assert.equal(dump(env.root), held, `${where}：飛んだ直後の押しで変わった`);
      advance(env, 1);
      press('go'); // 2回目の押しは、最後の見た目へ（ドパ級の一拍の途中でも。H-030）
    }
    assert.equal(ui.app.cue, null, `${where}：${mid}ms の押しで飛ばない`);
    assert.equal(dump(env.root), plain, `${where}：飛ばしたあとの見た目`);
    assert.equal(runs(), n, `${where}：飛ばすと同時に進んだ`);
    assert.equal(env.timers.length, 0, where);
    seen.skip += 1;

    // 飛ばしてすぐ：主ボタンは効かない。0.4秒で効く
    const d = [0, 1, GUARD - 1][pick(3)];
    advance(env, d);
    press('go');
    assert.equal(runs(), n, `${where}：飛ばして${d}ms で進んだ`);
    assert.equal(ui.app.state.phase, 'race', where);
    advance(env, GUARD - d);
    press('go');
    if (n === 8) assert.equal(ui.app.state.phase, 'result', where);
    else assert.equal(runs(), n + 1, `${where}：0.4秒のあとに進まない`);
    seen.edge += 1;

    // 終わるまで待っても同じ：終わって0.4秒は効かない
    restart();
    advance(env, total + GUARD - 1);
    press('go');
    assert.equal(ui.app.state.phase, 'race', where);
    assert.equal(runs(), n, `${where}：終わってすぐの押しで進んだ`);
    advance(env, 1);
    press('go');
    if (n === 8) assert.equal(ui.app.state.phase, 'result', where);
    else assert.equal(runs(), n + 1, where);
    seen.wait += 1;

    // 飛ばしたあと、札は選べる
    if (n < 8) {
      restart();
      for (let k = 0; ui.app.cue && k < 4; k += 1) { advance(env, GUARD); press('go'); }
      assert.equal(ui.app.cue, null, `${where}：押して飛ばし切れない`);
      assert.equal(runs(), n, where);
      advance(env, GUARD);
      const key = `call-${ui.app.state.day.hand[2]}`;
      press(key);
      assert.equal(byKey(env.root, key).checked, true, `${where}：飛ばしたあとに札が選べない`);
      seen.call += 1;
    }

    // click()（isTrusted でない）は、終わらせてから、そのまま効く
    restart();
    click(env, byKey(env.root, 'go'), false);
    if (n === 8) assert.equal(ui.app.state.phase, 'result', where);
    else assert.deepEqual([runs(), ui.app.cue], [n + 1, null], where);
    seen.untrusted += 1;

    // 裏に回ったら、最後の見た目
    restart();
    env.doc.hidden = true;
    for (const fn of env.listeners.visibilitychange || []) fn();
    env.doc.hidden = false;
    assert.equal(dump(env.root), plain, `${where}：裏に回った`);
    assert.equal(env.timers.length, 0, where);
    seen.hidden += 1;

    // 次の区間へ（画面の操作で進めた state にそろえる）
    ui.app.state = copy(start);
    ui.app.state = D.engine.apply(ui.app.state, { type: 'run', call }).state;
  });
  for (const [k, v] of Object.entries(seen)) assert.ok(v > (k === 'call' ? 30 : 60), `${k}: ${v}`);
});

test('T-401 の E6：動きを減らす設定と、click() で進むときは、段を1つも通らない', () => {
  const { D, ui, env } = load();
  let calm = 0;
  let script = 0;
  eachSection(D, ui, env, range(3001, 3008), ({ call, where }) => {
    const start = copy(ui.app.state);
    env.calm = true;
    choose(env, call);
    click(env, byKey(env.root, 'go'), true);
    assert.deepEqual([ui.app.cue, env.timers.length, env.root.getAttribute('data-beat')], [null, 0, null], where);
    const want = dump(env.root);
    ui.show('race');
    assert.equal(dump(env.root), want, where);
    calm += 1;
    env.calm = false;
    ui.app.state = copy(start);
    ui.show('race');
    choose(env, call, false);
    click(env, byKey(env.root, 'go'), false);
    assert.deepEqual([ui.app.cue, env.timers.length, env.root.getAttribute('data-beat')], [null, 0, null], where);
    assert.equal(dump(env.root), want, where);
    script += 1;
  });
  assert.ok(calm > 100 && script > 100);
});

test('T-401：段の長さは1か所にだけ書かれ、どの画面の合計も上限の中（E2）', () => {
  const { ui } = load();
  const ms = ui.motion.ms;
  assert.deepEqual(JSON.parse(JSON.stringify(ms)), {
    train: { reel: 1000, huge: 500, dopa: 1000, open: 1200, awake: 400 },
    qualifier: { wait: 800 },
    race: { reel: 600, slip: 700, gap: 400, rank: 360, sash: 360, sky: 700, charge: 600, deal: 600 },
    result: { regret: 800 },
    review: { rise: 600 }, // api.md 11.7節
    contract: { cheer: 1200 },
  });
  // 企画書10節：本番 1.8秒。アクシデントと天候の発表は、それぞれ +0.7秒まで（雪の4区で 3.2秒）
  assert.ok(ms.race.reel + ms.race.gap + ms.race.rank + ms.race.sash <= LIMIT && ms.race.slip <= EXTRA && ms.race.sky <= EXTRA);
  // T-649 の4：配るのは 0.6秒以内。ドパ級の一拍を足しても 1.2秒まで
  assert.ok(ms.race.deal <= DEAL_MS && ms.race.charge + ms.race.deal <= DEAL_MS + CHARGE_MS);
  assert.deepEqual(Object.keys(ms.race), ['reel', 'slip', 'gap', 'rank', 'sash', 'sky', 'charge', 'deal']);
  // 段の順は表の並びで決まる（api.md 9節「演出」）：素質が開くのは、大当たりのあと・覚醒の前
  assert.deepEqual(Object.keys(ms.train), ['reel', 'huge', 'dopa', 'open', 'awake']);
  // D-024 の上限は 2.4秒。その年の1回目だけ、素質が開くぶん +1.2秒まで（D-036 (7)）
  assert.ok(ms.train.open <= 1200);
  assert.ok(ms.train.reel + ms.train.dopa + ms.train.awake <= 2400 && ms.train.reel + ms.train.huge <= 1500);
  assert.ok(ms.train.reel + ms.train.dopa + ms.train.open + ms.train.awake <= 3600);
  assert.equal(ui.tapGuard.ms, GUARD);
  // 時間を扱う所が、ほかのファイルにない（演出のタイマーは motion.js だけ）
  const dir = path.join(ROOT, 'src', 'ui');
  for (const name of fs.readdirSync(dir)) {
    if (name === 'motion.js' || name.startsWith('selftest') || name === 'testapi.js') continue;
    assert.doesNotMatch(fs.readFileSync(path.join(dir, name), 'utf8'), /setTimeout|setInterval|requestAnimationFrame/, name);
  }
});

test('qa T-649 の3・4・8：引き直すと配る段だけが通り、裏の札の中身を何に替えても1文字も1属性も変わらない。押して飛ばしても、札はめくれる', () => {
  const { D, ui, env } = load();
  const seen = { redeal: 0, dopa: 0, swapped: 0, zero: 0 };
  const view = D.engine.view;
  // 裏の札（turn 枚目から後ろ）の中身だけを、別の札にした view で描き直す
  const masked = (turn) => {
    D.engine.view = (state) => {
      const v = copy(view(state));
      v.race.choices.forEach((c, k) => {
        if (k >= turn) Object.assign(c, { call: 'secret', label: '秘策', rare: 'super', pass: 77, passed: 7, top8: null, slip: null, best: !c.best, reason: null });
      });
      return v;
    };
    try { ui.redraw(); return dump(env.root); } finally { D.engine.view = view; ui.redraw(); }
  };
  const run = () => { ui.app.state = D.engine.apply(ui.app.state, { type: 'run', call: ui.app.state.day.hand[0] }).state; };
  eachSection(D, ui, env, range(4001, 4012), ({ where }) => {
    if (!D.engine.actions(ui.app.state).some((a) => a.type === 'deal')) {
      assert.ok(!byKey(env.root, 'deal'), `${where}：残り0なのに「引き直す」がある`);
      seen.zero += 1;
      return run();
    }
    const start = copy(ui.app.state);
    const before = ui.app.state.day.hand.join();
    click(env, byKey(env.root, 'deal'), true);
    const hand = ui.app.state.day.hand;
    assert.notEqual(hand.slice().sort().join(), before.split(',').sort().join(), `${where}：引き直して同じ3枚`);
    assert.equal(ui.app.state.day.calls.length, start.day.calls.length, `${where}：引き直しで区間が進んだ`);
    const beats = ui.app.cue.beats;
    assert.deepEqual(beats, hand.includes(DOPA) ? ['charge', 'deal'] : ['deal'], where);
    if (hand.includes(DOPA)) seen.dopa += 1;
    while (ui.app.cue) {
      const { name, step } = ui.app.cue;
      const turn = name === 'deal' ? Math.min(step, 3) : 0;
      dealtRelay(byClass(env.root, 'calling')[0], hand, turn, byClass(env.root, 'next-name')[0].textContent, `${where}・引き直し・${name}${step}`);
      if (turn < 3) {
        const shown = dump(env.root);
        // ドパ級の一拍（台の光り）は、約束どおり、めくれる前に分かってよい（T-649 の4）
        assert.equal(masked(turn), shown, `${where}・${name}${step}：裏の札の中身が、画面に出ている`);
        seen.swapped += 1;
      }
      advance(env, env.timers[0].at - env.now);
    }
    assert.equal(byClass(env.root, 'opt').length, 3, where);
    assert.equal(byClass(env.root, 'opt').filter((x) => byClass(x, 'opt-title').length === 1).length, 3, where);
    assert.equal(find(env.root, (x) => x.tag === 'input' && x.checked === true).length, 1, `${where}：おすすめが選ばれていない`);
    const final = dump(env.root);
    ui.show('race');
    assert.equal(dump(env.root), final, `${where}：引き直したあとの最後の見た目`);
    run();
  });
  delete seen.redeal;
  assert.ok(seen.dopa > 0 && seen.swapped > 100 && seen.zero > 0, JSON.stringify(seen));
});
