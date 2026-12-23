// 大会の結果の画面の自己テスト。検査用の1枚 dist/index.test.html にだけ入る。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var kit = ui.selfTestKit;

  function test(name, fn) {
    ui.registerSelfTest('結果：' + name, fn, { screen: 'result' });
  }
  function one(ctx, selector) {
    return kit.texts(ctx, selector).join('｜');
  }

  // 悔いの1区間の文（企画書6節の例、docs/backlog.md T-205 の2の形）
  function regretText(v) {
    var g = v.result.regret;
    if (!g) return 'これ以上の並びはなかった';
    var name = function (no) { return v.race.sections[no - 1].name; };
    var head = g.kind === 'swap' ? name(g.a.section) + 'と' + name(g.b.section) + 'が逆なら、' : name(g.a.section) + 'が' + g.b.name + 'なら、';
    if (g.rank === v.result.rank) return head + ui.span(g.gainSec) + '速い（順位は同じ' + g.rank + '位）';
    return head + ui.span(g.gainSec) + '速くて' + g.rank + '位' + (g.reach === 'win' ? '＝総合優勝' : g.reach === 'seed' ? '＝シード権' : '');
  }

  // いま出ている画面が view のとおりか（演出の前の半分は、悔いの札にまだ何もない）。違えば理由、合っていれば ''
  function problem(ctx) {
    var v = ui.view();
    var cue = ui.app.cue;
    var waiting = !!cue && cue.step === 0;
    var r = v.result;
    var g = r.regret;
    var legs = v.race.legs;
    var name = function (no) { return v.race.sections[no - 1].name; };
    var want = {
      '.verdict': r.won ? '総合優勝' : r.seeded ? 'シード権獲得' : 'シード権を逃した',
      '.outcome-rank': '総合' + r.rank + '位',
      '.new-best': r.newBestRank ? '最高順位を更新' : '',
      '.outcome-leg': [
        '往路' + legs.out.rank + '位' + (legs.out.won ? '往路優勝' : ''),
        '復路' + legs.back.rank + '位' + (legs.back.won ? '復路優勝' : ''),
        '合計' + ui.time(r.total),
      ].join('｜'),
      '.regret-text, .regret-none': waiting ? '' : regretText(v),
      '.regret-who li': waiting ? '\u00a0｜\u00a0' : !g ? '' : name(g.a.section) + g.a.name + '→' + g.b.name + (g.kind === 'swap' ? '｜' + name(g.b.section) + g.b.name + '→' + g.a.name : ''),
      '.log-row': v.race.runs.map(function (x) {
        var call = v.race.calls.filter(function (c) { return c.key === x.call; })[0];
        return name(x.section) + x.name + ui.time(x.time) + '区間' + x.sectionRank + '位' +
          (call ? '声かけ「' + call.label + '」' : '') + (v.race.handoffsLost.indexOf(x.section) >= 0 ? '繰り上げスタート' : '') + (x.isPrize ? '区間賞' : '') + (x.isRecord ? '区間新' : '') +
          x.tierLabel;
      }).join('｜'),
      '.grads li': r.graduates.map(function (m) {
        return m.name + '総合 ' + m.rank + ' ' + m.total + '得意 ' + m.specialty.label + '在学中の区間賞 ' + (m.prizes ? m.prizes + '回' : 'なし');
      }).join('｜'),
    };
    for (var selector in want) {
      if (one(ctx, selector) !== want[selector]) return selector + ' が「' + one(ctx, selector) + '」（「' + want[selector] + '」のはず）';
    }
    if (waiting && one(ctx, '.regret') !== '悔いの1区間その日の出来のまま、1か所だけ替えると\u00a0？\u00a0\u00a0\u00a0') return '一呼吸おく札が違う: ' + one(ctx, '.regret');
    if (!waiting && kit.all(ctx, '.waiting').length) return '一呼吸おく札が残っている';
    if (ctx.root.getAttribute('data-beat') !== (cue ? 'regret' : null)) return 'data-beat が ' + ctx.root.getAttribute('data-beat');
    if (!cue && (ctx.root.hasAttribute('data-live') || ctx.root.hasAttribute('aria-busy'))) return '演出の印が残っている';
    return kit.hudProblem(ctx) || kit.primaryProblem(ctx, cue ? ui.motion.skipLabel : r.isLastYear ? '契約の判定へ' : '来年の春へ') || kit.layoutProblem(ctx) || firstViewProblem(ctx);
  }

  // 開いてすぐ（送らずに）、悔いの1区間の札が下まで見えるか
  function firstViewProblem(ctx) {
    var y = globalThis.scrollY;
    globalThis.scrollTo(0, 0);
    var bottom = ctx.root.querySelector('.regret').getBoundingClientRect().bottom;
    var foot = ctx.root.querySelector('.foot').getBoundingClientRect().top;
    globalThis.scrollTo(0, y);
    return bottom <= foot ? '' : '悔いの1区間が、送らないと下まで見えない（' + Math.round(bottom) + ' > ' + Math.round(foot) + '）';
  }

  test('見本の条件', function (ctx) {
    var v = ui.view();
    var r = v.result;
    switch (ctx.params.preset) {
      case 'win':
        return (r.won && r.isLastYear) || '4年目の総合優勝でない';
      case 'perfect':
        return r.regret === null || '悔いがある';
      case 'regret':
        return (ui.app.cue.name === 'regret' && ui.app.cue.step === 0 && !ui.app.cue.live && r.rank === 9 && r.regret.kind === 'swap') || '総合9位で、悔いを見せる前の所でない';
      case 'end':
        if (!v.race.runs.some(function (x) { return x.call; }) || !v.race.handoffsLost.length) return '声と繰り上げがそろっていない';
        return kit.scrolledToEnd() || '下まで送っていない';
      default:
        if (ctx.params.seed !== null) return true; // ?seed=N は、表にない状態を開くためのもの
        return (!r.seeded && r.regret && r.regret.kind === 'swap' && r.regret.reach === 'seed') || 'シード権を逃し、部員どうしの入れ替えで届いていた大会でない';
    }
  });

  test('画面の文字が view のとおりで、悔いの1区間が送らずに見える', function (ctx) {
    return problem(ctx) || true;
  });

  // ふつうに遊んで着く大会を順に開き、押して、次の画面まで見る。[シード, 年, 決め方, 悔い, 次の局面]
  var PATHS = [
    [2, 2, { lineup: 'auto' }, 'swap-seed', 'recruit'],
    [2, 2, {}, 'none', 'recruit'],
    [12, 4, { call: 'push' }, 'bench-seed', 'contract'],
    [11, 4, {}, 'bench-same', 'contract'],
  ];
  test('主ボタンで、翌年の春か契約の判定へ進む', kit.restoring(function (ctx) {
    for (var i = 0; i < PATHS.length; i++) {
      var where = 'シード' + PATHS[i][0] + '・' + PATHS[i][1] + '年目：';
      ui.sample.reach({ seed: PATHS[i][0], ai: PATHS[i][2], until: function (v) { return v.phase === 'result' && v.year === PATHS[i][1]; } });
      ui.show('result');
      var r = ui.view().result;
      var kind = !r.regret ? 'none' : r.regret.kind + '-' + (r.regret.reach || (r.regret.rank === r.rank ? 'same' : 'up'));
      if (kind !== PATHS[i][3]) return where + '悔いが ' + kind + '（' + PATHS[i][3] + ' のはず。数値を変えたなら、シードを選び直す）';
      if (problem(ctx)) return where + problem(ctx);
      kit.primary(ctx).click();
      if (ui.app.screen !== PATHS[i][4]) return where + '次の画面が ' + ui.app.screen;
    }
    return true;
  }));

  // ---- 演出（motion.js）。人の押しは作れないので、始める所からあとを確かめる。押したときの効き方は e2e が見る ----

  var STEPS = { regret: 2 };
  function ai(path) {
    return Object.assign({ recruit: 'rumor', policy: 'random', lineup: 'fit', call: 'none' }, path[2]);
  }
  // 8区を走り終えた所まで進める
  function finish(path) {
    ui.sample.reach({ seed: path[0], ai: path[2], until: function (v) { return v.phase === 'race' && v.race.done && v.year === path[1]; } });
  }
  function box(ctx, selector) {
    var b = ctx.root.querySelector(selector).getBoundingClientRect();
    return Math.round(b.top) + '-' + Math.round(b.bottom);
  }

  test('演出：段の長さの上限', function () {
    return (Object.keys(ui.motion.ms.result).join() === 'regret' && ui.motion.ms.result.regret <= 800) || JSON.stringify(ui.motion.ms.result);
  });

  test('演出：総合順位が先に出て、悔いの文と秒はあとから出る。ボタンと順位と札の上端は動かない', kit.restoring(function (ctx) {
    for (var i = 0; i < PATHS.length; i++) {
      finish(PATHS[i]);
      var at = [];
      var bad = kit.eachBeat('result', ai(PATHS[i]), STEPS, function (cue) {
        at.push([box(ctx, '[data-primary]'), box(ctx, '.outcome-card'), box(ctx, '.regret')]);
        return problem(ctx) && cue.step + '：' + problem(ctx);
      });
      if (bad) return PATHS[i][3] + '：' + bad;
      ui.show('result');
      if (problem(ctx)) return PATHS[i][3] + '：最後の見た目：' + problem(ctx);
      at.push([box(ctx, '[data-primary]'), box(ctx, '.outcome-card'), box(ctx, '.regret')]);
      for (var n = 1; n < at.length; n++) {
        if (at[n][0] !== at[0][0] || at[n][1] !== at[0][1] || at[n][2].split('-')[0] !== at[0][2].split('-')[0]) return PATHS[i][3] + '：動いた: ' + at.join(' → ');
      }
      if (PATHS[i][3] === 'swap-seed' && at[1][2] !== at[0][2]) return '空けてある場所の高さが違う: ' + at[0][2] + ' → ' + at[1][2];
    }
    return true;
  }));

  // どんな悔いでも（悔いなしでも）、一呼吸おくあいだの画面は、文字も属性も1つも変わらない
  test('演出：悔いの中身が、出る前の画面のどこにも（属性にも）出ていない', kit.restoring(function (ctx) {
    var original = ui.view;
    try {
      for (var i = 0; i < PATHS.length; i++) {
        finish(PATHS[i]);
        var bad = kit.eachBeat('result', ai(PATHS[i]), {}, function (cue) {
          var shown = ctx.root.cloneNode(true);
          var other = JSON.parse(JSON.stringify(original()));
          var people = other.members;
          var others = [null, { kind: 'bench', gainSec: 7, rank: 1, reach: 'win', a: { section: 5, memberId: people[0].id, name: people[0].name }, b: { section: null, memberId: people[1].id, name: people[1].name } }];
          cue.events.length = 0; // イベントの側にも頼っていない
          for (var k = 0; k < others.length; k++) {
            other.result.regret = others[k];
            ui.view = function () { return other; };
            ui.redraw();
            var same = ctx.root.isEqualNode(shown);
            ui.view = original;
            if (!same) return '悔いが見えている';
          }
          return '';
        });
        if (bad) return PATHS[i][3] + '：' + bad;
      }
      return true;
    } finally {
      ui.view = original;
    }
  }));

  test('演出：動きは、どれも1回で、段のうちに終わる', kit.restoring(function (ctx) {
    for (var i = 0; i < PATHS.length; i++) {
      finish(PATHS[i]);
      var before = ui.view();
      ui.motion.start(before, ui.step(Dopa.sim.choose(ui.app.state, ai(PATHS[i]))));
      for (var step = 0; step < 2; step++) {
        ui.app.cue.step = step;
        ui.redraw();
        var bad = kit.liveProblem(ctx, ui.motion.ms.result.regret / 2);
        if (bad) return PATHS[i][3] + '：' + bad;
      }
      ui.motion.finish();
    }
    return true;
  }));

  test('演出：待っても、途中で止めても、最後の見た目は演出がないときと同じ', kit.withMs('result', 40, function (ctx) {
    return [[0, true], [1, true], [2, true], [3, false]].reduce(function (chain, x) {
      return chain.then(function (bad) {
        if (bad !== true) return bad;
        finish(PATHS[x[0]]);
        return kit.playThrough(ctx, 'result', ai(PATHS[x[0]]), 'regret', x[1]).then(function (why) { return why ? PATHS[x[0]][3] + '：' + why : true; });
      });
    }, Promise.resolve(true));
  }));

  test('演出：途中の click() は、終わらせてから次へ進む', kit.withMs('result', 400, function (ctx) {
    finish(PATHS[0]);
    ui.motion.start(ui.view(), ui.step(Dopa.sim.choose(ui.app.state, ai(PATHS[0]))));
    kit.primary(ctx).click();
    return Promise.resolve((ui.app.cue === null && ui.app.screen === 'recruit' && !ctx.root.hasAttribute('data-beat')) || '次の画面が ' + ui.app.screen);
  }));

  // まず出ない、いちばん長い文字を、view の写しで描く（state には触らない）
  test('文字がいちばん長くても崩れず、悔いの1区間が送らずに見える', kit.restoring(function (ctx) {
    var original = ui.view;
    var base = original();
    if (!ui.longName.on()) base = ui.longName.apply(base);
    var people = base.members;
    var regrets = [
      { kind: 'swap', b: 8, gainSec: 779, rank: 1, reach: 'win' },
      { kind: 'swap', b: 8, gainSec: 779, rank: 16, reach: null },
      { kind: 'bench', b: null, gainSec: 779, rank: 8, reach: 'seed' },
      { kind: 'bench', b: null, gainSec: 779, rank: 14, reach: null },
      null,
    ];
    try {
      for (var i = 0; i < regrets.length; i++) {
        var v = JSON.parse(JSON.stringify(base));
        var g = regrets[i];
        Object.assign(v.result, { rank: 16, total: 35999, won: i === 4, seeded: i > 2, newBestRank: true });
        v.result.regret = g && {
          kind: g.kind, gainSec: g.gainSec, rank: g.rank, reach: g.reach,
          a: { section: 1, memberId: people[0].id, name: people[0].name },
          b: { section: g.b, memberId: people[1].id, name: people[1].name },
        };
        v.race.legs = { out: { rank: 16, time: 1, won: true }, back: { rank: 16, time: 1, won: true } };
        v.race.handoffsLost = [2, 3, 4, 6, 7, 8];
        v.race.runs.forEach(function (x, n) {
          Object.assign(x, { call: v.race.calls[n % v.race.calls.length].key, tier: 'brake', tierLabel: 'ブレーキ', time: 4559, sectionRank: 16, isPrize: true, isRecord: true });
        });
        v.result.graduates.forEach(function (m) { Object.assign(m, { total: 100, rank: 'S', prizes: 4, specialty: { key: 'stamina', label: 'スタミナ' } }); });
        ui.view = function () { return v; };
        ui.show('result');
        if (problem(ctx)) return (i + 1) + '：' + problem(ctx);
        ui.show('result', null, { name: 'regret', step: 0, live: false });
        if (problem(ctx)) return (i + 1) + '：演出の途中：' + problem(ctx);
      }
      return true;
    } finally {
      ui.view = original;
    }
  }));
})();
