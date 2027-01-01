// 「1つずつ選ぶ」画面に共通の部品（D-076）。見た目は src/styles/parts-choose.css。
// 画面には、問いを1つずつ。3つの層を、見た目と場所で分ける：
//   ① 選ぶ：白いカード＋丸い印（parts.choose）。押すと何かが開くものは、右に「›」（parts.opener）か、下線の字（parts.link）。押せるものは、この3つと主ボタンだけ
//   ② 見る：囲みのない、灰色の字（parts.look）。押せない
//   ③ 変わる：主ボタンのすぐ上の、緑の帯（parts.change）。「選ぶと、何がどう変わるか」だけ。parts.screen の foot に、主ボタンの前に並べて渡す
// 色の意味：青＝選ぶ、緑＝変わる、黄＝おすすめ、赤＝困っていること。カードに出す数は、1枚に1つ（いまの問いに効く数）。ほかの数は、下から出す板（ui.sheet）に置く
//
//   parts.ask('6区に、だれを取る？', '1人目／3人')      問い。2つめは、右に置く灰色の字（なくてよい）
//   parts.choose({ group, label: 読み上げ, value: 選んでいる key, onchange(key), size, options: [Option] })
//     size：'big'（縦に積む。顔と、右に大きな数）| 'mini'（横に並ぶ小さいカード。3枚で1段）| 'card'（3枚並び。丸印が下）
//     Option ＝ { key, title, sub: 灰色の小さい字, bad: sub が困っていることか, best: おすすめか（小さいカードでは、上の縁に重なる札）, tag: { text, rare }（声の札のレア度など）,
//                say: 読み上げの名前に足す言葉（配列。レア度や、カードに出していない数）, figure: { label, value: 文字か要素 }（1枚に1つの数。big と card）, face: view の face, sash: 襷の色の key, onface(): 顔を押したとき（big だけ。詳細を開く） }
//     押す所は data-key="<group>-<key>" のラジオボタン。顔は data-key="face-<key>"
//     guard: true なら、連打よけの間（画面が替わってすぐ）は、選びも受け付けない（演出を飛ばす押しが、そのまま札に当たる画面）
//   parts.opener({ key, face, sash, title, sub, mark: sub の右の小さな印（要素）, value: 右の大きな字, flag: 上の縁に重なる札（「転倒 32%」）, own: 自分で替えたか（値が紫の札になる）, pressed, onclick, label: 読み上げ })   「›」の付いた小さいカード。parts.openers([…]) で2列に並べる
//   parts.link('全員の表で見る', key, onclick)            下線の字（押す所は44px）。parts.links([左, 右]) で両はしに
//   parts.look('おすすめを入れてある。このままでOK')      見るだけの字
//   parts.change({ lead: '雨森を取ると、来年の6区は', from: 前（文字か要素。なくてよい）, to: 後, note: 右の小さい字（文字か配列。1つ1行） })
//
// 下から出す板：画面の登録（ui.registerScreen）に sheet: function (local) → null | { title, body: [要素], foot: [要素]（「とじる」の上）, onclose } を足すと、
// render のあとに毎回呼ばれ、中身があれば画面の上に重なる（flow.js の draw）。板の外・「とじる」・Esc で onclose が呼ばれ、いつも連打よけが始まる（「とじる」と、後ろの主ボタンは同じ場所にある）。開け閉めは local に持って ui.redraw() する。
// 描き直しても、板の中の送った位置は残る（data-keep-scroll）
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var el = ui.el;
  var parts = ui.parts;

  function text(cls, t) {
    return el('span', { class: cls || null, 'data-nowrap': true, text: t });
  }

  parts.ask = function (question, side) {
    return el('div', { class: 'ask' }, [el('h2', { text: question }), side ? text('ask-side', side) : null]);
  };
  parts.look = function (t) {
    return el('p', { class: 'look', text: t });
  };
  parts.link = function (label, key, onclick) {
    return el('button', { type: 'button', class: 'link', 'data-key': key, onclick: onclick }, [text(null, label)]);
  };
  parts.links = function (list) {
    return el('div', { class: 'links' }, list.map(function (x) { return x || el('span'); }));
  };

  var FACE = 46;
  var SMALL_FACE = 34;
  parts.choose = function (o) {
    function option(opt) {
      var input = el('input', {
        type: 'radio', name: o.group, value: opt.key, checked: opt.key === o.value, 'data-key': o.group + '-' + opt.key,
        'aria-label': [opt.title, opt.sub].concat(opt.say || [], opt.best ? 'おすすめ' : []).filter(Boolean).join('、'),
        onclick: o.guard ? function (event) { if (ui.tapGuard.blocks(event)) event.preventDefault(); } : null, // 止めると、印も選びも、前のまま
        onchange: function () { o.onchange(opt.key); },
      });
      return el('div', { class: 'opt', 'data-person': opt.face ? opt.key : null }, [
        input,
        el('span', { class: 'opt-face' }, [
          el('i', { class: 'opt-dot', 'aria-hidden': 'true' }),
          opt.face ? ui.face(opt.face, FACE, opt.sash) : null,
          opt.tag || (o.size === 'card' && opt.best) ? el('span', { class: 'opt-tag', 'data-rare': opt.tag && opt.tag.rare, 'data-nowrap': true, text: opt.tag ? opt.tag.text : 'おすすめ' }) : null,
          el('span', { class: 'opt-words' }, [
            el('span', { class: 'opt-title', 'data-long': opt.title.length > 4 }, [el('span', { 'data-name': !!opt.face, 'data-nowrap': !opt.face, text: opt.title }), opt.best && o.size === 'big' ? text('opt-best', 'おすすめ') : null]),
            opt.sub ? el('span', { class: 'opt-sub', 'data-bad': !!opt.bad, 'data-nowrap': true, text: opt.sub }) : null,
          ]),
          opt.best && o.size === 'mini' ? text('opt-best', 'おすすめ') : null,
          opt.figure ? el('span', { class: 'opt-figure' }, [text('opt-label', opt.figure.label), el('strong', { 'data-nowrap': true }, [opt.figure.value])]) : null,
        ]),
        opt.onface ? el('button', { type: 'button', class: 'opt-who', 'data-key': 'face-' + opt.key, 'aria-label': opt.title + 'の詳細', onclick: opt.onface }) : null,
      ]);
    }
    return el('div', { class: 'choose', 'data-size': o.size, role: 'radiogroup', 'aria-label': o.label }, o.options.map(option));
  };

  parts.opener = function (o) {
    return el('button', { type: 'button', class: 'opener', 'data-key': o.key, 'data-own': !!o.own, 'aria-pressed': o.pressed === undefined ? null : String(!!o.pressed), 'aria-description': o.label || null, onclick: o.onclick }, [
      o.face ? ui.face(o.face, SMALL_FACE, o.sash) : null,
      el('span', { class: 'opt-words' }, [el('span', { class: 'opt-title', 'data-name': !!o.face, text: o.title }), o.sub || o.mark ? el('span', { class: 'opener-low' }, [o.sub ? el('span', { class: 'opt-sub', 'data-nowrap': true, text: o.sub }) : null, o.mark || null]) : null]),
      text('opener-value', o.value),
      el('i', { class: 'opener-more', 'aria-hidden': 'true' }),
      o.flag ? text('opener-flag', o.flag) : null,
    ]);
  };
  parts.openers = function (list) {
    return el('div', { class: 'openers' }, list);
  };

  parts.change = function (o) {
    return el('div', { class: 'change', role: 'status' }, [
      el('p', { class: 'change-lead', text: o.lead }),
      el('div', { class: 'change-row' }, [
        el('p', { class: 'change-main', 'data-nowrap': true }, [
          o.from ? el('span', { class: 'change-from' }, [o.from]) : null, o.from ? el('i', { text: '→' }) : null, el('strong', {}, [].concat(o.to)),
        ]),
        o.note && o.note.length ? el('p', { class: 'change-note' }, [].concat(o.note).map(function (t) { return text(null, t); })) : null,
      ]),
    ]);
  };

  // ---- 下から出す板 ----

  // Esc：いちばん上の板（選手の詳細の板も）の、外を押したのと同じ。フォーカスがどこにあっても効く。押し続けても、1枚だけ
  if (globalThis.addEventListener) {
    globalThis.addEventListener('keydown', function (event) {
      var top = event.key === 'Escape' && !event.repeat && document.querySelector('#app > .sheet-back');
      if (top) top.click();
    });
  }

  // 後ろの画面を送らせない：板の中の送れる所のほかは、指でもホイールでも動かない
  function still(event) {
    var box = event.target.closest('.sheet-body');
    if (!box || box.scrollHeight <= box.clientHeight) event.preventDefault();
  }
  ui.sheet = {
    // root の最初の子として板を置き、ほかの子は押せなくする（flow.js が呼ぶ）
    attach: function (root, o) {
      function close() {
        o.onclose();
        ui.tapGuard.start();
      }
      var back = el('div', {
        class: 'screen sheet-back',
        onclick: function (event) { if (event.target === back) close(); },
        onwheel: still,
        ontouchmove: still,
      }, [
        el('div', { class: 'sheet table-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': o.title }, [
          el('h2', { class: 'sheet-title', text: o.title }),
          el('div', { class: 'sheet-body scroll', 'data-keep-scroll': o.title }, o.body),
          el('div', { class: 'foot' }, (o.foot || []).concat(parts.button({ label: 'とじる', key: 'sheet-close', primary: true, onclick: close }))),
        ]),
      ]);
      Array.prototype.forEach.call(root.children, function (n) { n.setAttribute('inert', ''); });
      root.insertBefore(back, root.firstChild);
    },
  };
})();
