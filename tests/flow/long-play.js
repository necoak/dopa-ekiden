'use strict';
// 通しプレイ1万回と保存の往復（持ち主：qa）。docs/backlog.md の T-303、論点 M3-7。ふだんのゲートには入れない。
//
//   node tests/flow/long-play.js                    1万契約（シード1から）
//   node tests/flow/long-play.js --n 300 --from 501  数と最初のシードを変える
//
// 同じ longPlay() の450契約を、long-play.test.js が `node --test tests/` で回す。
//
// 1つの保存の文字列（disk）を、画面の手順（docs/api.md 8節の「UI の手順」）のとおりに使い回して、契約を続けて遊ぶ：
// 起動で unpack → create → 毎年の春に pack（書いたものを読み戻して比べる）→ 終わったら settle して pack。
// 保存は BLOCK 契約ごとに空の profile から始め直す（名門度が100に張り付かないように）。始め直すシードは固定なので、
// 失敗したシードは、その区切りの頭から回せば同じ状態で再現できる。
// 100契約以上を回すと「ぜんぶの場合が出たか」も見る。名門度0・100の契約は、その名門度で始める区切り（1つ目と2つ目）の
// シードが回す範囲にあるときだけ求める（途中の範囲では、出なくても不具合ではない。H-010）。
//
// 「あるべき値」（能力の範囲、人数、順位、スピンの数、終わり方、名門度の増減、名鑑と記録）は、企画書から決めて
// ここに書いている。src/engine/config.js は読まない（config を壊したときに、一緒にゆるまないように）。

const assert = require('node:assert/strict');
const { load } = require('./entry.js');
const { titlesOf } = require('./titles.js');

// 企画書3・4・6・7節と、docs/api.md 8節
const ABILITY = [1, 100];
const TEAMS = 16;
const SEEDED = 8; // 総合8位以内がシード権
// 企画書7節（D-061・D-071）：最長10年、評判は毎年の成績で動く。名鑑は40人まで
const YEARS = 10;
const BY_YEAR = { failed: -8, ran: 1, seeded: 4, top3: 7, won: 12 };
const MAX_ALUMNI = 40;
const SPINS = { exempt: 11, passed: 12, failed: 4 };
const NERVE_GAIN = 3; // 初めての区間賞で、年の終わりに増える本番力（7節「称号」）
const WEATHERS = ['sunny', 'cold', 'hot', 'rain', 'snow'];

const BLOCK = 25; // この数の契約ごとに、空の profile から始め直す
const COVER = 100; // この数以上を回したら、「ぜんぶの場合が出たか」も見る
const MAX_STEPS = 300; // 10年で200手ほど（朝の入れ替えで最大8手、引き直しで最大12手増える）。年の途中で開き直すと、その年のぶんが増える
const DISCARD_OFFSET = 1000000000; // 途中で捨てる契約のシード（遊び切る契約のシードと重ねない）
const FIXED_PRESTIGE = [0, 100]; // 1つ目・2つ目の区切りが始める名門度

const rankOk = (r) => Number.isInteger(r) && r >= 1 && r <= TEAMS;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function checkAbility(x, what) {
  if (!(x >= ABILITY[0] && x <= ABILITY[1])) assert.fail(`${what} の能力が ${x}`);
}

// 操作の選び方。どれもシードだけで決まる
function chooser(D, seed, style) {
  const rng = D.rng.stream(seed, 'qa-long-choose');
  const ai = {
    recruit: rng.pick(['total', 'pace', 'type', 'mark', 'gamble', 'safe', 'rough', 'random']),
    // 行き先と個人メニュー（api.md 11.6節「自動プレイ」）。夏だけの行き先は、営業も部費の使い切りも通す
    place: rng.pick(['random', 'random', 'use', 'sell', 'sellAlways', 'advised', 'camp']),
    menu: rng.pick(['advised', 'advised', 'none', 'suit', 'next']),
    lineup: rng.pick(['fit', 'fit', 'forecast', 'total', 'random', 'auto']),
    call: rng.pick(['none', 'advised', 'dealer', 'early', 'rarest', 'random', 'snow']),
    swap: rng.pick(['none', 'morning']),
  };
  const random = (state) => {
    const action = rng.pick(D.engine.actions(state));
    if (action.type === 'train') {
      const menus = Object.fromEntries(state.members.filter(() => rng.next() < 0.6).map((m) => [m.id, 1 + rng.int(8)]));
      return { ...action, menus, keep: Object.keys(menus).filter(() => rng.next() < 0.2) };
    }
    if (action.type !== 'enter') return action;
    const able = state.members.filter((m) => m.rest === 0).map((m) => m.id);
    return { type: 'enter', lineup: rng.shuffle(able).slice(0, 8) };
  };
  const auto = (state) => D.sim.choose(state, ai);
  if (style === 'random') return random;
  if (style === 'auto') return auto;
  return (state) => (rng.next() < 0.5 ? random(state) : auto(state));
}

