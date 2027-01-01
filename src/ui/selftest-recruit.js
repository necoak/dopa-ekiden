// 勧誘の画面の自己テスト。検査用の1枚 dist/index.test.html にだけ入る。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var kit = ui.selfTestKit;

  function test(name, fn) {
    ui.registerSelfTest('勧誘：' + name, fn, { screen: 'recruit' });
  }

  // 前の見せ方（★・噂・得意・型の名前・空く区間）の字は、どの画面にも、読み上げの文にも残さない
  ui.registerSelfTest('★・噂・得意・型の名前・空く区間の字がない', function (ctx) {
    var labels = kit.all(ctx, '[aria-label]').map(function (n) { return n.getAttribute('aria-label'); });
    var old = ['[★☆]', '噂', '得意', '空く区間'].concat(Dopa.config.member.types.map(function (t) { return t.label; })).join('|');
    var hit = (ctx.root.textContent + labels.join('')).match(new RegExp('.{0,8}(?:' + old + ').{0,8}'));
    return !hit || '残っている: ' + hit[0];
  });

  // 前の見せ方の項目（いまの docs/api.md 7節にはない）を、読んだら例外になる写しにして、同じ見た目が描けるか
  function strict(value) {
    function trap(o, key) {
      Object.defineProperty(o, key, { get: function () { throw new Error('古い項目 ' + key + ' を読んでいる'); } });
    }
    var copy = JSON.parse(JSON.stringify(value));
    (function walk(o) {
      if (!o || typeof o !== 'object') return;
      ['type', 'specialty', 'stars', 'starsMax', 'starsLabel', 'openings'].forEach(function (key) { if (key in o) trap(o, key); });
      if ('marks' in o && 'pace' in o) trap(o, 'pace'); // 候補の pace だけが別名（部員の pace は素質）
      Object.keys(o).forEach(function (key) { if (Object.getOwnPropertyDescriptor(o, key).get === undefined) walk(o[key]); });
    })(copy);
    return copy;
  }
  ui.registerSelfTest('古い項目を1つも読まずに、同じ見た目が描ける', kit.restoring(function (ctx) {
    var view = ui.view;
    var kept = ui.profileView;
    ui.redraw(); // 送る・フォーカスなど、描いたあとの細工を外してくらべる
    var plain = ctx.root.cloneNode(true);
    var cue = ui.app.cue;
    try {
      ui.view = function () { return strict(view()); };
      ui.profileView = function () { return strict(kept()); };
      if (cue) ui.app.cue = Object.assign({}, cue, { before: strict(cue.before) });
      ui.redraw();
      return ctx.root.isEqualNode(plain) || '見た目が変わる';
    } finally {
      ui.view = view;
      ui.profileView = kept;
      ui.app.cue = cue;
    }
  }));

  // まっさらな状態（1人目。おすすめが選ばれた所）から始める
  function fresh(fn) {
    return kit.restoring(function (ctx) {
      ui.show('recruit');
      return fn(ctx);
    });
  }
  // ui.view を差し替えて試す
  function withView(fn) {
    return kit.restoring(function (ctx) {
      var original = ui.view;
      try {
        return fn(ctx, original);
      } finally {
        ui.view = original;
      }
    });
  }
  // どの見本から始めても、まったく同じことをする項目：見本なしの画面でだけ走らせる（大きさごとには、いつも走る）
  function once(fn) {
    return function (ctx) { return ctx.params.preset ? { ok: true, detail: '見本なしの画面で見る' } : fn(ctx); };
  }
  function click(ctx, key) {
    ctx.root.querySelector('[data-key="' + key + '"]').click();
  }
  function family(name) {
    return name.split(' ')[0];
  }
  function figure(x) {
    return x.rank + ' ' + x.value;
  }
  function rows(ctx) {
    return kit.all(ctx, '[data-roster="candidates"] > [data-person]');
  }
  function board(picks) {
    return Dopa.engine.recruitBoard(ui.app.state, picks);
  }
  function radio(ctx, group) { // 選んでいるカード（ちょうど1つでなければ例外）
    var on = kit.all(ctx, 'input[name="' + group + '"]:checked');
    if (on.length !== 1) throw new Error(group + ' の選びが ' + on.length + ' 個');
    return on[0].value;
  }
  function chosenOf(ctx) { return Number(radio(ctx, 'candidate')); }
  function joined() {
    return ui.view().members.filter(function (m) { return m.isNew; }).map(function (m) { return m.id; }).sort().join();
  }
  function idsOf(v, picks) {
    return picks.map(function (i) { return v.recruit.candidates[i].id; }).sort().join();
  }
  function best3() {
    var picks = [];
    for (var i = 0; i < 3; i++) picks.push(board(picks).suggest.index);
    return picks;
  }

  test('上の帯が view のとおり', function (ctx) {
    return kit.hudProblem(ctx) || true;
  });

  // 画面のうち、選ぶところ（板をのぞく）
  function main(ctx) { return ctx.root.querySelector('.screen.recruit'); }
  test('「弱い」の字も、前の案の字も、画面にも読み上げの文にもない', function (ctx) {
    var hit = kit.spoken(ctx.root).match(/.{0,12}(?:弱[い点]|3人組|1人ずつ選ぶ).{0,12}/);
    return !hit || '残っている: ' + hit[0];
  });

  test('見本の条件', function (ctx) {
    if (kit.sampleProblem(ctx)) return kit.sampleProblem(ctx);
    var preset = ctx.params.preset;
    if (preset === 'members') {
      var box = ctx.root.querySelector('.sheet-body').getBoundingClientRect();
      var top = ctx.root.querySelector('.mates').getBoundingClientRect().top - box.top;
      return (top >= -1 && top < 16) || '部員の一覧が、板の上端から ' + top + 'px';
    }
    if (globalThis.scrollY) return '送ってある: ' + globalThis.scrollY;
    var count = { second: 1, third: 2, table: 1, future: 2 }[preset] || 0;
    var o = model({ picks: best3().slice(0, count), wide: preset === 'wide', more: preset === 'wide', table: preset === 'table' || preset === 'members' });
    if (preset === 'other') o.chosen = ranking(o)[1].index;
    if (preset === 'future' && (o.section !== 'future' || kit.texts(ctx, '.ask').join().indexOf('先の楽しみに、だれを取る？') < 0)) return '先の楽しみをすすめる所でない';
    var sheet = ctx.root.querySelector('.sheet');
    if (preset === 'profile') return !!sheet && !sheet.querySelector('.sheet-abilities') && sheet.textContent.indexOf('候補') >= 0 || '候補の詳細が出ていないか、能力が出ている';
    return stateProblem(ctx, ui.view(), o) || true;
  });

  // ---- いまの選びから、出るはずのもの。画面のファイルとは別に、ここで決まりから組み立てる ----

  function season() { return ui.view().recruit.grid.isLastYear ? 'この正月' : '来年'; }
  function cellAt(list, no) { return list[no - 1]; }
  function runsAt(list, id) { var c = list.filter(function (n) { return n.id === id; })[0]; return c ? c.no : null; }
  // o：{ picks, section, chosen, wide, more, table }。書いていない所は、はじめの選び
  function model(o) {
    var v = ui.view();
    o = Object.assign({ picks: [] }, o);
    var now = board(o.picks);
    var tip = now.suggest;
    o.now = now;
    o.tip = tip.index;
    o.best = tip.reason.section ? tip.reason.section.no : 'future';
    if (o.section === undefined) o.section = o.best;
    // おすすめの人が、おすすめの区間でなく、ほかを走るときは、取ったあとの区間の力でくらべる
    o.team = o.section === o.best && o.best !== 'future' && runsAt(board(o.picks.concat(tip.index)).next, v.recruit.candidates[tip.index].id) !== o.best;
    if (o.chosen === undefined) o.chosen = ranking(o)[0].index;
    return o;
  }
  function ranking(o) {
    return ui.view().recruit.grid.candidates.filter(function (g) { return o.picks.indexOf(g.index) < 0; }).map(function (g) {
      return { index: g.index, power: o.section === 'future' ? g.grown : o.team ? cellAt(board(o.picks.concat(g.index)).next, o.section) : cellAt(g.next, o.section) };
    }).sort(function (a, b) {
      var tip = (b.index === o.tip) - (a.index === o.tip);
      return (o.section === 'future' || o.section === o.best ? tip : 0) || b.power.value - a.power.value || tip || a.index - b.index;
    });
  }
  function power(cell) { return cell.value === null ? 'いない' : figure(cell); }
  function grade(v) { return Math.min(4, v.years - v.year + 1); }
  function endName(v) { return grade(v) > 1 ? grade(v) + '年の正月' : 'この正月'; }

  function cardsProblem(ctx, v, o) {
    var last = v.recruit.grid.isLastYear;
    var gaps = o.now.next.filter(function (n) { return n.id === null; }).map(function (n) { return n.no; });
    var weak = v.recruit.sections.filter(function (x) { return x.weak; }).sort(function (a, b) { return b.gain - a.gain; }).map(function (x) { return x.no; });
    var order = [o.best].concat(gaps, weak, [1, 2, 3, 4, 5, 6, 7, 8, 'future']).filter(function (x, i, all) { return all.indexOf(x) === i; });
    var list = o.wide ? order : order.slice(0, 2);
    if (list.indexOf(o.section) < 0) list.push(o.section);
    var want = list.map(function (no) {
      var c = no === 'future' ? null : cellAt(o.now.next, no);
      return (!c ? (last ? '総合の力この正月' : '先の楽しみ' + grade(v) + '年で強い') : no + '区' + (c.id === null ? '来年いない' : (last ? '正月 ' : '来年 ') + figure(c))) + (no === o.best ? 'おすすめ' : '');
    }).concat(list.length < 3 ? 'ほか全部の区間' : []).join('／');
    var got = kit.texts(ctx, '.choose[data-size="mini"] .opt').join('／');
    if (got !== want) return '区間のカードが「' + got + '」（「' + want + '」のはず）';
    if (radio(ctx, 'section') !== String(o.section)) return '選んでいる区間が ' + radio(ctx, 'section');
    // 赤い字は、いない区間だけ
    if (kit.all(ctx, '.opt-sub[data-bad]').length !== list.filter(function (no) { return no !== 'future' && cellAt(o.now.next, no).id === null; }).length) return '赤い字の数が違う';

    var people = ranking(o);
    var shown = o.more ? people : people.slice(0, 3);
    if (!shown.some(function (x) { return x.index === o.chosen; })) shown = shown.slice(0, 2).concat(people.filter(function (x) { return x.index === o.chosen; }));
    var label = o.section === 'future' ? (grade(v) > 1 ? grade(v) + '年の力' : '正月の力') : o.team ? '取ると' + o.section + '区は' : o.section + '区の力';
    want = shown.map(function (x) {
      var c = v.recruit.candidates[x.index];
      return family(c.name) + (x.index === o.tip ? 'おすすめ' : '') + c.read.label + (c.like ? '・' + c.like.label : '') + label + power(x.power);
    }).join('／');
    got = kit.texts(ctx, '.choose[data-size="big"] .opt').join('／');
    if (got !== want) return '人のカードが「' + got + '」（「' + want + '」のはず）';
    if (chosenOf(ctx) !== o.chosen) return '選んでいるのが ' + chosenOf(ctx) + '（' + o.chosen + ' のはず）';
    var more = people.length > 3 && !o.more ? 'ほかの' + (people.length - 3) + '人' : '';
    if (kit.texts(ctx, '.links').join() !== more + '全員の表で見る') return '下線の字が「' + kit.texts(ctx, '.links').join() + '」';
    var ask = 'どの区間を補強する？' + (o.picks.length + 1) + '人目／3人｜' + (o.section !== 'future' ? o.section + '区に、だれを取る？' : last ? 'だれを取る？' : '先の楽しみに、だれを取る？');
    return kit.texts(ctx, '.ask').join('｜') === ask ? '' : '問いが「' + kit.texts(ctx, '.ask').join('｜') + '」（「' + ask + '」のはず）';
  }

  // 緑の帯：問いの区間がよくなるなら、そこ。ならなければ、いちばんよくなる区間。どこもよくならなければ、問いの区間のまま
  function bandProblem(ctx, v, o) {
    var c = v.recruit.candidates[o.chosen];
    var name = family(c.name);
    var then = board(o.picks.concat(o.chosen)).next;
    var now = o.now.next;
    var ups = then.filter(function (n, i) { return n.id !== null && (now[i].id === null || n.value > now[i].value); });
    var runs = runsAt(then, c.id);
    var no = o.section;
    if (no !== 'future' && ups.length && !ups.some(function (n) { return n.no === no; })) {
      var filled = ups.filter(function (n) { return cellAt(now, n.no).id === null; });
      no = (filled.length ? filled.sort(function (a, b) { return b.value - a.value; }) : ups.sort(function (a, b) { return b.value - cellAt(now, b.no).value - a.value + cellAt(now, a.no).value; }))[0].no;
    }
    var gaps = then.filter(function (n) { return n.id === null; }).map(function (n) { return n.no; });
    var other = no !== o.section; // 問いとほかの区間を見せている
    var note = (other ? '' : runs === null ? season() + 'は控え' : runs === no ? '' : name + 'は ' + runs + '区') +
      (gaps.length ? '残る穴は ' + gaps.join('・') + '区' : now.some(function (n) { return n.id === null; }) ? '穴は、全部埋まる' : '');
    var want;
    if (no === 'future') want = name + 'を取ると、' + endName(v) + 'の力は約 ' + figure(v.recruit.grid.candidates[o.chosen].grown);
    else {
      var a = cellAt(now, no);
      var b = cellAt(then, no);
      var why = !other ? name + 'を取ると、' : runs === no ? name + 'は、' + no + '区を走る見込み。' : runs === null ? name + 'は控え。' : name + 'が' + runs + '区を走ると、';
      want = why + season() + 'の' + no + '区は' + (a.value === b.value ? power(b) + ' のまま' : power(a) + '→' + power(b));
    }
    var got = kit.texts(ctx, '.change').join();
    return got === want + note ? '' : '緑の帯が「' + got + '」（「' + want + note + '」のはず）';
  }

  // カード・帯・主ボタン・表が、そろって合っているか
  function stateProblem(ctx, v, o) {
    o = model(o);
    var bad = cardsProblem(ctx, v, o) || bandProblem(ctx, v, o);
    if (bad) return bad;
    if (!o.table) return kit.all(ctx, '.sheet').length ? '板が開いている' : kit.primaryProblem(ctx, family(v.recruit.candidates[o.chosen].name) + 'を取る');
    var words = kit.texts(ctx, '.say').join();
    if (words !== family(v.recruit.candidates[o.chosen].name) + grown(v, o.chosen)) return '見込みが「' + words + '」';
    var legend = ctx.root.querySelector('.legend');
    if (legend.textContent !== (v.recruit.grid.isLastYear ? '最後の年。来年はない' : '候補を押すと選べる＝4年。来年はいない')) return '意味が「' + legend.textContent + '」';
    var cell = ctx.root.querySelector('[data-look="leave"] > .rank');
    if (cell && getComputedStyle(legend.querySelector('i')).backgroundColor !== getComputedStyle(cell).backgroundColor) return '見本の色が、表の色と違う';
    return tableProblem(ctx, v, o.picks, o.chosen);
  }

  // ---- 表 ----

  function band(ctx, key) { // 段の中身：「1:C 53」「6:抜け」
    return kit.all(ctx, '[data-band="' + key + '"] .matrix-cell').filter(function (n) { return n.textContent; }).map(function (n) { return n.getAttribute('data-section') + ':' + n.textContent; }).join();
  }
  // 表の中身が view と recruitBoard のとおりか（picks を取っていて、chosen を選んでいる所）。違えば理由
  function tableProblem(ctx, v, picks, chosen) {
    var grid = v.recruit.grid;
    var now = board(picks);
    var then = board(picks.concat(chosen));
    var last = grid.isLastYear;
    var labels = kit.texts(ctx, '.matrix-label').join('|');
    if (labels !== ['', 'いま', (last ? '正月' : '来年') + ' 約', '＋' + family(v.recruit.candidates[chosen].name)].join('|')) return '左の字が違う: ' + labels;
    if (kit.texts(ctx, '.matrix-no').join() !== v.recruit.sections.map(function (s) { return s.name; }).join()) return '区の見出しが違う';
    if (band(ctx, 'now') !== grid.now.map(function (n) { return n.no + ':' + figure(n); }).join()) return '「いま」が違う: ' + band(ctx, 'now');
    if (band(ctx, 'next') !== now.next.map(function (n) { return n.no + ':' + (n.id === null ? '抜け' : figure(n)); }).join()) return '「来年」が違う: ' + band(ctx, 'next');
    var moved = then.next.filter(function (n, i) { return n.value !== now.next[i].value; });
    if (band(ctx, 'plus') !== moved.map(function (n) { return n.no + ':' + figure(n); }).join()) return '「＋」の段が違う: ' + band(ctx, 'plus');
    if (kit.texts(ctx, '.matrix-whole').join() !== (moved.length ? '' : runsAt(then.next, v.recruit.candidates[chosen].id) !== null ? '数は変わらない' : season() + 'は控えの見込み')) return '「＋」の1文が違う';
    function look(sel) { return kit.all(ctx, sel).map(function (n) { return n.getAttribute('data-section'); }).join(); }
    if (look('[data-band="now"] [data-look="leave"]') !== grid.now.filter(function (n) { return n.leaves && !last; }).map(function (n) { return n.no; }).join()) return '「いま」の、4年の色が違う';
    if (look('[data-band="next"] [data-look="gap"]') !== now.next.filter(function (n) { return n.id === null; }).map(function (n) { return n.no; }).join()) return '「抜け」の色が違う';
    if (look('[data-band="next"] [data-look="down"]') !== now.next.filter(function (n, i) { return n.id !== null && !last && n.value < grid.now[i].value; }).map(function (n) { return n.no; }).join()) return '弱くなる区間の色が違う';

    var got = rows(ctx).map(function (n) { return n.textContent; }).join('／');
    var want = grid.candidates.map(function (g) {
      var c = v.recruit.candidates[g.index];
      var turn = picks.indexOf(g.index);
      return family(c.name) + (c.like ? c.like.mark : '') + c.read.label + g.next.map(figure).join('') + (turn >= 0 ? (turn + 1) + '人目（押すと取り消し）' : now.suggest.index === g.index ? 'おすすめ' : '');
    }).join('／');
    if (got !== want) return '候補の行が違う: ' + got;
    // 濃い印は、選んでいる子と、取った子が走る見込みの所だけ
    var runs = rows(ctx).map(function (n) {
      return Array.prototype.map.call(n.querySelectorAll('[data-look="run"]'), function (x) { return x.getAttribute('data-field').slice(8); }).join();
    }).join('／');
    var wantRuns = grid.candidates.map(function (g) {
      var id = v.recruit.candidates[g.index].id;
      return (picks.indexOf(g.index) >= 0 ? now : g.index === chosen ? then : { next: [] }).next.filter(function (n) { return n.id === id; }).map(function (n) { return n.no; }).join();
    }).join('／');
    if (runs !== wantRuns) return '走る見込みの印が違う: ' + runs;

    var mates = kit.all(ctx, '[data-roster="mates"] > [data-person]').map(function (n) { return n.textContent + (n.getAttribute('data-tone') || ''); }).join('／');
    var names = {};
    v.members.forEach(function (m) { names[m.id] = m; });
    var wantMates = grid.members.map(function (g) {
      var m = names[g.memberId];
      return family(m.name) + m.grade + '年' + (m.like ? m.like.mark : '') + g.now.map(figure).join('') + (g.leaves && !last ? 'leave' : '');
    }).join('／');
    if (mates !== wantMates) return '部員の行が違う: ' + mates;
    var at = kit.all(ctx, '[data-roster="mates"] > [data-person]').map(function (n) {
      return Array.prototype.map.call(n.querySelectorAll('[data-look]'), function (x) { return x.getAttribute('data-field').slice(8); }).join();
    }).join('／');
    return at === grid.members.map(function (g) { return g.at || ''; }).join('／') ? '' : '部員の、走る区間の印が違う: ' + at;
  }

  function grown(v, chosen) {
    var g = v.recruit.grid.candidates[chosen];
    var grade = Math.min(4, v.years - v.year + 1);
    var s = g.spread;
    return (grade > 1 ? grade + '年生で ' : '総合 ') + (s ? figure(s.hit) + ' か ' + figure(s.miss) + (s.percent === 50 ? '（半々）' : '（当たり' + s.percent + '%）') : '約' + figure(g.grown));
  }
  test('おすすめの区間と人がはじめから選ばれ、区間を押すと人が、人を押すと緑の帯と主ボタンが替わる。どの区間の、だれでも', once(fresh(function (ctx) {
    var v = ui.view();
    var bad = stateProblem(ctx, v, {});
    if (bad) return bad;
    if (chosenOf(ctx) !== board([]).suggest.index) return 'おすすめの人が選ばれていない';
    click(ctx, 'section-other');
    var seen = {};
    for (var n = 1; n <= 9; n++) {
      var section = n > 8 ? 'future' : n;
      click(ctx, 'section-' + section);
      bad = stateProblem(ctx, v, { section: section, wide: true });
      if (bad) return section + '：' + bad;
      click(ctx, 'more');
      for (var i = 0; i < v.recruit.candidates.length; i++) {
        click(ctx, 'candidate-' + i);
        bad = stateProblem(ctx, v, { section: section, chosen: i, wide: true, more: true });
        if (bad) return section + ' の ' + v.recruit.candidates[i].name + '：' + bad;
        seen[kit.texts(ctx, '.change').join()] = true;
      }
    }
    return Object.keys(seen).length > 6 || v.recruit.grid.isLastYear || 'だれを押しても、帯が同じ';
  })));

  // いろいろな契約の、1〜3年目の春の3人とも：触らなければ、おすすめの人が、いちばん上で選ばれている（力がいちばん強いとは限らない）
  test('たくさんの契約の、どの春の何人目でも、おすすめの人がはじめから選ばれていて、カードのいちばん上にいる', once(kit.restoring(function (ctx) {
    var seen = 0;
    var weaker = 0;
    for (var seed = 1; seed <= 20; seed++) {
      ui.sample.reach({ seed: seed, ai: ui.sample.STRONG, until: function (v) { return v.phase === 'recruit'; } });
      for (var step = 0; step < 60 && ui.view().phase !== 'contract' && ui.view().year <= 3; step++) {
        if (ui.view().phase === 'recruit') {
          var picks = [];
          for (var n = 0; n < 3; n++) {
            ui.show('recruit', { picks: picks });
            var tip = board(picks).suggest.index;
            var cards = kit.all(ctx, '.choose[data-size="big"] .opt');
            var where = 'シード' + seed + 'の' + ui.view().year + '年目の' + (n + 1) + '人目：';
            if (chosenOf(ctx) !== tip) return where + 'おすすめの人が選ばれていない';
            if (!cards[0].querySelector('.opt-best') || !cards[0].querySelector('input').checked) return where + 'おすすめの人が、いちばん上にいない';
            var powers = cards.map(function (c) { return Number(c.querySelector('.opt-figure strong').textContent.replace(/[^0-9]/g, '')); });
            if (powers[1] > powers[0]) weaker++;
            // 理由の区間が、緑の帯に出ている（区間のない理由は、「先の楽しみ」の札と、4年か最後の正月の力の帯）
            var why = board(picks).suggest.reason.section;
            if (kit.texts(ctx, '.change-lead').join().indexOf(why ? 'の' + why.no + '区は' : 'の力は') < 0) return where + '緑の帯に、おすすめの理由が出ていない：' + kit.texts(ctx, '.change-lead').join();
            seen++;
            picks = picks.concat(tip);
          }
        }
        ui.step(Dopa.sim.choose(ui.app.state, ui.sample.STRONG));
      }
    }
    return { ok: weaker > 0, detail: seen + '回のうち、力が2番目以下のおすすめが ' + weaker + '回' };
  })));

  // どの区間を選んでも、おすすめの区間のカードに、人のカードと同じ黄色の札が1つだけある
  // 人のカードの札は、いちばん上の3人におすすめの人がいないとき、出ていない
  test('「おすすめ」の札は、いつもおすすめの区間のカードに1つ。ほかの区間を選んでも残り、押すと戻れて、字に重ならない', fresh(function (ctx) {
    function badge() {
      var list = kit.all(ctx, '.choose[data-size="mini"] .opt-best');
      var best = board([]).suggest.reason.section;
      if (list.length !== 1) return '札が ' + list.length;
      var input = list[0].closest('.opt').querySelector('input');
      if (input.value !== (best ? String(best.no) : 'future')) return input.value + ' に付いている';
      if (input.getAttribute('aria-label').indexOf('おすすめ') < 0) return '読み上げの名前にない';
      var person = ctx.root.querySelector('.choose[data-size="big"] .opt-best');
      var own = getComputedStyle(list[0]);
      if (person && (own.backgroundColor !== getComputedStyle(person).backgroundColor || own.color !== getComputedStyle(person).color)) return '人のカードと色が違う';
      var r = list[0].getBoundingClientRect();
      var hit = kit.all(ctx, '.recruit .ask, .choose[data-size="mini"] .opt-title > span, .choose[data-size="mini"] .opt-sub').filter(function (n) {
        var b = kit.inkRect(n.matches('.ask') ? n.firstChild : n);
        return r.left < b.right - 1 && b.left < r.right - 1 && r.top < b.bottom - 4 && b.top < r.bottom - 4; // 字の箱の、上下の余りの4pxまでは数えない
      });
      return hit.length ? '「' + hit[0].textContent + '」に重なる' : '';
    }
    if (badge()) return 'はじめ：' + badge();
    var tip = radio(ctx, 'section');
    click(ctx, 'section-other');
    for (var n = 1; n <= 9; n++) {
      var key = n > 8 ? 'future' : String(n);
      click(ctx, 'section-' + key);
      if (badge()) return key + ' を選んだあと：' + badge();
    }
    click(ctx, 'section-' + tip);
    return !badge() && radio(ctx, 'section') === tip && chosenOf(ctx) === board([]).suggest.index || '押して戻ると、おすすめの人が選ばれない';
  }));

  // 緑の帯が、問いとほかの区間を見せるとき：本人がそこを走る／本人はほかを走り、前からいる人がそこへ動く（問いの区間を走るときも）。最後の年も。いちばん長い名前でも1行
  test('緑の帯：問いとほかの区間が良くなるときは、その子の走る区間を先に言う。いつも本当で、1行に入る', once(kit.restoring(function (ctx) {
    var original = ui.view;
    var seen = {};
    var springs = [[1, 1], [3, 10], [15, 10]]; // シードと年。最後の年に、両方の形があるもの
    try {
      for (var k = 0; k < springs.length * 2; k++) {
        ui.view = original;
        var at = springs[k >> 1];
        ui.sample.reach({ seed: at[0], ai: ui.sample.STRONG, until: function (v) { return v.phase === 'recruit' && v.year === at[1]; } });
        var v = k % 2 ? ui.longName.apply(original()) : original();
        ui.view = function () { return v; };
        for (var no = 1; no <= 8; no++) {
          for (var i = 0; i < v.recruit.candidates.length; i++) {
            ui.show('recruit', { section: no, chosen: i });
            var where = 'シード' + at + 'の' + no + '区で ' + v.recruit.candidates[i].name + '：';
            var bad = bandProblem(ctx, v, model({ section: no, chosen: i })) || kit.layoutProblem(ctx);
            if (bad) return where + bad;
            var lead = ctx.root.querySelector('.change-lead');
            if (kit.inkRect(lead).height > 20) return where + '帯の上の行が、2行になる：' + lead.textContent;
            var shown = Number(lead.textContent.match(/の([1-8])区は$/)[1]);
            var says = lead.textContent.match(/([1-8])区を走る見込み。|([1-8])区を走ると、/);
            var runs = runsAt(board([i]).next, v.recruit.candidates[i].id);
            if (!!says !== (shown !== no) || says && Number(says[1] || says[2]) !== runs) return where + '走る区間が違う：' + lead.textContent;
            if (says) seen[(v.recruit.grid.isLastYear ? '最後の年' : '') + (says[1] ? '本人' : '動く')] = true;
          }
        }
      }
    } finally {
      ui.view = original;
    }
    return Object.keys(seen).length === 4 || '出た形が ' + Object.keys(seen).join();
  })));

  // seed をいくつか通して、3人とも：カードと帯と表が合い、走る人に「控え」と言わない（H-033）
  test('何年分の春でも、カードと帯と表が合う。走る見込みの人に、控えと言わない', once(kit.restoring(function (ctx) {
    for (var seed = 1; seed <= 3; seed++) {
      ui.sample.reach({ seed: seed, ai: ui.sample.STRONG, until: function (v) { return v.phase === 'recruit'; } });
      for (var step = 0; step < 400 && ui.view().phase !== 'contract'; step++) {
        if (ui.view().phase === 'recruit') {
          ui.show('recruit');
          var v = ui.view();
          var picks = [];
          for (var n = 0; n < 3; n++) {
            var bad = stateProblem(ctx, v, { picks: picks });
            if (bad) return 'シード' + seed + 'の' + v.year + '年目の' + (n + 1) + '人目：' + bad;
            for (var i = 0; i < 6; i++) {
              if (picks.indexOf(i) >= 0) continue;
              ui.show('recruit', { picks: picks, chosen: i, table: true });
              bad = stateProblem(ctx, v, { picks: picks, chosen: i, table: true });
              if (bad) return 'シード' + seed + 'の' + v.year + '年目に ' + i + '：' + bad;
            }
            picks = picks.concat(board(picks).suggest.index);
            if (n < 2) ui.show('recruit', { picks: picks });
          }
        }
        ui.step(Dopa.sim.choose(ui.app.state, ui.sample.STRONG));
        if (ui.view().year > 4) break;
      }
    }
    return true;
  })));

  test('全員の表：候補を押すと、板を閉じずに選べて、問いの区間が、その人の走る所に替わる。取った子を押すと取り消し。板の外・とじるで、選びが残る', fresh(function (ctx) {
    var v = ui.view();
    kit.primary(ctx).click();
    var first = best3()[0];
    click(ctx, 'table');
    var body = ctx.root.querySelector('.sheet-body');
    body.scrollTop = 40;
    var kept = body.scrollTop;
    for (var i = 0; i < 6; i++) {
      if (i === first) continue;
      click(ctx, 'row-' + i);
      var section = runsAt(board([first, i]).next, v.recruit.candidates[i].id) || 'future';
      var bad = stateProblem(ctx, v, { picks: [first], section: section, chosen: i, table: true });
      if (bad) return i + '：' + bad;
      if (ctx.root.querySelector('.sheet-body').scrollTop !== kept) return '押すと、板の中の送った位置が動く';
    }
    click(ctx, 'row-' + first); // 取り消す
    section = runsAt(board([first]).next, v.recruit.candidates[first].id) || 'future';
    bad = stateProblem(ctx, v, { section: section, chosen: first, table: true });
    if (bad) return '取り消したあと：' + bad;
    ctx.root.querySelector('.sheet-back').click(); // 板の外
    if (stateProblem(ctx, v, { section: section, chosen: first })) return '閉じたあと：' + stateProblem(ctx, v, { section: section, chosen: first });
    click(ctx, 'table');
    click(ctx, 'sheet-close');
    return stateProblem(ctx, v, { section: section, chosen: first }) || true;
  }));

  // 板を開いて試す
  function opened(fn) {
    return kit.restoring(function (ctx) {
      if (!ctx.root.querySelector('.matrix') || ui.app.local.profile) { ui.show('recruit', { picks: ui.app.local.picks, table: true }); }
      return fn(ctx);
    });
  }
  test('列の左右は、見出し・段・候補・部員で 1px 以内でそろう', opened(function (ctx) {
    var columns = kit.all(ctx, '.matrix-no').map(function (n) { return n.getBoundingClientRect(); });
    var lines = kit.all(ctx, '.matrix-band, .matrix-row').map(function (n) { return Array.prototype.slice.call(n.querySelectorAll('.matrix-cell')); }).filter(function (l) { return l.length; });
    if (lines.length < 17) return '段と行が ' + lines.length;
    for (var i = 0; i < lines.length; i++) {
      if (lines[i].length !== columns.length) return (i + 1) + '行目のマスが ' + lines[i].length;
      for (var n = 0; n < columns.length; n++) {
        var r = lines[i][n].getBoundingClientRect();
        if (Math.abs(r.left - columns[n].left) > 1 || Math.abs(r.right - columns[n].right) > 1) return (i + 1) + '行目の ' + (n + 1) + ' マス目が、見出しからずれている';
      }
    }
    return true;
  }));

  // いちばん上から見たとき、帯と緑の帯のあいだに、問い2つ・区間のカード・人のカード3枚・下線の字が、全部見えるか（使える高さ560 以上で。「ほか」を開いているときは、見ない）
  function firstLook(ctx) {
    if (kit.room() < 560 || kit.all(ctx, '.opt').length > 6) return '';
    globalThis.scrollTo(0, 0);
    var top = ctx.root.querySelector('.hud').getBoundingClientRect().bottom;
    var foot = main(ctx).querySelector('.foot').getBoundingClientRect().top;
    var hidden = kit.all(ctx, '.ask, .opt').filter(function (n) {
      var r = n.getBoundingClientRect();
      return r.top < top - 1 || r.bottom > foot + 1;
    });
    return hidden.length ? hidden[0].className + ' が ' + Math.round(hidden[0].getBoundingClientRect().bottom) + 'px まであり、送らないと見えない（見えるのは ' + Math.round(foot) + 'px まで）' : '';
  }
  test('問いと、選ぶカードと、緑の帯と、主ボタンが、送らずに見える', fresh(function (ctx) {
    return firstLook(ctx) || true;
  }));

  test('板の中で送っても、区の見出しと段が、上に残る', opened(function (ctx) {
    var box = ctx.root.querySelector('.sheet-body');
    box.scrollTop = ctx.root.querySelector('.matrix').offsetTop + 120;
    var top = ctx.root.querySelector('.matrix-top').getBoundingClientRect().top - box.getBoundingClientRect().top;
    box.scrollTop = 0;
    return Math.abs(top) <= 1 || '見出しが、板の上端から ' + top + 'px';
  }));

  // ---- 選ぶ ----

  test('何も触らずに主ボタンを3回で、おすすめの3人が入って練習の画面になる', fresh(function (ctx) {
    var v = ui.view();
    var want = best3();
    for (var i = 0; i < 3; i++) {
      var bad = stateProblem(ctx, v, { picks: want.slice(0, i) });
      if (bad) return (i + 1) + '人目：' + bad;
      if (chosenOf(ctx) !== want[i]) return (i + 1) + '人目に、おすすめの人が選ばれていない';
      kit.primary(ctx).click();
    }
    if (joined() !== idsOf(v, want)) return '入部した部員が違う: ' + joined();
    return ui.app.screen === 'train' || '画面が ' + ui.app.screen;
  }));

  test('別の候補を取る → 表で取り消し（その子が選ばれている）→ 取り直す → 進む', fresh(function (ctx) {
    var v = ui.view();
    var tip = board([]).suggest.index;
    var other = v.recruit.candidates.map(function (c) { return c.index; }).filter(function (i) { return i !== tip; });
    function at(picks, i) { return { picks: picks, chosen: i, section: runsAt(board(picks.concat(i)).next, v.recruit.candidates[i].id) || 'future' }; }
    function take(i) { click(ctx, 'table'); click(ctx, 'row-' + i); click(ctx, 'sheet-close'); }
    take(other[0]);
    kit.primary(ctx).click();
    var bad = stateProblem(ctx, v, { picks: [other[0]] });
    if (bad) return '1人目のあと：' + bad;
    take(other[1]);
    kit.primary(ctx).click();
    take(other[0]); // 1人目を取り消す
    bad = stateProblem(ctx, v, at([other[1]], other[0]));
    if (bad) return '取り消したあと：' + bad;
    kit.primary(ctx).click();
    take(other[2]);
    bad = stateProblem(ctx, v, at([other[1], other[0]], other[2]));
    if (bad) return '取り直したあと：' + bad;
    kit.primary(ctx).click();
    return joined() === idsOf(v, other.slice(0, 3)) || '入部した部員が違う: ' + joined();
  }));

  test('顔を押すと、その候補の詳細が開く。閉じても、取った子と選びかけはそのまま', fresh(function (ctx) {
    var v = ui.view();
    kit.primary(ctx).click();
    var plain = ctx.root.cloneNode(true);
    var on = kit.all(ctx, '.opt-who').map(function (n) { return Number(n.getAttribute('data-key').slice(5)); });
    if (on.length !== 3) return '押せる顔が ' + on.length;
    for (var i = 0; i < on.length; i++) {
      click(ctx, 'face-' + on[i]);
      var name = kit.texts(ctx, '.sheet-name').join();
      click(ctx, 'profile-close');
      if (name !== v.recruit.candidates[on[i]].name) return '開いたのが「' + name + '」';
      if (!ctx.root.isEqualNode(plain)) return '閉じると、画面が変わっている';
    }
    return true;
  }));

  // 見せていない5つの能力（合計は同じ）と本当の素質だけを替えた state でも、文字も属性も1つも変わらない
  test('候補の能力と本当の素質が、どこにも（属性にも）出ない', kit.restoring(function (ctx) {
    var state = ui.app.state;
    var looks = [null, 'genius', 'lazy'].map(function (pace) {
      var other = JSON.parse(JSON.stringify(state));
      if (pace) {
        other.candidates.forEach(function (c) {
          var keys = Object.keys(c.abilities);
          var values = keys.map(function (k) { return c.abilities[k]; });
          keys.forEach(function (k, i) { c.abilities[k] = values[(i + 2) % keys.length]; });
          c.pace = pace;
        });
      }
      ui.app.state = other;
      ui.show('recruit');
      var list = [ctx.root.cloneNode(true)];
      kit.all(ctx, '.opt-who')[0].click();
      list.push(ctx.root.cloneNode(true));
      click(ctx, 'profile-close');
      kit.primary(ctx).click();
      click(ctx, 'table');
      other.candidates.forEach(function (_, i) { click(ctx, 'row-' + i); list.push(ctx.root.cloneNode(true)); });
      return list;
    });
    return looks.every(function (x) { return x.every(function (n, i) { return n.isEqualNode(looks[0][i]); }); }) || '替えると、画面のどこかが変わる';
  }));

  // ---- 送ると見えるもの ----

  test('板の下のいまの部員は、全員が共通の行で、5つの能力まで見える。左の札と適性は、上の表のとおり', opened(function (ctx) {
    var v = ui.view();
    var want = v.members.map(function (m) {
      var s = v.recruit.sections.filter(function (x) { return x.runner.memberId === m.id; })[0];
      return kit.personText(m, { tag: s ? s.name : '控え', side: s ? '適性' + figure(s.runner) : null });
    }).join('／');
    var got = kit.texts(ctx, '[data-roster="members"] > [data-person]').join('／');
    if (got !== want) return '違う: ' + got;
    var first = kit.all(ctx, '.mates')[0].getBoundingClientRect().top;
    return first > ctx.root.querySelector('.matrix').getBoundingClientRect().bottom || '表より上にある';
  }));

  var UNSAVED = 'この端末では保存できません。遊べますが、閉じると消えます';
  test('保存できなかった知らせは、書けなかったときだけ、下線の字のすぐ下に出る', function (ctx) {
    var got = kit.texts(ctx, '.notice').join('｜');
    if (got !== (ctx.params.preset === 'unsaved' ? UNSAVED : '')) return '知らせが「' + got + '」';
    var notice = ctx.root.querySelector('.notice');
    return !notice || notice.previousElementSibling.classList.contains('links') || '下線の字のすぐ下にない';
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
        var note = kit.texts(ctx, '.leave .look').join();
        if (button.textContent !== 'タイトルへ' || note !== (ok ? 'この年の春まで、保存してある' : '')) return button.textContent + '：' + note;
        if (kit.texts(ctx, '.notice').join() !== (ok ? '' : UNSAVED)) return '保存できない知らせが違う';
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

  // ---- まず出ない、いちばん長い文字（view の写しで描く。state には触らない） ----

  var full = { rank: 'S', value: 100 };
  function longView(base, n) {
    var v = JSON.parse(JSON.stringify(base));
    var suits = Dopa.config.member.types.map(function (t) { return Dopa.member.viewSuits(t.key); });
    var paces = Dopa.config.member.paces;
    v.year = n % v.years + 1;
    v.recruit.sections.forEach(function (s) { Object.assign(s.runner, full); });
    v.recruit.grid.now.forEach(function (c) { Object.assign(c, full); });
    v.recruit.grid.members.forEach(function (g) { g.now.forEach(function (c) { Object.assign(c, full); }); });
    v.recruit.grid.candidates.forEach(function (g, i) {
      g.next.forEach(function (c) { Object.assign(c, full); });
      Object.assign(g, { grown: full, spread: (i + n) % 3 ? { hit: full, miss: full, percent: 45 } : null });
    });
    v.recruit.candidates.forEach(function (c, i) {
      Object.assign(c, { total: 100, rank: 'S', sections: suits[(i + n) % suits.length], like: kit.likes[(i + n) % kit.likes.length], read: (i + n) % 2 ? kit.longRead : kit.reads[(i + n) % kit.reads.length] });
    });
    v.members.forEach(function (m, i) {
      Object.assign(m, { total: 100, rank: 'S', sections: suits[(i + n) % suits.length], like: kit.likes[(i + n) % kit.likes.length], last: [kit.longLast(), { ran: false }, null][i % 3] });
      if (i % 2) Object.assign(m, { pace: null, read: kit.reads[(i + n) % kit.reads.length] });
      else Object.assign(m, { pace: Dopa.member.viewPace(paces[(i + n) % paces.length].key), read: null });
      m.titles = i % 3 === 2 ? [] : kit.longTitles.slice(i % 3 ? -1 : 0); // なし、全部、いちばん長い名前（6文字）
      m.abilities.forEach(function (a) { Object.assign(a, full); });
    });
    return v;
  }
  test('名前・数・理由・称号がいちばん長くても、崩れず、選ぶカードが送らずに見える', withView(function (ctx, original) {
    var base = JSON.parse(JSON.stringify(original()));
    if (!ui.longName.on()) base = ui.longName.apply(base);
    var real = Dopa.engine.recruitBoard;
    try {
      for (var n = 0; n < 10; n++) {
        var v = longView(base, n);
        ui.view = function () { return v; };
        // 数は100、理由は5つを順に、区間は8つを順に。「抜け」は1区と8区（端の列）
        Dopa.engine.recruitBoard = function (state, picks) {
          var b = real(state, picks);
          b.next.forEach(function (c, i) {
            if (!picks.length && i % 7 === 0) Object.assign(c, { id: null, value: null, rank: null, down: false });
            else Object.assign(c, full, { value: picks.length && i % 2 ? 99 : 100, down: i % 3 === 1 });
          });
          if (b.suggest) b.suggest.reason = { key: ['leave', 'empty', 'faster', 'grow', 'bench'][n % 5], section: n % 5 < 3 ? v.recruit.sections[n % 8] : null };
          return b;
        };
        ui.show('recruit');
        for (var step = 0; step < 3; step++) {
          var bad = kit.layoutProblem(ctx) || ui.rosterProblems(ctx.root)[0] || firstLook(ctx);
          if (bad) return n + ' の ' + step + '：' + bad;
          if (step < 2) kit.primary(ctx).click();
        }
        // 2人取ったあとの、全部の区間・全部の候補と、全員の表
        click(ctx, 'section-other');
        click(ctx, 'more');
        if (kit.layoutProblem(ctx)) return n + ' の全部：' + kit.layoutProblem(ctx);
        click(ctx, 'table');
        if (kit.layoutProblem(ctx) || ui.rosterProblems(ctx.root)[0]) return n + ' の表：' + (kit.layoutProblem(ctx) || ui.rosterProblems(ctx.root)[0]);
      }
      return true;
    } finally {
      Dopa.engine.recruitBoard = real;
    }
  }));

  // 共通の選手の行を、練習と区間エントリーで使うときの形（伸びた数、覚醒・故障の札、2段目の秒、色の板、押せる行）でも崩れない
  test('共通の選手の行は、伸びた数・故障の札・色の板・押せる行が付いても、崩れず、項目の場所が動かない', withView(function (ctx, original) {
    var base = longView(ui.longName.on() ? original() : ui.longName.apply(original()), 0);
    ui.view = function () { return base; };
    ui.show('recruit', { table: true });
    var tags = [{ text: '4区', tone: 'section' }, { text: '覚醒', tone: 'good' }, { text: '故障', tone: 'bad' }, { text: '補欠', tone: 'rest' }];
    [false, true].forEach(function (press) {
      var box = ctx.root.querySelector('.roster');
      box.parentNode.replaceChild(ui.parts.roster({
        name: 'members',
        rows: base.members.map(function (m, i) {
          return {
            member: m, tag: tags[i % 4], side: i % 3 ? [ui.parts.rank('C', 52), ' 22秒'] : null, marks: i % 2 ? ['speed', 'nerve'] : [],
            gains: i % 3 ? { speed: 16, stamina: 16, mountain: 16, rough: 16, nerve: 16 } : {}, onclick: press ? function () {} : null, key: 'x' + i,
          };
        }),
      }), box);
      var bad = kit.layoutProblem(ctx) || ui.rosterProblems(ctx.root)[0] || (press && kit.all(ctx, '.person-press').length !== base.members.length ? '押せない' : '');
      if (bad) throw new Error(bad);
      if (kit.all(ctx, '.person-gain').length !== base.members.filter(function (_, i) { return i % 3; }).length * 5) throw new Error('伸びた数が出ていない');
    });
    return true;
  }));

  test('いちばん下まで送ると、「タイトルへ」が主ボタンに隠れない', kit.restoring(function (ctx) {
    globalThis.scrollTo(0, document.documentElement.scrollHeight);
    var end = main(ctx).querySelector('.body').lastChild.getBoundingClientRect().bottom;
    var foot = main(ctx).querySelector('.foot').getBoundingClientRect();
    if (end > foot.top + 1) return '下端 ' + end + ' がボタンの帯 ' + foot.top + ' に隠れる';
    return Math.abs(foot.bottom - globalThis.innerHeight) <= 1 || 'ボタンの帯が下に付いていない';
  }));
})();
