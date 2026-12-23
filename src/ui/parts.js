// 共通の部品（画面の枠、見出し、ボタン、札、知らせ、襷の色、1つを選ぶ札）。見た目は src/styles/parts.css。
// どれも要素を返すだけで、状態を持たない。押したときの処理は画面から渡す。
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});
  var el = ui.el;
  var parts = {};

  // 画面の枠：{ name, head, body: [要素], foot: [要素], scroll: 縦に長い画面 }。
  // foot は下に貼り付く（縦に長い画面でも、主ボタンがいつも見える）。最後の要素を主ボタンにする（V1）
  parts.screen = function (o) {
    return el('div', { class: 'screen ' + o.name, 'data-allow-scroll': !!o.scroll }, [
      o.head || null,
      el('div', { class: 'body' }, o.body),
      el('div', { class: 'foot' }, o.foot),
    ]);
  };

  // 見出しの帯：{ title, onback（あれば左に「もどる」）, side（右に置く要素）}
  parts.head = function (o) {
    return el('div', { class: 'head' }, [
      o.onback ? el('button', { type: 'button', class: 'back', 'data-key': 'back', text: 'もどる', onclick: o.onback }) : null,
      el('h1', { 'data-nowrap': true, text: o.title }),
      o.side || null,
    ]);
  };

  // 文を「。」のあとで分ける。つなぐと元の文字のまま
  function sentences(text) {
    return text.match(/[^。]+。?/g);
  }

  // 「。」のあとに、折ってよい印（wbr）を入れる。word-break: keep-all のとき、WebKit は印がないと「。」のあとで折れない
  function breakable(text) {
    return sentences(text).reduce(function (list, s) {
      return list.concat(list.length ? el('wbr') : null, s);
    }, []);
  }

  // 途中で折りたくない区切りごとの小箱（幅が足りないとき、区切りの所で折れる）。つなぐと元の文字のまま
  parts.phrases = function (list) {
    return list.map(function (t) { return el('span', { class: 'phrase', text: t }); });
  };

  // 主ボタンと2回押しのボタンの押したとき：連打よけの間は何もしない（src/ui/flow.js の ui.tapGuard）。
  // 2回押しのボタンは、押すたびに数え直す（1回目のすぐあとの2回目を受け付けない）
  function guarded(o) {
    if (!o.onclick || !(o.primary || o.confirm)) return o.onclick;
    return function (event) {
      if (ui.tapGuard.blocks(event)) return;
      o.onclick(event);
      if (o.confirm) ui.tapGuard.start();
    };
  }

  // ボタン：{ label（文字か、parts.phrases）, onclick, primary, confirm, disabled, resting, pressed, key, note }
  // primary：その画面の主ボタン（1画面に1つ）。confirm：2回押しの目印。pressed：選んでいるか（true / false。ふつうのボタンは渡さない）
  // resting：演出のあいだだけ、選べない見た目にする（disabled だと、そこを押しても演出を飛ばせない）
  // key：描き直しても、同じ key のボタンにフォーカスを戻す。note：ボタンの外（上）に置く一言（文字か、要素の配列）
  parts.button = function (o) {
    var noteId = o.note ? 'note-' + (o.key || o.label) : null;
    var button = el('button', {
      type: 'button',
      class: o.primary ? 'btn primary' : 'btn',
      'data-primary': !!o.primary,
      'data-confirm': !!o.confirm,
      'data-key': o.key || o.label,
      'aria-pressed': o.pressed === undefined ? null : String(o.pressed),
      'aria-describedby': noteId,
      'aria-disabled': o.resting ? 'true' : null,
      disabled: !!o.disabled,
      onclick: guarded(o),
    }, [].concat(o.label));
    if (!o.note) return button;
    return el('div', { class: 'action' }, [el('p', { class: 'note', id: noteId }, typeof o.note === 'string' ? breakable(o.note) : o.note), button]);
  };

  // 白い札：見出しと中身
  parts.card = function (title, children) {
    return el('section', { class: 'card' }, [title ? el('h2', { text: title }) : null].concat(children));
  };

  // 知らせ：文の切れ目（。）でだけ折れやすくする。文字は渡したまま
  parts.notice = function (text) {
    return el('p', { class: 'notice', role: 'status' }, parts.phrases(sentences(text)));
  };

  // 襷の色の見本。color は config.school.colors の key。実際の色は CSS（base.css の [data-sash]）が持つ
  parts.sash = function (color) {
    return el('span', { class: 'sash', 'data-sash': color, 'aria-hidden': 'true' });
  };

  // 1つを選ぶ札：{ group, label（まとまりの名前）, value, options: [{ key, label, face: 要素 }], onchange(key), look, resting }
  // look：'tabs' なら、横1列の低い札（選んでいる札の下に、そのまま説明の帯を置く）
  // 選んでいる札は、太い枠と右下の印で分かる（色だけに頼らない）。resting：演出のあいだだけ、選べない見た目にする（parts.button と同じ）
  parts.choices = function (o) {
    return el('div', { class: o.look ? 'choices ' + o.look : 'choices', role: 'radiogroup', 'aria-label': o.label }, o.options.map(function (opt) {
      return el('label', { class: 'choice' }, [
        el('input', {
          type: 'radio',
          name: o.group,
          value: opt.key,
          checked: opt.key === o.value,
          'data-key': o.group + '-' + opt.key,
          'aria-disabled': o.resting ? 'true' : null,
          onchange: function () { o.onchange(opt.key); },
        }),
        el('span', { class: 'face' }, [opt.face || null, el('span', { 'data-nowrap': true, text: opt.label })]),
      ]);
    }));
  };

  ui.parts = parts;
})();
