'use strict';
// 秋の予選会を突破する見込み（企画書5節「練習の行き先」、docs/api.md 11.3節の chance と qualifyChance）。Dopa.outlook。
//
// 次の回をその行き先に、残りの回を自校にしたときの確率を、config の値から計算する（抽選で試さない。合わせ込んだ定数も置かない）。
// 使うのは、部員の能力・休み・開いた素質と、開いていない人の見立ての確率だけ。seed と、隠れている素質（pace）は読まない。
//
// 考え方：
//   1. リールは部員全員に同じだけ効く。だから、残りの回の「役 × 行き先の倍率」の合計（部員のぶれと素質を掛ける前の、総合の伸び）の
//      分布を先に作り、等しい確率の NODES 個に分ける（行き先・モード・残りの回だけで決まるので、1度作ったら覚えておく）
//   2. その1つ1つで、部員ごとの秋の総合を、正規分布（素質が分からない人は、素質ごとの正規分布を混ぜたもの）で近似する。
//      ぶれ・覚醒・故障の休みは平均と分散に入れ、秋の故障は「走れない確率」にする
//   3. 走れる上位8人の平均の期待値を出し、予選会のぶれと合わせて、突破ラインを超える確率にする
// 入れていないもの（めったに起きないので、まとめて「当たりの確かめ」で見る。tests/helpers/outlook.js）：秋の故障の人数の上限、改心

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const outlook = {};

  // 計算の細かさ（ゲームの数値ではない）
  const NODES = 6; // 1 の分け方の数
  const CELL = 0.1; // 1 の分布のます目の幅（総合の点）
  const STEP = { max: 1.5, min: 0.1, sds: 2.4 }; // 3 の期待値を足し合わせる幅（総合の点）。部員の標準偏差の sds 倍を、min と max に収める
  const FAR = 4; // 標準偏差のこの倍より離れたら、確率を 0 か 1 とみなす

  const sum = (values) => values.reduce((a, b) => a + b, 0);

  // =========================================================================
  // 1. リールの伸びの分布。cells[i] ＝ 総合の伸びが i × CELL になる確率
  // =========================================================================

  function convolve(a, b) {
    const out = new Array(a.length + b.length - 1).fill(0);
    for (let i = 0; i < a.length; i += 1) {
      if (a[i] > 0) for (let j = 0; j < b.length; j += 1) out[i + j] += a[i] * b[j];
    }
    return out;
  }

  // 練習1回の分布（5本の合計）。ます目の間の値は、平均が変わらないように両どなりに分ける
  function spinCells(place, mode) {
    const { abilities } = Dopa.config.member;
    const times = Dopa.train.growthTimes(place);
    const tiers = Dopa.slot.tierProbabilities({ mode, hugeTimes: place.hugeTimes });
    return abilities.reduce((cells, { key }) => {
      const scale = times[key] / abilities.length / CELL;
      const reel = new Array(Math.ceil(scale * Math.max(...tiers.map((t) => t.tier.growth[1]))) + 2).fill(0);
      for (const { tier, prob } of tiers) {
        const [min, max] = tier.growth;
        for (let base = min; base <= max; base += 1) {
          const at = Math.floor(base * scale);
          const over = base * scale - at;
          const share = prob / (max - min + 1);
          reel[at] += share * (1 - over);
          reel[at + 1] += share * over;
        }
      }
      return convolve(cells, reel);
    }, [1]);
  }

  // 次の回を place、残りの回を自校で、あわせて left 回 → [{ share, first, rest, spread }]。
  // share：その1つの確率。first・rest：次の回と、そのあとの回の合計の、伸びの平均。spread：伸びの合計の、中での分散
  function buildNodes(place, home, mode, left) {
    const first = spinCells(place, mode);
    const homeCells = left > 1 ? spinCells(home, mode) : null;
    let rest = [1];
    for (let i = 1; i < left; i += 1) rest = convolve(rest, homeCells);
    const all = convolve(first, rest);
    const firstPart = convolve(first.map((p, i) => p * i * CELL), rest); // 確率 × 次の回の伸び
    const nodes = [];
    let node = { share: 0, total: 0, square: 0, first: 0 };
    for (let i = 0; i < all.length; i += 1) {
      let open = all[i]; // まだどこにも入れていない確率
      while (open > 0) {
        const room = nodes.length === NODES - 1 ? Infinity : 1 / NODES - node.share;
        const take = Math.min(open, room);
        const value = i * CELL;
        node.share += take;
        node.total += take * value;
        node.square += take * value * value;
        node.first += (take / all[i]) * firstPart[i];
        open -= take;
        if (take === room) {
          nodes.push(node);
          node = { share: 0, total: 0, square: 0, first: 0 };
        }
      }
    }
    nodes.push(node);
    return nodes.filter((n) => n.share > 0).map((n) => {
      const total = n.total / n.share;
      const own = n.first / n.share;
      return { share: n.share, first: own, rest: total - own, spread: Math.max(0, n.square / n.share - total * total) };
    });
  }

  // 覚えておいたもの。鍵に使う config の値を入れるので、config を替えたら（--set など）作り直しになる
  const known = new Map();
  const MAX_KNOWN = 200;
  function nodesFor(place, home, mode, left) {
    const { reel, member } = Dopa.config;
    const shape = ({ effects, hugeTimes }) => [effects, hugeTimes];
    const key = JSON.stringify([left, mode.hugeMultiplier, shape(place), shape(home), reel, member.abilities.length]);
    if (!known.has(key)) {
      if (known.size >= MAX_KNOWN) known.clear();
      known.set(key, buildNodes(place, home, mode, left));
    }
    return known.get(key);
  }

  // =========================================================================
  // 2. 部員ごとの、秋の総合
  // =========================================================================

  // 部員の、いまの回数だけで決まること。素質が開いていない人は、見立ての確率で分ける（pace は読まない）。
  // growthTimes：次の回の行き先の倍率、no：次の回の個人メニュー（なければ undefined）。リールの分布は部員で共通なので、
  // メニューの効きと、高い所の伸びにくさ（config.train.slowdown と上限）は、「総合の伸びが、メニューなしで伸びにくさのないときの何倍か」（shares。次の回と、そのあとの回）に
  // まとめる。rises：役の伸びの平均（ぶれも掛けたもの。次の回と、そのあとの自校の回の合計）。どちらも、能力ごとに役の伸びの平均で見る。残りの回は自校で、メニューなし
  function personOf(m, done, growthTimes, no, rises) {
    const talents = Dopa.member.isPaceHidden(m, done)
      ? Dopa.member.viewRead(m.read).odds.map((o) => ({ share: o.percent / 100, times: Dopa.member.paceOf({ pace: o.key }).growthTimes }))
      : [{ share: 1, times: Dopa.member.paceOf(m).growthTimes }];
    const resting = Dopa.member.isInjured(m);
    const pace = sum(talents.map(({ share, times }) => share * times));
    const menuTimes = Dopa.train.menuTimes(no === undefined ? null : no);
    let now = m.abilities;
    // 伸びの平均 rise × 倍率 times で、いまの能力 now を進めて、伸びにくさのないとき（free）の何倍だったかを返す
    const shareOf = (rise, times, free) => {
      if (rise === 0) return 1;
      const grown = Dopa.member.perAbility((key) => Dopa.train.raise(now[key], rise * pace * times[key]));
      const got = sum(Object.keys(grown).map((key) => grown[key] - now[key]));
      now = grown;
      return got / (rise * pace * sum(Object.values(free)));
    };
    const first = resting ? 1 : shareOf(rises.first, Dopa.member.perAbility((key) => growthTimes[key] * menuTimes[key]), growthTimes);
    const plain = Dopa.train.menuTimes(null);
    return { total: Dopa.member.total(m), resting, talents, shares: { first, rest: shareOf(rises.rest, plain, plain) } };
  }

  // 残り left 回のあとの総合 → { out（走れない確率）, parts: [{ share, mean, sd }] }
  function autumnOf(person, node, left, injury) {
    const { memberSpread, awakening } = Dopa.config.train;
    const [low, high] = memberSpread;
    const spread = { mean: (low + high) / 2, square: ((high - low) * (high - low)) / 12 };
    const wake = (awakening.abilities * awakening.gain) / Dopa.config.member.abilities.length; // 1回の覚醒で、総合がいくつ増えるか
    const later = left - 1;
    const own = person.resting ? 0 : node.first * person.shares.first;
    const rest = node.rest * person.shares.rest;
    const each = later ? rest / later : 0;
    const active = left - (person.resting ? 1 : 0);
    // 故障で休む回の数の平均：次の回の故障（いま休んでいれば起きない）と、そのあとの回の故障。最後の回のものは入らない
    const missed = (later && !person.resting ? injury.first : 0) + Math.max(0, later - 1) * injury.home;
    const out = later ? injury.home : person.resting ? 0 : injury.first;
    const parts = person.talents.map(({ share, times }) => {
      const lost = spread.mean * times * each + awakening.prob * wake; // 休んだ1回で失う分
      const mean = person.total + spread.mean * times * (own + rest) + active * awakening.prob * wake - missed * lost;
      const square =
        spread.square * times * times * (own * own + later * each * each) +
        active * awakening.prob * (1 - awakening.prob) * wake * wake +
        missed * lost * lost;
      return { share, mean, sd: Math.max(Math.sqrt(square), Number.EPSILON) };
    });
    return { out, parts };
  }

  // =========================================================================
  // 3. 上位8人の平均と、突破の確率
  // =========================================================================

  // 総合が x を超えて、走れる確率
  function above({ out, parts }, x) {
    let prob = 0;
    for (const { share, mean, sd } of parts) {
      const z = (mean - x) / sd;
      prob += share * (z > FAR ? 1 : z < -FAR ? 0 : Dopa.util.normalCdf(z));
    }
    return prob * (1 - out);
  }

  // x を超える人数（runners で頭打ち）の期待値
  function expectedAbove(people, x, runners) {
    const counts = new Array(runners + 1).fill(0); // counts[n]：ちょうど n 人（runners は「それ以上」も）の確率
    counts[0] = 1;
    let seen = 0;
    for (const person of people) {
      const prob = above(person, x);
      if (prob === 0) continue;
      seen = Math.min(runners, seen + 1);
      for (let n = seen; n > 0; n -= 1) counts[n] += (counts[n - 1] - (n === runners ? 0 : counts[n])) * prob;
      counts[0] *= 1 - prob;
    }
    return counts.reduce((total, p, n) => total + p * n, 0);
  }

  // 走れる上位 runners 人の平均の期待値と、部員ごとの運による分散。
  // 期待値：上位の合計 ＝「x を超える人数（頭打ち）」を x について足し合わせたもの
  function topMean(people, runners) {
    const all = people.flatMap((p) => p.parts);
    const from = Math.floor(Math.min(...all.map((p) => p.mean - FAR * p.sd)));
    const to = Math.max(...all.map((p) => p.mean + FAR * p.sd));
    const step = Dopa.util.clamp(STEP.sds * Math.max(...all.map((p) => p.sd)), STEP.min, STEP.max);
    let total = from * runners;
    for (let x = from + step / 2; x < to; x += step) total += step * expectedAbove(people, x, runners);
    const spreads = people.map(({ parts }) => {
      const mean = sum(parts.map((p) => p.share * p.mean));
      return { mean, square: sum(parts.map((p) => p.share * (p.sd * p.sd + (p.mean - mean) * (p.mean - mean)))) };
    });
    spreads.sort((a, b) => b.mean - a.mean);
    return { mean: total / runners, square: sum(spreads.slice(0, runners).map((s) => s.square)) / (runners * runners) };
  }

  // options：{ members, done（今年の練習を終えた回数。全部終わる前）, mode・place（config の modes と train.places の1つ）,
  //   menus（次の回の個人メニュー。部員の id → 区間の番号） } → 1〜99 の整数（%）
  outlook.chance = function ({ members, done, mode, place, menus }) {
    const { train, qualifier } = Dopa.config;
    const [home] = train.places;
    const left = train.count - done;
    const injury = { first: Dopa.train.injuryProb(place, mode), home: Dopa.train.injuryProb(home, mode) };
    const riseOf = ({ hugeTimes }) => sum(Dopa.train.expectedRolls({ mode, hugeTimes }).map((r) => r.prob * r.growth));
    const rises = { first: riseOf(place), rest: (left - 1) * riseOf(home) };
    const people = members.map((m) => personOf(m, done, Dopa.train.growthTimes(place), menus[m.id], rises));
    const growth = (train.memberSpread[0] + train.memberSpread[1]) / 2; // リールの伸び1点で、上位の平均がいくつ増えるか
    const passing = nodesFor(place, home, mode, left).map((node) => {
      const { mean, square } = topMean(people.map((p) => autumnOf(p, node, left, injury)), qualifier.runners);
      const spread = Math.sqrt(qualifier.spread * qualifier.spread + square + growth * growth * node.spread);
      return node.share * Dopa.util.normalCdf((mean - qualifier.line) / spread);
    });
    return Dopa.race.showChance(sum(passing));
  };

  Dopa.outlook = outlook;
})(typeof globalThis !== 'undefined' ? globalThis : this);
