'use strict';
// 毎年の契約更新と、最長10年（docs/api.md 11.7節と「作ってみて決まったこと」、企画書7節、D-061・D-071、backlog T-650 の条件1〜5・8）。
// 年の締め（続投か解任か、評判、スポンサー、来年の部費）は、このファイルで表から数え直す。エンジンの settleYear・money.budget は呼ばない。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadEngineFast } = require('../helpers/engine.js');
const C = require('./spec-calc.js');

const D = loadEngineFast();
const plain = (x) => JSON.parse(JSON.stringify(x));
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const YEARS = 10;
const BY_YEAR = { failed: -8, ran: 1, seeded: 4, top3: 7, won: 12 };
const RESULT_MONEY = { failed: 0, ran: 20, seeded: 40, top3: 60, won: 80 };
const ENDINGS = { legend: ['名将', true], retired: ['勇退', false], dismissed: ['解任', false] };

const resultKey = (ran, rank) => (!ran ? 'failed' : rank === 1 ? 'won' : rank <= 3 ? 'top3' : rank <= 8 ? 'seeded' : 'ran');
// 来年（か今年）落ちたら、どうなるか。fails：いま続けて落ちている数
const stakeKey = (year, fails, reputation) => (year === YEARS || fails + 1 < 2 ? 'free' : reputation >= 40 ? 'spare' : 'must');

// 年の締め。before：{ year, fails, reputation, sponsors }
function settle({ year, fails, reputation, sponsors }, ran, rank) {
  const result = resultKey(ran, rank);
  const verdict = year === YEARS ? 'retired' : fails >= 2 ? (reputation >= 40 ? 'spared' : 'dismissed') : 'renewed';
  const after = clamp(reputation + BY_YEAR[result] - (verdict === 'spared' ? 20 : 0), 0, 100);
  const change = result === 'failed' ? -1 : (result === 'ran' ? 0 : 1) + (result === 'won' ? 1 : 0);
  const companies = clamp(sponsors + change, 0, 5);
  const goesOn = verdict === 'renewed' || verdict === 'spared';
  const items = [
    ['base', '大学から', 100],
    ['reputation', '評判', Math.floor(after * 0.5)],
    ['result', '今年の成績', RESULT_MONEY[result]],
    ['sponsor', 'スポンサー', 20 * companies],
  ].map(([key, label, amount]) => ({ key, label, amount }));
  const budget = goesOn ? { income: items.reduce((n, i) => n + i.amount, 0), items, sponsors: { before: sponsors, after: companies, max: 5 } } : null;
  return { result, verdict, after, companies, budget, goesOn };
}

// 年ごとの結果を指定できるエンジン。W：勝つ（ライバルを最弱に）、F：予選会で落ちる、L：走って最下位近く、T：そのまま
const Z = loadEngineFast();
const usual = { line: Z.config.qualifier.line, weakest: Z.config.race.rivals.weakest };
function setPlan(kind) {
  Z.config.qualifier.line = kind === 'F' ? 1000 : kind === 'T' ? usual.line : -1000;
  Z.config.race.rivals.weakest = kind === 'W' ? -1000 : kind === 'L' ? 1000 : usual.weakest;
}

function create(E, seed, carry, mode = 'normal') {
  return E.engine.create({ seed, mode, school: { name: '遠野', color: 'white' }, carry });
}

