// 契約の終わりの画面（局面 contract）。上に結果カード（1枚の絵として見せられるまとまり）、下に名鑑に入る卒業生。
// 終わり方・クリア・数は、どれも view.contract の値をそのまま出す。
// 名門度・名鑑・記録は、この画面に着いたときに、もう足して保存してある（flow.js の ui.step）。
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

  // ---- 結果カード ----

  // 大きい数の2つ：最高順位と名門度
  function facts(c) {
    var p = c.prestige;
    return el('div', { class: 'facts' }, [
      el('div', { class: 'fact' }, [
        text('fact-label', '最高順位'),
        el('p', { class: 'fact-value', 'data-nowrap': true }, c.bestRank === null ? ['—'] : [el('strong', { text: String(c.bestRank) }), '位']),
        // まだシード権に届いていないときだけ、届く所を添える（企画書 U9）
        text('fact-note', c.seeds ? '' : 'シード権は' + Dopa.config.race.seedRank + '位以内'),
      ]),
      el('div', { class: 'fact' }, [
        text('fact-label', '名門度'),
        el('p', { class: 'fact-value', 'data-nowrap': true }, [String(p.before) + ' → ', el('strong', { text: String(p.after) })]),
        text('fact-note delta', (p.delta > 0 ? '+' : p.delta < 0 ? '−' : '±') + Math.abs(p.delta)),
      ]),
    ]);
  }

  function yearRow(y) {
    return el('li', { 'data-won': y.won }, [
      text('year-no', y.year + '年目'),
      text(y.ran ? 'year-rank' : 'year-rank out', y.ran ? y.rank + '位' : '予選落ち'),
      el('span', { class: 'year-marks' }, [
        y.won ? text('medal', '優勝') : null,
        y.seeded ? text('seed-mark', 'シード権') : null,
        y.handoffsLost ? text('year-lost', '繰り上げ' + y.handoffsLost + '回') : null,
      ]),
    ]);
  }

  function count(label, n) {
    return el('div', { class: 'count' }, [text('count-label', label), text('count-value', String(n))]);
  }

  function resultCard(view) {
    var c = view.contract;
    return el('section', { class: 'result-card', 'data-ending': c.ending }, [
      el('div', { class: 'ending' }, [
        el('div', { class: 'band', 'data-sash': view.school.color }, [el('span', { class: 'band-name', 'data-name': true, text: view.school.name })]),
        el('p', { class: 'ending-label' }, [text('ending-name', c.endingLabel), c.cleared ? text('cleared', 'クリア') : null]),
      ]),
      facts(c),
      el('ul', { class: 'years' }, c.years.map(yearRow)),
      el('div', { class: 'counts' }, [count('優勝', c.wins), count('シード権', c.seeds), count('区間賞', c.prizes), count('区間新', c.records)]),
      el('p', { class: 'imprint' }, [text('', 'ドパ襷 ver ' + view.version), text('', view.mode.label + 'モード')]),
    ]);
  }

  // ---- 名鑑に入る卒業生 ----

  function alumnus(m) {
    return el('li', {}, [
      el('p', { class: 'grad-line' }, [
        el('span', { class: 'grad-name', 'data-name': true, text: m.name }),
        text('alumnus-specialty', '得意 ' + m.specialty.label),
        el('span', { 'data-nowrap': true }, ['総合 ', parts.rank(m.rank, m.total)]),
      ]),
      el('p', { class: 'alumnus-prizes' }, [text('medal', '区間賞')].concat(m.prizes.map(function (p) {
        return el('span', { class: 'alumnus-prize', 'data-nowrap': true }, [p.year + '年目の' + p.section + '区', p.isRecord ? el('span', { class: 'medal record', text: '区間新' }) : null]);
      }))),
    ]);
  }

  function alumni(list) {
    return parts.card('名鑑に入る卒業生' + (list.length ? '（' + list.length + '人）' : ''), [
      list.length
        ? el('ul', { class: 'grads' }, list.map(alumnus))
        : el('p', { class: 'no-alumni' }, [text('', 'なし'), text('sub', '区間賞を取った部員が、卒業すると入る')]),
    ]);
  }

  ui.registerScreen('contract', {
    render: function () {
      var view = ui.view();
      return parts.screen({
        name: 'contract',
        scroll: true,
        head: parts.head({ title: '契約の判定' }),
        body: [resultCard(view), alumni(view.contract.alumni)],
        foot: [parts.button({ label: 'タイトルへ', key: 'go', primary: true, onclick: function () { ui.toTitle(); } })],
      });
    },
    // ?seed= がなければ、続投の打診
    open: function (seed) { ui.sample.phase('contract', ui.fixedSeed() === null ? 8 : seed); },
    presets: [
      {
        // 名将。優勝2回
        preset: 'legend',
        open: function () { ui.sample.phase('contract', 48); },
      },
      {
        // 解任。正月を一度も走っていない
        preset: 'dismissed',
        open: function () { ui.sample.phase('contract', 16); },
      },
      {
        // 名鑑に入る卒業生が7人の契約の、いちばん下
        preset: 'end',
        open: function () { ui.sample.phase('contract', 8); },
        after: function () { globalThis.scrollTo(0, document.documentElement.scrollHeight); },
      },
    ],
  });
})();
