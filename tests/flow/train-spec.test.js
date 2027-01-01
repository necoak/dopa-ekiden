'use strict';
// 練習のスピンを、企画書の文から確かめる（持ち主：qa。T-101 の検証で足した）。
//
// 期待値は docs/game-design.md 3節（素質の表、開く瞬間、改心）・5節（役の表、行き先の表、覚醒・故障・処理の順）と8節（接待）、
// docs/api.md 1節（乱数の約束）と6節（開く・改心のイベントの形と順）から写した数。config.js の値は期待値に使わない。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');

const Dopa = loadEngineFast();
const [NORMAL, EASY] = Dopa.config.modes;
const KEYS = ['speed', 'stamina', 'mountain', 'rough', 'nerve'];
const PLACES = ['home', 'cross', 'altitude', 'abroad', 'sales']; // 企画書5節「練習の行き先」の表の順（方針と夏合宿の代わり）
const PACE_TIMES = { genius: 1.25, early: 0.7, normal: 1, late: 1.8, lazy: 0.4 }; // 企画書3節の素質の表の「練習の伸び」
const PACE_OF = ['genius', 'early', 'normal', 'late', 'lazy'];
// その素質がありうる見立て（企画書3節の段と見立ての表）
const READ_OF = { genius: 'promising', early: 'finished', normal: 'steady', late: 'upside', lazy: 'gamble' };
const TIMES = { home: [1, 1, 1, 1, 1], cross: [1, 1, 1.8, 1.8, 1], altitude: [1.6, 2.2, 1, 1, 1], abroad: [1.6, 1.6, 1.6, 1.6, 1.6], sales: [0.9, 0.9, 0.9, 0.9, 0.9] };

const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs) => {
  const m = avg(xs);
  return Math.sqrt(avg(xs.map((x) => (x - m) ** 2)));
};
const near = (got, want, tol, label) => assert.ok(Math.abs(got - want) <= tol, `${label}：${got.toFixed(5)}（企画書からの値 ${want} ± ${tol}）`);
// 80 から上は伸びが半分（企画書5節）
const raised = (v, g) => (v >= 80 ? v + g / 2 : v + g <= 80 ? v + g : 80 + (v + g - 80) / 2);
const rateNear = (hit, n, p, label) => near(hit / n, p, 4 * Math.sqrt((p * (1 - p)) / n), label);

const squad = (value = 40, n = 12) =>
  Array.from({ length: n }, (_, i) => ({
    id: `q${String(i + 1).padStart(3, '0')}`,
    name: `部員 ${i + 1}`,
    grade: 1 + (i % 4),
    type: 'sprint',
    pace: PACE_OF[i % 5],
    read: READ_OF[PACE_OF[i % 5]],
    abilities: Object.fromEntries(KEYS.map((k) => [k, value])),
    delta: Object.fromEntries(KEYS.map((k) => [k, 0])),
    rest: 0,
    prizes: [],
  }));

const spin = ({ seed = 1, year = 1, index = 1, mode = NORMAL, place = 'home', members = squad() } = {}, D = Dopa) =>
  D.train.spin({ seed, year, index, mode, place, members });

test('qa 5節の役の表：通常は 20・42・24・10・3.5・0.5%。接待は特大とドパ級の重みが3倍', () => {
  const table = [
    ['伸びなし', 0.2, 0, 0, false],
    ['小', 0.42, 1, 2, false],
    ['中', 0.24, 3, 4, false],
    ['大', 0.1, 5, 6, false],
    ['特大', 0.035, 8, 10, true],
    ['ドパ級', 0.005, 14, 16, true],
  ];
  const n = 40000;
  for (const [mode, times] of [[NORMAL, 1], [EASY, 3]]) {
    const count = {};
    const bases = {};
    for (let seed = 0; seed < n; seed += 1) {
      for (const r of spin({ seed: seed + 70000, mode, members: squad(40, 1) }).result.reels) {
        count[r.tierLabel] = (count[r.tierLabel] || 0) + 1;
        (bases[r.tierLabel] ||= new Map()).set(r.base, (bases[r.tierLabel].get(r.base) || 0) + 1);
      }
    }
    const weight = table.map(([, p, , , huge]) => (huge ? p * times : p));
    const sum = weight.reduce((a, b) => a + b, 0);
    table.forEach(([label, , low, high], i) => {
      rateNear(count[label], n * 5, weight[i] / sum, `${mode.key} ${label}`);
      const got = [...bases[label].keys()].sort((a, b) => a - b);
      assert.deepEqual(got, Array.from({ length: high - low + 1 }, (_, j) => low + j), `${label} の伸びの幅`);
    });
  }
});

