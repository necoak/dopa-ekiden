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

const UI_FILES = ['dom.js', 'longname.js', 'parts.js', 'parts-people.js', 'face.js', 'parts-play.js', 'parts-choose.js', 'flow.js', 'samples.js', 'race-runner.js', 'race-view.js', 'race-board.js', 'screen-race.js'];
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
  const doc = withSvg(fakeDocument()); // 全部の画面のファイルで、同じ document
  for (const name of UI_FILES) {
    const code = fs.readFileSync(path.join(ROOT, 'src', 'ui', name), 'utf8');
    vm.compileFunction(code, ['globalThis', 'document'], { filename: `src/ui/${name}` })(box, doc);
  }
  D.ui.params = { screen: null, preset: null, seed: null, name: null, selftest: false, guarded: false };
  D.ui.redraw = () => {};
  D.ui.show = () => {};
  return { D, ui: D.ui, doc };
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

// 次の区間（1〜8区。走り終えたあとは null）の前の画面に出る「直前の走者」などの数え直し
function factsOf(D, state, view, rule) {
  const r = view.race;
  const day = state.day;
  const n = day.calls.length;
  const times = r.runs.map((x) => x.time);
  assert.equal(times.length, n);
  const done = n === 8;
  const rivalSum = (from, to) => day.rivals.map((t) => sum(t.times.slice(from, to)));
  const history = times.map((_, i) => rankOf(sum(times.slice(0, i + 1)), rivalSum(0, i + 1)));
  const legRankOf = (from) => (n >= from + 4 ? rankOf(sum(times.slice(from, from + 4)), rivalSum(from, from + 4)) : null);
  const teams = teamsAt(state, view.school.name, times, n);
  const at = teams ? teams.findIndex((t) => t.mine) : -1;
  const rank = n ? at + 1 : null;
  if (n) assert.equal(rank, history[n - 1]);
  const next = done ? null : n + 1;
  const way = n >= 4 ? road(allTimes(state, times, n), n, rule) : null;
  const left = done || !n ? null : leftOf(state, times, n, rule);
  const lost = !done && !!way && way.lost[0].includes(next);
  // 直前の走者
  let last = null;
  if (n) {
    const i = n - 1;
    const x = r.runs[i];
    assert.equal(x.tierSec, TIER_SEC[x.tierLabel]);
    const sectionRank = rankOf(times[i], day.rivals.map((t) => t.times[i]));
    const prize = sectionRank === 1;
    const who = state.members.find((m) => m.id === day.lineup[i]);
    const luck = day.slips[who.id];
    const rate = chanceOf(who.abilities.rough) * (day.calls[i] === 'calm' ? 0.5 : 1);
    const slipped = canSlip(day.weather[legOf(n)], n) && luck[0] < rate ? 150 + Math.floor(luck[1] * 211) : null;
    // 天候に強い人が走ったあとは「雨に強い」（D-068：60秒。run.like の中身は like-spec が数え直す）
    if (x.like) assert.equal(x.like.sec, 60);
    last = { x, who, sectionRank, prize, record: prize && times[i] < day.records[i], slipped, others: day.rivals.flatMap((t) => t.accidents.filter((a) => a.section === n)) };
  }
  return { r, day, n, times, done, history, outRank: legRankOf(0), backRank: legRankOf(4), teams, at, rank, next, way, left, lost, last, rivalSum };
}
const rankText = (v) => `${rankLetter(v)} ${v}`;
const callLabel = (key) => CALLS.find((c) => c.key === key).label;

