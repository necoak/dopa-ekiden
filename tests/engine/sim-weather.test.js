'use strict';
// 自動プレイの、天候を見る決め方（docs/backlog.md「段2の不変条件と、自動プレイ」、docs/api.md 11.2節）と、row の正月の数え、I15〜I17。
// 答えは、tests/helpers/naive-race.js（企画書の表の書き直し）から計算しなおす。

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');
const { play, deepFreeze } = require('../helpers/season.js');
const { PER_POINT, mixOf, weightsOf, runIn, BASE } = require('../helpers/naive-race.js');

const BASIC = { recruit: 'total', place: 'random', lineup: 'fit', call: 'none' };
const READY = { ...BASIC, lineup: 'forecast', call: 'snow', swap: 'morning' };
const KEYS = ['speed', 'stamina', 'mountain', 'rough', 'nerve'];
const TIER_SEC = [90, 20, 0, -30, -60];
const SLIP_SEC = 255; // 150〜360秒の平均

const walk = (D, seed, ai, visit) => play(D, D.season.create({ seed, mode: 'normal' }), { choose: (_, s) => D.sim.choose(s, ai), visit });

// 作った view を見せて、操作を1つ選ばせる。state のどこかに触ったら落ちる
const untouchable = new Proxy({}, { get(_, key) { throw new Error(`state.${String(key)} を読んだ`); }, has() { throw new Error('state を調べた'); }, ownKeys() { throw new Error('state を調べた'); } });
function chooseFrom(view, ai) {
  const D = loadEngineFast();
  D.season.view = () => deepFreeze(structuredClone(view));
  return D.sim.choose(untouchable, ai);
}

// --- 答え合わせの計算 ---
const FIT_OF = (a) => [a.nerve * 0.6 + a.speed * 0.4, (a.speed + a.stamina) / 2, a.speed * 0.6 + a.rough * 0.4, a.mountain, (a.mountain + a.rough) / 2, a.speed * 0.6 + a.rough * 0.4, a.stamina, (a.nerve + a.stamina) / 2];
const tierMean = (i, nerve, call, weather) => {
  const w = weightsOf(i, nerve, call, weather);
  return w.reduce((sum, x, t) => sum + x * TIER_SEC[t], 0) / w.reduce((x, y) => x + y);
};
// 天候で適性が変わる分の秒
const mixed = (i, a, weather) => {
  const [ability, share] = mixOf(i, weather);
  return ability ? -PER_POINT[i] * share * (a[ability] - FIT_OF(a)[i]) : 0;
};
const seen = (m) => Object.fromEntries(m.abilities.map((a) => [a.key, a.value]));

// ---- 手で作った view ----

const personOf = (id, values) => ({ id, name: id, canRun: true, abilities: KEYS.map((key, k) => ({ key, value: values[k] })) });
const SUNNY = [{ key: 'sunny', percent: 100 }];
const HALF_SNOW = [{ key: 'sunny', percent: 50 }, { key: 'snow', percent: 50 }];

// 8人は、それぞれの区間に決まっている（ほかの区間では遅い）。secs に書いた人だけが、その区間で争う
function entryView({ out = SUNNY, back = SUNNY, extra, home = {} }) {
  const members = Array.from({ length: 8 }, (_, i) => personOf(`m${i + 1}`, home[i + 1] || [50, 50, 50, 50, 50]));
  const fits = Object.fromEntries(members.map((m, i) => [m.id, Array.from({ length: 8 }, (_, s) => ({ sec: s === i ? 0 : 500, slip: null }))]));
  const rival = personOf('x', extra.values);
  fits.x = Array.from({ length: 8 }, (_, s) => ({ sec: s === extra.no - 1 ? extra.sec : 500, slip: null }));
  if (extra.slip) {
    fits.x[extra.no - 1].slip = extra.slip[0];
    fits[`m${extra.no}`][extra.no - 1].slip = extra.slip[1];
  }
  return { phase: 'entry', year: 1, members: [...members, rival], entry: { sections: fits.x, fits, forecast: { out: { odds: out }, back: { odds: back } }, auto: null, unavailable: [] } };
}

