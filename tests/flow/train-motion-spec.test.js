'use strict';
// 練習と予選会の演出（T-402）のうち、ブラウザなしで確かめられる所の1本目：段の順・長さ・画面の文字（持ち主：qa）。
// 段ごとの値は、エンジンが返すイベントと、押す前の view・画面から組み立てて比べる。時間は偽の時計で進める。
// 正は docs/game-design.md 3節・5節・10節、docs/api.md 9節「演出」、D-024・D-036・D-076、docs/backlog.md の M4（E1・E2・E5〜E7、T-402 の1〜6）と T-614。
// 道具は train-motion-kit.js。3本に分けてある（H-036）：段の順と中身（このファイル群の -spec）、先の値が漏れない（-leak）、押し方（-tap）。

const test = require('node:test');
const assert = require('node:assert/strict');
const { fit, SECTIONS, show: floor, rankOf } = require('./spec-calc.js');
const {
  LENGTH, STEPS, PACE_LABEL, MOOD, READ_LABEL, SKIP, copy, range, load, find, byClass, dump, textOf, toMenu, watch, eachSpin, hud, cardsOf, actionOf,
} = require('./train-motion-kit.js');

test('T-402 の1〜4・6と E1・E2・E5・E7：どの練習も予選会も、段の順と長さが決まりのとおりで、画面の文字はその段までの値だけ、終わると演出のない画面と同じ', () => {
  const { D, ui, env } = load();
  const seen = { open: 0, noOpen: 0, openHuge: 0, openAwake: 0, hit: 0, even: 0, miss: 0, train: 0, plain: 0, huge: 0, dopa: 0, dopaAndHuge: 0, awake: 0, three: 0, more: 0, summer: 0, third: 0, passed: 0, failed: 0, dismissed: 0, graduates: 0, injured: 0, hadDelta: 0, places: new Set() };
  const shouts = {}; // mood ごとの掛け声（画面の言葉）。同じ mood はいつも同じで、3つは違う
  eachSpin(D, ui, env, range(1, 250), ({ state, type, where }) => {
    const view0 = D.engine.view(state);
    let place = null;
    let action = { type };
    if (type === 'train') {
      // 夏は、行き先の札をいろいろに選んでから回す
      const keys = cardsOf(view0.train);
      if (keys.length) {
        place = keys[(state.year + view0.train.index) % keys.length];
        seen.places.add(place);
      }
      toMenu(env, ui, place);
      action = actionOf(view0.train, place || view0.train.board.place);
    }
    const before = env.root.childNodes[0];
    const done = D.engine.apply(state, action);
    const view1 = D.engine.view(done.state);
    const of = (t) => done.events.filter((e) => e.type === t);
    const tiers = of('reelStopped').map((e) => e.tier);
    const awakened = of('awakened');
    const big = tiers.includes('dopa') ? 'dopa' : tiers.includes('huge') ? 'huge' : null;
    // 素質が開くのは、その年の1回目の練習だけ（回す前の回の番号で決まる。イベントからは決めない）
    const first = type === 'train' && view0.train.index === 1;
    const rookies = first ? view0.members.filter((m) => m.isNew) : [];
    if (first) assert.equal(rookies.length, 3, where);
    const beats = type === 'qualify' ? ['wait'] : ['reel', ...(big ? [big] : []), ...(first ? ['open'] : []), ...(awakened.length ? ['awake'] : [])];

    const got = watch(ui, env);
    assert.deepEqual(copy(ui.app.state), copy(done.state), `${where}：エンジンへの渡し方`);
    // 段の順と長さ（E1・E2）。reel は7つの区切り
    const want = beats.flatMap((b) => Array.from({ length: STEPS[b] || 1 }, (_, k) => `${b}${k}`));
    assert.deepEqual(got.stages.map((s) => `${s.beat}${s.step}`), want, `${where}：段の順`);
    const ats = got.stages.map((s) => s.at).concat(got.end);
    const lengths = {};
    got.stages.forEach((s, k) => { lengths[s.beat] = (lengths[s.beat] || 0) + ats[k + 1] - ats[k]; });
    for (const b of beats) assert.ok(Math.abs(lengths[b] - LENGTH[b]) < 1e-6, `${where}：${b} が ${lengths[b]}`);
    // 上限（D-024・D-036 (7)）：その年の1回目は 3.6秒、そのほかは 2.4秒
    assert.ok(got.end <= (first ? 3600 : 2400) + 1e-6, `${where}：合計 ${got.end}`);
    // 5本が同じ間で止まる
    if (type === 'train') for (let k = 0; k < 7; k += 1) assert.ok(Math.abs(ats[k + 1] - ats[k] - LENGTH.reel / 7) < 1e-6, `${where}：区切り ${k} の長さ`);

    for (const s of got.stages) {
      const at = `${where}・${s.beat}${s.step}`;
      assert.deepEqual([s.attrs['data-screen'], s.attrs['data-beat'], s.attrs['data-live'], s.attrs['aria-busy']], [state.phase, s.beat, 'true', 'true'], at);
      const primary = find(s.tree, (x) => 'data-primary' in x.attrs);
      assert.equal(primary.length, 1, at);
      assert.equal(primary[0].textContent, SKIP, at);
      if (type === 'qualify') {
        // 押す前の画面から、窓の中身とボタンの文字だけが変わる（突破でも落選でも同じ文字）
        const expected = before.textContent
          .replace(`突破の見込み${view0.qualifyChance}%`, '結果は…ラインとの差を計測中')
          .replace('予選会に挑む', SKIP);
        assert.notEqual(expected, before.textContent, at);
        assert.equal(s.tree.textContent, expected, at);
        assert.equal(byClass(s.tree, 'board')[0].attrs['data-result'], 'wait', at);
        assert.equal(byClass(s.tree, 'leavers').length + byClass(s.tree, 'outcome').length + byClass(s.tree, 'notice').length, 0, at);
        continue;
      }
      const label = (key) => view0.train.reels.find((r) => r.key === key).label;
      const stopped = s.beat === 'reel' ? Math.max(0, s.step - 1) : 5;
      assert.equal(textOf(s.tree, 'hud').join(), hud(view0), at);
      assert.equal(textOf(s.tree, 'train-outcome').join(), `${view0.train.index}回目の練習中`, at);
      const reels = view0.train.reels.map((r, i) => r.label + (i < stopped ? `${of('reelStopped')[i].tierLabel}+${of('reelStopped')[i].gain.toFixed(1)}` : ''));
      assert.deepEqual(textOf(s.tree, 'reel'), reels, at);
      assert.equal(byClass(s.tree, 'spin').length, 5 - stopped, at);
      // T-639 の15・D-072・D-076：回しているあいだは、リールと伸びの表だけ。表は押す前の値だけで、伸びた数・結果の秒はまだ1つもない。
      // 選ぶもの（カード・字のボタン）、緑の帯、夏の行き先、部費、突破の見込みは出ない
      const surname = (id) => view0.members.find((m) => m.id === id).name.split(' ')[0];
      for (const c of ['person-gain', 'side-sec', 'side-from', 'fund', 'chance', 'change', 'choose', 'opener', 'link', 'ask', 'deal-note']) assert.equal(byClass(s.tree, c).length, 0, `${at}：${c} が出ている`);
      assert.deepEqual(find(s.tree, (x) => x.tag === 'button').map((x) => x.textContent), [SKIP], `${at}：ほかのボタンがある`);
      assert.equal(find(s.tree, (x) => x.attrs['data-roster'] === 'train').length, 0, `${at}：部員の一覧が出ている`);
      assert.deepEqual(textOf(s.tree, 'extra'), ['全員の、5つの能力'], `${at}：個人メニューの分が先に出ている`);
      const lines = find(find(s.tree, (x) => x.attrs['data-roster'] === 'growth')[0], (x) => 'data-person' in x.attrs);
      assert.equal(lines.length, view0.members.length, at);
      lines.forEach((line, i) => {
        const m = view0.members[i];
        const inner = state.members.find((x) => x.id === m.id);
        const field = (name) => find(line, (x) => x.attrs['data-field'] === name)[0].textContent;
        assert.equal(field('name'), surname(m.id), at);
        assert.equal(field('tag'), `${m.grade}年`, `${at}：出来事が先に出ている`);
        for (const x of m.abilities) assert.equal(field(x.key), `${x.rank}${x.value}`, `${at}：${m.name} ${x.key}`);
        const no = view0.train.menus.find((x) => x.memberId === m.id).suggested.no;
        const was = fit(inner.abilities, SECTIONS[no - 1]);
        assert.equal(field('aim'), `${no}区${rankOf(floor(was))}${floor(was)}`, `${at}：${m.name} の育てた区間`);
        assert.equal(find(line, (x) => x.tag === 'b').length, 0, `${at}：伸びた数が先に出ている`);
      });
      // 当たりの印：止まったばかりの1本か、大当たりの段の当たった窓だけ
      const hits = byClass(s.tree, 'reel').map((n) => n.attrs['data-hit'] || '-');
      assert.deepEqual(hits, tiers.map((t, i) => (s.beat === 'reel' ? (i === stopped - 1 ? t : '-') : (s.beat === 'huge' || s.beat === 'dopa') && (t === 'huge' || t === 'dopa') ? t : '-')), at);
      // 見せ場の場所：reel はまだない。そのあとは、札と一覧の上に重なる（下のものは消さない）
      const stage = byClass(s.tree, 'stage');
      const covered = byClass(s.tree, 'lower')[0].attrs['data-covered'] !== undefined;
      if (s.beat === 'reel') {
        assert.deepEqual([stage.length, covered], [0, false], at);
      } else {
        assert.deepEqual([stage.length, covered], [1, true], at);
        assert.equal(stage[0].attrs['data-stage'], s.beat, at);
        let text;
        if (s.beat === 'open') {
          // 1人ずつ：区切り k で k 人目まで開く。まだの人は「？」と見立てだけ（素質も当たり外れの印もない）
          const inner = rookies.map((r) => done.state.members.find((m) => m.id === r.id));
          const rows = find(stage[0], (x) => x.tag === 'li');
          assert.deepEqual(rows.map((n) => n.textContent),
            inner.map((m, i) => `${m.name}${i <= s.step ? PACE_LABEL[m.pace] : '？'}${READ_LABEL[m.read]}`), at);
          assert.deepEqual(rows.map((n) => n.attrs['data-mood'] || null), inner.map((m, i) => (i <= s.step ? MOOD[m.pace] : null)), at);
          // 掛け声は、いま開いた人の mood で決まる
          const title = byClass(stage[0], 'stage-title')[0];
          const mood = MOOD[inner[s.step].pace];
          assert.equal(title.attrs['data-mood'], mood, at);
          if (!shouts[mood]) shouts[mood] = title.textContent;
          assert.equal(title.textContent, shouts[mood], `${at}：同じ当たり外れで言葉が違う`);
          seen[mood] += 1;
          text = byClass(stage[0], 'stage-sub')[0].textContent + title.textContent + rows.map((n) => n.textContent).join('');
        } else if (s.beat === 'awake') {
          const shown = awakened.length > 4 ? awakened.slice(0, 3) : awakened;
          text = `${awakened.length > 1 ? `${awakened.length}人が` : ''}覚醒！` +
            shown.map((m) => `${m.name}${m.abilities.map(label).join('・')}+${m.gain}`).join('') +
            (shown.length < awakened.length ? `ほか${awakened.length - shown.length}人` : '');
        } else {
          text = `${{ huge: '特大', dopa: 'ドパ級' }[s.beat]}！全員の伸び` +
            of('reelStopped').filter((e) => e.tier === s.beat).map((e) => `${label(e.ability)} +${e.gain.toFixed(1)}`).join('');
        }
        assert.equal(stage[0].textContent, text, at);
      }
      assert.equal(byClass(s.tree, 'finished').length, 0, at);
      assert.equal(find(s.tree, (x) => x.tag === 'input').length, 0, `${at}：選ぶものがある`);
    }

    // 終わったあと（E5・T-402 の2）：演出なしで出したものと1属性も違わない
    ui.show(view1.phase);
    assert.equal(got.final, dump(env.root), `${where}：最後の見た目`);
    assert.doesNotMatch(got.final, /data-beat|data-live|aria-busy|aria-disabled|data-hit|"stage|タップで飛ばす/, where);

    if (type === 'qualify') {
      seen[view1.qualifier.result.passed ? 'passed' : 'failed'] += 1;
      if (view1.qualifier.dismissed) seen.dismissed += 1;
      if (view1.qualifier.graduates) seen.graduates += 1;
      return;
    }
    seen.train += 1;
    if (first) seen.open += 1;
    else seen.noOpen += 1;
    if (first && big) seen.openHuge += 1;
    if (first && awakened.length) seen.openAwake += 1;
    if (!big && !awakened.length && !first) seen.plain += 1;
    if (big) seen[big] += 1;
    if (tiers.includes('dopa') && tiers.includes('huge')) seen.dopaAndHuge += 1;
    if (awakened.length) seen.awake += 1;
    if (awakened.length >= 3) seen.three += 1;
    if (awakened.length > 4) seen.more += 1;
    if (place) seen.summer += 1;
    if (view0.train.index === 3) seen.third += 1;
    if (of('injured').length) seen.injured += 1;
    // 押す前の画面に前の回の数（0でない伸び）が出ていた回があること（なければ、上の「−」の確かめに意味がない）
    if (view0.train.last && view0.train.last.members.some((m) => m.abilities.some((a) => a.gain > 0))) seen.hadDelta += 1;
  });
  seen.places = seen.places.size;
  assert.deepEqual(Object.keys(shouts).sort(), ['even', 'hit', 'miss']);
  assert.equal(new Set(Object.values(shouts)).size, 3, `当たりとはずれの言葉が同じ：${JSON.stringify(shouts)}`);
  assert.ok(seen.train > 3000, `${seen.train} 回`);
  assert.ok(seen.places >= 3, `押した行き先が ${seen.places} 種類`);
  // 覚醒5人以上（「ほか○人」）は、このシードの範囲ではほぼ出ない。出なければ、自己テストの多い人数の見本に任せる
  for (const [k, v] of Object.entries(seen)) if (k !== 'more') assert.ok(v > 0, `${k} の場面がない`);
});
