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

  // 役と数の字が窓に入り、どの役も数も、左右に4px 以上の余りを持つか。違えば理由、合っていれば ''
  function windowProblem(ctx) {
    var bad = kit.all(ctx, '.window').filter(function (w) {
      var box = w.getBoundingClientRect();
      return kit.all(ctx, '.window span').some(function (n) {
        if (!w.contains(n) || !n.textContent || n.children.length) return false;
        var ink = kit.inkRect(n);
        return ink.left - box.left < 4 || box.right - ink.right < 4 || ink.top < box.top || ink.bottom > box.bottom;
      });
    });
    return bad.length ? '窓の字に余りがない: ' + bad[0].textContent : '';
  }

  // どの役の窓でも：いま出ている窓を1つずつ、6つの役と、いちばん長い数に替えて測る
  test('どの役も、窓の左右に4px以上の余りを持つ', kit.restoring(function (ctx) {
    ui.app.cue = null;
    ui.redraw();
    var bad = Dopa.config.reel.tiers.map(function (t) {
      kit.all(ctx, '.window').forEach(function (w) {
        w.replaceWith(ui.parts.reelWindow({ tier: t.key, label: t.label, gain: '+44.8', split: true }));
      });
      return windowProblem(ctx) || ui.nowrapProblems(ctx.root)[0];
    }).filter(Boolean);
    return bad[0] || true;
  }));

  // 演出の途中では、平均・見込み・帯・知らせが、押す前のまま。平均の下の伸びだけは、前の回の数を残さない（「−」）
  function beatProblem(ctx, cue) {
    var v = ui.view();
    var old = cue.before;
    var last = v.train.last;
    var beat = cue.name;
    var stopped = beat === 'reel' ? Math.max(0, cue.step - 1) : 5;
    function label(key) { return v.train.reels.filter(function (r) { return r.key === key; })[0].label; }
    var hits = last.reels.filter(function (r) { return r.tier === beat; });
    var people = last.awakened.length > 4 ? last.awakened.slice(0, 3) : last.awakened;
    var want = {
      '.strip': (last.camp ? '夏合宿' : last.index + '回目の練習') + (beat === 'reel' ? '' : 'の結果') + '平均の伸び（覚醒は別）｜チームの平均　総合 ' +
        old.team.rank + ' ' + old.team.total + (old.qualifyChance === null ? '' : '突破の見込み ' + old.qualifyChance + '%'),
      '.reel': v.train.reels.map(function (r, i) { return r.label + (i < stopped ? last.reels[i].tierLabel + '+' + last.reels[i].gain.toFixed(1) : ''); }).join('｜'),
      '.average': old.team.abilities.map(function (a) { return a.rank + ' ' + a.value + '−'; }).join('｜'),
      '.stage-title': beat === 'reel' ? '' : beat === 'awake' ? (last.awakened.length > 1 ? last.awakened.length + '人が' : '') + '覚醒！' : { huge: '特大！', dopa: 'ドパ級！' }[beat],
      '.stage-list li': beat === 'reel' ? '' : beat === 'awake'
        ? people.map(function (m) { return m.name + m.abilities.map(label).join('・') + '+' + m.gain; }).concat(people.length < last.awakened.length ? 'ほか' + (last.awakened.length - people.length) + '人' : []).join('｜')
        : hits.map(function (r) { return label(r.ability) + ' +' + r.gain.toFixed(1); }).join('｜'),
      '.plan-next': (old.train.camp ? '夏合宿' : '') + old.train.index + '回目（全' + old.train.count + '回）の練習中',
      '.finished': '',
    };
    for (var selector in want) {
      var got = kit.texts(ctx, selector).join('｜');
      if (got !== want[selector]) return beat + '：' + selector + ' が「' + got + '」（「' + want[selector] + '」のはず）';
    }
    if (kit.all(ctx, '.delta.up').length) return beat + '：伸びの色が残っている';
    if (kit.all(ctx, '.spin').length !== 5 - stopped) return beat + '：回っている窓が ' + kit.all(ctx, '.spin').length + ' 本';
    // 光るのは、止まったばかりの1本か、当たった窓だけ。はずれの回には、何も付かない
    var lit = kit.all(ctx, '.reel').map(function (n) { return n.getAttribute('data-hit') || '-'; }).join();
    var wantLit = last.reels.map(function (r, i) {
      if (beat === 'reel') return i === stopped - 1 ? r.tier : '-';
      return beat !== 'awake' && (r.tier === 'huge' || r.tier === 'dopa') ? r.tier : '-';
    }).join();
    if (lit !== wantLit) return beat + '：当たりの印が ' + lit;
    if (kit.all(ctx, '.news').length !== (beat === 'reel' ? 1 : 0)) return beat + '：前の知らせの出方が違う';
    if (ctx.root.getAttribute('data-beat') !== beat) return 'data-beat が ' + ctx.root.getAttribute('data-beat');
    // disabled の札は、押しても演出を飛ばせない
    var inputs = kit.all(ctx, 'input');
    if (inputs.length !== 4 || inputs.some(function (n) { return n.disabled || n.getAttribute('aria-disabled') !== 'true'; })) return '方針が選べるように見える';
    if (policy(ctx) !== last.policy) return '回している方針が違う';
    return kit.hudProblem(ctx, old) || kit.primaryProblem(ctx, ui.motion.skipLabel) || layoutProblem(ctx);
  }

  function layoutProblem(ctx) {
    var bad = ui.fitProblems(ctx.root);
    kit.all(ctx, '.machine, .news, .stage, .stage li, .plan').forEach(function (n) {
      if (n.scrollHeight > n.clientHeight + 1) bad.push(n.className + ' の中身が縦にはみ出す');
    });
    // 見せ場の中身は、枠の内側に入っている（中央にそろえると、上へのはみ出しは scrollHeight に出ない）
    kit.all(ctx, '.stage').forEach(function (s) {
      var box = s.getBoundingClientRect();
      kit.all(ctx, '.stage *').forEach(function (n) {
        var r = n.getBoundingClientRect();
        if (r.top < box.top || r.bottom > box.bottom || r.left < box.left + 4 || r.right > box.right - 4) bad.push('見せ場の「' + n.textContent + '」が枠に入らない');
      });
    });
    return windowProblem(ctx) || bad[0] || kit.layoutProblem(ctx);
  }

  test('上の帯が view のとおり', function (ctx) {
    return kit.hudProblem(ctx, ui.app.cue && ui.app.cue.before) || true;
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
    var cue = ui.app.cue;
    if (cue && cue.live) return '止めた見本が動いている';
    var tiers = t.last ? t.last.reels.map(function (r) { return r.tier; }).join() : '';
    switch (ctx.params.preset) {
      case 'reel':
        return (cue.name === 'reel' && kit.texts(ctx, '.tier').join() === '小,小' && kit.all(ctx, '.spin').length === 3 && tiers.indexOf('dopa') > 0) || '「小」が2本止まり、3本が回っていて、このあとドパ級が出る所でない';
      case 'huge':
        return (cue.name === 'huge' && tiers === 'none,huge,mid,big,huge') || '特大が2本と、伸びなしが1本の所でない: ' + tiers;
      case 'dopa':
        return (cue.name === 'dopa' && kit.texts(ctx, '.stage-list').join() === '上り +14.9') || 'ドパ級（上り +14.9）の所でない: ' + tiers;
      case 'awake':
        return (cue.name === 'awake' && t.last.awakened.length === 2 && tiers === 'mid,small,none,none,none') || '2人が覚醒し、伸びなしが3本の所でない: ' + tiers;
    }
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

  test('リール5本と平均が view のとおり（演出の途中は、その段までの値だけ）', function (ctx) {
    if (ui.app.cue) return beatProblem(ctx, ui.app.cue) || true;
    return restProblem(ctx) || true;
  });

  // 演出していない画面が view のとおりか。違えば理由、合っていれば ''
  function restProblem(ctx) {
    if (ctx.root.hasAttribute('data-beat') || ctx.root.hasAttribute('data-live') || ctx.root.hasAttribute('aria-busy')) return '演出の印が残っている';
    if (kit.all(ctx, '.stage, .spin, .old, [data-hit], [aria-disabled]').length) return '演出の要素が残っている';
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
    return strip === want ? '' : '総合と見込みが違う: ' + strip;
  }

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
        v.qualifyChance = c.done ? null : 99;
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

  // ---- 演出（motion.js）。人の押しは作れないので、始める所からあとを確かめる。押したときの効き方は e2e が見る ----

  var AI = { recruit: 'rumor', policy: 'random', lineup: 'fit', call: 'none' };
  var STEPS = { reel: 7 };
  // [シード, 年, 回, 通るはずの段]。はずれ／特大／特大3本と覚醒／ドパ級／ドパ級2本／ドパ級と特大／覚醒3人（夏合宿）・5人・3回目のドパ級
  var SPINS = [
    [1, 1, 1, 'reel'], [2, 3, 1, 'reel,huge'], [39, 2, 2, 'reel,huge,awake'], [15, 4, 1, 'reel,dopa'], [403, 3, 2, 'reel,dopa,awake'],
    [86, 4, 1, 'reel,dopa,awake'], [11, 2, 2, 'reel,dopa,awake'], [90, 3, 1, 'reel,awake'], [11, 3, 3, 'reel,dopa,awake'],
  ];
  function reach(s) {
    ui.sample.reach({ seed: s[0], until: function (v) { return v.phase === 'train' && v.year === s[1] && !v.train.done && v.train.index === s[2]; } });
  }
  function where(s) {
    return 'シード' + s[0] + '・' + s[1] + '年目の' + s[2] + '回目・';
  }

  test('演出：段の順と長さの上限。どの結果でも、リールの段は同じ長さ', function () {
    var ms = ui.motion.ms.train;
    if (Object.keys(ms).join() !== 'reel,huge,dopa,awake') return '段の順が ' + Object.keys(ms).join();
    return (ms.reel <= 1000 && ms.reel + ms.huge <= 1500 && ms.reel + Math.max(ms.huge, ms.dopa) + ms.awake <= 2400) || '長すぎる: ' + JSON.stringify(ms);
  });

  test('演出：どの段も、その段までの値だけで描かれ、主ボタンとリールと方針が動かない', kit.restoring(function (ctx) {
    for (var i = 0; i < SPINS.length; i++) {
      reach(SPINS[i]);
      ui.show('train');
      var at = places(ctx);
      var tabs = kit.all(ctx, 'input').map(function (n) { return n.getBoundingClientRect().top; }).join();
      var old = kit.texts(ctx, '.news').join();
      var beats = '';
      var bad = kit.eachBeat('train', AI, STEPS, function (cue) {
        beats = cue.beats.join();
        if (cue.name === 'reel' && kit.texts(ctx, '.news').join() !== old) return '前の知らせが変わった';
        if (kit.all(ctx, 'input').map(function (n) { return n.getBoundingClientRect().top; }).join() !== tabs) return cue.name + 'で方針が動いた';
        return beatProblem(ctx, cue) || (places(ctx) === at ? '' : cue.name + 'で動いた: ' + at + ' → ' + places(ctx));
      });
      if (bad) return where(SPINS[i]) + bad;
      if (beats !== SPINS[i][3]) return where(SPINS[i]) + '段が ' + beats + '（' + SPINS[i][3] + ' のはず。数値を変えたなら、シードを選び直す）';
      ui.show('train');
      if (restProblem(ctx) || places(ctx) !== at) return where(SPINS[i]) + '最後の見た目：' + (restProblem(ctx) || '動いた');
    }
    return true;
  }));

  // あとの段の値を別のものにしても、いまの段の画面は、文字も属性も1つも変わらない
  test('演出：あとの段の結果が、画面のどこにも（属性にも）出ていない', kit.restoring(function (ctx) {
    var original = ui.view;
    function fake(v, cue) {
      var last = v.train.last;
      if (cue.name === 'reel') {
        last.reels.forEach(function (r, i) { if (i >= cue.step - 1) Object.assign(r, { tier: 'x', tierLabel: '別の役', base: 1, gain: 77.7 }); });
      }
      if (cue.name !== 'awake') last.awakened = last.awakened.length ? [] : [{ memberId: v.members[0].id, name: v.members[0].name, abilities: ['speed', 'nerve'], gain: 9 }];
      last.injured = [{ memberId: v.members[1].id, name: v.members[1].name, outForRace: true }];
      last.recovered = [{ memberId: v.members[2].id, name: v.members[2].name }];
      v.members.forEach(function (m) { Object.assign(m, { total: 1, rank: 'X', canRun: false, isNew: !m.isNew }); });
      Object.assign(v.team, { total: 1, rank: 'X' });
      v.team.abilities.forEach(function (a) { Object.assign(a, { value: 1, rank: 'X', delta: 55 }); });
      Object.assign(v, { qualifyChance: 1, season: 'newyear' });
      v.train.done = !v.train.done;
      return v;
    }
    try {
      for (var i = 0; i < SPINS.length; i++) {
        reach(SPINS[i]);
        var bad = kit.eachBeat('train', AI, STEPS, function (cue) {
          var shown = ctx.root.cloneNode(true);
          var other = fake(JSON.parse(JSON.stringify(original())), cue);
          cue.events.length = 0; // イベントの側にも頼っていない
          ui.view = function () { return other; };
          ui.redraw();
          var same = ctx.root.isEqualNode(shown);
          ui.view = original;
          return same ? '' : cue.name + ' の ' + cue.step + ' で、あとの段の値が見えている';
        });
        if (bad) return where(SPINS[i]) + bad;
      }
      return true;
    } finally {
      ui.view = original;
    }
  }));

  test('演出：最後まで待っても、途中で止めても、最後の見た目は演出がないときと同じ', kit.withMs('train', 20, function (ctx) {
    return [[0, true], [1, true], [6, true], [8, true], [3, false], [8, false]].reduce(function (chain, x) {
      return chain.then(function (bad) {
        if (bad !== true) return bad;
        var s = SPINS[x[0]];
        reach(s);
        return kit.playThrough(ctx, 'train', AI, s[3], x[1]).then(function (why) { return why ? where(s) + why : true; });
      });
    }, Promise.resolve(true));
  }));

  test('演出：途中の click() は、終わらせてからボタンと方針に効く', kit.withMs('train', 60, function (ctx) {
    function start(s) {
      reach(s);
      var before = ui.view();
      ui.motion.start(before, ui.step(Dopa.sim.choose(ui.app.state, AI)));
    }
    start(SPINS[0]);
    kit.primary(ctx).click();
    if (ui.app.cue || ui.view().train.last.index !== 2 || restProblem(ctx)) return Promise.resolve('主ボタンの click() が次の回に効かない ' + restProblem(ctx));
    start(SPINS[0]);
    var other = kit.all(ctx, 'input:not(:checked)')[0].value;
    ctx.root.querySelector('input[value="' + other + '"]').click();
    if (ui.app.cue || ui.view().train.last.index !== 1 || policy(ctx) !== other || restProblem(ctx)) return Promise.resolve('方針の click() が効かない ' + restProblem(ctx));
    start(SPINS[8]);
    kit.all(ctx, 'input')[0].click();
    if (ui.app.cue || !ui.view().train.done || restProblem(ctx)) return Promise.resolve('3回目の途中の click() で崩れる ' + restProblem(ctx));
    return Promise.resolve(true);
  }));

  // くり返すのは回る窓の帯だけ（明るさの差が小さく、点滅に数えない。parts-play.css）。ほかの動きは1回で終わる
  test('演出：くり返す動きは、回る窓だけ', function () {
    var found = [];
    (function walk(rules) {
      Array.prototype.forEach.call(rules, function (r) {
        if (r.style && (/infinite/.test(r.style.cssText) || !/^(1(, 1)*)?$/.test(r.style.animationIterationCount))) found.push(r.selectorText);
        if (r.cssRules) walk(r.cssRules);
      });
    })(Array.prototype.reduce.call(document.styleSheets, function (all, s) { return all.concat(Array.prototype.slice.call(s.cssRules)); }, []));
    return (found.length === 1 && /\.spin::before$/.test(found[0])) || found.join(' / ');
  });

  // まず出ない、いちばん長い文字と多い数を、view の写しで描く（state には触らない）
  test('演出：大当たりが5本でも、覚醒が何人でも、名前が長くても崩れない', kit.restoring(function (ctx) {
    var original = ui.view;
    reach(SPINS[2]);
    var before = original();
    ui.step(Dopa.sim.choose(ui.app.state, AI));
    var base = original();
    if (!ui.longName.on()) base = ui.longName.apply(base);
    try {
      for (var n = 1; n <= 12; n++) {
        for (var k = 0; k < 3; k++) {
          var beat = ['huge', 'dopa', 'awake'][k];
          if (n > 5 && beat !== 'awake') continue;
          var v = JSON.parse(JSON.stringify(base));
          v.train.last.reels.forEach(function (r, i) {
            Object.assign(r, i < n ? { tier: k === 0 ? 'huge' : 'dopa', tierLabel: k === 0 ? '特大' : 'ドパ級', gain: 44.8 } : { tier: 'none', tierLabel: '伸びなし', gain: 0 });
          });
          v.train.last.awakened = v.members.slice(0, Math.min(n, v.members.length)).map(function (m) { return { memberId: m.id, name: m.name, abilities: ['speed', 'stamina'], gain: 8 }; });
          ui.view = function () { return v; };
          ui.show('train', null, { name: beat, step: 0, before: before, live: false, find: function () {}, elapsed: function () { return 0; } });
          if (beatProblem(ctx, ui.app.cue)) return n + 'の' + beatProblem(ctx, ui.app.cue);
        }
      }
      return true;
    } finally {
      ui.view = original;
    }
  }));
})();
