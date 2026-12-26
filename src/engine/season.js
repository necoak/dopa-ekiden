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
//     prestige, carryBest,  契約を始めたときの名門度と、それまでの最高順位（なければ null）
//     records,              区間の記録 × 8：{ time, holder: { name, school } } か null（最初の値のまま）。区間新で書き換わる
//     phase, year, exempt, failStreak,
//     members,              部員（形は member.js。学年の高い順、同じ学年は id の順）。★ 開く前の1年生の素質（pace）
//     candidates,           ★ 勧誘の候補（recruit のあいだだけ。ほかは null）
//     money, sponsors,      部費（万円の整数）と、スポンサーの社数
//     train,                { done：今年の練習を終えた回数, sold：今年、営業に行った, last：view.train.last, teamDelta：チームの平均の delta }
//     qualifier,            今年の予選会 { passed, marginSec }（まだなら null）
//     lastLineup,           直前に終わった年の、正月の並び（1区から順に部員の id）。走らなかった年のあとと、1年目は null
//     lastRanks,            その8人の区間順位（lastLineup と同じ順）。lastLineup が null のときと、版4 から読んだ年は null
//     sky,                  ★ 今年の予報と天候（形は race.js の drawSky。entry に着いてから年が終わるまで。ほかは null）
//     day,                  ★ 今年の大会（形は race.js。entry を決めてから年が終わるまで。ほかは null）
//     history,              終わった年（docs/api.md 7節の Year）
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
    const state = {
      v: season.FORMAT,
      seed,
      mode: (Dopa.util.find(config.modes, opts.mode) || config.modes[0]).key,
      school: cleanSchool(opts.school, seed),
      prestige: Dopa.util.clamp(Number(carry.prestige) || 0, config.prestige.range[0], config.prestige.range[1]),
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
    startYear(state, false, Dopa.money.budget(state.sponsors, null));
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
    state.train = { done: 0, sold: false, last: null, teamDelta: Dopa.member.perAbility(() => 0) };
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
  const isDismissed = (state) => state.failStreak >= Dopa.config.contract.dismissFails;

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

  // 来年の部費（docs/api.md 11.3節の Budget）。来年がなければ null。row は終わる年の記録（yearRow）。
  // 画面に出す額も、次の春に実際に入る額も、ここから取る
  function nextBudget(state, row) {
    return isLastYear(state) || isDismissed(state) ? null : Dopa.money.budget(state.sponsors, row);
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

  // 終わり方（企画書7節）。解任を名将より先に見る（D-010）
  function endingOf(state) {
    if (isDismissed(state)) return 'dismissed';
    if (state.history.some((y) => y.won)) return 'legend';
    if (state.history.some((y) => y.seeded)) return 'renewal';
    return 'expired';
  }

  // 契約の終わりに1回だけ動く名門度（企画書7節「残るもの」）
  season.prestigeAfter = function (before, ending) {
    const { range, byEnding } = Dopa.config.prestige;
    return Dopa.util.clamp(before + byEnding[ending], range[0], range[1]);
  };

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

  // 年を終える：4年生の卒業 → 契約の判定か、翌年の春。契約が終わる年は、部員を12人のまま残す
  function finishYear(state, events) {
    const row = yearRow(state);
    const budget = nextBudget(state, row);
    const graduates = state.members.filter(isLastGrade);
    state.history = [...state.history, row];
    state.lastLineup = state.day ? state.day.lineup : null;
    state.lastRanks = state.day ? Dopa.race.viewRuns(state.day, state.members).map((r) => r.sectionRank) : null;
    state.alumni = [...state.alumni, ...graduates.filter((m) => m.prizes.length > 0).map((m) => toAlumnus(state, m))];
    events.push({ type: 'graduated', members: graduates.map((m) => ({ id: m.id, name: m.name, prizes: m.prizes.length })) });

    if (!budget) {
      state.phase = 'contract';
      state.sky = null;
      state.day = null;
      state.ending = endingOf(state);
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

  // 1年ぶんの回。どこへ行くかはまだ分からないので、倍率は config.train.advice.basis の平均（役の確率は、basis のどれも同じ）
  function yearRounds(state) {
    const { places, seasons, advice } = Dopa.config.train;
    const rounds = places.filter((p) => advice.basis.includes(p.key)).map((p) => roundOf(state, p));
    const times = Dopa.member.perAbility((key) => Dopa.util.average(rounds.map((r) => r.times[key])));
    return seasons.map(() => ({ times, rolls: rounds[0].rolls }));
  }

  // 練習を1回したあとの秒（view.train.last の sections・sec・expected）。回す前の並びのままで測る。
  // state は回す前のもの、after は回したあとの部員。expected は、回す前に見せていた見込み
  function spinSecs(state, place, after) {
    const runners = Dopa.race.fastestRunners(state.members);
    const people = state.members.map((m) => Dopa.advice.fromMember(m, state.train.done));
    const sections = Dopa.advice.spinResult(state.members, after, runners);
    const { sumOf, spinSections } = Dopa.advice;
    return { sections, sec: sumOf(sections.map((s) => s.sec)), expected: sumOf(spinSections(people, runners, roundOf(state, place))) };
  }

  const isTrained = (state) => state.train.done >= Dopa.config.train.count;

  // 行き先（config.train.places の1つ）を、いま選べない理由。選べるなら null
  function blockedBy(state, place) {
    if (place.perYear !== null && Number(state.train.sold) >= place.perYear) return 'used';
    return place.cost > state.money ? 'money' : null;
  }
  const BLOCKED = { used: '今年はもう行った', money: '部費が足りない' };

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
        const place = Dopa.util.find(Dopa.config.train.places, action.place);
        if (!place) return '知らない行き先';
        const blocked = blockedBy(state, place);
        return blocked && BLOCKED[blocked];
      },
      // 部費を引く → スピン → 営業なら、部費とスポンサーを足す
      act(state, action, events, brief) {
        const before = teamAbilities(state.members);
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
        });
        const after = teamAbilities(spun.members);
        const secs = brief ? {} : spinSecs(state, place, spun.members);
        state.members = spun.members;
        state.money += place.income - place.cost;
        state.sponsors = sponsors;
        state.train = {
          done: state.train.done + 1,
          sold: state.train.sold || place.perYear !== null,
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
        else finishYear(state, events); // result か、予選会に落ちた年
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
        return config.train.places.filter((p) => !blockedBy(state, p)).map((p) => ({ type, place: p.key })); // 自校は、いつも選べる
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
  // sections・sec・expected は、この項目がないころの state や、brief で回した state）なら null
  function viewLast(state, lazy) {
    if (!state.train.last) return null;
    const last = { sections: null, sec: null, expected: null, ...copy(state.train.last) };
    const growthOf = (m) => viewAbilities(m.abilities, m.delta).map(({ key, value, rank, delta }) => ({ key, before: value - delta, value, rank, gain: delta }));
    put(last, 'members', () => state.members.map((m) => ({ memberId: m.id, abilities: growthOf(m) })), lazy);
    return last;
  }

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

  // 秋に突破する見込み（1〜99 の整数、%）。秋の練習が終わるまでは、次の回を place（config.train.places の1つ）、残りの回を自校で回したとき。
  // 終わったら、いまの走れる部員で（place は使わない）。勧誘・免除の年・予選会のあとは null
  function viewChance(state, place) {
    if (!['train', 'qualifier'].includes(state.phase) || state.qualifier || state.exempt) return null;
    if (isTrained(state)) return Dopa.race.qualifyChance(state.members);
    return Dopa.outlook.chance({ members: state.members, done: state.train.done, mode: modeOf(state), place });
  }

  // 行き先（view.train.places）。次の回の見込みと、すすめる順を付ける。strength() は、いまの部員の戦力。
  // 比べるのは、いま選べる行き先だけ。選べないもの（blocked）には、見込みも順もない
  const NO_OUTLOOK = { sec: null, sections: null, order: null, best: false, reason: null };
  function viewPlaces(state, strength, lazy) {
    const { places } = Dopa.config.train;
    const choices = once(() => {
      const open = places.filter((p) => !blockedBy(state, p));
      const rows = Dopa.advice.spinChoices({
        people: state.members.map((m) => Dopa.advice.fromMember(m, state.train.done)),
        strength: strength(),
        options: open.map((p) => ({ key: p.key, round: roundOf(state, p), boosts: p.effects.filter((e) => e.times > 1).map((e) => e.ability) })),
      });
      return new Map(open.map((p, i) => [p.key, rows[i]]));
    });
    return places.map((place) => {
      const shown = viewPlace(state, place, lazy);
      for (const key of Object.keys(NO_OUTLOOK)) put(shown, key, () => (choices().get(place.key) || NO_OUTLOOK)[key], lazy);
      return shown;
    });
  }

  function viewPlace(state, place, lazy) {
    const { key, label, name, cost, income, effects, injuryTimes, sponsors } = place;
    const blocked = blockedBy(state, place);
    const shown = {
      key,
      label,
      name,
      cost,
      income,
      effects: copy(effects),
      injuryTimes,
      jackpot: Math.round(Dopa.train.jackpotProb(place, modeOf(state)) * 100),
      sponsors: Dopa.money.addSponsors(state.sponsors, sponsors) - state.sponsors,
      blocked,
    };
    put(shown, 'chance', () => (blocked ? null : viewChance(state, place)), lazy);
    return shown;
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
      const strength = once(() => Dopa.race.viewStrength(state.members));
      const at = Math.min(state.train.done, cfg.count - 1);
      const shown = {
        done: isTrained(state),
        index: at + 1,
        count: cfg.count,
        places: isTrained(state) ? [] : viewPlaces(state, strength, lazy),
        reels: copy(Dopa.config.member.abilities),
        last: viewLast(state, lazy),
      };
      put(shown, 'sections', strength, lazy); // 区間ごとの、いまの部員の戦力
      return shown;
    },

    qualifier(state) {
      const failed = state.qualifier !== null && !state.qualifier.passed;
      return {
        done: state.qualifier !== null,
        runners: Dopa.config.qualifier.runners,
        result: copy(state.qualifier),
        dismissed: failed && isDismissed(state),
        isLastYear: isLastYear(state),
        graduates: failed ? viewGraduates(state) : null,
        budget: failed ? nextBudget(state, yearRow(state)) : null, // 落ちて、来年があるときだけ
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
      return Object.assign(result, {
        isLastYear: isLastYear(state),
        newBestRank: before.every((r) => result.rank < r), // 初めて走った年も true
        honors: viewHonors(state),
        graduates: viewGraduates(state),
        budget: nextBudget(state, yearRow(state)),
      });
    },

    contract(state) {
      const { endings } = Dopa.config.contract;
      const ending = Dopa.util.find(endings, state.ending);
      const after = season.prestigeAfter(state.prestige, state.ending);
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
        prestige: { before: state.prestige, delta: after - state.prestige, after }, // delta は実際に動いた数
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
      money: { amount: state.money, sponsors: state.sponsors, sponsorsMax: Dopa.config.money.sponsor.range[1] },
    };
    put(view, 'members', () => state.members.map((m) => viewMember(state, m)), lazy);
    put(view, 'team', () => viewTeam(state), lazy);
    put(view, 'history', () => copy(state.history), lazy);
    for (const key of Object.keys(parts)) {
      if (key === state.phase || (key === 'race' && state.phase === 'result')) put(view, key, () => parts[key](state, lazy), lazy);
      else view[key] = null;
    }
    // 練習のあいだは、先頭（自校）の行き先の見込みと同じもの
    put(view, 'qualifyChance', () => (view.train && !view.train.done ? view.train.places[0].chance : viewChance(state)), lazy);
    return view;
  };

  // 趣味などのプロフィール（詳細を開いたときだけ読む）→ { hobbies: [文, 文], food, phrase }。知らない id なら null
  season.profile = function (state, id) {
    const known = [...state.members, ...(state.candidates || [])].some((m) => m.id === id);
    return known ? Dopa.profiles.of(state.seed, id) : null;
  };

  Dopa.season = season;
})(typeof globalThis !== 'undefined' ? globalThis : this);
