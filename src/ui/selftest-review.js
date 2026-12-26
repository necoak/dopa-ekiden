// 契約更新の画面の自己テスト。検査用の1枚 dist/index.test.html にだけ入る。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var kit = ui.selfTestKit;

  function test(name, fn) {
    ui.registerSelfTest('契約更新：' + name, fn, { screen: 'review' });
  }
  function one(ctx, selector) {
    return kit.texts(ctx, selector).join('｜');
  }
  var SEEDED = ['seeded', 'top3', 'won'];
  function family(name) { return name.split(' ')[0]; }

  // 見通しの1行
  function aheadText(v) {
    var r = v.review;
    if (!r.next) return '';
    if (r.next.year === v.years) return '来年が、監督の最後の年';
    if (SEEDED.indexOf(r.result) >= 0) return '来年はシード権で、予選会なし';
    return { free: '来年、予選会に落ちても続投', spare: '来年落ちたら、評判を20使って続投', must: '来年、予選会に落ちたら解任' }[v.stake.key];
  }

  // いま出ている画面が view のとおりで、1画面に収まるか。違えば理由、合っていれば ''
  function problem(ctx) {
    var v = ui.view();
    var r = v.review;
    var cue = ui.app.cue;
    var out = r.verdict === 'dismissed';
    var p = r.reputation;
    var b = r.budget;
    var want = {
      '.head': '契約更新' + v.year + '年目の終わり',
      '.renewal': out ? '解任' + v.failStreak + '年続けて、予選会で落選' + v.year + '年間、おつかれさまでした'
        : '続投' + (r.result === 'failed' ? '予選会で落選' : '総合' + r.rank + '位　' + { ran: 'シード権に届かず', seeded: 'シード権', top3: 'シード権', won: '優勝' }[r.result]) + (r.verdict === 'spared' ? '評判を20使って、首がつながった' : ''),
      '.rep-line': '評判' + p.before + ' → ' + p.after + (p.delta > 0 ? '+' + p.delta : p.delta < 0 ? '−' + -p.delta : '±0') + (out ? '次の監督へ残る' : r.verdict === 'spared' ? 'うち 続投に−20' : ''),
      '.fund-line': out ? '' : '来年の予算' + b.income + '万円' + (v.money.amount ? '＋残り ' + v.money.amount + '万円' : ''),
      '.fund-items li': out ? '' : b.items.map(function (x) {
        return x.label + x.amount + (x.key !== 'sponsor' ? '' : (b.sponsors.before === b.sponsors.after ? '' : b.sponsors.before + ' → ') + b.sponsors.after + '社');
      }).join('｜'),
      '.next-year h2': out ? '' : '監督 ' + (v.year + 1) + '年目へ最長' + v.years + '年',
      '.leaves li': out ? '' : r.next.leaves.map(function (l) { return family(l.name) + (r.result === 'failed' ? '' : l.section === null ? '控え' : l.section + '区'); }).join('｜'),
      '.ahead': aheadText(v),
    };
    for (var selector in want) {
      if (one(ctx, selector) !== want[selector]) return selector + ' が「' + one(ctx, selector) + '」（「' + want[selector] + '」のはず）';
    }
    if (!out && b.items.reduce(function (n, x) { return n + x.amount; }, 0) !== b.income) return '内訳の合計が、予算と違う';
    if (ctx.root.getAttribute('data-beat') !== (cue ? 'rise' : null)) return 'data-beat が ' + ctx.root.getAttribute('data-beat');
    if (!cue && (ctx.root.hasAttribute('data-live') || ctx.root.hasAttribute('aria-busy'))) return '演出の印が残っている';
    return (cue && cue.live ? '' : barProblem(ctx, p)) || ui.fitProblems(ctx.root)[0] || kit.primaryProblem(ctx, cue ? ui.motion.skipLabel : out ? '監督のまとめへ' : '来年の春へ') || kit.layoutProblem(ctx) || overlapProblem(ctx);
  }

  // 棒：塗った所の右端が、前とあとの大きいほうの割合（0〜100）
  function barProblem(ctx, p) {
    var bar = ctx.root.querySelector('.rep-bar').getBoundingClientRect();
    var kept = ctx.root.querySelector('.rep-kept').getBoundingClientRect();
    var moved = ctx.root.querySelector('.rep-moved').getBoundingClientRect();
    var inner = bar.width - 2; // 左右の枠
    var bad = Math.abs(kept.width - inner * Math.min(p.before, p.after) / 100) > 1 || Math.abs(moved.width - inner * Math.abs(p.delta) / 100) > 1 || Math.abs(moved.left - kept.right) > 1;
    return bad ? '評判の棒が、' + p.before + ' → ' + p.after + ' の長さでない' : '';
  }

  // 札どうしが重ならず、いちばん下の札が主ボタンに隠れない
  function overlapProblem(ctx) {
    var foot = ctx.root.querySelector('.foot').getBoundingClientRect().top;
    var boxes = kit.all(ctx, '.body > *').map(function (n) { return n.getBoundingClientRect(); });
    for (var i = 0; i < boxes.length; i++) {
      if (boxes[i].bottom > (i + 1 < boxes.length ? boxes[i + 1].top : foot) + 1) return (i + 1) + 'つめの札が、下と重なる';
    }
    return '';
  }

  test('見本の条件', function (ctx) {
    return kit.sampleProblem(ctx) || true;
  });

  test('画面の文字と評判の棒が view のとおりで、送らずに収まる', function (ctx) {
    return problem(ctx) || true;
  });

  // 更新の画面に着く所を順に開き、押して、次の画面で合うか（書き方は samples.js）
  function sample(preset) { return kit.sampleOf('review', preset); }
  var FAILED = { what: '予選会に落ちたが、続投', seed: 2, until: function (v) { return v.phase === 'review'; }, want: function (v) { return v.review.result === 'failed' && v.review.verdict === 'renewed'; } };

  // 押す前の更新の画面 before の数が、次の春の数と合うか
  function springProblem(before) {
    var v = ui.view();
    var r = before.review;
    var left = r.next.leaves.map(function (l) { return l.memberId; });
    if (ui.app.screen !== 'recruit' || v.year !== r.next.year) return '次が ' + ui.app.screen + ' の ' + v.year + '年目';
    if (v.prestige !== r.reputation.after) return '評判が ' + v.prestige + '（' + r.reputation.after + ' のはず）';
    if (v.money.amount !== before.money.amount + r.budget.income || v.money.sponsors !== r.budget.sponsors.after) return '部費が ' + v.money.amount + '、スポンサーが ' + v.money.sponsors + '社';
    if (v.stake.key !== before.stake.key) return '見通しが ' + before.stake.key + ' → ' + v.stake.key;
    if (v.exempt !== (SEEDED.indexOf(r.result) >= 0)) return 'シード権が違う';
    return v.members.some(function (m) { return left.indexOf(m.id) >= 0; }) ? '抜けるはずの4年生が残っている' : '';
  }

  test('主ボタンで翌年の春へ。評判・部費・スポンサー・見通しが、この画面のとおりで、抜ける4年生がいない。解任なら監督のまとめへ', kit.restoring(function (ctx) {
    var paths = [sample(null), FAILED, sample('spared'), sample('won')];
    for (var i = 0; i < paths.length; i++) {
      ui.sample.find(paths[i]);
      ui.show('review');
      if (problem(ctx)) return paths[i].what + '：' + problem(ctx);
      var before = ui.view();
      kit.primary(ctx).click();
      var bad = springProblem(before) || kit.hudProblem(ctx);
      if (bad) return paths[i].what + '：' + bad;
    }
    ui.sample.find(sample('dismissed'));
    ui.show('review');
    if (problem(ctx)) return '解任：' + problem(ctx);
    var last = ui.view().review.reputation.after;
    kit.primary(ctx).click();
    if (ui.app.screen !== 'contract' || ui.view().contract.ending !== 'dismissed') return '解任のあとが ' + ui.app.screen;
    return ui.view().contract.prestige.after === last || '解任のあとの評判が違う';
  }));

  // 1つの契約を、押すだけで1年目の春から10年目の終わりまで。更新の画面は9回で、10年目は通らない
  test('10年を通して、毎年の終わりに1回ずつ出て、次の春と数が合う。10年目は通らずに、まとめへ', kit.restoring(function (ctx) {
    ui.sample.reach({ seed: 1, until: function (v) { return v.phase === 'review'; } });
    var years = [];
    while (ui.view().phase === 'review') {
      ui.show('review');
      if (problem(ctx)) return ui.view().year + '年目：' + problem(ctx);
      years.push(ui.view().year);
      var before = ui.view();
      kit.primary(ctx).click();
      if (springProblem(before)) return before.year + '年目：' + springProblem(before);
      var action;
      while (ui.view().phase !== 'review' && (action = Dopa.sim.choose(ui.app.state, AI))) ui.step(action);
    }
    if (ui.view().phase !== 'contract' || ui.view().contract.ending === 'dismissed') return '最後が ' + ui.view().phase;
    return years.join() === '1,2,3,4,5,6,7,8,9' || '更新の画面が出た年が ' + years.join();
  }));

  // ---- 演出（motion.js） ----

  var AI = { recruit: 'total', place: 'random', menu: 'advised', lineup: 'fit', call: 'none' };
  // 結果の画面から、更新の画面へ進むところ
  var PRESS = { what: '結果から更新へ進むと、評判が動く', seed: 1, press: true, until: function (v) { return v.phase === 'result'; }, want: function (v) { return v.phase === 'review' && v.review.reputation.delta !== 0; } };

  test('演出：棒の動きは0.8秒まで。1回で終わり、ボタンも札も動かない', kit.restoring(function (ctx) {
    var ms = ui.motion.ms.review;
    if (Object.keys(ms).join() !== 'rise' || ms.rise > 800) return '段の長さが ' + JSON.stringify(ms);
    ui.sample.find(PRESS);
    ui.motion.start(ui.view(), ui.step({ type: 'next' }));
    if (problem(ctx)) return '途中：' + problem(ctx);
    var bad = kit.liveProblem(ctx, ms.rise);
    if (bad) return bad;
    function places() { return kit.all(ctx, '.body > *, [data-primary]').map(function (n) { return Math.round(n.getBoundingClientRect().top); }).join(); }
    var from = places();
    ui.motion.finish();
    return problem(ctx) || places() === from || '動いた: ' + from + ' → ' + places();
  }));

  test('演出：待っても、途中で止めても、最後の見た目は演出がないときと同じ', kit.withMs('review', 40, function (ctx) {
    return [true, false].reduce(function (chain, wait) {
      return chain.then(function (bad) {
        if (bad !== true) return bad;
        ui.sample.find(PRESS);
        return kit.playThrough(ctx, 'review', AI, 'rise', wait).then(function (why) { return why || true; });
      });
    }, Promise.resolve(true));
  }));

  // まず出ない、いちばん長い文字を、view の写しで描く（state には触らない）
  test('文字がいちばん長くても、送らずに収まる。見通しの言い方は、どれも出る', kit.restoring(function (ctx) {
    var original = ui.view;
    ui.sample.find(sample(null));
    var base = original();
    if (!ui.longName.on()) base = ui.longName.apply(base);
    var seen = {};
    try {
      for (var i = 0; i < 24; i++) {
        var v = JSON.parse(JSON.stringify(base));
        var r = v.review;
        r.result = ['failed', 'ran', 'seeded', 'top3', 'won', 'ran'][i % 6];
        r.verdict = i % 6 ? 'renewed' : i % 12 ? 'spared' : 'renewed';
        r.rank = r.result === 'failed' ? null : r.result === 'won' ? 1 : 16;
        r.reputation = [{ before: 100, delta: 0, after: 100 }, { before: 100, delta: -28, after: 72 }, { before: 0, delta: 12, after: 12 }][i % 3];
        v.year = i % 8 ? 8 : 9;
        r.next.year = v.year + 1;
        r.next.left = v.years - v.year;
        r.next.leaves.forEach(function (l, n) { l.section = r.result === 'failed' || n === i % 4 ? null : 8; });
        v.stake.key = ['free', 'spare', 'must'][(i + (i >> 2)) % 3];
        v.money.amount = 999;
        v.school.name = ui.longName.school;
        r.budget.sponsors = { before: 4, after: i % 2 ? 5 : 4, max: 5 };
        r.budget.items.forEach(function (x) { x.amount = 100; });
        r.budget.income = 400;
        ui.view = function () { return v; };
        ui.show('review');
        if (problem(ctx)) return (i + 1) + '：' + problem(ctx);
        seen[one(ctx, '.ahead')] = true;
        Object.assign(r, { verdict: 'dismissed', budget: null, next: null, result: 'failed', rank: null });
        Object.assign(v, { stake: null, failStreak: 2 });
        ui.show('review');
        if (problem(ctx)) return (i + 1) + 'の解任：' + problem(ctx);
      }
      return Object.keys(seen).length === 5 || '見通しの言い方が ' + Object.keys(seen).join('／');
    } finally {
      ui.view = original;
    }
  }));
})();
