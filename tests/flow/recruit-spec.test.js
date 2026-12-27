'use strict';
// 賭けの勧誘（T-610・T-611）を、入口（Dopa.engine）から確かめる（持ち主：qa）。
//
// 期待値は docs/game-design.md 3節（素質・段と見立て・開く瞬間・改心・いまの弱点・補強の印）と6節（区間の表）、
// docs/api.md 7節（形と「素質を漏らさない」の確かめ方 1〜6）から写した数と式。config.js の値は期待値に使わない。
// 弱点は、実装（ビットの表で解く）と違う、並べ方を全部試す素朴な解き方で突き合わせる。

const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./entry.js');

const { D, game } = load();

const KEYS = ['speed', 'stamina', 'mountain', 'rough', 'nerve'];
const PACE_KEYS = ['genius', 'early', 'normal', 'late', 'lazy'];
const TIER_OF_READ = { finished: 'high', promising: 'high', steady: 'mid', upside: 'low', gamble: 'low' };
// 企画書6節の区間の表：[係数, 効く能力]。性格の文の、最初の「。」まで
const SECTIONS = [
  [1.0, { nerve: 0.6, speed: 0.4 }],
  [2.5, { speed: 0.5, stamina: 0.5 }],
  [1.5, { speed: 0.6, rough: 0.4 }],
  [4.0, { mountain: 1 }],
  [2.5, { mountain: 0.5, rough: 0.5 }],
  [1.5, { speed: 0.6, rough: 0.4 }],
  [2.5, { stamina: 1 }],
  [2.0, { nerve: 0.5, stamina: 0.5 }],
];
const SHORTS = ['集団走', 'エース区間', '海風のつなぎ', '峠の上り', '朝の峠の下り', '海風の平地', 'いちばん長い区間', 'アンカー'];
// 3節の型の表：足す能力、足す数、向く区間
const TYPES = {
  sprint: [['speed'], 28, [2, 3, 6]],
  distance: [['speed', 'stamina'], 16, [2, 7]],
  marathon: [['stamina'], 28, [7]],
  mountain: [['mountain'], 28, [4]],
  rough: [['rough', 'nerve'], 16, [1, 5, 8]],
};

const json = (v) => JSON.stringify(v);
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const avg = (xs) => sum(xs) / xs.length;
const totalOf = (abilities) => avg(KEYS.map((k) => abilities[k]));

const AI = (recruit) => ({ recruit, place: 'random', menu: 'advised', lineup: 'fit', call: 'advised' });
const RECRUITS = ['total', 'pace', 'type', 'mark', 'gamble', 'safe', 'random'];

// 契約を最後まで進めて、途中の state を順に渡す
function walk(seed, visit, recruit = RECRUITS[seed % RECRUITS.length]) {
  let state = game.create({ seed, mode: seed % 3 ? 'normal' : 'easy' });
  for (let i = 0; i < 200 && state.phase !== 'contract'; i += 1) {
    const action = D.sim.choose(state, AI(recruit));
    const out = game.apply(state, action);
    assert.notEqual(out.state, state, '断られない');
    visit(state, action, out);
    state = out.state;
  }
  assert.equal(state.phase, 'contract');
  return state;
}

// ===========================================================================
// 弱点：素朴な解き方（置き方を全部試す）
// ===========================================================================

// 秒（適性50・好走との差。小さいほど速い）
const secOf = (abilities, i) => -SECTIONS[i][0] * (sum(Object.entries(SECTIONS[i][1]).map(([k, w]) => abilities[k] * w)) - 50);

// people を、areas の区間に1人ずつ置いたときの、秒の合計のいちばん小さい値
function bestBySearch(people, areas) {
  const cost = areas.map((i) => people.map((p) => secOf(p, i)));
  const used = new Array(people.length).fill(false);
  let best = Infinity;
  (function place(at, total) {
    if (at === areas.length) {
      if (total < best) best = total;
      return;
    }
    for (let p = 0; p < used.length; p += 1) {
      if (used[p]) continue;
      used[p] = true;
      place(at + 1, total + cost[at][p]);
      used[p] = false;
    }
  })(0, 0);
  return best;
}

