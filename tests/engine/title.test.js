'use strict';
// 称号と、初めての区間賞の本番力（企画書7節「称号」、docs/api.md 11.2節「称号」）。名前と順は企画書の表から写した。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineEven } = require('../helpers/engine.js');
const { step, randomChooser, play, at, force } = require('../helpers/season.js');

const Dopa = loadEngineEven();
const SECTION_TITLES = ['号砲の一番槍', '大黒柱', '海風切り', '峠の特急', '朝駆けの疾風', 'つなぎの名人', '鉄の脚', '締めの鬼'];
const prize = (year, section, over = {}) => ({ year, section, time: 3700, isRecord: false, weather: 'sunny', ...over });
const labels = (...prizes) => Dopa.member.titles(prizes).map((t) => t.label);
const keys = (...prizes) => Dopa.member.titles(prizes).map((t) => t.key);

test('区間の称号8つ：その区間の区間賞だけで付く。区間賞がなければ1つもない', () => {
  assert.deepEqual(labels(), []);
  SECTION_TITLES.forEach((label, i) => {
    assert.deepEqual(Dopa.member.titles([prize(1, i + 1)]), [{ key: `section${i + 1}`, label }]);
    assert.ok(!labels(prize(1, ((i + 1) % 8) + 1)).includes(label), `ほかの区間では付かない：${label}`);
  });
});

test('○区の顔：同じ区間を2年続けて。3年目と4年目でも付く。1年あいた2回と、違う区間の2年は付かない', () => {
  for (let no = 1; no <= 8; no += 1) {
    assert.deepEqual(Dopa.member.titles([prize(1, no), prize(2, no)])[0], { key: `face${no}`, label: `${no}区の顔` });
  }
  assert.deepEqual(labels(prize(3, 4), prize(4, 4)), ['4区の顔', '峠の特急']);
  assert.deepEqual(labels(prize(1, 4), prize(3, 4), prize(4, 4)), ['4区の顔', '峠の特急'], '間があいたあとの2年');
  assert.deepEqual(labels(prize(1, 4), prize(3, 4)), ['峠の特急'], '1年あいた2回');
  assert.deepEqual(labels(prize(1, 4), prize(4, 4)), ['峠の特急']);
  assert.ok(!keys(prize(1, 4), prize(2, 5)).some((k) => k.startsWith('face')));
  assert.ok(!keys(prize(1, 4), prize(2, 5), prize(3, 4)).some((k) => k.startsWith('face')));
});

test('雪将軍・雨将軍：その天候の日の区間賞だけ。天候のない（前に保存した）区間賞では付かない', () => {
  for (const [weather, label] of [['snow', '雪将軍'], ['rain', '雨将軍']]) {
    assert.deepEqual(labels(prize(1, 2, { weather })), [label, '大黒柱']);
    for (const other of ['sunny', 'cold', 'hot', weather === 'snow' ? 'rain' : 'snow']) assert.ok(!labels(prize(1, 2, { weather: other })).includes(label), other);
  }
  const { weather, ...old } = prize(1, 2);
  assert.deepEqual(labels(old), ['大黒柱']);
});

test('記録破りは区間新だけ。万能は2つ以上の区間（同じ区間の2回では付かない）', () => {
  assert.deepEqual(labels(prize(1, 7, { isRecord: true })), ['記録破り', '鉄の脚']);
  assert.ok(!labels(prize(1, 7)).includes('記録破り'));
  assert.deepEqual(labels(prize(1, 7), prize(2, 1)), ['万能', '号砲の一番槍', '鉄の脚']);
  assert.ok(!labels(prize(1, 7), prize(3, 7)).includes('万能'));
});

test('見せる順は表のとおり：○区の顔 → 雪将軍 → 雨将軍 → 記録破り → 万能 → 区間の称号（新しいもの）。渡した区間賞は書き換えない', () => {
  const all = [prize(1, 8, { weather: 'rain' }), prize(2, 8), prize(3, 4, { weather: 'snow', isRecord: true }), prize(4, 4)];
  const before = JSON.stringify(all);
  assert.deepEqual(labels(...all), ['4区の顔', '8区の顔', '雪将軍', '雨将軍', '記録破り', '万能', '峠の特急', '締めの鬼']);
  assert.equal(JSON.stringify(all), before);
  assert.deepEqual(keys(...all.slice().reverse()), keys(...all), '並びによらず、年で決まる');
  assert.deepEqual(keys(prize(1, 3), prize(2, 6), prize(3, 3)), ['all', 'section3', 'section6'], '同じ称号は1つだけ。最後に取った年で並ぶ');
  assert.equal(new Set(Dopa.config.title.kinds.flatMap((k) => (k.labels ? k.labels : [k.key]))).size, 13, '13通り');
});

test('区間賞の1件に、その日の天候が入る。view の部員と名鑑の titles は、区間賞から数えたもの', () => {
  const D = loadEngineEven();
  force.pass(D);
  force.win(D);
  const seen = new Set();
  for (let seed = 1; seed <= 12; seed += 1) {
    const end = play(D, D.season.create({ seed }), {
      choose: randomChooser(D, seed),
      visit: (s, a, { state, events }) => {
        if (a.type === 'run') {
          const { run } = events[0];
          const won = state.members.find((m) => m.id === run.memberId).prizes.at(-1);
          const { out, back } = state.day.weather;
          assert.deepEqual([won.section, won.weather], [run.section, run.section <= 4 ? out : back]);
          seen.add(won.weather);
        }
        const v = D.season.view(state);
        v.members.forEach((m, i) => assert.deepEqual(m.titles, D.member.titles(state.members[i].prizes)));
      },
    });
    assert.ok(!JSON.stringify(end).includes('titles'), 'state には入れない');
    const { alumni } = D.season.view(end).contract;
    alumni.forEach((a, i) => assert.deepEqual(a.titles, D.member.titles(end.alumni[i].prizes)));
    assert.ok(alumni.some((a) => a.titles.length > 2));
  }
  assert.equal(seen.size, 5);
});