test('qa 5節：伸び＝役 × 行き先 × 部員のぶれ 0.8〜1.44 × 素質。覚醒は倍率を掛けず、違う能力2つに +8。改心した回の伸びは 0.4倍のまま', () => {
  const spreads = [];
  let awakenedSeen = 0;
  let reformedSeen = 0;
  let capped = 0;
  let slowed = 0;
  for (const place of PLACES) {
    for (const index of [1, 2, 3]) {
      for (let seed = 1; seed <= 400; seed += 1) {
        // 能力は1・60・85から。80 から上のぶんは伸びが半分（D-069）なので、60からは途中で、85からははじめから半分。
        // 頭打ちの能力は比から外して、別に確かめる
        const start = [1, 60, 85][seed % 3];
        const input = squad(start);
        const { members, result } = spin({ seed, index, place, members: input });
        for (const m of members) {
          const before = input.find((x) => x.id === m.id);
          const woke = result.awakened.find((a) => a.memberId === m.id);
          if (woke) {
            awakenedSeen += 1;
            assert.equal(new Set(woke.abilities).size, 2);
            assert.ok(woke.abilities.every((k) => KEYS.includes(k)));
          }
          // 倍率は、回す前の素質のもの（改心した回は 0.4 のまま）
          const times = PACE_TIMES[before.pace];
          if (before.pace !== m.pace) reformedSeen += 1;
          const units = KEYS.map((k, i) => result.reels[i].base * TIMES[place][i] * times);
          const extra = KEYS.map((k) => (woke && woke.abilities.includes(k) ? 8 : 0));
          const ratios = [];
          const full = [];
          KEYS.forEach((k, i) => {
            const grown = m.abilities[k] - start - extra[i]; // 覚醒の +8 には、素質の倍率を掛けない
            if (m.abilities[k] >= 100) full.push(i);
            else if (units[i] === 0) near(grown, 0, 1e-9, `${place} 伸びなしの能力 ${k}`);
            else {
              // 伸び半分を戻して、掛けた数（役 × 行き先 × 素質 × ぶれ）を出す
              const flat = start >= 80 ? grown * 2 : start + grown <= 80 ? grown : 80 - start + (grown - (80 - start)) * 2;
              if (start + grown > 80) slowed += 1;
              ratios.push(flat / units[i]);
            }
          });
          for (const r of ratios) near(r, ratios[0], 1e-9, `${place} ${index}回目 5能力で同じぶれ`);
          for (const i of full) {
            capped += 1;
            assert.ok(raised(start, units[i] * (ratios.length ? ratios[0] : 1.44)) + extra[i] >= 100 - 1e-9, `${place} 100で止まったのに、足りない`);
          }
          if (ratios.length) spreads.push(ratios[0]);
        }
      }
    }
  }
  assert.ok(awakenedSeen > 500 && reformedSeen > 30, `${awakenedSeen} ${reformedSeen}`);
  assert.ok(capped > 0 && capped < spreads.length / 20, `頭打ちの能力 ${capped}`);
  assert.ok(slowed > 1000, `80 を超えて伸びた能力 ${slowed}`);
  assert.ok(Math.min(...spreads) >= 0.8 - 1e-9 && Math.max(...spreads) <= 1.44 + 1e-9);
  near(avg(spreads), 1.12, 0.005, 'ぶれの平均');
  near(sd(spreads), 0.64 / Math.sqrt(12), 0.005, 'ぶれの散り（0.8〜1.44 の一様）');
});

test('qa 5節・8節：覚醒は4%（行き先・接待で変わらない）。故障は3%、高所は2倍、接待は半分（夏だけの倍はない）', () => {
  const n = 6000;
  const cases = [
    [NORMAL, 'home', 1, 0.03],
    [NORMAL, 'home', 2, 0.03],
    [NORMAL, 'cross', 2, 0.03],
    [NORMAL, 'abroad', 2, 0.03],
    [NORMAL, 'sales', 2, 0.03],
    [NORMAL, 'altitude', 2, 0.06],
    [NORMAL, 'home', 3, 0.03],
    [EASY, 'home', 1, 0.015],
    [EASY, 'home', 2, 0.015],
    [EASY, 'altitude', 2, 0.03],
  ];
  for (const [mode, place, index, injury] of cases) {
    let hurt = 0;
    let woke = 0;
    for (let seed = 0; seed < n; seed += 1) {
      const { result } = spin({ seed: 30000 + seed, mode, place, index });
      hurt += result.injured.length;
      woke += result.awakened.length;
    }
    rateNear(hurt, n * 12, injury, `故障 ${mode.key} ${place} ${index}回目`);
    rateNear(woke, n * 12, 0.04, `覚醒 ${mode.key} ${place} ${index}回目`);
  }
});

