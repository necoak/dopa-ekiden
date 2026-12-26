'use strict';
// 練習のスピン（企画書5節、8節の接待）。期待する数字は企画書から写す。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');

const Dopa = loadEngineFast();
const KEYS = ['speed', 'stamina', 'mountain', 'rough', 'nerve'];
const [SPRING, SUMMER, AUTUMN] = [1, 2, 3];
const PLACES = ['home', 'cross', 'altitude', 'abroad', 'sales'];

// 能力がすべて value の部員 n 人。rest は休みの残り、pace は素質、grade は学年（番号ごと）
const team = (n = 12, value = 40, rest = () => 0, pace = () => 'normal', grade = () => 2) =>
  Array.from({ length: n }, (_, i) => ({
    id: `m${String(i + 1).padStart(3, '0')}`, name: `部員 ${i + 1}`, grade: grade(i), type: 'sprint', read: 'steady', pace: pace(i),
    abilities: Object.fromEntries(KEYS.map((k) => [k, value])), delta: Object.fromEntries(KEYS.map((k) => [k, 0])), rest: rest(i), prizes: [],
  }));

function spin(over = {}, D = Dopa) {
  const { easy, ...rest } = over;
  return D.train.spin({ seed: 1, year: 1, index: SPRING, mode: D.config.modes[easy ? 1 : 0], place: 'home', members: team(), ...rest });
}
const near = (got, want, tol, label) => assert.ok(Math.abs(got - want) <= tol, `${label}：${got}（目標 ${want} ± ${tol}）`);

// 覚醒が起きないエンジン。伸びの倍率だけを見る
function withoutAwakening() {
  const D = loadEngineFast();
  D.config.train.awakening.prob = 0;
  return D;
}

test('役の確率（通常）と伸びの幅が、企画書5節の表のとおり', () => {
  const want = {
    伸びなし: [0.2, [0]], 小: [0.42, [1, 2]], 中: [0.24, [3, 4]], 大: [0.1, [5, 6]], 特大: [0.035, [8, 9, 10]], ドパ級: [0.005, [14, 15, 16]],
  };
  const seen = {};
  const n = 12000;
  for (let seed = 0; seed < n; seed += 1) {
    const reels = spin({ seed, members: team(1) }).result.reels;
    assert.deepEqual(reels.map((r) => r.ability), KEYS);
    for (const r of reels) {
      const s = (seen[r.tierLabel] ||= { count: 0, bases: new Set() });
      s.count += 1;
      s.bases.add(r.base);
    }
  }
  assert.deepEqual(Object.keys(seen).sort(), Object.keys(want).sort());
  for (const [label, [prob, bases]] of Object.entries(want)) {
    near(seen[label].count / (n * 5), prob, 4 * Math.sqrt((prob * (1 - prob)) / (n * 5)), label);
    assert.deepEqual([...seen[label].bases].sort((a, b) => a - b), bases, label);
  }
});

test('特大以上の重み：接待は3倍、海外も3倍、接待の海外は9倍。ほかの行き先は自校と同じ', () => {
  const n = 10000;
  const rate = (over) => {
    let huge = 0;
    for (let seed = 0; seed < n; seed += 1) huge += spin({ seed, members: team(1), ...over }).result.reels.filter((r) => ['特大', 'ドパ級'].includes(r.tierLabel)).length;
    return huge / (n * 5);
  };
  near(rate({ easy: true }), 0.12 / 1.08, 0.005, '接待');
  near(rate({ place: 'abroad' }), 0.12 / 1.08, 0.005, '海外 11.1%');
  near(rate({ place: 'abroad', easy: true }), 0.36 / 1.32, 0.005, '接待の海外 27.3%');
  for (const place of ['home', 'cross', 'altitude', 'sales']) near(rate({ place }), 0.04, 0.005, place);
});

