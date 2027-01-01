'use strict';
// 勧誘の表（docs/api.md 11.5節「勧誘の表（T-648）」、D-057）：view.recruit.grid（部員と候補 × 1〜8区）と、
// Dopa.engine.recruitBoard（来年の並びと、次のおすすめの1人）。
// 見込みと実際の5千契約の比べは `node tests/helpers/advice-odds.js recruit 5000`。ここでは数を減らして回す。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');
const { randomChooser, play, deepFreeze } = require('../helpers/season.js');
const { ADVISED, mean, recruitOdds } = require('../helpers/advice-odds.js');
const { PER_POINT, FIT } = require('../helpers/naive-race.js');

const Dopa = loadEngineFast();
const { season, engine } = Dopa;
const copy = (v) => JSON.parse(JSON.stringify(v));

// 企画書の表を手で写したもの
const KEYS = ['speed', 'stamina', 'mountain', 'rough', 'nerve'];
const PACE_TIMES = { genius: 1.25, early: 0.7, normal: 1, late: 1.8, lazy: 0.4 };
const READ_TIMES = { finished: 0.755, promising: 0.865, steady: 1, upside: 1.27, gamble: 1.1 }; // 見立ての確率 × 倍率
const TIERS = [[0.42, 1.5], [0.24, 3.5], [0.1, 5.5], [0.035, 9], [0.005, 15]]; // 役の確率と、伸びの真ん中（通常モード）
const SUMMER = { speed: 1.3, stamina: 1.6, mountain: 1.4, rough: 1.4, nerve: 1 }; // 夏は、クロカンと高所の倍率の平均。春と秋は自校（1倍）
// 区間のメニュー：効く能力は 1.6倍（1つだけの区間は 1.8倍）、ほかは 0.6倍（0.8倍）
const HITS = ['nerve speed', 'speed stamina', 'speed rough', 'mountain', 'mountain rough', 'speed rough', 'stamina', 'nerve stamina'];
const menuTimes = (no, k) => {
  if (!no) return 1;
  const hits = HITS[no - 1].split(' ');
  return hits.length === 1 ? (hits.includes(k) ? 1.8 : 0.8) : hits.includes(k) ? 1.6 : 0.6;
};
// 能力 v に伸び g を足したあと：80 から上は、伸びが半分。100 で止まる
const raised = (v, g) => Math.min(100, v >= 80 ? v + g / 2 : v + g <= 80 ? v + g : 80 + (v + g - 80) / 2);
const WAKE = 0.128; // 覚醒：4% × 能力2つ ÷ 5 × 8
const TYPES = { '2,3,6': ['speed', 28], '2,7': ['speed stamina', 16], 7: ['stamina', 28], 4: ['mountain', 28], '1,5,8': ['rough nerve', 16] };

const total = (abilities) => mean(KEYS.map((k) => abilities[k]));
const shown = (v) => ({ value: Math.floor(v), rank: Dopa.util.rankOf(v) });
const cells = (fits) => fits.map(shown);
const nowOf = (abilities) => FIT.map((fit) => fit(abilities));

