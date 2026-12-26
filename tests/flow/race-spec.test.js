'use strict';
// 予選会と大会を、企画書の文から確かめる（持ち主：qa。T-102 の検証で足した）。
//
// 期待値は docs/game-design.md 5節（本番のスピン・当日の出来）、声の札は docs/backlog.md T-649 の表の「直しの案」と docs/api.md 11.5節（D-065。企画書5節は PO がこのあと直す）、6節（区間の表・ライバル・予選会・
// 繰り上げ・おまかせ・悔いの1区間）、docs/api.md 1・7節から写した数と式。config.js の値は期待値に使わない。
// 部員の乱数も Dopa.rng でなく、このファイルの中の乱数で作る。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast, loadEngineEven } = require('../helpers/engine.js');

const Dopa = loadEngineFast();
const { race } = Dopa;
// ライバルのタイムの式を見る所は、強さ合わせの手（paceSec。値は動く）を外したエンジンで。手そのものは call-spec.test.js
const even = loadEngineEven().race;
const plain = (v) => structuredClone(v);

const KEYS = ['speed', 'stamina', 'mountain', 'rough', 'nerve'];
const CARDS = ['push', 'calm', 'water', 'cheer', 'front', 'secret', 'zone'];
const CALLS = [null, ...CARDS];
const TIERS = ['ブレーキ', '粘り', '好走', '快走', '激走'];
const TIER_SEC = [90, 20, 0, -30, -60];

// 企画書6節の区間の表：[基準のタイム, 係数, 適性]
const SECTIONS = [
  [3750, 1.0, (a) => a.nerve * 0.6 + a.speed * 0.4],
  [4080, 2.5, (a) => (a.speed + a.stamina) / 2],
  [3690, 1.5, (a) => a.speed * 0.6 + a.rough * 0.4],
  [4350, 4.0, (a) => a.mountain],
  [3600, 2.5, (a) => (a.mountain + a.rough) / 2],
  [3780, 1.5, (a) => a.speed * 0.6 + a.rough * 0.4],
  [4380, 2.5, (a) => a.stamina],
  [4140, 2.0, (a) => (a.nerve + a.stamina) / 2],
];
const BASE = SECTIONS.map((s) => s[0]);
const RECORDS = [3660, 3945, 3585, 4170, 3465, 3675, 4245, 4020]; // 記録の最初の値の表

// 役の重み（悪い順）。本番力はブレーキだけ（0 より小さくしない）。声の札は、重みに掛ける（前に付けは、ブレーキと粘りの重みを好走へ移してから）。このファイルは晴れの日だけ
const CARD_TIMES = {
  push: [8, 0.6, 1, 4, 4], calm: [0, 0.5, 1, 0.7, 0.7], water: [0.5, 0.6, 1, 1.2, 1.2], cheer: [1, 1, 1, 2.5, 2.5],
  front: [0, 0, 1, 1.4, 1.4], secret: [0, 0, 0, 1, 1], zone: [0, 0, 0, 0, 1],
};
function weights(nerve, call) {
  let w = [5 * Math.max(0, 3.5 - (nerve / 100) * 5), 25, 45, 21, 4];
  if (call === 'front') w = [0, 0, w[0] + w[1] + w[2], w[3], w[4]];
  return call === null ? w : w.map((x, i) => x * CARD_TIMES[call][i]);
}
function tierOf(form, nerve, call) {
  const w = weights(nerve, call);
  const sum = w.reduce((a, b) => a + b, 0);
  let edge = 0;
  for (let i = 0; i < 5; i += 1) {
    edge += w[i];
    if (form < edge / sum) return i;
  }
  return 4;
}
const timeOf = (s, m, form, call) =>
  Math.round(BASE[s] - SECTIONS[s][1] * (SECTIONS[s][2](m.abilities) - 50) + TIER_SEC[tierOf(form, m.abilities.nerve, call)]);

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const avg = (xs) => sum(xs) / xs.length;
const sd = (xs) => {
  const m = avg(xs);
  return Math.sqrt(avg(xs.map((x) => (x - m) ** 2)));
};
const near = (got, want, tol, label) => assert.ok(Math.abs(got - want) <= tol, `${label}：${got}（企画書からの値 ${want} ± ${tol}）`);

