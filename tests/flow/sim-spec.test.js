'use strict';
// 自動プレイの決め方と、同じシードの再現（持ち主：qa）。企画書11節、docs/backlog.md「自動プレイの決め方」、docs/api.md 9.5節・11.2節から書く。
// 決め方：Dopa.sim.choose の操作を、決め方の表から書いた選びと1手ずつ突き合わせる。
// 道具は sim-kit.js。3本に分けてある（H-036）。

const test = require('node:test');
const {
  assert, load, D, game, SECTIONS, BASE, SHARES, mixSec, tierSec, MEAN_SLIP, yearsOfRookie, expectedPicks, sorted, sum, cheapest, RARES, CARD_AIS, CALL_AIS, bestValue, grownBy, grow, guess, triples, PLACE_AIS, MENU_AIS, CHANCE, person, LOTTERY,
} = require('./sim-kit.js');

test('決め方の表のとおり：勧誘・並べ方（fit は別の解き方の最小と一致）・声の札。72契約', () => {
  const seen = { fit: 0, ...Object.fromEntries(CALL_AIS.map((k) => [k, 0])), dealtDealer: 0, dealtEarly: 0, waited: 0, notBest: 0, had: 0, lacked: 0 };
  assert.deepEqual(D.config.call.kinds.map((k) => k.key), CARD_AIS, '声の札の種類');
  for (let seed = 1; seed <= 72; seed += 1) {
    const ai = { ...BASE, call: CALL_AIS[seed % CALL_AIS.length] };
    let state = game.create({ seed: 7000 + seed, mode: seed % 4 ? 'normal' : 'easy' });
    while (state.phase !== 'contract') {
      const v = game.view(state);
      const action = D.sim.choose(state, ai);
      if (v.phase === 'recruit') {
        // 勧誘 total：見えている総合の高い順に3人。同じなら番号の小さいほう
        const top = v.recruit.candidates.slice().sort((a, b) => b.total - a.total || a.index - b.index).slice(0, 3);
        assert.deepEqual(action.picks.slice().sort(), top.map((c) => c.index).sort());
        assert.throws(() => D.sim.choose(state, { ...ai, recruit: 'rumor' }), '段1の別名の AI は T-621 で消した');
      }
      if (v.phase === 'entry') {
        const able = v.members.filter((m) => m.canRun);
        const of = (lineup) => sum(lineup.map((id, s) => v.entry.fits[id][s].sec));
        assert.equal(of(action.lineup), cheapest(SECTIONS.map((_, s) => able.map((m) => v.entry.fits[m.id][s].sec))), `seed ${seed}`);
        // 企画書11節の「適性×係数の合計がいちばん大きい」とは、秒の丸め（8区間で最大8秒）の分しか違わない
        const value = (id, s) => {
          const person = state.members.find((m) => m.id === id);
          return sum(Object.entries(SECTIONS[s][0]).map(([k, w]) => person.abilities[k] * w)) * SECTIONS[s][1];
        };
        const best = -cheapest(SECTIONS.map((_, s) => able.map((m) => -value(m.id, s))));
        assert.ok(best - sum(action.lineup.map(value)) <= 8 + 1e-9);
        const total = D.sim.choose(state, { ...ai, lineup: 'total' }).lineup.map((id) => able.find((m) => m.id === id).total);
        assert.deepEqual(total, able.map((m) => m.total).sort((a, b) => b - a).slice(0, 8));
        assert.deepEqual(D.sim.choose(state, { ...ai, lineup: 'auto' }).lineup, v.entry.auto);
        seen.fit += 1;
      }
      if (v.phase === 'race' && !v.race.done) {
        const { next, choices, dealsLeft } = v.race;
        const best = choices.find((c) => c.best).call;
        const hand = choices.map((c) => c.call);
        const rank = (c) => RARES.indexOf(c.rare);
        // 'dealer' は4区から、'early' は1区から、手に激レア以上がなければ引き直す（残りがあるかぎり）
        const redeal = dealsLeft > 0 && (ai.call === 'early' || (ai.call === 'dealer' && next >= 4)) && choices.every((c) => rank(c) < RARES.indexOf('super'));
        const where = `seed ${seed} ${v.year}年目 ${next}区（${ai.call}）`;
        if (redeal) {
          assert.deepEqual(action, { type: 'deal' }, where);
          seen[ai.call === 'dealer' ? 'dealtDealer' : 'dealtEarly'] += 1;
        } else {
          assert.equal(action.type, 'run', where);
          if (ai.call === 'advised' || ai.call === 'dealer' || ai.call === 'early') assert.equal(action.call, best, where);
          if (ai.call === 'left') assert.equal(action.call, hand[0], where);
          if (CARD_AIS.includes(ai.call)) {
            assert.equal(action.call, hand.includes(ai.call) ? ai.call : best, where);
            seen[hand.includes(ai.call) ? 'had' : 'lacked'] += 1;
          }
          if (ai.call === 'rarest') assert.equal(action.call, choices.reduce((a, c) => (rank(c) > rank(a) ? c : a)).call, where); // 同じなら左
          if (ai.call === 'random') {
            assert.ok(hand.includes(action.call), where);
            assert.deepEqual(D.sim.choose(state, ai), action, `${where}：同じ state で違う選び`);
          }
          if (action.call !== best) seen.notBest += 1;
          if (ai.call === 'dealer' && next < 4 && choices.every((c) => rank(c) < RARES.indexOf('super')) && dealsLeft > 0) seen.waited += 1;
          seen[ai.call] += 1;
        }
        assert.deepEqual(D.sim.choose(state, { ...ai, call: 'none' }), { type: 'run', call: null });
        assert.deepEqual(D.sim.choose(state, { ...ai, call: 'advised' }), { type: 'run', call: best }, `${where}：おすすめの人は引き直さない`);
      }
      state = game.apply(state, action).state;
    }
  }
  assert.ok(seen.fit > 80 && CALL_AIS.every((k) => seen[k] > 100) && seen.dealtDealer > 20 && seen.dealtEarly > 20 && seen.waited > 50 && seen.notBest > 50 && seen.had > 100 && seen.lacked > 100, JSON.stringify(seen));
});

