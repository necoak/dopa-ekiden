'use strict';
// 顔とプロフィール（docs/api.md 11.8節。src/engine/profiles.js）。
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');

const D = loadEngineFast();
const { profiles, engine, sim } = D;
const HOBBIES = Object.values(profiles.hobbies).flat();
const AI = { recruit: 'random', place: 'random', menu: 'advised', lineup: 'random', call: 'none' };

test('一覧：趣味50以上・食べ物30・口ぐせ30。重なりがなく、長すぎず、使わない言葉がない', () => {
  assert.ok(HOBBIES.length >= 50, `${HOBBIES.length}種`);
  assert.equal(profiles.foods.length, 30);
  assert.equal(profiles.phrases.length, 30);
  for (const [list, max] of [[HOBBIES, 26], [profiles.foods, 12], [profiles.phrases, 12]]) {
    assert.equal(new Set(list).size, list.length);
    for (const text of list) assert.ok(text.length > 0 && Array.from(text).length <= max, `長い：${text}`);
  }
  for (const text of HOBBIES) assert.match(text, /^[^。]+。[^。]+$/, `「名前。ひとこと」の形でない：${text}`);
  const names = HOBBIES.map((t) => t.split('。')[0]);
  assert.equal(new Set(names).size, names.length, '同じ趣味が2つある');
  // 実在の名前は、かぎ括弧や英字で書きがち。まとめて止める（中身は人が読む）。
  // ほかに、素質・能力・天候と読みちがえる言葉と、なくした見せ方の言葉
  for (const text of [...HOBBIES, ...profiles.foods, ...profiles.phrases]) {
    assert.doesNotMatch(text.replace('RPG', ''), /[A-Za-z『』®™]/, text);
    assert.doesNotMatch(text, /噂|得意|★|☆|天才|晩成|早熟|凡才|サボ[りっ]|スピード|スタミナ|悪路|本番力|故障|けが|雨|雪|暑|寒|優勝|区間賞|酒|ビール|たばこ|賭/, text);
  }
});

test('顔の部品：髪型12・髪の色6。view に出る key は、どれも一覧のもの', () => {
  assert.equal(profiles.parts.hair.length, 12);
  assert.equal(profiles.parts.color.length, 6);
  const seen = {};
  for (let seed = 1; seed <= 200; seed += 1) {
    const { members, recruit } = engine.view(engine.create({ seed }));
    for (const m of [...members, ...recruit.candidates]) {
      assert.deepEqual(Object.keys(m.face), ['hair', 'color', 'brow', 'eye', 'mouth', 'extra']);
      for (const [part, key] of Object.entries(m.face)) (seen[part] = seen[part] || new Set()).add(key);
    }
  }
  for (const [part, keys] of Object.entries(profiles.parts)) assert.deepEqual([...seen[part]].sort(), [...keys].sort(), part);
});

test('髪型と色の組は、続いた72人の全員で違う。どの12人続きも、髪型が全部違う', () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    const list = Array.from({ length: 144 }, (_, i) => profiles.face(seed, `m${String(i + 1).padStart(3, '0')}`));
    for (let from = 0; from <= 72; from += 9) assert.equal(new Set(list.slice(from, from + 72).map((f) => f.hair + f.color)).size, 72);
    for (let from = 0; from < 132; from += 12) assert.equal(new Set(list.slice(from, from + 12).map((f) => f.hair)).size, 12);
  }
});

test('素質・見立て・型・能力・学年・名前などを替えても、顔もプロフィールも1文字も同じ', () => {
  const state = engine.create({ seed: 7, mode: 'normal' });
  const look = (s) => {
    const v = engine.view(s);
    return JSON.stringify([...v.members, ...v.recruit.candidates].map((m) => [m.id, m.face, engine.profile(s, m.id)]));
  };
  const other = structuredClone(state);
  const { types, tiers } = D.config.member;
  const reads = tiers.flatMap((t) => t.reads.map((r) => r.key));
  const another = (list, key) => list.find((k) => k !== key);
  for (const m of [...other.members, ...other.candidates]) {
    Object.assign(m, {
      name: '見本 一', grade: 5 - m.grade, type: another(types.map((t) => t.key), m.type), read: another(reads, m.read), pace: another(['genius', 'lazy'], m.pace),
      rest: 1, abilities: Object.fromEntries(Object.keys(m.abilities).map((k) => [k, 99])),
    });
  }
  Object.assign(other, { mode: 'easy', prestige: 100, year: 3, school: { name: 'べつの大学', color: 'white' } });
  assert.equal(look(other), look(state));
  assert.notEqual(look(engine.create({ seed: 8 })), look(state));
});