// 直前の走者の、くわしい2行（走り終えたあとの画面と、順位表の板）
function fullReport(view, f) {
  const { n, times, last } = f;
  if (!n) return view.raceName;
  const i = n - 1;
  const { x, who, sectionRank, prize, record, slipped, others } = last;
  const counts = new Map();
  for (const a of others) counts.set(fallName(a.sec), (counts.get(fallName(a.sec)) || 0) + 1);
  const head = (n === 4 ? `往路${f.outRank === 1 ? '優勝' : `${f.outRank}位`}` : '') + `${n}区${who.name}`;
  const liked = x.like ? `${x.like.label}：${span(x.like.sec)}速く走った` : '';
  if (f.day.calls[i]) {
    // 声をかけた区間（T-641 の5）：1行目は区間の順位（区間賞・区間新はその印、足を止めたら秒）とタイム、2行目は声が効いた秒
    const label = `「${callLabel(f.day.calls[i])}」`;
    const sec = x.callSec;
    const effect = !sec ? '声がなくても同じだった'
      : sec < 0 ? `${label}で ${span(sec)}${x.like ? '速い' : '速くなった'}`
        : x.like ? `${label}が裏目 ${diff(sec)}` : `${label}が裏目。${span(sec)}おそくなった`;
    return head + (slipped ? `${fallName(slipped)} ${diff(slipped)}` : record ? '区間新' : prize ? '区間賞' : `区間${sectionRank}位`) + clock(times[i]) + liked + effect;
  }
  return head + clock(times[i]) +
    (slipped && prize ? '' : `区間${sectionRank}位`) + (prize ? '区間賞' : '') + (record ? '区間新' : '') +
    (slipped ? `${fallName(slipped)} ${diff(slipped)}` : '') +
    (liked && !slipped ? liked : others.length ? `他校 ${[...counts].map(([k, v]) => `${k}${v}`).join('・')}` : '');
}
// 選ぶ時の、直前の結果の1行（D-076：選ぶ時と、結果を見る時を分ける）
function briefReport(view, f) {
  const { n, history, last, next } = f;
  if (!n) return view.raceName;
  const { x, who, sectionRank, prize, record, slipped } = last;
  const i = n - 1;
  const up = history.length > 1 ? history[history.length - 2] - history[history.length - 1] : 0;
  const morning = legOf(n) !== legOf(next);
  const call = f.day.calls[i];
  return `${n}区${surname(who.name)}` + (slipped ? `${fallName(slipped)} ${diff(slipped)}` : `${x.tierLabel} ${diff(TIER_SEC[x.tierLabel])}`) +
    (record ? '区間新' : prize ? '区間賞' : `区間${sectionRank}位`) + (up ? `${up > 0 ? '▲' : '▼'}${Math.abs(up)}` : '') +
    (morning ? (f.outRank === 1 ? '往路優勝' : `往路${f.outRank}位`) : '') +
    (call && x.callSec ? `「${callLabel(call)}」${diff(x.callSec)}` : '') +
    (x.like ? `${x.like.label} −${span(x.like.sec)}` : '');
}

// 札に出す数の種類。label は札の小さい字、say は緑の帯の言い方
const ODDS = {
  top8: { label: '8位以内', say: (c) => `8位以内で渡す ${c.top8}%` },
  pass: { label: '前を抜く', say: (c) => `前を抜く ${c.pass}%` },
  passed: { label: '抜かれる', say: (c, rank) => `${rank}位を守る ${100 - c.passed}%` },
  slip: { label: '転倒', say: (c) => `転倒 ${c.slip}%` },
};

