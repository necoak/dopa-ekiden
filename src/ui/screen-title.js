// タイトル（docs/api.md 4節「エンジンの外の画面」、9節「タイトルのシリーズの案内」）。
// local：{ broken: 保存の一部が読めなかった（D-019。つなぐのは T-301）, series: 見本でシリーズの見分けを上書きする値 }
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var el = ui.el;
  var parts = ui.parts;

  // シリーズの案内（S-09）。文言と見分けの文字はここにだけ書く。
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

  var BROKEN_TEXT = '前の記録の一部が読めませんでした。読めた分だけ残しています';

  // 純粋な関数：ホスト名 → 'link' / 'moved' / null（終わりが一致するときだけ。pages.dev そのものや xpages.dev は null）
  ui.seriesLinkKind = function (hostname) {
    var h = typeof hostname === 'string' ? hostname.toLowerCase() : '';
    if (h.length > SERIES.linkSuffix.length && h.slice(-SERIES.linkSuffix.length) === SERIES.linkSuffix) return 'link';
    if (h.length > SERIES.movedSuffix.length && h.slice(-SERIES.movedSuffix.length) === SERIES.movedSuffix) return 'moved';
    return null;
  };

  // シリーズの案内の1行。見分けが null のときは要素を作らない（空の箱も置かない）
  function seriesNote(local) {
    var kind = local.series || ui.seriesLinkKind(globalThis.location ? globalThis.location.hostname : '');
    if (kind === 'link') {
      return el('p', { class: 'series' }, [el('a', { href: SERIES.linkHref, 'data-series': 'link' }, [el('span', { 'data-nowrap': true, text: SERIES.linkText })])]);
    }
    if (kind === 'moved') return el('p', { class: 'series', 'data-series': 'moved' }, movedParts(SERIES.movedText));
    return null;
  }

  // 案内の文を、ホスト名の形の部分（英数字・点・ハイフン）だけ折らない小箱に、
  // そのあと（かっこの中）を途中で折れにくい小箱に分ける（文言は SERIES のまま。textContent は変わらない）
  function movedParts(text) {
    var m = /[a-z0-9-]+(?:\.[a-z0-9-]+)+/i.exec(text);
    if (!m) return [text];
    return [text.slice(0, m.index), el('span', { class: 'host', text: m[0] }), el('span', { class: 'phrase', text: text.slice(m.index + m[0].length) })];
  }

  // モードごとの「はじめる」。先頭のモード（通常）を主ボタンにして、いちばん下に置く
  function startButtons() {
    return Dopa.config.modes.map(function (mode, i) {
      return parts.button({
        label: mode.label + 'ではじめる',
        key: mode.key,
        note: mode.note,
        primary: i === 0,
        onclick: function () { ui.toSchool(mode.key); },
      });
    }).reverse();
  }

  ui.registerScreen('title', {
    render: function (local) {
      return parts.screen({
        name: 'title',
        head: el('div', { class: 'title-head' }, [
          el('h1', { text: 'ドパ襷' }),
          el('p', { class: 'sub', text: '監督は、走れない。' }),
          el('p', { class: 'ver', text: 'ver ' + Dopa.config.version }),
        ]),
        body: [local.broken ? parts.notice(BROKEN_TEXT) : null, seriesNote(local)],
        foot: startButtons(),
      });
    },
    presets: [
      { preset: 'series-link', open: function () { return { series: 'link' }; } },
      { preset: 'moved', open: function () { return { series: 'moved' }; } },
      { preset: 'broken', open: function () { return { broken: true }; } },
    ],
  });
})();