test('qa 5節の故障と処理の順：1年の3回と翌春を続けて、故障の次の1回だけ伸びず、そのあと治る（接待・通常、行き先）', () => {
  let injuredSeen = 0;
  let autumnSeen = 0;
  for (let seed = 1; seed <= 1500; seed += 1) {
    const mode = seed % 2 ? NORMAL : EASY;
    let members = squad(30);
    const resting = new Set();
    for (let turn = 0; turn < 6; turn += 1) {
      const year = 1 + Math.floor(turn / 3);
      const index = 1 + (turn % 3);
      const out = spin({ seed, year, index, mode, place: PLACES[(seed + turn) % 3], members });
      const { result } = out;
      assert.deepEqual(result.recovered.map((r) => r.memberId).sort(), [...resting].sort(), `seed ${seed} turn ${turn} 治る部員`);
      out.members.forEach((m, i) => {
        const before = members[i];
        const hurt = result.injured.some((x) => x.memberId === m.id);
        const woke = result.awakened.some((x) => x.memberId === m.id);
        if (resting.has(m.id)) {
          assert.deepEqual(m.abilities, before.abilities, `seed ${seed} turn ${turn}：故障中なのに伸びた`);
          assert.ok(!hurt && !woke, '故障中なのに故障・覚醒した');
          assert.equal(Dopa.member.isInjured(m), false, '休んだ回の終わりに治る');
        } else {
          KEYS.forEach((k, j) => {
            const least = result.reels[j].base > 0 && before.abilities[k] < 100 ? 1e-9 : 0; // 100 は頭打ち（4節）
            assert.ok(m.abilities[k] - before.abilities[k] >= least, `seed ${seed} turn ${turn}：故障した回も伸びる`);
          });
          assert.equal(Dopa.member.isInjured(m), hurt);
          assert.equal(Dopa.member.canRun(m), !hurt);
        }
      });
      for (const x of result.injured) assert.equal(x.outForRace, index === 3);
      injuredSeen += result.injured.length;
      if (index === 3) {
        autumnSeen += result.injured.length;
        assert.ok(out.members.filter((m) => Dopa.member.canRun(m)).length >= 8);
      }
      resting.clear();
      for (const x of result.injured) resting.add(x.memberId);
      members = out.members;
    }
  }
  assert.ok(injuredSeen > 1000 && autumnSeen > 200, `${injuredSeen} ${autumnSeen}`);
});

test('qa 5節：秋の故障は4人まで。当たった部員のうち並びの先の4人で、覚醒や伸びは減らない。春・夏に上限はない', () => {
  // 故障の確率を上げた写し2つ（上限あり・上限を外したもの）で比べる
  const capped = loadEngineFast();
  capped.config.train.injury.prob = 0.6;
  const free = loadEngineFast();
  free.config.train.injury.prob = 0.6;
  free.config.train.injury.outMax = 99;
  let over = 0;
  for (let seed = 1; seed <= 500; seed += 1) {
    const a = spin({ seed, index: 3 }, capped);
    const b = spin({ seed, index: 3 }, free);
    if (b.result.injured.length > 4) over += 1;
    // 「先の4人」は、渡した部員の並びの順で数える（上限を外した側の出力の順は当てにしない）
    const hit = squad().map((m) => m.id).filter((id) => b.result.injured.some((x) => x.memberId === id));
    assert.deepEqual(a.result.injured.map((x) => x.memberId), hit.slice(0, 4), `seed ${seed}`);
    assert.deepEqual(a.members.map((m) => m.abilities), b.members.map((m) => m.abilities));
    assert.deepEqual(a.result.awakened, b.result.awakened);
    assert.ok(a.members.filter((m) => capped.member.canRun(m)).length >= 8);
    for (const index of [1, 2]) assert.deepEqual(spin({ seed, index }, capped).result.injured, spin({ seed, index }, free).result.injured);
  }
  assert.ok(over > 400, `上限に当たった例が ${over} しかない`);
});