test('並べ方 forecast：予報の確率 × 天候で変わる秒を足す。雪がありうるなら悪路の高い人と転倒の見込みの小さい人、暑さがありうるならスタミナのある人', () => {
  const chosen = (spec, lineup = 'forecast') => chooseFrom(entryView(spec), { ...BASIC, lineup }).lineup[spec.extra.no - 1];
  // 4区：10秒おそいが、転倒の見込みが 60% と 2%。雪 50% なら 0.5 × 58% × 255 ＝ 約74秒の差
  const slip = { no: 4, values: [50, 50, 50, 50, 50], sec: 10, slip: [2, 60] };
  assert.equal(chosen({ out: HALF_SNOW, extra: slip }), 'x');
  assert.equal(chosen({ out: HALF_SNOW, extra: slip }, 'fit'), 'm4', 'fit は天候を見ない');
  assert.equal(chosen({ out: SUNNY, back: HALF_SNOW, extra: { ...slip, slip: null } }), 'm4', '雪がありうるのは2日目だけ。4区は1日目');
  assert.equal(chosen({ out: HALF_SNOW, extra: { ...slip, sec: 80 } }), 'm4', '74秒より遅ければ、転びやすくても速い人');
  // 3区（係数1.5）：雪は悪路を 0.2 混ぜる。適性 50 どうしでなく、悪路 100 と 50 なら 0.5 × 1.5 × 0.2 ×（100 − 適性70）＝ 4.5秒
  const rough = { no: 3, values: [50, 50, 50, 100, 50], sec: 4 };
  assert.equal(chosen({ out: HALF_SNOW, extra: rough }), 'x');
  assert.equal(chosen({ out: HALF_SNOW, extra: { ...rough, sec: 5 } }), 'm3');
  assert.equal(chosen({ out: SUNNY, extra: rough }), 'm3');
  // 2区（係数2.5）：暑さはスタミナを 0.3 混ぜる。スピード50・スタミナ90（適性70）なら、0.6 × 2.5 × 0.3 × 20 ＝ 9秒
  const hot = [{ key: 'sunny', percent: 35 }, { key: 'hot', percent: 60 }, { key: 'rain', percent: 5 }];
  const strong = { no: 2, values: [50, 90, 50, 70, 50], sec: 8 };
  assert.equal(chosen({ out: hot, extra: strong }), 'x');
  assert.equal(chosen({ out: hot, extra: { ...strong, sec: 10 } }), 'm2');
  // 役の平均も入る：1区は本番力の低い人が大失速しやすい（晴れ：本番力 50 で −0.4秒、10 で +7秒ほど）
  const calm = { no: 1, values: [50, 50, 50, 50, 50], sec: 6 };
  assert.equal(chosen({ extra: calm, home: { 1: [50, 50, 50, 50, 10] } }), 'x');
  assert.equal(chosen({ extra: { ...calm, sec: 9 }, home: { 1: [50, 50, 50, 50, 10] } }), 'm1');
});

// 人（区間ごとの秒の表）から8人を選んで1人ずつ置いたときの、合計の最小
function smallest(rows) {
  let best = new Map([[0, 0]]);
  for (const row of rows) {
    const next = new Map(best);
    for (const [used, sum] of best) {
      row.forEach((sec, s) => {
        const to = used | (1 << s);
        if (to !== used && !(next.get(to) <= sum + sec)) next.set(to, sum + sec);
      });
    }
    best = next;
  }
  return best.get(255);
}