test('伸び＝役 × 行き先 × 部員のぶれ（0.8〜1.44。5能力共通）。時期では変わらない', () => {
  const D = withoutAwakening();
  const times = {
    home: [1, 1, 1, 1, 1], cross: [1, 1, 1.8, 1.8, 1], altitude: [1.6, 2.2, 1, 1, 1], abroad: [1.6, 1.6, 1.6, 1.6, 1.6], sales: [0.9, 0.9, 0.9, 0.9, 0.9],
  };
  assert.deepEqual(Object.keys(times), PLACES);
  const spreads = []; // 能力は20から：いちばん大きい伸び（16×2.2×1.44＝50.7）でも、上限の100に当たらない
  for (const [place, row] of Object.entries(times)) {
    for (const index of [SPRING, SUMMER, AUTUMN]) {
      for (let seed = 0; seed < 60; seed += 1) {
        const { members, result } = spin({ seed, index, place, members: team(12, 20) }, D);
        assert.deepEqual([result.index, result.place, result.sponsor], [index, place, null]);
        for (const m of members) {
          const own = KEYS.map((k, i) => [m.abilities[k] - 20, result.reels[i].base * row[i]]);
          for (const [got, unit] of own) if (unit === 0) assert.equal(got, 0);
          const ratios = own.filter(([, unit]) => unit > 0).map(([got, unit]) => got / unit);
          for (const r of ratios) near(r, ratios[0], 1e-9, `${place} 5能力で同じぶれ`);
          if (ratios.length) spreads.push(ratios[0]);
        }
      }
    }
  }
  assert.ok(Math.min(...spreads) >= 0.8 - 1e-9 && Math.min(...spreads) < 0.81);
  assert.ok(Math.max(...spreads) <= 1.44 + 1e-9 && Math.max(...spreads) > 1.43);
  near(spreads.reduce((a, b) => a + b, 0) / spreads.length, 1.12, 0.01, 'ぶれの平均');
});

// 80 から上は、伸びが半分。100 で止まる
const raised = (v, g) => Math.min(100, v >= 80 ? v + g / 2 : v + g <= 80 ? v + g : 80 + (v + g - 80) / 2);

test('素質：役の伸びだけが 天才 1.25倍・早熟 0.7倍・晩成 1.8倍・サボり癖 0.4倍。覚醒の +8・故障・リールは、素質で変わらない', () => {
  const awakened = { genius: 0, early: 0, late: 0, lazy: 0 };
  let injured = 0;
  for (let seed = 0; seed < 400; seed += 1) {
    const over = (pace) => ({ seed, index: 1 + (seed % 3), place: PLACES[seed % 5], members: team(12, 20, () => 0, () => pace) });
    const base = spin(over('normal'));
    for (const [pace, times] of [['genius', 1.25], ['early', 0.7], ['late', 1.8], ['lazy', 0.4]]) {
      const got = spin(over(pace));
      const reels = (out) => out.result.reels.map((r) => [r.ability, r.tier, r.base]);
      assert.deepEqual(reels(got), reels(base));
      for (const key of ['awakened', 'injured', 'recovered']) assert.deepEqual(got.result[key], base.result[key], key);
      injured += got.result.injured.length;
      got.members.forEach((m, i) => {
        const hit = got.result.awakened.find((x) => x.memberId === m.id);
        if (hit) awakened[pace] += 1;
        for (const k of KEYS) {
          const extra = hit && hit.abilities.includes(k) ? 8 : 0;
          // 能力は20から。いちばん大きい伸び（16×2.2×1.44＝50.7）でも、もとは 80 に届かない
          near(m.abilities[k], Math.min(100, raised(20, (base.members[i].abilities[k] - 20 - extra) * times) + extra), 1e-9, `${pace} ${k}`);
        }
      });
    }
  }
  assert.ok(Object.values(awakened).every((n) => n > 100) && injured > 100);
});

