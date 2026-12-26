'use strict';
// いちばん速い並びと、朝の入れ替えのすすめ（企画書6節「朝の入れ替え」「いちばん速い並び」、docs/api.md 11.5節、D-049・D-050）：
// view.entry.best、view.race.advice、Run.swapSec。
// 項目の形は season-view.test.js、入れ替えそのものは race-swap.test.js、自動プレイの advised は advice.test.js。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');
const { step, randomChooser, play, at, knownIds, force } = require('../helpers/season.js');
const { PER_POINT, FIT, mixOf, weightsOf, runIn } = require('../helpers/naive-race.js');

const Dopa = loadEngineFast();
const SKIES = ['sunny', 'cold', 'hot', 'rain', 'snow'];
const TIER_SEC = [90, 20, 0, -30, -60];
const MEAN_SLIP = (150 + 360) / 2;
const sum = (list) => list.reduce((a, b) => a + b, 0);
const copy = (v) => JSON.parse(JSON.stringify(v));

// 天候が決まっているエンジン
const engines = Object.fromEntries(SKIES.map((key) => {
  const D = loadEngineFast();
  force.weather(D, key);
  return [key, D];
}));

// 契約 seed をでたらめに遊び（並べ方もでたらめ）、本番の局面を全部見る。lineup を渡したら、その並びで走る
function walkRaces(D, seeds, visit, lineup) {
  for (let seed = 0; seed < seeds; seed += 1) {
    const random = randomChooser(D, seed);
    const choose = (actions, s) => (s.phase === 'entry' && lineup ? { type: 'enter', lineup: lineup(D, s) } : random(actions, s));
    play(D, D.season.create({ seed }), { choose, visit: (_, action, { state }) => state.phase === 'race' && visit(state, D.season.view(state).race) });
  }
}
const fastest = (D, s) => D.season.view(s).entry.best;

// ---------------------------------------------------------------------------
// いちばん速い並び
// ---------------------------------------------------------------------------

// 答え合わせ：8区から前へ、残っている部員の組ごとに、いちばん小さい秒の合計を覚えながら全部の並べ方を試す
function leastSec(members) {
  const known = new Map();
  const least = (i, left) => {
    if (i === FIT.length) return 0;
    const key = `${i} ${left.map((m) => m.id)}`;
    if (!known.has(key)) known.set(key, Math.min(...left.map((m) => -PER_POINT[i] * FIT[i](m.abilities) + least(i + 1, left.filter((x) => x !== m)))));
    return known.get(key);
  };
  return least(0, members);
}

test('いちばん速い並び：走れる部員の全部の並べ方の中で、秒の合計がいちばん小さい。故障の部員は入らない。そのままエントリーできる。おまかせより遅くない', () => {
  const seen = { entries: 0, hurt: 0, faster: 0 };
  for (let seed = 0; seed < 40; seed += 1) {
    play(Dopa, Dopa.season.create({ seed }), {
      choose: randomChooser(Dopa, seed),
      visit: (_, action, { state: s }) => {
        if (s.phase !== 'entry') return;
        const { best, auto, unavailable } = Dopa.season.view(s).entry;
        const runners = s.members.filter((m) => m.rest === 0);
        const secOf = (lineup) => sum(lineup.map((id, i) => -PER_POINT[i] * FIT[i](runners.find((m) => m.id === id).abilities)));
        assert.equal(new Set(best).size, 8);
        assert.ok(best.every((id) => !unavailable.includes(id)));
        assert.ok(Math.abs(secOf(best) - leastSec(runners)) < 1e-6);
        assert.deepEqual(step(Dopa, s, { type: 'enter', lineup: best }).state.day.lineup, best);
        if (secOf(best) < secOf(auto) - 1e-6) seen.faster += 1;
        seen.entries += 1;
        // 天候を見ない：並びに入った部員を1人故障させても、残りの部員のいちばん速い並びになる
        const hurt = { ...s, members: s.members.map((m) => (m.id === best[3] ? { ...m, rest: 1 } : m)) };
        if (runners.length > 8) {
          const again = Dopa.season.view(hurt).entry.best;
          assert.ok(!again.includes(best[3]));
          assert.ok(Math.abs(secOf(again) - leastSec(runners.filter((m) => m.id !== best[3]))) < 1e-6);
          seen.hurt += 1;
        }
        if (unavailable.length) seen.hurt += 1;
      },
    });
  }
  assert.ok(seen.entries > 80 && seen.hurt > 80 && seen.faster > 40, JSON.stringify(seen));
});

