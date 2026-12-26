'use strict';
// 企画書から書いたテスト（持ち主：qa）。テスト名の番号は docs/game-design.md の節。
//
// 数字と言葉は企画書の表から写す（config.js から読まない。config と企画書が食い違ったら、ここが落ちて知らせる）。
// 進めるのは入口（create・actions・apply・view）だけ。state は、手で計算するための小数の能力と、
// 当日の値を読むのにだけ使う。config を書き換えるのは、結果を決め打ちにするときだけ（専用のエンジンを読み込む）。

const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./entry.js');

const { D, game } = load();

// ---- 企画書から写した表 ----
const ABILITIES = [['speed', 'スピード'], ['stamina', 'スタミナ'], ['mountain', '山'], ['rough', '悪路'], ['nerve', '本番力']]; // 4節
const RANKS = [['S', 80], ['A', 70], ['B', 60], ['C', 50], ['D', 40], ['E', 30], ['F', 20], ['G', 0]]; // 4節
const TYPES = { // 3節の型の表（key は docs/api.md 7節・9.5節）：名前と、高い能力
  sprint: ['短距離型', ['speed']],
  distance: ['長距離型', ['speed', 'stamina']],
  marathon: ['マラソン型', ['stamina']],
  mountain: ['山型', ['mountain']],
  rough: ['悪路型', ['rough', 'nerve']],
};
const PACES = { // 3節の素質の表（key は docs/api.md 7節・9.5節）：名前と説明
  genius: ['天才', 'はじめから強く、まだ伸びる'],
  early: ['早熟', 'はじめから強いが、伸びは小さい'],
  normal: ['凡才', '強さも伸びも、ふつう'],
  late: ['晩成', 'はじめは弱いが、大きく化ける'],
  lazy: ['サボり癖', 'ほとんど伸びない'],
};
const paceView = (key) => ({ key, label: PACES[key][0], note: PACES[key][1] });
const STAKES = { small: ['小', 1], mid: ['中', 2], big: ['大', 3] };
const READS = { // 3節の段と見立ての表：名前、賭け、素質の確率（％。表の順）、段
  finished: ['完成型', 'small', { early: 90, genius: 10 }, 'high'],
  promising: ['大器かも', 'mid', { early: 70, genius: 30 }, 'high'],
  steady: ['堅実', 'small', { normal: 100 }, 'mid'],
  upside: ['伸びしろ', 'mid', { late: 45, normal: 40, lazy: 15 }, 'low'],
  gamble: ['大ばくち', 'big', { late: 50, lazy: 50 }, 'low'],
};
// 見立ての見せる形（api.md 7節）：ありうる素質だけを、素質の表の順で。percent は整数で合計100
const readView = (key) => {
  const [label, stake, odds] = READS[key];
  return {
    key,
    label,
    stake: { key: stake, label: STAKES[stake][0], level: STAKES[stake][1] },
    odds: Object.keys(PACES).filter((p) => p in odds).map((p) => ({ ...paceView(p), percent: odds[p] })),
  };
};
// 6節の天候の表のうち、適性に混ぜる能力（書いていない区間は晴れと同じ）
const MIX = {
  hot: { 2: ['stamina', 0.3], 7: ['stamina', 0.3], 8: ['stamina', 0.3] },
  rain: { 1: ['rough', 0.1], 2: ['rough', 0.1], 3: ['rough', 0.1], 4: ['rough', 0.15], 5: ['rough', 0.15], 6: ['rough', 0.1], 7: ['rough', 0.1], 8: ['rough', 0.1] },
  snow: { 1: ['rough', 0.2], 2: ['rough', 0.2], 3: ['rough', 0.2], 4: ['rough', 0.35], 5: ['rough', 0.35], 6: ['rough', 0.2], 7: ['rough', 0.2], 8: ['rough', 0.2] },
};
const SUITS = { sprint: [2, 3, 6], distance: [2, 7], marathon: [7], mountain: [4], rough: [1, 5, 8] }; // 3節の型の表の「向く区間」
const SHORTS = ['集団走', 'エース区間', '海風のつなぎ', '峠の上り', '朝の峠の下り', '海風の平地', 'いちばん長い区間', 'アンカー']; // 6節の性格の、最初の「。」まで
const sectionRef = (no) => ({ no, name: `${no}区`, short: SHORTS[no - 1] });
const suitsView = (type) => SUITS[type].map(sectionRef);
const GROWTH = { none: [0, 0], small: [1, 2], mid: [3, 4], big: [5, 6], huge: [8, 10], dopa: [14, 16] }; // 5節
// 5節「練習の行き先」の表：key → [札の名前, 倍率, 故障]（方針4つと夏合宿の代わり。費用は money-spec）
const PLACES = {
  home: ['自校', {}, 1],
  cross: ['クロカン', { mountain: 1.8, rough: 1.8 }, 1],
  altitude: ['高所', { stamina: 2.2, speed: 1.6 }, 2],
  abroad: ['海外', { speed: 1.6, stamina: 1.6, mountain: 1.6, rough: 1.6, nerve: 1.6 }, 1],
  sales: ['営業', { speed: 0.9, stamina: 0.9, mountain: 0.9, rough: 0.9, nerve: 0.9 }, 1],
};
const LIKE_SEC = 60; // T-651・D-068：得意な天候の日は60秒速い
const TIER_SEC = { ブレーキ: 90, 粘り: 20, 好走: 0, 快走: -30, 激走: -60 }; // 5節
const hms = (t) => t.split(':').reduce((a, v) => a * 60 + Number(v), 0);
const SECTIONS = [ // 6節：効く能力、係数、基準のタイム、記録の最初の値
  [{ nerve: 0.6, speed: 0.4 }, 1.0, '1:02:30', '1:01:00'],
  [{ speed: 0.5, stamina: 0.5 }, 2.5, '1:08:00', '1:05:45'],
  [{ speed: 0.6, rough: 0.4 }, 1.5, '1:01:30', '0:59:45'],
  [{ mountain: 1 }, 4.0, '1:12:30', '1:09:30'],
  [{ mountain: 0.5, rough: 0.5 }, 2.5, '1:00:00', '0:57:45'],
  [{ speed: 0.6, rough: 0.4 }, 1.5, '1:03:00', '1:01:15'],
  [{ stamina: 1 }, 2.5, '1:13:00', '1:10:45'],
  [{ nerve: 0.5, stamina: 0.5 }, 2.0, '1:09:00', '1:07:00'],
];
const ENDINGS = { legend: '名将', retired: '勇退', dismissed: '解任' }; // 7節（D-061）
const BY_YEAR = { failed: -8, ran: 1, seeded: 4, top3: 7, won: 12 }; // 7節の評判
const resultKey = (y) => (!y.ran ? 'failed' : y.rank === 1 ? 'won' : y.rank <= 3 ? 'top3' : y.rank <= 8 ? 'seeded' : 'ran');
const move = (reputation, y) => Math.max(0, Math.min(100, reputation + BY_YEAR[resultKey(y)] - (y.spared ? 20 : 0)));