test('段2の決め方：並べ方 forecast（予報での秒の期待値が最小）・札 snow（雪の峠で「落ち着け」が手にあれば、それ）・入れ替え morning（1秒以上よくなるいちばんの1つ）。160契約', () => {
  assert.deepEqual(Object.values(SHARES).map((x) => Math.round(x * 100)), [41, 21, 9, 16, 14]);
  const seen = { lineup: 0, differs: 0, snowCalm: 0, snowNone: 0, swap: 0, stay: 0 };
  const ties = [];
  for (let seed = 1; seed <= 160; seed += 1) {
    // 並べ方を forecast にすると朝の入れ替えはまれなので、半分は おまかせ（天候も秒も見ない）の並びで入れ替えを多く出す
    const ai = { ...BASE, lineup: seed <= 60 ? 'forecast' : 'auto', call: 'snow', swap: 'morning' };
    let state = game.create({ seed: 8100 + seed, mode: 'normal' });
    while (state.phase !== 'contract') {
      const v = game.view(state);
      const action = D.sim.choose(state, ai);
      const person = (id) => Object.fromEntries(v.members.find((m) => m.id === id).abilities.map((a) => [a.key, a.value]));
      if (v.phase === 'entry' && ai.lineup === 'forecast') {
        const able = v.members.filter((m) => m.canRun);
        const expected = (id, s) => {
          const a = person(id);
          const { sec, slip } = v.entry.fits[id][s];
          return sec + sum(v.entry.forecast[s < 4 ? 'out' : 'back'].odds.map((o) => (o.percent / 100) *
            (mixSec(s + 1, a, o.key) + tierSec(s + 1, a.nerve, null, o.key) + (o.key === 'snow' && (s === 3 || s === 4) ? (slip / 100) * MEAN_SLIP : 0))));
        };
        const least = cheapest(SECTIONS.map((_, s) => able.map((m) => expected(m.id, s))));
        const got = sum(action.lineup.map((id, s) => expected(id, s)));
        assert.ok(Math.abs(got - least) < 1e-6, `seed ${seed}：forecast の並び ${got}、最小は ${least}`);
        seen.lineup += 1;
        if (action.lineup.join() !== D.sim.choose(state, { ...ai, lineup: 'fit' }).lineup.join()) seen.differs += 1;
      }
      if (v.phase === 'race' && !v.race.done) {
        const { next, lineup, swap, weather, choices } = v.race;
        const leg = next <= 4 ? 'out' : 'back';
        let want = null;
        if (swap) {
          const value = (id, no) => {
            const f = swap.fits[id].find((x) => x.section === no);
            return f.sec + tierSec(no, person(id).nerve, null, weather[swap.leg].key) + (f.slip === null ? 0 : (f.slip / 100) * MEAN_SLIP);
          };
          const gainOf = (no, id) => value(lineup[no - 1].memberId, no) - value(id, no);
          let best = 0;
          for (const no of swap.sections) {
            for (const id of swap.bench) {
              const gain = gainOf(no, id);
              // 同じなら前の区間、一覧で先の補欠（小数の誤差ぶんは同じと数える）
              if (gain >= 1 && gain > best + 1e-9) [best, want] = [gain, { type: 'swap', section: no, memberId: id }];
            }
          }
          // 同じ得の入れ替えが2つあるとき、決まりと違うほうを選んだものは、数えてから落とす（ほかの確かめを止めない）
          if (want && action.type === 'swap' && JSON.stringify(action) !== JSON.stringify(want) && Math.abs(gainOf(action.section, action.memberId) - best) < 1e-9) {
            ties.push(`seed ${seed} ${v.year}年目 ${next}区の前：${action.section}区 ${action.memberId}（決まりは ${want.section}区 ${want.memberId}。得はどちらも ${best.toFixed(3)}秒）`);
            want = action;
          }
        }
        if (want) {
          assert.deepEqual(action, want, `seed ${seed} ${v.year}年目 ${next}区の前の入れ替え`);
          seen.swap += 1;
        } else {
          if (swap) seen.stay += 1;
          let call = choices.find((c) => c.best).call;
          const snowy = weather[leg].key === 'snow' && (next === 4 || next === 5);
          if (snowy) {
            const calm = choices.some((c) => c.call === 'calm');
            if (calm) call = 'calm';
            seen[calm ? 'snowCalm' : 'snowNone'] += 1;
          }
          assert.deepEqual(action, { type: 'run', call }, `seed ${seed} ${v.year}年目 ${next}区`);
        }
      }
      state = game.apply(state, action).state;
    }
  }
  assert.ok(seen.lineup > 80 && seen.differs > 40 && seen.swap > 30 && seen.stay > 50 && seen.snowCalm > 5 && seen.snowNone > 5, JSON.stringify(seen));
  assert.deepEqual(ties, [], `入れ替えの同点で、決まり（前の区間、一覧で先の補欠）と違う選び ${ties.length}件`);
});

