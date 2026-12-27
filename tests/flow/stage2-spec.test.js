'use strict';
// 改造の段2（天候・予報・アクシデント・朝の入れ替え・称号）を、企画書の文から確かめる（持ち主：qa。T-621〜T-623 の検証）。
//
// 期待値は docs/game-design.md 5・6・7節と docs/api.md 11.2節から写した数と式で作る。config.js と実装の式は期待値に使わない。
// state の中の値（出来、アクシデントの数、ライバルの秒）は、手で計算するためと、漏れを調べる書き換えにだけ使う。
// 「2日とも晴れなら段1と同じ」は、ここでは晴れの式（race-spec.test.js）で見る（段1のエンジンとの突き合わせは docs/qa/log.md）。

const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./entry.js');
const { loadEngineEven } = require('../helpers/engine.js');
const { titlesOf, SECTION_TITLES } = require('./titles.js');

const { D, game } = load();
const { race } = D;
const plain = (v) => structuredClone(v);
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const avg = (xs) => sum(xs) / xs.length;
const sd = (xs) => {
  const m = avg(xs);
  return Math.sqrt(avg(xs.map((x) => (x - m) ** 2)));
};
const near = (got, want, tol, label) => assert.ok(Math.abs(got - want) <= tol, `${label}：${got}（企画書からの値 ${want} ± ${tol}）`);

// ---- 企画書から写した表 ----
const KEYS = ['speed', 'stamina', 'mountain', 'rough', 'nerve'];
const WEATHERS = ['sunny', 'cold', 'hot', 'rain', 'snow'];
const LABELS = { sunny: '晴れ', cold: '寒い', hot: '暑い', rain: '雨', snow: '雪' };
// 6節「区間とタイム」：基準のタイム、係数、効く能力
const SECTIONS = [
  [3750, 1.0, { nerve: 0.6, speed: 0.4 }], [4080, 2.5, { speed: 0.5, stamina: 0.5 }], [3690, 1.5, { speed: 0.6, rough: 0.4 }], [4350, 4.0, { mountain: 1 }],
  [3600, 2.5, { mountain: 0.5, rough: 0.5 }], [3780, 1.5, { speed: 0.6, rough: 0.4 }], [4380, 2.5, { stamina: 1 }], [4140, 2.0, { nerve: 0.5, stamina: 0.5 }],
];
// 6節の天候の表：区間ごとの [混ぜる能力と割合, 役の重みの倍率]
function effect(weather, no) {
  if (weather === 'cold') return [null, no === 1 || no === 5 ? { brake: 2 } : {}];
  if (weather === 'hot') return [2, 7, 8].includes(no) ? [['stamina', 0.3], { brake: 1.5 }] : [null, {}];
  if (weather === 'rain') return [['rough', no === 4 || no === 5 ? 0.15 : 0.1], no === 5 ? { brake: 2 } : {}];
  if (weather === 'snow') return [['rough', no === 4 || no === 5 ? 0.35 : 0.2], { brake: 1.5, fast: 1.5, blaze: 1.5 }];
  return [null, {}];
}
// 5節の役（悪い順）
const TIERS = [['brake', 'ブレーキ', 90], ['hold', '粘り', 20], ['good', '好走', 0], ['fast', '快走', -30], ['blaze', '激走', -60]];
// 声の札（docs/backlog.md T-649 の表の「直しの案」、D-065）：役の重みに掛ける数（悪い順）。前に付けは、ブレーキと粘りの重みを好走へ移してから
const CARDS = ['push', 'calm', 'water', 'cheer', 'front', 'secret', 'zone'];
const CARD_TIMES = {
  push: [8, 0.6, 1, 4, 4], calm: [0, 0.5, 1, 0.7, 0.7], water: [0.5, 0.6, 1, 1.2, 1.2], cheer: [1, 1, 1, 2.5, 2.5],
  front: [0, 0, 1, 1.4, 1.4], secret: [0, 0, 0, 1, 1], zone: [0, 0, 0, 0, 1],
};
const WATER_HOT = [0, 0.6, 1, 1.8, 1.8];
function weights(nerve, call, weather, no) {
  let w = [5 * Math.max(0, 3.5 - (nerve / 100) * 5), 25, 45, 21, 4];
  if (call === 'front') w = [0, 0, w[0] + w[1] + w[2], w[3], w[4]];
  if (call !== null) w = w.map((x, i) => x * (call === 'water' && weather === 'hot' ? WATER_HOT : CARD_TIMES[call])[i]);
  const [, times] = effect(weather, no);
  return w.map((x, i) => x * (times[TIERS[i][0]] === undefined ? 1 : times[TIERS[i][0]]));
}
function tierOf(form, nerve, call, weather, no) {
  const w = weights(nerve, call, weather, no);
  const total = sum(w);
  let edge = 0;
  for (let i = 0; i < 5; i += 1) {
    edge += w[i] / total;
    if (form < edge) return i;
  }
  return 4;
}
const fitOf = (a, s) => sum(Object.entries(SECTIONS[s][2]).map(([k, w]) => a[k] * w));
function fitUnder(a, s, weather) {
  const [mix] = effect(weather, s + 1);
  return mix ? fitOf(a, s) * (1 - mix[1]) + a[mix[0]] * mix[1] : fitOf(a, s);
}
// 6節「アクシデント」：雪の4区と5区だけ。30% −（悪路 − 50）× 1.0%（2〜60%）、「落ち着け」で半分。150〜360秒、270秒以上は立ち往生
const chanceOf = (rough) => Math.min(0.6, Math.max(0.02, 0.3 - (rough - 50) * 0.01));
const canSlip = (weather, s) => weather === 'snow' && (s === 3 || s === 4);
const secOf = (luck) => 150 + Math.floor(luck * 211);
const accidentView = (sec) => ({ key: sec >= 270 ? 'stuck' : 'fall', label: sec >= 270 ? '立ち往生' : '転倒', sec });
// 1人が1区間を走る
// like：得意な天候（T-651・D-068）。その天候の日は、どの区間でも60秒速い
const LIKE_SEC = 60;
function runOne(a, s, form, call, weather, slip, like = null) {
  const tier = tierOf(form, a.nerve, call, weather, s + 1);
  const fell = canSlip(weather, s) && slip[0] < chanceOf(a.rough) * (call === 'calm' ? 0.5 : 1);
  const sec = fell ? secOf(slip[1]) : 0;
  return { tier, accident: fell ? accidentView(sec) : null, time: Math.round(SECTIONS[s][0] - SECTIONS[s][1] * (fitUnder(a, s, weather) - 50) + TIERS[tier][2] + sec - (like === weather ? LIKE_SEC : 0)) };
}

