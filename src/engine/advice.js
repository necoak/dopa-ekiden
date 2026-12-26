'use strict';
// 選びの材料：勧誘の表と、練習（個人メニュー・行き先）の見込みとおすすめ（企画書3節「選び方」、docs/api.md 11.5節・11.6節）。Dopa.advice。
// 使うのは、画面に見えている値と config だけ。候補は view の形で受け取る（見せていない能力と素質が、おすすめと見込みに混ざらないように）。
//
// ここで「人」と言うのは、見込みを出すための形 { id, abilities, rest, paceTimes, menuTimes }。
// paceTimes は素質の倍率（開く前は、見立ての期待値）、menuTimes は個人メニューの倍率（能力ごと。はじめは、メニューなし）。
// 「回」（round）は、練習1回の { times: 能力ごとの倍率, rolls: 役ごとの確率と伸び }。どこで何をするかは、呼ぶ側が決める（倍率はここで持たない）。

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const advice = {};

  const shown = (value) => ({ value: Dopa.util.show(value), rank: Dopa.util.rankOf(value) });
  // 秒に丸める（−0 は 0 に）
  const toSec = (value) => Math.round(value) + 0;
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
    return { id: m.id, abilities: m.abilities, rest: m.rest, paceTimes, menuTimes: Dopa.train.menuTimes(null) };
  };

  // 候補（view の形）→ 人。能力は、向く区間から分かる型の選手で、総合が見えている数のもの
  advice.fromCandidate = function (c) {
    return { id: c.id, abilities: Dopa.member.typical(Dopa.member.typeOfSections(c.sections), c.total), rest: 0, paceTimes: advice.paceTimes(c), menuTimes: Dopa.train.menuTimes(null) };
  };

  // 個人メニュー（めざす区間の番号か null）を決めた人
  advice.withMenu = (person, no) => ({ ...person, menuTimes: Dopa.train.menuTimes(no) });

  // 練習を続けたあとの人（休んでいる人は、その回だけ伸びない）。keys：伸ばす能力（読むものだけでよければ、減らせる）
  const everyKey = () => Dopa.config.member.abilities.map((a) => a.key);
  advice.grow = (person, rounds, keys = everyKey()) =>
    rounds.reduce((now, round) => {
      const abilities = { ...now.abilities };
      for (const key of keys) abilities[key] += Dopa.train.expectedGain(now, round, key);
      return { ...now, abilities, rest: Math.max(0, now.rest - 1) };
    }, person);

  // 区間ごとの、「その区間のメニューで育てたら」の、その区間の適性。spans：回の一覧を、見たい時期ごとに区切ったもの → 時期ごとの [適性 × 8]
  function fitsByMenu(person, spans) {
    const rows = sectionsOf().map((section) => {
      const keys = section.weights.map((w) => w.ability);
      let now = advice.withMenu(person, section.no);
      return spans.map((rounds) => {
        now = advice.grow(now, rounds, keys);
        return Dopa.member.fit(now, section);
      });
    });
    return spans.map((_, i) => rows.map((row) => row[i]));
  }

  // =========================================================================
  // 勧誘の表（docs/api.md 11.5節「勧誘の表（T-648）」）。
  // spring：この春のこと { members：いまの部員（state の形）, candidates：view.recruit.candidates, year：何年目か, rounds：1年ぶんの練習の回 }
  // =========================================================================

  const sectionsOf = () => Dopa.config.race.sections;
  const byId = (list, id) => list.find((p) => p.id === id);
  const fitsOf = (person) => Dopa.race.fitsOf(person).map(shown);

  // 契約の最後の正月まで、あと何年ぶん練習するか（今年も入れる）
  const yearsLeft = (year) => Dopa.config.contract.years - year + 1;
  const isLastSpring = (year) => yearsLeft(year) === 1;
  // 来年いない人（4年）
  const leaves = (m) => m.grade === Dopa.config.member.grades;

  // 見込みの正月（来年。契約の最後の年は、今年）まで伸ばした人たち → { stays: いまの部員のうち、まだいる人の sheet, comers: [{ index, now, next, end }] }。
  // sheet は { id, total, fits }：fits は区間ごとに「その区間のメニューで育てたら」の適性、total は総合（適性が同じときの順だけに使う）。
  // comers は候補（now：いまの人、next：見込みの正月の sheet、end：契約の最後の正月の総合）。来年の新入生は数えない。
  // 候補の総合は、next の適性がいちばん高い区間のメニューで育てたとき（now に、そのメニューを入れておく。1つか2つの能力が先に100に届くぶん、メニューなしより低い）
  function peopleOf({ members, candidates, year, rounds }) {
    const repeat = (years) => Array.from({ length: years }, () => rounds).flat();
    const toNext = isLastSpring(year) ? 1 : 2;
    const toFits = (person) => fitsByMenu(person, [repeat(toNext)])[0];
    const stays = members.filter((m) => isLastSpring(year) || !leaves(m)).map((m) => {
      const person = advice.fromMember(m, 0);
      return { id: m.id, total: Dopa.member.total(advice.grow(person, repeat(toNext))), fits: toFits(person) };
    });
    const comers = candidates.map((c) => {
      const person = advice.fromCandidate(c);
      const fits = toFits(person);
      const now = advice.withMenu(person, sectionsOf()[fits.indexOf(Math.max(...fits))].no);
      const grown = advice.grow(now, repeat(toNext));
      return {
        index: c.index, now, next: { id: c.id, total: Dopa.member.total(grown), fits },
        end: Dopa.member.total(advice.grow(grown, repeat(yearsLeft(year) - toNext))),
      };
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

  // 部員 × 1〜8区の、いまの適性（勧誘の表と、練習の表）。strength：いまの部員の戦力（race.viewStrength）
  advice.memberGrid = function (members, strength) {
    const sectionOf = new Map(strength.map((s) => [s.runner.memberId, s.no]));
    return members.map((m) => ({ memberId: m.id, grade: m.grade, leaves: leaves(m), at: sectionOf.get(m.id) || null, now: fitsOf(m) }));
  };

  // 部員と候補 × 1〜8区の表のうち、選んでも変わらないもの（view.recruit.grid）。strength：いまの部員の戦力（race.viewStrength）
  advice.recruitGrid = function (spring, strength) {
    const { members, candidates, year, rounds } = spring;
    const { stays, comers } = peopleOf(spring);
    const viewFits = (sheet) => sheet.fits.map(shown);
    const toEnd = Array.from({ length: yearsLeft(year) }, () => rounds).flat();
    return {
      isLastYear: isLastSpring(year),
      now: strength.map(({ no, runner }) => ({ no, ...runner, leaves: leaves(byId(members, runner.memberId)) })),
      members: advice.memberGrid(members, strength).map((row) => {
        const sheet = byId(stays, row.memberId);
        return { ...row, next: sheet ? viewFits(sheet) : null };
      }),
      candidates: comers.map(({ index, now, next, end }, i) => ({
        index,
        next: viewFits(next),
        grown: shown(end),
        spread: viewSpread(now, candidates[i].read, toEnd),
      })),
    };
  };

  // いちばん速い並び（1区から順に、sheet か null）。区間の数に足りなければ、適性0の人を足して並べ、その人の区間を null（抜け）にする
  function lineUp(team) {
    const missing = Math.max(0, sectionsOf().length - team.length);
    const nobody = Array.from({ length: missing }, (_, i) => ({ id: 'nobody' + i, total: 0, fits: sectionsOf().map(() => 0) }));
    return Dopa.race.fastestSheets([...team, ...nobody]).map((id) => byId(team, id) || null);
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

  // 見込みの正月の並び（recruitBoard の next）。team は stays（いまの部員のうち、まだいる人の sheet）に、取った候補を足したもの
  function viewNext({ members, year }, stays, team) {
    const today = Dopa.race.fastestRunners(members).map((id) => byId(members, id));
    return lineUp(team).map((sheet, i) => {
      const section = sectionsOf()[i];
      if (!sheet) return { no: section.no, id: null, isNew: false, value: null, rank: null, down: false };
      const cell = shown(sheet.fits[i]);
      const isGone = !isLastSpring(year) && leaves(today[i]); // いま走る人が4年で、来年いない
      return { no: section.no, id: sheet.id, isNew: !byId(stays, sheet.id), ...cell, down: isGone && cell.value < shown(Dopa.member.fit(today[i], section)).value };
    });
  }

  // 残りの候補 left から、足すと並びの合計の秒がいちばん縮む1人（同じなら、契約の終わりの見込みが高いほう、番号の小さいほう）。next：いまの team の表。
  // だれを足しても、1秒も縮まないか、表の数がよくならなければ、並びに入らない人の中で、契約の終わりの見込みがいちばん高い人
  function suggestOne(spring, stays, team, next, left) {
    const { addCosts, emptyBest, round } = Dopa.util;
    const costsOf = (sheet) => sectionsOf().map((s, i) => -s.secPerPoint * sheet.fits[i]);
    const settled = team.reduce((best, p) => addCosts(best, costsOf(p)), emptyBest(sectionsOf().length));
    // 合計は、置けるだけ置いたものがいちばん小さい（どの区間の秒も負なので）。だれもいない区間は 0 と数える
    const before = Math.min(...settled);
    const gainOf = (c) => round(before - Math.min(...addCosts(settled, costsOf(c.next))), 6); // 小数の誤差を落とす
    const rows = left.map((c) => ({ c, end: c.end, gain: gainOf(c) })).sort((a, b) => b.gain - a.gain || b.end - a.end || a.c.index - b.c.index);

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
  // 練習（docs/api.md 11.6節）。
  // camp：いまの練習のこと { members：部員（state の形）, people：同じ順の人（メニューなし）, strength：いまの戦力（race.viewStrength。並びはその runner）,
  //   next：来年1年ぶんの回（契約の最後の年は null） }
  // menus：部員の id → めざす区間の番号（書いていない人は、メニューなし）
  // =========================================================================

  const menuOf = (menus, id) => (menus[id] === undefined ? null : menus[id]);
  const withMenus = (people, menus) => people.map((p) => advice.withMenu(p, menuOf(menus, p.id)));
  const runnersOf = (camp) => camp.strength.map((s) => s.runner.memberId);
  advice.sumOf = (secs) => secs.reduce((a, b) => a + b, 0);

  // young（人）を sections（区間）に1人ずつ割り当てて、gainOf(人の番号, 区間の番号) の合計をいちばん大きくする → Map(人の id → 区間)。
  // できるだけ多く埋める。同じなら、先の人が番号の小さい区間（その順に試して、最初に見つけたものを残す）
  function assign(young, sections, gainOf) {
    const size = Math.min(young.length, sections.length);
    let best = null;
    const search = (at, taken, sum) => {
      const count = taken.filter((k) => k !== null).length;
      if (count + young.length - at < size) return;
      if (at === young.length) {
        const total = Dopa.util.round(sum, 6); // 足す順による小数の誤差を落とす
        if (!best || total > best.total) best = { total, taken };
        return;
      }
      sections.forEach((_, k) => {
        if (!taken.includes(k)) search(at + 1, [...taken, k], sum + gainOf(at, k));
      });
      search(at + 1, [...taken, null], sum);
    };
    search(0, [], 0);
    return new Map(best.taken.flatMap((k, i) => (k === null ? [] : [[young[i].id, sections[k]]])));
  }

  // おすすめの個人メニュー → [{ no, reason: { key, section } }]（members の順）。rounds：今年の残りの回。
  //   run：いまの並びの8人は、走る区間。next：控えの1〜3年は、4年生がいま走っている区間（来年の正月の見込みの、適性 × 係数の合計がいちばん大きい組）。
  //   near：残りの控えは、いまの走者との秒の差がいちばん小さい区間
  advice.suggestMenus = function (camp, rounds) {
    const { members, people, strength, next } = camp;
    const runners = runnersOf(camp).map((id) => byId(members, id));
    const sections = sectionsOf();
    const isBench = (p) => !runners.some((m) => m.id === p.id);
    const young = next ? people.filter((p) => isBench(p) && !leaves(byId(members, p.id))) : [];
    const leaving = sections.filter((_, i) => leaves(runners[i]));
    const grown = young.map((p) => fitsByMenu(p, [[...rounds, ...(next || [])]])[0]);
    const taken = assign(young, leaving, (i, k) => leaving[k].secPerPoint * grown[i][sections.indexOf(leaving[k])]);
    const nearest = (person) => {
      const lateBy = (i) => Dopa.util.round(sections[i].secPerPoint * (Dopa.member.fit(runners[i], sections[i]) - Dopa.member.fit(person, sections[i])), 6);
      return sections.reduce((top, _, i) => (lateBy(i) < lateBy(top) ? i : top), 0);
    };
    return people.map((p) => {
      const at = strength.findIndex((s) => s.runner.memberId === p.id);
      const [key, section] = at >= 0 ? ['run', sections[at]] : taken.has(p.id) ? ['next', taken.get(p.id)] : ['near', sections[nearest(p)]];
      return { no: section.no, reason: { key, section: Dopa.member.viewSection(section) } };
    });
  };

  // 1回の練習で、並び（runners：1区から順に部員の id）の区間が何秒速くなる見込みか [sec × 8]（0以上の整数）。people は人の一覧
  advice.spinSections = (people, runners, round) =>
    sectionsOf().map((s, i) => {
      const person = byId(people, runners[i]);
      const gains = Object.fromEntries(s.weights.map((w) => [w.ability, Dopa.train.expectedGain(person, round, w.ability)]));
      return toSec(s.secPerPoint * Dopa.member.fit({ abilities: gains }, s));
    });

  // 次の1回の行き先の選択肢 → 同じ順に [{ sec, sections, order, best, reason }]。比べるのは、見せる整数の秒。
  // options：[{ round, boosts：とくに伸ばす能力の key, card：札の組（同じ組からは、sec の大きい1つだけ。札にしないなら null）, isHome：自校か }]。
  // 札が1枚もなければ（春と秋）、先頭が best で、順と理由はない
  advice.spinChoices = function (camp, menus, options) {
    const { closeShare } = Dopa.config.train.advice;
    const people = withMenus(camp.people, menus);
    const rows = options.map((option, i) => {
      const sections = advice.spinSections(people, runnersOf(camp), option.round);
      return { option, i, sections, sec: advice.sumOf(sections) };
    });
    const sorted = rows.filter((r) => r.option.card !== null).sort((a, b) => b.sec - a.sec || a.i - b.i);
    const order = sorted.filter((row, n) => sorted.findIndex((r) => r.option.card === row.option.card) === n);

    // いちばん補強したい区間（弱点のうち、伸びしろがいちばん大きい所。なければ null）
    const weakest = camp.strength.filter((s) => s.weak).reduce((top, s) => (top && top.gain >= s.gain ? top : s), null);
    const at = weakest ? weakest.no - 1 : -1;
    // 1つ目と2つ目の差が小さければ、いちばん補強したい区間の秒が大きいほうを先に
    const [first, second] = order;
    const isSwapped = Boolean(weakest && second && first.sec - second.sec <= first.sec * closeShare && second.sections[at] > first.sections[at]);
    if (isSwapped) order.splice(0, 2, second, first);

    // 理由：自校なら home（部費が足りない年）。とくに伸ばす能力が、いちばん補強したい区間に効いて、そこが速くなるか、
    // そこの秒で前に出たものなら weak。ほかは fast（いちばん速い）
    const helps = (row) => weakest && row.sections[at] > 0 && sectionsOf()[at].weights.some((w) => row.option.boosts.includes(w.ability));
    const reasonOf = (row) => {
      if (row.option.isHome) return { key: 'home', section: null };
      return isSwapped || helps(row) ? { key: 'weak', section: Dopa.member.viewSection(sectionsOf()[at]) } : { key: 'fast', section: null };
    };
    return rows.map((row) => {
      const place = order.indexOf(row) + 1;
      const best = order.length ? place === 1 : row.i === 0;
      return { sec: row.sec, sections: row.sections, order: place || null, best, reason: place === 1 ? reasonOf(row) : null };
    });
  };

  // 個人メニュー menus と、今年の残りの回 rounds での、正月の見込み（Dopa.engine.trainBoard の members・team・sec・diffSec）。
  // suggested：おすすめのメニュー（部員の id → 番号）
  advice.outlook = function (camp, menus, suggested, rounds) {
    const { members, people, next } = camp;
    const runners = runnersOf(camp).map((id) => byId(members, id));
    // そのメニューでの正月の、いちばん速い並び。sec：いまの並びの、その区間の走者より何秒速いか
    const teamOf = (chosen) => {
      const grown = withMenus(people, chosen).map((p) => advice.grow(p, rounds));
      return Dopa.race.fastestRunners(grown).map((id, i) => {
        const section = sectionsOf()[i];
        const fit = Dopa.member.fit(byId(grown, id), section);
        return { no: section.no, memberId: id, then: shown(fit), sec: toSec(section.secPerPoint * (fit - Dopa.member.fit(runners[i], section))) };
      });
    };
    const team = teamOf(menus);
    const sec = advice.sumOf(team.map((t) => t.sec));
    const isSuggested = people.every((p) => menuOf(menus, p.id) === suggested[p.id]);
    const best = isSuggested ? sec : advice.sumOf(teamOf(suggested).map((t) => t.sec));
    const runsOf = new Map(team.map((t) => [t.memberId, t.no]));
    return {
      members: people.map((p, i) => {
        const [thens, nexts] = fitsByMenu(p, next && !leaves(members[i]) ? [rounds, next] : [rounds]);
        const options = sectionsOf().map((s, k) => ({ no: s.no, then: shown(thens[k]), next: nexts ? shown(nexts[k]) : null }));
        const no = menuOf(menus, p.id);
        const mine = no === null ? { then: null, next: null } : Dopa.util.clone(options[no - 1]);
        return { memberId: p.id, section: no, then: mine.then, next: mine.next, runs: runsOf.get(p.id) || null, options };
      }),
      team,
      sec,
      diffSec: sec - best,
    };
  };

  // 練習を1回したあとの、見せるための数（view.train.last）。並びは、回す前のまま。
  // after：回したあとの部員、flat：この回だけメニューなしだったら（部員の id → 能力。train.spin の戻り値）、round：回した行き先の回
  // → { sections：区間ごとの前と後, sec：その合計, expected：回す前に見せていた見込み, extraSec：メニューなしより何秒多く速くなったか,
  //     menus：部員の id → { no, before, value, rank, extraSec }（めざす区間の、前と後） }
  advice.spinResult = function (camp, menus, round, { after, flat }) {
    const runners = runnersOf(camp);
    const pairOf = (id) => [camp.members, after].map((list) => byId(list, id));
    const extraOf = (id, section) => toSec(section.secPerPoint * (Dopa.member.fit(byId(after, id), section) - Dopa.member.fit({ abilities: flat[id] }, section)));
    const sections = sectionsOf().map((section, i) => {
      const [from, to] = pairOf(runners[i]).map((m) => Dopa.member.fit(m, section));
      return { no: section.no, memberId: runners[i], before: shown(from), ...shown(to), sec: toSec(section.secPerPoint * (to - from)) };
    });
    const menuRows = Object.entries(menus).map(([id, no]) => {
      const section = sectionsOf().find((s) => s.no === no);
      const [from, to] = pairOf(id).map((m) => Dopa.member.fit(m, section));
      return [id, { no, before: shown(from), ...shown(to), extraSec: extraOf(id, section) }];
    });
    return {
      sections,
      sec: advice.sumOf(sections.map((s) => s.sec)),
      expected: advice.sumOf(advice.spinSections(withMenus(camp.people, menus), runners, round)),
      extraSec: advice.sumOf(sectionsOf().map((section, i) => extraOf(runners[i], section))),
      menus: Object.fromEntries(menuRows),
    };
  };

  // 今年の個人メニューで、走る8人（lineup：1区から順に部員の id）が、メニューなしより何秒速くなったか（区間ごとに四捨五入した合計。負もある）。
  // plain：部員の id → メニューなしで進めていたときの能力。だれもメニューを使っていなければ null
  advice.menuSec = function (members, lineup, plain) {
    const isSame = (m) => everyKey().every((key) => m.abilities[key] === plain[m.id][key]);
    if (members.every(isSame)) return null;
    return advice.sumOf(sectionsOf().map((section, i) => {
      const m = byId(members, lineup[i]);
      return toSec(section.secPerPoint * (Dopa.member.fit(m, section) - Dopa.member.fit({ abilities: plain[m.id] }, section)));
    }));
  };

  Dopa.advice = advice;
})(typeof globalThis !== 'undefined' ? globalThis : this);