// ---------------------------------------------------------------------------
// 朝のすすめ
// ---------------------------------------------------------------------------

// 答え合わせ：声なしの秒の期待値。わけごと（企画書の表の書き写しから）
function expected(i, { abilities }, weather) {
  const weights = weightsOf(i, abilities.nerve, null, weather);
  const [ability, share] = mixOf(i, weather);
  const chance = weather === 'snow' && (i === 3 || i === 4) ? Math.min(0.6, Math.max(0.02, 0.3 - (abilities.rough - 50) * 0.01)) : 0;
  return {
    fit: -PER_POINT[i] * FIT[i](abilities) * (1 - share),
    weather: ability ? -PER_POINT[i] * abilities[ability] * share : 0,
    tier: sum(weights.map((w, k) => w * TIER_SEC[k])) / sum(weights),
    slip: chance * MEAN_SLIP,
    chance,
  };
}
const total = ({ fit, weather, tier, slip }) => fit + weather + tier + slip;

test('すすめ：その日の4区間と補欠の全部の組から、秒の期待値がいちばんよくなる1つ。15秒より小さければ null。1区と5区の前の、入れ替える前だけ', () => {
  const reasons = {};
  const seen = { none: 0, given: 0, closed: 0 };
  for (const weather of SKIES) {
    const D = engines[weather];
    const check = (s, race) => {
      if (!race.swap) {
        seen.closed += 1;
        return assert.equal(race.advice, null);
      }
      const person = (id) => s.members.find((m) => m.id === id);
      const pairs = race.swap.sections.flatMap((no) => race.swap.bench.map((id) => {
        const [now, next] = [s.day.lineup[no - 1], id].map((x) => expected(no - 1, person(x), weather));
        return { section: no, out: s.day.lineup[no - 1], in: id, now, next, gain: total(now) - total(next) };
      }));
      const best = pairs.reduce((a, b) => (b.gain > a.gain ? b : a));
      if (best.gain < 15) {
        seen.none += 1;
        return assert.equal(race.advice, null);
      }
      seen.given += 1;
      const { advice } = race;
      assert.deepEqual([advice.section, advice.out, advice.in], [best.section, ...[best.out, best.in].map((id) => ({ id, name: person(id).name }))]);
      assert.equal(advice.sec, Math.round(best.gain));
      const slippery = weather === 'snow' && [4, 5].includes(best.section);
      const fitsOf = (id) => race.swap.fits[id].find((f) => f.section === best.section);
      assert.deepEqual(advice.slip, slippery ? { out: Math.round(best.now.chance * 100), in: Math.round(best.next.chance * 100) } : null);
      if (slippery) assert.deepEqual(advice.slip, { out: fitsOf(best.out).slip, in: fitsOf(best.in).slip }, '一覧（swap.fits）と同じ数');

      // 理由：いちばん大きいわけ。言うことは、かならず本当
      const { key, section } = advice.reason;
      const part = (name) => best.now[name] - best.next[name];
      const top = ['fit', 'weather', 'tier', 'slip'].reduce((a, b) => (part(b) > part(a) ? b : a));
      assert.equal(key, { fit: 'fast', tier: 'fast' }[top] || top);
      assert.deepEqual([section.no, section.name], [best.section, `${best.section}区`]);
      if (key === 'slip') assert.ok(advice.slip.out > advice.slip.in);
      if (key === 'weather') {
        const [ability] = mixOf(best.section - 1, weather);
        assert.ok(person(best.in).abilities[ability] > person(best.out).abilities[ability]);
      }
      reasons[key] = (reasons[key] || 0) + 1;

      // そのまま押せる。入れ替えたあとは、もうすすめない
      const after = step(D, s, { type: 'swap', section: advice.section, memberId: advice.in.id }).state;
      assert.equal(D.season.view(after).race.advice, null);
    };
    walkRaces(D, 15, check);
    walkRaces(D, 60, check, fastest);
  }
  assert.ok(reasons.slip > 20 && reasons.weather > 0 && reasons.fast > 100, JSON.stringify(reasons));
  assert.ok(seen.none > 500 && seen.given > 200 && seen.closed > 1000, JSON.stringify(seen));
});