test('素質が開く：1年生だけ、その年の1回目だけ。部員の順に1人1つ、素質・当たり外れ・見立て・賭けの大きさ', () => {
  const PACES = ['genius', 'early', 'normal', 'late', 'lazy'];
  const members = team(12, 40, () => 0, (i) => PACES[i % 5], (i) => 4 - Math.floor(i / 3)).map((m, i) => ({ ...m, read: ['finished', 'promising', 'steady', 'upside', 'gamble'][i % 5] }));
  for (const [index, count] of [[SPRING, 3], [SUMMER, 0], [AUTUMN, 0]]) {
    const { result, events } = spin({ index, members });
    assert.equal(result.opened.length, count);
    assert.deepEqual(events.filter((e) => e.type === 'opened'), result.opened.map((o) => ({ type: 'opened', ...o })));
  }
  const note = (key) => Dopa.config.member.paces.find((p) => p.key === key).note;
  assert.deepEqual(spin({ members }).result.opened, [
    { memberId: 'm010', name: '部員 10', pace: { key: 'lazy', label: 'サボり癖', note: note('lazy') }, mood: 'miss', read: { key: 'gamble', label: '大ばくち' }, stake: { key: 'big', label: '大', level: 3 } },
    { memberId: 'm011', name: '部員 11', pace: { key: 'genius', label: '天才', note: note('genius') }, mood: 'hit', read: { key: 'finished', label: '完成型' }, stake: { key: 'small', label: '小', level: 1 } },
    { memberId: 'm012', name: '部員 12', pace: { key: 'early', label: '早熟', note: note('early') }, mood: 'even', read: { key: 'promising', label: '大器かも' }, stake: { key: 'mid', label: '中', level: 2 } },
  ]);
  const moods = team(5, 40, () => 0, (i) => PACES[i], () => 1);
  assert.deepEqual(spin({ members: moods }).result.opened.map((o) => o.mood), ['hit', 'even', 'even', 'hit', 'miss']);
});

test('改心：開いているサボり癖の部員が覚醒したら、その回の終わりに凡才になる。その回の伸びは 0.4倍、次の回から 1倍', () => {
  const reformed = { opened: 0, closed: 0 };
  for (let seed = 0; seed < 400; seed += 1) {
    const index = 1 + (seed % 3);
    const grade = (i) => (i < 6 ? 2 : 1);
    const lazy = spin({ seed, index, members: team(12, 20, () => 0, () => 'lazy', grade) });
    const normal = spin({ seed, index, members: team(12, 20, () => 0, () => 'normal', grade) });
    const hits = lazy.result.awakened.map((a) => a.memberId);
    // 開いた回（1年生の1回目）の覚醒では変わらない
    const closed = (m) => m.grade === 1 && index === SPRING;
    const want = lazy.members.filter((m) => hits.includes(m.id) && !closed(m));
    const pace = Dopa.member.viewPace('normal');
    assert.deepEqual(lazy.result.reformed, want.map((m) => ({ memberId: m.id, name: m.name, pace })));
    lazy.members.forEach((m, i) => {
      assert.equal(m.pace, want.includes(m) ? 'normal' : 'lazy');
      const extra = (k) => (lazy.result.awakened.some((a) => a.memberId === m.id && a.abilities.includes(k)) ? 8 : 0);
      for (const k of KEYS) near(m.abilities[k] - 20 - extra(k), (normal.members[i].abilities[k] - 20 - extra(k)) * 0.4, 1e-9, 'その回の伸び');
      if (hits.includes(m.id)) reformed[closed(m) ? 'closed' : 'opened'] += 1;
    });
    assert.deepEqual(normal.result.reformed, [], '凡才は、覚醒しても変わらない');
    // 次の回は、凡才と同じ伸び
    if (!want.length || index === AUTUMN) continue;
    const next = spin({ seed, index: index + 1, members: lazy.members });
    const same = spin({ seed, index: index + 1, members: lazy.members.map((m) => ({ ...m, pace: 'normal' })) });
    for (const m of want) assert.deepEqual(next.members.find((x) => x.id === m.id), same.members.find((x) => x.id === m.id));
  }
  assert.ok(reformed.opened > 50 && reformed.closed > 20, JSON.stringify(reformed));
});

