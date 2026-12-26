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

  // 個人メニューの、能力ごとの伸びの倍率（config.train.menu）。no：めざす区間の番号。メニューなしは null で、どれも1倍
  train.menuTimes = function (no) {
    if (no === null) return Dopa.member.perAbility(() => 1);
    const { weights } = Dopa.config.race.sections.find((s) => s.no === no);
    const { hit, rest } = Dopa.config.train.menu.find((m) => m.count === weights.length);
    return Dopa.member.perAbility((key) => (weights.some((w) => w.ability === key) ? hit : rest));
  };

  // 能力 value に、伸び gain を足したあと。高い所は伸びにくく（config.train.slowdown）、能力の上限で止まる
  train.raise = function (value, gain) {
    let now = value;
    let left = gain;
    let rate = 1;
    for (const { from, times } of Dopa.config.train.slowdown) {
      if (now < from) {
        const needed = (from - now) / rate;
        if (left <= needed) break;
        now = from;
        left -= needed;
      }
      rate = times;
    }
    return Math.min(Dopa.config.member.range[1], now + left * rate);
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

  // 1人の、能力 key の、1回の伸びの期待値 ＝ 役の伸び × 行き先の倍率 × メニューの倍率 × 素質 の平均 ＋ 覚醒。高い所の伸びにくさと、上限で止まるぶんは、役ごとに引く。故障中は 0。
  // person：{ abilities, rest, paceTimes（素質の倍率。開く前は見立ての期待値）, menuTimes（メニューの倍率。能力ごと） }。
  // round：{ times（能力ごとの倍率。growthTimes）, rolls（expectedRolls） }
  train.expectedGain = function (person, round, key) {
    if (Dopa.member.isInjured(person)) return 0;
    const { awakening } = Dopa.config.train;
    const wake = (awakening.prob * awakening.abilities * awakening.gain) / Dopa.config.member.abilities.length;
    const now = person.abilities[key];
    const times = round.times[key] * person.menuTimes[key] * person.paceTimes;
    let growth = 0;
    for (const roll of round.rolls) growth += roll.prob * (train.raise(now, roll.growth * times) - now);
    return Math.min(Dopa.config.member.range[1] - now, growth + wake);
  };

  // リール5本。流れは年と時期だけで決まり、引く数と順も変わらない（行き先は、特大以上の重みだけを変える）
  function drawReels(seed, year, index, mode, place) {
    const rng = Dopa.rng.stream(seed, 'reel', year, index);
    return Dopa.config.member.abilities.map((a) => {
      const { tier, base } = Dopa.slot.drawReel(rng, { mode, hugeTimes: place.hugeTimes });
      return { ability: a.key, tier: tier.key, tierLabel: tier.label, base };
    });
  }

  // 部員1人の運。行き先・メニュー・故障中かどうかにかかわらず、いつも同じ数を同じ順に引く（docs/api.md 1節）。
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
  //   menus（個人メニュー。部員の id → めざす区間の番号。書いていない人は、どの能力も1倍）,
  //   plain（部員の id → 能力。今年ここまで、メニューなしで進めていたら。省いたら、いまの能力）,
  //   sponsored（営業なら { before, after, income }。結果とイベントに載せるだけ。省いたら null） }
  // 戻り値：{ members, plain, flat, result, events }
  //   plain：渡した plain を、同じ運でメニューなしに回したあと。flat：いまの能力から、この回だけメニューなしだったら（どちらも 部員の id → 能力）
  //   result：docs/api.md 7節 view.train.last の形。events：6節の順（リール → スポンサー → 素質が開く → 覚醒 → 改心 → 故障 → 復帰 → ランク）
  train.spin = function (options) {
    const { seed, year, index, mode, menus = {}, sponsored = null } = options;
    const util = Dopa.util;
    const cfg = Dopa.config.train;
    const place = util.find(cfg.places, options.place);
    const isOutSeason = cfg.seasons[index - 1] === cfg.injury.outSeason;
    const times = train.growthTimes(place);
    const injuryProb = train.injuryProb(place, mode);
    const reels = drawReels(seed, year, index, mode, place);

    const before = options.members;
    const members = util.clone(before);
    const bases = Object.fromEntries(reels.map((r) => [r.ability, r.base]));
    const none = train.menuTimes(null);
    const plain = Object.fromEntries(before.map((m) => [m.id, options.plain ? options.plain[m.id] : m.abilities]));
    const flat = {};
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
        flat[m.id] = m.abilities;
        m.rest -= 1;
        if (!Dopa.member.isInjured(m)) recovered.push({ memberId: m.id, name: m.name });
        continue;
      }
      const wakes = luck.awakenRoll < cfg.awakening.prob;
      // 伸び＝役 × 行き先 × メニュー × 部員のぶれ × 素質（高い所は伸びにくい）
      const grow = (abilities, menuTimes) =>
        Dopa.member.perAbility((key) => train.raise(abilities[key], bases[key] * times[key] * menuTimes[key] * luck.spread * pace.growthTimes));
      // 覚醒（どの倍率も掛けない）
      const wake = (abilities) =>
        Dopa.member.perAbility((key) => (wakes && luck.awakenAbilities.includes(key) ? Dopa.member.clampAbility(abilities[key] + cfg.awakening.gain) : abilities[key]));
      const grown = grow(m.abilities, menus[m.id] === undefined ? none : train.menuTimes(menus[m.id]));
      for (const { ability } of reels) gained[ability] += grown[ability] - m.abilities[ability];
      plain[m.id] = wake(grow(plain[m.id], none));
      flat[m.id] = wake(grow(m.abilities, none));
      m.abilities = wake(grown);
      if (wakes) {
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
    return { members, plain, flat, result, events };
  };

  Dopa.train = train;
})(typeof globalThis !== 'undefined' ? globalThis : this);
