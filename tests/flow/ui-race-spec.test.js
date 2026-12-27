'use strict';
// 本番の画面（T-204）のうち、ブラウザなしで確かめられる所（持ち主：qa）。
// 正は docs/game-design.md 5・6・10節、docs/api.md 7節 race、D-013・D-016・D-018、docs/backlog.md の T-204 の完了条件。
// 順位・秒差・区間順位・繰り上げ・残りの回数は、view を写さず、大会の中の値（state.day のライバルの秒）から自分で数え直し、
// 画面の文字の全部を、こちらで組み立てた1本の文字と比べる（余計な文字があれば落ちる）。

const { hudText } = require('./hud-text');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { withSvg } = require('./fake-svg.js');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');
const { titlesOf } = require('./titles.js');
const { teamsAt, windowOf, shortName, pinsText, boardText, road, allTimes, leftOf, lineAt, withLine } = require('./relay-expected.js');

const UI_FILES = ['dom.js', 'longname.js', 'parts.js', 'parts-people.js', 'face.js', 'parts-play.js', 'face.js', 'flow.js', 'samples.js', 'race-runner.js', 'race-view.js', 'race-board.js', 'screen-race.js'];
const SEEDS = 400; // 10年の契約で大会が約3000回（前の4年・1200本と同じくらい）。朝の入れ替えや首位・最下位などの場面が出る数

// 企画書5・6節から写した値
const TRAITS = ['集団走。出遅れなければよい', 'エース区間', '海風のつなぎ', '峠の上り。いちばん差がつく', '朝の峠の下り。凍りやすい', '海風の平地', 'いちばん長い区間', 'アンカー。シード権争い'];
const TIER_SEC = { ブレーキ: 90, 粘り: 20, 好走: 0, 快走: -30, 激走: -60 };
// 声の札（T-649。D-060）：名前とレア度、「かならず出る」札の効き方
const KINDS = { push: ['行け！', ''], calm: ['落ち着け', ''], water: ['給水', ''], cheer: ['大声援', 'レア'], front: ['前に付け', 'レア'], secret: ['秘策', '激レア'], zone: ['ゾーン', 'ドパ級'] };
const CALLS = Object.entries(KINDS).map(([key, [label]]) => ({ key, label }));
const DEALS = 3; // 引き直しは1大会に3回
// 理由の一言（画面の文。reason.key ごとに1つ。1区の前は、前を抜くの代わりに8位以内）
const REASONS = { slip: '雪の峠。転倒が約半分に減る', chase: '前を抜くなら、これがいちばん', guard: '順位を守るなら、これがいちばん', both: '抜く・守るのつり合いがいちばん', even: 'どれも同じくらいの見込み' };
const FIRST_REASONS = { chase: '8位以内に、いちばん近い', both: '8位以内に近く、平均も速い' };
const SURE = { secret: '快走か激走が、かならず出る', zone: '激走が、かならず出る' };
// 企画書4節のランク
const RANKS = [['S', 80], ['A', 70], ['B', 60], ['C', 50], ['D', 40], ['E', 30], ['F', 20], ['G', 0]];
const rankLetter = (v) => RANKS.find(([, min]) => v >= min)[0];
// 企画書6節の区間の適性（晴れの値）と、画面に見せる整数
const MIX = [{ nerve: 0.6, speed: 0.4 }, { speed: 0.5, stamina: 0.5 }, { speed: 0.6, rough: 0.4 }, { mountain: 1 }, { mountain: 0.5, rough: 0.5 }, { speed: 0.6, rough: 0.4 }, { stamina: 1 }, { nerve: 0.5, stamina: 0.5 }];
const shown = (fit) => Math.floor(Math.min(100, Math.max(1, fit)));
const fitAt = (abilities, i) => Object.entries(MIX[i]).reduce((a, [k, w]) => a + abilities[k] * w, 0);
const SEED_RANK = 8;
// 企画書6節の天候の表（名前と画面の一言）と、アクシデント（雪の4区・5区。30% −（悪路 − 50）× 1.0%、2〜60%、落ち着けで半分。270秒以上は立ち往生）
const SKY = {
  sunny: ['晴れ', '力どおりの日'], cold: ['寒い', '1区と5区で大失速しやすい'], hot: ['暑い', 'スタミナが効く。2・7・8区で大失速しやすい'],
  rain: ['雨', '悪路が効く。5区で大失速しやすい'], snow: ['雪', '悪路が効く。峠で転倒が出る'],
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
        get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; },
        insertBefore(c, ref) { const i = this.childNodes.indexOf(ref); assert.ok(i >= 0); this.childNodes.splice(i, 0, c); return c; },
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

// 次の区間（i 番目）を走る16校の強さ（強い順。同じなら自分 → 一覧の順）。ライバルの適性はエンジンの rivalFits（seed と年だけから引く）
function fieldOf(D, state, view, i) {
  const mine = state.members.find((m) => m.id === state.day.lineup[i]);
  const rows = [{ name: view.school.name, mine: true, value: shown(fitAt(mine.abilities, i)) }, ...D.race.rivalFits(state.seed, state.year).map((f, k) => ({ name: state.day.rivals[k].name, mine: false, value: shown(f[i]) }))];
  return rows.sort((a, b) => b.value - a.value).map((t, k) => Object.assign(t, { order: k + 1 }));
}

