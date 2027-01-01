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
  function click(ctx, key) {
    var node = ctx.root.querySelector('[data-key="' + key + '"]');
    if (!node) throw new Error(key + ' が画面にない');
    node.click();
  }
  function wrong(what, got, want) { return got === want ? '' : what + 'が「' + got + '」（「' + want + '」のはず）'; }
  function family(name) { return name.split(' ')[0]; }
  function figure(x) { return x.rank + ' ' + x.value; }
  // どの見本から始めても、まったく同じことをする項目：見本なしの画面でだけ走らせる（大きさごとには、いつも走る）
  function once(fn) {
    return function (ctx) { return ctx.params.preset ? { ok: true, detail: '見本なしの画面で見る' } : fn(ctx); };
  }
  // 開いたときの並び：いちばん速い8人と、残りの走れる部員（一覧の順）
  function firstOf(v) {
    return v.entry.best.concat(v.members.filter(function (m) { return m.canRun && v.entry.best.indexOf(m.id) < 0; }).map(function (m) { return m.id; }));
  }
  // i 番目に id を入れる：いまの人と、場所を入れ替える
  function put(slots, i, id) {
    var next = slots.slice();
    next[slots.indexOf(id)] = slots[i];
    next[i] = id;
    return next;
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

  // 全体の速さの言葉：いちばん速い並びとの差（すべてを足し直して、くらべる）
  function speed(v, lineup) {
    var d = sum(lineup) - sum(v.entry.best);
    return lineup.join() === v.entry.best.join() ? 'いちばん速い' : d > 0 ? ui.span(d) + ' おそくなる' : 'いちばんと同じ速さ';
  }
  // いま出ているものの全部が view のとおりか。どの見本・どの操作のあとでも使う。
  // o：{ slots: いまの並び, at: 板を開いている区間（0が1区）, base: 板を開いたときの並び, table: 全員の能力の板が開いているか }。省いたら、何も触っていないとき
  function problem(ctx, o) {
    var v = ui.view();
    var e = v.entry;
    var size = count();
    o = Object.assign({ slots: firstOf(v) }, o);
    var lineup = o.slots.slice(0, size);
    var changed = lineup.join() !== e.best.join();
    var main = '.screen.entry ';
    var cards = kit.all(ctx, '.opener').map(function (n) { return n.textContent + (n.querySelector('.like[data-lit]') ? '光' : '') + (n.hasAttribute('data-own') ? '自' : ''); }).join('｜');
    var wantCards = lineup.map(function (id, i) {
      var m = memberOf(v, id);
      var fit = e.fits[id][i];
      return family(m.name) + (i + 1) + '区' + (m.like ? m.like.mark : '') + figure(fit) + (fit.slip === null ? '' : '転倒 ' + fit.slip + '%') + (e.lit.indexOf(id) >= 0 ? '光' : '') + (id !== e.best[i] ? '自' : '');
    }).join('｜');
    var days = [['1日目', e.forecast.out], ['2日目', e.forecast.back]].map(function (d) { return d[0] + (snow(d[1]) ? '雪 ' + snow(d[1]).percent + '%' : d[1].label); }).join('｜');
    var looks = [e.lit.length ? '光る印の人は、予報の天候に強い' : '替えたい区間があれば、押す'].concat(e.unavailable.length ? '故障で走れない：' + e.unavailable.map(function (id) { return family(memberOf(v, id).name); }).join('・') : []).join('｜');
    var bad = wrong('問い', one(ctx, '.ask'), 'この並びで走る？') || wrong('見るだけの字', one(ctx, main + '.look'), looks) || wrong('予報の見出し', one(ctx, '.day'), days) || wrong('8人のカード', cards, wantCards) ||
      wrong('下線の字', one(ctx, main + '.links'), (changed ? 'いちばん速い並びに戻す' : '') + '全員の能力を見る') ||
      wrong('緑の帯', one(ctx, main + '.change'), (changed ? '自分で替えた並びは、全体で' : 'この並びは') + speed(v, lineup));
    if (bad) return bad;
    if (kit.all(ctx, '.openers').map(function (n) { return n.children.length; }).join() !== '4,4') return '日ごとの人数が違う';
    if (o.at !== undefined) bad = sheetProblem(ctx, v, o);
    else if (o.table) bad = tableProblem(ctx, v, o.slots);
    else bad = kit.all(ctx, '.sheet').length ? '板が開いている' : kit.primaryProblem(ctx, 'この並びで走る');
    return bad || kit.layoutProblem(ctx) || ui.rosterProblems(ctx.root)[0] || '';
  }

  // 板の「おすすめ」（D-077）：いまの並び base の i 番目に入れて、8区間の合計がいちばん小さくなる人。いちばん速い並びか、だれに替えても小さくならなければ、いまの人。同じ秒なら、板の上の人（list の順）
  function tipOf(v, base, i, list) {
    var size = count();
    if (base.slice(0, size).join() === v.entry.best.join()) return base[i];
    var secs = list.map(function (id) { return sum(put(base, i, id).slice(0, size)); });
    var least = Math.min.apply(null, secs);
    return least < sum(base.slice(0, size)) ? list[secs.indexOf(least)] : base[i];
  }

  // 「4区を、だれに走らせる？」の板
  function sheetProblem(ctx, v, o) {
    var e = v.entry;
    var i = o.at;
    var section = e.sections[i];
    var now = o.base[i];
    var on = o.slots[i];
    function place(n) { return n < count() ? (n + 1) + '区' : '補欠'; }
    // いまの人が先頭、残りは、その区間の力が強い順。おすすめが、いまの人でなければ、2番目へ
    var list = [now].concat(o.base.filter(function (id) { return id !== now; }).map(function (id, n) { return { id: id, n: n }; }).sort(function (a, b) { return e.fits[b.id][i].value - e.fits[a.id][i].value || a.n - b.n; }).map(function (x) { return x.id; }));
    var tip = tipOf(v, o.base, i, list);
    if (tip !== now) list = [now, tip].concat(list.filter(function (id) { return id !== now && id !== tip; }));
    var want = list.map(function (id) {
      var m = memberOf(v, id);
      var fit = e.fits[id][i];
      return family(m.name) + (id === tip ? 'おすすめ' : '') + (id === now ? 'いまの' : '') + place(o.base.indexOf(id)) + (fit.slip !== null ? '・転倒 ' + fit.slip + '%' : m.like ? '・' + m.like.label : '') + (i + 1) + '区の力' + figure(fit);
    }).join('｜');
    var chosen = kit.all(ctx, 'input[name="runner"]:checked').map(function (n) { return n.value; }).join();
    return wrong('板の名前', one(ctx, '.sheet-title'), (i + 1) + '区を、だれに走らせる？') ||
      wrong('板の1行', one(ctx, '.sheet .look'), section.short + '。' + section.abilities.map(function (a) { return a.label; }).join('と') + 'が効く' + (e.fits[now][i].slip === null ? '' : '。転倒は、雪のとき')) ||
      wrong('板のカード', one(ctx, '.sheet .opt'), want) || wrong('選んでいる人', chosen, on) ||
      wrong('板の緑の帯', one(ctx, '.sheet .change'), (on === now ? 'いまの並びは、' : family(memberOf(v, on).name) + 'に替えると、') + '全体で' + speed(v, o.slots.slice(0, count())) +
        (on === now ? '' : family(memberOf(v, now).name) + 'は ' + place(o.slots.indexOf(now)) + 'へ')) || wrong('板の主ボタン', one(ctx, '.sheet [data-primary]'), 'とじる');
  }

  // 「全員の能力」の板：全員が同じ形で、走る区間に効く能力が強い
  function tableProblem(ctx, v, order) {
    var e = v.entry;
    var size = count();
    var all = kit.all(ctx, '.person');
    if (all.map(function (n) { return n.getAttribute('data-person'); }).join() !== order.concat(e.unavailable).join()) return '一覧の順が違う';
    for (var i = 0; i < all.length; i++) {
      var id = all[i].getAttribute('data-person');
      var m = memberOf(v, id);
      var own = i < size ? i : null;
      var want = {
        tag: e.unavailable.indexOf(id) >= 0 ? '故障' : own === null ? '補欠' : e.sections[own].name,
        name: m.name, grade: m.grade + '年', talent: (m.pace || m.read).label, total: '総合' + m.rank + ' ' + m.total,
        like: m.like ? m.like.mark : '',
        last: !m.last ? '—' : m.last.ran ? '去年' + m.last.section.no + '区' + (m.last.rank ? m.last.rank + '位' : '') : '去年 控え', honor: m.titles.length ? m.titles[0].label + (m.titles.length > 1 ? '+' + (m.titles.length - 1) : '') : '—',
        side: own === null ? '—' : ui.diff(e.fits[id][own].sec),
      };
      m.abilities.forEach(function (a) { want[a.key] = figure(a); });
      for (var key in want) {
        var got = all[i].querySelector('[data-field="' + key + '"]').textContent;
        if (got !== want[key]) return (i + 1) + '行目の ' + key + ' が「' + got + '」（「' + want[key] + '」のはず）';
      }
      var marks = Array.prototype.map.call(all[i].querySelectorAll('[data-mark]'), function (n) { return n.getAttribute('data-field'); }).sort().join();
      if (marks !== (own === null ? '' : e.sections[own].abilities.map(function (a) { return a.key; }).sort().join())) return (i + 1) + '行目の色の板が ' + marks;
      // 効く能力は、板のほかに、字の大きさと太さでも分かる
      var cells = all[i].querySelectorAll('.person-ability .rank');
      for (var c = 0; c < cells.length; c++) {
        var strong = parseFloat(getComputedStyle(cells[c]).fontSize) > 14 && Number(getComputedStyle(cells[c]).fontWeight) >= 700;
        if (strong !== cells[c].parentNode.hasAttribute('data-mark')) return (i + 1) + '行目の、能力の字の強さが違う';
      }
      // 予報の天候に強い人だけ、印が光る
      if (!!all[i].querySelector('.like[data-lit]') !== (e.lit.indexOf(id) >= 0)) return (i + 1) + '行目の印の光り方が違う';
      // 最後の学年だけ、学年が濃い札
      var dark = getComputedStyle(all[i].querySelector('[data-field="grade"]')).backgroundColor !== 'rgba(0, 0, 0, 0)';
      if (dark !== (m.grade === 4)) return (i + 1) + '行目の学年の札が違う';
    }
    // 雪なら転倒：起きうる区間の行のすぐ上にだけ
    var risky = order.slice(0, size).map(function (id, n) { return e.fits[id][n].slip === null ? null : { no: n, text: '雪なら転倒 ' + e.fits[id][n].slip + '%' }; }).filter(Boolean);
    if (one(ctx, '.slip-note') !== risky.map(function (r) { return r.text; }).join('｜')) return '雪なら転倒が「' + one(ctx, '.slip-note') + '」';
    if (kit.all(ctx, '.slip-note').some(function (n, k) { return n.nextElementSibling !== all[risky[k].no]; })) return '雪なら転倒が、その区間の行の上にない';
    // 色の板と、となりの字が重ならない
    var tight = kit.all(ctx, '.person-ability').filter(function (n) { return kit.inkRect(n).right > n.getBoundingClientRect().right + 0.5; });
    return tight.length ? '能力の数が、マスからはみ出す: ' + tight[0].textContent : '';
  }

  // 選ぶカード8枚と、緑の帯と、主ボタンが、送らずに見えるか（使える高さ560 以上で）。カードの上の縁の札が、ほかの字に重ならないか
  function firstLook(ctx) {
    globalThis.scrollTo(0, 0);
    var head = bottom(ctx.root.querySelector('.hud'));
    var foot = top(ctx.root.querySelector('.screen.entry .foot'));
    var hidden = kit.room() < 560 ? [] : kit.all(ctx, '.ask, .day, .opener').filter(function (n) { return top(n) < head || bottom(n) > foot + 1; });
    if (hidden.length) return '送らないと見えない: ' + hidden[0].textContent;
    var hit = kit.all(ctx, '.opener-flag').filter(function (f) {
      var a = f.getBoundingClientRect();
      return kit.all(ctx, '.opener [data-name], .opener .like, .opener-value, .day > *').some(function (n) {
        var b = kit.inkRect(n);
        return a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 5 && b.top < a.bottom - 5; // 字の箱の、上下の余りの5pxまでは数えない
      });
    });
    return hit.length ? '「' + hit[0].textContent + '」が、ほかの字に重なる' : '';
  }

  test('上の帯が view のとおり', function (ctx) {
    return kit.hudProblem(ctx) || true;
  });

  test('問い・予報・8人のカード・緑の帯・板が、view のとおり', kit.restoring(function (ctx) {
    var l = ui.app.local;
    if (l.profile) click(ctx, 'profile-close'); // 詳細の板の見本は、閉じてから
    var o = { at: l.at, base: l.base, table: l.table };
    if (l.slots) o.slots = l.slots;
    return problem(ctx, o) || true;
  }));

  test('見本の条件', function (ctx) {
    var preset = ctx.params.preset;
    if (kit.sampleProblem(ctx)) return kit.sampleProblem(ctx);
    if (globalThis.scrollY) return '送ってある: ' + globalThis.scrollY;
    if (kit.all(ctx, '.sheet').length !== (['profile', 'pick', 'all'].indexOf(preset) >= 0 ? 1 : 0)) return '開いている板が、見本と違う';
    if (preset === 'pick') return one(ctx, '.sheet-title') === '4区を、だれに走らせる？' || '4区の板でない';
    if (preset === 'all') return one(ctx, '.sheet-title') === '全員の能力' || '全員の能力の板でない';
    if (preset === 'lit') return kit.all(ctx, '.opener .like[data-lit]').length >= 1 || '光る印がない';
    return (kit.all(ctx, '.opener[data-own]').length === (preset === 'swapped' ? 2 : 0)) || '並びが、見せたいものと違う';
  });

  test('8人のカードと、緑の帯と、主ボタンが、送らずに見える。「転倒」の札が、ほかの字に重ならない', kit.restoring(function (ctx) {
    ui.show('entry');
    return firstLook(ctx) || bottom(kit.primary(ctx)) <= ui.usable().bottom || '主ボタンが、使える場所の外';
  }));

  // 【動き】1タップで進む
  test('何も触らずに主ボタンだけで、いちばん速い並びがエンジンに渡る', fresh(function (ctx) {
    var best = ui.view().entry.best.join();
    kit.primary(ctx).click();
    var v = ui.view();
    if (v.phase !== 'race') return '次の局面: ' + v.phase;
    return v.race.lineup.map(function (x) { return x.memberId; }).join() === best || '渡った並びが違う';
  }));

  test('どの区間のカードを押しても、走れる全員から選べて、緑の帯に、全体で何秒おそくなるかが出る。だれを選んでも合い、いまの人に戻せる', once(fresh(function (ctx) {
    var v = ui.view();
    var first = firstOf(v);
    for (var i = 0; i < count(); i++) {
      click(ctx, 'slot-' + i);
      if (problem(ctx, { slots: first, at: i, base: first })) return (i + 1) + '区を開く：' + problem(ctx, { slots: first, at: i, base: first });
      for (var n = 0; n < first.length; n++) {
        click(ctx, 'runner-' + first[n]);
        var o = { slots: put(first, i, first[n]), at: i, base: first };
        if (problem(ctx, o)) return (i + 1) + '区に ' + memberOf(v, first[n]).name + '：' + problem(ctx, o);
      }
      click(ctx, 'runner-' + first[i]);
      click(ctx, 'sheet-close');
      if (problem(ctx)) return (i + 1) + '区を元に戻して閉じる：' + problem(ctx);
    }
    return true;
  })));

  // 区間どうし、区間と補欠（どちらへも）。何度替えても合い、はじめに戻せて、替えたとおりに渡る
  test('続けて替えても、並び・帯・一覧が合う。いちばん速い並びに戻せる。替えたとおりの走者が、1区から順にエンジンに渡る', once(fresh(function (ctx) {
    var v = ui.view();
    var first = firstOf(v);
    var now = first.slice();
    var size = count();
    var steps = [[3, first[0]], [1, first[size] || first[2]], [5, first[1]], [size - 1, now[3]]];
    function move(k) {
      click(ctx, 'slot-' + steps[k][0]);
      click(ctx, 'runner-' + steps[k][1]);
      ctx.root.querySelector('.sheet-back').click(); // 板の外
      now = put(now, steps[k][0], steps[k][1]);
      return problem(ctx, { slots: now });
    }
    for (var k = 0; k < steps.length; k++) {
      var bad = move(k);
      if (bad) return (k + 1) + '回目：' + bad;
    }
    click(ctx, 'table');
    if (problem(ctx, { slots: now, table: true })) return '一覧：' + problem(ctx, { slots: now, table: true });
    click(ctx, 'sheet-close');
    click(ctx, 'reset');
    if (problem(ctx)) return '戻したあと：' + problem(ctx);
    now = first.slice();
    if (move(0) || move(1)) return 'もう一度替えると、合わない';
    kit.primary(ctx).click();
    if (ui.view().phase !== 'race') return '次の局面: ' + ui.view().phase;
    var got = ui.view().race.lineup.map(function (x) { return x.memberId; }).join();
    return got === now.slice(0, size).join() || '渡った並び ' + got;
  })));

  // 自分で替えたあとの板でも：「おすすめ」はちょうど1人で、その人に替えると、だれに替えるより速い。はじめの並びと、いちばん速い並びに戻したあとは、いまの人
  test('板の「おすすめ」は、いまの並びから替えて、全体がいちばん速くなる人。替えて速くなる人がいなければ、いまの人', once(kit.restoring(function (ctx) {
    var seen = { all: 0, moved: 0, notBest: 0, stay: 0 };
    for (var seed = 1; seed <= 12; seed++) {
      ui.sample.reach({ seed: seed, ai: ui.sample.STRONG, until: function (v) { return v.phase === 'entry' && v.year === 1 + seed % 3; } });
      var v = ui.view();
      var first = firstOf(v);
      var bases = [first];
      for (var n = 0; n < 6; n++) { // 1回ずつ、ちがう所を替えていく
        var from = (seed + n * 3) % count();
        bases.push(put(bases[n], from, first[(from + 1 + (seed * 5 + n * 7) % (first.length - 1)) % first.length]));
      }
      for (var b = 0; b < bases.length; b++) {
        for (var i = 0; i < count(); i++) {
          ui.show('entry', { slots: bases[b], at: i, base: bases[b] });
          var tips = kit.all(ctx, '.sheet .opt').filter(function (n) { return n.querySelector('.opt-best'); }).map(function (n) { return n.getAttribute('data-person'); });
          var where = 'シード' + seed + 'の' + b + '回替えた並びの、' + (i + 1) + '区の板：';
          if (tips.length !== 1) return where + 'おすすめが ' + tips.length + '人';
          var order = kit.all(ctx, '.sheet .opt').map(function (n) { return n.getAttribute('data-person'); });
          if (order[0] !== bases[b][i] || order.indexOf(tips[0]) > 1) return where + 'いまの人が先頭でないか、おすすめが、すぐ下にない';
          var rest = order.filter(function (id) { return id !== order[0] && id !== tips[0]; }).map(function (id) { return v.entry.fits[id][i].value; });
          if (rest.some(function (x, k) { return k && x > rest[k - 1]; })) return where + '残りが、力の順でない';
          if (b === 1) { // だれを選んでも、板の並びは動かない
            click(ctx, 'runner-' + order[order.length - 1]);
            if (problem(ctx, { slots: put(bases[b], i, order[order.length - 1]), at: i, base: bases[b] })) return where + '選んだあと：' + problem(ctx, { slots: put(bases[b], i, order[order.length - 1]), at: i, base: bases[b] });
          }
          var now = sum(bases[b].slice(0, count()));
          var secs = first.map(function (id) { return sum(put(bases[b], i, id).slice(0, count())); });
          var got = sum(put(bases[b], i, tips[0]).slice(0, count()));
          if (!b) {
            if (tips[0] !== first[i]) return where + 'いちばん速い並びなのに、おすすめが、いまの人でない';
          } else if (got !== Math.min.apply(null, secs)) return where + 'おすすめより速くなる人がいる';
          else if (tips[0] !== bases[b][i] && got >= now) return where + '速くならない人が、おすすめ';
          seen.all++;
          if (tips[0] !== bases[b][i]) seen.moved++; else if (b) seen.stay++;
          if (tips[0] !== v.entry.best[i]) seen.notBest++;
        }
      }
    }
    return { ok: seen.moved > 0 && seen.stay > 0 && seen.notBest > 0, detail: '板' + seen.all + '枚。替えるほうがおすすめ ' + seen.moved + '、いまの人のまま ' + seen.stay + '（はじめの並びをのぞく）、いちばん速い並びの人でない ' + seen.notBest };
  })));

  // sec は整数にした目安なので、まれに、替えたほうの足し算が小さくなる。そのときも「速い」とは言わない
  test('替えたほうの秒の合計が、はじめと同じか小さくても、「いちばんと同じ速さ」', withView(function (v) {
    var e = v.entry;
    e.fits[e.best[0]][1].sec = e.fits[e.best[0]][0].sec - 1;
    e.fits[e.best[1]][0].sec = e.fits[e.best[1]][1].sec;
  }, function (ctx, v) {
    click(ctx, 'slot-0');
    click(ctx, 'runner-' + v.entry.best[1]);
    if (one(ctx, '.sheet .change').indexOf('いちばんと同じ速さ') < 0) return '板で「' + one(ctx, '.sheet .change') + '」';
    click(ctx, 'sheet-close');
    return one(ctx, '.change') === '自分で替えた並びは、全体でいちばんと同じ速さ' || '「' + one(ctx, '.change') + '」';
  }));

  test('板の顔を押すと詳細が開く。閉じても、板と選びかけがそのまま。板の下の画面は、押せないまま', fresh(function (ctx) {
    click(ctx, 'slot-3');
    var plain = ctx.root.cloneNode(true);
    var keys = kit.all(ctx, '.opt-who').map(function (n) { return n.getAttribute('data-key'); });
    if (keys.length !== firstOf(ui.view()).length) return '押せる顔が ' + keys.length;
    click(ctx, keys[1]);
    var name = one(ctx, '.sheet-name');
    click(ctx, 'profile-close');
    if (name !== memberOf(ui.view(), keys[1].slice(5)).name) return '開いたのが「' + name + '」';
    if (!ctx.root.querySelector('.screen.entry').hasAttribute('inert')) return '板の下の画面が、押せるようになった';
    return ctx.root.isEqualNode(plain) || '閉じると、板が変わっている';
  }));

  // 予報の型5つ × 2日。文字は view のまま
  var FORECASTS = Dopa.config.race.forecasts.map(function (f) {
    var names = {};
    Dopa.config.race.weathers.forEach(function (w) { names[w.key] = w.label; });
    return { key: f.key, label: f.label, odds: f.odds.map(function (o) { return { key: o.key, label: names[o.key], percent: Math.round(o.prob * 100) }; }) };
  });
  test('予報の25通り：雪のある日は「雪 25%」、ない日は予報の名前だけ。雪がなければ「転倒」もない', once(kit.restoring(function (ctx) {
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
        var first = firstOf(v);
        var looks = [{}, { at: 3, base: first }, { at: 4, base: first }, { table: true }];
        for (var k = 0; k < looks.length; k++) {
          ui.show('entry', Object.assign({}, looks[k]));
          if (problem(ctx, looks[k]) || firstLook(ctx)) return f.out.label + '・' + f.back.label + '：' + (problem(ctx, looks[k]) || firstLook(ctx));
        }
      }
      return true;
    } finally {
      ui.view = original;
    }
  })));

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
  }, function (ctx, v) {
    var first = firstOf(v);
    var looks = [{}, { table: true }].concat([0, 3, 4, 7].map(function (i) { return { at: i, base: first }; }));
    for (var k = 0; k < looks.length; k++) {
      ui.show('entry', Object.assign({}, looks[k]));
      if (problem(ctx, looks[k]) || firstLook(ctx)) return problem(ctx, looks[k]) || firstLook(ctx);
    }
    ui.show('entry');
    click(ctx, 'slot-0');
    click(ctx, 'runner-' + first[1]);
    var swapped = put(first, 0, first[1]);
    if (one(ctx, '.sheet .change').indexOf(ui.span(2 * 299) + ' おそくなる') < 0) return '「' + one(ctx, '.sheet .change') + '」';
    return problem(ctx, { slots: swapped, at: 0, base: first }) || true;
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
    if (problem(ctx)) return problem(ctx);
    var first = firstOf(v);
    click(ctx, 'slot-0');
    click(ctx, 'runner-' + first[count() - 1]);
    var now = put(first, 0, first[count() - 1]);
    if (problem(ctx, { slots: now, at: 0, base: first })) return '替えたとき：' + problem(ctx, { slots: now, at: 0, base: first });
    click(ctx, 'sheet-close');
    click(ctx, 'table');
    return problem(ctx, { slots: now, table: true }) || true;
  }));
})();