test('qa 乱数の約束：行き先を変えても、リールの役（海外は、どのリールも自校と同じかよい）と、部員ごとの覚醒の当たり外れ・能力・ぶれは同じ', () => {
  const order = ['伸びなし', '小', '中', '大', '特大', 'ドパ級'];
  let better = 0;
  for (let seed = 1; seed <= 500; seed += 1) {
    for (const index of [1, 2, 3]) {
      const runs = Object.fromEntries(PLACES.map((place) => [place, spin({ seed, year: 3, index, place })]));
      for (const place of PLACES) {
        assert.deepEqual(runs[place].result.awakened, runs.home.result.awakened);
        if (place !== 'abroad') assert.deepEqual(runs[place].result.reels.map((x) => [x.tier, x.base]), runs.home.result.reels.map((x) => [x.tier, x.base]));
      }
      runs.abroad.result.reels.forEach((x, i) => {
        const home = order.indexOf(runs.home.result.reels[i].tierLabel);
        assert.ok(order.indexOf(x.tierLabel) >= home, `seed ${seed} ${index}回目 ${i + 1}本目`);
        better += order.indexOf(x.tierLabel) > home ? 1 : 0;
      });
    }
  }
  assert.ok(better > 300, String(better));
});

test('qa 乱数の約束：部員の故障や人数は、リールと、ほかの部員の伸び・覚醒・故障を動かさない', () => {
  for (let seed = 1; seed <= 500; seed += 1) {
    const full = spin({ seed, index: 1 });
    const members = squad();
    members[0].rest = 1;
    members[5].rest = 1;
    for (const other of [spin({ seed, index: 1, members }), spin({ seed, index: 1, members: squad().slice(1).reverse() })]) {
      assert.deepEqual(other.result.reels.map((x) => [x.tier, x.base]), full.result.reels.map((x) => [x.tier, x.base]));
      for (const m of other.members) {
        if (m.rest === 0 && other.result.recovered.some((r) => r.memberId === m.id)) continue;
        assert.deepEqual(m, full.members.find((x) => x.id === m.id));
      }
    }
  }
});

test('qa T-610 の6：素質の倍率は、覚醒・故障・治る部員・リールを動かさない（全員の素質を替えて比べる）。改心はサボり癖だけ', () => {
  let woke = 0;
  let hurt = 0;
  let reformed = 0;
  for (let seed = 1; seed <= 600; seed += 1) {
    const options = { seed, year: 1 + (seed % 4), index: 1 + (seed % 3), place: PLACES[seed % 5] };
    const base = squad(30);
    base[seed % 12].rest = 1;
    const runs = PACE_OF.map((pace) => spin({ ...options, members: base.map((m) => ({ ...structuredClone(m), pace, read: READ_OF[pace] })) }));
    runs.forEach((run, i) => {
      assert.deepEqual(run.result.reels.map((x) => [x.tier, x.base]), runs[0].result.reels.map((x) => [x.tier, x.base]));
      for (const key of ['awakened', 'injured', 'recovered']) assert.deepEqual(run.result[key], runs[0].result[key], `seed ${seed} ${key}`);
      assert.deepEqual(run.members.map((m) => m.rest), runs[0].members.map((m) => m.rest));
      if (PACE_OF[i] !== 'lazy') assert.deepEqual(run.result.reformed, [], `seed ${seed} ${PACE_OF[i]} が改心した`);
    });
    reformed += runs[4].result.reformed.length;
    woke += runs[0].result.awakened.length;
    hurt += runs[0].result.injured.length;
  }
  assert.ok(woke > 100 && hurt > 100 && reformed > 50, `${woke} ${hurt} ${reformed}`);
});

test('qa 4節：能力は 1〜100（99.9 から伸ばしても超えない）。覚醒も超えない', () => {
  let woke = 0;
  for (let seed = 1; seed <= 500; seed += 1) {
    for (const value of [1, 99.9]) {
      const { members, result } = spin({ seed, index: 2, place: PLACES[seed % 5], members: squad(value) });
      woke += result.awakened.length;
      for (const m of members) for (const k of KEYS) assert.ok(m.abilities[k] >= 1 && m.abilities[k] <= 100, `${m.abilities[k]}`);
    }
  }
  assert.ok(woke > 100);
});

