// 名鑑と記録の画面の自己テスト。検査用の1枚 dist/index.test.html にだけ入る。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var kit = ui.selfTestKit;

  function test(name, fn) {
    ui.registerSelfTest('名鑑と記録：' + name, fn, { screen: 'records' });
  }

  // いま出ている画面が kept（ProfileView の形）のとおりか。違えば理由、合っていれば ''
  function problem(ctx, kept) {
    var want = {
      '.total': ['名門度' + kept.prestige + '（100まで）', '総合の最高順位' + (kept.bestRank === null ? '—' : kept.bestRank + '位'), '務めた契約' + kept.contracts + '回', '優勝' + kept.wins + '回'].join('｜'),
      '.section-records li': kept.sections.map(function (s) {
        return s.name + ui.time(s.time) + (s.holder ? s.holder.name + s.holder.school : '前からの大会記録');
      }).join('｜'),
      '.card h2': '区間の記録｜卒業生の名鑑（' + kept.alumni.length + '人）',
      '.alumni-max': kept.alumniMax + '人まで。超えると古い順に消える',
      '.grads li': kept.alumni.map(function (m) {
        return m.name + '得意 ' + m.specialty.label + '総合 ' + m.rank + ' ' + m.total + m.school.name + (m.mode === 'easy' ? '接待' : '') + '区間賞' +
          m.prizes.map(function (x) { return x.year + '年目の' + x.section + '区' + (x.isRecord ? '区間新' : ''); }).join('');
      }).join('｜'),
      '[data-key="alumni"]': kept.alumni.length ? '卒業生の名鑑（' + kept.alumni.length + '人）を見る' : '',
      '.no-alumni': kept.alumni.length ? '' : 'なし区間賞を取った部員が、卒業すると入る',
    };
    for (var selector in want) {
      var got = kit.texts(ctx, selector).join('｜');
      if (got !== want[selector]) return selector + ' が「' + got + '」（「' + want[selector] + '」のはず）';
    }
    var colors = kit.all(ctx, '.grads .sash').map(function (n) { return n.getAttribute('data-sash'); }).join();
    if (colors !== kept.alumni.map(function (m) { return m.school.color; }).join()) return '襷の色が違う: ' + colors;
    return kit.primaryProblem(ctx, 'タイトルへ') || kit.layoutProblem(ctx) || kit.alumnusProblem(ctx) || endProblem(ctx);
  }

  // いちばん下まで送ると、最後の札が主ボタンに隠れないか
  function endProblem(ctx) {
    var y = globalThis.scrollY;
    globalThis.scrollTo(0, document.documentElement.scrollHeight);
    var cards = kit.all(ctx, '.card');
    var bottom = cards[cards.length - 1].getBoundingClientRect().bottom;
    var foot = ctx.root.querySelector('.foot').getBoundingClientRect().top;
    globalThis.scrollTo(0, y);
    return bottom <= foot + 1 ? '' : '最後の札が主ボタンに隠れる';
  }

  test('見本の条件', function (ctx) {
    var kept = Dopa.save.profileView(ui.app.profile);
    if (kit.sampleProblem(ctx)) return kit.sampleProblem(ctx);
    var contracts = !ctx.params.preset && ctx.params.seed !== null ? 1 : kit.sampleOf('records', ctx.params.preset).seeds.length;
    if (kept.contracts !== contracts) return '務めた契約が ' + kept.contracts + ' 回（' + contracts + ' のはず）';
    return ctx.params.preset !== 'end' || kit.scrolledToEnd() || '下まで送っていない';
  });

  test('画面の文字が profileView のとおり', function (ctx) {
    return problem(ctx, ui.profileView()) || true;
  });

  test('開いた直後に、名鑑へ送るボタンが見える。押すと、名鑑の見出しが見える所まで送り、画面は変わらない', kit.restoring(function (ctx) {
    globalThis.scrollTo(0, 0);
    var button = ctx.root.querySelector('[data-key="alumni"]');
    if (!button) return !ui.profileView().alumni.length || 'ボタンがない';
    var foot = ctx.root.querySelector('.foot').getBoundingClientRect().top;
    if (button.getBoundingClientRect().bottom > foot) return 'ボタンが、送らないと見えない';
    var before = ctx.root.textContent;
    button.click();
    var h2 = kit.all(ctx, '.card h2')[1].getBoundingClientRect();
    if (h2.top < 0 || h2.bottom > foot) return '名鑑の見出しが見えない: ' + h2.top;
    return (ctx.root.contains(button) && ctx.root.textContent === before) || '画面が変わった';
  }));

  var TWO = {
    what: '続けて終えた2つの契約のどちらにも、名鑑に入る卒業生がいる', seeds: [3, 8],
    want: function (v, before, kept) { return v.contract.alumni.length > 0 && kept.alumni.length > v.contract.alumni.length; },
  };
  test('名鑑は新しい順で、終えたばかりの契約の卒業生が上に入っている', kit.restoring(function (ctx) {
    ui.sample.find(TWO);
    ui.show('contract');
    var entered = kit.texts(ctx, '.grad-name');
    kit.primary(ctx).click();
    ctx.root.querySelector('[data-key="records"]').click();
    var got = kit.texts(ctx, '.grad-name');
    if (ui.app.screen !== 'records' || !entered.length || got.length <= entered.length) return '卒業生が ' + entered.length + ' 人 → 名鑑は ' + got.length + ' 人';
    if (ui.longName.on()) return true; // 名前は画面ごとに差し替わるので、人数だけを見る
    return got.slice(0, entered.length).sort().join() === entered.sort().join() || '名鑑の上が ' + got.join('、');
  }));

  // まず出ない、いちばん長い文字と、襷の6色と、接待を、ProfileView の写しで描く（profile には触らない）
  test('文字がいちばん長くても崩れない。接待の卒業生には「接待」が付く', kit.restoring(function (ctx) {
    var original = ui.profileView;
    ui.sample.find(kit.sampleOf('records', 'end'));
    var kept = ui.longName.applyProfile(Dopa.save.profileView(ui.app.profile));
    var colors = Dopa.config.school.colors;
    Object.assign(kept, { prestige: 100, contracts: 9999, wins: 9999, bestRank: 16 });
    kept.sections.forEach(function (s, i) {
      s.time = 4 * 3600 - 1;
      s.holder = { name: kept.alumni[i].name, school: ui.longName.school };
    });
    kept.alumni.forEach(function (m, i) {
      Object.assign(m, { total: 100, rank: 'S', specialty: { key: 'stamina', label: 'スタミナ' }, mode: i % 2 ? 'easy' : 'normal' });
      m.school.color = colors[i % colors.length].key;
      m.prizes = [1, 2, 3, 4].map(function (year) { return { year: year, section: 8, time: 1, isRecord: true }; });
    });
    ui.profileView = function () { return kept; };
    try {
      ui.show('records');
      return problem(ctx, kept) || true;
    } finally {
      ui.profileView = original;
    }
  }));

  test('?name=long のとき、部員と大学の名前がどれもいちばん長い見本', function (ctx) {
    if (!ui.longName.on()) return { ok: true, detail: '付いていない' };
    var short = kit.texts(ctx, '[data-name]').filter(function (t) { return t !== ui.longName.school && t.length !== 7; });
    return short.length ? short.join('、') : true;
  });
})();