// 朝の state を、雪・雨で、すすめがあるものだけ集める。lineup は、いちばん速い並びか、でたらめ
function advisedMornings(weather, seeds, lineup) {
  const list = [];
  walkRaces(engines[weather], seeds, (s, race) => race.advice && list.push([s, race.advice]), lineup);
  return list;
}

test('すすめの秒が当たる：同じ朝から、当日の出来とアクシデントの数を5千回引き直した平均と、±10% か ±3秒', () => {
  const scenes = [...advisedMornings('snow', 200, fastest).slice(0, 8), ...advisedMornings('rain', 6).slice(0, 3), ...advisedMornings('cold', 6).slice(0, 2)];
  assert.equal(scenes.length, 13);
  for (const [s, { section, out, in: sub, sec }] of scenes) {
    const D = engines[s.day.weather.out];
    const pair = [out, sub].map(({ id }) => s.members.find((m) => m.id === id));
    let gain = 0;
    const times = 5000;
    for (let n = 0; n < times; n += 1) {
      const day = { ...s.day, calls: Array(8).fill(null), forms: D.race.drawForms(500000 + n, s.year, pair), slips: D.race.drawSlips(500000 + n, s.year, pair) };
      const [now, next] = pair.map((m) => D.race.perform(D.config.race.sections[section - 1], m, day.forms[m.id], null, s.day.weather.out, day.slips[m.id]).time);
      gain += (now - next) / times;
    }
    assert.ok(Math.abs(gain - sec) <= Math.max(3, Math.abs(gain) * 0.1), `シード${s.seed} ${s.year}年目 ${section}区：見込み ${sec} 実際 ${gain}`);
  }
});

test('見せてはいけない値：当日の出来・アクシデントの数・ライバルの隠れた値・発表前の天候だけを替えても、best も advice も view も1文字も変わらない', () => {
  // ライバルの隠れた値（悪路・スタミナ・本番力）の大きさを替えたエンジン
  const odd = loadEngineFast();
  force.weather(odd, 'snow');
  odd.config.race.rivals.rough.spread = 60;
  odd.config.race.rivals.staminaSpread = 60;
  const D = engines.snow;
  const text = (E, s) => JSON.stringify([E.season.view(s), E.season.actions(s)]);
  let mornings = 0;
  for (const lineup of [undefined, fastest]) {
    walkRaces(D, 25, (s, race) => {
      const n = s.day.calls.length;
      if (!race.advice) return;
      mornings += 1;
      const known = knownIds(D, s);
      for (const luck of [0, 0.5, 0.9999]) {
        const other = copy(s);
        for (const id of Object.keys(other.day.forms).filter((x) => !known.includes(x))) {
          other.day.forms[id] = luck;
          other.day.slips[id] = [luck, 1 - luck];
        }
        for (const r of other.day.rivals) {
          r.times = r.times.map((t, i) => (i < n ? t : t - 500));
          r.accidents = r.accidents.filter((a) => a.section <= n);
        }
        if (n === 0) {
          other.day.weather.back = 'hot';
          other.sky.back.weather = 'hot';
        }
        assert.equal(text(D, other), text(D, s));
        assert.equal(text(odd, other), text(D, s));
      }
    }, lineup);
  }
  assert.ok(mornings > 60, `${mornings}`);

  const entry = play(Dopa, Dopa.season.create({ seed: 3 }), { until: at('entry') });
  for (const key of SKIES) {
    const sky = { out: { ...entry.sky.out, weather: key }, back: { ...entry.sky.back, weather: key } };
    assert.equal(text(Dopa, { ...entry, sky }), text(Dopa, entry));
  }
});