test('並べ方 forecast：実際の契約で、期待値の合計が、計算しなおした最小と一致する。予報が違うと並びも変わる', () => {
  const D = loadEngineFast();
  let cases = 0;
  let differs = 0;
  for (let seed = 1; seed <= 25; seed += 1) {
    walk(D, seed, READY, (state, action) => {
      if (state.phase !== 'entry') return;
      const view = D.season.view(state);
      const { fits, forecast } = view.entry;
      const rows = Object.fromEntries(view.members.filter((m) => fits[m.id]).map((m) => {
        const a = seen(m);
        return [m.id, fits[m.id].map(({ sec }, i) => {
          const { odds } = i < 4 ? forecast.out : forecast.back;
          return odds.reduce((sum, { key, percent }) => {
            const slips = key === 'snow' && (i === 3 || i === 4) ? Math.min(60, Math.max(2, 80 - a.rough)) / 100 : 0;
            return sum + (percent / 100) * (mixed(i, a, key) + tierMean(i, a.nerve, null, key) + slips * SLIP_SEC);
          }, sec);
        })];
      }));
      const total = action.lineup.reduce((sum, id, i) => sum + rows[id][i], 0);
      // 見えている悪路は切り捨てなので、見込みの整数の% と 1 ずれることがある（1区間で 2.6秒まで × 2区間）
      assert.ok(total - smallest(Object.values(rows)) < 5.2, `seed ${seed} ${state.year}年目 ${total}`);
      assert.equal(new Set(action.lineup).size, 8);
      cases += 1;
      if (action.lineup.join() !== D.sim.choose(state, BASIC).lineup.join()) differs += 1;
    });
  }
  assert.ok(cases > 60 && differs > cases / 4, `${cases} ${differs}`);
});

// 本番の途中の view。next の走者の本番力が nerve
const raceView = ({ next = 4, nerve = 50, nextSlip = null, callsLeft = 3, weather = 'snow', swap = null, members, lineup }) => ({
  phase: 'race', year: 1,
  members: members || Array.from({ length: 8 }, (_, i) => personOf(`m${i + 1}`, [50, 50, 50, 50, i === next - 1 ? nerve : 1])),
  race: {
    done: false, next, callsLeft, rank: 5, nextSlip, swap,
    weather: { out: { key: weather }, back: next > 4 ? { key: weather } : null },
    lineup: lineup || Array.from({ length: 8 }, (_, i) => ({ section: i + 1, memberId: `m${i + 1}` })),
  },
});

test('声 snow：転倒がありうる区間の前だけ、役の平均の損より転倒の減りが大きいときに「落ち着け」', () => {
  const call = (spec) => chooseFrom(raceView(spec), { ...BASIC, call: 'snow' }).call;
  assert.equal(call({ nextSlip: { percent: 34, calm: 17 } }), 'calm');
  assert.equal(call({ next: 5, nextSlip: { percent: 34, calm: 17 } }), 'calm');
  assert.equal(call({ nextSlip: null }), null, '転倒が起きない所では使わない');
  assert.equal(call({ next: 6, nerve: 1, nextSlip: null }), null, '本番力が低くても、4・5区のほかでは使わない');
  assert.equal(call({ nextSlip: { percent: 34, calm: 17 }, callsLeft: 0 }), null, '残りがない');
  // 境目：本番力ごとに、転倒の減り（255秒 × 差）と、役の平均の損をくらべる
  for (const nerve of [30, 60, 90]) {
    const loss = tierMean(3, nerve, 'calm', 'snow') - tierMean(3, nerve, null, 'snow');
    for (let percent = 2; percent <= 60; percent += 2) {
      const gain = (percent / 2 / 100) * SLIP_SEC;
      assert.equal(call({ nerve, nextSlip: { percent, calm: percent / 2 } }), gain > loss ? 'calm' : null, `本番力${nerve} ${percent}%`);
    }
  }
  assert.equal(call({ nerve: 90, nextSlip: { percent: 2, calm: 1 } }), null, '本番力が高く、転びにくいなら使わない');
});

