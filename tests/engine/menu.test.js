'use strict';
// 個人メニュー（docs/api.md 11.6節、D-058、T-643c）：伸びの倍率、メニューなしとの差、持ち方と保存、おすすめ、
// 問い合わせ Dopa.engine.trainBoard（正月と来年の正月の見込み）。1回の見込みと夏の札は advice.test.js。
// 見込みと実際の5千回の比べは `node tests/helpers/advice-odds.js board 5000`。ここでは数を減らして回す。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');
const { step, randomChooser, play, at, toSummer, deepFreeze, force } = require('../helpers/season.js');
const { ADVISED, stateAt, boardOdds } = require('../helpers/advice-odds.js');
const { PER_POINT, FIT } = require('../helpers/naive-race.js');

const Dopa = loadEngineFast();
const { season, engine, save } = Dopa;
const copy = (v) => JSON.parse(JSON.stringify(v));
const near = (a, b, label) => assert.ok(Math.abs(a - b) < 1e-9, `${label || ''} ${a} ${b}`);
const sumOf = (list) => list.reduce((a, b) => a + b, 0);
const shown = (v) => ({ value: Math.floor(v + 1e-9), rank: Dopa.util.rankOf(v + 1e-9) });
const round = (v) => Math.round(v) + 0; // −0 は 0
const NOS = [1, 2, 3, 4, 5, 6, 7, 8];

// 約束の表を手で写したもの
const KEYS = ['speed', 'stamina', 'mountain', 'rough', 'nerve'];
const TIMES = [ // 区間ごとの倍率（KEYS の順）
  [1.6, 0.6, 0.6, 0.6, 1.6], [1.6, 1.6, 0.6, 0.6, 0.6], [1.6, 0.6, 0.6, 1.6, 0.6], [0.8, 0.8, 1.8, 0.8, 0.8],
  [0.6, 0.6, 1.6, 1.6, 0.6], [1.6, 0.6, 0.6, 1.6, 0.6], [0.8, 1.8, 0.8, 0.8, 0.8], [0.6, 1.6, 0.6, 0.6, 1.6],
];
const PLACES = { home: [1, 1, 1, 1, 1], cross: [1, 1, 1.8, 1.8, 1], altitude: [1.6, 2.2, 1, 1, 1], abroad: [1.3, 1.3, 1.3, 1.3, 1.3], sales: [0.5, 0.5, 0.5, 0.5, 0.5] };
const CAMPS = [1.3, 1.6, 1.4, 1.4, 1]; // クロカンと高所の平均
const PACE_TIMES = { genius: 1.25, early: 0.7, normal: 1, late: 1.8, lazy: 0.4 };
const READ_TIMES = { finished: 0.755, promising: 0.865, steady: 1, upside: 1.27, gamble: 1.1 }; // 見立ての確率 × 倍率
const WAKE = 0.128; // 覚醒：4% × 能力2つ ÷ 5 × 8

// 練習の回（終わっていないもの）を見て回る。メニューは、でたらめか、なし（randomChooser）
function walk(contracts, visit, D = Dopa) {
  for (let seed = 1; seed <= contracts; seed += 1) {
    play(D, D.season.create({ seed, mode: seed % 5 ? 'normal' : 'easy' }), {
      choose: randomChooser(D, seed),
      visit: (s, action, out) => action.type === 'train' && visit(s, action, out),
    });
  }
}

// ---------------------------------------------------------------------------
// 1. 倍率
// ---------------------------------------------------------------------------

