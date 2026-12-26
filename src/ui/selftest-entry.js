// 区間エントリーの画面の自己テスト。検査用の1枚 dist/index.test.html にだけ入る。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var kit = ui.selfTestKit;

  function test(name, fn) {
    ui.registerSelfTest('エントリー：' + name, fn, { screen: 'entry' });
  }
  // まっさらな状態（いちばん速い並び）から始める
  function fresh(fn) {
    return kit.restoring(function (ctx) {
      ui.show('entry');
      return fn(ctx);
    });
  }
  // view の写しを edit で書き替えて試す（state には触らない）
  function withView(edit, fn) {
    return kit.restoring(function (ctx) {
      var original = ui.view;
      var v = JSON.parse(JSON.stringify(original()));
      v = edit(v) || v;
      try {
        ui.view = function () { return v; };
        ui.show('entry');
        return fn(ctx, v);
      } finally {
        ui.view = original;
      }
    });
  }
  function count() { return ui.view().entry.sections.length; }
  // 押せる行（走者 → 補欠）。故障の行は押せない
  function rows(ctx) { return kit.all(ctx, '.person').filter(function (n) { return n.querySelector('.person-press'); }); }
  function press(ctx, i) { rows(ctx)[i].querySelector('.person-press').click(); }
  function ids(ctx) { return rows(ctx).map(function (r) { return r.getAttribute('data-person'); }); }
  function picked(ctx) {
    return rows(ctx).map(function (r, i) { return r.querySelector('.person-press').getAttribute('aria-pressed') === 'true' ? i : -1; }).filter(function (i) { return i >= 0; }).join();
  }
  function one(ctx, selector) { return kit.texts(ctx, selector).join('｜'); }
  function top(n) { return n.getBoundingClientRect().top; }
  function bottom(n) { return n.getBoundingClientRect().bottom; }
  function memberOf(v, id) { return v.members.filter(function (m) { return m.id === id; })[0]; }
  function sum(lineup) {
    var fits = ui.view().entry.fits;
    return lineup.reduce(function (s, id, i) { return s + fits[id][i].sec; }, 0);
  }
  function snow(f) { return f.odds.filter(function (o) { return o.label === '雪'; })[0]; }

  // いま出ているものの全部が view のとおりか。どの見本・どの操作のあとでも使う
  function problem(ctx) {
    var v = ui.view();
    var e = v.entry;
    var size = count();
    var order = ids(ctx);
    var pick = picked(ctx) === '' ? null : Number(picked(ctx));
    var section = pick !== null && pick < size ? pick : null;
    var lineup = order.slice(0, size);
    var changed = lineup.join() !== e.best.join();
    if (order.concat(e.unavailable).sort().join() !== v.members.map(function (m) { return m.id; }).sort().join()) return '部員が全員そろっていない';

    // i 番目と替えたら、8人の合計が何秒変わるか（すべてを足し直して、くらべる）。いちばん速い並びからは、速くならない
    function change(i) {
      if (i === pick || i >= order.length || (i >= size && pick >= size)) return null;
      var next = order.slice();
      next[i] = order[pick];
      next[pick] = order[i];
      var d = sum(next.slice(0, size)) - sum(lineup);
      return changed || d > 0 ? d : 0;
    }
    var diffs = pick === null ? [] : order.map(function (_, i) { return change(i); }).filter(function (d) { return d !== null; });
    var least = Math.min.apply(null, diffs);
    function sideText(i, id) {
      if (i >= order.length) return '—';
      if (pick === null) return i < size ? ui.diff(e.fits[id][i].sec) : '—';
      if (i === pick) return '選択中';
      var d = change(i);
      if (d === null) return '—';
      return (section !== null && e.fits[id][section].slip !== null ? e.fits[id][section].slip + '%' : '') + (d ? ui.span(d) + (d < 0 ? '速い' : 'おそい') : '同じ速さ');
    }

    // 1人ずつ：能力・素質・称号は全員に。右の2段目は、ふだんは自分の区間の秒、選んでいるあいだは入れ替えたときの差
    var all = kit.all(ctx, '.person');
    for (var i = 0; i < all.length; i++) {
      var id = all[i].getAttribute('data-person');
      var m = memberOf(v, id);
      var own = i < size ? i : null;
      var out = e.unavailable.indexOf(id) >= 0;
      var look = out ? null : section === null ? own : section;
      var want = {
        tag: out ? '故障' : own === null ? '補欠' : e.sections[own].name,
        name: m.name, grade: m.grade + '年', talent: (m.pace || m.read).label, total: '総合' + m.rank + ' ' + m.total,
        like: m.like ? m.like.mark : '',
        last: !m.last ? '—' : m.last.ran ? '去年' + m.last.section.no + '区' + (m.last.rank ? m.last.rank + '位' : '') : '去年 控え', honor: m.titles.length ? m.titles[0].label + (m.titles.length > 1 ? '+' + (m.titles.length - 1) : '') : '—',
        side: sideText(i, id),
      };
      m.abilities.forEach(function (a) { want[a.key] = a.rank + ' ' + a.value; });
      for (var key in want) {
        var got = all[i].querySelector('[data-field="' + key + '"]').textContent;
        if (got !== want[key]) return (i + 1) + '行目の ' + key + ' が「' + got + '」（「' + want[key] + '」のはず）';
      }
      var marks = Array.prototype.map.call(all[i].querySelectorAll('[data-mark]'), function (n) { return n.getAttribute('data-field'); }).sort().join();
      if (marks !== (look === null ? '' : e.sections[look].abilities.map(function (a) { return a.key; }).sort().join())) return (i + 1) + '行目の色の板が ' + marks;
      // 効く能力は、板のほかに、字の大きさと太さでも分かる
      var cells = all[i].querySelectorAll('.person-ability .rank');
      for (var c = 0; c < cells.length; c++) {
        var strong = parseFloat(getComputedStyle(cells[c]).fontSize) > 14 && Number(getComputedStyle(cells[c]).fontWeight) >= 700;
        if (strong !== cells[c].parentNode.hasAttribute('data-mark')) return (i + 1) + '行目の、能力の字の強さが違う';
      }
      // いちばんよい相手だけに印（だれと替えてもおそくなるなら、付けない）
      if (!!all[i].querySelector('.best-chip') !== (pick !== null && i !== pick && i < order.length && change(i) !== null && change(i) === least && least <= 0)) return (i + 1) + '行目の、いちばんよい相手の印が違う';
      // 予報の天候に強い人だけ、印が光る
      if (!!all[i].querySelector('.like[data-lit]') !== (e.lit.indexOf(id) >= 0)) return (i + 1) + '行目の印の光り方が違う';
      // 最後の学年だけ、学年が濃い札
      var dark = getComputedStyle(all[i].querySelector('[data-field="grade"]')).backgroundColor !== 'rgba(0, 0, 0, 0)';
      if (dark !== (m.grade === 4)) return (i + 1) + '行目の学年の札が違う';
    }
    // 上の2行
    var days = [['1日目', e.forecast.out], ['2日目', e.forecast.back]].map(function (d) { return d[0] + ' ' + (snow(d[1]) ? '雪 ' + snow(d[1]).percent + '%' : d[1].label); });
    if (one(ctx, '.lead h2') !== (changed ? '自分で替えた並び' : 'いちばん速い並びにしてある')) return '見出しが「' + one(ctx, '.lead h2') + '」';
    if (one(ctx, '.lead-lit') !== (e.lit.length ? '光る印の人は、予報の天候に強い' : '')) return '光る印の意味が「' + one(ctx, '.lead-lit') + '」';
    if (one(ctx, '.lead p:not(.lead-lit)') !== '予報' + days.join('')) return '予報が「' + one(ctx, '.lead p') + '」（「予報' + days.join('') + '」のはず）';
    // 雪なら転倒：起きうる区間の行のすぐ上にだけ
    var risky = lineup.map(function (id, n) { return e.fits[id][n].slip === null ? null : { no: n, text: '雪なら転倒 ' + e.fits[id][n].slip + '%' }; }).filter(Boolean);
    if (one(ctx, '.slip-note') !== risky.map(function (r) { return r.text; }).join('｜')) return '雪なら転倒が「' + one(ctx, '.slip-note') + '」';
    if (kit.all(ctx, '.slip-note').some(function (n, k) { return n.nextElementSibling !== rows(ctx)[risky[k].no]; })) return '雪なら転倒が、その区間の行の上にない';
    // 下の帯：選んでいれば選んだ人、はじめと違えば「おそくなる」、どちらでもなければ何もない
    var desk = one(ctx, '.foot .desk');
    var wantDesk = '';
    if (pick !== null) {
      var who = memberOf(v, order[pick]);
      wantDesk = (section === null ? '補欠' : e.sections[section].name) + who.name + 'と替える人を押す' +
        (least > 0 ? 'だれと替えても、おそくなる' : least < 0 ? '替えると、速くなる' : '替えても、速くならない') + (least <= 0 ? '＝いちばんよい相手' : '') +
        (section === null || e.fits[order[pick]][section].slip === null ? '' : '%＝雪なら転倒') + kit.titlesText(who.titles);
    } else if (changed) {
      var diff = sum(lineup) - sum(e.best);
      wantDesk = (diff > 0 ? ui.span(diff) + 'おそくなる' : 'はじめと同じ速さ') + 'いちばん速い並びに戻す';
    }
    if (desk !== wantDesk) return '下の帯が「' + desk + '」（「' + wantDesk + '」のはず）';
    // 色の板と、となりの字が重ならない
    var tight = kit.all(ctx, '.person-ability').filter(function (n) { return kit.inkRect(n).right > n.getBoundingClientRect().right + 0.5; });
    if (tight.length) return '能力の数が、マスからはみ出す: ' + tight[0].textContent;
    return kit.primaryProblem(ctx, 'この並びで走る') || kit.layoutProblem(ctx) || ui.rosterProblems(ctx.root)[0] || '';
  }

  test('上の帯が view のとおり', function (ctx) {
    return kit.hudProblem(ctx) || true;
  });

  test('画面の文字が view のとおり。全員の、能力・素質・称号が同じ形で出ていて、走る区間に効く能力が強い', kit.restoring(function (ctx) {
    if (ui.app.local.profile) ctx.root.querySelector('[data-key="profile-close"]').click(); // 詳細の板の見本は、閉じてから
    return problem(ctx) || true;
  }));

  test('見本の条件', function (ctx) {
    var preset = ctx.params.preset;
    if (kit.sampleProblem(ctx)) return kit.sampleProblem(ctx);
    if (globalThis.scrollY) return '送ってある: ' + globalThis.scrollY;
    if (!!ctx.root.querySelector('.sheet') !== (preset === 'profile')) return '詳細の板が、見本と違う';
    if (picked(ctx) !== (preset === 'pick' ? '3' : '')) return '選んでいる行が ' + picked(ctx);
    var same = ids(ctx).slice(0, count()).join() === ui.view().entry.best.join();
    return same === (preset !== 'swapped') || '並びが、見せたいものと違う';
  });

  test('開いたときは、いちばん速い並び。上の2行と、走者の1人目と、主ボタンが、送らずに見える', fresh(function (ctx) {
    globalThis.scrollTo(0, 0);
    if (ids(ctx).slice(0, count()).join() !== ui.view().entry.best.join()) return 'いちばん速い並びでない: ' + ids(ctx).join();
    if (kit.all(ctx, '.foot button').length !== 1) return '主ボタンのほかに、押すものが下にある';
    var foot = top(ctx.root.querySelector('.foot'));
    var hidden = kit.all(ctx, '.lead h2, .lead p').concat(rows(ctx)[0]).filter(function (n) { return top(n) < bottom(ctx.root.querySelector('.hud')) || bottom(n) > foot; });
    if (hidden.length) return '見えない: ' + hidden[0].textContent;
    return bottom(kit.primary(ctx)) <= ui.usable().bottom || '主ボタンが、使える場所の外';
  }));

  test('行の左はし（幅44px × 行の高さ）を押すと詳細が開き、行は選ばれない。閉じても、選びかけと送った位置がそのまま', fresh(function (ctx) {
    press(ctx, 4);
    globalThis.scrollTo(0, 200);
    var y = globalThis.scrollY;
    var plain = ctx.root.cloneNode(true);
    var all = kit.all(ctx, '.person'); // 故障の人も押せる
    for (var i = 0; i < all.length; i++) {
      var open = all[i].querySelector('.person-open');
      var r = open.getBoundingClientRect();
      if (r.width < 44 || r.height < all[i].clientHeight) return '押す所が ' + r.width + '×' + r.height;
      open.click();
      var name = one(ctx, '.sheet-name');
      ctx.root.querySelector('[data-key="profile-close"]').click();
      if (name !== memberOf(ui.view(), all[i].getAttribute('data-person')).name) return '開いたのが「' + name + '」';
      if (!ctx.root.isEqualNode(plain) || globalThis.scrollY !== y) return '閉じると、画面か送った位置が変わっている';
    }
    return true;
  }));

  // 【動き】1タップで進む
  test('何も触らずに主ボタンだけで、いちばん速い並びがエンジンに渡る', fresh(function (ctx) {
    var best = ui.view().entry.best.join();
    kit.primary(ctx).click();
    var v = ui.view();
    if (v.phase !== 'race') return '次の局面: ' + v.phase;
    return v.race.lineup.map(function (x) { return x.memberId; }).join() === best || '渡った並びが違う';
  }));

  test('どの行を選んでも、ほかの全員に入れ替えたときの差が出て、いちばんよい相手に印が付き、効く能力がその区間のものになる。もう一度で外れる', fresh(function (ctx) {
    var size = rows(ctx).length;
    for (var p = 0; p < size; p++) {
      press(ctx, p);
      if (picked(ctx) !== String(p)) return (p + 1) + '行目が選ばれない';
      if (problem(ctx)) return (p + 1) + '行目を選ぶ：' + problem(ctx);
      press(ctx, p);
      if (picked(ctx) !== '' || kit.all(ctx, '.foot .desk').length) return (p + 1) + '行目が外れない';
    }
    return true;
  }));

  // 区間どうし、区間と補欠（どちらが先でも）、補欠どうし。何度替えても合い、はじめに戻せる
  test('押す → 押すで2人が入れ替わり、はじめと違うときだけ「おそくなる」が出て、いちばん速い並びに戻せる', fresh(function (ctx) {
    var first = ids(ctx);
    var size = count();
    var pairs = [[3, 0], [1, size], [size, 5], [size - 1, 2]].filter(function (p) { return Math.max(p[0], p[1]) < first.length; }); // 補欠がいなければ、区間どうしだけ
    var now = first.slice();
    for (var n = 0; n < pairs.length; n++) {
      var a = pairs[n][0];
      var b = pairs[n][1];
      press(ctx, a);
      press(ctx, b);
      var keep = now[a];
      now[a] = now[b];
      now[b] = keep;
      if (ids(ctx).join() !== now.join()) return (a + 1) + '行目と' + (b + 1) + '行目が入れ替わらない';
      if (picked(ctx)) return '入れ替えたあとも選んだまま';
      if (problem(ctx)) return problem(ctx);
      if (kit.all(ctx, '.foot [data-look="changed"]').length !== 1) return '替えたのに、「おそくなる」がない';
    }
    if (now.length > size + 1) {
      press(ctx, size);
      press(ctx, size + 1);
      if (ids(ctx).join() !== now.join() || picked(ctx) !== String(size + 1)) return '補欠どうしが選び直しにならない';
      press(ctx, size + 1);
    }
    ctx.root.querySelector('[data-key="reset"]').click();
    if (ids(ctx).join() !== first.join() || kit.all(ctx, '.foot .desk').length) return 'はじめに戻らない';
    // はじめに戻る組を選ぶと、「速くなる」と言う
    [0, 3, 0].forEach(function (i) { press(ctx, i); });
    if (problem(ctx)) return problem(ctx);
    press(ctx, 3);
    // 同じ2人を2回替えると、はじめと同じ並び：何も出ない
    [0, 3, 0, 3].forEach(function (i) { press(ctx, i); });
    return problem(ctx) || (kit.all(ctx, '[data-key="reset"]').length ? 'はじめと同じ並びなのに、戻すボタンがある' : true);
  }));

  // sec は整数にした目安なので、まれに、替えたほうの足し算が小さくなる。そのときも「速い」とは言わない
  test('替えたほうの秒の合計が、はじめと同じか小さくても、「はじめと同じ速さ」', withView(function (v) {
    var e = v.entry;
    e.fits[e.best[0]][1].sec = e.fits[e.best[0]][0].sec - 1;
    e.fits[e.best[1]][0].sec = e.fits[e.best[1]][1].sec;
  }, function (ctx) {
    press(ctx, 0);
    var said = rows(ctx)[1].querySelector('[data-field="side"]').textContent;
    if (said !== '同じ速さ') return '押す前に「' + said + '」と言っている';
    press(ctx, 1);
    return one(ctx, '.desk-diff') === 'はじめと同じ速さ' || '「' + one(ctx, '.desk-diff') + '」';
  }));

  test('選んでも入れ替えても、見ている位置と、行と主ボタンの場所が動かない', fresh(function (ctx) {
    function at() {
      return globalThis.scrollY + ':' + kit.all(ctx, '.person, .foot, [data-primary]').map(function (n) { return Math.round(top(n)); }).join();
    }
    var spots = [Math.floor((document.documentElement.scrollHeight - globalThis.innerHeight) / 2), document.documentElement.scrollHeight];
    for (var p = 0; p < spots.length; p++) {
      globalThis.scrollTo(0, spots[p]);
      var before = at();
      var steps = [5, 2, 6, rows(ctx).length - 1, 4, 4]; // 4つめは、いちばん下の行（補欠がいれば補欠）
      for (var i = 0; i < steps.length; i++) {
        press(ctx, steps[i]);
        if (at() !== before) return (i + 1) + '回目に押したら動いた: ' + before + ' → ' + at();
      }
    }
    return true;
  }));

  // 下の帯は一覧に重なる。称号が何行でも、いちばん下まで送れば、最後の行が帯の上に全部見える
  test('称号がいくつあっても、いちばん下まで送ると、最後の行が、下の帯にも主ボタンにも隠れない', kit.restoring(function (ctx) {
    var original = ui.view;
    var v = JSON.parse(JSON.stringify(original()));
    try {
      ui.view = function () { return v; };
      for (var n = 0; n <= kit.longTitles.length; n++) {
        v.members.forEach(function (m) { m.titles = m.id === v.entry.best[0] ? kit.longTitles.slice(0, n) : []; });
        ui.show('entry');
        var end = rows(ctx).length - 1;
        var steps = [null, 0, 0, end, 0]; // そのまま・選ぶ・外す・最後の行を選ぶ・替える
        for (var s = 0; s < steps.length; s++) {
          if (steps[s] !== null) press(ctx, steps[s]);
          globalThis.scrollTo(0, document.documentElement.scrollHeight);
          var last = kit.all(ctx, '.person').pop();
          var edge = top(ctx.root.querySelector('.foot .desk') || ctx.root.querySelector('.foot'));
          if (bottom(last) > edge) return '称号' + n + 'つ、' + (s + 1) + '番目：最後の行の下端 ' + bottom(last) + ' が ' + edge + ' に隠れる';
        }
        if (Math.abs(bottom(ctx.root.querySelector('.foot')) - globalThis.innerHeight) > 1) return 'ボタンの帯が下に付いていない';
      }
      return true;
    } finally {
      ui.view = original;
    }
  }));

  test('並べたとおりの走者が、1区から順にエンジンに渡る', fresh(function (ctx) {
    [0, 6, rows(ctx).length - 1, 3].forEach(function (i) { press(ctx, i); });
    var lineup = ids(ctx).slice(0, count());
    kit.primary(ctx).click();
    var v = ui.view();
    if (v.phase !== 'race') return '次の局面: ' + v.phase;
    var got = v.race.lineup.map(function (x) { return x.memberId; });
    return got.join() === lineup.join() || '渡った並び ' + got.join() + '（画面は ' + lineup.join() + '）';
  }));

  // 予報の型5つ × 2日。文字は view のまま
  var FORECASTS = Dopa.config.race.forecasts.map(function (f) {
    var names = {};
    Dopa.config.race.weathers.forEach(function (w) { names[w.key] = w.label; });
    return { key: f.key, label: f.label, odds: f.odds.map(function (o) { return { key: o.key, label: names[o.key], percent: Math.round(o.prob * 100) }; }) };
  });
  test('予報の25通り：雪のある日は「雪 25%」、ない日は予報の名前だけで、1行。雪がなければ「雪なら転倒」もない', kit.restoring(function (ctx) {
    var original = ui.view;
    var base = original();
    try {
      for (var n = 0; n < 25; n++) {
        var v = JSON.parse(JSON.stringify(base));
        var f = { out: FORECASTS[n % 5], back: FORECASTS[Math.floor(n / 5)] };
        v.entry.forecast = f;
        Object.keys(v.entry.fits).forEach(function (id) {
          v.entry.fits[id].forEach(function (x, i) { x.slip = (i === 3 && snow(f.out)) || (i === 4 && snow(f.back)) ? 60 : null; });
        });
        ui.view = function () { return v; };
        ui.show('entry');
        if (kit.inkRect(ctx.root.querySelector('.lead p')).height > 32) return '予報が折れる: ' + one(ctx, '.lead p');
        for (var p = 2; p < 6; p++) { // 選ばない、4区〜6区を選ぶ
          if (p > 2) press(ctx, p);
          if (problem(ctx)) return f.out.label + '・' + f.back.label + '：' + problem(ctx);
          if (p > 2) press(ctx, p);
        }
      }
      return true;
    } finally {
      ui.view = original;
    }
  }));

  // まず出ない、いちばん長い文字
  test('名前・数・称号・秒がいちばん長くても崩れない', withView(function (base) {
    var v = ui.longName.on() ? base : ui.longName.apply(base);
    v.members.forEach(function (m, i) {
      Object.assign(m, { total: 100, rank: 'S', sections: kit.longSuits, like: kit.likes[i % kit.likes.length], last: kit.longLast(), titles: kit.longTitles.slice(i % 2 ? -1 : 0) });
      m.abilities.forEach(function (a) { Object.assign(a, { value: 100, rank: 'S' }); });
      if (v.entry.fits[m.id]) v.entry.fits[m.id].forEach(function (f, n) { Object.assign(f, { value: 100, rank: 'S', sec: -200, slip: n === 3 || n === 4 ? 60 : null }); });
    });
    v.entry.forecast = { out: FORECASTS[3], back: FORECASTS[3] };
    v.entry.lit = Object.keys(v.entry.fits);
    v.entry.fits[v.entry.best[1]][0].sec = 99;
    v.entry.fits[v.entry.best[0]][1].sec = 99;
    return v;
  }, function (ctx) {
    var ends = [0, 3, 4, rows(ctx).length - 1];
    if (problem(ctx)) return problem(ctx);
    for (var p = 0; p < ends.length; p++) {
      press(ctx, ends[p]);
      if (problem(ctx)) return problem(ctx);
      press(ctx, ends[p]);
    }
    press(ctx, 0);
    press(ctx, 1);
    if (one(ctx, '.desk-diff') !== ui.span(2 * 299) + 'おそくなる') return '「' + one(ctx, '.desk-diff') + '」';
    return problem(ctx) || true;
  }));

  // 走れる部員が区間の数ちょうど（残りは全員故障）の年
  test('補欠が1人もいなくても、並べ替えられて崩れない', withView(function (v) {
    v.members.forEach(function (m) {
      m.canRun = v.entry.best.indexOf(m.id) >= 0;
      if (!m.canRun) delete v.entry.fits[m.id];
    });
    v.entry.unavailable = v.members.filter(function (m) { return !m.canRun; }).map(function (m) { return m.id; });
    v.entry.lit = v.entry.lit.filter(function (id) { return !!v.entry.fits[id]; });
  }, function (ctx, v) {
    if (rows(ctx).length !== count() || kit.all(ctx, '.person').length !== v.members.length) return '行の数が違う: ' + rows(ctx).length;
    press(ctx, count() - 1);
    if (problem(ctx)) return '選んだとき：' + problem(ctx);
    press(ctx, 0);
    return problem(ctx) || true;
  }));
})();