// years 年ぶん、1年に3回ずつ回す。rest 回は休む。no：何区のメニューで（0 はメニューなし）
function grow(abilities, pace, years, rest = 0, no = 0) {
  const now = { ...abilities };
  for (let n = rest; n < years * 3; n += 1) {
    for (const k of KEYS) {
      const times = (n % 3 === 1 ? SUMMER[k] : 1) * menuTimes(no, k) * pace * 1.12;
      now[k] = Math.min(100, now[k] + TIERS.reduce((sum, [prob, growth]) => sum + prob * (raised(now[k], growth * times) - now[k]), 0) + WAKE);
    }
  }
  return now;
}
// 候補の、いまの能力の見込み（見えている総合と、向く区間から分かる型だけ）
function startOf(c) {
  const [names, bonus] = TYPES[c.sections.map((x) => x.no).join()];
  const list = names.split(' ');
  return Object.fromEntries(KEYS.map((k) => [k, c.total - (bonus * list.length) / 5 + (list.includes(k) ? bonus : 0)]));
}
// 区間ごとに、その区間のメニューで育てたときの、その区間の適性
const fitsAfter = (abilities, pace, years, rest) => FIT.map((fit, i) => fit(grow(abilities, pace, years, rest, i + 1)));
// 候補が4年の正月（契約の終わりが先なら、最後の正月）まで育ったときの総合：見込みの正月に適性がいちばん高い区間（素質は見立ての期待値で見る）のメニューで。pace はその人の素質の倍率
function endOf(c, year, pace = READ_TIMES[c.read.key]) {
  const next = fitsAfter(startOf(c), READ_TIMES[c.read.key], year === 10 ? 1 : 2, 0);
  return total(grow(startOf(c), pace, Math.min(4, 11 - year), 0, next.indexOf(Math.max(...next)) + 1));
}
// 見込みの正月（来年。10年目は今年）の人たち [{ id, isNew, fits }]。picks は候補の番号
function teamOf(s, view, picks) {
  const { year, recruit } = view;
  const years = year === 10 ? 1 : 2;
  const stays = s.members.filter((m) => year === 10 || m.grade < 4).map((m) => ({ id: m.id, isNew: false, fits: fitsAfter(m.abilities, PACE_TIMES[m.pace], years, m.rest) }));
  const joined = recruit.candidates.filter((c) => picks.includes(c.index)).map((c) => ({ id: c.id, isNew: true, fits: fitsAfter(startOf(c), READ_TIMES[c.read.key], years, 0) }));
  return [...stays, ...joined];
}
// 全部の並べ方の中の、いちばん小さい秒の合計（だれもいない区間は 0 秒。適性0と同じ）
function leastSec(team) {
  const known = new Map();
  const least = (i, used) => {
    if (i === 8) return 0;
    const key = used * 8 + i;
    if (known.has(key)) return known.get(key);
    let best = team.length < 8 ? least(i + 1, used) : Infinity;
    team.forEach((p, n) => {
      if (!(used & (1 << n))) best = Math.min(best, -PER_POINT[i] * p.fits[i] + least(i + 1, used | (1 << n)));
    });
    known.set(key, best);
    return best;
  };
  return least(0, 0);
}
// 勧誘の春を見て回る（通常モード）
function springs(contracts, visit, ai) {
  for (let seed = 1; seed <= contracts; seed += 1) {
    const choose = ai ? (_, s) => Dopa.sim.choose(s, ai) : randomChooser(Dopa, seed);
    play(Dopa, season.create({ seed }), { choose, visit: (s, action) => s.phase === 'recruit' && visit(s, season.view(s), action) });
  }
}

test('grid：部員9人（4年 → 2年）と候補6人の8区間。いまの数、走る区間、4年かどうか、その区間のメニューで育てたときの来年の見込み（4年は null。最後の年は、今年の正月を全員）が、手で書き直した式と合う', () => {
  const seen = { springs: 0, last: 0, rested: 0, capped: 0, spread: 0, plain: 0 };
  springs(70, (s, view) => {
    const { year, recruit } = view;
    const { grid, sections, candidates } = recruit;
    const isLast = year === 10;
    seen.springs += 1;
    seen.last += isLast;
    assert.equal(grid.isLastYear, isLast);
    const gradeOf = (id) => s.members.find((m) => m.id === id).grade;
    assert.deepEqual(grid.now, sections.map(({ no, runner }) => ({ no, memberId: runner.memberId, value: runner.value, rank: runner.rank, leaves: gradeOf(runner.memberId) === 4 })));
    assert.deepEqual(grid.members.map((m) => [m.memberId, m.grade]), s.members.map((m) => [m.id, m.grade]));
    assert.deepEqual(grid.members.map((m) => m.grade), [4, 4, 4, 3, 3, 3, 2, 2, 2]);
    const team = teamOf(s, view, [0, 1, 2, 3, 4, 5]);
    grid.members.forEach((row, i) => {
      const m = s.members[i];
      seen.rested += m.rest > 0;
      assert.equal(row.leaves, m.grade === 4);
      const at = grid.now.find((x) => x.memberId === m.id);
      assert.equal(row.at, at ? at.no : null);
      assert.deepEqual(row.now, cells(nowOf(m.abilities)));
      if (at) assert.deepEqual(row.now[at.no - 1], { value: at.value, rank: at.rank }, 'いまの段と、走る区間のマスは同じ数');
      const grown = team.find((p) => p.id === m.id);
      seen.capped += Boolean(grown) && grown.fits.some((fit) => fit > 99);
      assert.deepEqual(row.next, isLast || m.grade < 4 ? cells(grown.fits) : null);
    });
    grid.candidates.forEach((row, i) => {
      const c = candidates[i];
      const end = (pace) => endOf(c, year, pace);
      assert.equal(row.index, c.index);
      assert.deepEqual(row.next, cells(team.find((p) => p.id === c.id).fits));
      assert.deepEqual(row.grown, shown(end(READ_TIMES[c.read.key])));
      const odds = {
        finished: [['genius', 10], ['early', 90]], promising: [['genius', 30], ['early', 70]], steady: null,
        upside: [['late', 45], ['normal', 40], ['lazy', 15]], gamble: [['late', 50], ['lazy', 50]],
      }[c.read.key]; // 先頭が当たり。残りがはずれ
      if (!odds) {
        seen.plain += 1;
        return assert.equal(row.spread, null);
      }
      seen.spread += 1;
      const [[hit, percent], ...misses] = odds;
      const miss = misses.reduce((sum, [pace, share]) => sum + share * end(PACE_TIMES[pace]), 0) / (100 - percent);
      return assert.deepEqual(row.spread, { hit: shown(end(PACE_TIMES[hit])), miss: shown(miss), percent });
    });
  });
  assert.ok(seen.springs > 300 && Object.values(seen).every((n) => n > 20), JSON.stringify(seen));
});

