'use strict';
// 勧誘の表（view.recruit.grid と recruitBoard）と練習（view.train.board）の見込みが、実際の平均と合うかを数える道具。
//   node tests/helpers/advice-odds.js train 5000      同じ場面から練習を5千回ずつ回した平均と、見込みの秒（約1分）。おすすめのメニューと、メニューなしの2通り
//   node tests/helpers/advice-odds.js board 5000      同じ場面から正月・来年の正月まで5千回回した平均と、trainBoard の then・next（約1分）
//   node tests/helpers/advice-odds.js recruit 5000    5千契約の、来年の適性・最後の総合・賭けの当たりとはずれ（約2分）。3つ目は最初のシード
// ふだんのテスト（tests/engine/advice.test.js）は、数を減らして回す。

const { loadEngineFast } = require('./engine.js');

const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
const ADVISED = { recruit: 'advised', place: 'advised', menu: 'advised', lineup: 'advised', call: 'none', swap: 'advised' };

// 契約 seed を、勧誘は ai のとおりに進めて、year 年目の、練習を done 回終えた所で止める（途中で終われば null）
function stateAt(D, seed, year, done, ai = ADVISED) {
  let s = D.season.create({ seed });
  for (;;) {
    if (s.phase === 'train' && s.year === year && s.train.done === done) return s;
    const action = D.sim.choose(s, ai);
    if (!action) return null;
    s = D.season.apply(s, action).state;
  }
}

// まだ開いていない素質を、見立ての確率で引き直す → members を返す関数
function redrawer(D, state) {
  const hidden = state.members.map((m) => (D.member.isPaceHidden(m, state.train.done) ? D.member.viewRead(m.read).odds : null));
  const rng = D.rng.stream(state.seed, 'test-odds');
  return () => state.members.map((m, i) => (hidden[i] ? { ...m, pace: rng.weighted(hidden[i], (o) => o.percent).key } : m));
}

// 同じ部員のまま、練習を times 回ずつ回す（シードだけを替える。まだ開いていない素質は、見立ての確率で引き直す）。menus：個人メニュー
// → 受ける行き先ごとに { key, sec, sections（見込み）, actual, actualSections（丸める前の秒の平均） }
function trainOdds(D, state, times, menus = D.season.view(state).train.board.menus) {
  const { sections } = D.season.view(state).train;
  const table = D.config.race.sections;
  const redraw = redrawer(D, state);
  const fits = (members) => sections.map((row, i) => D.member.fit(members.find((m) => m.id === row.runner.memberId), table[i]));
  const before = fits(state.members);
  return D.season.trainBoard(state, { menus }).places.map((place) => {
    const sums = sections.map(() => 0);
    for (let n = 0; n < times; n += 1) {
      const spun = D.train.spin({ seed: 900000 + n, year: state.year, index: state.train.done + 1, mode: D.util.find(D.config.modes, state.mode), place: place.key, members: redraw(), menus });
      fits(spun.members).forEach((fit, i) => (sums[i] += table[i].secPerPoint * (fit - before[i])));
    }
    const actualSections = sums.map((sum) => sum / times);
    return { key: place.key, sec: place.sec, sections: place.sections, actual: actualSections.reduce((a, b) => a + b, 0), actualSections };
  });
}