test('決め方の表のとおり：勧誘 pace・mark・gamble・safe・type。行き先は key を渡すと、払える夏はいつもそれ。40契約', () => {
  const seen = { years: new Set(), differ: 0, typeDiffers: 0, mark: 0, gamble: 0, safe: 0 };
  for (let seed = 1; seed <= 40; seed += 1) {
    let state = game.create({ seed: 9100 + seed, mode: seed % 4 ? 'normal' : 'easy' });
    const fixed = ['home', 'cross', 'altitude', 'abroad'][seed % 4];
    while (state.phase !== 'contract') {
      const v = game.view(state);
      const action = D.sim.choose(state, { ...BASE, recruit: 'type', place: fixed });
      if (v.phase === 'train' && !v.train.done) assert.equal(action.place, v.train.places.some((p) => p.key === fixed) ? fixed : 'home');
      if (v.phase === 'recruit') {
        assert.equal(triples.length, 20);
        const list = v.recruit.candidates;
        const want = expectedPicks(v.recruit, v.year);
        for (const [recruit, picks] of Object.entries(want)) {
          assert.deepEqual(sorted(D.sim.choose(state, { ...BASE, recruit }).picks), sorted(picks), `seed ${seed} ${v.year}年目 ${recruit}`);
        }
        // type：4年目まで残る部員と合わせて、値がいちばん大きい3人の組（20通り）
        const stays = v.members.filter((m) => m.grade + yearsOfRookie(v.year) - 1 <= 4)
          .map((m) => grow(Object.fromEntries(m.abilities.map((a) => [a.key, a.value])), grownBy(v.year, m)));
        const joined = list.map((c) => grow(guess(c), grownBy(v.year, c)));
        const values = triples.map((t) => bestValue([...stays, ...t.map((i) => joined[i])]));
        const mine = bestValue([...stays, ...list.map((c, i) => [c, i]).filter(([c]) => action.picks.includes(c.index)).map(([, i]) => joined[i])]);
        assert.equal(new Set(action.picks).size, 3);
        assert.ok(mine >= Math.max(...values) - 1e-6, `seed ${seed} ${v.year}年目 type：選んだ組 ${mine}、いちばんは ${Math.max(...values)}`);
        seen.years.add(v.year);
        const pace = sorted(want.pace).join();
        if (pace !== sorted(want.total).join()) seen.differ += 1;
        if (sorted(action.picks).join() !== pace) seen.typeDiffers += 1;
        for (const k of ['mark', 'gamble', 'safe']) if (sorted(want[k]).join() !== pace) seen[k] += 1;
      }
      state = game.apply(state, action).state;
    }
  }
  assert.ok(seen.years.size >= 7 && Object.entries(seen).every(([k, n]) => k === 'years' || n > 20), JSON.stringify({ ...seen, years: seen.years.size }));
});

