'use strict';
// 見せてはいけない値（docs/api.md 7節の表の1行ごと）。
// その値だけを変えた state から、同じ view と同じイベントが出ることを見る。
// 変えたことに意味があるのを確かめるため、見せてよくなったところで違いが出ることも見る。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');
const { step, randomChooser, play, at, force } = require('../helpers/season.js');

const Dopa = loadEngineFast();
const { season } = Dopa;
const newGame = (seed, over = {}) => season.create({ seed, mode: 'normal', school: { name: '青空大学', color: 'gold' }, ...over });
const RECRUITERS = ['total', 'pace', 'type', 'mark', 'gamble', 'safe', 'random'];
const copy = (v) => JSON.parse(JSON.stringify(v));
const sameView = (a, b, label) => assert.deepEqual(season.view(b), season.view(a), label);

// 途中の state をすべて集める（seed ごとに、でたらめに遊ぶ）
function walk(seeds, visit) {
  for (let seed = 0; seed < seeds; seed += 1) {
    const start = newGame(seed);
    visit(start, null, seed);
    play(Dopa, start, { choose: randomChooser(Dopa, seed), visit: (s, a, { state }) => visit(state, a, seed) });
  }
}

test('候補の5つの能力：入部するまで出ない（総合が同じなら view は同じ）。入らなかった候補は、ずっと出ない', () => {
  walk(8, (s) => {
    if (s.phase !== 'recruit') return;
    const other = copy(s);
    // 総合を変えずに、5つの能力だけを変える
    other.candidates.forEach((c, i) => {
      const total = Dopa.member.total(s.candidates[i]);
      const top = i + 1; // 能力の差のつき方も、候補ごとに変える
      const values = [top, -top, 0, 1 / 4, -1 / 4];
      Object.keys(c.abilities).forEach((key, k) => (c.abilities[key] = total + 1e-9 + values[k]));
      const shownAs = (m) => season.view({ ...s, members: [m, ...s.members.slice(1)] }).members[0].abilities; // 部員になれば見える
      assert.notDeepEqual(shownAs(c), shownAs(s.candidates[i]));
    });
    sameView(s, other, '勧誘');
    // 入った3人の能力だけが、入部すると分かる（joined には総合まで）。入らなかった3人の違いは、このあとも出ない
    const picks = [0, 2, 4];
    const mixed = copy(s);
    for (const i of [1, 3, 5]) mixed.candidates[i] = other.candidates[i];
    assert.deepEqual(season.apply(mixed, { type: 'recruit', picks }), season.apply(s, { type: 'recruit', picks }));
    const [a, b] = [s, other].map((x) => season.apply(x, { type: 'recruit', picks }));
    assert.deepEqual(b.events, a.events);
    assert.notDeepEqual(season.view(b.state).members, season.view(a.state).members);
  });
});

// 候補（index のもの。省いたら全員）の素質だけを替えた state。見立ての確率にない素質も入れる
const PACE_KEYS = ['genius', 'early', 'normal', 'late', 'lazy'];
const otherPaces = (s, shift, only = () => true) => {
  const other = copy(s);
  for (const c of other.candidates) if (only(c.index)) c.pace = PACE_KEYS[(PACE_KEYS.indexOf(c.pace) + shift) % 5];
  return other;
};