// おすすめ（docs/api.md 11.5節）を、札の見込みから決め直す：点 ＝ 抜く − 抜かれる。声なしより2を超えて大きければその声（同点は「行け！」）。
// ほかは声なし。雪の4区・5区では、「落ち着け」の点が声なしより2以内しか悪くなければ「落ち着け」
function adviceOf(choices, snowy) {
  const score = (key) => { const c = choices.find((x) => x.call === key); return (c.pass || 0) - (c.passed || 0); };
  const none = score(null);
  const top = score('calm') > score('push') ? 'calm' : 'push';
  if (score(top) - none > 2) return top;
  return snowy && none - score('calm') <= 2 ? 'calm' : null;
}

// 画面に出るはずの文字の全部と、主ボタンの文言。times は自分の走った区間の秒。
// 並びは完了条件1：上の帯・窓（いまの区間の帯・走っている4校・直前の走者）・台・順位表（1区の前は天候）・次の走者と声・主ボタン
function expected(D, state, view, pressed, rule) {
  const r = view.race;
  const day = state.day;
  const n = day.calls.length;
  const times = r.runs.map((x) => x.time);
  assert.equal(times.length, n);
  const done = n === 8;
  const rivalSum = (from, to) => day.rivals.map((t) => sum(t.times.slice(from, to)));
  const history = times.map((_, i) => rankOf(sum(times.slice(0, i + 1)), rivalSum(0, i + 1)));
  const legRankOf = (from) => (n >= from + 4 ? rankOf(sum(times.slice(from, from + 4)), rivalSum(from, from + 4)) : null);
  const outRank = legRankOf(0);
  const backRank = legRankOf(4);

  const hud = hudText(view, '正月');
  const teams = teamsAt(state, view.school.name, times, n);
  const at = teams ? teams.findIndex((t) => t.mine) : -1;
  const rank = n ? at + 1 : null;
  if (n) assert.equal(rank, history[n - 1]);

  // 完了条件6：帯は次に走る区間（全部終わったら大会の名前）。番号・性格・日・その日の天候
  const next = done ? null : n + 1;
  const bandLeg = legOf(next || 8);
  const band = (next ? `${next}区${TRAITS[next - 1]}` : '初日峠駅伝') + (bandLeg === 'out' ? '1日目' : '2日目') + SKY[day.weather[bandLeg]][0];

  // 窓の下の帯：直前の走者。5区の前だけ往路の順位
  let report = '初日峠駅伝'; // 1区の前は大会の名前
  let tier = '？';
  let slipped = null;
  let sectionRank = null;
  let record = false;
  let others = [];
  if (n) {
    const i = n - 1;
    const x = r.runs[i];
    tier = `${x.tierLabel}${diff(TIER_SEC[x.tierLabel])}`;
    assert.equal(x.tierSec, TIER_SEC[x.tierLabel]);
    sectionRank = rankOf(times[i], day.rivals.map((t) => t.times[i]));
    const prize = sectionRank === 1;
    record = prize && times[i] < day.records[i];
    const who = state.members.find((m) => m.id === day.lineup[i]);
    const luck = day.slips[who.id];
    const rate = chanceOf(who.abilities.rough) * (day.calls[i] === 'calm' ? 0.5 : 1);
    slipped = canSlip(day.weather[legOf(n)], n) && luck[0] < rate ? 150 + Math.floor(luck[1] * 211) : null;
    others = day.rivals.flatMap((t) => t.accidents.filter((a) => a.section === n));
    const counts = new Map();
    for (const a of others) counts.set(fallName(a.sec), (counts.get(fallName(a.sec)) || 0) + 1);
    const head = (n === 4 ? `往路${outRank === 1 ? '優勝' : `${outRank}位`}` : '') + `${n}区${who.name}`;
    // 天候に強い人が走ったあとは、「雨に強い：1分速く走った」（D-068：60秒。run.like の中身は like-spec が数え直す）
    if (x.like) assert.equal(x.like.sec, 60);
    const liked = x.like ? `${x.like.label}：${span(x.like.sec)}速く走った` : '';
    if (day.calls[i]) {
      // 声をかけた区間（T-641 の5）：1行目は区間の順位（区間賞・区間新はその印、足を止めたら秒）とタイム、2行目は声が効いた秒。callSec の値は race-spec が数え直す
      const label = `「${CALLS.find((c) => c.key === day.calls[i]).label}」`;
      const sec = x.callSec;
      const effect = !sec ? '声がなくても同じだった'
        : sec < 0 ? `${label}で ${span(sec)}${x.like ? '速い' : '速くなった'}`
          : x.like ? `${label}が裏目 ${diff(sec)}` : `${label}が裏目。${span(sec)}おそくなった`;
      report = head + (slipped ? `${fallName(slipped)} ${diff(slipped)}` : record ? '区間新' : prize ? '区間賞' : `区間${sectionRank}位`) + clock(times[i]) + liked + effect;
    } else {
      report = head + clock(times[i]) +
        (slipped && prize ? '' : `区間${sectionRank}位`) + (prize ? '区間賞' : '') + (record ? '区間新' : '') +
        (slipped ? `${fallName(slipped)} ${diff(slipped)}` : '') +
        (liked && !slipped ? liked : others.length ? `他校 ${[...counts].map(([k, v]) => `${k}${v}`).join('・')}` : '');
    }
  }

  // 台（直前の区間の役）と、順位表（1区の前は、1区を走る16校の強さ）
  const machine = `${n || 1}区の走り${tier}`;
  const way = n >= 4 ? road(allTimes(state, times, n), n, rule) : null;
  const asks = !done; // T-649：8区間の全部で札が3枚
  const left = done || !n ? null : leftOf(state, times, n, rule);
  const line = teams ? lineAt(teams, left, { asks: true, rule }) : null; // 1分を切ったら「あと○秒で」
  const massCount = way && n === 4 ? way.mass.filter(Boolean).length : 0;
  const rankText = (v) => `${rankLetter(v)} ${v}`;
  const field = done ? null : fieldOf(D, state, view, n);
  const board = n
    ? boardText(teams, { line, mass: massCount })
    : `1区を走る人の強さ強い順${field.map((t) => `${t.order}${t.name}${rankText(t.value)}`).join('')}`;

  let lower;
  let primary;
  let chosen = null;
  let lost = false;
  let note = '';
  let mass = '';
  let best = null;
  let reasonKey = null;
  let slipShown = false;
  if (done) {
    lower = `8区間を走り終えた総合${rank}位合計 ${clock(sum(times))}`;
    primary = '結果へ';
  } else {
    lost = !!way && way.lost[0].includes(next);
    mass = way && n === 4 && way.mass[0] ? `一斉スタート（先頭の${span(rule.massSec)}あと）` : '';
    const m = state.members.find((x) => x.id === day.lineup[n]);
    const sky = day.weather[legOf(next)];
    const me = field.find((t) => t.mine);
    // T-627：その日にした入れ替えは「入れ替えた：姓→姓」（その日の最初の区間の前だけ）。ボタンは、すすめのある朝だけ（T-642 の4）
    const done1 = day.swaps.find((w) => w.leg === legOf(next));
    note = done1 && (next === 1 || next === 5) ? `入れ替えた：${surname(state.members.find((x) => x.id === done1.out).name)}→${surname(state.members.find((x) => x.id === done1.in).name)}` : '';
    const near = (word, team, gap) => `${word} ${shortName(team.name)} ${rankText(field.find((t) => t.name === team.name).value)}${gap}`;
    const gapOf = (team) => ` ${span(Math.abs(team.total - teams[at].total))}`;
    const strongest = field[0].mine ? field[1] : field[0];
    const neighbors = !n ? near(field[0].mine ? '2番目' : 'いちばん強い', strongest, '')
      : (teams[at + 1] ? near('後ろ', teams[at + 1], gapOf(teams[at + 1])) : 'いま最下位') + (teams[at - 1] ? near('前', teams[at - 1], gapOf(teams[at - 1])) : 'いま首位');

    // 札の3枚：配った順。％は view のまま（理由との食い違いは card-reason-spec）。転倒は企画書6節の式で（落ち着けは半分）
    const snowSlip = canSlip(sky, next);
    const choices = r.choices;
    assert.deepEqual(choices.map((c) => c.call), day.hand, '配られた札と違う');
    for (const c of choices) {
      assert.equal(c.top8 === null, n !== 0, '8位以内の％は1区の前だけ');
      assert.equal(c.pass === null, !teams || at === 0, '首位は「抜く」がない');
      assert.equal(c.passed === null, !teams || at === 15, '最下位は「抜かれる」がない');
      assert.equal(c.slip, snowSlip ? Math.round(chanceOf(m.abilities.rough) * (c.call === 'calm' ? 0.5 : 1) * 100) : null, '転倒の見込み');
    }
    slipShown = snowSlip;
    const bests = choices.filter((c) => c.best);
    assert.equal(bests.length, 1, 'おすすめは1枚だけ');
    const score = (c) => (c.top8 || 0) + (c.pass || 0) - (c.passed || 0);
    assert.ok(score(bests[0]) >= Math.max(...choices.map(score)) - 2, 'おすすめより点の高い札がある');
    best = bests[0].call;
    reasonKey = bests[0].reason.key;
    chosen = pressed === undefined ? best : pressed;
    const cards = choices.map((c) => `${KINDS[c.call][1]}${c.best ? 'おすすめ' : ''}${KINDS[c.call][0]}` +
      (c.top8 === null ? '' : `8位以内で渡す${c.top8}%`) + (c.pass === null ? '' : `前を抜く${c.pass}%`) + (c.passed === null ? '' : `抜かれる${c.passed}%`) + (c.slip === null ? '' : `転倒${c.slip}%`)).join('');
    const sentence = reasonKey === 'sure' ? SURE[best] : (!n && FIRST_REASONS[reasonKey]) || REASONS[reasonKey];
    // ほかの札を選んでいるあいだは、理由の代わりに、その札の効き方
    const under = chosen === best ? `おすすめ${sentence}` : `「${KINDS[chosen][0]}」${D.config.call.kinds.find((k) => k.key === chosen).note}`;
    const left3 = DEALS - day.deals.reduce((a, b) => a + b, 0);
    lower = `${m.name}${m.grade}年${rankText(me.value)}16校で${me.order}番目` +
      `${lost ? '襷がつながらない（繰り上げスタート）' : note || mass || neighbors}${cards}${under}${left3 ? `引き直すあと${left3}回` : ''}`;
    primary = `「${KINDS[chosen][0]}」でスピン`;
  }
  const text = hud + band + pinsText(teams) + report + machine + board + lower + primary;
  return {
    text,
    primary,
    teams,
    asks,
    chosen,
    facts: {
      n, rank, sectionRank, lost, outRank, backRank, record, reasonKey, mass: !!mass, massOthers: massCount > 0 && !mass,
      line: !!line, past: !!line && teams.some((t) => t.total - teams[0].total >= line.sec), shifted: !!line && line.sec !== rule.limitSec,
      slipped: !!slipped, rivalSlips: others.length, slipCards: slipShown, swapped: !done && !!note,
      titled: !done && titlesOf(state.members.find((x) => x.id === day.lineup[n]).prizes).length > 0,
    },
  };
}