test('入れ替え morning：期待値が1秒以上よくなるうちの、いちばんよい1つ。役の平均と転倒の見込みも数える。なければ走る', () => {
  const members = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'a', 'b'].map((id) => personOf(id, [50, 50, 50, 50, 50]));
  const lineup = Array.from({ length: 8 }, (_, i) => ({ section: i + 1, memberId: `m${i + 1}` }));
  // secs：[区間, 補欠, 秒, 転倒の%]。書かなければ、走者は 0秒、補欠は 100秒
  const choose = (cells, { nerveOf = {}, ai = {}, weather = 'snow' } = {}) => {
    const fits = Object.fromEntries(['m1', 'm2', 'm3', 'm4', 'a', 'b'].map((id) => [id, [1, 2, 3, 4].map((section) => ({ section, sec: id.startsWith('m') ? 0 : 100, slip: null }))]));
    for (const [section, id, sec, slip = null] of cells) fits[id][section - 1] = { section, sec, slip };
    const people = members.map((m) => (nerveOf[m.id] ? personOf(m.id, [50, 50, 50, 50, nerveOf[m.id]]) : m));
    const swap = { leg: 'out', bench: ['a', 'b'], sections: [1, 2, 3, 4], fits };
    return chooseFrom(raceView({ next: 1, members: people, lineup, swap, weather }), { ...READY, ...ai });
  };
  const run = { type: 'run', call: null };
  assert.deepEqual(choose([]), run);
  assert.deepEqual(choose([[2, 'a', -1]]), { type: 'swap', section: 2, memberId: 'a' }, 'ちょうど1秒');
  assert.deepEqual(choose([[2, 'a', 0]]), run, '同じ速さなら動かない');
  assert.deepEqual(choose([[2, 'a', -5], [3, 'b', -9], [1, 'a', -7]]), { type: 'swap', section: 3, memberId: 'b' });
  assert.deepEqual(choose([[4, 'm4', 0, 60], [4, 'a', 100, 2], [4, 'b', 100, 5]]), { type: 'swap', section: 4, memberId: 'a' }, '58% × 255 ＝ 148秒 は 100秒の遅れより大きい');
  assert.deepEqual(choose([[4, 'm4', 0, 30], [4, 'a', 100, 2]]), run, '28% × 255 ＝ 71秒 は足りない');
  // 寒い日の1区は、大失速が2倍：本番力 10 の走者は、50 の補欠より役の平均で約13秒おそい
  const gap = tierMean(0, 10, null, 'cold') - tierMean(0, 50, null, 'cold');
  assert.ok(gap > 10);
  assert.deepEqual(choose([[1, 'a', Math.floor(gap) - 1]], { nerveOf: { m1: 10 }, weather: 'cold' }), { type: 'swap', section: 1, memberId: 'a' });
  assert.deepEqual(choose([[1, 'a', Math.ceil(gap)]], { nerveOf: { m1: 10 }, weather: 'cold' }), run);
  assert.deepEqual(choose([[2, 'a', -50]], { ai: { swap: 'none' } }), run);
  assert.deepEqual(choose([[2, 'a', -50]], { ai: { swap: undefined } }), run, '省いたら、しない');
});

test('雪に備える AI は、発表の前の天候・出来・アクシデントの数・ライバルを替えても、同じ操作を選ぶ', () => {
  const D = loadEngineFast();
  let compared = 0;
  for (let seed = 1; seed <= 12; seed += 1) {
    walk(D, seed, READY, (state, action) => {
      if (state.phase !== 'entry' && state.phase !== 'race') return;
      const other = structuredClone(state);
      const days = state.phase === 'entry' ? ['out', 'back'] : state.day.calls.length < 4 ? ['back'] : [];
      for (const leg of days) {
        other.sky[leg].weather = 'hot';
        if (other.day) other.day.weather[leg] = 'hot';
      }
      if (other.day) {
        const ran = other.day.lineup.slice(0, other.day.calls.length);
        for (const id of Object.keys(other.day.forms).filter((x) => !ran.includes(x))) {
          other.day.forms[id] = 0;
          other.day.slips[id] = [0, 0.99];
        }
        for (const r of other.day.rivals) r.times = r.times.map((time, i) => (i < other.day.calls.length ? time : time + 1000));
      }
      assert.deepEqual(D.sim.choose(other, READY), action, `seed ${seed} ${state.year}年目 ${state.phase}`);
      compared += 1;
    });
  }
  assert.ok(compared > 200);
});