// 画面に出るはずの文字の全部と、主ボタンの文言。並びは、上の帯・窓（区間の帯・走っている4校・直前の走者）・
// 選ぶ時：次に走る人・問い・札3枚・一言と順位表の板へ・緑の帯・主ボタン／走り終えたあと：台・順位表・総合・主ボタン
function expected(D, state, view, pressed, rule, figure) {
  const f = factsOf(D, state, view, rule);
  const { r, day, n, times, done, teams, at, rank, next, lost, last } = f;
  const hud = hudText(view, '正月');
  const bandLeg = legOf(next || 8);
  const band = (next ? `${next}区${TRAITS[next - 1]}` : '初日峠駅伝') + (bandLeg === 'out' ? '1日目' : '2日目') + SKY[day.weather[bandLeg]][0];
  const pins = pinsText(teams);

  const rankFacts = {
    n, rank, sectionRank: last && last.sectionRank, lost, outRank: f.outRank, backRank: f.backRank, record: !!last && last.record,
    slipped: !!last && !!last.slipped, rivalSlips: last ? last.others.length : 0,
    titled: !done && titlesOf(state.members.find((x) => x.id === day.lineup[n]).prizes).length > 0,
  };

  if (done) {
    const tier = `${last.x.tierLabel}${diff(TIER_SEC[last.x.tierLabel])}`;
    const body = fullReport(view, f) + `${n}区の走り${tier}` + boardText(teams, { line: null }) + `総合${rank}位8区間を走り終えた合計 ${clock(sum(times))}順位表を見る`;
    return { text: `${hud}${band}${pins}${body}結果へ`, primary: '結果へ', teams, asks: false, chosen: null, facts: { ...rankFacts, mass: false, massOthers: false, slipCards: false, swapped: false, reasonKey: null } };
  }

  const way = f.way;
  const mass = way && n === 4 && way.mass[0] ? `一斉スタート（先頭の${span(rule.massSec)}あと）` : '';
  const m = state.members.find((x) => x.id === day.lineup[n]);
  const sky = day.weather[legOf(next)];
  const field = fieldOf(D, state, view, n);
  const me = field.find((t) => t.mine);
  // T-627：その日にした入れ替えは「入れ替えた：姓→姓」（その日の最初の区間の前だけ）
  const swap = day.swaps.find((w) => w.leg === legOf(next));
  const note = swap && (next === 1 || next === 5) ? `入れ替えた：${surname(state.members.find((x) => x.id === swap.out).name)}→${surname(state.members.find((x) => x.id === swap.in).name)}` : '';
  const near = !lost && f.left !== null && f.left > 0 && f.left < 60 ? `あと${span(f.left)}おくれると、襷がつながらない` : '';
  const head = lost ? '襷がつながらない（繰り上げスタート）' : near || note || mass || `${next}区を走る`;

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
  const bests = choices.filter((c) => c.best);
  assert.equal(bests.length, 1, 'おすすめは1枚だけ');
  const score = (c) => (c.top8 || 0) + (c.pass || 0) - (c.passed || 0);
  assert.ok(score(bests[0]) >= Math.max(...choices.map(score)) - 2, 'おすすめより点の高い札がある');
  const best = bests[0].call;
  const reasonKey = bests[0].reason.key;
  const chosen = pressed === undefined ? best : pressed;

  // 札の数は1枚に1つ、3枚とも同じ種類（D-076 の4）。ある見込みの中から。1区の前は8位以内。おすすめの理由が抜く・守る・転倒なら、その数
  const have = Object.keys(ODDS).filter((k) => choices[0][k] !== null);
  const key = Object.keys(ODDS).find((k) => ODDS[k].label === figure);
  assert.ok(have.includes(key), `札の数の見出し「${figure}」が、この場面にない（${have}）`);
  if (have.includes('top8')) assert.equal(key, 'top8', '1区の前の札の数は8位以内');
  else {
    const why = { slip: 'slip', chase: 'pass', guard: 'passed' }[reasonKey];
    if (why && have.includes(why)) assert.equal(key, why, `理由が ${reasonKey} なのに、札の数は ${figure}`);
  }
  const cards = choices.map((c) => `${KINDS[c.call][1]}${c.best ? 'おすすめ' : ''}${KINDS[c.call][0]}${figure}${c[key]}%`).join('');
  const sentence = reasonKey === 'sure' ? SURE[best] : (!n && FIRST_REASONS[reasonKey]) || REASONS[reasonKey];
  // ほかの札を選んでいるあいだは、理由の代わりに、その札の効き方
  const under = (chosen === best ? sentence : D.config.call.kinds.find((k) => k.key === chosen).note) + (teams ? '順位表を見る' : '16校の強さ');
  const left3 = DEALS - day.deals.reduce((a, b) => a + b, 0);
  const picked = choices.find((c) => c.call === chosen);
  const change = `「${KINDS[chosen][0]}」なら${ODDS[key].say(picked, rank)}` + have.filter((k) => k !== key).map((k) => `${ODDS[k].label} ${picked[k]}%`).join('');
  const primary = `「${KINDS[chosen][0]}」で走る`;
  const lower = `${head}${m.name}力 ${rankText(me.value)}16校で ${me.order}番目どう声をかける？${left3 ? `引き直す（あと${left3}回）` : ''}${cards}${under}${change}`;
  return {
    text: hud + band + pins + briefReport(view, f) + lower + primary,
    primary,
    teams,
    asks: true,
    chosen,
    facts: { ...rankFacts, reasonKey, mass: !!mass, massOthers: !!way && n === 4 && way.mass.filter(Boolean).length > 0 && !mass, slipCards: snowSlip, swapped: !!note },
  };
}

