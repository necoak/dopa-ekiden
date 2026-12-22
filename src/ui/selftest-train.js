// 練習の画面の自己テスト。検査用の1枚 dist/index.test.html にだけ入る。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var kit = ui.selfTestKit;

  function test(name, fn) {
    ui.registerSelfTest('練習：' + name, fn, { screen: 'train' });
  }
  function news(ctx, kind) {
    return kit.texts(ctx, '[data-news="' + kind + '"]');
  }
  function policy(ctx) {
    var on = kit.all(ctx, 'input[type="radio"]:checked');
    return on.length === 1 ? on[0].value : on.length + '個';
  }
  // 契約の最初の練習（どの見本からでも同じ所）から始める
  function first(fn) {
    return kit.restoring(function (ctx) {
      ui.sample.phase('train', ui.previewSeed());
      ui.show('train');
      return fn(ctx);
    });
  }
  // 主ボタンとリールの窓の上端・下端
  function places(ctx) {
    return [kit.primary(ctx)].concat(kit.all(ctx, '.window')).map(function (n) {
      var r = n.getBoundingClientRect();
      return Math.round(r.top) + '-' + Math.round(r.bottom);
    }).join();
  }

  // 役と数の字が窓に入り、「伸びなし」と数は左右に4px 以上の余りを持つか。違えば理由、合っていれば ''
  function windowProblem(ctx) {
    var bad = kit.all(ctx, '.window').filter(function (w) {
      var box = w.getBoundingClientRect();
      return kit.all(ctx, '.window span').some(function (n) {
        if (!w.contains(n) || n.children.length) return false;
        var ink = kit.inkRect(n);
        var room = n.closest('.gain, .split') ? 4 : 0;
        return ink.left - box.left < room || box.right - ink.right < room || ink.top < box.top || ink.bottom > box.bottom;
      });
    });
    return bad.length ? '窓の字に余りがない: ' + bad[0].textContent : '';
  }

  test('上の帯が view のとおり', function (ctx) {
    return kit.hudProblem(ctx) || true;
  });

  // 帯と同じ青なので、明るさの比（WCAG の計算）が 3:1 以上あるかで見る。ほかの5色は色みが違う。
  // いまある襷の色を替えて測ると、WebKit は替わる前の色を返す（動きを減らす設定の transition のため）。新しく作って入れて測る
  test('藍の襷が、上の帯の中で見分けられる', function (ctx) {
    function light(css) {
      var c = css.match(/[\d.]+/g).slice(0, 3).map(function (x) {
        var v = x / 255;
        return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] + 0.05;
    }
    var hud = ctx.root.querySelector('.hud');
    var sash = ui.parts.sash('indigo');
    hud.querySelector('.hud-row').appendChild(sash);
    try {
      var ratio = light(getComputedStyle(sash).backgroundColor) / light(getComputedStyle(hud).backgroundColor);
      return { ok: ratio >= 3, detail: ratio.toFixed(2) + ':1' };
    } finally {
      sash.remove();
    }
  });

  test('見本の条件', function (ctx) {
    var v = ui.view();
    var t = v.train;
    if (ctx.params.preset === 'result') {
      if (!t.last || !t.last.awakened.length || !t.last.injured.length || !t.last.recovered.length) return '覚醒・故障・治った部員が全部はない';
      return t.camp && !t.done || '次が夏合宿でない';
    }
    if (ctx.params.preset === 'done') {
      if (!t.done || !t.last.injured.some(function (m) { return m.outForRace; })) return '3回終わって、今年は走れない部員がいる所でない';
      return kit.primaryProblem(ctx, '予選会へ') || true;
    }
    if (t.last || t.index !== 1) return '1回目を回す前でない';
    if (policy(ctx) !== 'speed') return '選ばれている方針: ' + policy(ctx);
    return news(ctx, 'rookie').length === 3 || '新しく入った部員が ' + news(ctx, 'rookie').length + ' 人';
  });

  test('リール5本と平均が view のとおり', function (ctx) {
    var v = ui.view();
    var last = v.train.last;
    var reels = v.train.reels.map(function (r, i) {
      return r.label + (last ? last.reels[i].tierLabel + '+' + last.reels[i].gain.toFixed(1) : '？');
    }).join('／');
    if (kit.texts(ctx, '.reel').join('／') !== reels) return 'リールが違う: ' + kit.texts(ctx, '.reel').join('／');
    // 覚醒の分は、リールの下の数に入らず、下の平均の伸びにだけ入る。それを言葉で言う
    var caption = kit.all(ctx, '.strip')[0].lastChild.textContent;
    if (last && caption !== '平均の伸び（覚醒は別）') return 'リールの上の言葉が違う: ' + caption;
    if (windowProblem(ctx)) return windowProblem(ctx);
    var averages = v.team.abilities.map(function (a) { return a.rank + ' ' + a.value + (last ? '+' + a.delta : '−'); }).join('／');
    if (kit.texts(ctx, '.average').join('／') !== averages) return '平均が違う: ' + kit.texts(ctx, '.average').join('／');
    var strip = kit.texts(ctx, '.strip')[1];
    var want = 'チームの平均　総合 ' + v.team.rank + ' ' + v.team.total + (v.qualifyChance === null ? '' : '突破の見込み ' + v.qualifyChance + '%');
    return strip === want || '総合と見込みが違う: ' + strip;
  });

  test('方針を選ぶと、説明が替わり、その方針で回る。選ばなければ前回の方針で、1タップで1回進む', first(function (ctx) {
    var notes = {};
    var list = ui.view().train.policies;
    for (var i = 0; i < list.length; i++) {
      ctx.root.querySelector('input[value="' + list[i].key + '"]').click();
      if (policy(ctx) !== list[i].key) return list[i].key + ' が選ばれない';
      var fit = ui.fitProblems(ctx.root).concat(ui.nowrapProblems(ctx.root));
      if (fit.length) return list[i].key + '：' + fit[0];
      notes[ctx.root.querySelector('.plan-note').textContent] = true;
    }
    if (Object.keys(notes).join('／') !== 'スピードの伸び 2倍、故障はふつう／スタミナの伸び 2倍、故障はふつう／上り・下りの伸び 1.5倍、故障はふつう／全部の伸び 0.7倍、故障は4分の1') return '説明が違う: ' + Object.keys(notes).join('／');
    var key = list[list.length - 1].key;
    for (var n = 1; n <= 2; n++) {
      kit.primary(ctx).click();
      var t = ui.view().train;
      if (!t.last || t.last.index !== n || t.last.policy !== key || policy(ctx) !== key) return n + '回目のあとの方針が違う';
    }
    return true;
  }));

  test('回しても、主ボタンとリールの場所は動かない。3回で方針が消え、次へ進める', first(function (ctx) {
    var at = places(ctx);
    for (var n = 1; n <= 3; n++) {
      if (kit.primary(ctx).textContent !== 'スピン') return n + '回目の前の主ボタンが違う';
      var camp = ctx.root.querySelector('.plan').textContent.indexOf('次は夏合宿よく伸びるが、故障も増える') === 0;
      if (camp !== ui.view().train.camp) return n + '回目の前の夏合宿の知らせが違う';
      kit.primary(ctx).click();
      if (places(ctx) !== at) return n + '回目で動いた: ' + at + ' → ' + places(ctx);
    }
    if (kit.all(ctx, 'input').length) return '3回終わっても方針が出ている';
    kit.primary(ctx).click();
    return ui.view().phase === 'qualifier' || '次の局面: ' + ui.view().phase;
  }));

  // ふつうのシードではまず出ない、文字のいちばん多い状態を、view の写しで作って描く（state には触らない）
  test('知らせが入りきらなくても崩れず、「今年は走れない」は全員出る。免除の年は見込みを出さない', kit.restoring(function (ctx) {
    var original = ui.view;
    var base = original();
    var people = base.members;
    function one(i, more) {
      return Object.assign({ memberId: people[i].id, name: people[i].name }, more);
    }
    function some(n, from, more) {
      return Array.from({ length: n }, function (_, i) { return one(from + i, more); });
    }
    var reel = { tier: 'dopa', tierLabel: 'ドパ級', base: 16, gain: 38.4 };
    var none = { tier: 'none', tierLabel: '伸びなし', base: 0, gain: 0 };
    // [走れない, 覚醒, 故障, 回復] の人数と、知らせの行に出るはずの [走れない, 覚醒, 故障, 回復, 「ほか○人」]
    var cases = [
      { n: [4, 3, 0, 1], want: '4,0,0,0,ほか4人', done: true },
      { n: [4, 1, 0, 0], want: '4,1,0,0,', done: true },
      { n: [0, 2, 2, 1], want: '0,2,2,1,', done: false },
      { n: [0, 3, 3, 2], want: '0,3,1,0,ほか4人', done: false },
      { n: [0, 0, 0, 0], want: '0,0,0,0,', done: false },
    ];
    try {
      for (var i = 0; i < cases.length; i++) {
        var c = cases[i];
        var v = JSON.parse(JSON.stringify(base));
        v.exempt = c.done;
        if (c.done) v.qualifyChance = null;
        v.team.abilities.forEach(function (a) { Object.assign(a, { value: 100, rank: 'S', delta: 38 }); });
        Object.assign(v.train, { done: c.done, index: c.done ? 3 : 2, camp: !c.done });
        v.train.last = {
          index: 3, camp: true, policy: 'tune',
          reels: v.train.reels.map(function (r, k) { return Object.assign({ ability: r.key }, k % 2 ? reel : none); }),
          injured: some(c.n[0], 0, { outForRace: true }).concat(some(c.n[2], 4, { outForRace: false })),
          awakened: some(c.n[1], 6, { abilities: ['speed', 'stamina'], gain: 8 }),
          recovered: some(c.n[3], 9, {}),
        };
        ui.view = function () { return v; };
        ui.show('train');
        var got = ['out', 'awakened', 'injured', 'recovered'].map(function (k) { return news(ctx, k).length; }).concat(news(ctx, 'more').join()).join();
        if (got !== c.want) return (i + 1) + '：知らせが ' + got + '（' + c.want + ' のはず）';
        if (c.done !== (ctx.root.textContent.indexOf('突破の見込み') < 0)) return (i + 1) + '：突破の見込みの出方が違う';
        var problem = kit.primaryProblem(ctx, c.done ? '区間エントリーへ' : 'スピン') || kit.hudProblem(ctx);
        problem = problem || windowProblem(ctx);
        if (problem) return (i + 1) + '：' + problem;
        var bad = ui.fitProblems(ctx.root).concat(ui.nowrapProblems(ctx.root), ui.nameFitProblems(ctx.root));
        kit.all(ctx, '*').forEach(function (n) { if (n.clientWidth && n.scrollWidth > n.clientWidth + 1) bad.push(n.className + ' の中身がはみ出す'); });
        if (ctx.root.querySelector('.news').scrollHeight > ctx.root.querySelector('.news').clientHeight) bad.push('知らせが場所に入らない');
        if (bad.length) return (i + 1) + '：' + bad[0];
      }
      return true;
    } finally {
      ui.view = original;
    }
  }));
})();
