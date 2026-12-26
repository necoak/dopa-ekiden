'use strict';
// 勧誘の表（docs/api.md 11.5節「勧誘の表（T-648）」と「作ってみて決まったこと」、11.6節の見込みの表、backlog T-648 の条件2〜5・8・12）。
// 期待値は spec-calc.js で組み直す。エンジンの計算（advice.js）は呼ばない。
//
// 読み方を決めた所（約束の文にないもの）：
//   ・候補の5つの能力は「向く区間から分かる型の選手で、総合が画面の整数」（D-051）
//   ・候補の grown・spread の「いちばん向く区間」は、見込みの正月の適性（区間のメニューで育てた数）がいちばん高い区間
//   ・伸びを 100 で止めるぶんは、役ごとに引く

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');
const C = require('./spec-calc.js');
const { walk } = require('./spec-play.js');

const D = loadEngineFast();
const YEARS = 4; // 契約の長さ（T-650 で10年になる）

const nosOf = (list) => list.map((s) => s.no).join(',');
const typeOf = (sections) => Object.values(C.TYPES).find((t) => t.suits === nosOf(sections));
const plain = (x) => JSON.parse(JSON.stringify(x));

// この春の「人」を、約束から組み直す → { isLastYear, members, candidates, byId }
function expected(state, view) {
  const isLastYear = state.year === YEARS;
  const rounds = isLastYear ? C.YEAR : [...C.YEAR, ...C.YEAR];
  const members = [...state.members]
    .sort((a, b) => b.grade - a.grade)
    .map((m) => {
      const paceTimes = C.paceTimesOf(m, false); // 春の勧誘では、全員の素質が開いている
      const nextFits = C.SECTIONS.map((s, i) => C.fit(C.growRounds(m.abilities, rounds, { mode: state.mode, menu: s.no, paceTimes }, m.rest), C.SECTIONS[i]));
      return { id: m.id, m, grade: m.grade, leaves: m.grade === 4, now: C.fits(m.abilities), next: isLastYear || m.grade < 4 ? nextFits : null };
    });
  const candidates = view.recruit.candidates.map((c) => {
    const type = typeOf(c.sections);
    const base = c.total - Object.values(type.bonus).reduce((a, b) => a + b, 0) / 5;
    const abilities = Object.fromEntries(C.ABILITIES.map((a) => [a, base + (type.bonus[a] || 0)]));
    const paceTimes = C.readPaceTimes(c.read.key);
    const options = { mode: state.mode, paceTimes };
    const next = C.SECTIONS.map((s, i) => C.fit(C.growRounds(abilities, rounds, { ...options, menu: s.no }), C.SECTIONS[i]));
    const menu = next.indexOf(Math.max(...next)) + 1;
    const toEnd = Array.from({ length: YEARS - state.year + 1 }, () => C.YEAR).flat(); // 1年生なので、卒業（4年）より契約の終わりが先か同じ
    const endOf = (times) => C.total(C.growRounds(abilities, toEnd, { mode: state.mode, paceTimes: times, menu }));
    const odds = Object.entries(C.READS[c.read.key]);
    const meanEnd = (list) => list.reduce((sum, [p, prob]) => sum + prob * endOf(C.PACE_TIMES[p]), 0) / list.reduce((sum, [, prob]) => sum + prob, 0);
    const hits = odds.filter(([p]) => C.HIT_PACES.includes(p));
    const misses = odds.filter(([p]) => !C.HIT_PACES.includes(p));
    const spread = hits.length && misses.length
      ? { hit: C.shown(meanEnd(hits)), miss: C.shown(meanEnd(misses)), percent: Math.round(hits.reduce((sum, [, p]) => sum + p * 100, 0)) }
      : null;
    return { id: c.id, index: c.index, next, end: endOf(paceTimes), spread };
  });
  return { isLastYear, members, candidates };
}

