// 詳細の板：1人の、大きな顔・能力・称号の全部と、趣味などのプロフィール（docs/api.md 11.8節）。どの画面からも、同じ板を開く。
//   ui.profile.open(id)    いまの画面の上に、下から出す。id は、部員か、勧誘の候補
//   ui.profile.close()     とじる（「とじる」・板の外・Esc（parts-choose.js）も、これ）。すぐ続けて押しても、後ろの主ボタンは効かない（連打よけ）
// 開いても閉じても、画面を描き直さず、エンジンの state も送った位置も動かさない。だから、選びかけは、そのまま残る。
// 開いているあいだだけ、ui.app.local.profile に id が入る。描き直しても出しておきたい画面は、描いたあとに ui.profile.attach(親, id) を呼ぶ。
// 板は、いつもの画面の前（親の最初の子）に置く：開いているあいだの主ボタンは「とじる」
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var el = ui.el;
  var parts = ui.parts;
  var profile = {};

  var FACE = 104;
  var opened = null; // 開いている板 { back: 要素, from: 開く前にフォーカスのあった要素 }

  // view の中の、その人（部員か候補）。いなければ null
  function find(view, id) {
    return view.members.concat(view.recruit ? view.recruit.candidates : []).filter(function (m) { return m.id === id; })[0] || null;
  }

  // 「名前。ひとこと」の、名前だけを濃くする
  function hobby(text) {
    var cut = text.indexOf('。');
    return el('p', {}, [el('strong', { text: text.slice(0, cut) }), ' ', el('small', { text: text.slice(cut + 1) })]);
  }

  // 去年の正月。last は view のまま。まだない（1年生・走らなかった年）なら null
  function lastYear(last) {
    if (!last) return null;
    return last.ran ? last.section.name + (last.rank ? '（区間' + last.rank + '位）' : '') : '控え';
  }

  function facts(m, about) {
    return [
      ['向く区間', parts.suits(m.sections)],
      ['去年', lastYear(m.last)],
      ['天候', m.like && m.like.label],
      ['称号', m.titles && (parts.titles(m.titles) || '—')],
      ['趣味', about.hobbies.map(hobby)],
      ['好物', about.food],
    ].reduce(function (list, f) {
      return f[1] ? list.concat(el('dt', { 'data-nowrap': true, text: f[0] }), el('dd', {}, [].concat(f[1]))) : list;
    }, []);
  }

  function build(view, m) {
    var about = Dopa.engine.profile(ui.app.state, m.id);
    var joined = !!m.abilities; // 候補は、能力がまだ分からない
    return el('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': m.name + 'の詳細' }, [
      el('div', { class: 'sheet-body scroll' }, [
        el('div', { class: 'sheet-top' }, [
          ui.face(m.face, FACE, joined ? view.school.color : null),
          el('div', {}, [
            el('p', { class: 'sheet-name' }, [el('span', { 'data-name': true, text: m.name })]),
            el('p', { class: 'sheet-line' }, [
              el('span', { 'data-nowrap': true, text: joined ? m.grade + '年' : '候補' }), parts.talent(m),
              el('span', { 'data-nowrap': true }, ['総合 ', parts.rank(m.rank, m.total)]),
            ]),
            el('p', { class: 'sheet-phrase', 'aria-label': '口ぐせ「' + about.phrase + '」', text: about.phrase }),
          ]),
        ]),
        joined ? el('div', { class: 'sheet-abilities' }, m.abilities.map(function (a) {
          return el('div', {}, [el('span', { 'data-nowrap': true, text: a.label }), parts.rank(a.rank, a.value)]);
        })) : null,
        el('dl', { class: 'sheet-facts' }, facts(m, about)),
      ]),
      el('div', { class: 'foot' }, [parts.button({ label: 'とじる', key: 'profile-close', primary: true, onclick: profile.close })]),
    ]);
  }

  // 後ろの画面を送らせない：板の中の送れる所のほかは、指でもホイールでも動かない
  function still(event) {
    var box = event.target.closest('.sheet-body');
    if (!box || box.scrollHeight <= box.clientHeight) event.preventDefault();
  }

  // parent の最初の子として板を置き、ほかの子は押せなくする。知らない id なら false
  profile.attach = function (parent, id) {
    var view = ui.view();
    var m = find(view, id);
    if (!m) return false;
    var back = el('div', {
      class: 'screen sheet-back',
      'aria-live': 'off', // 読み上げは、板の名前だけ（#app は、変わった所を全部読む）
      onclick: function (event) { if (event.target === back) profile.close(); },
      onwheel: still,
      ontouchmove: still,
    }, [build(view, m)]);
    Array.prototype.forEach.call(parent.children, function (n) { n.setAttribute('inert', ''); });
    parent.insertBefore(back, parent.firstChild);
    opened = { back: back, from: null };
    return true;
  };

  profile.open = function (id) {
    if (opened && opened.back.isConnected) profile.close();
    var from = document.activeElement;
    if (!profile.attach(document.getElementById('app'), id)) return;
    opened.from = from;
    ui.app.local.profile = id;
    opened.back.querySelector('[data-primary]').focus({ preventScroll: true });
  };

  profile.close = function () {
    if (!opened) return;
    var from = opened.from;
    var parent = opened.back.parentElement;
    opened.back.remove();
    opened = null;
    delete ui.app.local.profile;
    // 下から出す板（parts-choose.js）の上に開いていたなら、その下の画面は、押せないまま
    var below = parent && parent.querySelector('.sheet-back');
    if (parent) Array.prototype.forEach.call(parent.children, function (n) { if (!below || n === below) n.removeAttribute('inert'); });
    if (from && from.isConnected) from.focus({ preventScroll: true });
    ui.tapGuard.start(); // 「とじる」と、後ろの主ボタンは同じ場所にある
  };

  ui.profile = profile;
})();
