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
  function cards(ctx) {
    return kit.all(ctx, '.candidate');
  }
  function picked(ctx) {
    return cards(ctx).map(function (b, i) { return b.getAttribute('aria-pressed') === 'true' ? i : -1; }).filter(function (i) { return i >= 0; }).join();
  }
  // まっさらな状態から始める
  function fresh(fn) {
    return kit.restoring(function (ctx) {
      ui.show('recruit');
      return fn(ctx);
    });
  }

  test('上の帯が view のとおり', function (ctx) {
    return kit.hudProblem(ctx) || true;
  });

  test('見本の条件', function (ctx) {
    var v = ui.view();
    var n = picked(ctx).split(',').filter(Boolean).length;
    var opened = kit.all(ctx, '.member .abilities').length;
    if (kit.sampleProblem(ctx)) return kit.sampleProblem(ctx);
    if (ctx.params.preset === 'picked') return n === v.recruit.pick || n + '人しか選んでいない';
    if (n !== 0) return n + '人を選んでいる';
    if (ctx.params.preset === 'warned') {
      return ctx.root.textContent.indexOf('次に予選会で落ちたら解任') >= 0 || '解任の知らせがない';
    }
    if (ctx.params.preset === 'members') {
      if (opened !== 1) return '能力を開いた部員が ' + opened + ' 人';
      var end = globalThis.scrollY + globalThis.innerHeight;
      return end >= document.documentElement.scrollHeight - 1 || '下まで送っていない: ' + end;
    }
    if (ctx.params.preset === 'marks') {
      var top = Math.max(0, ctx.root.querySelector('.hud').getBoundingClientRect().bottom);
      var foot = ctx.root.querySelector('.foot').getBoundingClientRect().top;
      var whole = cards(ctx).filter(function (c) {
        var r = c.getBoundingClientRect();
        return c.querySelector('.plate[data-mark]') && r.top >= top && r.bottom <= foot;
      });
      if (!whole.length) return '印のある札が、見えている範囲に1枚も全部入っていない';
    }
    return opened === 0 || '能力が開いている';
  });

  var UNSAVED = 'この端末では保存できません。遊べますが、閉じると消えます';

  test('保存できなかった知らせは、書けなかったときだけ、候補より上に出る', function (ctx) {
    var got = kit.texts(ctx, '.notice').join('｜');
    if (got !== (ctx.params.preset === 'unsaved' ? UNSAVED : '')) return '知らせが「' + got + '」';
    var notice = ctx.root.querySelector('.notice');
    return !notice || notice.getBoundingClientRect().bottom <= cards(ctx)[0].getBoundingClientRect().top || '候補より上にない';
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
        if (button.getBoundingClientRect().top < ctx.root.querySelector('.members').getBoundingClientRect().bottom) return 'いまの部員より上にある';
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

  test('主ボタンの文言と、押せるかどうか', function (ctx) {
    var v = ui.view();
    var left = v.recruit.pick - picked(ctx).split(',').filter(Boolean).length;
    var problem = kit.primaryProblem(ctx, left ? 'あと' + left + '人選ぶ' : 'この' + v.recruit.pick + '人を迎える');
    return problem || kit.primary(ctx).disabled === left > 0 || '押せるかどうかが違う';
  });

  function ticketText(read) {
    return '賭け' + read.stake.label + read.label + read.odds.map(function (o) { return o.label + o.percent + '%'; }).join('');
  }
  // 札の中の文字がちょうどこれだけ＝候補の5つの能力も、素質も、どれがよいかの判定も出していない
  test('候補の札は、名前・総合・向く区間（補強の印）・見立てだけ。view の順のまま', function (ctx) {
    var list = ui.view().recruit.candidates;
    var want = list.map(function (c) {
      var marks = c.marks.map(function (s) { return s.no; });
      return c.name + '総合 ' + c.rank + ' ' + c.total + '向く区間' +
        c.sections.map(function (s) { return s.name + (marks.indexOf(s.no) >= 0 ? 'の補強' : '') + s.short; }).join('') + ticketText(c.read);
    }).join('／');
    var got = kit.texts(ctx, '.candidate').join('／');
    if (got !== want) return '違う: ' + got;
    var keys = cards(ctx).map(function (b) { return b.getAttribute('data-key'); }).join();
    return keys === list.map(function (c, i) { return 'candidate-' + i; }).join() || '順が違う: ' + keys;
  });

  // 同じ見立ての候補の券は、素質が何でも1文字も違わない（属性も）
  test('見立てが同じなら、券の中身は属性まで同じ', function (ctx) {
    var by = {};
    return ui.view().recruit.candidates.every(function (c, i) {
      var ticket = cards(ctx)[i].querySelector('.ticket');
      if (!by[c.read.key]) by[c.read.key] = ticket;
      return by[c.read.key].isEqualNode(ticket);
    }) || '券が違う';
  });

  function size(node) {
    return parseFloat(getComputedStyle(node).fontSize);
  }
  test('字の大きさは、向く区間がいちばん大きく、賭けが大きいほど券の高さ・輪・字が大きい', kit.restoring(function (ctx) {
    var original = ui.view;
    var v = JSON.parse(JSON.stringify(original()));
    v.recruit.candidates.forEach(function (c, i) { c.read = kit.reads[i % kit.reads.length]; });
    try {
      ui.view = function () { return v; };
      ui.show('recruit');
      var by = {};
      for (var i = 0; i < cards(ctx).length; i++) {
        var card = cards(ctx)[i];
        var section = size(card.querySelector('.plate strong'));
        var others = kit.all(ctx, '.candidate')[i].querySelectorAll('.ticket *, .candidate-top *, .plate-short');
        for (var n = 0; n < others.length; n++) if (size(others[n]) >= section) return '「' + others[n].textContent + '」が向く区間より小さくない';
        by[v.recruit.candidates[i].read.stake.level] = ['.ticket', '.wheel'].map(function (q) { return card.querySelector(q).getBoundingClientRect().height; }).concat(size(card.querySelector('.wheel-hub')));
      }
      var bad = [2, 3].filter(function (level) { return by[level].some(function (x, k) { return x <= by[level - 1][k]; }); });
      return !bad.length || '賭けの大きさ ' + bad[0] + ' が、1つ小さいものより大きくない: ' + JSON.stringify(by);
    } finally {
      ui.view = original;
    }
  }));

  test('輪の塗り分けは、％のまま', function (ctx) {
    var list = ui.view().recruit.candidates;
    var bad = kit.all(ctx, '.wheel').filter(function (w, i) {
      var from = 0;
      return list[i].read.odds.some(function (o) {
        var arc = from + '% ' + (from + o.percent) + '%';
        from += o.percent;
        return w.getAttribute('style').indexOf(arc) < 0;
      }) || from !== 100;
    });
    return !bad.length || '違う: ' + bad[0].getAttribute('style');
  });

  test('素質の説明は、候補にありうる素質を1行ずつ、view の文のまま。候補の札より下に1か所だけ', function (ctx) {
    var want = [];
    ui.view().recruit.candidates.forEach(function (c) {
      c.read.odds.forEach(function (o) { if (want.indexOf(o.label + o.note) < 0) want.push(o.label + o.note); });
    });
    var got = kit.texts(ctx, '.talent-notes li');
    if (got.slice().sort().join('／') !== want.sort().join('／')) return '違う: ' + got.join('／');
    return ctx.root.querySelector('.talent-notes').getBoundingClientRect().top > cards(ctx).pop().getBoundingClientRect().bottom || '候補の札より下にない';
  });

  // 弱点があるのに、印の付いた候補が1人もいない春だけ、そのことを添える
  function weakText(list, candidates) {
    if (!list.length) return '';
    return 'いまの弱点：' + list.map(function (s) { return s.name + '（' + s.short + '）'; }).join('・') +
      (candidates.some(function (c) { return c.marks.length; }) ? '' : '今年は、弱点に合う候補がいない');
  }
  test('いまの弱点は view のとおり、候補より上。1つもなければ、行も空きも出ない。印の板は弱点と同じ色', kit.restoring(function (ctx) {
    var original = ui.view;
    var v = original();
    var got = kit.texts(ctx, '.weak').join('｜');
    if (got !== weakText(v.recruit.weak, v.recruit.candidates)) return '違う: ' + got;
    var copy = JSON.parse(JSON.stringify(v));
    ui.view = function () { return copy; };
    try {
      var refs = Dopa.config.race.sections.map(Dopa.member.viewSection);
      // 弱点なし、1つ、2つ（どちらも、合う候補が1人いる）、2つで合う候補がいない
      var gaps = [[[], 0], [[refs[3]], 1], [[refs[3], refs[6]], 1], [[refs[3], refs[6]], 0]].map(function (x) {
        var list = x[0];
        copy.recruit.weak = list;
        copy.recruit.candidates.forEach(function (c, i) { Object.assign(c, i < x[1] ? { sections: [refs[3]], marks: [refs[3]] } : { sections: [refs[0]], marks: [] }); });
        ui.show('recruit');
        if (kit.texts(ctx, '.weak').join('｜') !== weakText(list, copy.recruit.candidates)) throw new Error('違う: ' + kit.texts(ctx, '.weak').join('｜'));
        var row = ctx.root.querySelector('.weak');
        kit.all(ctx, '.plate[data-mark]').forEach(function (p) {
          if (getComputedStyle(p).backgroundColor !== getComputedStyle(row.querySelector('strong')).color) throw new Error('印の板の色が弱点の行と違う');
        });
        return cards(ctx)[0].getBoundingClientRect().top - ctx.root.querySelector('.lead h2').getBoundingClientRect().bottom;
      });
      var gap = parseFloat(getComputedStyle(ctx.root.querySelector('.body')).rowGap);
      if (Math.abs(gaps[0] - gap) > 0.5) return 'ないのに空きがある: ' + gaps.join();
      return (gaps[1] > gaps[0] && gaps[2] >= gaps[1] && gaps[3] > gaps[2]) || '弱点の行が候補より上にない: ' + gaps.join();
    } finally {
      ui.view = original;
    }
  }));

  test('押すと選び、もう一度で外れ、そろったら4人目は入らない', fresh(function (ctx) {
    var max = ui.view().recruit.pick;
    var seen = [];
    [5, 0, 5, 1, 2, 3].forEach(function (i) { // 5を選んで外し、0・1・2を選び、3は入らない
      cards(ctx)[i].click();
      seen.push(picked(ctx) + ' ' + kit.primary(ctx).textContent);
    });
    var want = ['5 あと2人選ぶ', '0,5 あと1人選ぶ', '0 あと2人選ぶ', '0,1 あと1人選ぶ', '0,1,2 この3人を迎える', '0,1,2 この3人を迎える'];
    return max !== 3 || seen.join('／') === want.join('／') || seen.join('／');
  }));

  test('迎えると、選んだ3人が入部して練習の画面になる', fresh(function (ctx) {
    var names = ui.view().recruit.candidates.map(function (c) { return c.id; });
    [4, 1, 3].forEach(function (i) { cards(ctx)[i].click(); });
    kit.primary(ctx).click();
    var joined = ui.view().members.filter(function (m) { return m.isNew; }).map(function (m) { return m.id; }).sort().join();
    if (joined !== [names[1], names[3], names[4]].sort().join()) return '入部した部員が違う: ' + joined;
    return ui.app.screen === 'train' || '画面が ' + ui.app.screen;
  }));

  test('いまの部員は、学年・名前・向く区間・称号（あれば1つ）・素質・総合だけ。押すと残りの称号と5つの能力が開き、もう一度で閉じる', fresh(function (ctx) {
    var members = ui.view().members;
    var rows = kit.texts(ctx, '.member');
    var want = members.map(function (m) { return m.grade + '年' + m.name + kit.suitsText(m.sections) + kit.titlesText(m.titles.slice(0, 1)) + (m.pace || m.read).label + m.rank + ' ' + m.total; });
    if (rows.join('／') !== want.join('／')) return '一覧が違う: ' + rows.join('／');
    kit.all(ctx, '.member-row')[2].click();
    kit.all(ctx, '.member-row')[0].click();
    var opened = kit.texts(ctx, '.member .abilities').join('／');
    var abilities = [members[0], members[2]].map(function (m) { return m.abilities.map(function (a) { return a.label + a.rank + ' ' + a.value; }).join(''); }).join('／');
    if (opened !== abilities) return '開いた能力が違う: ' + opened;
    var titles = [0, 2].map(function (i) { return kit.all(ctx, '.member')[i].querySelectorAll('.honor'); }).map(function (list) { return Array.prototype.map.call(list, function (n) { return n.textContent; }).join(''); });
    if (titles.join('／') !== [members[0], members[2]].map(function (m) { return kit.titlesText(m.titles); }).join('／')) return '開いた称号が違う: ' + titles.join('／');
    kit.all(ctx, '.member-row')[2].click();
    kit.all(ctx, '.member-row')[0].click();
    return kit.texts(ctx, '.member').join('／') === want.join('／') || '閉じない';
  }));

  // 称号のない部員の行は、称号のある部員がいてもいなくても、同じ高さ
  test('称号のない部員の行に、空きが出ない', kit.restoring(function (ctx) {
    var original = ui.view;
    var v = JSON.parse(JSON.stringify(original()));
    ui.view = function () { return v; };
    try {
      var heights = [[], kit.longTitles].map(function (titles) {
        v.members.forEach(function (m, i) { m.titles = i ? [] : titles; });
        ui.show('recruit');
        return kit.all(ctx, '.member-row').map(function (n) { return n.getBoundingClientRect().height; });
      });
      if (heights[1][0] <= heights[0][0]) return '称号の行が出ていない';
      if (heights[0].some(function (h) { return Math.abs(h - heights[0][0]) > 0.5; })) return '称号がないのに、高さが違う: ' + heights[0].join();
      return heights[0].slice(1).join() === heights[1].slice(1).join() || '高さが変わる: ' + heights[1].join();
    } finally {
      ui.view = original;
    }
  }));

  // まず出ない、いちばん長い文字を、view の写しで描く（state には触らない）
  test('名前・向く区間・見立て・弱点・印がいちばん長くても、候補の札と一覧が崩れない', kit.restoring(function (ctx) {
    var original = ui.view;
    var base = JSON.parse(JSON.stringify(original()));
    if (!ui.longName.on()) base = ui.longName.apply(base);
    var suits = Dopa.config.member.types.map(function (t) { return Dopa.member.viewSuits(t.key); });
    var refs = Dopa.config.race.sections.map(Dopa.member.viewSection);
    var open = {};
    base.members.forEach(function (m, i) {
      Object.assign(m, { total: 100, rank: 'S', sections: suits[i % suits.length] });
      // 一覧の素質の列には、開いた素質も、見立ても入る
      if (i % 2) Object.assign(m, { pace: null, read: kit.reads[i % kit.reads.length] });
      else Object.assign(m, { pace: Dopa.member.viewPace(Dopa.config.member.paces[i % Dopa.config.member.paces.length].key), read: null });
      m.titles = i % 3 === 2 ? [] : kit.longTitles.slice(i % 3 ? 5 + i % 3 : 0); // なし、全部、6文字のもの
      open[m.id] = i < 2;
    });
    // どの2つの区間が弱点でも、どの型と見立ての組み合わせでも（回ごとにずらして、全部の組を通す）
    var weaks = [];
    refs.forEach(function (a, i) { refs.slice(i + 1).forEach(function (b) { weaks.push([a, b]); }); });
    try {
      for (var n = 0; n < weaks.length; n++) {
        var v = JSON.parse(JSON.stringify(base));
        v.recruit.weak = weaks[n];
        v.recruit.candidates.forEach(function (c, i) {
          var list = i ? suits[(i + n) % suits.length] : kit.longSuits;
          Object.assign(c, {
            total: 100, rank: 'S', sections: list, read: i ? kit.reads[(i + Math.floor(n / suits.length)) % kit.reads.length] : kit.longRead,
            marks: weaks[n].filter(function (w) { return list.some(function (s) { return s.no === w.no; }); }),
          });
        });
        ui.view = function () { return v; };
        ui.show('recruit', { open: open });
        if (kit.layoutProblem(ctx)) return weakText(weaks[n], v.recruit.candidates) + '：' + kit.layoutProblem(ctx);
        v.recruit.candidates.forEach(function (c) { c.marks = []; }); // 弱点に合う候補がいない春の1文が付いたとき
        ui.redraw();
        if (kit.layoutProblem(ctx)) return weakText(weaks[n], v.recruit.candidates) + '：' + kit.layoutProblem(ctx);
      }
      var lefts = kit.all(ctx, '.member-cols, .member-row').map(function (r) { return Math.round(r.children[2].getBoundingClientRect().left); });
      return lefts.every(function (x) { return x === lefts[0]; }) || '素質の列がそろわない: ' + lefts.join();
    } finally {
      ui.view = original;
    }
  }));

  test('いちばん下まで送ると、部員の一覧と「タイトルへ」が主ボタンに隠れない', kit.restoring(function (ctx) {
    globalThis.scrollTo(0, document.documentElement.scrollHeight);
    var end = ctx.root.querySelector('.body').lastChild.getBoundingClientRect().bottom;
    var foot = ctx.root.querySelector('.foot').getBoundingClientRect();
    if (end > foot.top + 1) return '一覧の下端 ' + end + ' がボタンの帯 ' + foot.top + ' に隠れる';
    return Math.abs(foot.bottom - globalThis.innerHeight) <= 1 || 'ボタンの帯が下に付いていない';
  }));
})();