test('倍率：役からの伸びだけが、めざす区間の表のとおり。覚醒の +8・リール・ぶれ・故障・ほかの部員は、メニューなしの回と1文字も同じ。合計は、どの区間でも 5.0', () => {
  for (const row of TIMES) near(sumOf(row), 5);
  const members = copy(toSummer(Dopa, season.create({ seed: 3 }))).members.map((m, i) => ({
    ...m, rest: i === 4 ? 1 : 0, abilities: Object.fromEntries(KEYS.map((k) => [k, 10])),
  }));
  const ids = members.map((m) => m.id);
  let awakened = 0;
  for (let seed = 0; seed < 600; seed += 1) {
    const options = { seed, year: 1, index: 1 + (seed % 3), mode: Dopa.config.modes[0], place: Object.keys(PLACES)[seed % 5], members };
    const plain = Dopa.train.spin(options);
    // 3人に1人はメニューなし。ほかは、シードと番号で8区間を回す
    const menus = Object.fromEntries(ids.map((id, i) => [id, 1 + ((seed + i) % 8)]).filter((_, i) => (seed + i) % 3));
    const got = Dopa.train.spin({ ...options, menus });
    assert.deepEqual(got.result.reels.map(({ gain, ...r }) => r), plain.result.reels.map(({ gain, ...r }) => r));
    for (const key of ['opened', 'awakened', 'reformed', 'injured', 'recovered']) assert.deepEqual(got.result[key], plain.result[key], key);
    got.members.forEach((m, i) => {
      const was = plain.members[i];
      const no = menus[m.id];
      assert.deepEqual([m.rest, m.pace], [was.rest, was.pace]);
      if (!no) return assert.deepEqual(m, was, 'メニューのない人は同じ');
      const hit = got.result.awakened.find((x) => x.memberId === m.id);
      awakened += Boolean(hit);
      return KEYS.forEach((k, j) => {
        const extra = hit && hit.abilities.includes(k) ? 8 : 0;
        if (m.abilities[k] < 100 && was.abilities[k] < 100) near(m.abilities[k] - 10 - extra, (was.abilities[k] - 10 - extra) * TIMES[no - 1][j], `${no}区 ${k}`);
      });
    });
    assert.deepEqual([got.plain, got.flat], [plain.plain, plain.flat], 'メニューなしなら、の値は、メニューによらない');
    assert.deepEqual(got.flat, Object.fromEntries(plain.members.map((m) => [m.id, m.abilities])));
  }
  assert.ok(awakened > 100);
});

test('結果のイベントの gain と、総合：自校なら、メニューで総合の伸びは変わらない（どの役も同じとき）', () => {
  const D = loadEngineFast();
  for (const t of D.config.reel.tiers) t.growth = [2, 2];
  D.config.train.awakening.prob = 0;
  const s = play(D, D.season.create({ seed: 1 }), { until: at('train') });
  const menus = Object.fromEntries(s.members.map((m, i) => [m.id, 1 + (i % 8)]));
  const [a, b] = [{}, menus].map((x) => step(D, s, { type: 'train', place: 'home', menus: x }).state.members);
  a.forEach((m, i) => near(D.member.total(b[i]), D.member.total(m), m.id));
});

// ---------------------------------------------------------------------------
// 2. メニューなしとの差
// ---------------------------------------------------------------------------

test('train.base：start は年の始まりの能力、plain は「同じ操作を menus なしでした契約」の能力と1文字も同じ（500契約の毎年・毎回。故障・覚醒・改心・100 で止まる部員・途中で替えたメニューを含む）', () => {
  const seen = { spins: 0, rested: 0, awakened: 0, reformed: 0, capped: 0, changed: 0, differs: 0 };
  for (let seed = 1; seed <= 500; seed += 1) {
    let twin = null; // 今年のはじめから、menus なしで進めた state
    let start = null;
    let before = {}; // 前の回のメニュー
    play(Dopa, season.create({ seed, mode: seed % 5 ? 'normal' : 'easy' }), {
      choose: randomChooser(Dopa, seed),
      visit: (s, action, { state }) => {
        if (action.type !== 'train') return;
        if (s.train.done === 0) {
          assert.equal(s.train.base, null);
          [twin, start, before] = [s, Object.fromEntries(s.members.map((m) => [m.id, m.abilities])), {}];
        }
        const { menus, keep, ...none } = action;
        const out = step(Dopa, twin, none).state;
        const { base } = state.train;
        assert.deepEqual(Object.keys(base), state.members.map((m) => m.id));
        out.members.forEach((m, i) => {
          assert.deepEqual(base[m.id], { start: start[m.id], plain: m.abilities });
          assert.deepEqual([state.members[i].rest, state.members[i].pace], [m.rest, m.pace]);
          seen.rested += s.members[i].rest > 0;
          seen.capped += KEYS.some((k) => m.abilities[k] === 100);
          seen.changed += before[m.id] !== undefined && menus !== undefined && menus[m.id] !== before[m.id];
          seen.differs += JSON.stringify(m.abilities) !== JSON.stringify(state.members[i].abilities);
        });
        seen.spins += 1;
        seen.awakened += state.train.last.awakened.length;
        seen.reformed += state.train.last.reformed.length;
        twin = out;
        before = menus || {};
      },
    });
  }
  assert.ok(seen.spins > 4000 && Object.values(seen).every((n) => n > 100), JSON.stringify(seen));
});