const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const rankOf = (v) => RANKS.find(([, min]) => Math.floor(v) >= min)[0];
const totalOf = (m) => avg(ABILITIES.map(([k]) => m.abilities[k]));
const fitOf = (m, i) => Object.entries(SECTIONS[i][0]).reduce((s, [k, w]) => s + m.abilities[k] * w, 0);
// 標準正規の下側（数値積分）
const cdf = (z) => {
  let sum = 0;
  for (let x = -8; x < z; x += 0.001) sum += Math.exp(-((x + 0.0005) ** 2) / 2) * 0.001;
  return sum / Math.sqrt(2 * Math.PI);
};

function step(G, state, action) {
  const out = G.apply(state, action);
  assert.ok(!out.events.some((e) => e.type === 'rejected'), `${state.phase} で断られた：${JSON.stringify(action)}`);
  return out;
}

// until が真になるか、契約が終わるまで。pick(actions, state) が操作を選ぶ。see(前, 操作, 結果) を1歩ごとに呼ぶ
function drive(G, state, { pick = (a) => a[0], until = () => false, see = () => {} } = {}) {
  for (let n = 0; n < 500; n += 1) {
    const actions = G.actions(state);
    if (!actions.length || until(state)) return state;
    const action = pick(actions, state);
    const out = step(G, state, action);
    see(state, action, out);
    state = out.state;
  }
  throw new Error('契約が終わらない');
}

const start = (seed, over = {}) => game.create({ seed, mode: 'normal', school: { name: '検証大学', color: 'indigo' }, ...over });

// ランダムな方針・声かけ・並び
function chooser(seed, runtime = D) {
  const rng = runtime.rng.stream(seed, 'qa-spec');
  return (actions, s) => {
    if (actions[0].type !== 'enter') return rng.pick(actions);
    return { type: 'enter', lineup: rng.shuffle(s.members.filter((m) => m.rest === 0).map((m) => m.id)).slice(0, 8) };
  };
}

// 多数の契約を1回だけ回して、下のテストで見る
function career(seed) {
  const steps = [];
  const end = drive(game, start(seed, { mode: seed % 3 === 0 ? 'easy' : 'normal' }), {
    pick: chooser(seed),
    see: (before, action, out) => steps.push({ before, action, out, view: game.view(out.state) }),
  });
  return { seed, steps, end, view: game.view(end) };
}
const CAREERS = Array.from({ length: 120 }, (_, i) => career(i + 1));

test('2節：1年は 春（勧誘・練習）→夏→秋（練習・予選会）→12月（エントリー）→正月（8区間・結果）。シード権があれば予選会を飛ばし、落ちたら結果を飛ばす', () => {
  const seen = new Set();
  let swapped = 0;
  let redealt = 0;
  for (const c of CAREERS) {
    const years = [];
    const deals = {}; // 引き直し（T-649）：流れの並びからは外して、1大会3回までを見る
    // 朝の入れ替え（6節）は使わなくてよい操作で、1区の前と5区の前に1日1回まで。流れの並びからは外して、別に見る
    const swaps = {};
    for (const s of c.steps) {
      if (s.action.type === 'swap') {
        const ran = s.before.day.calls.length;
        assert.ok(ran === 0 || ran === 4, `seed ${c.seed}：${ran}区のあとの入れ替え`);
        const key = `${s.before.year}-${ran}`;
        assert.ok(!swaps[key], `seed ${c.seed}：同じ日に2回`);
        swaps[key] = true;
        swapped += 1;
        continue;
      }
      if (s.action.type === 'deal') {
        assert.ok(s.before.phase === 'race' && s.before.day.calls.length < 8, `seed ${c.seed}：本番の外の引き直し`);
        deals[s.before.year] = (deals[s.before.year] || 0) + 1;
        assert.ok(deals[s.before.year] <= 3, `seed ${c.seed}：1大会に4回目の引き直し`);
        redealt += 1;
        continue;
      }
      (years[s.before.year - 1] ||= []).push(`${s.action.type}@${game.view(s.before).season}`);
    }
    assert.ok(years.length >= 2 && years.length <= 10);
    years.forEach((got, i) => {
      const y = c.view.history[i];
      const want = ['recruit@spring', 'train@spring', 'train@summer', 'train@autumn', 'next@autumn'];
      if (!y.exempt) want.push('qualify@autumn', 'next@autumn');
      if (y.ran) want.push('enter@winter', ...Array(8).fill('run@newyear'), 'next@newyear', 'next@newyear');
      if (i < 9) want.push('next@newyear'); // 契約更新の画面（10年目は通らない）
      assert.deepEqual(got, want, `seed ${c.seed} ${i + 1}年目`);
      seen.add(`${y.exempt}/${y.ran}`);
    });
  }
  assert.deepEqual([...seen].sort(), ['false/false', 'false/true', 'true/true']);
  assert.ok(swapped > 100, `入れ替えた回数 ${swapped}`);
  assert.ok(redealt > 100, `引き直した回数 ${redealt}`);
});

test('2・5節・R3-6：行き先は覚えない。練習の回のはじめは、いつも自校（操作の先頭も、行き先の札の先頭も）。行き先を選べるのは夏だけ', () => {
  let away = 0;
  for (const c of CAREERS) {
    for (const s of c.steps) {
      const v = game.view(s.before);
      if (v.phase !== 'train' || v.train.done) continue;
      assert.deepEqual(game.actions(s.before)[0], { type: 'train', place: 'home' }, `seed ${c.seed} ${v.year}年目`);
      assert.equal(v.train.places[0].key, 'home');
      if (v.season !== 'summer') assert.deepEqual(v.train.places.map((p) => p.key), ['home'], `seed ${c.seed} ${v.year}年目 ${v.season}`);
      assert.ok(!('policy' in v.train) && !('policies' in v.train) && !('camp' in v.train));
      if (s.action.place !== 'home') away += 1;
    }
  }
  assert.ok(away > 100, String(away));
});