test('決め方の表のとおり：行き先（ai.place の10通り）と個人メニュー（ai.menu の5通り。いつも12人ぶん、keep は空）。省くか知らない値は例外', () => {
  const seen = {};
  let summers = 0;
  let mixed = 0;
  const anyMenu = new Set();
  for (let seed = 1; seed <= 120; seed += 1) {
    const way = { place: PLACE_AIS[seed % PLACE_AIS.length], menu: MENU_AIS[seed % MENU_AIS.length] };
    let state = game.create({ seed: 9500 + seed, mode: 'normal' });
    while (state.phase !== 'contract') {
      const v = game.view(state);
      // 行き先10通り × メニュー5通り（50の組）は重いので、練習の回の3つに1つで見る（10年の契約なので、見る回の数は前の4年・40通りと同じくらい）
      if (v.phase === 'train' && !v.train.done && (seed + v.year + v.train.index) % 3 === 0) {
        const money = [state.money, 0, 100, 500][summers % 4];
        const at = { ...state, money };
        const now = game.view(at);
        const open = now.train.places.map((p) => p.key);
        const board = game.trainBoard(at, { menus: {} });
        const where = `seed ${seed} ${v.year}年目 ${v.season} 部費${money}`;
        if (v.season === 'summer') summers += 1;
        for (const place of PLACE_AIS) {
          for (const menu of MENU_AIS) {
            const action = D.sim.choose(at, { ...BASE, place, menu });
            assert.equal(action.type, 'train', where);
            assert.deepEqual(action.keep || [], [], where);
            assert.ok(open.includes(action.place), `${where} ${place}：${action.place}`);
            assert.notStrictEqual(game.apply(at, action).state, at, `${where} ${place} ${menu}`);
            const chosen = game.trainBoard(at, { menus: action.menus });
            const paid = now.train.places.filter((p) => p.key !== 'sales');
            const top = Math.max(...paid.map((p) => p.cost));
            const dearest = chosen.places.filter((p) => paid.some((q) => q.key === p.key && q.cost === top));
            const useOk = () => assert.ok(dearest.some((p) => p.key === action.place && p.sec === Math.max(...dearest.map((q) => q.sec))), `${where} use：${action.place}`);
            if (v.season !== 'summer') assert.equal(action.place, 'home', where);
            else if (place === 'random') assert.notEqual(action.place, 'sales', where);
            else if (['home', 'cross', 'altitude', 'abroad'].includes(place)) assert.equal(action.place, open.includes(place) ? place : 'home', where);
            else if (place === 'use') useOk();
            else if (place === 'sell') (v.year === 1 ? () => assert.equal(action.place, 'sales', where) : useOk)();
            else if (place === 'sellAlways') assert.equal(action.place, 'sales', where);
            else if (place === 'advised') assert.equal(action.place, chosen.places.find((p) => p.best).key, where);
            else {
              const camp = chosen.places.find((p) => p.order !== null && ['cross', 'altitude'].includes(p.key));
              assert.equal(action.place, (camp || chosen.places.find((p) => p.best)).key, `${where} camp`);
            }
            const ids = now.members.map((m) => m.id);
            const suggested = Object.fromEntries(now.train.menus.map((r) => [r.memberId, r.suggested.no]));
            if (menu === 'none') assert.deepEqual(action.menus || {}, {}, where);
            else {
              assert.deepEqual(Object.keys(action.menus).sort(), ids.slice().sort(), `${where} ${menu}：12人ぶん`);
              if (menu === 'advised') assert.deepEqual(action.menus, suggested, where);
              if (menu === 'random') {
                // でたらめ：どれも1〜8区で、同じ state なら同じ選び
                assert.ok(Object.values(action.menus).every((no) => Number.isInteger(no) && no >= 1 && no <= 8), where);
                assert.deepEqual(D.sim.choose(at, { ...BASE, place, menu }).menus, action.menus, `${where} random：同じ state で違う選び`);
                Object.values(action.menus).forEach((no) => anyMenu.add(no));
                if (new Set(Object.values(action.menus)).size > 3) mixed += 1;
              }
              if (menu === 'suit') {
                for (const row of now.train.grid) {
                  const values = row.now.map((c) => c.value);
                  assert.equal(action.menus[row.memberId], values.indexOf(Math.max(...values)) + 1, `${where} suit ${row.memberId}`);
                }
              }
              if (menu === 'next') {
                const stays = now.train.board.members.filter((m) => m.options[0].next);
                const inLineup = stays.filter((m) => action.menus[m.memberId] !== suggested[m.memberId]);
                for (const m of now.members.filter((x) => !stays.some((y) => y.memberId === x.id))) assert.equal(action.menus[m.id], suggested[m.id], `${where} next（4年と最後の年はおすすめ）`);
                if (stays.length) {
                  // 来年の並びに入った人は、1区間に1人。その並びの値の合計は、いちばん大きい
                  const value = (m, i) => SECTIONS[i][1] * m.options[i].next.value;
                  const best = -cheapest(stays.length >= 8 ? SECTIONS.map((_, i) => stays.map((m) => -value(m, i))) : stays.map((m) => SECTIONS.map((_, i) => -value(m, i))));
                  const taken = new Set();
                  let got = 0;
                  // おすすめのままの人は、並びに入っていてもいなくてもよいので、入っている人から数えて、残りの区間を埋められるかを見る
                  for (const m of inLineup) {
                    const no = action.menus[m.memberId];
                    assert.ok(!taken.has(no), `${where} next：${no}区に2人`);
                    taken.add(no);
                    got += value(m, no - 1);
                  }
                  const rest = stays.filter((m) => !inLineup.includes(m) && !taken.has(suggested[m.memberId]));
                  for (const m of rest) {
                    if (taken.has(suggested[m.memberId])) continue;
                    const free = [...Array(8).keys()].filter((i) => !taken.has(i + 1));
                    if (free.includes(suggested[m.memberId] - 1)) {
                      taken.add(suggested[m.memberId]);
                      got += value(m, suggested[m.memberId] - 1);
                    }
                  }
                  assert.ok(got <= best + 1e-6, `${where} next`);
                  assert.ok(best - got <= 1e-6 || inLineup.length < Math.min(8, stays.length), `${where} next：${got} < ${best}`);
                }
              }
            }
            seen[`${place}`] = (seen[place] || 0) + 1;
          }
        }
      }
      const out = game.apply(state, D.sim.choose(state, { ...BASE, ...way }));
      assert.notStrictEqual(out.state, state);
      state = out.state;
    }
    for (const bad of [{ place: undefined }, { place: 'moon' }, { menu: undefined }, { menu: 'best' }]) {
      let s0 = game.create({ seed: 9500 + seed, mode: 'normal' });
      s0 = game.apply(s0, D.sim.choose(s0, BASE)).state;
      // 行き先は春は自校しかないので、どの値でも例外になるのは、知らない値を渡したとき
      assert.throws(() => D.sim.choose(s0, { ...BASE, ...bad }), JSON.stringify(bad));
    }
  }
  assert.ok(summers > 300, String(summers));
  assert.ok(anyMenu.size === 8 && mixed > 1000, `でたらめのメニュー：${[...anyMenu]}・${mixed}`);
});

