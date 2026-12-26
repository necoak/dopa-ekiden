'use strict';
// 練習のスピン（企画書5節「練習のスピン（春・夏・秋）」）。Dopa.train。
// 数値は config の reel・train・modes から読む。役の抽選は Dopa.slot。

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const train = {};

  // 能力ごとの伸びの倍率。place は config.train.places の1つ
  train.growthTimes = function (place) {
    return Dopa.member.perAbility((key) => {
      const effect = place.effects.find((e) => e.ability === key);
      return effect ? effect.times : 1;
    });
  };

  // 部員1人が1回の練習で故障する確率（行き先 × モード）
  train.injuryProb = function (place, mode) {
    return Dopa.config.train.injury.prob * place.injuryTimes * mode.injuryTimes;
  };

  // 5本のうち1本でも特大以上が出る確率（行き先 × モード）
  train.jackpotProb = function (place, mode) {
    return 1 - Math.pow(1 - Dopa.slot.hugeProb({ mode, hugeTimes: place.hugeTimes }), Dopa.config.member.abilities.length);
  };

  // 役ごとの、確率と伸び（幅の真ん中 × 部員のぶれの平均。倍率と素質を掛ける前）[{ prob, growth }]。ctx は Dopa.slot.tierProbabilities のもの
  train.expectedRolls = function (ctx) {
    const { average } = Dopa.util;
    const spread = average(Dopa.config.train.memberSpread);
    return Dopa.slot.tierProbabilities(ctx).map(({ tier, prob }) => ({ prob, growth: average(tier.growth) * spread }));
  };

  // 1人の、1回の伸びの期待値（能力ごと）＝ 役の伸び × 倍率 × 素質 の平均 ＋ 覚醒。上限で止まるぶんは、役ごとに引く。故障中は 0。
  // person：{ abilities, rest, paceTimes（素質の倍率。開く前は見立ての期待値） }。round：{ times（能力ごとの倍率。growthTimes）, rolls（expectedRolls） }
  train.expectedGains = function (person, round) {
    const { awakening } = Dopa.config.train;
    const wake = (awakening.prob * awakening.abilities * awakening.gain) / Dopa.config.member.abilities.length;
    return Dopa.member.perAbility((key) => {
      if (Dopa.member.isInjured(person)) return 0;
      const room = Dopa.config.member.range[1] - person.abilities[key];
      const times = round.times[key] * person.paceTimes;
      const growth = round.rolls.reduce((sum, roll) => sum + roll.prob * Math.min(room, roll.growth * times), 0);
      return Math.min(room, growth + wake);
    });
  };

  // リール5本。流れは年と時期だけで決まり、引く数と順も変わらない（行き先は、特大以上の重みだけを変える）
  function drawReels(seed, year, index, mode, place) {
    const rng = Dopa.rng.stream(seed, 'reel', year, index);
    return Dopa.config.member.abilities.map((a) => {
      const { tier, base } = Dopa.slot.drawReel(rng, { mode, hugeTimes: place.hugeTimes });
      return { ability: a.key, tier: tier.key, tierLabel: tier.label, base };
    });
  }

  // 部員1人の運。行き先・故障中かどうかにかかわらず、いつも同じ数を同じ順に引く（docs/api.md 1節）。
  // 覚醒と故障は、出た数をそのまま返して、あとで確率と比べる
  function drawLuck(seed, year, index, id) {
    const cfg = Dopa.config.train;
    const rng = Dopa.rng.stream(seed, 'train', year, index, id);
    const spread = rng.float(cfg.memberSpread[0], cfg.memberSpread[1]);
    const awakenRoll = rng.next();
    const awakenAbilities = rng.shuffle(Dopa.config.member.abilities.map((a) => a.key)).slice(0, cfg.awakening.abilities);
    const injuryRoll = rng.next();
    return { spread, awakenRoll, awakenAbilities, injuryRoll };
  }

  // 練習1回。渡された members は書き換えない。
  // options：{ seed, year（1から）, index（その年の何回目か。1から）, mode（config.modes の1つ）, place（行き先の key）, members,
  //   sponsored（営業なら { before, after, income }。結果とイベントに載せるだけ。省いたら null） }
  // 戻り値：{ members, result, events }
  //   result：docs/api.md 7節 view.train.last の形。events：6節の順（リール → スポンサー → 素質が開く → 覚醒 → 改心 → 故障 → 復帰 → ランク）
  train.spin = function (options) {
    const { seed, year, index, mode, sponsored = null } = options;
    const util = Dopa.util;
    const cfg = Dopa.config.train;
    const place = util.find(cfg.places, options.place);
    const isOutSeason = cfg.seasons[index - 1] === cfg.injury.outSeason;
    const times = train.growthTimes(place);
    const injuryProb = train.injuryProb(place, mode);
    const reels = drawReels(seed, year, index, mode, place);

    const before = options.members;
    const members = util.clone(before);
    const gained = Dopa.member.perAbility(() => 0); // 役の伸びの合計（覚醒の分は入れない）
    const opened = [];
    const awakened = [];
    const reformed = [];
    const injured = [];
    const recovered = [];

    // この時期の練習が終わっても治らない部員は、走れない人数に先に数える
    let out = members.filter((m) => m.rest > 1).length;

    for (const m of members) {
      const luck = drawLuck(seed, year, index, m.id);
      const pace = Dopa.member.paceOf(m);
      const opens = Dopa.member.isPaceHidden(m, index - 1); // この回で素質が開く
      if (opens) {
        const { key, label, stake } = Dopa.member.viewRead(m.read);
        opened.push({ memberId: m.id, name: m.name, pace: Dopa.member.viewPace(m.pace), mood: pace.mood, read: { key, label }, stake });
      }
      if (Dopa.member.isInjured(m)) {
        // 故障中：伸び・覚醒・新しい故障のどれもなし。休みを1回分減らす
        m.rest -= 1;
        if (!Dopa.member.isInjured(m)) recovered.push({ memberId: m.id, name: m.name });
        continue;
      }
      // 伸び＝役 × 行き先 × 部員のぶれ × 素質
      for (const reel of reels) {
        const from = m.abilities[reel.ability];
        const to = Dopa.member.clampAbility(from + reel.base * times[reel.ability] * luck.spread * pace.growthTimes);
        m.abilities[reel.ability] = to;
        gained[reel.ability] += to - from;
      }
      // 覚醒（倍率は掛けない）
      if (luck.awakenRoll < cfg.awakening.prob) {
        for (const key of luck.awakenAbilities) m.abilities[key] = Dopa.member.clampAbility(m.abilities[key] + cfg.awakening.gain);
        awakened.push({ memberId: m.id, name: m.name, abilities: luck.awakenAbilities, gain: cfg.awakening.gain });
        // 改心：もう開いている素質だけ（開いた回の覚醒では変わらない）。この回の伸びは、変わる前の倍率のまま
        if (pace.awakenTo && !opens) {
          m.pace = pace.awakenTo;
          reformed.push({ memberId: m.id, name: m.name, pace: Dopa.member.viewPace(m.pace) });
        }
      }
      // 故障。秋は outMax 人まで（その先は起きなかったことにする）
      if (luck.injuryRoll < injuryProb && !(isOutSeason && out >= cfg.injury.outMax)) {
        m.rest = cfg.injury.restTurns;
        out += 1;
        injured.push({ memberId: m.id, name: m.name, outForRace: isOutSeason });
      }
    }

    const rankUps = [];
    members.forEach((m, i) => {
      m.delta = Dopa.member.perAbility((key) => util.show(m.abilities[key]) - util.show(before[i].abilities[key]));
      const rank = util.rankOf(Dopa.member.total(m));
      if (util.rankScore(rank) > util.rankScore(util.rankOf(Dopa.member.total(before[i])))) rankUps.push({ memberId: m.id, name: m.name, rank });
    });

    for (const reel of reels) reel.gain = util.round(gained[reel.ability] / members.length, 1);

    const sponsor = sponsored && { before: sponsored.before, after: sponsored.after };
    const result = { index, place: place.key, sponsor, reels, opened, awakened, reformed, injured, recovered };
    const as = (type) => (row) => Object.assign({ type }, util.clone(row));
    const events = [
      ...reels.map(as('reelStopped')),
      ...(sponsored ? [sponsored] : []).map(as('sponsored')),
      ...opened.map(as('opened')),
      ...awakened.map(as('awakened')),
      ...reformed.map(as('reformed')),
      ...injured.map(as('injured')),
      ...recovered.map(as('recovered')),
      ...rankUps.map(as('rankUp')),
    ];
    return { members, result, events };
  };

  Dopa.train = train;
})(typeof globalThis !== 'undefined' ? globalThis : this);