test('覚醒：部員ごとに4%。違う能力2つが +8（行き先の倍率は掛からない）', () => {
  const D = loadEngineFast();
  for (const t of D.config.reel.tiers) t.growth = [0, 0]; // 役の伸びをなくして、覚醒の分だけを見る
  let hits = 0;
  const n = 3000;
  const picked = {};
  for (let seed = 0; seed < n; seed += 1) {
    const { members, result } = spin({ seed, index: SUMMER, place: 'sales' }, D);
    hits += result.awakened.length;
    for (const m of members) {
      const up = KEYS.filter((k) => m.abilities[k] !== 40);
      const a = result.awakened.find((x) => x.memberId === m.id);
      assert.deepEqual(up, a ? [...a.abilities].sort((x, y) => KEYS.indexOf(x) - KEYS.indexOf(y)) : []);
      if (!a) continue;
      assert.equal(up.length, 2);
      assert.equal(a.gain, 8);
      for (const k of up) {
        assert.equal(m.abilities[k], 48);
        picked[k] = (picked[k] || 0) + 1;
      }
    }
  }
  near(hits / (n * 12), 0.04, 0.004, '覚醒の確率');
  for (const k of KEYS) near(picked[k] / (hits * 2), 0.2, 0.03, `覚醒した能力 ${k}`);
});

test('故障の確率：ふつう3%、高所は2倍、接待は半分。時期では変わらない', () => {
  const n = 5000;
  const rate = (over) => {
    let count = 0;
    for (let seed = 0; seed < n; seed += 1) count += spin({ seed, ...over }).result.injured.length;
    return count / (n * 12);
  };
  for (const place of ['home', 'cross', 'abroad', 'sales']) near(rate({ place }), 0.03, 0.003, place);
  near(rate({ place: 'altitude' }), 0.06, 0.004, '高所');
  near(rate({ index: SUMMER }), 0.03, 0.003, '夏');
  near(rate({ index: AUTUMN }), 0.03, 0.003, '秋');
  near(rate({ easy: true }), 0.015, 0.002, '接待');
  near(rate({ easy: true, index: AUTUMN, place: 'altitude' }), 0.03, 0.003, '接待・秋・高所');
});

test('能力は100を超えない。平均の伸びも、超えた分を数えない', () => {
  for (let seed = 0; seed < 100; seed += 1) {
    const { members, result } = spin({ seed, members: team(12, 99.5) });
    for (const m of members) for (const k of KEYS) assert.ok(m.abilities[k] >= 99.5 && m.abilities[k] <= 100);
    for (const r of result.reels) assert.ok(r.gain <= 0.5, `gain ${r.gain}`);
  }
});

// 全員が故障の抽選に当たるエンジン
function alwaysInjured() {
  const D = loadEngineFast();
  D.config.train.injury.prob = 1;
  D.config.train.awakening.prob = 1;
  return D;
}

test('故障した回の伸びと覚醒は残る。次の1回は、伸び・覚醒・新しい故障のどれもなく、そのあと治る', () => {
  const D = alwaysInjured();
  const first = spin({ seed: 3 }, D);
  assert.equal(first.result.injured.length, 12);
  assert.equal(first.result.awakened.length, 12);
  for (const m of first.members) {
    assert.ok(D.member.isInjured(m) && !D.member.canRun(m));
    assert.ok(KEYS.some((k) => m.abilities[k] >= 48));
  }
  const second = spin({ seed: 3, index: SUMMER, members: first.members }, D);
  assert.deepEqual(second.members.map((m) => m.abilities), first.members.map((m) => m.abilities));
  assert.deepEqual([second.result.awakened, second.result.injured], [[], []]);
  assert.deepEqual(second.result.recovered, first.members.map((m) => ({ memberId: m.id, name: m.name })));
  for (const m of second.members) {
    assert.ok(!D.member.isInjured(m) && D.member.canRun(m));
    assert.deepEqual(m.delta, Object.fromEntries(KEYS.map((k) => [k, 0])));
  }
  const third = spin({ seed: 3, index: AUTUMN, members: second.members }, D);
  assert.ok(third.members.some((m, i) => m.abilities.speed > second.members[i].abilities.speed || m.abilities.nerve > second.members[i].abilities.nerve));
});