// 企画書3節「いまの弱点」→ 区間の番号の配列。members は { speed, … } の配列
function weakBySearch(members) {
  const all = [0, 1, 2, 3, 4, 5, 6, 7];
  const now = bestBySearch(members, all);
  const mean = avg(members.map(totalOf));
  const gains = all.map((i) => {
    // その区間に向く型の「部員なみの選手」。2つ以上あれば、いちばん速いもの。能力は 1〜100 に収めない
    const rookie = Math.min(...Object.values(TYPES).filter(([, , suits]) => suits.includes(i + 1)).map(([high, bonus]) => {
      const base = mean - (bonus * high.length) / 5;
      return secOf(Object.fromEntries(KEYS.map((k) => [k, base + (high.includes(k) ? bonus : 0)])), i);
    }));
    return { no: i + 1, gain: now - (rookie + bestBySearch(members, all.filter((x) => x !== i))) };
  });
  const same = (a, b) => Math.abs(a - b) < 1e-6; // 小数の足し算の順による誤差だけ
  gains.sort((a, b) => (same(a.gain, b.gain) ? a.no - b.no : b.gain - a.gain));
  return gains.filter((g, k) => g.gain > 1e-6 && (k === 0 || (k === 1 && g.gain >= gains[0].gain * 0.5 - 1e-6))).map((g) => g.no);
}

// 部員の能力だけを差し替えた state の、view の弱点
function weakOfSquad(abilityList, rest = 0) {
  const state = structuredClone(game.create({ seed: 1, mode: 'normal' }));
  assert.equal(state.members.length, abilityList.length);
  state.members.forEach((m, i) => {
    m.abilities = { ...abilityList[i] };
    m.rest = rest;
  });
  return game.view(state).recruit.weak.map((s) => s.no);
}
const nine = (abilities) => Array.from({ length: 9 }, () => ({ ...abilities }));
const flat = (over = {}, value = 50) => ({ speed: value, stamina: value, mountain: value, rough: value, nerve: value, ...over });

test('T-611 の2：弱点は、手で計算した例のとおり（同点は番号の小さい区間、2つ目は半分以上、0秒以下は出さない、能力は収めない）', () => {
  // 全員が全部50：4区は山型（山72.4）で +89.6秒、7区はマラソン型で +56秒（半分の44.8以上）
  assert.deepEqual(weakOfSquad(nine(flat())), [4, 7]);
  // 山だけ100（総合の平均60）：4区は伸びしろなし。7区 +81秒、2区は長距離型で +49秒
  assert.deepEqual(weakOfSquad(nine(flat({ mountain: 100 }))), [7, 2]);
  // スピードと悪路が10、ほかは90（平均58）：3区と6区がどちらも +88.8秒。番号の順
  assert.deepEqual(weakOfSquad(nine(flat({ speed: 10, rough: 10 }, 90))), [3, 6]);
  // スタミナだけ90（平均58）：4区 +121.6秒。次の3区 +28.8秒は半分に届かないので、1つだけ
  assert.deepEqual(weakOfSquad(nine(flat({ stamina: 90 }))), [4]);
  // 2つ目がちょうど半分：4区 +89.6秒、7区 +44.8秒（スタミナ54.48・本番力45.52で、総合は50のまま）
  assert.deepEqual(weakOfSquad(nine(flat({ stamina: 54.48, nerve: 45.52 }))), [4, 7]);
  assert.deepEqual(weakOfSquad(nine(flat({ stamina: 54.5, nerve: 45.5 }))), [4]);
  // 全員が全部100：部員なみの選手は型の能力が122.4（収めない）。50のときと同じ弱点になる
  assert.deepEqual(weakOfSquad(nine(flat({}, 100))), [4, 7]);
  // 区間ごとに適性100の専門がいる（ほかの能力は20）：どの区間も伸びしろがないので、0個
  const pairs = [['nerve', 'speed'], ['speed', 'stamina'], ['speed', 'rough'], ['mountain', 'speed'], ['mountain', 'rough'], ['speed', 'rough'], ['stamina', 'nerve'], ['nerve', 'stamina'], ['speed', 'stamina']];
  const specialists = pairs.map((up) => flat(Object.fromEntries(up.map((k) => [k, 100])), 20));
  assert.deepEqual(weakOfSquad(specialists), []);
  assert.deepEqual(weakBySearch(specialists), []);
  // 故障中の部員も数える
  assert.deepEqual(weakOfSquad(nine(flat({ mountain: 100 })), 1), [7, 2]);
});

