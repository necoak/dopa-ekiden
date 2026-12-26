// 契約の終わりの画面（局面 contract）。上に結果カード（1枚の絵として見せられるまとまり）、下に名鑑に入る卒業生。
// 終わり方・クリア・数は、どれも view.contract の値をそのまま出す。
// 名門度・名鑑・記録は、この画面に着いたときに、もう足して保存してある（flow.js の ui.step）。
// local は使わない
// 演出（motion.js）の段：cheer（名将だけ）。結果カードの前に、画面いっぱいの祝い：4年分の順位 → 襷 → 「名将」 → クリア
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

  // ---- 名将の祝い（演出の途中だけ） ----

  // 紙ふぶきの場所（左・上の %、傾きの度）。いつも同じ。真ん中の文字には重ねない
  var PAPERS = [
    [4, 23, 20], [17, 28, -35], [30, 21, 60], [44, 27, 10], [58, 22, -20], [71, 28, 45], [83, 21, -50], [92, 27, 15],
    [3, 53, -15], [93, 51, 35], [6, 70, 50], [91, 68, -30],
    [5, 88, -45], [19, 93, 25], [34, 88, -10], [50, 94, 55], [65, 88, -35], [80, 93, 15], [92, 87, 40],
  ];

  function cheer(view) {
    var c = view.contract;
    return el('section', { class: 'cheer', 'data-sash': view.school.color }, [
      el('div', { class: 'papers', 'aria-hidden': 'true' }, PAPERS.map(function (p) {
        return el('i', { style: 'left:' + p[0] + '%;top:' + p[1] + '%;rotate:' + p[2] + 'deg' });
      })),
      el('ul', { class: 'cheer-years' }, c.years.map(function (y) {
        return el('li', { 'data-won': y.won }, [
          text('cheer-year', y.year + '年目'),
          text(y.ran ? 'cheer-rank' : 'cheer-rank out', y.ran ? y.rank + '位' : '予選落ち'),
          text('cheer-mark', y.won ? '優勝' : ''),
        ]);
      })),
      el('div', { class: 'band' }, [el('span', { class: 'band-name', 'data-name': true, text: view.school.name })]),
      el('p', { class: 'cheer-name', 'data-nowrap': true, text: c.endingLabel }),
      el('p', { class: 'cheer-note' }, [text('cleared', 'クリア'), text('cheer-wins', '総合優勝' + c.wins + '回')]),
    ]);
  }

  // ---- 名鑑に入る卒業生 ----

  function alumni(list) {
    return parts.card('名鑑に入る卒業生' + (list.length ? '（' + list.length + '人）' : ''), [
      list.length
        ? el('ul', { class: 'grads' }, list.map(function (m) { return parts.alumnus(m); }))
        : parts.noAlumni(),
    ]);
  }

  // 見本の条件
  function ended(v) { return v.phase === 'contract'; }
  function legend(v) { return v.contract.ending === 'legend' && v.contract.wins >= 2; }

  ui.registerScreen('contract', {
    render: function (local, cue) {
      var view = ui.view();
      return parts.screen({
        name: 'contract',
        scroll: true,
        head: parts.head({ title: '契約の判定' }),
        body: cue ? [cheer(view)] : [resultCard(view), alumni(view.contract.alumni)],
        foot: [parts.button({ label: cue ? ui.motion.skipLabel : 'タイトルへ', key: 'go', primary: true, onclick: function () { ui.toTitle(); } })],
      });
    },
    beats: function (cue) { return cue.before.phase !== 'contract' && ui.view().contract.cleared ? ['cheer'] : []; },
    sample: { what: '続投の打診', seed: 2, until: ended, want: function (v) { return v.contract.ending === 'renewal'; } },
    presets: [
      {
        preset: 'legend',
        sample: { what: '名将。優勝2回以上', seed: 4, ai: ui.sample.STRONG, until: ended, want: legend },
      },
      {
        preset: 'dismissed',
        sample: {
          what: '解任。正月を一度も走らず、名鑑に入る卒業生もいない', seed: 19, until: ended,
          want: function (v) { return v.contract.ending === 'dismissed' && v.contract.bestRank === null && !v.contract.alumni.length; },
        },
      },
      {
        // いちばん下まで送った
        preset: 'end',
        sample: {
          what: '名鑑に入る卒業生が5人以上で、最後の1人の称号が3つ以上', seed: 4, ai: ui.sample.STRONG, until: ended,
          want: function (v) {
            var list = v.contract.alumni;
            return list.length >= 5 && list[list.length - 1].titles.length >= 3;
          },
        },
        after: function () { globalThis.scrollTo(0, document.documentElement.scrollHeight); },
      },
      {
        // 名将の祝いで止めたもの（見本 legend の途中）
        preset: 'cheer',
        sample: { what: '名将になるところ。優勝2回以上', seed: 4, ai: ui.sample.STRONG, press: true, until: function (v) { return v.phase === 'result' && v.result.isLastYear; }, want: legend },
        hold: { beat: 'cheer' },
      },
    ],
  });
})();