// 天候・予報・アクシデント・朝の入れ替え（企画書6節）
function checkSky(D, before, state, view, action, events) {
  if (view.phase === 'entry') {
    for (const leg of ['out', 'back']) {
      const { odds } = view.entry.forecast[leg];
      assert.equal(odds.reduce((sum, o) => sum + o.percent, 0), 100, '予報の確率の合計');
      assert.ok(odds.every((o) => Number.isInteger(o.percent) && o.percent > 0 && WEATHERS.includes(o.key)), '予報の中身');
    }
    const snowy = (leg) => view.entry.forecast[leg].odds.some((o) => o.key === 'snow');
    for (const rows of Object.values(view.entry.fits)) {
      rows.forEach((f, i) => assert.equal(f.slip !== null, (i === 3 && snowy('out')) || (i === 4 && snowy('back')), `${i + 1}区の「雪なら転倒」`));
    }
  }
  if (view.phase !== 'race') return;
  const { race } = view;
  const ran = race.runs.length;
  assert.deepStrictEqual([race.weather.out !== null, race.weather.back !== null], [true, ran >= 4], `${ran}区のあとの天候の発表`);
  // 予報にない天候は降らない（予報に雪がなければ、雪は降らない）
  for (const leg of ['out', 'back']) {
    if (race.weather[leg]) {
      const forecast = D.race.viewForecasts(state.sky)[leg];
      assert.ok(forecast.odds.some((o) => o.key === race.weather[leg].key), `予報「${forecast.label}」にない天候 ${race.weather[leg].key}`);
    }
  }
  const seen = new Set();
  for (const a of race.accidents) {
    assert.ok(a.section === 4 || a.section === 5, `${a.section}区のアクシデント`);
    assert.equal(race.weather[a.section === 4 ? 'out' : 'back'].key, 'snow', '雪でない日のアクシデント');
    assert.ok(Number.isInteger(a.sec) && a.sec >= 150 && a.sec <= 360, `アクシデント ${a.sec}秒`);
    assert.deepStrictEqual([a.key, a.label], a.sec >= 270 ? ['stuck', '立ち往生'] : ['fall', '転倒']);
    assert.equal(a.isMine, a.name === view.school.name);
    assert.ok(!seen.has(`${a.name} ${a.section}`), '1校が同じ区間で2回');
    seen.add(`${a.name} ${a.section}`);
  }
  for (const r of race.runs) assert.equal(r.accident !== null, race.accidents.some((a) => a.isMine && a.section === r.section), `${r.section}区の自校のアクシデント`);
  // 朝の入れ替え：1区の前と5区の前、1日1回、走れる補欠がいるときだけ
  const bench = state.members.filter((m) => m.rest === 0 && !state.day.lineup.includes(m.id));
  const done = (leg) => race.swaps.some((s) => s.leg === leg);
  const open = (ran === 0 && !done('out')) || (ran === 4 && !done('back'));
  assert.equal(race.swap !== null, open && bench.length > 0, `${ran}区のあとの入れ替えの口`);
  assert.ok(race.swaps.length <= 2 && new Set(race.swaps.map((s) => s.leg)).size === race.swaps.length, '1日に2回入れ替えた');
  assert.equal(new Set(state.day.lineup).size, 8, '並びに同じ部員');
  if (action.type === 'swap') {
    assert.equal(state.day.calls.length, before.day.calls.length, '入れ替えで区間が進んだ');
    const changed = state.day.lineup.map((id, i) => (id === before.day.lineup[i] ? null : i + 1)).filter(Boolean);
    assert.deepStrictEqual(changed, [action.section], '入れ替えで替わる区間は1つ');
    assert.deepStrictEqual([state.day.forms, state.day.slips, state.day.rivals, state.day.weather], [before.day.forms, before.day.slips, before.day.rivals, before.day.weather], '入れ替えで運が動いた');
    assert.equal(events.filter((e) => e.type === 'swapped').length, 1);
  }
}

