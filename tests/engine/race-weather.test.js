'use strict';
// 天候と予報（企画書6節「天候と予報」、docs/api.md 11.2節）。
// 期待する数字は企画書から写し、手で計算した。まとめて突き合わせる所は tests/helpers/naive-race.js（企画書の式の書き直し）と比べる。
// 2日とも晴れなら前と同じことは race-sunny.test.js、アクシデントは race-accident.test.js、悔いは race-regret.test.js。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineEven } = require('../helpers/engine.js');
const { step, play, at, force } = require('../helpers/season.js');
const naiveRace = require('../helpers/naive-race.js');

const Dopa = loadEngineEven();
const { race, season } = Dopa;
const KEYS = ['speed', 'stamina', 'mountain', 'rough', 'nerve'];
const SKIES = ['sunny', 'cold', 'hot', 'rain', 'snow'];
const LEGS = ['out', 'out', 'out', 'out', 'back', 'back', 'back', 'back'];
const NEVER = [0.999, 0]; // アクシデントは起きない
const sections = Dopa.config.race.sections;
const near = (got, want, tol, label) => assert.ok(Math.abs(got - want) <= tol, `${label}：${got}（目標 ${want} ± ${tol}）`);
const person = (abilities) => ({ id: 'm001', name: '部員', grade: 1, abilities, rest: 0, prizes: [] });

test('手で計算した例と合う（天候 × 区間。効かない区間は、晴れと同じ）', () => {
  // 適性（晴れ）は 1区 54.96、2区 59.85、3・6区 55.24、4区 71.3、5区 57.9、7区 57.3、8区 53.65
  const p = person({ speed: 62.4, stamina: 57.3, mountain: 71.3, rough: 44.5, nerve: 50 });
  const cases = [
    // [天候, 区, 出来, 役, 秒]
    ['sunny', 5, 0.06, '粘り', 3600], // ブレーキは 5% まで。3600 − 19.75 + 20 = 3600.25
    ['cold', 5, 0.06, 'ブレーキ', 3670], // ブレーキ 10/105 ＝ 9.5%。3600 − 19.75 + 90 = 3670.25
    ['cold', 1, 0.06, 'ブレーキ', 3835], // 3750 − 4.96 + 90 = 3835.04
    ['cold', 2, 0.06, '粘り', 4075], // 2区には効かない。4080 − 24.625 + 20 = 4075.375
    ['hot', 7, 0.07, 'ブレーキ', 4452], // 7.5/102.5 ＝ 7.3%。適性は 57.3 のまま。4380 − 18.25 + 90 = 4451.75
    ['hot', 2, 0.5, '好走', 4057], // 59.85×0.7 ＋ 57.3×0.3 ＝ 59.085。4080 − 22.7125 = 4057.29
    ['hot', 8, 0.5, '好走', 4131], // 53.65×0.7 ＋ 17.19 ＝ 54.745。4140 − 9.49 = 4130.51
    ['hot', 4, 0.5, '好走', 4265], // 4区には効かない。4350 − 85.2 = 4264.8
    ['rain', 3, 0.5, '好走', 3684], // 55.24×0.9 ＋ 4.45 ＝ 54.166。3690 − 6.249 = 3683.75
    ['rain', 4, 0.5, '好走', 4281], // 71.3×0.85 ＋ 6.675 ＝ 67.28。4350 − 69.12 = 4280.88
    ['rain', 5, 0.06, 'ブレーキ', 3675], // 57.9×0.85 ＋ 6.675 ＝ 55.89。3600 − 14.725 + 90 = 3675.275
    ['snow', 6, 0.7, '快走', 3745], // 7.5・25・45・31.5・6＝115 で、好走は 67.4% まで。55.24×0.8 ＋ 8.9 ＝ 53.092。3780 − 4.638 − 30 = 3745.36
    ['snow', 4, 0.5, '好走', 4302], // 71.3×0.65 ＋ 15.575 ＝ 61.92。4350 − 47.68 = 4302.32
    ['snow', 5, 0.5, '好走', 3592], // 57.9×0.65 ＋ 15.575 ＝ 53.21。3600 − 8.025 = 3591.975
  ];
  for (const [weather, no, form, tier, time] of cases) {
    const got = race.perform(sections[no - 1], p, form, null, weather, NEVER);
    assert.deepEqual([got.tier.label, got.time, got.accident], [tier, time, null], `${weather} ${no}区`);
  }
  assert.equal(new Set(cases.map(([weather]) => weather)).size, 5);
});