test('qa api.md 6節と PO の読み方：gain は部員全員の平均の伸び（故障中は0、覚醒と100で止まった分は入れない）。delta・rankUp・イベントが結果と合う', () => {
  // 企画書4節のランク（下の境目）
  const rankIndex = (t) => [0, 20, 30, 40, 50, 60, 70, 80].filter((min) => Math.floor(t) >= min).length;
  const RANK = ['G', 'F', 'E', 'D', 'C', 'B', 'A', 'S'];
  let rankUps = 0;
  for (let seed = 1; seed <= 600; seed += 1) {
    const value = seed % 3 === 0 ? 97.5 : 28.7 + (seed % 5);
    const members = squad(value);
    members[seed % 12].rest = 1;
    const input = structuredClone(members);
    const out = spin({ seed, index: 1 + (seed % 3), place: PLACES[seed % 5], members });
    assert.deepEqual(members, input, '渡した部員を書き換えた');
    const { result, events } = out;
    result.reels.forEach((r, i) => {
      const k = KEYS[i];
      const grown = out.members.map((m, j) => {
        const woke = result.awakened.find((a) => a.memberId === m.id && a.abilities.includes(k));
        const diff = m.abilities[k] - input[j].abilities[k];
        if (!woke) return diff;
        // 覚醒した能力で 100 に当たった部員は、役の分を分けられないので、下で幅を持たせる
        return m.abilities[k] < 100 ? diff - 8 : null;
      });
      if (grown.includes(null)) return;
      near(r.gain, avg(grown), 0.05 + 1e-9, `${k} の gain`);
    });
    const ups = [];
    out.members.forEach((m, j) => {
      for (const k of KEYS) assert.equal(m.delta[k], Math.floor(m.abilities[k]) - Math.floor(input[j].abilities[k]));
      const before = rankIndex(avg(KEYS.map((k) => input[j].abilities[k])));
      const after = rankIndex(avg(KEYS.map((k) => m.abilities[k])));
      if (after > before) ups.push({ type: 'rankUp', memberId: m.id, name: m.name, rank: RANK[after - 1] });
    });
    rankUps += ups.length;
    const of = (type) => events.filter((e) => e.type === type);
    assert.deepEqual(of('rankUp'), ups);
    const groups = [['reelStopped', result.reels], ['opened', result.opened], ['awakened', result.awakened], ['reformed', result.reformed], ['injured', result.injured], ['recovered', result.recovered]];
    for (const [type, rows] of groups) assert.deepEqual(of(type), rows.map((row) => ({ type, ...row })));
    // 順は reelStopped → opened → awakened → reformed → injured → recovered → rankUp（api.md 6節）
    assert.deepEqual(events.map((e) => e.type), [...groups.flatMap(([type, rows]) => rows.map(() => type)), ...ups.map(() => 'rankUp')]);
    assert.deepEqual(JSON.parse(JSON.stringify(out)), out);
  }
  assert.ok(rankUps > 100);
});

// 企画書3節「開く瞬間」と docs/api.md 6・7節。素質の言葉は素質の表、見立ての言葉と賭けは段と見立ての表から写す
const PACE_TEXT = {
  genius: ['天才', 'はじめから強く、まだ伸びる', 'hit'],
  early: ['早熟', 'はじめから強いが、伸びは小さい', 'even'],
  normal: ['凡才', '強さも伸びも、ふつう', 'even'],
  late: ['晩成', 'はじめは弱いが、大きく化ける', 'hit'],
  lazy: ['サボり癖', 'ほとんど伸びない', 'miss'],
};
const paceView = (key) => ({ key, label: PACE_TEXT[key][0], note: PACE_TEXT[key][1] });
const READ_TEXT = { finished: ['完成型', ['small', '小', 1]], promising: ['大器かも', ['mid', '中', 2]], steady: ['堅実', ['small', '小', 1]], upside: ['伸びしろ', ['mid', '中', 2]], gamble: ['大ばくち', ['big', '大', 3]] };

test('qa 3節・api 6節：開くのは、その年の1回目の練習の1年生だけ。素質・当たり外れ・見立て・賭けが、members の順に1人1つ', () => {
  const moods = new Set();
  for (let seed = 1; seed <= 300; seed += 1) {
    const members = squad(30);
    members.forEach((m, i) => {
      m.pace = PACE_OF[(i + seed) % 5];
      m.read = READ_OF[m.pace];
    });
    const rookies = members.filter((m) => m.grade === 1);
    assert.equal(rookies.length, 3);
    const want = rookies.map((m) => {
      const [label, [key, stake, level]] = READ_TEXT[m.read];
      moods.add(PACE_TEXT[m.pace][2]);
      return { memberId: m.id, name: m.name, pace: paceView(m.pace), mood: PACE_TEXT[m.pace][2], read: { key: m.read, label }, stake: { key, label: stake, level } };
    });
    for (const year of [1, 3]) assert.deepEqual(spin({ seed, year, index: 1, members: structuredClone(members) }).result.opened, want, `seed ${seed}`);
    for (const index of [2, 3]) assert.deepEqual(spin({ seed, index, members: structuredClone(members) }).result.opened, [], `seed ${seed} ${index}回目`);
  }
  assert.deepEqual([...moods].sort(), ['even', 'hit', 'miss']);
});

