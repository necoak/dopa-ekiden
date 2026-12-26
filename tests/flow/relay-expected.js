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
// 襷がつながらない線（T-640、D-048。企画書6節「繰り上げスタート」：先頭から8分（480秒）以上。4区から5区は数えない）
const LINE_SEC = 480;
const LINE_TEXT = 'ここから襷がつながらない';
// n 区の走者が襷を渡すところで、繰り上げを数えるか。4区（翌日の出発）と8区（次がない）は数えない
const countsLine = (n) => n !== null && n !== 4 && n !== 8;
// 順位の順の行（rows）に、線を入れる。先頭から8分以上の校のすぐ上。だれも超えていなければ、いちばん下
function withLine(rows, teams, line) {
  if (!line) return rows.join('');
  const over = teams.filter((t) => t.total - teams[0].total >= LINE_SEC).length;
  const at = rows.length - over;
  return [...rows.slice(0, at), LINE_TEXT, ...rows.slice(at)].join('');
}
// 次の走者の見出しの「線まであと ○分○秒」。gapSec は自分の先頭との差（走る前は null）。
// 出さないのは：数えない区間、1区の前、もう襷がつながらない（lost）とき。日をまたいで超えているときは「線の後ろ」
function marginText(next, gapSec, lost) {
  if (!countsLine(next) || gapSec === null || lost) return '';
  const left = LINE_SEC - gapSec;
  return `${left > 0 ? '線まであと ' : '線の後ろ '}${span(left)}`;
}
// 順位表の文字（16校ぶんが、高さに関係なく画面の中にある。どれを見せるかは CSS。e2e と自己テストが見る）。
// secs：差の代わりに秒を出す校（slip の段）。move：自分の行に差の代わりに出す「▲2」。line：襷がつながらない線を出すか
function boardText(teams, { secs = new Map(), move = '', line } = {}) {
  assert.equal(typeof line, 'boolean'); // 線の有無は、呼ぶ側が必ず決める
  return '8位までシード権これまで' + withLine(teams.map((t) => {
    const right = secs.has(t.name) ? diff(secs.get(t.name)) : t.mine && move ? move : span(t.total - teams[0].total);
    return `${t.rank}${t.name}${right}`;
  }), teams, line);
}

module.exports = { span, diff, sum, teamsAt, mineIndex, windowOf, shortName, gapLabel, pinsText, boardText, countsLine, withLine, marginText, LINE_SEC, LINE_TEXT };