// 順位表を押して開いた「これまで」（完了条件9・10）：区間ごとの自分の順位（まだの区間は「—」）、往路と復路、全16校の順位と差。
// 直前の区間で起きた校には、呼び名と秒。主ボタンは「本番にもどる」
function expectedLog(state, view, rule = undefined) {
  const day = state.day;
  const n = day.calls.length;
  const times = view.race.runs.map((x) => x.time);
  const rivalSum = (from, to) => day.rivals.map((t) => sum(t.times.slice(from, to)));
  const hud = hudText(view, '正月');
  const half = (label, from) => {
    const rank = n >= from + 4 ? rankOf(sum(times.slice(from, from + 4)), rivalSum(from, from + 4)) : null;
    const cells = [0, 1, 2, 3].map((k) => `${from + k + 1}区${from + k < n ? `${rankOf(sum(times.slice(0, from + k + 1)), rivalSum(0, from + k + 1))}位` : '—'}`).join('');
    return `${label} ${rank ? `${rank}位` : '—'}${rank === 1 ? `${label}優勝` : ''}${cells}`;
  };
  const teams = teamsAt(state, view.school.name, times, n);
  const who = state.members.find((m) => m.id === day.lineup[n - 1]);
  const luck = day.slips[who.id];
  const mineSec = canSlip(day.weather[legOf(n)], n) && luck[0] < chanceOf(who.abilities.rough) * (day.calls[n - 1] === 'calm' ? 0.5 : 1) ? 150 + Math.floor(luck[1] * 211) : null;
  const fell = new Map(day.rivals.flatMap((t) => t.accidents.filter((a) => a.section === n).map((a) => [t.name, a.sec])));
  if (mineSec) fell.set(view.school.name, mineSec);
  // 完了条件4（T-640）：「これまで」の全16校にも、いま走る区間の襷渡しで数えるときは線が入る（全部終わったら出さない）
  const rows = withLine(teams.map((t) => `${t.rank}${t.name}${fell.has(t.name) ? `${fallName(fell.get(t.name))} ${diff(fell.get(t.name))}` : ''}${span(t.total - teams[0].total)}`), teams, lineAt(teams, n < 8 ? leftOf(state, times, n, rule) : null, { rule }));
  return { text: `${hud}${half('往路', 0)}${half('復路', 4)}${rows}本番にもどる`, fell: fell.size };
}