// テスト側の乱数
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
  id: `q${String(no).padStart(3, '0')}`,
  name: `部員 ${no}`,
  grade: 4 - Math.floor((no - 1) / 3),
  type: 'sprint',
  pace: 'normal',
  abilities: typeof abilities === 'number' ? Object.fromEntries(KEYS.map((k) => [k, abilities])) : abilities,
  delta: {},
  rest,
  prizes: [],
});
// 12人。故障は0〜4人（秋の故障の上限）
function makeTeam(rnd, draw = () => 1 + rnd() * 99) {
  const hurt = new Set(rnd.shuffle([...Array(12).keys()]).slice(0, rnd.int(5)));
  return [...Array(12).keys()].map((i) => person(i + 1, Object.fromEntries(KEYS.map((k) => [k, draw()])), hurt.has(i) ? 1 : 0));
}
function makePlan(rnd, members) {
  const lineup = rnd.shuffle(members.filter((m) => m.rest === 0).map((m) => m.id)).slice(0, 8);
  // 声の札は毎区間（8区間の0〜8区間で声をかける。札はどれでも）
  const calls = new Array(8).fill(null);
  for (const i of rnd.shuffle([...Array(8).keys()]).slice(0, rnd.int(9))) calls[i] = rnd.pick(CARDS);
  return { lineup, calls };
}
function runAll(day, members, calls) {
  const events = [];
  for (let i = 0; i < 8; i += 1) {
    const out = race.run(day, members, calls[i]);
    day = out.day;
    events.push(plain(out.events));
  }
  return { day, events };
}
const byId = (members) => new Map(members.map((m) => [m.id, m]));
// 2日とも晴れしかない予報（企画書6節：予報に雪がなければ、「雪なら転倒」は出ない）
const SUNNY = { out: { odds: [{ key: 'sunny', percent: 100 }] }, back: { odds: [{ key: 'sunny', percent: 100 }] } };
const rankOf = (mine, others) => 1 + others.filter((t) => t < mine).length; // 同じ秒なら自分が上

test('qa 5節：役の確率の境目が、本番力と声の札の重みのとおり。「札の数（直しの案）」の表を perform で再現する', () => {
  for (const nerve of [1, 30, 50, 60, 69, 70, 90, 100]) {
    for (const call of CALLS) {
      const w = weights(nerve, call);
      let edge = 0;
      for (let i = 0; i < 5; i += 1) {
        const low = edge / sum(w);
        edge += w[i];
        const high = edge / sum(w);
        if (w[i] === 0) continue;
        for (const form of [low + 1e-9, high - 1e-9]) {
          assert.equal(Dopa.slot.raceTier(form, nerve, call, undefined, 'sunny').label, TIERS[i], `本番力${nerve} ${call} 出来${form}`);
        }
      }
    }
  }
  // docs/api.md 11.5節「札の数」：声なしの平均の秒（4区・山50なら、タイム−基準＝役の秒数）と、札ごとの声なしとの差（本番力 30・50・70・90。晴れ）
  // 表の「前に付け」の本番力30 は −17 だが、「ブレーキと粘りの分は好走へ」の式で数えると −15.6（−17 は、ブレーキの分を好走へ移さない数え方）。文の決まりのほうを正にする
  const NONE = [5.0, 0.8, -3.9, -3.9];
  const DIFF = {
    push: [12, 1, -16, -16], calm: [-10, -6, -1, -1], water: [-8, -6, -4, -4], cheer: [-10, -10, -9, -9],
    front: [-15.6, -12, -8, -8], secret: [-40, -36, -31, -31], zone: [-65, -61, -56, -56],
  };
  const section = Dopa.config.race.sections[3];
  const n = 20000;
  [30, 50, 70, 90].forEach((nerve, k) => {
    const m = person(1, { speed: 0, stamina: 0, mountain: 50, rough: 0, nerve });
    const mean = (call) => avg([...Array(n).keys()].map((i) => race.perform(section, m, (i + 0.5) / n, call).time - 4350));
    const none = mean(null);
    near(none, NONE[k], 0.1, `本番力${nerve} 声なし`);
    for (const card of CARDS) near(mean(card) - none, DIFF[card][k], 0.7, `本番力${nerve} ${card}`);
  });
});