test('qa 3節「改心」：サボり癖が、開いたあとに覚醒したら凡才。開いた回は変わらない。次の回の伸びは 1倍。残っている部員は1回目でも変わる', () => {
  const E = loadEngineFast();
  E.config.train.awakening.prob = 1; // 全員が覚醒する写し
  E.config.train.injury.prob = 0;
  const lazy = () => squad(30).map((m) => ({ ...m, pace: 'lazy', read: 'gamble' }));
  const reformedIds = (out) => out.result.reformed.map((r) => r.memberId);
  const rookies = lazy().filter((m) => m.grade === 1).map((m) => m.id);
  const veterans = lazy().filter((m) => m.grade > 1).map((m) => m.id);
  for (let seed = 1; seed <= 100; seed += 1) {
    const first = spin({ seed, index: 1, members: lazy() }, E);
    assert.deepEqual(reformedIds(first), veterans, `seed ${seed}：1回目は、残っている部員だけ`);
    for (const m of first.members) assert.equal(m.pace, rookies.includes(m.id) ? 'lazy' : 'normal');
    assert.deepEqual(first.result.reformed, veterans.map((id) => ({ memberId: id, name: first.members.find((m) => m.id === id).name, pace: paceView('normal') })));
    const second = spin({ seed, index: 2, members: structuredClone(first.members) }, E);
    assert.deepEqual(reformedIds(second), rookies, `seed ${seed}：2回目は、開いた1年生だけ（もう凡才の部員は出ない）`);
    for (const m of second.members) assert.equal(m.pace, 'normal');
    // 改心した回の伸びは 0.4倍、次の回からは 1倍：同じ回の凡才の伸びと比べる（覚醒の +8 を引く）
    const plain = spin({ seed, index: 2, members: structuredClone(first.members).map((m) => ({ ...m, pace: 'normal' })) }, E);
    second.members.forEach((m, i) => {
      const before = first.members[i];
      for (const k of KEYS) {
        const bonus = second.result.awakened.find((a) => a.memberId === m.id).abilities.includes(k) ? 8 : 0;
        const got = m.abilities[k] - before.abilities[k] - bonus;
        const full = plain.members[i].abilities[k] - before.abilities[k] - bonus;
        near(got, full * (rookies.includes(m.id) ? 0.4 : 1), 1e-9, `seed ${seed} ${m.id} ${k}`);
      }
    });
  }
  // 故障中の部員は覚醒しないので、改心もしない
  const resting = lazy().map((m) => ({ ...m, rest: 1 }));
  assert.deepEqual(spin({ seed: 1, index: 2, members: resting }, E).result.reformed, []);
});

test('qa 乱数の約束：流れは seed と名前だけで決まる。名前が違えば別の並び。別に読み込んでも同じ結果', () => {
  const names = [['veteran', 0], ['recruit', 1, 0], ['name', 1], ['reel', 1, 1], ['train', 1, 1, 'm001'], ['qualifier', 1], ['rival', 1, 0], ['form', 1, 'm001'], ['tier', 1], ['tier', 'm001'], ['read', 'm001'], ['pace', 'm001']];
  const first = names.map((n) => {
    const r = Dopa.rng.stream(5, ...n);
    return [r.next(), r.next(), r.next()].join();
  });
  assert.equal(new Set(first).size, names.length);
  const other = loadEngineFast();
  for (const n of [...names].reverse()) {
    const r = other.rng.stream(5, ...n);
    assert.equal([r.next(), r.next(), r.next()].join(), first[names.indexOf(n)]);
  }
  for (const seed of [1, 2, 987654]) {
    assert.deepEqual(spin({ seed }, other), spin({ seed }));
    const options = { seed, year: 1, mode: NORMAL, prestige: 0, members: [] };
    assert.deepEqual(structuredClone(other.member.createCandidates({ ...options, mode: other.config.modes[0] })), structuredClone(Dopa.member.createCandidates(options)));
  }
});