// picks を取ったときの、見込みの並びに入りうる人
const poolOf = (exp, picks) => [
  ...exp.members.filter((p) => exp.isLastYear || !p.leaves).map((p) => ({ id: p.id, fits: p.next, isNew: false })),
  ...picks.map((i) => {
    const c = exp.candidates.find((x) => x.index === i);
    return { id: c.id, fits: c.next, isNew: true };
  }),
];
const bestScore = (pool) => C.bestLineup(pool.map((p) => p.fits)).score;
const scoreOfBoard = (pool, board) =>
  C.scoreOf(pool.map((p) => p.fits), board.next.map((n) => (n.id === null ? null : pool.findIndex((p) => p.id === n.id))));

const subsets = (list, max) => list.reduce((acc, x) => [...acc, ...acc.filter((s) => s.length < max).map((s) => [...s, x])], [[]]);

// 約束の外れを数えて、はじめの数件を見せる
function tally() {
  const bad = {};
  const counts = {};
  return {
    check(key, ok, info) {
      counts[key] = (counts[key] || 0) + 1;
      if (!ok) (bad[key] = bad[key] || []).push(info);
    },
    counts,
    done(label) {
      const summary = Object.fromEntries(Object.entries(bad).map(([k, v]) => [k, { n: v.length, of: counts[k], first: v.slice(0, 3) }]));
      assert.deepStrictEqual(summary, {}, label);
    },
  };
}

test('T-648：いま・部員と候補の8区間・来年（正月）の見込み・当たりとはずれを、約束から数え直す（120契約の全部の春）', () => {
  const t = tally();
  let springs = 0;
  let lastSprings = 0;
  let spreads = 0;
  for (let seed = 1; seed <= 120; seed += 1) {
    walk(D, {
      seed,
      mode: seed % 3 === 0 ? 'easy' : 'normal',
      onState(state) {
        if (state.phase !== 'recruit') return;
        springs += 1;
        const view = D.engine.view(state);
        const grid = view.recruit.grid;
        const exp = expected(state, view);
        const at = `seed ${seed} ${state.year}年目`;
        if (exp.isLastYear) lastSprings += 1;
        t.check('isLastYear', grid.isLastYear === exp.isLastYear, at);
        t.check('部員の順', grid.members.map((m) => m.memberId).join() === exp.members.map((m) => m.id).join(), at);

        // いま：いちばん速い並び（天候は見ない）
        const current = exp.members.map((p) => p.now);
        const chosen = grid.now.map((n) => exp.members.findIndex((p) => p.id === n.memberId));
        t.check('いまの並びが最速', C.bestLineup(current).score - C.scoreOf(current, chosen.map((i) => (i < 0 ? null : i))) < 1e-6, at);
        grid.now.forEach((n, i) => {
          const p = exp.members.find((x) => x.id === n.memberId);
          t.check('いまの値', n.no === i + 1 && n.value === C.show(p.now[i]) && n.rank === C.rankOf(p.now[i]) && n.leaves === p.leaves, `${at} ${i + 1}区`);
          t.check('いまは sections の走者', view.recruit.sections[i].runner.memberId === n.memberId, `${at} ${i + 1}区`);
        });
        for (const gm of grid.members) {
          const p = exp.members.find((x) => x.id === gm.memberId);
          const running = grid.now.find((n) => n.memberId === gm.memberId);
          t.check('学年と4年の印', gm.grade === p.grade && gm.leaves === p.leaves, `${at} ${gm.memberId}`);
          t.check('at', gm.at === (running ? running.no : null), `${at} ${gm.memberId}`);
          t.check('部員のいまの8区間', JSON.stringify(plain(gm.now)) === JSON.stringify(p.now.map(C.shown)), `${at} ${gm.memberId}`);
          const want = p.next && p.next.map(C.shown);
          t.check('部員の来年の8区間', JSON.stringify(plain(gm.next)) === JSON.stringify(want), `${at} ${gm.memberId} ${JSON.stringify(plain(gm.next))} ≠ ${JSON.stringify(want)}`);
        }
        t.check('候補の数', grid.candidates.length === 6 && grid.candidates.every((c, i) => c.index === view.recruit.candidates[i].index), at);
        for (const gc of grid.candidates) {
          const c = exp.candidates.find((x) => x.index === gc.index);
          t.check('候補の来年の8区間', JSON.stringify(plain(gc.next)) === JSON.stringify(c.next.map(C.shown)), `${at} 候補${gc.index}`);
          t.check('候補の契約の終わり', JSON.stringify(plain(gc.grown)) === JSON.stringify(C.shown(c.end)), `${at} 候補${gc.index} ${JSON.stringify(plain(gc.grown))} ≠ ${c.end}`);
          t.check('当たりとはずれ', JSON.stringify(plain(gc.spread)) === JSON.stringify(c.spread), `${at} 候補${gc.index} ${JSON.stringify(plain(gc.spread))} ≠ ${JSON.stringify(c.spread)}`);
          if (gc.spread) spreads += 1;
        }
      },
    });
  }
  t.done('表の数');
  assert.ok(springs > 300 && lastSprings > 50 && spreads > 300, `場面の数：春 ${springs}・最後の年 ${lastSprings}・賭け ${spreads}`);
});

