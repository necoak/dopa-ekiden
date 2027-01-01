'use strict';
// 朝の入れ替え（企画書6節「朝の入れ替え」、docs/api.md 11.2節）。
// view の項目の形は season-view.test.js、actions の並びと局面違いの断りは season.test.js、数の素朴な計算は tests/helpers/naive-race.js。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');
const { step, first, randomChooser, play, at, deepFreeze, force } = require('../helpers/season.js');
const naiveRace = require('../helpers/naive-race.js');

const SKIES = ['sunny', 'cold', 'hot', 'rain', 'snow'];
const NOS = { out: [1, 2, 3, 4], back: [5, 6, 7, 8] };
const CARDS = [null, 0, null, 1, 2, null, null, null]; // 区間ごとに、手の何枚目の札を使うか（null は声なし）

// 必ず予選会を抜け、天候が決まっているエンジン（天候は out と back で別にできる）
function engineOf(out, back = out) {
  const D = loadEngineFast();
  force.pass(D);
  const draw = D.race.drawSky;
  D.race.drawSky = (seed, year) => {
    const sky = draw(seed, year);
    return { out: { ...sky.out, weather: out }, back: { ...sky.back, weather: back } };
  };
  return D;
}
const engines = Object.fromEntries(SKIES.map((key) => [key, engineOf(key)]));
const entryOf = (D, seed, year = 1) => play(D, D.season.create({ seed }), { until: at('entry', year) });
const enter = (D, entry, lineup = D.race.autoLineup(entry.members)) => step(D, entry, { type: 'enter', lineup }).state;
const benchIds = (s) => s.members.filter((m) => m.rest === 0 && !s.day.lineup.includes(m.id)).map((m) => m.id);
const run = (D, s, card = null) => step(D, s, { type: 'run', call: card === null ? null : s.day.hand[card] }).state;
const swap = (D, s, section, memberId) => step(D, s, { type: 'swap', section, memberId });
const swapOf = (D, s) => D.season.view(s).race.swap;
const canSwap = (D, s) => D.season.actions(s).some((a) => a.type === 'swap');
// lineup の部員を入れ替えたもの
const put = (lineup, section, id) => lineup.map((x, i) => (i === section - 1 ? id : x));

test('出せるのは1区の前と5区の前だけ、1日1回、その日の4区間と、走れて並びにいない部員だけ', () => {
  const D = engines.sunny;
  for (const used of [[], ['out'], ['back'], ['out', 'back']]) {
    let s = enter(D, entryOf(D, 3));
    const open = [];
    for (let n = 0; n <= 8; n += 1) {
      const shown = swapOf(D, s);
      assert.equal(shown !== null, canSwap(D, s), 'view と actions が合う');
      if (shown) {
        open.push(n);
        const leg = n === 0 ? 'out' : 'back';
        assert.deepEqual([shown.leg, shown.sections, shown.bench], [leg, NOS[leg], benchIds(s)]);
        assert.deepEqual(D.season.actions(s).filter((a) => a.type === 'swap'), NOS[leg].flatMap((section) => shown.bench.map((memberId) => ({ type: 'swap', section, memberId }))));
        if (used.includes(leg)) {
          s = swap(D, s, NOS[leg][1], shown.bench[0]).state;
          assert.deepEqual([swapOf(D, s), canSwap(D, s)], [null, false], '2回目はない');
        }
      }
      if (n < 8) s = run(D, s);
    }
    assert.deepEqual(open, [0, 4]);
    assert.deepEqual(D.season.view(s).race.swaps.map((x) => x.leg), used);
  }
});

test('補欠がいないとき（故障が4人）は、入れ替えを出さない。故障の部員は補欠に数えない', () => {
  const D = engines.sunny;
  const s = enter(D, entryOf(D, 3));
  const bench = benchIds(s);
  const hurt = (ids) => ({ ...s, members: s.members.map((m) => (ids.includes(m.id) ? { ...m, rest: 1 } : m)) });
  assert.deepEqual(swapOf(D, hurt(bench.slice(1))).bench, [bench[0]]);
  assert.deepEqual(Object.keys(swapOf(D, hurt(bench.slice(1))).fits).sort(), [bench[0], ...s.day.lineup.slice(0, 4)].sort());
  assert.equal(swapOf(D, hurt(bench)), null);
  assert.deepEqual(D.season.actions(hurt(bench)).map((a) => a.type), ['run', 'run', 'run', 'run', 'deal']);
});

