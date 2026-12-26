// 練習の画面の自己テスト。検査用の1枚 dist/index.test.html にだけ入る。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var kit = ui.selfTestKit;

  function test(name, fn) {
    ui.registerSelfTest('練習：' + name, fn, { screen: 'train' });
  }
  function policy(ctx) {
    var on = kit.all(ctx, 'input[type="radio"]:checked');
    return on.length === 1 ? on[0].value : on.length + '個';
  }
  function press(ctx, key) {
    ctx.root.querySelector('input[value="' + key + '"]').click();
  }
  function click(ctx, key) {
    var node = ctx.root.querySelector('[data-key="' + key + '"]');
    if (!node) throw new Error(key + ' が画面にない');
    node.click();
  }
  function figure(x) {
    return x.rank + ' ' + x.value;
  }
  function short(x) {
    return x.rank + x.value;
  }
  function family(name) {
    return name.split(' ')[0];
  }
  function by(list, key, value) {
    return list.filter(function (x) { return x[key] === value; })[0];
  }
  // どの見本から始めても、まったく同じことをする項目：見本なしの画面でだけ走らせる（画面の大きさごとには、いつも走る）。同じことを見本の数だけくり返さないため
  function once(fn) {
    return function (ctx) {
      return ctx.params.preset ? { ok: true, detail: '見本なしの画面で見る' } : fn(ctx);
    };
  }
  // 契約の最初の練習から始める
  function first(fn) {
    return once(kit.restoring(function (ctx) {
      ui.sample.phase('train', ui.previewSeed());
      ui.show('train');
      return fn(ctx);
    }));
  }
  // 主ボタンと、リールの窓の、上端と下端（春・夏・秋・結果・演出のどこでも同じ）
  function places(ctx) {
    return [kit.primary(ctx)].concat(kit.all(ctx, '.window, .train-outcome')).map(function (n) {
      var r = n.getBoundingClientRect();
      return Math.round(r.top) + '-' + Math.round(r.bottom);
    }).join();
  }

  // ---- view と、エンジンの問い合わせのとおりなら、画面に出るはずの文字 ----

  // いまの選び。o：{ tab, own: { id: 区間 }, place }（省いたら、何も触っていないとき）。エンジンに、じかに聞く
  function planOf(v, o) {
    if (v.train.done) return null;
    var own = o.own || v.train.menus.reduce(function (all, m) { if (m.own) all[m.memberId] = m.own; return all; }, {});
    function board(mine, place) {
      var menus = {};
      v.train.menus.forEach(function (m) { menus[m.memberId] = mine[m.memberId] || m.suggested.no; });
      return Dopa.engine.trainBoard(ui.app.state, { menus: menus, place: place });
    }
    var now = o.board || board(own, o.place);
    return { own: own, board: now, base: o.board ? now : board({}, now.place) };
  }
  function cardsOf(board) {
    return board ? board.places.filter(function (p) { return p.order !== null; }).sort(function (a, b) { return a.order - b.order; }) : [];
  }
  function placeOf(board) { return by(board.places, 'key', board.place); }

  // 札の場所（夏だけ）
  function cardsProblem(ctx, v, plan) {
    var list = cardsOf(plan && plan.board);
    var got = kit.texts(ctx, '.pick').join('／');
    if (!list.length) return got || kit.all(ctx, '.pick-reason, .fund').length ? '夏でないのに、予算の札がある: ' + got : '';
    if (list.length > 3 || list[0].key !== by(plan.board.places, 'best', true).key) return '札が ' + list.length + '枚で、先頭が ' + list[0].key;
    var home = plan.board.places[0];
    var want = list.map(function (p) {
      var place = by(v.train.places, 'key', p.key);
      var more = p.sections.map(function (x, i) { return x - home.sections[i]; });
      var most = Math.max.apply(null, more);
      var line = place.sponsors ? 'スポンサー＋' + place.sponsors + '社' : place.income ? 'スポンサー上限' : p.key === 'home' ? ''
        : place.jackpot > v.train.places[0].jackpot ? '大当たり ' + place.jackpot + '%'
          : null;
      var head = (p.order === 1 ? 'おすすめ' : '') + place.label + (place.income ? '＋' + place.income + '万円' : place.cost ? place.cost + '万円' : '0円') + '約' + p.sec + '秒速い';
      if (line !== null) return head + line;
      // 合宿：自校より速くなる秒の、大きい順に3つまで（いちばん大きい所の半分から）
      var nos = more.map(function (x, i) { return [x, i + 1]; }).filter(function (x) { return x[0] > 0 && x[0] >= most / 2; }).sort(function (a, b) { return b[0] - a[0]; }).slice(0, 3).map(function (x) { return x[1]; }).sort();
      return head + nos.join('・') + '区に効く';
    }).join('／');
    if (got !== want) return '札が「' + got + '」（「' + want + '」のはず）';
    var r = list[0].reason;
    var why = 'おすすめ' + { weak: '補強したい' + (r.section && r.section.name) + 'が速くなる', fast: 'いちばん速くなる', home: '部費が足りない。今年は自校で', save: '来年の夏、' + (r.place ? by(Dopa.config.train.places, 'key', r.place).label : '') + 'に行ける' }[r.key];
    if (kit.texts(ctx, '.pick-reason').join() !== why) return '理由が「' + kit.texts(ctx, '.pick-reason').join() + '」（「' + why + '」のはず）';
    if (policy(ctx) !== plan.board.place) return '選んでいる札が ' + policy(ctx) + '（' + plan.board.place + ' のはず）';
    return kit.texts(ctx, '.fund').join() === '部費 ' + v.money.amount + '万円' ? '' : '部費が「' + kit.texts(ctx, '.fund').join() + '」';
  }

  // 問いの行と切り替えの行。state：'menu' か 'result'（出ている表）、running：演出のあいだ
  function barProblem(ctx, v, plan, state, running) {
    var t = v.train;
    var chance = plan ? placeOf(plan.board).chance : v.qualifyChance;
    var odds = chance === null ? '' : '突破 ' + chance + '%';
    var budget = cardsOf(plan && plan.board).length > 0;
    if (kit.texts(ctx, '.chance').join() !== odds) return '突破が「' + kit.texts(ctx, '.chance').join() + '」（「' + odds + '」のはず）';
    var head = t.done ? '今年の練習は終わり' : running || t.last ? '結果個人メニュー' : '個人メニュー';
    var count = plan ? Object.keys(plan.own).length : 0;
    var diff = plan ? plan.board.diffSec : 0;
    var note = state === 'menu'
      ? (!count ? 'おすすめのままでOK' : !diff ? '自分で替えた ' + count + '人' : diff > 0 ? 'この正月だけなら ' + diff + '秒速い' : 'おすすめより正月 ' + -diff + '秒おそい')
      : !running && !t.done && t.last.extraSec > 0 ? 'うち個人メニュー ' + t.last.extraSec + '秒' : '';
    var got = kit.texts(ctx, '.train-bar').join();
    if (got !== head + note + (budget ? '' : odds)) return '切り替えの行が「' + got + '」（「' + head + note + (budget ? '' : odds) + '」のはず）';
    var on = kit.all(ctx, '.tab[aria-pressed="true"]').map(function (n) { return n.getAttribute('data-key'); }).join();
    if (on !== (t.done || !(running || t.last) ? '' : 'tab-' + state)) return '出ている表の印が ' + on;
    var s = running ? null : t.last && t.last.sponsor;
    var income = s && by(Dopa.config.train.places, 'key', t.last.place).income;
    var deal = s ? '営業部費 ＋' + income + '万円スポンサー ' + (s.after > s.before ? s.before + ' → ' + s.after + '社' : s.after + '社（上限）') : '';
    if (kit.texts(ctx, '.deal-note').join() !== deal) return '営業の知らせが「' + kit.texts(ctx, '.deal-note').join() + '」（「' + deal + '」のはず）';
    if (!t.done || running) return kit.all(ctx, '.finished').length ? '終わったあとの枠がある' : '';
    var out = v.members.filter(function (m) { return !m.canRun; });
    var want = '走れる部員は' + (v.members.length - out.length) + '人' + (out.length ? '今年は走れない ' + out.map(function (m) { return family(m.name); }).join('・') : '') + (v.exempt ? 'シード権があるので、予選会はない' : '');
    return kit.texts(ctx, '.finished').join() === want ? '' : '終わったあとの枠が「' + kit.texts(ctx, '.finished').join() + '」（「' + want + '」のはず）';
  }

  function band(ctx, key) {
    return kit.all(ctx, '[data-band="' + key + '"] .matrix-cell').map(function (n) { return n.textContent + (n.getAttribute('data-look') === 'up' ? '+' : n.getAttribute('data-look') === 'down' ? '-' : ''); }).join();
  }
  // 個人メニューの表。2つの段と、12人の行（数・育てる区間・走る区間・自分で替えた印）
  function menuProblem(ctx, v, plan) {
    if (kit.all(ctx, '.growth').length) return '結果の表が出ている';
    var t = v.train;
    var now = t.sections.map(function (s) { return figure(s.runner); }).join();
    if (band(ctx, 'now') !== now) return '「いま」の段が ' + band(ctx, 'now') + '（' + now + ' のはず）';
    var then = plan.board.team.map(function (x, i) {
      var from = plan.base.team[i].then.value;
      return figure(x.then) + (x.then.value > from ? '+' : x.then.value < from ? '-' : '');
    }).join();
    if (band(ctx, 'then') !== then) return '「正月」の段が ' + band(ctx, 'then') + '（' + then + ' のはず）';
    var rows = kit.all(ctx, '[data-roster="menus"] > [data-person]');
    if (rows.length !== t.grid.length) return '表の人数が ' + rows.length;
    var lastYear = v.year === v.years;
    for (var i = 0; i < rows.length; i++) {
      var g = t.grid[i];
      var m = by(v.members, 'id', g.memberId);
      var mine = by(plan.board.members, 'memberId', g.memberId);
      var own = !!plan.own[g.memberId];
      var want = family(m.name) + m.grade + '年' + (m.like ? m.like.mark : '') + mine.section + '区' + (m.injured ? '故障' : mine.runs ? '' : '控え');
      var head = rows[i].querySelector('.matrix-head').textContent;
      if (rows[i].getAttribute('data-person') !== g.memberId || head !== want) return (i + 1) + '人目の行が「' + head + '」（「' + want + '」のはず）';
      if ((rows[i].getAttribute('data-tone') === 'leave') !== (g.leaves && !lastYear)) return want + '：今年までの色が違う';
      var cells = Array.prototype.map.call(rows[i].querySelectorAll('.matrix-cell'), function (n) {
        return n.textContent + '|' + (n.getAttribute('data-look') || '') + '|' + (n.hasAttribute('data-frame') ? '枠' : '');
      });
      var right = g.now.map(function (x, k) {
        var no = t.sections[k].no;
        var aim = no === mine.section;
        return figure(x) + (aim ? figure(mine.then) : '') + '|' + (aim ? (own ? 'own' : 'aim') : '') + '|' + (no === mine.runs ? '枠' : '');
      });
      if (cells.join() !== right.join()) return want + ' の行が ' + cells.join() + '（' + right.join() + ' のはず）';
    }
    return ui.rosterProblems(ctx.root)[0] || '';
  }

  // 板。open：開いているはずの部員の id（なければ、板がない）
  function sheetProblem(ctx, v, plan, open) {
    var box = ctx.root.querySelector('.menu-sheet');
    var pressed = kit.all(ctx, '.matrix-row[aria-pressed="true"]').map(function (n) { return n.getAttribute('data-person'); }).join();
    if (pressed !== (open || '')) return '選んでいる行が ' + pressed;
    if (!open) return box ? '板が開いている' : '';
    if (!box) return '板が開いていない';
    var m = by(v.members, 'id', open);
    var tip = by(v.train.menus, 'memberId', open).suggested;
    var now = by(v.train.grid, 'memberId', open).now;
    var mine = by(plan.board.members, 'memberId', open);
    var own = !!plan.own[open];
    if (box.querySelector('.menu-name').textContent !== m.name + m.grade + '年' + (m.pace || m.read).label) return '板の名前が「' + box.querySelector('.menu-name').textContent + '」';
    var aims = kit.all(ctx, '.aim').map(function (n) { return n.textContent + (n.getAttribute('aria-pressed') === 'true' ? '*' : '') + (n.hasAttribute('data-own') ? '自' : ''); }).join('／');
    var want = mine.options.map(function (x, i) {
      return x.no + '区' + short(now[i]) + '→' + short(x.then) + (x.no === tip.no ? 'おすすめ' : '') + (x.no === mine.section ? '*' + (own ? '自' : '') : '');
    }).join('／');
    if (aims !== want) return '8つの札が ' + aims + '（' + want + ' のはず）';
    var ahead = by(v.members, 'id', v.train.sections[tip.no - 1].runner.memberId); // その区間を、いま走る人
    var why = own ? 'おすすめは' + tip.no + '区' : 'おすすめ' + {
      run: '今年走る' + tip.no + '区を伸ばす', near: 'いちばん出番に近い' + tip.no + '区へ',
      next: ahead.grade === Dopa.config.member.grades ? '来年、' + family(ahead.name) + 'が抜ける' + tip.no + '区へ' : '来年の正月に走る' + tip.no + '区へ',
    }[tip.reason.key];
    if (box.querySelector('.menu-why').textContent !== why) return '理由が「' + box.querySelector('.menu-why').textContent + '」（「' + why + '」のはず）';
    var then = (mine.runs ? '正月は' + mine.runs + '区を走る見込み' : '正月は控え') + (mine.next ? '来年の正月 ' + figure(mine.next) : '');
    if (box.querySelector('.menu-then').textContent !== then) return '見込みが「' + box.querySelector('.menu-then').textContent + '」（「' + then + '」のはず）';
    return !!box.querySelector('.menu-back') === own ? '' : '「おすすめに戻す」の出方が違う';
  }

  var EVENTS = [['injured', '故障'], ['reformed', '改心'], ['awakened', '覚醒'], ['recovered', '回復']];
  function eventOf(last, id) {
    return EVENTS.filter(function (e) { return last[e[0]].some(function (x) { return x.memberId === id; }); }).map(function (e) { return e[1]; })[0];
  }
  // 結果の表。v：能力の側（演出のあいだは、押す前）。last：この回の結果。running：まだ伸びを出さない
  function growthProblem(ctx, v, last, running) {
    if (kit.all(ctx, '.matrix').length) return '個人メニューの表が出ている';
    var most = Math.max.apply(null, last.members.map(function (m) { return Math.max.apply(null, m.abilities.map(function (a) { return a.gain; })); }));
    var got = kit.all(ctx, '[data-roster="growth"] > [data-person]').map(function (n) {
      return Array.prototype.map.call(n.querySelectorAll('[data-field]'), function (f) { return f.textContent + (f.hasAttribute('data-top') ? '!' : ''); }).join();
    });
    for (var i = 0; i < v.members.length; i++) {
      var m = v.members[i];
      var grew = by(last.members, 'memberId', m.id);
      var aim = running ? grew.menu.before : grew.menu;
      var want = [family(m.name), (!running && eventOf(last, m.id)) || m.grade + '年'].concat(m.abilities.map(function (a) {
        var gain = running ? 0 : by(grew.abilities, 'key', a.key).gain;
        return short(a) + (gain ? '+' + gain : '') + (gain && gain >= most / 2 ? '!' : '');
      }), grew.menu.section.no + '区' + short(aim) + (!running && aim.value > grew.menu.before.value ? '+' + (aim.value - grew.menu.before.value) : '')).join();
      if (got[i] !== want) return '結果の表の ' + (i + 1) + '人目が ' + got[i] + '（' + want + ' のはず）';
    }
    return got.length === v.members.length ? ui.rosterProblems(ctx.root)[0] || '' : '結果の表が ' + got.length + '人';
  }
  // 一覧。last：伸びと出来事を出す回（なければ、いまの適性だけ。前の回の伸びも、出来事の札も残さない）
  function listProblem(ctx, v, last) {
    var at = last ? last.sections : v.train.sections.map(function (s) { return Object.assign({ no: s.no }, s.runner); });
    var want = v.members.map(function (m) {
      var r = by(at, 'memberId', m.id);
      var event = last ? eventOf(last, m.id) : m.injured ? '故障' : null;
      var gains = last ? by(last.members, 'memberId', m.id).abilities : [];
      var side = last && !m.canRun ? '今年は走れない' : !r ? '—' : r.before ? figure(r.before) + ' → ' + figure(r) + r.sec + (r.sec ? '秒速い' : '秒') : '適性' + figure(r);
      var plus = {};
      gains.forEach(function (g) { plus[g.key] = g.gain; });
      return kit.personText(m, { tag: event || (r ? r.no + '区' : '控え'), side: side, gains: plus });
    });
    var got = kit.texts(ctx, '[data-roster="train"] > [data-person]');
    var bad = want.filter(function (t, i) { return got[i] !== t; });
    return got.length === want.length && !bad.length ? '' : '一覧の行が「' + got.filter(function (t) { return want.indexOf(t) < 0; })[0] + '」（「' + bad[0] + '」のはず）';
  }

  // 使える高さが 510 以上なら（約束は 560。H-023 の 517 でも）、いちばん上から見たとき、台・問い・札・切り替え・表の見出しと2つの段が、帯と主ボタンのあいだにあるか。
  // 春と秋の個人メニューは、4人以上も。上下が使えない 402×874（使える 724）の夏の結果は、12人の全部も
  function firstLook(ctx) {
    if (kit.room() < 510 || ctx.root.querySelector('.menu-sheet')) return '';
    globalThis.scrollTo(0, 0);
    var top = ctx.root.querySelector('.hud').getBoundingClientRect().bottom;
    var foot = ctx.root.querySelector('.foot').getBoundingClientRect().top;
    function hidden(n) {
      var r = n.getBoundingClientRect();
      return r.top < top || r.bottom > foot;
    }
    var bad = kit.all(ctx, '.machine, .train-ask, .pick, .pick-reason, .deal-note, .finished, .matrix-top, .growth-top, .show').filter(hidden)[0];
    if (bad) return bad.className + ' が ' + Math.round(bad.getBoundingClientRect().bottom) + 'px まであり、送らないと見えない（見えるのは ' + Math.round(foot) + 'px まで）';
    var seen = kit.all(ctx, '[data-roster="menus"] > *').filter(function (n) { return !hidden(n); }).length;
    if (ctx.root.querySelector('.matrix') && !ctx.root.querySelector('.pick') && kit.room() >= 560 && seen < 4) return '個人メニューの行が ' + seen + '人しか見えない';
    var grown = kit.all(ctx, '[data-roster="growth"] > *');
    return kit.room() < 700 || !grown.some(hidden) ? '' : '結果の表の全員が、送らないと見えない';
  }

  // 役と数の字が窓に入り、どの役も数も、左右に4px 以上の余りを持つか。違えば理由、合っていれば ''
  function windowProblem(ctx) {
    var bad = kit.all(ctx, '.window').filter(function (w) {
      var box = w.getBoundingClientRect();
      return kit.all(ctx, '.window span').some(function (n) {
        if (!w.contains(n) || !n.textContent || n.children.length) return false;
        var ink = kit.inkRect(n);
        return ink.left - box.left < 4 || box.right - ink.right < 4 || ink.top < box.top || ink.bottom > box.bottom;
      });
    });
    return bad.length ? '窓の字に余りがない: ' + bad[0].textContent : '';
  }

  // どの役の窓でも：いま出ている窓を1つずつ、6つの役と、いちばん長い数に替えて測る
  test('どの役も、窓の左右に4px以上の余りを持つ', kit.restoring(function (ctx) {
    ui.app.cue = null;
    ui.redraw();
    var bad = Dopa.config.reel.tiers.map(function (t) {
      kit.all(ctx, '.window').forEach(function (w) {
        w.replaceWith(ui.parts.reelWindow({ tier: t.key, label: t.label, gain: '+44.8', split: true }));
      });
      return windowProblem(ctx) || ui.nowrapProblems(ctx.root)[0];
    }).filter(Boolean);
    return bad[0] || true;
  }));

  // 開いたときの掛け声。当たり外れ（mood）だけで決まる
  var SHOUTS = { hit: '大当たり！', even: 'まずまず', miss: 'がっくり…' };
  // 素質の3枚の札が、step 番目の人まで開いているか。まだの札には、「？」と見立てのほか、何も（属性も）ない
  function openingProblem(ctx, opened, step) {
    var bad = opened.filter(function (m, i) {
      var card = kit.all(ctx, '.stage-list li')[i];
      var attrs = Array.prototype.map.call(card.attributes, function (a) { return a.name + (a.value ? '=' + a.value : ''); }).sort().join();
      var want = i > step ? (i === step + 1 ? 'data-next,' : '') : 'data-mood=' + m.mood + (i === step ? ',data-new' : '') + ',';
      return attrs !== want + 'data-stake=' + m.stake.key || card.querySelector('.stage-read').textContent !== m.read.label;
    });
    if (bad.length) return bad[0].name + ' の札の印が違う';
    var lucky = ctx.root.querySelector('.stage').getAttribute('data-lucky');
    var first = opened.slice(0, step + 1).map(function (m) { return m.mood; }).indexOf('hit');
    return lucky === (first < 0 ? null : first === step ? 'new' : 'on') ? '' : '大当たりの光が ' + lucky;
  }

  // 演出の途中では、帯・問い・札・表・一覧が、押す前のまま。リールの下の1行に、秒を出さない。plan：押す前の選び（省いたら、おすすめのまま）
  function beatProblem(ctx, cue) {
    var v = ui.view();
    var old = cue.before;
    var last = v.train.last;
    var beat = cue.name;
    var stopped = beat === 'reel' ? Math.max(0, cue.step - 1) : 5;
    function label(key) { return by(v.train.reels, 'key', key).label; }
    var hits = last.reels.filter(function (r) { return r.tier === beat; });
    var people = last.awakened.length > 4 ? last.awakened.slice(0, 3) : last.awakened;
    var want = {
      '.reel': v.train.reels.map(function (r, i) { return r.label + (i < stopped ? last.reels[i].tierLabel + '+' + last.reels[i].gain.toFixed(1) : ''); }).join('｜'),
      '.train-outcome': last.index + '回目の練習中',
      '.stage-title': beat === 'reel' ? '' : beat === 'open' ? SHOUTS[last.opened[cue.step].mood] : beat === 'awake' ? (last.awakened.length > 1 ? last.awakened.length + '人が' : '') + '覚醒！' : { huge: '特大！', dopa: 'ドパ級！' }[beat],
      '.stage-list li': beat === 'reel' ? '' : beat === 'open'
        ? last.opened.map(function (m, i) { return m.name + (i <= cue.step ? m.pace.label : '？') + m.read.label; }).join('｜') : beat === 'awake'
        ? people.map(function (m) { return m.name + m.abilities.map(label).join('・') + '+' + m.gain; }).concat(people.length < last.awakened.length ? 'ほか' + (last.awakened.length - people.length) + '人' : []).join('｜')
        : hits.map(function (r) { return label(r.ability) + ' +' + r.gain.toFixed(1); }).join('｜'),
    };
    for (var selector in want) {
      var got = kit.texts(ctx, selector).join('｜');
      if (got !== want[selector]) return beat + '：' + selector + ' が「' + got + '」（「' + want[selector] + '」のはず）';
    }
    var plan = planOf(old, { board: Object.assign({}, old.train.board, { place: last.place }) });
    var still = barProblem(ctx, old, plan, 'result', true) || cardsProblem(ctx, old, plan) || growthProblem(ctx, old, last, true) || listProblem(ctx, old, null);
    if (still) return beat + '：' + still;
    if (kit.all(ctx, '.person-gain, [data-up], .side-from, .growth b, .growth [data-top], .growth-tag[data-tone]').length) return beat + '：伸びの印が残っている';
    // 見せ場は、リールの下に。下のものは、見えない
    var under = kit.all(ctx, '.lower > :not(.show)').map(function (n) { return getComputedStyle(n).visibility; });
    if (under.some(function (x) { return x !== (beat === 'reel' ? 'visible' : 'hidden'); })) return beat + '：リールの下が ' + under.join();
    if (kit.all(ctx, '.spin').length !== 5 - stopped) return beat + '：回っている窓が ' + kit.all(ctx, '.spin').length + ' 本';
    // 光るのは、止まったばかりの1本か、当たった窓だけ。はずれの回には、何も付かない
    var lit = kit.all(ctx, '.reel').map(function (n) { return n.getAttribute('data-hit') || '-'; }).join();
    var wantLit = last.reels.map(function (r, i) {
      if (beat === 'reel') return i === stopped - 1 ? r.tier : '-';
      return (beat === 'huge' || beat === 'dopa') && (r.tier === 'huge' || r.tier === 'dopa') ? r.tier : '-';
    }).join();
    if (lit !== wantLit) return beat + '：当たりの印が ' + lit;
    if (ctx.root.getAttribute('data-beat') !== beat) return 'data-beat が ' + ctx.root.getAttribute('data-beat');
    if (beat === 'open' && openingProblem(ctx, last.opened, cue.step)) return openingProblem(ctx, last.opened, cue.step);
    // disabled だと、押しても演出を飛ばせない
    if (kit.all(ctx, 'input, .tab').some(function (n) { return n.disabled || n.getAttribute('aria-disabled') !== 'true'; })) return '選べるように見える';
    return kit.hudProblem(ctx, old) || kit.primaryProblem(ctx, ui.motion.skipLabel) || layoutProblem(ctx);
  }

  function layoutProblem(ctx) {
    var bad = [];
    kit.all(ctx, '.machine, .window, .train-ask, .pick-face, .finished, .matrix-row, .aim, .menu-who, .menu-say, .growth-line, .stage, .stage li').forEach(function (n) {
      if (n.scrollHeight > n.clientHeight + 1 && !n.matches('.train-bar, .aim')) bad.push(n.className + ' の中身が縦にはみ出す');
    });
    // 切り替えの行は、押す所（44px）だけが、上下にはみ出す。見えている形は、行の中
    kit.all(ctx, '.tab-face').forEach(function (n) {
      var r = n.getBoundingClientRect();
      var box = n.closest('.train-bar').getBoundingClientRect();
      if (r.top < box.top - 1 || r.bottom > box.bottom + 1) bad.push('切り替えが行からはみ出す');
    });
    // 1行に並ぶものが、重ならない
    kit.all(ctx, '.train-ask, .menu-name, .growth-line, .matrix-head, .menu-say').forEach(function (row) {
      var kids = Array.prototype.filter.call(row.children, function (n) { return n.getClientRects().length && n.textContent; });
      kids.forEach(function (n, i) {
        var next = kids[i + 1];
        if (!next) return;
        var a = kit.inkRect(n);
        var b = kit.inkRect(next);
        if (Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 4 && a.right > b.left + 1.5) bad.push(row.className + ' の「' + n.textContent + '」と「' + next.textContent + '」が重なる');
      });
    });
    // 見せ場の中身は、枠の内側に入っている（中央にそろえると、上へのはみ出しは scrollHeight に出ない）
    kit.all(ctx, '.stage').forEach(function (s) {
      var box = s.getBoundingClientRect();
      kit.all(ctx, '.stage *').forEach(function (n) {
        var r = n.getBoundingClientRect();
        if (r.top < box.top || r.bottom > box.bottom || r.left < box.left + 4 || r.right > box.right - 4) bad.push('見せ場の「' + n.textContent + '」が枠に入らない');
      });
    });
    return windowProblem(ctx) || bad[0] || firstLook(ctx) || kit.layoutProblem(ctx);
  }

  test('上の帯が view のとおり', function (ctx) {
    return kit.hudProblem(ctx, ui.app.cue && ui.app.cue.before) || true;
  });

  // 帯と同じ青なので、明るさの比（WCAG の計算）が 3:1 以上あるかで見る。ほかの5色は色みが違う。
  // いまある襷の色を替えて測ると、WebKit は替わる前の色を返す（動きを減らす設定の transition のため）。新しく作って入れて測る
  test('藍の襷が、上の帯の中で見分けられる', function (ctx) {
    function light(css) {
      var c = css.match(/[\d.]+/g).slice(0, 3).map(function (x) {
        var v = x / 255;
        return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] + 0.05;
    }
    var hud = ctx.root.querySelector('.hud');
    var sash = ui.parts.sash('indigo');
    hud.querySelector('.hud-row').appendChild(sash);
    try {
      var ratio = light(getComputedStyle(sash).backgroundColor) / light(getComputedStyle(hud).backgroundColor);
      return { ok: ratio >= 3, detail: ratio.toFixed(2) + ':1' };
    } finally {
      sash.remove();
    }
  });

  // 見本の、いまの選び（画面の local のまま）
  function shownNow() {
    var l = ui.app.local;
    return { tab: l.tab, own: l.own, place: l.place, open: l.open };
  }

  test('見本の条件', function (ctx) {
    var t = ui.view().train;
    var cue = ui.app.cue;
    if (kit.sampleProblem(ctx)) return kit.sampleProblem(ctx);
    switch (ctx.params.preset) {
      case 'reel':
        return (cue.name === 'reel' && kit.all(ctx, '.tier').length === 2 && kit.all(ctx, '.spin').length === 3) || '2本が止まり、3本が回っている所でない';
      case 'huge':
      case 'dopa':
        return (cue.name === ctx.params.preset && kit.all(ctx, '.stage-list li').length > 0) || '大当たりを見せている所でない';
      case 'awake':
        return (cue.name === 'awake' && kit.all(ctx, '.stage-list li').length === 2) || '2人の覚醒を見せている所でない';
      case 'talent':
        return (cue.name === 'open' && cue.step === 2 && kit.all(ctx, '.stage-list [data-mood]').length === 3) || '3人目まで開いた所でない';
      case 'list':
      case 'reform':
        // 見せたい人が、使える場所の、主ボタンより上に見えている
        var foot = ctx.root.querySelector('.foot').getBoundingClientRect().top;
        var seen = kit.all(ctx, '.person').filter(function (n) { var r = n.getBoundingClientRect(); return r.top >= ui.usable().top - 1 && r.bottom <= foot; });
        var tags = seen.map(function (n) { return n.querySelector('.person-tag').textContent; }).join();
        if (!globalThis.scrollY) return '送っていない';
        if (ctx.params.preset === 'reform') return tags.indexOf('改心') >= 0 || '改心した人が見えていない: ' + tags;
        return kit.room() < 700 || (tags.indexOf('覚醒') >= 0 && tags.indexOf('故障') >= 0 && seen.some(function (n) { return n.querySelector('.person-honor small'); })) || '覚醒・故障・称号の多い人が見えていない: ' + tags;
      case 'result':
        return kit.all(ctx, '.growth').length === 1 && kit.all(ctx, '.pick').length === 3 || '春の結果と、夏の3枚が並んでいない';
      case 'summer':
        return policy(ctx) === 'abroad' && kit.all(ctx, '.pick').length === 3 && kit.all(ctx, '.matrix').length === 1 || '夏の3枚と、個人メニューの表が並んでいない';
      case 'sales':
        return kit.all(ctx, '.deal-note').length === 1 || '営業の知らせがない';
      case 'done':
        return kit.primaryProblem(ctx, '予選会へ') || true;
      case 'menu':
        return /^おすすめ来年、.+が抜ける\d区へ$/.test(kit.texts(ctx, '.menu-why').join()) && /正月は控え/.test(kit.texts(ctx, '.menu-then').join()) || '控えの2年の板でない: ' + kit.texts(ctx, '.menu-say').join();
      case 'own':
        return kit.all(ctx, '[data-look="own"]').length === 2 && kit.all(ctx, '.menu-note[data-diff="slow"]').length === 1 || '2人を替えて、おそくなった所でない: ' + kit.texts(ctx, '.menu-note').join();
    }
    if (t.last || t.index !== 1) return '1回目を回す前でない';
    return kit.texts(ctx, '.train-bar').join().indexOf('個人メニューおすすめのままでOK') === 0 && kit.primaryProblem(ctx, '練習する') === '' || '何も触っていない春でない';
  });

  test('台・問い・札・表・板・一覧が、view と trainBoard のとおり（演出の途中は、その段までの値だけ）', function (ctx) {
    if (ui.app.cue) return beatProblem(ctx, ui.app.cue) || true;
    return restProblem(ctx, shownNow()) || true;
  });

  // 「弱い」は、どこにも出さない（D-053 の4）。前の、全体の方針（D-058 で消した）の言葉も
  test('「弱い」の字も、前の全体の方針の言葉も、画面にも読み上げの文にもない', function (ctx) {
    var hit = kit.spoken(ctx.root).match(/.{0,12}(?:弱[い点]|どこを伸ばす|方針|を伸ばす練習|ふつうの1\.\d倍).{0,12}/);
    return !hit || '残っている: ' + hit[0];
  });

  // 演出していない画面が、view とエンジンのとおりか。違えば理由、合っていれば ''。o：いまの選び { tab, own, place, open }。省いたら、何も触っていないとき
  function restProblem(ctx, o) {
    o = o || {};
    if (ctx.root.hasAttribute('data-beat') || ctx.root.hasAttribute('data-live') || ctx.root.hasAttribute('aria-busy')) return '演出の印が残っている';
    if (kit.all(ctx, '.show, .stage, .spin, [data-covered], [data-resting], [data-hit], [aria-disabled]').length) return '演出の要素が残っている';
    var v = ui.view();
    var t = v.train;
    var last = t.last;
    var state = t.done ? 'result' : o.tab || (last ? 'result' : 'menu');
    var plan = planOf(v, o);
    var reels = t.reels.map(function (r, i) {
      return r.label + (last ? last.reels[i].tierLabel + '+' + last.reels[i].gain.toFixed(1) : '？');
    }).join('／');
    if (kit.texts(ctx, '.reel').join('／') !== reels) return 'リールが違う: ' + kit.texts(ctx, '.reel').join('／');
    var line = state === 'menu' ? t.index + '回目の練習（全' + t.count + '回）約' + placeOf(plan.board).sec + '秒速くなる' : '見込み ' + last.expected + '秒→実際 ' + last.sec + '秒速くなった';
    if (kit.texts(ctx, '.train-outcome').join() !== line) return 'リールの下が「' + kit.texts(ctx, '.train-outcome').join() + '」（「' + line + '」のはず）';
    return barProblem(ctx, v, plan, state) || cardsProblem(ctx, v, plan) || kit.primaryProblem(ctx, goText(v, plan)) ||
      (state === 'menu' ? menuProblem(ctx, v, plan) || sheetProblem(ctx, v, plan, o.open) : growthProblem(ctx, v, last)) || listProblem(ctx, v, state === 'menu' ? null : last) || windowProblem(ctx);
  }
  function goText(v, plan) {
    if (v.train.done) return v.exempt ? '区間エントリーへ' : '予選会へ';
    if (!cardsOf(plan.board).length) return '練習する';
    return { home: '自校で練習する', sales: '営業に行く', cross: 'クロカンへ行く', altitude: '高所へ行く', abroad: '海外へ行く' }[plan.board.place];
  }

  test('台・問い・札・表の見出しが、送らずに見える。はみ出しも、重なりもない', kit.restoring(function (ctx) {
    var y = globalThis.scrollY;
    var bad = layoutProblem(ctx);
    globalThis.scrollTo(0, y);
    return bad || true;
  }));

  test('何も触らずに、3タップで1年が回る。いつも12人ぶんのおすすめのメニューと、おすすめの行き先で回る。リールも主ボタンも動かない', first(function (ctx) {
    var at = places(ctx);
    var used = [];
    for (var n = 1; n <= 3; n++) {
      var v = ui.view();
      if (restProblem(ctx)) return n + '回目の前：' + restProblem(ctx);
      if (cardsOf(v.train.board).length !== (n === 2 ? 3 : 0)) return n + '回目の札が ' + kit.all(ctx, '.pick').length + '枚';
      globalThis.scrollTo(0, 300);
      if (!globalThis.scrollY) return '送れない';
      kit.primary(ctx).click();
      if (globalThis.scrollY) return '回しても、上に戻らない';
      var t = ui.view().train;
      if (!t.last || t.last.index !== n || t.last.place !== v.train.board.place) return n + '回目の行き先が ' + (t.last && t.last.place);
      var wrong = v.train.menus.filter(function (m) { var menu = by(t.last.members, 'memberId', m.memberId).menu; return !menu || menu.section.no !== m.suggested.no; });
      if (wrong.length) return n + '回目に、おすすめのメニューで回らなかった人が ' + wrong.length + '人';
      if (places(ctx) !== at) return n + '回目で動いた: ' + at + ' → ' + places(ctx);
      used.push(t.last.place);
    }
    if (kit.all(ctx, 'input, .matrix, .tab').length) return '3回終わっても、選ぶものが出ている';
    kit.primary(ctx).click();
    return { ok: ui.view().phase === 'qualifier', detail: used.join() };
  }));

  test('結果と個人メニューの切り替え：表・リールの下の秒・一覧が、いっしょに替わる', first(function (ctx) {
    for (var n = 1; n <= 2; n++) {
      kit.primary(ctx).click();
      var keys = ['menu', 'result', 'menu'];
      for (var i = 0; i < keys.length; i++) {
        click(ctx, 'tab-' + keys[i]);
        var bad = restProblem(ctx, { tab: keys[i] }) || layoutProblem(ctx);
        if (bad) return n + '回のあと、' + keys[i] + '：' + bad;
      }
      // 個人メニューを見たまま回しても、また結果から
    }
    return true;
  }));

  // 数が替わる所が、押す前に見えること。どの人のどの区間でも、エンジンの答えのとおり
  test('人を押して区間を選ぶと、すぐ入って、正月の段・秒・札・板が替わる。おすすめと同じ区間なら、おすすめに戻る', first(function (ctx) {
    var v = ui.view();
    var own = {};
    var changed = 0;
    // 走る4年の先頭と、いちばん下の1年
    var ids = [v.train.grid[0].memberId, v.train.grid[v.train.grid.length - 1].memberId];
    for (var k = 0; k < ids.length; k++) {
      var id = ids[k];
      var tip = by(v.train.menus, 'memberId', id).suggested.no;
      click(ctx, 'member-' + id);
      if (restProblem(ctx, { own: own, open: id })) return '開いたとき：' + restProblem(ctx, { own: own, open: id });
      for (var no = 1; no <= 9; no++) {
        var aim = no > 8 ? tip : no;
        var then = band(ctx, 'then');
        click(ctx, 'aim-' + aim);
        if (aim === tip) delete own[id]; else own[id] = aim;
        var bad = restProblem(ctx, { own: own, open: id }) || kit.layoutProblem(ctx);
        if (bad) return (k + 1) + '人目を ' + aim + '区で：' + bad;
        // いま替わった数だけが光る
        var flash = kit.all(ctx, '[data-band="then"] [data-fresh]').length;
        var moved = band(ctx, 'then').replace(/[+-]/g, '').split(',').filter(function (x, i) { return x !== then.replace(/[+-]/g, '').split(',')[i]; }).length;
        if (flash !== moved) return aim + '区で、替わったのは ' + moved + '区間なのに、光ったのは ' + flash;
        changed += moved;
      }
      if (k) continue;
      own[id] = tip === 8 ? 7 : 8;
      click(ctx, 'aim-' + own[id]); // 1人目は替えたまま、2人目へ（ほかの行を押すと、板が替わる）
    }
    if (!changed) return 'どこを押しても、正月の数が替わらない';
    click(ctx, 'member-' + ids[1]); // 同じ行で、とじる
    if (restProblem(ctx, { own: own })) return 'もう一度押したあと：' + restProblem(ctx, { own: own });
    click(ctx, 'member-' + ids[0]);
    click(ctx, 'menu-back');
    delete own[ids[0]];
    if (restProblem(ctx, { own: own, open: ids[0] })) return 'おすすめに戻したあと：' + restProblem(ctx, { own: own, open: ids[0] });
    click(ctx, 'menu-close');
    return restProblem(ctx, { own: own }) || kit.all(ctx, '[data-key="reset"]').length === 0 || '替えた人がいないのに、「全員をおすすめに戻す」がある';
  }));

  test('板を開くと、「いま」「正月」の段が、板に隠れずに見えている（夏も、送ったあとも）', first(function (ctx) {
    function look(where) {
      var ids = ui.view().train.grid.map(function (g) { return g.memberId; });
      for (var i = 0; i < 2; i++) {
        globalThis.scrollTo(0, i ? 9999 : 0);
        click(ctx, 'member-' + ids[i ? ids.length - 1 : 0]);
        var box = ctx.root.querySelector('.matrix-top').getBoundingClientRect();
        var limit = ctx.root.querySelector('.foot').getBoundingClientRect().top;
        // いちばん下（一覧）まで送った所からは、押せない。表が見えている所で確かめる
        if (!i && (box.top < ui.usable().top - 1 || box.bottom > limit)) return where + '：段が ' + Math.round(box.top) + '〜' + Math.round(box.bottom) + '（見えるのは ' + ui.usable().top + '〜' + Math.round(limit) + '）';
        if (kit.primaryProblem(ctx, kit.primary(ctx).textContent)) return where + '：' + kit.primaryProblem(ctx, kit.primary(ctx).textContent);
        click(ctx, 'menu-close');
      }
      return '';
    }
    var bad = look('春');
    if (bad) return bad;
    kit.primary(ctx).click();
    click(ctx, 'tab-menu');
    return look('夏') || true;
  }));

  test('自分で替えた人は、次の回も、次の年の春も、保存して開き直しても、そのまま。「全員をおすすめに戻す」で全部消える', first(function (ctx) {
    var v = ui.view();
    var id = v.train.grid.filter(function (g) { return !g.leaves; })[0].memberId;
    function aimOf() { var m = by(ui.view().train.menus, 'memberId', id); return m.suggested.no; }
    var no = aimOf() === 4 ? 5 : 4;
    click(ctx, 'member-' + id);
    click(ctx, 'aim-' + no);
    kit.primary(ctx).click();
    if (by(ui.view().train.last.members, 'memberId', id).menu.section.no !== no) return '替えたメニューで回っていない';
    click(ctx, 'tab-menu');
    var kept = by(ui.view().train.menus, 'memberId', id);
    var row = ctx.root.querySelector('[data-roster="menus"] [data-person="' + id + '"] .mate-aim');
    if (kept.own !== no || row.textContent !== no + '区' || !row.hasAttribute('data-own')) return '次の回に、残っていない: ' + kept.own;
    if (restProblem(ctx, { tab: 'menu' })) return '次の回：' + restProblem(ctx, { tab: 'menu' });
    var state = ui.app.state;
    // 次の年の春まで進める（ほかはおすすめのまま、替えた人は残す）
    for (var i = 0; i < 40 && !(ui.view().phase === 'train' && ui.view().year === 2); i++) {
      var action = Dopa.sim.choose(ui.app.state, AI);
      if (action.type === 'train') action = Object.assign({}, action, { keep: [id], menus: Object.assign({}, action.menus, one(id, no)) });
      ui.step(action);
      if (ui.view().phase === 'recruit') ui.app.state = Dopa.save.unpack(Dopa.save.pack({ profile: ui.app.profile, run: Dopa.save.checkpoint(ui.app.state) })).run;
      if (!ui.app.state) return '保存の往復で、契約が消えた';
    }
    ui.show('train');
    if (ui.view().year !== 2 || by(ui.view().train.menus, 'memberId', id).own !== no) return '次の年の春に、残っていない';
    if (restProblem(ctx)) return '次の年：' + restProblem(ctx);
    ui.app.state = state;
    ui.show('train');
    click(ctx, 'tab-menu');
    click(ctx, 'reset');
    if (restProblem(ctx, { tab: 'menu', own: {} })) return '全員を戻したあと：' + restProblem(ctx, { tab: 'menu', own: {} });
    kit.primary(ctx).click();
    return by(ui.view().train.menus, 'memberId', id).own === null || '全員を戻しても、残っている';
  }));
  function one(key, value) { var o = {}; o[key] = value; return o; }

  test('夏の札を押すと、表と秒と主ボタンが、その行き先のものに。触るまでは、メニューを替えるとおすすめに付いて替わる', once(kit.restoring(function (ctx) {
    ui.sample.find(kit.sampleOf('train', 'summer'));
    ui.show('train');
    var keys = cardsOf(ui.view().train.board).map(function (p) { return p.key; });
    var id = ui.view().train.grid[0].memberId;
    var tip = by(ui.view().train.menus, 'memberId', id).suggested.no;
    var own = one(id, tip === 4 ? 1 : 4);
    click(ctx, 'tab-menu');
    click(ctx, 'member-' + id);
    click(ctx, 'aim-' + own[id]);
    if (restProblem(ctx, { tab: 'menu', own: own, open: id })) return 'メニューを替えたあと：' + restProblem(ctx, { tab: 'menu', own: own, open: id });
    click(ctx, 'menu-close');
    for (var i = keys.length - 1; i >= 0; i--) {
      press(ctx, keys[i]);
      var o = { tab: 'menu', own: own, place: keys[i] };
      if (restProblem(ctx, o) || layoutProblem(ctx)) return keys[i] + '：' + (restProblem(ctx, o) || layoutProblem(ctx));
    }
    press(ctx, keys[1]);
    kit.primary(ctx).click();
    return ui.view().train.last.place === keys[1] || '回した行き先が ' + ui.view().train.last.place;
  })));

  // 理由の種は、エンジンのもの。ぜんぶに言葉があり、知らない種が来ても落ちない（view の写しで見る）
  test('夏の札の理由と、個人メニューの理由は、どの種にも言葉がある。替えたほうがこの正月だけ速いときも、言葉が合う', once(kit.restoring(function (ctx) {
    var original = ui.view;
    ui.sample.find(kit.sampleOf('train', 'summer'));
    var v = JSON.parse(JSON.stringify(original()));
    var section = v.train.sections[3];
    var four = { no: 4, name: section.name, short: '' };
    try {
      ui.view = function () { return v; };
      var bad = [
        ['fast', null, 'いちばん速くなる'], ['weak', four, '補強したい4区が速くなる'], ['home', null, '部費が足りない。今年は自校で'], ['save', null, '来年の夏、海外に行ける'], ['知らない種', null, 'いまは、これがいちばん'],
      ].filter(function (x) {
        cardsOf(v.train.board)[0].reason = { key: x[0], section: x[1], place: x[0] === 'save' ? 'abroad' : null };
        ui.show('train');
        return kit.texts(ctx, '.pick-reason').join() !== 'おすすめ' + x[2] || layoutProblem(ctx);
      });
      if (bad.length) return '札の理由 ' + bad[0][0] + ' が違う';
      // だれが4区を、いま走っているか：4年なら名前で、ほかの学年なら「来年の正月に走る」
      var tip = v.train.menus[v.train.menus.length - 1];
      var runner = by(v.members, 'id', section.runner.memberId);
      var row = by(v.train.grid, 'memberId', runner.id);
      bad = [['run', 4, '今年走る4区を伸ばす'], ['near', 4, 'いちばん出番に近い4区へ'], ['next', 4, '来年、' + family(runner.name) + 'が抜ける4区へ'], ['next', 3, '来年の正月に走る4区へ'], ['知らない種', 4, '4区へ']].filter(function (x) {
        Object.assign(tip, { own: null, suggested: { no: 4, reason: { key: x[0], section: four } } });
        runner.grade = row.grade = x[1];
        row.leaves = x[1] === 4;
        ui.show('train', { tab: 'menu', open: tip.memberId });
        return kit.texts(ctx, '.menu-why').join() !== 'おすすめ' + x[2] || kit.layoutProblem(ctx);
      });
      if (bad.length) return 'メニューの理由 ' + bad[0][0] + ' が「' + kit.texts(ctx, '.menu-why').join() + '」';
      // この正月だけ速い
      tip.own = 1;
      v.train.board.diffSec = 128;
      ui.show('train', { tab: 'menu' });
      if (kit.texts(ctx, '.menu-note').join() !== 'この正月だけなら 128秒速い' || layoutProblem(ctx)) return '差の言葉が「' + kit.texts(ctx, '.menu-note').join() + '」' + layoutProblem(ctx);
      // 秋は、切り替えと突破の％とも並ぶ
      ui.view = original;
      ui.sample.find(kit.sampleOf('train', 'sales'));
      v = JSON.parse(JSON.stringify(original()));
      v.train.menus[0].own = v.train.menus[0].suggested.no === 1 ? 2 : 1;
      ui.view = function () { return v; };
      for (var i = 0; i < 2; i++) {
        v.train.board.diffSec = [128, -128][i];
        ui.show('train', { tab: 'menu' });
        if (layoutProblem(ctx)) return '秋の、差の言葉：' + layoutProblem(ctx);
      }
      return true;
    } finally {
      ui.view = original;
    }
  })));

  test('営業のあとは、部費とスポンサーが増えた分が出る', once(kit.restoring(function (ctx) {
    ui.sample.find(kit.sampleOf('train', 'sales'));
    ui.show('train');
    var v = ui.view();
    if (restProblem(ctx)) return restProblem(ctx);
    if (v.money.sponsors !== v.train.last.sponsor.after) return 'スポンサーの数が ' + v.money.sponsors;
    // 上限に着いていたとき（文字がいちばん多い）
    var original = ui.view;
    try {
      ui.view = function () { return Object.assign({}, v, { train: Object.assign({}, v.train, { last: Object.assign({}, v.train.last, { sponsor: { before: 5, after: 5 } }) }) }); };
      ui.show('train');
      return restProblem(ctx) || layoutProblem(ctx) || true;
    } finally {
      ui.view = original;
    }
  })));

  // 伸びた数は、その回の能力の前と後の差（覚醒の +8 も入る）
  test('結果の「+」が、覚醒も入れて、その回に伸びた数と同じ。伸びなかった所は、値だけ（結果の表も、一覧も）', once(kit.restoring(function (ctx) {
    ui.sample.find(AWAKE);
    var before = ui.view().members;
    ui.step(Dopa.sim.choose(ui.app.state, AI));
    ui.show('train');
    var last = ui.view().train.last;
    if (!last.awakened.length) return '覚醒した人がいない';
    var bad = before.filter(function (m) {
      var now = by(ui.view().members, 'id', m.id);
      return m.abilities.some(function (a, i) {
        var gain = now.abilities[i].value - a.value;
        return kit.all(ctx, '[data-person="' + m.id + '"] [data-field="' + a.key + '"]').map(function (n) { return n.textContent.replace(' ', ''); }).join() !==
          [0, 0].map(function () { return short(now.abilities[i]) + (gain ? '+' + gain : ''); }).join();
      });
    });
    if (bad.length) return bad[0].name + ' の伸びが違う';
    var hero = last.awakened[0];
    var gains = by(last.members, 'memberId', hero.memberId).abilities.filter(function (a) { return hero.abilities.indexOf(a.key) >= 0 && a.value < 100; });
    if (gains.some(function (a) { return a.gain < hero.gain; })) return '覚醒の +' + hero.gain + ' が入っていない';
    return restProblem(ctx) || true;
  })));

  // m の素質が開いた結果：i と n をずらすと、見立てと、素質と、当たり外れの組が変わる（ありえない組も。mood だけで見え方が決まるのを見る）
  function openedAs(m, i, n) {
    var read = i ? kit.reads[(i + n) % kit.reads.length] : kit.longRead;
    var paces = Dopa.config.member.paces;
    return {
      memberId: m.id, name: m.name, pace: Dopa.member.viewPace(paces[(paces.length - 1 + i + n) % paces.length].key), mood: ['miss', 'even', 'hit'][(i + Math.floor(n / 2)) % 3],
      read: { key: read.key, label: read.label }, stake: read.stake,
    };
  }

  // ふつうのシードではまず出ない、文字と数のいちばん多い状態を、view の写しで作って描く（state には触らない）
  test('名前・数・称号・出来事がいちばん多くても、崩れず、問いと札と表の見出しが送らずに見える', once(kit.restoring(function (ctx) {
    var original = ui.view;
    ui.sample.find(kit.sampleOf('train', 'summer'));
    ui.show('train');
    var base = original();
    if (!ui.longName.on()) base = ui.longName.apply(base);
    var full = { rank: 'S', value: 100 };
    var paces = Dopa.config.member.paces;
    function some(list, more) {
      return list.map(function (m) { return Object.assign({ memberId: m.id, name: m.name }, more); });
    }
    try {
      for (var n = 0; n < 8; n++) {
        var v = JSON.parse(JSON.stringify(base));
        var t = v.train;
        var people = v.members;
        var done = n % 4 === 3;
        Object.assign(v, { exempt: n % 2 === 1, qualifyChance: n % 2 ? null : 99, failStreak: 1, year: 2, money: { amount: 1240, sponsors: 5, sponsorsMax: 5 } });
        people.forEach(function (m, i) {
          Object.assign(m, { total: 100, rank: 'S', sections: kit.longSuits, canRun: !(done && i < 4), injured: i % 5 === 1, isNew: false, grade: 4, like: kit.likes[i % kit.likes.length], last: kit.longLast() });
          if (n === 1 && i % 2) Object.assign(m, { pace: null, read: kit.longRead });
          else Object.assign(m, { pace: Dopa.member.viewPace(paces[(i + n) % paces.length].key), read: null });
          m.titles = i % 3 === 2 ? [] : kit.longTitles.slice(i % 3 ? -1 : 0);
          m.abilities.forEach(function (a) { Object.assign(a, full); });
        });
        t.sections.forEach(function (s, i) { s.runner = Object.assign({ memberId: people[i].id }, full); });
        t.grid.forEach(function (g) { g.now.forEach(function (x) { Object.assign(x, full); }); g.leaves = true; });
        if (done) {
          Object.assign(t, { done: true, index: 3, places: [], board: null });
        } else {
          t.board.members.forEach(function (m) { m.options.forEach(function (o) { o.then = full; o.next = full; }); m.then = full; m.next = full; });
          t.board.team.forEach(function (x) { x.then = full; });
          t.board.places.forEach(function (p, i) { Object.assign(p, { sec: 288, sections: [100, 100, 100, 100, 100, 100, 100, 100].map(function (x, k) { return i ? x + k : x; }), chance: n % 2 ? null : 99 }); });
          cardsOf(t.board)[0].reason = n % 3 === 2 ? { key: 'home', section: null } : { key: 'weak', section: { no: 4, name: '4区', short: '' } };
          t.menus.forEach(function (m) { m.suggested.reason.key = 'next'; });
        }
        t.last = {
          index: 1, place: 'sales', expected: 288, sec: n % 2 ? 388 : 0, extraSec: 188, sponsor: null, // 営業は夏だけなので、予算の札とも、終わったあとの枠とも並ばない
          reels: t.reels.map(function (r, k) { return Object.assign({ ability: r.key }, k % 2 ? { tier: 'dopa', tierLabel: 'ドパ級', base: 16, gain: 38.4 } : { tier: 'none', tierLabel: '伸びなし', base: 0, gain: 0 }); }),
          sections: t.sections.map(function (s, i) { return Object.assign({ no: s.no, memberId: people[i].id, before: i % 2 ? { rank: 'A', value: 79 } : full, sec: i % 2 ? 188 : 0 }, full); }),
          members: people.map(function (m) {
            return { memberId: m.id, menu: Object.assign({ section: { no: 8, name: '8区', short: '' }, before: { value: 66, rank: 'B' }, extraSec: 88 }, full), abilities: m.abilities.map(function (a) { return Object.assign({ key: a.key, before: 66, gain: 34 }, full); }) };
          }),
          injured: some(people.slice(0, 4), { outForRace: done }), reformed: some(people.slice(2, 6), { pace: Dopa.member.viewPace('normal') }),
          awakened: some(people.slice(3, 9), { abilities: ['speed', 'stamina'], gain: 8 }), recovered: some(people.slice(8, 11), {}),
          opened: people.slice(9).map(function (m, i) { return openedAs(m, i, n); }),
        };
        ui.view = function () { return v; };
        ui.show('train');
        var problem = kit.hudProblem(ctx) || growthProblem(ctx, v, t.last) || listProblem(ctx, v, t.last) || layoutProblem(ctx);
        // 重なったら、故障 → 改心 → 覚醒 → 回復の順で1つ
        var tags = kit.texts(ctx, '.person-tag').join();
        if (!problem && tags !== '故障,故障,故障,故障,改心,改心,覚醒,覚醒,覚醒,回復,回復,控え') problem = '左の札が ' + tags;
        if (problem) return (n + 1) + '：' + problem;
        if (done) continue;
        ui.show('train', { tab: 'menu', open: people[n % 12].id });
        if (layoutProblem(ctx) || ui.rosterProblems(ctx.root)[0]) return (n + 1) + 'の、個人メニュー：' + (layoutProblem(ctx) || ui.rosterProblems(ctx.root)[0]);
        ui.show('train', { tab: 'menu', own: one(people[0].id, 7), open: people[0].id });
        if (layoutProblem(ctx)) return (n + 1) + 'の、替えたあと：' + layoutProblem(ctx);
      }
      return true;
    } finally {
      ui.view = original;
    }
  })));

  // ---- 演出（motion.js）。人の押しは作れないので、始める所からあとを確かめる。押したときの効き方は e2e が見る ----

  var AI = { recruit: 'total', place: 'advised', menu: 'advised', lineup: 'fit', call: 'none' };
  var STEPS = { reel: 7, open: 3 };
  function ready(v) {
    return v.phase === 'train' && !v.train.done;
  }
  function camping(v) {
    return ready(v) && v.train.index === 2;
  }
  function count(last, tier) {
    return last.reels.filter(function (r) { return r.tier === tier; }).length;
  }
  // 出た役と覚醒から、通るはずの段
  function beatsOf(last) {
    return ['reel'].concat(count(last, 'dopa') ? 'dopa' : count(last, 'huge') ? 'huge' : [], last.opened.length ? 'open' : [], last.awakened.length ? 'awake' : []).join();
  }
  // ふつうに遊んで出る回：通るはずの段と、控えのシード（書き方は samples.js）
  function real(what, beats, seed, want) {
    return { what: what, beats: beats, seed: seed, press: true, ai: { place: 'advised', menu: 'advised' }, until: ready, want: function (v) { return beatsOf(v.train.last) === beats && (!want || want(v.train)); } };
  }
  // めったに出ない回（1000契約に1回ほど）：どのシードにもある回の、結果の view の写しだけを書き換える（state には触らない）
  function rare(what, beats, until, tiers, awakened) {
    return {
      what: what, beats: beats, seed: 1, ai: { place: 'advised', menu: 'advised' }, until: until,
      rewrite: function (v) {
        var last = v.train.last;
        last.reels.forEach(function (r, i) {
          var tier = Dopa.config.reel.tiers.filter(function (t) { return t.key === tiers[i]; })[0];
          Object.assign(r, { tier: tier.key, tierLabel: tier.label, base: tier.growth[1], gain: tier.growth[1] });
        });
        last.awakened = v.members.slice(0, awakened).map(function (m) { return { memberId: m.id, name: m.name, abilities: ['speed', 'nerve'], gain: 8 }; });
        return v;
      },
    };
  }
  var MISS = real('はずれ。まだ次の回がある', 'reel', 1, function (t) { return !t.done; });
  var LAST_DOPA = real('3回目にドパ級と覚醒', 'reel,dopa,awake', 27, function (t) { return t.done; });
  var HUGE = real('特大', 'reel,huge', 2);
  var DOPA = real('ドパ級', 'reel,dopa', 3);
  var BOTH = real('ドパ級と特大と覚醒', 'reel,dopa,awake', 125, function (t) { return count(t.last, 'huge') > 0; });
  var AWAKE = real('覚醒だけ', 'reel,awake', 28);
  var OPEN = real('素質が開くだけ', 'reel,open', 1);
  var OPEN_ALL = real('1回目に、ドパ級と素質と覚醒', 'reel,dopa,open,awake', 18);
  var SPINS = [
    MISS, HUGE, DOPA, BOTH, LAST_DOPA, OPEN, OPEN_ALL,
    real('1回目に特大', 'reel,huge,open', 2),
    // 見立てが違う3人（賭けの大きい順に選んだ春）
    Object.assign(real('1回目に、大当たりとはずれ', 'reel,open', 1, function (t) { return t.last.opened.some(function (m) { return m.mood === 'hit'; }) && t.last.opened.some(function (m) { return m.mood === 'miss'; }); }), { ai: { recruit: 'gamble', place: 'advised', menu: 'advised' } }),
    AWAKE,
    rare('特大3本と覚醒', 'reel,huge,open,awake', ready, ['huge', 'none', 'huge', 'small', 'huge'], 1),
    rare('ドパ級2本と覚醒', 'reel,dopa,open,awake', ready, ['none', 'dopa', 'mid', 'dopa', 'none'], 1),
    rare('夏合宿でドパ級と、3人の覚醒', 'reel,dopa,awake', camping, ['small', 'mid', 'none', 'big', 'dopa'], 3),
    rare('5人の覚醒', 'reel,open,awake', ready, ['none', 'small', 'mid', 'big', 'none'], 5),
  ];
  // s の回を回す前まで進めて fn を呼ぶ。rare の回は、回したあとの view（state が替わったあと）を書き換えて見せる
  function trying(s, fn) {
    var original = ui.view;
    ui.sample.find(s);
    var start = ui.app.state;
    if (s.rewrite) {
      ui.view = function () { return ui.app.state === start ? original() : s.rewrite(JSON.parse(JSON.stringify(original()))); };
    }
    try {
      return fn();
    } finally {
      ui.view = original;
    }
  }

  test('演出：段の順と長さの上限。どの結果でも、リールの段は同じ長さ', function () {
    var ms = ui.motion.ms.train;
    if (Object.keys(ms).join() !== 'reel,huge,dopa,open,awake') return '段の順が ' + Object.keys(ms).join();
    // 素質が開くのは、その年の1回目だけ（+1.2秒まで）
    return (ms.reel <= 1000 && ms.reel + ms.huge <= 1500 && ms.open <= 1200 && ms.reel + Math.max(ms.huge, ms.dopa) + ms.awake <= 2400) || '長すぎる: ' + JSON.stringify(ms);
  });

  test('演出：どの段も、その段までの値だけで描かれ、主ボタン・リールが動かない', once(kit.restoring(function (ctx) {
    function look(s) {
      ui.show('train');
      var at = places(ctx);
      var beats = '';
      var bad = kit.eachBeat('train', AI, STEPS, function (cue) {
        beats = cue.beats.join();
        return beatProblem(ctx, cue) || (places(ctx) === at ? '' : cue.name + 'で動いた: ' + at + ' → ' + places(ctx));
      });
      if (bad) return bad;
      if (beats !== s.beats) return '段が ' + beats + '（' + s.beats + ' のはず）';
      ui.show('train');
      return restProblem(ctx) || places(ctx) !== at ? '最後の見た目：' + (restProblem(ctx) || '動いた: ' + at + ' → ' + places(ctx)) : '';
    }
    for (var i = 0; i < SPINS.length; i++) {
      var why = trying(SPINS[i], look.bind(null, SPINS[i]));
      if (why) return SPINS[i].what + '：' + why;
    }
    return true;
  })));

  // あとの段の値を別のものにしても、いまの段の画面は、文字も属性も1つも変わらない
  test('演出：あとの段の結果が、画面のどこにも（属性にも）出ていない', once(kit.restoring(function (ctx) {
    function fake(v, cue) {
      var last = v.train.last;
      if (cue.name === 'reel') {
        last.reels.forEach(function (r, i) { if (i >= cue.step - 1) Object.assign(r, { tier: 'x', tierLabel: '別の役', base: 1, gain: 77.7 }); });
      }
      // まだ開いていない人の素質（見立てと賭けの大きさは、前から見えている）
      if (cue.name !== 'awake') {
        last.opened.forEach(function (m, i) { if (cue.name !== 'open' || i > cue.step) Object.assign(m, { pace: { key: 'x', label: '別の素質', note: '別の説明' }, mood: m.mood === 'hit' ? 'miss' : 'hit' }); });
      }
      last.reformed = [{ memberId: v.members[3].id, name: v.members[3].name, pace: { key: 'x', label: '別の素質', note: '別の説明' } }];
      if (cue.name !== 'awake') last.awakened = last.awakened.length ? [] : [{ memberId: v.members[0].id, name: v.members[0].name, abilities: ['speed', 'nerve'], gain: 9 }];
      // 速くなった秒と、伸びた能力
      Object.assign(last, { sec: 77, expected: 66, extraSec: 55, sponsor: { before: 3, after: 4 } });
      last.sections.forEach(function (r) { Object.assign(r, { value: 1, rank: 'X', sec: 55 }); });
      last.members.forEach(function (m) {
        m.abilities.forEach(function (a) { Object.assign(a, { value: 1, rank: 'X', gain: 44 }); });
        Object.assign(m.menu, { value: 1, rank: 'X', extraSec: 44 });
      });
      v.train.sections.forEach(function (s) { Object.assign(s, { weak: !s.weak, gain: 1 }); s.runner = { memberId: v.members[0].id, value: 1, rank: 'X' }; });
      Object.assign(v.train, { board: null, places: [], menus: [], grid: [] });
      last.injured = [{ memberId: v.members[1].id, name: v.members[1].name, outForRace: true }];
      last.recovered = [{ memberId: v.members[2].id, name: v.members[2].name }];
      v.members.forEach(function (m) { Object.assign(m, { total: 1, rank: 'X', canRun: false, isNew: !m.isNew, read: null, pace: { key: 'x', label: '別の素質', note: '別の説明' } }); });
      Object.assign(v.team, { total: 1, rank: 'X' });
      v.team.abilities.forEach(function (a) { Object.assign(a, { value: 1, rank: 'X', delta: 55 }); });
      Object.assign(v, { qualifyChance: 1, season: 'newyear', money: { amount: 7, sponsors: 4, sponsorsMax: 5 } });
      v.train.done = !v.train.done;
      return v;
    }
    function look() {
      var view = ui.view;
      return kit.eachBeat('train', AI, STEPS, function (cue) {
        var shown = ctx.root.cloneNode(true);
        var other = fake(JSON.parse(JSON.stringify(view())), cue);
        cue.events.length = 0; // イベントの側にも頼っていない
        ui.view = function () { return other; };
        ui.redraw();
        var same = ctx.root.isEqualNode(shown);
        ui.view = view;
        return same ? '' : cue.name + ' の ' + cue.step + ' で、あとの段の値が見えている';
      });
    }
    for (var i = 0; i < SPINS.length; i++) {
      var bad = trying(SPINS[i], look);
      if (bad) return SPINS[i].what + '：' + bad;
    }
    return true;
  })));

  test('演出：最後まで待っても、途中で止めても、最後の見た目は演出がないときと同じ', once(kit.withMs('train', 20, function (ctx) {
    return [[MISS, true], [HUGE, true], [BOTH, true], [LAST_DOPA, true], [OPEN_ALL, true], [DOPA, false], [LAST_DOPA, false], [OPEN, false]].reduce(function (chain, x) {
      return chain.then(function (bad) {
        if (bad !== true) return bad;
        ui.sample.find(x[0]);
        return kit.playThrough(ctx, 'train', AI, x[0].beats, x[1]).then(function (why) { return why ? x[0].what + '：' + why : true; });
      });
    }, Promise.resolve(true));
  })));

  test('演出：替えたメニューと行き先で回しているあいだも、札の秒は、押したときのまま', once(kit.withMs('train', 60, function (ctx) {
    ui.sample.find(kit.sampleOf('train', 'summer'));
    ui.show('train');
    var id = ui.view().train.grid[0].memberId;
    var tip = by(ui.view().train.menus, 'memberId', id).suggested.no;
    click(ctx, 'tab-menu');
    click(ctx, 'member-' + id);
    click(ctx, 'aim-' + (tip === 4 ? 1 : 4));
    press(ctx, cardsOf(ui.view().train.board)[1].key);
    var cards = kit.texts(ctx, '.pick').join('／');
    var chance = kit.texts(ctx, '.chance').join();
    var act = ui.act;
    try {
      // 人が押したときと同じに、演出を通す（click() は isTrusted にならない）
      ui.act = function (action) { var before = ui.view(); ui.motion.start(before, ui.step(action)); };
      kit.primary(ctx).click();
    } finally {
      ui.act = act;
    }
    return Promise.resolve(!ui.app.cue ? '演出が始まらない' : kit.texts(ctx, '.pick').join('／') !== cards || kit.texts(ctx, '.chance').join() !== chance ? '札が「' + kit.texts(ctx, '.pick').join('／') + '」に替わった（「' + cards + '」のはず）' : true);
  })));

  test('演出：途中の click() は、終わらせてからボタンに効く', once(kit.withMs('train', 60, function (ctx) {
    function start(s) {
      ui.sample.find(s);
      var before = ui.view();
      ui.motion.start(before, ui.step(Dopa.sim.choose(ui.app.state, AI)));
    }
    start(MISS);
    var index = ui.view().train.last.index;
    kit.primary(ctx).click();
    if (ui.app.cue || ui.view().train.last.index !== index + 1 || restProblem(ctx)) return Promise.resolve('主ボタンの click() が次の回に効かない ' + restProblem(ctx));
    start(LAST_DOPA);
    kit.all(ctx, '.tab')[1].click();
    if (ui.app.cue || !ui.view().train.done || restProblem(ctx)) return Promise.resolve('3回目の途中の click() で崩れる ' + restProblem(ctx));
    return Promise.resolve(true);
  })));

  // 1年の1回目だけ、素質が開く段がある。タップの数は増えない
  test('演出：素質は、その年の1回目にだけ、新入生3人ぶん開く。2回目からは段がない', first(function (ctx) {
    for (var n = 1; n <= 3; n++) {
      var state = ui.app.state;
      var action = Dopa.sim.choose(state, AI);
      var beats = ui.motion.hold(action, 'reel').beats;
      ui.app.state = state;
      if ((beats.indexOf('open') >= 0) !== (n === 1)) return n + '回目の段が ' + beats.join();
      var rookies = ui.view().members.filter(function (m) { return m.isNew; }).map(function (m) { return m.name; }).join();
      ui.show('train');
      kit.primary(ctx).click();
      if (ui.view().train.last.index !== n) return n + '回目が1タップで回らない';
      // 一覧の素質の札が、開いた素質になり、当たり外れの色が付くのは、その回だけ
      var got = kit.all(ctx, '.person-talent[data-mood]').map(function (x) { return x.closest('.person').querySelector('[data-name]').textContent + x.textContent + x.getAttribute('data-mood'); }).join();
      var want = ui.view().train.last.opened.map(function (m) { return m.name + m.pace.label + m.mood; }).join();
      if (got !== want || (n === 1) !== (ui.view().train.last.opened.map(function (m) { return m.name; }).join() === rookies)) return n + '回目の、開いた素質の色が: ' + got;
    }
    return true;
  }));

  test('演出：素質が開く動きは、1区切りのうちに1回で終わる', once(kit.restoring(function (ctx) {
    ui.sample.find(kit.sampleOf('train', 'talent'));
    var before = ui.view();
    var events = ui.step(Dopa.sim.choose(ui.app.state, AI));
    try {
      if (!ui.motion.start(before, events)) return '演出が始まらない';
      var cue = ui.app.cue;
      cue.name = 'open';
      for (cue.step = 0; cue.step < STEPS.open; cue.step++) {
        ui.redraw();
        var bad = kit.liveProblem(ctx, ui.motion.ms.train.open / STEPS.open);
        if (bad) return (cue.step + 1) + '人目：' + bad;
      }
      return true;
    } finally {
      ui.motion.finish();
    }
  })));

  test('?name=long のとき、表・一覧・見せ場の部員の名前が、どれもいちばん長い見本', function (ctx) {
    if (!ui.longName.on()) return { ok: true, detail: '付いていない' };
    var bad = kit.texts(ctx, '.roster [data-name], .stage [data-name]').filter(function (t) { return t.length !== 7; }).concat(kit.texts(ctx, '.matrix [data-name], .growth [data-name]').filter(function (t) { return t.length !== 3; }));
    return !bad.length || '短い名前: ' + bad.join();
  });

  // くり返してよいのは、回る窓の帯（明るさの差が小さく、点滅に数えない。parts-play.css）と、本番の中継の #app[data-running] の中
  // （人が押したあとだけ動く。動きを減らす設定で止まることは selftest-race.js で見る）だけ。ほかの動きは1回で終わる
  test('演出：くり返す動きは、回る窓と、本番の中継の #app[data-running] の中だけ', function () {
    var found = [];
    (function walk(rules) {
      Array.prototype.forEach.call(rules, function (r) {
        if (r.style && (/infinite/.test(r.style.cssText) || !/^(1(, 1)*)?$/.test(r.style.animationIterationCount))) found.push(r.selectorText);
        if (r.cssRules) walk(r.cssRules);
      });
    })(Array.prototype.reduce.call(document.styleSheets, function (all, s) { return all.concat(Array.prototype.slice.call(s.cssRules)); }, []));
    // コンマで並べた相手は、どれも [data-running] の中のこと
    found = found.filter(function (selector) { return !selector.split(',').every(function (one) { return /^\s*(#app)?\[data-running\] /.test(one); }); });
    return (found.length === 1 && /\.spin::before$/.test(found[0])) || found.join(' / ') || '回る窓がない';
  });

  // まず出ない、いちばん長い文字と多い数を、view の写しで描く（state には触らない）
  test('演出：大当たりが5本でも、覚醒が何人でも、どの素質が開いても、名前が長くても崩れない', once(kit.restoring(function (ctx) {
    var original = ui.view;
    ui.sample.find(HUGE);
    var before = original();
    ui.step(Dopa.sim.choose(ui.app.state, AI));
    var base = original();
    if (!ui.longName.on()) base = ui.longName.apply(base);
    var at;
    try {
      for (var n = 1; n <= 12; n++) {
        for (var k = 0; k < 6; k++) {
          var beat = ['huge', 'dopa', 'awake', 'open', 'open', 'open'][k];
          if (n > 5 && k < 2) continue;
          var v = JSON.parse(JSON.stringify(base));
          v.train.last.reels.forEach(function (r, i) {
            Object.assign(r, i < n ? { tier: k === 0 ? 'huge' : 'dopa', tierLabel: k === 0 ? '特大' : 'ドパ級', gain: 44.8 } : { tier: 'none', tierLabel: '伸びなし', gain: 0 });
          });
          v.train.last.awakened = v.members.slice(0, Math.min(n, v.members.length)).map(function (m) { return { memberId: m.id, name: m.name, abilities: ['speed', 'stamina'], gain: 8 }; });
          v.train.last.opened = v.members.slice(0, 3).map(function (m, i) { return openedAs(m, i, n); });
          ui.view = function () { return v; };
          ui.show('train', null, { name: beat, step: Math.max(0, k - 3), before: before, live: false, find: function () {}, elapsed: function () { return 0; } });
          if (beatProblem(ctx, ui.app.cue)) return n + 'の' + beatProblem(ctx, ui.app.cue);
          if (beat !== 'open') continue;
          // 掛け声の長さで「素質は…」の場所が変わると、開く前に当たり外れが分かる
          var left = ctx.root.querySelector('.stage-sub').getBoundingClientRect().left;
          if (at !== undefined && left !== at) return '「素質は…」の場所が、掛け声で変わる';
          at = left;
        }
      }
      return true;
    } finally {
      ui.view = original;
    }
  })));
})();
