// 予選会の画面（局面 qualifier）。上に大きな窓（回す前は突破の見込み、回したあとは結果）、下に部員の札。
// 高さ560に収める。突破ラインの点数は view にない。見せるのは見込みの % と秒の差だけ（企画書 U9）。
// local は使わない
// 演出（motion.js）の段：wait（結果を待つ）だけ。どこも、押す前の値（cue.before）で描く
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var el = ui.el;
  var parts = ui.parts;

  function nowrap(cls, t) {
    return el('span', { class: cls, 'data-nowrap': true, text: t });
  }

  // 窓の中身。落選の秒は「あと○秒」、突破の秒は「○秒速い」。waiting：結果を待っているあいだ（view は押す前のもの）
  function board(view, waiting) {
    var q = view.qualifier;
    var r = q.result;
    var state = waiting ? 'wait' : !r ? 'idle' : r.passed ? 'passed' : 'failed';
    return el('section', { class: 'board', 'data-result': state }, [
      el('p', { class: 'board-title', 'data-nowrap': true, text: '予選会' }),
      el('div', { class: 'board-window', role: waiting ? null : 'status' }, waiting ? [
        nowrap('board-main', '結果は…'),
        nowrap('board-label', 'ラインとの差を計測中'),
      ] : !r ? [
        nowrap('board-label', '突破の見込み'),
        nowrap('board-main', view.qualifyChance + '%'),
      ] : [
        nowrap('board-main', r.passed ? '突破！' : '落選'),
        nowrap('board-label', r.passed ? 'ラインより ' + ui.span(r.marginSec) + '速い' : '突破ラインまで あと' + ui.span(r.marginSec)),
      ]),
      el('p', { class: 'board-rule', 'data-nowrap': true, text: '走れる部員のうち、総合の上位' + q.runners + '人で競う' }),
    ]);
  }

  // 部員を2列で。故障で走れない部員は、総合の代わりに「故障」
  function team(view) {
    var all = view.members.length;
    var able = view.members.filter(function (m) { return m.canRun; }).length;
    return parts.card('走れる部員（' + able + '人）' + (able < all ? 'と故障（' + (all - able) + '人）' : ''), [
      el('ul', { class: 'squad' }, view.members.map(function (m) {
        return el('li', { class: m.canRun ? null : 'out' }, [
          el('span', { class: 'squad-name', 'data-name': true, text: m.name }),
          m.canRun ? parts.rank(m.rank, m.total) : nowrap('squad-out', '故障'),
        ]);
      })),
    ]);
  }

  function graduates(list) {
    return parts.card('走らずに卒業する4年生', [
      el('ul', { class: 'leavers', 'data-wide': parts.wideSpecialty(list) }, list.map(function (m) {
        return el('li', {}, [
          el('span', { class: 'leaver-name', 'data-name': true, text: m.name }),
          nowrap('leaver-specialty', '得意 ' + m.specialty.label),
          el('span', { 'data-nowrap': true }, ['総合 ', parts.rank(m.rank, m.total)]),
        ]);
      })),
    ]);
  }

  // 落選のあとの一言
  function outcome(view) {
    var q = view.qualifier;
    if (q.dismissed) return parts.notice('2年続けて落ちたため、解任');
    return el('p', { class: 'outcome' }, [
      nowrap('', '今年は' + view.raceName + 'に出られない'),
      q.isLastYear ? nowrap('', 'これで' + view.years + '年目が終わる') : null,
    ]);
  }

  function nextLabel(q) {
    if (q.result.passed) return '区間エントリーへ';
    return q.dismissed || q.isLastYear ? '契約の判定へ' : '来年の春へ';
  }

  // 見本の条件
  function idle(v) { return v.phase === 'qualifier' && !v.qualifier.done; }
  function done(v) { return v.phase === 'qualifier' && v.qualifier.done; }
  function passed(v) { return v.qualifier.result.passed; }

  ui.registerScreen('qualifier', {
    render: function (local, cue) {
      var view = cue ? cue.before : ui.view();
      var q = view.qualifier;
      return parts.screen({
        name: 'qualifier',
        head: parts.hud(view),
        body: q.graduates
          ? [board(view), outcome(view), graduates(q.graduates)]
          : [board(view, !!cue), team(view)],
        foot: [
          parts.button({
            label: cue ? ui.motion.skipLabel : q.done ? nextLabel(q) : '予選会に挑む',
            key: 'go',
            primary: true,
            onclick: function (event) { ui.act({ type: ui.view().qualifier.done ? 'next' : 'qualify' }, event); },
          }),
        ],
      });
    },
    beats: function (cue) { return cue.find('qualified') ? ['wait'] : []; },
    sample: { what: '予選会を回す前', seed: 3, until: idle },
    presets: [
      {
        preset: 'passed',
        sample: { what: '突破', seed: 3, until: done, want: passed },
      },
      {
        preset: 'failed',
        sample: {
          what: '落選。まだ続きがあり、次に落ちたら解任', seed: 1, until: done,
          want: function (v) { return !v.qualifier.result.passed && !v.qualifier.dismissed && !v.qualifier.isLastYear; },
        },
      },
      {
        preset: 'dismissed',
        sample: { what: '2年続けて落選し、解任', seed: 16, until: done, want: function (v) { return v.qualifier.dismissed; } },
      },
      {
        // 結果を待っている所で止めたもの（見本 passed の途中）
        preset: 'wait',
        sample: { what: '回すと突破するところ', seed: 3, press: true, until: idle, want: passed },
        hold: { beat: 'wait' },
      },
    ],
  });
})();