// 1契約を、年ごとに締めを数え直しながら遊ぶ。plan(year) が年の結果を決める
function career(E, seed, { plan = () => 'T', carry, seen, deep = true } = {}) {
  const rng = E.rng.stream(seed, 'qa-contract');
  let state = create(E, seed, carry, seed % 3 === 0 ? 'easy' : 'normal');
  const start = state.prestige;
  let reputation = start;
  let sponsors = 2; // 企画書7節：はじめ2社
  let fails = 0;
  const rows = [];
  for (let n = 0; state.phase !== 'contract'; n += 1) {
    assert.ok(n < 500, `seed ${seed}：終わらない`);
    const year = state.year;
    const at = `seed ${seed} ${year}年目 ${state.phase}`;
    if (E === Z) setPlan(plan(year));
    assert.ok(year >= 1 && year <= YEARS, at);
    assert.equal(state.prestige, reputation, `${at} 年の途中で評判が動いた`);
    if (deep) {
      const view = E.engine.view(state, { lazy: true });
      assert.equal(view.years, YEARS, at);
      assert.equal(view.prestige, reputation, at);
      // 見通し（今年落ちたらどうなるか）。免除の年と、今年の予選会を通ったあとは free。落ちた直後の予選会の画面は、約束がないので見ない
      const passed = state.exempt || (state.qualifier !== null && state.qualifier.passed);
      if (!(state.qualifier !== null && !state.qualifier.passed)) {
        const key = passed ? 'free' : stakeKey(year, fails, reputation);
        assert.deepStrictEqual(plain(view.stake), { key, reputation }, `${at} 見通し`);
        if (seen) seen[`stake ${key}`] = (seen[`stake ${key}`] || 0) + 1;
      }
      if (view.phase === 'qualifier') assert.equal(view.qualifier.isLastYear, year === YEARS, at);
      if (view.phase === 'result') assert.equal(view.result.isLastYear, year === YEARS, at);
      if (view.phase === 'recruit') assert.equal(view.recruit.grid.isLastYear, year === YEARS, at);
    }
    let action = E.engine.actions(state)[0];
    if (state.phase === 'recruit' || (state.phase === 'train' && action.type === 'train')) action = rng.pick(E.engine.actions(state));
    const out = E.engine.apply(state, action);
    assert.ok(out.state !== state, `${at} 断られた ${JSON.stringify(action)}`);
    const next = out.state;
    if (action.type === 'qualify') fails = next.qualifier.passed ? 0 : fails + 1;
    if (action.type === 'train' && action.place === 'sales') sponsors = clamp(sponsors + 1, 0, 5); // 営業は、その場で1社
    if (next.phase !== 'contract' && !(action.type === 'next' && next.phase === 'recruit')) assert.equal(next.sponsors, sponsors, `${at} 社数`);

    const closes = action.type === 'next' && (state.phase === 'result' || (state.phase === 'qualifier' && !state.qualifier.passed));
    if (!closes) {
      if (next.phase !== 'contract') assert.deepStrictEqual([next.year, next.prestige], [year, reputation], at);
      state = next;
      continue;
    }
    const ran = state.phase === 'result';
    const rank = ran ? E.engine.view(state).result.rank : null;
    const want = settle({ year, fails, reputation, sponsors }, ran, rank);
    const leaving = state.members.filter((m) => m.grade === 4);
    const row = { year, ran, rank, prestige: { before: reputation, after: want.after }, income: want.budget ? want.budget.income : null, spared: want.verdict === 'spared' };
    let ending = null;
    let after = next;
    let events = out.events;

    if (year === YEARS) {
      // 10年目は、更新の画面を通らない
      assert.equal(next.phase, 'contract', `${at} 10年目のあと`);
      ending = [...rows, row].some((r) => r.rank === 1) ? 'legend' : 'retired';
    } else {
      assert.equal(next.phase, 'review', at);
      assert.deepStrictEqual(plain(out.events), [], `${at} review に入る next のイベント`);
      // review のあいだは、評判・部費・部員・history はまだ動かない
      assert.deepStrictEqual(
        plain([next.year, next.prestige, next.money, next.sponsors, next.members, next.history]),
        plain([year, state.prestige, state.money, state.sponsors, state.members, state.history]),
        `${at} review で先に動いた`,
      );
      const view = E.engine.view(next);
      assert.deepStrictEqual(
        plain(view.review),
        {
          verdict: want.verdict,
          result: want.result,
          rank,
          reputation: { before: reputation, delta: want.after - reputation, after: want.after },
          budget: want.budget,
          next: want.goesOn
            ? {
                year: year + 1,
                left: YEARS - year,
                exempt: ran && rank <= 8, // 今年シード権（8位以内）なら、来年は予選会なし（H-031）
                leaves: leaving.map((m) => {
                  const i = ran ? state.day.lineup.indexOf(m.id) : -1;
                  return { memberId: m.id, name: m.name, section: i < 0 ? null : i + 1 };
                }),
              }
            : null,
        },
        `${at} 契約更新`,
      );
      // review の見通しは、来年落ちたら（評判は、動いたあとの数）
      assert.deepStrictEqual(plain(view.stake), want.goesOn ? { key: stakeKey(year + 1, fails, want.after), reputation: want.after } : null, `${at} review の見通し`);
      assert.deepStrictEqual(plain(E.engine.actions(next)), [{ type: 'next' }], at);
      for (const bad of [{ type: 'recruit', picks: [0, 1, 2] }, { type: 'train', place: 'home' }, { type: 'qualify' }]) assert.strictEqual(E.engine.apply(next, bad).state, next, `${at} ${bad.type}`);
      if (seen) seen[`verdict ${want.verdict}`] = (seen[`verdict ${want.verdict}`] || 0) + 1;
      const turned = E.engine.apply(next, { type: 'next' });
      after = turned.state;
      events = turned.events;
      if (!want.goesOn) {
        assert.equal(after.phase, 'contract', `${at} 解任`);
        ending = 'dismissed';
      }
    }
    rows.push(row);
    if (seen) seen[`result ${want.result}`] = (seen[`result ${want.result}`] || 0) + 1;
    assert.ok(events.some((e) => e.type === 'graduated'), `${at} 卒業`);
    assert.equal(after.prestige, want.after, `${at} 評判`);
    const kept = after.history[after.history.length - 1];
    assert.deepStrictEqual(plain([kept.year, kept.prestige, kept.income, kept.spared]), [year, row.prestige, row.income, row.spared], `${at} 年の記録`);
    reputation = want.after;

    if (ending) {
      assert.ok(events.some((e) => e.type === 'contractEnded' && e.ending === ending && e.cleared === ENDINGS[ending][1]), `${at} 終わりのイベント ${JSON.stringify(events.map((e) => e.type))}`);
      const c = E.engine.view(after).contract;
      assert.deepStrictEqual([c.ending, c.endingLabel, c.cleared], [ending, ...ENDINGS[ending]], `${at} 終わり方`);
      assert.deepStrictEqual(plain(c.prestige), { before: start, delta: want.after - start, after: want.after }, at);
      assert.deepStrictEqual(c.years.map((y) => [y.year, y.ran, y.rank]), rows.map((r) => [r.year, r.ran, r.rank]), `${at} 年の一覧`);
      assert.equal(c.wins, rows.filter((r) => r.rank === 1).length, at);
      assert.equal(E.engine.view(after).stake, null, at);
      if (seen) {
        seen[`ending ${ending}`] = (seen[`ending ${ending}`] || 0) + 1;
        if (year === YEARS && !ran && fails >= 2) seen['10年目に続けて落ちても勇退'] = (seen['10年目に続けて落ちても勇退'] || 0) + 1;
        if (ending === 'dismissed' && rows.some((r) => r.rank === 1)) seen['優勝のあとの解任'] = (seen['優勝のあとの解任'] || 0) + 1;
        if (want.after === 0) seen['評判0'] = (seen['評判0'] || 0) + 1;
        if (want.after === 100) seen['評判100'] = (seen['評判100'] || 0) + 1;
      }
      state = after;
      continue;
    }
    // 次の年の春
    sponsors = want.companies;
    assert.equal(after.phase, 'recruit', at);
    assert.equal(after.year, year + 1, at);
    assert.equal(after.exempt, ran && rank <= 8, `${at} 免除`);
    assert.equal(after.money, state.money + want.budget.income, `${at} 画面に出した予算と、春に増える部費`);
    assert.equal(after.sponsors, want.companies, at);
    const started = events.find((e) => e.type === 'yearStarted');
    assert.deepStrictEqual([started.year, started.income, started.money], [year + 1, want.budget.income, after.money], at);
    // 新入生の強さは、その春の評判 ÷ 100 × 8
    if (deep) {
      const base = E.member.createCandidates({ seed: after.seed, year: after.year, mode: E.config.modes.find((m) => m.key === after.mode), prestige: 0, members: after.members });
      after.candidates.forEach((c, i) => {
        for (const a of C.ABILITIES) {
          const diff = c.abilities[a] - base[i].abilities[a];
          if (c.abilities[a] < 100 && base[i].abilities[a] > 1) assert.ok(Math.abs(diff - want.after * 0.08) < 1e-6, `${at} 候補の評判の分 ${diff} ≠ ${want.after * 0.08}`);
        }
      });
    }
    state = after;
  }
  return { state, rows, start };
}