test('天候 × 区間（5 × 8）の役とタイムが、企画書の式の書き直しと、どの声・本番力でも合う', () => {
  const rng = Dopa.rng.stream('race-weather.test', 'cells');
  for (const weather of SKIES) {
    for (let i = 0; i < 8; i += 1) {
      for (let k = 0; k < 300; k += 1) {
        const abilities = Object.fromEntries(KEYS.map((key) => [key, 1 + rng.next() * 99]));
        const [form, call, slip] = [rng.next(), [null, ...naiveRace.CARDS][k % 8], [rng.next(), rng.next()]];
        const got = race.perform(sections[i], person(abilities), form, call, weather, slip);
        const want = naiveRace.run({ i, abilities, form, call, weather, slip });
        assert.deepEqual([got.tier.sec, got.accident ? got.accident.sec : 0, got.time], [want.tierSec, want.slipSec, want.time], `${weather} ${i + 1}区 ${call}`);
      }
    }
  }
});

test('役の確率：重みに天候の倍率を掛け、合計を1に割り戻す。本番力・声の札とも掛け合わさる', () => {
  const probs = (nerve, call, times, weather) => Dopa.slot.raceProbabilities(nerve, call, times, weather).map((r) => r.prob);
  for (const weather of SKIES) {
    for (let i = 0; i < 8; i += 1) {
      const effect = Dopa.config.race.weathers.find((w) => w.key === weather).effects.find((e) => e.sections.includes(i + 1));
      for (const nerve of [1, 30, 50, 69, 70, 100]) {
        for (const call of [null, ...naiveRace.CARDS]) {
          const want = naiveRace.weightsOf(i, nerve, call, weather);
          const total = want.reduce((a, b) => a + b);
          probs(nerve, call, effect ? effect.tierTimes : {}, weather).forEach((p, t) => near(p, want[t] / total, 1e-12, `${weather} ${i + 1}区 本番力${nerve} ${call}`));
        }
      }
    }
  }
  assert.deepEqual(probs(50, 'push', {}), probs(50, 'push'));
});

// ---------------------------------------------------------------------------
// 予報と天候の抽選
// ---------------------------------------------------------------------------

test('予報の型と天候の割合が、企画書の表の ±1pt。予報にない天候は0回。1日目と2日目は別々', () => {
  const table = {
    clear: [35, { sunny: 70, cold: 20, rain: 10 }], chill: [20, { sunny: 30, cold: 45, snow: 25 }], wet: [18, { sunny: 20, cold: 10, rain: 55, snow: 15 }],
    snowy: [12, { sunny: 10, cold: 25, rain: 15, snow: 50 }], warm: [15, { sunny: 35, hot: 60, rain: 5 }],
  };
  const years = 100000;
  const types = {};
  const weathers = {};
  const all = {};
  let bothClear = 0;
  let bothSnow = 0;
  for (let k = 0; k < years; k += 1) {
    const { out, back } = race.drawSky(Math.floor(k / 4), 1 + (k % 4));
    if (out.forecast === 'clear' && back.forecast === 'clear') bothClear += 1;
    if (out.weather === 'snow' && back.weather === 'snow') bothSnow += 1;
    for (const { forecast, weather } of [out, back]) {
      types[forecast] = (types[forecast] || 0) + 1;
      weathers[forecast] = weathers[forecast] || {};
      weathers[forecast][weather] = (weathers[forecast][weather] || 0) + 1;
      all[weather] = (all[weather] || 0) + 1;
    }
  }
  const pct = (n, of) => (n / of) * 100;
  for (const [key, [weight, odds]] of Object.entries(table)) {
    near(pct(types[key], years * 2), weight, 1, key);
    assert.deepEqual(Object.keys(weathers[key]).sort(), Object.keys(odds).sort(), `${key} で起きた天候`);
    for (const [weather, percent] of Object.entries(odds)) near(pct(weathers[key][weather], types[key]), percent, 1, `${key} の ${weather}`);
  }
  // 1日の割合：表から手で計算した値（晴れ 40.55、寒い 20.8、暑い 9、雨 15.95、雪 13.7）
  for (const [weather, percent] of Object.entries({ sunny: 40.55, cold: 20.8, hot: 9, rain: 15.95, snow: 13.7 })) near(pct(all[weather], years * 2), percent, 1, weather);
  near(pct(bothClear, years), 35 * 0.35, 0.5, '2日とも冬晴れ');
  near(pct(bothSnow, years), 13.7 * 0.137, 0.5, '2日とも雪');
});