test('2・3節：1年目は2〜4年生が各3人の9人で、シード権はない。候補6人から3人で12人。正月のあと4年生3人が抜けて学年が上がる', () => {
  for (const c of CAREERS.slice(0, 40)) {
    const first = game.view(start(c.seed));
    assert.deepEqual(first.members.map((m) => m.grade), [4, 4, 4, 3, 3, 3, 2, 2, 2]);
    assert.equal(first.exempt, false);
    for (const s of c.steps) {
      const before = game.view(s.before);
      if (before.phase === 'recruit') {
        assert.equal(before.recruit.candidates.length, 6);
        assert.equal(before.recruit.pick, 3);
        assert.ok(before.recruit.weak.length <= 2);
        for (const cand of before.recruit.candidates) {
          // 見えるのは向く区間・総合・見立て・印（企画書3節「勧誘」）。5つの能力と素質は入部するまで分からない。
          assert.deepEqual(Object.keys(cand).sort(), ['face', 'id', 'index', 'like', 'marks', 'name', 'rank', 'read', 'sections', 'total']);
          const raw = s.before.candidates.find((x) => x.index === cand.index);
          assert.deepEqual([cand.id, cand.name, cand.total, cand.rank], [raw.id, raw.name, Math.floor(totalOf(raw)), rankOf(totalOf(raw))]);
          assert.deepEqual(cand.sections, suitsView(raw.type));
          assert.deepEqual(cand.read, readView(raw.read));
          assert.equal(cand.read.odds.reduce((a, o) => a + o.percent, 0), 100);
          assert.deepEqual(cand.marks, before.recruit.weak.filter((w) => SUITS[raw.type].includes(w.no)), '印は、向く区間と弱点の重なり（弱点の順）');
        }
        assert.deepEqual([1, 2, 3, 4].map((g) => s.view.members.filter((m) => m.grade === g).length), [3, 3, 3, 3]);
        for (const j of s.out.events.find((e) => e.type === 'joined').members) {
          const person = s.out.state.members.find((m) => m.id === j.id);
          const shown = before.recruit.candidates.find((c) => c.id === j.id);
          // joined に素質は入れない（api.md 7節「見せてはいけない値」）
          assert.deepEqual(Object.keys(j).sort(), ['face', 'id', 'like', 'marks', 'name', 'rank', 'read', 'sections', 'total']);
          assert.equal(j.total, Math.floor(totalOf(person)));
          assert.deepEqual([j.total, j.rank, j.sections, j.read, j.marks, j.face, j.like], [shown.total, shown.rank, shown.sections, shown.read, shown.marks, shown.face, shown.like], '札に見えた値のまま入る');
        }
      }
      if (s.view.phase === 'recruit' && s.view.year > before.year) {
        const stay = before.members.filter((m) => m.grade < 4);
        assert.deepEqual(s.view.members.map((m) => [m.id, m.grade]), stay.map((m) => [m.id, m.grade + 1]));
        assert.equal(s.out.events.find((e) => e.type === 'graduated').members.length, 3);
      }
    }
  }
});

test('docs/api.md 7節：季節、走れるか、故障中、新入生、増えた分（delta）、解任になる落選、最後の年', () => {
  let benched = 0;
  let early = 0;
  for (const c of CAREERS) {
    for (const s of c.steps) {
      const v = s.view;
      const state = s.out.state;
      const trained = state.train.done >= 3;
      const season = { recruit: 'spring', train: ['spring', 'summer', 'autumn', 'autumn'][state.train.done], qualifier: 'autumn', entry: 'winter', race: 'newyear', result: 'newyear', review: 'newyear', contract: 'newyear' }[v.phase];
      assert.equal(v.season, season, `${v.phase} の season`);
      // その局面の部分だけが入る（result では race も）。悔い（result）は、8区を走り終えた race にはまだ出ない
      const inside = v.phase === 'result' ? ['race', 'result'] : [v.phase];
      for (const part of ['recruit', 'train', 'qualifier', 'entry', 'race', 'result', 'review', 'contract']) assert.equal(v[part] !== null, inside.includes(part), `${v.phase} の ${part}`);
      for (const m of v.members) {
        const rest = state.members.find((x) => x.id === m.id).rest;
        assert.equal(m.injured, rest > 0);
        assert.equal(m.isNew, m.grade === 1);
        // 秋の練習が終わるまでは全員走れる。終わったら、秋に故障した部員だけ走れない
        assert.equal(m.canRun, !trained || rest === 0, `seed ${c.seed} ${v.phase} ${m.id}`);
        if (!m.canRun) benched += 1;
      }
      // 秋の練習が終わったら、見込みは、走れる部員だけの上位8人で数える（終わる前は、残りを自校で回したときの見込み。menu-spec と money-spec）
      if (v.qualifyChance !== null && trained) {
        const top = state.members.filter((m) => m.rest === 0).map(totalOf).sort((a, b) => b - a).slice(0, 8);
        const z = (avg(top) - 55.2) / 3;
        assert.ok(Math.abs(v.qualifyChance - Math.min(99, Math.max(1, cdf(z) * 100))) <= 0.6, `seed ${c.seed}：見込み ${v.qualifyChance}`);
        if (state.members.some((m) => m.rest > 0) && Math.abs(z) < 1) early += 1;
      }
      if (s.action.type === 'train') {
        const before = game.view(s.before);
        for (const m of v.members) {
          const old = before.members.find((x) => x.id === m.id);
          assert.deepEqual(m.abilities.map((a) => a.delta), m.abilities.map((a, i) => a.value - old.abilities[i].value));
        }
        assert.deepEqual(v.team.abilities.map((a) => a.delta), v.team.abilities.map((a, i) => a.value - before.team.abilities[i].value));
      }
      if (v.phase === 'recruit') assert.ok(v.members.every((m) => m.abilities.every((a) => a.delta === 0)) && v.team.abilities.every((a) => a.delta === 0));
      if (v.phase === 'qualifier') {
        const failed = v.qualifier.done && !v.qualifier.result.passed;
        assert.equal(v.qualifier.done, s.action.type === 'qualify');
        // 続けて2回以上落ちて、評判が40に届かなければ解任（10年目は勇退）
        assert.equal(v.qualifier.dismissed, failed && v.year < 10 && v.failStreak >= 2 && v.prestige < 40);
        assert.equal(v.qualifier.isLastYear, v.year === 10);
        assert.deepEqual(v.qualifier.graduates, failed ? v.members.filter((m) => m.grade === 4) : null);
      }
      if (v.phase === 'result') {
        assert.equal(v.result.isLastYear, v.year === 10);
        assert.deepEqual(v.result.graduates, v.members.filter((m) => m.grade === 4));
        const past = v.history.filter((y) => y.ran).map((y) => y.rank);
        assert.equal(v.result.newBestRank, past.every((r) => v.result.rank < r));
      }
    }
  }
  assert.ok(benched > 0 && early > 0, `${benched} / ${early}`);
});

