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

  // まっさらな状態から始める（おすすめの案が選ばれた所）
  function fresh(fn) {
    return kit.restoring(function (ctx) {
      ui.show('recruit');
      return fn(ctx);
    });
  }
  function click(ctx, key) {
    ctx.root.querySelector('[data-key="' + key + '"]').click();
  }
  function isSingle(ctx) {
    return !!ctx.root.querySelector('.candidates');
  }
  // 「1人ずつ選ぶ」を開いてから試す
  function single(fn) {
    return fresh(function (ctx) {
      click(ctx, 'mode');
      return fn(ctx);
    });
  }
  function cards(ctx) {
    return kit.all(ctx, '.candidate');
  }
  function picked(ctx) {
    return cards(ctx).map(function (b, i) { return b.getAttribute('aria-pressed') === 'true' ? i : -1; }).filter(function (i) { return i >= 0; }).join();
  }
  function sorted(list) {
    return list.slice().sort(function (a, b) { return a - b; }).join();
  }
  function chosen(ctx) { // 選んでいる案の key
    var on = kit.all(ctx, '.pick input').filter(function (n) { return n.checked; });
    if (on.length !== 1) throw new Error('選んでいる札が ' + on.length + ' 枚');
    return on[0].value;
  }
  function planOf(v, key) {
    return v.recruit.plans.filter(function (p) { return p.key === key; })[0];
  }
  function family(name) {
    return name.split(' ')[0];
  }
  function figure(x) {
    return x.rank + ' ' + x.value;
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

  test('上の帯が view のとおり', function (ctx) {
    return kit.hudProblem(ctx) || true;
  });

  // 「弱い」は、表の数と食い違って見えることがある（4区 C59 に付いて、1区 D46 に付かない）ので、どこにも出さない（D-053 の4）。
  // 素質の説明（view の note）だけは別
  test('「弱い」の字が、画面にも読み上げの文にもない。表の印の見本と意味が出ている', function (ctx) {
    var shown = ctx.root.cloneNode(true);
    Array.prototype.forEach.call(shown.querySelectorAll('.talent-notes'), function (n) { n.remove(); });
    var hit = kit.spoken(shown).match(/.{0,12}弱[い点].{0,12}/);
    if (hit) return '残っている: ' + hit[0];
    var legend = ctx.root.querySelector('.legend');
    if (legend.textContent !== '＝補強がいちばん効く区間') return '意味が「' + legend.textContent + '」';
    function look(n) { var c = getComputedStyle(n); return c.backgroundColor + c.borderTopColor; }
    var frame = ctx.root.querySelector('.strength-weak');
    return !frame || look(legend.firstChild) === look(frame) || '見本の色が、表の印と違う';
  });

  test('見本の条件', function (ctx) {
    var v = ui.view();
    var best = v.recruit.plans[0];
    if (kit.sampleProblem(ctx)) return kit.sampleProblem(ctx);
    if (ctx.params.preset === 'members') {
      var top = ctx.root.querySelector('.mates').getBoundingClientRect().top - ui.usable().top;
      return (top >= -1 && top < 12) || '部員の一覧が、使える場所の上端から ' + top + 'px';
    }
    if (globalThis.scrollY) return '送ってある: ' + globalThis.scrollY;
    if (ctx.params.preset === 'pick') return picked(ctx) === sorted(best.picks) || 'はじめから入っているのが ' + picked(ctx);
    if (isSingle(ctx)) return '1人ずつ選ぶ所が開いている';
    return chosen(ctx) === (ctx.params.preset === 'gamble' ? 'gamble' : best.key) || '選んでいる案が ' + chosen(ctx);
  });

  // ---- 3人組の案 ----

  function headline(v, plan) {
    var last = v.year === v.years;
    return {
      fill: function () { return '補強したい' + plan.reason.section.name + 'に向く子を入れる'; },
      fillNext: function () { return v.recruit.weak[0].name + 'に向く子がいない。次に補強したい' + plan.reason.section.name + 'に向く子を入れる'; },
      now: function () { return last && !plan.next.length ? '総合の高い3人。この正月は控え' : '総合の高い3人'; },
      gamble: function () { return '大化けに賭ける'; },
    }[plan.reason.key]();
  }
  function cardText(v, plan) {
    var c = v.recruit.candidates;
    var grade = v.years - v.year + 1;
    var spread = plan.spread;
    return (plan.best ? 'おすすめ' : '') + headline(v, plan) +
      plan.picks.map(function (i) { return family(c[i].name) + kit.suitsText(c[i].sections); }).join('') +
      (grade > 1 ? '来年' : '正月') + (plan.next.length ? '約' + plan.next.map(function (n) { return n.no + '区' + figure(n); }).join('') : '3人とも控えの見込み') +
      (grade > 1 ? grade + '年生で' : '総合') + (spread
      ? figure(spread.hit) + ' か ' + figure(spread.miss) + (spread.percent === 50 ? '（半々）' : '（当たり' + spread.percent + '%）') + family(c[spread.index].name)
      : '約' + figure(plan.grown));
  }
  test('案の札は3枚まで。おすすめは1つで先頭、はじめから選ばれている。中身は view のとおり', fresh(function (ctx) {
    var v = ui.view();
    var got = kit.texts(ctx, '.pick');
    if (got.length < 2 || got.length > 3) return got.length + '枚';
    var want = v.recruit.plans.map(function (p) { return cardText(v, p); });
    if (got.join('／') !== want.join('／')) return '違う: ' + got.join('／');
    if (kit.all(ctx, '.pick').map(function (n) { return n.hasAttribute('data-best'); }).join() !== ['true', 'false', 'false'].slice(0, got.length).join()) return 'おすすめが先頭の1枚でない';
    return chosen(ctx) === v.recruit.plans[0].key || 'おすすめが選ばれていない';
  }));

  // 「いま」の段と、下の段（key）
  function tableProblem(ctx, v, key, label, cells, whole) {
    var list = v.recruit.sections;
    if (kit.texts(ctx, '.strength-no').join() !== list.map(function (s) { return s.name; }).join()) return '区間の列が違う';
    var weak = kit.all(ctx, '.strength-weak').map(function (n) { return n.getAttribute('data-weak'); }).join();
    if (weak !== list.filter(function (s) { return s.weak; }).map(function (s) { return s.no; }).join()) return '補強したい区間の枠が違う: ' + weak;
    if (kit.texts(ctx, '.strength-label').slice(0, 2).join() !== 'いま,' + label) return '段の名前が違う';
    function row(name) { return kit.all(ctx, '.strength-cell[data-row="' + name + '"]').map(function (n) { return n.getAttribute('data-section') + ':' + (n.querySelectorAll('i').length || n.textContent); }).join(); }
    if (row('now') !== list.map(function (s) { return s.no + ':' + figure(s.runner); }).join()) return '「いま」が違う: ' + row('now');
    if (row(key) !== cells) return '「' + label + '」が違う: ' + row(key);
    return kit.texts(ctx, '.strength-whole').join() === (whole || '') ? '' : '1文が違う';
  }
  function nextProblem(ctx, v, plan) {
    var cells = plan.next.slice().sort(function (a, b) { return a.no - b.no; }).map(function (n) { return n.no + ':' + figure(n); }).join();
    return tableProblem(ctx, v, 'next', (v.year === v.years ? '正月' : '来年') + ' 約', cells, plan.next.length ? '' : '3人とも控え');
  }
  test('戦力の表は view のとおりで、札より上。札を替えると、来年の段がその案のものに替わる', fresh(function (ctx) {
    var v = ui.view();
    var list = v.recruit.plans;
    for (var i = list.length; i >= 0; i--) { // 最後におすすめへ戻る
      var plan = list[i % list.length];
      click(ctx, 'plan-' + plan.key);
      if (chosen(ctx) !== plan.key) return plan.key + ' が選ばれない';
      if (nextProblem(ctx, v, plan)) return plan.key + '：' + nextProblem(ctx, v, plan);
      if (kit.primaryProblem(ctx, 'この3人を取る')) return kit.primaryProblem(ctx, 'この3人を取る');
    }
    return ctx.root.querySelector('.strength').getBoundingClientRect().bottom <= ctx.root.querySelector('.pick').getBoundingClientRect().top || '表が札より上にない';
  }));

  // 使える高さが 560 以上の画面で、いちばん上から見たとき、問い・表・札の全部が、帯と主ボタンのあいだにあるか
  function firstLook(ctx) {
    if (kit.room() < 560) return '';
    globalThis.scrollTo(0, 0);
    var top = ctx.root.querySelector('.hud').getBoundingClientRect().bottom;
    var foot = ctx.root.querySelector('.foot').getBoundingClientRect().top;
    if (foot < kit.primary(ctx).getBoundingClientRect().top - 40) return '主ボタンの上に、ほかの物がある';
    var hidden = kit.all(ctx, '.question, .strength, .pick').filter(function (n) {
      var r = n.getBoundingClientRect();
      return r.top < top || r.bottom > foot;
    });
    return hidden.length ? hidden[0].className + ' が ' + Math.round(hidden[0].getBoundingClientRect().bottom) + 'px まであり、送らないと見えない（見えるのは ' + Math.round(foot) + 'px まで）' : '';
  }
  test('主ボタンと札の全部が、送らずに見える', fresh(function (ctx) {
    return firstLook(ctx) || true;
  }));

  function joined() {
    return ui.view().members.filter(function (m) { return m.isNew; }).map(function (m) { return m.id; }).sort().join();
  }
  test('何も触らずに主ボタンで、おすすめの3人が入って練習の画面になる', fresh(function (ctx) {
    var v = ui.view();
    var want = v.recruit.plans[0].picks.map(function (i) { return v.recruit.candidates[i].id; }).sort().join();
    kit.primary(ctx).click();
    if (joined() !== want) return '入部した部員が違う: ' + joined();
    return ui.app.screen === 'train' || '画面が ' + ui.app.screen;
  }));

  test('別の案を選ぶ → 1人ずつ選ぶ（その3人が入っている）→ 1人替える → 進む。もどると、選んでいた案のまま', fresh(function (ctx) {
    var v = ui.view();
    var plan = v.recruit.plans[1];
    click(ctx, 'plan-' + plan.key);
    click(ctx, 'mode');
    if (globalThis.scrollY) return '上から見せていない';
    if (picked(ctx) !== sorted(plan.picks)) return 'はじめから入っているのが ' + picked(ctx);
    if (ctx.root.querySelector('.pick')) return '案の札が残っている';
    click(ctx, 'mode');
    if (isSingle(ctx) || chosen(ctx) !== plan.key) return 'もどると、選んでいた案でない';
    click(ctx, 'mode');
    var out = plan.picks[0];
    var into = v.recruit.candidates.map(function (c) { return c.index; }).filter(function (i) { return plan.picks.indexOf(i) < 0; })[0];
    cards(ctx)[out].click();
    if (!kit.primary(ctx).disabled || kit.primaryProblem(ctx, 'あと1人選ぶ')) return '2人なのに進める';
    cards(ctx)[into].click();
    if (kit.primaryProblem(ctx, 'この3人を取る')) return kit.primaryProblem(ctx, 'この3人を取る');
    kit.primary(ctx).click();
    var want = plan.picks.slice(1).concat(into).map(function (i) { return v.recruit.candidates[i].id; }).sort().join();
    return joined() === want || '入部した部員が違う: ' + joined();
  }));

  // ---- 1人ずつ選ぶ ----

  // 札の中の文字がちょうどこれだけ＝候補の5つの能力も、素質も、どれがよいかの判定も出していない
  test('1人ずつ選ぶ札は、名前・総合・8マス（補強したい区間と重なる所は「補強」）・見立て・賭け・素質の％だけ。view の順のまま', single(function (ctx) {
    var list = ui.view().recruit.candidates;
    var want = list.map(function (c) {
      var marks = c.marks.map(function (s) { return s.no; });
      return c.name + '総合' + figure({ rank: c.rank, value: c.total }) + '向く' +
        c.sections.map(function (s) { return marks.indexOf(s.no) >= 0 ? '補強' : s.name; }).join('') +
        c.read.label + '賭け' + c.read.stake.label + c.read.odds.map(function (o) { return o.label + o.percent + '%'; }).join('');
    }).join('／');
    var got = kit.texts(ctx, '.candidate').join('／');
    if (got !== want) return '違う: ' + got;
    var keys = cards(ctx).map(function (b) { return b.getAttribute('data-key'); }).join();
    if (keys !== list.map(function (c, i) { return 'candidate-' + i; }).join()) return '順が違う: ' + keys;
    return !ui.rosterProblems(ctx.root).length || ui.rosterProblems(ctx.root)[0];
  }));

  test('8マスは、上の表の8列と、左右 1px 以内でそろい、向く区間の所にある', single(function (ctx) {
    var columns = kit.all(ctx, '.strength-no').map(function (n) { return n.getBoundingClientRect(); });
    var list = ui.view().recruit.candidates;
    for (var i = 0; i < list.length; i++) {
      var cells = Array.prototype.slice.call(cards(ctx)[i].querySelectorAll('.suit-cell'));
      for (var n = 0; n < columns.length; n++) {
        var r = cells[n].getBoundingClientRect();
        var middle = (r.left + r.right - columns[n].left - columns[n].right) / 2;
        if (Math.abs(middle) > 1 || Math.abs(r.width - columns[n].width) > 4) return list[i].name + ' の ' + (n + 1) + ' マス目が ' + middle.toFixed(1) + 'px ずれている';
      }
      var on = cells.map(function (c, k) { return c.textContent ? k + 1 : 0; }).filter(Boolean).join();
      if (on !== list[i].sections.map(function (s) { return s.no; }).join()) return list[i].name + ' のマスが ' + on;
    }
    return true;
  }));

  test('押すと外れ、もう一度で選び、そろったら4人目は入らない。表の印は、選んでいる子が向く区間の数', single(function (ctx) {
    var v = ui.view();
    var first = v.recruit.plans[0].picks;
    var others = v.recruit.candidates.map(function (c) { return c.index; }).filter(function (i) { return first.indexOf(i) < 0; });
    function marksProblem(picks) {
      var cells = v.recruit.sections.map(function (s) {
        return [s.no, picks.filter(function (i) { return v.recruit.candidates[i].sections.some(function (x) { return x.no === s.no; }); }).length];
      }).filter(function (x) { return x[1]; }).map(function (x) { return x.join(':'); }).join();
      return tableProblem(ctx, v, 'suit', '取る子', cells, '');
    }
    var steps = [
      [others[0], first, 'この3人を取る'], [first[0], first.slice(1), 'あと1人選ぶ'], [first[1], first.slice(2), 'あと2人選ぶ'],
      [first[2], [], 'あと3人選ぶ'], [others[0], [others[0]], 'あと2人選ぶ'],
    ];
    for (var i = 0; i < steps.length; i++) {
      cards(ctx)[steps[i][0]].click();
      if (picked(ctx) !== sorted(steps[i][1])) return (i + 1) + '回目に ' + picked(ctx);
      if (kit.primaryProblem(ctx, steps[i][2])) return kit.primaryProblem(ctx, steps[i][2]);
      if (marksProblem(steps[i][1])) return (i + 1) + '回目に ' + marksProblem(steps[i][1]);
    }
    return true;
  }));

  test('素質の説明は、1人ずつ選ぶ所だけに、候補にありうる素質を1行ずつ、view の文のまま', fresh(function (ctx) {
    if (ctx.root.querySelector('.talent-notes')) return '案の所に、素質の説明がある';
    click(ctx, 'mode');
    var want = [];
    ui.view().recruit.candidates.forEach(function (c) {
      c.read.odds.forEach(function (o) { if (want.indexOf(o.label + o.note) < 0) want.push(o.label + o.note); });
    });
    var got = kit.texts(ctx, '.talent-notes li');
    return got.slice().sort().join('／') === want.sort().join('／') || '違う: ' + got.join('／');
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
      var plan = ctx.root.cloneNode(true);
      click(ctx, 'mode');
      return [plan, ctx.root.cloneNode(true)];
    });
    return looks.every(function (x) { return x[0].isEqualNode(looks[0][0]) && x[1].isEqualNode(looks[0][1]); }) || '替えると、画面のどこかが変わる';
  }));

  // ---- 送ると見えるもの ----

  test('区間ごとの速い3人と、補強すると速くなる秒が view のとおり', function (ctx) {
    var v = ui.view();
    var names = {};
    v.members.forEach(function (m) { names[m.id] = family(m.name); });
    var want = v.recruit.sections.map(function (s) {
      return s.name + s.ranking.slice(0, 3).map(function (r) { return names[r.memberId] + figure(r); }).join('') + (s.gain ? s.gain + '秒' : '—') + s.weak;
    }).join('／');
    var got = kit.all(ctx, '.fits-row[data-section]').map(function (n) { return n.textContent + n.hasAttribute('data-weak'); }).join('／');
    return got === want || '違う: ' + got;
  });

  test('いまの部員は、全員が共通の行で、押さなくても5つの能力まで見える。左の札と適性は、上の表のとおり', function (ctx) {
    var v = ui.view();
    var want = v.members.map(function (m) {
      var s = v.recruit.sections.filter(function (x) { return x.runner.memberId === m.id; })[0];
      return (s ? s.name : '控え') + m.name + m.grade + '年' + (m.pace || m.read).label + '総合' + figure({ rank: m.rank, value: m.total }) + kit.suitsText(m.sections) +
        (m.titles.length ? m.titles[0].label + (m.titles.length > 1 ? '+' + (m.titles.length - 1) : '') : '—') + (s ? '適性' + figure(s.runner) : '—') + m.abilities.map(figure).join('');
    }).join('／');
    var got = kit.texts(ctx, '[data-roster="members"] > [data-person]').join('／');
    if (got !== want) return '違う: ' + got;
    var first = kit.all(ctx, '.mates')[0].getBoundingClientRect().top;
    return first > ctx.root.querySelector(isSingle(ctx) ? '.candidates' : '.picks').getBoundingClientRect().bottom || '札より上にある';
  });

  var UNSAVED = 'この端末では保存できません。遊べますが、閉じると消えます';
  test('保存できなかった知らせは、書けなかったときだけ、札のすぐ下に出る', function (ctx) {
    var got = kit.texts(ctx, '.notice').join('｜');
    if (got !== (ctx.params.preset === 'unsaved' ? UNSAVED : '')) return '知らせが「' + got + '」';
    var notice = ctx.root.querySelector('.notice');
    return !notice || notice.previousElementSibling.classList.contains('picks') || '札のすぐ下にない';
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
        if (button.getBoundingClientRect().top < ctx.root.querySelector('.mates').getBoundingClientRect().bottom) return 'いまの部員より上にある';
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
    v.recruit.sections.forEach(function (s, i) {
      s.weak = (i + n) % 4 === 0;
      s.gain = 100;
      Object.assign(s.runner, full);
      s.ranking.forEach(function (r) { Object.assign(r, full); });
    });
    var weak = v.recruit.sections.filter(function (s) { return s.weak; });
    v.recruit.weak = weak;
    v.recruit.candidates.forEach(function (c, i) {
      var list = suits[(i + n) % suits.length];
      Object.assign(c, { total: 100, rank: 'S', sections: list, read: (i + n) % 2 ? kit.longRead : kit.reads[(i + n) % kit.reads.length], marks: list.filter(function (s) { return weak.some(function (w) { return w.no === s.no; }); }) });
    });
    var next = v.year === v.years && n % 2 ? [] : [2, 5, 8].map(function (no) { return Object.assign({ no: no, id: '' }, full); });
    v.recruit.plans = [['fillNext', null], ['now', null], ['gamble', { index: 0, hit: full, miss: full, percent: 45 }]].map(function (x, i) {
      return { key: ['fill', 'now', 'gamble'][i], picks: [i, i + 1, i + 2], best: i === 0, reason: { key: x[0], section: i ? null : weak[1] }, next: next, grown: full, spread: x[1] };
    });
    v.members.forEach(function (m, i) {
      Object.assign(m, { total: 100, rank: 'S', sections: suits[(i + n) % suits.length] });
      if (i % 2) Object.assign(m, { pace: null, read: kit.reads[(i + n) % kit.reads.length] });
      else Object.assign(m, { pace: Dopa.member.viewPace(paces[(i + n) % paces.length].key), read: null });
      m.titles = i % 3 === 2 ? [] : kit.longTitles.slice(i % 3 ? -1 : 0); // なし、全部、いちばん長い名前（6文字）
      m.abilities.forEach(function (a) { Object.assign(a, full); });
    });
    return v;
  }
  test('名前・数・理由・称号がいちばん長くても、崩れず、札の全部が送らずに見える', withView(function (ctx, original) {
    var base = JSON.parse(JSON.stringify(original()));
    if (!ui.longName.on()) base = ui.longName.apply(base);
    for (var n = 0; n < 8; n++) {
      var v = longView(base, n);
      ui.view = function () { return v; };
      ui.show('recruit');
      var bad = kit.layoutProblem(ctx) || ui.rosterProblems(ctx.root)[0] || firstLook(ctx);
      if (bad) return v.year + '年目：' + bad;
      click(ctx, 'mode');
      bad = kit.layoutProblem(ctx) || ui.rosterProblems(ctx.root)[0];
      if (bad) return '1人ずつ：' + bad;
    }
    return true;
  }));

  // 共通の選手の行を、練習と区間エントリーで使うときの形（伸びた数、覚醒・故障の札、2段目の秒、色の板、押せる行）でも崩れない
  test('共通の選手の行は、伸びた数・故障の札・色の板・押せる行が付いても、崩れず、項目の場所が動かない', withView(function (ctx, original) {
    var base = longView(ui.longName.on() ? original() : ui.longName.apply(original()), 0);
    ui.view = function () { return base; };
    ui.show('recruit');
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
      var bad = kit.layoutProblem(ctx) || ui.rosterProblems(ctx.root)[0] || (press && kit.all(ctx, 'button.person').length !== base.members.length ? '押せない' : '');
      if (bad) throw new Error(bad);
      if (kit.all(ctx, '.person-gain').length !== base.members.filter(function (_, i) { return i % 3; }).length * 5) throw new Error('伸びた数が出ていない');
    });
    return true;
  }));

  test('いちばん下まで送ると、「タイトルへ」が主ボタンに隠れない', kit.restoring(function (ctx) {
    globalThis.scrollTo(0, document.documentElement.scrollHeight);
    var end = ctx.root.querySelector('.body').lastChild.getBoundingClientRect().bottom;
    var foot = ctx.root.querySelector('.foot').getBoundingClientRect();
    if (end > foot.top + 1) return '一覧の下端 ' + end + ' がボタンの帯 ' + foot.top + ' に隠れる';
    return Math.abs(foot.bottom - globalThis.innerHeight) <= 1 || 'ボタンの帯が下に付いていない';
  }));
})();