test('結果の秒：この回だけメニューなしだったら、との差（extraSec）。めざす区間の前と後。年の合計（menuSec）は、走った8人の、走った区間での plain との差', () => {
  const seen = { rows: 0, none: 0, minus: 0, years: 0, sameYear: 0 };
  walk(120, (s, action, { state }) => {
    const { last, sections } = season.view(state).train;
    const menus = action.menus || {};
    const plain = step(Dopa, s, { type: 'train', place: action.place }).state.members;
    const extra = (id, no) => round(PER_POINT[no - 1] * (FIT[no - 1](state.members.find((m) => m.id === id).abilities) - FIT[no - 1](plain.find((m) => m.id === id).abilities)));
    last.members.forEach((row, i) => {
      const no = menus[row.memberId];
      if (!no) {
        seen.none += 1;
        return assert.equal(row.menu, null);
      }
      seen.rows += 1;
      const [a, b] = [s, state].map((x) => FIT[no - 1](x.members[i].abilities));
      const { name, short } = sections[no - 1];
      assert.deepEqual(row.menu, { section: { no, name, short }, before: shown(a), ...shown(b), extraSec: extra(row.memberId, no) });
      return assert.ok(row.menu.extraSec >= 0);
    });
    assert.equal(last.extraSec, sumOf(last.sections.map((x) => extra(x.memberId, x.no))));
    seen.minus += last.extraSec < 0;
  });
  for (let seed = 1; seed <= 60; seed += 1) {
    play(Dopa, season.create({ seed }), {
      choose: seed % 4 ? randomChooser(Dopa, seed) : undefined, // 4つに1つは、だれもメニューを使わない
      visit: (s) => {
        if (s.phase !== 'result') return;
        const sec = season.menuSec(s);
        const { base } = s.train;
        if (s.members.every((m) => JSON.stringify(m.abilities) === JSON.stringify(base[m.id].plain))) {
          seen.sameYear += 1;
          return assert.equal(sec, null);
        }
        assert.ok(seed % 4 > 0);
        seen.years += 1;
        return assert.equal(sec, sumOf(s.day.lineup.map((id, i) => round(PER_POINT[i] * (FIT[i](s.members.find((m) => m.id === id).abilities) - FIT[i](base[id].plain))))));
      },
    });
  }
  assert.equal(season.menuSec(play(Dopa, season.create({ seed: 1 }), { until: at('train') })), null, '走っていない年');
  assert.ok(Object.values(seen).every((n) => n > 30), JSON.stringify(seen));
});

test('手計算の例（docs/api.md 11.6節）：山 45 の部員が、役 4 × ぶれ 1.1 で 4区のメニューなら 52.92（D45 → C52）、メニューなしなら 49.4。14秒多く速くなる', () => {
  const D = loadEngineFast();
  for (const t of D.config.reel.tiers) t.growth = [4, 4];
  Object.assign(D.config.train, { memberSpread: [1.1, 1.1], awakening: { ...D.config.train.awakening, prob: 0 }, injury: { ...D.config.train.injury, prob: 0 } });
  const s = copy(play(D, D.season.create({ seed: 2 }), { until: at('train') }));
  const { runner } = D.season.view(s).train.sections[3];
  const m = s.members.find((x) => x.id === runner.memberId);
  Object.assign(m, { pace: 'normal', rest: 0 });
  m.abilities.mountain = 45;
  const { state } = step(D, s, { type: 'train', place: 'home', menus: { [m.id]: 4 } });
  near(state.train.base[m.id].start.mountain, 45);
  near(state.train.base[m.id].plain.mountain, 49.4);
  const { section, ...row } = D.season.view(state).train.last.members.find((x) => x.memberId === m.id).menu;
  assert.equal(section.no, 4);
  assert.deepEqual(row, { before: { value: 45, rank: 'D' }, value: 52, rank: 'C', extraSec: 14 });
});