// ---------------------------------------------------------------------------
// 年の終わりの本番力
// ---------------------------------------------------------------------------

const nerveOf = (state) => Object.fromEntries(state.members.map((m) => [m.id, m.abilities.nerve]));

test('本番力 +3：初めて区間賞を取った、来年も残る部員だけ、年の終わりに1回。大会の途中と結果では増えない。honors に同じ数が出る', () => {
  const seen = { gained: 0, again: 0, last: 0, finalYear: 0, none: 0 };
  for (let seed = 1; seed <= 40; seed += 1) {
    const D = Dopa;
    let entered = null;
    const gained = new Set();
    play(D, D.season.create({ seed, mode: 'easy' }), {
      choose: randomChooser(D, seed),
      visit: (s, a, { state }) => {
        if (a.type === 'enter') entered = nerveOf(s);
        if (['enter', 'run', 'swap'].includes(a.type) || state.phase === 'result') assert.deepEqual(nerveOf(state), entered, '大会のあいだと結果では、増えない');
        if (s.phase !== 'result') return;
        // 10年目でなければ、契約の更新を送ったときに増える。更新の画面では、まだ
        if (state.phase === 'review') {
          assert.deepEqual(nerveOf(state), entered);
          state = step(D, state, { type: 'next' }).state;
        }
        const { honors } = D.season.view(s).result;
        const now = s.members.filter((m) => m.prizes.some((p) => p.year === s.year));
        assert.deepEqual(honors.map((h) => h.memberId).sort(), now.map((m) => m.id).sort());
        assert.deepEqual(honors.map((h) => h.section), honors.map((h) => h.section).sort((x, y) => x - y));
        for (const m of s.members) {
          const h = honors.find((x) => x.memberId === m.id);
          const before = m.prizes.filter((p) => p.year < s.year);
          const want = h && before.length === 0 && m.grade < 4 && s.year < 10 ? 3 : 0;
          if (h) {
            assert.deepEqual([h.name, h.section, h.nerveGain], [m.name, m.prizes.at(-1).section, want]);
            const had = D.member.titles(before).map((t) => t.key);
            assert.deepEqual(h.titles, D.member.titles(m.prizes).filter((t) => !had.includes(t.key)));
          }
          if (want) {
            assert.ok(!gained.has(m.id), '1人1回');
            gained.add(m.id);
          }
          const next = state.members.find((x) => x.id === m.id);
          if (next) {
            const { nerve, ...others } = next.abilities;
            assert.equal(nerve, Math.min(100, m.abilities.nerve + want));
            assert.deepEqual({ ...others, nerve: m.abilities.nerve }, m.abilities, 'ほかの能力は変わらない');
          }
          const why = !h ? 'none' : want ? 'gained' : before.length ? 'again' : m.grade === 4 ? 'last' : 'finalYear';
          seen[why] += 1;
        }
      },
    });
  }
  for (const [why, n] of Object.entries(seen)) assert.ok(n >= 5, `${why}：${n}`);
});

test('本番力は100で止まる。学年が上がるだけの年（区間賞なし・予選会に落ちた年）は増えない。名鑑の総合は卒業したときのまま', () => {
  const D = loadEngineEven();
  force.pass(D);
  force.win(D);
  let s = play(D, D.season.create({ seed: 2 }), { until: at('entry') });
  s = { ...s, members: s.members.map((m, i) => ({ ...m, abilities: { ...m.abilities, nerve: [100, 98.5, 97, 40][i % 4] } })) };
  s = play(D, s, { until: at('result') });
  const { honors } = D.season.view(s).result;
  assert.equal(honors.length, 8);
  const next = step(D, step(D, s, { type: 'next' }).state, { type: 'next' }).state;
  let capped = 0;
  for (const m of next.members) {
    const was = s.members.find((x) => x.id === m.id);
    const { nerveGain = 0 } = honors.find((h) => h.memberId === m.id) || {};
    assert.equal(nerveGain, was.prizes.length ? 3 : 0);
    assert.equal(m.abilities.nerve, Math.min(100, was.abilities.nerve + nerveGain));
    if (nerveGain && was.abilities.nerve > 97) capped += 1;
  }
  assert.ok(capped > 0);
  const old = s.members.filter((m) => m.grade === 4 && m.prizes.length);
  assert.ok(old.length > 0);
  assert.deepEqual(next.alumni.map((a) => a.total), old.map((m) => Math.floor(D.member.total(m))));

  force.lose(D); // 2年目は免除。負けて、3年目の予選会に落ちる
  force.fail(D);
  const failed = play(D, next, { until: (x) => x.qualifier && !x.qualifier.passed });
  assert.ok(failed.members.some((m) => m.prizes.length), '前の年に区間賞を取った部員がいる');
  const after = step(D, step(D, failed, { type: 'next' }).state, { type: 'next' }).state;
  for (const m of after.members) assert.equal(m.abilities.nerve, nerveOf(failed)[m.id]);
});
