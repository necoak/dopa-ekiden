// 名鑑と記録（docs/api.md 4節「エンジンの外の画面」）。上から、これまでのまとめ、区間の記録、卒業生の名鑑。
// 数と名前は、どれも ui.profileView() の値をそのまま出す（数え直さない）。何も書かない。
// local は使わない
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var el = ui.el;
  var parts = ui.parts;

  function text(cls, t) {
    return el('span', { class: cls || null, 'data-nowrap': true, text: t });
  }

  // ---- これまでのまとめ ----

  // 大きい数と、そのあとの小さい字
  function total(label, value, unit) {
    return el('div', { class: 'total' }, [
      text('total-label', label),
      el('p', { class: 'total-value', 'data-nowrap': true }, [el('strong', { text: String(value) }), unit]),
    ]);
  }

  function totals(kept) {
    return el('section', { class: 'totals' }, [
      total('名門度', kept.prestige, '（' + Dopa.config.prestige.range[1] + 'まで）'),
      kept.bestRank === null ? total('総合の最高順位', '—', null) : total('総合の最高順位', kept.bestRank, '位'),
      total('務めた契約', kept.contracts, '回'),
      total('優勝', kept.wins, '回'),
    ]);
  }

  // ---- 区間の記録 ----

  function sectionRow(s) {
    return el('li', { 'data-broken': !!s.holder }, [
      text('record-no', s.name),
      text('record-time', ui.time(s.time)),
      el('span', { class: 'record-by' }, s.holder
        ? [el('span', { class: 'record-name', 'data-name': true, text: s.holder.name }), el('span', { 'data-name': true, text: s.holder.school })]
        : [text('', '前からの大会記録')]),
    ]);
  }

  // ---- 卒業生の名鑑 ----

  // どの大学の、どのモードの卒業生か（先頭のモード＝通常は、何も添えない）
  function from(m) {
    var mode = Dopa.config.modes.filter(function (x, i) { return i > 0 && x.key === m.mode; })[0];
    return el('p', { class: 'alumnus-from' }, [
      parts.sash(m.school.color),
      el('span', { 'data-name': true, text: m.school.name }),
      mode ? text('mode-mark', mode.label) : null,
    ]);
  }

  function alumni(kept) {
    return parts.card('卒業生の名鑑（' + kept.alumni.length + '人）', [
      el('p', { class: 'alumni-max' }, parts.phrases([kept.alumniMax + '人まで。', '超えると古い順に消える'])),
      kept.alumni.length
        ? el('ul', { class: 'grads' }, kept.alumni.map(function (m) { return parts.alumnus(m, from(m)); }))
        : parts.noAlumni(),
    ]);
  }

  // まとめのすぐ下に置く、名鑑へ送るボタン（開いた直後に、下に名鑑が続くと分かるように）。1人もいなければ出さない
  function jump(kept, target) {
    if (!kept.alumni.length) return null;
    return parts.button({ label: '卒業生の名鑑（' + kept.alumni.length + '人）を見る', key: 'alumni', onclick: function () { target.scrollIntoView(); } });
  }

  // 契約を続けて終えたあと
  function after(seeds) {
    ui.sample.career(seeds);
    ui.app.state = null;
  }

  ui.registerScreen('records', {
    render: function () {
      var kept = ui.profileView();
      var list = alumni(kept);
      return parts.screen({
        name: 'records',
        scroll: true,
        head: parts.head({ title: '名鑑と記録' }),
        body: [
          totals(kept),
          jump(kept, list),
          parts.card('区間の記録', [el('ul', { class: 'section-records' }, kept.sections.map(sectionRow))]),
          list,
        ],
        foot: [parts.button({ label: 'タイトルへ', key: 'go', primary: true, onclick: function () { ui.toTitle(); } })],
      });
    },
    // ?seed=N なら、そのシードの契約を1回終えたあと
    open: function (seed) { after(ui.fixedSeed() === null ? [1, 2, 3, 4, 5] : [seed]); },
    presets: [
      {
        // 正月を一度も走らずに解任。記録も名鑑も、まだ何もない
        preset: 'new',
        open: function () { after([16]); },
      },
      {
        // 名鑑が上限の20人の、いちばん下
        preset: 'end',
        open: function () { after([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]); },
        after: function () { globalThis.scrollTo(0, document.documentElement.scrollHeight); },
      },
    ],
  });
})();