// ---------------------------------------------------------------------------
// 3. 省く・断る
// ---------------------------------------------------------------------------

test('menus と keep：省いたら、だれもメニューなし（おすすめは入らない）。おすすめの決め方を差し替えても、同じ操作の結果は1文字も変わらない', () => {
  const D = loadEngineFast();
  D.advice.suggestMenus = ({ people }) => people.map(() => ({ no: 8, reason: { key: 'near', section: null } }));
  let differs = 0;
  walk(40, (s, action, { state, events }) => {
    assert.deepEqual(step(D, s, action), { state, events });
    differs += JSON.stringify(D.season.view(s).train.menus) !== JSON.stringify(season.view(s).train.menus);
    if (action.menus) return;
    assert.deepEqual(state.menus, {});
    assert.deepEqual(step(Dopa, s, { ...action, menus: {}, keep: [] }), { state, events });
    for (const m of state.members) assert.deepEqual(state.train.base[m.id].plain, s.train.done ? state.train.base[m.id].plain : m.abilities);
  });
  assert.ok(differs > 300, `${differs}`);
});

test('断る：知らない部員・知らない区間・残すメニューがない。上から順に見て、state は渡されたものそのまま。だれでも（故障中・開いていない1年生も）、どの区間でも受ける', () => {
  const spring = play(Dopa, season.create({ seed: 1 }), { until: at('train') });
  const s = deepFreeze({ ...spring, members: spring.members.map((m, i) => ({ ...m, rest: i === 2 ? 1 : 0 })) });
  const [a, b] = s.members.map((m) => m.id);
  const cases = [
    [{ menus: { m999: 1 } }, '知らない部員'], [{ menus: { [a]: 1, x: 9 } }, '知らない部員'], [{ menus: null }, '知らない部員'], [{ menus: [1] }, '知らない部員'], [{ menus: 'x' }, '知らない部員'],
    ...[0, 9, 1.5, '4', null, undefined, NaN].map((no) => [{ menus: { [a]: no } }, '知らない区間']),
    [{ menus: { [a]: 1 }, keep: [b] }, '残すメニューがない'], [{ menus: { [a]: 1 }, keep: [a, a] }, '残すメニューがない'], [{ keep: [a] }, '残すメニューがない'],
    [{ menus: { [a]: 1 }, keep: null }, '残すメニューがない'], [{ menus: { [a]: 1 }, keep: 'x' }, '残すメニューがない'], [{ menus: { [a]: 1 }, keep: new Array(1) }, '残すメニューがない'], [{ menus: {}, keep: ['toString'] }, '残すメニューがない'],
    [{ place: 'cross', menus: { x: 1 } }, '行き先を選べるのは夏だけ'], [{ place: 'moon', menus: { x: 1 } }, '知らない行き先'],
    [{ menus: { x: 9 }, keep: [b] }, '知らない部員'], [{ menus: { [a]: 9 }, keep: [b] }, '知らない区間'],
  ];
  for (const [over, reason] of cases) {
    const out = season.apply(s, { type: 'train', place: 'home', ...over });
    assert.equal(out.state, s);
    assert.deepEqual(out.events, [{ type: 'rejected', reason }], JSON.stringify(over));
  }
  for (const no of NOS) {
    const menus = Object.fromEntries(s.members.map((m) => [m.id, no]));
    assert.deepEqual(step(Dopa, s, { type: 'train', place: 'home', menus, keep: Object.keys(menus) }).state.menus, menus);
  }
});

// ---------------------------------------------------------------------------
// 4. 持ち方
// ---------------------------------------------------------------------------

