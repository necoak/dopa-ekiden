'use strict';
// 得意な天候（docs/api.md 11.5節「得意な天候」、D-062・D-065）と、去年の区間（同「去年の区間」、D-063）。
// 悔いの1区間・朝のすすめ・声の札の見込み・swap.fits に入ることは、race-regret・race-advice・race-call・race-swap の答え合わせ（naive-race.js）が見る。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');
const { step, randomChooser, play, at, force } = require('../helpers/season.js');

const Dopa = loadEngineFast();
const { season, member } = Dopa;
const copy = (v) => JSON.parse(JSON.stringify(v));
const VIEWS = {
  rain: { key: 'rain', label: '雨に強い', mark: '雨' }, snow: { key: 'snow', label: '雪に強い', mark: '雪' },
  hot: { key: 'hot', label: '暑さに強い', mark: '暑' }, cold: { key: 'cold', label: '寒さに強い', mark: '寒' },
};
// 天候が決まっているエンジン
const weatherEngine = (key, change = () => {}) => {
  const D = loadEngineFast();
  force.weather(D, key);
  change(D);
  return D;
};
// 契約をでたらめに遊び、本番の局面の state を全部見る
function walkRaces(D, seeds, visit) {
  for (let seed = 0; seed < seeds; seed += 1) {
    play(D, D.season.create({ seed }), { choose: randomChooser(D, seed), visit: (_, action, { state }) => state.phase === 'race' && visit(state, D.season.view(state)) });
  }
}

test('決まり方：1人に1つか、なし。4つの天候となしが 20% ずつ（±2pt）。隣の id や seed と、似ない', () => {
  const counts = {};
  const pairs = { id: 0, seed: 0 };
  const n = 20000;
  for (let i = 0; i < n; i += 1) {
    const [seed, no] = [Math.floor(i / 33), (i % 33) + 1];
    const of = (x, y) => member.likeOf(x, `m${String(y).padStart(3, '0')}`);
    const like = of(seed, no);
    counts[like] = (counts[like] || 0) + 1;
    pairs.id += like === of(seed, no + 1);
    pairs.seed += like === of(seed + 1, no);
  }
  assert.deepEqual(Object.keys(counts).sort(), ['cold', 'hot', 'null', 'rain', 'snow']);
  for (const [key, count] of Object.entries(counts)) assert.ok(Math.abs(count / n - 0.2) < 0.02, `${key} ${count}`);
  for (const count of Object.values(pairs)) assert.ok(Math.abs(count / n - 0.2) < 0.02, JSON.stringify(pairs));
});

test('候補のときと、入部したあと、卒業までで同じ。能力・素質・見立て・型を替えても同じ。state には、大会のあいだの写ししか持たない', () => {
  const known = new Map();
  const seen = { kept: 0, graduates: 0, none: 0 };
  for (let seed = 0; seed < 25; seed += 1) {
    known.clear();
    play(Dopa, season.create({ seed }), {
      choose: randomChooser(Dopa, seed),
      visit: (s, action, { state, events }) => {
        const view = season.view(state);
        const people = [...view.members, ...(view.recruit ? view.recruit.candidates : []), ...events.filter((e) => e.type === 'joined').flatMap((e) => e.members), ...(view.result ? view.result.graduates : [])];
        for (const { id, like } of people) {
          const key = like && like.key;
          assert.deepEqual(like, key && VIEWS[key]);
          if (known.has(id)) assert.equal(key, known.get(id));
          seen.kept += known.has(id);
          seen.none += key === null;
          known.set(id, key);
        }
        seen.graduates += view.result ? view.result.graduates.length : 0;
        const { day, ...rest } = state;
        assert.ok(!/like/i.test(JSON.stringify(rest)));
        if (day) assert.deepEqual(day.likes, Object.fromEntries(state.members.map((m) => [m.id, member.likeOf(seed, m.id)])));
        if (state.phase !== 'recruit') return;
        const other = copy(state);
        for (const m of [...other.members, ...other.candidates]) Object.assign(m, { type: 'rough', read: 'gamble', pace: 'lazy', abilities: member.perAbility(() => 33) });
        const likes = (v) => [...v.members, ...v.recruit.candidates].map((m) => m.like);
        assert.deepEqual(likes(season.view(other)), likes(view));
      },
    });
  }
  assert.ok(Object.values(seen).every((n) => n > 50), JSON.stringify(seen));
});