test('断る：時期が違う・2回目・ほかの日の区間・知らない部員・故障・並びにいる部員・番号でない区間。state はそのまま', () => {
  const D = engines.snow;
  const entry = entryOf(D, 3);
  const morning = enter(D, entry);
  const [id, other, ...rest] = benchIds(morning);
  assert.ok(rest.length > 0);
  const refuse = (s, action, label) => {
    const before = JSON.stringify(s);
    const out = D.season.apply(s, { type: 'swap', ...action });
    assert.equal(out.state, s, label);
    assert.equal(JSON.stringify(s), before, label);
    assert.deepEqual(out.events.map((e) => [e.type, typeof e.reason]), [['rejected', 'string']], label);
  };
  // 時期が違う
  refuse(entry, { section: 1, memberId: id }, 'エントリーの前');
  let s = morning;
  for (let n = 1; n <= 8; n += 1) {
    s = run(D, s);
    if (n !== 4) for (const section of [1, 4, 5, 8]) refuse(s, { section, memberId: id }, `${n}区間のあと`);
    else for (const section of [1, 2, 3, 4]) refuse(s, { section, memberId: id }, '2日目に1日目の区間');
  }
  refuse(step(D, s, { type: 'next' }).state, { section: 1, memberId: id }, '結果');
  // 2回目（同じ区間でも、外れた部員を戻すのでも）
  const once = swap(D, morning, 2, id).state;
  for (const [section, memberId] of [[2, other], [3, other], [2, morning.day.lineup[1]]]) refuse(once, { section, memberId }, '2回目');
  for (const section of [5, 6, 7, 8]) refuse(morning, { section, memberId: id }, '1日目に2日目の区間');
  for (const memberId of [undefined, null, '', 'm999', 3]) refuse(morning, { section: 1, memberId }, `知らない部員 ${memberId}`);
  const hurt = { ...morning, members: morning.members.map((m) => (m.id === id ? { ...m, rest: 1 } : m)) };
  refuse(hurt, { section: 1, memberId: id }, '故障');
  for (const memberId of morning.day.lineup) refuse(morning, { section: 1, memberId }, '並びにいる部員');
  for (const section of [undefined, null, '1', 0, 9, 1.5, NaN, [1], {}]) refuse(morning, { section, memberId: id }, `区間 ${section}`);
});

test('入れ替えで変わるのは並びだけ：天候・出来・アクシデントの数・ライバル・札と引き直しの残り・局面・次の区間はそのまま。イベントと swaps は名前つき', () => {
  for (const key of SKIES) {
    const D = engines[key];
    let s = deepFreeze(enter(D, entryOf(D, 5)));
    for (const [leg, section] of [['out', 4], ['back', 5]]) {
      const id = benchIds(s)[0];
      const out = swap(D, s, section, id);
      const nameOf = (x) => ({ id: x, name: s.members.find((m) => m.id === x).name });
      const row = { leg, section, in: nameOf(id), out: nameOf(s.day.lineup[section - 1]) };
      assert.deepEqual(out.events, [{ type: 'swapped', ...row }]);
      const { lineup, swaps, ...day } = out.state.day;
      const { lineup: lineupBefore, swaps: swapsBefore, ...dayBefore } = s.day;
      assert.deepEqual(day, dayBefore);
      assert.deepEqual(lineup, put(lineupBefore, section, id));
      assert.equal(swaps.length, swapsBefore.length + 1);
      assert.deepEqual({ ...out.state, day: null }, { ...s, day: null });
      const [before, after] = [s, out.state].map((x) => D.season.view(x).race);
      assert.deepEqual(after.swaps, [...before.swaps, row]);
      for (const name of ['next', 'dealsLeft', 'weather', 'runs', 'rank', 'standings', 'accidents', 'done']) assert.deepEqual(after[name], before[name], name);
      assert.equal(after.lineup[section - 1].memberId, id);
      s = deepFreeze(out.state);
      for (const card of CARDS.slice(section < 5 ? 0 : 4, section < 5 ? 4 : 8)) s = deepFreeze(run(D, s, card));
    }
  }
});