// 企画書6節・D-052：襷が途切れるのは復路だけ。往路で先頭から10分（600秒）以上おくれた校は、5区を先頭の10分後に出る。
// 5→6・6→7・7→8区の中継所では、先頭が通ってから20分（1200秒）たっても来ない校の次の走者が、先に出る。
// all は [自分, ...ライバル] の区間の秒、n は走り終えた区間の数 → 自分の襷が途切れた区間の番号
function backLost(all, n) {
  if (n < 5) return [];
  const out = all.map((t) => sum(t.slice(0, 4)));
  const winner = Math.min(...out);
  let clock = out.map((o) => Math.min(o, winner + 600));
  const lost = [];
  for (let section = 5; section <= Math.min(n, 7); section += 1) {
    const come = clock.map((c, k) => c + all[k][section - 1]);
    const shut = Math.min(...come) + 1200;
    if (come[0] >= shut) lost.push(section + 1);
    clock = come.map((c) => Math.min(c, shut));
  }
  return lost;
}

test('qa 6節：ランダムな300大会で、区間のタイム・順位・前後の秒差・往路復路・区間賞・区間新・繰り上げが、企画書の式と合う', () => {
  const rnd = random(1020);
  const covered = new Set();
  const seen = { record: 0, prizeNoRecord: 0, handoff: 0, seeded: 0, notSeeded: 0 };
  for (let seed = 0; seed < 300; seed += 1) {
    const level = 20 + rnd() * 75;
    const members = makeTeam(rnd, () => Math.min(100, Math.max(1, level + (rnd() - 0.5) * 40)));
    const { lineup, calls } = makePlan(rnd, members);
    const records = RECORDS.map((r) => (rnd() < 0.5 ? null : r + rnd.int(600) - 100));
    const start = race.start({ seed, year: 1 + (seed % 4), members, lineup, records });
    const rivals = plain(start.rivals);
    const { day, events } = runAll(start, members, calls);
    const map = byId(members);
    const times = lineup.map((id, s) => timeOf(s, map.get(id), start.forms[id], calls[s]));
    const view = plain(race.viewRace(day, members, '自分大学'));
    const lost = [];
    view.runs.forEach((run, s) => {
      const tier = tierOf(start.forms[lineup[s]], map.get(lineup[s]).abilities.nerve, calls[s]);
      covered.add(`${s} ${calls[s]}`);
      const mine = sum(times.slice(0, s + 1));
      const others = rivals.map((r) => sum(r.times.slice(0, s + 1)));
      const sectionRank = rankOf(times[s], rivals.map((r) => r.times[s]));
      const record = records[s] || RECORDS[s];
      const gap = Math.max(0, mine - Math.min(...others));
      const want = {
        section: s + 1, memberId: lineup[s], name: map.get(lineup[s]).name, grade: map.get(lineup[s]).grade, call: calls[s],
        // 声をかけたので、声なしより何秒変わったか（T-641 の5。負が速い）。声なしなら null
        callSec: calls[s] === null ? null : times[s] - timeOf(s, map.get(lineup[s]), start.forms[lineup[s]], null),
        tier: run.tier, tierLabel: TIERS[tier], tierSec: TIER_SEC[tier], time: times[s], sectionRank,
        isPrize: sectionRank === 1, isRecord: sectionRank === 1 && times[s] < record,
        rankAfter: rankOf(mine, others), gapAfter: gap,
        weather: 'sunny', accident: null, // このファイルは晴れの日。天候とアクシデントは stage2-spec.test.js
        like: null, // 晴れの日は、得意な天候で速くならない（T-651。天候の日は like-spec.test.js）
      };
      assert.deepEqual(run, want, `シード${seed} ${s + 1}区`);
      assert.equal(events[s][0].type, 'sectionRun');
      assert.deepEqual(events[s][0].run, want);
      assert.equal(events[s].some((e) => e.type === 'sectionRecord'), want.isRecord);
      if (want.isRecord) seen.record += 1;
      if (want.isPrize && !want.isRecord) seen.prizeNoRecord += 1;
      const late = backLost([times, ...rivals.map((r) => r.times)], s + 1).includes(s + 2);
      if (late) lost.push(s + 2);
      assert.equal(events[s].some((e) => e.type === 'handoffLost'), late, `シード${seed} ${s + 1}区のあとの襷`);
    });
    seen.handoff += lost.length;
    assert.deepEqual(view.handoffsLost, lost);

    // 順位表：秒の小さい順。同じ秒なら自分、ライバルどうしは力の弱い順（一覧の順）
    const table = [{ name: '自分大学', total: sum(times), order: -1 }, ...rivals.map((r, i) => ({ name: r.name, total: sum(r.times), order: i }))];
    table.sort((a, b) => a.total - b.total || a.order - b.order);
    assert.deepEqual(view.standings, table.map((t, i) => ({ rank: i + 1, name: t.name, isMine: t.order < 0, total: t.total, gapSec: t.total - table[0].total })));
    const at = table.findIndex((t) => t.order < 0);
    const next = (i) => (table[i] ? { name: table[i].name, gapSec: Math.abs(table[i].total - table[at].total) } : null);
    assert.deepEqual([view.rank, view.leaderGap, view.ahead, view.behind], [at + 1, sum(times) - table[0].total, next(at - 1), next(at + 1)]);
    for (const [leg, from] of [['out', 0], ['back', 4]]) {
      const time = sum(times.slice(from, from + 4));
      const rank = rankOf(time, rivals.map((r) => sum(r.times.slice(from, from + 4))));
      assert.deepEqual(view.legs[leg], { rank, time, won: rank === 1 });
    }
    const result = race.viewResult(day, members);
    assert.deepEqual([result.rank, result.total, result.seeded, result.won], [at + 1, sum(times), at + 1 <= 8, at === 0]);
    seen[at + 1 <= 8 ? 'seeded' : 'notSeeded'] += 1;
  }
  assert.equal(covered.size, 64, '8区間 × 声なしと札7種がすべて出た');
  // ふつうの力のチームでは、20分の繰り上げはまず起きない（数え直しと同じならよい。境目は、すぐ下の試験と sash-line-spec が作って見る）
  delete seen.handoff;
  for (const [key, count] of Object.entries(seen)) assert.ok(count >= 10, `${key} が ${count} 回`);
});