test('その天候の日に走ると、どの区間でも、ちょうど60秒速い。ほかの日・ほかの人・役・アクシデントは変わらない。Run の like は、その日だけ', () => {
  const sections = new Set();
  const seen = { liked: 0, other: 0, none: 0 };
  for (const weather of ['sunny', 'cold', 'hot', 'rain', 'snow']) {
    const D = weatherEngine(weather);
    walkRaces(D, 12, (s, { race }) => {
      const without = { ...s, day: { ...s.day, likes: Object.fromEntries(Object.keys(s.day.likes).map((id) => [id, null])) } };
      const plain = D.season.view(without).race;
      assert.deepEqual(race.accidents, plain.accidents);
      race.runs.forEach((run, i) => {
        const like = member.likeOf(s.seed, run.memberId);
        const isDay = like === weather;
        assert.deepEqual(run.like, isDay ? { key: like, label: VIEWS[like].label, sec: 60 } : null);
        assert.equal(plain.runs[i].time - run.time, isDay ? 60 : 0);
        for (const key of ['tier', 'tierSec', 'accident', 'callSec']) assert.deepEqual(run[key], plain.runs[i][key]);
        seen[isDay ? 'liked' : like ? 'other' : 'none'] += 1;
        if (isDay) sections.add(run.section);
      });
    });
  }
  assert.equal(sections.size, 8);
  assert.ok(Object.values(seen).every((n) => n > 500), JSON.stringify(seen));
});

test('ライバルの走者も、同じ割合で得意な天候を持ち、その日はちょうど60秒速い。ほかの抽選は動かず、だれが得意かは、どこにも出ない', () => {
  const zero = loadEngineFast();
  zero.config.race.likes.sec = 0;
  const counts = { rain: 0, snow: 0, hot: 0, cold: 0, null: 0 };
  let same = 0; // 1つの学校の、となりの区間どうしが同じ
  let n = 0;
  for (let seed = 0; seed < 1000; seed += 1) {
    const weather = { out: ['sunny', 'cold', 'hot', 'rain', 'snow'][seed % 5], back: ['snow', 'rain', 'sunny', 'hot', 'cold'][seed % 5] };
    const [rivals, plain] = [Dopa, zero].map((D) => D.race.drawRivals(seed, 1 + (seed % 4), weather));
    rivals.forEach((r, k) => {
      const faster = r.likes.map((like, i) => (like === (i < 4 ? weather.out : weather.back) ? 60 : 0));
      assert.deepEqual({ ...plain[k], times: plain[k].times.map((t, i) => t - faster[i]) }, r);
      r.likes.forEach((like, i) => {
        counts[like] += 1;
        n += 1;
        same += i > 0 && like === r.likes[i - 1];
      });
    });
  }
  for (const [key, count] of Object.entries(counts)) assert.ok(Math.abs(count / n - 0.2) < 0.005, `${key} ${count / n}`);
  assert.ok(Math.abs((same * 8) / (n * 7) - 0.2) < 0.01, '区間ごとに別に引く');
  // 大会の中の値にも残さない（view・イベントは、ここからしか作られない）
  const s = play(Dopa, season.create({ seed: 3 }), { choose: randomChooser(Dopa, 3), until: (x) => x.phase === 'race' });
  assert.deepEqual(Object.keys(s.day.rivals[0]), ['name', 'times', 'accidents']);
});