// 称号と本番力（企画書7節）
function checkTitles(before, state, view, events) {
  for (const m of view.members) {
    const raw = state.members.find((x) => x.id === m.id);
    assert.deepStrictEqual(m.titles, titlesOf(raw.prizes), `${m.id} の称号`);
  }
  // 能力が動くのは、練習のときと、年の終わりの本番力だけ
  if (events.some((e) => e.type === 'reelStopped')) return 0;
  const yearEnd = events.some((e) => e.type === 'graduated');
  const turned = events.some((e) => e.type === 'yearStarted');
  let gained = 0;
  for (const old of before.members) {
    const now = state.members.find((x) => x.id === old.id);
    if (!now) continue;
    const first = old.prizes.length > 0 && old.prizes.every((p) => p.year === before.year);
    const want = yearEnd && turned && first ? Math.min(100, old.abilities.nerve + NERVE_GAIN) : old.abilities.nerve;
    assert.deepStrictEqual(now.abilities, { ...old.abilities, nerve: want }, `${old.id} の能力（年の終わりの本番力）`);
    if (want !== old.abilities.nerve) gained += 1;
  }
  return gained;
}

// 1手ごと：能力、人数と学年、順位、天候、称号
function checkStep(D, before, state, action, events, tally) {
  const view = D.engine.view(state);
  assert.ok(Number.isInteger(state.money) && state.money >= 0, `部費 ${state.money}`);
  assert.ok(Number.isInteger(state.sponsors) && state.sponsors >= 0 && state.sponsors <= 5, `スポンサー ${state.sponsors}`);
  for (const [id, no] of Object.entries(state.menus)) assert.ok(state.members.some((m) => m.id === id) && Number.isInteger(no) && no >= 1 && no <= 8, `残したメニュー ${id}:${no}`);
  if (action.type === 'train') tally.places[action.place] = (tally.places[action.place] || 0) + 1;
  for (const m of state.members) for (const x of Object.values(m.abilities)) checkAbility(x, `部員 ${m.id}`);
  for (const m of state.candidates || []) for (const x of Object.values(m.abilities)) checkAbility(x, `候補 ${m.id}`);
  for (const m of view.members) {
    checkAbility(m.total, `画面の部員 ${m.id} の総合`);
    for (const a of m.abilities) checkAbility(a.value, `画面の部員 ${m.id}`);
  }

  const grades = [0, 0, 0, 0, 0];
  for (const m of view.members) grades[m.grade] += 1;
  const recruiting = view.phase === 'recruit';
  assert.equal(view.members.length, recruiting ? 9 : 12, `${view.phase} の部員の数`);
  assert.deepStrictEqual(grades, recruiting ? [0, 0, 3, 3, 3] : [0, 3, 3, 3, 3], `${view.phase} の学年ごとの数`);
  assert.equal(new Set(view.members.map((m) => m.id)).size, view.members.length, '部員の id が重なる');
  assert.equal(new Set(view.members.map((m) => m.name)).size, view.members.length, '部員の名前が重なる');
  assert.ok(view.members.filter((m) => m.canRun).length >= 8, '走れる部員が8人を割った');
  if (recruiting) {
    assert.equal(view.recruit.candidates.length, 6, '候補の数');
    assert.ok(view.recruit.weak.length <= 2, '弱点は2つまで');
    for (const c of view.recruit.candidates) assert.equal(c.read.odds.reduce((sum, o) => sum + o.percent, 0), 100, '素質の確率の合計');
  }
  // 3節「開く瞬間」：閉じているのは、その年の1年生の、最初の練習の前だけ。素質と見立ては、いつも片方だけ
  const closed = view.phase === 'train' && state.train.done === 0;
  for (const m of view.members) {
    assert.deepStrictEqual([m.pace === null, m.read !== null], closed && m.grade === 1 ? [true, true] : [false, false], `${view.phase} の ${m.id} の素質と見立て`);
  }
  if (action.type === 'train') {
    const opened = events.filter((e) => e.type === 'opened');
    assert.equal(opened.length, state.train.done === 1 ? 3 : 0, '素質が開くのは、その年の1回目の新入生3人');
  }

  if (action.type === 'run') {
    const { run } = events.find((e) => e.type === 'sectionRun');
    const { standings, runs, rank } = view.race;
    assert.ok(rankOk(run.rankAfter) && rankOk(run.sectionRank), `順位 ${run.rankAfter}、区間順位 ${run.sectionRank}`);
    assert.equal(standings.length, TEAMS, '順位表の校の数');
    assert.equal(standings.filter((t) => t.isMine).length, 1, '順位表の自分の大学の数');
    standings.forEach((t, i) => {
      assert.equal(t.rank, i + 1, '順位表の順位');
      assert.equal(t.gapSec, t.total - standings[0].total, '順位表の秒差');
      if (i) assert.ok(t.total >= standings[i - 1].total, '順位表が合計の順でない');
      if (i && t.isMine) assert.ok(t.total > standings[i - 1].total, '同じ秒なのに、自分の大学が下');
    });
    const mine = standings.find((t) => t.isMine);
    assert.deepStrictEqual([rank, run.rankAfter, run.gapAfter], [mine.rank, mine.rank, mine.gapSec], '自分の順位と秒差');
    assert.equal(mine.total, runs.reduce((sum, r) => sum + r.time, 0), '自分の合計が、区間のタイムの和でない');
  }
  checkSky(D, before, state, view, action, events);
  tally.gains += checkTitles(before, state, view, events);
  if (action.type === 'swap') tally.swaps += 1;
  for (const e of events) {
    if (e.type === 'weatherSet' && e.weather.key === 'snow') tally.snowDays += 1;
    if (e.type === 'accident') tally[e.isMine ? 'mySlips' : 'rivalSlips'] += 1;
  }
  if (view.phase === 'result') {
    const { honors } = view.result;
    assert.deepStrictEqual(honors.map((h) => h.section), view.race.runs.filter((r) => r.isPrize).map((r) => r.section), '今年の称号の札は、区間賞の部員（区間の順）');
    for (const h of honors) {
      const prizes = state.members.find((m) => m.id === h.memberId).prizes;
      const had = titlesOf(prizes.filter((p) => p.year !== state.year)).map((t) => t.key);
      assert.deepStrictEqual(h.titles, titlesOf(prizes).filter((t) => !had.includes(t.key)), '今年新しく付いた称号');
      const member = view.members.find((m) => m.id === h.memberId);
      const first = prizes.every((p) => p.year === state.year);
      assert.equal(h.nerveGain, first && member.grade < 4 && state.year < YEARS ? NERVE_GAIN : 0, `${h.memberId} の nerveGain`);
    }
    tally.faces += view.members.filter((m) => m.titles.some((t) => t.key.startsWith('face'))).length;
  }
  return view;
}