test('T-648：取った候補ごとの来年の並び・抜け・down・次のおすすめと理由（40契約の全部の春 × 取り方42通り）', () => {
  const t = tally();
  const keys = {};
  let boards = 0;
  for (let seed = 201; seed <= 240; seed += 1) {
    walk(D, {
      seed,
      mode: seed % 4 === 0 ? 'easy' : 'normal',
      onState(state) {
        if (state.phase !== 'recruit') return;
        const view = D.engine.view(state);
        const grid = view.recruit.grid;
        const exp = expected(state, view);
        const before = JSON.stringify(state);
        for (const picks of subsets(exp.candidates.map((c) => c.index), 3)) {
          const at = `seed ${seed} ${state.year}年目 [${picks}]`;
          const pool = poolOf(exp, picks);
          const board = plain(D.engine.recruitBoard(state, picks));
          boards += 1;
          t.check('8区間', board.next.length === 8 && board.next.every((n, i) => n.no === i + 1), at);
          const ids = board.next.map((n) => n.id).filter((id) => id !== null);
          t.check('並びの人', new Set(ids).size === ids.length && ids.every((id) => pool.some((p) => p.id === id)), at);
          t.check('抜けの数', board.next.filter((n) => n.id === null).length === Math.max(0, 8 - pool.length), at);
          t.check('いちばん速い並び', bestScore(pool) - scoreOfBoard(pool, board) < 1e-6, `${at} ${bestScore(pool)} > ${scoreOfBoard(pool, board)}`);
          board.next.forEach((n, i) => {
            const p = pool.find((x) => x.id === n.id);
            t.check('値と新入生の印', p ? n.value === C.show(p.fits[i]) && n.rank === C.rankOf(p.fits[i]) && n.isNew === p.isNew : n.value === null && n.rank === null && n.isNew === false, `${at} ${i + 1}区`);
            const wantDown = !exp.isLastYear && n.id !== null && grid.now[i].leaves && n.value < grid.now[i].value;
            t.check('down', n.down === wantDown, `${at} ${i + 1}区 down=${n.down} id=${n.id} いま${grid.now[i].value}→${n.value}`);
          });

          if (picks.length === 3) {
            t.check('3人取ったら、すすめない', board.suggest === null, at);
            continue;
          }
          const rest = exp.candidates.filter((c) => !picks.includes(c.index));
          const now = bestScore(pool);
          const tries = rest.map((c) => ({ c, score: bestScore(poolOf(exp, [...picks, c.index])) }));
          const s = board.suggest;
          const picked = tries.find((x) => x.c.index === s.index);
          t.check('すすめは残りの候補', Boolean(picked), at);
          if (!picked) continue;
          keys[s.reason.key] = (keys[s.reason.key] || 0) + 1;
          const top = Math.max(...tries.map((x) => x.score));
          const quiet = ['grow', 'bench'].includes(s.reason.key);
          if (!quiet) {
            t.check('いちばん縮む人', top - picked.score < 1e-6, `${at} すすめ${s.index} ${picked.score} < ${top}`);
            const tied = tries.filter((x) => top - x.score < 1e-6);
            t.check('同じなら契約の終わりが高いほう', picked.c.end > Math.max(...tied.map((x) => x.c.end)) - 1e-6, at);
            t.check('縮む秒', Math.abs(s.sec - (picked.score - now)) <= 4, `${at} sec=${s.sec} 実際${(picked.score - now).toFixed(1)}`);
          } else {
            // grow・bench は「控えの見込み」と言うので、並びに入らない人がいるなら、並びに入る人はすすめない
            // （契約の終わりがいちばんの人、という約束は、下の別のテストで見る）
            const benched = rest.filter((c) => !plain(D.engine.recruitBoard(state, [...picks, c.index])).next.some((n) => n.id === c.id));
            if (benched.length) t.check('控えの理由で、並びに入る人をすすめない', benched.some((c) => c.index === s.index), at);
            t.check('grow・bench は区間なし・0秒', s.reason.section === null && s.sec === 0, at);
            t.check('grow は途中の年、bench は最後の年', (s.reason.key === 'bench') === exp.isLastYear, at);
          }

          // 理由と表の数が食い違わない
          const after = plain(D.engine.recruitBoard(state, [...picks, s.index]));
          const better = after.next.map((n, i) => n.value !== null && (board.next[i].value === null || n.value > board.next[i].value));
          if (quiet) {
            t.check('grow・bench は、表の数がどこもよくならないか、1秒も縮まない', better.every((b) => !b) || top - now < 0.5, `${at} ${s.reason.key} 縮み${(top - now).toFixed(2)}`);
            continue;
          }
          const i = s.reason.section.no - 1;
          const was = board.next[i];
          const is = after.next[i];
          t.check('理由の区間が、表でよくなる', better[i], `${at} ${s.reason.key} ${i + 1}区 ${was.value}→${is.value}`);
          if (s.reason.key === 'empty') t.check('empty は抜けが埋まる', was.id === null && is.id !== null, `${at} ${i + 1}区`);
          else if (s.reason.key === 'leave') t.check('leave は、4年が抜けて弱くなる区間', was.id !== null && grid.now[i].leaves && was.value < grid.now[i].value, `${at} ${i + 1}区`);
          else if (s.reason.key === 'faster') t.check('faster は、抜けでも弱くなる区間でもない', was.id !== null && !was.down, `${at} ${i + 1}区`);
          else t.check('理由の key', false, `${at} ${s.reason.key}`);
          const own = after.next.findIndex((n) => n.id === picked.c.id);
          if (own >= 0 && better[own]) t.check('本人の区間がよくなるなら、そこを言う', i === own, `${at} 本人${own + 1}区 理由${i + 1}区`);
        }
        t.check('state を変えない', JSON.stringify(state) === before, `seed ${seed}`);
      },
    });
  }
  t.done('来年の並びとおすすめ');
  assert.ok(boards > 4000 && ['empty', 'leave', 'faster', 'grow', 'bench'].every((k) => keys[k] > 0), `${boards} ${JSON.stringify(keys)}`);
});