test('持ち方：keep に入れた人だけが、次の回も次の年も残る。卒業した人の分は消える。keep から外すと、おすすめに戻る。保存しても同じ', () => {
  const D = loadEngineFast();
  force.pass(D);
  let s = play(D, D.season.create({ seed: 6 }), { until: at('train') });
  const [senior, junior] = [s.members[0], s.members[8]];
  assert.deepEqual([senior.grade, junior.grade], [4, 2]);
  const ownOf = (x) => Object.fromEntries(D.season.view(x).train.menus.filter((m) => m.own !== null).map((m) => [m.memberId, m.own]));
  assert.deepEqual(ownOf(s), {});
  const chosen = { ...D.season.view(s).train.board.menus, [senior.id]: 8, [junior.id]: 5 };
  s = step(D, s, { type: 'train', place: 'home', menus: chosen, keep: [senior.id, junior.id] }).state;
  assert.deepEqual([s.menus, ownOf(s)], [{ [senior.id]: 8, [junior.id]: 5 }, { [senior.id]: 8, [junior.id]: 5 }]);
  // 次の回のはじめの選び：自分で替えた人はそのまま、ほかはおすすめ
  const { board, menus } = D.season.view(s).train;
  assert.deepEqual(board.menus, Object.fromEntries(menus.map((m) => [m.memberId, m.own || m.suggested.no])));
  assert.deepEqual([board.menus[senior.id], board.menus[junior.id]], [8, 5]);
  s = play(D, s, { choose: (actions, x) => (x.phase === 'train' && x.train.done < 3 ? { type: 'train', place: 'home', menus: D.season.view(x).train.board.menus, keep: Object.keys(x.menus) } : actions[0]), until: at('recruit', 2) });
  assert.deepEqual(s.menus, { [junior.id]: 5 }, '4年生の分は消える');
  const read = D.save.unpack(D.save.pack({ profile: D.save.emptyProfile(), run: s }));
  assert.deepEqual([read.broken, read.run], [false, s]);
  const next = play(D, read.run, { until: at('train') });
  assert.deepEqual(ownOf(next), { [junior.id]: 5 });
  // おすすめに戻す
  const back = step(D, next, { type: 'train', place: 'home', menus: D.season.view(next).train.board.menus, keep: [] }).state;
  assert.deepEqual([back.menus, ownOf(back)], [{}, {}]);
  assert.deepEqual(D.season.view(back).train.board.menus, Object.fromEntries(D.season.view(back).train.menus.map((m) => [m.memberId, m.suggested.no])));
});

test('保存の往復：でたらめなメニューで進めた毎年の春が、1文字も変わらずに読める。契約の終わりまで、menus はいる部員の分だけ', () => {
  let kept = 0;
  for (let seed = 1; seed <= 80; seed += 1) {
    play(Dopa, season.create({ seed }), {
      choose: randomChooser(Dopa, seed),
      visit: (s, action, { state }) => {
        assert.ok(Object.keys(state.menus).every((id) => state.members.some((m) => m.id === id)));
        if (state.phase !== 'recruit') return;
        kept += Object.keys(state.menus).length;
        assert.equal(state.train.base, null);
        assert.deepEqual(save.unpack(save.pack({ profile: save.emptyProfile(), run: state })), { profile: save.emptyProfile(), run: state, broken: false });
      },
    });
  }
  assert.ok(kept > 300, `${kept}`);
});

// ---------------------------------------------------------------------------
// 5. 正月の見込みと、おすすめ
// ---------------------------------------------------------------------------

// 今年の残りの回と、来年1年ぶん（[行き先の倍率（KEYS の順）, 役の表]）。place：次の回の行き先
function roundsOf(s, place) {
  const huge = s.mode === 'easy' ? 3 : 1;
  const tiers = (times) => [[0.2, 0], [0.42, 1.5], [0.24, 3.5], [0.1, 5.5], [0.035 * times, 9], [0.005 * times, 15]].map(([p, growth]) => [p / (1 + 0.04 * (times - 1)), growth]);
  const year = [PLACES.home, CAMPS, PLACES.home].map((times) => [times, tiers(huge)]);
  const left = year.slice(s.train.done);
  if (place) left[0] = [PLACES[place], tiers(huge * (place === 'abroad' ? 3 : 1))];
  return [left, year];
}
// 手で書き直した伸び：区間 no（0 はメニューなし）のメニューで rounds を回したあとの、小数の能力
function grow({ abilities, rest, pace }, rounds, no) {
  const now = { ...abilities };
  rounds.forEach(([times, tiers], n) => {
    if (n < rest) return;
    KEYS.forEach((k, j) => {
      const each = times[j] * (no ? TIMES[no - 1][j] : 1) * pace * 1.12;
      now[k] = Math.min(100, now[k] + sumOf(tiers.map(([p, growth]) => p * Math.min(100 - now[k], growth * each))) + WAKE);
    });
  });
  return now;
}
const personOf = (s, m) => ({ abilities: m.abilities, rest: m.rest, pace: m.grade === 1 && s.train.done === 0 ? READ_TIMES[m.read] : PACE_TIMES[m.pace] });

