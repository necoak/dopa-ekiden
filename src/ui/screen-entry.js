// 区間エントリーの画面（局面 entry）。見るだけでよい画面：いちばん速い並び（view.entry.best）がはじめから入っていて、主ボタンだけで進む。
// 上の2行（「いちばん速い並びにしてある」と、2日ぶんの予報）と主ボタンが、送らずに見える。その下に、走者8人・補欠・故障が、共通の選手の行（parts.roster）。
// 走者の行は、走る区間に効く能力だけを強く、ほかは弱く見せる。
// 替えたい人は、行を2つ順に押すと入れ替わる。1つ押したあいだは、ほかの全員の右に「その人と入れ替えたら、8人の合計が何秒変わるか」が出て、
// いちばんよい相手に印が付く。行の場所は動かない（中の部員だけが替わる）。
// 予報のどちらかの日の天候に強い人（view.entry.lit）は、名前の右の丸い印が光る。行の左はし（顔と札）を押すと、詳細の板。
// local：{ slots: [部員の id。先頭から、区間の数だけが1区から順の走者、残りが補欠], picked: 選んだ行の番号 }
// - 適性・秒・転倒の見込みは view.entry.fits のまま。画面でするのは、並びの合計（sec の足し算）と、はじめの並びとの差だけ（docs/api.md 7節）
// - 天候は、上の予報の行と、fits の slip（雪だったときの転倒の見込み。起きない区間は null）だけ。秒には混ぜない
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var el = ui.el;
  var parts = ui.parts;

  function text(cls, t) {
    return el('span', { class: cls || null, 'data-nowrap': true, text: t });
  }

  // 開いたときの並び：いちばん速い走者と、残りの走れる部員（一覧の順）
  function firstSlots(view) {
    var best = view.entry.best;
    return best.concat(view.members.filter(function (m) { return m.canRun && best.indexOf(m.id) < 0; }).map(function (m) { return m.id; }));
  }

  function total(entry, lineup) {
    return lineup.reduce(function (sum, id, i) { return sum + entry.fits[id][i].sec; }, 0);
  }

  // i 番目と j 番目を入れ替えた並び
  function crossed(slots, i, j) {
    var next = slots.slice();
    next[i] = slots[j];
    next[j] = slots[i];
    return next;
  }

  // 押した行：選んでいなければ選ぶ。同じ行なら外す。補欠どうしは選び直し。それ以外は2人を入れ替える
  function press(local, slots, count, i) {
    var from = local.picked;
    if (from === null || from === undefined) local.picked = i;
    else if (from === i) local.picked = null;
    else if (from >= count && i >= count) local.picked = i;
    else {
      local.slots = crossed(slots, from, i);
      local.picked = null;
    }
    ui.redraw();
  }

  // ---- 上の2行 ----

  // 予報：転倒が起きうる天候があれば、その％。なければ、予報の名前だけ
  function risk(forecast) {
    return forecast.odds.filter(function (o) { return o.key === parts.hazard().weather.key; })[0];
  }
  function day(name, forecast) {
    var r = risk(forecast);
    return el('span', { class: 'lead-day', 'data-nowrap': true }, [name + ' ', r ? el('strong', { class: 'snow-chip', text: r.label + ' ' + r.percent + '%' }) : el('strong', { text: forecast.label })]);
  }
  function lead(entry, changed) {
    return el('div', { class: 'lead' }, [
      el('h2', { 'data-nowrap': true, text: changed ? '自分で替えた並び' : 'いちばん速い並びにしてある' }),
      el('p', {}, [text('lead-what', '予報'), day('1日目', entry.forecast.out), day('2日目', entry.forecast.back)]),
      entry.lit.length ? el('p', { class: 'lead-lit' }, [el('i', { class: 'like', 'data-like': 'rain', 'data-lit': true, 'aria-hidden': 'true' }), text('', '光る印の人は、予報の天候に強い')]) : null,
    ]);
  }

  // ---- 下の帯。主ボタンの上に重ねて出す（出ても消えても、行も主ボタンも動かない） ----

  // 選んでいるあいだ：選んだ人（称号は、ここに全部出る）と、替えると速くなる相手がいるか。
  // o：{ member, place: 「4区」か「補欠」, best: いちばんよい相手との差（秒。負が速い。相手がいなければ null）, slips: ％の印の意味も出すか }
  function picking(o) {
    return el('div', { class: 'desk', 'data-look': 'picking' }, [
      el('p', { class: 'desk-who' }, [text('desk-no', o.place), el('strong', { 'data-name': true, text: o.member.name }), text('', 'と替える人を押す')]),
      el('p', { class: 'desk-sub' }, [
        text('desk-say', o.best > 0 ? 'だれと替えても、おそくなる' : o.best < 0 ? '替えると、速くなる' : '替えても、速くならない'),
        o.best <= 0 ? el('span', { 'data-nowrap': true }, [el('i', { class: 'best-chip', 'aria-hidden': 'true' }), '＝いちばんよい相手']) : null, // だれと替えてもおそくなるなら、印は付けない
        o.slips ? el('span', { class: 'desk-slips', 'data-nowrap': true }, [el('i', { class: 'snow-chip', text: '%' }), '＝雪なら' + parts.hazard().label]) : null,
      ]),
      parts.titles(o.member.titles),
    ]);
  }
  // 替えたあと：はじめの並びより、何秒おそいか。sec は整数にしたものの和なので、まれに 0 以下になる（そのときは「同じ速さ」）
  function changedDesk(diff, onreset) {
    return el('div', { class: 'desk', 'data-look': 'changed' }, [
      el('p', { class: 'desk-diff', role: 'status', 'data-nowrap': true, text: diff > 0 ? ui.span(diff) + 'おそくなる' : 'はじめと同じ速さ' }),
      parts.button({ label: parts.phrases(['いちばん速い', '並びに戻す']), key: 'reset', onclick: onreset }),
    ]);
  }

  ui.registerScreen('entry', {
    render: function (local) {
      var view = ui.view();
      var entry = view.entry;
      var count = entry.sections.length;
      var slots = local.slots || firstSlots(view);
      var lineup = slots.slice(0, count);
      var changed = lineup.join() !== entry.best.join();
      var picked = local.picked === undefined ? null : local.picked;
      var section = picked !== null && picked < count ? entry.sections[picked] : null;
      var people = {};
      view.members.forEach(function (m) { people[m.id] = m; });

      function keys(s) {
        return s.abilities.map(function (a) { return a.key; });
      }
      // 選んだ人（picked）と i 番目を入れ替えたら、8人の合計が何秒変わるか（負が速い）。補欠どうしは null。
      // いちばん速い並びからは、速くならない（秒は整数にした目安なので、足し算が小さくなることがまれにある。そのときは同じ速さ）
      function swapDiff(i) {
        if (i === picked || (i >= count && picked >= count)) return null;
        var diff = total(entry, crossed(slots, picked, i).slice(0, count)) - total(entry, lineup);
        return changed ? diff : Math.max(diff, 0);
      }
      var diffs = picked === null ? null : slots.map(function (_, i) { return swapDiff(i); });
      var best = diffs && Math.min.apply(null, diffs.filter(function (d) { return d !== null; }));
      // 右の2段目：ふだんは自分の区間の秒の目安。選んでいるあいだは、入れ替えたときの差
      function side(i) {
        if (picked === null) return i < count ? [ui.diff(entry.fits[slots[i]][i].sec)] : null;
        if (i === picked) return ['選択中'];
        var d = diffs[i];
        if (d === null) return null;
        var slip = section ? entry.fits[slots[i]][picked].slip : null;
        return [
          slip === null ? null : el('i', { class: 'snow-chip', text: slip + '%' }),
          el('span', { class: d === best && best <= 0 ? 'swap-diff best-chip' : 'swap-diff', 'data-way': d < 0 ? 'fast' : null, text: d ? ui.span(d) + (d < 0 ? '速い' : 'おそい') : '同じ速さ' }),
        ];
      }
      function row(i) {
        var own = i < count ? i : null;
        return {
          member: people[slots[i]],
          tag: own === null ? { text: '補欠', tone: 'rest' } : { text: entry.sections[i].name, tone: 'section' },
          side: side(i),
          marks: section ? keys(section) : own === null ? [] : keys(entry.sections[i]),
          above: slipNote(i),
          lit: entry.lit.indexOf(slots[i]) >= 0,
          key: 'slot-' + i,
          pressed: picked === i,
          onclick: function () { press(local, slots, count, i); },
        };
      }
      function out(id) {
        return { member: people[id], tag: { text: '故障', tone: 'bad' } };
      }
      // 雪なら転ぶ区間の行のすぐ上にだけ、その見込みを言葉で
      function slipNote(i) {
        var slip = i < count ? entry.fits[slots[i]][i].slip : null;
        return slip === null ? null : el('p', { class: 'slip-note' }, [el('span', { class: 'snow-chip', 'data-nowrap': true, text: parts.hazard().weather.label + 'なら' + parts.hazard().label + ' ' + slip + '%' })]);
      }
      function roster(rows) { return parts.roster({ name: 'entry', sash: view.school.color, rows: rows }); }
      function leg(name, key, legend) {
        var rows = entry.sections.map(function (s, i) { return s.leg === key ? row(i) : null; }).filter(Boolean);
        return group(name, roster(rows), legend);
      }
      function group(name, box, legend) {
        return el('section', { class: 'slots' }, [el('div', { class: 'slots-head' }, [el('h2', { 'data-nowrap': true, text: name }), legend || null]), box]);
      }
      var rest = slots.slice(count).map(function (id, n) { return row(count + n); }).concat(entry.unavailable.map(out));

      return parts.screen({
        name: 'entry',
        scroll: true,
        head: parts.hud(view),
        body: [
          lead(entry, changed),
          leg('1日目（往路）', 'out', el('p', { class: 'legend' }, [el('span', { 'data-nowrap': true }, [el('i', { 'aria-hidden': 'true' }), '＝区間に効く']), text('', '秒は−が速い')])),
          leg('2日目（復路）', 'back'),
          rest.length ? group('走らない部員', roster(rest)) : null,
          // 下の帯が重なるぶんの空き。いちばん高い帯（best が 0 の文と、転倒の印。せまいと2行になる）と同じ高さにして、いつも空けておく（選ぶたびに足し引きすると、行が飛ぶ）
          el('div', { class: 'desk-room' }, [
            el('p', { class: 'hint', text: '替えたいときは、行を2つ、順に押す' }),
          ].concat(view.members.map(function (m) { return el('div', { class: 'desk-size', 'aria-hidden': 'true' }, [picking({ member: m, place: entry.sections[0].name, best: 0, slips: true })]); }))),
        ],
        foot: [
          picked !== null
            ? picking({
              member: people[slots[picked]], place: section ? section.name : '補欠', best: best,
              slips: !!section && entry.fits[slots[picked]][picked].slip !== null,
            })
            : changed
              ? changedDesk(total(entry, lineup) - total(entry, entry.best), function () { local.slots = null; ui.redraw(); })
              : null,
          parts.button({ label: 'この並びで走る', key: 'go', primary: true, onclick: function (event) { ui.act({ type: 'enter', lineup: lineup }, event); } }),
        ],
      });
    },
    sample: {
      what: '故障のいない2年目', seed: 2, until: function (v) { return v.phase === 'entry' && v.year === 2; },
      want: function (v) { return !v.entry.unavailable.length; },
    },
    presets: [
      {
        // 2日とも雪がありうる予報（4区と5区の上に「雪なら転倒」）
        preset: 'snow',
        sample: {
          what: '2日とも予報に雪がある', seed: 9, until: function (v) { return v.phase === 'entry'; },
          want: function (v) { return !!risk(v.entry.forecast.out) && !!risk(v.entry.forecast.back); },
        },
      },
      {
        // 1区と4区を、自分で替えたところ
        preset: 'swapped',
        sample: {
          what: '故障のいない2年目で、1区と4区を入れ替えると、おそくなる', seed: 2, until: function (v) { return v.phase === 'entry' && v.year === 2; },
          want: function (v) { return !v.entry.unavailable.length && total(v.entry, crossed(v.entry.best, 0, 3)) > total(v.entry, v.entry.best); },
        },
        open: function () { return { slots: crossed(firstSlots(ui.view()), 0, 3) }; },
      },
      {
        // 4区を選んだところ。称号のある部員がいて、故障の部員もいる。全員に、入れ替えたときの差と、雪なら転ぶ見込みが出る（いちばん文字が多い）
        preset: 'pick',
        sample: {
          what: '1日目の予報に雪があり、4区の走者に称号が2つ以上あって、故障の部員と補欠がいる', seed: 44, until: function (v) { return v.phase === 'entry'; },
          want: function (v) {
            var runner = v.members.filter(function (m) { return m.id === v.entry.best[3]; })[0];
            return !!risk(v.entry.forecast.out) && runner.titles.length > 1 && v.entry.unavailable.length > 0 && v.members.length - v.entry.unavailable.length > v.entry.sections.length;
          },
        },
        open: function () { return { picked: 3 }; },
      },
      {
        // 予報の天候に強い人の印が光る。控えにも1人以上いる
        preset: 'lit',
        sample: {
          what: '2日の予報の天候に強い部員が3人以上いて、控えにもいる（2年目より先）', seed: 3, until: function (v) { return v.phase === 'entry' && v.year > 1; },
          want: function (v) { return v.entry.lit.length >= 3 && v.entry.lit.some(function (id) { return v.entry.best.indexOf(id) < 0; }); },
        },
      },
      {
        // 1区を走る部員の顔を押したところ（詳細の板）
        preset: 'profile',
        sample: {
          what: '1区を走る部員が、去年も走っていて、称号がある', seed: 2, until: function (v) { return v.phase === 'entry'; },
          want: function (v) { var m = v.members.filter(function (x) { return x.id === v.entry.best[0]; })[0]; return !!m.last && m.last.ran && m.titles.length > 0; },
        },
        open: function () { return { profile: ui.view().entry.best[0] }; },
      },
    ],
  });
})();