test('T-650 の1〜5：指定した結果で10年まで。続投・評判で続投・解任・名将・勇退、予算・評判・見通し・更新の画面の中身', () => {
  const seen = {};
  const PLANS = [
    () => 'T',
    () => 'W',
    () => 'L',
    (y) => (y <= 5 ? 'W' : 'F'), // 評判を貯めて落ち続ける → 評判で続投 → 解任
    (y) => (y <= 7 ? 'W' : 'F'),
    (y) => (y % 2 ? 'F' : 'L'), // 落ちたのが1年だけなら続投
    (y) => (y >= 9 ? 'F' : y <= 3 ? 'W' : 'L'), // 10年目に続けて落ちる
    (y) => (y === 1 || y === 2 ? 'F' : 'T'), // すぐ解任
    (y) => (y === 2 || y === 3 ? 'F' : 'W'),
  ];
  for (let seed = 1; seed <= 180; seed += 1) {
    const rng = D.rng.stream(seed, 'qa-plan');
    const random = Array.from({ length: YEARS }, () => rng.pick(['W', 'T', 'T', 'L', 'F']));
    career(Z, seed, { plan: seed % 2 ? (y) => random[y - 1] : PLANS[(seed / 2) % PLANS.length], seen });
  }
  setPlan('T');
  console.log(`# ${JSON.stringify(seen)}`);
  for (const key of [
    'verdict renewed', 'verdict spared', 'verdict dismissed', 'ending legend', 'ending retired', 'ending dismissed',
    'result failed', 'result ran', 'result seeded', 'result top3', 'result won', 'stake free', 'stake spare', 'stake must',
    '10年目に続けて落ちても勇退', '優勝のあとの解任', '評判0', '評判100',
  ]) assert.ok(seen[key] > 0, `${key} の場面がない ${JSON.stringify(seen)}`);
});