// 毎年の春：pack → unpack で同じものに戻る。戻った { disk, read } を返す
function saveSpring(D, profile, state) {
  assert.equal(D.save.checkpoint(state), state, '春なのに保存できない');
  const disk = D.save.pack({ profile, run: D.save.checkpoint(state) });
  const read = D.save.unpack(disk);
  assert.deepStrictEqual(read, { profile, run: state, broken: false }, '春の保存が、同じものに戻らない');
  assert.deepStrictEqual(D.save.settle(profile, state), profile, '終わっていない契約が profile に足された');
  return { disk, read };
}

// 途中で捨てる契約：何手か進めて、そのまま手放す。名門度・名鑑・記録には何も残らない
function discard(D, box, seed, at) {
  const { profile } = D.save.unpack(box.disk);
  const rng = D.rng.stream(seed, 'qa-long-discard');
  let state = D.engine.create({ seed: seed + DISCARD_OFFSET, mode: rng.pick(['normal', 'easy']), carry: D.save.carry(profile) });
  box.disk = saveSpring(D, profile, state).disk;
  const choose = chooser(D, seed + DISCARD_OFFSET, 'random');
  const quit = rng.int(30);
  for (let i = 0; i < quit && state.phase !== 'contract'; i += 1) {
    at.step = i + 1;
    const action = choose(state);
    const out = D.engine.apply(state, action);
    assert.notEqual(out.state, state, `断られた ${JSON.stringify(action)}`);
    const before = state;
    state = out.state;
    checkStep(D, before, state, action, out.events, box.tally);
    if (state.phase === 'recruit') box.disk = saveSpring(D, profile, state).disk;
    if (state.phase === 'contract') return; // 終わりまで行った契約は、捨てる契約に数えない（保存しないで手放す）
  }
  assert.deepStrictEqual(D.save.settle(profile, state), profile, '途中の契約が profile に足された');
  assert.deepStrictEqual(D.save.unpack(box.disk).profile, profile, '途中で捨てたら profile が変わった');
  box.discarded += 1;
}