// 順位表の板（押すと出る。D-076）：直前の走り（くわしい2行）、区間ごとの順位・往路と復路・全16校、次の区間を走る人の16校の強さ
function expectedSheet(D, state, view, rule) {
  const f = factsOf(D, state, view, rule);
  const { n, teams, times, lost, day } = f;
  const parts = [];
  let line = null;
  if (teams) {
    parts.push(fullReport(view, f));
    const half = (label, from) => {
      const rank = n >= from + 4 ? rankOf(sum(times.slice(from, from + 4)), f.rivalSum(from, from + 4)) : null;
      const cells = [0, 1, 2, 3].map((k) => `${from + k + 1}区${from + k < n ? `${f.history[from + k]}位` : '—'}`).join('');
      return `${label} ${rank ? `${rank}位` : '—'}${rank === 1 ? `${label}優勝` : ''}${cells}`;
    };
    const massCount = f.way && n === 4 ? f.way.mass.filter(Boolean).length : 0;
    const who = state.members.find((m) => m.id === day.lineup[n - 1]);
    const fell = new Map(day.rivals.flatMap((t) => t.accidents.filter((a) => a.section === n).map((a) => [t.name, a.sec])));
    if (f.last.slipped) fell.set(view.school.name, f.last.slipped);
    assert.ok(who);
    // 線（T-640 の4）：いま走る区間の襷渡しで数えるとき。1分を切ったら「あと○秒で」
    line = n < 8 ? lineAt(teams, f.left, { asks: !lost, rule }) : null;
    const rows = withLine(teams.map((t) => `${t.rank}${t.name}${fell.has(t.name) ? `${fallName(fell.get(t.name))} ${diff(fell.get(t.name))}` : ''}${span(t.total - teams[0].total)}`), teams, line);
    parts.push(`${massCount ? `2日目の朝に、${massCount}校が一斉スタート` : ''}${half('往路', 0)}${half('復路', 4)}${rows}`);
  }
  if (!f.done) {
    const field = fieldOf(D, state, view, n);
    parts.push(`${n + 1}区を走る人の強さ強い順${field.map((t) => `${t.order}${t.name}${rankText(t.value)}`).join('')}`);
  }
  return {
    title: teams ? '順位表と、これまでの走り' : '16校の強さ',
    text: parts.join(''),
    fell: teams ? day.rivals.some((t) => t.accidents.some((a) => a.section === n)) || !!(f.last && f.last.slipped) : false,
    facts: { line: !!line, past: !!line && teams.some((t) => t.total - teams[0].total >= line.sec), shifted: !!line && line.sec !== (rule || { limitSec: 1200 }).limitSec },
  };
}
// 板を出して、中身の文字を見る（state は動かさない）。→ 数え直した側
function checkSheet(D, ui, state, rule, where) {
  const sheet = ui.findScreen('race').sheet({ log: true });
  const want = expectedSheet(D, state, D.engine.view(state), rule);
  assert.equal(sheet.title, want.title, where);
  assert.equal(sheet.body.filter(Boolean).map((x) => x.textContent).join(''), want.text, `${where}：順位表の板`);
  assert.equal(sheet.foot, undefined, `${where}：板の下は「とじる」だけ`);
  return want;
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
  assert.ok(text.includes(`${leg + 1}日目の朝`), `${where}：${text}`);
  assert.ok(text.includes(`${sur(into)}を、${a.section}区に入れる？`), `${where}：${text}`);
  assert.ok(text.includes(`補欠・${into.grade}年`) && text.includes(`いまの${a.section}区・${out.grade}年`), `${where}：${text}`);
  const band = () => byClass(tree, 'change')[0].textContent;
  const radios = () => find(tree, (x) => x.tag === 'input');
  assert.deepEqual(radios().map((x) => [x.value, x.checked === true]), [['swap', true], ['keep', false]], `${where}：札`);
  const go = () => byKey(tree, 'go').textContent;
  assert.equal(band(), `${sur(into)}に替えると、${a.section}区は約${span(a.sec)}速い`, `${where}：緑の帯`);
  assert.equal(go(), `${sur(into)}に替える`, where);
  if (keep) {
    radios()[1].on.change();
    tree = render();
    assert.equal(go(), `${sur(out)}のまま`, where);
    assert.equal(band(), `${sur(out)}のままなら、${a.section}区はいまのまま`, `${where}：緑の帯`);
  }
  assert.equal(JSON.stringify(ui.app.state), JSON.stringify(state), `${where}：見ただけで state が変わった`);
  byKey(tree, 'go').on.click();
  const after = ui.app.state.day;
  assert.equal(after.calls.length, n, `${where}：答えただけで走った`);
  assert.deepEqual(after.lineup, lineup.map((id, i) => (!keep && i === a.section - 1 ? a.in.id : id)), `${where}：並び`);
  assert.equal(find(render(), (x) => (x.className || '').split(' ').includes('morning')).length, 0, `${where}：同じ朝にもう一度聞いた`);
  return keep ? 'kept' : 'swappedInMorning';
}