test('素質：候補のあいだも、入部してから最初の練習まで、view・actions・イベントに1文字も出ない。最初の練習で開く', () => {
  const picksOf = [[0, 1, 2], [3, 4, 5], [0, 2, 4], [1, 3, 5]];
  let springs = 0;
  walk(6, (s) => {
    if (s.phase !== 'recruit') return;
    springs += 1;
    const all = (x) => JSON.stringify([season.view(x), season.actions(x), Dopa.save.runView(x)]);
    const refused = [{ type: 'next' }, { type: 'train', place: 'home' }, { type: 'recruit', picks: [0, 0, 1] }, { type: 'recruit', picks: [9, 1, 2] }, null];
    for (const shift of [1, 2, 3, 4]) {
      const other = otherPaces(s, shift);
      assert.ok(other.candidates.every((c, i) => c.pace !== s.candidates[i].pace));
      assert.equal(all(other), all(s), '勧誘');
      for (const a of refused) assert.equal(JSON.stringify(season.apply(other, a).events), JSON.stringify(season.apply(s, a).events));
      for (const picks of picksOf) {
        const [a, b] = [s, other].map((x) => step(Dopa, x, { type: 'recruit', picks }));
        assert.equal(JSON.stringify(b.events), JSON.stringify(a.events), 'joined');
        assert.equal(all(b.state), all(a.state), '入部したあと');
        for (const x of refused) assert.equal(JSON.stringify(season.apply(b.state, x && x.type === 'train' ? { type: 'train', place: 'x' } : x).events), JSON.stringify(season.apply(a.state, x && x.type === 'train' ? { type: 'train', place: 'x' } : x).events));
        // 1回練習すると開く
        const [c, d] = [a, b].map((x) => step(Dopa, x.state, { type: 'train', place: 'home' }));
        const opened = (out) => out.events.filter((e) => e.type === 'opened').map((e) => e.pace.key);
        assert.deepEqual(opened(c), picks.map((i) => s.candidates[i].pace));
        assert.deepEqual(opened(d), picks.map((i) => other.candidates[i].pace));
        const rookies = season.view(d.state).members.filter((m) => m.isNew);
        assert.deepEqual(rookies.map((m) => [m.pace.key, m.read]), picks.map((i) => [other.candidates[i].pace, null]));
      }
    }
  });
  assert.ok(springs >= 12);
});

test('素質：入らなかった候補のものは、契約の終わりまで出ない', () => {
  for (let seed = 0; seed < 12; seed += 1) {
    // どの春も [1, 3, 4] を選び、ほかの3人の素質を替えて続ける。ほかは、でたらめに選ぶ
    const record = (shift) => {
      const log = [];
      const choose = randomChooser(Dopa, seed);
      let s = newGame(seed);
      while (s.phase !== 'contract') {
        if (s.phase === 'recruit' && shift) s = otherPaces(s, shift, (i) => ![1, 3, 4].includes(i));
        log.push(JSON.stringify(season.view(s)));
        const picked = choose(season.actions(s), s);
        const out = step(Dopa, s, picked.type === 'recruit' ? { type: 'recruit', picks: [1, 3, 4] } : picked);
        log.push(JSON.stringify(out.events));
        s = out.state;
      }
      return [...log, JSON.stringify(season.view(s))];
    };
    const base = record(0);
    for (const shift of [1, 2, 3, 4]) assert.deepEqual(record(shift), base, `シード${seed}`);
  }
});

test('素質：自動プレイ（choose）は、候補の素質を替えても、どの決め方でも同じ操作を返す', () => {
  let springs = 0;
  walk(8, (s) => {
    if (s.phase !== 'recruit') return;
    springs += 1;
    for (const recruit of RECRUITERS) {
      const choose = (x) => Dopa.sim.choose(x, { recruit, place: 'random', menu: 'advised', lineup: 'fit', call: 'none' });
      const want = choose(s);
      for (const shift of [1, 2, 3, 4]) {
        const other = otherPaces(s, shift);
        assert.deepEqual(choose(other), want, recruit);
        // 入部したあとの、最初の練習の選び方も同じ
        assert.deepEqual(choose(step(Dopa, other, want).state), choose(step(Dopa, s, want).state));
      }
    }
  });
  assert.ok(springs > 15);
});

test('素質：保存データには入っている（続きからでも、同じ素質が開く。D-036 (8)）', () => {
  const s = newGame(4);
  const { run } = Dopa.save.unpack(Dopa.save.pack({ profile: Dopa.save.emptyProfile(), run: s }));
  assert.deepEqual(run.candidates.map((c) => c.pace), s.candidates.map((c) => c.pace));
  assert.ok(run.candidates.every((c) => PACE_KEYS.includes(c.pace)));
});

