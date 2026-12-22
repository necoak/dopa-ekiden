'use strict';
// 部員（企画書3節「部員と勧誘」、4節「能力」）。Dopa.member。
// 数値は config の member・recruit・prestige・modes から読む。
//
// state に入れる部員の形（JSON にできる素の値だけ。画面に見せる形は docs/api.md 7節の Member）：
//   { id, name, grade, specialty, abilities: { speed, … }, delta: { speed, … }, rest, prizes: [] }
//     specialty：得意の能力の key。abilities：小数のまま（切り捨てるのは見せるときだけ）
//     delta：直前の練習1回で、見える数（切り捨て）がいくつ増えたか
//     rest：故障であと何回の練習を休むか（0 なら元気）。prizes：在学中の区間賞（中身は大会の側が決める）
// 勧誘の候補は、これに index（候補の番号）と stars（噂の★）が付いたもの。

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

  // 能力と得意の抽選（新入生も、1年目に残っている部員も同じ作り方）。bonus は各能力に足す数
  function drawPerson(rng, bonus) {
    const cfg = Dopa.config.member;
    const specialty = rng.pick(cfg.abilities).key;
    const person = rng.normal(0, cfg.rookie.personSpread);
    const abilities = member.perAbility((key) =>
      member.clampAbility(
        rng.normal(cfg.rookie.mean, cfg.rookie.abilitySpread) + person + (key === specialty ? cfg.rookie.specialtyBonus : 0) + bonus,
      ),
    );
    return { specialty, abilities };
  }

  function build(id, name, grade, drawn) {
    return { id, name, grade, specialty: drawn.specialty, abilities: drawn.abilities, delta: member.perAbility(() => 0), rest: 0, prizes: [] };
  }

  // 1年目に残っている部員（2年生から上。学年の高い順）
  member.createVeterans = function (seed) {
    const cfg = Dopa.config.member;
    const count = (cfg.grades - 1) * cfg.perGrade;
    // 名前の流れの年は、契約の前なので 0
    const list = Dopa.names.draw(Dopa.rng.stream(seed, 'name', 0), count, []);
    return list.map((name, i) => {
      const grade = cfg.grades - Math.floor(i / cfg.perGrade);
      const rng = Dopa.rng.stream(seed, 'veteran', i);
      return build(idOf(i + 1), name, grade, drawPerson(rng, (grade - 1) * cfg.veteran.bonusPerGrade));
    });
  };

  // 名門度の分（新入生の各能力に足す数）
  member.prestigeBonus = function (prestige) {
    const cfg = Dopa.config.prestige;
    return (Dopa.util.clamp(prestige, cfg.range[0], cfg.range[1]) / cfg.range[1]) * cfg.rookieBonusMax;
  };

  // 総合 → 本当の★
  member.starsOf = function (total) {
    let stars = 0;
    for (const s of Dopa.config.recruit.rumor.stars) if (total >= s.min) stars = s.stars;
    return stars;
  };

  member.starsLabel = function (stars) {
    return Dopa.config.recruit.rumor.stars.find((s) => s.stars === stars).label;
  };

  // 噂の★：本当の★から、上に1つか下に1つずれることがある
  function drawRumor(rng, total) {
    const rumor = Dopa.config.recruit.rumor;
    const roll = rng.next();
    let shift = 0;
    if (roll < rumor.upProb) shift = 1;
    else if (roll < rumor.upProb + rumor.downProb) shift = -1;
    return Dopa.util.clamp(member.starsOf(total) + shift, rumor.stars[0].stars, rumor.stars[rumor.stars.length - 1].stars);
  }

  // その年の勧誘の候補。
  // options：{ seed, year（1から）, mode（config.modes の1つ）, prestige, members（いまいる部員。名前の重なりを避ける） }
  member.createCandidates = function (options) {
    const { seed, year, mode, prestige, members } = options;
    const config = Dopa.config;
    const count = config.recruit.candidates;
    const bonus = member.prestigeBonus(prestige) + mode.recruitBonus;
    const list = Dopa.names.draw(Dopa.rng.stream(seed, 'name', year), count, members.map((m) => m.name));
    const before = (config.member.grades - 1) * config.member.perGrade + (year - 1) * count;
    return list.map((name, index) => {
      const rng = Dopa.rng.stream(seed, 'recruit', year, index);
      const candidate = build(idOf(before + index + 1), name, 1, drawPerson(rng, bonus));
      candidate.index = index;
      candidate.stars = drawRumor(rng, member.total(candidate));
      return candidate;
    });
  };

  // 入部：候補 → 部員（候補だけの項目を外した写し）
  member.join = function (candidate) {
    const person = Dopa.util.clone(candidate);
    delete person.index;
    delete person.stars;
    return person;
  };

  Dopa.member = member;
})(typeof globalThis !== 'undefined' ? globalThis : this);