test('4節：能力は5つ（この順）で、G〜S。総合は5つの平均で、小数で計算して見せるときだけ切り捨てる', () => {
  for (const c of CAREERS.slice(0, 30)) {
    for (const s of c.steps) {
      for (const m of s.view.members) {
        const raw = s.out.state.members.find((x) => x.id === m.id);
        assert.deepEqual(m.abilities.map((a) => [a.key, a.label]), ABILITIES);
        for (const a of m.abilities) {
          assert.equal(a.value, Math.floor(raw.abilities[a.key]));
          assert.equal(a.rank, rankOf(raw.abilities[a.key]));
        }
        assert.equal(m.total, Math.floor(totalOf(raw)));
        assert.equal(m.rank, rankOf(totalOf(raw)));
      }
      ABILITIES.forEach(([key], i) => assert.equal(s.view.team.abilities[i].value, Math.floor(avg(s.out.state.members.map((m) => m.abilities[key])))));
      assert.equal(s.view.team.total, Math.floor(avg(s.out.state.members.map(totalOf))));
    }
  }
});

test('5節：練習は5本のリール。役の伸びは表の幅。行き先の名前・倍率・故障は表のとおりで、回した行き先が結果に残る', () => {
  const seen = new Set();
  for (const c of CAREERS) {
    for (const s of c.steps) {
      if (s.action.type !== 'train') continue;
      for (const v of [game.view(s.before), s.view]) {
        for (const p of v.train.places) {
          assert.deepEqual([p.label, Object.fromEntries(p.effects.map((e) => [e.ability, e.times])), p.injuryTimes], PLACES[p.key]);
          seen.add(p.key);
        }
      }
      const t = s.view.train;
      assert.deepEqual(t.last.reels.map((r) => r.ability), ABILITIES.map(([k]) => k));
      for (const r of t.last.reels) assert.ok(r.base >= GROWTH[r.tier][0] && r.base <= GROWTH[r.tier][1], `${r.tier} ${r.base}`);
      assert.equal(t.last.place, s.action.place);
    }
  }
  assert.deepEqual([...seen].sort(), Object.keys(PLACES).sort());
});

// 声の札（docs/backlog.md T-649、docs/api.md 11.5節「声の札」、D-060）。企画書5節は、PO がこのあと直す
const CARD_LABELS = { push: '行け！', calm: '落ち着け', water: '給水', cheer: '大声援', front: '前に付け', secret: '秘策', zone: 'ゾーン' };
const NEVER = { calm: ['ブレーキ'], front: ['ブレーキ', '粘り'], secret: ['ブレーキ', '粘り', '好走'], zone: ['ブレーキ', '粘り', '好走', '快走'] }; // その札で、出ない役

test('声の札：毎区間3枚、同じ札は並ばない。走れるのは手の札か声なし。引き直しは1大会3回まで。札ごとに出ない役がある。秒は ブレーキ+90・粘り+20・好走0・快走−30・激走−60', () => {
  const ran = {};
  for (const c of CAREERS) {
    for (const s of c.steps) {
      if (s.action.type !== 'run') continue;
      const race = s.view.race;
      const before = game.view(s.before).race;
      const hand = before.choices.map((x) => x.call);
      assert.equal(new Set(hand).size, 3, `seed ${c.seed}：札 ${hand}`);
      assert.ok(hand.every((k) => k in CARD_LABELS));
      assert.ok(s.action.call === null || hand.includes(s.action.call), `seed ${c.seed}：手にない札で走れた`);
      assert.equal(race.dealsMax, 3);
      assert.ok(race.dealsLeft >= 0 && race.dealsLeft <= 3);
      assert.deepEqual(Object.fromEntries(race.calls.map((k) => [k.key, k.label])), CARD_LABELS);
      const run = race.runs.at(-1);
      assert.equal(run.call, s.action.call);
      assert.equal(run.tierSec, TIER_SEC[run.tierLabel]);
      if (run.call === null) continue;
      ran[run.call] = (ran[run.call] || 0) + 1;
      assert.ok(!(NEVER[run.call] || []).includes(run.tierLabel), `seed ${c.seed}：${run.call} で ${run.tierLabel}`);
      if (run.call === 'water' && run.weather === 'hot') assert.notEqual(run.tierLabel, 'ブレーキ');
    }
  }
  for (const [key, least] of [['push', 50], ['calm', 50], ['water', 50], ['cheer', 30], ['front', 30], ['secret', 10]]) assert.ok((ran[key] || 0) > least, `${key} で走った回数 ${ran[key] || 0}`);
});

