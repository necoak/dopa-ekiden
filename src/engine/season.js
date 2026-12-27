'use strict';
// 年の流れ（企画書2・7節）と、画面が読む形（docs/api.md 3〜7節）。Dopa.season。
// 純粋な関数：DOM、localStorage、Date.now()、Math.random() に触らない。数値は config から読む。
// 画面から使う入口は Dopa.engine（engine.js がここの関数を指す）。
//
// state（JSON にできる素の値だけ。画面は読まない。★は view とイベントに出してはいけない値を含む）：
//   {
//     v,                    形の版
//     seed,                 ★ 乱数のシード（32bit の整数）
//     mode, school,         モードの key、{ name, color }
//     prestige,             いまの評判（画面の言葉。0〜100）。年を終えるとき（契約更新の画面を送ったとき）に動く
//     prestigeStart,        契約を始めたときの評判
//     carryBest,            契約の前までの最高順位（なければ null）
//     records,              区間の記録 × 8：{ time, holder: { name, school } } か null（最初の値のまま）。区間新で書き換わる
//     phase, year, exempt,
//     failStreak,           続けて予選会に落ちた数（今年の落選も入れる）。評判で続投した年のあとは 2 以上
//     members,              部員（形は member.js。学年の高い順、同じ学年は id の順）。★ 開く前の1年生の素質（pace）
//     candidates,           ★ 勧誘の候補（recruit のあいだだけ。ほかは null）
//     money, sponsors,      部費（万円の整数）と、スポンサーの社数
//     menus,                個人メニュー：部員の id → めざす区間の番号。自分で替えて残してある人だけ（docs/api.md 11.6節「持ち方と、おすすめ」）
//     train,                { done：今年の練習を終えた回数, base, last：view.train.last の元（中の menus は、部員の id ごと）, teamDelta：チームの平均の delta }。
//                           base は、今年の1回目のあとから { 部員の id: { start：年の始まりの能力, plain：同じ運で、メニューなしで進めていたときの能力 } }。それまでは null
//     qualifier,            今年の予選会 { passed, marginSec }（まだなら null）
//     lastLineup,           直前に終わった年の、正月の並び（1区から順に部員の id）。走らなかった年のあとと、1年目は null
//     lastRanks,            その8人の区間順位（lastLineup と同じ順）。lastLineup が null のときと、版4 から読んだ年は null
//     sky,                  ★ 今年の予報と天候（形は race.js の drawSky。entry に着いてから年が終わるまで。ほかは null）
//     day,                  ★ 今年の大会（形は race.js。entry を決めてから年が終わるまで。ほかは null）
//     history,              終わった年（docs/api.md 7節の Year と、11.7節の prestige・income・spared）
//     alumni,               この契約で卒業した、区間賞のある部員（7節の Alumnus）。名鑑に足すのは契約の終わり（save.js）
//     ending,               終わり方の key（contract に着くまで null）
//   }

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const season = {};

  season.FORMAT = 5; // state の形の版（v）。形を変えたら上げる。save.js が、途中の契約を読めるかどうかを見る

  const copy = (value) => Dopa.util.clone(value);

  // 1度だけ make で作って、あとは同じものを返す
  function once(make) {
    let made = null;
    return () => (made || (made = { value: make() })).value;
  }

  // object に key を足す。lazy なら、読まれたときに1度だけ make で作る
  function put(object, key, make, lazy) {
    if (lazy) Object.defineProperty(object, key, { enumerable: true, get: once(make) });
    else object[key] = make();
  }

  const modeOf = (state) => Dopa.util.find(Dopa.config.modes, state.mode);
  const labelOf = (list, key) => ({ key, label: Dopa.util.find(list, key).label });
  const count = (list, test) => list.filter(test).length;

  // =========================================================================
  // 契約の始まり（docs/api.md 3節）
  // =========================================================================

  // 大学名の「おまかせ」→ { name, color }
  season.suggestSchool = function (seed) {
    const rng = Dopa.rng.stream(seed, 'school');
    return { name: rng.pick(Dopa.names.schools), color: rng.pick(Dopa.config.school.colors).key };
  };

  function cleanSchool(school, seed) {
    const cfg = Dopa.config.school;
    const given = school || {};
    const text = typeof given.name === 'string' ? given.name.trim() : '';
    const name = Array.from(text).slice(0, cfg.nameMaxLength).join('').trim(); // 切った所が空白のこともある
    const color = Dopa.util.find(cfg.colors, given.color) || cfg.colors[0];
    return { name: name || season.suggestSchool(seed).name, color: color.key };
  }

  // options：{ seed, mode, school: { name, color }, carry: { prestige, bestRank, records } }
  season.create = function (options) {
    const opts = options || {};
    const config = Dopa.config;
    const seed = Dopa.rng.toSeed(opts.seed);
    const carry = opts.carry || {};
    const prestige = Dopa.util.clamp(Number(carry.prestige) || 0, config.prestige.range[0], config.prestige.range[1]);
    const state = {
      v: season.FORMAT,
      seed,
      mode: (Dopa.util.find(config.modes, opts.mode) || config.modes[0]).key,
      school: cleanSchool(opts.school, seed),
      prestige,
      prestigeStart: prestige,
      carryBest: carry.bestRank || null,
      records: config.race.sections.map((s, i) => copy((carry.records && carry.records[i]) || null)),
      phase: null,
      year: 0,
      exempt: false,
      failStreak: 0,
      members: Dopa.member.createVeterans(seed),
      candidates: null,
      money: 0,
      sponsors: config.money.sponsor.start,
      menus: {},
      train: null,
      qualifier: null,
      lastLineup: null,
      lastRanks: null,
      sky: null,
      day: null,
      history: [],
      alumni: [],
      ending: null,
    };
    startYear(state, false, Dopa.money.budget(state.sponsors, null, prestige));
    return state;
  };

  // =========================================================================
  // 年の始まりと終わり。
  // ここから下の関数に渡る state は、apply が作った浅い写し。項目を置き換えるだけにし、
  // 中の配列やオブジェクトは書き換えない（渡された state と共有しているため）
  // =========================================================================

  // budget：この春の部費（money.js の Budget）
  function startYear(state, exempt, budget) {
    state.year += 1;
    state.phase = 'recruit';
    state.exempt = exempt;
    state.money += budget.income;
    state.sponsors = budget.sponsors.after;
    state.menus = Object.fromEntries(Object.entries(state.menus).filter(([id]) => state.members.some((m) => m.id === id))); // 卒業した人の分は消える
    state.train = { done: 0, base: null, last: null, teamDelta: Dopa.member.perAbility(() => 0) };
    state.qualifier = null;
    state.sky = null;
    state.day = null;
    state.candidates = Dopa.member.createCandidates({
      seed: state.seed,
      year: state.year,
      mode: modeOf(state),
      prestige: state.prestige,
      members: state.members,
    });
  }

  const isLastGrade = (m) => m.grade === Dopa.config.member.grades;
  const isLastYear = (state) => state.year === Dopa.config.contract.years;

  // =========================================================================
  // 契約の更新（docs/api.md 11.7節）
  // =========================================================================

  // 続けて fails 回落ちて、評判が prestige のとき：続投 'renewed' | 評判で続投 'spared' | 解任 'dismissed'
  function verdictFor(fails, prestige) {
    const { dismissFails, spare } = Dopa.config.contract;
    if (fails < dismissFails) return 'renewed';
    return prestige >= spare.reputation ? 'spared' : 'dismissed';
  }

  // 1年の成績で、契約がどうなるか。now：{ year, failStreak（この年の落選も入れた数）, prestige, sponsors（どちらも、この年のうちの数） }、row：この年の記録
  // → { result：成績の key, verdict（verdictFor のもの。最後の年は 'retired'）, prestige: { before, after }, budget：来年の部費（来年がなければ null） }。
  // 更新の画面も、次の春に実際に動く数も、昔の保存の読み替え（save.js）も、ここから取る
  season.settleYear = function ({ year, failStreak, prestige, sponsors }, row) {
    const { contract, prestige: { range, byYear } } = Dopa.config;
    const result = Dopa.money.resultOf(row);
    const verdict = year === contract.years ? 'retired' : verdictFor(failStreak, prestige);
    const after = Dopa.util.clamp(prestige + byYear[result] - (verdict === 'spared' ? contract.spare.cost : 0), range[0], range[1]);
    const goesOn = verdict === 'renewed' || verdict === 'spared';
    return { result, verdict, prestige: { before: prestige, after }, budget: goesOn ? Dopa.money.budget(sponsors, row, after) : null };
  };
  // 年の記録（docs/api.md 7節の Year）に、契約の更新で決まったことを足す。income は次の春の収入（来年がなければ null）
  season.settledRow = (row, { verdict, prestige, budget }) => ({ ...row, prestige: { ...prestige }, income: budget ? budget.income : null, spared: verdict === 'spared' });

  // 来年の契約の見通し：この年に予選会に落ちたら 'free' 続投 | 'spare' 評判を使って続投 | 'must' 解任。
  // failStreak：この年の前までに、続けて落ちている数。最後の年は、落ちても勇退なので free
  const STAKES = { renewed: 'free', spared: 'spare', dismissed: 'must' };
  function stakeOf(year, failStreak, prestige) {
    const key = year === Dopa.config.contract.years ? 'free' : STAKES[verdictFor(failStreak + 1, prestige)];
    return { key, reputation: prestige };
  }

  const settledNow = (state) => season.settleYear(state, yearRow(state));

  // 終わる年の記録（docs/api.md 7節の Year）
  function yearRow(state) {
    const row = {
      year: state.year,
      exempt: state.exempt,
      qualifier: copy(state.qualifier),
      ran: state.day !== null,
      rank: null,
      outRank: null,
      backRank: null,
      seeded: false,
      won: false,
      prizes: 0,
      records: 0,
      handoffsLost: 0,
    };
    if (!row.ran) return row;
    const runs = Dopa.race.viewRuns(state.day, state.members);
    const legs = Dopa.race.viewLegs(state.day, runs);
    row.rank = runs[runs.length - 1].rankAfter;
    row.outRank = legs.out.rank;
    row.backRank = legs.back.rank;
    row.seeded = Dopa.race.isSeeded(row.rank);
    row.won = row.rank === 1;
    row.prizes = count(runs, (r) => r.isPrize);
    row.records = count(runs, (r) => r.isRecord);
    row.handoffsLost = Dopa.race.viewHandoffsLost(state.day, runs).length;
    return row;
  }

  function toAlumnus(state, m) {
    const total = Dopa.member.total(m);
    return {
      id: m.id,
      name: m.name,
      school: copy(state.school),
      mode: state.mode,
      type: labelOf(Dopa.config.member.types, m.type), // 画面には、向く区間に替えて見せる（member.viewAlumnus）
      total: Dopa.util.show(total),
      rank: Dopa.util.rankOf(total),
      prizes: copy(m.prizes),
    };
  }

  // 終わり方（企画書7節）。解任を名将より先に見る（D-010）。verdict：最後の年の settleYear のもの
  function endingOf(state, verdict) {
    if (verdict === 'dismissed') return 'dismissed';
    return state.history.some((y) => y.won) ? 'legend' : 'retired';
  }

  // 初めての区間賞で、年の終わりに増える本番力（企画書7節「称号」。増えなければ 0）。
  // 今年が初めてで、来年も残る部員だけ（4年生と、契約の最後の年は増えない）
  function nerveGainOf(state, m) {
    const isFirst = m.prizes.length > 0 && m.prizes.every((p) => p.year === state.year);
    return isFirst && !isLastGrade(m) && !isLastYear(state) ? Dopa.config.title.nerveGain : 0;
  }

  // 来年も残る部員の、翌年の春の姿
  function toNextGrade(state, m) {
    const nerve = Dopa.member.clampAbility(m.abilities.nerve + nerveGainOf(state, m));
    return { ...m, grade: m.grade + 1, delta: Dopa.member.perAbility(() => 0), abilities: { ...m.abilities, nerve } };
  }

  // 年を終える：評判が動く → 4年生の卒業 → 契約の終わりか、翌年の春。契約が終わる年は、部員を12人のまま残す
  function finishYear(state, events) {
    const row = yearRow(state);
    const settled = season.settleYear(state, row);
    const { budget } = settled;
    const graduates = state.members.filter(isLastGrade);
    state.history = [...state.history, season.settledRow(row, settled)];
    state.prestige = settled.prestige.after;
    state.lastLineup = state.day ? state.day.lineup : null;
    state.lastRanks = state.day ? Dopa.race.viewRuns(state.day, state.members).map((r) => r.sectionRank) : null;
    state.alumni = [...state.alumni, ...graduates.filter((m) => m.prizes.length > 0).map((m) => toAlumnus(state, m))];
    events.push({ type: 'graduated', members: graduates.map((m) => ({ id: m.id, name: m.name, prizes: m.prizes.length })) });

    if (!budget) {
      state.phase = 'contract';
      state.sky = null;
      state.day = null;
      state.ending = endingOf(state, settled.verdict);
      events.push({ type: 'contractEnded', ending: state.ending, cleared: Dopa.util.find(Dopa.config.contract.endings, state.ending).cleared });
      return;
    }
    // 故障（rest）は持ち越す：秋に故障した部員は、翌年の春の1回が伸びない
    state.members = state.members.filter((m) => !isLastGrade(m)).map((m) => toNextGrade(state, m));
    startYear(state, row.seeded, budget);
    events.push({ type: 'yearStarted', year: state.year, exempt: state.exempt, income: budget.income, money: state.money });
  }

  // =========================================================================
  // 操作（docs/api.md 5節）
  // =========================================================================

  // 見込みを出すための、練習の回（advice.js の round）。place は config.train.places の1つ
  const roundOf = (state, place) => ({
    times: Dopa.train.growthTimes(place),
    rolls: Dopa.train.expectedRolls({ mode: modeOf(state), hugeTimes: place.hugeTimes }),
  });

  // 練習の、いまの回（終わっていれば undefined）が、行き先を選べる時期か
  const isPlaceSeason = (state) => Dopa.config.train.seasons[state.train.done] === Dopa.config.train.placeSeason;

  // 1年ぶんの回（春・夏・秋）。夏は、どこへ行くかまだ分からないので、倍率は合宿（config.train.advice.camps）の平均。
  // 役の確率は自校のもの（合宿も同じ）
  function yearRounds(state) {
    const { places, seasons, placeSeason, advice } = Dopa.config.train;
    const home = roundOf(state, places[0]);
    const camps = places.filter((p) => advice.camps.includes(p.key)).map(Dopa.train.growthTimes);
    const camp = { times: Dopa.member.perAbility((key) => Dopa.util.average(camps.map((times) => times[key]))), rolls: home.rolls };
    return seasons.map((season) => (season === placeSeason ? camp : home));
  }

  const isTrained = (state) => state.train.done >= Dopa.config.train.count;

  // 今年の残りの回。place：次の回の行き先（config.train.places の1つ。まだ選んでいなければ null）
  const roundsLeft = (state, place) => yearRounds(state).slice(state.train.done).map((round, i) => (place && i === 0 ? roundOf(state, place) : round));

  // 練習の見込みの材料（advice.js の camp）
  const campOf = (state) => ({
    members: state.members,
    people: state.members.map((m) => Dopa.advice.fromMember(m, state.train.done)),
    strength: Dopa.race.viewStrength(state.members),
    next: isLastYear(state) ? null : yearRounds(state),
  });

  // いまの回に受ける行き先（config.train.places の順。先頭は、いつも自校）。選べるのは夏だけで、部費の足りるもの
  function openPlaces(state) {
    const { places } = Dopa.config.train;
    return isPlaceSeason(state) ? places.filter((p) => p.cost <= state.money) : places.slice(0, 1);
  }

  // 行き先と個人メニューの操作を断る理由（なければ null）。上から順に見る
  function placeProblem(state, key) {
    const { places } = Dopa.config.train;
    const place = Dopa.util.find(places, key);
    if (!place) return '知らない行き先';
    if (place !== places[0] && !isPlaceSeason(state)) return '行き先を選べるのは夏だけ';
    return place.cost > state.money ? '部費が足りない' : null;
  }
  function menuProblem(state, menus) {
    const isMap = menus !== null && typeof menus === 'object' && !Array.isArray(menus);
    if (!isMap || !Object.keys(menus).every((id) => state.members.some((m) => m.id === id))) return '知らない部員';
    return Object.values(menus).every((no) => Dopa.config.race.sections.some((s) => s.no === no)) ? null : '知らない区間';
  }

  // いまの局面で出せる操作の種類。先頭は、いつも局面か区間が進むもの（終わっていれば []）
  function typesNow(state) {
    switch (state.phase) {
      case 'recruit':
        return ['recruit'];
      case 'train':
        return [isTrained(state) ? 'next' : 'train'];
      case 'qualifier':
        return [state.qualifier ? 'next' : 'qualify'];
      case 'entry':
        return ['enter'];
      case 'race':
        if (Dopa.race.isDone(state.day)) return ['next'];
        return ['run', ...(Dopa.race.dealsLeft(state.day) > 0 ? ['deal'] : []), ...(Dopa.race.swapOptions(state.day, state.members) ? ['swap'] : [])];
      case 'result':
      case 'review':
        return ['next'];
      default:
        return [];
    }
  }

  // 重なりのない size 個の配列か。includes は穴（[0, 1, , ]）も undefined として見つける（every や filter は穴を飛ばす）
  const isSet = (list, size) => Array.isArray(list) && list.length === size && !list.includes(undefined) && new Set(list).size === size;
  const callOf = (action) => (action.call === undefined ? null : action.call);

  // 次の区間の札を配る（引き直しも）
  function deal(state, events) {
    const dealt = Dopa.race.deal(state.day, state.seed, state.year);
    state.day = dealt.day;
    events.push(...dealt.events);
  }

  // 種類ごとの { refuse, act }。refuse(state, action) は断る理由か null。
  // act(state, action, events, brief) は state（浅い写し）の項目を置き換え、events に足す
  const handlers = {
    recruit: {
      refuse(state, action) {
        if (!isSet(action.picks, Dopa.config.recruit.pick)) return '候補をちょうど' + Dopa.config.recruit.pick + '人、重なりなしで選ぶ';
        return action.picks.every((i) => state.candidates.some((c) => c.index === i)) ? null : '知らない候補の番号';
      },
      act(state, action, events) {
        const joined = state.candidates.filter((c) => action.picks.includes(c.index));
        const weak = viewWeak(state);
        events.push({
          type: 'joined',
          members: joined.map((c) => viewRecruit(state, c, weak)),
        });
        state.members = [...state.members, ...joined.map(Dopa.member.join)];
        state.candidates = null;
        state.phase = 'train';
      },
    },

    train: {
      refuse(state, action) {
        const { place, menus = {}, keep = [] } = action;
        const problem = placeProblem(state, place) || menuProblem(state, menus);
        if (problem) return problem;
        return Array.isArray(keep) && isSet(keep, keep.length) && keep.every((id) => Object.hasOwn(menus, id)) ? null : '残すメニューがない';
      },
      // 部費を引く → スピン → 営業なら、部費とスポンサーを足す。keep の人のメニューだけを、次の回にも残す
      act(state, action, events, brief) {
        const { menus = {}, keep = [] } = action;
        const before = teamAbilities(state.members);
        const base = state.train.base || Object.fromEntries(state.members.map((m) => [m.id, { start: m.abilities, plain: m.abilities }]));
        const place = Dopa.util.find(Dopa.config.train.places, action.place);
        const sponsors = Dopa.money.addSponsors(state.sponsors, place.sponsors);
        const spun = Dopa.train.spin({
          seed: state.seed,
          year: state.year,
          index: state.train.done + 1,
          mode: modeOf(state),
          place: place.key,
          sponsored: place.sponsors ? { before: state.sponsors, after: sponsors, income: place.income } : null,
          members: state.members,
          menus,
          plain: Dopa.util.mapValues(base, ({ plain }) => plain),
        });
        const after = teamAbilities(spun.members);
        const secs = brief ? {} : Dopa.advice.spinResult(campOf(state), menus, roundOf(state, place), { after: spun.members, flat: spun.flat });
        state.members = spun.members;
        state.menus = Object.fromEntries(keep.map((id) => [id, menus[id]]));
        state.money += place.income - place.cost;
        state.sponsors = sponsors;
        state.train = {
          done: state.train.done + 1,
          base: Dopa.util.mapValues(base, ({ start }, id) => ({ start, plain: spun.plain[id] })),
          last: { ...spun.result, ...secs },
          teamDelta: Dopa.member.perAbility((key) => Dopa.util.show(after[key]) - Dopa.util.show(before[key])),
        };
        events.push(...spun.events);
      },
    },

    qualify: {
      refuse: () => null,
      act(state, action, events) {
        state.qualifier = Dopa.race.qualify(state);
        state.failStreak = state.qualifier.passed ? 0 : state.failStreak + 1;
        events.push(Object.assign({ type: 'qualified' }, state.qualifier));
      },
    },

    enter: {
      refuse(state, action) {
        const size = Dopa.config.race.sections.length;
        if (!isSet(action.lineup, size)) return '1区から順に、重なりなしで' + size + '人を並べる';
        for (const id of action.lineup) {
          const m = state.members.find((x) => x.id === id);
          if (!m) return '知らない部員';
          if (!Dopa.member.canRun(m)) return '故障で走れない部員';
        }
        return null;
      },
      act(state, action, events) {
        state.day = Dopa.race.start({
          seed: state.seed,
          year: state.year,
          members: state.members,
          lineup: action.lineup,
          records: state.records.map((r) => (r ? r.time : null)),
          weather: { out: state.sky.out.weather, back: state.sky.back.weather },
        });
        state.phase = 'race';
        events.push({ type: 'raceStarted', lineup: action.lineup.slice() }, Dopa.race.weatherEvent(state.day, 'out'));
        deal(state, events);
      },
    },

    run: {
      refuse(state, action) {
        const call = callOf(action);
        return call === null || state.day.hand.includes(call) ? null : '配られていない札';
      },
      act(state, action, events) {
        const ran = Dopa.race.run(state.day, state.members, callOf(action), state.school.name);
        state.day = ran.day;
        events.push(...ran.events);
        // 区間賞は部員に、区間新は記録に残す（この大会の判定に使う記録は day が持っているので、変わらない）
        const { section, memberId, name, time, isPrize, isRecord, weather } = ran.events[0].run;
        if (isPrize) {
          const prize = { year: state.year, section, time, isRecord, weather };
          state.members = state.members.map((m) => (m.id === memberId ? Object.assign({}, m, { prizes: [...m.prizes, prize] }) : m));
        }
        if (isRecord) {
          const record = { time, holder: { name, school: state.school.name } };
          state.records = state.records.map((r, i) => (i === section - 1 ? record : r));
        }
        if (!Dopa.race.isDone(state.day)) deal(state, events);
      },
    },

    // 札の引き直し。局面も区間も進まない
    deal: {
      refuse: () => null,
      act: (state, action, events) => deal(state, events),
    },

    // 朝の入れ替え。局面も区間も進まない
    swap: {
      refuse(state, action) {
        const { sections, bench } = Dopa.race.swapOptions(state.day, state.members);
        if (!sections.includes(action.section)) return 'その日に走る区間ではない';
        const m = state.members.find((x) => x.id === action.memberId);
        if (!m) return '知らない部員';
        if (!Dopa.member.canRun(m)) return '故障で走れない部員';
        return bench.includes(m.id) ? null : 'もう並びに入っている部員';
      },
      act(state, action, events) {
        const swapped = Dopa.race.swap(state.day, state.members, action.section, action.memberId);
        state.day = swapped.day;
        events.push(...swapped.events);
      },
    },

    next: {
      refuse: () => null,
      act(state, action, events) {
        if (state.phase === 'train' && !state.exempt) state.phase = 'qualifier';
        else if (state.phase === 'train' || (state.phase === 'qualifier' && state.qualifier.passed)) {
          state.phase = 'entry';
          state.sky = Dopa.race.drawSky(state.seed, state.year);
        }
        else if (state.phase === 'race') state.phase = 'result';
        else if (state.phase === 'review' || isLastYear(state)) finishYear(state, events); // 最後の年は、更新の画面を通らない
        else state.phase = 'review'; // result か、予選会に落ちた年。評判・部費・部員は、まだ動かない
      },
    },
  };

  // 渡された state は書き換えない。断るときは、渡された state をそのまま返す
  // brief：見せるためだけの計算（練習のあとの区間ごとの秒）を省く。だれも結果を見ない自動プレイ（sim.js）を速くするためのもので、画面は渡さない
  season.apply = function (input, action, { brief = false } = {}) {
    const reject = (reason) => ({ state: input, events: [{ type: 'rejected', reason }] });
    const type = action ? action.type : undefined;
    if (!typesNow(input).includes(type)) return reject('いまは出せない操作');
    const reason = handlers[type].refuse(input, action);
    if (reason) return reject(reason);
    const state = Object.assign({}, input);
    const events = [];
    handlers[type].act(state, action, events, brief);
    return { state, events };
  };

  // list から size 個を選ぶ全部の組（前のものから順）
  function combinations(list, size) {
    if (size === 0) return [[]];
    return list.flatMap((item, i) => combinations(list.slice(i + 1), size - 1).map((rest) => [item, ...rest]));
  }

  // 種類 type の操作の全部
  function actionsOf(state, type) {
    const config = Dopa.config;
    switch (type) {
      case 'recruit':
        return combinations(state.candidates.map((c) => c.index), config.recruit.pick).map((picks) => ({ type, picks }));
      case 'train':
        return openPlaces(state).map((p) => ({ type, place: p.key })); // 個人メニューの組は並べない
      case 'enter':
        return [{ type, lineup: Dopa.race.autoLineup(state.members) }];
      case 'run': {
        return [null, ...state.day.hand].map((call) => ({ type, call }));
      }
      case 'swap': {
        const { sections, bench } = Dopa.race.swapOptions(state.day, state.members);
        return sections.flatMap((section) => bench.map((memberId) => ({ type, section, memberId })));
      }
      default:
        return [{ type }];
    }
  }

  // いま出せる操作。先頭は、何も選ばずに進むときのもの
  season.actions = function (state) {
    return typesNow(state).flatMap((type) => actionsOf(state, type));
  };

  // =========================================================================
  // 画面が読む形（docs/api.md 7節）。返す値は state・config と中身を共有しない
  // =========================================================================

  // 部員全員の、能力ごとの平均（小数のまま）
  function teamAbilities(members) {
    return Dopa.member.perAbility((key) => Dopa.util.average(members.map((m) => m.abilities[key])));
  }

  function viewAbilities(abilities, delta) {
    return Dopa.config.member.abilities.map(({ key, label }) => ({
      key,
      label,
      value: Dopa.util.show(abilities[key]),
      rank: Dopa.util.rankOf(abilities[key]),
      delta: delta[key],
    }));
  }

  // 直前の1回の練習の結果（view.train.last）。まだなら null。members：部員の全員・5つの能力の、画面に出す数の前と後。
  // どちらの数も部員の abilities と delta にあるので、state には足さない。
  // sections・sec・expected・extraSec と、部員ごとの menu（めざす区間の前と後）は、brief で回した state なら null
  function viewLast(state, lazy) {
    if (!state.train.last) return null;
    const { menus = {}, ...rest } = copy(state.train.last);
    const last = { sections: null, sec: null, expected: null, extraSec: null, ...rest };
    const menuFor = (id) => {
      if (!menus[id]) return null;
      const { no, ...row } = menus[id];
      return { section: sectionRef(no), ...row };
    };
    const growthOf = (m) => viewAbilities(m.abilities, m.delta).map(({ key, value, rank, delta }) => ({ key, before: value - delta, value, rank, gain: delta }));
    put(last, 'members', () => state.members.map((m) => ({ memberId: m.id, abilities: growthOf(m), menu: menuFor(m.id) })), lazy);
    return last;
  }

  const sectionRef = (no) => Dopa.member.viewSection(Dopa.config.race.sections.find((s) => s.no === no));

  // いまの弱点。いまいる部員だけで決まる（候補と、まだ見えない値は使わない）
  const viewWeak = (state) => Dopa.race.weakSections(state.members).map(Dopa.member.viewSection);

  // 勧誘のときに見える部員の形（候補の札と、イベント joined）。5つの能力は入れない
  // 素質（pace）は、ここに足さない（docs/api.md 7節「見せてはいけない値」）
  // weak：いまの弱点（viewWeak）
  function viewRecruit(state, m, weak) {
    const total = Dopa.member.total(m);
    const sections = Dopa.member.viewSuits(m.type);
    return {
      id: m.id,
      name: m.name,
      face: Dopa.profiles.face(state.seed, m.id),
      sections,
      marks: copy(weak.filter((w) => sections.some((s) => s.no === w.no))), // 補強の区間（弱点の順）
      read: Dopa.member.viewRead(m.read),
      total: Dopa.util.show(total),
      rank: Dopa.util.rankOf(total),
      like: viewLike(state, m),
    };
  }

  // 得意な天候（docs/api.md 11.5節）。部員も候補も。なければ null
  const viewLike = (state, m) => Dopa.member.viewLike(Dopa.member.likeOf(state.seed, m.id));

  // 去年の正月に走った区間と区間順位（docs/api.md 11.5節「去年の区間」）→ { ran: true, section, rank }。走っていなければ { ran: false }。
  // 1年生と、1年目と、去年の正月に出ていない年は null。rank は、分からなければ（版4 から読んだ年）null
  function viewLastRun(state, m) {
    if (!state.lastLineup || m.grade === 1) return null;
    const at = state.lastLineup.indexOf(m.id);
    if (at < 0) return { ran: false };
    return { ran: true, section: Dopa.member.viewSection(Dopa.config.race.sections[at]), rank: state.lastRanks ? state.lastRanks[at] : null };
  }

  function viewMember(state, m) {
    const total = Dopa.member.total(m);
    const closed = Dopa.member.isPaceHidden(m, state.train.done);
    return {
      id: m.id,
      name: m.name,
      face: Dopa.profiles.face(state.seed, m.id),
      grade: m.grade,
      sections: Dopa.member.viewSuits(m.type),
      pace: closed ? null : Dopa.member.viewPace(m.pace),
      read: closed ? Dopa.member.viewRead(m.read) : null, // 開くまでは、素質の代わりに見立て
      total: Dopa.util.show(total),
      rank: Dopa.util.rankOf(total),
      abilities: viewAbilities(m.abilities, m.delta),
      isNew: m.grade === 1,
      injured: Dopa.member.isInjured(m),
      canRun: !isTrained(state) || Dopa.member.canRun(m), // 秋の練習が終わるまでは、全員が走れる見込み
      prizes: m.prizes.length,
      titles: Dopa.member.titles(m.prizes),
      like: viewLike(state, m),
      last: viewLastRun(state, m),
    };
  }

  // 今年の区間賞の部員（区間の順）。titles は、今年新しく付いた称号
  function viewHonors(state) {
    const isNow = (p) => p.year === state.year;
    const honors = state.members.flatMap((m) =>
      m.prizes.filter(isNow).map(({ section }) => {
        const had = Dopa.member.titles(m.prizes.filter((p) => !isNow(p))).map((t) => t.key);
        const titles = Dopa.member.titles(m.prizes).filter((t) => !had.includes(t.key));
        return { memberId: m.id, name: m.name, section, titles, nerveGain: nerveGainOf(state, m) };
      }));
    return honors.sort((a, b) => a.section - b.section);
  }

  const viewGraduates = (state) => state.members.filter(isLastGrade).map((m) => viewMember(state, m));

  function viewTeam(state) {
    const abilities = teamAbilities(state.members);
    const total = Dopa.member.total({ abilities });
    return { abilities: viewAbilities(abilities, state.train.teamDelta), total: Dopa.util.show(total), rank: Dopa.util.rankOf(total) };
  }

  // 秋に突破する見込み（1〜99 の整数、%）。秋の練習が終わるまでは、次の回を行き先 place（config.train.places の1つ）と個人メニュー menusOf() で、
  // 残りの回を自校で回したとき。終わったら、いまの走れる部員で（place と menusOf は使わない）。勧誘・免除の年・予選会のあとは null
  function viewChance(state, place, menusOf) {
    if (!['train', 'qualifier'].includes(state.phase) || state.qualifier || state.exempt) return null;
    if (isTrained(state)) return Dopa.race.qualifyChance(state.members);
    return Dopa.outlook.chance({ members: state.members, done: state.train.done, mode: modeOf(state), place, menus: menusOf() });
  }

  // いま受ける行き先の1つ（view.train.places）。見込みは、メニューで変わるので board のほうに付ける
  function viewPlace(state, place) {
    const { key, label, name, cost, income, effects, injuryTimes, sponsors } = place;
    return {
      key,
      label,
      name,
      cost,
      income,
      effects: copy(effects),
      injuryTimes,
      jackpot: Math.round(Dopa.train.jackpotProb(place, modeOf(state)) * 100),
      sponsors: Dopa.money.addSponsors(state.sponsors, sponsors) - state.sponsors,
    };
  }

  // この夏に place を選んだら、来年の夏に部費の足りる行き先の key。来年がないときと、もう全部の行き先に部費が足りるときは、見ないので []。来年の春の収入は、いまの評判で、成績は出るだけ（最下位。低めに見る）
  function laterPlaces(state, place) {
    if (!isPlaceSeason(state) || isLastYear(state) || Math.max(...Dopa.config.train.places.map((p) => p.cost)) <= state.money) return [];
    const justRan = { ran: true, rank: Dopa.config.race.rivals.count + 1, seeded: false, won: false };
    const { income } = Dopa.money.budget(Dopa.money.addSponsors(state.sponsors, place.sponsors), justRan, state.prestige);
    const amount = state.money - place.cost + place.income + income;
    return Dopa.config.train.places.filter((p) => p.cost <= amount).map((p) => p.key);
  }

  // いま受ける行き先の、見込みとおすすめの材料（advice.spinChoices の options と places）。
  // 夏の札：合宿のうちの1枚、海外、営業。合宿か海外が払えないときだけ、自校も
  function placeOptions(state) {
    const { places, advice } = Dopa.config.train;
    const open = openPlaces(state);
    const cardOf = (place) => (advice.camps.includes(place.key) ? 'camp' : place.key);
    const cards = (list) => new Set(list.slice(1).map(cardOf));
    const homeCard = isPlaceSeason(state) && cards(open).size < cards(places).size ? places[0].key : null;
    const all = places.map((place) => ({ key: place.key, round: roundOf(state, place) }));
    const options = open.map((place, i) => {
      const times = Dopa.train.growthTimes(place);
      const least = Math.min(...Object.values(times));
      return { ...all[places.indexOf(place)], boosts: Object.keys(times).filter((key) => times[key] > least), card: i === 0 ? homeCard : cardOf(place), isHome: i === 0, later: laterPlaces(state, place) };
    });
    return [options, all];
  }

  // 部員の順に、{ memberId, own：自分で替えて残してあるメニュー（なければ null）, suggested：おすすめ }（view.train.menus）
  function viewMenus(state, camp) {
    const suggested = Dopa.advice.suggestMenus(camp, roundsLeft(state, null));
    return state.members.map((m, i) => ({ memberId: m.id, own: state.menus[m.id] || null, suggested: suggested[i] }));
  }
  // はじめの選び（自分で替えたもの、なければおすすめ）と、全員おすすめ。どちらも 部員の id → 区間の番号
  const firstMenus = (rows) => Object.fromEntries(rows.map((r) => [r.memberId, r.own || r.suggested.no]));
  const suggestedMenus = (rows) => Object.fromEntries(rows.map((r) => [r.memberId, r.suggested.no]));

  // 個人メニュー menus と行き先 key（省いたら、おすすめ）での見込み（docs/api.md 11.6節の Board）。rows は viewMenus の戻り値
  function viewBoard(state, camp, rows, { menus, place: key }, lazy) {
    const open = openPlaces(state);
    const choices = Dopa.advice.spinChoices(camp, menus, ...placeOptions(state));
    const place = key === undefined ? open[choices.findIndex((c) => c.best)] : Dopa.util.find(open, key);
    const outlook = once(() => Dopa.advice.outlook(camp, menus, suggestedMenus(rows), roundsLeft(state, place)));
    const board = { place: place.key, menus: { ...menus } };
    for (const part of ['members', 'team', 'sec', 'diffSec']) put(board, part, () => outlook()[part], lazy);
    board.places = open.map((p, i) => {
      const shown = { key: p.key, ...choices[i] };
      put(shown, 'chance', () => viewChance(state, p, () => menus), lazy);
      return shown;
    });
    return board;
  }

  // 練習の問い合わせ：個人メニュー menus（部員の id → 区間の番号。書いていない人はメニューなし）と行き先 place（省いたら、そのメニューでのおすすめ）での見込み。
  // state は変えない。練習の回が残っていないときと、おかしな値は、画面のまちがいなので例外。
  // lazy：重い項目を、読まれたときに作る（自動プレイ用。season.view と同じ）
  season.trainBoard = function (state, { menus = {}, place } = {}, { lazy = false } = {}) {
    if (state.phase !== 'train' || isTrained(state)) throw new Error('練習の回ではない：' + state.phase);
    const problem = (place === undefined ? null : placeProblem(state, place)) || menuProblem(state, menus);
    if (problem) throw new Error(problem + '：' + JSON.stringify({ menus, place }));
    const camp = campOf(state);
    return viewBoard(state, camp, viewMenus(state, camp), { menus, place }, lazy);
  };

  // 今年の個人メニューで、正月に走った8人が何秒速くなったか（advice.menuSec）。走っていない年と、だれもメニューを使っていない年は null
  season.menuSec = function (state) {
    if (!state.day) return null;
    return Dopa.advice.menuSec(state.members, state.day.lineup, Dopa.util.mapValues(state.train.base, ({ plain }) => plain));
  };

  // 結果の画面の、個人メニューの行（docs/api.md 11.6節「結果の画面」）→ { sec, pick }。だれもメニューを使っていなければ null。
  // めざす区間は、秋の練習のもの。brief で回した state には残っていないので、自分で替えた人の分だけになる
  function viewMenuResult(state, runs) {
    const sec = season.menuSec(state);
    if (sec === null) return null;
    const pick = Dopa.advice.menuPick({
      members: state.members,
      lineup: state.day.lineup,
      ranks: runs.map((r) => r.sectionRank),
      aims: { ...Dopa.util.mapValues(state.train.last.menus || {}, ({ no }) => no), ...state.menus },
      own: Object.keys(state.menus),
      base: state.train.base,
      isOut: (m) => !Dopa.member.canRun(m),
    });
    return { sec, pick };
  }

  // この春に取った3人の、開いた素質（改心したあとなら、いまの素質）
  const viewRookies = (state) =>
    state.members.filter((m) => m.grade === 1).map((m) => ({ memberId: m.id, name: m.name, pace: Dopa.member.viewPace(m.pace), mood: Dopa.member.paceOf(m).mood }));

  // 声の札の数と、速くなった秒の合計（正が速い）。声なしだけなら null
  function viewCallResult(runs) {
    const called = runs.filter((r) => r.callSec !== null);
    return called.length ? { count: called.length, sec: Dopa.advice.sumOf(called.map((r) => -r.callSec)) + 0 } : null;
  }

  // 得意な天候になる見込みが、予報（race.viewForecasts）のどちらかの日にあるか
  function isLit(state, m, forecast) {
    const like = Dopa.member.likeOf(state.seed, m.id);
    return Object.values(forecast).some(({ odds }) => odds.some((o) => o.key === like && o.percent >= Dopa.config.race.likes.litPercent));
  }

  function viewSeason(state) {
    const { seasons } = Dopa.config.train;
    switch (state.phase) {
      case 'recruit':
        return seasons[0];
      case 'train':
        return seasons[Math.min(state.train.done, seasons.length - 1)];
      case 'qualifier':
        return seasons[seasons.length - 1];
      case 'entry':
        return 'winter';
      default:
        return 'newyear';
    }
  }

  // いまの局面の部分
  const parts = {
    recruit(state, lazy) {
      const weak = viewWeak(state);
      const shown = {
        pick: Dopa.config.recruit.pick,
        weak,
        candidates: state.candidates.map((c) => ({ index: c.index, ...viewRecruit(state, c, weak) })),
      };
      put(shown, 'sections', () => Dopa.race.viewStrength(state.members), lazy); // 区間ごとの、いまの部員の戦力
      put(shown, 'grid', () => Dopa.advice.recruitGrid(springOf(state), shown.sections), lazy); // 部員と候補 × 1〜8区の表
      return shown;
    },

    train(state, lazy) {
      const cfg = Dopa.config.train;
      const camp = once(() => campOf(state));
      const at = Math.min(state.train.done, cfg.count - 1);
      const shown = {
        done: isTrained(state),
        index: at + 1,
        count: cfg.count,
        places: isTrained(state) ? [] : openPlaces(state).map((p) => viewPlace(state, p)),
        reels: copy(Dopa.config.member.abilities),
        last: viewLast(state, lazy),
      };
      put(shown, 'sections', () => copy(camp().strength), lazy); // 区間ごとの、いまの部員の戦力
      put(shown, 'grid', () => Dopa.advice.memberGrid(state.members, camp().strength), lazy); // 部員 × 1〜8区の表
      put(shown, 'menus', () => viewMenus(state, camp()), lazy);
      put(shown, 'board', () => (isTrained(state) ? null : viewBoard(state, camp(), shown.menus, { menus: firstMenus(shown.menus) }, lazy)), lazy);
      return shown;
    },

    qualifier(state) {
      const failed = state.qualifier !== null && !state.qualifier.passed;
      return {
        done: state.qualifier !== null,
        runners: Dopa.config.qualifier.runners,
        result: copy(state.qualifier),
        dismissed: failed && settledNow(state).verdict === 'dismissed',
        isLastYear: isLastYear(state),
        graduates: failed ? viewGraduates(state) : null,
        budget: failed ? settledNow(state).budget : null, // 落ちて、来年があるときだけ
      };
    },

    entry(state, lazy) {
      const forecast = Dopa.race.viewForecasts(state.sky);
      const shown = {
        sections: Dopa.race.viewSections(),
        forecast,
        fits: Dopa.race.viewFits(state.members, forecast),
        auto: Dopa.race.autoLineup(state.members),
        unavailable: state.members.filter((m) => !Dopa.member.canRun(m)).map((m) => m.id),
        lit: state.members.filter((m) => Dopa.member.canRun(m) && isLit(state, m, forecast)).map((m) => m.id), // 得意な天候の印を光らせる人
      };
      put(shown, 'best', () => Dopa.race.fastestRunners(state.members.filter(Dopa.member.canRun)), lazy); // いちばん速い並び
      return shown;
    },

    race(state) {
      return Dopa.race.viewRace(state.day, state.members, state.school.name, Dopa.race.rivalFits(state.seed, state.year));
    },

    result(state) {
      const result = Dopa.race.viewResult(state.day, state.members);
      const best = bestRankOf(state);
      const before = [state.carryBest, best].filter((r) => r !== null);
      const runs = Dopa.race.viewRuns(state.day, state.members);
      return Object.assign(result, {
        isLastYear: isLastYear(state),
        newBestRank: before.every((r) => result.rank < r), // 初めて走った年も true
        honors: viewHonors(state),
        graduates: viewGraduates(state),
        budget: settledNow(state).budget,
        menus: viewMenuResult(state, runs),
        rookies: viewRookies(state),
        calls: viewCallResult(runs),
      });
    },

    // 契約の更新（docs/api.md 11.7節）。state の評判・部費・部員は、この画面を送ったときに動く
    review(state) {
      const row = yearRow(state);
      const { result, verdict, prestige, budget } = season.settleYear(state, row);
      const sectionOf = (id) => (state.day ? state.day.lineup.indexOf(id) + 1 || null : null);
      return {
        verdict,
        result,
        rank: row.rank,
        reputation: { before: prestige.before, delta: prestige.after - prestige.before, after: prestige.after }, // delta は実際に動いた数
        budget,
        next: budget && {
          year: state.year + 1,
          left: Dopa.config.contract.years - state.year, // 来年も入れた、残りの年
          exempt: row.seeded, // 来年、予選会が免除か
          leaves: state.members.filter(isLastGrade).map((m) => ({ memberId: m.id, name: m.name, section: sectionOf(m.id) })),
        },
      };
    },

    contract(state) {
      const { endings } = Dopa.config.contract;
      const ending = Dopa.util.find(endings, state.ending);
      const sum = (key) => state.history.reduce((n, y) => n + y[key], 0);
      return {
        ending: ending.key,
        endingLabel: ending.label,
        cleared: ending.cleared,
        years: copy(state.history),
        bestRank: bestRankOf(state),
        wins: count(state.history, (y) => y.won),
        seeds: count(state.history, (y) => y.seeded),
        prizes: sum('prizes'),
        records: sum('records'),
        prestige: { before: state.prestigeStart, delta: state.prestige - state.prestigeStart, after: state.prestige }, // 契約のあいだに動いた数
        alumni: state.alumni.map(Dopa.member.viewAlumnus),
      };
    },
  };

  // 勧誘の表の材料（advice.js の spring）。候補は、画面に見える形で渡す（補強の印は使わないので、空でよい）
  const springOf = (state) => ({
    members: state.members,
    candidates: state.candidates.map((c) => ({ index: c.index, ...viewRecruit(state, c, []) })),
    year: state.year,
    rounds: yearRounds(state),
  });

  // 勧誘の問い合わせ：候補 picks（番号。0〜3人、順は問わない）を取ったときの、来年の並びと、次のおすすめ（docs/api.md 11.5節「勧誘の表」）。
  // state は変えない。勧誘の局面でないときと、おかしな picks は、画面のまちがいなので例外
  season.recruitBoard = function (state, picks) {
    if (state.phase !== 'recruit') throw new Error('勧誘の局面ではない：' + state.phase);
    const isKnown = (i) => state.candidates.some((c) => c.index === i);
    if (!Array.isArray(picks) || picks.length > Dopa.config.recruit.pick || !isSet(picks, picks.length) || !picks.every(isKnown)) {
      throw new Error('おかしな候補の番号：' + JSON.stringify(picks));
    }
    return Dopa.advice.recruitBoard(springOf(state), picks);
  };

  // この契約の、終わった年の最高順位。走っていなければ null
  function bestRankOf(state) {
    const ranks = state.history.filter((y) => y.ran).map((y) => y.rank);
    return ranks.length ? Math.min(...ranks) : null;
  }

  // 来年の契約の見通し（stakeOf の形）。更新の画面では、来年に落ちたらどうなるか。来年がなければ（解任と、契約の終わり）null
  function viewStake(state) {
    if (state.phase === 'contract') return null;
    if (state.phase === 'review') {
      const { budget, prestige } = settledNow(state);
      return budget && stakeOf(state.year + 1, state.failStreak, prestige.after);
    }
    const failedNow = state.qualifier !== null && !state.qualifier.passed;
    return stakeOf(state.year, state.failStreak - (failedNow ? 1 : 0), state.prestige);
  }

  // lazy：重い項目を、読まれたときに作る（中身は同じ）。一部しか読まない自動プレイ（sim.js）を速くするためのもので、画面は渡さない
  season.view = function (state, { lazy = false } = {}) {
    const view = {
      phase: state.phase,
      version: Dopa.config.version,
      raceName: Dopa.config.race.name,
      mode: labelOf(Dopa.config.modes, state.mode),
      school: copy(state.school),
      year: state.year,
      years: Dopa.config.contract.years,
      season: viewSeason(state),
      prestige: state.prestige,
      exempt: state.exempt,
      failStreak: state.failStreak,
      stake: viewStake(state),
      money: { amount: state.money, sponsors: state.sponsors, sponsorsMax: Dopa.config.money.sponsor.range[1] },
    };
    put(view, 'members', () => state.members.map((m) => viewMember(state, m)), lazy);
    put(view, 'team', () => viewTeam(state), lazy);
    put(view, 'history', () => copy(state.history), lazy);
    for (const key of Object.keys(parts)) {
      if (key === state.phase || (key === 'race' && state.phase === 'result')) put(view, key, () => parts[key](state, lazy), lazy);
      else view[key] = null;
    }
    // 練習のあいだは、はじめの選びのメニューで、残りを全部自校で回したとき
    put(view, 'qualifyChance', () => viewChance(state, Dopa.config.train.places[0], () => firstMenus(view.train.menus)), lazy);
    return view;
  };

  // 趣味などのプロフィール（詳細を開いたときだけ読む）→ { hobbies: [文, 文], food, phrase }。知らない id なら null
  season.profile = function (state, id) {
    const known = [...state.members, ...(state.candidates || [])].some((m) => m.id === id);
    return known ? Dopa.profiles.of(state.seed, id) : null;
  };

  Dopa.season = season;
})(typeof globalThis !== 'undefined' ? globalThis : this);
