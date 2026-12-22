// 大会の結果の画面（局面 result）。上から：総合順位と判定、悔いの1区間（ここまでが、開いてすぐ見える）、区間ごとの記録、卒業する4年生。
// 順位・シード権・悔いの1区間は、どれも view.result と view.race の値をそのまま出す。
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
  function sectionName(view, no) {
    return view.race.sections.filter(function (s) { return s.no === no; })[0].name;
  }

  // ---- 総合順位と判定 ----

  function leg(label, l) {
    return el('p', { class: 'outcome-leg' }, [text('outcome-label', label), text('outcome-value', l.rank + '位'), l.won ? text('medal', label + '優勝') : null]);
  }

  function outcome(view) {
    var r = view.result;
    return el('section', { class: 'outcome-card', 'data-outcome': r.won ? 'won' : r.seeded ? 'seeded' : 'missed' }, [
      el('p', { class: 'verdict', 'data-nowrap': true, text: r.won ? '総合優勝' : r.seeded ? 'シード権獲得' : 'シード権を逃した' }),
      el('div', { class: 'outcome-main' }, [
        el('div', { class: 'outcome-place' }, [
          el('p', { class: 'outcome-rank', 'data-nowrap': true }, ['総合', el('strong', { text: String(r.rank) }), '位']),
          r.newBestRank ? text('new-best', '最高順位を更新') : null,
        ]),
        el('div', { class: 'outcome-side' }, [
          leg('往路', view.race.legs.out),
          leg('復路', view.race.legs.back),
          el('p', { class: 'outcome-leg' }, [text('outcome-label', '合計'), text('outcome-total', ui.time(r.total))]),
        ]),
      ]),
    ]);
  }

  // ---- 悔いの1区間：文の数と名前は view.result.regret のまま ----

  // 文の形は企画書6節の例のとおり。3つに分けて、2つめ（秒）をいちばん大きく見せる。つなぐと1つの文になる
  function sentence(view, regret) {
    var section = sectionName(view, regret.a.section);
    var same = regret.rank === view.result.rank;
    var reach = { win: '総合優勝', seed: 'シード権' }[regret.reach];
    return el('p', { class: 'regret-text' }, [
      regret.kind === 'swap'
        ? text('regret-if', section + 'と' + sectionName(view, regret.b.section) + 'が逆なら、')
        : el('span', { class: 'regret-if' }, [section + 'が', el('span', { 'data-name': true, text: regret.b.name }), 'なら、']),
      el('span', { class: 'regret-sec', 'data-nowrap': true }, [
        // 数だけを大きくする
        el('strong', {}, ui.span(regret.gainSec).match(/\d+|\D+/g).map(function (t) { return /\d/.test(t) ? el('span', { class: 'digits', text: t }) : t; })),
        same ? '速い' : '速くて',
      ]),
      same
        ? text('regret-then same', '（順位は同じ' + regret.rank + '位）')
        : el('span', { class: 'regret-then', 'data-nowrap': true }, [regret.rank + '位', reach ? '＝' : null, reach ? el('strong', { class: 'reach', text: reach }) : null]),
    ]);
  }

  // だれが入れ替わるか：「1区 八雲 快晴 → 深見 海里」
  function change(section, from, to) {
    return el('li', {}, [
      text('regret-no', section),
      el('span', { class: 'regret-from', 'data-name': true, text: from }),
      el('span', { class: 'regret-arrow', text: '→' }),
      el('span', { class: 'regret-to', 'data-name': true, text: to }),
    ]);
  }

  function regretCard(view) {
    var regret = view.result.regret;
    if (!regret) {
      return el('section', { class: 'regret perfect' }, [
        el('h2', { text: '悔いの1区間' }),
        el('p', { class: 'regret-none' }, [text('phrase', 'これ以上の'), text('phrase', '並びはなかった')]),
        el('p', { class: 'regret-lead' }, [text('phrase', 'どこを1か所替えても、'), text('phrase', 'これより速くならない')]),
      ]);
    }
    var a = regret.a;
    var b = regret.b;
    return el('section', { class: 'regret' }, [
      el('h2', { text: '悔いの1区間' }),
      el('p', { class: 'regret-lead', 'data-nowrap': true, text: 'その日の出来のまま、1か所だけ替えると' }),
      sentence(view, regret),
      el('ul', { class: 'regret-who' }, [
        change(sectionName(view, a.section), a.name, b.name),
        regret.kind === 'swap' ? change(sectionName(view, b.section), b.name, a.name) : null,
      ]),
    ]);
  }

  // ---- 区間ごとの記録 ----

  function runRow(view, run) {
    var call = run.call && view.race.calls.filter(function (c) { return c.key === run.call; })[0];
    var notes = [
      call ? text('log-call', '声かけ「' + call.label + '」') : null,
      view.race.handoffsLost.indexOf(run.section) >= 0 ? text('log-lost', '繰り上げスタート') : null,
      run.isPrize ? text('medal', '区間賞') : null,
      run.isRecord ? text('medal record', '区間新') : null,
    ].filter(Boolean);
    return el('li', { class: 'log-row' }, [
      text('log-no', sectionName(view, run.section)),
      el('div', { class: 'log-main' }, [
        el('span', { class: 'log-name', 'data-name': true, text: run.name }),
        el('p', { class: 'log-time' }, [text('', ui.time(run.time)), text('', '区間' + run.sectionRank + '位')]),
        notes.length ? el('p', { class: 'log-notes' }, notes) : null,
      ]),
      el('span', { class: 'log-tier', 'data-tier': run.tier, 'data-nowrap': true, text: run.tierLabel }),
    ]);
  }

  function graduates(list) {
    return parts.card('卒業する4年生', [
      el('ul', { class: 'grads' }, list.map(function (m) {
        return el('li', {}, [
          el('p', { class: 'grad-line' }, [
            el('span', { class: 'grad-name', 'data-name': true, text: m.name }),
            el('span', { 'data-nowrap': true }, ['総合 ', parts.rank(m.rank, m.total)]),
          ]),
          el('p', { class: 'grad-line sub' }, [
            text('', '得意 ' + m.specialty.label),
            text(m.prizes ? 'grad-prizes' : '', '在学中の区間賞 ' + (m.prizes ? m.prizes + '回' : 'なし')),
          ]),
        ]);
      })),
    ]);
  }

  ui.registerScreen('result', {
    render: function () {
      var view = ui.view();
      return parts.screen({
        name: 'result',
        scroll: true,
        head: parts.hud(view),
        body: [
          outcome(view),
          regretCard(view),
          parts.card('区間ごとの記録', [el('ul', { class: 'log' }, view.race.runs.map(function (run) { return runRow(view, run); }))]),
          graduates(view.result.graduates),
        ],
        foot: [parts.button({ label: view.result.isLastYear ? '契約の判定へ' : '来年の春へ', key: 'go', primary: true, onclick: function () { ui.act({ type: 'next' }); } })],
      });
    },
    // ?seed= がなければ、シード権を逃し、部員どうしの入れ替えで届いていた大会
    open: function (seed) {
      if (ui.fixedSeed() === null) at({ seed: 2, year: 2, ai: { lineup: 'auto' } });
      else ui.sample.phase('result', seed);
    },
    presets: [
      {
        // 4年目に総合優勝
        preset: 'win',
        open: function () { at({ seed: 11, year: 4 }); },
      },
      {
        // 悔いなし
        preset: 'perfect',
        open: function () { at({ seed: 2, year: 2 }); },
      },
      {
        // 声を使い、繰り上げがある大会の、いちばん下
        preset: 'end',
        open: function () { at({ seed: 12, year: 4, ai: { call: 'push' } }); },
        after: function () { globalThis.scrollTo(0, document.documentElement.scrollHeight); },
      },
    ],
  });

  function at(o) {
    ui.sample.reach({ seed: o.seed, ai: o.ai, until: function (v) { return v.phase === 'result' && v.year === o.year; } });
  }
})();
