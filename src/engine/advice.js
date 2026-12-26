'use strict';
// 選びの材料：勧誘の表と、練習の見込み（企画書3節「選び方」、docs/api.md 11.5節）。Dopa.advice。
// 使うのは、画面に見えている値と config だけ。候補は view の形で受け取る（見せていない能力と素質が、おすすめと見込みに混ざらないように）。
//
// ここで「人」と言うのは、見込みを出すための形 { id, abilities, rest, paceTimes }。paceTimes は素質の倍率（開く前は、見立ての期待値）。
// 「回」（round）は、練習1回の { times: 能力ごとの倍率, rolls: 役ごとの確率と伸び }。どこで何をするかは、呼ぶ側が決める（倍率はここで持たない）。

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const advice = {};

  const shown = (value) => ({ value: Dopa.util.show(value), rank: Dopa.util.rankOf(value) });
  const moodOf = (key) => Dopa.util.find(Dopa.config.member.paces, key).mood;

  // =========================================================================
  // 人と、伸びの見込み
  // =========================================================================

  // 素質の倍率。まだ開いていなければ、見立ての確率からの期待値。person は view の形（部員か候補）
  advice.paceTimes = (person) => (person.read ? meanTimes(person.read.odds) : timesOf(person.pace.key));
  const timesOf = (key) => Dopa.member.paceOf({ pace: key }).growthTimes;
  const meanTimes = (odds) => odds.reduce((sum, o) => sum + o.percent * timesOf(o.key), 0) / odds.reduce((sum, o) => sum + o.percent, 0);

  // state の部員 → 人。done：今年の練習を終えた回数
  advice.fromMember = function (m, done) {
    const paceTimes = Dopa.member.isPaceHidden(m, done) ? meanTimes(Dopa.member.viewRead(m.read).odds) : timesOf(m.pace);
    return { id: m.id, abilities: m.abilities, rest: m.rest, paceTimes };
  };

  // 候補（view の形）→ 人。能力は、向く区間から分かる型の選手で、総合が見えている数のもの
  advice.fromCandidate = function (c) {
    return { id: c.id, abilities: Dopa.member.typical(Dopa.member.typeOfSections(c.sections), c.total), rest: 0, paceTimes: advice.paceTimes(c) };
  };

  // 練習を続けたあとの人（休んでいる人は、その回だけ伸びない）
  advice.grow = (person, rounds) =>
    rounds.reduce((now, round) => {
      const gains = Dopa.train.expectedGains(now, round);
      return { ...now, abilities: Dopa.member.perAbility((key) => now.abilities[key] + gains[key]), rest: Math.max(0, now.rest - 1) };
    }, person);

  // =========================================================================
  // 勧誘の表（docs/api.md 11.5節「勧誘の表（T-648）」）。
  // spring：この春のこと { members：いまの部員（state の形）, candidates：view.recruit.candidates, year：何年目か, rounds：1年ぶんの練習の回 }
  // =========================================================================

  const sectionsOf = () => Dopa.config.race.sections;
  const byId = (list, id) => list.find((p) => p.id === id);
  const fitsOf = (person) => sectionsOf().map((s) => shown(Dopa.member.fit(person, s)));

  // 契約の最後の正月まで、あと何年ぶん練習するか（今年も入れる）
  const yearsLeft = (year) => Dopa.config.contract.years - year + 1;
  const isLastSpring = (year) => yearsLeft(year) === 1;
  // 来年いない人（4年）
  const leaves = (m) => m.grade === Dopa.config.member.grades;

  // 見込みの正月（来年。契約の最後の年は、今年）まで伸ばした人たち → { stays: いまの部員のうち、まだいる人, comers: [{ index, now, next, end }] }。
  // comers は候補（now：いま、next：見込みの正月、end：契約の最後の正月）。来年の新入生は数えない
  function peopleOf({ members, candidates, year, rounds }) {
    const repeat = (years) => Array.from({ length: years }, () => rounds).flat();
    const toNext = isLastSpring(year) ? 1 : 2;
    const stays = members.filter((m) => isLastSpring(year) || !leaves(m)).map((m) => advice.grow(advice.fromMember(m, 0), repeat(toNext)));
    const comers = candidates.map((c) => {
      const now = advice.fromCandidate(c);
      const next = advice.grow(now, repeat(toNext));
      return { index: c.index, now, next, end: advice.grow(next, repeat(yearsLeft(year) - toNext)) };
    });
    return { stays, comers };
  }

  // 候補の、当たりとはずれの、契約の終わりの総合。素質が1つに決まっている（賭けのない）候補は null。person は候補のいまの姿、rounds は最後の正月までの回の全部
  function viewSpread(person, { odds }, rounds) {
    const mean = (list) => {
      const share = list.reduce((sum, o) => sum + o.percent, 0);
      return shown(list.reduce((sum, o) => sum + o.percent * Dopa.member.total(advice.grow({ ...person, paceTimes: timesOf(o.key) }, rounds)), 0) / share);
    };
    const hits = odds.filter((o) => moodOf(o.key) === 'hit');
    const misses = odds.filter((o) => moodOf(o.key) !== 'hit');
    if (!hits.length || !misses.length) return null;
    return { hit: mean(hits), miss: mean(misses), percent: hits.reduce((sum, o) => sum + o.percent, 0) };
  }

  // 部員と候補 × 1〜8区の表のうち、選んでも変わらないもの（view.recruit.grid）。strength：いまの部員の戦力（race.viewStrength）
  advice.recruitGrid = function (spring, strength) {
    const { members, candidates, year, rounds } = spring;
    const { stays, comers } = peopleOf(spring);
    const toEnd = Array.from({ length: yearsLeft(year) }, () => rounds).flat();
    const sectionOf = new Map(strength.map((s) => [s.runner.memberId, s.no]));
    return {
      isLastYear: isLastSpring(year),
      now: strength.map(({ no, runner }) => ({ no, ...runner, leaves: leaves(byId(members, runner.memberId)) })),
      members: members.map((m) => {
        const grown = byId(stays, m.id);
        return { memberId: m.id, grade: m.grade, leaves: leaves(m), at: sectionOf.get(m.id) || null, now: fitsOf(m), next: grown ? fitsOf(grown) : null };
      }),
      candidates: comers.map(({ index, now, next, end }, i) => ({
        index,
        next: fitsOf(next),
        grown: shown(Dopa.member.total(end)),
        spread: viewSpread(now, candidates[i].read, toEnd),
      })),
    };
  };

  // いちばん速い並び（1区から順に、人か null）。区間の数に足りなければ、能力0の人を足して並べ、その人の区間を null（抜け）にする
  function lineUp(team) {
    const missing = Math.max(0, sectionsOf().length - team.length);
    const nobody = Array.from({ length: missing }, (_, i) => ({ id: 'nobody' + i, abilities: Dopa.member.perAbility(() => 0) }));
    return Dopa.race.fastestRunners([...team, ...nobody]).map((id) => byId(team, id) || null);
  }

  // 候補 picks（番号の配列）を取ったときの、見込みの正月の並びと、次のおすすめ（Dopa.engine.recruitBoard）
  advice.recruitBoard = function (spring, picks) {
    const { stays, comers } = peopleOf(spring);
    const isPicked = (c) => picks.includes(c.index);
    const team = [...stays, ...comers.filter(isPicked).map((c) => c.next)];
    const next = viewNext(spring, stays, team);
    const left = picks.length < Dopa.config.recruit.pick ? comers.filter((c) => !isPicked(c)) : [];
    return { next, suggest: left.length ? suggestOne(spring, stays, team, next, left) : null };
  };

  // 見込みの正月の並び（recruitBoard の next）。team は stays（いまの部員のうち、まだいる人）に、取った候補を足したもの
  function viewNext({ members, year }, stays, team) {
    const today = Dopa.race.fastestRunners(members).map((id) => byId(members, id));
    return lineUp(team).map((person, i) => {
      const section = sectionsOf()[i];
      if (!person) return { no: section.no, id: null, isNew: false, value: null, rank: null, down: false };
      const cell = shown(Dopa.member.fit(person, section));
      const isGone = !isLastSpring(year) && leaves(today[i]); // いま走る人が4年で、来年いない
      return { no: section.no, id: person.id, isNew: !byId(stays, person.id), ...cell, down: isGone && cell.value < shown(Dopa.member.fit(today[i], section)).value };
    });
  }

  // 残りの候補 left から、足すと並びの合計の秒がいちばん縮む1人（同じなら、契約の終わりの見込みが高いほう、番号の小さいほう）。next：いまの team の表。
  // だれを足しても、1秒も縮まないか、表の数がよくならなければ、並びに入らない人の中で、契約の終わりの見込みがいちばん高い人
  function suggestOne(spring, stays, team, next, left) {
    const { addCosts, emptyBest, round } = Dopa.util;
    const costsOf = (person) => sectionsOf().map((s) => -s.secPerPoint * Dopa.member.fit(person, s));
    const settled = team.reduce((best, p) => addCosts(best, costsOf(p)), emptyBest(sectionsOf().length));
    // 合計は、置けるだけ置いたものがいちばん小さい（どの区間の秒も負なので）。だれもいない区間は 0 と数える
    const before = Math.min(...settled);
    const gainOf = (c) => round(before - Math.min(...addCosts(settled, costsOf(c.next))), 6); // 小数の誤差を落とす
    const rows = left.map((c) => ({ c, end: Dopa.member.total(c.end), gain: gainOf(c) })).sort((a, b) => b.gain - a.gain || b.end - a.end || a.c.index - b.c.index);

    const [best] = rows;
    const sec = Math.round(best.gain);
    const reason = sec > 0 && reasonFor(next, viewNext(spring, stays, [...team, best.c.next]), best.c.next.id);
    if (reason) return { index: best.c.index, reason, sec };
    const bench = rows.filter(({ c }) => !lineUp([...team, c.next]).some((p) => p && p.id === c.next.id));
    const { c } = (bench.length ? bench : rows).reduce((a, b) => (b.end > a.end || (b.end === a.end && b.c.index < a.c.index) ? b : a));
    return { index: c.index, reason: { key: isLastSpring(spring.year) ? 'bench' : 'grow', section: null }, sec: 0 };
  }

  // すすめる理由。before・after は、その人（id）を足す前と後の表。表の数で確かめられることだけを言う：
  // その人が走る区間の「抜け」が埋まるか、数が上がれば、その区間。入ったことで前の走者がほかの区間へ動いて、そちらがよくなったのなら、
  // よくなった区間（埋まった「抜け」、なければ数の上がりが秒でいちばん大きい所）。どこもよくならなければ null
  function reasonFor(before, after, id) {
    const better = after
      .map((cell, i) => ({ i, isOwn: cell.id === id, isFilled: before[i].id === null && cell.id !== null, sec: sectionsOf()[i].secPerPoint * (cell.value - before[i].value) }))
      .filter((x) => x.isFilled || (before[x.i].id !== null && x.sec > 0));
    if (!better.length) return null;
    const { i, isFilled } = better.reduce((a, b) => ((b.isOwn - a.isOwn || (!a.isOwn && (b.isFilled - a.isFilled || b.sec - a.sec))) > 0 ? b : a));
    return { key: isFilled ? 'empty' : before[i].down ? 'leave' : 'faster', section: Dopa.member.viewSection(sectionsOf()[i]) };
  }

  // =========================================================================
  // 練習
  // =========================================================================

  // 1回の練習で、並び（runners：1区から順に部員の id）の区間が何秒速くなる見込みか [sec × 8]（0以上の整数）。people は人の一覧
  advice.spinSections = function (people, runners, round) {
    const gains = new Map(people.filter((p) => runners.includes(p.id)).map((p) => [p.id, Dopa.train.expectedGains(p, round)]));
    return Dopa.config.race.sections.map((s, i) => Math.round(s.secPerPoint * Dopa.member.fit({ abilities: gains.get(runners[i]) }, s)));
  };
  advice.sumOf = (secs) => secs.reduce((a, b) => a + b, 0);

  // 練習の選択肢（options：[{ key, round, boosts: 倍率が付いて伸びる能力の key }]）→ 同じ順に [{ sec, sections, order, best, reason }]。
  // strength：いまの部員の戦力（race.viewStrength）。並びはその runner。比べるのは、見せる整数の秒
  advice.spinChoices = function ({ people, strength, options }) {
    const { cards, closeShare } = Dopa.config.train.advice;
    const runners = strength.map((s) => s.runner.memberId);
    const rows = options.map((option, i) => {
      const sections = advice.spinSections(people, runners, option.round);
      return { option, i, sections, sec: advice.sumOf(sections) };
    });
    const order = rows.slice().sort((a, b) => b.sec - a.sec || a.i - b.i).slice(0, cards);

    // いちばん弱い区間（弱点のうち、伸びしろがいちばん大きい所。なければ null）
    const weakest = strength.filter((s) => s.weak).reduce((top, s) => (top && top.gain >= s.gain ? top : s), null);
    const at = weakest ? weakest.no - 1 : -1;
    // 1つ目と2つ目の差が小さければ、いちばん弱い区間の秒が大きいほうを先に
    const [first, second] = order;
    if (weakest && second && first.sec - second.sec <= first.sec * closeShare && second.sections[at] > first.sections[at]) order.splice(0, 2, second, first);

    // 理由：伸ばす能力がいちばん弱い区間に効いて、そこが速くなるなら weak。ほかは fast（入れ替わるのは弱い区間に効くときだけなので、いちばん速い）
    const helps = (row) => weakest && row.sections[at] > 0 && Dopa.config.race.sections[at].weights.some((w) => row.option.boosts.includes(w.ability));
    const { no, name, short } = weakest || {};
    const reasonOf = (row) => (helps(row) ? { key: 'weak', section: { no, name, short } } : { key: 'fast', section: null });
    return rows.map((row) => {
      const place = order.indexOf(row) + 1;
      return { sec: row.sec, sections: row.sections, order: place || null, best: place === 1, reason: place === 1 ? reasonOf(row) : null };
    });
  };

  // 練習を1回したあとの、並びのままの区間ごとの結果（view.train.last の sections）。before・after は部員の一覧（同じ順）
  advice.spinResult = function (before, after, runners) {
    return Dopa.config.race.sections.map((section, i) => {
      const at = before.findIndex((m) => m.id === runners[i]);
      const [from, to] = [before[at], after[at]].map((m) => Dopa.member.fit(m, section));
      return { no: section.no, memberId: runners[i], before: shown(from), ...shown(to), sec: Math.round(section.secPerPoint * (to - from)) };
    });
  };

  Dopa.advice = advice;
})(typeof globalThis !== 'undefined' ? globalThis : this);
