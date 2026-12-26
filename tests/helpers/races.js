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

// 段2まで（コミット 62ab55f まで）の練習：方針4つから抽選し、夏は合宿（伸び 1.4倍、故障 2倍）。
// 行き先の表をその方針に差し替えて、同じ倍率で練習させる → 練習の操作を返す関数。D は専用のエンジンにすること
const OLD_POLICIES = [['speed', { speed: 2 }, 1], ['distance', { stamina: 2 }, 1], ['hill', { mountain: 1.5, rough: 1.5 }, 1], ['tune', { speed: 0.7, stamina: 0.7, mountain: 0.7, rough: 0.7, nerve: 0.7 }, 0.25]];
function oldTraining(D) {
  const placesIn = (growth, injury) => OLD_POLICIES.map(([key, times, injuryTimes]) => ({
    key, label: key, name: key, cost: 0, income: 0, hugeTimes: 1, injuryTimes: injuryTimes * injury, sponsors: 0, perYear: null,
    effects: D.config.member.abilities.map((a) => ({ ability: a.key, times: (times[a.key] || 1) * growth })),
  }));
  const seasons = [placesIn(1, 1), placesIn(1.4, 2), placesIn(1, 1)];
  return (state) => {
    const { done } = state.train;
    D.config.train.places = seasons[done];
    return { type: 'train', place: D.rng.stream(state.seed, 'ai', 'policy', state.year, done + 1).pick(OLD_POLICIES)[0] };
  };
}

// 部員の区間賞の天候は、段1にはない項目なので外す
const asStage1 = (m) => ({ ...m, prizes: m.prizes.map(({ weather, ...prize }) => prize) });

// 襷が途切れる決まりは、段1のあとに変わった（D-052）。タイムと順位が変わっていないことを段1の記録と比べるため、ここだけ昔の数え方
// （先頭から480秒以上。4区から5区は数えない）で、記録の差から数え直す
const oldLost = (runs) => runs.filter((r) => r.gapAfter >= 480 && r.section < 8 && r.section !== 4).map((r) => r.section + 1);

// train：練習の操作を決める関数（省いたら、AI の抽選）。昔のエンジンの記録と比べるときは oldTraining(D)
// シード seed の契約を終わりまで遊ぶ → { text, races, regrets }。
// text：毎年の部員と候補、大会ごとの出来・ライバルのタイム・自校の役とタイム・順位・悔い、をつないだ文字列
function contractLog(D, seed, train) {
  const wayOf = (list, step) => list[Math.floor(seed / step) % list.length];
  const call = wayOf(WAYS.call, 1);
  const ai = { recruit: wayOf(WAYS.recruit, 12), place: 'random', lineup: wayOf(WAYS.lineup, 4), call: call === 'calm' ? 'none' : call };
  const lines = [];
  const lostOf = {}; // 年 → 昔の数え方での回数
  let races = 0;
  let regrets = 0;
  let state = D.season.create({ seed, mode: seed % 5 ? 'normal' : 'easy' });
  for (;;) {
    let action = train && state.phase === 'train' && state.train.done < 3 ? train(state) : D.sim.choose(state, ai);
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
function contractsDigest(D, from, n, train) {
  const hash = crypto.createHash('sha256');
  const sum = { races: 0, regrets: 0 };
  for (let seed = from; seed < from + n; seed += 1) {
    const log = contractLog(D, seed, train);
    hash.update(log.text);
    sum.races += log.races;
    sum.regrets += log.regrets;
  }
  return { digest: hash.digest('hex'), ...sum };
}

module.exports = { contractLog, contractsDigest, oldTraining };