// 契約の終わり：名門度・回数・優勝・最高順位・区間の記録・名鑑が、遊んでいる間のイベントのとおりに足される
function settle(D, box, before, state, view, events) {
  const contract = view.contract;
  const frozen = JSON.stringify(before);
  const after = D.save.settle(before, state);
  assert.equal(JSON.stringify(before), frozen, 'settle が、元の profile を書き換えた');

  // イベントだけから、残るはずのものを組み立てる
  const prizes = new Map();
  const alumni = [];
  const records = before.records.map((r) => (r ? r.time : null));
  const first = D.race.firstRecords();
  const ranks = [];
  let year = 1;
  const sky = {}; // 発表された天候（1〜4区は1日目、5〜8区は2日目）
  for (const e of events) {
    if (e.type === 'weatherSet') sky[e.leg] = e.weather.key;
    if (e.type === 'sectionRun' && e.run.isPrize) {
      const { memberId, section, time, isRecord } = e.run;
      prizes.set(memberId, [...(prizes.get(memberId) || []), { year, section, time, isRecord, weather: sky[section <= 4 ? 'out' : 'back'] }]);
    }
    if (e.type === 'sectionRecord') {
      const i = e.section - 1;
      assert.ok(e.time < (records[i] === null ? first[i] : records[i]), `${e.section}区の区間新が、前の記録より速くない`);
      records[i] = e.time;
    }
    if (e.type === 'raceFinished') ranks.push(e.rank);
    if (e.type === 'graduated') {
      for (const m of e.members) if (prizes.has(m.id)) alumni.push({ id: m.id, name: m.name, prizes: prizes.get(m.id) });
    }
    if (e.type === 'yearStarted') year = e.year;
  }
  const wins = ranks.filter((r) => r === 1).length;
  const best = [before.bestRank, ...ranks].filter((r) => r !== null);
  const added = alumni.map((a) => ({ ...a, id: `c${before.contracts + 1}-${a.id}` }));
  const all = [...before.alumni.map(({ id, name, prizes: p }) => ({ id, name, prizes: p })), ...added];

  assert.equal(after.contracts, before.contracts + 1, '契約の回数');
  assert.ok(after.prestige >= 0 && after.prestige <= 100, `評判 ${after.prestige}`);
  // 予選会と大会のイベントから、年ごとの成績と、評判で続投した年を数え直す
  let reputation = before.prestige;
  let failStreak = 0;
  let result = null;
  let at = 1;
  for (const e of events) {
    if (e.type === 'qualified') {
      failStreak = e.passed ? 0 : failStreak + 1;
      if (!e.passed) result = 'failed';
    }
    if (e.type === 'raceFinished') {
      failStreak = 0;
      result = e.rank === 1 ? 'won' : e.rank <= 3 ? 'top3' : e.rank <= 8 ? 'seeded' : 'ran';
    }
    if (e.type === 'graduated') {
      const spared = at < YEARS && failStreak >= 2 && reputation >= 40;
      reputation = clamp(reputation + BY_YEAR[result] - (spared ? 20 : 0), 0, 100);
      at += 1;
    }
  }
  assert.equal(after.prestige, reputation, `評判（${before.prestige} から ${contract.ending}）`);
  if (reputation === 100) box.top += 1;
  assert.equal(contract.prestige.after, after.prestige, '結果カードの名門度と、保存の名門度が違う');
  assert.equal(after.wins, before.wins + wins, '優勝の回数');
  assert.equal(after.bestRank, best.length ? Math.min(...best) : null, '最高順位');
  assert.deepStrictEqual(after.records.map((r) => (r ? r.time : null)), records, '区間の記録');
  assert.ok(after.alumni.length <= MAX_ALUMNI, `名鑑が ${after.alumni.length} 人`);
  assert.equal(new Set(after.alumni.map((a) => a.id)).size, after.alumni.length, '名鑑の id が重なる');
  assert.deepStrictEqual(after.alumni.map(({ id, name, prizes: p }) => ({ id, name, prizes: p })), all.slice(-MAX_ALUMNI), '名鑑');

  // 名鑑の称号は保存せず、区間賞から数える（7節）。結果カードと名鑑の画面の形の両方で合う
  for (const a of [...contract.alumni, ...D.save.profileView(after).alumni]) assert.deepStrictEqual(a.titles, titlesOf(a.prizes), `${a.id} の称号`);
  assert.ok(after.alumni.every((a) => !('titles' in a)), '称号は保存しない');

  // 二重に足さない：そのままもう一度、書いて読み戻してからもう一度
  assert.deepStrictEqual(D.save.settle(after, state), after, '同じ契約が2回足された');
  box.disk = D.save.pack({ profile: after, run: null });
  const read = D.save.unpack(box.disk);
  assert.deepStrictEqual(read, { profile: after, run: null, broken: false }, '契約のあとの保存が、同じものに戻らない');
  assert.deepStrictEqual(D.save.settle(read.profile, state), after, '読み直したら、同じ契約が2回足された');
  box.cut += Math.max(0, all.length - MAX_ALUMNI);
}