test('qa 6節：ライバル15校の力は 55〜84.4 の2.1刻み＋毎年のぶれ3、区間はぶれ7、役は本番力50の表', () => {
  const n = 800;
  const names = plain(Dopa.names.rivals);
  const powers = Array.from({ length: 15 }, () => []);
  const noise = [];
  const tierCount = {};
  for (let seed = 0; seed < n; seed += 1) {
    const year = 1 + (seed % 4);
    const rivals = plain(even.drawRivals(seed + 500, year));
    rivals.forEach((r, i) => {
      assert.equal(r.name, names[i]);
      powers[i].push(r.power);
      r.fits.forEach((fit, s) => {
        noise.push(fit - r.power);
        const t = ['brake', 'hold', 'good', 'fast', 'blaze'].indexOf(r.tiers[s]);
        tierCount[t] = (tierCount[t] || 0) + 1;
        assert.equal(r.times[s], Math.round(BASE[s] - SECTIONS[s][1] * (fit - 50) + TIER_SEC[t]));
      });
    });
  }
  powers.forEach((xs, i) => {
    near(avg(xs), 55 + 2.1 * i, 0.45, `${i + 1}校目の力`);
    near(sd(xs), 3, 0.35, `${i + 1}校目の毎年のぶれ`);
  });
  near(sd(noise), 7, 0.1, '区間のぶれ');
  // 本番力50の重みは 5・25・45・21・4（合計100）
  [0.05, 0.25, 0.45, 0.21, 0.04].forEach((p, i) => near(tierCount[i] / (n * 120), p, 0.006, TIERS[i]));
});

// どう並べても基準のタイムちょうど（能力50・出来0.5＝好走）で、ライバルとの差だけを決められる大会
function flatDay(offset, records) {
  const members = [...Array(12).keys()].map((i) => person(i + 1, 50));
  const day = race.start({ seed: 9, year: 1, members, lineup: members.slice(0, 8).map((m) => m.id), records });
  for (const m of members) day.forms[m.id] = 0.5;
  day.rivals.forEach((r, i) => (r.times = BASE.map((b, s) => b + offset(i, s))));
  return { members, day };
}