test('秋の故障は4人まで。夏に故障して秋を休む部員が何人いても、走れる部員は8人を割らない', () => {
  const D = alwaysInjured();
  for (let resting = 0; resting <= 12; resting += 1) {
    const { members, result } = spin({ index: AUTUMN, members: team(12, 40, (i) => (i < resting ? 1 : 0)) }, D);
    assert.equal(result.recovered.length, resting);
    assert.equal(result.injured.length, Math.min(4, 12 - resting));
    assert.ok(result.injured.every((x) => x.outForRace));
    assert.equal(members.filter((m) => D.member.canRun(m)).length, 12 - result.injured.length);
  }
  // 春と夏の故障に上限はなく、本番は走れる
  for (const index of [SPRING, SUMMER]) {
    const { result } = spin({ index }, D);
    assert.equal(result.injured.length, 12);
    assert.ok(result.injured.every((x) => !x.outForRace));
  }
});

test('休みを2回に延ばしても、秋のあとに走れる部員は8人を割らない', () => {
  const D = alwaysInjured();
  D.config.train.injury.restTurns = 2;
  for (let resting = 0; resting <= 4; resting += 1) {
    const { members } = spin({ index: AUTUMN, members: team(12, 40, (i) => (i >= 12 - resting ? 2 : 0)) }, D);
    assert.equal(members.filter((m) => D.member.canRun(m)).length, 8);
  }
});

test('行き先を変えても、覚醒の当たり外れ・部員のぶれが変わらず、海外のほかはリールの役も同じ（乱数の約束）', () => {
  let better = 0;
  for (let seed = 0; seed < 300; seed += 1) {
    const [home, cross, altitude, abroad, sales] = PLACES.map((place) => spin({ seed, index: 1 + (seed % 3), place }).result);
    const reels = (r) => r.reels.map((x) => [x.ability, x.tier, x.base]);
    for (const r of [cross, altitude, sales]) assert.deepEqual(reels(r), reels(home));
    for (const r of [cross, altitude, abroad, sales]) assert.deepEqual(r.awakened, home.awakened);
    // 故障の確率が同じなら、故障する部員も同じ。自校で故障する部員は、2倍の高所でも故障する（秋の4人の上限に当たらなければ）
    for (const r of [cross, abroad, sales]) assert.deepEqual(r.injured, home.injured);
    const ids = new Set(altitude.injured.map((x) => x.memberId));
    if (altitude.injured.length < 4) assert.ok(home.injured.every((x) => ids.has(x.memberId)));
    if (JSON.stringify(reels(abroad)) !== JSON.stringify(reels(home))) better += 1;
  }
  assert.ok(better > 50, `${better}`);
});

test('ほかの部員がいてもいなくても、並び順が違っても、その部員の伸びと覚醒は同じ', () => {
  for (let seed = 0; seed < 100; seed += 1) {
    const all = spin({ seed }).members;
    const some = spin({ seed, members: team().reverse().slice(3) }).members;
    for (const m of some) assert.deepEqual(m, all.find((x) => x.id === m.id));
  }
});

