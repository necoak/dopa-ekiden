'use strict';
// 声の札の「前を抜く」「抜かれる」「8位以内で渡す」の見込み（view.race の choices・plain）が、実際の割合と合うかを数える道具。
// 5千契約の表は、`node tests/helpers/call-odds.js 5000`（約3分。2つ目の数は始めのシード）。ふだんのテスト（tests/engine/race-call.test.js）は、数を減らして回す。

const { loadEngineFast } = require('./engine.js');

const SCHOOL = '自分の大学';
const AIS = ['fit', 'auto', 'random'].map((lineup) => ({ recruit: 'total', place: 'random', menu: 'advised', lineup, call: 'none' }));

// シード from から n 個の契約の、全部の区間の前で、手の3枚と声なしの見込みを読み、その声で走らせてみて、抜いたか・8位以内かを見る。
// → visit({ kind: 'pass' | 'passed' | 'top8', call, section, weather, percent, hit }) を1件ごとに呼ぶ
function eachOdds(from, n, visit) {
  const D = loadEngineFast();
  for (let seed = from; seed < from + n; seed += 1) {
    const ai = AIS[seed % AIS.length];
    let s = D.season.create({ seed, mode: 'normal', school: { name: SCHOOL, color: 'gold' } });
    for (;;) {
      const action = D.sim.choose(s, ai);
      if (!action) break;
      if (action.type === 'run') {
        const { next, ahead, behind, choices, plain, weather } = D.season.view(s, { lazy: true }).race;
        for (const odds of [...choices, { call: null, ...plain }]) {
          const { standings } = D.season.view(D.season.apply(s, { type: 'run', call: odds.call }).state, { lazy: true }).race;
          const rankOf = (test) => standings.find(test).rank;
          const mine = rankOf((t) => t.isMine);
          const row = { call: odds.call, section: next, weather: (next <= 4 ? weather.out : weather.back).key };
          if (next === 1) visit({ ...row, kind: 'top8', percent: odds.top8, hit: mine <= 8 });
          if (ahead) visit({ ...row, kind: 'pass', percent: odds.pass, hit: mine < rankOf((t) => t.name === ahead.name) });
          if (behind) visit({ ...row, kind: 'passed', percent: odds.passed, hit: mine > rankOf((t) => t.name === behind.name) });
        }
      }
      s = D.season.apply(s, action).state;
    }
  }
}

// 10%きざみの帯に分けて数える。groupOf(1件) ごとに → Map(名前 → [{ from, n, expected, actual }])（expected は見込みの平均、actual は実際の割合。どちらも%）
function bands() {
  const groups = new Map();
  return {
    add(name, { percent, hit }) {
      if (!groups.has(name)) groups.set(name, Array.from({ length: 10 }, () => ({ n: 0, sum: 0, hits: 0 })));
      const band = groups.get(name)[Math.min(9, Math.floor(percent / 10))];
      band.n += 1;
      band.sum += percent;
      band.hits += hit ? 1 : 0;
    },
    rows: (name) => groups.get(name).map((b, i) => ({ from: i * 10, n: b.n, expected: b.sum / b.n, actual: (100 * b.hits) / b.n })).filter((b) => b.n > 0),
    names: () => [...groups.keys()].sort(),
  };
}

module.exports = { eachOdds, bands };

if (require.main === module) {
  const n = Number(process.argv[2] || 5000);
  const table = bands();
  eachOdds(Number(process.argv[3] || 1), n, (row) => {
    const { kind, call, section, weather } = row;
    const kindLabel = { pass: '抜く', passed: '抜かれる', top8: '8位以内' }[kind];
    const slippery = weather === 'snow' && (section === 4 || section === 5);
    table.add(`${slippery ? '雪の4・5区' : weather} ${kindLabel}`, row);
    if (weather !== 'sunny') return;
    table.add(`晴れ・声ごと ${call || 'なし'} ${kindLabel}`, row);
    table.add(`晴れ・区間ごと ${section}区 ${kindLabel}`, row);
  });
  const worst = [];
  for (const name of table.names()) {
    const rows = table.rows(name);
    console.log(`${name}：` + rows.map((b) => `${b.expected.toFixed(1)}→${b.actual.toFixed(1)}(${b.n})`).join('  '));
    const off = Math.max(...rows.filter((b) => b.n >= 500).map((b) => Math.abs(b.expected - b.actual)));
    if (off >= 0) worst.push(`${name}：最大のずれ ${off.toFixed(1)}pt`);
  }
  console.log(`\n${n}契約。500回以上ある帯の、${worst.join('\n')}`);
}