test('qa 6節：繰り上げは、復路の中継所で先頭から1200秒以上。1199秒はつながる。往路の中継所とゴールは数えない', () => {
  for (let k = 0; k < 8; k += 1) {
    for (const [gap, late] of [[1200, true], [1199, false]]) {
      // 1校だけが、k+1区で gap 秒速く走り、次の区間で同じだけ遅くなる（遅れは k+1区のあとだけ）
      const { members, day } = flatDay((i, s) => (i === 3 ? (s === k ? -gap : s === k + 1 ? gap : 0) : 0));
      const { day: end, events } = runAll(day, members, new Array(8).fill(null));
      const want = late && k >= 4 && k < 7 ? [k + 2] : []; // 5→6・6→7・7→8区だけ
      assert.deepEqual(plain(race.viewRace(end, members, 'x').handoffsLost), want, `${k + 1}区のあと ${gap}秒`);
      assert.deepEqual(events.flat().filter((e) => e.type === 'handoffLost').map((e) => e.section), want);
      assert.deepEqual(plain(race.viewRuns(end, members).map((r) => r.time)), BASE, '順位の計算（タイム）は変えない');
    }
  }
});

test('qa 6節：シード権は8位まで。同じ秒の相手は自分より下。区間賞も同じ秒なら自分', () => {
  const rankWith = (faster, same) => {
    const { members, day } = flatDay((i) => (i < faster ? -1 : i < faster + same ? 0 : 1));
    const end = runAll(day, members, new Array(8).fill(null)).day;
    const result = race.viewResult(end, members);
    return [result.rank, result.seeded, result.won, race.viewRuns(end, members)[0].isPrize];
  };
  assert.deepEqual(rankWith(0, 15), [1, true, true, true]);
  assert.deepEqual(rankWith(7, 8), [8, true, false, false]);
  assert.deepEqual(rankWith(8, 7), [9, false, false, false]);
});

test('qa 6節：区間新は区間賞で記録より速いときだけ。渡した記録を使い、null は最初の値', () => {
  // 全区間で基準どおり走る。記録を、基準より1秒遅い・同じ・速い・null にする
  const records = [BASE[0] + 1, BASE[1], BASE[2] - 1, null, BASE[4] + 1, null, null, null];
  const { members, day } = flatDay((i, s) => (s === 4 && i === 14 ? -1 : 1), records);
  const end = runAll(day, members, new Array(8).fill(null)).day;
  // 5区は記録より速いが区間2位
  assert.deepEqual(plain(race.viewRuns(end, members).map((r) => r.isRecord)), [true, false, false, false, false, false, false, false]);
  assert.deepEqual(plain(end.records), records.map((r, i) => r || RECORDS[i]));
});

test('qa 6節：予選会は走れる部員の総合上位8人の平均＋標準偏差3、55.2超で突破。1点＝10秒。見込み%と突破の割合が合う', () => {
  const rnd = random(52);
  const n = 8000;
  let teams = 0;
  while (teams < 6) {
    const level = 50.7 + teams * 2; // 突破ラインの −4.5 から 2点刻みで6組
    const members = makeTeam(rnd, () => level + (rnd() - 0.5) * 20);
    const totals = members.filter((m) => m.rest === 0).map((m) => avg(KEYS.map((k) => m.abilities[k])));
    const score = avg(totals.sort((a, b) => b - a).slice(0, 8));
    const chance = race.qualifyChance(members);
    const raised = members.map((m) => ({ ...m, abilities: Object.fromEntries(KEYS.map((k) => [k, m.abilities[k] + 2])) }));
    let passed = 0;
    const margins = [];
    for (let seed = 0; seed < n; seed += 1) {
      const out = race.qualify({ seed, year: 2, members });
      assert.ok(out.marginSec !== 0 && out.passed === out.marginSec > 0);
      if (out.passed) passed += 1;
      margins.push(out.marginSec);
      if (seed < 500) {
        // 同じ運なら、総合が2点高いと 20秒ぶん有利
        const up = race.qualify({ seed, year: 2, members: raised }).marginSec;
        if (Math.abs(out.marginSec) > 1 && Math.abs(up) > 1) near(up - out.marginSec, 20, 1, `シード${seed}`);
      }
    }
    near((passed / n) * 100, chance, 2.5, `総合上位8人の平均 ${score.toFixed(2)} の突破の割合`);
    near(avg(margins), (score - 55.2) * 10, 2, '秒の平均');
    near(sd(margins), 30, 1.5, '秒のぶれ');
    teams += 1;
  }
  const even = [...Array(12).keys()].map((i) => person(i + 1, 55.2));
  assert.equal(race.qualifyChance(even), 50);
  // 「超えたら」と秒の見せ方は、ぶれを 0 にした別のエンジンで境を確かめる
  const still = loadEngineFast();
  still.config.qualifier.spread = 0;
  const squadOf = (value) => [...Array(12).keys()].map((i) => person(i + 1, value));
  // ちょうどの場合：全員 55.2 では足し算の丸めが入りうるので、
  // 上位8人の合計が誤差なく 441.6 になる組（総合56が7人、49.6が1人。下の4人は40）で作る
  const five = (values) => Object.fromEntries(KEYS.map((k, i) => [k, values[i]]));
  const exact = [...Array(12).keys()].map((i) => person(i + 1, i < 7 ? 56 : i === 7 ? five([49, 49, 50, 50, 50]) : 40));
  assert.equal((56 * 7 + (49 * 2 + 50 * 3) / 5) / 8, 55.2, 'ちょうど 55.2 になる組');
  for (const [members, passed, marginSec, label] of [
    [exact, false, -1, 'ちょうど 55.2'],
    [squadOf(55.21), true, 1, '55.21'],
    [squadOf(55.19), false, -1, '55.19'],
    [squadOf(56), true, 8, '56'],
  ]) {
    assert.deepEqual(plain(still.race.qualify({ seed: 1, year: 1, members })), { passed, marginSec }, `平均 ${label}`);
  }
});

