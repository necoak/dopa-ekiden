// 大学を決める画面（docs/api.md 4節「エンジンの外の画面」）。
// local：{ mode, seed, name, color, tries: 「おまかせ」を試した回数 }
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var el = ui.el;
  var parts = ui.parts;

  // 開いたときの状態。おまかせの名前と色を入れておく（1タップで進める）
  function openWith(mode, seed) {
    var school = Dopa.engine.suggestSchool(seed);
    return { mode: mode, seed: seed, name: ui.longName.on() ? ui.longName.school : school.name, color: school.color, tries: 0 };
  }

  ui.toSchool = function (mode) {
    ui.show('school', openWith(mode, ui.newSeed()));
  };

  // 大学名の入力を終わらせる（キーボードをしまい、変換の途中の文字を決める）。描き直すと入力欄が作り直されるので、その前に呼ぶ
  function endTyping() {
    var active = document.activeElement;
    if (active && active.getAttribute('data-key') === 'name') active.blur();
  }

  // 別のシードのおまかせ。押したのに変わらないと迷うので、名前も色も違うものが出るまで進める
  var MAX_TRIES = 200; // 止まらなくなるのを防ぐだけの上限
  function suggestAnother(local) {
    endTyping();
    var next = null;
    for (var i = 0; i < MAX_TRIES; i++) {
      local.tries += 1;
      next = Dopa.engine.suggestSchool(local.seed + local.tries);
      if (next.name !== local.name && next.color !== local.color) break;
    }
    local.name = next.name;
    local.color = next.color;
    ui.redraw();
  }

  // 文字数の上限で切る（字の数え方はエンジンと同じ、見た目の1文字ずつ）
  function clip(text) {
    return Array.from(text).slice(0, Dopa.config.school.nameMaxLength).join('');
  }

  function nameField(local) {
    // かな漢字の変換の途中では、入力欄の文字に触らない（変換が切れるため）。終わったところで切る
    function read(e) {
      var name = clip(e.target.value);
      if (!e.isComposing && name !== e.target.value) e.target.value = name;
      local.name = name;
    }
    return el('div', { class: 'name-field' }, [
      parts.sash(local.color),
      el('input', {
        type: 'text',
        'data-key': 'name',
        'data-name': true,
        'aria-label': '大学名',
        placeholder: '空ならおまかせ',
        autocomplete: 'off',
        autocapitalize: 'off',
        spellcheck: 'false',
        enterkeyhint: 'done',
        value: local.name,
        oninput: read,
        oncompositionend: read,
        onkeydown: function (e) { if (e.key === 'Enter' && !e.isComposing) e.target.blur(); }, // キーボードをしまう
      }),
    ]);
  }

  function colorChoices(local) {
    return parts.choices({
      group: 'color',
      label: '襷の色',
      value: local.color,
      options: Dopa.config.school.colors.map(function (c) {
        return { key: c.key, label: c.label, face: parts.sash(c.key) };
      }),
      onchange: function (key) {
        endTyping();
        local.color = key;
        ui.redraw();
      },
    });
  }

  ui.registerScreen('school', {
    render: function (local) {
      var mode = Dopa.config.modes.filter(function (m) { return m.key === local.mode; })[0];
      return parts.screen({
        name: 'school',
        head: parts.head({
          title: '大学を決める',
          onback: ui.toTitle,
          side: el('span', { class: 'tag', 'data-nowrap': true, text: mode.label }),
        }),
        body: [
          parts.card('大学名（' + Dopa.config.school.nameMaxLength + '文字まで）', [nameField(local)]),
          parts.card('襷の色', [colorChoices(local)]),
        ],
        foot: [
          parts.button({ label: 'おまかせ', onclick: function () { suggestAnother(local); } }),
          parts.button({
            label: 'この大学ではじめる',
            primary: true,
            onclick: function () {
              endTyping();
              ui.create({ seed: local.seed, mode: local.mode, school: { name: local.name, color: local.color } }); // 空の名前はエンジンがおまかせにする
              ui.showState();
            },
          }),
        ],
      });
    },
    open: function (seed) { return openWith(Dopa.config.modes[0].key, seed); },
    presets: [
      {
        // いちばん長い大学名と、白の襷
        preset: 'long',
        open: function (seed) {
          return Object.assign(openWith(Dopa.config.modes[0].key, seed), { name: ui.longName.school, color: 'white' });
        },
      },
    ],
  });
})();