test('6節：区間のタイム＝基準のタイム−係数×（天候込みの適性−50）＋役の秒数＋アクシデントの秒数（整数の秒）。順位は16校の合計。区間賞・区間新・往路・復路・シード権', () => {
  let records = 0;
  const skies = {};
  let fallen = 0;
  let fast = 0;
  for (const c of CAREERS) {
    const best = SECTIONS.map((x) => hms(x[3])); // この契約の区間の記録（最初の値から）
    for (const s of c.steps) {
      if (s.action.type !== 'run') continue;
      const race = s.view.race;
      const n = race.runs.length;
      const run = race.runs.at(-1);
      const i = n - 1;
      const who = s.out.state.members.find((m) => m.id === run.memberId);
      const leg = i < 4 ? 'out' : 'back';
      const sky = s.out.state.day.weather[leg];
      assert.deepEqual([run.weather, race.weather[leg].key], [sky, sky], `seed ${c.seed} ${n}区の天候`);
      skies[sky] = (skies[sky] || 0) + 1;
      const [ability, weight] = (MIX[sky] || {})[i + 1] || [null, 0];
      const fit = ability ? fitOf(who, i) * (1 - weight) + who.abilities[ability] * weight : fitOf(who, i);
      // アクシデント：雪の4区と5区だけ。起きる見込み＝30% −（悪路 − 50）× 1.0%（2〜60%）、「落ち着け」で半分。長さは 150〜360秒の整数
      const [luck, length] = s.out.state.day.slips[who.id];
      const chance = Math.min(0.6, Math.max(0.02, 0.3 - (who.abilities.rough - 50) * 0.01)) * (run.call === 'calm' ? 0.5 : 1);
      const slips = sky === 'snow' && (i === 3 || i === 4) && luck < chance;
      const sec = slips ? 150 + Math.floor(length * 211) : 0;
      assert.deepEqual(run.accident, slips ? { key: sec >= 270 ? 'stuck' : 'fall', label: sec >= 270 ? '立ち往生' : '転倒', sec } : null, `seed ${c.seed} ${n}区のアクシデント`);
      fallen += slips ? 1 : 0;
      const liked = s.view.members.find((m) => m.id === who.id).like;
      const faster = liked && liked.key === sky ? LIKE_SEC : 0;
      assert.deepEqual(run.like, faster ? { key: sky, label: liked.label, sec: LIKE_SEC } : null, `seed ${c.seed} ${n}区の得意な天候`);
      fast += faster ? 1 : 0;
      assert.equal(run.time, Math.round(hms(SECTIONS[i][2]) - SECTIONS[i][1] * (fit - 50) + run.tierSec + sec - faster), `seed ${c.seed} ${n}区`);
      // 順位表：16校、合計の小さい順、同じ秒なら自分が上
      const table = race.standings;
      assert.equal(table.length, 16);
      const mine = table.find((t) => t.isMine);
      assert.equal(mine.total, race.runs.reduce((a, r) => a + r.time, 0));
      for (let k = 1; k < 16; k += 1) assert.ok(table[k - 1].total <= table[k].total && !(table[k].isMine && table[k - 1].total === table[k].total));
      assert.equal(mine.rank, run.rankAfter);
      assert.equal(run.gapAfter, mine.total - table[0].total);
      assert.equal(race.rank, mine.rank);
      assert.deepEqual(race.rankHistory, race.runs.map((r) => r.rankAfter));
      // 区間賞＝区間1位、区間新＝区間賞でその区間の記録を破った
      const others = s.out.state.day.rivals.map((r) => r.times[i]);
      assert.equal(run.sectionRank, 1 + others.filter((t) => t < run.time).length);
      assert.equal(run.isPrize, run.sectionRank === 1);
      assert.equal(run.isRecord, run.isPrize && run.time < best[i]);
      if (run.isRecord) {
        records += 1;
        assert.equal(s.out.events.find((e) => e.type === 'sectionRecord').previous, best[i]);
        best[i] = run.time;
      }
      // 往路は1〜4区、復路は5〜8区だけの合計
      for (const [leg, from, to] of [['out', 0, 4], ['back', 4, 8]]) {
        if (n < to) {
          assert.equal(race.legs[leg], null);
          continue;
        }
        const own = race.runs.slice(from, to).reduce((a, r) => a + r.time, 0);
        const sums = s.out.state.day.rivals.map((r) => r.times.slice(from, to).reduce((a, b) => a + b, 0));
        const rank = 1 + sums.filter((t) => t < own).length;
        assert.deepEqual(race.legs[leg], { rank, time: own, won: rank === 1 });
      }
      // 繰り上げは復路の中継所（5→6・6→7・7→8区）だけ（D-052）。往路で10分以上おくれた校は、先頭の10分後に5区を出る。
      // 中継所で、先頭が通ってから20分たっても来ない校の次の走者が、先に出る。順位とタイムは本当の差のまま
      {
        const all = [race.runs.map((r) => r.time), ...s.out.state.day.rivals.map((r) => r.times)];
        const lost = [];
        if (n > 4) {
          const out = all.map((t) => t[0] + t[1] + t[2] + t[3]);
          let clock = out.map((o) => Math.min(o, Math.min(...out) + 600));
          for (let section = 5; section <= Math.min(n, 7); section += 1) {
            const come = clock.map((t, k) => t + all[k][section - 1]);
            const shut = Math.min(...come) + 1200;
            if (come[0] >= shut) lost.push(section + 1);
            clock = come.map((t) => Math.min(t, shut));
          }
        }
        assert.deepEqual(race.handoffsLost, lost, `seed ${c.seed} ${n}区`);
      }
      if (n === 8) {
        const year = drive(game, s.out.state, { until: (x) => x.phase === 'result' });
        const result = game.view(year).result;
        assert.deepEqual([result.rank, result.total, result.seeded, result.won], [mine.rank, mine.total, mine.rank <= 8, mine.rank === 1]);
      }
    }
    for (const [i, y] of c.view.history.entries()) {
      assert.equal(y.seeded, y.ran && y.rank <= 8);
      assert.equal(y.exempt, i > 0 && c.view.history[i - 1].seeded, 'シード権の翌年だけ予選会が免除');
    }
  }
  assert.ok(records > 0 && fast > 100, `${records} ${fast}`);
  assert.ok(['sunny', 'cold', 'hot', 'rain', 'snow'].every((k) => skies[k] > 50) && fallen > 10, `${JSON.stringify(skies)}／アクシデント ${fallen}`);
});

test('6節：おまかせの並びは、1区から順に、残っている走れる部員の中で適性がいちばん高い人', () => {
  let held = 0;
  for (const c of CAREERS) {
    for (const s of c.steps) {
      if (s.action.type !== 'enter') continue;
      const out = s.before.members.filter((m) => m.rest > 0).map((m) => m.id);
      const rest = s.before.members.filter((m) => m.rest === 0);
      const want = SECTIONS.map((_, i) => {
        rest.sort((a, b) => fitOf(b, i) - fitOf(a, i) || totalOf(b) - totalOf(a) || (a.id < b.id ? -1 : 1));
        return rest.shift().id;
      });
      const entry = game.view(s.before).entry;
      assert.deepEqual(entry.auto, want);
      assert.deepEqual([...entry.unavailable].sort(), out.sort());
      held += out.length;
    }
  }
  assert.ok(held > 0, '秋の故障で走れない部員がいる例がある');
});

