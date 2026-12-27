'use strict';
// 練習と予選会の演出（T-402）の3本目：押し方（E3・E4・E6。2度押しで進まない。持ち主：qa）。
// 正は docs/game-design.md 3節・5節・10節、docs/api.md 9節「演出」、D-024・D-036・D-076、docs/backlog.md の M4（E1・E2・E5〜E7、T-402 の1〜6）と T-614。
// 道具は train-motion-kit.js。3本に分けてある（H-036）：段の順と中身（このファイル群の -spec）、先の値が漏れない（-leak）、押し方（-tap）。

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  GUARD, copy, range, load, advance, click, byClass, byKey, dump, toMenu, watch, eachSpin,
} = require('./train-motion-kit.js');

test('T-402 の E3・E4：始まって0.4秒は何も起きない→どこを押しても飛ぶだけ→0.4秒は主ボタンが効かない→1回で進む（方針の札も同じ）', () => {
  const { D, ui, env } = load();
  const real = D.engine.apply;
  let applied = 0;
  D.engine.apply = (s, a) => real(s, a);
  const seen = { train: 0, qualify: 0, double: 0 };
  let turn = 0;
  eachSpin(D, ui, env, range(2001, 2005), ({ state, type, where }) => {
    const start = copy(state);
    D.engine.apply = (s, a) => { applied += 1; return real(s, a); };
    if (type === 'train') toMenu(env, ui);
    const whole = watch(ui, env);
    const restart = () => {
      ui.app.state = copy(start);
      env.now = Math.ceil(env.now) + 5000;
      ui.show(start.phase);
      advance(env, GUARD);
      if (type === 'train') toMenu(env, ui);
      click(env, byKey(env.root, 'go'), true);
      applied = 0;
      assert.ok(ui.app.cue, where);
    };
    const keys = type === 'train' ? ['go', 'reel', null] : ['go', null];
    const key = keys[turn % keys.length];
    turn += 1;
    const press = (k) => {
      const node = k === null ? env.root : k === 'reel' ? byClass(env.root, 'reel')[0] : byKey(env.root, k);
      click(env, node, true);
    };
    // 進んだか：回した結果の画面の主ボタンは、次の選びへ（画面の中の進み）か、次の局面へ（エンジンへ）
    const moved = () => applied + (type === 'train' && ui.app.local.step ? 1 : 0);
    // 早い押し
    restart();
    let shown = dump(env.root);
    advance(env, 0);
    press(key);
    advance(env, 1);
    press(key);
    assert.ok(ui.app.cue, `${where}：早い押しで飛んだ`);
    assert.equal(applied, 0, where);
    // そのあとの押し：最後の見た目になるだけ
    advance(env, GUARD);
    press(key);
    assert.equal(ui.app.cue, null, `${where}：飛ばない`);
    assert.equal(dump(env.root), whole.final, `${where}：飛ばしたあと`);
    assert.equal(applied, 0, `${where}：飛ばすと同時に進んだ`);
    assert.equal(env.timers.length, 0, where);
    // 0.4秒は主ボタンが効かず、過ぎれば1回で進む
    advance(env, GUARD - 1);
    press('go');
    assert.equal(moved(), 0, `${where}：飛ばしてすぐ進んだ`);
    advance(env, 1);
    press('go');
    assert.equal(moved(), 1, `${where}：進まない`);
    // 2度押し：進んだ直後は、次の主ボタンが効かない（次の選びまで決めない）
    if (type === 'train' && ui.app.local.step) {
      const shownStep = ui.app.local.step;
      press('go');
      assert.deepEqual([ui.app.local.step, applied], [shownStep, 0], `${where}：2度押しで次まで決めた`);
      seen.double += 1;
    }
    // 終わるまで待っても同じ
    restart();
    // 区切りの長さ（1000/7）の足し算は端数が出るので、境目は 1 ミリ秒の幅で見る
    advance(env, whole.end + GUARD - 1);
    press('go');
    assert.equal(moved(), 0, `${where}：終わってすぐ進んだ`);
    advance(env, 1.5);
    press('go');
    assert.equal(moved(), 1, `${where}：待っても進まない`);
    D.engine.apply = real;
    ui.app.state = copy(start);
    seen[type] += 1;
  });
  assert.ok(seen.train > 40 && seen.qualify > 5 && seen.double > 20, JSON.stringify(seen));
});

test('T-402 の E6：動きを減らす設定と click() では、段を1つも通らず、タップの数は変わらない', () => {
  const { D, ui, env } = load();
  let n = 0;
  eachSpin(D, ui, env, range(3001, 3006), ({ state, type, where }) => {
    const start = copy(state);
    for (const [calm, trusted] of [[true, true], [false, false]]) {
      env.calm = calm;
      ui.app.state = copy(start);
      env.now += 5000;
      ui.show(start.phase);
      advance(env, GUARD);
      if (type === 'train') toMenu(env, ui);
      click(env, byKey(env.root, 'go'), trusted);
      assert.deepEqual([ui.app.cue, env.timers.length, env.root.getAttribute('data-beat')], [null, 0, null], where);
      const shown = dump(env.root);
      ui.show(ui.app.state.phase);
      assert.equal(shown, dump(env.root), where);
    }
    env.calm = false;
    ui.app.state = copy(start);
    n += 1;
  });
  assert.ok(n > 100);
});