test('ほかの抽選は1つも動かない：効く秒を0にしたエンジンと、だれにも付かないエンジンで、契約がまるごと同じ（印のほかは）', () => {
  const zero = loadEngineFast();
  zero.config.race.likes.sec = 0;
  const nobody = loadEngineFast();
  nobody.config.race.likes.kinds.forEach((k) => (k.share = 0));
  const strip = (v) => JSON.stringify(v, (key, value) => (['like', 'likes', 'lit'].includes(key) ? undefined : value));
  for (let seed = 0; seed < 20; seed += 1) {
    const logs = [zero, nobody].map((D) => {
      const log = [];
      play(D, D.season.create({ seed }), { choose: randomChooser(D, seed), visit: (_, action, { state, events }) => log.push(strip([action, state, events, D.season.view(state)])) });
      return log;
    });
    assert.deepEqual(logs[0], logs[1], `シード${seed}`);
  }
});

test('天候が決まるまでは入らない：区間エントリーの並び・見込み・戦力の表・勧誘の表・練習の見込みは、だれが何を得意でも同じ。変わるのは印（like・lit）だけ', () => {
  const D = loadEngineFast();
  D.config.race.likes.sec = 500;
  D.config.race.likes.kinds.reverse();
  const strip = (v) => JSON.stringify(v, (key, value) => (['like', 'lit'].includes(key) ? undefined : value));
  const seen = {};
  for (let seed = 0; seed < 25; seed += 1) {
    play(Dopa, season.create({ seed }), {
      choose: randomChooser(Dopa, seed),
      visit: (s) => {
        if (['race', 'result', 'review'].includes(s.phase)) return;
        assert.equal(strip(D.season.view(s)), strip(season.view(s)));
        if (s.phase === 'recruit') assert.equal(JSON.stringify(D.season.recruitBoard(s, [1])), JSON.stringify(season.recruitBoard(s, [1])));
        seen[s.phase] = (seen[s.phase] || 0) + 1;
      },
    });
  }
  assert.ok(['recruit', 'train', 'qualifier', 'entry'].every((key) => seen[key] > 20), JSON.stringify(seen));
});

test('区間エントリーの lit：走れる部員のうち、得意な天候が、予報のどちらかの日に30%以上の人（一覧の順）', () => {
  const seen = { entries: 0, lit: 0, unlit: 0, edge: 0, injured: 0 };
  for (let seed = 0; seed < 70; seed += 1) {
    play(Dopa, season.create({ seed }), {
      choose: randomChooser(Dopa, seed),
      visit: (_, action, { state }) => {
        if (state.phase !== 'entry') return;
        const { members, entry } = season.view(state);
        const { out, back } = entry.forecast;
        const percentOf = (key) => Math.max(...[...out.odds, ...back.odds].filter((o) => o.key === key).map((o) => o.percent), 0);
        const want = members.filter((m) => m.canRun && m.like && percentOf(m.like.key) >= 30).map((m) => m.id);
        assert.deepEqual(entry.lit, want);
        seen.entries += 1;
        seen.lit += want.length;
        seen.unlit += members.filter((m) => m.like && !want.includes(m.id)).length;
        seen.edge += members.some((m) => m.like && percentOf(m.like.key) === 25);
        seen.injured += members.some((m) => !m.canRun && m.like && percentOf(m.like.key) >= 30);
      },
    });
  }
  assert.ok(seen.entries > 200 && Object.values(seen).every((n) => n > 5), JSON.stringify(seen));
});

