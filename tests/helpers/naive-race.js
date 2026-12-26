'use strict';
// 答え合わせ用の、区間のタイムの素朴な計算。企画書5節・6節の表と式を、ここに書き直したもの（src/engine は読まない）。

const BASE = [3750, 4080, 3690, 4350, 3600, 3780, 4380, 4140]; // 1:02:30 1:08:00 1:01:30 1:12:30 1:00:00 1:03:00 1:13:00 1:09:00
const PER_POINT = [1, 2.5, 1.5, 4, 2.5, 1.5, 2.5, 2];
const FIT = [
  (a) => a.nerve * 0.6 + a.speed * 0.4, (a) => a.speed * 0.5 + a.stamina * 0.5, (a) => a.speed * 0.6 + a.rough * 0.4, (a) => a.mountain,
  (a) => a.mountain * 0.5 + a.rough * 0.5, (a) => a.speed * 0.6 + a.rough * 0.4, (a) => a.stamina, (a) => a.nerve * 0.5 + a.stamina * 0.5,
];
const TIER_SEC = [90, 20, 0, -30, -60]; // ブレーキ・粘り・好走・快走・激走

// 天候 weather の日の i 番目の区間（0から数える）の、[混ぜる能力, 割合]
function mixOf(i, weather) {
  if (weather === 'hot' && [1, 6, 7].includes(i)) return ['stamina', 0.3];
  const steep = i === 3 || i === 4;
  if (weather === 'rain') return ['rough', steep ? 0.15 : 0.1];
  if (weather === 'snow') return ['rough', steep ? 0.35 : 0.2];
  return [null, 0];
}

// 声の札（docs/backlog.md T-649 の表の「直しの案」）
const CARDS = ['push', 'calm', 'water', 'cheer', 'front', 'secret', 'zone'];

// 役の重み（悪い順に5つ）
function weightsOf(i, nerve, call, weather) {
  const w = [5 * Math.max(0, 3.5 - (nerve / 100) * 5), 25, 45, 21, 4];
  const times = {
    push: [8, 0.6, 1, 4, 4], calm: [0, 0.5, 1, 0.7, 0.7], water: weather === 'hot' ? [0, 0.6, 1, 1.8, 1.8] : [0.5, 0.6, 1, 1.2, 1.2],
    cheer: [1, 1, 1, 2.5, 2.5], front: [0, 0, 1 + (w[0] + w[1]) / w[2], 1.4, 1.4], secret: [0, 0, 0, 1, 1], zone: [0, 0, 0, 0, 1],
  }[call];
  if (times) times.forEach((t, k) => { w[k] *= t; });
  if (weather === 'cold' && [0, 4].includes(i)) w[0] *= 2;
  if (weather === 'hot' && [1, 6, 7].includes(i)) w[0] *= 1.5;
  if (weather === 'rain' && i === 4) w[0] *= 2;
  if (weather === 'snow') { w[0] *= 1.5; w[3] *= 1.5; w[4] *= 1.5; }
  return w;
}

// アクシデントの秒。起きなければ 0。slip：[起きるかの数, 長さの数]
function slipSec(i, rough, call, weather, [happens, length]) {
  if (weather !== 'snow' || (i !== 3 && i !== 4)) return 0;
  const chance = Math.min(0.6, Math.max(0.02, 0.3 - (rough - 50) * 0.01)) * (call === 'calm' ? 0.5 : 1);
  return happens < chance ? 150 + Math.floor(length * 211) : 0; // 150〜360 の整数
}

const LIKE_SEC = 45; // 得意な天候の日に、どの区間でも速くなる秒（docs/api.md 11.5節「得意な天候」）

// like：得意な天候の key（なければ null。ライバルは省く）。fit を省いたら、abilities から出す（ライバルは、区間の適性が別に決まっている）→ { tierSec, slipSec, time }
function run({ i, abilities, fit = FIT[i](abilities), form, call, weather, slip, like = null }) {
  const w = weightsOf(i, abilities.nerve, call, weather);
  let left = form * w.reduce((x, y) => x + y);
  const tierSec = TIER_SEC[w.findIndex((v) => (left -= v) < 0)];
  const [ability, share] = mixOf(i, weather);
  const mixed = ability ? fit * (1 - share) + abilities[ability] * share : fit;
  const lost = slipSec(i, abilities.rough, call, weather, slip);
  return { tierSec, slipSec: lost, time: Math.round(BASE[i] - PER_POINT[i] * (mixed - 50) + tierSec + lost) - (like === weather ? LIKE_SEC : 0) };
}

// 大会の中の値（day）で、部員 m が i 番目の区間を走ったら
const runIn = (day, m, i) =>
  run({ i, abilities: m.abilities, form: day.forms[m.id], call: day.calls[i], weather: i < 4 ? day.weather.out : day.weather.back, slip: day.slips[m.id], like: day.likes[m.id] });

module.exports = { LIKE_SEC, CARDS, BASE, PER_POINT, FIT, mixOf, weightsOf, run, runIn };