test('当日の出来と役：その区間を走るまで出ない。補欠の出来は結果でも、悔いのほかには出ない', () => {
  let regretMoved = 0;
  walk(6, (s) => {
    if (s.phase !== 'race' && s.phase !== 'result') return;
    const ran = s.day.lineup.slice(0, s.day.calls.length);
    for (const form of [0, 0.9999]) {
      const other = copy(s);
      for (const id of Object.keys(other.day.forms)) if (!ran.includes(id)) other.day.forms[id] = form;
      if (s.phase === 'race') sameView(s, other, `${ran.length}区まで走った`);
      else {
        const [a, b] = [season.view(s), season.view(other)];
        if (JSON.stringify(a.result.regret) !== JSON.stringify(b.result.regret)) regretMoved += 1;
        assert.deepEqual({ ...b, result: { ...b.result, regret: null } }, { ...a, result: { ...a.result, regret: null } });
      }
      // 次の区間のイベントに、そのあとの区間と補欠の出来は出ない
      if (ran.length < 8) {
        const next = s.day.lineup[ran.length];
        other.day.forms[next] = s.day.forms[next];
        const [a, b] = [s, other].map((x) => step(Dopa, x, { type: 'run', call: null }));
        assert.deepEqual(b.events, a.events);
        sameView(a.state, b.state, `${ran.length + 1}区を走ったあと`);
      }
    }
  });
  assert.ok(regretMoved > 0, '補欠の出来は、悔いを変えることがある');
});

test('ライバルの力・適性・役・悪路・スタミナ・見込み：state にも、タイムと起きたアクシデントしか持たない', () => {
  let races = 0;
  walk(6, (s) => {
    if (!s.day) return;
    races += 1;
    assert.equal(s.day.rivals.length, 15);
    for (const r of s.day.rivals) {
      assert.deepEqual(Object.keys(r), ['name', 'times', 'accidents']);
      for (const a of r.accidents) assert.deepEqual(Object.keys(a), ['section', 'sec']);
    }
  });
  assert.ok(races > 0);
});

test('ライバルの悪路・スタミナ・転倒：ぶれの大きさを変えたエンジンで同じ state を見ても、強さ・見込み・おすすめが1文字も変わらない', () => {
  const D = loadEngineFast();
  D.config.race.rivals.rough.spread = 60;
  D.config.race.rivals.staminaSpread = 60;
  let asked = 0;
  walk(6, (s) => {
    if (!s.day) return;
    assert.equal(JSON.stringify(D.season.view(s)), JSON.stringify(season.view(s)));
    const roughs = (E) => E.race.drawRivals(s.seed, s.year, s.day.weather).map((r) => [r.rough, r.stamina]);
    assert.notDeepEqual(roughs(D), roughs(Dopa));
    if (s.phase === 'race' && season.view(s).race.choices.length) asked += 1;
  });
  assert.ok(asked > 10);
});

test('まだ走っていない区間のライバルのタイム：走るまで出ない（これからの順位・区間賞・区間新も）', () => {
  walk(6, (s) => {
    if (s.phase !== 'race') return;
    const n = s.day.calls.length;
    const eventsOf = (state) => step(Dopa, state, { type: 'run', call: null }).events;
    let moved = 0; // その区間のタイムが違えば、走ったときのイベントが変わる（もとから区間1位なら、おそくしても同じ）
    for (const time of [1, 99999]) {
      const change = (from) => {
        const other = copy(s);
        for (const r of other.day.rivals) for (let i = from; i < 8; i += 1) r.times[i] = time;
        return other;
      };
      sameView(s, change(n), `${n}区まで走った`);
      if (n === 8) return;
      assert.deepEqual(eventsOf(change(n + 1)), eventsOf(s), `${n + 1}区のイベント`);
      moved += JSON.stringify(eventsOf(change(n))) !== JSON.stringify(eventsOf(s));
    }
    assert.ok(moved > 0);
  });
});