// 同じ部員のまま、正月と来年の正月まで times 回回す（夏は、クロカンと高所を1回ずつ交互に。place を渡したら、次の回だけそこ）。
// no：全員をこの区間のメニューで育てたら → [{ memberId, then, next（options の見込み）, actualThen, actualNext（その区間の適性の平均） }]。来年いない人の next は null
function boardOdds(D, state, times, no, place) {
  const menus = Object.fromEntries(state.members.map((m) => [m.id, no]));
  const board = D.season.trainBoard(state, { menus, place });
  const section = D.config.race.sections[no - 1];
  const redraw = redrawer(D, state);
  const sums = state.members.map(() => [0, 0]);
  const count = D.config.train.count;
  for (let n = 0; n < times; n += 1) {
    let members = redraw();
    const spin = (year, index, key) => {
      ({ members } = D.train.spin({ seed: 700000 + n, year, index, mode: D.util.find(D.config.modes, state.mode), place: key, members, menus }));
    };
    const usual = (index) => (index === 2 ? ['cross', 'altitude'][n % 2] : 'home');
    for (let index = state.train.done + 1; index <= count; index += 1) spin(state.year, index, index === state.train.done + 1 && place ? place : usual(index));
    members.forEach((m, i) => (sums[i][0] += D.member.fit(m, section)));
    for (let index = 1; index <= count; index += 1) spin(state.year + 1, index, usual(index));
    members.forEach((m, i) => (sums[i][1] += D.member.fit(m, section)));
  }
  return board.members.map((m, i) => {
    const { then, next } = m.options[no - 1];
    return { memberId: m.memberId, then: then.value, next: next && next.value, actualThen: sums[i][0] / times, actualNext: next ? sums[i][1] / times : null };
  });
}

// シード from から n 個の契約で、毎年でたらめに3人を取り（練習はおすすめ）、勧誘の表の見込みと、実際を比べる
// → visit({ kind: 'next' | 'grown' | 'hit' | 'miss', year, expected, actual })。見せる整数どうし。
//   next は、来年の並びに入った新入生の、その区間の適性（来年。最後の年は今年。秋の練習のあと。走ったかどうかは見ない）。
//   grown は4年の秋（契約の終わりが先なら、最後の秋）の総合。hit・miss は、賭けのある人のそのときの総合（素質が当たりだったか）。途中で終わった契約の、まだ来ていないものは数えない
function recruitOdds(D, from, n, visit, ai = ADVISED) {
  const { show } = D.util;
  for (let seed = from; seed < from + n; seed += 1) {
    let s = D.season.create({ seed });
    const waiting = [];
    const aims = {}; // 部員の id → 見込んだ区間
    for (;;) {
      let action = D.sim.choose(s, ai);
      if (!action) break;
      // 来年の並びに入ると見込んだ新入生は、その区間のメニューで育てる（見込みと同じ育て方）
      if (action.type === 'train') action = { ...action, menus: Object.fromEntries(s.members.map(({ id }) => [id, aims[id] || action.menus[id]])) };
      if (s.phase === 'recruit') {
        const { grid, candidates } = D.season.view(s).recruit;
        const picks = D.rng.stream(seed, 'test-picks', s.year).shuffle(candidates.map((c) => c.index)).slice(0, 3);
        action = { type: 'recruit', picks };
        const { year } = s;
        const last = D.config.contract.years;
        for (const { no, id, isNew, value } of D.season.recruitBoard(s, picks).next) {
          if (!isNew) continue;
          aims[id] = no;
          waiting.push({ year, kind: 'next', at: Math.min(year + 1, last), expected: value, of: (find) => show(D.member.fit(find(id), D.config.race.sections[no - 1])) });
        }
        for (const { index, grown, spread } of grid.candidates.filter((c) => picks.includes(c.index))) {
          const { id, pace } = s.candidates.find((c) => c.index === index);
          const row = { year, at: Math.min(year + D.config.member.grades - 1, last), of: (find) => show(D.member.total(find(id))) };
          waiting.push({ ...row, kind: 'grown', expected: grown.value });
          if (!spread) continue;
          const isHit = D.member.paceOf({ pace }).mood === 'hit';
          waiting.push({ ...row, kind: isHit ? 'hit' : 'miss', percent: spread.percent, expected: (isHit ? spread.hit : spread.miss).value });
        }
      }
      const out = D.season.apply(s, action);
      if (out.state === s) throw new Error(`断られた：${out.events[0].reason}`);
      s = out.state;
      if (s.phase !== 'train' || s.train.done < D.config.train.count) continue;
      const find = (id) => s.members.find((m) => m.id === id);
      for (const { at, of, ...row } of waiting) if (at === s.year) visit({ ...row, actual: of(find) });
    }
  }
}

