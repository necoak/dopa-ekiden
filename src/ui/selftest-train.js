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
  function chosen(ctx) {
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

  // 開いたときの掛け声。当たり外れ（mood）だけで決まる
  var SHOUTS = { hit: '大当たり！', even: 'まずまず', miss: 'がっくり…' };
  // 素質の3枚の札が、step 番目の人まで開いているか。まだの札には、「？」と見立てのほか、何も（属性も）ない
  function cardsProblem(ctx, opened, step) {
    var bad = opened.filter(function (m, i) {
      var card = kit.all(ctx, '.stage-list li')[i];
      var attrs = Array.prototype.map.call(card.attributes, function (a) { return a.name + (a.value ? '=' + a.value : ''); }).sort().join();
      var want = i > step ? (i === step + 1 ? 'data-next,' : '') : 'data-mood=' + m.mood + (i === step ? ',data-new' : '') + ',';
      return attrs !== want + 'data-stake=' + m.stake.key || card.querySelector('.stage-read').textContent !== m.read.label;
    });
    if (bad.length) return bad[0].name + ' の札の印が違う';
    var lucky = ctx.root.querySelector('.stage').getAttribute('data-lucky');
    var first = opened.slice(0, step + 1).map(function (m) { return m.mood; }).indexOf('hit');
    return lucky === (first < 0 ? null : first === step ? 'new' : 'on') ? '' : '大当たりの光が ' + lucky;
  }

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
      '.strip': last.index + '回目の練習' + (beat === 'reel' ? '' : 'の結果') + '平均の伸び（覚醒は別）｜チームの平均　総合 ' +
        old.team.rank + ' ' + old.team.total + (old.qualifyChance === null ? '' : '突破の見込み ' + old.qualifyChance + '%'),
      '.reel': v.train.reels.map(function (r, i) { return r.label + (i < stopped ? last.reels[i].tierLabel + '+' + last.reels[i].gain.toFixed(1) : ''); }).join('｜'),
      '.average': old.team.abilities.map(function (a) { return a.rank + ' ' + a.value + '−'; }).join('｜'),
      '.stage-title': beat === 'reel' ? '' : beat === 'open' ? SHOUTS[last.opened[cue.step].mood] : beat === 'awake' ? (last.awakened.length > 1 ? last.awakened.length + '人が' : '') + '覚醒！' : { huge: '特大！', dopa: 'ドパ級！' }[beat],
      '.stage-list li': beat === 'reel' ? '' : beat === 'open'
        ? last.opened.map(function (m, i) { return m.name + (i <= cue.step ? m.pace.label : '？') + m.read.label; }).join('｜') : beat === 'awake'
        ? people.map(function (m) { return m.name + m.abilities.map(label).join('・') + '+' + m.gain; }).concat(people.length < last.awakened.length ? 'ほか' + (last.awakened.length - people.length) + '人' : []).join('｜')
        : hits.map(function (r) { return label(r.ability) + ' +' + r.gain.toFixed(1); }).join('｜'),
      '.plan-next': old.train.index + '回目（全' + old.train.count + '回）の練習中',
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
      return (beat === 'huge' || beat === 'dopa') && (r.tier === 'huge' || r.tier === 'dopa') ? r.tier : '-';
    }).join();
    if (lit !== wantLit) return beat + '：当たりの印が ' + lit;
    if (kit.all(ctx, '.news').length !== (beat === 'reel' ? 1 : 0)) return beat + '：前の知らせの出方が違う';
    if (ctx.root.getAttribute('data-beat') !== beat) return 'data-beat が ' + ctx.root.getAttribute('data-beat');
    if (beat === 'open' && cardsProblem(ctx, last.opened, cue.step)) return cardsProblem(ctx, last.opened, cue.step);
    // disabled の札は、押しても演出を飛ばせない
    var inputs = kit.all(ctx, 'input');
    if (inputs.length !== 5 || inputs.some(function (n) { return n.disabled || n.getAttribute('aria-disabled') !== 'true'; })) return '行き先が選べるように見える';
    if (chosen(ctx) !== last.place) return '回している行き先が違う';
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
    var t = ui.view().train;
    var cue = ui.app.cue;
    if (kit.sampleProblem(ctx)) return kit.sampleProblem(ctx);
    switch (ctx.params.preset) {
      case 'reel':
        return (cue.name === 'reel' && kit.all(ctx, '.tier').length === 2 && kit.all(ctx, '.spin').length === 3) || '2本が止まり、3本が回っている所でない';
      case 'huge':
      case 'dopa':
        return (cue.name === ctx.params.preset && kit.all(ctx, '.stage-list li').length > 0) || '大当たりを見せている所でない';
      case 'awake':
        return (cue.name === 'awake' && kit.all(ctx, '.stage-list li').length === 2) || '2人の覚醒を見せている所でない';
      case 'talent':
        return (cue.name === 'open' && cue.step === 2 && kit.all(ctx, '.stage-list [data-mood]').length === 3) || '3人目まで開いた所でない';
      case 'reform':
        return news(ctx, 'reformed').length > 0 || '改心の知らせがない';
      case 'result':
        return true;
      case 'done':
        return kit.primaryProblem(ctx, '予選会へ') || true;
    }
    if (t.last || t.index !== 1) return '1回目を回す前でない';
    if (chosen(ctx) !== 'home') return '選ばれている行き先: ' + chosen(ctx);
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

  test('行き先を選ぶと、説明が替わり、その行き先で回る。次の回は自校に戻り、払えない所は選べない', first(function (ctx) {
    var list = ui.view().train.places;
    if (list.length !== 5 || kit.all(ctx, 'input').length !== 5) return '札が5つでない';
    var notes = {};
    for (var i = 0; i < list.length; i++) {
      ctx.root.querySelector('[data-key="place-' + list[i].key + '"]').click();
      if (chosen(ctx) !== list[i].key) return list[i].key + ' が選ばれない';
      var fit = ui.fitProblems(ctx.root).concat(ui.nowrapProblems(ctx.root));
      if (fit.length) return list[i].key + '：' + fit[0];
      notes[ctx.root.querySelector('.plan-note').textContent] = true;
    }
    if (Object.keys(notes).length !== 5) return '説明が同じ行き先がある: ' + Object.keys(notes).join('／');
    // 営業 → 海外（部費が足りるようになる）→ 自校のまま
    ctx.root.querySelector('[data-key="place-home"]').click();
    var went = ['sales', list.filter(function (p) { return p.cost === 100; })[0].key, 'home'];
    for (var n = 1; n <= 3; n++) {
      var v = ui.view();
      var blocked = v.train.places.filter(function (p) { return p.blocked; }).map(function (p) { return p.key; }).join();
      var off = kit.all(ctx, 'input:disabled').map(function (x) { return x.value; }).join();
      if (off !== blocked) return n + '回目の前に、選べない札が ' + off + '（' + blocked + ' のはず）';
      if (chosen(ctx) !== 'home') return n + '回目の前に選ばれているのが ' + chosen(ctx);
      if (ctx.root.querySelector('.plan-next').textContent.indexOf('部費 ' + v.money.amount + '万円') !== 0) return n + '回目の前の部費が違う';
      if (went[n - 1] !== 'home') ctx.root.querySelector('[data-key="place-' + went[n - 1] + '"]').click();
      kit.primary(ctx).click();
      var t = ui.view().train;
      if (!t.last || t.last.index !== n || t.last.place !== went[n - 1]) return n + '回目に回した行き先が違う';
    }
    return true;
  }));

  test('回しても、主ボタンとリールの場所は動かない。3回で行き先が消え、次へ進める', first(function (ctx) {
    var at = places(ctx);
    for (var n = 1; n <= 3; n++) {
      if (kit.primary(ctx).textContent !== 'スピン') return n + '回目の前の主ボタンが違う';
      kit.primary(ctx).click();
      if (places(ctx) !== at) return n + '回目で動いた: ' + at + ' → ' + places(ctx);
    }
    if (kit.all(ctx, 'input').length) return '3回終わっても行き先が出ている';
    kit.primary(ctx).click();
    return ui.view().phase === 'qualifier' || '次の局面: ' + ui.view().phase;
  }));

  // まず出ない、いちばん長い文字を、view の写しで描く（state には触らない）
  test('新しく入った3人は、向く区間・見立て・総合。素質はまだ出ない', kit.restoring(function (ctx) {
    ui.sample.find(kit.sampleOf('train', null));
    ui.show('train');
    var rookies = ui.view().members.filter(function (m) { return m.isNew; });
    var want = rookies.map(function (m) { return m.name + kit.suitsText(m.sections) + m.read.label + m.rank + ' ' + m.total; }).join('／');
    var got = news(ctx, 'rookie').join('／');
    if (got !== want) return '違う: ' + got;
    return rookies.every(function (m) { return m.pace === null; }) || '回す前なのに素質が開いている';
  }));

  test('新しく入った部員の、名前と向く区間と見立てがいちばん長くても崩れない', kit.restoring(function (ctx) {
    var original = ui.view;
    var v = JSON.parse(JSON.stringify(original()));
    if (!ui.longName.on()) v = ui.longName.apply(v);
    v.train.last = null;
    v.members.forEach(function (m, i) { Object.assign(m, { isNew: i < 3, total: 100, rank: 'S', sections: kit.longSuits, pace: null, read: kit.longRead }); });
    try {
      ui.view = function () { return v; };
      ui.show('train');
      if (news(ctx, 'rookie').length !== 3) return '新しく入った部員が ' + news(ctx, 'rookie').length + ' 人';
      return ui.fitProblems(ctx.root)[0] || kit.layoutProblem(ctx) || true;
    } finally {
      ui.view = original;
    }
  }));

  // m の素質が開いた知らせ：i と n をずらすと、見立てと、素質と、当たり外れの組が変わる（ありえない組も。mood だけで見え方が決まるのを見る）
  function openedAs(m, i, n) {
    var read = i ? kit.reads[(i + n) % kit.reads.length] : kit.longRead;
    var paces = Dopa.config.member.paces;
    return {
      memberId: m.id, name: m.name, pace: Dopa.member.viewPace(paces[(paces.length - 1 + i + n) % paces.length].key), mood: ['miss', 'even', 'hit'][(i + Math.floor(n / 2)) % 3],
      read: { key: read.key, label: read.label }, stake: read.stake,
    };
  }

  // ふつうのシードではまず出ない、文字のいちばん多い状態を、view の写しで作って描く（state には触らない）
  test('知らせが入りきらなくても崩れず、「今年は走れない」は全員出る。免除の年は見込みを出さない', kit.restoring(function (ctx) {
    var original = ui.view;
    var base = original();
    var people = base.members;
    // 3回終わった見本には行き先がないので、回す前のものを借りる
    ui.sample.phase('train', ui.previewSeed());
    var open = original().train.places;
    function one(i, more) {
      return Object.assign({ memberId: people[i].id, name: people[i].name }, more);
    }
    function some(n, from, more) {
      return Array.from({ length: n }, function (_, i) { return one(from + i, more); });
    }
    var reel = { tier: 'dopa', tierLabel: 'ドパ級', base: 16, gain: 38.4 };
    var none = { tier: 'none', tierLabel: '伸びなし', base: 0, gain: 0 };
    // [走れない, 覚醒, 故障, 回復, 素質, 改心] の人数と、知らせの行に出るはずの [走れない, 覚醒, 故障, 回復, 素質, 改心, 「ほか○件」]
    // 改心した人は、覚醒した人の先頭から。「ほか○件」は、隠れた知らせの数（人の数ではない）
    var cases = [
      { n: [0, 0, 0, 0, 3, 0], want: '0,0,0,0,3,0,', done: false },
      { n: [0, 1, 0, 0, 3, 1], want: '0,1,0,0,3,1,', done: false },
      { n: [0, 1, 1, 0, 3, 1], want: '0,0,0,0,3,1,ほか2件', done: false },
      { n: [0, 3, 2, 1, 3, 1], want: '0,0,0,0,3,1,ほか6件', done: false },
      { n: [0, 3, 0, 0, 3, 3], want: '0,0,0,0,3,1,ほか5件', done: false },
      { n: [0, 2, 0, 0, 3, 0], want: '0,2,0,0,3,0,', done: false },
      { n: [0, 3, 0, 0, 0, 3], want: '0,1,0,0,0,3,ほか2件', done: false },
      { n: [4, 3, 0, 1, 0, 0], want: '4,0,0,0,0,0,ほか4件', done: true },
      { n: [4, 1, 0, 0, 0, 0], want: '4,1,0,0,0,0,', done: true },
      { n: [0, 2, 2, 1, 0, 0], want: '0,2,2,1,0,0,', done: false },
      { n: [0, 3, 3, 2, 0, 0], want: '0,3,1,0,0,0,ほか4件', done: false },
      { n: [0, 0, 0, 0, 0, 0], want: '0,0,0,0,0,0,', done: false },
    ];
    try {
      for (var i = 0; i < cases.length; i++) {
        var c = cases[i];
        var v = JSON.parse(JSON.stringify(base));
        v.exempt = c.done;
        v.qualifyChance = c.done ? null : 99;
        v.team.abilities.forEach(function (a) { Object.assign(a, { value: 100, rank: 'S', delta: 38 }); });
        Object.assign(v.train, { done: c.done, index: c.done ? 3 : 2, places: c.done ? [] : open });
        v.train.last = {
          index: 3, place: 'home', sponsor: null,
          reels: v.train.reels.map(function (r, k) { return Object.assign({ ability: r.key }, k % 2 ? reel : none); }),
          injured: some(c.n[0], 0, { outForRace: true }).concat(some(c.n[2], 4, { outForRace: false })),
          awakened: some(c.n[1], 6, { abilities: ['speed', 'stamina'], gain: 8 }),
          recovered: some(c.n[3], 9, {}),
          opened: people.slice(0, c.n[4]).map(function (m, i) { return openedAs(m, i, 0); }),
          reformed: some(c.n[5], 6, { pace: Dopa.member.viewPace('normal') }),
        };
        ui.view = function () { return v; };
        ui.show('train');
        var got = ['out', 'awakened', 'injured', 'recovered', 'opened', 'reformed'].map(function (k) { return news(ctx, k).length; }).concat(news(ctx, 'more').join()).join();
        if (got !== c.want) return (i + 1) + '：知らせが ' + got + '（' + c.want + ' のはず）';
        if (kit.texts(ctx, '.news .quiet:not([data-news])').join() !== (c.n[0] + c.n[1] + c.n[2] + c.n[3] ? '' : '覚醒も故障もなかった')) return (i + 1) + '：静かな回の言葉の出方が違う';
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

  var AI = { recruit: 'total', place: 'random', lineup: 'fit', call: 'none' };
  var STEPS = { reel: 7, open: 3 };
  function ready(v) {
    return v.phase === 'train' && !v.train.done;
  }
  function second(v) {
    return ready(v) && v.train.index === 2;
  }
  function count(last, tier) {
    return last.reels.filter(function (r) { return r.tier === tier; }).length;
  }
  // 出た役と覚醒から、通るはずの段
  function beatsOf(last) {
    return ['reel'].concat(count(last, 'dopa') ? 'dopa' : count(last, 'huge') ? 'huge' : [], last.opened.length ? 'open' : [], last.awakened.length ? 'awake' : []).join();
  }
  // ふつうに遊んで出る回：通るはずの段と、控えのシード（書き方は samples.js）
  function real(what, beats, seed, want) {
    return { what: what, beats: beats, seed: seed, press: true, until: ready, want: function (v) { return beatsOf(v.train.last) === beats && (!want || want(v.train)); } };
  }
  // めったに出ない回（1000契約に1回ほど）：どのシードにもある回の、結果の view の写しだけを書き換える（state には触らない）
  function rare(what, beats, until, tiers, awakened) {
    return {
      what: what, beats: beats, seed: 1, until: until,
      rewrite: function (v) {
        var last = v.train.last;
        last.reels.forEach(function (r, i) {
          var tier = Dopa.config.reel.tiers.filter(function (t) { return t.key === tiers[i]; })[0];
          Object.assign(r, { tier: tier.key, tierLabel: tier.label, base: tier.growth[1], gain: tier.growth[1] });
        });
        last.awakened = v.members.slice(0, awakened).map(function (m) { return { memberId: m.id, name: m.name, abilities: ['speed', 'nerve'], gain: 8 }; });
        return v;
      },
    };
  }
  var MISS = real('はずれ。まだ次の回がある', 'reel', 1, function (t) { return !t.done; });
  var LAST_DOPA = real('3回目にドパ級と覚醒', 'reel,dopa,awake', 27, function (t) { return t.done; });
  var HUGE = real('特大', 'reel,huge', 2);
  var DOPA = real('ドパ級', 'reel,dopa', 3);
  var BOTH = real('ドパ級と特大と覚醒', 'reel,dopa,awake', 125, function (t) { return count(t.last, 'huge') > 0; });
  var OPEN = real('素質が開くだけ', 'reel,open', 1);
  var OPEN_ALL = real('1回目に、ドパ級と素質と覚醒', 'reel,dopa,open,awake', 18);
  var SPINS = [
    MISS, HUGE, DOPA, BOTH, LAST_DOPA, OPEN, OPEN_ALL,
    real('1回目に特大', 'reel,huge,open', 2),
    // 見立てが違う3人（賭けの大きい順に選んだ春）
    Object.assign(real('1回目に、大当たりとはずれ', 'reel,open', 1, function (t) { return t.last.opened.some(function (m) { return m.mood === 'hit'; }) && t.last.opened.some(function (m) { return m.mood === 'miss'; }); }), { ai: { recruit: 'gamble' } }),
    real('覚醒だけ', 'reel,awake', 28),
    rare('特大3本と覚醒', 'reel,huge,open,awake', ready, ['huge', 'none', 'huge', 'small', 'huge'], 1),
    rare('ドパ級2本と覚醒', 'reel,dopa,open,awake', ready, ['none', 'dopa', 'mid', 'dopa', 'none'], 1),
    rare('2回目にドパ級と、3人の覚醒', 'reel,dopa,awake', second, ['small', 'mid', 'none', 'big', 'dopa'], 3),
    rare('5人の覚醒', 'reel,open,awake', ready, ['none', 'small', 'mid', 'big', 'none'], 5),
  ];
  // s の回を回す前まで進めて fn を呼ぶ。rare の回は、回したあとの view（state が替わったあと）を書き換えて見せる
  function trying(s, fn) {
    var original = ui.view;
    ui.sample.find(s);
    var start = ui.app.state;
    if (s.rewrite) {
      ui.view = function () { return ui.app.state === start ? original() : s.rewrite(JSON.parse(JSON.stringify(original()))); };
    }
    try {
      return fn();
    } finally {
      ui.view = original;
    }
  }

  test('演出：段の順と長さの上限。どの結果でも、リールの段は同じ長さ', function () {
    var ms = ui.motion.ms.train;
    if (Object.keys(ms).join() !== 'reel,huge,dopa,open,awake') return '段の順が ' + Object.keys(ms).join();
    // 素質が開くのは、その年の1回目だけ（+1.2秒まで）
    return (ms.reel <= 1000 && ms.reel + ms.huge <= 1500 && ms.open <= 1200 && ms.reel + Math.max(ms.huge, ms.dopa) + ms.awake <= 2400) || '長すぎる: ' + JSON.stringify(ms);
  });

  test('演出：どの段も、その段までの値だけで描かれ、主ボタンとリールと行き先が動かない', kit.restoring(function (ctx) {
    function look(s) {
      ui.show('train');
      var at = places(ctx);
      var tabs = kit.all(ctx, 'input').map(function (n) { return n.getBoundingClientRect().top; }).join();
      var old = kit.texts(ctx, '.news').join();
      var beats = '';
      var bad = kit.eachBeat('train', AI, STEPS, function (cue) {
        beats = cue.beats.join();
        if (cue.name === 'reel' && kit.texts(ctx, '.news').join() !== old) return '前の知らせが変わった';
        if (kit.all(ctx, 'input').map(function (n) { return n.getBoundingClientRect().top; }).join() !== tabs) return cue.name + 'で行き先が動いた';
        return beatProblem(ctx, cue) || (places(ctx) === at ? '' : cue.name + 'で動いた: ' + at + ' → ' + places(ctx));
      });
      if (bad) return bad;
      if (beats !== s.beats) return '段が ' + beats + '（' + s.beats + ' のはず）';
      ui.show('train');
      return restProblem(ctx) || places(ctx) !== at ? '最後の見た目：' + (restProblem(ctx) || '動いた') : '';
    }
    for (var i = 0; i < SPINS.length; i++) {
      var why = trying(SPINS[i], look.bind(null, SPINS[i]));
      if (why) return SPINS[i].what + '：' + why;
    }
    return true;
  }));

  // あとの段の値を別のものにしても、いまの段の画面は、文字も属性も1つも変わらない
  test('演出：あとの段の結果が、画面のどこにも（属性にも）出ていない', kit.restoring(function (ctx) {
    function fake(v, cue) {
      var last = v.train.last;
      if (cue.name === 'reel') {
        last.reels.forEach(function (r, i) { if (i >= cue.step - 1) Object.assign(r, { tier: 'x', tierLabel: '別の役', base: 1, gain: 77.7 }); });
      }
      // まだ開いていない人の素質（見立てと賭けの大きさは、前から見えている）
      if (cue.name !== 'awake') {
        last.opened.forEach(function (m, i) { if (cue.name !== 'open' || i > cue.step) Object.assign(m, { pace: { key: 'x', label: '別の素質', note: '別の説明' }, mood: m.mood === 'hit' ? 'miss' : 'hit' }); });
      }
      last.reformed = [{ memberId: v.members[3].id, name: v.members[3].name, pace: { key: 'x', label: '別の素質', note: '別の説明' } }];
      if (cue.name !== 'awake') last.awakened = last.awakened.length ? [] : [{ memberId: v.members[0].id, name: v.members[0].name, abilities: ['speed', 'nerve'], gain: 9 }];
      last.injured = [{ memberId: v.members[1].id, name: v.members[1].name, outForRace: true }];
      last.recovered = [{ memberId: v.members[2].id, name: v.members[2].name }];
      v.members.forEach(function (m) { Object.assign(m, { total: 1, rank: 'X', canRun: false, isNew: !m.isNew, read: null, pace: { key: 'x', label: '別の素質', note: '別の説明' } }); });
      Object.assign(v.team, { total: 1, rank: 'X' });
      v.team.abilities.forEach(function (a) { Object.assign(a, { value: 1, rank: 'X', delta: 55 }); });
      Object.assign(v, { qualifyChance: 1, season: 'newyear' });
      v.train.done = !v.train.done;
      return v;
    }
    function look() {
      var view = ui.view;
      return kit.eachBeat('train', AI, STEPS, function (cue) {
        var shown = ctx.root.cloneNode(true);
        var other = fake(JSON.parse(JSON.stringify(view())), cue);
        cue.events.length = 0; // イベントの側にも頼っていない
        ui.view = function () { return other; };
        ui.redraw();
        var same = ctx.root.isEqualNode(shown);
        ui.view = view;
        return same ? '' : cue.name + ' の ' + cue.step + ' で、あとの段の値が見えている';
      });
    }
    for (var i = 0; i < SPINS.length; i++) {
      var bad = trying(SPINS[i], look);
      if (bad) return SPINS[i].what + '：' + bad;
    }
    return true;
  }));

  test('演出：最後まで待っても、途中で止めても、最後の見た目は演出がないときと同じ', kit.withMs('train', 20, function (ctx) {
    return [[MISS, true], [HUGE, true], [BOTH, true], [LAST_DOPA, true], [OPEN_ALL, true], [DOPA, false], [LAST_DOPA, false], [OPEN, false]].reduce(function (chain, x) {
      return chain.then(function (bad) {
        if (bad !== true) return bad;
        ui.sample.find(x[0]);
        return kit.playThrough(ctx, 'train', AI, x[0].beats, x[1]).then(function (why) { return why ? x[0].what + '：' + why : true; });
      });
    }, Promise.resolve(true));
  }));

  test('演出：途中の click() は、終わらせてからボタンと行き先に効く', kit.withMs('train', 60, function (ctx) {
    function start(s) {
      ui.sample.find(s);
      var before = ui.view();
      ui.motion.start(before, ui.step(Dopa.sim.choose(ui.app.state, AI)));
    }
    start(MISS);
    var index = ui.view().train.last.index;
    kit.primary(ctx).click();
    if (ui.app.cue || ui.view().train.last.index !== index + 1 || restProblem(ctx)) return Promise.resolve('主ボタンの click() が次の回に効かない ' + restProblem(ctx));
    start(MISS);
    var other = ui.view().train.places.filter(function (p) { return !p.blocked && p.key !== chosen(ctx); })[0].key;
    ctx.root.querySelector('input[value="' + other + '"]').click();
    if (ui.app.cue || ui.view().train.last.index !== index || chosen(ctx) !== other || restProblem(ctx)) return Promise.resolve('行き先の click() が効かない ' + restProblem(ctx));
    start(LAST_DOPA);
    kit.all(ctx, 'input')[0].click();
    if (ui.app.cue || !ui.view().train.done || restProblem(ctx)) return Promise.resolve('3回目の途中の click() で崩れる ' + restProblem(ctx));
    return Promise.resolve(true);
  }));

  // 1年の1回目だけ、素質が開く段がある。タップの数は増えない
  test('演出：素質は、その年の1回目にだけ、新入生3人ぶん開く。2回目からは段がない', first(function (ctx) {
    for (var n = 1; n <= 3; n++) {
      var state = ui.app.state;
      var action = Dopa.sim.choose(state, AI);
      var beats = ui.motion.hold(action, 'reel').beats;
      ui.app.state = state;
      if ((beats.indexOf('open') >= 0) !== (n === 1)) return n + '回目の段が ' + beats.join();
      var rookies = ui.view().members.filter(function (m) { return m.isNew; }).map(function (m) { return m.name; }).join();
      ui.show('train');
      kit.primary(ctx).click();
      if (ui.view().train.last.index !== n) return n + '回目が1タップで回らない';
      var got = kit.all(ctx, '[data-news="opened"]').map(function (x) { return x.querySelector('.news-name').textContent; }).join();
      if (got !== (n === 1 ? rookies : '')) return n + '回目の知らせの素質が: ' + got;
      if (n > 1) continue;
      var want = ui.view().train.last.opened.map(function (m) { return '素質' + m.name + m.read.label + ' → ' + m.pace.label; }).join('／');
      if (news(ctx, 'opened').join('／') !== want) return '知らせが違う: ' + news(ctx, 'opened').join('／');
      var moods = kit.all(ctx, '.news .talent').map(function (x) { return x.getAttribute('data-mood'); }).join();
      if (moods !== ui.view().train.last.opened.map(function (m) { return m.mood; }).join()) return '知らせの印が違う: ' + moods;
    }
    return true;
  }));

  test('演出：素質が開く動きは、1区切りのうちに1回で終わる', kit.restoring(function (ctx) {
    ui.sample.find(kit.sampleOf('train', 'talent'));
    var before = ui.view();
    var events = ui.step(Dopa.sim.choose(ui.app.state, AI));
    try {
      if (!ui.motion.start(before, events)) return '演出が始まらない';
      var cue = ui.app.cue;
      cue.name = 'open';
      for (cue.step = 0; cue.step < STEPS.open; cue.step++) {
        ui.redraw();
        var bad = kit.liveProblem(ctx, ui.motion.ms.train.open / STEPS.open);
        if (bad) return (cue.step + 1) + '人目：' + bad;
      }
      return true;
    } finally {
      ui.motion.finish();
    }
  }));

  test('?name=long のとき、知らせと見せ場の部員の名前が、どれもいちばん長い見本', function (ctx) {
    if (!ui.longName.on()) return { ok: true, detail: '付いていない' };
    var short = kit.texts(ctx, '.news [data-name], .stage [data-name]').filter(function (t) { return t.length !== 7; });
    return !short.length || '短い名前: ' + short.join();
  });

  // くり返してよいのは、回る窓の帯（明るさの差が小さく、点滅に数えない。parts-play.css）と、本番の中継の #app[data-running] の中
  // （人が押したあとだけ動く。動きを減らす設定で止まることは selftest-race.js で見る）だけ。ほかの動きは1回で終わる
  test('演出：くり返す動きは、回る窓と、本番の中継の #app[data-running] の中だけ', function () {
    var found = [];
    (function walk(rules) {
      Array.prototype.forEach.call(rules, function (r) {
        if (r.style && (/infinite/.test(r.style.cssText) || !/^(1(, 1)*)?$/.test(r.style.animationIterationCount))) found.push(r.selectorText);
        if (r.cssRules) walk(r.cssRules);
      });
    })(Array.prototype.reduce.call(document.styleSheets, function (all, s) { return all.concat(Array.prototype.slice.call(s.cssRules)); }, []));
    // コンマで並べた相手は、どれも [data-running] の中のこと
    found = found.filter(function (selector) { return !selector.split(',').every(function (one) { return /^\s*(#app)?\[data-running\] /.test(one); }); });
    return (found.length === 1 && /\.spin::before$/.test(found[0])) || found.join(' / ') || '回る窓がない';
  });

  // まず出ない、いちばん長い文字と多い数を、view の写しで描く（state には触らない）
  test('演出：大当たりが5本でも、覚醒が何人でも、どの素質が開いても、名前が長くても崩れない', kit.restoring(function (ctx) {
    var original = ui.view;
    ui.sample.find(HUGE);
    var before = original();
    ui.step(Dopa.sim.choose(ui.app.state, AI));
    var base = original();
    if (!ui.longName.on()) base = ui.longName.apply(base);
    var at;
    try {
      for (var n = 1; n <= 12; n++) {
        for (var k = 0; k < 6; k++) {
          var beat = ['huge', 'dopa', 'awake', 'open', 'open', 'open'][k];
          if (n > 5 && k < 2) continue;
          var v = JSON.parse(JSON.stringify(base));
          v.train.last.reels.forEach(function (r, i) {
            Object.assign(r, i < n ? { tier: k === 0 ? 'huge' : 'dopa', tierLabel: k === 0 ? '特大' : 'ドパ級', gain: 44.8 } : { tier: 'none', tierLabel: '伸びなし', gain: 0 });
          });
          v.train.last.awakened = v.members.slice(0, Math.min(n, v.members.length)).map(function (m) { return { memberId: m.id, name: m.name, abilities: ['speed', 'stamina'], gain: 8 }; });
          v.train.last.opened = v.members.slice(0, 3).map(function (m, i) { return openedAs(m, i, n); });
          ui.view = function () { return v; };
          ui.show('train', null, { name: beat, step: Math.max(0, k - 3), before: before, live: false, find: function () {}, elapsed: function () { return 0; } });
          if (beatProblem(ctx, ui.app.cue)) return n + 'の' + beatProblem(ctx, ui.app.cue);
          if (beat !== 'open') continue;
          // 掛け声の長さで「素質は…」の場所が変わると、開く前に当たり外れが分かる
          var left = ctx.root.querySelector('.stage-sub').getBoundingClientRect().left;
          if (at !== undefined && left !== at) return '「素質は…」の場所が、掛け声で変わる';
          at = left;
        }
      }
      return true;
    } finally {
      ui.view = original;
    }
  }));
})();