test('朝の2択：理由が得意な天候のとき、入る人の印が付き、替えて走ると、その人は印のとおり60秒速い。出ていく人は、その天候を得意でない', () => {
  let taken = 0;
  for (const weather of ['rain', 'snow', 'hot', 'cold']) {
    const D = weatherEngine(weather);
    for (let seed = 1; seed <= 40; seed += 1) {
      play(D, D.season.create({ seed }), {
        choose: (_, s) => D.sim.choose(s, { recruit: 'advised', place: 'advised', menu: 'advised', lineup: 'advised', call: 'none', swap: 'none' }),
        visit: (s) => {
          const advice = s.phase === 'race' && D.season.view(s).race.advice;
          if (!advice || advice.reason.key !== 'like') return;
          assert.deepEqual(advice.like, VIEWS[weather]);
          assert.notEqual(member.likeOf(s.seed, advice.out.id), weather);
          let swapped = step(D, s, { type: 'swap', section: advice.section, memberId: advice.in.id }).state;
          while (swapped.day.calls.length < advice.section) swapped = step(D, swapped, { type: 'run', call: null }).state;
          const run = D.season.view(swapped).race.runs.at(-1);
          assert.deepEqual([run.memberId, run.like], [advice.in.id, { key: weather, label: VIEWS[weather].label, sec: 60 }]);
          taken += 1;
        },
      });
    }
  }
  assert.ok(taken > 50, `${taken}`);
});

test('去年の区間：去年走った人は区間と区間順位、控えだった人は ran: false。1年生・1年目・正月を走っていない年の翌年は null', () => {
  const seen = { ran: 0, bench: 0, rookie: 0, first: 0, failed: 0, prize: 0, review: 0 };
  for (let seed = 0; seed < 50; seed += 1) {
    let runs = null; // 去年の race.runs
    let now = null; // 今年の。契約の更新を送ると「去年」になる（更新の画面では、まだ去年のまま）
    play(Dopa, season.create({ seed }), {
      choose: randomChooser(Dopa, seed),
      visit: (s, action, { state }) => {
        if (s.phase === 'result') now = season.view(s).race.runs;
        if (s.phase === 'review') [runs, now] = [now, null];
        if (state.phase === 'review') seen.review += Boolean(now && runs);
        if (state.phase === 'contract') return;
        const view = season.view(state);
        const people = [...view.members, ...(view.result ? view.result.graduates : [])];
        for (const m of people) {
          if (state.year === 1 || !runs || m.grade === 1) {
            assert.equal(m.last, null);
            seen[state.year === 1 ? 'first' : !runs ? 'failed' : 'rookie'] += 1;
            continue;
          }
          const run = runs.find((r) => r.memberId === m.id);
          if (!run) {
            assert.deepEqual(m.last, { ran: false });
            seen.bench += 1;
            continue;
          }
          const { no, name, short } = Dopa.race.viewSections()[run.section - 1];
          assert.deepEqual(m.last, { ran: true, section: { no, name, short }, rank: run.sectionRank });
          seen.ran += 1;
          seen.prize += run.isPrize;
        }
      },
    });
  }
  assert.ok(Object.values(seen).every((n) => n > 30), JSON.stringify(seen));
});

test('去年の区間順位は保存に入り、往復で同じ。順位のない年（版4 から読んだもの）は、区間だけで rank は null', () => {
  let s = null;
  for (let seed = 1; !s; seed += 1) {
    const spring = play(Dopa, season.create({ seed }), { choose: randomChooser(Dopa, seed), until: (x) => x.phase === 'contract' || at('recruit', 2)(x) });
    if (spring.phase === 'recruit' && spring.lastLineup) s = spring;
  }
  const back = (run) => Dopa.save.unpack(Dopa.save.pack({ profile: Dopa.save.emptyProfile(), run }));
  assert.deepEqual(back(s).run, s);
  const old = { ...s, lastRanks: null };
  assert.deepEqual([back(old).broken, back(old).run], [false, old]);
  const lasts = (x) => season.view(x).members.map((m) => m.last);
  assert.deepEqual(lasts(old), lasts(s).map((l) => (l.ran ? { ...l, rank: null } : l)));
  // 並びのない年に、順位だけがあるのはおかしい
  assert.equal(back({ ...s, lastLineup: null }).run, null);
});
