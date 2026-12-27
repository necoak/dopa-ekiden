'use strict';
// 本番の中継の画面（T-637）に出るはずの文字を、大会の中の値から組み立てる道具（持ち主：qa。ui-race-spec と motion-spec が使う）。
// 正は docs/backlog.md の T-637 の完了条件2・3・6・7・8・14 と、企画書10節。画面のファイルは読まない。

const assert = require('node:assert/strict');

const span = (sec) => {
  const s = Math.abs(sec);
  const m = Math.floor(s / 60);
  if (!m) return `${s}秒`;
  return s % 60 ? `${m}分${s % 60}秒` : `${m}分`;
};
const diff = (sec) => `${sec < 0 ? '−' : sec > 0 ? '+' : '±'}${span(sec)}`;
const sum = (a) => a.reduce((x, y) => x + y, 0);

// n 区まで走ったあとの16校（合計の順。同じ秒は自分の大学が上、ライバルどうしは一覧の順）。n が0なら null
function teamsAt(state, schoolName, times, n) {
  if (!n) return null;
  const list = [{ name: schoolName, total: sum(times.slice(0, n)), mine: true }, ...state.day.rivals.map((t) => ({ name: t.name, total: sum(t.times.slice(0, n)), mine: false }))];
  return list.sort((a, b) => a.total - b.total).map((t, i) => Object.assign(t, { rank: i + 1 }));
}
const mineIndex = (teams) => teams.findIndex((t) => t.mine);

// 完了条件2：窓は4校。1位・自分・すぐ前・すぐ後ろ。重なれば、順位が自分に近い校。並びは順位の低い順（右ほど前）
function windowOf(teams) {
  const me = mineIndex(teams);
  const must = new Set([0, me, me - 1, me + 1].filter((i) => i >= 0 && i < teams.length));
  const rest = teams.map((_, i) => i).filter((i) => !must.has(i)).sort((a, b) => Math.abs(a - me) - Math.abs(b - me) || a - b);
  return [...must, ...rest.slice(0, 4 - must.size)].sort((a, b) => b - a).map((i) => teams[i]);
}
const shortName = (name) => (name.length > 2 && name.endsWith('大学') ? name.slice(0, -2) : name);
// 完了条件3：前・後ろ・先頭（前の校が先頭なら「前」だけ）。足した校と自分には、差を書かない
function gapLabel(teams, team) {
  const me = mineIndex(teams);
  const at = team.rank - 1 - me;
  if (at === 0) return '';
  if (at === -1) return `前 ${span(teams[me].total - team.total)}`;
  if (at === 1) return `後ろ ${span(team.total - teams[me].total)}`;
  return team.rank === 1 ? `先頭 ${span(teams[me].total - team.total)}` : '';
}
// 窓の札の文字。bare：gap の段（番号も差もない）。unnamed：1区の順位が出る前（自分の校名だけ）。down：足を止めている校 → 呼び名
function pinsText(teams, { bare = false, unnamed = false, down = new Map() } = {}) {
  if (!teams) return ''; // 16校の横並び。順位も差も校名も出さない（完了条件8）
  return windowOf(teams).map((t) => {
    const name = unnamed && !t.mine ? '' : shortName(t.name);
    if (bare) return name + (down.get(t.name) || '');
    return `${t.rank}位${name}${down.get(t.name) || gapLabel(teams, t)}`;
  }).join('');
}
// 襷がつながらない決まり（D-052。企画書6節のユーザーの指定）。分の数は、画面の試験が小さくして場面を作ることがあるので、引数で受ける。
// 往路では起きない。5区は、往路で先頭から massSec 以上おくれた校が、先頭の massSec あとに出る。
// 5→6・6→7・7→8区の中継所で、先頭が通ってから limitSec たっても来ない校の次の走者が、先に出る。順位とタイムは本当の差のまま
const RULE = { massSec: 600, limitSec: 1200 };
// all は [自分, ...ライバル] の区間の秒、n は走り終えた区間の数（4未満は null）
function road(all, n, { massSec, limitSec } = RULE) {
  if (n < 4) return null;
  const out = all.map((t) => sum(t.slice(0, 4)));
  const winner = Math.min(...out);
  const mass = out.map((o) => o - winner >= massSec);
  let clock = out.map((o, k) => (mass[k] ? winner + massSec : o));
  let gap = clock[0] - Math.min(...clock);
  const lost = all.map(() => []);
  for (let section = 5; section <= n; section += 1) {
    const come = clock.map((c, k) => c + all[k][section - 1]);
    const top = Math.min(...come);
    gap = come[0] - top;
    if (section < 8) come.forEach((c, k) => { if (c - top >= limitSec) lost[k].push(section + 1); });
    clock = come.map((c) => Math.min(c, top + limitSec));
  }
  return { mass, lost, gap };
}
const allTimes = (state, times, n) => [times.slice(0, n), ...state.day.rivals.map((t) => t.times.slice(0, n))];
// 順位表の線を出すのは、5・6・7区を走る前（その区間の終わりの中継所で、途切れることがある）
const countsLine = (next) => next === 5 || next === 6 || next === 7;
// 線まであと何秒か（道の上の差で）。線を数えないときは null
const leftOf = (state, times, n, rule = RULE) => (countsLine(n + 1) ? rule.limitSec - road(allTimes(state, times, n), n, rule).gap : null);
// 線の場所（合計の差の中）と字。hurry：声を聞く区間の前で、1分を切っている（「あと」を線に書く）
function lineAt(teams, left, { asks = false, rule = RULE } = {}) {
  if (left === null) return null;
  const me = teams.find((t) => t.mine);
  const sec = me.total - teams[0].total + left;
  const head = asks && left > 0 && left < 60 ? `あと${span(left)}で` : sec === rule.limitSec ? `先頭から${span(rule.limitSec)}で` : 'ここから';
  return { sec, text: `${head}襷がつながらない` };
}
// 順位の順の行（rows）に、線を入れる。線の場所より後ろの校のすぐ上。だれも超えていなければ、いちばん下
function withLine(rows, teams, line) {
  if (!line) return rows.join('');
  const over = teams.filter((t) => t.total - teams[0].total >= line.sec).length;
  const at = rows.length - over;
  return [...rows.slice(0, at), line.text, ...rows.slice(at)].join('');
}
// 次の走者の見出しの「線まであと ○分○秒」。声を聞く区間の前は、場所がないので出ない
function marginText(next, left, lost) {
  if (!countsLine(next) || next === 5 || left === null || left <= 0 || lost) return '';
  return `線まであと ${span(left)}`;
}
// 本番の順位表の文字（結果を見る時に出る。押せない。16校ぶんが、高さに関係なく画面の中にある。どれを見せるかは CSS。e2e と自己テストが見る）。
// secs：差の代わりに秒を出す校（slip の段）。move：自分の行に差の代わりに出す「▲2」。line：襷がつながらない線を出すか
function boardText(teams, { secs = new Map(), move = '', line, mass = 0 } = {}) {
  assert.notEqual(line, undefined); // 線の有無は、呼ぶ側が必ず決める（lineAt の戻り値か null）
  return `${mass ? `${mass}校が一斉スタート` : '8位までシード権'}` + withLine(teams.map((t) => {
    const right = secs.has(t.name) ? diff(secs.get(t.name)) : t.mine && move ? move : span(t.total - teams[0].total);
    return `${t.rank}${t.name}${right}`;
  }), teams, line);
}

module.exports = { span, diff, sum, teamsAt, mineIndex, windowOf, shortName, gapLabel, pinsText, boardText, RULE, road, allTimes, countsLine, leftOf, lineAt, withLine, marginText };
