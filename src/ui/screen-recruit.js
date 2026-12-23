// 勧誘の画面（局面 recruit）。去年の並びで空く区間、伸び方の説明、候補6人の札、いまの部員9人。
// 毎年の春に保存した直後の画面なので、ここにだけ「タイトルへ」を置く（docs/backlog.md M3-2）。保存できなかったら、上で知らせる。
// local：{ picks: [選んだ候補の番号], open: { 能力を開いた部員の id: true } }
// 候補の札は、名前・型（高い能力を添える）・伸び方・総合の4つだけ。総合だけが目立たないように、型と伸び方も同じ大きさと太さで見せる。
// 並びは candidates の順のまま（総合の順にすると「上から3人」で済む）。どれがよいかの判定は出さない（docs/backlog.md T-606）
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var el = ui.el;
  var parts = ui.parts;

  // 押すと選び、もう一度押すと外れる。人数がそろっていたら、ほかを押しても変わらない
  function toggle(local, picks, index, max) {
    var on = picks.indexOf(index) >= 0;
    if (!on && picks.length >= max) return;
    local.picks = on ? picks.filter(function (i) { return i !== index; }) : picks.concat(index);
    ui.redraw();
  }

  function candidate(c, picked, onclick) {
    return el('button', { type: 'button', class: 'candidate', 'data-key': 'candidate-' + c.index, 'aria-pressed': String(picked), onclick: onclick }, [
      el('span', { class: 'mark', 'aria-hidden': 'true' }),
      el('span', { class: 'candidate-name', 'data-name': true, text: c.name }),
      parts.pace(c.pace),
      parts.rank(c.rank, c.total),
      el('span', { class: 'candidate-type', 'data-nowrap': true }, [
        el('strong', { text: c.type.label }),
        el('span', { class: 'candidate-abilities', text: inParens(c.type.abilities) }),
      ]),
    ]);
  }

  // 「（スピード・スタミナ）」
  function inParens(abilities) {
    return '（' + abilities.map(function (a) { return a.label; }).join('・') + '）';
  }

  // 「空く区間：4区（山）・7区（スタミナ）」。入りきらないときは、区間の切れ目で折れる。list：view.recruit.openings（なければ、行を出さない）
  function openings(list) {
    if (!list || !list.length) return null;
    return el('p', { class: 'openings' }, [el('span', { 'data-nowrap': true, text: '空く区間：' })].concat(list.map(function (o, i) {
      return el('span', { 'data-nowrap': true }, [el('strong', { text: o.name }), inParens(o.abilities) + (i < list.length - 1 ? '・' : '')]);
    })));
  }

  // 伸び方の説明：候補にいる伸び方を1行ずつ。文は view の note のまま。並べる順だけをここで決める
  var PACES = ['early', 'normal', 'late'];
  function paceNotes(candidates) {
    var by = {};
    candidates.forEach(function (c) { by[c.pace.key] = c.pace; });
    return el('ul', { class: 'pace-notes' }, PACES.filter(function (k) { return by[k]; }).map(function (k) {
      return el('li', {}, [parts.pace(by[k]), el('span', { class: 'pace-note', 'data-nowrap': true, text: by[k].note })]);
    }));
  }

  var UNSAVED_TEXT = 'この端末では保存できません。遊べますが、閉じると消えます';
  var SAVED_TEXT = ['この年の春まで保存しました。', '途中で閉じても、ここから続けられます'];

  var FIRST_SPRING = { what: '1年目の春', seed: 1, until: function (v) { return v.phase === 'recruit'; } };

  ui.registerScreen('recruit', {
    render: function (local) {
      var view = ui.view();
      var max = view.recruit.pick;
      var picks = local.picks || [];
      var open = local.open || {};
      var left = max - picks.length;
      return parts.screen({
        name: 'recruit',
        scroll: true,
        head: parts.hud(view),
        body: [
          ui.app.unsaved ? parts.notice(UNSAVED_TEXT) : null,
          el('div', { class: 'lead' }, [
            el('h2', { text: '新しい部員を' + max + '人選ぶ' }),
            openings(view.recruit.openings),
            paceNotes(view.recruit.candidates),
          ]),
          el('div', { class: 'candidate-cols', 'aria-hidden': 'true' }, ['名前と型', '伸び方', '総合'].map(function (t) { return el('span', { text: t }); })),
          el('div', { class: left ? 'candidates' : 'candidates full' }, view.recruit.candidates.map(function (c) {
            return candidate(c, picks.indexOf(c.index) >= 0, function () { toggle(local, picks, c.index, max); });
          })),
          parts.card('いまの部員（' + view.members.length + '人）', [
            parts.members({
              members: view.members,
              open: open,
              ontoggle: function (id) {
                local.open = Object.assign({}, open);
                local.open[id] = !open[id];
                ui.redraw();
              },
            }),
          ]),
          parts.button({ label: 'タイトルへ', key: 'title', note: ui.app.unsaved ? null : parts.phrases(SAVED_TEXT), onclick: function () { ui.toTitle(); } }),
        ],
        foot: [
          parts.button({
            label: left ? 'あと' + left + '人選ぶ' : 'この' + max + '人を迎える',
            key: 'go',
            primary: true,
            disabled: left > 0,
            onclick: function () { ui.act({ type: 'recruit', picks: picks }); },
          }),
        ],
      });
    },
    sample: FIRST_SPRING,
    presets: [
      {
        preset: 'picked',
        sample: FIRST_SPRING,
        open: function () { return { picks: [0, 2, 5] }; },
      },
      {
        // 卒業した4年生が、去年の正月に全員走っていた（「空く区間」がいちばん多い）
        preset: 'openings',
        sample: {
          what: '卒業した4年生が全員走っていた、翌年の春', seed: 1, until: function (v) { return v.phase === 'recruit' && v.year > 1; },
          want: function (v) { return !!v.recruit.openings && v.recruit.openings.length === v.recruit.pick; }, // 1学年の人数＝選ぶ人数
        },
      },
      {
        preset: 'warned',
        sample: {
          what: '前の年に予選会で落ちた2年目', seed: 1, until: function (v) { return v.phase === 'recruit' && v.year === 2; },
          want: function (v) { return !v.history[0].qualifier.passed; },
        },
      },
      {
        // 下まで送り、部員1人の能力を開いた
        preset: 'members',
        sample: FIRST_SPRING,
        open: function () {
          var open = {};
          open[ui.view().members[4].id] = true;
          return { open: open };
        },
        after: function () { globalThis.scrollTo(0, document.documentElement.scrollHeight); },
      },
      {
        // 保存に失敗した
        preset: 'unsaved',
        sample: FIRST_SPRING,
        open: function () { ui.app.unsaved = true; },
      },
    ],
  });
})();