test('T-648：縮まないときのすすめ（grow・bench）は、契約の終わりの見込みがいちばん高い人（api.md 11.5節。表に出ている数で比べる）', () => {
  const bad = { grow: [], bench: [] };
  let quiet = 0;
  for (let seed = 1; seed <= 600; seed += 1) {
    walk(D, {
      seed,
      onState(state) {
        if (state.phase !== 'recruit') return;
        const { grid } = D.engine.view(state).recruit;
        const picks = [];
        for (let k = 0; k < 3; k += 1) {
          const { suggest } = D.engine.recruitBoard(state, picks); // おすすめのとおりに3人
          if (bad[suggest.reason.key]) {
            quiet += 1;
            const rest = grid.candidates.filter((c) => !picks.includes(c.index));
            const own = rest.find((c) => c.index === suggest.index).grown.value;
            const top = Math.max(...rest.map((c) => c.grown.value));
            if (own < top) bad[suggest.reason.key].push(`seed ${seed} ${state.year}年目 取った[${picks}] すすめ${suggest.index}=${own} 表の最大${top}`);
          }
          picks.push(suggest.index);
        }
      },
    });
  }
  assert.ok(quiet > 500, String(quiet));
  const summary = Object.fromEntries(Object.entries(bad).filter(([, v]) => v.length).map(([k, v]) => [k, { n: v.length, of: quiet, first: v.slice(0, 3) }]));
  assert.deepStrictEqual(summary, {}, '契約の終わりがもっと高い候補が、表に見えている');
});

