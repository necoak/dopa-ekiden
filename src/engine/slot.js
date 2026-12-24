'use strict';
// 役の抽選（企画書5節「スロットの役」）。Dopa.slot。練習のスピンと、本番のスピン。

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const slot = {};

  slot.tierIndex = function (key) {
    return Dopa.config.reel.tiers.findIndex((t) => t.key === key);
  };

  // --- 練習のスピン（企画書5節「練習のスピン」、8節のモード） ---

  // 役ごとの確率。モードの倍率を掛けたあと、合計が1になるように割り戻す。ctx: { mode }（config.modes の1つ）
  slot.tierProbabilities = function (ctx) {
    const reel = Dopa.config.reel;
    const hugeFrom = slot.tierIndex(reel.hugeTierFrom);
    const raw = reel.tiers.map((tier, i) => {
      let p = tier.prob;
      if (i >= hugeFrom) p *= ctx.mode.hugeMultiplier;
      return { tier, prob: p };
    });
    let sum = 0;
    for (const row of raw) sum += row.prob;
    if (sum <= 0) return reel.tiers.map((tier) => ({ tier, prob: 1 / reel.tiers.length }));
    return raw.map((row) => ({ tier: row.tier, prob: row.prob / sum }));
  };

  slot.drawTier = function (rng, ctx) {
    return rng.weighted(slot.tierProbabilities(ctx), (r) => r.prob).tier;
  };

  // 役の伸び（growth の幅から1つ）
  slot.drawGrowth = function (rng, tier) {
    return rng.between(tier.growth[0], tier.growth[1]);
  };

  // --- 本番のスピン（企画書5節「本番のスピン」「声かけ」「当日の出来」） ---

  // 役ごとの確率（悪い順）。重み × 本番力（ブレーキだけ）× 声かけ × 天候 を、合計が1になるように割り戻す。
  // nerve：本番力。callKey：声かけ（config.call.kinds の key）。使わなければ null。
  // skyTimes：天候の倍率（役の key → 倍率。書いていない役は1倍）。省いたら、どの役も1倍
  slot.raceProbabilities = function (nerve, callKey, skyTimes = {}) {
    const race = Dopa.config.race;
    const effect = race.nerveEffect;
    const call = callKey === null ? null : Dopa.util.find(Dopa.config.call.kinds, callKey);
    const raw = race.tiers.map((tier) => {
      let weight = tier.weight;
      if (tier.key === effect.tier) weight *= Math.max(0, effect.base - (nerve / effect.per) * effect.slope);
      if (call && call.weightTimes[tier.key] !== undefined) weight *= call.weightTimes[tier.key];
      if (skyTimes[tier.key] !== undefined) weight *= skyTimes[tier.key];
      return { tier, weight };
    });
    let sum = 0;
    for (const row of raw) sum += row.weight;
    return raw.map((row) => ({ tier: row.tier, prob: row.weight / sum }));
  };

  // 当日の出来（0以上1未満）→ 役。0に近いほど悪い役、1に近いほどよい役
  slot.raceTier = function (form, nerve, callKey, skyTimes) {
    let edge = 0;
    let tier = null;
    for (const row of slot.raceProbabilities(nerve, callKey, skyTimes)) {
      if (row.prob <= 0) continue; // 起きない役（「落ち着け」のブレーキ）
      tier = row.tier;
      edge += row.prob;
      if (form < edge) break;
    }
    return tier;
  };

  Dopa.slot = slot;
})(typeof globalThis !== 'undefined' ? globalThis : this);