test('D-071 (1)：評判で続投する線は、落ちる前に画面に出ていた数で40（39は解任、40は続投して20使う）', () => {
  for (const [reputation, verdict, after] of [[39, 'dismissed', 31], [40, 'spared', 12], [41, 'spared', 13], [100, 'spared', 72]]) {
    let state = create(Z, 5);
    setPlan('T');
    while (state.phase !== 'qualifier') state = Z.engine.apply(state, Z.engine.actions(state)[0]).state;
    state = { ...state, prestige: reputation, failStreak: 1 };
    assert.deepStrictEqual(plain(Z.engine.view(state).stake), { key: reputation >= 40 ? 'spare' : 'must', reputation });
    setPlan('F');
    state = Z.engine.apply(state, { type: 'qualify' }).state;
    state = Z.engine.apply(state, { type: 'next' }).state;
    const { review } = Z.engine.view(state);
    assert.deepStrictEqual([review.verdict, review.reputation.after], [verdict, after], `評判${reputation}`);
    assert.equal(review.budget === null, verdict === 'dismissed');
    setPlan('T');
  }
});

test('T-650 の2（予算）：1500契約の全部の年で、更新の画面の予算が、次の春に増える部費と同じ（指定なしで遊ぶ）', () => {
  let years = 0;
  const seen = {};
  for (let seed = 1001; seed <= 2500; seed += 1) {
    const { rows } = career(D, seed, { deep: false, seen });
    years += rows.length;
  }
  console.log(`# 1500契約 ${years}年。${JSON.stringify(seen)}`);
  assert.ok(years > 6000, String(years));
});

test('T-650 の3・7節：評判は次の監督にそのまま引き継ぐ。続けるほど名鑑は40人まで', () => {
  let profile = D.save.emptyProfile();
  let cut = 0;
  let total = 0;
  for (let n = 1; n <= 14; n += 1) {
    setPlan('W');
    const carry = Z.save.carry(plain(profile));
    const { state, start } = career(Z, 700 + n, { plan: (y) => (n % 3 === 0 && y > 4 ? 'F' : 'W'), carry, deep: false });
    assert.equal(start, profile.prestige, `契約${n} の始めの評判`);
    total += state.alumni.length;
    profile = Z.save.settle(profile, state);
    assert.equal(profile.prestige, state.prestige, `契約${n} の終わりの評判`);
    assert.ok(profile.alumni.length <= 40, `契約${n}：名鑑 ${profile.alumni.length}`);
    assert.equal(profile.alumni.length, Math.min(40, total), `契約${n}`);
    cut = Math.max(0, total - 40);
    const read = Z.save.unpack(Z.save.pack({ profile, run: null }));
    assert.deepStrictEqual([read.broken, plain(read.profile)], [false, plain(profile)], `契約${n} の保存`);
  }
  setPlan('T');
  assert.ok(cut > 0, `40人を超える場面がない（${total}人）`);
});