// 1つの契約を、終わりまで遊ぶ
function career(D, box, seed, at) {
  const rng = D.rng.stream(seed, 'qa-long');
  const mode = rng.pick(['normal', 'easy']);
  const style = rng.pick(['random', 'auto', 'mixed']);
  const resume = rng.next() < 0.5; // 読み戻したもので続けるか
  let reopenAt = resume ? 1 + rng.int(50) : 0; // この手のあとで閉じて開き直し、その年の春からやり直す（0 ならしない）
  Object.assign(at, { mode, style, step: 0 });

  // 起動：保存の文字列を読む。捨てた契約の run が残っていても、はじめるで置き換わる
  let { profile, broken } = D.save.unpack(box.disk);
  assert.equal(broken, false, '起動で読んだ保存が壊れている');
  const before = profile;
  let state = D.engine.create({ seed, mode, school: { name: '遠野', color: 'white' }, carry: D.save.carry(profile) });
  const choose = chooser(D, seed, style);
  const events = [];
  const spins = [];
  let inYear = 0;
  let view = D.engine.view(state);
  assert.equal(view.prestige, before.prestige, '契約の名門度が、保存の名門度でない');
  box.prestiges.add(view.prestige);

  let atSpring = 0; // 春までのイベントの数
  const spring = () => {
    const saved = saveSpring(D, profile, state);
    box.disk = saved.disk;
    box.springs += 1;
    atSpring = events.length;
    if (resume) ({ run: state, profile } = saved.read);
  };
  spring();

  while (state.phase !== 'contract') {
    at.step += 1;
    assert.ok(at.step <= MAX_STEPS, '契約が終わらない');
    const action = choose(state);
    const year = state.year;
    const out = D.engine.apply(state, action);
    assert.ok(out.state !== state && !out.events.some((e) => e.type === 'rejected'), `断られた ${JSON.stringify(action)}`);
    const prev = state;
    state = out.state;
    events.push(...out.events);
    if (action.type === 'train' || action.type === 'qualify' || action.type === 'run') inYear += 1;
    view = checkStep(D, prev, state, action, out.events, box.tally);
    if (state.year !== year || view.phase === 'contract') {
      spins.push(inYear);
      inYear = 0;
    }
    if (state.phase === 'recruit') spring();
    else assert.equal(D.save.checkpoint(state), null, `${state.phase} で保存できてしまう`);

    // 年の途中で閉じて開き直す：春の保存に戻る。閉じる前の今年の出来事は、なかったことになる
    if (reopenAt && at.step >= reopenAt && state.phase !== 'recruit' && state.phase !== 'contract') {
      reopenAt = 0;
      const read = D.save.unpack(box.disk);
      assert.equal(read.broken, false, '開き直しで読んだ保存が壊れている');
      assert.deepStrictEqual(read.profile, profile, '年の途中で、保存の profile が変わった');
      assert.equal(read.run.year, state.year, '開き直したら、違う年の春になった');
      ({ run: state, profile } = read);
      events.length = atSpring;
      inYear = 0;
      box.reopened += 1;
    }
  }

  // 終わり：年の記録、1年のスピンの数、終わり方
  const { years, ending } = view.contract;
  assert.equal(spins.length, years.length, '年の数');
  let fails = 0;
  let dismissedAt = null;
  years.forEach((y, i) => {
    assert.equal(y.year, i + 1);
    assert.equal(y.exempt, i > 0 && years[i - 1].seeded, `${y.year}年目の予選会の免除`);
    assert.equal(y.qualifier === null, y.exempt, `${y.year}年目の予選会の有無`);
    assert.equal(y.ran, y.exempt || y.qualifier.passed, `${y.year}年目に走ったか`);
    for (const r of [y.rank, y.outRank, y.backRank]) assert.ok(y.ran ? rankOk(r) : r === null, `${y.year}年目の順位 ${r}`);
    assert.equal(y.seeded, y.ran && y.rank <= SEEDED, `${y.year}年目のシード権`);
    assert.equal(y.won, y.rank === 1, `${y.year}年目の優勝`);
    assert.equal(spins[i], y.exempt ? SPINS.exempt : y.ran ? SPINS.passed : SPINS.failed, `${y.year}年目のスピンの数`);
    fails = y.ran ? 0 : fails + 1;
    // 続けて2回以上落ちて、評判（その年に画面に出ていた数）が40に届かなければ解任。10年目は勇退
    if (!dismissedAt && fails >= 2 && y.year < YEARS && y.prestige.before < 40) dismissedAt = y.year;
  });
  const want = dismissedAt ? 'dismissed' : years.some((y) => y.won) ? 'legend' : 'retired';
  assert.equal(ending, want, '終わり方');
  assert.equal(years.length, dismissedAt || YEARS, '務めた年の数');

  settle(D, box, before, state, view, events);

  box.endings[ending] += 1;
  (box.seedsByEnding[ending] = box.seedsByEnding[ending] || []).push(seed);
  box.modes[mode] += 1;
  box.styles[style] += 1;
  if (resume) box.resumed += 1;
}