// 朝の2択（企画書6節・D-062）。聞かれている朝なら中身を確かめて、答える（keep なら「そのまま」を選んでから）。聞かれていなければ null
// 出るのは 1区の前か5区の前で、その日の4区間と補欠の組から1組。15秒以上よくなる朝だけ。速いほうがはじめから選ばれている。声の札は、答えるまで見せない
function answerMorning(D, ui, keep, where) {
  const state = ui.app.state;
  const view = D.engine.view(state);
  const a = view.race.advice;
  const n = state.day.calls.length;
  if (!a) return null;
  const local = {};
  const render = () => ui.findScreen('race').render(local);
  let tree = render();
  if (!find(tree, (x) => (x.className || '').split(' ').includes('morning')).length) return null;
  const leg = n < 4 ? 0 : 1;
  assert.ok(n === 0 || n === 4, `${where}：朝でない（${n}区のあと）に2択`);
  assert.ok(a.section > leg * 4 && a.section <= leg * 4 + 4, `${where}：${a.section}区はその日の区間でない`);
  const lineup = state.day.lineup;
  assert.equal(a.out.id, lineup[a.section - 1], `${where}：外れる人がその区間の走者でない`);
  assert.ok(!lineup.includes(a.in.id), `${where}：入る人が走者の中にいる`);
  assert.ok(view.members.find((m) => m.id === a.in.id).canRun, `${where}：入る人が走れない`);
  assert.ok(a.sec >= 15, `${where}：${a.sec}秒しかよくならない朝に聞いた`);
  const into = view.members.find((m) => m.id === a.in.id);
  const out = view.members.find((m) => m.id === a.out.id);
  const sur = (x) => x.name.split(' ')[0];
  const text = byClass(tree, 'morning')[0].textContent;
  assert.ok(text.startsWith(`${leg + 1}日目の朝`), `${where}：${text}`);
  assert.ok(text.includes(`補欠の${into.grade}年`), `${where}：${text}`);
  assert.ok(text.includes(`${sur(into)}を、${a.section}区に入れる？`), `${where}：${text}`);
  assert.ok(text.includes(`約${span(a.sec)}速い`), `${where}：${text}`);
  assert.ok(text.includes(`いまの${a.section}区・${out.grade}年`), `${where}：${text}`);
  const radios = () => find(tree, (x) => x.tag === 'input');
  assert.deepEqual(radios().map((x) => [x.value, x.checked === true]), [['swap', true], ['keep', false]], `${where}：札`);
  const go = () => byKey(tree, 'go').textContent;
  assert.equal(go(), `${sur(into)}に替える`, where);
  if (keep) {
    radios()[1].on.change();
    tree = render();
    assert.equal(go(), `${sur(out)}のまま`, where);
  }
  assert.equal(JSON.stringify(ui.app.state), JSON.stringify(state), `${where}：見ただけで state が変わった`);
  byKey(tree, 'go').on.click();
  const after = ui.app.state.day;
  assert.equal(after.calls.length, n, `${where}：答えただけで走った`);
  assert.deepEqual(after.lineup, lineup.map((id, i) => (!keep && i === a.section - 1 ? a.in.id : id)), `${where}：並び`);
  assert.equal(find(render(), (x) => (x.className || '').split(' ').includes('morning')).length, 0, `${where}：同じ朝にもう一度聞いた`);
  return keep ? 'kept' : 'swappedInMorning';
}