// ---------------------------------------------------------------------------
// もう1人だったら、との差
// ---------------------------------------------------------------------------

test('swapSec：入れ替えた区間と、すすめを断った区間だけ。もう1人が、同じ声・その人の出来とアクシデントの数で走ったら、との差。走るまで、どこにも出ない', () => {
  const seen = { swapped: 0, declined: 0, none: 0, called: 0, slip: 0, saved: 0, faster: 0, slower: 0, both: 0 };
  // way：朝ごとに、すすめのとおり（0）・断る（1）・すすめと違う入れ替え（2）
  const race = (D, s0, way) => {
    let s = s0;
    const others = {}; // 区間 → もう1人
    for (let n = 0; n < 8; n += 1) {
      const { swap, advice, runs } = D.season.view(s).race;
      if (n === 0 || n === 4) {
        const kind = (way + n / 4) % 3;
        if (kind === 1 && advice) others[advice.section] = [advice.in.id, 'declined'];
        else if (kind !== 1 && (advice || kind === 2) && swap) {
          const section = kind === 0 ? advice.section : swap.sections[(way + s.seed) % 4];
          const memberId = kind === 0 ? advice.in.id : swap.bench[s.seed % swap.bench.length];
          others[section] = [s.day.lineup[section - 1], 'swapped'];
          s = step(D, s, { type: 'swap', section, memberId }).state;
        }
      }
      // まだ走っていない区間のぶんは、項目の数にも出ない
      assert.equal((JSON.stringify(D.season.view(s)).match(/swapSec/g) || []).length, runs.length);
      const left = D.season.view(s).race.callsLeft;
      const out = step(D, s, { type: 'run', call: left && (n + s.seed) % 2 ? ['push', 'calm'][(n >> 1) % 2] : null });
      s = out.state;
      assert.deepEqual(D.season.view(s).race.runs.at(-1), out.events[0].run);
    }
    if (Object.keys(others).length === 2) seen.both += 1;
    const check = (state) => D.season.view(state).race.runs.forEach((run, i) => {
      const [id, how] = others[i + 1] || [null, 'none'];
      if (state === s) seen[how] += 1;
      if (!id) return assert.equal(run.swapSec, null, `${i + 1}区`);
      const [me, other] = [run.memberId, id].map((x) => runIn(s.day, s.members.find((m) => m.id === x), i));
      assert.notEqual(run.memberId, id);
      assert.equal(run.swapSec, me.time - other.time);
      if (run.call) seen.called += 1;
      if (me.slipSec) seen.slip += 1;
      if (other.slipSec && !me.slipSec) seen.saved += 1;
      seen[run.swapSec < 0 ? 'faster' : 'slower'] += 1;
    });
    check(s);
    check(step(D, s, { type: 'next' }).state); // 結果に着いても同じ
  };
  for (const weather of ['snow', 'rain', 'sunny']) {
    const D = engines[weather];
    for (let seed = 0; seed < 40; seed += 1) {
      const entry = play(D, D.season.create({ seed }), { until: (s) => s.phase === 'entry' || s.phase === 'contract' });
      if (entry.phase !== 'entry') continue;
      const random = randomChooser(D, seed)([{ type: 'enter' }], entry);
      for (const lineup of [random.lineup, fastest(D, entry)]) {
        for (const way of [0, 1, 2]) race(D, step(D, entry, { type: 'enter', lineup }).state, way);
      }
    }
  }
  assert.ok(Object.values(seen).every((n) => n > 20), JSON.stringify(seen));
});