test('入れ替えて走った大会は、はじめからその並びでエントリーした大会と、タイム・順位・悔い・区間賞・翌年まで同じ', () => {
  let changed = 0;
  let back = 0;
  for (const key of SKIES) {
    const D = engines[key];
    for (let seed = 1; seed <= 12; seed += 1) {
      const entry = entryOf(D, seed);
      const rng = D.rng.stream(seed, 'race-swap.test');
      const finish = (lineup, morning) => {
        let s = enter(D, entry, lineup);
        CARDS.forEach((card, i) => {
          s = morning(s, i);
          s = run(D, s, card);
        });
        return s;
      };
      const auto = D.race.autoLineup(entry.members);
      const plain = finish(auto, (s) => s);
      const swapped = finish(auto, (s, i) => {
        if (i !== 0 && i !== 4) return s;
        const { sections, bench } = swapOf(D, s);
        // 2日目は、1日目に外れた部員がいれば、その人を入れる
        const benched = s.day.swaps.map((x) => x.out).filter((id) => bench.includes(id));
        if (i === 4) {
          assert.equal(benched.length, 1, '1日目に外れた部員は、2日目の補欠に入る');
          assert.ok(!bench.some((id) => s.day.lineup.includes(id)));
        }
        back += benched.length;
        return swap(D, s, rng.pick(sections), benched[0] || rng.pick(bench)).state;
      });
      const entered = finish(swapped.day.lineup, (s) => s);
      const withoutSwaps = (s) => ({ ...s, day: s.day && { ...s.day, swaps: [] } });
      const same = (a, b) => {
        assert.deepEqual(withoutSwaps(a), withoutSwaps(b));
        const [x, y] = [a, b].map((s) => D.season.view(s));
        if (x.race) x.race.swaps = [];
        assert.deepEqual(x, y);
      };
      same(swapped, entered);
      const [a, b] = [swapped, entered].map((s) => step(D, s, { type: 'next' }).state);
      same(a, b);
      same(step(D, a, { type: 'next' }).state, step(D, b, { type: 'next' }).state);
      const times = (s) => D.season.view(s).race.runs.map((r) => r.time);
      swapped.day.lineup.forEach((id, i) => {
        if (id === plain.day.lineup[i]) assert.equal(times(swapped)[i], times(plain)[i], '動いていない区間は、入れ替えなかった大会とも同じ');
        else changed += 1;
      });
      assert.deepEqual(swapped.day.rivals, plain.day.rivals);
    }
  }
  assert.ok(changed >= 100 && back === 60, `${changed}・${back}`);
});