test('決まった天候：1日目は enter まで、2日目は4区を走り終えるまで、view・actions・イベントに出ない', () => {
  const seen = { entry: 0, before: 0, after: 0 };
  walk(12, (s) => {
    if (s.phase === 'entry') {
      for (const weather of ['sunny', 'snow']) {
        const other = copy(s);
        other.sky.out.weather = weather;
        other.sky.back.weather = weather;
        sameView(s, other, '区間エントリー');
        assert.deepEqual(season.actions(other), season.actions(s));
        assert.deepEqual(season.apply(other, { type: 'enter', lineup: [] }).events, season.apply(s, { type: 'enter', lineup: [] }).events);
        // enter で出るのは、1日目の天候だけ
        other.sky.out.weather = s.sky.out.weather;
        const [a, b] = [s, other].map((x) => step(Dopa, x, season.actions(x)[0]));
        assert.deepEqual(b.events, a.events);
        sameView(a.state, b.state, '1区の前');
      }
      seen.entry += 1;
    }
    if (s.phase !== 'race') return;
    const n = s.day.calls.length;
    for (const weather of ['sunny', 'cold', 'hot', 'rain', 'snow']) {
      if (weather === s.day.weather.back) continue;
      const other = copy(s);
      other.day.weather.back = weather;
      other.sky.back.weather = weather;
      if (n < 4) {
        seen.before += 1;
        sameView(s, other, `${n}区まで走った`);
        assert.deepEqual(season.actions(other), season.actions(s));
        const [a, b] = [s, other].map((x) => step(Dopa, x, { type: 'run', call: null }).events);
        if (n < 3) assert.deepEqual(b, a);
        else {
          const [x, y] = [a, b].map((list) => list.filter((e) => e.type !== 'weatherSet'));
          assert.deepEqual([y, a.length - x.length], [x, 1], '4区のイベントで変わるのは、天候の発表だけ');
          assert.notDeepEqual(b, a);
        }
      } else {
        seen.after += 1;
        assert.notDeepEqual(season.view(other), season.view(s), '発表のあとは見える');
      }
    }
  });
  assert.ok(seen.entry > 10 && seen.before > 100 && seen.after > 100, JSON.stringify(seen));
});

test('アクシデントの数と、起きるかどうか：その区間を走るまで出ない（部員もライバルも）。走らなかった部員のぶんは、結果でも悔いだけ', () => {
  const D = loadEngineFast();
  force.weather(D, 'snow');
  const see = (x) => JSON.stringify([D.season.view(x), D.season.actions(x)]);
  const seen = { hidden: 0, shown: 0, regret: 0 };
  for (let seed = 0; seed < 12; seed += 1) {
    play(D, D.season.create({ seed }), {
      choose: randomChooser(D, seed),
      visit: (_, action, { state: s }) => {
        if (s.phase !== 'race' && s.phase !== 'result') return;
        const n = s.day.calls.length;
        const ran = s.day.lineup.slice(0, n);
        for (const slip of [[0, 0.99], [0.999, 0]]) {
          const other = copy(s);
          for (const id of Object.keys(other.day.slips)) if (!ran.includes(id)) other.day.slips[id] = slip;
          for (const r of other.day.rivals) r.accidents = [...r.accidents.filter((a) => a.section <= n), ...(slip[0] ? [] : [4, 5].filter((no) => no > n).map((section) => ({ section, sec: 299 })))];
          if (s.phase === 'result') {
            const [a, b] = [D.season.view(s), D.season.view(other)];
            if (JSON.stringify(a.result.regret) !== JSON.stringify(b.result.regret)) seen.regret += 1;
            assert.deepEqual({ ...b, result: { ...b.result, regret: null } }, { ...a, result: { ...a.result, regret: null } });
            continue;
          }
          assert.equal(see(other), see(s), `${n}区まで走った`);
          seen.hidden += 1;
          if (n === 8) continue;
          // 走った区間でだけ、違いが見える
          const [a, b] = [s, other].map((x) => D.season.apply(x, { type: 'run', call: null }).events);
          if (n !== 3 && n !== 4) assert.deepEqual(b, a, `${n + 1}区のイベント`);
          else if (JSON.stringify(a) !== JSON.stringify(b)) seen.shown += 1;
        }
      },
    });
  }
  assert.ok(seen.hidden > 200 && seen.shown > 40 && seen.regret > 0, JSON.stringify(seen));
});

test('これからの区間で破ることになる記録も、走るまで出ない', () => {
  walk(4, (s) => {
    if (s.phase !== 'race') return;
    const other = copy(s);
    for (let i = s.day.calls.length; i < 8; i += 1) other.day.records[i] = 99999;
    sameView(s, other);
  });
});