test('qa 6節：8区間の適性と秒の手計算（スピード80・スタミナ60・山70・悪路30・本番力50の部員）', () => {
  const m = person(1, { speed: 80, stamina: 60, mountain: 70, rough: 30, nerve: 50 });
  const fits = plain(race.viewFits([m], SUNNY))[m.id];
  // 1区 本番力50×0.6＋スピード80×0.4＝62（係数1.0）   2区 (80＋60)÷2＝70（2.5）
  // 3区 スピード80×0.6＋悪路30×0.4＝60（1.5）         4区 山70（4.0）
  // 5区 (山70＋悪路30)÷2＝50（2.5）                   6区 3区と同じ 60（1.5）
  // 7区 スタミナ60（2.5）                              8区 (本番力50＋スタミナ60)÷2＝55（2.0）
  // 秒は −係数×（適性−50）
  assert.deepEqual(fits.map((f) => [f.value, f.sec]), [[62, -12], [70, -50], [60, -15], [70, -80], [50, 0], [60, -15], [60, -25], [55, -10]]);
});

test('qa 5節（声の札）：引き直しは1大会に3回。引き直した区間だけ残りが減り、走っても減らない', () => {
  const members = [...Array(12).keys()].map((i) => person(i + 1, 50));
  let day = race.start({ seed: 3, year: 1, members, lineup: members.slice(0, 8).map((m) => m.id) });
  assert.equal(race.viewRace(day, members, 'x').dealsMax, 3);
  day = race.deal(day, 3, 1).day;
  const left = [race.viewRace(day, members, 'x').dealsLeft];
  for (const redeal of [1, 0, 1, 0, 1, 0, 0, 0]) {
    for (let k = 0; k < redeal; k += 1) day = race.deal(day, 3, 1).day;
    day = race.run(day, members, null).day;
    if (day.calls.length < 8) day = race.deal(day, 3, 1).day;
    left.push(race.viewRace(day, members, 'x').dealsLeft);
  }
  assert.deepEqual(left, [3, 2, 2, 1, 1, 0, 0, 0, 0]);
  assert.deepEqual(plain(day.deals), [1, 0, 1, 0, 1, 0, 0, 0]);
});

test('qa 6節・論点11：おまかせは1区から順の貪欲（同点は総合、次に id）。fits の sec は好走のときの適性50との差', () => {
  const rnd = random(11);
  const RANKS = [[80, 'S'], [70, 'A'], [60, 'B'], [50, 'C'], [40, 'D'], [30, 'E'], [20, 'F'], [0, 'G']];
  for (let k = 0; k < 500; k += 1) {
    const members = makeTeam(rnd, k % 2 ? () => rnd.pick([30, 50, 70]) : undefined);
    const rest = members.filter((m) => m.rest === 0);
    const total = (m) => avg(KEYS.map((key) => m.abilities[key]));
    const want = SECTIONS.map(([, , fit]) => {
      rest.sort((a, b) => fit(b.abilities) - fit(a.abilities) || total(b) - total(a) || a.id.localeCompare(b.id));
      return rest.shift().id;
    });
    assert.deepEqual(plain(race.autoLineup(rnd.shuffle(members))), want);
    const fits = plain(race.viewFits(members, SUNNY));
    assert.deepEqual(Object.keys(fits).sort(), members.filter((m) => m.rest === 0).map((m) => m.id));
    for (const m of members.filter((x) => x.rest === 0)) {
      SECTIONS.forEach(([base, coef, fit], s) => {
        const value = Math.floor(fit(m.abilities));
        assert.deepEqual(fits[m.id][s], {
          value, rank: RANKS.find(([min]) => value >= min)[1], sec: Math.round(base - coef * (fit(m.abilities) - 50)) - base, slip: null,
        });
      });
    }
  }
});