test('6節：予選会は、走れる部員の総合の上位8人の平均＋ぶれが55.2を超えたら突破。差は秒（0秒なし）、回す前は見込みの%', () => {
  let n = 0;
  for (const c of CAREERS.slice(0, 40)) {
    for (const s of c.steps) {
      if (s.action.type !== 'qualify') continue;
      const top = s.before.members.filter((m) => m.rest === 0).map(totalOf).sort((a, b) => b - a).slice(0, 8);
      const chance = Math.min(99, Math.max(1, cdf((avg(top) - 55.2) / 3) * 100));
      assert.ok(Math.abs(game.view(s.before).qualifyChance - chance) <= 0.6, `seed ${c.seed}`);
      const { passed, marginSec } = s.view.qualifier.result;
      assert.ok(passed ? marginSec >= 1 : marginSec <= -1);
      assert.equal(s.view.qualifyChance, null);
      n += 1;
    }
  }
  assert.ok(n > 40);
});

test('6節：悔いの1区間。出来と声の札を区間に残して、1か所だけ入れ替えた並びを全部試し、いちばん速い1つ（入口からやり直して確かめる）', () => {
  const kinds = new Set();
  let meets = 0;
  for (let seed = 1; meets < 24 && seed < 200; seed += 1) {
    const entry = drive(game, start(seed), { pick: chooser(seed), until: (s) => s.phase === 'entry' });
    if (entry.phase !== 'entry') continue;
    meets += 1;
    const runnable = game.view(entry).members.filter((m) => m.canRun).map((m) => m.id);
    const lineup = D.rng.stream(seed, 'qa-regret').shuffle(runnable).slice(0, 8);
    // 区間ごとに「手の何枚目で走るか」を決め打ちにする（-1 は声なし）。札は並びによらないので、走り直しても同じ札が出る
    const calls = [-1, 0, -1, 1, -1, -1, 2, -1];
    const meet = (order) => {
      let k = 0;
      const s = drive(game, step(game, entry, { type: 'enter', lineup: order }).state, {
        pick: (a, state) => {
          if (a[0].type !== 'run') return a[0];
          const at = calls[k++];
          return { type: 'run', call: at < 0 ? null : state.day.hand[at] };
        },
        until: (x) => x.phase === 'result',
      });
      return game.view(s).result;
    };
    const actual = meet(lineup);
    const bench = runnable.filter((id) => !lineup.includes(id));
    const swapped = (i, j) => lineup.map((id, k) => (k === i ? lineup[j] : k === j ? lineup[i] : id));
    const replaced = (i, id) => lineup.map((x, k) => (k === i ? id : x));
    let best = 0;
    for (let i = 0; i < 8; i += 1) {
      for (let j = i + 1; j < 8; j += 1) best = Math.max(best, actual.total - meet(swapped(i, j)).total);
      for (const id of bench) best = Math.max(best, actual.total - meet(replaced(i, id)).total);
    }
    const r = actual.regret;
    if (!r) {
      assert.equal(best, 0, `seed ${seed}：直せる所があるのに null`);
      continue;
    }
    kinds.add(r.kind);
    assert.equal(r.gainSec, best, `seed ${seed}`);
    assert.equal(r.a.memberId, lineup[r.a.section - 1]);
    const order = r.kind === 'swap' ? swapped(r.a.section - 1, r.b.section - 1) : replaced(r.a.section - 1, r.b.memberId);
    if (r.kind === 'bench') assert.ok(bench.includes(r.b.memberId) && r.b.section === null);
    const again = meet(order);
    assert.deepEqual([again.total, again.rank], [actual.total - r.gainSec, r.rank]);
    const reach = again.won && !actual.won ? 'win' : again.seeded && !actual.seeded ? 'seed' : null;
    assert.equal(r.reach, reach);
  }
  assert.equal(meets, 24);
  assert.ok(kinds.has('bench') && kinds.has('swap'), [...kinds].join());
});

test('7節：終わり方は解任（続けて予選落ち。その時点で終わり）→名将（10年で優勝あり）→勇退（10年）。評判は年の終わりにだけ動く', () => {
  const seen = new Set();
  for (const c of CAREERS) {
    const h = c.view.history;
    const failed = h.map((y) => y.qualifier !== null && !y.qualifier.passed);
    // 続けて落ちた年で、評判が40に届かない最初の年（10年目は除く）
    let reputation = 0;
    let dismissedAt = -1;
    h.forEach((y, i) => {
      if (dismissedAt < 0 && i > 0 && i < 9 && failed[i] && failed[i - 1] && reputation < 40) dismissedAt = i;
      assert.equal(y.prestige.before, reputation, `seed ${c.seed} ${i + 1}年目`);
      reputation = move(reputation, y);
      assert.equal(y.prestige.after, reputation, `seed ${c.seed} ${i + 1}年目の評判`);
    });
    const want = dismissedAt >= 0 ? 'dismissed' : h.some((y) => y.won) ? 'legend' : 'retired';
    assert.equal(h.length, dismissedAt >= 0 ? dismissedAt + 1 : 10, `seed ${c.seed}：務めた年`);
    const k = c.view.contract;
    seen.add(want);
    assert.deepEqual([k.ending, k.endingLabel, k.cleared], [want, ENDINGS[want], want === 'legend'], `seed ${c.seed}`);
    assert.deepEqual(k.prestige, { before: 0, delta: reputation, after: reputation });
    for (const s of c.steps) {
      if (s.before.prestige !== s.out.state.prestige) assert.ok(s.out.events.some((e) => e.type === 'graduated'), `seed ${c.seed}：年の途中で評判が動いた`);
    }
  }
  // でたらめな操作では名将がまず出ないので、下の決め打ちで見る
  assert.ok(seen.has('dismissed') && seen.has('retired'), [...seen].join());
});