test('予報の確率の書きまちがい（合計が1でない・0.01の倍数でない・知らない天候）は、例外で止まる', () => {
  const broken = (change) => {
    const D = loadEngineEven();
    change(D.config.race.forecasts[0].odds);
    return () => D.race.drawSky(1, 1);
  };
  assert.throws(broken((odds) => (odds[0].prob = 0.71)), /合計が 1 でない/);
  assert.throws(broken((odds) => Object.assign(odds[0], { prob: 0.695 }) && (odds[1].prob = 0.205)), /0\.01 の倍数でない/);
  assert.throws(broken((odds) => (odds[0].key = 'fog')), /知らない天候/);
  assert.doesNotThrow(broken((odds) => Object.assign(odds[0], { prob: 0.6 }) && (odds[1].prob = 0.3)));
});

test('予報の見せる形：ありうる天候だけを天候の表の順に、整数の%で。合計は100', () => {
  const D = loadEngineEven();
  const label = { sunny: '晴れ', cold: '寒い', hot: '暑い', rain: '雨', snow: '雪' };
  const want = {
    clear: ['冬晴れ', '晴れ70 寒い20 雨10'], chill: ['冷え込み', '晴れ30 寒い45 雪25'], wet: ['雨模様', '晴れ20 寒い10 雨55 雪15'],
    snowy: ['雪雲', '晴れ10 寒い25 雨15 雪50'], warm: ['季節外れの陽気', '晴れ35 暑い60 雨5'],
  };
  D.config.race.forecasts.forEach((f) => f.odds.reverse()); // 書いた順ではなく、天候の表の順
  for (const [key, [name, odds]] of Object.entries(want)) {
    const { out, back } = D.race.viewForecasts({ out: { forecast: key }, back: { forecast: 'clear' } });
    assert.deepEqual([out.key, out.label, out.odds.map((o) => o.label + o.percent).join(' ')], [key, name, odds]);
    assert.ok(out.odds.every((o) => o.label === label[o.key]));
    assert.equal(out.odds.reduce((sum, o) => sum + o.percent, 0), 100);
    assert.equal(back.key, 'clear');
  }
});

// ---------------------------------------------------------------------------
// ライバル
// ---------------------------------------------------------------------------

test('ライバル：悪路は 50 ＋ 0.5×（その年の力 − 50）＋ ぶれ10、スタミナは 力 ＋ ぶれ7。力・適性・晴れの日のタイムは、天候で動かない', () => {
  const roughs = [];
  const staminas = [];
  const pairs = [];
  for (let seed = 0; seed < 2000; seed += 1) {
    const year = 1 + (seed % 4);
    const fine = race.drawRivals(seed, year);
    race.drawRivals(seed, year, { out: 'snow', back: 'rain' }).forEach((r, i) => {
      const { power, fits, rough, stamina } = r;
      assert.deepEqual([fine[i].power, fine[i].fits, fine[i].rough, fine[i].stamina], [power, fits, rough, stamina]);
      roughs.push(rough - (50 + 0.5 * (power - 50)));
      staminas.push(stamina - power);
      pairs.push(((rough - (50 + 0.5 * (power - 50))) / 10) * ((stamina - power) / 7));
    });
  }
  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = (xs) => Math.sqrt(mean(xs.map((x) => (x - mean(xs)) ** 2)));
  near(mean(roughs), 0, 0.2, '悪路のぶれの平均');
  near(sd(roughs), 10, 0.15, '悪路のぶれ');
  near(mean(staminas), 0, 0.15, 'スタミナのぶれの平均');
  near(sd(staminas), 7, 0.1, 'スタミナのぶれ');
  near(mean(pairs), 0, 0.02, '2つのぶれの相関');
});

test('ライバルにも同じ決まりが効く：どの天候でも、タイムが企画書の式の書き直しと合い、役の割合が天候で変わる', () => {
  const brakes = {};
  for (let seed = 0; seed < 1500; seed += 1) {
    const weather = { out: SKIES[seed % 5], back: SKIES[Math.floor(seed / 5) % 5] };
    for (const r of race.drawRivals(seed, 1, weather)) {
      r.times.forEach((time, i) => {
        const sky = weather[LEGS[i]];
        const [ability, share] = naiveRace.mixOf(i, sky);
        const fit = ability ? r.fits[i] * (1 - share) + r[ability] * share : r.fits[i];
        const tierSec = { brake: 90, hold: 20, good: 0, fast: -30, blaze: -60 }[r.tiers[i]];
        const slip = r.accidents.find((a) => a.section === i + 1);
        assert.equal(time, Math.round(naiveRace.BASE[i] - naiveRace.PER_POINT[i] * (fit - 50) + tierSec + (slip ? slip.sec : 0)) - (r.likes[i] === sky ? naiveRace.LIKE_SEC : 0), `シード${seed} ${i + 1}区 ${sky}`);
        const key = `${sky} ${i + 1}`;
        brakes[key] = brakes[key] || [0, 0];
        brakes[key][0] += r.tiers[i] === 'brake' ? 1 : 0;
        brakes[key][1] += 1;
      });
    }
  }
  for (const [key, want] of [['cold 1', 10 / 105], ['cold 2', 0.05], ['cold 5', 10 / 105], ['hot 7', 7.5 / 102.5], ['hot 5', 0.05], ['rain 5', 10 / 105], ['rain 4', 0.05], ['snow 3', 7.5 / 115]]) {
    near(brakes[key][0] / brakes[key][1], want, 0.015, key);
  }
});