test('T-611 の2・3：実際の春（1〜10年目）の弱点が、置き方を全部試す解き方と同じ。1年目の春から出る', () => {
  let springs = 0;
  const years = new Set();
  const counts = [0, 0, 0];
  for (let seed = 1; springs < 120; seed += 1) {
    walk(seed * 13, (state) => {
      if (state.phase !== 'recruit') return;
      const shown = game.view(state).recruit.weak;
      assert.deepEqual(shown.map((s) => s.no), weakBySearch(state.members.map((m) => m.abilities)), `seed ${seed * 13} ${state.year}年目`);
      assert.deepEqual(shown, shown.map((s) => ({ no: s.no, name: `${s.no}区`, short: SHORTS[s.no - 1] })));
      springs += 1;
      years.add(state.year);
      counts[shown.length] += 1;
    });
  }
  assert.ok(years.size >= 9, `${[...years]}`);
  assert.ok(counts[1] > 0 && counts[2] > 0, `弱点の数 ${counts}`);
});

test('T-611 の3：弱点は、ライバルの力・突破ライン・候補・部員の素質を替えても変わらない', () => {
  const other = load().D;
  other.config.race.rivals.weakest = 90;
  other.config.qualifier.line = 10;
  for (let seed = 1; seed <= 100; seed += 1) {
    const state = game.create({ seed, mode: 'normal' });
    const want = game.view(state).recruit.weak;
    assert.deepEqual(other.engine.view(structuredClone(state)).recruit.weak, want);
    const changed = structuredClone(state);
    for (const c of changed.candidates) {
      c.abilities = flat({}, 99);
      c.type = 'mountain';
      c.pace = 'genius';
    }
    for (const m of changed.members) m.pace = 'lazy';
    assert.deepEqual(game.view(changed).recruit.weak, want);
  }
});

test('api 7節：区間の short は、性格の文の最初の「。」より前（本番の区間の一覧にも付く）', () => {
  let state = game.create({ seed: 3, mode: 'normal' });
  while (state.phase !== 'entry') state = game.apply(state, game.actions(state)[0]).state;
  assert.deepEqual(game.view(state).entry.sections.map((s) => s.short), SHORTS);
});

// ===========================================================================
// 素質を漏らさない（api.md 7節の確かめ方 1〜6）
// ===========================================================================

// 外に出るもの全部：view、出せる操作、AI の選び、断ったときのイベント、勧誘なら joined と入部のあとの view と操作
function outward(state) {
  const out = {
    view: game.view(state),
    actions: game.actions(state),
    rejected: game.apply(state, { type: 'nothing' }).events,
    choose: RECRUITS.map((r) => D.sim.choose(state, AI(r))),
    run: D.save.runView(D.save.checkpoint(state)),
  };
  if (state.phase === 'recruit') {
    for (const picks of [[0, 1, 2], [3, 4, 5], [0, 2, 4], [1, 3, 5]]) {
      const applied = game.apply(state, { type: 'recruit', picks });
      out[picks.join()] = [applied.events, game.view(applied.state), game.actions(applied.state), game.apply(applied.state, { type: 'next' }).events];
    }
  }
  return json(out);
}

test('確かめ方 1・5：勧誘の state で、候補の素質をほかの4つに替えても、view・操作・AI の選び・joined・入部のあとが1文字も変わらない', () => {
  let springs = 0;
  let unlikely = 0;
  for (let seed = 1; seed <= 40; seed += 1) {
    walk(seed * 7, (state) => {
      if (state.phase !== 'recruit') return;
      springs += 1;
      const base = outward(state);
      for (const [turn, pace] of PACE_KEYS.entries()) {
        const all = structuredClone(state);
        all.candidates.forEach((c) => (c.pace = pace));
        assert.equal(outward(all), base, `seed ${seed * 7} ${state.year}年目：全員を ${pace}`);
        const one = structuredClone(state);
        const c = one.candidates[(seed + turn) % 6];
        if (c.pace !== pace) unlikely += 1;
        c.pace = pace;
        assert.equal(outward(one), base, `seed ${seed * 7} ${state.year}年目：1人を ${pace}`);
      }
    });
  }
  assert.ok(springs > 100 && unlikely > 300, `${springs} ${unlikely}`);
});

