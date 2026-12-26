'use strict';
// 契約をまるごと遊んだ記録。版の違うエンジンどうしで、部員・ライバル・大会の中身が変わっていないかを比べる道具。
// 昔のエンジンにもかけるので、読むのは改造の段1（コミット 790f331）からある項目だけにする。

const crypto = require('node:crypto');

// 遊び方。シードごとに替えて、並べ方・声かけ・勧誘のどれも通るようにする
const WAYS = {
  recruit: ['total', 'mark', 'random', 'type'],
  lineup: ['fit', 'auto', 'random'],
  call: ['none', 'smart', 'push', 'calm'],
};

// 部員の区間賞の天候は、段1にはない項目なので外す
const asStage1 = (m) => ({ ...m, prizes: m.prizes.map(({ weather, ...prize }) => prize) });

// 襷が途切れる決まりは、段1のあとに変わった（D-052）。タイムと順位が変わっていないことを段1の記録と比べるため、ここだけ昔の数え方
// （先頭から480秒以上。4区から5区は数えない）で、記録の差から数え直す
const oldLost = (runs) => runs.filter((r) => r.gapAfter >= 480 && r.section < 8 && r.section !== 4).map((r) => r.section + 1);

// シード seed の契約を終わりまで遊ぶ → { text, races, regrets }。
// text：毎年の部員と候補、大会ごとの出来・ライバルのタイム・自校の役とタイム・順位・悔い、をつないだ文字列
function contractLog(D, seed) {
  const wayOf = (list, step) => list[Math.floor(seed / step) % list.length];
  const call = wayOf(WAYS.call, 1);
  const ai = { recruit: wayOf(WAYS.recruit, 12), policy: 'random', lineup: wayOf(WAYS.lineup, 4), call: call === 'calm' ? 'none' : call };
  const lines = [];
  const lostOf = {}; // 年 → 昔の数え方での回数
  let races = 0;
  let regrets = 0;
  let state = D.season.create({ seed, mode: seed % 5 ? 'normal' : 'easy' });
  for (;;) {
    let action = D.sim.choose(state, ai);
    if (!action) break;
    if (action.type === 'run' && call === 'calm' && state.day.calls.length % 3 === 0) action = { type: 'run', call: 'calm' };
    if (state.phase === 'recruit') lines.push([state.year, state.members.map(asStage1), state.candidates, state.exempt, state.failStreak]);
    if (state.phase === 'result') {
      const { race, result } = D.season.view(state);
      const { regret } = result;
      const { lineup, calls, forms, rivals, records } = state.day;
      races += 1;
      if (regret) regrets += 1;
      lostOf[state.year] = oldLost(race.runs).length;
      lines.push([
        lineup, calls, forms, records, rivals.map((r) => r.times), race.runs.map((r) => [r.tier, r.tierSec, r.time, r.sectionRank, r.rankAfter, r.gapAfter]),
        result.rank, result.total, oldLost(race.runs), regret && [regret.kind, regret.a, regret.b, regret.gainSec, regret.rank, regret.reach],
      ]);
    }
    state = D.season.apply(state, action).state;
  }
  lines.push([state.ending, state.history.map((y) => ({ ...y, handoffsLost: lostOf[y.year] || 0 }))]);
  return { text: JSON.stringify(lines), races, regrets };
}

// シード from から n 個の契約の記録 → { digest, races, regrets }。digest は全部の text の SHA-256
function contractsDigest(D, from, n) {
  const hash = crypto.createHash('sha256');
  const sum = { races: 0, regrets: 0 };
  for (let seed = from; seed < from + n; seed += 1) {
    const log = contractLog(D, seed);
    hash.update(log.text);
    sum.races += log.races;
    sum.regrets += log.regrets;
  }
  return { digest: hash.digest('hex'), ...sum };
}

module.exports = { contractLog, contractsDigest };