test('recruitBoard の next：いまの2・3年（最後の年は全員）と取った候補の、いちばん速い並び。足りない区間だけが「抜け」。down は、4年が抜けて、いまより数が下がる所', () => {
  const seen = { boards: 0, empty: 0, down: 0, isNew: 0, last: 0 };
  springs(35, (s, view) => {
    const { grid } = view.recruit;
    const order = Dopa.rng.stream(s.seed, 'test-order', s.year).shuffle([0, 1, 2, 3, 4, 5]);
    for (let n = 0; n <= 3; n += 1) {
      const picks = order.slice(0, n);
      const { next } = engine.recruitBoard(deepFreeze(s), picks);
      assert.deepEqual(engine.recruitBoard(s, picks.slice().reverse()), engine.recruitBoard(s, picks), '順は問わない');
      const team = teamOf(s, view, picks);
      const runners = next.map((x) => team.find((p) => p.id === x.id));
      assert.deepEqual(next.map((x) => x.no), [1, 2, 3, 4, 5, 6, 7, 8]);
      assert.equal(runners.filter(Boolean).length, Math.min(8, team.length));
      assert.equal(new Set(runners.filter(Boolean)).size, Math.min(8, team.length));
      const sec = runners.reduce((sum, p, i) => sum + (p ? -PER_POINT[i] * p.fits[i] : 0), 0);
      assert.ok(Math.abs(sec - leastSec(team)) < 1e-6);
      next.forEach((x, i) => {
        if (!runners[i]) {
          seen.empty += 1;
          return assert.deepEqual(x, { no: i + 1, id: null, isNew: false, value: null, rank: null, down: false });
        }
        const cell = shown(runners[i].fits[i]);
        const down = !grid.isLastYear && grid.now[i].leaves && cell.value < grid.now[i].value;
        seen.down += down;
        seen.isNew += runners[i].isNew;
        // 表のマスと同じ数
        const row = runners[i].isNew ? grid.candidates[view.recruit.candidates.findIndex((c) => c.id === x.id)] : grid.members.find((m) => m.memberId === x.id);
        assert.deepEqual(row.next[i], cell);
        return assert.deepEqual(x, { no: i + 1, id: runners[i].id, isNew: runners[i].isNew, ...cell, down });
      });
      seen.boards += 1;
      seen.last += grid.isLastYear;
    }
  });
  assert.ok(Object.values(seen).every((n) => n > 50), JSON.stringify(seen));
});

