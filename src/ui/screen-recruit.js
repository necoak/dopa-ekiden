// 勧誘の画面（局面 recruit）。いまの弱点、候補6人の札、素質の説明、いまの部員9人。
// 毎年の春に保存した直後の画面なので、ここにだけ「タイトルへ」を置く（docs/backlog.md M3-2）。保存できなかったら、上で知らせる。
// local：{ picks: [選んだ候補の番号], open: { 能力を開いた部員の id: true } }
// 開いて数秒で「弱点 → 補強の印（弱点の行と同じ色の板） → 見立てと賭け」とたどれる順に強く見せる（docs/backlog.md T-613）。
// ％・賭けの大きさ・説明・弱点・印は、どれも view のまま。印は区間のことだけで、素質がどれになるか、どの候補がよいかは言わない。
// 並びは candidates の順のまま（総合の順にすると「上から3人」で済む）
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var el = ui.el;
  var parts = ui.parts;

  // 押すと選び、もう一度押すと外れる。人数がそろっていたら、ほかを押しても変わらない
  function toggle(local, picks, index, max) {
    var on = picks.indexOf(index) >= 0;
    if (!on && picks.length >= max) return;
    local.picks = on ? picks.filter(function (i) { return i !== index; }) : picks.concat(index);
    ui.redraw();
  }

  // 弱点の行と、札の向く区間に使う小さな板：「4区」の下に「峠の上り」。marked：補強の区間（「4区の補強」。塗りつぶす）
  function plate(section, marked) {
    return el('span', { class: 'plate', 'data-mark': !!marked }, [
      el('span', { class: 'plate-no', 'data-nowrap': true }, [el('strong', { text: section.name }), marked ? el('small', { text: 'の補強' }) : null]),
      el('span', { class: 'plate-short', 'data-nowrap': true, text: section.short }),
    ]);
  }

  // 当たりの輪：素質の確率を、そのままの割合で塗り分けた輪。まん中に賭けの大きさ。色は並びの順に付けるだけ（素質の良し悪しは言わない）
  function wheel(read) {
    var from = 0;
    var arcs = read.odds.map(function (o, i) {
      var arc = 'var(--arc-' + (i + 1) + ') ' + from + '% ' + (from + o.percent) + '%';
      from += o.percent;
      return arc;
    });
    return el('span', { class: 'wheel', style: 'background-image:conic-gradient(' + arcs.join(',') + ')' }, [el('span', { class: 'wheel-hub', 'data-nowrap': true, text: read.stake.label })]);
  }

  // 見立ての券：賭けの大きさ（輪）、見立て、素質ごとの％。賭けが大きいほど、輪も字も大きく、派手になる
  function ticket(read) {
    return el('span', { class: 'ticket', 'data-stake': read.stake.key }, [
      el('span', { class: 'ticket-stake', 'data-nowrap': true, text: '賭け' }),
      wheel(read),
      el('span', { class: 'ticket-main' }, [
        el('span', { class: 'ticket-read', 'data-nowrap': true, text: read.label }),
        el('span', { class: 'odds' }, read.odds.map(function (o) {
          return el('span', { class: 'odd', 'data-nowrap': true }, [o.label, el('strong', { text: o.percent + '%' })]);
        })),
      ]),
    ]);
  }

  function candidate(c, picked, onclick) {
    var marks = c.marks.map(function (s) { return s.no; });
    return el('button', { type: 'button', class: 'candidate', 'data-key': 'candidate-' + c.index, 'aria-pressed': String(picked), onclick: onclick }, [
      el('span', { class: 'candidate-top' }, [
        el('span', { class: 'mark', 'aria-hidden': 'true' }),
        el('span', { class: 'candidate-name', 'data-name': true, text: c.name }),
        el('span', { class: 'candidate-total', 'data-nowrap': true }, ['総合 ', parts.rank(c.rank, c.total)]),
      ]),
      el('span', { class: 'suits' }, [
        el('span', { class: 'suits-label' }, ['向く', '区間'].map(function (t) { return el('span', { 'data-nowrap': true, text: t }); })),
      ].concat(c.sections.map(function (s) { return plate(s, marks.indexOf(s.no) >= 0); }))),
      ticket(c.read),
    ]);
  }

  // 「いまの弱点：4区（峠の上り）・7区（いちばん長い区間）」。入りきらないときは、区間の切れ目で折れる。1つもなければ、行を出さない
  // 弱点に合う候補が1人もいない春は、そのことを言う（印を探させない）
  function weakness(list, candidates) {
    if (!list.length) return null;
    return el('p', { class: 'weak' }, [
      el('span', { class: 'weak-label', 'data-nowrap': true, text: 'いまの弱点：' }),
      el('span', { class: 'weak-list' }, list.map(function (s, i) {
        return el('span', { 'data-nowrap': true }, [el('strong', { text: s.name }), '（' + s.short + '）' + (i < list.length - 1 ? '・' : '')]);
      }).concat(candidates.some(function (c) { return c.marks.length; }) ? [] : el('span', { class: 'weak-none', 'data-nowrap': true, text: '今年は、弱点に合う候補がいない' }))),
    ]);
  }

  // 素質の説明：候補にありうる素質を1行ずつ。文は view の note のまま。並びは素質の表の順
  function talents(candidates) {
    var by = {};
    candidates.forEach(function (c) { c.read.odds.forEach(function (o) { by[o.key] = o; }); });
    return parts.card('素質は、1回目の練習で分かる', [
      el('ul', { class: 'talent-notes' }, Dopa.config.member.paces.filter(function (p) { return by[p.key]; }).map(function (p) {
        return el('li', {}, [el('strong', { 'data-nowrap': true, text: by[p.key].label }), el('span', { 'data-nowrap': true, text: by[p.key].note })]);
      })),
    ]);
  }

  var UNSAVED_TEXT = 'この端末では保存できません。遊べますが、閉じると消えます';
  var SAVED_TEXT = ['この年の春まで保存しました。', '途中で閉じても、ここから続けられます'];

  // 称号がいちばん多い部員（同じなら一覧の先）
  function mostTitled(members) {
    return members.reduce(function (a, b) { return b.titles.length > a.titles.length ? b : a; });
  }

  var FIRST_SPRING = {
    what: '1年目の春で、弱点の行があり、賭けの小・中・大が全部いる', seed: 1, until: function (v) { return v.phase === 'recruit' && v.year === 1; },
    want: function (v) {
      return v.recruit.weak.length > 0 && Dopa.config.member.stakes.every(function (s) { return v.recruit.candidates.some(function (c) { return c.read.stake.key === s.key; }); });
    },
  };

  ui.registerScreen('recruit', {
    render: function (local) {
      var view = ui.view();
      var max = view.recruit.pick;
      var picks = local.picks || [];
      var open = local.open || {};
      var left = max - picks.length;
      return parts.screen({
        name: 'recruit',
        scroll: true,
        head: parts.hud(view),
        body: [
          ui.app.unsaved ? parts.notice(UNSAVED_TEXT) : null,
          el('div', { class: 'lead' }, [
            el('h2', { text: '新しい部員を' + max + '人選ぶ' }),
            weakness(view.recruit.weak, view.recruit.candidates),
          ]),
          el('div', { class: left ? 'candidates' : 'candidates full' }, view.recruit.candidates.map(function (c) {
            return candidate(c, picks.indexOf(c.index) >= 0, function () { toggle(local, picks, c.index, max); });
          })),
          talents(view.recruit.candidates),
          parts.card('いまの部員（' + view.members.length + '人）', [
            parts.members({
              members: view.members,
              open: open,
              ontoggle: function (id) {
                local.open = Object.assign({}, open);
                local.open[id] = !open[id];
                ui.redraw();
              },
            }),
          ]),
          parts.button({ label: 'タイトルへ', key: 'title', note: ui.app.unsaved ? null : parts.phrases(SAVED_TEXT), onclick: function () { ui.toTitle(); } }),
        ],
        foot: [
          parts.button({
            label: left ? 'あと' + left + '人選ぶ' : 'この' + max + '人を迎える',
            key: 'go',
            primary: true,
            disabled: left > 0,
            onclick: function () { ui.act({ type: 'recruit', picks: picks }); },
          }),
        ],
      });
    },
    sample: FIRST_SPRING,
    presets: [
      {
        preset: 'picked',
        sample: FIRST_SPRING,
        open: function () { return { picks: [0, 2, 5] }; },
      },
      {
        // いちばん詰まった札：弱点2つ、印2つの札、素質が3つの札、大ばくち
        preset: 'marks',
        sample: {
          what: '弱点が2つ、印の付いた候補が3人以上（1人は印が2つ）、賭けの大がいて、素質が3つの候補もいる', seed: 2, until: function (v) { return v.phase === 'recruit'; },
          want: function (v) {
            var list = v.recruit.candidates;
            return v.recruit.weak.length === 2 && list.filter(function (c) { return c.marks.length; }).length >= 3 && list.some(function (c) { return c.marks.length === 2; }) &&
              list.some(function (c) { return c.read.stake.level === 3; }) && list.some(function (c) { return c.read.odds.length === 3; });
          },
        },
        // 印のある最初の札を、まん中まで送る（低い画面でも全体が見え、同じ春の warned と違う絵になる）
        after: function (root) { root.querySelector('.plate[data-mark]').closest('.candidate').scrollIntoView({ block: 'center' }); },
      },
      {
        preset: 'warned',
        sample: {
          what: '前の年に予選会で落ちた2年目', seed: 2, until: function (v) { return v.phase === 'recruit' && v.year === 2; },
          want: function (v) { return !v.history[0].qualifier.passed; },
        },
      },
      {
        // 下まで送り、称号がいちばん多い部員の能力を開いた
        preset: 'members',
        sample: {
          what: '称号のある部員が2人以上いて、一覧の後ろのほうに称号が3つ以上の部員がいる', seed: 121, until: function (v) { return v.phase === 'recruit'; },
          want: function (v) {
            var list = v.members.filter(function (m) { return m.titles.length; });
            return list.length >= 2 && v.members.indexOf(mostTitled(v.members)) > 3 && mostTitled(v.members).titles.length >= 3; // 低い画面で下まで送っても見える所
          },
        },
        open: function () {
          var open = {};
          open[mostTitled(ui.view().members).id] = true;
          return { open: open };
        },
        after: function () { globalThis.scrollTo(0, document.documentElement.scrollHeight); },
      },
      {
        // 保存に失敗した
        preset: 'unsaved',
        sample: FIRST_SPRING,
        open: function () { ui.app.unsaved = true; },
      },
    ],
  });
})();