// 手で作った view（T-611 の5）。choose が決めるのに読むのは view だけなので、view を差し替えた写しに聞く
test('決め方の表のとおり（手で作った view）：見立ての期待値、残りの年、印の順、賭けの同じ大きさ、番号の順', () => {
  const E = load().D;
  const PACE_KEYS = ['genius', 'early', 'normal', 'late', 'lazy'];
  const read = (level, odds) => ({ stake: { level }, odds: Object.entries(odds).map(([key, percent]) => ({ key, percent })) });
  const cand = (index, total, level, odds, marks = []) => ({ index, total, read: read(level, odds), marks: marks.map((no) => ({ no })), pace: { key: PACE_KEYS[(index * 2) % 5] } });
  const ask = (year, candidates, weak = []) => {
    E.season.view = () => ({ phase: 'recruit', year, members: [], recruit: { pick: 3, weak: weak.map((no) => ({ no })), candidates } });
    return (recruit) => sorted(E.sim.choose({ seed: 1 }, { ...BASE, recruit }).picks);
  };
  // 1年目（残り4年）：凡才の総合30は 30＋40＝70。大ばくち（晩成50・サボり50＝1.1倍）の総合22は 22＋44＝66。
  // 早熟90・天才10（0.755倍）の総合39は 39＋30.2＝69.2。伸びしろ（0.81＋0.4＋0.06＝1.27倍）の総合20は 70.8
  const list = () => [
    cand(0, 30, 1, { normal: 100 }),
    cand(1, 22, 3, { late: 50, lazy: 50 }),
    cand(2, 39, 1, { early: 90, genius: 10 }),
    cand(3, 20, 2, { late: 45, normal: 40, lazy: 15 }),
    cand(4, 30, 1, { normal: 100 }),
    cand(5, 10, 2, { early: 70, genius: 30 }),
  ];
  let pick = ask(1, list());
  assert.deepEqual(pick('pace'), [0, 3, 4], '70.8、70、70（同じ見積もりは番号の順）');
  assert.deepEqual(pick('gamble'), [1, 3, 5], '賭けの大きさ 3 → 2 → 2');
  assert.deepEqual(pick('safe'), [0, 2, 4], '小の4人から、見積もりの高い順');
  assert.deepEqual(pick('total'), [0, 2, 4]);
  // 10年目（残り1年）：凡才30→40、大ばくち22→33、早熟39→46.55、伸びしろ20→32.7
  pick = ask(10, list());
  assert.deepEqual(pick('pace'), [0, 2, 4]);
  // 印：弱点 [4, 7]。2番が4区と7区の両方を持つので、7区ぶんは取らずに、残りは見積もりの順
  const marked = (marks) => list().map((c) => ({ ...c, marks: (marks[c.index] || []).map((no) => ({ no })) }));
  assert.deepEqual(ask(1, marked({ 5: [4, 7], 1: [7] }), [4, 7])('mark'), [0, 3, 5]);
  // 4区の印の中では見積もりの高い人、7区は別の人
  assert.deepEqual(ask(1, marked({ 5: [4], 1: [4], 2: [7] }), [4, 7])('mark'), [1, 2, 3]);
  // 4区の印がいないので飛ばし、7区の人を取る
  assert.deepEqual(ask(1, marked({ 5: [7] }), [4, 7])('mark'), [0, 3, 5]);
  assert.deepEqual(ask(1, marked({}), [])('mark'), [0, 3, 4]);
});

