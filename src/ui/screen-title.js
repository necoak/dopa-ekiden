// タイトル（docs/api.md 4節「エンジンの外の画面」、9節「タイトルのシリーズの案内」）。
// 続き（ui.app.run）があるときは「続きから」が主ボタンで、はじめるのは2回押し。
// local：{ broken: 開いたとき、保存の一部が読めなかった（D-019）, confirm: 1回目を押したモードの key, series: 見本でシリーズの見分けを上書きする値 }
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

  var CONFIRM_TEXT = 'はじめると、いまの続きは消えます';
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

  // モードごとの「はじめる」。続きがなければ、先頭のモード（通常）が主ボタンで、いちばん下。
  // 続きがあれば2回押し：1回目で文言が変わり、2回目で進む。もう片方を押すと、そちらの1回目になる
  function startButtons(local, run) {
    return Dopa.config.modes.map(function (mode, i) {
      var first = run && local.confirm !== mode.key;
      return parts.button({
        label: run && !first ? parts.phrases(['もう一度押して', 'はじめる']) : mode.label + 'ではじめる',
        key: mode.key,
        note: run ? parts.phrases(mode.note.match(/[^、]+、?/g)) : mode.note,
        primary: !run && i === 0,
        confirm: !!run,
        onclick: function () {
          if (!first) return ui.toSchool(mode.key);
          local.confirm = mode.key;
          ui.redraw();
        },
      });
    }).reverse();
  }

  // 「続きから」と、どの契約の続きか
  function resumeButton(run) {
    var facts = [run.year + '年目の春', run.mode.label].concat(run.exempt ? 'シード権あり' : []);
    return parts.button({
      label: '続きから',
      key: 'resume',
      note: [
        el('span', { class: 'run-school' }, [parts.sash(run.school.color), el('span', { 'data-name': true, text: run.school.name })]),
        el('span', { 'data-nowrap': true, text: facts.join('・') }),
      ],
      primary: true,
      onclick: function () { ui.resume(); },
    });
  }

  // 名門度と、名鑑と記録（records）へのボタン。契約を1回でも終えるまでは、どちらも出さない
  function career(kept) {
    return el('div', { class: 'career' }, [
      el('p', { class: 'prestige' }, [
        el('strong', { 'data-nowrap': true, text: '評判 ' + kept.prestige }),
        el('span', { 'data-nowrap': true, text: '高いほど、強い新入生と多い予算' }),
      ]),
      parts.button({ label: '名鑑と記録', key: 'records', onclick: function () { ui.show('records'); } }),
    ]);
  }

  // 見本：シード権のある2年目の春の続き（契約はまだ終えていない）
  var SECOND_SPRING = {
    what: 'シード権のある2年目の春', seed: 4, until: function (v) { return v.phase === 'recruit' && v.year === 2; },
    want: function (v) { return v.exempt; },
  };
  // 見本は、契約の画面を離れたあと
  function leave() {
    ui.app.state = null;
  }

  ui.registerScreen('title', {
    render: function (local) {
      var run = ui.runView();
      var kept = ui.profileView();
      return parts.screen({
        name: 'title' + (run ? ' has-run' : '') + (kept.contracts ? ' has-career' : ''),
        head: el('div', { class: 'title-head' }, [
          el('h1', { text: 'ドパ襷' }),
          el('p', { class: 'sub', text: '監督は、走れない。' }),
          el('p', { class: 'ver', text: 'ver ' + Dopa.config.version }),
        ]),
        body: [
          local.broken ? parts.notice(BROKEN_TEXT) : null,
          kept.contracts ? career(kept) : null,
          seriesNote(local),
          local.confirm ? parts.notice(CONFIRM_TEXT) : null,
        ],
        foot: run ? [el('div', { class: 'starts' }, startButtons(local, run)), resumeButton(run)] : startButtons(local, run),
      });
    },
    // 開いた直後だけの知らせ（broken）。ほかの画面から戻ったときは、ここを通らない
    open: function () { return { broken: ui.restore() }; },
    presets: [
      { preset: 'series-link', open: function () { return { series: 'link' }; } },
      { preset: 'moved', open: function () { return { series: 'moved' }; } },
      { preset: 'broken', open: function () { return { broken: true }; } },
      { preset: 'continue', sample: SECOND_SPRING, open: leave },
      {
        // 「通常ではじめる」を1回押した
        preset: 'confirm',
        sample: SECOND_SPRING,
        open: function () {
          leave();
          return { confirm: Dopa.config.modes[0].key };
        },
      },
      {
        preset: 'returning',
        sample: { what: '契約を2回終えて名門度があり、続きはない', seeds: [8, 48], want: function (v, before, kept) { return kept.prestige > 0; } },
        open: leave,
      },
      {
        // 文字がいちばん多い：知らせ、名門度、いちばん長い大学名の続き
        preset: 'full',
        sample: {
          what: '契約を10回終えて名門度が2桁以上、シード権のある3年目の春の続き', seeds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
          school: { name: ui.longName.school, color: 'white' },
          until: function (v) { return v.phase === 'recruit' && v.year === 3; },
          want: function (v, before, kept) { return v.exempt && kept.prestige >= 10; },
        },
        open: function () {
          leave();
          return { broken: true };
        },
      },
    ],
  });
})();