// ---------------------------------------------------------------------------
// 年の流れと、見せる形
// ---------------------------------------------------------------------------

test('予報はエントリーから、天候は 1日目がエントリーのあと、2日目が4区のあと。weatherSet の順と中身', () => {
  const notes = {
    sunny: '力どおりの日', cold: '1区と5区で大失速しやすい', hot: 'スタミナが効く。2・7・8区で大失速しやすい', rain: '悪路が効く。5区で大失速しやすい', snow: '悪路が効く。峠で転倒が出る',
  };
  const seen = new Set();
  let races = 0;
  for (let seed = 0; seed < 40; seed += 1) {
    let sky = null;
    play(Dopa, season.create({ seed }), {
      visit: (s, a, { state, events }) => {
        const v = season.view(state);
        const sets = events.filter((e) => e.type === 'weatherSet');
        if (state.phase === 'entry') {
          sky = race.drawSky(seed, state.year); // 並べ方や声とは関係なく、シードと年で決まっている
          assert.deepEqual(v.entry.forecast, race.viewForecasts(sky));
        }
        if (a.type !== 'enter' && a.type !== 'run') return assert.deepEqual(sets, []);
        races += a.type === 'enter' ? 1 : 0;
        const n = v.race.runs.length;
        const shown = (leg) => ({ key: sky[leg].weather, label: Dopa.config.race.weathers.find((w) => w.key === sky[leg].weather).label, note: notes[sky[leg].weather] });
        assert.deepEqual(v.race.weather, { out: shown('out'), back: n >= 4 ? shown('back') : null });
        assert.deepEqual(v.race.runs.map((r) => r.weather), LEGS.slice(0, n).map((leg) => sky[leg].weather));
        assert.deepEqual(sets, n === 0 || n === 4 ? [{ type: 'weatherSet', leg: n ? 'back' : 'out', weather: v.race.weather[n ? 'back' : 'out'] }] : []);
        if (sets.length) {
          assert.deepEqual(events.slice(-2).map((e) => e.type), ['weatherSet', 'dealt'], 'raceStarted のあとと、4区のいちばん後ろ。そのあとは、札を配るだけ');
          seen.add(sets[0].leg + sets[0].weather.key);
        }
        return assert.equal(events[0].type, a.type === 'enter' ? 'raceStarted' : 'sectionRun');
      },
    });
  }
  assert.ok(races > 60 && seen.size === 10, `${races} ${seen.size}`);
});

test('おまかせの並び・秒の見込み・弱点・予選会は、天候を見ない', () => {
  const [snow, sunny] = ['snow', 'sunny'].map((key) => {
    const D = loadEngineEven();
    force.weather(D, key);
    return D;
  });
  for (let seed = 0; seed < 15; seed += 1) {
    const [a, b] = [snow, sunny].map((D) => {
      const s = play(D, D.season.create({ seed }), { until: (x) => x.phase === 'entry' || x.phase === 'contract' });
      if (s.phase !== 'entry') return null;
      const { forecast, fits, lit, ...rest } = D.season.view(s).entry; // 印が光る人（lit）は、予報で決まる
      return { rest, fits: Object.values(fits).map((list) => list.map(({ slip, ...f }) => f)), weak: D.race.weakSections(s.members), qualifier: s.qualifier };
    });
    assert.deepEqual(a, b);
  }
  assert.deepEqual(snow.race.firstRecords(), sunny.race.firstRecords());
});

test('雪の日に走り終えた大会を、もう一度同じ選びで走ると、同じ大会になる。年が終わると（契約の更新を送ると）、予報と天候は残らない', () => {
  const s = play(Dopa, season.create({ seed: 3 }), { until: at('entry') });
  const run = () => play(Dopa, s, { until: at('result') });
  assert.deepEqual(run(), run());
  const next = play(Dopa, run(), { until: at('recruit') });
  assert.deepEqual([next.sky, next.day], [null, null]);
});