function random(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.int = (n) => Math.floor(next() * n);
  next.pick = (list) => list[next.int(list.length)];
  next.shuffle = (list) => {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = next.int(i + 1);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  return next;
}
const person = (no, abilities, rest = 0) => ({
  id: `q${String(no).padStart(3, '0')}`, name: `部員 ${no}`, grade: 4 - Math.floor((no - 1) / 3), type: 'sprint', pace: 'normal',
  abilities: typeof abilities === 'number' ? Object.fromEntries(KEYS.map((k) => [k, abilities])) : abilities, delta: {}, rest, prizes: [],
});

// 天候を決め打ちにしたエンジン（予報の表を、その天候だけにする）。out・back は天候の key
function forced(out, back = out) {
  const one = load();
  const legs = { out, back };
  const real = one.D.race.drawSky;
  one.D.race.drawSky = (seed, year) => {
    const sky = real(seed, year);
    return { out: { ...sky.out, weather: legs.out }, back: { ...sky.back, weather: legs.back } };
  };
  return one;
}
const AI = { recruit: 'total', place: 'random', menu: 'advised', lineup: 'fit', call: 'none' };
// until が真になる state まで進める
function advance(E, seed, until, ai = AI) {
  let state = E.game.create({ seed, mode: 'normal' });
  for (let i = 0; i < 400 && state.phase !== 'contract'; i += 1) {
    if (until(state)) return state;
    state = E.game.apply(state, E.D.sim.choose(state, ai)).state;
  }
  return null;
}
const must = (E, state, action) => {
  const out = E.game.apply(state, action);
  assert.ok(!out.events.some((e) => e.type === 'rejected'), `断られた ${JSON.stringify(action)}`);
  return out;
};

// ---------------------------------------------------------------------------
// 天候 × 区間
// ---------------------------------------------------------------------------
test('6節：天候5つ × 8区間の適性・役の重み・秒が、表から手で計算した値と合う（役の境目の両側、声なしと札7種）', () => {
  const people = [
    { speed: 80, stamina: 60, mountain: 70, rough: 30, nerve: 50 },
    { speed: 35, stamina: 90, mountain: 25, rough: 85, nerve: 20 },
    { speed: 62, stamina: 44, mountain: 51, rough: 66, nerve: 88 },
  ];
  let checked = 0;
  for (const weather of WEATHERS) {
    for (let s = 0; s < 8; s += 1) {
      for (const a of people) {
        for (const call of [null, ...CARDS]) {
          const w = weights(a.nerve, call, weather, s + 1);
          let low = 0;
          for (let i = 0; i < 5; i += 1) {
            const high = low + w[i] / sum(w);
            if (w[i] > 0) {
              for (const form of [low + 1e-9, high - 1e-9]) {
                const got = race.perform(D.config.race.sections[s], person(1, a), form, call, weather, [0.999999, 0]);
                const want = runOne(a, s, form, call, weather, [0.999999, 0]);
                assert.deepEqual([got.tier.label, got.time, got.accident], [TIERS[i][1], want.time, null], `${LABELS[weather]} ${s + 1}区 本番力${a.nerve} ${call}`);
                checked += 1;
              }
            }
            low = high;
          }
        }
      }
    }
  }
  assert.ok(checked > 6500, `${checked}`);
  // 手で計算した例（スピード80・スタミナ60・山70・悪路30・本番力50、好走＝出来0.5、アクシデントなし）
  const a = people[0];
  const at = (weather, no) => race.perform(D.config.race.sections[no - 1], person(1, a), 0.5, null, weather, [0.999999, 0]).time;
  assert.deepEqual(
    [at('sunny', 4), at('cold', 1), at('hot', 2), at('hot', 3), at('rain', 4), at('rain', 1), at('snow', 4), at('snow', 5), at('snow', 1)],
    // 晴4区 4350−4×20、寒1区 3750−12（混ぜない）、暑2区 適性67 → 4037.5、暑3区は晴れと同じ 3675、雨4区 適性64、雨1区 58.8、雪4区 56、雪5区 43 → 3617.5、雪1区 55.6
    [4270, 3738, 4038, 3675, 4294, 3741, 4326, 3618, 3744],
  );
});

// ---------------------------------------------------------------------------
// 予報と天候の割合
// ---------------------------------------------------------------------------
const FORECASTS = [
  ['clear', '冬晴れ', 35, { sunny: 70, cold: 20, rain: 10 }],
  ['chill', '冷え込み', 20, { sunny: 30, cold: 45, snow: 25 }],
  ['wet', '雨模様', 18, { sunny: 20, cold: 10, rain: 55, snow: 15 }],
  ['snowy', '雪雲', 12, { sunny: 10, cold: 25, rain: 15, snow: 50 }],
  ['warm', '季節外れの陽気', 15, { sunny: 35, hot: 60, rain: 5 }],
];

test('6節：2万年の予報の型と天候の割合が表の±1pt。予報に雪がなければ雪は0回。1日目と2日目は別々', () => {
  const N = 20000;
  const type = {};
  const joint = {};
  const pair = {};
  const same = { n: 0, hit: 0 };
  for (let i = 0; i < N; i += 1) {
    const sky = race.drawSky(5000 + i, 1 + (i % 4));
    for (const leg of ['out', 'back']) {
      const { forecast, weather } = sky[leg];
      type[forecast] = (type[forecast] || 0) + 1;
      joint[`${forecast} ${weather}`] = (joint[`${forecast} ${weather}`] || 0) + 1;
      if (weather === 'snow') assert.ok(FORECASTS.find((f) => f[0] === forecast)[3].snow, `予報 ${forecast} で雪`);
    }
    pair[`${sky.out.forecast} ${sky.back.forecast}`] = (pair[`${sky.out.forecast} ${sky.back.forecast}`] || 0) + 1;
    same.n += 1;
    same.hit += sky.out.weather === sky.back.weather ? 1 : 0;
  }
  const overall = Object.fromEntries(WEATHERS.map((w) => [w, sum(FORECASTS.map((f) => f[2] * (f[3][w] || 0))) / 10000]));
  for (const [key, , weight, odds] of FORECASTS) {
    near(type[key] / (N * 2), weight / 100, 0.01, `型 ${key}`);
    for (const w of WEATHERS) {
      const got = joint[`${key} ${w}`] || 0;
      if (!odds[w]) assert.equal(got, 0, `${key} で ${w}`);
      near(got / (N * 2), (weight * (odds[w] || 0)) / 10000, 0.01, `${key} × ${w}`);
      near(got / type[key], (odds[w] || 0) / 100, 0.02, `${key} の中の ${w}`);
    }
    for (const [other, , weight2] of FORECASTS) near((pair[`${key} ${other}`] || 0) / N, (weight * weight2) / 10000, 0.01, `1日目 ${key}・2日目 ${other}`);
  }
  near(same.hit / same.n, sum(Object.values(overall).map((p) => p * p)), 0.01, '2日が同じ天候になる割合（別々に引くなら、割合の2乗の和）');
});

test('6節・api.md 11.2節：予報の見せ方は、ありうる天候だけ（0%なし）を天候の表の順で、％は整数で合計100。区間エントリーの「雪なら転倒」は、予報に雪がある日の4区・5区だけ', () => {
  const seen = new Set();
  let slips = 0;
  for (let seed = 1; seed <= 120; seed += 1) {
    const state = advance({ D, game }, seed, (s) => s.phase === 'entry');
    if (!state) continue;
    const view = game.view(state);
    for (const leg of ['out', 'back']) {
      const [, label, , odds] = FORECASTS.find((f) => f[0] === state.sky[leg].forecast);
      assert.deepEqual(view.entry.forecast[leg], {
        key: state.sky[leg].forecast,
        label,
        odds: WEATHERS.filter((w) => odds[w]).map((w) => ({ key: w, label: LABELS[w], percent: odds[w] })),
      });
      seen.add(label);
    }
    for (const [id, rows] of Object.entries(view.entry.fits)) {
      const a = state.members.find((m) => m.id === id).abilities;
      rows.forEach((f, s) => {
        const snowy = (s === 3 || s === 4) && FORECASTS.find((x) => x[0] === state.sky[s < 4 ? 'out' : 'back'].forecast)[3].snow;
        assert.equal(f.slip, snowy ? Math.round(chanceOf(a.rough) * 100) : null, `seed ${seed} ${s + 1}区`);
        if (snowy) slips += 1;
        // value・rank・sec は晴れのときのまま
        assert.deepEqual([f.value, f.sec], [Math.floor(fitOf(a, s)), Math.round(SECTIONS[s][0] - SECTIONS[s][1] * (fitOf(a, s) - 50)) - SECTIONS[s][0]]);
      });
    }
    assert.ok(!('weather' in view.entry) && view.race === null);
  }
  assert.ok(seen.size === 5 && slips > 100, `${[...seen]} ${slips}`);
});

test('6節：天候を替えても、区間エントリーの適性・秒・おまかせ・弱点・予選会・記録の最初の値は変わらない', () => {
  const views = WEATHERS.map((w) => {
    const E = forced(w);
    const state = advance(E, 7, (s) => s.phase === 'entry');
    const v = E.game.view(state);
    return { fits: v.entry.fits, auto: v.entry.auto, sections: v.entry.sections, history: v.history, members: v.members, records: E.D.race.firstRecords() };
  });
  for (const v of views.slice(1)) assert.deepEqual(v, views[0]);
  assert.deepEqual(views[0].records, [3660, 3945, 3585, 4170, 3465, 3675, 4245, 4020]);
  assert.equal(views[0].sections[4].trait, '朝の峠の下り。凍りやすい');
});

// ---------------------------------------------------------------------------
// アクシデント
// ---------------------------------------------------------------------------
test('6節：アクシデントは雪の4区と5区だけ。見込みは悪路10・20・50・75・100で60・60・30・5・2%、「落ち着け」で半分、長さは150〜360秒で270秒から立ち往生', () => {
  const perform = (s, rough, call, weather, slip) => race.perform(D.config.race.sections[s], person(1, { speed: 50, stamina: 50, mountain: 50, rough, nerve: 50 }), 0.5, call, weather, slip);
  for (const weather of WEATHERS) {
    for (let s = 0; s < 8; s += 1) {
      assert.equal(perform(s, 10, null, weather, [0, 0.5]).accident !== null, canSlip(weather, s), `${weather} ${s + 1}区`);
    }
  }
  for (const [rough, percent] of [[1, 60], [10, 60], [20, 60], [50, 30], [75, 5], [100, 2]]) {
    for (const s of [3, 4]) {
      for (const [call, p] of [null, ...CARDS].map((c) => [c, c === 'calm' ? percent / 200 : percent / 100])) {
        assert.ok(perform(s, rough, call, 'snow', [p - 1e-6, 0]).accident, `悪路${rough} ${call}：見込みの内`);
        assert.equal(perform(s, rough, call, 'snow', [p + 1e-6, 0]).accident, null, `悪路${rough} ${call}：見込みの外`);
      }
    }
  }
  const lengths = new Set();
  for (let i = 0; i < 2110; i += 1) {
    const got = perform(3, 50, null, 'snow', [0, i / 2110]);
    assert.ok(Number.isInteger(got.accident.sec) && got.accident.sec >= 150 && got.accident.sec <= 360);
    assert.deepEqual(got.accident, accidentView(got.accident.sec));
    assert.equal(got.time - perform(3, 50, null, 'snow', [0.99, 0]).time, got.accident.sec, 'タイムにはアクシデントの秒が足される');
    lengths.add(got.accident.sec);
  }
  assert.equal(lengths.size, 211);
  assert.equal(perform(3, 50, null, 'snow', [0, 1 - 1e-12]).accident.sec, 360);
});

test('6節：「落ち着け」は、ほかの部員やライバルのアクシデントを変えない。新しく起きることはない（雪の大会300、声のあるなしを比べる）', () => {
  const rnd = random(31);
  let removed = 0;
  let kept = 0;
  for (let k = 0; k < 300; k += 1) {
    const members = [...Array(12).keys()].map((i) => person(i + 1, Object.fromEntries(KEYS.map((x) => [x, 10 + rnd() * 60]))));
    const lineup = rnd.shuffle(members).slice(0, 8).map((m) => m.id);
    const play = (calls) => {
      let day = race.start({ seed: 100 + k, year: 2, members, lineup, weather: { out: 'snow', back: 'snow' } });
      for (const call of calls) day = race.run(day, members, call, '自校').day;
      return race.viewRace(day, members, '自校');
    };
    const none = play(new Array(8).fill(null));
    for (const at of [3, 4]) {
      const calls = new Array(8).fill(null);
      calls[at] = 'calm';
      const calmed = play(calls);
      for (let s = 0; s < 8; s += 1) {
        if (s !== at) assert.deepEqual(calmed.runs[s].accident, none.runs[s].accident, `大会${k} ${s + 1}区`);
      }
      if (calmed.runs[at].accident) assert.deepEqual(calmed.runs[at].accident, none.runs[at].accident, '落ち着けで新しく起きた');
      else if (none.runs[at].accident) removed += 1;
      kept += calmed.runs[at].accident ? 1 : 0;
      assert.deepEqual(calmed.accidents.filter((a) => !a.isMine), none.accidents.filter((a) => !a.isMine), 'ライバルのアクシデントが変わった');
      assert.deepEqual(calmed.standings.filter((t) => !t.isMine).map((t) => [t.name, t.total]).sort(), none.standings.filter((t) => !t.isMine).map((t) => [t.name, t.total]).sort());
    }
  }
  assert.ok(removed > 20 && kept > 20, `${removed} ${kept}`);
});

test('6節：並べ方と朝の入れ替えは、部員の出来・アクシデントの数・ライバルを動かさない（雪の日で200通りの並べ方）', () => {
  const rnd = random(58);
  const members = [...Array(12).keys()].map((i) => person(i + 1, Object.fromEntries(KEYS.map((x) => [x, 10 + rnd() * 70]))));
  const make = (lineup) => race.start({ seed: 8, year: 3, members, lineup, weather: { out: 'snow', back: 'snow' } });
  const base = make(members.slice(0, 8).map((m) => m.id));
  const kept = (day) => [day.forms, day.slips, day.rivals, day.weather];
  for (let k = 0; k < 200; k += 1) {
    let day = make(rnd.shuffle(members).slice(0, 8).map((m) => m.id));
    for (let n = 0; n < 8; n += 1) {
      const options = race.swapOptions(day, members);
      if (options) day = race.swap(day, members, rnd.pick(options.sections), rnd.pick(options.bench)).day;
      day = race.run(day, members, null, '自校').day;
    }
    assert.deepStrictEqual(kept(day), kept(base), `${k}通り目`);
    assert.equal(day.swaps.length, 2);
  }
});

// ---------------------------------------------------------------------------
// ライバル
// ---------------------------------------------------------------------------
const even = loadEngineEven().race;

test('6節：ライバルの悪路＝50＋0.5×（力−50）＋ぶれ10、スタミナ＝力＋ぶれ7。天候の混ぜと役の重みとアクシデントが、ライバルにも同じように効く', () => {
  const rough = [];
  const stamina = [];
  const slips = { seen: 0, want: 0, sq: 0 };
  const tiers = {};
  const N = 1500;
  for (const weather of WEATHERS) {
    for (let seed = 0; seed < (weather === 'snow' ? N : 400); seed += 1) {
      // ライバルのタイムの式は、強さ合わせの手（paceSec）を外して見る。手そのものは call-spec.test.js
      const rivals = even.drawRivals(seed + 900, 1 + (seed % 4), { out: weather, back: weather });
      assert.equal(rivals.length, 15);
      for (const r of rivals) {
        if (weather === 'snow') {
          rough.push(r.rough - (50 + 0.5 * (r.power - 50)));
          stamina.push(r.stamina - r.power);
          for (const s of [3, 4]) {
            const p = chanceOf(r.rough);
            slips.want += p;
            slips.sq += p * (1 - p);
            slips.seen += r.accidents.some((a) => a.section === s + 1) ? 1 : 0;
          }
        }
        assert.ok(r.accidents.every((a) => weather === 'snow' && (a.section === 4 || a.section === 5) && a.sec >= 150 && a.sec <= 360 && Number.isInteger(a.sec)));
        r.tiers.forEach((t, s) => {
          const i = TIERS.findIndex((x) => x[0] === t);
          const [mix] = effect(weather, s + 1);
          const fit = mix ? r.fits[s] * (1 - mix[1]) + r[mix[0]] * mix[1] : r.fits[s];
          const fell = r.accidents.find((a) => a.section === s + 1);
          const liked = r.likes[s] === weather ? LIKE_SEC : 0; // ライバルの走者にも、得意な天候がある（D-068）
          assert.equal(r.times[s], Math.round(SECTIONS[s][0] - SECTIONS[s][1] * (fit - 50) + TIERS[i][2] + (fell ? fell.sec : 0) - liked), `${weather} ${r.name} ${s + 1}区`);
          const key = `${weather} ${s + 1}`;
          tiers[key] = tiers[key] || [0, 0, 0, 0, 0];
          tiers[key][i] += 1;
        });
      }
    }
  }
  near(avg(rough), 0, 0.2, 'ライバルの悪路の中心');
  near(sd(rough), 10, 0.15, 'ライバルの悪路のぶれ');
  near(avg(stamina), 0, 0.15, 'ライバルのスタミナの中心');
  near(sd(stamina), 7, 0.1, 'ライバルのスタミナのぶれ');
  near(slips.seen, slips.want, 4 * Math.sqrt(slips.sq), 'ライバルのアクシデントの数');
  for (const [key, counts] of Object.entries(tiers)) {
    const [weather, no] = key.split(' ');
    const w = weights(50, null, weather, Number(no));
    const n = sum(counts);
    counts.forEach((c, i) => near(c / n, w[i] / sum(w), 4 * Math.sqrt((w[i] / sum(w)) / n), `${key}区 ${TIERS[i][1]}`));
  }
});

test('api.md 11.2節：view.race.accidents は走り終えた区間のぶんだけ（区間の順、同じ区間は自校→一覧の順）。イベントは sectionRun のすぐあとに、起きた校の数だけ', () => {
  const E = forced('snow');
  const names = plain(E.D.names.rivals);
  let mine = 0;
  let others = 0;
  for (let seed = 1; seed <= 60; seed += 1) {
    let state = advance(E, seed, (s) => s.phase === 'race');
    if (!state) continue;
    for (let n = 1; n <= 8; n += 1) {
      const out = must(E, state, { type: 'run', call: null });
      state = out.state;
      const view = E.game.view(state);
      const want = [];
      for (let s = 1; s <= n; s += 1) {
        const run = view.race.runs[s - 1];
        if (run.accident) want.push({ section: s, name: view.school.name, isMine: true, ...run.accident });
        state.day.rivals.forEach((r, i) => {
          assert.equal(r.name, names[i]);
          for (const a of r.accidents.filter((x) => x.section === s)) want.push({ section: s, name: r.name, isMine: false, ...accidentView(a.sec) });
        });
      }
      assert.deepEqual(view.race.accidents, want, `seed ${seed} ${n}区まで`);
      const now = want.filter((a) => a.section === n);
      assert.equal(out.events[0].type, 'sectionRun');
      assert.deepEqual(out.events.slice(1, 1 + now.length), now.map((a) => ({ type: 'accident', ...a })), `seed ${seed} ${n}区のイベント`);
      assert.equal(out.events.filter((e) => e.type === 'accident').length, now.length);
      mine += now.filter((a) => a.isMine).length;
      others += now.filter((a) => !a.isMine).length;
      const sky = out.events.filter((e) => e.type === 'weatherSet');
      assert.deepEqual(sky.map((e) => [e.leg, e.weather.key]), n === 4 ? [['back', 'snow']] : []);
      if (n === 4) assert.ok(out.events.findIndex((e) => e.type === 'weatherSet') > out.events.findIndex((e) => e.type === 'legFinished'));
    }
  }
  assert.ok(mine > 10 && others > 100, `${mine} ${others}`);
});

test('api.md 11.2節：nextSlip は雪の4区・5区の前だけ（転倒の見込みと「落ち着け」のとき）。天候は、その日が来るまで null', () => {
  let shown = 0;
  for (const [out, back] of [['snow', 'snow'], ['snow', 'sunny'], ['rain', 'snow']]) {
    const E = forced(out, back);
    for (let seed = 1; seed <= 30; seed += 1) {
      const entry = advance(E, seed, (s) => s.phase === 'entry');
      if (!entry) continue;
      assert.equal(E.game.view(entry).race, null);
      const entered = must(E, entry, { type: 'enter', lineup: E.game.actions(entry)[0].lineup });
      assert.deepEqual(entered.events.map((e) => e.type), ['raceStarted', 'weatherSet', 'dealt']);
      assert.deepEqual([entered.events[1].leg, entered.events[1].weather.key], ['out', out]);
      let state = entered.state;
      for (let n = 0; n <= 8; n += 1) {
        const { race: r } = E.game.view(state);
        assert.deepEqual([r.weather.out.key, r.weather.back && r.weather.back.key], [out, n >= 4 ? back : null]);
        assert.deepEqual(Object.keys(r.weather.out).sort(), ['key', 'label', 'note']);
        const snowy = (n === 3 && out === 'snow') || (n === 4 && back === 'snow');
        if (snowy) {
          const p = chanceOf(state.members.find((m) => m.id === state.day.lineup[n]).abilities.rough);
          assert.deepEqual(r.nextSlip, { percent: Math.round(p * 100), calm: Math.round((p / 2) * 100) }, `seed ${seed} ${n + 1}区の前`);
          shown += 1;
        } else assert.equal(r.nextSlip, null, `seed ${seed} ${n}区のあと`);
        if (n < 8) state = must(E, state, { type: 'run', call: null }).state;
      }
    }
  }
  assert.ok(shown > 60, `${shown}`);
});

// ---------------------------------------------------------------------------
// 悔いの1区間（天候とアクシデントの数はそのまま、入れ替えた先の区間の決まりで）
// ---------------------------------------------------------------------------
function bruteForce(day, members, calls) {
  const map = new Map(members.map((m) => [m.id, m]));
  const one = (id, s) => runOne(map.get(id).abilities, s, day.forms[id], calls[s], day.weather[s < 4 ? 'out' : 'back'], day.slips[id], day.likes[id]);
  const actual = day.lineup.map(one);
  const total = sum(actual.map((r) => r.time));
  const tries = [];
  const consider = (kind, i, j, moves) => {
    const gain = sum(moves.map(([at, id]) => actual[at].time - one(id, at).time));
    tries.push({ kind, i, j, moves, gain });
  };
  for (let i = 0; i < 8; i += 1) for (let j = i + 1; j < 8; j += 1) consider('swap', i, j, [[i, day.lineup[j]], [j, day.lineup[i]]]);
  const bench = members.filter((m) => m.rest === 0 && !day.lineup.includes(m.id)).sort((a, b) => a.id.localeCompare(b.id));
  for (let i = 0; i < 8; i += 1) for (const m of bench) consider('bench', i, null, [[i, m.id]]);
  const best = Math.max(...tries.map((t) => t.gain));
  return { map, one, actual, total, tries, best, firsts: tries.filter((t) => t.gain === best) };
}

test('6節：悔いの1区間が、総当たりと一致する（雪の大会1100を含む1800大会。avoided も。最後の300は、だれがどの区間でも転ぶ日）', () => {
  const rnd = random(2024);
  const seen = {};
  const count = (k) => (seen[k] = (seen[k] || 0) + 1);
  for (let k = 0; k < 1800; k += 1) {
    const sure = k >= 1500; // 起きるかの数を全員0にする：入れ替えた先でも必ず転ぶので、「転倒がなく」は言えない
    const weather = k < 500 || sure ? { out: 'snow', back: 'snow' }
      : k < 650 ? { out: 'snow', back: rnd.pick(WEATHERS) }
        : k < 800 ? { out: rnd.pick(WEATHERS), back: 'snow' }
          : { out: rnd.pick(WEATHERS), back: rnd.pick(WEATHERS) };
    const level = 15 + rnd() * 55;
    const hurt = new Set(rnd.shuffle([...Array(12).keys()]).slice(0, rnd.int(5)));
    const members = [...Array(12).keys()].map((i) => person(i + 1, Object.fromEntries(KEYS.map((x) => [x, Math.max(1, Math.min(100, level + (rnd() - 0.5) * 60))])), hurt.has(i) ? 1 : 0));
    const lineup = rnd.shuffle(members.filter((m) => m.rest === 0).map((m) => m.id)).slice(0, 8);
    const calls = new Array(8).fill(null);
    for (const i of rnd.shuffle([...Array(8).keys()]).slice(0, rnd.int(9))) calls[i] = rnd.pick(CARDS);
    let day = race.start({ seed: 40000 + k, year: 1 + (k % 4), members, lineup, weather });
    if (sure) for (const m of members) day.slips[m.id] = [0, day.slips[m.id][1]];
    for (const call of calls) day = race.run(day, members, call, '自校').day;
    const brute = bruteForce(day, members, calls);
    assert.deepEqual(plain(race.viewRuns(day, members)).map((r) => [r.time, r.accident]), brute.actual.map((r) => [r.time, r.accident]), `大会${k}：走った結果`);
    const got = plain(race.viewResult(day, members).regret);
    const snowy = weather.out === 'snow' || weather.back === 'snow';
    if (snowy) count('snowRace');
    if (brute.best <= 0) {
      assert.equal(got, null, `大会${k}`);
      count('none');
      continue;
    }
    const { map, one, actual, total, firsts } = brute;
    const best = firsts[0];
    // 同じ区間（の組）の中で同じ秒なら、どちらの補欠かは決まりがない
    const pick = firsts.filter((t) => t.kind === best.kind && t.i === best.i && t.j === best.j).find((t) => (t.kind === 'swap' ? true : t.moves[0][1] === got.b.memberId));
    assert.ok(pick, `大会${k}：${JSON.stringify(got)}`);
    const rivals = day.rivals.map((r) => sum(r.times));
    const rankOf = (t) => 1 + rivals.filter((x) => x < t).length;
    const [from, to] = [rankOf(total), rankOf(total - brute.best)];
    // avoided：実際に転んだ自校の部員のうち、入れ替えた並びで走る区間の転倒がなくなるもの。動いた部員がだれか1人でも入れ替えた先で転ぶなら、言わない
    const fallsAfter = pick.moves.some(([at, id]) => one(id, at).accident !== null);
    const gone = pick.moves.map(([at]) => (actual[at].accident ? { name: map.get(day.lineup[at]).name, ...actual[at].accident } : null)).filter(Boolean).sort((a, b) => b.sec - a.sec);
    const avoided = fallsAfter || !gone.length ? null : { name: gone[0].name, label: gone[0].label, sec: gone[0].sec };
    const otherId = pick.kind === 'swap' ? day.lineup[pick.j] : pick.moves[0][1];
    assert.deepEqual(got, {
      kind: pick.kind,
      a: { section: pick.i + 1, memberId: day.lineup[pick.i], name: map.get(day.lineup[pick.i]).name },
      b: { section: pick.j === null ? null : pick.j + 1, memberId: otherId, name: map.get(otherId).name },
      gainSec: brute.best,
      rank: to,
      reach: to === 1 && from !== 1 ? 'win' : to <= 8 && from > 8 ? 'seed' : null,
      avoided,
    }, `大会${k}`);
    count(pick.kind);
    if (avoided) count('avoided');
    // 2つの転倒が1回の入れ替えで両方なくなることは、起きない（4区と5区の2人を替えるしかなく、「落ち着け」が両方に付いた形にならない）
    assert.ok(fallsAfter || gone.length < 2, `大会${k}`);
    if (gone.length && fallsAfter) count('stillFalls');
    if (sure) assert.equal(got.avoided, null, `大会${k}：必ず転ぶ日に「転倒がなく」`);
  }
  assert.ok(seen.snowRace >= 1100, JSON.stringify(seen));
  for (const key of ['swap', 'bench', 'avoided', 'stillFalls']) assert.ok(seen[key] >= 10, `${key}：${JSON.stringify(seen)}`);
});

// ---------------------------------------------------------------------------
// 漏れ
// ---------------------------------------------------------------------------
const BAD_ACTIONS = [
  { type: 'run', call: 'x' }, { type: 'swap', section: 9, memberId: 'm001' }, { type: 'swap', section: 1, memberId: 'zzz' },
  { type: 'enter', lineup: [] }, { type: 'next' }, { type: 'qualify' }, { type: 'recruit', picks: [0] }, { type: 'nothing' },
];
function outside(state) {
  const rejected = BAD_ACTIONS.map((a) => game.apply(state, a)).filter((o) => o.events.some((e) => e.type === 'rejected')).map((o) => o.events);
  // 顔と得意な天候は seed と id で決まる、見せてよい値（api.md 11.5・11.8節）。下で seed を替えるので、部員の2つは外して比べる
  const view = game.view(state);
  const members = view.members.map(({ face, like, ...m }) => m);
  return JSON.stringify([{ ...view, members }, game.actions(state), rejected]);
}

test('7節の表・11.2節：まだ来ていない天候、走っていない部員の出来とアクシデントの数、ライバルのこれからの秒とアクシデントは、view・actions・イベント・断ったときの答えに出ない', () => {
  const rnd = random(77);
  const other = (w) => rnd.pick(WEATHERS.filter((x) => x !== w));
  const seen = { entry: 0, race: 0, ran: 0, effective: 0 };
  for (let seed = 1; seed <= 80; seed += 1) {
    let state = game.create({ seed: 300 + seed, mode: 'normal' });
    const ai = { ...AI, call: seed % 4 < 2 ? 'dealer' : 'random', swap: 'morning', lineup: seed % 2 ? 'fit' : 'auto' };
    while (state.phase !== 'contract') {
      if (state.phase === 'entry') {
        const changed = plain(state);
        changed.sky.out.weather = other(state.sky.out.weather);
        changed.sky.back.weather = other(state.sky.back.weather);
        assert.equal(outside(changed), outside(state), `seed ${seed}：区間エントリー`);
        const enter = game.actions(state)[0];
        const backOnly = plain(state);
        backOnly.sky.back.weather = other(state.sky.back.weather);
        const [a, b] = [game.apply(state, enter), game.apply(backOnly, enter)];
        assert.deepEqual(b.events, a.events, `seed ${seed}：enter のイベントに2日目の天候`);
        assert.equal(outside(b.state), outside(a.state));
        seen.entry += 1;
      }
      if (state.phase === 'race') {
        const n = state.day.calls.length;
        const ran = new Set(state.day.lineup.slice(0, n));
        // from 番目（0から）より後の区間のライバルと、keep にいない部員の数を書き換える
        const tamper = (from, keep, back) => {
          const s = plain(state);
          for (const id of Object.keys(s.day.forms)) {
            if (keep.has(id)) continue;
            s.day.forms[id] = rnd();
            s.day.slips[id] = [rnd(), rnd()];
          }
          for (const r of s.day.rivals) {
            r.times = r.times.map((t, i) => (i < from ? t : t + rnd.int(900) - 300));
            r.accidents = r.accidents.filter((x) => x.section <= from);
            for (const no of [4, 5]) if (no > from && rnd() < 0.8) r.accidents.push({ section: no, sec: 150 + rnd.int(211) });
          }
          if (back) s.day.weather.back = other(s.day.weather.back);
          if (s.sky) s.sky.back.weather = back ? s.day.weather.back : s.sky.back.weather;
          s.seed += 12345;
          return s;
        };
        const changed = tamper(n, ran, n < 4);
        // ライバルの区間ごとの強さ（晴れの値）は、見せてよい値で、seed から決まる（T-641 の7、D-047）。
        // seed を替えても view が同じかは、強さだけを元の seed のものに固定して確かめる（強さ以外に、seed から引いて見せるものがないこと）
        const realFits = D.race.rivalFits;
        D.race.rivalFits = (_, year) => realFits(state.seed, year);
        try {
          assert.equal(outside(changed), outside(state), `seed ${seed}：${n}区のあと`);
        } finally {
          D.race.rivalFits = realFits;
        }
        seen.race += 1;
        // 次の区間を走ったときのイベントも、そのさらに先の値に左右されない
        const action = D.sim.choose(state, ai);
        if (action.type === 'run' && n < 8) {
          const keep = new Set(state.day.lineup.slice(0, n + 1));
          const later = tamper(n + 1, keep, n < 3);
          later.seed = state.seed;
          assert.deepEqual(game.apply(later, action).events, game.apply(state, action).events, `seed ${seed}：${n + 1}区のイベント`);
          seen.ran += 1;
          // 書き換えた値が、走ったあとの画面には出ること（書き換えが空振りでないこと）。seed は戻して比べる
          const tampered = tamper(n, ran, n < 4);
          tampered.seed = state.seed;
          if (outside(game.apply(tampered, action).state) !== outside(game.apply(state, action).state)) seen.effective += 1;
        }
      }
      state = game.apply(state, D.sim.choose(state, ai)).state;
    }
  }
  assert.ok(seen.entry > 100 && seen.race > 1000 && seen.ran > 900 && seen.effective > 700, JSON.stringify(seen));
});

// ---------------------------------------------------------------------------
// 朝の入れ替え
// ---------------------------------------------------------------------------
test('6節：朝の入れ替えは、1区の前と5区の前にその日の4区間の1人を補欠と。1日1回。断る7通りで state はそのまま。スピンに数えない', () => {
  const E = { D, game };
  const seen = { benchBack: 0, injured: 0, accepted: 0, rejected: 0 };
  for (let seed = 1; seed <= 200; seed += 1) {
    const entry = advance(E, seed, (s) => s.phase === 'entry' && (seed % 2 === 0 || s.members.some((m) => m.rest > 0)));
    if (!entry) continue;
    const able = entry.members.filter((m) => m.rest === 0).map((m) => m.id);
    const hurt = entry.members.find((m) => m.rest > 0);
    const lineup = random(seed).shuffle(able).slice(0, 8);
    let state = must(E, entry, { type: 'enter', lineup }).state;
    const reject = (s, action, label) => {
      const out = game.apply(s, action);
      assert.deepEqual([out.state === s, out.events.map((e) => e.type)], [true, ['rejected']], `seed ${seed} ${label}：${JSON.stringify(action)}`);
      seen.rejected += 1;
    };
    reject(entry, { type: 'swap', section: 1, memberId: able[0] }, '区間エントリーでは出せない');
    const bench = able.filter((id) => !lineup.includes(id));
    if (!bench.length) {
      assert.equal(game.view(state).race.swap, null, '補欠がいなければ出ない');
      assert.ok(!game.actions(state).some((a) => a.type === 'swap'));
      continue;
    }
    const check = (s, leg, nos) => {
      const v = game.view(s).race;
      const day = s.day.lineup;
      const want = able.filter((id) => !day.includes(id));
      assert.deepEqual([v.swap.leg, v.swap.sections, [...v.swap.bench].sort()], [leg, nos, [...want].sort()]);
      // 補欠の順は一覧の順
      assert.deepEqual(v.swap.bench, v.swap.bench.slice().sort((a, b) => s.members.findIndex((m) => m.id === a) - s.members.findIndex((m) => m.id === b)));
      assert.deepEqual(Object.keys(v.swap.fits).sort(), [...want, ...nos.map((no) => day[no - 1])].sort());
      for (const [id, rows] of Object.entries(v.swap.fits)) {
        const a = s.members.find((m) => m.id === id).abilities;
        const weather = s.day.weather[leg];
        assert.deepEqual(rows, nos.map((no) => {
          const fit = fitUnder(a, no - 1, weather);
          return {
            section: no,
            value: Math.floor(fit),
            rank: [['S', 80], ['A', 70], ['B', 60], ['C', 50], ['D', 40], ['E', 30], ['F', 20], ['G', 0]].find(([, min]) => Math.floor(fit) >= min)[0],
            // 得意な天候の日は、その秒も入る（api.md 11.5節「swap.fits[].sec にも入れる」）
            sec: Math.round(SECTIONS[no - 1][0] - SECTIONS[no - 1][1] * (fit - 50) - (s.day.likes[id] === weather ? LIKE_SEC : 0)) - SECTIONS[no - 1][0],
            slip: canSlip(weather, no - 1) ? Math.round(chanceOf(a.rough) * 100) : null,
          };
        }));
      }
      const actions = game.actions(s);
      assert.deepEqual(actions[0], { type: 'run', call: null }, '先頭は声なしの run');
      assert.deepEqual(actions.filter((a) => a.type === 'swap'), nos.flatMap((section) => v.swap.bench.map((memberId) => ({ type: 'swap', section, memberId }))));
      for (const a of actions) must(E, s, a);
      reject(s, { type: 'swap', section: leg === 'out' ? 5 : 1, memberId: want[0] }, 'ほかの日の区間');
      reject(s, { type: 'swap', section: nos[0], memberId: 'zzz' }, '知らない部員');
      reject(s, { type: 'swap', section: nos[0], memberId: day[7] }, '並びに入っている部員');
      reject(s, { type: 'swap', section: nos[0], memberId: day[nos[0] - 1] }, 'その区間の走者');
      if (hurt) {
        reject(s, { type: 'swap', section: nos[0], memberId: hurt.id }, '故障');
        seen.injured += 1;
      }
      for (const section of [String(nos[0]), undefined, null, nos[0] + 0.5, 0, 9]) reject(s, { type: 'swap', section, memberId: want[0] }, '番号でない区間');
    };
    // 1日目
    check(state, 'out', [1, 2, 3, 4]);
    const before = plain(state);
    const s1 = 1 + (seed % 4);
    const in1 = bench[seed % bench.length];
    const out1 = state.day.lineup[s1 - 1];
    const swapped = must(E, state, { type: 'swap', section: s1, memberId: in1 });
    state = swapped.state;
    seen.accepted += 1;
    const name = (id) => ({ id, name: before.members.find((m) => m.id === id).name });
    assert.deepEqual(swapped.events, [{ type: 'swapped', leg: 'out', section: s1, in: name(in1), out: name(out1) }]);
    assert.deepEqual(game.view(state).race.swaps, [{ leg: 'out', section: s1, in: name(in1), out: name(out1) }]);
    assert.deepEqual(state, { ...before, day: { ...before.day, lineup: before.day.lineup.map((id, i) => (i === s1 - 1 ? in1 : id)), swaps: state.day.swaps } }, '変わるのは並びと入れ替えの記録だけ');
    assert.equal(game.view(state).race.swap, null);
    reject(state, { type: 'swap', section: (s1 % 4) + 1, memberId: out1 }, '2回目');
    // 2・3・4区と、5区の前でない所
    for (let n = 1; n <= 4; n += 1) {
      state = must(E, state, { type: 'run', call: null }).state;
      if (n < 4) {
        assert.equal(game.view(state).race.swap, null);
        reject(state, { type: 'swap', section: n + 1, memberId: able.find((id) => !state.day.lineup.includes(id)) }, '時期が違う');
      }
    }
    // 2日目：1日目に外れた部員は、補欠に入る
    check(state, 'back', [5, 6, 7, 8]);
    assert.ok(game.view(state).race.swap.bench.includes(out1));
    reject(state, { type: 'swap', section: 5, memberId: in1 }, '1日目に走った部員');
    const s2 = 5 + (seed % 4);
    state = must(E, state, { type: 'swap', section: s2, memberId: out1 }).state;
    seen.benchBack += 1;
    reject(state, { type: 'swap', section: 5, memberId: able.find((id) => !state.day.lineup.includes(id)) }, '2回目（2日目）');
    for (let n = 5; n <= 8; n += 1) state = must(E, state, { type: 'run', call: null }).state;
    reject(state, { type: 'swap', section: 8, memberId: able.find((id) => !state.day.lineup.includes(id)) }, '走り終えたあと');
  }
  assert.ok(seen.benchBack > 100 && seen.injured > 50 && seen.accepted > 100, JSON.stringify(seen));
});

test('6節：朝に入れ替えた大会は、はじめからその並びで走った大会と、区間のタイム・順位・悔い・区間賞・残りの引き直し・配られる札が同じ（雪と、天候そのまま）', () => {
  let compared = 0;
  for (const E of [{ D, game }, forced('snow')]) {
    for (let seed = 1; seed <= 100; seed += 1) {
      const entry = advance(E, seed, (s) => s.phase === 'entry' && s.members.filter((m) => m.rest === 0).length > 8);
      if (!entry) continue;
      const rnd = random(seed + 5);
      // 区間ごとに「手の何枚目で走るか」（null は声なし）と、引き直す区間。札は並びによらないので、走り直しても同じになる
      const calls = Array.from({ length: 8 }, () => (rnd() < 0.3 ? null : rnd.int(3)));
      const redeal = new Set(rnd.shuffle([...Array(8).keys()]).slice(0, rnd.int(4)));
      const hands = [];
      const runNext = (from, n, seen) => {
        const dealt = redeal.has(n) ? must(E, from, { type: 'deal' }).state : from;
        seen.push(dealt.day.hand.join());
        return must(E, dealt, { type: 'run', call: calls[n] === null ? null : dealt.day.hand[calls[n]] }).state;
      };
      let state = must(E, entry, { type: 'enter', lineup: E.game.actions(entry)[0].lineup }).state;
      for (let n = 0; n < 8; n += 1) {
        if (n === 0 || n === 4) state = must(E, state, rnd.pick(E.game.actions(state).filter((a) => a.type === 'swap'))).state;
        state = runNext(state, n, hands);
      }
      let straight = must(E, entry, { type: 'enter', lineup: state.day.lineup }).state;
      const straightHands = [];
      for (let n = 0; n < 8; n += 1) straight = runNext(straight, n, straightHands);
      assert.deepEqual(straightHands, hands, `seed ${seed}：並びで札が変わった`);
      const [a, b] = [E.game.view(state), E.game.view(straight)];
      assert.deepEqual({ ...a.race, swaps: [] }, b.race, `seed ${seed}`);
      assert.deepEqual(a.members, b.members);
      const [ra, rb] = [E.game.apply(state, { type: 'next' }).state, E.game.apply(straight, { type: 'next' }).state];
      assert.deepEqual(E.game.view(ra).result, E.game.view(rb).result, `seed ${seed}：結果`);
      compared += 1;
    }
  }
  assert.ok(compared > 120, `${compared}`);
});

// ---------------------------------------------------------------------------
// 称号と本番力
// ---------------------------------------------------------------------------
const prize = (year, section, over = {}) => ({ year, section, time: 4000, isRecord: false, weather: 'sunny', ...over });
const keys = (prizes) => D.member.titles(prizes).map((t) => t.key);

test('7節：称号13通りの条件（付く例と付かない例）と、名前', () => {
  assert.deepEqual(D.member.titles([]), []);
  SECTION_TITLES.forEach((label, i) => {
    assert.deepEqual(D.member.titles([prize(2, i + 1)]), [{ key: `section${i + 1}`, label }]);
  });
  // ○区の顔：同じ区間を2年続けて
  for (let no = 1; no <= 8; no += 1) assert.deepEqual(D.member.titles([prize(1, no), prize(2, no)])[0], { key: `face${no}`, label: `${no}区の顔` });
  assert.ok(!keys([prize(1, 3), prize(3, 3)]).some((k) => k.startsWith('face')), '1年あいた2回は付かない');
  assert.ok(!keys([prize(1, 3), prize(2, 4)]).some((k) => k.startsWith('face')), '違う区間は付かない');
  assert.ok(!keys([prize(2, 3)]).some((k) => k.startsWith('face')));
  assert.ok(keys([prize(3, 3), prize(4, 3)]).includes('face3'), '4年目に続けて取った');
  // 雪将軍・雨将軍：その天候の日の区間賞。weather のない区間賞（段1の保存）には付かない
  for (const [weather, key, label] of [['snow', 'snow', '雪将軍'], ['rain', 'rain', '雨将軍']]) {
    assert.deepEqual(D.member.titles([prize(1, 2, { weather })])[0], { key, label });
  }
  for (const weather of ['sunny', 'cold', 'hot', undefined]) assert.deepEqual(keys([prize(1, 2, { weather })]), ['section2'], String(weather));
  const old = prize(1, 2);
  delete old.weather;
  assert.deepEqual(keys([old]), ['section2']);
  assert.deepEqual(D.member.titles([prize(1, 2, { isRecord: true })])[0], { key: 'record', label: '記録破り' });
  assert.ok(!keys([prize(1, 2)]).includes('record'));
  assert.deepEqual(D.member.titles([prize(1, 2), prize(3, 5)])[0], { key: 'all', label: '万能' });
  assert.ok(!keys([prize(1, 2), prize(2, 2)]).includes('all'), '同じ区間だけでは万能でない');
});

test('7節：称号の順は ○区の顔 → 雪将軍 → 雨将軍 → 記録破り → 万能 → 区間の称号（新しいもの）。顔が2つなら新しく取った区間が先', () => {
  assert.deepEqual(
    keys([prize(1, 6, { weather: 'rain' }), prize(2, 6, { isRecord: true }), prize(3, 2, { weather: 'snow' }), prize(4, 2)]),
    ['face2', 'face6', 'snow', 'rain', 'record', 'all', 'section2', 'section6'],
  );
  // 渡す順が違っても同じ
  const list = [prize(1, 1), prize(2, 1), prize(3, 7), prize(4, 7)];
  for (const p of [list, list.slice().reverse()]) assert.deepEqual(keys(p), ['face7', 'face1', 'all', 'section7', 'section1']);
  assert.deepEqual(keys([prize(4, 3), prize(1, 8)]), ['all', 'section3', 'section8']);
  // ランダムな区間賞の並びで、企画書の表から組み立てた答えと合う
  const rnd = random(9);
  let faces = 0;
  for (let k = 0; k < 20000; k += 1) {
    const years = rnd.shuffle([1, 2, 3, 4]).slice(0, rnd.int(5));
    const prizes = years.map((year) => prize(year, 1 + rnd.int(3), { isRecord: rnd() < 0.2, weather: rnd.pick(WEATHERS) }));
    assert.deepEqual(D.member.titles(prizes), titlesOf(prizes), JSON.stringify(prizes));
    faces += titlesOf(prizes).filter((t) => t.key.startsWith('face')).length;
  }
  assert.ok(faces > 2000);
});

test('7節：本番力 +3 は、初めて区間賞を取った、来年も残る部員に、年の終わりに1回だけ。大会の途中と結果では増えず、4年生と最後の年は増えず、100で止まる', () => {
  // 必ず区間賞が出るように、ライバルを弱くする
  const E = load();
  E.D.config.race.rivals.weakest = -1000;
  E.D.config.qualifier.line = -1000;
  const seen = { gain: 0, again: 0, senior: 0, last: 0, cap: 0 };
  const nerveOf = (s, id) => s.members.find((m) => m.id === id).abilities.nerve;
  for (let seed = 1; seed <= 60; seed += 1) {
    let state = E.game.create({ seed });
    if (seed % 3 === 0) state = { ...state, members: state.members.map((m) => ({ ...m, abilities: { ...m.abilities, nerve: 98.5 } })) };
    const gained = new Set();
    while (state.phase !== 'contract') {
      const before = state;
      const action = E.D.sim.choose(state, AI);
      const out = E.game.apply(state, action);
      state = out.state;
      if (action.type === 'run' || (action.type === 'next' && before.phase === 'race')) {
        for (const m of before.members) assert.equal(nerveOf(state, m.id), m.abilities.nerve, '大会の途中と結果で増えた');
      }
      if (before.phase === 'result') {
        const view = E.game.view(before);
        for (const h of view.result.honors) {
          const m = before.members.find((x) => x.id === h.memberId);
          const first = m.prizes.every((p) => p.year === before.year);
          const want = first && m.grade < 4 && before.year < 10 ? 3 : 0; // 10年目は、だれも増えない
          assert.equal(h.nerveGain, want, `seed ${seed} ${before.year}年目 ${m.id}`);
          if (!first) seen.again += 1;
          if (first && m.grade === 4) seen.senior += 1;
          if (first && before.year === 10 && m.grade < 4) seen.last += 1;
        }
        for (const m of before.members) {
          if (m.grade === 4) continue;
          const h = view.result.honors.find((x) => x.memberId === m.id);
          const want = h && h.nerveGain ? Math.min(100, m.abilities.nerve + 3) : m.abilities.nerve;
          // 年の終わりは、契約更新の画面の「次へ」で締まる（更新の画面のあいだは、まだ動かない）
          if (state.phase === 'review') assert.equal(nerveOf(state, m.id), m.abilities.nerve, '契約更新の画面で先に増えた');
          const closed = state.phase === 'review' ? E.game.apply(state, { type: 'next' }).state : state;
          if (closed.phase !== 'contract') assert.equal(nerveOf(closed, m.id), want, `seed ${seed} ${before.year}年目 ${m.id}`);
          else assert.equal(nerveOf(closed, m.id), before.year === 10 ? m.abilities.nerve : want, '10年目は増えない');
          if (h && h.nerveGain) {
            assert.ok(!gained.has(m.id), '1人1回');
            gained.add(m.id);
            seen.gain += 1;
            if (m.abilities.nerve + 3 > 100) seen.cap += 1;
          }
        }
      }
    }
  }
  for (const [k, v] of Object.entries(seen)) assert.ok(v > 0, `${k} の場面がない ${JSON.stringify(seen)}`);
});

// ---------------------------------------------------------------------------
// 保存（7節「称号」「保存」、api.md 11.2節）
// ---------------------------------------------------------------------------
test('7節・11.2節：weather のない区間賞の保存（段1の形）は、broken にならずに読める。知らない天候の key の1件は捨てる。称号は保存しない', () => {
  let profile = D.save.emptyProfile();
  for (let seed = 1; profile.alumni.length < 8; seed += 1) {
    let state = game.create({ seed, mode: 'easy', carry: D.save.carry(profile) });
    while (state.phase !== 'contract') state = game.apply(state, D.sim.choose(state, AI)).state;
    profile = D.save.settle(profile, state);
  }
  const run = game.create({ seed: 4000, mode: 'normal', carry: D.save.carry(profile) });
  const text = D.save.pack({ profile, run });
  assert.ok(!text.includes('"titles"') && text.includes('"weather"'));
  assert.deepEqual([JSON.parse(text).format, JSON.parse(text).run.v], [2, 5]);
  assert.deepStrictEqual(D.save.unpack(text), { profile, run, broken: false });
  const old = JSON.parse(text);
  const strip = (list) => list.forEach((m) => m.prizes.forEach((p) => delete p.weather));
  strip(old.profile.alumni);
  strip(old.run.members);
  const read = D.save.unpack(JSON.stringify(old));
  assert.equal(read.broken, false);
  assert.deepEqual(read.profile.alumni.length, profile.alumni.length);
  assert.ok(D.save.profileView(read.profile).alumni.every((a) => a.titles.every((t) => t.key !== 'snow' && t.key !== 'rain')));
  const bad = JSON.parse(text);
  bad.profile.alumni[2].prizes[0].weather = 'fog';
  const got = D.save.unpack(JSON.stringify(bad));
  assert.deepEqual([got.broken, got.profile.alumni.length, got.run !== null], [true, profile.alumni.length - 1, true]);
});
