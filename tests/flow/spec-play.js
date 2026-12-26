'use strict';
// 約束のテストで使う、契約の遊び方（持ち主：qa）。どれもシードだけで決まる。
// onState(state) は、操作の前の state ごとに呼ぶ。onStep(before, action, after, events) は、操作のあと。

function choose(D, state, rng) {
  const actions = D.engine.actions(state);
  if (state.phase === 'recruit') return rng.pick(actions);
  if (state.phase === 'train' && actions[0].type === 'train') {
    const action = rng.pick(actions);
    const menus = {};
    for (const m of state.members) if (rng.next() < 0.7) menus[m.id] = 1 + rng.int(8);
    const keep = Object.keys(menus).filter(() => rng.next() < 0.2);
    return { ...action, menus, keep };
  }
  if (state.phase === 'race') return rng.pick(actions);
  return actions[0];
}

function walk(D, { seed, mode = 'normal', onState, onStep, pick = choose }) {
  const rng = D.rng.stream(seed, 'qa-spec-walk');
  let state = D.engine.create({ seed, mode, school: { name: '遠野', color: 'white' } });
  for (let n = 0; state.phase !== 'contract'; n += 1) {
    if (n > 500) throw new Error(`契約が終わらない：seed ${seed}`); // 10年 × 1年に約25手＋引き直しと入れ替え
    if (onState) onState(state);
    const action = pick(D, state, rng);
    const out = D.engine.apply(state, action);
    if (out.state === state) throw new Error(`断られた：seed ${seed} ${JSON.stringify(action)} ${JSON.stringify(out.events)}`);
    if (onStep) onStep(state, action, out.state, out.events);
    state = out.state;
  }
  return state;
}

module.exports = { walk, choose };