module.exports = { ADVISED, mean, stateAt, trainOdds, boardOdds, recruitOdds };

const off = (expected, actual) => `${expected >= actual ? '+' : ''}${((expected / actual - 1) * 100).toFixed(1)}%`;

function printTrain(times) {
  const D = loadEngineFast();
  for (const [seed, year, done] of [[1, 1, 0], [2, 1, 1], [3, 2, 0], [4, 2, 2], [5, 3, 1], [6, 4, 0], [7, 10, 1], [8, 10, 2]]) {
    const s = stateAt(D, seed, year, done);
    if (!s) continue;
    console.log(`\nシード${seed}・${year}年目・${done + 1}回目`);
    const rows = [...trainOdds(D, s, times).map((r) => ({ ...r, menu: 'おすすめ' })), ...trainOdds(D, s, times, {}).map((r) => ({ ...r, menu: 'なし' }))];
    for (const r of rows) {
      const cells = r.sections.map((sec, i) => `${sec}(${r.actualSections[i].toFixed(1)})`).join(' ');
      console.log(`  ${r.menu.padEnd(4)} ${r.key.padEnd(8)} 見込み ${r.sec}秒 実際 ${r.actual.toFixed(1)}秒 ${off(r.sec, r.actual)}  区間 ${cells}`);
    }
  }
}

function printBoard(times) {
  const D = loadEngineFast();
  const gaps = { then: [], next: [] };
  for (const [seed, year, done, place] of [[1, 1, 0], [2, 1, 1, 'altitude'], [3, 2, 0], [4, 2, 2], [5, 3, 1, 'abroad'], [8, 10, 2]]) {
    const s = stateAt(D, seed, year, done);
    if (!s) continue;
    for (let no = 1; no <= 8; no += 1) {
      for (const r of boardOdds(D, s, times, no, place)) {
        gaps.then.push((r.then + 0.5) / r.actualThen - 1); // 見せる数は切り捨てなので、0.5 を戻して比べる
        if (r.next !== null) gaps.next.push((r.next + 0.5) / r.actualNext - 1);
      }
    }
  }
  for (const [key, list] of Object.entries(gaps)) {
    const percent = (v) => `${(100 * v).toFixed(1)}%`;
    console.log(`${key}：${list.length}件 平均のずれ ${percent(mean(list))} いちばん低い ${percent(Math.min(...list))} いちばん高い ${percent(Math.max(...list))}`);
  }
}

function printRecruit(n, from) {
  const groups = new Map();
  const spreads = { hit: 0, all: 0, percent: 0 };
  recruitOdds(loadEngineFast(), from, n, (row) => {
    const { kind, year } = row;
    const names = [`${kind} ${year}年目`, `${kind} 全部`];
    if (row.percent) {
      spreads.all += 1;
      spreads.hit += kind === 'hit';
      spreads.percent += row.percent;
    }
    for (const name of names) groups.set(name, [...(groups.get(name) || []), row]);
  });
  for (const name of [...groups.keys()].sort()) {
    const rows = groups.get(name);
    const [expected, actual] = ['expected', 'actual'].map((key) => mean(rows.map((r) => r[key])));
    const gaps = rows.map((r) => r.actual - r.expected).sort((a, b) => a - b);
    const at = (p) => gaps[Math.floor(p * (gaps.length - 1))];
    console.log(`${name}：${rows.length}件 見込み ${expected.toFixed(1)} 実際 ${actual.toFixed(1)} ${off(expected, actual)}  1件ごとのずれの幅（10〜90%） ${at(0.1)}〜${at(0.9)}`);
  }
  console.log(`当たり：見せた確率の平均 ${(spreads.percent / spreads.all).toFixed(1)}% 実際 ${((100 * spreads.hit) / spreads.all).toFixed(1)}%（${spreads.all}件）`);
}

if (require.main === module) {
  const [kind, n = '5000', from = '1'] = process.argv.slice(2);
  if (kind === 'train') printTrain(Number(n));
  else if (kind === 'board') printBoard(Number(n));
  else printRecruit(Number(n), Number(from));
}
