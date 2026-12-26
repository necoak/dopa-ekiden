'use strict';
// 声の3択の「前を抜く」「抜かれる」の見込み（view.race.choices）が、実際に抜いた・抜かれた割合と合うかを数える道具。
// 5千契約の表は、`node tests/helpers/call-odds.js 5000`（約2分）。ふだんのテスト（tests/engine/race-call.test.js）は、数を減らして回す。

const { loadEngineFast } = require('./engine.js');

const SCHOOL = '自分の大学';
const CALLS = ['push', null, 'calm'];
const AIS = ['fit', 'auto', 'random'].map((lineup) => ({ recruit: 'total', policy: 'random', lineup, call: 'none' }));

// シード from から n 個の契約の、1区のあとの全部の区間の前で、3つの声の見込みを読み、その声で走らせてみて、抜いたかを見る。
// 声を聞く区間を2〜8区に広げて測る（見込みの計算は、どの区間でも同じ関数）。
// → visit({ kind: 'pass' | 'passed', call, section, weather, percent, hit }) を1件ごとに呼ぶ
function eachOdds(from, n, visit) {
  const D = loadEngineFast();
  D.config.call.ask = [2, 3, 4, 5, 6, 7, 8];
  for (let seed = from; seed < from + n; seed += 1) {
    const ai = AIS[seed % AIS.length];
    let s = D.season.create({ seed, mode: 'normal', school: { name: SCHOOL, color: 'gold' } });
    for (;;) {
      const action = D.sim.choose(s, ai);
      if (!action) break;
      if (action.type === 'run' && s.day.calls.length > 0) {
        const { next, ahead, behind, choices, weather } = D.season.view(s, { light: true }).race;
        for (const call of CALLS) {
          const choice = choices.find((c) => c.call === call);
          const { standings } = D.season.view(D.season.apply(s, { type: 'run', call }).state, { light: true }).race;
          const rankOf = (test) => standings.find(test).rank;
          const mine = rankOf((t) => t.isMine);
          for (const [kind, near] of [['pass', ahead], ['passed', behind]]) {
            if (!near) continue;
            const theirs = rankOf((t) => t.name === near.name);
            visit({ kind, call, section: next, weather: (next <= 4 ? weather.out : weather.back).key, percent: choice[kind], hit: kind === 'pass' ? mine < theirs : mine > theirs });
          }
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
  eachOdds(1, n, (row) => {
    const { kind, call, section, weather } = row;
    const kindLabel = kind === 'pass' ? '抜く' : '抜かれる';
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
    worst.push(`${name}：最大のずれ ${off.toFixed(1)}pt`);
  }
  console.log(`\n${n}契約。500回以上ある帯の、${worst.join('\n')}`);
}
