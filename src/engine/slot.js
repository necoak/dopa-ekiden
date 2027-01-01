'use strict';
// 役の抽選（企画書5節「スロットの役」）。Dopa.slot。練習のスピンと、本番のスピン。

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const slot = {};

  slot.tierIndex = function (key) {
    return Dopa.config.reel.tiers.findIndex((t) => t.key === key);
  };

  // --- 練習のスピン（企画書5節「練習のスピン」、8節のモード） ---

  // 役ごとの確率。特大以上にモードの倍率と行き先の倍率を掛けたあと、合計が1になるように割り戻す。
  // ctx: { mode（config.modes の1つ）, hugeTimes（行き先の倍率。省いたら1倍） }。
  // 役は悪い順に並び、抽選（tierAt）は先頭から当てはめるので、同じ乱数なら、倍率が大きいほど同じかよい役になる
  slot.tierProbabilities = function (ctx) {
    const reel = Dopa.config.reel;
    const hugeFrom = slot.tierIndex(reel.hugeTierFrom);
    const raw = reel.tiers.map((tier, i) => {
      let p = tier.prob;
      if (i >= hugeFrom) p *= ctx.mode.hugeMultiplier * (ctx.hugeTimes === undefined ? 1 : ctx.hugeTimes);
      return { tier, prob: p };
    });
    let sum = 0;
    for (const row of raw) sum += row.prob;
    if (sum <= 0) return reel.tiers.map((tier) => ({ tier, prob: 1 / reel.tiers.length }));
    return raw.map((row) => ({ tier: row.tier, prob: row.prob / sum }));
  };

  // リール1本に、特大以上が出る確率
  slot.hugeProb = function (ctx) {
    const hugeFrom = slot.tierIndex(Dopa.config.reel.hugeTierFrom);
    return slot.tierProbabilities(ctx).reduce((sum, row, i) => sum + (i >= hugeFrom ? row.prob : 0), 0);
  };

  // 0以上1未満の数 roll → 当てはまる役と、その役になる roll の範囲 { tier, from, to }
  function tierAt(roll, ctx) {
    const rows = slot.tierProbabilities(ctx);
    let left = roll * rows.reduce((sum, row) => sum + row.prob, 0);
    let from = 0;
    for (const { tier, prob } of rows) {
      left -= prob;
      if (left < 0) return { tier, from, to: from + prob };
      from += prob;
    }
    const last = rows[rows.length - 1];
    return { tier: last.tier, from: from - last.prob, to: 1 };
  }

  const hasRange = (tier) => tier.growth[1] > tier.growth[0];

  // リール1本 → { tier, base（役の伸び。growth の幅から1つ） }。
  // 引く数は、行き先の倍率にかかわらず自校と同じ：役に1つと、自校の役の伸びに幅があればもう1つ。だから、次のリールの役がずれない。
  // 自校なら伸びなし（幅がない）でも、この行き先では伸びる役になるときは、役を決めた数が「両方の役の範囲が重なる所」の
  // どこにあるかを、伸びの数の代わりに使う（引いた数と同じく、かたよりがない）
  slot.drawReel = function (rng, ctx) {
    const roll = rng.next();
    const usual = tierAt(roll, { mode: ctx.mode });
    const got = tierAt(roll, ctx);
    const [min, max] = got.tier.growth;
    let part = 0;
    if (hasRange(usual.tier)) part = rng.next();
    else if (hasRange(got.tier)) {
      const from = Math.max(usual.from, got.from);
      part = (roll - from) / (Math.min(usual.to, got.to) - from);
    }
    return { tier: got.tier, base: Dopa.util.clamp(min + Math.floor(part * (max - min + 1)), min, max) };
  };

  // --- 本番のスピン（企画書5節「本番のスピン」「声の札」「当日の出来」） ---

  // 役ごとの確率（悪い順）。重み × 本番力（ブレーキだけ）→ 札の moves（重みを別の役へ移す）→ × 札の倍率 → × 天候の倍率、を、合計が1になるように割り戻す。
  // nerve：本番力。callKey：声の札（config.call.kinds の key）。使わなければ null。
  // skyTimes：天候の倍率（役の key → 倍率。書いていない役は1倍）。省いたら、どの役も1倍。
  // weather：その日の天候の key（札の inWeather だけが読む）
  slot.raceProbabilities = function (nerve, callKey, skyTimes = {}, weather = null) {
    const race = Dopa.config.race;
    const effect = race.nerveEffect;
    const call = callKey === null ? null : Dopa.util.find(Dopa.config.call.kinds, callKey);
    const special = call && call.inWeather && call.inWeather.weather === weather ? call.inWeather : call;
    const callTimes = special ? special.weightTimes : {};
    const raw = race.tiers.map((tier) => ({
      tier,
      weight: tier.key === effect.tier ? tier.weight * Math.max(0, effect.base - (nerve / effect.per) * effect.slope) : tier.weight,
    }));
    if (call && call.moves) {
      const to = raw.find((row) => row.tier.key === call.moves.to);
      for (const row of raw) {
        if (!call.moves.from.includes(row.tier.key)) continue;
        to.weight += row.weight;
        row.weight = 0;
      }
    }
    let sum = 0;
    for (const row of raw) {
      const { key } = row.tier;
      if (callTimes[key] !== undefined) row.weight *= callTimes[key];
      if (skyTimes[key] !== undefined) row.weight *= skyTimes[key];
      sum += row.weight;
    }
    return raw.map((row) => ({ tier: row.tier, prob: row.weight / sum }));
  };

  // 当日の出来（0以上1未満）→ 役。0に近いほど悪い役、1に近いほどよい役
  slot.raceTier = function (form, nerve, callKey, skyTimes, weather) {
    let edge = 0;
    let tier = null;
    for (const row of slot.raceProbabilities(nerve, callKey, skyTimes, weather)) {
      if (row.prob <= 0) continue; // 起きない役（「落ち着け」のブレーキなど）
      tier = row.tier;
      edge += row.prob;
      if (form < edge) break;
    }
    return tier;
  };

  Dopa.slot = slot;
})(typeof globalThis !== 'undefined' ? globalThis : this);