test('手で追える例：人が足りないときの「抜け」は、係数の小さい区間から。取るたびに1つずつ埋まる', () => {
  const s = copy(season.create({ seed: 1 }));
  for (const m of s.members) Object.assign(m, { pace: 'normal', rest: 0, abilities: Object.fromEntries(KEYS.map((k) => [k, 30])) });
  const emptyOf = (picks) => engine.recruitBoard(s, picks).next.filter((x) => x.id === null).map((x) => x.no);
  assert.equal(emptyOf([]).length, 2);
  assert.ok(emptyOf([]).includes(1), '1区（係数 1.0）は、いちばん先に空く');
  assert.ok(emptyOf([]).every((no) => [1, 3, 6].includes(no)));
  assert.deepEqual([emptyOf([0]).length, emptyOf([0, 1]).length, emptyOf([0, 1, 2]).length], [1, 0, 0]);
});

test('おすすめ：足すと合計の秒がいちばん縮む候補（同じなら、4年の正月の見込みが高いほう）。理由は、足す前と後の表の数で確かめられる', () => {
  const seen = { asked: 0, invisible: 0 };
  const no = (list, test_) => list.filter(test_).map((x) => x.no);
  springs(35, (s, view, action) => {
    const { candidates, grid } = view.recruit;
    const picks = [];
    for (let n = 0; n < 3; n += 1) {
      const { next, suggest } = engine.recruitBoard(s, picks);
      const least = leastSec(teamOf(s, view, picks));
      const rows = candidates.filter((c) => !picks.includes(c.index)).map((c) => ({
        c, end: endOf(c, view.year), gain: least - leastSec(teamOf(s, view, [...picks, c.index])),
      }));
      const after = engine.recruitBoard(s, [...picks, suggest.index]).next;
      const mine = rows.find((r) => r.c.index === suggest.index);
      const { key, section } = suggest.reason;
      seen.asked += 1;
      seen[key] = (seen[key] || 0) + 1;
      if (section) {
        assert.ok(rows.every((r) => r.gain < mine.gain + 1e-6), 'いちばん縮む');
        assert.ok(rows.every((r) => Math.abs(r.gain - mine.gain) > 1e-6 || r.end <= mine.end + 1e-9));
        assert.equal(suggest.sec, Math.round(mine.gain));
        assert.ok(suggest.sec > 0);
        const { name, short } = view.recruit.sections[section.no - 1];
        assert.deepEqual(section, { no: section.no, name, short });
        const i = section.no - 1;
        const isBetter = (x, k) => x.id !== null && (next[k].id === null || x.value > next[k].value);
        assert.ok(isBetter(after[i], i), '理由の区間は、表の数がよくなる');
        assert.equal(key, next[i].id === null ? 'empty' : next[i].down ? 'leave' : 'faster');
        if (key === 'leave') assert.ok(grid.now[i].leaves && next[i].value < grid.now[i].value);
        // その人が走る区間がよくなるなら、そこ。ならないときだけ、前の走者が動いてよくなった所
        const own = after.findIndex((x) => x.id === mine.c.id);
        assert.ok(own >= 0);
        if (isBetter(after[own], own)) assert.equal(i, own);
        else {
          seen.moved = (seen.moved || 0) + 1;
          const filled = no(after, (x, k) => x.id !== null && next[k].id === null);
          if (filled.length) assert.deepEqual([section.no], filled);
        }
      } else {
        assert.equal(key, grid.isLastYear ? 'bench' : 'grow');
        assert.equal(suggest.sec, 0);
        assert.ok(n === 2 || grid.isLastYear, '「抜け」があるうちは、だれを足しても縮む');
        // だれを足しても、表の数がよくならない（めったにないが、1秒か2秒だけ縮むことはある）
        const top = Math.max(...rows.map((r) => r.gain));
        assert.ok(top < 3, `${top}`);
        seen.invisible += top > 1e-6;
        assert.ok(rows.every((r) => r.end <= mine.end + 1e-9), '4年の正月の見込みが、いちばん高い');
        const grownOf = (index) => grid.candidates.find((c) => c.index === index).grown.value;
        assert.ok(rows.every((r) => grownOf(r.c.index) <= grownOf(suggest.index)), '表に見えている数でも、いちばん高い');
        seen.runs = (seen.runs || 0) + after.some((x) => x.id === mine.c.id);
      }
      picks.push(suggest.index);
    }
    assert.equal(engine.recruitBoard(s, picks).suggest, null);
    assert.deepEqual(action.picks, picks, '自動プレイの advised は、おすすめを3回');
  }, ADVISED);
  for (const key of ['empty', 'leave', 'faster', 'grow', 'bench', 'moved']) assert.ok(seen[key] > 15, `${key} ${JSON.stringify(seen)}`);
  assert.ok(seen.asked > 700, JSON.stringify(seen));
});