// 区切りの頭の保存。1つ目は名門度0、2つ目は100、あとはシードで決まる 0〜100
function freshDisk(D, block) {
  const profile = D.save.emptyProfile();
  profile.prestige = block < FIXED_PRESTIGE.length ? FIXED_PRESTIGE[block] : D.rng.stream(block, 'qa-long-block').int(101);
  return D.save.pack({ profile, run: null });
}

// 回す範囲（from から n 契約）で、必ず出るはずの名門度
function wantedPrestiges(n, from) {
  const to = from + n - 1;
  return FIXED_PRESTIGE.filter((_, block) => from <= (block + 1) * BLOCK && to > block * BLOCK);
}

// options：{ n, from, D }。D を渡すと、そのエンジンで回す（省けば src/engine/ を読む）
function longPlay({ n = 10000, from = 1, D = load().D } = {}) {
  const box = {
    disk: null,
    endings: { legend: 0, retired: 0, dismissed: 0 },
    top: 0,
    seedsByEnding: {},
    modes: { normal: 0, easy: 0 },
    styles: { random: 0, auto: 0, mixed: 0 },
    prestiges: new Set(),
    springs: 0,
    resumed: 0,
    reopened: 0,
    discarded: 0,
    cut: 0,
    tally: { swaps: 0, snowDays: 0, mySlips: 0, rivalSlips: 0, gains: 0, faces: 0, places: {} },
  };
  const failures = [];
  let passed = 0;
  for (let seed = from; seed < from + n; seed += 1) {
    const block = Math.floor((seed - 1) / BLOCK);
    const start = Math.max(from, block * BLOCK + 1); // この保存を使い始めたシード
    const at = { mode: null, style: null, step: 0, part: '遊び切る契約' };
    try {
      if (seed === start) box.disk = freshDisk(D, block);
      if (D.rng.stream(seed, 'qa-long-quit').next() < 0.15) {
        at.part = '途中で捨てる契約';
        discard(D, box, seed, at);
        at.part = '遊び切る契約';
      }
      career(D, box, seed, at);
      passed += 1;
    } catch (error) {
      failures.push({
        seed,
        step: at.step,
        part: at.part,
        mode: at.mode,
        style: at.style,
        message: String((error && error.message) || error).split('\n').slice(0, 6).join('\n'),
        repro: `node tests/flow/long-play.js --from ${start} --n ${seed - start + 1}`,
      });
    }
  }
  const missing = [];
  if (n >= COVER) {
    for (const [group, counts] of [['終わり方', box.endings], ['モード', box.modes], ['選び方', box.styles]]) {
      for (const [key, count] of Object.entries(counts)) if (!count) missing.push(`${group} ${key}`);
    }
    for (const value of wantedPrestiges(n, from)) if (!box.prestiges.has(value)) missing.push(`名門度 ${value} の契約`);
    if (!box.resumed) missing.push('読み戻した続き');
    if (!box.reopened) missing.push('年の途中で閉じて開き直す場面');
    if (!box.discarded) missing.push('途中で捨てる契約');
    if (!box.cut) missing.push('名鑑が20人を超える場面');
    const names = { swaps: '朝の入れ替え', snowDays: '雪の日', mySlips: '自校のアクシデント', rivalSlips: 'ライバルのアクシデント', gains: '区間賞で本番力が増える場面', faces: '○区の顔' };
    for (const [key, label] of Object.entries(names)) if (!box.tally[key]) missing.push(label);
    for (const place of ['home', 'cross', 'altitude', 'abroad', 'sales']) if (!box.tally.places[place]) missing.push(`行き先 ${place}`);
  }
  delete box.disk;
  return { n, from, passed, failures, missing, ok: !failures.length && !missing.length, stats: box };
}

