'use strict';
// スロット（企画書「スロットの役」）。Dopa.slot。
// 役の確率に補正（モード）を掛けたあと、合計が1になるように割り戻して1つ引く。

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const slot = {};

  slot.tierIndex = function (key) {
    return Dopa.config.reel.tiers.findIndex((t) => t.key === key);
  };

  // 役ごとの確率。ctx: { mode }（config.modes の1つ）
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

  Dopa.slot = slot;
})(typeof globalThis !== 'undefined' ? globalThis : this);