test('trainBoard：正月と来年の正月（8区間ぶん）が手計算と同じ。並びは、そのメニューでいちばん速い8人。sec はいまの並びとの差、diffSec は全員おすすめとの差。state は変えない', () => {
  const seen = { boards: 0, last: 0, rested: 0, closed: 0, better: 0, worse: 0, placed: 0 };
  walk(40, (s, action) => {
    const view = season.view(s).train;
    const frozen = deepFreeze(copy(s));
    const menus = action.menus || {};
    const place = view.places[s.seed % view.places.length].key;
    const board = engine.trainBoard(frozen, { menus, place });
    seen.boards += 1;
    seen.last += s.year === 4;
    seen.placed += place !== 'home';
    assert.deepEqual([board.place, board.menus], [place, menus]);
    const [left, year] = roundsOf(s, place);
    const grown = s.members.map((m) => ({ id: m.id, abilities: grow(personOf(s, m), left, menus[m.id] || 0) }));
    board.members.forEach((row, i) => {
      const m = s.members[i];
      const person = personOf(s, m);
      seen.rested += m.rest > 0;
      seen.closed += m.grade === 1 && s.train.done === 0;
      const stays = m.grade < 4 && s.year < 4;
      const options = NOS.map((no) => ({
        no, then: shown(FIT[no - 1](grow(person, left, no))), next: stays ? shown(FIT[no - 1](grow(person, [...left, ...year], no))) : null,
      }));
      const no = menus[m.id] || null;
      const team = board.team.find((t) => t.memberId === m.id);
      assert.deepEqual(row, { memberId: m.id, section: no, then: no && options[no - 1].then, next: no && options[no - 1].next, runs: team ? team.no : null, options });
      if (team && team.no === no) assert.deepEqual(team.then, row.then, '走る区間で育てる人は、2つの段の数が同じ');
    });
    assert.deepEqual(board.team.map((t) => t.no), NOS);
    const lineup = Dopa.race.fastestRunners(grown);
    assert.deepEqual(board.team.map((t) => t.memberId), lineup);
    const fitOf = (id, i, list) => FIT[i](list.find((m) => m.id === id).abilities);
    board.team.forEach((t, i) => {
      const fit = fitOf(t.memberId, i, grown);
      assert.deepEqual(t.then, shown(fit));
      assert.ok(Math.abs(t.sec - PER_POINT[i] * (fit - fitOf(view.sections[i].runner.memberId, i, s.members))) <= 0.5 + 1e-6);
    });
    assert.equal(board.sec, sumOf(board.team.map((t) => t.sec)));
    const best = engine.trainBoard(s, { menus: Object.fromEntries(view.menus.map((m) => [m.memberId, m.suggested.no])), place });
    assert.deepEqual([board.diffSec, best.diffSec], [board.sec - best.sec, 0]);
    seen.better += board.diffSec > 0;
    seen.worse += board.diffSec < 0;
    // はじめの選びで、行き先を省いたもの ＝ view の board。行き先は best
    assert.deepEqual(engine.trainBoard(s, { menus: view.board.menus }), view.board);
    assert.equal(view.board.place, view.board.places.find((p) => p.best).key);
    assert.deepEqual(copy(season.view(s, { lazy: true }).train), copy(view), '読まれたときに作っても同じ');
  });
  const { better, ...rest } = seen; // でたらめに選んで、おすすめより速くなることは、めったにない
  assert.ok(better > 0 && Object.values(rest).every((n) => n > 50), JSON.stringify(seen));
});

