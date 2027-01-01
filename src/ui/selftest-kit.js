// 画面ごとの自己テストが使う小道具。検査用の1枚 dist/index.test.html にだけ入る（画面からは使わない）。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var kit = {};

  // fn を試したあと、開いたときの状態（画面・エンジンの state・周回で残るものと続き・途中の状態・見ている位置）に戻す。押して確かめる項目は必ずこれで包む。fn が Promise を返したら、終わるのを待って戻す
  kit.restoring = function (fn) {
    return function (ctx) {
      var app = Object.assign({}, ui.app);
      var local = Object.assign({}, ui.app.local);
      var y = globalThis.scrollY;
      var box = document.querySelector('[data-keep-scroll]'); // 下から出す板の、送った位置
      var inner = box && box.scrollTop;
      function back() {
        Object.assign(ui.app, app);
        ui.show(app.screen, local, app.cue);
        globalThis.scrollTo(0, y);
        box = document.querySelector('[data-keep-scroll]');
        if (box) box.scrollTop = inner || 0;
      }
      var result;
      try {
        result = fn(ctx);
      } catch (e) {
        back();
        throw e;
      }
      if (result && typeof result.then === 'function') {
        return result.then(function (r) { back(); return r; }, function (e) { back(); throw e; });
      }
      back();
      return result;
    };
  };

  kit.all = function (ctx, selector) {
    return Array.prototype.slice.call(ctx.root.querySelectorAll(selector));
  };
  kit.texts = function (ctx, selector) {
    return kit.all(ctx, selector).map(function (n) { return n.textContent; });
  };

  // 画面の文字と、読み上げの文（aria-label）を、全部つなげたもの
  kit.spoken = function (root) {
    return root.textContent + Array.prototype.map.call(root.querySelectorAll('[aria-label]'), function (n) { return '｜' + n.getAttribute('aria-label'); }).join('');
  };

  // 使える高さ：画面の高さから、端末の使えない場所（上の --inset-top・下の --inset-bottom）を引いたもの
  kit.room = function () {
    var s = ui.usable();
    return s.bottom - s.top;
  };

  // 字そのものの箱（行の高さや余白を含まない）
  kit.inkRect = function (node) {
    var range = document.createRange();
    range.selectNodeContents(node);
    return range.getBoundingClientRect();
  };

  // 卒業生の行の、向く区間と「総合」（同じ大きさの字）の下端のずれ。1px 以上なら理由、合っていれば ''
  kit.alumnusProblem = function (ctx) {
    var bad = kit.all(ctx, '.alumnus-line').map(function (p) {
      return Math.abs(kit.inkRect(p.children[1].firstChild).bottom - kit.inkRect(p.children[2].firstChild).bottom);
    }).filter(function (d) { return d >= 1; });
    return bad.length ? '向く区間と「総合」の字の下端が ' + bad[0].toFixed(2) + 'px ずれている' : '';
  };

  // 一覧の行の、向く区間の字：「2・3・6区」
  kit.suitsText = function (sections) {
    return sections.map(function (s) { return s.no; }).join('・') + '区';
  };
  // 共通の選手の行（parts.roster）の1人ぶんの文字。o：{ tag: 左の札, side: 右の2段目, gains: { 能力の key: 伸びた数 } }
  kit.personText = function (m, o) {
    var last = !m.last ? '—' : m.last.ran ? '去年' + m.last.section.no + '区' + (m.last.rank ? m.last.rank + '位' : '') : '去年 控え';
    return o.tag + m.name + m.grade + '年' + (m.pace || m.read).label + (m.like ? m.like.mark : '') + '総合' + m.rank + ' ' + m.total + last +
      (m.titles.length ? m.titles[0].label + (m.titles.length > 1 ? '+' + (m.titles.length - 1) : '') : '—') + (o.side || '—') +
      m.abilities.map(function (a) { return a.rank + ' ' + a.value + ((o.gains || {})[a.key] ? '+' + o.gains[a.key] : ''); }).join('');
  };
  // いちばん長い「去年」（最後の区間・順位が2けた）と、天候に強い印（どれも）
  kit.longLast = function () { return { ran: true, section: ui.profileView().sections.slice(-1)[0], rank: 16 }; };
  kit.likes = Dopa.config.race.likes.kinds.map(function (k) { return { key: k.key, label: k.label, mark: k.mark }; });
  // 「文字がいちばん長くても」で使う、向く区間（区間がいちばん多い型の、短い言葉がいちばん長いもの）と、見立て（素質がいちばん多いもの）
  function longest(list, size) {
    return list.reduce(function (a, b) { return size(b) > size(a) ? b : a; });
  }
  kit.longSuits = longest(Dopa.config.member.types.map(function (t) { return Dopa.member.viewSuits(t.key); }), function (list) {
    return list.length * 100 + list.map(function (s) { return s.short; }).join('').length;
  });
  kit.reads = Dopa.config.member.tiers.reduce(function (list, tier) { return list.concat(tier.reads); }, []).map(function (r) { return Dopa.member.viewRead(r.key); });
  kit.longRead = longest(kit.reads, function (r) { return r.odds.length * 100 + r.odds.map(function (o) { return o.label; }).join('').length; });
  // 称号の札の字（view の順のまま、つなげたもの）
  kit.titlesText = function (list) {
    return list.map(function (t) { return t.label; }).join('');
  };
  // 4年で取れる称号が、数も文字もいちばん多いもの（いちばん長い名前の3つを含む。最後が「号砲の一番槍」）。形は本物の数え方で作る
  kit.longTitles = Dopa.member.titles([[1, 'snow'], [5, 'rain'], [6, 'sunny'], [6, 'sunny']].map(function (x, i) {
    return { year: i + 1, section: x[0], time: 1, isRecord: true, weather: x[1] };
  }));
  // 4年続けて最後の区間で区間賞と区間新を取った部員の prizes（区間の名前がいちばん長い）
  kit.longPrizes = function () {
    var last = ui.profileView().sections.length;
    return [1, 2, 3, 4].map(function (year) { return { year: year, section: last, time: 1, isRecord: true }; });
  };

  // 主ボタン（ちょうど1つでなければ例外＝不合格）
  kit.primary = function (ctx) {
    var list = kit.all(ctx, '[data-primary]');
    if (list.length !== 1) throw new Error('主ボタンが ' + list.length + ' 個');
    return list[0];
  };

  // 主ボタンの文言と、いちばん下にあること。違えば理由、合っていれば ''
  kit.primaryProblem = function (ctx, label) {
    var button = kit.primary(ctx);
    if (button.textContent !== label) return '主ボタンが「' + button.textContent + '」（「' + label + '」のはず）';
    var bottom = button.getBoundingClientRect().bottom;
    var lower = kit.all(ctx, '.foot button').filter(function (b) { return b.getBoundingClientRect().bottom > bottom; });
    return lower.length || !button.closest('.foot') ? '主ボタンがいちばん下でない' : '';
  };

  // 上の帯が view のとおりか。違えば理由、合っていれば ''（プレイ中のどの画面でも使える）。
  // view：帯がまだ前のままのはずの、演出の途中（練習・予選会）では、押す前の view を渡す
  kit.hudProblem = function (ctx, view) {
    var v = view || ui.view();
    var season = { spring: '春', summer: '夏', autumn: '秋', winter: '12月', newyear: '正月' }[v.season];
    var last = v.year === v.years;
    var ahead = v.phase === 'recruit' || v.phase === 'train' || (v.phase === 'qualifier' && !v.qualifier.done); // 今年の予選会が、まだ終わっていない
    var state = v.result ? '' : v.exempt ? 'シード権あり' + (v.phase === 'recruit' && !last ? '・来年も続投' : '')
      : last || !ahead ? '' : { free: '予選会に落ちても続投', spare: '落ちたら評判を20使って続投', must: '予選会に落ちたら解任' }[v.stake.key];
    var want = v.school.name + season + v.year + '年目（最長' + v.years + '年）' + state;
    var hud = ctx.root.querySelector('.hud');
    if (!hud) return '上の帯がない';
    if (hud.textContent !== want) return '上の帯が「' + hud.textContent + '」（「' + want + '」のはず）';
    return hud.querySelector('.sash').getAttribute('data-sash') === v.school.color ? '' : '襷の色が違う';
  };

  // 縦に長い画面の崩れ：文字の折れ、名前のはみ出し、箱からの横のはみ出し。違えば理由、合っていれば ''
  kit.layoutProblem = function (ctx) {
    var bad = ui.nowrapProblems(ctx.root).concat(ui.nameFitProblems(ctx.root));
    kit.all(ctx, '*').forEach(function (n) {
      if (n.clientWidth && n.scrollWidth > n.clientWidth + 1) bad.push(n.className + ' の中身が横にはみ出す: ' + n.textContent);
    });
    if (document.documentElement.scrollWidth > globalThis.innerWidth) bad.push('横スクロールが出る');
    return bad[0] || '';
  };

  // いまの state から1回押した、段ごとの途中の見た目を全部描いて look(cue) を呼ぶ。理由が返ったらそこで止める。
  // name：画面。ai：次の1回の決め方（Dopa.sim.choose に渡す）。steps：段の名前 → 区切りの数（なければ1）
  kit.eachBeat = function (name, ai, steps, look) {
    var action = Dopa.sim.choose(ui.app.state, ai);
    var state = ui.app.state;
    var beats = ui.motion.hold(action, Object.keys(ui.motion.ms[name])[0]).beats;
    for (var i = 0; i < beats.length; i++) {
      for (var step = 0; step < (steps[beats[i]] || 1); step++) {
        ui.app.state = state;
        var cue = ui.motion.hold(action, beats[i], step);
        ui.show(name, null, cue);
        var bad = look(cue);
        if (bad) return bad;
      }
    }
    return '';
  };

  // いま動いている演出が、どれも1回だけで、段の区切り（ms ミリ秒）のうちに終わるか。違えば理由、合っていれば ''
  kit.liveProblem = function (ctx, ms) {
    var bad = document.getAnimations().filter(function (a) {
      var t = a.effect.getComputedTiming();
      return ctx.root.contains(a.effect.target) && (t.iterations !== 1 || t.endTime > ms);
    });
    return bad.length ? '動き ' + bad[0].animationName + ' が、段のうちに1回で終わらない' : '';
  };

  // Promise を返す fn を呼び、どう終わっても（始めてすぐの例外でも）back を1回呼ぶ
  kit.lastly = function (fn, back) {
    return new Promise(function (done) { done(fn()); }).then(function (r) { back(); return r; }, function (e) { back(); throw e; });
  };

  kit.sleep = function (ms) {
    return new Promise(function (done) { setTimeout(done, ms); });
  };
  // 画面 name の段の長さを、どれも ms にして fn（Promise を返す）を呼び、終わったら戻す
  kit.withMs = function (name, ms, fn) {
    return kit.restoring(function (ctx) {
      var original = ui.motion.ms[name];
      ui.motion.ms[name] = {};
      Object.keys(original).forEach(function (k) { ui.motion.ms[name][k] = ms; });
      function back() { ui.motion.ms[name] = original; }
      return kit.lastly(function () { return fn(ctx); }, back);
    });
  };
  // 演出が終わるまで待つ（長くても LIMIT ミリ秒）
  var LIMIT = 5000;
  function untilDone(from) {
    if (!ui.app.cue || performance.now() - from > LIMIT) return null;
    return kit.sleep(10).then(function () { return untilDone(from); });
  }
  // 演出が終わるのを待つ（上限つき。決まった時間を待つと、重い機械で落ちる）
  kit.untilDone = function () { return untilDone(performance.now()); };
  // 次の1回（ai の決め方）を演出つきで進める。最後まで待つか（wait が真）、途中で止めて、
  // 最後の見た目が演出のないときと同じで、通った段が beats（'a,b' の形）のとおりか。違えば理由、合っていれば ''
  kit.playThrough = function (ctx, name, ai, beats, wait) {
    var before = ui.view();
    var events = ui.step(Dopa.sim.choose(ui.app.state, ai));
    ui.show(name);
    var plain = ctx.root.cloneNode(true);
    var seen = [];
    var watch = new MutationObserver(function () {
      var beat = ctx.root.getAttribute('data-beat');
      if (beat && beat !== seen[seen.length - 1]) seen.push(beat);
    });
    watch.observe(ctx.root, { attributes: true });
    if (!ui.motion.start(before, events)) return Promise.resolve('演出が始まらない');
    if (ctx.root.isEqualNode(plain)) return Promise.resolve('最初から最後の見た目');
    return Promise.resolve(wait ? untilDone(performance.now()) : kit.sleep(0)).then(function () {
      if (!wait) ui.motion.finish();
      watch.disconnect();
      if (ui.app.cue) return '演出が終わらない';
      if (!ctx.root.isEqualNode(plain)) return '最後の見た目が、演出のないときと違う';
      return !wait || seen.join() === beats ? '' : '通った段が ' + seen.join() + '（' + beats + ' のはず）';
    });
  };

  // 画面 screen の見本 preset（null なら見本なし）の「見せたいもの」（samples.js の書き方）。なければ null
  kit.sampleOf = function (screen, preset) {
    var def = ui.findScreen(screen);
    if (preset) def = def.presets.filter(function (p) { return p.preset === preset; })[0];
    return def.sample || null;
  };
  // いま出ているものが、見本の条件に合うか（条件は画面のファイルに1つだけ書いてある）。違えば理由、合っていれば ''。
  // ?seed=N は、表にない状態を開くためのものなので、見ない
  kit.sampleProblem = function (ctx) {
    if (!ctx.params.preset && ctx.params.seed !== null) return '';
    var sample = kit.sampleOf(ctx.root.getAttribute('data-screen'), ctx.params.preset);
    var cue = ui.app.cue;
    if (cue && cue.live) return '止めた見本が動いている';
    return !sample || ui.sample.fits(sample, cue && cue.before) ? '' : '見本の条件に合わない：' + sample.what;
  };

  // いちばん下まで送ってあるか
  kit.scrolledToEnd = function () {
    return globalThis.scrollY > 0 && globalThis.scrollY + globalThis.innerHeight >= document.documentElement.scrollHeight - 1;
  };

  ui.selfTestKit = kit;
})();
