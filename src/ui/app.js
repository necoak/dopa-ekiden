// ドパ襷の画面（テンプレートの見本：タイトル → プレイ → 結果）。
// UI はゲームのルールを持たない（CLAUDE.md「コードの決まり」）。Dopa.engine の create / apply / view / actions を呼び、
// 返ってきた状態とイベントを描くだけ。画面と見本は Dopa.ui.listScreens()・listPresets() に登録する（docs/api.md 9節）。
// 新しいゲームでは、この形（画面の登録、見本、render の流れ、data-ready）を残して画面を作り替える。
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});
  var doc = globalThis.document;

  // シリーズの案内（S-09。docs/api.md 9節「タイトルのシリーズの案内」）。文言と見分けの文字はここにだけ書く。
  // テンプレートから作るゲームは、このオブジェクトだけを差し替える（「名鑑」の語など）。
  // 公開先のホスト名の終わりで見分ける。リンク先は相対（スキームもホスト名も入れない）。
  var SERIES = Object.freeze({
    linkSuffix: '.pages.dev', // この終わりのホスト：シリーズの入口へのリンクを出す
    movedSuffix: '.github.io', // この終わりのホスト：新しい場所の案内（リンクにしない文字）を出す
    linkHref: '../',
    linkText: 'ドパシリーズのほかのゲーム',
    movedText: '新しい場所で遊べます：dopa-games.pages.dev（ここで遊んだ名鑑は引き継がれません）',
  });
  ui.series = SERIES;

  // 純粋な関数：ホスト名 → 'link' / 'moved' / null（終わりが一致するときだけ。pages.dev そのものや xpages.dev は null）
  ui.seriesLinkKind = function (hostname) {
    var h = typeof hostname === 'string' ? hostname.toLowerCase() : '';
    if (h.length > SERIES.linkSuffix.length && h.slice(-SERIES.linkSuffix.length) === SERIES.linkSuffix) return 'link';
    if (h.length > SERIES.movedSuffix.length && h.slice(-SERIES.movedSuffix.length) === SERIES.movedSuffix) return 'moved';
    return null;
  };

  // 画面の一覧（tools/shot.mjs と e2e が読む）
  var SCREENS = ['title', 'play', 'result'];
  // 見本：開くたびに同じ見た目になる状態（乱数は固定。時刻や終わらないアニメーションを入れない）
  // series：タイトルの見本でシリーズの見分けを上書きする値（ホスト名を見ない）
  var PRESETS = [
    { screen: 'title', preset: 'series-link', series: 'link' },
    { screen: 'title', preset: 'moved', series: 'moved' },
    { screen: 'play', preset: 'mid' },
    { screen: 'play', preset: 'last' },
    { screen: 'result', preset: 'clear' },
    { screen: 'result', preset: 'miss' },
  ];
  ui.listScreens = function () {
    return SCREENS.slice();
  };
  ui.listPresets = function () {
    return PRESETS.map(function (p) {
      return { screen: p.screen, preset: p.preset };
    });
  };

  var LONG_NAME = 'ドパドパ長太郎丸'; // ?name=long の見本の名前（8文字）
  var DEFAULT_SEED = 1; // 見本と ?screen= で開くときのシード（ゲームの数値ではない）

  // seriesKind：見本で上書きしたシリーズの見分け（undefined なら location.hostname で決める）
  var app = { state: null, events: [], screen: 'title', seriesKind: undefined };

  // ---- 道具 ----
  function el(tag, attrs, children) {
    var node = doc.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'text') node.textContent = v;
        else if (k === 'class') node.className = v;
        else if (k === 'onclick') node.addEventListener('click', v);
        else node.setAttribute(k, v === true ? '' : v);
      });
    }
    (children || []).forEach(function (c) {
      if (c) node.appendChild(typeof c === 'string' ? doc.createTextNode(c) : c);
    });
    return node;
  }

  function params() {
    try {
      return new globalThis.URLSearchParams(globalThis.location ? globalThis.location.search : '');
    } catch (e) {
      return new globalThis.URLSearchParams('');
    }
  }

  function nameFromParams() {
    return ui.params && ui.params.name === 'long' ? LONG_NAME : null;
  }

  // ---- 状態の作り方（エンジンを呼ぶだけ） ----
  function newGame(mode, seed) {
    var s = seed;
    if (s === null || s === undefined) s = Math.floor(Math.random() * 4294967296); // 本番の1回ごとのシード
    app.state = Dopa.engine.create({ seed: s, mode: mode, name: nameFromParams() || undefined });
    app.events = [];
  }

  function act(action) {
    var r = Dopa.engine.apply(app.state, action);
    app.state = r.state;
    app.events = r.events;
    return r;
  }

  function spinTimes(n) {
    for (var i = 0; i < n && app.state.phase === 'play'; i++) act({ type: 'spin' });
  }

  // 見本の状態を作る。result:clear と result:miss は、決まった範囲のシードから最初に当てはまるものを使う
  function loadPreset(screen, preset, seed) {
    var turns = Dopa.config.game.turns;
    for (var i = 0; i < PRESETS.length; i++) {
      if (PRESETS[i].screen === screen && PRESETS[i].preset === preset && PRESETS[i].series) {
        app.seriesKind = PRESETS[i].series;
        return true;
      }
    }
    if (screen === 'play' && preset === 'mid') {
      newGame('normal', seed);
      spinTimes(Math.floor(turns / 2));
      return true;
    }
    if (screen === 'play' && preset === 'last') {
      newGame('normal', seed);
      spinTimes(turns - 1);
      return true;
    }
    if (screen === 'result' && (preset === 'clear' || preset === 'miss')) {
      var want = preset === 'clear';
      for (var s = seed; s < seed + 200; s++) {
        newGame('normal', s);
        spinTimes(turns);
        if (app.state.cleared === want) return true;
      }
      return false;
    }
    return false;
  }

  // ---- 画面 ----
  function currentHostname() {
    try {
      return globalThis.location ? globalThis.location.hostname : '';
    } catch (e) {
      return '';
    }
  }

  // シリーズの案内の1行。null のときは要素を作らない（空の箱も置かない）
  function seriesNote() {
    var kind = app.seriesKind !== undefined ? app.seriesKind : ui.seriesLinkKind(currentHostname());
    if (kind === 'link') {
      return el('p', { class: 'series' }, [el('a', { href: SERIES.linkHref, 'data-series': 'link' }, [el('span', { 'data-nowrap': true, text: SERIES.linkText })])]);
    }
    if (kind === 'moved') return el('p', { class: 'series moved', 'data-series': 'moved' }, movedParts(SERIES.movedText));
    return null;
  }

  // 案内の文を、ホスト名の形の部分（英数字・点・ハイフン）だけ折らない小箱に分ける（文言は SERIES のまま。textContent は変わらない）
  function movedParts(text) {
    var m = /[a-z0-9-]+(?:\.[a-z0-9-]+)+/i.exec(text);
    if (!m) return [text];
    return [text.slice(0, m.index), el('span', { class: 'host', text: m[0] }), text.slice(m.index + m[0].length)];
  }

  function renderTitle(root) {
    var saved = ui.store.loadRecords().records.length;
    root.appendChild(
      el('div', { class: 'screen title' }, [
        el('div', { class: 'title-head' }, [
          el('h1', { text: 'ドパ襷' }),
          el('p', { class: 'sub', text: '監督は、走れない。' }),
          el('p', { class: 'ver', text: 'ver ' + Dopa.config.version }),
        ]),
        el('p', { class: 'note', text: Dopa.config.game.turns + '回スピンして、総合 ' + Dopa.config.game.goalTotal + ' を目指す' }),
        el('p', { class: 'note', text: '名鑑 ' + saved + '人' }),
        seriesNote(),
        el('div', { class: 'actions' }, [
          el('button', { type: 'button', text: '接待ではじめる', onclick: function () { start('easy'); } }),
          el('button', { type: 'button', 'data-primary': true, class: 'primary', text: '通常ではじめる', onclick: function () { start('normal'); } }),
        ]),
      ]),
    );
  }

  function abilityRows(view) {
    return el(
      'ul',
      { class: 'abilities' },
      view.abilities.map(function (a) {
        var stopped = null;
        app.events.forEach(function (e) {
          if (e.type === 'reelStopped' && e.ability === a.key) stopped = e;
        });
        var tier = stopped ? Dopa.util.find(Dopa.config.reel.tiers, stopped.tier) : null;
        return el('li', { class: 'ability' }, [
          el('span', { class: 'label', 'data-nowrap': true, text: a.label }),
          el('span', { class: 'rank rank-' + a.rank, text: a.rank }),
          el('span', { class: 'value', text: String(a.value) }),
          el('span', { class: 'reel' + (stopped ? ' tier-' + stopped.tier : ''), 'data-nowrap': true, text: tier ? tier.label + (stopped.growth ? ' +' + stopped.growth : '') : '—' }),
        ]);
      }),
    );
  }

  function renderPlay(root) {
    var v = Dopa.engine.view(app.state);
    root.appendChild(
      el('div', { class: 'screen play' }, [
        el('div', { class: 'bar' }, [
          el('span', { class: 'name', 'data-name': 'clip', title: v.name, text: v.name }),
          el('span', { class: 'mode', 'data-nowrap': true, text: v.modeLabel }),
          el('span', { class: 'turn', 'data-nowrap': true, text: v.turn + ' / ' + v.turns }),
        ]),
        abilityRows(v),
        el('p', { class: 'total' }, [el('span', { text: '総合 ' }), el('strong', { text: v.total + '（' + v.totalRank + '）' }), el('span', { text: ' ／ 目標 ' + v.goalTotal })]),
        el('div', { class: 'actions' }, [
          el('button', { type: 'button', 'data-primary': true, class: 'primary', text: 'スピン（残り' + v.turnsLeft + '回）', onclick: onSpin }),
        ]),
      ]),
    );
  }

  function renderResult(root) {
    var v = Dopa.engine.view(app.state);
    var r = v.result || { cleared: false, total: v.total, totalRank: v.totalRank };
    root.appendChild(
      el('div', { class: 'screen result' }, [
        el('h2', { class: r.cleared ? 'win' : 'lose', text: r.cleared ? 'クリア！' : '目標に届かず' }),
        el('p', { class: 'player', 'data-name': '', text: v.name }),
        el('p', { class: 'total' }, [el('span', { text: '総合 ' }), el('strong', { text: r.total + '（' + r.totalRank + '）' }), el('span', { text: ' ／ 目標 ' + v.goalTotal })]),
        abilityRows({ abilities: v.abilities }),
        el('p', { class: 'note', text: r.cleared ? '名鑑に残ります' : '名鑑には残りません' }),
        el('div', { class: 'actions' }, [
          el('button', { type: 'button', text: 'タイトルへ', onclick: function () { finish(); show('title'); } }),
          el('button', { type: 'button', 'data-primary': true, class: 'primary', text: 'もう一度', onclick: function () { var m = app.state.mode; finish(); start(m); } }),
        ]),
      ]),
    );
  }

  var RENDER = { title: renderTitle, play: renderPlay, result: renderResult };

  // ---- 操作 ----
  function start(mode) {
    newGame(mode, null);
    show('play');
  }

  function onSpin() {
    act({ type: 'spin' });
    show(app.state.phase === 'result' ? 'result' : 'play');
  }

  function finish() {
    if (!app.state || app.state.finished) return;
    act({ type: 'finish' });
    ui.store.addRecord(Dopa.save.toRecord(app.state));
  }

  function show(screen) {
    app.screen = screen;
    var root = doc.getElementById('app');
    root.textContent = '';
    root.setAttribute('data-screen', screen);
    root.removeAttribute('data-screen-unknown');
    RENDER[screen](root);
  }

  // ---- 起動 ----
  function render() {
    if (!doc) return;
    var root = doc.getElementById('app');
    if (!root) return;
    var html = doc.documentElement;
    var q = params();
    ui.params = { screen: q.get('screen'), preset: q.get('preset'), seed: q.get('seed'), name: q.get('name'), selftest: q.has('selftest') };
    if (q.has('seed') || q.has('screen') || q.has('preset') || q.has('selftest')) ui.store.disable();

    var want = ui.params.screen || 'title';
    var known = SCREENS.indexOf(want) >= 0;
    var screen = known ? want : 'title';
    var seed = ui.params.seed !== null && ui.params.seed !== '' ? Number(ui.params.seed) : DEFAULT_SEED;
    if (!Number.isFinite(seed)) seed = DEFAULT_SEED;

    var failure = null;
    try {
      if (ui.params.preset) {
        if (!loadPreset(screen, ui.params.preset, seed)) throw new Error('知らない見本: ' + screen + ':' + ui.params.preset);
        html.setAttribute('data-preset', ui.params.preset);
      } else if (screen === 'play') {
        newGame('normal', seed);
      } else if (screen === 'result') {
        newGame('normal', seed);
        spinTimes(Dopa.config.game.turns);
      }
      show(screen);
      if (!known) root.setAttribute('data-screen-unknown', want);
      html.setAttribute('data-ready', '1');
    } catch (e) {
      html.setAttribute('data-ready', 'error');
      html.setAttribute('data-error', String(e && e.message ? e.message : e));
      failure = e;
    }
    // 画面の描画で例外が出ても自己テストは走らせ、結果を DOM に残す（src/ui/selftest.js。検査用の1枚にだけ入る）
    if (ui.params.selftest && typeof ui.runSelfTest === 'function') ui.runSelfTest();
    if (failure) throw failure;
  }

  ui.render = render;
  ui.show = show;
  ui.app = app;

  if (doc) {
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', render, { once: true });
    else render();
  }
})();
