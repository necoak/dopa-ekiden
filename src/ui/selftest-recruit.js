// 勧誘の画面の自己テスト。検査用の1枚 dist/index.test.html にだけ入る。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var kit = ui.selfTestKit;

  function test(name, fn) {
    ui.registerSelfTest('勧誘：' + name, fn, { screen: 'recruit' });
  }

  // 型と伸び方に替えたので、前の見せ方の字は、どの画面にも（読み上げの文にも）残さない
  ui.registerSelfTest('★・噂・得意の字がない', function (ctx) {
    var labels = kit.all(ctx, '[aria-label]').map(function (n) { return n.getAttribute('aria-label'); });
    var hit = (ctx.root.textContent + labels.join('')).match(/.{0,8}(?:[★☆]|噂|得意).{0,8}/);
    return !hit || '残っている: ' + hit[0];
  });
  function cards(ctx) {
    return kit.all(ctx, '.candidate');
  }
  function picked(ctx) {
    return cards(ctx).map(function (b, i) { return b.getAttribute('aria-pressed') === 'true' ? i : -1; }).filter(function (i) { return i >= 0; }).join();
  }
  // まっさらな状態から始める
  function fresh(fn) {
    return kit.restoring(function (ctx) {
      ui.show('recruit');
      return fn(ctx);
    });
  }

  test('上の帯が view のとおり', function (ctx) {
    return kit.hudProblem(ctx) || true;
  });

  test('見本の条件', function (ctx) {
    var v = ui.view();
    var n = picked(ctx).split(',').filter(Boolean).length;
    var opened = kit.all(ctx, '.member .abilities').length;
    if (kit.sampleProblem(ctx)) return kit.sampleProblem(ctx);
    if (ctx.params.preset === 'picked') return n === v.recruit.pick || n + '人しか選んでいない';
    if (n !== 0) return n + '人を選んでいる';
    if (ctx.params.preset === 'openings' && !kit.all(ctx, '.openings').length) return '空く区間の行がない';
    if (ctx.params.preset === 'warned') {
      return ctx.root.textContent.indexOf('次に予選会で落ちたら解任') >= 0 || '解任の知らせがない';
    }
    if (ctx.params.preset === 'members') {
      if (opened !== 1) return '能力を開いた部員が ' + opened + ' 人';
      var end = globalThis.scrollY + globalThis.innerHeight;
      return end >= document.documentElement.scrollHeight - 1 || '下まで送っていない: ' + end;
    }
    return opened === 0 || '能力が開いている';
  });

  var UNSAVED = 'この端末では保存できません。遊べますが、閉じると消えます';

  test('保存できなかった知らせは、書けなかったときだけ、候補より上に出る', function (ctx) {
    var got = kit.texts(ctx, '.notice').join('｜');
    if (got !== (ctx.params.preset === 'unsaved' ? UNSAVED : '')) return '知らせが「' + got + '」';
    var notice = ctx.root.querySelector('.notice');
    return !notice || notice.getBoundingClientRect().bottom <= cards(ctx)[0].getBoundingClientRect().top || '候補より上にない';
  });

  test('下の「タイトルへ」：書けたときだけ保存の一言が付く。押すとタイトルに戻り、「続きから」で同じ勧誘に戻れる', kit.restoring(function (ctx) {
    var original = ui.store.save;
    try {
      for (var i = 0; i < 2; i++) {
        var ok = i === 0;
        ui.store.save = function () { return ok; };
        ui.begin({ seed: 1, mode: 'normal', school: Dopa.engine.suggestSchool(1) });
        ui.showState();
        var state = ui.app.state;
        var button = ctx.root.querySelector('[data-key="title"]');
        var note = kit.texts(ctx, '#note-title').join();
        if (button.textContent !== 'タイトルへ' || note !== (ok ? 'この年の春まで保存しました。途中で閉じても、ここから続けられます' : '')) return button.textContent + '：' + note;
        if (kit.texts(ctx, '.notice').join() !== (ok ? '' : UNSAVED)) return '保存できない知らせが違う';
        if (button.getBoundingClientRect().top < ctx.root.querySelector('.members').getBoundingClientRect().bottom) return 'いまの部員より上にある';
        button.click();
        if (ui.app.screen !== 'title') return 'タイトルに戻らない';
        kit.primary(ctx).click();
        if (ui.app.screen !== 'recruit' || ui.app.state !== state) return '同じ勧誘に戻らない';
      }
      return true;
    } finally {
      ui.store.save = original;
    }
  }));

  test('主ボタンの文言と、押せるかどうか', function (ctx) {
    var v = ui.view();
    var left = v.recruit.pick - picked(ctx).split(',').filter(Boolean).length;
    var problem = kit.primaryProblem(ctx, left ? 'あと' + left + '人選ぶ' : 'この' + v.recruit.pick + '人を迎える');
    return problem || kit.primary(ctx).disabled === left > 0 || '押せるかどうかが違う';
  });

  // 札の中の文字がちょうどこれだけ＝候補の5つの能力も、どれがよいかの判定も出していない
  test('候補の札は、名前・伸び方・総合・型（高い能力）だけ。view の順のまま', function (ctx) {
    var list = ui.view().recruit.candidates;
    var want = list.map(function (c) { return c.name + c.pace.label + c.rank + ' ' + c.total + kit.typeLine(c.type); }).join('／');
    var got = kit.texts(ctx, '.candidate').join('／');
    if (got !== want) return '違う: ' + got;
    var keys = cards(ctx).map(function (b) { return b.getAttribute('data-key'); }).join();
    return keys === list.map(function (c, i) { return 'candidate-' + i; }).join() || '順が違う: ' + keys;
  });

  test('札の型と伸び方の字は、総合より小さくも細くもない。伸び方は、形も1つずつ違う', function (ctx) {
    var shapes = {};
    for (var i = 0; i < cards(ctx).length; i++) {
      var card = cards(ctx)[i];
      var total = getComputedStyle(card.querySelector('.rank strong'));
      var number = getComputedStyle(card.querySelector('.rank'));
      var pace = card.querySelector('.pace');
      var weak = [pace, card.querySelector('.candidate-type strong')].filter(function (n) {
        var cs = getComputedStyle(n);
        return [total, number].some(function (t) { return parseFloat(cs.fontSize) < parseFloat(t.fontSize) || Number(cs.fontWeight) < Number(t.fontWeight); });
      });
      if (weak.length) return '「' + weak[0].textContent + '」が総合より目立たない';
      shapes[pace.textContent] = getComputedStyle(pace, '::before').clipPath;
    }
    var list = Object.keys(shapes).map(function (k) { return shapes[k]; });
    return list.every(function (x, n) { return x.indexOf('polygon') === 0 && list.indexOf(x) === n; }) || '形が同じ: ' + JSON.stringify(shapes);
  });

  test('伸び方の説明は、候補にいる伸び方を1行ずつ、view の文のまま。ほかの所には出ない', function (ctx) {
    var want = [];
    ui.view().recruit.candidates.forEach(function (c) {
      if (want.indexOf(c.pace.label + c.pace.note) < 0) want.push(c.pace.label + c.pace.note);
    });
    var got = kit.texts(ctx, '.pace-notes li');
    if (got.slice().sort().join('／') !== want.sort().join('／')) return '違う: ' + got.join('／');
    var twice = kit.texts(ctx, '.pace-note').filter(function (t) { return ctx.root.textContent.split(t).length !== 2; });
    return !twice.length || '2か所にある: ' + twice[0];
  });

  function openingsText(list) {
    return list && list.length ? '空く区間：' + list.map(function (o) { return kit.typeLine({ label: o.name, abilities: o.abilities }); }).join('・') : '';
  }
  test('空く区間は view のとおり。ないとき（null・[]）は、行も空きも出ない', kit.restoring(function (ctx) {
    var original = ui.view;
    var v = original();
    var got = kit.texts(ctx, '.openings').join('｜');
    if (got !== openingsText(v.recruit.openings)) return '違う: ' + got;
    if (kit.all(ctx, '.openings').length && ctx.root.querySelector('.openings').getBoundingClientRect().bottom > cards(ctx)[0].getBoundingClientRect().top) return '候補より上にない';
    var copy = JSON.parse(JSON.stringify(v));
    ui.view = function () { return copy; };
    try {
      var last = Dopa.race.viewSections().slice(-1)[0];
      var row = { section: last.no, name: last.name, abilities: last.abilities };
      var tops = [null, [], [row]].map(function (list) {
        copy.recruit.openings = list;
        ui.show('recruit');
        if (kit.texts(ctx, '.openings').join('｜') !== openingsText(list)) throw new Error('違う: ' + kit.texts(ctx, '.openings').join('｜'));
        return ctx.root.querySelector('.pace-notes').getBoundingClientRect().top - ctx.root.querySelector('.lead h2').getBoundingClientRect().bottom;
      });
      var margin = parseFloat(getComputedStyle(ctx.root.querySelector('.pace-notes')).marginTop);
      if (Math.abs(tops[0] - margin) > 0.5 || Math.abs(tops[1] - margin) > 0.5) return 'ないのに空きがある: ' + tops.join();
      return tops[2] > tops[0] || '1つのときに出ない';
    } finally {
      ui.view = original;
    }
  }));

  test('押すと選び、もう一度で外れ、そろったら4人目は入らない', fresh(function (ctx) {
    var max = ui.view().recruit.pick;
    var seen = [];
    [5, 0, 5, 1, 2, 3].forEach(function (i) { // 5を選んで外し、0・1・2を選び、3は入らない
      cards(ctx)[i].click();
      seen.push(picked(ctx) + ' ' + kit.primary(ctx).textContent);
    });
    var want = ['5 あと2人選ぶ', '0,5 あと1人選ぶ', '0 あと2人選ぶ', '0,1 あと1人選ぶ', '0,1,2 この3人を迎える', '0,1,2 この3人を迎える'];
    return max !== 3 || seen.join('／') === want.join('／') || seen.join('／');
  }));

  test('迎えると、選んだ3人が入部して練習の画面になる', fresh(function (ctx) {
    var names = ui.view().recruit.candidates.map(function (c) { return c.id; });
    [4, 1, 3].forEach(function (i) { cards(ctx)[i].click(); });
    kit.primary(ctx).click();
    var joined = ui.view().members.filter(function (m) { return m.isNew; }).map(function (m) { return m.id; }).sort().join();
    if (joined !== [names[1], names[3], names[4]].sort().join()) return '入部した部員が違う: ' + joined;
    return ui.app.screen === 'train' || '画面が ' + ui.app.screen;
  }));

  test('いまの部員は、学年・名前・型・総合だけ。押すと5つの能力が開き、もう一度で閉じる', fresh(function (ctx) {
    var members = ui.view().members;
    var rows = kit.texts(ctx, '.member');
    var want = members.map(function (m) { return m.grade + '年' + m.name + m.type.label + m.rank + ' ' + m.total; });
    if (rows.join('／') !== want.join('／')) return '一覧が違う: ' + rows.join('／');
    kit.all(ctx, '.member-row')[2].click();
    kit.all(ctx, '.member-row')[0].click();
    var opened = kit.texts(ctx, '.member .abilities').join('／');
    var abilities = [members[0], members[2]].map(function (m) { return m.abilities.map(function (a) { return a.label + a.rank + ' ' + a.value; }).join(''); }).join('／');
    if (opened !== abilities) return '開いた能力が違う: ' + opened;
    kit.all(ctx, '.member-row')[2].click();
    kit.all(ctx, '.member-row')[0].click();
    return kit.all(ctx, '.member .abilities').length === 0 || '閉じない';
  }));

  // まず出ない、いちばん長い文字を、view の写しで描く（state には触らない）
  test('名前・型・空く区間がいちばん長くても、候補の札と一覧が崩れない', kit.restoring(function (ctx) {
    var original = ui.view;
    var v = JSON.parse(JSON.stringify(original()));
    if (!ui.longName.on()) v = ui.longName.apply(v);
    var open = {};
    var paces = ['early', 'normal', 'late'].map(function (key) { return Dopa.member.viewPace(key); });
    v.recruit.candidates.forEach(function (c, i) { Object.assign(c, { type: kit.longTypeLine, pace: paces[i % paces.length], total: 100, rank: 'S' }); });
    v.recruit.openings = Dopa.race.viewSections().map(function (s) { return { section: s.no, name: s.name, abilities: s.abilities }; }).filter(function (s) { return s.abilities.length > 1; }).slice(0, v.recruit.pick);
    v.members.forEach(function (m, i) {
      Object.assign(m, { total: 100, rank: 'S' });
      if (i % 2) m.type = kit.longType; // 短い名前と混ざっても、列がそろう
      open[m.id] = i < 2;
    });
    try {
      ui.view = function () { return v; };
      ui.show('recruit', { open: open });
      var lefts = kit.all(ctx, '.member-cols, .member-row').map(function (r) { return Math.round(r.children[2].getBoundingClientRect().left); });
      if (lefts.some(function (x) { return x !== lefts[0]; })) return '型の列がそろわない: ' + lefts.join();
      return kit.layoutProblem(ctx) || true;
    } finally {
      ui.view = original;
    }
  }));

  test('いちばん下まで送ると、部員の一覧と「タイトルへ」が主ボタンに隠れない', kit.restoring(function (ctx) {
    globalThis.scrollTo(0, document.documentElement.scrollHeight);
    var end = ctx.root.querySelector('.body').lastChild.getBoundingClientRect().bottom;
    var foot = ctx.root.querySelector('.foot').getBoundingClientRect();
    if (end > foot.top + 1) return '一覧の下端 ' + end + ' がボタンの帯 ' + foot.top + ' に隠れる';
    return Math.abs(foot.bottom - globalThis.innerHeight) <= 1 || 'ボタンの帯が下に付いていない';
  }));
})();