// 悔いの1区間の総当たり。実装の関数は使わず、入れ替えた並びごとに8区間の合計を作り直す
function bruteForce(day, members, lineup, calls) {
  const map = byId(members);
  const totalOf = (ids) => sum(ids.map((id, s) => timeOf(s, map.get(id), day.forms[id], calls[s])));
  const rivals = day.rivals.map((r) => sum(r.times));
  const actual = totalOf(lineup);
  const tries = [];
  for (let i = 0; i < 8; i += 1) {
    for (let j = i + 1; j < 8; j += 1) {
      const next = lineup.slice();
      [next[i], next[j]] = [lineup[j], lineup[i]];
      tries.push({ kind: 'swap', i, j, id: lineup[j], next, total: totalOf(next) });
    }
  }
  for (let i = 0; i < 8; i += 1) {
    for (const m of members) {
      if (m.rest > 0 || lineup.includes(m.id)) continue;
      const next = lineup.map((id, s) => (s === i ? m.id : id));
      tries.push({ kind: 'bench', i, j: null, id: m.id, next, total: totalOf(next) });
    }
  }
  const min = Math.min(...tries.map((t) => t.total));
  if (min >= actual) return { actual, tries, best: null };
  const ties = tries.filter((t) => t.total === min); // 試した順＝部員どうし → 補欠、区間の小さい順
  const [from, to] = [rankOf(actual, rivals), rankOf(min, rivals)];
  return {
    actual, tries, ties, best: ties[0], from, to,
    reach: to === 1 && from !== 1 ? 'win' : to <= 8 && from > 8 ? 'seed' : null,
  };
}

test('qa 6節：悔いの1区間が、総当たりと一致する（自然な1200大会＋同じ秒と順位の境を作った1200大会）', () => {
  const rnd = random(666);
  const seen = {};
  const count = (key) => (seen[key] = (seen[key] || 0) + 1);
  // 「直せる所なし」は150大会に1回ほど。10回以上を見るため、大会の数は2400
  for (let k = 0; k < 2400; k += 1) {
    const forced = k >= 1200;
    const level = 30 + rnd() * 50;
    const members = makeTeam(rnd, forced ? () => rnd.pick([30, 50, 70]) : () => Math.min(100, Math.max(1, level + (rnd() - 0.5) * 40)));
    const { lineup, calls } = makePlan(rnd, members);
    const start = race.start({ seed: k, year: 1 + (k % 4), members, lineup: k % 3 ? lineup : race.autoLineup(members) });
    const ids = plain(start.lineup);
    if (forced) for (const m of members) start.forms[m.id] = rnd.pick([0.01, 0.2, 0.55, 0.9, 0.99]);
    const { day } = runAll(start, members, calls);
    if (forced) {
      const mine = bruteForce(day, members, ids, calls).actual;
      // 合計が自分の近くに集まるライバル。順位の境（1位・8位）と同じ秒が出る
      const spread = rnd.pick([30, 100, 250]);
      day.rivals.forEach((r) => (r.times = [mine + Math.round((rnd() - 0.7) * spread) - sum(BASE.slice(1)), ...BASE.slice(1)]));
    }
    const brute = bruteForce(day, members, ids, calls);
    const got = plain(race.viewResult(day, members).regret);
    if (!brute.best) {
      assert.equal(got, null, `大会${k}`);
      count('none');
      continue;
    }
    const { best, ties, actual, to, reach } = brute;
    const map = byId(members);
    // 同じ区間の補欠どうしが同じ秒のときは、どちらを出すか決まりがない
    const same = ties.filter((t) => t.kind === best.kind && t.i === best.i && t.j === best.j);
    assert.ok(same.some((t) => t.id === got.b.memberId), `大会${k}：入れる部員 ${got.b.memberId}`);
    assert.deepEqual(
      got,
      {
        kind: best.kind,
        a: { section: best.i + 1, memberId: ids[best.i], name: map.get(ids[best.i]).name },
        b: { section: best.j === null ? null : best.j + 1, memberId: got.b.memberId, name: map.get(got.b.memberId).name },
        gainSec: actual - best.total,
        rank: to,
        reach,
        avoided: null, // 晴れの日はアクシデントがない
      },
      `大会${k}`,
    );
    count(best.kind);
    if (reach) count(reach);
    if (ties.length > 1) count('tie');
    if (ties.some((t) => t.kind === 'swap') && ties.some((t) => t.kind === 'bench')) count('tieSwapBench');
    // 入った部員の役が、元の区間（補欠は声なし）と変わる例
    const moved = map.get(got.b.memberId);
    const before = best.j === null ? null : calls[best.j];
    if (tierOf(day.forms[moved.id], moved.abilities.nerve, before) !== tierOf(day.forms[moved.id], moved.abilities.nerve, calls[best.i])) {
      count('tierChanged');
    }
    if (best.kind === 'bench' && calls[best.i]) count('benchWithCall');
    // 本当にそう並べて走り直すと、その秒だけ速くなる
    if (k < 100) {
      const again = runAll(race.start({ seed: k, year: 1 + (k % 4), members, lineup: best.next }), members, calls).day;
      assert.equal(race.viewResult(again, members).total, actual - got.gainSec);
    }
  }
  for (const key of ['swap', 'bench', 'none', 'win', 'seed', 'tie', 'tieSwapBench', 'tierChanged', 'benchWithCall']) {
    assert.ok(seen[key] >= 10, `${key} が ${seen[key] || 0} 回`);
  }
});

