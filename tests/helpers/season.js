'use strict';
// 年の流れ（Dopa.season）のテストの道具。

// 1つ進める。断られたら落とす
function step(D, state, action) {
  const out = D.season.apply(state, action);
  const rejected = out.events.find((e) => e.type === 'rejected');
  if (rejected) throw new Error(`断られた：${rejected.reason} ${JSON.stringify(action)}（${state.phase}）`);
  return out;
}

// 先頭の操作だけを選ぶ
const first = (actions) => actions[0];

// でたらめに選ぶ。並べ方は actions が1つしか返さないので、走れる部員からの抽選に差し替える
function randomChooser(D, seed) {
  const rng = D.rng.stream(seed, 'test-chooser');
  return (actions, state) => {
    const action = rng.pick(actions);
    if (action.type !== 'enter') return action;
    return { type: 'enter', lineup: rng.shuffle(state.members.filter((m) => m.rest === 0)).slice(0, 8).map((m) => m.id) };
  };
}

// until(state) が真になるか、契約が終わるまで進める。visit(前のstate, 操作, { state, events }) を1歩ごとに呼ぶ
function play(D, state, { choose = first, until = () => false, visit = () => {} } = {}) {
  for (let guard = 0; guard < 1000; guard += 1) {
    if (until(state)) return state;
    const actions = D.season.actions(state);
    if (!actions.length) return state;
    const action = choose(actions, state);
    const out = step(D, state, action);
    visit(state, action, out);
    state = out.state;
  }
  throw new Error('契約が終わらない');
}

const at = (phase, year) => (s) => s.phase === phase && (year === undefined || s.year === year);

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

// 当日の出来とアクシデントの数が、もう画面に出ている部員：走り終えた部員と、走り終えた区間の「もう1人」（Run の swapSec。docs/api.md 11.5節）。
// もう1人は、朝の入れ替えで外れた部員か、断ったすすめの補欠。n：何区まで走ったことにするか
function knownIds(D, { day, members }, n = day.calls.length) {
  const inLeg = (start) => (swap) => (swap.section > 4) === (start === 4);
  const ids = [...day.lineup.slice(0, n), ...day.swaps.filter((x) => x.section <= n).map((x) => x.out)];
  for (const start of [0, 4]) {
    if (n <= start || day.swaps.some(inLeg(start))) continue;
    const later = start === 0 ? day.swaps.filter(inLeg(4)) : [];
    const lineup = later.reduce((list, x) => list.map((id, i) => (i === x.section - 1 ? x.out : id)), day.lineup);
    const advice = D.race.swapAdvice({ ...day, lineup, calls: day.calls.slice(0, start), swaps: day.swaps.filter((x) => !later.includes(x)) }, members);
    if (advice && advice.section <= n) ids.push(advice.in);
  }
  return ids;
}

// 結果を決め打ちにする：自分が必ず勝つ・必ず最下位・予選会に必ず通る・必ず落ちる・天候を決める（D は専用のエンジンにすること）
const force = {
  win: (D) => (D.config.race.rivals.weakest = -1000),
  lose: (D) => (D.config.race.rivals.weakest = 1000),
  pass: (D) => (D.config.qualifier.line = -1000),
  fail: (D) => (D.config.qualifier.line = 1000),
  // どの予報でも、天候は必ず key（'sunny' など）になる
  weather: (D, key) => D.config.race.forecasts.forEach((f) => (f.odds = [{ key, prob: 1 }])),
};

module.exports = { step, first, randomChooser, play, at, deepFreeze, knownIds, force };