test('予選会の点数・ぶれ・突破ライン：秒と見込みの % だけ', () => {
  // ラインとぶれを変えたエンジンで同じ state を見る。違ってよいのは見込みの % だけ
  const D = loadEngineFast();
  D.config.qualifier.line = 40.5;
  D.config.qualifier.spread = 9;
  D.config.qualifier.secPerPoint = 77;
  let moved = 0;
  walk(6, (s) => {
    const [a, b] = [season.view(s), D.season.view(s)];
    if (a.qualifyChance !== b.qualifyChance) moved += 1;
    const hide = (v) => ({ ...v, qualifyChance: null, train: v.train && { ...v.train, board: v.train.board && { ...v.train.board, places: v.train.board.places.map((p) => ({ ...p, chance: null })) } } });
    assert.deepEqual(hide(b), hide(a), s.phase);
  });
  assert.ok(moved > 0);
  // state にも、出たあとの秒だけ
  const done = play(Dopa, newGame(1), { until: (s) => s.qualifier !== null });
  assert.deepEqual(Object.keys(done.qualifier), ['passed', 'marginSec']);
  // 同じ秒になる別の点数（1点＝10秒なので 0.01点 の違い）からは、同じイベント
  const before = play(Dopa, newGame(1), { until: at('qualifier') });
  const near = copy(before);
  near.members[0].abilities.speed += 1e-6;
  assert.deepEqual(season.apply(near, { type: 'qualify' }).events, season.apply(before, { type: 'qualify' }).events);
});

test('悔いの1区間：8区を走り終えたところではまだ出ない。結果に着いたら出る', () => {
  let shown = 0;
  for (let seed = 0; seed < 12; seed += 1) {
    const done = play(Dopa, newGame(seed), {
      choose: randomChooser(Dopa, seed),
      until: (s) => s.phase === 'contract' || (s.phase === 'race' && s.day.calls.length === 8),
    });
    if (done.phase === 'contract') continue;
    const regret = Dopa.race.regret(done.day, done.members);
    const v = season.view(done);
    assert.equal(v.result, null);
    assert.ok(!/regret|gainSec|reach|bench/.test(JSON.stringify(v)));
    const next = step(Dopa, done, { type: 'next' });
    assert.deepEqual(next.events, []);
    assert.deepEqual(season.view(next.state).result.regret, regret);
    if (regret) shown += 1;
  }
  assert.ok(shown > 0);
});

test('seed：どの局面の view にも、断ったときのイベントにも、大会の始まりにも出ない（seed から決まって見せるのは、得意な天候・顔と、本番のライバルの強さと札だけ）', () => {
  // 本番のライバルの強さと、そこから出る材料を外した view（docs/api.md 11.5節。見せてよいのは、本番に入ってから）
  // 得意な天候（like・lit）と顔（face）は、勧誘のときから見せる（11.5節「得意な天候」、11.8節）
  const view = (state) => JSON.parse(JSON.stringify(season.view(state), (key, value) => (['like', 'lit', 'face'].includes(key) ? undefined : value)));
  const withoutStrength = (state) => {
    const v = view(state);
    if (v.race) Object.assign(v.race, { field: null, choices: [], plain: null, ours: v.race.ours.map(({ order, ...mine }) => mine) });
    return v;
  };
  const phases = new Set();
  walk(6, (s) => {
    phases.add(s.phase);
    const other = { ...s, seed: 0x7fffffff };
    if (s.day) {
      assert.deepEqual(withoutStrength(other), withoutStrength(s), s.phase);
      if (s.phase === 'race' && s.day.calls.length < 8) assert.notDeepEqual(season.view(other).race.field, season.view(s).race.field);
    } else assert.deepEqual(view(other), view(s), s.phase);
    assert.deepEqual(season.apply(other, { type: 'x' }).events, season.apply(s, { type: 'x' }).events);
    if (s.phase !== 'entry') return;
    // エントリーを決めると、出来とライバルが seed から決まる。走るまでは、違いが見えない
    const [a, b] = [s, other].map((x) => step(Dopa, x, season.actions(x)[0]));
    assert.notDeepEqual(b.state.day.forms, a.state.day.forms);
    const [x, y] = [a, b].map((out) => out.events.filter((e) => e.type !== 'dealt')); // 配った札は、見せる
    assert.deepEqual(y, x);
    // 得意な天候だけは、朝のすすめと、その秒に出る。そろえれば同じ
    const same = { ...b.state, day: { ...b.state.day, likes: a.state.day.likes } };
    assert.deepEqual(withoutStrength(same), withoutStrength(a.state), '大会の始まり');
  });
  assert.equal(phases.size, 8);
});