test('T-648 の条件12：候補の能力と素質だけを替えても、view と recruitBoard と操作が1文字も変わらない', () => {
  let springs = 0;
  for (let seed = 301; seed <= 360; seed += 1) {
    const rng = D.rng.stream(seed, 'qa-grid-leak');
    walk(D, {
      seed,
      onState(state) {
        if (state.phase !== 'recruit') return;
        springs += 1;
        const picks = subsets(state.candidates.map((c) => c.index), 3);
        const snapshot = (s) => JSON.stringify([D.engine.view(s), picks.map((p) => D.engine.recruitBoard(s, p)), D.engine.actions(s)]);
        const changed = {
          ...state,
          candidates: state.candidates.map((c) => {
            // 画面に出る総合（切り捨て）は同じまま、5つの能力を作り直し、素質は見立てでありうる別のものにする
            const raw = C.ABILITIES.map(() => 10 + rng.int(60) + rng.next());
            const shift = Math.floor(C.total(c.abilities) + 1e-9) + 0.5 - raw.reduce((a, b) => a + b, 0) / 5;
            const abilities = Object.fromEntries(C.ABILITIES.map((a, i) => [a, raw[i] + shift]));
            return { ...c, abilities, pace: rng.pick(Object.keys(C.READS[c.read])) };
          }),
        };
        assert.equal(snapshot(changed), snapshot(state), `seed ${seed} ${state.year}年目`);
      },
    });
  }
  assert.ok(springs > 150, String(springs));
});

test('T-648：recruitBoard は、勧誘の局面でない・知らない番号・重なり・4人以上を例外にする。重さは端末で困らない', () => {
  const state = D.engine.create({ seed: 9, mode: 'normal', school: { name: '遠野', color: 'white' } });
  const ids = state.candidates.map((c) => c.index);
  for (const picks of [[99], [ids[0], ids[0]], ids.slice(0, 4), [ids[0], undefined], 'x', null]) {
    assert.throws(() => D.engine.recruitBoard(state, picks), `picks ${JSON.stringify(picks)}`);
  }
  const trained = D.engine.apply(state, D.engine.actions(state)[0]).state;
  assert.throws(() => D.engine.recruitBoard(trained, []));
  // このコンテナは混むことがあるので、まんなかの値で見る（約束は grid と recruitBoard で5ミリ秒。ここは暴走だけを見張って 40ミリ秒）
  const times = [];
  for (let i = 0; i < 40; i += 1) {
    const from = process.hrtime.bigint();
    void D.engine.view(state).recruit.grid;
    D.engine.recruitBoard(state, []);
    times.push(Number(process.hrtime.bigint() - from) / 1e6);
  }
  times.sort((a, b) => a - b);
  console.log(`# grid と recruitBoard：中央値 ${times[20].toFixed(2)}ms`);
  assert.ok(times[20] < 40, `${times[20]}ms`);
});
