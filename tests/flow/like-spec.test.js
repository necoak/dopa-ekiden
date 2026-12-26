'use strict';
// 得意な天候（docs/api.md 11.5節「得意な天候」、backlog T-651 の条件1〜3・6・7、D-062・D-065・D-068）。
// 60秒・4つが20%ずつ・印を光らせるのは30%以上、は約束の数をここに書く（config は読まない）。
// 効き方は、得意な天候の割合を全部 0 にしたエンジンと、同じ操作で並べて比べる。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');
const C = require('./spec-calc.js');
const { walk } = require('./spec-play.js');

const D = loadEngineFast();
const Off = loadEngineFast();
for (const kind of Off.config.race.likes.kinds) kind.share = 0;

const SEC = 60;
const SHARE = 0.2;
const LIT = 30;
const LIKES = { rain: ['雨に強い', '雨'], snow: ['雪に強い', '雪'], hot: ['暑さに強い', '暑'], cold: ['寒さに強い', '寒'] };
const plain = (x) => JSON.parse(JSON.stringify(x));
// view から、得意な天候の項目だけを外す
const strip = (x) => JSON.parse(JSON.stringify(x, (k, v) => (k === 'like' || k === 'lit' ? undefined : v)));
const create = (engine, seed, mode = 'normal') => engine.engine.create({ seed, mode, school: { name: '遠野', color: 'white' } });

test('D-062・D-065：得意な天候は4つが20%ずつ・なしが20%（3000の種 × 30人）', () => {
  const counts = { rain: 0, snow: 0, hot: 0, cold: 0, none: 0 };
  const seeds = 3000;
  for (let seed = 1; seed <= seeds; seed += 1) {
    for (let i = 1; i <= 30; i += 1) counts[D.member.likeOf(seed, `m${String(i).padStart(3, '0')}`) || 'none'] += 1;
  }
  const all = seeds * 30;
  for (const [key, n] of Object.entries(counts)) assert.ok(Math.abs(n / all - SHARE) < 0.006, `${key} ${((n / all) * 100).toFixed(2)}%`);
});

test('T-651 の1：部員と候補の全員に付き、候補のとき・入部したあと・卒業まで同じ。能力・素質・見立て・型・学年を替えても変わらない', () => {
  let people = 0;
  let joined = 0;
  const rng = D.rng.stream(1, 'qa-like');
  for (let seed = 1; seed <= 80; seed += 1) {
    const seen = new Map(); // id → like
    walk(D, {
      seed,
      mode: seed % 3 === 0 ? 'easy' : 'normal',
      onState(state) {
        const view = D.engine.view(state);
        const list = [...view.members, ...(view.recruit ? view.recruit.candidates : [])];
        for (const m of list) {
          const like = m.like === null ? null : plain(m.like);
          if (like) assert.deepStrictEqual(like, { key: like.key, label: LIKES[like.key][0], mark: LIKES[like.key][1] });
          if (seen.has(m.id)) assert.deepStrictEqual(like, seen.get(m.id), `seed ${seed} ${m.id}`);
          else {
            seen.set(m.id, like);
            people += 1;
          }
        }
        if (view.phase === 'train') joined += 1;
        if (state.phase !== 'recruit') return;
        const scramble = (m) => ({
          ...m,
          abilities: Object.fromEntries(C.ABILITIES.map((a) => [a, 1 + rng.int(99)])),
          pace: rng.pick(Object.keys(C.PACE_TIMES)),
          read: rng.pick(Object.keys(C.READS)),
          type: rng.pick(Object.keys(C.TYPES)),
          grade: m.grade,
        });
        const other = D.engine.view({ ...state, members: state.members.map(scramble), candidates: state.candidates.map(scramble) });
        assert.deepStrictEqual(plain([...other.members, ...other.recruit.candidates].map((m) => m.like)), plain(list.map((m) => m.like)), `seed ${seed}`);
      },
    });
  }
  assert.ok(people > 1200 && joined > 500, `${people} ${joined}`);
});

