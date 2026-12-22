// ドパ襷の画面。いまは作りかけの仮のもの（タイトルとプレイだけ。docs/backlog.md「見本のゲームからの乗り換え方」）。
// エンジンが入れ替わっても直さずに動くように、使うのは Dopa.config.version と Dopa.engine の create・actions・apply だけにする。
// 局面の名前や数など、エンジンによって変わるものは文字で出さない。保存の読み書きもしない。M2 で本物の画面に作り替える。
// 画面と見本は Dopa.ui.listScreens()・listPresets() に登録する（docs/api.md 9節）。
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
  var SCREENS = ['title', 'play'];
  // 見本：開くたびに同じ見た目になる状態（乱数は固定。時刻や終わらないアニメーションを入れない）
  // series：タイトルの見本でシリーズの見分けを上書きする値（ホスト名を見ない）
  var PRESETS = [
    { screen: 'title', preset: 'series-link', series: 'link' },
    { screen: 'title', preset: 'moved', series: 'moved' },
  ];
  ui.listScreens = function () {
    return SCREENS.slice();
  };
  ui.listPresets = function () {
    return PRESETS.map(function (p) {
      return { screen: p.screen, preset: p.preset };
    });
  };

  var DEFAULT_SEED = 1; // ?screen= で開くときのシード（ゲームの数値ではない）

  // seriesKind：見本で上書きしたシリーズの見分け（undefined なら location.hostname で決める）
  var app = { state: null, screen: 'title', seriesKind: undefined };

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

  // ?seed= の値。なければ null（数でなければ既定のシード）
  function seedFromParams() {
    var raw = ui.params ? ui.params.seed : null;
    if (raw === null || raw === undefined || raw === '') return null;
    var n = Number(raw);
    return Number.isFinite(n) ? n : DEFAULT_SEED;
  }

  // 見本の状態を作る。いまの見本はタイトルのシリーズの案内だけ
  function loadPreset(screen, preset) {
    for (var i = 0; i < PRESETS.length; i++) {
      if (PRESETS[i].screen === screen && PRESETS[i].preset === preset) {
        app.seriesKind = PRESETS[i].series;
        return true;
      }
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
    root.appendChild(
      el('div', { class: 'screen title' }, [
        el('div', { class: 'title-head' }, [
          el('h1', { text: 'ドパ襷' }),
          el('p', { class: 'sub', text: '監督は、走れない。' }),
          el('p', { class: 'ver', text: 'ver ' + Dopa.config.version }),
        ]),
        seriesNote(),
        el('div', { class: 'actions' }, [
          el('button', { type: 'button', text: '接待ではじめる', onclick: function () { start('easy'); } }),
          el('button', { type: 'button', 'data-primary': true, class: 'primary', text: '通常ではじめる', onclick: function () { start('normal'); } }),
        ]),
      ]),
    );
  }

  function renderPlay(root) {
    root.appendChild(
      el('div', { class: 'screen play' }, [
        el('p', { class: 'note', text: '作りかけの仮の画面です' }),
        el('div', { class: 'actions' }, [
          el('button', { type: 'button', 'data-primary': true, class: 'primary', text: '進む', onclick: advance }),
        ]),
      ]),
    );
  }

  var RENDER = { title: renderTitle, play: renderPlay };

  // ---- 操作 ----
  function newGame(mode, seed) {
    app.state = Dopa.engine.create({ seed: seed, mode: mode });
  }

  function start(mode) {
    var seed = seedFromParams();
    newGame(mode, seed === null ? Math.floor(Math.random() * 4294967296) : seed); // 本番の1回ごとのシード
    show('play');
  }

  // 何も選ばずに進むときの操作（actions の先頭）を渡す。出せる操作がなくなったらタイトルに戻る
  function advance() {
    var actions = Dopa.engine.actions(app.state);
    if (actions.length) app.state = Dopa.engine.apply(app.state, actions[0]).state;
    show(Dopa.engine.actions(app.state).length ? 'play' : 'title');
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
    ui.params = { screen: q.get('screen'), preset: q.get('preset'), seed: q.get('seed'), selftest: q.has('selftest') };
    if (q.has('seed') || q.has('screen') || q.has('preset') || q.has('selftest')) ui.store.disable();

    var want = ui.params.screen || 'title';
    var known = SCREENS.indexOf(want) >= 0;
    var screen = known ? want : 'title';
    var seed = seedFromParams();

    var failure = null;
    try {
      if (ui.params.preset) {
        if (!loadPreset(screen, ui.params.preset)) throw new Error('知らない見本: ' + screen + ':' + ui.params.preset);
        html.setAttribute('data-preset', ui.params.preset);
      } else if (screen === 'play') {
        newGame('normal', seed === null ? DEFAULT_SEED : seed);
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
