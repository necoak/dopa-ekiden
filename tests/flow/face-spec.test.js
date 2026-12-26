'use strict';
// 顔とプロフィール（docs/api.md 11.8節、backlog T-652 の条件1・2・6・7のエンジンの分。D-064）。
// 全文（趣味・食べ物・口ぐせ）は qa が目で読む。ここは、数と形と、禁止語の一覧に当たらないことを見る。

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { loadEngineFast } = require('../helpers/engine.js');
const C = require('./spec-calc.js');
const { walk } = require('./spec-play.js');

const D = loadEngineFast();
const plain = (x) => JSON.parse(JSON.stringify(x));
const create = (seed) => D.engine.create({ seed, mode: 'normal', school: { name: '遠野', color: 'white' } });
const PARTS = ['hair', 'color', 'brow', 'eye', 'mouth', 'extra'];

test('T-652 の1：同じ部の12人と候補6人に、髪型と髪の色の両方が同じ2人はいない（1500契約の全部の春）。髪型12・色6を使う', () => {
  const used = Object.fromEntries(PARTS.map((k) => [k, new Set()]));
  let springs = 0;
  for (let seed = 1; seed <= 1500; seed += 1) {
    walk(D, {
      seed,
      onState(state) {
        if (state.phase !== 'recruit') return;
        springs += 1;
        const view = D.engine.view(state, { lazy: true });
        const all = [...view.members, ...view.recruit.candidates];
        const looks = all.map((m) => `${m.face.hair}/${m.face.color}`);
        assert.equal(new Set(looks).size, all.length, `seed ${seed} ${state.year}年目 ${looks}`);
        for (const m of all) {
          assert.deepStrictEqual(Object.keys(m.face), PARTS, `seed ${seed} ${m.id}`);
          for (const k of PARTS) used[k].add(m.face[k]);
        }
      },
      pick: (engine, state, rng) => {
        const actions = engine.engine.actions(state);
        return state.phase === 'recruit' ? rng.pick(actions) : actions[0];
      },
    });
  }
  assert.ok(springs > 4000, String(springs));
  assert.deepStrictEqual([used.hair.size, used.color.size], [12, 6]);
  assert.ok(PARTS.every((k) => used[k].size >= 5), JSON.stringify(PARTS.map((k) => used[k].size)));
});

test('T-652 の2・7：顔とプロフィールは seed と id だけ。素質・見立て・型・能力・学年を替えても、候補→入部→卒業まで同じ。view には入らない', () => {
  const rng = D.rng.stream(1, 'qa-face');
  let people = 0;
  for (let seed = 1; seed <= 100; seed += 1) {
    const seen = new Map();
    walk(D, {
      seed,
      onState(state) {
        const view = D.engine.view(state);
        const list = [...view.members, ...(view.recruit ? view.recruit.candidates : [])];
        for (const m of list) {
          const now = [plain(m.face), plain(D.engine.profile(state, m.id))];
          assert.ok(now[1], `seed ${seed} ${m.id}`);
          if (seen.has(m.id)) assert.deepStrictEqual(now, seen.get(m.id), `seed ${seed} ${m.id}`);
          else {
            seen.set(m.id, now);
            people += 1;
          }
        }
        assert.ok(!JSON.stringify(view).match(/"(hobbies|food|phrase)"/), `seed ${seed} ${state.phase} view にプロフィール`);
        const scramble = (m) => ({
          ...m,
          name: '別 名',
          grade: 1 + rng.int(4),
          abilities: Object.fromEntries(C.ABILITIES.map((a) => [a, 1 + rng.int(99)])),
          pace: rng.pick(Object.keys(C.PACE_TIMES)),
          read: rng.pick(Object.keys(C.READS)),
          type: rng.pick(Object.keys(C.TYPES)),
          prizes: [],
        });
        const other = { ...state, members: state.members.map(scramble), candidates: state.candidates && state.candidates.map(scramble) };
        for (const m of [...other.members, ...(other.candidates || [])]) {
          assert.deepStrictEqual([plain(D.profiles.face(other.seed, m.id)), plain(D.engine.profile(other, m.id))], seen.get(m.id), `seed ${seed} ${m.id}`);
        }
        for (const id of ['m999', '', null, undefined, 'x']) assert.equal(D.engine.profile(state, id), null, String(id));
      },
    });
  }
  assert.ok(people > 1500, String(people));
});

test('T-652 の6：趣味40種以上・食べ物30・口ぐせ30。同じ文がなく、禁止語に当たらず、同じ部で1つ目の趣味・食べ物・口ぐせが偏らない', async () => {
  const hobbies = Object.values(D.profiles.hobbies).flat();
  const { foods, phrases } = D.profiles;
  // 完了条件は「40種以上」。api.md 11.8節と D-064 は「40〜60種」で、食い違う（PO に報告。いまは63種）
  console.log(`# 趣味 ${hobbies.length}種`);
  assert.ok(hobbies.length >= 40, `趣味 ${hobbies.length}`);
  assert.deepStrictEqual([foods.length, phrases.length], [30, 30]);
  for (const list of [hobbies, foods, phrases]) assert.equal(new Set(list).size, list.length);
  const { FORBIDDEN } = await import(pathToFileURL(path.join(__dirname, '..', '..', 'tools', 'check-words.mjs')).href);
  const patterns = FORBIDDEN.flatMap((g) => g.words.map((w) => new RegExp(w.pattern, 'iu')));
  for (const text of [...hobbies, ...foods, ...phrases]) {
    assert.deepStrictEqual(patterns.filter((p) => p.test(text.normalize('NFKC'))).map(String), [], text);
  }
  const groupOf = new Map(Object.entries(D.profiles.hobbies).flatMap(([g, list]) => list.map((t) => [t, g])));
  const count = new Map();
  for (let seed = 1; seed <= 2000; seed += 1) {
    const state = create(seed);
    const all = [...state.members, ...state.candidates];
    const profiles = all.map((m) => D.engine.profile(state, m.id));
    for (const p of profiles) {
      assert.equal(p.hobbies.length, 2);
      assert.ok(groupOf.has(p.hobbies[0]) && groupOf.has(p.hobbies[1]) && groupOf.get(p.hobbies[0]) !== groupOf.get(p.hobbies[1]), `${p.hobbies}`);
      assert.ok(foods.includes(p.food) && phrases.includes(p.phrase));
      for (const t of [...p.hobbies, p.food, p.phrase]) count.set(t, (count.get(t) || 0) + 1);
    }
    for (const key of [(p) => p.hobbies[0], (p) => p.food, (p) => p.phrase]) assert.equal(new Set(profiles.map(key)).size, all.length, `seed ${seed}`);
  }
  for (const text of [...hobbies, ...foods, ...phrases]) assert.ok(count.get(text) > 0, `一度も出ない：${text}`);
});