test('trainBoard：練習の回でないとき・受けない行き先・おかしなメニューは例外', () => {
  const recruit = season.create({ seed: 1 });
  const spring = play(Dopa, recruit, { until: at('train') });
  const done = play(Dopa, spring, { until: (s) => s.train.done === 3 });
  for (const s of [recruit, done, step(Dopa, done, { type: 'next' }).state]) assert.throws(() => engine.trainBoard(s, { menus: {} }), /練習の回ではない/);
  const [{ id }] = spring.members;
  for (const [options, reason] of [[{ menus: { [id]: 9 } }, /知らない区間/], [{ menus: { x: 1 } }, /知らない部員/], [{ menus: null }, /知らない部員/], [{ place: 'cross' }, /夏だけ/], [{ place: 'moon' }, /知らない行き先/]]) {
    assert.throws(() => engine.trainBoard(spring, options), reason);
  }
  assert.throws(() => engine.trainBoard({ ...toSummer(Dopa, spring), money: 0 }, { place: 'cross' }), /部費が足りない/);
});

test('おすすめ：並びの8人は走る区間。控えの1〜3年は、4年生がいま走る区間に1人ずつ（来年の正月の、適性 × 係数の合計がいちばん大きい組）。残りの控えは、秒の差がいちばん小さい区間。最後の年は next がない', () => {
  const seen = { run: 0, next: 0, near: 0, last: 0, two: 0 };
  walk(300, (s) => {
    const { sections, menus, grid } = season.view(s).train;
    assert.deepEqual(grid.map((m) => [m.memberId, m.grade, m.leaves]), s.members.map((m) => [m.id, m.grade, m.grade === 4]));
    for (const row of grid) assert.deepEqual(row.now, FIT.map((fit) => shown(fit(s.members.find((m) => m.id === row.memberId).abilities))));
    const at_ = new Map(sections.map((x) => [x.runner.memberId, x.no]));
    assert.deepEqual(menus.map((m) => m.memberId), s.members.map((m) => m.id));
    const of = (key) => menus.filter((m) => m.suggested.reason.key === key);
    for (const { suggested } of menus) {
      const { name, short } = sections[suggested.no - 1];
      assert.deepEqual(suggested.reason.section, { no: suggested.no, name, short });
      seen[suggested.reason.key] += 1;
    }
    assert.deepEqual(Object.fromEntries(of('run').map((m) => [m.memberId, m.suggested.no])), Object.fromEntries(at_));
    const find = (id) => s.members.find((m) => m.id === id);
    const bench = s.members.filter((m) => !at_.has(m.id));
    const leaving = sections.filter((x) => find(x.runner.memberId).grade === 4).map((x) => x.no);
    const young = s.year === 4 ? [] : bench.filter((m) => m.grade < 4);
    assert.deepEqual(of('next').map((m) => m.suggested.no).sort(), s.year === 4 ? [] : leaving, '抜ける区間を、1人ずつ');
    assert.ok(of('next').every((m) => young.some((x) => x.id === m.memberId)));
    seen.last += s.year === 4;
    seen.two += of('next').length >= 2;
    if (of('next').length) {
      const rounds = roundsOf(s).flat();
      const gain = (m, no) => PER_POINT[no - 1] * FIT[no - 1](grow(personOf(s, m), rounds, no));
      // 全部の割り当て方の中で、いちばん大きい合計
      const most = (nos, people) => (nos.length ? Math.max(...people.map((m) => gain(m, nos[0]) + most(nos.slice(1), people.filter((x) => x !== m)))) : 0);
      const got = sumOf(of('next').map((m) => gain(find(m.memberId), m.suggested.no)));
      assert.ok(got >= most(leaving, young) - 1e-6);
    }
    for (const { memberId, suggested } of of('near')) {
      const late = NOS.map((no) => PER_POINT[no - 1] * (FIT[no - 1](find(sections[no - 1].runner.memberId).abilities) - FIT[no - 1](find(memberId).abilities)));
      assert.equal(suggested.no, late.findIndex((x) => x <= Math.min(...late) + 1e-6) + 1);
    }
  });
  assert.ok(Object.values(seen).every((n) => n > 100), JSON.stringify(seen));
});

