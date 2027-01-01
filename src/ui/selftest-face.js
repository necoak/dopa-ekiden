// 顔（face.js）と詳細の板（screen-profile.js）を見るための画面 profile と、その自己テスト。
// 検査用の1枚 dist/index.test.html にだけ入る（遊ぶ画面からは行けない。本番の1枚には、この画面がない）。
// 見本なし：髪型12 × 髪の色6 の72通り。team：同じ部の12人を26pxで。open：部員の詳細（春。候補も並ぶ）。candidate：候補の詳細
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var kit = ui.selfTestKit;
  var el = ui.el;
  var parts = ui.parts;
  var P = Dopa.profiles.parts;
  var MAX_BYTES = 1536; // 1つの顔の大きさ（docs/backlog.md T-652 の1）

  function at(list, i) { return list[i % list.length]; }

  // 髪型が縦、髪の色が横。ほかの部品は、順にずらして、全部の種類が出るようにする
  function all() {
    var out = [];
    P.hair.forEach(function (hair, h) {
      P.color.forEach(function (color, c) {
        out.push({ hair: hair, color: color, brow: at(P.brow, h + c * 2), eye: at(P.eye, h * 5 + c), mouth: at(P.mouth, h + c * 5), extra: at(P.extra, h * 7 + c * 4) });
      });
    });
    return out;
  }

  // 1人の行。左はし（顔）を押すと、詳細
  function row(m, sash) {
    return el('div', { style: 'display:flex;align-items:center;gap:4px;min-width:0;font-size:13px' }, [
      el('button', { type: 'button', 'data-key': 'face-' + m.id, 'aria-label': m.name + 'の詳細', style: 'padding:0;border:0;background:none;line-height:0', onclick: function () { ui.profile.open(m.id); } }, [ui.face(m.face, 26, sash)]),
      el('span', { 'data-nowrap': true, text: ui.surname(m.name) }),
    ]);
  }
  function grid(columns, children) {
    return el('div', { style: 'display:grid;gap:5px 2px;justify-items:center;justify-content:space-between;grid-template-columns:repeat(' + columns + ',auto)' }, children);
  }

  function render(local) {
    var view = ui.app.state ? ui.view() : null;
    var page = el('div', {}, [parts.screen({
      name: 'profile', scroll: true, head: parts.head({ title: local.team ? '同じ部の12人と、候補' : '顔の72通り' }),
      body: local.team ? [
        parts.card('部員', [el('div', { style: 'display:grid;grid-template-columns:repeat(3,minmax(0,1fr))' }, view.members.map(function (m) { return row(m, view.school.color); }))]),
        view.recruit ? parts.card('候補', [el('div', { style: 'display:grid;grid-template-columns:repeat(3,minmax(0,1fr))' }, view.recruit.candidates.map(function (m) { return row(m); }))]) : null,
      ] : [grid(6, all().map(function (f, i) { return ui.face(f, 46, at(Dopa.config.school.colors, i).key); }))],
      foot: [parts.button({ label: 'タイトルへ', key: 'go', primary: true, onclick: function () { ui.toTitle(); } })],
    })]);
    if (local.profile) ui.profile.attach(page, local.profile);
    return page;
  }

  function everyone(view) { return view.members.concat(view.recruit ? view.recruit.candidates : []); }

  // 称号のいちばん多い部員
  function decorated() {
    return ui.view().members.reduce(function (best, m) { return m.titles.length > best.titles.length ? m : best; });
  }
  var SPRING = { what: '4年目の春で、称号が3つ以上の部員がいる', seed: 1, until: function (v) { return v.phase === 'recruit' && v.year === 4; }, want: function (v) { return v.members.some(function (m) { return m.titles.length >= 3; }); } };

  ui.registerScreen('profile', {
    render: render,
    presets: [
      { preset: 'team', sample: { what: '4年目の春の練習の前（12人）', seed: 1, until: function (v) { return v.phase === 'train' && v.year === 4; } }, open: function () { return { team: true }; } },
      { preset: 'open', sample: SPRING, open: function () { return { team: true, profile: decorated().id }; } },
      { preset: 'candidate', sample: SPRING, open: function () { return { team: true, profile: ui.view().recruit.candidates[0].id }; } },
    ],
  });

  function test(name, fn) {
    ui.registerSelfTest('顔と詳細：' + name, fn, { screen: 'profile' });
  }

  // 顔の絵を文字にしたもの（名前空間を除き、閉じる札も数える）
  function written(node) {
    return new XMLSerializer().serializeToString(node.querySelector('svg')).replace(/ xmlns="[^"]*"/g, '').replace(/\/>/g, '></path>');
  }
  function size(node) { return new Blob([written(node)]).size; }

  test('どの部品も描けて、どれも違う形。1つ 1.5KB 以内', function () {
    var base = { hair: P.hair[0], color: P.color[0], brow: P.brow[0], eye: P.eye[0], mouth: P.mouth[0], extra: P.extra[0] };
    var worst = 0;
    var bad = [];
    var big = Object.assign({}, base);
    Object.keys(P).forEach(function (part) {
      var seen = {};
      var most = -1;
      P[part].forEach(function (key) {
        var face = Object.assign({}, base);
        face[part] = key;
        var node = ui.face(face, 104, 'white');
        var html = part === 'color' ? key : written(node); // 色だけは、絵でなく CSS
        if (seen[html]) bad.push(part + ' の ' + key + ' が ' + seen[html] + ' と同じ');
        seen[html] = key;
        if (/undefined|NaN|null/.test(html)) bad.push(part + ' の ' + key + ' に、描けない値');
        if (size(node) > most) { most = size(node); big[part] = key; }
      });
    });
    worst = size(ui.face(big, 104, 'white')); // どの部品も、いちばん大きいもの
    if (worst > MAX_BYTES) bad.push('いちばん大きい顔が ' + worst + ' バイト（' + Object.keys(big).map(function (k) { return big[k]; }).join() + '）');
    return { ok: !bad.length, detail: bad.join(' / ') || 'いちばん大きい顔 ' + worst + ' バイト' };
  });

  // 開いている板の崩れ。違えば理由、合っていれば ''
  function sheetProblem(ctx, m) {
    var back = ctx.root.querySelector('.sheet-back');
    if (!back) return '板が出ない';
    var room = ui.usable();
    var sheet = back.querySelector('.sheet').getBoundingClientRect();
    var button = back.querySelector('[data-primary]');
    var r = button.getBoundingClientRect();
    var about = Dopa.engine.profile(ui.app.state, m.id);
    var said = kit.spoken(back);
    var missing = [m.name, about.food, about.phrase].concat(about.hobbies.map(function (h) { return h.split('。')[0]; }), m.titles ? m.titles.map(function (t) { return t.label; }) : [], (m.abilities || []).map(function (a) { return a.label + a.rank + ' ' + a.value; }), m.name + 'の詳細')
      .filter(function (t) { return said.indexOf(t) < 0; });
    if (missing.length) return '「' + missing.join('」「') + '」がない';
    if (sheet.top < room.top + 36) return '板の上に、押して閉じる所がない';
    if (r.top < room.top || r.bottom > room.bottom || !button.contains(document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2))) return '「とじる」が見えない';
    var box = back.querySelector('.sheet-body');
    if (box.getBoundingClientRect().bottom > r.top) return '中身が「とじる」に重なる';
    if (box.scrollWidth > box.clientWidth) return '中身が横にはみ出す';
    // 重なり：板の中の、字を持つ要素どうし
    var texts = Array.prototype.filter.call(back.querySelectorAll('.sheet-body *'), function (n) {
      return !n.closest('svg') && Array.prototype.some.call(n.childNodes, function (c) { return c.nodeType === 3 && c.nodeValue.trim(); });
    });
    var rects = texts.map(kit.inkRect);
    for (var i = 0; i < rects.length; i++) {
      for (var j = i + 1; j < rects.length; j++) {
        if (texts[i].contains(texts[j]) || texts[j].contains(texts[i]) || texts[i].closest('dd') && texts[i].closest('dd') === texts[j].closest('dd')) continue;
        if (Math.min(rects[i].right, rects[j].right) - Math.max(rects[i].left, rects[j].left) > 1 && Math.min(rects[i].bottom, rects[j].bottom) - Math.max(rects[i].top, rects[j].top) > 3) return '「' + texts[i].textContent + '」と「' + texts[j].textContent + '」が重なる';
      }
    }
    return ui.nowrapProblems(back).concat(ui.nameFitProblems(back))[0] || '';
  }

  // いちばん長い見本：称号の全部と、T-651 で view に入る、得意な天候と去年の区間（docs/api.md 11.5節の形）
  function longest(v) {
    v.members[0].abilities.forEach(function (a) { a.value = 100; a.rank = 'S'; });
    return Object.assign(v.members[0], { titles: kit.longTitles, like: { key: 'rain', label: '雨に強い', mark: '雨' }, last: { ran: true, section: { no: 3, name: '3区' }, rank: 12 } });
  }

  // 部員と候補の全員（いちばん長い見本も1人まぜる）
  test('だれの板も崩れず、いつも「とじる」が見える', kit.restoring(function (ctx) {
    if (!ui.app.state) return true;
    delete ui.app.local.profile;
    ui.redraw();
    var original = ui.view;
    var people = everyone(original());
    try {
      ui.view = function () { var v = original(); longest(v); return v; };
      for (var i = 0; i < people.length; i++) {
        ui.profile.open(people[i].id);
        var bad = sheetProblem(ctx, everyone(ui.view())[i]);
        if (bad) return people[i].name + '：' + bad;
        if (i === 0 && !/去年3区（区間12位）天候雨に強い/.test(ctx.root.querySelector('.sheet-facts').textContent)) return '去年か天候が出ない';
      }
    } finally {
      ui.view = original;
    }
    return { ok: true, detail: people.length + '人' };
  }));

  test('板の外・「とじる」・Esc で閉じる。画面も、送った位置も、選びかけも、state も動かない', kit.restoring(function (ctx) {
    if (!ui.app.state) return true;
    delete ui.app.local.profile;
    ui.app.local.picked = 2;
    ui.redraw();
    globalThis.scrollTo(0, 24);
    var y = globalThis.scrollY;
    var plain = ctx.root.cloneNode(true);
    var state = JSON.stringify(ui.app.state);
    var local = JSON.stringify(ui.app.local);
    var from = ctx.root.querySelector('[data-key^="face-"]');
    var ways = {
      '「とじる」': function (back) { back.querySelector('[data-primary]').click(); },
      '板の外': function (back) { back.click(); },
      Esc: function (back) { back.querySelector('[data-primary]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); },
    };
    for (var name in ways) {
      from.focus({ preventScroll: true });
      from.click();
      var back = ctx.root.querySelector('.sheet-back');
      if (!back) return '開かない';
      if (!ctx.root.lastElementChild.hasAttribute('inert')) return '後ろの画面が押せる';
      back.querySelector('.sheet-name').click();
      if (!back.isConnected) return '板の中を押したら閉じた';
      ways[name](back);
      if (!ctx.root.isEqualNode(plain)) return name + ' で閉じても、画面が元と違う';
      if (globalThis.scrollY !== y || JSON.stringify(ui.app.state) !== state || JSON.stringify(ui.app.local) !== local) return name + ' で、送った位置か、選びかけか、state が動いた';
      if (document.activeElement !== from) return name + ' で、フォーカスが戻らない';
    }
    ui.profile.open('m999');
    return ctx.root.isEqualNode(plain) || '知らない id で、何かが変わる';
  }));
})();