// 声の札（radio）。聞かない区間・走り終えたあとは、1枚もない
function check(D, state, tree, pressed, where, rule) {
  const view = D.engine.view(state);
  const want = expected(D, state, view, pressed, rule);
  assert.equal(tree.textContent, want.text, where);
  const primary = find(tree, (x) => 'data-primary' in x.attrs);
  assert.equal(primary.length, 1, where);
  assert.equal(primary[0].textContent, want.primary, where);
  assert.ok(tree.textContent.endsWith(want.primary), `${where}：主ボタンがいちばん下`);
  assert.ok(!('data-allow-scroll' in tree.attrs), '本番は1画面に収める');
  assert.equal(find(tree, (x) => 'data-allow-overflow' in x.attrs || 'data-allow-scroll' in x.attrs).length, 0);
  // D-013（日付を出さない）、悔いは結果まで出さない。T-641 の1：「残り」の字はどこにもない
  assert.doesNotMatch(dump(tree), /[0-9]+月[0-9]+日|賭け|逆なら|速くて|これ以上の並び|悔い|残り/, where);
  const radios = find(tree, (x) => x.tag === 'input');
  if (!want.asks) assert.equal(radios.length, 0, where);
  else {
    assert.deepEqual(radios.map((x) => x.attrs['data-key']), state.day.hand.map((k) => `call-${k}`), where);
    assert.deepEqual(radios.map((x) => x.checked === true), state.day.hand.map((k) => k === want.chosen), where);
  }
  return want;
}