// 得意な天候ありで契約を進め、大会のたびに、同じ state・同じ操作の「なし」の大会を横に並べる
// （年をまたいで並べると、順位の違いで区間賞の本番力 +3 が別の人に付き、部員が食い違うため）
function races(seed, mode, onRun) {
  const rng = D.rng.stream(seed, 'qa-like-pair');
  let on = create(D, seed, mode);
  let off = null;
  while (on.phase !== 'contract') {
    const actions = D.engine.actions(on);
    let action = actions[0];
    if (on.phase === 'recruit') action = rng.pick(actions);
    if (on.phase === 'race') action = rng.pick(actions.filter((a) => a.type !== 'deal'));
    const a = D.engine.apply(on, action);
    assert.ok(a.state !== on, `seed ${seed} 断られた ${JSON.stringify(action)}`);
    if (action.type === 'enter') off = Off.engine.apply(on, action).state;
    else if (on.phase === 'race' && action.type !== 'next') {
      const b = Off.engine.apply(off, action);
      assert.ok(b.state !== off, `seed ${seed} なしの側で断られた ${JSON.stringify(action)}`);
      off = b.state;
      if (action.type === 'run') onRun(a.state, off);
    }
    on = a.state;
  }
}

test('T-651 の2：その天候の日は、どの区間でも60秒速い（自分もライバルも）。役・札・アクシデントは動かず、晴れの日は1秒も変わらない', () => {
  let mine = 0;
  let mineLiked = 0;
  const rival = {}; // 天候 → [60秒速かった数, 全部]
  let sunny = 0;
  for (let seed = 1; seed <= 250; seed += 1) {
    let carried = new Map(); // 校名 → この大会の、ここまでの差
    races(seed, 'normal', (a, b) => {
      if (a.day.calls.length === 1) carried = new Map();
      const va = D.engine.view(a);
      const vb = Off.engine.view(b);
      const run = va.race.runs[va.race.runs.length - 1];
      const base = vb.race.runs[vb.race.runs.length - 1];
      const weather = va.race.weather[run.section <= 4 ? 'out' : 'back'].key;
      const me = va.members.find((m) => m.id === run.memberId);
      const liked = Boolean(me.like) && me.like.key === weather;
      const at = `seed ${seed} ${run.section}区 ${weather}`;
      assert.deepStrictEqual([run.memberId, run.tier, run.accident && run.accident.sec, run.call], [base.memberId, base.tier, base.accident && base.accident.sec, base.call], at);
      assert.equal(run.time, base.time - (liked ? SEC : 0), `${at} 自分のタイム`);
      assert.deepStrictEqual(run.like ? plain(run.like) : null, liked ? { key: weather, label: LIKES[weather][0], sec: SEC } : null, `${at} 走ったあとの1文`);
      assert.deepStrictEqual(plain(a.day.hand), plain(b.day.hand), `${at} 次の札`);
      mine += 1;
      if (liked) mineLiked += 1;
      for (const team of va.race.standings) {
        if (team.isMine) continue;
        const diff = team.total - vb.race.standings.find((t) => t.name === team.name).total;
        const step = diff - (carried.get(team.name) || 0);
        carried.set(team.name, diff);
        assert.ok(step === 0 || step === -SEC, `${at} ${team.name} の差 ${step}`);
        if (weather === 'sunny') {
          assert.equal(step, 0, `${at} 晴れの日にライバルが速くなった`);
          sunny += 1;
        } else {
          const row = (rival[weather] = rival[weather] || [0, 0]);
          row[0] += step === -SEC ? 1 : 0;
          row[1] += 1;
        }
      }
    });
  }
  assert.ok(mine > 3000 && sunny > 3000, `${mine} ${sunny}`);
  assert.ok(Math.abs(mineLiked / mine - SHARE * 0.6) < 0.06, `自分の区間のうち ${((mineLiked / mine) * 100).toFixed(1)}%`);
  for (const key of Object.keys(LIKES)) {
    const [hit, all] = rival[key];
    assert.ok(all > 800 && Math.abs(hit / all - SHARE) < 0.03, `ライバル ${key} ${((hit / all) * 100).toFixed(1)}%（${all}）`);
  }
});