test('api.md 9.5節：sim.career の years に、その春に選んだ3人（型・見立て・本当の素質・印）と、弱点・印の数・並びの秒の合計が付く', () => {
  let ran = 0;
  let notRan = 0;
  for (let seed = 1; seed <= 40; seed += 1) {
    const ai = { ...BASE, recruit: ['total', 'pace', 'type', 'random', 'mark', 'gamble', 'safe'][seed % 7] };
    const row = D.sim.career({ seed, mode: 'normal', prestige: 0, ai });
    let state = game.create({ seed, mode: 'normal', carry: { prestige: 0 } });
    const springs = {};
    const fitSec = {};
    while (state.phase !== 'contract') {
      const action = D.sim.choose(state, ai);
      const v = game.view(state);
      if (action.type === 'recruit') {
        const marked = (c) => c.marks.length > 0;
        springs[v.year] = {
          picked: action.picks.map((index) => {
            const raw = state.candidates.find((c) => c.index === index);
            return { type: raw.type, read: raw.read, pace: raw.pace, marked: marked(v.recruit.candidates.find((c) => c.index === index)) };
          }),
          weak: v.recruit.weak.map((s) => s.no),
          marked: v.recruit.candidates.filter(marked).length,
        };
      }
      const out = game.apply(state, action);
      if (action.type === 'enter') fitSec[v.year] = sum(action.lineup.map((id, i) => v.entry.fits[id][i].sec));
      state = out.state;
    }
    for (const y of row.years) {
      const key = (list) => list.map((x) => `${x.type}/${x.read}/${x.pace}/${x.marked}`).sort();
      assert.deepEqual(key(y.picked), key(springs[y.year].picked), `seed ${seed} ${y.year}年目`);
      assert.deepEqual([y.weak, y.marked], [springs[y.year].weak, springs[y.year].marked], `seed ${seed} ${y.year}年目`);
      assert.equal(y.fitSec, y.ran ? fitSec[y.year] : null, `seed ${seed} ${y.year}年目`);
      if (y.ran) ran += 1;
      else notRan += 1;
    }
  }
  assert.ok(ran > 50 && notRan > 0, `${ran} ${notRan}`);
});