test('recruitBoard：state を変えない。勧誘の局面でないとき・知らない番号・重なり・4人・配列でないものは例外', () => {
  const s = deepFreeze(season.create({ seed: 5 }));
  const before = JSON.stringify(s);
  engine.recruitBoard(s, [1, 2]);
  assert.equal(JSON.stringify(s), before);
  for (const picks of [undefined, null, 1, 'x', [6], [-1], ['0'], [0, 0], [0, 1, 2, 3], [null], new Array(1)]) assert.throws(() => engine.recruitBoard(s, picks), /おかしな候補の番号/);
  const trained = season.apply(s, { type: 'recruit', picks: [0, 1, 2] }).state;
  assert.throws(() => engine.recruitBoard(trained, []), /勧誘の局面ではない/);
});

test('漏れない：候補の5つの能力と素質だけを替えても（総合の見える数は同じ）、表・来年の並び・おすすめ・自動プレイが1文字も変わらない', () => {
  const paces = Object.keys(PACE_TIMES);
  const all = (s) => JSON.stringify([season.view(s), engine.recruitBoard(s, []), engine.recruitBoard(s, [3]), engine.recruitBoard(s, [4, 1]), engine.recruitBoard(s, [0, 2, 5]), Dopa.sim.choose(s, ADVISED)]);
  const seen = { springs: 0, moved: 0 };
  springs(24, (s) => {
    seen.springs += 1;
    const want = all(s);
    const change = (edit) => {
      const other = copy(s);
      other.candidates.forEach(edit);
      return other;
    };
    [1, 2, 3, 4].forEach((n) => {
      const other = change((c, i) => {
        const base = Math.floor(Dopa.member.total(c)) + [0.02, 0.35, 0.7, 0.98][(n + i) % 4]; // 見えない小数も替える
        const values = [n, -2 * n, 7, n - 7, 0];
        KEYS.forEach((k, j) => (c.abilities[k] = base + values[(j + i) % 5]));
        c.pace = paces[(paces.indexOf(c.pace) + n) % 5];
      });
      assert.equal(all(deepFreeze(other)), want);
    });
    // 見えている総合が替われば、表も変わる（比べ方に意味がある）
    const strong = change((c) => KEYS.forEach((k) => (c.abilities[k] = Math.min(100, c.abilities[k] + 10))));
    seen.moved += JSON.stringify(season.view(strong).recruit.grid) !== JSON.stringify(season.view(s).recruit.grid);
  });
  assert.ok(seen.springs > 150 && seen.moved === seen.springs, JSON.stringify(seen));
});

test('見込みが当たる：来年の適性・4年の正月の総合・賭けの当たりとはずれが、320契約の平均と ±10% 以内。当たる割合も、見せた確率のとおり', () => {
  const groups = {};
  const luck = [];
  recruitOdds(Dopa, 1, 320, (row) => {
    for (const name of [row.kind, `${row.kind}${row.year}`]) (groups[name] = groups[name] || []).push(row);
    if (row.percent) luck.push((row.kind === 'hit' ? 100 : 0) - row.percent);
  });
  for (const [name, rows] of Object.entries(groups)) {
    const [expected, actual] = ['expected', 'actual'].map((key) => mean(rows.map((r) => r[key])));
    assert.ok(rows.length > 30 && Math.abs(expected - actual) <= actual * 0.1, `${name} ${rows.length}件 見込み${expected} 実際${actual}`);
  }
  assert.equal(Object.keys(groups).length, 44);
  assert.ok(luck.length > 1000 && Math.abs(mean(luck)) < 5, `${luck.length} ${mean(luck)}`);
});