test('T-650 の8：伸びの見積もりは卒業で頭打ち（候補の4年の正月が、10年ぶん伸びる数になっていない）', () => {
  // 1年目の春の候補の grown は、4年ぶん（12回）の練習の数。recruit-grid-spec が数を合わせる。ここは、残り10年と残り4年で同じことを見る
  for (let seed = 1; seed <= 60; seed += 1) {
    const state = create(D, seed);
    const grown = D.engine.view(state).recruit.grid.candidates.map((c) => c.grown.value);
    for (const year of [2, 5, 7]) {
      const later = D.engine.view({ ...state, year }).recruit.grid.candidates.map((c) => c.grown.value);
      assert.deepStrictEqual(later, grown, `seed ${seed}：${year}年目の春と、1年目の春（どちらも卒業まで4年）`);
    }
    // 8年目は、卒業より契約の終わりが先（3年ぶん）
    const short = D.engine.view({ ...state, year: 8 }).recruit.grid.candidates.map((c) => c.grown.value);
    assert.ok(short.every((v, i) => v <= grown[i]) && short.some((v, i) => v < grown[i]), `seed ${seed} 8年目`);
  }
});

// 版4（段2）の途中の契約は、捨てずに10年目まで続けられる（T-650 の7、api.md 11.7節「読み替え」）。
// T-650 の前の版5は、どの端末にもまだない（api.md 11.6節）ので、ここでは見ない。
// 評判は、契約の始まりの値に、終わった年の成績を順に当てて数え直す
function reread(state, where) {
  let reputation = state.prestige;
  for (const row of state.history) reputation = clamp(reputation + BY_YEAR[resultKey(row.ran, row.rank)], 0, 100);
  return reputation;
}

function playOut(state, where) {
  let s = state;
  let reputation = s.prestige;
  for (let n = 0; s.phase !== 'contract'; n += 1) {
    assert.ok(n < 500, where);
    const out = D.engine.apply(s, D.engine.actions(s)[0]);
    assert.ok(out.state !== s, `${where} ${s.phase} ${JSON.stringify(out.events)}`);
    if (s.phase === 'review') reputation = out.state.prestige;
    s = out.state;
    D.engine.view(s, { lazy: true });
  }
  const { ending, years } = D.engine.view(s).contract;
  assert.ok(ending === 'dismissed' || years.length === YEARS, `${where}：${ending} ${years.length}年`);
  return { ending, years: years.length };
}

test('T-650 の7：版4の途中の契約（200通り）が捨てられずに読めて、評判は終わった年の成績から数え直し、10年目まで進む', () => {
  const { format, profile, runs } = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'helpers', 'save-stage2.json'), 'utf8'));
  assert.ok(runs.length >= 200);
  const seen = {};
  runs.forEach((run, i) => {
    assert.equal(run.v, 4);
    const read = D.save.unpack(JSON.stringify({ format, profile, run }));
    assert.equal(read.broken, false, `版4 ${i}`);
    assert.ok(read.run, `版4 ${i}`);
    const reputation = reread(run, `版4 ${i}`);
    assert.deepStrictEqual([read.run.year, read.run.prestige, read.run.members.map((m) => m.id)], [run.year, reputation, run.members.map((m) => m.id)], `版4 ${i}`);
    assert.deepStrictEqual(plain(read.profile), plain(D.save.unpack(JSON.stringify({ format, profile, run: null })).profile), `版4 ${i} の名鑑と記録`);
    const { ending } = playOut(read.run, `版4 ${i}`);
    seen[`${run.year}年目`] = (seen[`${run.year}年目`] || 0) + 1;
    seen[ending] = (seen[ending] || 0) + 1;
  });
  console.log(`# 版4 ${JSON.stringify(seen)}`);
  assert.ok(['1年目', '2年目', '3年目', '4年目', 'retired'].every((k) => seen[k] > 0), JSON.stringify(seen));
});