test('勧誘 type：天候の効きで選びが変わる（悪路型は、雪が多いほど選ばれ、雪がないと選ばれにくい）', () => {
  const picksWith = (weather) => {
    const D = loadEngineFast();
    D.config.race.forecasts.forEach((f) => (f.odds = [{ key: weather, prob: 1 }]));
    let count = 0;
    for (let seed = 1; seed <= 150; seed += 1) {
      const state = D.season.create({ seed, mode: 'normal' });
      count += D.sim.choose(state, { ...BASIC, recruit: 'type' }).picks.filter((i) => state.candidates[i].type === 'rough').length;
    }
    return count;
  };
  const [sunny, snow] = [picksWith('sunny'), picksWith('snow')];
  assert.ok(snow > sunny * 1.1, `${sunny} → ${snow}`);
});

test('勧誘 rough：向く区間が悪路型（1・5・8区）の候補を先に、見積もりの高い順。残りも見積もりの順', () => {
  const { member } = loadEngineFast();
  assert.deepEqual(member.viewSuits('rough').map((s) => s.no), [1, 5, 8]);
  const list = [[50, 'sprint'], [20, 'rough'], [60, 'mountain'], [30, 'rough'], [55, 'marathon'], [58, 'distance']];
  const picks = (rows) => chooseFrom({
    phase: 'recruit', year: 4, members: [],
    recruit: { pick: 3, weak: [], candidates: rows.map(([total, type], index) => ({ index, total, sections: member.viewSuits(type), marks: [], read: member.viewRead('steady') })) },
  }, { ...BASIC, recruit: 'rough' }).picks;
  assert.deepEqual(picks(list), [3, 1, 2]);
  assert.deepEqual(picks(list.map(([total]) => [total, 'rough'])), [2, 5, 4]);
});

// ---- row の正月の数え ----

test('row：weather・power（実力順位）・slips・swaps などが、契約をたどって数えたものと同じ。走らなかった年は weather と power が null', () => {
  const D = loadEngineFast();
  const seenKinds = new Set();
  let swaps = 0;
  let notRan = 0;
  // 521：襷が途切れる契約（20分おくれるのは、弱い並びでも、ごくまれ）
  for (const seed of [...Array(40).keys()].map((i) => i + 1).concat(521)) {
    const ai = seed === 521 ? { recruit: 'random', place: 'random', lineup: 'random', call: 'none' } : { ...READY, lineup: seed % 2 ? 'auto' : 'forecast' };
    const want = {};
    walk(D, seed, ai, (state, action, out) => {
      const year = (want[state.year] = want[state.year] || { weather: null, power: null, slips: 0, swaps: 0, rivalSlips: 0, topSlip: false, handoffsLost: 0 });
      if (action.type === 'swap') year.swaps += 1;
      if (state.phase !== 'race' || !state.day || action.type !== 'next') return;
      const { day, members } = state;
      const people = day.lineup.map((id) => members.find((m) => m.id === id));
      year.weather = day.weather;
      // 天候なし・役なし・アクシデントなしの合計で、16校を並べる
      const calm = (fits) => fits.reduce((sum, fit, i) => sum + Math.round(BASE[i] - PER_POINT[i] * (fit - 50)), 0);
      const mine = calm(people.map((m, i) => FIT_OF(m.abilities)[i]));
      year.power = 1 + D.race.drawRivals(seed, state.year).filter((r) => calm(r.fits) < mine).length;
      year.slips = people.filter((m, i) => runIn(day, m, i).slipSec > 0).length;
      year.rivalSlips = day.rivals.reduce((sum, r) => sum + r.accidents.length, 0);
      year.topSlip = day.rivals.slice(12).some((r) => r.accidents.length > 0);
      year.handoffsLost = D.season.view(state).race.handoffsLost.length;
      if (year.slips) seenKinds.add('自校');
      if (year.topSlip) seenKinds.add('上位');
      if (year.handoffsLost) seenKinds.add('繰り上げ');
    });
    const { years } = D.sim.career({ seed, mode: 'normal', prestige: 0, ai });
    for (const y of years) {
      const { weather, power, slips, swaps: did, rivalSlips, topSlip, handoffsLost } = y;
      assert.deepEqual({ weather, power, slips, swaps: did, rivalSlips, topSlip, handoffsLost }, want[y.year], `seed ${seed} ${y.year}年目`);
      assert.equal(weather === null, !y.ran);
      assert.equal(power === null, !y.ran);
      swaps += did;
      if (!y.ran) notRan += 1;
    }
  }
  assert.ok(swaps > 3 && notRan > 0 && seenKinds.size === 3, `${swaps} ${notRan} ${[...seenKinds]}`);
});

