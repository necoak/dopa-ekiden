'use strict';
// 部員（企画書3節「部員と勧誘」、4節「能力」）。Dopa.member。
// 数値は config の member・recruit・prestige・modes から読む。
//
// state に入れる部員の形（JSON にできる素の値だけ。画面に見せる形は docs/api.md 7節の Member）：
//   { id, name, grade, type, read, pace, abilities: { speed, … }, delta: { speed, … }, rest, prizes: [] }
//     type：型の key（config.member.types）。read：見立ての key（config.member.tiers の reads）
//     pace：★ 素質の key（config.member.paces）。入部した年の最初の練習までと、候補のあいだは、view とイベントに出さない
//     abilities：小数のまま（切り捨てるのは見せるときだけ）
//     delta：直前の練習1回で、見える数（切り捨て）がいくつ増えたか
//     rest：故障であと何回の練習を休むか（0 なら元気）。prizes：在学中の区間賞（中身は大会の側が決める）
// 勧誘の候補は、これに index（候補の番号）が付いたもの。

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const member = {};

  // 能力ごとに fn(key) を入れたもの
  member.perAbility = function (fn) {
    const out = {};
    for (const a of Dopa.config.member.abilities) out[a.key] = fn(a.key);
    return out;
  };

  // 総合（5つの能力の平均。小数のまま）
  member.total = function (person) {
    return Dopa.util.average(Dopa.config.member.abilities.map((a) => person.abilities[a.key]));
  };

  // 区間の適性（効く能力の重み付きの平均。小数のまま。企画書6節「区間とタイム」）。section は config.race.sections の1つ
  member.fit = function (person, section) {
    let sum = 0;
    for (const w of section.weights) sum += person.abilities[w.ability] * w.weight;
    return sum;
  };

  // 型の選手の、5つの能力：平均（総合）が total で、型の能力だけが足す数のぶん高いもの。
  // type は config.member.types の1つ。能力の範囲には収めない（ぶれのない、くらべるための値）
  member.typical = function (type, total) {
    const base = total - (type.bonus * type.abilities.length) / Dopa.config.member.abilities.length;
    return member.perAbility((key) => base + (type.abilities.includes(key) ? type.bonus : 0));
  };

  // 型に向く区間（config.race.sections のうちのもの）。向き度＝区間の能力の重み × 型の足す数の合計（企画書3節）
  member.suitSections = function (type) {
    const { race, recruit } = Dopa.config;
    const added = { abilities: member.perAbility((key) => (type.abilities.includes(key) ? type.bonus : 0)) };
    const merits = race.sections.map((s) => member.fit(added, s));
    const from = Math.max(...merits) * recruit.suitFrom;
    return race.sections.filter((s, i) => merits[i] >= from - 1e-9); // 1e-9 は小数の誤差のぶん
  };

  // 向く区間（見せる形）→ 型。型ごとに向く区間の組が違うので、1つに決まる（自動プレイが使う）
  member.typeOfSections = function (sections) {
    const nosOf = (list) => list.map((s) => s.no).join();
    return Dopa.config.member.types.find((type) => nosOf(member.suitSections(type)) === nosOf(sections));
  };

  member.clampAbility = function (value) {
    const range = Dopa.config.member.range;
    return Dopa.util.clamp(value, range[0], range[1]);
  };

  // 故障中（次の練習は伸びない）
  member.isInjured = function (person) {
    return person.rest > 0;
  };

  // 予選会と正月を走れる。秋の練習が終わったあとに使う：そのとき故障中なのは、秋に故障した部員だけ
  //（夏に故障した部員は、秋の練習を休んで治っている）。それまでは全員が走れる見込みで、season.js が見分ける
  member.canRun = function (person) {
    return !member.isInjured(person);
  };

  // id は通し番号（1年目に残っている部員 → 1年目の候補 → 2年目の候補 …）。
  // 桁をそろえるので、文字列の順に並べると「学年の高い順、同じ学年は作った順」になる
  const ID_DIGITS = 3;
  function idOf(serial) {
    return 'm' + String(serial).padStart(ID_DIGITS, '0');
  }

  // 段・見立て・素質（企画書3節の表）。見立ての key は、段をまたいで1つしかない
  const sumsToOne = (values) => Math.abs(values.reduce((a, b) => a + b, 0) - 1) < 1e-9;
  const percentOf = (pace) => Math.round(pace.prob * 100);

  // 確率の書きまちがい（--set で片方だけを動かしたときなど）は、測る前に止める
  function checkTiers() {
    for (const tier of Dopa.config.member.tiers) {
      if (!sumsToOne(tier.reads.map((r) => r.share))) throw new Error('見立ての割合の合計が 1 でない：' + tier.key);
      for (const read of tier.reads) {
        if (!sumsToOne(read.paces.map((p) => p.prob))) throw new Error('素質の確率の合計が 1 でない：' + read.key);
        if (read.paces.some((p) => p.prob < 0 || Math.abs(p.prob * 100 - percentOf(p)) > 1e-9)) throw new Error('素質の確率が 0.01 の倍数でない：' + read.key);
      }
    }
  }

  // 見立ての key → { tier, read }（config.member.tiers の1つと、その中の1つ）
  function findRead(key) {
    for (const tier of Dopa.config.member.tiers) {
      const read = Dopa.util.find(tier.reads, key);
      if (read) return { tier, read };
    }
    return null;
  }

  // 見立てと素質の抽選。型と能力の抽選を動かさないように、部員ごとの別の流れから引く
  function drawTalent(seed, id, tier) {
    const read = Dopa.rng.stream(seed, 'read', id).weighted(tier.reads, (r) => r.share);
    const pace = Dopa.rng.stream(seed, 'pace', id).weighted(read.paces);
    return { tier, read: read.key, pace: pace.key };
  }

  // 部員を1人作る（新入生も、1年目に残っている部員も同じ作り方）。
  // rng：型と能力を引く流れ。talent：drawTalent のもの。bonus：段の分のほかに、各能力に足す数
  function build(id, name, grade, rng, talent, bonus) {
    const cfg = Dopa.config.member;
    const type = rng.pick(cfg.types);
    const person = rng.normal(0, cfg.rookie.personSpread);
    const abilities = member.perAbility((key) =>
      member.clampAbility(
        rng.normal(cfg.rookie.mean, cfg.rookie.abilitySpread) + person + (type.abilities.includes(key) ? type.bonus : 0) + talent.tier.initial + bonus,
      ),
    );
    return {
      id, name, grade, type: type.key, read: talent.read, pace: talent.pace, abilities, delta: member.perAbility(() => 0), rest: 0, prizes: [],
    };
  }

  // 1年目に残っている部員（2年生から上。学年の高い順）
  member.createVeterans = function (seed) {
    checkTiers();
    const cfg = Dopa.config.member;
    const count = (cfg.grades - 1) * cfg.perGrade;
    // 名前の流れの年は、契約の前なので 0
    const list = Dopa.names.draw(Dopa.rng.stream(seed, 'name', 0), count, []);
    return list.map((name, i) => {
      const grade = cfg.grades - Math.floor(i / cfg.perGrade);
      const id = idOf(i + 1);
      const talent = drawTalent(seed, id, Dopa.rng.stream(seed, 'tier', id).pick(cfg.tiers));
      const grown = (grade - 1) * cfg.veteran.bonusPerGrade * member.paceOf(talent).growthTimes;
      return build(id, name, grade, Dopa.rng.stream(seed, 'veteran', i), talent, grown);
    });
  };

  // 素質がまだ開いていないか：入部した年の、最初の練習の前。done：今年の練習を終えた回数
  member.isPaceHidden = function (person, done) {
    return person.grade === 1 && done === 0;
  };

  // 部員の素質（config.member.paces の1つ）
  member.paceOf = function (person) {
    return Dopa.util.find(Dopa.config.member.paces, person.pace);
  };

  // 名門度の分（新入生の各能力に足す数）
  member.prestigeBonus = function (prestige) {
    const cfg = Dopa.config.prestige;
    return (Dopa.util.clamp(prestige, cfg.range[0], cfg.range[1]) / cfg.range[1]) * cfg.rookieBonusMax;
  };

  // 総合 → ★（仮のもの。config.recruit.rumor）
  member.starsOf = function (total) {
    let stars = 0;
    for (const s of Dopa.config.recruit.rumor.stars) if (total >= s.min) stars = s.stars;
    return stars;
  };

  member.starsLabel = function (stars) {
    return Dopa.config.recruit.rumor.stars.find((s) => s.stars === stars).label;
  };

  // その年の勧誘の候補。
  // options：{ seed, year（1から）, mode（config.modes の1つ）, prestige, members（いまいる部員。名前の重なりを避ける） }
  member.createCandidates = function (options) {
    checkTiers();
    const { seed, year, mode, prestige, members } = options;
    const config = Dopa.config;
    const count = config.recruit.candidates;
    const bonus = member.prestigeBonus(prestige) + mode.recruitBonus;
    const list = Dopa.names.draw(Dopa.rng.stream(seed, 'name', year), count, members.map((m) => m.name));
    const tiers = Dopa.rng.stream(seed, 'tier', year).shuffle(config.recruit.tiers);
    const before = (config.member.grades - 1) * config.member.perGrade + (year - 1) * count;
    return list.map((name, index) => {
      const id = idOf(before + index + 1);
      const candidate = build(id, name, 1, Dopa.rng.stream(seed, 'recruit', year, index), drawTalent(seed, id, Dopa.util.find(config.member.tiers, tiers[index])), bonus);
      candidate.index = index;
      return candidate;
    });
  };

  // 入部：候補 → 部員（候補だけの項目を外した写し）
  member.join = function (candidate) {
    const person = Dopa.util.clone(candidate);
    delete person.index;
    return person;
  };

  // =========================================================================
  // 画面が読む形（docs/api.md 7節・11.1節）
  // =========================================================================

  // 型の key → { key, label, abilities: [{ key, label }] }。abilities は、その型の高い能力（リールの順）
  member.viewType = function (key) {
    const { types, abilities } = Dopa.config.member;
    const type = Dopa.util.find(types, key);
    return { key, label: type.label, abilities: type.abilities.map((ability) => ({ key: ability, label: Dopa.util.find(abilities, ability).label })) };
  };

  // 区間（config.race.sections の1つ）→ { no, name, short }。short は、性格の文の最初の「。」より前
  member.viewSection = function (section) {
    return { no: section.no, name: section.name, short: section.trait.split('。')[0] };
  };

  // 型の key → 向く区間 [{ no, name, short }]（区間の順）
  member.viewSuits = function (key) {
    return member.suitSections(Dopa.util.find(Dopa.config.member.types, key)).map(member.viewSection);
  };

  // 素質の key → { key, label, note }
  member.viewPace = function (key) {
    const { label, note } = Dopa.util.find(Dopa.config.member.paces, key);
    return { key, label, note };
  };

  // 見立ての key → { key, label, stake, odds }。odds は、ありうる素質だけ（素質の表の順）
  member.viewRead = function (key) {
    const { read } = findRead(key);
    const percents = new Map(read.paces.map((p) => [p.key, percentOf(p)]));
    return {
      key,
      label: read.label,
      stake: Object.assign({}, Dopa.util.find(Dopa.config.member.stakes, read.stake)),
      odds: Dopa.config.member.paces.filter((p) => percents.get(p.key) > 0).map((p) => ({ ...member.viewPace(p.key), percent: percents.get(p.key) })),
    };
  };

  // 名鑑の1件（保存する形）→ 画面が読む形
  member.viewAlumnus = function (alumnus) {
    const { key } = alumnus.type;
    return Object.assign(Dopa.util.clone(alumnus), { type: member.viewType(key), specialty: member.viewType(key), sections: member.viewSuits(key) }); // type・specialty は古い項目の別名（T-621 で消す）
  };

  // 古い項目の別名：候補とイベント joined の★（総合から決めた値。ずれなし）。
  // 画面が使わなくなったら、specialty の別名と一緒に消す（T-621）。state と profile には入れない
  member.oldStars = function (total) {
    const stars = member.starsOf(total);
    return { stars, starsMax: Dopa.config.recruit.rumor.stars.length, starsLabel: member.starsLabel(stars) };
  };

  // 古い項目の別名：候補の伸び方。段だけから決める（本当の素質から作ると、隠したものが漏れる）。T-621 で消す
  const OLD_PACE_OF_TIER = { high: 'early', mid: 'normal', low: 'late' };
  member.oldPace = function (person) {
    return member.viewPace(OLD_PACE_OF_TIER[findRead(person.read).tier.key]);
  };

  Dopa.member = member;
})(typeof globalThis !== 'undefined' ? globalThis : this);
