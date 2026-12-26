'use strict';
// 勧誘の案（view.recruit.plans）と練習（view.train.places）の見込みが、実際の平均と合うかを数える道具。
//   node tests/helpers/advice-odds.js train 5000      同じ場面から練習を5千回ずつ回した平均と、見込みの秒（約30秒）
//   node tests/helpers/advice-odds.js recruit 5000    5千契約の、来年の適性・最後の総合・賭けの当たりとはずれ（約1分）。3つ目は最初のシード
// ふだんのテスト（tests/engine/advice.test.js）は、数を減らして回す。

const { loadEngineFast } = require('./engine.js');

const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
const ADVISED = { recruit: 'advised', place: 'advised', lineup: 'advised', call: 'none', swap: 'advised' };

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

// 同じ部員のまま、練習を times 回ずつ回す（シードだけを替える。まだ開いていない素質は、見立ての確率で引き直す）
// → 選べる行き先ごとに { key, sec, sections（見込み）, actual, actualSections（丸める前の秒の平均） }
function trainOdds(D, state, times) {
  const { places, sections } = D.season.view(state).train;
  const hidden = state.members.map((m) => (D.member.isPaceHidden(m, state.train.done) ? D.member.viewRead(m.read).odds : null));
  const rng = D.rng.stream(state.seed, 'test-odds');
  const table = D.config.race.sections;
  const fits = (members) => sections.map((row, i) => D.member.fit(members.find((m) => m.id === row.runner.memberId), table[i]));
  const before = fits(state.members);
  return places.filter((p) => !p.blocked).map((place) => {
    const sums = sections.map(() => 0);
    for (let n = 0; n < times; n += 1) {
      const members = state.members.map((m, i) => (hidden[i] ? { ...m, pace: rng.weighted(hidden[i], (o) => o.percent).key } : m));
      const spun = D.train.spin({ seed: 900000 + n, year: state.year, index: state.train.done + 1, mode: D.util.find(D.config.modes, state.mode), place: place.key, members });
      fits(spun.members).forEach((fit, i) => (sums[i] += table[i].secPerPoint * (fit - before[i])));
    }
    const actualSections = sums.map((sum) => sum / times);
    return { key: place.key, sec: place.sec, sections: place.sections, actual: actualSections.reduce((a, b) => a + b, 0), actualSections };
  });
}

// シード from から n 個の契約で、毎年ちがう案を取り（練習はおすすめ）、案の見込みと、その3人の実際を比べる
// → visit({ kind: 'next' | 'grown' | 'hit' | 'miss', year, plan, expected, actual })。見せる整数どうし。
//   next は来年（最後の年は今年）の秋の練習のあとの、その区間の適性（走ったかどうかは見ない）。grown は契約の最後の秋の、3人の総合の平均。
//   hit・miss は、賭けの1人の最後の総合（素質が当たりだったか）。途中で終わった契約の、まだ来ていないものは数えない
function recruitOdds(D, from, n, visit, ai = ADVISED) {
  const { show } = D.util;
  for (let seed = from; seed < from + n; seed += 1) {
    let s = D.season.create({ seed });
    const waiting = [];
    for (;;) {
      let action = D.sim.choose(s, ai);
      if (!action) break;
      if (s.phase === 'recruit') {
        const { plans, candidates } = D.season.view(s).recruit;
        const plan = plans[(seed + s.year) % plans.length];
        action = { type: 'recruit', picks: plan.picks };
        const idOf = (index) => candidates.find((c) => c.index === index).id;
        const paceOf = (index) => D.member.paceOf(s.candidates.find((c) => c.index === index)).mood;
        const row = { year: s.year, plan: plan.key };
        const last = D.config.contract.years;
        for (const { no, id, value } of plan.next) {
          waiting.push({ ...row, kind: 'next', at: Math.min(s.year + 1, last), expected: value, of: (find) => show(D.member.fit(find(id), D.config.race.sections[no - 1])) });
        }
        waiting.push({ ...row, kind: 'grown', at: last, expected: plan.grown.value, of: (find) => show(mean(plan.picks.map((i) => D.member.total(find(idOf(i)))))) });
        if (plan.spread) {
          const { index, hit, miss, percent } = plan.spread;
          const isHit = paceOf(index) === 'hit';
          waiting.push({ ...row, kind: isHit ? 'hit' : 'miss', percent, at: last, expected: (isHit ? hit : miss).value, of: (find) => show(D.member.total(find(idOf(index)))) });
        }
      }
      s = D.season.apply(s, action).state;
      if (s.phase !== 'train' || s.train.done < D.config.train.count) continue;
      const find = (id) => s.members.find((m) => m.id === id);
      for (const { at, of, ...row } of waiting) if (at === s.year) visit({ ...row, actual: of(find) });
    }
  }
}

module.exports = { ADVISED, mean, stateAt, trainOdds, recruitOdds };

const off = (expected, actual) => `${expected >= actual ? '+' : ''}${((expected / actual - 1) * 100).toFixed(1)}%`;

function printTrain(times) {
  const D = loadEngineFast();
  for (const [seed, year, done] of [[1, 1, 0], [2, 1, 1], [3, 2, 0], [4, 2, 2], [5, 3, 1], [6, 4, 0], [7, 4, 1], [8, 4, 2]]) {
    const s = stateAt(D, seed, year, done);
    if (!s) continue;
    console.log(`\nシード${seed}・${year}年目・${done + 1}回目`);
    for (const r of trainOdds(D, s, times)) {
      const cells = r.sections.map((sec, i) => `${sec}(${r.actualSections[i].toFixed(1)})`).join(' ');
      console.log(`  ${r.key.padEnd(8)} 見込み ${r.sec}秒 実際 ${r.actual.toFixed(1)}秒 ${off(r.sec, r.actual)}  区間 ${cells}`);
    }
  }
}

function printRecruit(n, from) {
  const groups = new Map();
  const spreads = { hit: 0, all: 0, percent: 0 };
  recruitOdds(loadEngineFast(), from, n, (row) => {
    const { kind, year, plan } = row;
    const names = [`${kind} ${year}年目 ${plan}`, `${kind} 全部`];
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
  else printRecruit(Number(n), Number(from));
}