test('T-204 の1・2・4・6〜9・T-641・T-647：大会の画面の文字は、中の値から数え直した順位・秒差・区間賞・強さ・おすすめ・線と一斉スタートと合い、選んだ声がその区間に渡る', () => {
  const { D, ui } = loadUi();
  const seen = { screens: 0, races: 0, first: 0, last: 0, lost: 0, lostNo: {}, prize: 0, record: 0, outWin: 0, backWin: 0, easy: 0, underHour: 0, overHour: 0, slipped: 0, rivalSlips: 0, slipCards: 0, swapped: 0, titled: 0, line: 0, lineBottom: 0, lineAmong: 0, shifted: 0, mass: 0, massOthers: 0, morning: 0, kept: 0, swappedInMorning: 0, redeal: 0, spent: 0, other: 0 };
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const pick = rngOf(seed);
    const ai = { recruit: 'total', place: 'random', menu: 'advised', lineup: seed % 4 === 0 ? 'random' : 'fit', call: 'none' };
    const mode = seed % 3 ? 'normal' : 'easy';
    // ふつうの分の数（10分・20分）では、繰り上げはまず起きない。5契約に1つは小さくして、その場面を作る（画面の分の字も config から出る）
    const rule = seed % 5 ? { massSec: 600, limitSec: 1200 } : { massSec: 120, limitSec: 240 };
    Object.assign(D.config.race.handoff, { massStartSec: rule.massSec, limitSec: rule.limitSec });
    ui.app.state = D.engine.create({ seed, mode, school: D.engine.suggestSchool(seed) });
    for (let guard = 0; D.engine.actions(ui.app.state).length; guard += 1) {
      assert.ok(guard < 1000, '契約が終わらない');
      if (ui.app.state.phase !== 'race') {
        ui.app.state = D.engine.apply(ui.app.state, D.sim.choose(ui.app.state, ai)).state;
        continue;
      }
      // 大会は、画面の札と主ボタンだけで進める
      seen.races += 1;
      const local = {};
      ui.app.answered = null; // 画面は、契約を作るときに消す（flow.js）
      const render = () => ui.findScreen('race').render(local);
      for (let n = 0; n < 8; n += 1) {
        const where = `seed ${seed}・${ui.app.state.year}年目・${n + 1}区の前`;
        // 朝の入れ替えは、3回に1回だけしておく（画面の操作は ui-stage2-spec が見る）
        const offer = D.engine.view(ui.app.state).race.swap;
        if (offer && seed % 3 === 0) ui.app.state = D.engine.apply(ui.app.state, { type: 'swap', section: offer.sections[pick(4)], memberId: offer.bench[0] }).state;
        const asked = answerMorning(D, ui, (seed + ui.app.state.year) % 2 === 0, where);
        if (asked) { seen.morning += 1; seen[asked] += 1; }
        let tree = render();
        let want = check(D, ui.app.state, tree, undefined, where, rule);
        // 4回に1回は引き直す。同じ3枚にはならず、区間は進まない
        if (pick(4) === 0 && byKey(tree, 'deal')) {
          const before = ui.app.state.day.hand.slice().sort().join();
          byKey(tree, 'deal').on.click();
          assert.notEqual(ui.app.state.day.hand.slice().sort().join(), before, `${where}：引き直して同じ3枚`);
          assert.equal(ui.app.state.day.calls.length, n, where);
          delete local.call;
          tree = render();
          want = check(D, ui.app.state, tree, undefined, `${where}・引き直し`, rule);
          seen.redeal += 1;
          if (!byKey(tree, 'deal')) seen.spent += 1;
        }
        const { facts } = want;
        seen.screens += 1;
        const ran = ui.app.state.day.calls.length;
        if (ran) seen[ui.view().race.runs[ran - 1].time < 3600 ? 'underHour' : 'overHour'] += 1;
        if (facts.rank === 1) seen.first += 1;
        if (facts.rank === 16) seen.last += 1;
        if (facts.lost) { seen.lost += 1; seen.lostNo[n + 1] = true; }
        if (facts.sectionRank === 1) seen.prize += 1;
        if (facts.outRank === 1) seen.outWin += 1;
        for (const k of ['record', 'slipped', 'rivalSlips', 'slipCards', 'swapped', 'titled', 'mass', 'massOthers', 'shifted']) if (facts[k]) seen[k] += 1;
        if (facts.line) seen[facts.past ? 'lineAmong' : 'lineBottom'] += 1;
        if (facts.line) seen.line += 1;
        if (mode === 'easy') seen.easy += 1;

        // 聞く区間は、札を何度か押し替える（選ぶだけで、走らない）。聞かない区間は、押す札がない
        let pressed;
        if (want.asks) {
          const presses = seed % 2 ? pick(4) : 0; // 0回は、何も触らずに主ボタン（おすすめのまま）
          for (let k = 0; k < presses; k += 1) {
            pressed = ui.app.state.day.hand[pick(3)];
            find(tree, (x) => x.tag === 'input' && x.attrs['data-key'] === `call-${pressed}`)[0].on.change();
            tree = render();
            want = check(D, ui.app.state, tree, pressed, `${where}・${k + 1}回押した`, rule);
            assert.equal(ui.app.state.day.calls.length, n);
          }
        }
        const call = want.chosen;
        if (call !== D.engine.view(ui.app.state).race.choices.find((c) => c.best).call) seen.other += 1;
        byKey(tree, 'go').on.click();
        assert.deepEqual(ui.app.state.day.calls.slice(n), [call], `${where}：渡った声`);
        delete local.call; // 走ると画面が出し直される（flow.js の show が local を作り直す）
      }
      const tree = render();
      const { facts } = check(D, ui.app.state, tree, undefined, `seed ${seed}：8区のあと`, rule);
      if (facts.backRank === 1) seen.backWin += 1;
      if (facts.sectionRank === 1) seen.prize += 1;
      byKey(tree, 'go').on.click();
      assert.equal(ui.app.state.phase, 'result', `seed ${seed}：「結果へ」`);
    }
  }
  assert.ok(seen.races > 2500, `大会が ${seen.races} 件しかない`);
  // 繰り上げは復路の中継所だけ：6・7・8区。往路と5区は、決まりで起きない
  for (const no of [6, 7, 8]) assert.ok(seen.lostNo[no], `${no}区の繰り上げの場面がない`);
  for (const no of [1, 2, 3, 4, 5]) assert.ok(!seen.lostNo[no], `${no}区で繰り上げ`);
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
    const ai = { recruit: 'total', place: 'random', menu: 'advised', lineup: 'fit', call: 'advised' };
    while (D.engine.actions(state).length) {
      if (state.phase === 'race') {
        const n = state.day.calls.length;
        const changed = JSON.parse(JSON.stringify(state));
        const ran = new Set(changed.day.lineup.slice(0, n));
        for (const id of Object.keys(changed.day.forms)) if (!ran.has(id)) changed.day.forms[id] = pick(1000) / 1000;
        for (const r of changed.day.rivals) for (let i = n; i < 8; i += 1) r.times[i] += pick(1200) - 600;
        changed.seed = seed + 123456;
        // ライバルの区間ごとの強さ（晴れの値）は見せてよい値で、seed から決まる（D-047）。そこだけ元の seed に固定して、ほかが seed に左右されないことを見る
        // 次の走者の顔と得意な天候も、seed と id で決まる見せてよい値（api.md 11.5・11.8節）。同じく元の seed に固定する
        const real = D.race.rivalFits;
        const face = D.profiles.face;
        const like = D.member.likeOf;
        D.race.rivalFits = (_, year) => real(state.seed, year);
        D.profiles.face = (_, id) => face(state.seed, id);
        D.member.likeOf = (_, id) => like(state.seed, id);
        try {
          assert.equal(render(changed), render(state), `seed ${seed}・${n + 1}区の前`);
        } finally {
          D.race.rivalFits = real;
          D.profiles.face = face;
          D.member.likeOf = like;
        }
        screens += 1;
        // 書き換えが効くものであること（走ると違いが出る）
        const same = Object.assign({}, changed, { seed: state.seed });
        if (n < 8 && render(D.engine.apply(same, { type: 'run', call: null }).state) !== render(D.engine.apply(state, { type: 'run', call: null }).state)) effective += 1;
      }
      state = D.engine.apply(state, D.sim.choose(state, ai)).state;
    }
  }
  assert.ok(screens > 500 && effective > 400, `${screens} 画面、効いた書き換え ${effective}`);
});