// ---- I15〜I17（tools/sim.mjs の judge） ----

// 手で作った契約。races：[天候（out、back）, 順位, 実力順位] の一覧
const career = (races) => ({
  ending: 'renewal', wins: 0, seeds: 1, ended: true,
  years: races.map(([out, back, rank, power], i) => ({ year: i + 1, exempt: true, passed: null, ran: true, rank, power, weather: { out, back }, spins: 11, income: 100 })),
  moneyLeft: 0,
});
async function snowOf(fit, ready = fit) {
  const D = loadEngineFast();
  const { judge } = await import(pathToFileURL(path.join(ROOT, 'tools', 'sim.mjs')).href);
  const rows = Object.fromEntries(['fit', 'smart', 'push', 'pace', 'type', 'gamble', 'safe', 'mark', 'random', 'prestige', 'easy', 'home', 'cross', 'altitude', 'abroad', 'use', 'sell', 'sellAlways'].map((key) => [key, fit]));
  rows.ready = ready;
  const { results } = judge(rows, Object.fromEntries(Object.entries(rows).map(([key, list]) => [key, D.sim.summary(list)])));
  return Object.fromEntries(results.map((r) => [r.id, r]));
}
const many = (n, races) => Array.from({ length: n }, (_, i) => career(typeof races === 'function' ? races(i) : races));

test('I15〜I17：目標ちょうどで合格、わずかに外れると不合格。1日でも雪なら雪、晴れは2日とも。ほかの天候は数えない', async () => {
  // ずれ：晴れ 5、雪 7（1.4倍ちょうど）。平均順位：晴れ 6、雪 7（1.0位ちょうど）
  const just = [['sunny', 'sunny', 6, 1], ['cold', 'snow', 7, 14], ['sunny', 'cold', 16, 1]];
  const ok = await snowOf(many(100, just), many(100, [['sunny', 'sunny', 1, 1], ['snow', 'snow', 6, 1]]));
  assert.deepEqual([ok.I15.ok, ok.I16.ok, ok.I17.ok], [true, true, true], JSON.stringify([ok.I15, ok.I16, ok.I17]));
  assert.match(ok.I15.actual, /^1\.40倍（±0\.000）（7\.00 と 5\.00）$/);
  assert.match(ok.I16.actual, /^1\.00位（±0\.000）（7\.00 と 6\.00）$/);
  assert.match(ok.I17.actual, /^\+1\.00位/);
  // 1000契約のうち1つだけ、1つずらす
  const nudged = (i, a, b) => (i === 0 ? a : b);
  const n = 1000;
  const under = await snowOf(many(n, (i) => [just[0], ['snow', 'sunny', nudged(i, 8, 7), 14]]), many(n, (i) => [just[0], ['snow', 'sunny', 7, 14]]));
  assert.deepEqual([under.I15.ok, under.I16.ok, under.I17.ok], [false, false, false], JSON.stringify([under.I15, under.I16, under.I17]));
  // I16 のちょうど 0.5位（半分の契約が1位よい）と、1つ足りないとき
  const half = async (count) => (await snowOf(many(n, [just[0], ['snow', 'sunny', 7, 14]]), many(n, (i) => [just[0], ['snow', 'sunny', i < count ? 6 : 7, 14]]))).I16.ok;
  assert.deepEqual([await half(500), await half(499)], [true, false]);
  // I17 は両側：雪のほうが 1.0位よい・それより1つよい
  const other = async (rank) => (await snowOf(many(n, (i) => [['sunny', 'sunny', 7, 7], ['snow', 'rain', i === 0 ? rank : 6, 6]]))).I17.ok;
  assert.deepEqual([await other(6), await other(5)], [true, false]);
});