test('年と時期が違えば、別の役と別の部員の運になる', () => {
  const D = loadEngineFast();
  for (const t of D.config.reel.tiers) t.growth = [1, 1]; // 役の伸びをそろえると、部員ごとの差は運だけになる
  const reels = new Set();
  const lucks = new Set();
  for (let year = 1; year <= 4; year += 1) {
    for (const index of [SPRING, SUMMER, AUTUMN]) {
      reels.add(JSON.stringify(spin({ year, index }).result.reels.map((r) => r.base)));
      lucks.add(JSON.stringify(spin({ year, index }, D).members.map((m) => Math.round((m.abilities.nerve - 40) * 1e6))));
    }
  }
  assert.equal(reels.size, 12);
  assert.equal(lucks.size, 12);
});

test('delta は見える数（切り捨て）の増えた分。gain は部員全員の平均の伸び（小数1桁、覚醒は入れない）', () => {
  const D = withoutAwakening();
  for (let seed = 0; seed < 100; seed += 1) {
    const { members, result } = spin({ seed, members: team(12, 40.6, (i) => (i < 3 ? 1 : 0)) }, D);
    for (const m of members) for (const k of KEYS) assert.equal(m.delta[k], Math.floor(m.abilities[k]) - 40);
    for (const r of result.reels) {
      const avg = members.reduce((a, m) => a + m.abilities[r.ability] - 40.6, 0) / 12;
      assert.ok(Math.abs(r.gain - avg) <= 0.05 + 1e-9);
      near(r.gain * 10, Math.round(r.gain * 10), 1e-9, '小数1桁');
    }
  }
  for (const r of spin({ seed: 3 }, alwaysInjured()).result.reels) if (r.base === 0) assert.equal(r.gain, 0);
});

test('イベント：リール5つ → 素質が開く → 覚醒 → 改心 → 故障 → 復帰 → ランクの順。中身は docs/api.md 6節の項目だけ', () => {
  const fields = {
    reelStopped: ['ability', 'tier', 'tierLabel', 'base', 'gain'],
    opened: ['memberId', 'name', 'pace', 'mood', 'read', 'stake'],
    awakened: ['memberId', 'name', 'abilities', 'gain'],
    reformed: ['memberId', 'name', 'pace'],
    injured: ['memberId', 'name', 'outForRace'],
    recovered: ['memberId', 'name'],
    rankUp: ['memberId', 'name', 'rank'],
  };
  const order = Object.keys(fields);
  const seen = new Set();
  for (let seed = 0; seed < 400; seed += 1) {
    // 1人は故障中、1年生3人（素質が開く）、サボり癖4人（覚醒すれば改心）
    const members = team(12, 38.5, (i) => (i === 0 ? 1 : 0), (i) => (i % 3 ? 'normal' : 'lazy'), (i) => (i < 9 ? 2 : 1));
    const out = spin({ seed, members });
    assert.deepEqual(out.events.slice(0, 5).map((e) => e.ability), KEYS);
    const types = out.events.map((e) => order.indexOf(e.type));
    assert.deepEqual(types, [...types].sort((a, b) => a - b));
    for (const e of out.events) {
      seen.add(e.type);
      assert.deepEqual(Object.keys(e).sort(), ['type', ...fields[e.type]].sort());
    }
    // 総合が 40 に届いた部員だけがランクアップ（E → D）
    const total = (m) => KEYS.reduce((a, k) => a + m.abilities[k], 0) / 5;
    assert.deepEqual(out.events.filter((e) => e.type === 'rankUp').map((e) => e.memberId), out.members.filter((m) => total(m) >= 40).map((m) => m.id));
  }
  assert.deepEqual([...seen].sort(), [...order].sort());
});

test('渡した部員を書き換えない。同じ入力なら同じ結果で、JSON にして戻しても同じ', () => {
  const members = team(12, 40, (i) => (i < 2 ? 1 : 0));
  const before = structuredClone(members);
  const a = spin({ seed: 5, members });
  assert.deepEqual(members, before);
  assert.deepEqual(spin({ seed: 5, members }), a);
  assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
});