test('swap.fits：補欠とその日の走者の4区間ぶん。決まった天候での適性・秒と、雪の4区・5区だけの転倒の見込み', () => {
  for (const [out, back] of [['sunny', 'snow'], ['snow', 'sunny'], ['hot', 'rain'], ['cold', 'hot'], ['rain', 'cold']]) {
    const D = engineOf(out, back);
    for (let seed = 1; seed <= 6; seed += 1) {
      let s = enter(D, entryOf(D, seed));
      for (const [leg, weather] of [['out', out], ['back', back]]) {
        const shown = swapOf(D, s);
        const ids = [...benchIds(s), ...s.day.lineup.slice(NOS[leg][0] - 1, NOS[leg][3])];
        assert.deepEqual(Object.keys(shown.fits).sort(), ids.slice().sort());
        for (const id of ids) {
          const { abilities } = s.members.find((m) => m.id === id);
          const want = NOS[leg].map((section) => {
            const i = section - 1;
            const sec = naiveRace.run({ i, abilities, form: 0.5, call: null, weather: 'sunny', slip: [1, 0] }).time - naiveRace.BASE[i]; // 晴れの好走
            const [ability, share] = naiveRace.mixOf(i, weather);
            const fit = D.member.fit({ abilities }, D.config.race.sections[i]) * (1 - share) + (ability ? abilities[ability] * share : 0);
            const slips = weather === 'snow' && (section === 4 || section === 5);
            const likes = s.day.likes[id] === weather ? naiveRace.LIKE_SEC : 0; // 得意な天候なら、そのぶんも入る
            const rounded = Math.round(naiveRace.BASE[i] - naiveRace.PER_POINT[i] * (fit - 50)) - naiveRace.BASE[i];
            if (!ability) assert.equal(rounded, sec);
            return {
              section, value: Math.floor(fit + 1e-9), rank: D.util.rankOf(fit), sec: rounded - likes,
              slip: slips ? Math.round(Math.min(60, Math.max(2, 30 - (abilities.rough - 50)))) : null,
            };
          });
          assert.deepEqual(shown.fits[id], want, `${weather} ${id}`);
        }
        // 入れ替えたら、次に走る区間の転倒の見込み（nextSlip）が、見せた値になる
        if (leg === 'back') {
          const id = shown.bench[0];
          const next = D.season.view(swap(D, s, 5, id).state).race.nextSlip;
          assert.equal(next ? next.percent : null, shown.fits[id][0].slip);
        }
        for (let n = 0; n < 4; n += 1) s = run(D, s);
      }
    }
  }
});

test('見せてはいけない値：2日目の天候・出来・アクシデントの数・ライバルを変えても、朝の view・actions・swapped は同じ', () => {
  const D = engines.snow;
  for (let seed = 1; seed <= 10; seed += 1) {
    let s = enter(D, entryOf(D, seed));
    for (const n of [0, 4]) {
      const other = JSON.parse(JSON.stringify(s));
      const { day } = other;
      const ran = day.lineup.slice(0, n);
      if (n === 0) day.weather.back = 'hot';
      for (const id of Object.keys(day.forms).filter((x) => !ran.includes(x))) {
        day.forms[id] = 1 - day.forms[id];
        day.slips[id] = day.slips[id].map((x) => 1 - x);
      }
      for (const r of day.rivals) {
        r.times = r.times.map((t, i) => (i < n ? t : t - 500));
        r.accidents = r.accidents.filter((a) => a.section <= n);
      }
      assert.deepEqual([D.season.view(other), D.season.actions(other)], [D.season.view(s), D.season.actions(s)]);
      const action = D.season.actions(s).find((a) => a.type === 'swap');
      const [a, b] = [s, other].map((x) => D.season.apply(x, action));
      assert.deepEqual([b.events, D.season.view(b.state)], [a.events, D.season.view(a.state)]);
      s = a.state;
      for (let i = 0; i < 4; i += 1) s = run(D, s);
    }
  }
});

test('スピンに数えない：毎朝入れ替えても、1年のスピンは 12・11・4。先頭の操作だけでも、入れ替えなしで契約の終わりに着く', () => {
  const D = loadEngineFast();
  const seen = new Set();
  let swaps = 0;
  const swapFirst = (actions) => actions.find((a) => a.type === 'swap') || actions[0];
  for (let seed = 0; seed < 80; seed += 1) {
    const plays = [first, swapFirst, randomChooser(D, seed)].map((choose) => {
      const spins = new Array(10).fill(0);
      let used = 0;
      const end = play(D, D.season.create({ seed }), {
        choose,
        visit: (s, a) => {
          if (['train', 'qualify', 'run'].includes(a.type)) spins[s.year - 1] += 1;
          if (a.type === 'swap') used += 1;
        },
      });
      assert.equal(end.phase, 'contract');
      end.history.forEach((y, i) => {
        assert.equal(spins[i], y.exempt ? 11 : y.qualifier.passed ? 12 : 4);
        seen.add(spins[i]);
      });
      return { used, races: end.history.filter((y) => y.ran).length };
    });
    assert.equal(plays[0].used, 0);
    assert.ok(plays[1].used <= plays[1].races * 2);
    swaps += plays[1].used;
  }
  assert.equal(seen.size, 3);
  assert.ok(swaps > 500, `${swaps}`);
});