test('7節：名将は10年務めて優勝1回以上。優勝のあとでも、続けて落ちて評判が足りなければ解任（優勝の回数は残る）。評判は表のとおり', () => {
  const run = (plan) => {
    const one = load();
    let s = one.game.create({ seed: 11 });
    for (let i = 0; i < plan.length && s.phase !== 'contract'; i += 1) {
      one.D.config.qualifier.line = plan[i] === 'fail' ? 1000 : -1000;
      one.D.config.race.rivals.weakest = plan[i] === 'win' ? -1000 : 1000;
      s = drive(one.game, s, { until: (x) => x.year === i + 2 });
    }
    return one.game.view(s);
  };
  // 1年目だけ優勝（+12）、あとは走って最下位近く（+1 ずつ）→ 12 + 9 = 21
  const legend = run(['win', ...Array(9).fill('lose')]);
  assert.deepEqual([legend.year, legend.contract.ending, legend.contract.endingLabel, legend.contract.cleared, legend.contract.wins], [10, 'legend', '名将', true, 1]);
  assert.deepEqual(legend.contract.prestige, { before: 0, delta: 21, after: 21 });
  // 優勝(12) → 出場(13) → 落ちる(5) → 落ちる：評判5は40に届かないので解任（0 で止まる）
  const dropped = run(['win', 'lose', 'fail', 'fail']);
  assert.deepEqual([dropped.contract.ending, dropped.contract.cleared, dropped.contract.wins, dropped.contract.prestige.after], ['dismissed', false, 1, 0]);
});

test('3・7節：名門度は新入生の初期能力に最大+8。接待でも終わり方の名門度は同じ。名鑑に入るのは区間賞のある卒業生', () => {
  const carry = { prestige: 100, bestRank: null, records: Array(8).fill(null) };
  const mean = (s) => avg(s.candidates.map(totalOf));
  for (let seed = 1; seed <= 20; seed += 1) {
    assert.ok(Math.abs(mean(start(seed, { carry })) - mean(start(seed)) - 8) < 1e-6);
    assert.deepEqual(start(seed, { carry }).members, start(seed).members, '1年目に残っている部員には付かない');
  }
  let alumni = 0;
  for (const c of CAREERS) {
    const graduates = [];
    for (const s of c.steps) if (s.out.events.some((e) => e.type === 'graduated')) graduates.push(...game.view(s.before).members.filter((m) => m.grade === 4));
    assert.deepEqual(c.view.contract.alumni.map((a) => a.id), graduates.filter((m) => m.prizes > 0).map((m) => m.id), `seed ${c.seed}`);
    alumni += c.view.contract.alumni.length;
    const prizes = c.steps.filter((s) => s.action.type === 'run').map((s) => s.view.race.runs.at(-1));
    assert.equal(c.view.contract.prizes, prizes.filter((r) => r.isPrize).length);
    assert.equal(c.view.contract.records, prizes.filter((r) => r.isRecord).length);
  }
  assert.ok(alumni > 0);
});

test('7節：区間の記録は、区間新で書き換わり、次の年はその記録と比べる', () => {
  // どの区間賞も区間新になる記録（99999秒）から始め、必ず勝つようにして4年走る
  const one = load();
  one.D.config.qualifier.line = -1000;
  one.D.config.race.rivals.weakest = -1000;
  const old = { time: 99999, holder: { name: '前の 人', school: '前の大学' } };
  const best = Array(8).fill(old.time);
  let beaten = 0;
  let kept = 0;
  drive(one.game, one.game.create({ seed: 3, carry: { prestige: 0, bestRank: null, records: Array(8).fill(old) } }), {
    see: (before, action, out) => {
      if (action.type !== 'run') return;
      const run = out.events[0].run;
      const i = run.section - 1;
      assert.equal(run.isRecord, run.time < best[i], `${before.year}年目 ${run.section}区`);
      if (!run.isRecord) {
        kept += 1;
        return;
      }
      assert.equal(out.events.find((e) => e.type === 'sectionRecord').previous, best[i]);
      best[i] = run.time;
      beaten += 1;
    },
  });
  assert.ok(beaten >= 8 && kept > 0, `${beaten} / ${kept}`);
});

test('8節：接待は勧誘の候補の初期能力+6、特大以上がおよそ3倍、故障がおよそ半分', () => {
  for (let seed = 1; seed <= 20; seed += 1) {
    const [n, e] = ['normal', 'easy'].map((mode) => start(seed, { mode }));
    assert.ok(Math.abs(avg(e.candidates.map(totalOf)) - avg(n.candidates.map(totalOf)) - 6) < 1e-6);
    assert.deepEqual(e.members, n.members);
  }
  const count = { normal: [0, 0, 0, 0], easy: [0, 0, 0, 0] }; // 特大以上、リール、故障、部員×回
  for (let seed = 1; seed <= 250; seed += 1) {
    for (const mode of ['normal', 'easy']) {
      drive(game, start(seed, { mode }), {
        until: (s) => s.phase === 'train' && s.train.done === 3,
        see: (before, a, { state, events }) => {
          if (a.type !== 'train') return;
          const c = count[mode];
          c[0] += state.train.last.reels.filter((r) => r.tier === 'huge' || r.tier === 'dopa').length;
          c[1] += 5;
          c[2] += events.filter((x) => x.type === 'injured').length;
          c[3] += before.members.filter((m) => m.rest === 0).length;
        },
      });
    }
  }
  const huge = (m) => count[m][0] / count[m][1]; // 通常 4%、接待 0.12/1.08＝11.1%
  const hurt = (m) => count[m][2] / count[m][3]; // 通常 3%（先頭の操作は自校。夏だけの2倍は、行き先に替わってなくなった）、接待はその半分
  assert.ok(Math.abs(huge('normal') - 0.04) < 0.015 && Math.abs(huge('easy') - 0.111) < 0.025, `${huge('normal')} / ${huge('easy')}`);
  assert.ok(Math.abs(hurt('normal') - 0.03) < 0.006 && Math.abs(hurt('easy') - 0.015) < 0.005, `${hurt('normal')} / ${hurt('easy')}`);
});