// 声の札（radio）。走り終えたあとは、1枚もない
function check(D, state, tree, pressed, where, rule) {
  const view = D.engine.view(state);
  const figures = byClass(tree, 'opt-label').map((x) => x.textContent);
  if (figures.length) assert.equal(new Set(figures).size, 1, `${where}：札の数の種類がそろっていない ${figures}`);
  const want = expected(D, state, view, pressed, rule, figures[0]);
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
        // 板は重いので、3場面に1回（板の開け閉めは下のテストが別に回す）
        if ((seed + n) % 3 === 0) {
          const inSheet = checkSheet(D, ui, ui.app.state, rule, where).facts;
          if (inSheet.line) { seen[inSheet.past ? 'lineAmong' : 'lineBottom'] += 1; seen.line += 1; }
          if (inSheet.shifted) seen.shifted += 1;
        }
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
        for (const k of ['record', 'slipped', 'rivalSlips', 'slipCards', 'swapped', 'titled', 'mass', 'massOthers']) if (facts[k]) seen[k] += 1;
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
      checkSheet(D, ui, ui.app.state, rule, `seed ${seed}：8区のあと`);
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
    const sheet = ui.findScreen('race').sheet({ log: true });
    return dump(ui.findScreen('race').render({})) + sheet.title + sheet.body.filter(Boolean).map((x) => dump(x)).join('');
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
      if (cls.includes('choose') || cls.includes('links') || cls.includes('foot') || 'data-primary' in node.attrs) { node.childNodes = []; return; }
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
          // 16校の強さは「16校の強さ」の板の中（D-047・D-076）。画面のどの文字・属性にも、ライバルの校名がない
          assert.equal(byClass(tree, 'field').length, 0, where);
          assert.equal(byClass(ui.findScreen('race').sheet({ log: true }).body.filter(Boolean)[0], 'row').length, 16, where);
          const all = dump(tree);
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

test('T-637 の9・10・21（D-076）：順位表を押すと板が出て、区間ごとの順位・往路と復路・全16校・16校の強さは中の値と合う。とじると元のとおりで、何も進まない', () => {
  const { D, ui, doc } = loadUi();
  const seen = { logs: 0, fell: 0, done: 0, withCall: 0, before: 0 };
  // とじるときに連打よけを始める（「とじる」と「走る」は同じ場所。2度押しで次の区間を走らせない）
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
        const sheetOf = () => ui.findScreen('race').sheet(local);
        let tree = render();
        const where = `seed ${seed}・${view.year}年目・${view.race.runs.length}区のあと`;
        assert.equal(sheetOf(), null, `${where}：押す前に板が出ている`);
        if (!view.race.done && pick(2)) {
          const key = view.race.choices[pick(3)].call;
          find(tree, (x) => x.tag === 'input' && x.attrs['data-key'] === `call-${key}`)[0].on.change();
          tree = render();
          seen.withCall += 1;
        }
        const before = dump(tree);
        const saved = JSON.stringify(state);
        const chosen = local.call || null;
        byKey(tree, 'log-open').on.click();
        assert.equal(local.log, true, `${where}：板が開かない`);
        const sheet = sheetOf();
        const want = expectedSheet(D, state, view);
        assert.equal(sheet.title, want.title, where);
        assert.equal(sheet.body.filter(Boolean).map((x) => x.textContent).join(''), want.text, where);
        // 板の中に、押せるものはない（下は「とじる」だけ。parts-choose.js）
        for (const node of sheet.body.filter(Boolean)) assert.equal(find(node, (x) => x.tag === 'button' || x.tag === 'input').length, 0, where);
        const from = guards;
        // 板の「とじる」を押す（閉じた直後は、後ろの「走る」が効かないこと。部品の側は ui-sheet-spec が秒まで見る）
        const holder = doc.createElement('div');
        holder.appendChild(doc.createElement('div'));
        ui.sheet.attach(holder, sheet);
        const close = holder.firstChild.querySelector('[data-key="sheet-close"]');
        close.on.click({ isTrusted: false, target: close });
        assert.ok(guards > from, `${where}：とじたときに連打よけが始まらない`);
        assert.equal(sheetOf(), null, `${where}：とじても板が残る`);
        const back = render();
        assert.equal(dump(back), before, `${where}：もどったあとが違う`);
        assert.equal(local.call || null, chosen, `${where}：声の選びが変わった`);
        assert.equal(ui.app.state, state, where);
        assert.equal(JSON.stringify(state), saved, `${where}：開くだけで state が変わった`);
        // ふだんの画面には、区間ごとの順位のマスがない（完了条件9）
        assert.equal(byClass(back, 'cell').length, 0, where);
        seen.logs += 1;
        if (!view.race.runs.length) seen.before += 1;
        if (want.fell) seen.fell += 1;
        if (view.race.done) seen.done += 1;
      }
      state = D.engine.apply(state, D.sim.choose(state, ai)).state;
    }
  }
  for (const [k, v] of Object.entries(seen)) assert.ok(v > 0, `${k} の場面がない`);
});