test('知らない id なら null。趣味の2つは、べつの仲間から', () => {
  const state = engine.create({ seed: 3 });
  assert.equal(engine.profile(state, 'm999'), null);
  assert.equal(engine.profile(state, undefined), null);
  const groupOf = (text) => Object.keys(profiles.hobbies).find((g) => profiles.hobbies[g].includes(text));
  for (let seed = 1; seed <= 300; seed += 1) {
    for (let i = 1; i <= 33; i += 1) {
      const p = profiles.of(seed, `m${String(i).padStart(3, '0')}`);
      assert.deepEqual(Object.keys(p), ['hobbies', 'food', 'phrase']);
      assert.notEqual(groupOf(p.hobbies[0]), groupOf(p.hobbies[1]));
      assert.ok(profiles.foods.includes(p.food) && profiles.phrases.includes(p.phrase));
    }
  }
});

test('1500契約の全部の春：同じ部の部員と候補に、髪型と色の両方が同じ2人も、1つ目の趣味が同じ2人もいない。候補 → 入部 → 卒業まで変わらない', () => {
  let springs = 0;
  let nearest = Infinity;
  for (let seed = 1; seed <= 1500; seed += 1) {
    let state = engine.create({ seed });
    const kept = new Map();
    let graduated = 0;
    for (;;) {
      const people = [...state.members, ...(state.candidates || [])].map((m) => m.id);
      // 顔とプロフィールは id と seed だけで決まるので、全部の局面で引きくらべる代わりに、年に2回（春と、年の終わり）と、契約の終わりで見る
      if (state.phase === 'recruit' || state.phase === 'result' || state.phase === 'contract') {
        const v = engine.view(state, { lazy: true });
        const shown = [...v.members, ...(v.recruit ? v.recruit.candidates : [])];
        assert.deepEqual(shown.map((m) => m.id), people);
        const looks = shown.map((m) => m.face.hair + '/' + m.face.color);
        assert.equal(new Set(looks).size, people.length, `seed ${seed}・${state.year}年目：同じ髪がいる`);
        const mine = shown.map((m) => engine.profile(state, m.id));
        assert.equal(new Set(mine.map((p) => p.hobbies[0])).size, people.length, `seed ${seed}・${state.year}年目：同じ趣味がいる`);
        shown.forEach((m, i) => {
          const now = JSON.stringify([m.face, mine[i]]);
          if (kept.has(m.id)) assert.equal(now, kept.get(m.id), `seed ${seed}・${m.id} が変わった`);
          if (m.grade === 4 && kept.has(m.id)) graduated += 1;
          kept.set(m.id, now);
        });
        if (state.phase === 'recruit') {
          springs += 1;
          const serials = people.map((id) => Number(id.slice(1)));
          nearest = Math.min(nearest, 72 - (Math.max(...serials) - Math.min(...serials)));
        }
      }
      const action = sim.choose(state, { ...AI, recruit: seed % 2 ? 'random' : 'total' });
      if (!action) break;
      state = engine.apply(state, action, { brief: true }).state;
    }
    assert.ok(graduated > 0);
  }
  assert.ok(springs > 4000, `${springs}回の春`);
  assert.ok(nearest > 0, '番号の開きが72に届く年がある');
  console.log(`春 ${springs}回。番号の開きは、いちばん大きくて ${72 - nearest}`);
});

test('state と保存に、顔もプロフィールも入らない', () => {
  let state = engine.create({ seed: 5 });
  for (let i = 0; i < 30; i += 1) state = engine.apply(state, engine.actions(state)[0]).state;
  assert.doesNotMatch(JSON.stringify(state), /"(face|hair|hobbies|food|phrase)"/);
});