// H-006・D-018 は、本番力の字が次の走者の札にあった T-204 の決まり。T-641 で札の中身が「区間の強さ」と声の見込みになった。
// いまの約束：本番力が区間の適性に入らない区間（2〜7区）の、声を聞かない前では、次の走者の本番力をどう変えても画面は1文字も変わらない
test('H-006・D-018：本番力が適性に入らない区間の、次の走者の本番力で変わるのは、声の札の中（％・おすすめ・理由）と主ボタンだけ（T-649）', () => {
  const { D, ui } = loadUi();
  const render = (state) => {
    ui.app.state = state;
    const tree = ui.findScreen('race').render({});
    delete tree.attrs['data-call']; // 主ボタンの色（選んでいる札のレア度）
    (function drop(node) {
      if ('text' in node) return;
      const cls = (node.className || '').split(' ');
      if (cls.includes('picks') || cls.includes('foot') || 'data-primary' in node.attrs) { node.childNodes = []; return; }
      node.childNodes.forEach(drop);
    })(tree);
    return dump(tree);
  };
  let screens = 0;
  for (let seed = 1; seed <= 80; seed += 1) {
    let state = D.engine.create({ seed, mode: 'normal', school: D.engine.suggestSchool(seed) });
    while (D.engine.actions(state).length) {
      const n = state.phase === 'race' ? state.day.calls.length : null;
      if (n !== null && [1, 2, 5, 6].includes(n)) { // 2・3・6・7区の前
        const id = state.day.lineup[n];
        const at = (nerve) => {
          const s = JSON.parse(JSON.stringify(state));
          s.members.find((m) => m.id === id).abilities.nerve = nerve;
          return s;
        };
        assert.equal(render(at(5)), render(at(100)), `seed ${seed}・${n + 1}区の前`);
        screens += 1;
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

test('T-637 の2・3：窓の4校の名前（目印）は順位の順で、自分の大学の目印は1人。1区の前は16人で、校名は目印にもない', () => {
  const { D, ui } = loadUi();
  const seen = { pack: 0, four: 0, first: 0, second: 0, last: 0 };
  for (let seed = 1; seed <= 250; seed += 1) {
    let state = D.engine.create({ seed, mode: 'normal', school: D.engine.suggestSchool(seed) });
    const ai = { recruit: 'total', place: 'random', menu: 'advised', lineup: seed % 4 === 0 ? 'random' : 'fit', call: 'none' };
    while (D.engine.actions(state).length) {
      if (state.phase === 'race') {
        ui.app.state = state;
        const view = D.engine.view(state);
        const tree = ui.findScreen('race').render({});
        const where = `seed ${seed}・${view.year}年目・${view.race.runs.length}区のあと`;
        const racers = find(tree, (x) => x.attrs && 'data-runner' in x.attrs);
        const mine = racers.filter((x) => 'data-mine' in x.attrs);
        assert.equal(mine.length, 1, where);
        const teams = teamsAt(state, view.school.name, view.race.runs.map((x) => x.time), view.race.runs.length);
        if (!teams) {
          assert.equal(racers.length, 16, where);
          assert.ok(racers.every((x) => x.attrs['data-runner'] === ''), `${where}：1区の前に校名が目印に出ている`);
          // 台の右の「1区を走る人の強さ」（T-641 の4、D-047）のほかには、画面のどの属性にも、ライバルの校名がない
          assert.equal(byClass(tree, 'field').length, 1, where);
          const all = dump(tree, 'field');
          for (const t of state.day.rivals) assert.ok(!all.includes(t.name), `${where}：${t.name} が出ている`);
          seen.pack += 1;
        } else {
          const want = windowOf(teams);
          assert.deepEqual(racers.map((x) => x.attrs['data-runner']), want.map((t) => t.name), where);
          assert.equal(mine[0].attrs['data-runner'], view.school.name, where);
          assert.equal(mine[0].attrs['data-sash'], view.school.color, where);
          seen.four += 1;
          const rank = teams.find((t) => t.mine).rank;
          if (rank === 1) seen.first += 1;
          if (rank === 2) seen.second += 1;
          if (rank === 16) seen.last += 1;
        }
      }
      state = D.engine.apply(state, D.sim.choose(state, ai)).state;
    }
  }
  for (const [k, v] of Object.entries(seen)) assert.ok(v > 0, `${k} の場面がない`);
});

test('T-637 の9・10・21：順位表を押すと「これまで」が出て、区間ごとの順位・往路と復路・全16校は中の値と合う。もどると元のとおりで、何も進まない', () => {
  const { D, ui } = loadUi();
  const seen = { logs: 0, fell: 0, done: 0, withCall: 0, noButton: 0 };
  // 開くときも、もどるときも、連打よけを始める（「本番にもどる」と「スピン」は同じ場所。2度押しで次の区間を走らせない）
  let guards = 0;
  const start = ui.tapGuard.start;
  ui.tapGuard.start = () => { guards += 1; start(); };
  for (let seed = 1; seed <= 250; seed += 1) {
    const pick = rngOf(seed + 4000);
    let state = D.engine.create({ seed, mode: 'normal', school: D.engine.suggestSchool(seed) });
    const ai = { recruit: 'total', place: 'random', menu: 'advised', lineup: 'fit', call: 'none' };
    while (D.engine.actions(state).length) {
      if (state.phase === 'race') {
        ui.app.state = state;
        if (!state.day.calls.length) ui.app.answered = null;
        if (answerMorning(D, ui, seed % 2 === 0, `seed ${seed}・朝`)) state = ui.app.state;
        const view = D.engine.view(state);
        const local = {};
        const render = () => ui.findScreen('race').render(local);
        let tree = render();
        const where = `seed ${seed}・${view.year}年目・${view.race.runs.length}区のあと`;
        if (!view.race.runs.length) {
          // 1区の前は、押せるもの（順位表）がない
          assert.equal(byKey(tree, 'log-open'), undefined, where);
          assert.deepEqual(byClass(tree, 'teams').map((x) => x.className), ['teams field'], where); // 強さの表だけ（押せない）
          assert.equal(find(byClass(tree, 'teams')[0], (x) => x.tag === 'button').length, 0, where);
          seen.noButton += 1;
        } else {
          if (!view.race.done && pick(2)) {
            const key = view.race.choices[pick(3)].call;
            find(tree, (x) => x.tag === 'input' && x.attrs['data-key'] === `call-${key}`)[0].on.change();
            tree = render();
            seen.withCall += 1;
          }
          const before = dump(tree);
          const saved = JSON.stringify(state);
          const chosen = local.call || null;
          const from = guards;
          byKey(tree, 'log-open').on.click();
          assert.equal(guards, from + 1, `${where}：開いたときに連打よけが始まらない`);
          const open = render();
          const want = expectedLog(state, view);
          assert.equal(open.textContent, want.text, where);
          const primary = find(open, (x) => 'data-primary' in x.attrs);
          assert.deepEqual([primary.length, primary[0].textContent], [1, '本番にもどる'], where);
          // ふだんの画面の窓・台・次の走者はない。押せるのは「本番にもどる」だけ
          assert.deepEqual([byClass(open, 'view').length, byClass(open, 'reel').length, byClass(open, 'relay').length, find(open, (x) => x.tag === 'button').length], [0, 0, 0, 1], where);
          byKey(open, 'log-close').on.click({ isTrusted: false });
          assert.equal(guards, from + 2, `${where}：もどったときに連打よけが始まらない`);
          const back = render();
          assert.equal(dump(back), before, `${where}：もどったあとが違う`);
          assert.equal(local.call || null, chosen, `${where}：声の選びが変わった`);
          assert.equal(ui.app.state, state, where);
          assert.equal(JSON.stringify(state), saved, `${where}：開くだけで state が変わった`);
          // ふだんの画面には、区間ごとの順位のマスがない（完了条件9）
          assert.equal(byClass(back, 'cell').length, 0, where);
          seen.logs += 1;
          if (want.fell) seen.fell += 1;
          if (view.race.done) seen.done += 1;
        }
      }
      state = D.engine.apply(state, D.sim.choose(state, ai)).state;
    }
  }
  for (const [k, v] of Object.entries(seen)) assert.ok(v > 0, `${k} の場面がない`);
});