test('確かめ方 1・5：最初の練習の前（入部した直後）も、新入生の素質を替えて外に出るものが同じ。このテストに検出する力がある', () => {
  let seen = 0;
  for (let seed = 1; seed <= 40; seed += 1) {
    walk(seed * 7, (state) => {
      if (state.phase !== 'train' || state.train.done !== 0) return;
      seen += 1;
      const base = outward(state);
      for (const pace of PACE_KEYS) {
        const other = structuredClone(state);
        other.members.filter((m) => m.grade === 1).forEach((m) => (m.pace = pace));
        assert.equal(outward(other), base, `seed ${seed * 7} ${state.year}年目：${pace}`);
      }
      // 見える値（見立て）を替えれば変わる。練習を1回したあとは、素質で変わる
      const read = structuredClone(state);
      const rookie = read.members.find((m) => m.grade === 1);
      rookie.read = rookie.read === 'steady' ? 'finished' : 'steady';
      assert.notEqual(outward(read), base);
    });
  }
  assert.ok(seen > 100, `${seen}`);
});

test('確かめ方 2：最初の練習で opened が新入生3人ぶん出て、view の素質が入り、見立てが null になる。2回目からは出ない。改心は開いたサボり癖の覚醒だけ', () => {
  let firsts = 0;
  let others = 0;
  let reformedTotal = 0;
  const moods = new Set();
  const MOOD = { genius: 'hit', early: 'even', normal: 'even', late: 'hit', lazy: 'miss' };
  const ORDER = ['reelStopped', 'opened', 'awakened', 'reformed', 'injured', 'recovered', 'rankUp'];
  for (let seed = 1; seed <= 250; seed += 1) {
    walk(seed * 3, (state, action, out) => {
      if (action.type !== 'train') {
        assert.ok(!out.events.some((e) => e.type === 'opened' || e.type === 'reformed'));
        return;
      }
      const before = game.view(state);
      const after = game.view(out.state);
      const of = (type) => out.events.filter((e) => e.type === type);
      const places = out.events.map((e) => ORDER.indexOf(e.type));
      assert.ok(places.every((p, i) => p >= 0 && (i === 0 || p >= places[i - 1])), json(out.events.map((e) => e.type)));
      for (const type of ['opened', 'reformed']) assert.deepEqual(after.train.last[type], of(type).map(({ type: _, ...row }) => row));
      if (state.train.done === 0) {
        firsts += 1;
        const rookies = out.state.members.filter((m) => m.grade === 1);
        assert.equal(rookies.length, 3);
        assert.deepEqual(of('opened').map((e) => e.memberId), rookies.map((m) => m.id));
        of('opened').forEach((e, i) => {
          const m = rookies[i];
          const shown = before.members.find((x) => x.id === m.id);
          assert.deepEqual([e.pace.key, e.mood, e.read.key, e.name], [m.pace, MOOD[m.pace], m.read, m.name]);
          assert.deepEqual([e.read.label, e.stake], [shown.read.label, shown.read.stake]);
          assert.equal(shown.pace, null);
          const now = after.members.find((x) => x.id === m.id);
          assert.deepEqual([now.pace.key, now.read], [m.pace, null]);
          moods.add(e.mood);
        });
      } else {
        others += 1;
        assert.deepEqual(of('opened'), []);
      }
      // 改心：開いていたサボり癖（残りの部員か、2回目からの新入生）が覚醒したら、凡才。ほかは素質が変わらない
      const woke = of('awakened').map((e) => e.memberId);
      const want = state.members.filter((m) => m.pace === 'lazy' && woke.includes(m.id) && !(m.grade === 1 && state.train.done === 0)).map((m) => m.id);
      assert.deepEqual(of('reformed').map((e) => e.memberId), want, `seed ${seed * 3}`);
      for (const m of out.state.members) {
        const old = state.members.find((x) => x.id === m.id);
        assert.equal(m.pace, want.includes(m.id) ? 'normal' : old.pace);
      }
      reformedTotal += want.length;
    });
  }
  assert.ok(firsts > 600 && others > 1200 && reformedTotal > 20, `${firsts} ${others} ${reformedTotal}`);
  assert.deepEqual([...moods].sort(), ['even', 'hit', 'miss']);
});

