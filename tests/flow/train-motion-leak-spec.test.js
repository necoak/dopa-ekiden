'use strict';
// 練習と予選会の演出（T-402）の2本目：先の段の値が、前の段の画面に漏れない（E7。持ち主：qa）。
// 正は docs/game-design.md 3節・5節・10節、docs/api.md 9節「演出」、D-024・D-036・D-076、docs/backlog.md の M4（E1・E2・E5〜E7、T-402 の1〜6）と T-614。
// 道具は train-motion-kit.js。3本に分けてある（H-036）：段の順と中身（このファイル群の -spec）、先の値が漏れない（-leak）、押し方（-tap）。

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  PACE_LABEL, MOOD, GUARD, copy, range, load, advance, toMenu, watch, eachSpin,
} = require('./train-motion-kit.js');

test('T-402 の E7：あとの段の値を何に変えても、前の段の画面は1文字も1属性も変わらない（エンジンの返し方を差し替えて確かめる）', () => {
  const { D, ui, env } = load();
  const real = D.engine.apply;
  const count = { reel: 0, team: 0, wait: 0, open: 0 };
  eachSpin(D, ui, env, range(1001, 1016), ({ state, type, where }) => {
    const start = copy(state);
    if (type === 'train') toMenu(env, ui);
    const base = watch(ui, env);
    const rerun = (change) => {
      D.engine.apply = (s, a) => {
        const done = real(s, a);
        change(done.state, done.events);
        return done;
      };
      ui.app.state = copy(start);
      env.now += 5000;
      ui.show(start.phase);
      advance(env, GUARD);
      if (type === 'train') toMenu(env, ui);
      try {
        return watch(ui, env);
      } finally {
        D.engine.apply = real;
      }
    };
    const stagesOf = (got, keep) => got.stages.filter(keep).map((s) => s.dump);
    if (type === 'qualify') {
      // 突破と落選を入れ替え、秒も解任も変える
      const got = rerun((s, events) => {
        s.qualifier.passed = !s.qualifier.passed;
        s.qualifier.marginSec = -s.qualifier.marginSec + (s.qualifier.marginSec > 0 ? -7 : 7);
        s.failStreak = s.qualifier.passed ? 0 : 2;
      });
      assert.deepEqual(stagesOf(got, () => true), stagesOf(base, () => true), `${where}：待っている間に結果が出ている`);
      assert.notEqual(got.final, base.final, `${where}：書き換えが効いていない`);
      count.wait += 1;
      return;
    }
    // 1) まだ止まっていないリール：k 本目から先の役と伸びを変える（その本が止まる前の区切りは同じ）
    for (const k of [0, 2, 4]) {
      const got = rerun((s, events) => {
        s.train.last.reels.forEach((r, i) => {
          if (i >= k) Object.assign(r, { tier: 'dopa', tierLabel: 'ドパ級', gain: 44.8 });
        });
      });
      const keep = (s) => s.beat === 'reel' && s.step < k + 2;
      assert.deepEqual(stagesOf(got, keep), stagesOf(base, keep), `${where}：${k + 1}本目が止まる前に出ている`);
      count.reel += 1;
    }
    // 2) まだ開いていない素質：k 人目から先の素質を、ほかのどれに替えても、その人が開く前の段と区切りは1文字も1属性も変わらない
    if (base.stages.some((s) => s.beat === 'open')) {
      for (const k of [0, 1, 2]) {
        for (const pace of ['genius', 'early', 'lazy']) {
          const got = rerun((s, events) => {
            const swap = (m) => Object.assign(m, { pace: { key: pace, label: PACE_LABEL[pace], note: '別' }, mood: MOOD[pace] });
            s.train.last.opened.slice(k).forEach(swap);
            s.train.last.opened.slice(k).forEach((o) => { s.members.find((m) => m.id === o.memberId).pace = pace; });
            events.filter((e) => e.type === 'opened').slice(k).forEach(swap);
          });
          const keep = (s) => s.beat === 'reel' || s.beat === 'huge' || s.beat === 'dopa' || (s.beat === 'open' && s.step < k);
          assert.deepEqual(stagesOf(got, keep), stagesOf(base, keep), `${where}：${k + 1}人目が開く前に、素質が出ている`);
          count.open += 1;
        }
      }
    }
    // 3) 覚醒・故障・治った・部員と平均：覚醒より前の段には出ない
    const got = rerun((s) => {
      const m = s.members[0];
      s.train.last.awakened = s.train.last.awakened.length ? s.train.last.awakened.map((a) => Object.assign({}, a, { name: '別 人', gain: 99 })) : [{ memberId: m.id, name: m.name, abilities: ['speed', 'nerve'], gain: 99 }];
      s.train.last.injured = [{ memberId: m.id, name: m.name, outForRace: true }];
      s.train.last.recovered = [{ memberId: m.id, name: m.name }];
      s.members.forEach((x) => { for (const key of Object.keys(x.abilities)) x.abilities[key] = 99; });
    });
    const keep = (s) => s.beat !== 'awake';
    assert.deepEqual(stagesOf(got, keep), stagesOf(base, keep), `${where}：平均・見込み・知らせ・覚醒が先に出ている`);
    assert.notEqual(got.final, base.final, `${where}：書き換えが効いていない`);
    count.team += 1;
    ui.app.state = copy(start);
  });
  for (const [k, v] of Object.entries(count)) assert.ok(v > 30, `${k}: ${v}`);
});