test('qa api 1節・7節：並びと声の札を変えてもライバルと出来は同じ。走る前の値は view に出ない', () => {
  const rnd = random(200);
  const members = [...Array(12).keys()].map((i) => person(i + 1, Object.fromEntries(KEYS.map((k) => [k, 20 + rnd() * 70]))));
  const make = (lineup) => race.start({ seed: 31, year: 2, members, lineup });
  const first = make(members.slice(0, 8).map((m) => m.id));
  const rivalTotals = Object.fromEntries(first.rivals.map((r) => [r.name, sum(r.times)]));
  const forms = plain(first.forms);
  for (let k = 0; k < 200; k += 1) {
    const { lineup, calls } = makePlan(rnd, members);
    const { day } = runAll(make(lineup), members, calls);
    const view = race.viewRace(day, members, '自分大学');
    assert.deepEqual(plain(day.forms), forms);
    assert.deepEqual(Object.fromEntries(view.standings.filter((t) => !t.isMine).map((t) => [t.name, t.total])), rivalTotals);
    view.runs.forEach((r, s) => {
      const m = members.find((x) => x.id === r.memberId);
      assert.equal(r.tierLabel, TIERS[tierOf(forms[m.id], m.abilities.nerve, calls[s])]);
    });
  }
  // 途中の大会：まだ走っていない区間のライバルのタイムと、走っていない部員の出来を変えても、view は同じ
  let day = make(members.slice(0, 8).map((m) => m.id));
  for (let n = 0; n <= 8; n += 1) {
    const other = plain(day);
    for (const r of other.rivals) r.times = r.times.map((t, s) => (s < n ? t : t + 999));
    for (const m of members) if (!day.lineup.slice(0, n).includes(m.id)) other.forms[m.id] = (other.forms[m.id] + 0.5) % 1;
    const view = plain(race.viewRace(day, members, 'x'));
    assert.deepEqual(plain(race.viewRace(other, members, 'x')), view, `${n}区まで`);
    // 朝の入れ替え（api.md 11.2節）の fits は見せる値。1区と5区の前にだけ入り、その日の区間だけ。ほかの所に、中の値の名前はない
    assert.equal(view.swap !== null, n === 0 || n === 4, `${n}区まで`);
    if (view.swap) {
      for (const rows of Object.values(view.swap.fits)) {
        assert.deepEqual(rows.map((r) => Object.keys(r).join()), Array(4).fill('section,value,rank,sec,slip'));
      }
    }
    assert.ok(!/"(forms|slips|fits|power|rough|stamina|regret|seed)":/.test(JSON.stringify({ ...view, swap: null })));
    if (n < 8) day = race.run(day, members, null).day;
  }
});
