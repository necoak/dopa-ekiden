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
  // 主ボタンと、リールの窓の、上端と下端（演出と結果のどこでも同じ）
  function places(ctx) {
    return [kit.primary(ctx)].concat(kit.all(ctx, '.window, .train-outcome')).map(function (n) {
      var r = n.getBoundingClientRect();
      return Math.round(r.top) + '-' + Math.round(r.bottom);
    }).join();
  }

  // ---- view と、エンジンの問い合わせのとおりなら、画面に出るはずの文字 ----

  // いまの選び。o：{ step, own: { id: 区間 }, place }（省いたら、何も触っていないとき）。エンジンに、じかに聞く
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

  function joined(ctx, selector) { return kit.texts(ctx, selector).join('｜'); }
  function wrong(what, got, want) { return got === want ? '' : what + 'が「' + got + '」（「' + want + '」のはず）'; }
  // 緑の帯の、右の「予選会の突破」（免除の年は、ない）
  function oddsText(board) { var c = placeOf(board).chance; return c === null ? '' : '予選会の突破 ' + c + '%'; }
  function reasonText(r) {
    return { weak: '補強したい' + (r.section && r.section.name) + 'が速くなる', fast: 'いちばん速くなる', home: '部費が足りない。今年は自校で', save: '来年の夏、' + (r.place ? by(Dopa.config.train.places, 'key', r.place).label : '') + 'に行ける' }[r.key];
  }
  // 行き先だけのこと（緑の帯の右の1行目）
  function specialText(v, board) {
    var place = by(v.train.places, 'key', board.place);
    if (place.income) return place.sponsors ? 'スポンサー＋' + place.sponsors + '社' : 'スポンサー上限';
    if (place.key === 'home') return '';
    if (place.jackpot > v.train.places[0].jackpot) return '大当たり ' + place.jackpot + '%';
    // 合宿：自校より速くなる秒の、大きい順に3つまで（いちばん大きい所の半分から）
    var more = placeOf(board).sections.map(function (x, i) { return x - board.places[0].sections[i]; });
    var most = Math.max.apply(null, more);
    return more.map(function (x, i) { return [x, i + 1]; }).filter(function (x) { return x[0] > 0 && x[0] >= most / 2; }).sort(function (a, b) { return b[0] - a[0]; }).slice(0, 3).map(function (x) { return x[1]; }).sort().join('・') + '区に効く';
  }

  // 夏の、予算の3枚
  function budgetProblem(ctx, v, plan) {
    var list = cardsOf(plan.board);
    if (list.length < 2 || list.length > 3 || list[0].key !== by(plan.board.places, 'best', true).key) return '札が ' + list.length + '枚で、先頭が ' + list[0].key;
    var cards = list.map(function (p) {
      var place = by(v.train.places, 'key', p.key);
      return (p.order === 1 ? 'おすすめ' : '') + place.label + (place.income ? '＋' + place.income + '万円' : place.cost ? place.cost + '万円' : '0円') + '速くなる' + p.sec + '秒';
    }).join('｜');
    var place = by(v.train.places, 'key', plan.board.place);
    var lead = place.label + { home: 'で練習すると', sales: 'に行くと' }[place.key] || '';
    if (['home', 'sales'].indexOf(place.key) < 0) lead = place.label + 'へ行くと';
    return wrong('問い', joined(ctx, '.ask'), '予算をどう使う？部費 ' + v.money.amount + '万円') || wrong('理由', joined(ctx, '.screen.train .look'), 'おすすめ：' + reasonText(list[0].reason)) ||
      wrong('カード', joined(ctx, '.opt'), cards) || wrong('選んでいるカード', policy(ctx), plan.board.place) ||
      wrong('緑の帯', joined(ctx, '.change'), lead + '、8人が約 ' + placeOf(plan.board).sec + '秒 速くなる' + specialText(v, plan.board) + oddsText(plan.board));
  }

  function diffText(board) {
    return !board.diffSec ? '' : board.diffSec > 0 ? 'この正月だけなら ' + board.diffSec + '秒速い' : 'おすすめより正月 ' + -board.diffSec + '秒おそい';
  }
  // 個人メニュー：12人のカード。力の数は出さない
  function peopleProblem(ctx, v, plan) {
    var t = v.train;
    var count = Object.keys(plan.own).length;
    var cards = t.grid.map(function (g) {
      var m = by(v.members, 'id', g.memberId);
      return family(m.name) + m.grade + '年' + (m.injured ? '・故障' : '') + plan.board.menus[m.id] + '区' + (plan.own[m.id] ? '自' : '');
    }).join('｜');
    var got = kit.all(ctx, '.opener').map(function (n) { return n.textContent + (n.hasAttribute('data-own') ? '自' : ''); }).join('｜');
    var summer = cardsOf(plan.board).length > 0;
    var links = (count ? '全員をおすすめに戻す' : '') + (summer ? '予算を選び直す' : '') + (count && summer ? '｜' : '') + '全員の表で見る';
    return wrong('問い', joined(ctx, '.ask'), 'だれを、何区で育てる？' + t.index + '回目／' + t.count + '回') ||
      wrong('ひとこと', joined(ctx, '.screen.train .look'), count ? '自分で替えた人が ' + count + '人。ほかはおすすめのまま' : 'おすすめを入れてある。このままでOK') ||
      wrong('カード', got, cards) || wrong('下線の字', joined(ctx, '.screen.train .links'), links) ||
      wrong('緑の帯', joined(ctx, '.screen.train .change'), 'この練習で、8人が約 ' + placeOf(plan.board).sec + '秒 速くなる' + diffText(plan.board) + oddsText(plan.board));
  }

  // 結果の、リールの下。running：演出のあいだ
  function resultProblem(ctx, v, running) {
    var t = v.train;
    if (kit.all(ctx, '.opener, .opt, .change, .ask').length) return '結果のときに、選ぶものが出ている';
    var s = running ? null : t.last.sponsor;
    var income = s && by(Dopa.config.train.places, 'key', t.last.place).income;
    var deal = s ? '営業部費 ＋' + income + '万円スポンサー ' + (s.after > s.before ? s.before + ' → ' + s.after + '社' : s.after + '社（上限）') : '';
    var end = '';
    if (t.done && !running) {
      var out = v.members.filter(function (m) { return !m.canRun; });
      end = '走れる部員は' + (v.members.length - out.length) + '人' + (out.length ? '今年は走れない ' + out.map(function (m) { return family(m.name); }).join('・') : '') + (v.exempt ? 'シード権があるので、予選会はない' : '');
    }
    return wrong('営業の知らせ', joined(ctx, '.deal-note'), deal) || wrong('終わったあとの枠', joined(ctx, '.finished'), end) ||
      wrong('1行', joined(ctx, '.extra'), !running && t.last.extraSec > 0 ? 'うち個人メニューの分 ' + t.last.extraSec + '秒' : '全員の、5つの能力') ||
      wrong('下線の字', joined(ctx, '.lower > .links'), running ? '' : '部員の一覧を見る');
  }

  function band(ctx, key) {
    return kit.all(ctx, '[data-band="' + key + '"] .matrix-cell').map(function (n) { return n.textContent + (n.getAttribute('data-look') === 'up' ? '+' : n.getAttribute('data-look') === 'down' ? '-' : ''); }).join();
  }
  // 「全員の表」の板。2つの段と、12人の行（数・育てる区間・走る区間・自分で替えた印）
  function menuProblem(ctx, v, plan) {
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

  // 1人の板。open：開いているはずの部員の id
  function sheetProblem(ctx, v, plan, open) {
    var m = by(v.members, 'id', open);
    var tip = by(v.train.menus, 'memberId', open).suggested;
    var now = by(v.train.grid, 'memberId', open).now;
    var mine = by(plan.board.members, 'memberId', open);
    var own = !!plan.own[open];
    var name = family(m.name);
    var ahead = by(v.members, 'id', v.train.sections[tip.no - 1].runner.memberId); // その区間を、いま走る人
    var why = {
      run: '今年走る' + tip.no + '区を伸ばす', near: 'いちばん出番に近い' + tip.no + '区へ',
      next: ahead.grade === Dopa.config.member.grades ? '来年、' + family(ahead.name) + 'が抜ける' + tip.no + '区へ' : '来年の正月に走る' + tip.no + '区へ',
    }[tip.reason.key];
    var on = kit.all(ctx, 'input[name="aim"]:checked');
    return wrong('板の名前', joined(ctx, '.sheet-title'), name + 'を、何区で育てる？') ||
      wrong('板の1行目', joined(ctx, '.menu-line'), m.grade + '年' + (m.pace || m.read).label + (m.like ? m.like.label : '') + (m.injured ? '故障' : '')) ||
      wrong('理由', joined(ctx, '.sheet .look'), (own ? 'おすすめは' + tip.no + '区：' : 'おすすめ：') + why) ||
      wrong('8つのカード', joined(ctx, '.sheet .opt'), mine.options.map(function (x) { return x.no + '区' + figure(x.then) + (x.no === tip.no ? 'おすすめ' : ''); }).join('｜')) ||
      wrong('選んでいる区間', on.map(function (n) { return n.value; }).join(), String(mine.section)) ||
      wrong('板の緑の帯', joined(ctx, '.sheet .change'), name + 'を' + mine.section + '区で育てると、正月の' + mine.section + '区は' + figure(now[mine.section - 1]) + '→' + figure(mine.then) +
        (mine.runs === mine.section ? '' : mine.runs ? '走るのは ' + mine.runs + '区' : '正月は控え') + (mine.next ? '来年の正月 ' + figure(mine.next) : '') + (own ? diffText(plan.board) : '')) ||
      wrong('板の下線の字', joined(ctx, '.sheet .links'), own ? 'おすすめに戻す' : '');
  }

  var EVENTS = [['injured', '故障'], ['reformed', '改心'], ['awakened', '覚醒'], ['recovered', '回復']];
  function eventOf(last, id) {
    return EVENTS.filter(function (e) { return last[e[0]].some(function (x) { return x.memberId === id; }); }).map(function (e) { return e[1]; })[0];
  }
  // 結果の表。v：能力の側（演出のあいだは、押す前）。last：この回の結果。running：まだ伸びを出さない
  function growthProblem(ctx, v, last, running) {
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

  // 使える高さが 510 以上なら（約束は 560。H-023 の 517 でも）、いちばん上から見たとき、問い・カードの全部・緑の帯か、台・表の見出しが、帯と下の帯のあいだにあるか。
  // 使える高さ700 からは、結果の表の12人の全部も
  function firstLook(ctx) {
    var screen = ctx.root.querySelector('.screen.train');
    if (kit.room() < 510) return '';
    globalThis.scrollTo(0, 0);
    var top = ctx.root.querySelector('.hud').getBoundingClientRect().bottom;
    var foot = screen.querySelector('.foot').getBoundingClientRect().top;
    function hidden(n) {
      var r = n.getBoundingClientRect();
      return r.top < top || r.bottom > foot + 1;
    }
    var bad = Array.prototype.filter.call(screen.querySelectorAll('.machine, .ask, .look, .opener, .opt, .deal-note, .finished, .growth-top, .show'), hidden)[0];
    if (bad) return bad.className + ' が ' + Math.round(bad.getBoundingClientRect().bottom) + 'px まであり、送らないと見えない（見えるのは ' + Math.round(foot) + 'px まで）';
    return kit.room() < 700 || !kit.all(ctx, '[data-roster="growth"] > *').some(hidden) ? '' : '結果の表の全員が、送らないと見えない';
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
    var still = resultProblem(ctx, v, true) || growthProblem(ctx, old, last, true);
    if (still) return beat + '：' + still;
    if (kit.all(ctx, '.person-gain, [data-up], .side-from, .growth b, .growth [data-top], .growth-tag[data-tone], .deal-note, .finished').length) return beat + '：伸びの印が残っている';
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
    if (kit.all(ctx, 'input, .screen.train .body button').length) return '選べるものがある';
    return kit.hudProblem(ctx, old) || kit.primaryProblem(ctx, ui.motion.skipLabel) || layoutProblem(ctx);
  }

  function layoutProblem(ctx) {
    var bad = [];
    kit.all(ctx, '.machine, .window, .ask, .opt-face, .opener, .change-row, .finished, .matrix-row, .menu-who, .growth-line, .stage, .stage li').forEach(function (n) {
      if (n.scrollHeight > n.clientHeight + 1) bad.push(n.className + ' の中身が縦にはみ出す');
    });
    // 1行に並ぶものが、重ならない
    kit.all(ctx, '.ask, .opt-face, .opener, .change-row, .menu-line, .growth-line, .matrix-head').forEach(function (row) {
      var kids = Array.prototype.filter.call(row.children, function (n) { return n.getClientRects().length && n.textContent && !n.matches('.opt-best'); }); // 縁に重ねる札は、のぞく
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
    return { step: l.step, own: l.own, place: l.place, open: l.open, table: l.table };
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
        // 一覧の板の中に、見せたい人が見えている
        var box = ctx.root.querySelector('.sheet-body').getBoundingClientRect();
        var seen = kit.all(ctx, '.person').filter(function (n) { var r = n.getBoundingClientRect(); return r.top >= box.top - 1 && r.bottom <= box.bottom + 1; });
        var tags = seen.map(function (n) { return n.querySelector('.person-tag').textContent; }).join();
        if (ctx.params.preset === 'reform') return tags.indexOf('改心') >= 0 || '改心した人が見えていない: ' + tags;
        return kit.room() < 700 || (tags.indexOf('覚醒') >= 0 && tags.indexOf('故障') >= 0 && seen.some(function (n) { return n.querySelector('.person-honor small'); })) || '覚醒・故障・称号の多い人が見えていない: ' + tags;
      case 'result':
        return kit.all(ctx, '.growth').length === 1 && kit.primaryProblem(ctx, '次は、夏の練習') === '' || '春の結果でない';
      case 'summer':
        return policy(ctx) === 'abroad' && kit.all(ctx, '.opt').length === 3 || '夏の3枚が並んでいない';
      case 'sales':
        return kit.all(ctx, '.deal-note').length === 1 || '営業の知らせがない';
      case 'done':
        return kit.primaryProblem(ctx, '予選会へ') || true;
      case 'menu':
        return /^おすすめ：来年、.+が抜ける\d区へ$/.test(joined(ctx, '.sheet .look')) && /正月は控え/.test(joined(ctx, '.sheet .change')) || '控えの2年の板でない: ' + joined(ctx, '.sheet .change');
      case 'own':
        return kit.all(ctx, '.opener[data-own]').length === 2 && /おそい/.test(joined(ctx, '.change')) || '2人を替えて、おそくなった所でない: ' + joined(ctx, '.change');
      case 'aim':
        return joined(ctx, '.sheet .links') === 'おすすめに戻す' || '替えた人の板でない';
      case 'table':
        return kit.all(ctx, '.sheet .matrix').length === 1 || '全員の表が開いていない';
    }
    if (t.last || t.index !== 1) return '1回目を回す前でない';
    return joined(ctx, '.look') === 'おすすめを入れてある。このままでOK' && kit.primaryProblem(ctx, '練習する') === '' || '何も触っていない春でない';
  });

  test('問い・カード・緑の帯・板・結果が、view と trainBoard のとおり（演出の途中は、その段までの値だけ）', function (ctx) {
    if (ui.app.cue) return beatProblem(ctx, ui.app.cue) || true;
    return restProblem(ctx, shownNow()) || true;
  });

  // 「弱い」は、どこにも出さない（D-053 の4）。前の、全体の方針（D-058 で消した）の言葉も
  test('「弱い」の字も、前の全体の方針の言葉も、画面にも読み上げの文にもない', function (ctx) {
    var hit = kit.spoken(ctx.root).match(/.{0,12}(?:弱[い点]|どこを伸ばす|方針|を伸ばす練習|ふつうの1\.\d倍).{0,12}/);
    return !hit || '残っている: ' + hit[0];
  });

  function firstStep(v) { return cardsOf(v.train.board).length ? 'budget' : 'menu'; }
  function stepOf(v, o) { return v.train.done ? 'result' : o.step || (v.train.last ? 'result' : firstStep(v)); }
  // 演出していない画面が、view とエンジンのとおりか。違えば理由、合っていれば ''。o：いまの選び { step, own, place, open, table }。省いたら、何も触っていないとき
  function restProblem(ctx, o) {
    o = o || {};
    if (ctx.root.hasAttribute('data-beat') || ctx.root.hasAttribute('data-live') || ctx.root.hasAttribute('aria-busy')) return '演出の印が残っている';
    if (kit.all(ctx, '.show, .stage, .spin, [data-covered], [data-resting], [data-hit], [aria-disabled]').length) return '演出の要素が残っている';
    var v = ui.view();
    var t = v.train;
    var last = t.last;
    var step = stepOf(v, o);
    if (step === 'result') {
      var reels = t.reels.map(function (r, i) { return r.label + last.reels[i].tierLabel + '+' + last.reels[i].gain.toFixed(1); }).join('／');
      var bad = wrong('リール', kit.texts(ctx, '.reel').join('／'), reels) || wrong('リールの下', joined(ctx, '.train-outcome'), '見込み ' + last.expected + '秒→実際 ' + last.sec + '秒速くなった') ||
        resultProblem(ctx, v) || growthProblem(ctx, v, last) || windowProblem(ctx);
      if (bad) return bad;
      if (!o.table) return kit.all(ctx, '.sheet').length ? '板が開いている' : kit.primaryProblem(ctx, t.done ? (v.exempt ? '区間エントリーへ' : '予選会へ') : '次は、' + { summer: '夏', autumn: '秋' }[v.season] + 'の練習');
      return wrong('板の名前', joined(ctx, '.sheet-title'), '部員の一覧') || listProblem(ctx, v, last);
    }
    var plan = planOf(v, o);
    if (kit.all(ctx, '.machine, .growth').length) return '選ぶときに、リールか結果の表が出ている';
    bad = step === 'budget' ? budgetProblem(ctx, v, plan) : peopleProblem(ctx, v, plan);
    if (bad) return bad;
    if (o.open) return sheetProblem(ctx, v, plan, o.open);
    if (o.table) return wrong('板の名前', joined(ctx, '.sheet-title'), '全員の表') || menuProblem(ctx, v, plan) || listProblem(ctx, v, null);
    return kit.all(ctx, '.sheet').length ? '板が開いている' : kit.primaryProblem(ctx, step === 'budget' ? by(t.places, 'key', plan.board.place).label + 'に決める' : goText(v, plan));
  }
  function goText(v, plan) {
    if (!cardsOf(plan.board).length) return '練習する';
    return { home: '自校で練習する', sales: '営業に行く', cross: 'クロカンへ行く', altitude: '高所へ行く', abroad: '海外へ行く' }[plan.board.place];
  }

  test('選ぶカードと緑の帯か、台と結果の表が、送らずに見える。はみ出しも、重なりもない', kit.restoring(function (ctx) {
    var y = globalThis.scrollY;
    var bad = layoutProblem(ctx);
    globalThis.scrollTo(0, y);
    return bad || true;
  }));

  // 結果から、次の個人メニューまで進む（夏は、予算をおすすめのまま決めて）
  function toMenu(ctx) {
    while (!kit.all(ctx, '.opener').length) kit.primary(ctx).click();
  }
  test('何も触らずに、主ボタン6回で1年が回る（春1・夏3・秋2）。いつも12人ぶんのおすすめのメニューと、おすすめの行き先で回る。選ぶものと結果が、いっしょに出ない', first(function (ctx) {
    var used = [];
    var taps = 0;
    for (var n = 1; n <= 3; n++) {
      var v = ui.view();
      var steps = [['menu'], ['result', 'budget', 'menu'], ['result', 'menu']][n - 1];
      for (var i = 0; i < steps.length; i++) {
        var o = steps[i] === 'result' || n === 1 ? {} : { step: steps[i], place: steps[i] === 'menu' && n === 2 ? v.train.board.place : undefined };
        if (stepOf(v, o) !== steps[i]) return n + '回目の ' + steps[i] + ' に着かない';
        if (restProblem(ctx, o) || layoutProblem(ctx)) return n + '回目の ' + steps[i] + '：' + (restProblem(ctx, o) || layoutProblem(ctx));
        kit.primary(ctx).click();
        taps += 1;
        if (globalThis.scrollY) return '進んでも、上に戻らない';
      }
      var t = ui.view().train;
      if (!t.last || t.last.index !== n || t.last.place !== v.train.board.place) return n + '回目の行き先が ' + (t.last && t.last.place);
      var wrongs = v.train.menus.filter(function (m) { var menu = by(t.last.members, 'memberId', m.memberId).menu; return !menu || menu.section.no !== m.suggested.no; });
      if (wrongs.length) return n + '回目に、おすすめのメニューで回らなかった人が ' + wrongs.length + '人';
      used.push(t.last.place);
    }
    if (restProblem(ctx) || taps !== 6) return '3回のあと（' + taps + 'タップ）：' + restProblem(ctx);
    kit.primary(ctx).click();
    return { ok: ui.view().phase === 'qualifier', detail: used.join() };
  }));

  // 数が替わる所が、押す前に見えること。どの人のどの区間でも、エンジンの答えのとおり
  test('人を押して区間を選ぶと、すぐ入って、板の帯・カード・この練習の秒が替わる。おすすめと同じ区間なら、おすすめに戻る。全員の表からも同じ', first(function (ctx) {
    var v = ui.view();
    var own = {};
    var seen = {};
    // 走る4年の先頭と、いちばん下の1年
    var ids = [v.train.grid[0].memberId, v.train.grid[v.train.grid.length - 1].memberId];
    for (var k = 0; k < ids.length; k++) {
      var id = ids[k];
      var tip = by(v.train.menus, 'memberId', id).suggested.no;
      if (k) click(ctx, 'table'); // 2人目は、表から
      click(ctx, (k ? 'row-' : 'member-') + id);
      function look() { return { own: own, open: id, table: !!k }; }
      if (restProblem(ctx, look())) return '開いたとき：' + restProblem(ctx, look());
      for (var no = 1; no <= 9; no++) {
        var aim = no > 8 ? tip : no;
        click(ctx, 'aim-' + aim);
        if (aim === tip) delete own[id]; else own[id] = aim;
        var bad = restProblem(ctx, look()) || kit.layoutProblem(ctx);
        if (bad) return (k + 1) + '人目を ' + aim + '区で：' + bad;
        seen[joined(ctx, '.screen.train .change')] = true;
      }
      if (k) continue;
      own[id] = tip === 8 ? 7 : 8;
      click(ctx, 'aim-' + own[id]); // 1人目は替えたまま、2人目へ
      ctx.root.querySelector('.sheet-back').click(); // 板の外
      if (restProblem(ctx, { own: own })) return '閉じたあと：' + restProblem(ctx, { own: own });
    }
    if (Object.keys(seen).length < 3) return 'どこを押しても、この練習の帯が替わらない';
    click(ctx, 'sheet-close'); // 表に戻る
    if (restProblem(ctx, { own: own, table: true })) return '表に戻ったあと：' + restProblem(ctx, { own: own, table: true });
    click(ctx, 'sheet-close');
    click(ctx, 'member-' + ids[0]);
    click(ctx, 'menu-back');
    delete own[ids[0]];
    if (restProblem(ctx, { own: own, open: ids[0] })) return 'おすすめに戻したあと：' + restProblem(ctx, { own: own, open: ids[0] });
    click(ctx, 'sheet-close');
    return restProblem(ctx, { own: own }) || kit.all(ctx, '[data-key="reset"]').length === 0 || '替えた人がいないのに、「全員をおすすめに戻す」がある';
  }));

  test('自分で替えた人は、次の回も、次の年の春も、保存して開き直しても、そのまま。「全員をおすすめに戻す」で全部消える', first(function (ctx) {
    var v = ui.view();
    var id = v.train.grid.filter(function (g) { return !g.leaves; })[0].memberId;
    var no = by(v.train.menus, 'memberId', id).suggested.no === 4 ? 5 : 4;
    click(ctx, 'member-' + id);
    click(ctx, 'aim-' + no);
    click(ctx, 'sheet-close');
    kit.primary(ctx).click();
    if (by(ui.view().train.last.members, 'memberId', id).menu.section.no !== no) return '替えたメニューで回っていない';
    var state = ui.app.state;
    toMenu(ctx);
    var card = ctx.root.querySelector('[data-key="member-' + id + '"]');
    if (by(ui.view().train.menus, 'memberId', id).own !== no || !card.hasAttribute('data-own') || card.querySelector('.opener-value').textContent !== no + '区') return '次の回に、残っていない';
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
    ui.show('train', { step: 'menu' });
    click(ctx, 'reset');
    if (restProblem(ctx, { step: 'menu', own: {} })) return '全員を戻したあと：' + restProblem(ctx, { step: 'menu', own: {} });
    kit.primary(ctx).click();
    return by(ui.view().train.menus, 'memberId', id).own === null || '全員を戻しても、残っている';
  }));
  function one(key, value) { var o = {}; o[key] = value; return o; }

  test('夏：予算のカードを押すと、緑の帯と主ボタンが替わる。決めると個人メニューへ。選び直しに戻れて、選んだ行き先で回る', once(kit.restoring(function (ctx) {
    ui.sample.find(kit.sampleOf('train', 'summer'));
    ui.show('train');
    kit.primary(ctx).click(); // 結果から、予算へ
    var keys = cardsOf(ui.view().train.board).map(function (p) { return p.key; });
    for (var i = keys.length - 1; i >= 0; i--) {
      press(ctx, keys[i]);
      var o = { step: 'budget', place: keys[i] };
      if (restProblem(ctx, o) || layoutProblem(ctx)) return keys[i] + '：' + (restProblem(ctx, o) || layoutProblem(ctx));
    }
    press(ctx, keys[1]);
    kit.primary(ctx).click();
    if (restProblem(ctx, { step: 'menu', place: keys[1] })) return '決めたあと：' + restProblem(ctx, { step: 'menu', place: keys[1] });
    click(ctx, 'budget');
    if (restProblem(ctx, { step: 'budget', place: keys[1] })) return '戻ったあと：' + restProblem(ctx, { step: 'budget', place: keys[1] });
    kit.primary(ctx).click();
    // 部員を替えたあとも、予算を選び直せる。替えた部員は、そのまま
    var grid = ui.view().train.grid;
    var id = grid[0].memberId;
    var own = one(id, by(ui.view().train.menus, 'memberId', id).suggested.no === 4 ? 5 : 4);
    click(ctx, 'member-' + id);
    click(ctx, 'aim-' + own[id]);
    click(ctx, 'sheet-close');
    var bad = restProblem(ctx, { step: 'menu', place: keys[1], own: own }) || layoutProblem(ctx);
    if (bad) return '部員を替えたあと：' + bad;
    click(ctx, 'budget');
    press(ctx, keys[0]);
    kit.primary(ctx).click();
    if (restProblem(ctx, { step: 'menu', place: keys[0], own: own })) return '部員を替えて、予算を選び直したあと：' + restProblem(ctx, { step: 'menu', place: keys[0], own: own });
    click(ctx, 'budget');
    press(ctx, keys[1]);
    kit.primary(ctx).click();
    click(ctx, 'reset');
    kit.primary(ctx).click();
    return ui.view().train.last.place === keys[1] || '回した行き先が ' + ui.view().train.last.place;
  })));

  // 理由の種は、エンジンのもの。ぜんぶに言葉があり、知らない種が来ても落ちない（view の写しで見る）
  test('夏のカードの理由と、個人メニューの理由は、どの種にも言葉がある。替えたほうがこの正月だけ速いときも、言葉が合う', once(kit.restoring(function (ctx) {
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
        ui.show('train', { step: 'budget' });
        return joined(ctx, '.look') !== 'おすすめ：' + x[2] || layoutProblem(ctx);
      });
      if (bad.length) return 'カードの理由 ' + bad[0][0] + ' が違う';
      // だれが4区を、いま走っているか：4年なら名前で、ほかの学年なら「来年の正月に走る」
      var tip = v.train.menus[v.train.menus.length - 1];
      var runner = by(v.members, 'id', section.runner.memberId);
      var row = by(v.train.grid, 'memberId', runner.id);
      bad = [['run', 4, '今年走る4区を伸ばす'], ['near', 4, 'いちばん出番に近い4区へ'], ['next', 4, '来年、' + family(runner.name) + 'が抜ける4区へ'], ['next', 3, '来年の正月に走る4区へ'], ['知らない種', 4, '4区へ']].filter(function (x) {
        Object.assign(tip, { own: null, suggested: { no: 4, reason: { key: x[0], section: four } } });
        runner.grade = row.grade = x[1];
        row.leaves = x[1] === 4;
        ui.show('train', { step: 'menu', open: tip.memberId });
        return joined(ctx, '.sheet .look') !== 'おすすめ：' + x[2] || kit.layoutProblem(ctx);
      });
      if (bad.length) return 'メニューの理由 ' + bad[0][0] + ' が「' + joined(ctx, '.sheet .look') + '」';
      // この正月だけ速い・おそい。いちばん長い数で
      tip.own = 1;
      for (var i = 0; i < 2; i++) {
        v.train.board.diffSec = [128, -128][i];
        ui.show('train', { step: 'menu' });
        if (joined(ctx, '.change').indexOf(['この正月だけなら 128秒速い', 'おすすめより正月 128秒おそい'][i]) < 0 || layoutProblem(ctx)) return '差の言葉が「' + joined(ctx, '.change') + '」' + layoutProblem(ctx);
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
    ui.show('train', { table: true });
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
    return restProblem(ctx, { table: true }) || true;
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
  test('名前・数・称号・出来事がいちばん多くても、崩れず、選ぶカードと結果の表が送らずに見える', once(kit.restoring(function (ctx) {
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
        var problem = kit.hudProblem(ctx) || growthProblem(ctx, v, t.last) || layoutProblem(ctx);
        ui.show('train', { table: true });
        problem = problem || listProblem(ctx, v, t.last) || kit.layoutProblem(ctx);
        // 重なったら、故障 → 改心 → 覚醒 → 回復の順で1つ
        var tags = kit.texts(ctx, '.person-tag').join();
        if (!problem && tags !== '故障,故障,故障,故障,改心,改心,覚醒,覚醒,覚醒,回復,回復,控え') problem = '左の札が ' + tags;
        if (problem) return (n + 1) + '：' + problem;
        if (done) continue;
        var looks = [{ step: 'budget' }, { step: 'menu' }, { step: 'menu', open: people[n % 12].id }, { step: 'menu', table: true }, { step: 'menu', own: one(people[0].id, 7), open: people[0].id }];
        for (var k = 0; k < looks.length; k++) {
          ui.show('train', looks[k]);
          if (layoutProblem(ctx) || ui.rosterProblems(ctx.root)[0]) return (n + 1) + 'の ' + JSON.stringify(looks[k]) + '：' + (layoutProblem(ctx) || ui.rosterProblems(ctx.root)[0]);
        }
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
      var at = null; // 回しているあいだと、結果で同じ（回す前は、選ぶ画面）
      var beats = '';
      var bad = kit.eachBeat('train', AI, STEPS, function (cue) {
        beats = cue.beats.join();
        at = at || places(ctx);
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

  test('演出：途中の click() は、終わらせてからボタンに効く', once(kit.withMs('train', 60, function (ctx) {
    function start(s) {
      ui.sample.find(s);
      var before = ui.view();
      ui.motion.start(before, ui.step(Dopa.sim.choose(ui.app.state, AI)));
    }
    start(MISS);
    var index = ui.view().train.last.index;
    kit.primary(ctx).click();
    if (ui.app.cue || ui.view().train.last.index !== index || ui.app.local.step === undefined) return Promise.resolve('主ボタンの click() で、次の選びへ進まない');
    start(LAST_DOPA);
    ctx.root.querySelector('.machine').click();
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
      toMenu(ctx);
      kit.primary(ctx).click();
      if (ui.view().train.last.index !== n) return n + '回目が、個人メニューから1タップで回らない';
      click(ctx, 'table');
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
    var bad = kit.texts(ctx, '.roster [data-name], .stage [data-name]').filter(function (t) { return t.length !== 7; }).concat(kit.texts(ctx, '.matrix [data-name], .growth [data-name], .opener [data-name]').filter(function (t) { return t.length !== 3; }));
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
