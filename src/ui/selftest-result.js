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
    if (g.avoided) head += g.avoided.label + 'がなく、';
    if (g.rank === v.result.rank) return head + ui.span(g.gainSec) + '速い（順位は同じ' + g.rank + '位）';
    return head + ui.span(g.gainSec) + '速くて' + g.rank + '位' + (g.reach === 'win' ? '＝総合優勝' : g.reach === 'seed' ? '＝シード権' : '');
  }

  // 今年の称号の札。区間賞がなければ、札がない
  function honorsText(v) {
    var list = v.result.honors;
    return !list.length ? '' : '今年の称号' + list.map(function (h) {
      return v.race.sections[h.section - 1].name + ' 区間賞' + h.name + kit.titlesText(h.titles) + (h.nerveGain ? '来年から本番力 +' + h.nerveGain : '');
    }).join('');
  }

  // 選んだことの答えの札（docs/backlog.md T-646 の表の文）。何もなければ、札がない
  function chosenText(v) {
    var r = v.result;
    var family = function (name) { return name.split(' ')[0]; };
    var out = '';
    var p = r.menus && r.menus.pick;
    if (p) {
      var m = v.members.filter(function (x) { return x.id === p.memberId; })[0];
      out += (p.isOwn ? 'あなたが' : '') + p.section.no + '区で育てた ' + family(p.name);
      if (p.ran && p.ran.section.no === p.section.no) out += p.ran.section.no + '区' + p.ran.rank + '位' + (p.ran.sec > 0 ? 'ふつうより ' + p.ran.sec + '秒速い' : '');
      else if (p.ran) out += p.ran.section.no + '区を走って ' + p.ran.rank + '位';
      else out += (p.out === 'injured' ? '故障で走れなかった' : '今年は控え' + (m.grade < 4 && !r.isLastYear ? '。来年に残る' : '')) + '力は ' + p.from.rank + ' ' + p.from.value + ' → ' + p.to.rank + ' ' + p.to.value;
    }
    if (r.menus && r.menus.sec > 0) out += '個人メニュー8人で ' + r.menus.sec + '秒速くなった';
    if (r.calls && r.calls.sec) out += '声の札' + Math.abs(r.calls.sec) + '秒' + (r.calls.sec > 0 ? '速くなった' : 'おそくなった');
    var hits = r.rookies.filter(function (x) { return x.mood === 'hit'; });
    if (r.rookies.length) out += '春に取った' + (hits.length ? hits.map(function (x) { return family(x.name) + 'は ' + x.pace.label; }) : r.rookies.map(function (x) { return family(x.name) + ' ' + x.pace.label; })).join('');
    if (r.honors.length) out += '今年の称号' + r.honors.map(function (h) { return family(h.name) + kit.titlesText(h.titles); }).join('');
    return out && '選んだことの答え' + out;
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
      '.chosen-card': chosenText(v),
    };
    // 「くわしく見る」の板（開いているときだけ）
    var opened = kit.all(ctx, '.sheet').length > 0;
    if (opened !== !!ui.app.local.table) return '板が' + (opened ? '開いている' : '開いていない');
    var more = {
      '.sheet-title': '今年の、くわしい結果',
      '.honors-card': honorsText(v),
      '.log-row': v.race.runs.map(function (x) {
        var runner = v.members.filter(function (m) { return m.id === x.memberId; })[0];
        var call = v.race.calls.filter(function (c) { return c.key === x.call; })[0];
        return name(x.section) + x.name + kit.titlesText(runner.titles.slice(0, 1)) + ui.time(x.time) + '区間' + x.sectionRank + '位' +
          (x.accident ? x.accident.label + ' ' + ui.diff(x.accident.sec) : '') + (call ? '声かけ「' + call.label + '」' : '') + (v.race.handoffsLost.indexOf(x.section) >= 0 ? '繰り上げスタート' : '') + (x.isPrize ? '区間賞' : '') + (x.isRecord ? '区間新' : '') +
          x.tierLabel;
      }).join('｜'),
      '.log-day': '1日目（往路）' + v.race.weather.out.label + '｜2日目（復路）' + v.race.weather.back.label,
      '.grads li': r.graduates.map(function (m) {
        return m.name + '総合 ' + m.rank + ' ' + m.total + kit.suitsText(m.sections) + '向き在学中の区間賞 ' + (m.prizes ? m.prizes + '回' : 'なし');
      }).join('｜'),
    };
    if (opened) Object.assign(want, more);
    else if (kit.all(ctx, Object.keys(more).join()).length) return '板の中身が、画面に出ている';
    // 1日ごとの見出しのすぐ下に、その日の区間が並ぶ
    var order = !opened ? '日,1区,2区,3区,4区,日,5区,6区,7区,8区' : kit.all(ctx, '.log > li').map(function (n) { return n.className === 'log-day' ? '日' : n.querySelector('.log-no').textContent; }).join();
    if (order !== '日,1区,2区,3区,4区,日,5区,6区,7区,8区') return '区間ごとの記録の順が ' + order;
    for (var selector in want) {
      if (one(ctx, selector) !== want[selector]) return selector + ' が「' + one(ctx, selector) + '」（「' + want[selector] + '」のはず）';
    }
    if (waiting && one(ctx, '.regret') !== '悔いの1区間その日の出来のまま、1か所だけ替えると\u00a0？\u00a0\u00a0\u00a0') return '一呼吸おく札が違う: ' + one(ctx, '.regret');
    if (!waiting && kit.all(ctx, '.waiting').length) return '一呼吸おく札が残っている';
    if (ctx.root.getAttribute('data-beat') !== (cue ? 'regret' : null)) return 'data-beat が ' + ctx.root.getAttribute('data-beat');
    if (!cue && (ctx.root.hasAttribute('data-live') || ctx.root.hasAttribute('aria-busy'))) return '演出の印が残っている';
    return kit.hudProblem(ctx) || (opened ? '' : kit.primaryProblem(ctx, cue ? ui.motion.skipLabel : r.isLastYear ? '監督のまとめへ' : '契約更新へ')) || kit.layoutProblem(ctx) || firstViewProblem(ctx);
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
    if (kit.sampleProblem(ctx)) return kit.sampleProblem(ctx);
    if (ctx.params.preset === 'regret') return (ui.app.cue.name === 'regret' && ui.app.cue.step === 0) || '悔いを見せる前の所でない';
    if (ctx.params.preset === 'honors') {
      var card = ctx.root.querySelector('.honors-card').getBoundingClientRect();
      return card.top >= ctx.root.querySelector('.sheet-body').getBoundingClientRect().top - 1 && card.top < globalThis.innerHeight || '今年の称号の札が見えない';
    }
    var said = { own: /^選んだことの答えあなたが(\d)区で育てた .+\1区\d位ふつうより \d+秒速い/, bench: /あなたが\d区で育てた .+今年は控え。来年に残る力は/, injured: /あなたが\d区で育てた .+故障で走れなかった力は/ }[ctx.params.preset];
    if (said) {
      var box = ctx.root.querySelector('.chosen-card').getBoundingClientRect();
      if (!said.test(one(ctx, '.chosen-card'))) return '札の文が「' + one(ctx, '.chosen-card') + '」';
      return box.top >= ui.usable().top - 1 && box.bottom <= ctx.root.querySelector('.foot').getBoundingClientRect().top + 1 || '選んだことの答えの札が、全部は見えない';
    }
    var inner = ctx.root.querySelector('.sheet-body');
    return ctx.params.preset !== 'end' || inner.scrollTop + inner.clientHeight >= inner.scrollHeight - 1 || '下まで送っていない';
  });

  test('画面の文字が view のとおりで、悔いの1区間が送らずに見える', function (ctx) {
    return problem(ctx) || true;
  });

  // ふつうに遊んで着く大会を順に開き、押して、次の画面まで見る。[悔い, 次の局面, 控えのシード, 決め方]（書き方は samples.js）
  function kindOf(r) {
    return !r.regret ? 'none' : r.regret.kind + '-' + (r.regret.reach || (r.regret.rank === r.rank ? 'same' : 'up'));
  }
  var PATHS = [
    ['swap-seed', 'review', 4, { lineup: 'auto' }],
    ['none', 'review', 11, {}],
    ['bench-seed', 'contract', 110, { call: 'random' }],
    ['bench-same', 'contract', 6, {}],
  ].map(function (x) {
    return {
      what: '悔いが ' + x[0] + ' で、次が ' + x[1], kind: x[0], next: x[1], seed: x[2], ai: x[3], press: true,
      until: function (v) { return v.phase === 'race' && v.race.done; },
      want: function (v) { return kindOf(v.result) === x[0] && v.result.isLastYear === (x[1] === 'contract'); },
    };
  });
  PATHS.push({
    what: '自分の大学が転倒し、悔いならそれがなく、次が review', kind: 'avoided', next: 'review', seed: 24, press: true,
    until: function (v) { return v.phase === 'race' && v.race.done; },
    want: function (v) { return !!v.result.regret && !!v.result.regret.avoided && !v.result.isLastYear; },
  });
  test('主ボタンで、契約更新か、最後の年なら監督のまとめへ進む', kit.restoring(function (ctx) {
    for (var i = 0; i < PATHS.length; i++) {
      var where = PATHS[i].kind + '：';
      ui.sample.find(PATHS[i]);
      ui.step({ type: 'next' });
      ui.show('result');
      if (problem(ctx)) return where + problem(ctx);
      kit.primary(ctx).click();
      if (ui.app.screen !== PATHS[i].next) return where + '次の画面が ' + ui.app.screen;
    }
    return true;
  }));

  // 【動き】区間賞のある大会のあと、翌年の春の一覧で、称号（全部）と本番力が合う
  var PRIZED = [
    {
      what: '最後の年でなく、区間賞が2人以上で、来年から本番力が増える部員がいる', seed: 17, until: function (v) { return v.phase === 'result'; },
      want: function (v) { return !v.result.isLastYear && v.result.honors.length >= 2 && v.result.honors.some(function (h) { return h.nerveGain; }); },
    },
    { what: '区間賞がない大会', seed: 1, until: function (v) { return v.phase === 'result'; }, want: function (v) { return !v.result.isLastYear && !v.result.honors.length; } },
  ];
  function nerveOf(m) {
    return m.abilities.filter(function (a) { return a.key === 'nerve'; })[0].value;
  }
  test('今年の称号：区間賞があるときだけ札が出て、翌年の一覧で、称号と本番力が合う', kit.restoring(function (ctx) {
    for (var i = 0; i < PRIZED.length; i++) {
      ui.sample.find(PRIZED[i]);
      ui.show('result', { table: true });
      if (problem(ctx)) return PRIZED[i].what + '：' + problem(ctx);
      if (kit.all(ctx, '.honors-card').length !== (i ? 0 : 1)) return PRIZED[i].what + '：札が ' + kit.all(ctx, '.honors-card').length + ' 枚';
      if (i) continue;
      var before = ui.view();
      var shown = before.result.honors.map(function (h, n) { return kit.texts(ctx, '.honors-card li:nth-child(' + (n + 1) + ') .honor'); });
      ctx.root.querySelector('[data-key="sheet-close"]').click();
      if (problem(ctx)) return '板を閉じたあと：' + problem(ctx);
      kit.primary(ctx).click(); // 契約更新へ
      kit.primary(ctx).click(); // 翌年の春へ
      ctx.root.querySelector('[data-key="table"]').click(); // 部員の一覧は、「全員の表」の板の中
      var left = 0;
      for (var n = 0; n < shown.length; n++) {
        var h = before.result.honors[n];
        var member = ui.view().members.filter(function (m) { return m.id === h.memberId; })[0];
        if (!member) continue; // 卒業した
        left += 1;
        // 一覧の行には、先頭の称号と、残りの数だけが出る
        var names = member.titles.map(function (t) { return t.label; });
        if (shown[n].some(function (t) { return names.indexOf(t) < 0; })) return h.name + 'の称号が、結果 ' + shown[n].join() + ' → 翌年 ' + names.join();
        var row = ctx.root.querySelector('.person[data-person="' + h.memberId + '"]');
        function text(field) { return row.querySelector('[data-field="' + field + '"]').textContent; }
        if (text('honor') !== names[0] + (names.length > 1 ? '+' + (names.length - 1) : '')) return h.name + 'の一覧の称号が ' + text('honor');
        var nerve = nerveOf(before.members.filter(function (m) { return m.id === h.memberId; })[0]) + h.nerveGain;
        if (text('nerve').split(' ')[1] !== String(Math.min(100, nerve))) return h.name + 'の本番力が ' + text('nerve') + '（' + nerve + ' のはず）';
      }
      if (!left) return '来年も残る部員がいない';
    }
    return true;
  }));

  // どの文も、どの組み合わせも：view の写しで見る（state には触らない）。自動プレイは自分で替えないので、「あなたが」と走らなかった人は、ふつうの見本では出ない
  test('選んだことの答え：4つの文と「あなたが」、負の秒、何もない年。責める言葉も、卒業する人への「来年」もない', kit.restoring(function (ctx) {
    var original = ui.view;
    var base = original();
    var section = function (no) { return base.race.sections[no - 1]; };
    var paces = Dopa.config.member.paces.map(function (p) { return Dopa.member.viewPace(p.key); });
    var rookies = base.members.slice(-3).map(function (m, i) { return { memberId: m.id, name: m.name, pace: paces[i], mood: 'even' }; });
    var full = { rank: 'S', value: 100 };
    var pick = function (o) { return Object.assign({ memberId: base.members[0].id, name: base.members[0].name, isOwn: false, section: section(4), from: { rank: 'D', value: 45 }, to: { rank: 'B', value: 61 }, ran: null, out: null }, o); };
    var CASES = [
      ['4区2位ふつうより 29秒速い', { ran: { section: section(4), rank: 2, sec: 29 } }],
      ['4区16位個', { ran: { section: section(4), rank: 16, sec: 0 } }],
      ['4区16位個', { ran: { section: section(4), rank: 16, sec: -12 } }],
      ['2区を走って 5位', { ran: { section: section(2), rank: 5, sec: 40 } }],
      ['故障で走れなかった力は D 45 → B 61', { out: 'injured' }],
      ['今年は控え。来年に残る力は D 45 → S 100', { out: 'bench', to: full }, 2],
      ['今年は控え力は D 45 → B 61', { out: 'bench' }, 4],
      ['今年は控え力は D 45 → B 61', { out: 'bench' }, 2, true],
    ];
    function look(v, where) {
      ui.view = function () { return v; };
      ui.show('result');
      return problem(ctx) && where + '：' + problem(ctx);
    }
    try {
      for (var i = 0; i < CASES.length * 2; i++) {
        var c = CASES[i >> 1];
        var v = JSON.parse(JSON.stringify(base));
        v.members[0].grade = c[2] || 3;
        v.result.isLastYear = !!c[3];
        v.result.menus = { sec: i % 3 ? 96 : -5, pick: pick(Object.assign({ isOwn: i % 2 === 1 }, c[1])) };
        v.result.menus.sec = c[0].slice(-1) === '個' ? 96 : v.result.menus.sec;
        v.result.calls = [{ count: 8, sec: 128 }, { count: 8, sec: -12 }, { count: 2, sec: 0 }, null][i % 4];
        v.result.rookies = rookies.map(function (m, n) { return Object.assign({}, m, { mood: n < i % 4 ? 'hit' : 'even' }); });
        var bad = look(v, c[0]);
        if (bad) return bad;
        var said = one(ctx, '.chosen-card');
        if (said.indexOf((i % 2 ? 'えあなたが' : 'え') + '4区で育てた ') < 0 || said.indexOf(c[0]) < 0) return '「' + c[0] + '」のはずが「' + said + '」';
        if (/せい|ミス|失敗|むだ/.test(said) || (c[2] === 4 || c[3]) && /来年/.test(said)) return '言ってはいけない言葉: ' + said;
      }
      var empty = JSON.parse(JSON.stringify(base));
      Object.assign(empty.result, { menus: null, calls: null, rookies: [], honors: [] });
      if (look(empty, '何もない年') || kit.all(ctx, '.chosen-card').length) return look(empty, '何もない年') || '何もない年に、札がある';
      empty.result.menus = { sec: 40, pick: null };
      return look(empty, '1人がいない年') || true;
    } finally {
      ui.view = original;
    }
  }));

  // ---- 演出（motion.js）。人の押しは作れないので、始める所からあとを確かめる。押したときの効き方は e2e が見る ----

  var STEPS = { regret: 2 };
  function ai(path) {
    return Object.assign({ recruit: 'total', place: 'random', menu: 'advised', lineup: 'fit', call: 'none' }, path.ai);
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
      ui.sample.find(PATHS[i]);
      var at = [];
      var bad = kit.eachBeat('result', ai(PATHS[i]), STEPS, function (cue) {
        at.push([box(ctx, '[data-primary]'), box(ctx, '.outcome-card'), box(ctx, '.regret')]);
        return problem(ctx) && cue.step + '：' + problem(ctx);
      });
      if (bad) return PATHS[i].kind + '：' + bad;
      ui.show('result');
      if (problem(ctx)) return PATHS[i].kind + '：最後の見た目：' + problem(ctx);
      at.push([box(ctx, '[data-primary]'), box(ctx, '.outcome-card'), box(ctx, '.regret')]);
      for (var n = 1; n < at.length; n++) {
        if (at[n][0] !== at[0][0] || at[n][1] !== at[0][1] || at[n][2].split('-')[0] !== at[0][2].split('-')[0]) return PATHS[i].kind + '：動いた: ' + at.join(' → ');
      }
      if (PATHS[i].kind === 'swap-seed' && at[1][2] !== at[0][2]) return '空けてある場所の高さが違う: ' + at[0][2] + ' → ' + at[1][2];
    }
    return true;
  }));

  // どんな悔いでも（悔いなしでも）、一呼吸おくあいだの画面は、文字も属性も1つも変わらない
  test('演出：悔いの中身が、出る前の画面のどこにも（属性にも）出ていない', kit.restoring(function (ctx) {
    var original = ui.view;
    try {
      for (var i = 0; i < PATHS.length; i++) {
        ui.sample.find(PATHS[i]);
        var bad = kit.eachBeat('result', ai(PATHS[i]), {}, function (cue) {
          var shown = ctx.root.cloneNode(true);
          var other = JSON.parse(JSON.stringify(original()));
          var people = other.members;
          var others = [null, { kind: 'bench', gainSec: 7, rank: 1, reach: 'win', a: { section: 1, memberId: people[0].id, name: people[0].name }, b: { section: null, memberId: people[1].id, name: people[1].name } }];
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
        if (bad) return PATHS[i].kind + '：' + bad;
      }
      return true;
    } finally {
      ui.view = original;
    }
  }));

  test('演出：動きは、どれも1回で、段のうちに終わる', kit.restoring(function (ctx) {
    for (var i = 0; i < PATHS.length; i++) {
      ui.sample.find(PATHS[i]);
      var before = ui.view();
      ui.motion.start(before, ui.step(Dopa.sim.choose(ui.app.state, ai(PATHS[i]))));
      for (var step = 0; step < 2; step++) {
        ui.app.cue.step = step;
        ui.redraw();
        var bad = kit.liveProblem(ctx, ui.motion.ms.result.regret / 2);
        if (bad) return PATHS[i].kind + '：' + bad;
      }
      ui.motion.finish();
    }
    return true;
  }));

  test('演出：待っても、途中で止めても、最後の見た目は演出がないときと同じ', kit.withMs('result', 40, function (ctx) {
    return [[0, true], [1, true], [2, true], [3, false], [4, true]].reduce(function (chain, x) {
      return chain.then(function (bad) {
        if (bad !== true) return bad;
        ui.sample.find(PATHS[x[0]]);
        return kit.playThrough(ctx, 'result', ai(PATHS[x[0]]), 'regret', x[1]).then(function (why) { return why ? PATHS[x[0]].kind + '：' + why : true; });
      });
    }, Promise.resolve(true));
  }));

  test('演出：途中の click() は、終わらせてから次へ進む', kit.withMs('result', 400, function (ctx) {
    ui.sample.find(PATHS[0]);
    ui.motion.start(ui.view(), ui.step(Dopa.sim.choose(ui.app.state, ai(PATHS[0]))));
    kit.primary(ctx).click();
    return Promise.resolve((ui.app.cue === null && ui.app.screen === 'review' && !ctx.root.hasAttribute('data-beat')) || '次の画面が ' + ui.app.screen);
  }));

  // まず出ない、いちばん長い文字を、view の写しで描く（state には触らない）
  test('文字がいちばん長くても崩れず、悔いの1区間が送らずに見える', kit.restoring(function (ctx) {
    var original = ui.view;
    var base = original();
    if (!ui.longName.on()) base = ui.longName.apply(base);
    var people = base.members;
    var sections = base.race.sections;
    var last = sections.length;
    // 繰り上げが付きうる区間：1区と、復路の最初の区間（翌日の出発）のほか
    var lost = sections.filter(function (s, n) { return n > 0 && s.leg === sections[n - 1].leg; }).map(function (s) { return s.no; });
    var regrets = [
      { kind: 'swap', b: last, gainSec: 779, rank: 1, reach: 'win' },
      { kind: 'swap', b: last, gainSec: 779, rank: 16, reach: null },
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
          avoided: { name: people[0].name, label: '立ち往生', sec: 359 },
        };
        v.race.weather = { out: Dopa.config.race.weathers[i], back: Dopa.config.race.weathers[4 - i] };
        v.race.legs = { out: { rank: 16, time: 1, won: true }, back: { rank: 16, time: 1, won: true } };
        v.race.handoffsLost = lost;
        v.race.runs.forEach(function (x, n) {
          Object.assign(x, { call: v.race.calls[n % v.race.calls.length].key, tier: 'brake', tierLabel: 'ブレーキ', time: 4559, sectionRank: 16, isPrize: true, isRecord: true, accident: { key: 'stuck', label: '立ち往生', sec: 359 } });
        });
        v.members.forEach(function (m) { m.titles = kit.longTitles.slice(-1 - i % 3); });
        v.result.honors = v.race.runs.map(function (x, n) { return { memberId: x.memberId, name: x.name, section: x.section, titles: n % 3 ? kit.longTitles.slice(n) : kit.longTitles, nerveGain: n % 2 ? 0 : 3 }; });
        v.result.graduates.forEach(function (m) { Object.assign(m, { total: 100, rank: 'S', prizes: 4, sections: kit.longSuits }); });
        ui.view = function () { return v; };
        ui.show('result');
        if (problem(ctx)) return (i + 1) + '：' + problem(ctx);
        ctx.root.querySelector('[data-key="table"]').click();
        if (problem(ctx)) return (i + 1) + 'の板：' + problem(ctx);
        ui.show('result', null, { name: 'regret', step: 0, live: false });
        if (problem(ctx)) return (i + 1) + '：演出の途中：' + problem(ctx);
      }
      return true;
    } finally {
      ui.view = original;
    }
  }));
})();
