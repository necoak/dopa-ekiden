// 区間エントリーの画面の自己テスト。検査用の1枚 dist/index.test.html にだけ入る。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var kit = ui.selfTestKit;

  function test(name, fn) {
    ui.registerSelfTest('エントリー：' + name, fn, { screen: 'entry' });
  }
  // まっさらな状態（おまかせの並び）から始める
  function fresh(fn) {
    return kit.restoring(function (ctx) {
      ui.show('entry');
      return fn(ctx);
    });
  }
  // 区間の数。走る部員の行は、上からこの数だけ
  function count() {
    return ui.view().entry.sections.length;
  }
  function rows(ctx) {
    return kit.all(ctx, '.slot:not([disabled])');
  }
  function press(ctx, i) {
    rows(ctx)[i].click();
  }
  function names(ctx) {
    return kit.texts(ctx, '.slot:not([disabled]) .slot-name');
  }
  function trials(ctx) {
    return rows(ctx).map(function (r) { return (r.querySelector('.trial') || {}).textContent || ''; });
  }
  function picked(ctx) {
    return rows(ctx).map(function (r, i) { return r.getAttribute('aria-pressed') === 'true' ? i : -1; }).filter(function (i) { return i >= 0; }).join();
  }
  // 画面に出ている名前から、部員の id の並びへ
  function ids(ctx) {
    var v = ui.view();
    return names(ctx).map(function (n) { return v.members.filter(function (m) { return m.name === n; })[0].id; });
  }
  function sum(lineup) {
    var fits = ui.view().entry.fits;
    return lineup.reduce(function (s, id, i) { return s + fits[id][i].sec; }, 0);
  }
  function totalProblem(ctx) {
    var diff = sum(ids(ctx).slice(0, count())) - sum(ui.view().entry.auto);
    var want = '並びの合計' + (diff ? 'おまかせより ' + ui.span(diff) + (diff < 0 ? '速い' : '遅い') : 'おまかせと同じ');
    var got = kit.texts(ctx, '.desk-total').join();
    return got === want ? '' : '合計が「' + got + '」（「' + want + '」のはず）';
  }
  // 雪ならの転倒の見込み。起きない区間（null）は、何も出ない。％のほかの言葉は、企画書6節の例のとおり
  function slipText(head, fit) {
    return fit.slip === null ? '' : head + '転倒 ' + fit.slip + '%';
  }
  function dayText(title, f) {
    return title + '予報 ' + f.label + f.odds.map(function (o) { return o.label + o.percent + '%'; }).join('');
  }
  var DAYS = [['out', '1日目（往路）'], ['back', '2日目（復路）']];

  function layoutProblem(ctx) {
    var bad = ui.nowrapProblems(ctx.root).concat(ui.nameFitProblems(ctx.root));
    kit.all(ctx, '*').forEach(function (n) {
      if (n.clientWidth && n.scrollWidth > n.clientWidth + 1) bad.push(n.className + ' の中身がはみ出す');
      if (/^(slot|desk|trial|day)/.test(n.className) && n.clientHeight && n.scrollHeight > n.clientHeight + 1) bad.push(n.className + ' の中身が高さに入らない');
    });
    // 行の中と、日ごとの見出しの中で、文字と文字が重ならない
    kit.all(ctx, '.slot-line, .day, .day-odds').forEach(function (line) {
      for (var i = 1; i < line.children.length; i++) {
        if (line.children[i].getBoundingClientRect().left < line.children[i - 1].getBoundingClientRect().right - 1) bad.push('重なる: ' + line.textContent);
      }
    });
    // 替えたあとの転倒の見込みは、同じ枠の言葉とも、適性や秒とも重ならない
    kit.all(ctx, '.trial-slip').forEach(function (n) {
      var a = n.getBoundingClientRect();
      Array.prototype.forEach.call(n.parentNode.children, function (other) {
        var b = other.className === 'stat-label' ? kit.inkRect(other) : other.getBoundingClientRect();
        if (other !== n && a.left < b.right && b.left < a.right && a.top < b.bottom - 1 && b.top < a.bottom - 1) bad.push('転倒の見込みが重なる: ' + n.parentNode.textContent);
      });
    });
    return bad[0] || '';
  }

  test('上の帯が view のとおり', function (ctx) {
    return kit.hudProblem(ctx) || true;
  });

  test('見本の条件', function (ctx) {
    var v = ui.view();
    var out = v.entry.unavailable.length;
    if (kit.sampleProblem(ctx)) return kit.sampleProblem(ctx);
    if (ctx.params.preset === 'end') {
      if (picked(ctx) !== String(v.entry.sections.length)) return '選んだ行 ' + picked(ctx);
      var end = globalThis.scrollY + globalThis.innerHeight;
      return end >= document.documentElement.scrollHeight - 1 || '下まで送っていない: ' + end;
    }
    if (ctx.params.preset === 'swap' || ctx.params.preset === 'snow') return (picked(ctx) === '3' && trials(ctx).filter(Boolean).length === rows(ctx).length - 1) || '選んだ行 ' + picked(ctx);
    if (picked(ctx)) return '選んでいる行がある: ' + picked(ctx);
    if (ctx.params.preset === 'swapped') {
      if (kit.all(ctx, '[data-swapped]').length !== 2) return '入れ替えたばかりの印が2つでない';
      return sum(ids(ctx).slice(0, count())) < sum(v.entry.auto) || 'おまかせより速くない';
    }
    return (ctx.params.seed !== null || out === 0) && ids(ctx).slice(0, count()).join() === v.entry.auto.join() || 'おまかせの並びでない（走れない部員 ' + out + '人）';
  });

  // .lead の字の大きさを、ほかの画面の作り直しにつられて変えない（幅320 で折れると、下の行が全部ずれる）
  test('見出しと、秒の見方の説明が、どちらも1行に収まる', function (ctx) {
    var list = kit.all(ctx, '.lead h2, .lead p');
    if (list.length !== 2) return '見出しと説明が ' + list.length + ' 個';
    var bad = list.filter(function (n) { return kit.inkRect(n).height > parseFloat(getComputedStyle(n).fontSize) * 2; });
    return !bad.length || '折れている: ' + bad[0].textContent;
  });

  test('開いたときはおまかせの並び。行の文字が view のとおり', fresh(function (ctx) {
    var v = ui.view();
    var e = v.entry;
    var by = {};
    v.members.forEach(function (m) { by[m.id] = m; });
    var order = ids(ctx);
    if (order.slice(0, count()).join() !== e.auto.join()) return 'おまかせの並びでない: ' + order.join();
    if (order.concat(e.unavailable).sort().join() !== v.members.map(function (m) { return m.id; }).sort().join()) return '部員が全員そろっていない';
    var want = order.map(function (id, i) {
      var m = by[id];
      var who = m.name + m.grade + '年';
      if (i >= count()) return '補欠向く区間 ' + kit.suitsText(m.sections) + who + '総合' + m.rank + ' ' + m.total;
      return e.sections[i].name + e.sections[i].trait + ui.diff(e.fits[id][i].sec) + who + slipText('雪なら', e.fits[id][i]) + e.sections[i].abilities.map(function (a) {
        var have = m.abilities.filter(function (x) { return x.key === a.key; })[0];
        return a.label + have.rank + ' ' + have.value;
      }).join('');
    }).concat(e.unavailable.map(function (id) { return '故障今年は走れない' + by[id].name + by[id].grade + '年総合' + by[id].rank + ' ' + by[id].total; }));
    var got = kit.texts(ctx, '.slot');
    for (var i = 0; i < want.length; i++) if (got[i] !== want[i]) return (i + 1) + '行目が「' + got[i] + '」（「' + want[i] + '」のはず）';
    return got.length === want.length && kit.primaryProblem(ctx, 'この並びで走る') === '' && totalProblem(ctx) === '' || '行の数・主ボタン・合計のどれかが違う';
  }));

  test('どの行を選んでも、5つの能力と、ほかの行の適性と秒が view のとおりで、崩れない。もう一度で外れる', fresh(function (ctx) {
    var v = ui.view();
    var e = v.entry;
    var order = ids(ctx);
    var size = count();
    function shown(label, fit) { return label + 'なら' + fit.rank + ' ' + fit.value + ui.diff(fit.sec) + slipText('', fit); }
    for (var p = 0; p < order.length; p++) {
      press(ctx, p);
      if (picked(ctx) !== String(p)) return (p + 1) + '行目が選ばれない';
      var m = v.members.filter(function (x) { return x.id === order[p]; })[0];
      var abilities = m.abilities.map(function (a) { return a.label + a.rank + ' ' + a.value; }).join('');
      if (kit.texts(ctx, '.desk .abilities').join() !== abilities || kit.texts(ctx, '.desk-name').join() !== m.name) return (p + 1) + '行目の能力が違う';
      if (kit.texts(ctx, '.desk .honor').join('') !== kit.titlesText(m.titles)) return (p + 1) + '行目の称号が違う';
      var got = trials(ctx);
      for (var i = 0; i < order.length; i++) {
        var want = i === p || (p >= size && i >= size) ? '' : p < size ? shown(e.sections[p].name, e.fits[order[i]][p]) : shown(m.name.split(' ')[0], e.fits[m.id][i]);
        if (got[i] !== want) return (p + 1) + '行目を選んだときの' + (i + 1) + '行目が「' + got[i] + '」（「' + want + '」のはず）';
      }
      if (layoutProblem(ctx)) return (p + 1) + '行目：' + layoutProblem(ctx);
      press(ctx, p);
      if (picked(ctx) || trials(ctx).join('')) return (p + 1) + '行目が外れない';
    }
    return true;
  }));

  // 区間どうし、区間と補欠（どちらが先でも）、補欠どうし。何度替えても合計が合い、おまかせに戻せる
  test('押す → 押すで2人が入れ替わり、合計の差が出て、おまかせに戻せる', fresh(function (ctx) {
    var first = names(ctx);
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
      if (names(ctx).join() !== now.join()) return (a + 1) + '行目と' + (b + 1) + '行目が入れ替わらない';
      if (picked(ctx)) return '入れ替えたあとも選んだまま';
      if (totalProblem(ctx) || layoutProblem(ctx)) return totalProblem(ctx) || layoutProblem(ctx);
    }
    if (now.length > size + 1) {
      press(ctx, size);
      press(ctx, size + 1);
      if (names(ctx).join() !== now.join() || picked(ctx) !== String(size + 1)) return '補欠どうしが選び直しにならない';
      press(ctx, size + 1);
    }
    ctx.root.querySelector('[data-key="reset"]').click();
    if (names(ctx).join() !== first.join()) return 'おまかせに戻らない';
    return totalProblem(ctx) || ctx.root.querySelector('[data-key="reset"]').disabled || '戻したあとも「おまかせに戻す」が押せる';
  }));

  test('選んでも入れ替えても、見ている位置と行の場所が動かない', fresh(function (ctx) {
    var y = Math.floor((document.documentElement.scrollHeight - globalThis.innerHeight) / 2);
    globalThis.scrollTo(0, y);
    function at() {
      return globalThis.scrollY + ':' + kit.all(ctx, '.slot, .foot').map(function (n) { return Math.round(n.getBoundingClientRect().top); }).join();
    }
    var before = at();
    var steps = [5, 2, 6, rows(ctx).length - 1, 4, 4]; // 4つめは、いちばん下の行（補欠がいれば補欠）
    for (var i = 0; i < steps.length; i++) {
      press(ctx, steps[i]);
      if (at() !== before) return (i + 1) + '回目に押したら動いた: ' + before + ' → ' + at();
    }
    return true;
  }));

  // 称号の帯は一覧に重なる。帯が何行でも、いちばん下まで送れば最後の行が帯の上に全部見えて押せ、そこで選んでも外しても何も動かない
  test('称号の帯が1行でも2行でも、いちばん下まで送ると、最後の行が全部見えて押せる。そこで選んでも外しても動かない', kit.restoring(function (ctx) {
    var original = ui.view;
    var v = JSON.parse(JSON.stringify(original()));
    var seen = {};
    function top(n) { return n.getBoundingClientRect().top; }
    function bottom(n) { return n.getBoundingClientRect().bottom; }
    function at() {
      return globalThis.scrollY + ':' + kit.all(ctx, '.slot, .foot').map(function (n) { return Math.round(top(n)); }).join();
    }
    function toEnd() { globalThis.scrollTo(0, document.documentElement.scrollHeight); }
    // いちばん下まで送ってある所で：最後の行（故障の行のこともある）が、帯に隠れていないか
    function hidden() {
      var all = kit.all(ctx, '.slot');
      var last = all[all.length - 1];
      var edge = top(ctx.root.querySelector('.desk .honors') || ctx.root.querySelector('.foot'));
      if (bottom(last) > edge) return '最後の行の下端 ' + bottom(last) + ' が帯 ' + edge + ' に隠れる';
      var x = last.getBoundingClientRect().left + last.offsetWidth / 2;
      var ok = [top(last) + 3, (top(last) + bottom(last)) / 2, bottom(last) - 3].every(function (y) { return last.contains(document.elementFromPoint(x, y)); });
      return ok ? '' : '最後の行の、上・まん中・下のどこかが押せない';
    }
    try {
      ui.view = function () { return v; };
      // 走者の1人だけに、称号を1つから、いちばん多い数まで。最後に、いちばん下の行の部員にも1つ（帯の高さが2通り）
      for (var n = 1; n <= kit.longTitles.length + 1; n++) {
        var both = n > kit.longTitles.length;
        v.members.forEach(function (m) { m.titles = m.id === v.entry.auto[0] ? kit.longTitles.slice(0, n) : []; });
        ui.show('entry');
        var end = rows(ctx).length - 1;
        if (both) {
          v.members.filter(function (m) { return m.id === ids(ctx)[end]; })[0].titles = kit.longTitles.slice(0, 1);
          ui.redraw();
        }
        var where = both ? '2人に称号：' : '称号' + n + 'つ：';
        toEnd();
        var before = at();
        if (hidden()) return where + '選ぶ前に' + hidden();
        var steps = [0, 0, end, end, 0, end]; // 選ぶ・外す・最後の行を選ぶ・外す・選ぶ・最後の行と入れ替える
        for (var i = 0; i < steps.length; i++) {
          press(ctx, steps[i]);
          var step = where + (i + 1) + '回目に押したら、';
          if (at() !== before) return step + '動いた: ' + before + ' → ' + at();
          if (hidden()) return step + hidden();
          var band = ctx.root.querySelector('.desk .honors');
          var spare = band ? top(band) - bottom(kit.all(ctx, '.slot').pop()) : 0;
          if (!both && spare > 12) return step + '帯の上に ' + spare + 'px も空く'; // 空きは、いちばん高い帯の分だけ
          toEnd();
          if (at() !== before) return step + 'まだ下へ送れる: ' + before + ' → ' + at();
          var tags = kit.all(ctx, '.desk .honor');
          if (tags.length) seen[1 + Math.round((top(tags[tags.length - 1]) - top(tags[0])) / tags[0].offsetHeight)] = true;
        }
      }
      if (!seen[1] || !seen[2]) return '帯が1行と2行の両方にならない: ' + Object.keys(seen).join();
      // 称号のある部員がいなければ、一覧の下に空きはない
      v.members.forEach(function (m) { m.titles = []; });
      ui.show('entry');
      toEnd();
      var gap = top(ctx.root.querySelector('.foot')) - bottom(ctx.root.querySelector('.body').lastChild);
      return (!kit.all(ctx, '.honors-room').length && gap < 12) || '称号のある部員がいないのに、下に ' + gap + 'px の空きがある';
    } finally {
      ui.view = original;
    }
  }));

  test('並べたとおりの走者が、1区から順にエンジンに渡る', fresh(function (ctx) {
    press(ctx, 0);
    press(ctx, 6);
    press(ctx, rows(ctx).length - 1);
    press(ctx, 3);
    var lineup = ids(ctx).slice(0, count());
    kit.primary(ctx).click();
    var v = ui.view();
    if (v.phase !== 'race') return '次の局面: ' + v.phase;
    var got = v.race.lineup.map(function (x) { return x.memberId; });
    return got.join() === lineup.join() || '渡った並び ' + got.join() + '（画面は ' + lineup.join() + '）';
  }));

  // 予報の型5つ × 2日。文字は view のまま（0% の天候は view に入っていない）。雪がなければ、4区・5区の行も、高さも、ほかの区間と同じ
  var FORECASTS = Dopa.config.race.forecasts.map(function (f) {
    var names = {};
    Dopa.config.race.weathers.forEach(function (w) { names[w.key] = w.label; });
    return { key: f.key, label: f.label, odds: f.odds.map(function (o) { return { key: o.key, label: names[o.key], percent: Math.round(o.prob * 100) }; }) };
  });
  test('予報：日ごとに、型の名前と、ありうる天候の％だけ。雪のない日は「雪なら転倒」の行も空きもない', kit.restoring(function (ctx) {
    var original = ui.view;
    var base = original();
    var size = count();
    function snowy(f) { return f.odds.some(function (o) { return o.label === '雪'; }); }
    try {
      for (var n = 0; n < FORECASTS.length; n++) {
        var v = JSON.parse(JSON.stringify(base));
        var f = { out: FORECASTS[n], back: FORECASTS[(n + 2) % FORECASTS.length] };
        v.entry.forecast = f;
        Object.keys(v.entry.fits).forEach(function (id) {
          v.entry.fits[id].forEach(function (x, i) { x.slip = (i === 3 && snowy(f.out)) || (i === 4 && snowy(f.back)) ? 60 : null; });
        });
        ui.view = function () { return v; };
        ui.show('entry');
        for (var d = 0; d < DAYS.length; d++) {
          var got = kit.texts(ctx, '.day')[d];
          if (got !== dayText(DAYS[d][1], f[DAYS[d][0]])) return '予報が「' + got + '」（「' + dayText(DAYS[d][1], f[DAYS[d][0]]) + '」のはず）';
        }
        var tall = rows(ctx).map(function (r, i) { return r.offsetHeight > rows(ctx)[0].offsetHeight ? i : -1; }).filter(function (i) { return i >= 0; }).join();
        var want = [snowy(f.out) ? 3 : -1, snowy(f.back) ? 4 : -1].filter(function (i) { return i >= 0; }).join();
        if (tall !== want || kit.all(ctx, '.slot-slip').length !== want.split(',').filter(Boolean).length) return f.out.label + '・' + f.back.label + '：高い行が ' + tall + '（' + want + ' のはず）';
        for (var p = 0; p <= Math.min(size, rows(ctx).length - 1); p++) {
          press(ctx, p);
          if (layoutProblem(ctx)) return f.out.label + '・' + f.back.label + 'で' + (p + 1) + '行目を選ぶ：' + layoutProblem(ctx);
          press(ctx, p);
        }
      }
      return true;
    } finally {
      ui.view = original;
    }
  }));

  // 雪がありうる日の札は、ほかの天候と、地の明るさがはっきり違う（色の違いだけに頼らない）
  test('予報：雪の札は、ほかの天候より地がずっと暗い', function () {
    // 要素は天候ごとに新しく作る（WebKit は、同じ要素の data-weather を替えても var(--sky-bg) の地の色を計算し直さない）
    var light = Dopa.config.race.weathers.map(function (w) {
      var box = document.createElement('div');
      box.setAttribute('data-weather', w.key);
      box.style.background = 'var(--sky-bg)';
      document.body.appendChild(box);
      var rgb = getComputedStyle(box).backgroundColor;
      box.remove();
      return { label: w.label, sum: rgb.match(/\d+/g).slice(0, 3).reduce(function (s, x) { return s + Number(x); }, 0) / 3 };
    });
    var snow = light.filter(function (x) { return x.label === '雪'; })[0].sum;
    var bad = light.filter(function (x) { return x.label !== '雪' && x.sum - snow < 100; });
    return !bad.length || bad[0].label + 'との差が ' + (bad[0].sum - snow);
  });

  // 【動き】4区・5区の見込みは、入れ替えた部員のものに替わる。どの見本からでも、2日とも雪がありうる年で
  test('4区・5区の部員を替えると、「雪なら転倒」が新しい部員の見込みに替わる', kit.restoring(function (ctx) {
    ui.sample.find(kit.sampleOf('entry', 'snow'));
    ui.show('entry');
    var fits = ui.view().entry.fits;
    var size = count();
    var pairs = [[3, 0], [size, 4], [3, 4]];
    function problem() {
      var order = ids(ctx);
      var want = [3, 4].map(function (i) { return '雪なら転倒 ' + fits[order[i]][i].slip + '%'; }).join('｜');
      var got = kit.texts(ctx, '.slot-slip').join('｜');
      return got === want ? '' : '「' + got + '」（「' + want + '」のはず）';
    }
    if (problem()) return problem();
    for (var n = 0; n < pairs.length; n++) {
      var before = ids(ctx);
      press(ctx, pairs[n][0]);
      press(ctx, pairs[n][1]);
      if (ids(ctx).join() === before.join()) return '入れ替わらない';
      if (problem()) return problem();
    }
    return true;
  }));

  // まず出ない、いちばん長い文字を、view の写しで描く（state には触らない）
  test('秒がいちばん長くても崩れない', kit.restoring(function (ctx) {
    var original = ui.view;
    var v = JSON.parse(JSON.stringify(original()));
    v.members.forEach(function (m) {
      Object.assign(m, { total: 100, rank: 'S', sections: kit.longSuits, titles: kit.longTitles });
      m.abilities.forEach(function (a) { Object.assign(a, { value: 100, rank: 'S' }); });
      if (v.entry.fits[m.id]) v.entry.fits[m.id].forEach(function (f) { Object.assign(f, { value: 100, rank: 'S', sec: -200, slip: f.slip === null ? null : 60 }); });
    });
    var order = v.entry.auto;
    v.entry.fits[order[1]][0].sec = 200;
    v.entry.fits[order[0]][1].sec = 200;
    try {
      ui.view = function () { return v; };
      ui.show('entry');
      if (layoutProblem(ctx)) return layoutProblem(ctx);
      var ends = [0, rows(ctx).length - 1]; // 1区と、いちばん下の行（補欠がいれば補欠）
      for (var p = 0; p < ends.length; p++) {
        press(ctx, ends[p]);
        if (layoutProblem(ctx)) return layoutProblem(ctx);
        press(ctx, ends[p]);
      }
      press(ctx, 0);
      press(ctx, 1);
      // 速い2人（−200秒）が、どちらも +200秒の区間へ移る
      if (kit.texts(ctx, '.desk-total').join() !== '並びの合計おまかせより ' + ui.span(4 * 200) + '遅い') return '合計が違う: ' + kit.texts(ctx, '.desk-total').join();
      return totalProblem(ctx) || layoutProblem(ctx) || true;
    } finally {
      ui.view = original;
    }
  }));

  // 走れる部員が区間の数ちょうど（残りは全員故障）の年
  test('補欠が1人もいなくても、並べ替えられて崩れない', kit.restoring(function (ctx) {
    var original = ui.view;
    var v = JSON.parse(JSON.stringify(original()));
    v.members.forEach(function (m) {
      m.canRun = v.entry.auto.indexOf(m.id) >= 0;
      if (!m.canRun) delete v.entry.fits[m.id];
    });
    v.entry.unavailable = v.members.filter(function (m) { return !m.canRun; }).map(function (m) { return m.id; });
    try {
      ui.view = function () { return v; };
      ui.show('entry');
      var first = names(ctx);
      if (first.length !== count() || kit.all(ctx, '.slot[disabled]').length !== v.members.length - count()) return '行の数が違う: ' + first.length;
      press(ctx, count() - 1);
      if (trials(ctx).filter(Boolean).length !== count() - 1 || layoutProblem(ctx)) return '選んだとき：' + (layoutProblem(ctx) || trials(ctx).join('｜'));
      press(ctx, 0);
      var now = names(ctx);
      if (now[0] !== first[count() - 1] || now[count() - 1] !== first[0]) return '入れ替わらない';
      return totalProblem(ctx) || layoutProblem(ctx) || true;
    } finally {
      ui.view = original;
    }
  }));

  test('いちばん下まで送ると、最後の行が主ボタンの帯に隠れない', kit.restoring(function (ctx) {
    globalThis.scrollTo(0, document.documentElement.scrollHeight);
    var end = ctx.root.querySelector('.body').lastChild.getBoundingClientRect().bottom;
    var foot = ctx.root.querySelector('.foot').getBoundingClientRect();
    if (end > foot.top + 1) return '行の下端 ' + end + ' がボタンの帯 ' + foot.top + ' に隠れる';
    return Math.abs(foot.bottom - globalThis.innerHeight) <= 1 || 'ボタンの帯が下に付いていない';
  }));
})();
