// 大会の結果の画面（局面 result）。上から：総合順位と判定、悔いの1区間（ここまでが、開いてすぐ見える）、今年の称号（区間賞があるときだけ）、区間ごとの記録、卒業する4年生。
// 順位・シード権・悔いの1区間は、どれも view.result と view.race の値をそのまま出す。
// local は使わない
// 演出（motion.js）の段：regret だけ。前の半分は、総合順位を見せて一呼吸おく（悔いの札には、まだ文も秒もない）。後の半分で、文 → 秒 → 順位の順に出る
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
      // 実際に起きたアクシデントが、この入れ替えならなかったとき
      regret.avoided ? el('span', { class: 'regret-avoided', 'data-nowrap': true }, [el('strong', { text: regret.avoided.label }), 'がなく、']) : null,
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

  // 一呼吸おいているあいだの札。どんな悔いでも（悔いなしでも）同じ見た目。
  // 行の組み方は、部員どうしの入れ替えの札と同じ（場所を空けておくので、文と秒が出ても、下が動かない）
  function waitingCard() {
    var blank = '\u00a0';
    return el('section', { class: 'regret waiting' }, [
      el('h2', { text: '悔いの1区間' }),
      el('p', { class: 'regret-lead', 'data-nowrap': true, text: 'その日の出来のまま、1か所だけ替えると' }),
      el('div', { class: 'regret-wait', 'aria-hidden': 'true' }, [
        text('regret-if', blank),
        el('span', { class: 'regret-sec' }, [el('strong', {}, [text('digits', '？')])]),
        text('regret-then', blank),
      ]),
      el('ul', { class: 'regret-who', 'aria-hidden': 'true' }, [el('li', { text: blank }), el('li', { text: blank })]),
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
    return el('section', { class: regret.avoided ? 'regret avoided' : 'regret' }, [
      el('h2', { text: '悔いの1区間' }),
      el('p', { class: 'regret-lead', 'data-nowrap': true, text: 'その日の出来のまま、1か所だけ替えると' }),
      sentence(view, regret),
      el('ul', { class: 'regret-who' }, [
        change(sectionName(view, a.section), a.name, b.name),
        regret.kind === 'swap' ? change(sectionName(view, b.section), b.name, a.name) : null,
      ]),
    ]);
  }

  // ---- 今年の称号：区間賞の部員ごとに、新しく付いた称号を大きく。名前・順・増える本番力は view.result.honors のまま ----

  function honorsCard(view) {
    var list = view.result.honors;
    if (!list.length) return null;
    var nerve = view.members[0].abilities.filter(function (a) { return a.key === 'nerve'; })[0].label;
    return el('section', { class: 'card honors-card' }, [
      el('h2', { text: '今年の称号' }),
      el('ul', {}, list.map(function (h) {
        return el('li', {}, [
          el('p', { class: 'honors-who' }, [
            text('medal', sectionName(view, h.section) + ' 区間賞'),
            el('span', { class: 'honors-name', 'data-name': true, text: h.name }),
          ]),
          parts.titles(h.titles),
          h.nerveGain ? text('honors-gain', '来年から' + nerve + ' +' + h.nerveGain) : null,
        ]);
      })),
    ]);
  }

  // ---- 区間ごとの記録 ----

  function runRow(view, run) {
    var title = view.members.filter(function (m) { return m.id === run.memberId; })[0].titles[0];
    var call = run.call && view.race.calls.filter(function (c) { return c.key === run.call; })[0];
    var notes = [
      run.accident ? text('log-slip', run.accident.label + ' ' + ui.diff(run.accident.sec)) : null,
      call ? text('log-call', '声かけ「' + call.label + '」') : null,
      view.race.handoffsLost.indexOf(run.section) >= 0 ? text('log-lost', '繰り上げスタート') : null,
      run.isPrize ? text('medal', '区間賞') : null,
      run.isRecord ? text('medal record', '区間新') : null,
    ].filter(Boolean);
    return el('li', { class: 'log-row' }, [
      text('log-no', sectionName(view, run.section)),
      el('div', { class: 'log-main' }, [
        el('p', { class: 'log-who' }, [el('span', { class: 'log-name', 'data-name': true, text: run.name }), title ? parts.title(title) : null]),
        el('p', { class: 'log-time' }, [text('', ui.time(run.time)), text('', '区間' + run.sectionRank + '位')]),
        notes.length ? el('p', { class: 'log-notes' }, notes) : null,
      ]),
      el('span', { class: 'log-tier', 'data-tier': run.tier, 'data-nowrap': true, text: run.tierLabel }),
    ]);
  }

  // 1日ごとに、見出しと天候を1回ずつ
  function dayRows(view, key, label) {
    var nos = view.race.sections.filter(function (s) { return s.leg === key; }).map(function (s) { return s.no; });
    return [el('li', { class: 'log-day' }, [text('', label), parts.weather(view.race.weather[key])])]
      .concat(view.race.runs.filter(function (run) { return nos.indexOf(run.section) >= 0; }).map(function (run) { return runRow(view, run); }));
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
            text('', parts.suits(m.sections) + '向き'),
            text(m.prizes ? 'grad-prizes' : '', '在学中の区間賞 ' + (m.prizes ? m.prizes + '回' : 'なし')),
          ]),
        ]);
      })),
    ]);
  }

  // 見本の条件
  function ended(v) { return v.phase === 'result'; }
  function goesOn(v) { return !v.result.isLastYear; } // 来年がある（主ボタンが「来年の春へ」）
  function nearMiss(v) {
    var g = v.result.regret;
    return !v.result.seeded && !!g && g.kind === 'swap' && g.reach === 'seed';
  }

  ui.registerScreen('result', {
    render: function (local, cue) {
      var view = ui.view();
      return parts.screen({
        name: 'result',
        scroll: true,
        head: parts.hud(view),
        body: [
          outcome(view),
          cue && cue.step === 0 ? waitingCard() : regretCard(view),
          honorsCard(view),
          parts.card('区間ごとの記録', [el('ul', { class: 'log' }, dayRows(view, 'out', '1日目（往路）').concat(dayRows(view, 'back', '2日目（復路）')))]),
          graduates(view.result.graduates),
        ],
        foot: [parts.button({
          label: cue ? ui.motion.skipLabel : view.result.isLastYear ? '契約の判定へ' : '来年の春へ',
          key: 'go',
          primary: true,
          onclick: function (event) { ui.act({ type: 'next' }, event); },
        })],
      });
    },
    beats: function (cue) { return cue.before.phase === 'race' ? ['regret'] : []; },
    steps: { regret: 2 },
    sample: {
      what: '最後の年でなく、シード権を逃し、部員どうしの入れ替えで届いていた', seed: 4, ai: { lineup: 'auto' },
      until: ended, want: function (v) { return goesOn(v) && nearMiss(v); },
    },
    presets: [
      {
        preset: 'win',
        sample: { what: '最後の年に総合優勝', seed: 4, ai: ui.sample.STRONG, until: ended, want: function (v) { return v.result.won && v.result.isLastYear; } },
      },
      {
        preset: 'perfect',
        sample: { what: '最後の年でなく、悔いなし', seed: 11, until: ended, want: function (v) { return goesOn(v) && v.result.regret === null; } },
      },
      {
        // 今年の称号の札まで送った
        preset: 'honors',
        sample: {
          what: '最後の年でなく、区間賞が2人以上で、来年から本番力が増える部員と、新しい称号が2つ以上の部員がいる', seed: 22, until: ended,
          want: function (v) {
            var h = v.result.honors;
            return goesOn(v) && h.length >= 2 && h.some(function (x) { return x.nerveGain; }) && h.some(function (x) { return x.titles.length >= 2; });
          },
        },
        after: function (root) { root.querySelector('.honors-card').scrollIntoView({ block: 'center' }); },
      },
      {
        // いちばん下まで送った
        preset: 'end',
        sample: {
          what: '最後の年に、声を使い、繰り上げがある', seed: 200041, ai: Object.assign({}, ui.sample.WEAK, { call: 'random' }), until: ended,
          want: function (v) { return v.result.isLastYear && v.race.runs.some(function (x) { return x.call; }) && v.race.handoffsLost.length > 0; },
        },
        after: function () { globalThis.scrollTo(0, document.documentElement.scrollHeight); },
      },
      {
        // 自分の大学が転倒した大会。悔いが「転倒がなく」と言う
        preset: 'slip',
        sample: {
          what: '自分の大学が転倒し、悔いの1区間ならそれがなく、順位も上がっていた', seed: 24, until: ended,
          want: function (v) {
            var g = v.result.regret;
            return !!g && !!g.avoided && g.avoided.label === parts.hazard().label && g.rank < v.result.rank && v.race.runs.some(function (x) { return x.accident; });
          },
        },
      },
      {
        // 総合順位は見えていて、悔いの文と秒がまだない所で止めたもの（見本なしの result の途中）
        preset: 'regret',
        sample: {
          what: '結果へ進むと、シード権を逃し、部員どうしの入れ替えで届いていたと分かる', seed: 4, ai: { lineup: 'auto' }, press: true,
          until: function (v) { return v.phase === 'race' && v.race.done; }, want: nearMiss,
        },
        hold: { beat: 'regret', step: 0 },
      },
    ],
  });
})();