test('おすすめ：能力がみな同じ控えなら、一覧で先の人が、番号の小さい区間', () => {
  const s = copy(play(Dopa, season.create({ seed: 1 }), { until: at('train') }));
  // 4年の3人が2・4・7区を走り、控えの4人（どれも1〜3年）は同じ能力
  const level = (v, over) => ({ speed: v, stamina: v, mountain: v, rough: v, nerve: v, ...over });
  s.members.forEach((m, i) => Object.assign(m, { rest: 0, pace: 'normal', read: 'steady', abilities: level(i < 8 ? 40 : 20) }));
  Object.assign(s.members[0].abilities, { speed: 60, stamina: 60 });
  s.members[1].abilities.mountain = 80;
  s.members[2].abilities.stamina = 90;
  const { menus, sections } = season.view(s).train;
  assert.deepEqual(sections.filter((x) => ['m001', 'm002', 'm003'].includes(x.runner.memberId)).map((x) => x.no), [2, 4, 7]);
  const bench = menus.slice(8);
  assert.deepEqual(bench.map((m) => [m.suggested.no, m.suggested.reason.key]).slice(0, 3), [[2, 'next'], [4, 'next'], [7, 'next']]);
  assert.equal(bench[3].suggested.reason.key, 'near');
});

test('自校の突破の見込みは、メニューを替えても動かない（春と秋。丸めの ±1 まで）。夏の合宿は少し動く', () => {
  const seen = { usual: 0, camp: 0 };
  walk(25, (s, action) => {
    if (s.exempt) return;
    const boards = [{}, action.menus || {}, ...[1, 4, 7].map((no) => Object.fromEntries(s.members.map((m) => [m.id, no])))].map((menus) => engine.trainBoard(s, { menus }).places);
    for (const [i, { key }] of boards[0].entries()) {
      const chances = boards.map((places) => places[i].chance);
      const spread = Math.max(...chances) - Math.min(...chances);
      if (['home', 'abroad', 'sales'].includes(key)) {
        seen.usual += 1;
        assert.ok(spread <= 1, `${key} ${chances}`);
      } else seen.camp += spread > 1;
    }
  });
  assert.ok(seen.usual > 150 && seen.camp > 5, JSON.stringify(seen));
});

test('見込みが当たる（正月と来年の正月）：全員を1つの区間のメニューで育てたときの、その区間の適性が、同じ場面から600回ずつ回した平均と ±10% 以内', () => {
  let looked = 0;
  for (const [seed, year, done, no, place] of [[1, 1, 0, 4], [2, 1, 1, 7, 'altitude'], [3, 2, 0, 2], [5, 3, 1, 5, 'abroad'], [8, 4, 2, 1], [6, 2, 1, 8, 'sales']]) {
    const s = { ...stateAt(Dopa, seed, year, done, ADVISED), money: 240 };
    for (const { memberId, then, next, actualThen, actualNext } of boardOdds(Dopa, s, 600, no, place)) {
      assert.ok(Math.abs(then + 0.5 - actualThen) <= actualThen * 0.1, `シード${seed} ${memberId} ${no}区 正月 ${then} 実際 ${actualThen}`);
      if (next !== null) assert.ok(Math.abs(next + 0.5 - actualNext) <= actualNext * 0.1, `シード${seed} ${memberId} ${no}区 来年 ${next} 実際 ${actualNext}`);
      looked += next === null ? 1 : 2;
    }
  }
  assert.ok(looked > 100, `${looked}`);
});

test('勧誘の表と練習の表が食い違わない：いまの部員の、来年の正月（契約の最後の年は、今年の正月）のマスは、取り終えたあとの春の trainBoard の options と、8区間とも同じ数', () => {
  const seen = { cells: 0, last: 0 };
  for (let seed = 1; seed <= 60; seed += 1) {
    play(Dopa, season.create({ seed }), {
      choose: randomChooser(Dopa, seed),
      visit: (s, action, { state }) => {
        if (s.phase !== 'recruit') return;
        const { grid } = season.view(s).recruit;
        const { members } = season.view(state).train.board;
        for (const row of grid.members.filter((m) => m.next)) {
          const { options } = members.find((m) => m.memberId === row.memberId);
          assert.deepEqual(options.map((o) => (grid.isLastYear ? o.then : o.next)), row.next);
          seen.cells += 8;
          seen.last += grid.isLastYear;
        }
      },
    });
  }
  assert.ok(seen.cells > 5000 && seen.last > 300, JSON.stringify(seen));
});