test('確かめ方 3：選ばなかった候補の素質だけを替えても、契約の終わりまで view とイベントが同じ。候補の view と名鑑に素質はない', () => {
  let changed = 0;
  for (let seed = 1; seed <= 60; seed += 1) {
    let a = game.create({ seed: seed * 17, mode: 'normal' });
    let b = structuredClone(a);
    const ai = AI(RECRUITS[seed % RECRUITS.length]);
    while (a.phase !== 'contract') {
      assert.equal(json(game.view(b)), json(game.view(a)), `seed ${seed * 17}`);
      const action = D.sim.choose(a, ai);
      if (a.phase === 'recruit') {
        for (const c of b.candidates.filter((x) => !action.picks.includes(x.index))) {
          c.pace = PACE_KEYS[(PACE_KEYS.indexOf(c.pace) + 1) % 5];
          changed += 1;
        }
      }
      const x = game.apply(a, action);
      const y = game.apply(b, action);
      assert.equal(json(y.events), json(x.events), `seed ${seed * 17}`);
      a = x.state;
      b = y.state;
    }
    const end = game.view(a);
    assert.equal(json(game.view(b)), json(end));
    assert.ok(end.contract.alumni.every((m) => !('pace' in m) && !('read' in m)));
  }
  assert.ok(changed > 300, `${changed}`);
});

test('確かめ方 4：総合からも漏れない。1年目の春の2万人で、同じ見立ての中の、素質ごとの総合の平均の差が 0.5 以内', () => {
  const groups = {};
  let n = 0;
  for (let seed = 1; n < 20000; seed += 1) {
    for (const c of game.create({ seed: 800000 + seed, mode: 'normal' }).candidates) {
      ((groups[c.read] ||= {})[c.pace] ||= []).push(totalOf(c.abilities));
      n += 1;
    }
  }
  assert.deepEqual(Object.keys(groups).sort(), Object.keys(TIER_OF_READ).sort());
  for (const [read, byPace] of Object.entries(groups)) {
    const means = Object.values(byPace).map(avg);
    const gap = Math.max(...means) - Math.min(...means);
    assert.ok(gap <= 0.5, `${read}：素質ごとの総合の平均の差が ${gap.toFixed(3)}（${Object.entries(byPace).map(([p, xs]) => `${p} ${avg(xs).toFixed(2)}×${xs.length}`).join('、')}）`);
  }
});

test('確かめ方 6：保存データには素質が入っていて、読み戻すと同じ state。開いたあとに閉じて「続きから」なら、春に戻る（D-036）', () => {
  const state = game.create({ seed: 77, mode: 'normal' });
  const packed = D.save.pack({ profile: D.save.emptyProfile(), run: state });
  const read = D.save.unpack(packed);
  assert.deepStrictEqual([read.run, read.broken], [state, false]);
  assert.ok(read.run.candidates.every((c) => PACE_KEYS.includes(c.pace) && c.read in TIER_OF_READ));
});

// ===========================================================================
// 候補の段と、印（T-610 の1、T-611 の4）
// ===========================================================================

test('T-610 の1・T-611 の4：1000契約の全部の春で、候補は高い2・ふつう2・低い2。印は向く区間と弱点の重なり（弱点の順）', () => {
  const seats = Array.from({ length: 6 }, () => new Set());
  const marks = [0, 0, 0];
  let springs = 0;
  let state;
  for (let seed = 1; seed <= 1000; seed += 1) {
    state = game.create({ seed: 123000 + seed, mode: seed % 3 ? 'normal' : 'easy' });
    while (state.phase !== 'contract') {
      if (state.phase === 'recruit') {
        springs += 1;
        const tiers = state.candidates.map((c) => TIER_OF_READ[c.read]);
        assert.deepEqual(tiers.slice().sort(), ['high', 'high', 'low', 'low', 'mid', 'mid'], `seed ${123000 + seed}`);
        tiers.forEach((t, i) => seats[i].add(t));
        const { weak, candidates } = game.view(state).recruit;
        for (const c of candidates) {
          const suits = TYPES[state.candidates[c.index].type][2];
          assert.deepEqual(c.sections.map((s) => s.no), suits);
          assert.deepEqual(c.marks, weak.filter((w) => suits.includes(w.no)));
          marks[c.marks.length] += 1;
        }
      }
      state = game.apply(state, D.sim.choose(state, { recruit: 'random', place: 'random', menu: 'advised', lineup: 'auto', call: 'none' })).state;
    }
  }
  assert.ok(springs > 3000, `${springs}`);
  assert.ok(seats.every((s) => s.size === 3));
  assert.ok(marks.every((n) => n > 0), `印の数 ${marks}`);
});