test('api.md 9.5節・11.6節：sim.career の years の行き先・大当たり・収入・残り・社数・個人メニューの秒と、moneyLeft が、同じ操作を自分で回した数と合う', () => {
  let rows = 0;
  let sold = 0;
  let failed = 0;
  for (let seed = 1; seed <= 150; seed += 1) {
    const ai = { ...BASE, place: ['random', 'use', 'sell', 'sellAlways'][seed % 4] };
    const row = D.sim.career({ seed, mode: 'normal', prestige: 0, ai });
    let state = game.create({ seed, mode: 'normal', carry: { prestige: 0 } });
    const years = {};
    let now = { places: [], huge: [], income: state.money };
    let review = null;
    while (state.phase !== 'contract') {
      const action = D.sim.choose(state, ai);
      const before = state;
      const out = game.apply(state, action);
      state = out.state;
      if (action.type === 'train') {
        now.places.push(action.place);
        now.huge.push(out.events.some((e) => e.type === 'reelStopped' && (e.tier === 'huge' || e.tier === 'dopa')));
      }
      if (before.phase === 'review') review = game.view(before).review;
      if (out.events.some((e) => e.type === 'graduated')) {
        // money・sponsors は、その年の成績で動く前
        const ran = before.phase === 'review' ? review.result !== 'failed' : before.phase === 'result';
        const spared = before.phase === 'review' && review.verdict === 'spared';
        years[before.year] = { ...now, money: before.money, sponsors: before.sponsors, menuSec: D.season.menuSec(before), ran, spared, reputation: { before: before.prestige, after: state.prestige } };
        const next = out.events.find((e) => e.type === 'yearStarted');
        now = { places: [], huge: [], income: next ? next.income : null };
      }
    }
    assert.equal(row.moneyLeft, state.money, `seed ${seed} moneyLeft`);
    assert.equal(row.years.length, Object.keys(years).length, `seed ${seed}`);
    for (const y of row.years) {
      const want = years[y.year];
      const where = `seed ${seed} ${y.year}年目`;
      for (const key of ['places', 'huge', 'income', 'money', 'sponsors', 'menuSec']) assert.deepStrictEqual(structuredClone(y[key]), structuredClone(want[key]), `${where} ${key}`);
      // 評判の前と後・評判で続投した年か（api.md 11.7節「自動プレイ」）
      assert.deepStrictEqual([structuredClone(y.prestige), y.spared], [want.reputation, want.spared], `${where} 評判`);
      assert.deepStrictEqual([y.places.length, y.places[0], y.places[2]], [3, 'home', 'home'], `${where}：春と秋は自校`);
      assert.equal(y.menuSec === null, !want.ran, `${where}：走らなかった年は null`);
      rows += 1;
      if (y.places[1] === 'sales') sold += 1;
      if (!want.ran) failed += 1;
    }
  }
  assert.ok(rows > 400 && sold > 50 && failed > 20, `${rows} ${sold} ${failed}`);
});