function main(argv) {
  const options = { n: 10000, from: 1 };
  for (let i = 0; i < argv.length; i += 2) {
    const key = { '--n': 'n', '--from': 'from' }[argv[i]];
    const value = Number(argv[i + 1]);
    if (!key || !Number.isInteger(value) || value < 1) {
      console.error('使い方: node tests/flow/long-play.js [--n 契約の数] [--from 最初のシード]（どちらも1以上の整数）');
      return 1;
    }
    options[key] = value;
  }

  const started = Date.now();
  const result = longPlay(options);
  const { stats, failures, missing, passed, n } = result;
  const pairs = (counts) => Object.entries(counts).map(([k, v]) => `${k} ${v}`).join('、');
  console.log(`通しプレイ：シード ${options.from} から ${n} 契約`);
  console.log(`終わり方：${pairs(stats.endings)}`);
  console.log(`モード：${pairs(stats.modes)} ／ 選び方：${pairs(stats.styles)}`);
  console.log(
    `春の保存の往復 ${stats.springs} 回、読み戻して続けた ${stats.resumed} 契約（うち年の途中で開き直した ${stats.reopened}）、途中で捨てた ${stats.discarded} 契約、` +
      `名鑑から押し出された ${stats.cut} 人、始めの名門度 ${stats.prestiges.size} 通り`,
  );
  const t = stats.tally;
  console.log(`雪の日 ${t.snowDays}、アクシデント 自校 ${t.mySlips}・ライバル ${t.rivalSlips}、朝の入れ替え ${t.swaps} 回、本番力が増えた部員 ${t.gains}、結果の画面の「○区の顔」 ${t.faces}`);
  console.log(`時間：${((Date.now() - started) / 1000).toFixed(1)} 秒`);
  for (const f of failures.slice(0, 10)) {
    console.log(`\n不合格：シード ${f.seed}、${f.step} 手目（${f.part}、${f.mode || '-'}、${f.style || '-'}）`);
    console.log(f.message);
    console.log(`再現：${f.repro}`);
  }
  if (failures.length > 10) console.log(`\nほか ${failures.length - 10} 件の不合格`);
  if (missing.length) console.log(`出なかった場合：${missing.join('、')}`);
  console.log(`結果: ${passed}/${n} ${result.ok ? '合格' : '不合格'}`);
  return result.ok ? 0 : 1;
}

module.exports = { longPlay, wantedPrestiges };

if (require.main === module) process.exitCode = main(process.argv.slice(2));
