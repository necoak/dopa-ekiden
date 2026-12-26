'use strict';
// 選びの材料：勧誘の3人組の案と、練習の見込み（企画書3節「選び方」、docs/api.md 11.5節「T-639 の決まり」）。Dopa.advice。
// 使うのは、画面に見えている値と config だけ。候補は view の形で受け取る（見せていない能力と素質が、案と見込みに混ざらないように）。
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
  // 勧誘
  // =========================================================================

  // 契約の最後の正月まで、あと何年ぶん練習するか（今年も入れる）
  const yearsLeft = (year) => Dopa.config.contract.years - year + 1;

  // 契約の最後の正月までに、1つの能力（総合も同じ）がどれだけ伸びるかの目安。候補を並べるためのもの（見せる見込みは grow）
  advice.growthLeft = (year, person) => Dopa.config.sim.growthPerYear * yearsLeft(year) * advice.paceTimes(person);
  // 候補の見積もり：目安の伸びを足した総合
  advice.estimate = (year) => (c) => c.total + advice.growthLeft(year, c);

  // 候補を、scores の1つ目の高い順（同じなら2つ目の高い順…）に並べる。最後まで同じなら番号の小さいほう
  advice.ranked = function (candidates, ...scores) {
    const compare = (a, b) => scores.reduce((diff, score) => diff || score(b) - score(a), 0) || a.index - b.index;
    return candidates.slice().sort(compare);
  };

  const suits = (c, no) => c.sections.some((s) => s.no === no);

  // 選び方。recruit は view.recruit の { pick, candidates, weak }、year は何年目か → 候補を、選ぶ順に pick 人
  advice.pickers = {
    // 総合の高い順
    now: ({ pick, candidates }) => advice.ranked(candidates, (c) => c.total).slice(0, pick),
    // 賭けの大きい順。同じ大きさなら、見積もりの高いほう
    gamble: ({ pick, candidates }, year) => advice.ranked(candidates, (c) => c.read.stake.level, advice.estimate(year)).slice(0, pick),
    // 区間（nos）の順に、そこに合う候補から1人ずつ（もう取った人が合っていれば、次の区間へ）。残りは見積もりの高い順。
    // has(候補, 区間の番号)：合うか。省いたら、向く区間を見る
    fill({ pick, candidates }, year, nos, has = suits) {
      const order = advice.ranked(candidates, advice.estimate(year));
      const chosen = [];
      for (const no of nos) {
        const found = chosen.length < pick && !chosen.some((c) => has(c, no)) && order.find((c) => has(c, no));
        if (found) chosen.push(found);
      }
      return [...chosen, ...order.filter((c) => !chosen.includes(c))].slice(0, pick);
    },
  };

  // 「弱い区間を埋める」案 → { picked, reason }。sections は view.recruit.sections。
  // 埋める区間 ＝ 弱点の順に、向く候補がいる最初の所。弱点のどれにもいなければ、残りを伸びしろの大きい順に。
  // 弱点が1つもない春（めったにない）は、いちばん先に見つかった区間を、弱い区間とみなす
  function planFill(recruit, year, sections) {
    const weakNos = recruit.weak.map((s) => s.no);
    const others = sections.filter((s) => !weakNos.includes(s.no)).sort((a, b) => b.gain - a.gain || a.no - b.no).map((s) => s.no);
    const target = [...weakNos, ...others].find((no) => recruit.candidates.some((c) => suits(c, no)));
    const picked = advice.pickers.fill(recruit, year, weakNos.includes(target) ? weakNos : [target]);
    const isFirst = weakNos.length === 0 || target === weakNos[0];
    return { picked, reason: { key: isFirst ? 'fill' : 'fillNext', section: Dopa.member.viewSection(Dopa.config.race.sections[target - 1]) } };
  }

  // 賭けがいちばん大きい1人の、当たりとはずれの、最後の総合。rounds は最後の正月までの回の全部
  function viewSpread(candidate, rounds) {
    const person = advice.fromCandidate(candidate);
    const mean = (odds) => {
      const share = odds.reduce((sum, o) => sum + o.percent, 0);
      return shown(odds.reduce((sum, o) => sum + o.percent * Dopa.member.total(advice.grow({ ...person, paceTimes: timesOf(o.key) }, rounds)), 0) / share);
    };
    const hits = candidate.read.odds.filter((o) => moodOf(o.key) === 'hit');
    const misses = candidate.read.odds.filter((o) => moodOf(o.key) !== 'hit');
    if (!hits.length || !misses.length) return null;
    return { index: candidate.index, hit: mean(hits), miss: mean(misses), percent: hits.reduce((sum, o) => sum + o.percent, 0) };
  }

  // 3人組の案（view.recruit.plans）。先頭がおすすめ。
  // recruit：view.recruit の { pick, candidates, weak }。sections：view.recruit.sections。members：いまの部員（state の形）。
  // year：何年目か。rounds：1年ぶんの練習の回
  advice.recruitPlans = function ({ recruit, sections, members, year, rounds }) {
    const isLastYear = yearsLeft(year) === 1;
    const repeat = (years) => Array.from({ length: years }, () => rounds).flat();

    const wanted = {
      fill: planFill(recruit, year, sections),
      now: { picked: advice.pickers.now(recruit), reason: { key: 'now', section: null } },
      gamble: { picked: advice.pickers.gamble(recruit, year), reason: { key: 'gamble', section: null } },
    };
    const best = isLastYear ? 'now' : 'fill';
    const setOf = (key) => wanted[key].picked.map((c) => c.index).sort((a, b) => a - b).join();
    const keys = [best, ...Object.keys(wanted).filter((key) => key !== best)];
    const plans = keys.filter((key, i) => !keys.slice(0, i).some((other) => setOf(other) === setOf(key))); // 同じ3人は、先のものだけ

    // 来年の正月（最後の年は、今年の正月）まで：いまの部員のうち、まだいる人。来年の新入生は数えない
    const toNext = repeat(isLastYear ? 1 : 2);
    const stays = members.filter((m) => isLastYear || m.grade < Dopa.config.member.grades).map((m) => advice.grow(advice.fromMember(m, 0), toNext));
    const toEnd = repeat(yearsLeft(year));
    const people = new Map(recruit.candidates.map((c) => {
      const person = advice.fromCandidate(c);
      return [c.index, { next: advice.grow(person, toNext), total: Dopa.member.total(advice.grow(person, toEnd)) }];
    }));

    return plans.map((key) => {
      const { picked, reason } = wanted[key];
      const joined = picked.map((c) => people.get(c.index).next);
      const team = [...stays, ...joined];
      const next = Dopa.race.fastestRunners(team)
        .map((id, i) => ({ section: Dopa.config.race.sections[i], person: joined.find((p) => p.id === id) }))
        .filter(({ person }) => person)
        .map(({ section, person }) => ({ no: section.no, id: person.id, ...shown(Dopa.member.fit(person, section)) }));
      const isTarget = (n) => (reason.section && reason.section.no === n.no ? 0 : 1); // 理由の区間が先。ほかは区間の順のまま
      return {
        key,
        picks: picked.map((c) => c.index),
        best: key === best,
        reason,
        next: next.sort((a, b) => isTarget(a) - isTarget(b)),
        grown: shown(Dopa.util.average(picked.map((c) => people.get(c.index).total))),
        spread: key === 'gamble' ? viewSpread(picked[0], toEnd) : null,
      };
    });
  };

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
