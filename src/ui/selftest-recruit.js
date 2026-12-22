// 勧誘の画面の自己テスト。検査用の1枚 dist/index.test.html にだけ入る。
(function () {
  'use strict';
  var ui = globalThis.Dopa.ui;
  var kit = ui.selfTestKit;

  function test(name, fn) {
    ui.registerSelfTest('勧誘：' + name, fn, { screen: 'recruit' });
  }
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
    if (ctx.params.preset === 'picked') return n === v.recruit.pick || n + '人しか選んでいない';
    if (n !== 0) return n + '人を選んでいる';
    if (ctx.params.preset === 'warned') {
      if (v.year !== 2 || v.history[0].qualifier.passed) return '前の年に予選会で落ちた2年目でない';
      return ctx.root.textContent.indexOf('次に予選会で落ちたら解任') >= 0 || '解任の知らせがない';
    }
    if (ctx.params.preset === 'members') {
      if (opened !== 1) return '能力を開いた部員が ' + opened + ' 人';
      var end = globalThis.scrollY + globalThis.innerHeight;
      return end >= document.documentElement.scrollHeight - 1 || '下まで送っていない: ' + end;
    }
    return opened === 0 || '能力が開いている';
  });

  test('主ボタンの文言と、押せるかどうか', function (ctx) {
    var v = ui.view();
    var left = v.recruit.pick - picked(ctx).split(',').filter(Boolean).length;
    var problem = kit.primaryProblem(ctx, left ? 'あと' + left + '人選ぶ' : 'この' + v.recruit.pick + '人を迎える');
    return problem || kit.primary(ctx).disabled === left > 0 || '押せるかどうかが違う';
  });

  // 札の中の文字がちょうどこれだけ＝候補の総合・能力・噂のずれを出していない
  test('候補の札は、名前・得意・★・噂の言葉だけ', function (ctx) {
    var want = ui.view().recruit.candidates.map(function (c) {
      return c.name + '得意 ' + c.specialty.label + '★'.repeat(c.stars) + '☆'.repeat(c.starsMax - c.stars) + '噂は「' + c.starsLabel + '」';
    }).join('／');
    var got = kit.texts(ctx, '.candidate').join('／');
    return got === want || '違う: ' + got;
  });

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

  test('いまの部員は、学年・名前・得意・総合だけ。押すと5つの能力が開き、もう一度で閉じる', fresh(function (ctx) {
    var members = ui.view().members;
    var rows = kit.texts(ctx, '.member');
    var want = members.map(function (m) { return m.grade + '年' + m.name + m.specialty.label + m.rank + ' ' + m.total; });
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

  test('いちばん下まで送ると、部員の一覧が主ボタンに隠れない', kit.restoring(function (ctx) {
    globalThis.scrollTo(0, document.documentElement.scrollHeight);
    var end = ctx.root.querySelector('.body').lastChild.getBoundingClientRect().bottom;
    var foot = ctx.root.querySelector('.foot').getBoundingClientRect();
    if (end > foot.top + 1) return '一覧の下端 ' + end + ' がボタンの帯 ' + foot.top + ' に隠れる';
    return Math.abs(foot.bottom - globalThis.innerHeight) <= 1 || 'ボタンの帯が下に付いていない';
  }));
})();
