// 仮の画面。まだ画面のない局面で出て、「進む」で通り過ぎる（docs/backlog.md「仮の play からの乗り換え方」）。T-205 で消す。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;

  ui.registerScreen('play', {
    render: function () {
      return ui.parts.screen({
        name: 'play',
        body: [ui.el('p', { class: 'note', text: '作りかけの仮の画面です' })],
        foot: [
          // 何も選ばずに進むときの操作（actions の先頭）を渡す
          ui.parts.button({ label: '進む', primary: true, onclick: function () { ui.act(Dopa.engine.actions(ui.app.state)[0]); } }),
        ],
      });
    },
    open: function (seed) {
      ui.create({ seed: seed, mode: Dopa.config.modes[0].key, school: Dopa.engine.suggestSchool(seed) });
    },
  });
})();
