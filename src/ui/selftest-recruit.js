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
  function chosenOf(ctx) { // 選んでいる候補の番号（ちょうど1人でなければ例外）
    var on = rows(ctx).filter(function (n) { return n.getAttribute('aria-pressed') === 'true'; });
    if (on.length !== 1) throw new Error('選んでいる候補が ' + on.length + ' 人');
    return Number(on[0].getAttribute('data-person'));
  }
  function takenOf(ctx) {
    return rows(ctx).filter(function (n) { return n.getAttribute('data-tone') === 'taken'; }).map(function (n) { return Number(n.getAttribute('data-person')); });
  }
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

  test('「弱い」の字も、案・補強の字も、画面にも読み上げの文にもない。4年の色の見本と意味が出ている', function (ctx) {
    var hit = kit.spoken(ctx.root).match(/.{0,12}(?:弱[い点]|補強|3人組|1人ずつ選ぶ).{0,12}/);
    if (hit) return '残っている: ' + hit[0];
    var legend = ctx.root.querySelector('.legend');
    if (ui.view().recruit.grid.isLastYear) return legend.textContent === '最後の年。来年はない' && !kit.all(ctx, '[data-look="leave"], [data-look="gap"], [data-tone="leave"]').length || '最後の年なのに、来年いない人の色か「抜け」がある';
    if (legend.textContent !== '＝4年。来年はいない') return '意味が「' + legend.textContent + '」';
    var cell = ctx.root.querySelector('[data-look="leave"] > .rank');
    return !cell || getComputedStyle(legend.firstChild).backgroundColor === getComputedStyle(cell).backgroundColor || '見本の色が、表の色と違う';
  });

  test('見本の条件', function (ctx) {
    if (kit.sampleProblem(ctx)) return kit.sampleProblem(ctx);
    if (ctx.params.preset === 'members') {
      var top = ctx.root.querySelector('.mates').getBoundingClientRect().top - ui.usable().top;
      return (top >= -1 && top < 12) || '部員の一覧が、使える場所の上端から ' + top + 'px';
    }
    if (globalThis.scrollY) return '送ってある: ' + globalThis.scrollY;
    var count = { second: 1, third: 2 }[ctx.params.preset] || 0;
    if (takenOf(ctx).slice().sort().join() !== best3().slice(0, count).sort().join()) return '取ってある候補が ' + takenOf(ctx);
    var isBest = chosenOf(ctx) === board(takenOf(ctx)).suggest.index;
    if (isBest !== (ctx.params.preset !== 'other')) return '選んでいる候補が ' + chosenOf(ctx);
    var sheet = ctx.root.querySelector('.sheet');
    if (ctx.params.preset !== 'profile') return !sheet || '詳細が開いている';
    return !!sheet && !sheet.querySelector('.sheet-abilities') && sheet.textContent.indexOf('候補') >= 0 || '候補の詳細が出ていないか、能力が出ている';
  });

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
    if (kit.texts(ctx, '.matrix-whole').join() !== (moved.length ? '' : (last ? 'この正月' : '来年') + 'は控えの見込み')) return '「＋」の1文が違う';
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

  // 主ボタンの上の2行の、1行目（理由）
  function why(ctx, v, picks, chosen) {
    var now = board(picks);
    var tip = now.suggest;
    if (tip.index === chosen) {
      var s = tip.reason.section;
      return 'おすすめ' + { empty: s && s.name + 'の抜けが埋まる', leave: s && '4年が抜ける' + s.name + 'に効く', faster: s && s.name + 'が強くなる', grow: '来年は控え。先が楽しみ', bench: 'この正月は控えの見込み' }[tip.reason.key];
    }
    var then = board(picks.concat(chosen)).next;
    var filled = then.filter(function (n, i) { return n.id !== null && now.next[i].id === null; });
    var up = then.filter(function (n, i) { return n.value > now.next[i].value; });
    function names(list) { return list.map(function (n) { return n.no + '区'; }).join('・'); }
    if (then.every(function (n, i) { return n.value === now.next[i].value; })) return (v.recruit.grid.isLastYear ? 'この正月' : '来年') + 'は控えの見込み';
    return filled.length ? names(filled) + 'の抜けが埋まる' : up.length ? names(up.slice(0, 3)) + 'が強くなる' : '走る区間が入れ替わる';
  }
  function grown(v, chosen) {
    var g = v.recruit.grid.candidates[chosen];
    var grade = Math.min(4, v.years - v.year + 1);
    var s = g.spread;
    return (grade > 1 ? grade + '年生で ' : '総合 ') + (s ? figure(s.hit) + ' か ' + figure(s.miss) + (s.percent === 50 ? '（半々）' : '（当たり' + s.percent + '%）') : '約' + figure(g.grown));
  }
  // 表・理由・主ボタンが、そろって合っているか
  function stateProblem(ctx, v, picks, chosen) {
    if (chosenOf(ctx) !== chosen) return '選んでいるのが ' + chosenOf(ctx);
    if (takenOf(ctx).sort().join() !== picks.slice().sort().join()) return '取ったのが ' + takenOf(ctx);
    var c = v.recruit.candidates[chosen];
    var bad = tableProblem(ctx, v, picks, chosen) || kit.primaryProblem(ctx, family(c.name) + 'を取る（' + (picks.length + 1) + '人目）');
    if (bad) return bad;
    var said = kit.texts(ctx, '.say-why').join();
    if (said !== why(ctx, v, picks, chosen)) return '理由が「' + said + '」（「' + why(ctx, v, picks, chosen) + '」のはず）';
    // 理由の区間は、表の「＋」の段で確かめられる
    var section = board(picks).suggest.reason.section;
    if (board(picks).suggest.index === chosen && section && band(ctx, 'plus').indexOf(section.no + ':') < 0) return '理由の' + section.name + 'が、「＋」の段にない';
    var words = kit.texts(ctx, '.say-grown').join();
    return words === grown(v, chosen) + (c.like ? c.like.label : '') ? '' : '見込みが「' + words + '」';
  }

  test('表の数は view と recruitBoard のとおり。おすすめがはじめから選ばれ、押すと「＋」の段と理由と主ボタンが替わる', fresh(function (ctx) {
    var v = ui.view();
    var tip = board([]).suggest.index;
    var bad = stateProblem(ctx, v, [], tip);
    if (bad) return bad;
    var seen = {};
    for (var i = 0; i < v.recruit.candidates.length; i++) {
      click(ctx, 'candidate-' + i);
      bad = stateProblem(ctx, v, [], i);
      if (bad) return v.recruit.candidates[i].name + '：' + bad;
      seen[band(ctx, 'plus')] = true;
    }
    return Object.keys(seen).length > 1 || v.recruit.grid.isLastYear || 'だれを押しても、「＋」の段が同じ';
  }));

  test('列の左右は、見出し・段・候補・部員で 1px 以内でそろう', function (ctx) {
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
  });

  // いちばん上から見たとき、帯と主ボタンのあいだに、全部が見えるか。使える高さ560 以上は、部員の行を除いた全部。700 以上は、表の全部
  function firstLook(ctx) {
    if (kit.room() < 560) return '';
    globalThis.scrollTo(0, 0);
    var top = ctx.root.querySelector('.hud').getBoundingClientRect().bottom;
    var foot = ctx.root.querySelector('.foot').getBoundingClientRect().top;
    var hidden = kit.all(ctx, '.question, .matrix-top, [data-roster="candidates"] > *' + (kit.room() >= 700 ? ', .matrix' : '')).filter(function (n) {
      var r = n.getBoundingClientRect();
      return r.top < top - 1 || r.bottom > foot + 1;
    });
    return hidden.length ? hidden[0].className + ' が ' + Math.round(hidden[0].getBoundingClientRect().bottom) + 'px まであり、送らないと見えない（見えるのは ' + Math.round(foot) + 'px まで）' : '';
  }
  test('問い・段・候補6人・主ボタンが、送らずに見える（大きい画面では、部員の行まで）', fresh(function (ctx) {
    return firstLook(ctx) || true;
  }));

  test('送っても、区の見出しと段が、使える場所の上に残る', kit.restoring(function (ctx) {
    var box = ctx.root.querySelector('.matrix').getBoundingClientRect();
    globalThis.scrollTo(0, globalThis.scrollY + box.top - ui.usable().top + 60);
    var top = ctx.root.querySelector('.matrix-top').getBoundingClientRect().top - ui.usable().top;
    return Math.abs(top) <= 1 || '見出しが、使える場所の上端から ' + top + 'px';
  }));

  // ---- 選ぶ ----

  test('何も触らずに主ボタンを3回で、おすすめの3人が入って練習の画面になる', fresh(function (ctx) {
    var v = ui.view();
    var want = best3();
    for (var i = 0; i < 3; i++) {
      var bad = stateProblem(ctx, v, want.slice(0, i), want[i]);
      if (bad) return (i + 1) + '人目：' + bad;
      kit.primary(ctx).click();
    }
    if (joined() !== idsOf(v, want)) return '入部した部員が違う: ' + joined();
    return ui.app.screen === 'train' || '画面が ' + ui.app.screen;
  }));

  test('別の候補を取る → 取った子を押すと取り消し（その子が選ばれている）→ 取り直す → 進む', fresh(function (ctx) {
    var v = ui.view();
    var tip = board([]).suggest.index;
    var other = v.recruit.candidates.map(function (c) { return c.index; }).filter(function (i) { return i !== tip; });
    click(ctx, 'candidate-' + other[0]);
    kit.primary(ctx).click();
    var bad = stateProblem(ctx, v, [other[0]], board([other[0]]).suggest.index);
    if (bad) return '1人目のあと：' + bad;
    click(ctx, 'candidate-' + other[1]);
    kit.primary(ctx).click();
    click(ctx, 'candidate-' + other[0]); // 1人目を取り消す
    bad = stateProblem(ctx, v, [other[1]], other[0]);
    if (bad) return '取り消したあと：' + bad;
    kit.primary(ctx).click();
    click(ctx, 'candidate-' + other[2]);
    bad = stateProblem(ctx, v, [other[1], other[0]], other[2]);
    if (bad) return '取り直したあと：' + bad;
    kit.primary(ctx).click();
    return joined() === idsOf(v, other.slice(0, 3)) || '入部した部員が違う: ' + joined();
  }));

  test('「くわしく」で、選んでいる候補の詳細が開く。閉じても、取った子と選びかけはそのまま', fresh(function (ctx) {
    var v = ui.view();
    kit.primary(ctx).click();
    var free = v.recruit.candidates.filter(function (c) { return takenOf(ctx).indexOf(c.index) < 0 && c.index !== chosenOf(ctx); })[0].index;
    click(ctx, 'candidate-' + free);
    var plain = ctx.root.cloneNode(true);
    click(ctx, 'more');
    var name = kit.texts(ctx, '.sheet-name').join();
    click(ctx, 'profile-close');
    if (name !== v.recruit.candidates[free].name) return '開いたのが「' + name + '」';
    return ctx.root.isEqualNode(plain) || '閉じると、画面が変わっている';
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
      click(ctx, 'more');
      list.push(ctx.root.cloneNode(true));
      click(ctx, 'profile-close');
      kit.primary(ctx).click();
      other.candidates.forEach(function (_, i) { click(ctx, 'candidate-' + i); list.push(ctx.root.cloneNode(true)); });
      return list;
    });
    return looks.every(function (x) { return x.every(function (n, i) { return n.isEqualNode(looks[0][i]); }); }) || '替えると、画面のどこかが変わる';
  }));

  // ---- 送ると見えるもの ----

  test('いまの部員は、全員が共通の行で、押さなくても5つの能力まで見える。左の札と適性は、上の表のとおり', function (ctx) {
    var v = ui.view();
    var want = v.members.map(function (m) {
      var s = v.recruit.sections.filter(function (x) { return x.runner.memberId === m.id; })[0];
      return kit.personText(m, { tag: s ? s.name : '控え', side: s ? '適性' + figure(s.runner) : null });
    }).join('／');
    var got = kit.texts(ctx, '[data-roster="members"] > [data-person]').join('／');
    if (got !== want) return '違う: ' + got;
    var first = kit.all(ctx, '.mates')[0].getBoundingClientRect().top;
    return first > ctx.root.querySelector('.matrix').getBoundingClientRect().bottom || '表より上にある';
  });

  var UNSAVED = 'この端末では保存できません。遊べますが、閉じると消えます';
  test('保存できなかった知らせは、書けなかったときだけ、表のすぐ下に出る', function (ctx) {
    var got = kit.texts(ctx, '.notice').join('｜');
    if (got !== (ctx.params.preset === 'unsaved' ? UNSAVED : '')) return '知らせが「' + got + '」';
    var notice = ctx.root.querySelector('.notice');
    return !notice || notice.previousElementSibling.classList.contains('matrix') || '表のすぐ下にない';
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
  test('名前・数・理由・称号がいちばん長くても、崩れず、候補の全部が送らずに見える', withView(function (ctx, original) {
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
        click(ctx, 'candidate-' + [0, 1, 2, 3, 4, 5].filter(function (i) { return takenOf(ctx).indexOf(i) < 0 && i !== chosenOf(ctx); })[0]);
        if (kit.layoutProblem(ctx)) return n + ' のほかの候補：' + kit.layoutProblem(ctx);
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
      var bad = kit.layoutProblem(ctx) || ui.rosterProblems(ctx.root)[0] || (press && kit.all(ctx, '.person-press').length !== base.members.length ? '押せない' : '');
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