test('H-012：姓と名の一覧を入れ替えても、Dopa.sim.careers の結果は変わらない（抽選を全部使う AI と、合う区間に置く AI）', () => {
  const run = (change) => {
    const E = load().D;
    change(E.names);
    const name = E.engine.create({ seed: 1, mode: 'normal' }).members[0].name;
    const rows = [LOTTERY, { ...LOTTERY, recruit: 'total', lineup: 'fit', call: 'dealer' }, { ...LOTTERY, recruit: 'type', call: 'random' }, CHANCE]
      .flatMap((ai) => E.sim.careers({ n: 60, mode: 'normal', prestige: 0, ai, seedFrom: 500 }));
    return { name, rows };
  };
  const base = run(() => {});
  const reversed = run((names) => {
    names.surnames.reverse();
    names.givenNames.reverse();
  });
  const replaced = run((names) => {
    names.surnames = names.surnames.map((_, i) => `甲${i}`);
    names.givenNames = names.givenNames.map((_, i) => `乙${i}`);
  });
  assert.equal(new Set([base.name, reversed.name, replaced.name]).size, 3, '名前が入れ替わっている');
  assert.deepEqual(reversed.rows, base.rows);
  assert.deepEqual(replaced.rows, base.rows);
});

test('H-012：同じシードなら、勧誘の決め方・並べ方・声が違っても行き先の抽選は同じ。シードが違えば違う', () => {
  // 夏の行き先。払えるものが同じ回どうしを比べる（部費は勧誘や成績で変わる）
  const places = (seed, ai) => {
    let state = game.create({ seed, mode: 'normal' });
    const out = {};
    while (state.phase !== 'contract') {
      const action = D.sim.choose(state, ai);
      const v = game.view(state);
      if (action.type === 'train' && v.season === 'summer') out[`${state.year}`] = { place: action.place, open: v.train.places.map((p) => p.key).join() };
      state = game.apply(state, action).state;
    }
    return out;
  };
  const kinds = new Set();
  let compared = 0;
  let differs = 0;
  let before = null;
  for (let seed = 1; seed <= 150; seed += 1) {
    const base = places(seed, LOTTERY);
    Object.values(base).forEach((p) => kinds.add(p.place));
    for (const over of [{ recruit: 'total' }, { recruit: 'pace', lineup: 'fit', call: 'dealer' }, { recruit: 'type', lineup: 'auto', call: 'random' }, { recruit: 'mark' }, { recruit: 'gamble' }]) {
      const other = places(seed, { ...LOTTERY, ...over });
      for (const key of Object.keys(base).filter((k) => k in other && other[k].open === base[k].open)) {
        assert.equal(other[key].place, base[key].place, `seed ${seed} ${key}`);
        compared += 1;
      }
    }
    const list = JSON.stringify(Object.values(base).map((p) => p.place));
    if (before && before !== list) differs += 1;
    before = list;
  }
  assert.ok(compared > 500 && kinds.size === 4 && differs > 90, `${compared} / ${[...kinds]} / ${differs}`);
});
