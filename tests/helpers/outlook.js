'use strict';
// 突破の見込み（view.train.board の places[].chance）と、そのとおりに回した実際の突破の割合を比べる道具（T-632 完了条件2、T-643b の7、T-643c の9）。
// 1年目の、春・夏・秋の回の前で、受ける行き先のそれぞれに、はじめの選びの個人メニュー（menu）で行き、あとは自校・メニューなしで回して予選会に出る。
//
//   node tests/helpers/outlook.js                2万契約で表を出す（約1分半）。合格は、平均 ±4pt、800人以上いる帯 ±8pt
//     --n N  --seed-from N  --mode easy  --recruit random  --menu advised|suit|none

const { loadEngineFast } = require('./engine.js');

const BANDS = 5; // 見込みを 0〜19・20〜39・… の5つに分ける
const AVERAGE = 4;
const BAND = 8;

function advance(D, state, action) {
  const out = D.season.apply(state, action);
  if (out.state === state) throw new Error(`断られた：${out.events[0].reason}`);
  return out.state;
}

// 勧誘：総合の高い順か、抽選。部費が足りなくても5つの行き先を試せるように、部費は足しておく
function firstSpring(D, seed, mode, recruit) {
  const state = D.season.create({ seed, mode });
  const { picks } = D.sim.choose(state, { recruit });
  return { ...advance(D, state, { type: 'recruit', picks }), money: 1000 };
}

// → { '春 home': { n, chance, actual, bands: [{ n, chance, actual }] }, … }。chance・actual は平均（%）。人のいない帯は n が 0
function measureOutlook(D, { n, seedFrom = 1, mode = 'normal', recruit = 'total', menu = 'advised' }) {
  const found = {};
  const train = (state, place, menus = {}) => advance(D, state, { type: 'train', place, menus });
  const home = (state) => train(state, 'home');
  const passes = (state) => advance(D, advance(D, state, { type: 'next' }), { type: 'qualify' }).qualifier.passed;
  const look = (label, state, rest) => {
    const { menus } = D.sim.choose(state, { place: 'home', menu });
    for (const { key, chance } of D.season.trainBoard(state, { menus }).places) {
      const end = rest.reduce(home, train(state, key, menus));
      (found[`${label} ${key}`] ||= []).push([chance, passes(end) ? 100 : 0]);
    }
  };
  for (let seed = seedFrom; seed < seedFrom + n; seed += 1) {
    const spring = firstSpring(D, seed, mode, recruit);
    look('春', spring, [1, 2]);
    look('夏', home(spring), [1]);
    look('秋', home(home(spring)), []);
  }
  const mean = (list, i) => (list.length ? list.reduce((sum, row) => sum + row[i], 0) / list.length : null);
  const sumUp = (list) => ({ n: list.length, chance: mean(list, 0), actual: mean(list, 1) });
  const bandOf = ([chance]) => Math.floor((chance / 100) * BANDS);
  return Object.fromEntries(
    Object.entries(found).map(([key, list]) => [key, { ...sumUp(list), bands: Array.from({ length: BANDS }, (_, b) => sumUp(list.filter((row) => bandOf(row) === b))) }]),
  );
}

// 外れた所の一覧（なければ []）。least：この人数以上いる帯だけを見る
function outlookProblems(result, least) {
  const off = ({ chance, actual }) => chance - actual;
  return Object.entries(result).flatMap(([key, row]) => [
    ...(Math.abs(off(row)) <= AVERAGE ? [] : [`${key}：平均が ${off(row).toFixed(1)}pt`]),
    ...row.bands.flatMap((band, i) => (band.n < least || Math.abs(off(band)) <= BAND ? [] : [`${key}：帯${i + 1} が ${off(band).toFixed(1)}pt（${band.n}人）`])),
  ]);
}

module.exports = { measureOutlook, outlookProblems, BANDS };

if (require.main === module) {
  const args = process.argv.slice(2);
  const option = (name, usual) => (args.includes(name) ? args[args.indexOf(name) + 1] : usual);
  const n = Number(option('--n', 20000));
  const least = Math.ceil(n * 0.04); // 2万人なら800人
  const result = measureOutlook(loadEngineFast(), { n, seedFrom: Number(option('--seed-from', 1)), mode: option('--mode', 'normal'), recruit: option('--recruit', 'total'), menu: option('--menu', 'advised') });
  const text = ({ n: people, chance, actual }) => (people ? `${chance.toFixed(1)} − ${actual.toFixed(1)} ＝ ${(chance - actual).toFixed(1)}（${people}人）` : '—');
  for (const [key, row] of Object.entries(result)) process.stdout.write(`${key}：${text(row)} ／ 帯 ${row.bands.map(text).join('、')}\n`);
  const problems = outlookProblems(result, least);
  process.stdout.write(problems.length ? `外れた所：${problems.join('、')}\n` : `どれも 平均 ±${AVERAGE}pt、${least}人以上の帯 ±${BAND}pt の中\n`);
  process.exitCode = problems.length ? 1 : 0;
}
