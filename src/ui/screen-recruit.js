// 勧誘の画面（局面 recruit）。候補6人の札と、いまの部員9人。
// local：{ picks: [選んだ候補の番号], open: { 能力を開いた部員の id: true } }
// 候補の能力と総合は view にない。★と言葉は「噂」と分かるように出す（docs/api.md 7節「見せてはいけない値」）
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
      el('span', { class: 'who' }, [
        el('span', { class: 'candidate-name', 'data-name': true, text: c.name }),
        el('span', { class: 'sub', 'data-nowrap': true, text: '得意 ' + c.specialty.label }),
      ]),
      el('span', { class: 'rumor' }, [
        parts.stars(c),
        el('span', { class: 'sub', 'data-nowrap': true, text: '噂は「' + c.starsLabel + '」' }),
      ]),
    ]);
  }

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
          el('div', { class: 'lead' }, [
            el('h2', { text: '新しい部員を' + max + '人選ぶ' }),
            el('p', { text: '★は噂。本当の力は、入部すると分かる' }),
          ]),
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
    open: function (seed) { ui.sample.phase('recruit', seed); },
    presets: [
      {
        preset: 'picked',
        open: function (seed) {
          ui.sample.phase('recruit', seed);
          return { picks: [0, 2, 5] };
        },
      },
      {
        // 前の年に予選会で落ちた
        preset: 'warned',
        open: function () { ui.sample.reach({ seed: 1, until: function (v) { return v.phase === 'recruit' && v.year === 2; } }); },
      },
      {
        // 下まで送り、部員1人の能力を開いた
        preset: 'members',
        open: function (seed) {
          ui.sample.phase('recruit', seed);
          var open = {};
          open[ui.view().members[4].id] = true;
          return { open: open };
        },
        after: function () { globalThis.scrollTo(0, document.documentElement.scrollHeight); },
      },
    ],
  });
})();