test('I15〜I17：標準誤差が上限を超えるか、雪か晴れの大会が1つもなければ、値が足りていても不合格', async () => {
  // ずれと順位がばらばらで、人数が少ない
  const wild = many(30, (i) => [['sunny', 'sunny', 1 + (i % 7), 1], ['snow', 'snow', 1 + (i % 13), 1]]);
  const calm = many(30, [['sunny', 'sunny', 1, 1], ['snow', 'snow', 1, 1]]);
  const got = await snowOf(wild, calm);
  assert.deepEqual([got.I15.ok, got.I16.ok], [false, false], JSON.stringify([got.I15, got.I16]));
  assert.ok(parseFloat(got.I15.actual) >= 1.4 && parseFloat(got.I16.actual) >= 0.5, '値は足りている');
  const noSnow = await snowOf(many(50, [['sunny', 'sunny', 5, 5]]));
  assert.deepEqual(['I15', 'I16', 'I17'].map((id) => [noSnow[id].ok, noSnow[id].actual]), Array(3).fill([false, '0件']));
});

test('I15〜I17 の標準誤差：同じ契約の年をまとめ、fit と ready は同じシードどうしの差で出す（くり返しの標本のばらつきと合う）', async () => {
  // 契約ごとに、強さ（年の順位に共通の数）と、年ごとの運を足す。ready は同じ契約の雪の順位から、いつも1位よい
  const D = loadEngineFast();
  const sample = (trial, n) => {
    const rng = D.rng.stream(trial, 'judge-se');
    const fit = Array.from({ length: n }, () => {
      const level = rng.int(8);
      return career([['sunny', 'sunny', 2 + level + rng.int(3), 6], ['snow', 'rain', 3 + level + rng.int(5), 6], ['snow', 'sunny', 3 + level + rng.int(5), 6]]);
    });
    const ready = fit.map((row) => ({ ...row, years: row.years.map((y) => ({ ...y, rank: y.rank - 1 })) }));
    return [fit, ready];
  };
  const values = { I15: [], I17: [] };
  const errors = { I15: [], I17: [] };
  for (let trial = 1; trial <= 60; trial += 1) {
    const got = await snowOf(...sample(trial, 200));
    for (const id of ['I15', 'I17']) {
      const [, value, se] = got[id].actual.match(/^([+\-−]?[\d.]+)[倍位]（±([\d.]+)）/);
      values[id].push(Number(value));
      errors[id].push(Number(se));
    }
    assert.match(got.I16.actual, /^1\.00位（±0\.000）/, 'いつも同じだけよいなら、差は揺れない');
  }
  const mean = (list) => list.reduce((x, y) => x + y, 0) / list.length;
  for (const id of ['I15', 'I17']) {
    const m = mean(values[id]);
    const spread = Math.sqrt(values[id].reduce((x, v) => x + (v - m) ** 2, 0) / (values[id].length - 1));
    assert.ok(Math.abs(spread / mean(errors[id]) - 1) < 0.35, `${id}：ばらつき ${spread} と標準誤差 ${mean(errors[id])}`);
  }
});