test('1・2節（乱数の約束3）：並び方と声かけを変えても、翌年の候補と練習のリールは同じ', () => {
  let compared = 0;
  for (let seed = 1; seed <= 40; seed += 1) {
    const springs = [0, 1].map((style) => {
      const rows = {};
      let k = 0;
      drive(game, start(seed), {
        pick: (a, s) => {
          if (a[0].type === 'enter' && style) return { type: 'enter', lineup: a[0].lineup.slice().reverse() };
          if (a[0].type === 'run' && style) return a[(k++ + seed) % a.length];
          return a[0];
        },
        see: (before, a, { state }) => {
          const v = game.view(state);
          // 評判は成績で変わり、新入生の強さに効く（評判 ÷ 100 × 8）。その分を引くと同じになる
          if (v.phase === 'recruit') rows[`r${v.year}`] = state.candidates.map((c) => ({ ...c, abilities: Object.fromEntries(Object.entries(c.abilities).map(([k, x]) => [k, Math.round((x - state.prestige * 0.08) * 1e6) / 1e6])) }));
          if (a.type === 'train') rows[`t${v.year}-${state.train.done}`] = v.train.last.reels.map((r) => [r.tier, r.base]);
        },
      });
      return rows;
    });
    for (const key of Object.keys(springs[0])) {
      if (!springs[1][key]) continue; // 解任で年が減ることはある
      assert.deepEqual(springs[1][key], springs[0][key], `seed ${seed} ${key}`); // 能力が 1 か 100 で止まる候補はいない
      compared += 1;
    }
  }
  assert.ok(compared > 300);
});

// view の openings（卒業で空く区間）は段1の別名の表にあり、T-621 で消した。state の lastLineup は段4で使うので残る（api.md 11節）
test('3節・T-621：state の lastLineup は、直前に終わった年の正月の並び（朝の入れ替えのあとのもの。走らなかった年のあとと1年目は null）。view に openings はない', () => {
  const seen = { first: 0, notRan: 0, ran: 0 };
  for (const c of CAREERS) {
    let lineup = null; // 今年の正月の並び
    let last = null; // 去年の正月の並び（走らなかった年のあとは null）
    for (const s of c.steps) {
      if (s.action.type === 'recruit') {
        const before = game.view(s.before);
        assert.ok(!('openings' in before.recruit));
        assert.deepEqual(s.before.lastLineup, last, `seed ${c.seed} ${before.year}年目`);
        if (last) seen.ran += 1;
        else seen[before.year === 1 ? 'first' : 'notRan'] += 1;
      }
      if (s.action.type === 'enter') lineup = s.action.lineup.slice();
      if (s.action.type === 'swap') lineup[s.action.section - 1] = s.action.memberId;
      if (s.out.events.some((e) => e.type === 'graduated')) {
        last = lineup;
        lineup = null;
      }
    }
  }
  assert.ok(seen.first === CAREERS.length && seen.notRan > 5 && seen.ran > 100, JSON.stringify(seen));
});

test('3節・7節・T-621：部員の向く区間・素質・見立てと、名鑑の形は表のとおり。段1の別名は view にも profileView にも state にも保存にもない', () => {
  let alumni = 0;
  let closed = 0;
  let open = 0;
  let profile = D.save.emptyProfile();
  for (const c of CAREERS) {
    for (const s of c.steps) {
      for (const m of s.view.members) {
        const raw = s.out.state.members.find((x) => x.id === m.id);
        assert.ok(!('type' in m) && !('specialty' in m), '段1の別名');
        assert.deepEqual(m.sections, suitsView(raw.type));
        // 閉じているのは、その年に入った部員で、今年の練習が0回のあいだだけ。pace と read は、いつも片方だけが null
        const hidden = raw.grade === 1 && s.out.state.train.done === 0;
        assert.deepEqual([m.pace, m.read], hidden ? [null, readView(raw.read)] : [paceView(raw.pace), null], `seed ${c.seed} ${s.view.phase} ${m.id}`);
        if (hidden) closed += 1;
        else if (raw.grade === 1) open += 1;
      }
      assert.ok(!/"(specialty|stars|starsMax|starsLabel|openings)"/.test(JSON.stringify(s.out.state)), 'state に古い項目がある');
      assert.ok(!/"(type|specialty|stars|starsMax|starsLabel|openings)"/.test(JSON.stringify(s.view)), 'view に段1の別名がある');
      assert.ok(!/"(type|specialty|stars|starsMax|starsLabel)"/.test(JSON.stringify(s.out.events.filter((e) => e.type === 'joined').map((e) => e.members))), 'joined に段1の別名がある');
      // 部員と候補が state に持つのは key と数だけ（見せる形の sections・marks・odds は持たない）
      const PERSON = ['abilities', 'delta', 'grade', 'id', 'name', 'pace', 'prizes', 'read', 'rest', 'type'];
      for (const m of s.out.state.members) assert.deepEqual(Object.keys(m).sort(), PERSON);
      for (const m of s.out.state.candidates || []) assert.deepEqual(Object.keys(m).sort(), [...PERSON, 'index'].sort());
    }
    profile = D.save.settle(profile, c.end);
    for (const a of c.view.contract.alumni) {
      const raw = c.end.alumni.find((x) => x.id === a.id);
      assert.deepEqual(a.sections, suitsView(raw.type.key));
      assert.deepEqual(Object.keys(a).sort(), ['id', 'mode', 'name', 'prizes', 'rank', 'school', 'sections', 'titles', 'total'], '名鑑に素質は入れない');
      alumni += 1;
    }
  }
  assert.ok(closed > 100 && open > 100, `閉じている ${closed}、開いた ${open}`);
  const disk = D.save.pack({ profile, run: null });
  // 称号は保存しない（7節）。向く区間も保存しない
  assert.ok(!/"(specialty|stars|starsMax|starsLabel|sections|pace|read|titles)"/.test(disk), '保存の名鑑に、古い項目か素質か称号がある');
  const read = D.save.unpack(disk);
  assert.equal(read.broken, false);
  const shown = D.save.profileView(read.profile).alumni;
  assert.ok(alumni > 0 && shown.length > 0);
  for (const a of shown) {
    const kept = read.profile.alumni.find((x) => x.id === a.id);
    assert.deepEqual(a.sections, suitsView(kept.type.key));
    assert.ok(!('type' in a) && !('specialty' in a) && !('pace' in a) && !('read' in a));
  }
  assert.ok(read.profile.alumni.every((a) => Object.hasOwn(TYPES, a.type.key)), '保存の名鑑の1件に型がある');
});