test('T-651 の3・6：天候が決まるまで（勧誘・練習・区間エントリー）は、印のほかは何も変わらない。光る印は、予報で30%以上ある人', () => {
  let entries = 0;
  let lit = 0;
  for (let seed = 301; seed <= 420; seed += 1) {
    walk(D, {
      seed,
      mode: seed % 3 === 0 ? 'easy' : 'normal',
      onState(on) {
      if (!['recruit', 'train', 'entry'].includes(on.phase)) return;
      const va = D.engine.view(on);
      const vb = Off.engine.view(on);
      const at = `seed ${seed} ${on.year}年目 ${on.phase}`;
      assert.deepStrictEqual(strip(va), strip(vb), at);
      if (on.phase === 'recruit') assert.deepStrictEqual(plain(D.engine.recruitBoard(on, [0, 3])), plain(Off.engine.recruitBoard(on, [0, 3])), at);
      if (on.phase !== 'entry') return;
      entries += 1;
      const percent = (key) => Math.max(...['out', 'back'].map((leg) => (va.entry.forecast[leg].odds.find((o) => o.key === key) || { percent: 0 }).percent));
      const want = va.members.filter((m) => m.canRun && m.like && percent(m.like.key) >= LIT).map((m) => m.id);
      assert.deepStrictEqual(plain(va.entry.lit), plain(want), `${at} lit`);
      lit += want.length;
      },
    });
  }
  assert.ok(entries > 200 && lit > 500, `${entries} ${lit}`);
});

test('T-651 の4：朝のすすめの like は、入る人の得意な天候がその日の天候のときだけ。何割の朝に聞くかを測る', () => {
  const rate = {}; // 天候 → [すすめあり, そのうち like, 全部]
  for (let seed = 1; seed <= 600; seed += 1) {
    walk(D, {
      seed,
      onState(state) {
        if (state.phase !== 'race') return;
        const view = D.engine.view(state);
        const ran = view.race.runs.length;
        if ((ran !== 0 && ran !== 4) || view.race.swaps.length > (ran ? 1 : 0)) return;
        const weather = view.race.weather[ran ? 'back' : 'out'].key;
        const advice = view.race.advice;
        const row = (rate[weather] = rate[weather] || [0, 0, 0]);
        row[2] += 1;
        if (!advice) return;
        row[0] += 1;
        const incoming = view.members.find((m) => m.id === advice.in.id);
        const liked = Boolean(incoming.like) && incoming.like.key === weather;
        assert.deepStrictEqual(advice.like ? plain(advice.like) : null, liked ? plain(incoming.like) : null, `seed ${seed} ${weather}`);
        if (advice.reason.key === 'like') assert.ok(liked, `seed ${seed} 理由が like なのに、得意でない`);
        if (liked) row[1] += 1;
        assert.ok(advice.sec >= 15, `seed ${seed} ${advice.sec}秒`);
      },
    });
  }
  const bad = Object.entries(rate).filter(([k]) => k !== 'sunny');
  const all = bad.reduce((n, [, r]) => n + r[2], 0);
  const asked = bad.reduce((n, [, r]) => n + r[0], 0);
  console.log(`# 悪天候の朝にすすめが出る割合 ${((asked / all) * 100).toFixed(1)}%（${asked}/${all}）。天候ごと [すすめ, うち得意, 朝] ${JSON.stringify(rate)}`);
  assert.ok(all > 600, String(all));
  // T-651 の条件5：35% を下回るか 65% を超えたら PO へ
  assert.ok(asked / all >= 0.35 && asked / all <= 0.65, `${((asked / all) * 100).toFixed(1)}%`);
});
