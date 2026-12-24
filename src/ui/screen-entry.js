// 区間エントリーの画面（局面 entry）。区間の行と補欠の行を「押す → 押す → 入れ替わる」。
// local：{ slots: [部員の id。先頭から、区間の数だけが1区から順の走者、残りが補欠], picked: 選んだ行の番号, swapped: [入れ替えたばかりの行の番号] }
// - 行の場所は動かない。入れ替わるのは中の部員だけ（補欠の行も、押した行に入る）
// - 適性と秒は view.entry.fits をそのまま出す。画面でするのは、合計（sec の足し算）とおまかせの合計との差だけ（docs/api.md 7節）
// - auto はいちばん速い並びではない（D-008）。「おまかせ」以外の呼び方をしない
// - 天候は、日ごとの見出しの予報と、fits の slip（雪だったときの転倒の見込み。起きない区間は null）だけ。秒には混ぜない
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var el = ui.el;
  var parts = ui.parts;

  function nowrap(cls, t) {
    return el('span', { class: cls, 'data-nowrap': true, text: t });
  }

  // 開いたときの並び：おまかせの走者と、残りの走れる部員（一覧の順）
  function autoSlots(view) {
    var auto = view.entry.auto;
    return auto.concat(view.members.filter(function (m) { return m.canRun && auto.indexOf(m.id) < 0; }).map(function (m) { return m.id; }));
  }

  function total(entry, lineup) {
    return lineup.reduce(function (sum, id, i) { return sum + entry.fits[id][i].sec; }, 0);
  }

  // 押した行：選んでいなければ選ぶ。同じ行なら外す。補欠どうしは選び直し。それ以外は2人を入れ替える
  function press(local, slots, count, i) {
    var from = local.picked;
    local.swapped = null;
    if (from === null || from === undefined) local.picked = i;
    else if (from === i) local.picked = null;
    else if (from >= count && i >= count) local.picked = i;
    else {
      local.slots = slots.slice();
      local.slots[from] = slots[i];
      local.slots[i] = slots[from];
      local.picked = null;
      local.swapped = [from, i];
    }
    ui.redraw();
  }

  // ---- 行 ----

  // 名前の上に小さく、値を大きく：「山」「A 76」
  function stat(label, rank, value) {
    return el('span', { class: 'stat' }, [nowrap('stat-label', label), parts.rank(rank, value)]);
  }

  // 「転倒 34%」。head：前に付ける言葉（行では「雪なら」）
  function slip(cls, head, percent) {
    return el('span', { class: cls, 'data-nowrap': true }, [head + parts.hazard().label + ' ', el('strong', { text: percent + '%' })]);
  }

  // 選んでいるあいだ、ほかの行に出す「4区なら B 64 −1分15秒」。棒の長さは適性（0〜100）。
  // 転倒が起きうる区間なら、替えたあとの見込みも出す（own：部員の名前のときは、名前と並ばないので次の行に）
  function trial(label, fit, own) {
    return el('span', { class: own ? 'trial own' : 'trial' }, [
      nowrap('stat-label', label),
      el('span', { class: 'trial-value' }, [parts.rank(fit.rank, fit.value), nowrap('trial-sec', ui.diff(fit.sec))]),
      fit.slip === null ? null : slip('trial-slip', '', fit.slip),
      el('span', { class: 'bar', 'aria-hidden': 'true' }, [el('span', { style: 'width:' + fit.value + '%' })]),
    ]);
  }

  // o：{ key, badge, top（上の段の文字）, sec, member, slip（転倒の見込み。なければ、行の高さも変わらない）, right: [要素], onclick, picked, swapped }
  function row(o) {
    var tall = typeof o.slip === 'number';
    var who = [
      el('span', { class: 'slot-name', 'data-name': true, text: o.member.name }),
      nowrap('slot-grade', o.member.grade + '年'),
    ];
    return el('button', {
      type: 'button',
      class: tall ? 'slot risky' : 'slot',
      'data-key': o.key,
      'data-swapped': !!o.swapped,
      'aria-pressed': o.onclick ? String(!!o.picked) : null,
      disabled: !o.onclick,
      onclick: o.onclick,
    }, [
      el('span', { class: 'badge' }, [nowrap('', o.badge), o.picked ? nowrap('badge-picked', '選択中') : null]),
      el('span', { class: 'slot-main' }, [
        el('span', { class: 'slot-line' }, [nowrap('slot-top', o.top), o.sec === undefined ? null : nowrap('slot-sec', ui.diff(o.sec))]),
        el('span', { class: 'slot-line' }, (tall
          ? [el('span', { class: 'slot-left' }, [el('span', { class: 'slot-line' }, who), slip('slot-slip', parts.hazard().weather.label + 'なら', o.slip)])]
          : who
        ).concat(el('span', { class: 'slot-right' }, o.right))),
      ]),
    ]);
  }

  // ---- 日ごとの見出しと予報：ありうる天候だけを、名前と％で（アクシデントの出る天候は、CSS が濃い色と印で目立たせる） ----

  function dayHead(title, forecast) {
    return el('div', { class: 'day' }, [
      el('div', {}, [el('h2', { 'data-nowrap': true, text: title }), nowrap('day-type', '予報 ' + forecast.label)]),
      el('ul', { class: 'day-odds' }, forecast.odds.map(function (o) {
        return el('li', { 'data-weather': o.key }, [nowrap('', o.label), el('strong', { 'data-nowrap': true, text: o.percent + '%' })]);
      })),
    ]);
  }

  // ---- 下に貼り付く帯：選んでいないときは合計と「おまかせに戻す」、選んでいるときはその部員の5つの能力。高さは同じ（称号は、あれば全部を、帯の上に重ねて出す） ----

  function totalText(diff) {
    return diff ? 'おまかせより ' + ui.span(diff) + (diff < 0 ? '速い' : '遅い') : 'おまかせと同じ';
  }

  function summary(diff, changed, onreset) {
    return el('div', { class: 'desk' }, [
      el('p', { class: 'desk-total', role: 'status' }, [
        nowrap('', '並びの合計'),
        el('strong', { 'data-nowrap': true, 'data-total': diff < 0 ? 'faster' : diff > 0 ? 'slower' : 'same', text: totalText(diff) }),
      ]),
      el('div', { class: 'desk-row' }, [
        el('p', {}, [nowrap('', '行を2つ、順に押すと'), nowrap('', '入れ替わる')]),
        parts.button({ label: 'おまかせに戻す', key: 'reset', disabled: !changed, onclick: onreset }),
      ]),
    ]);
  }

  function detail(member, place) {
    return el('div', { class: 'desk picked' }, [
      el('p', { class: 'desk-who' }, [
        nowrap('', place),
        el('span', { class: 'desk-name', 'data-name': true, text: member.name }),
        nowrap('desk-next', '相手の行を押す'),
      ]),
      parts.abilities(member.abilities),
      parts.titles(member.titles),
    ]);
  }

  // 一覧の下の空き。称号の帯は一覧に重なるので、いちばん下まで送れば、最後の行が帯の上に全部出るように。
  // 高さは、いる部員の称号の帯のうち、いちばん高いもの（帯と同じ中身を、見えないまま同じ場所に重ねて作る）。
  // 選んでいなくても空けておく（選ぶたびに空きを足し引きすると、最後まで送っているときに、行の場所が飛ぶ）。称号のある部員がいなければ、空きもない
  function honorsRoom(members) {
    var list = members.map(function (m) { return parts.titles(m.titles); }).filter(Boolean);
    return list.length ? el('div', { class: 'honors-room', 'aria-hidden': 'true' }, list) : null;
  }

  var SECOND_YEAR = {
    what: '故障のいない2年目', seed: 2, until: function (v) { return v.phase === 'entry' && v.year === 2; },
    want: function (v) { return !v.entry.unavailable.length; },
  };

  // 予報に、アクシデントの出る天候があるか
  function risky(forecast) {
    return forecast.odds.some(function (o) { return o.key === parts.hazard().weather.key; });
  }

  ui.registerScreen('entry', {
    render: function (local) {
      var view = ui.view();
      var entry = view.entry;
      var count = entry.sections.length;
      var slots = local.slots || autoSlots(view);
      var lineup = slots.slice(0, count);
      var picked = local.picked === undefined ? null : local.picked;
      var pickedSection = picked !== null && picked < count ? entry.sections[picked] : null;
      var people = {};
      view.members.forEach(function (m) { people[m.id] = m; });

      function common(i) {
        return {
          key: 'slot-' + i,
          member: people[slots[i]],
          picked: picked === i,
          swapped: !!local.swapped && local.swapped.indexOf(i) >= 0,
          onclick: function () { press(local, slots, count, i); },
        };
      }
      function sectionRow(section, i) {
        var o = common(i);
        var other = picked !== null && picked !== i;
        o.badge = section.name;
        o.top = section.trait;
        o.sec = entry.fits[slots[i]][i].sec;
        o.slip = entry.fits[slots[i]][i].slip;
        if (other && pickedSection) o.right = [trial(pickedSection.name + 'なら', entry.fits[slots[i]][picked])]; // この行の部員が、選んだ区間を走ったら
        else if (other) o.right = [trial(people[slots[picked]].name.split(' ')[0] + 'なら', entry.fits[slots[picked]][i], true)]; // 選んだ補欠が、この区間を走ったら
        else {
          o.right = section.abilities.map(function (a) {
            var have = o.member.abilities.filter(function (x) { return x.key === a.key; })[0];
            return stat(a.label, have.rank, have.value);
          });
        }
        return row(o);
      }
      function benchRow(i) {
        var o = common(i);
        o.badge = '補欠';
        o.top = '向く区間 ' + parts.suits(o.member.sections);
        o.right = [pickedSection ? trial(pickedSection.name + 'なら', entry.fits[slots[i]][picked]) : stat('総合', o.member.rank, o.member.total)];
        return row(o);
      }
      function outRow(id) {
        return row({ key: 'out-' + id, badge: '故障', top: '今年は走れない', member: people[id], right: [stat('総合', people[id].rank, people[id].total)] });
      }
      function group(head, rows) {
        return el('section', { class: 'slots' }, [head].concat(rows));
      }
      function leg(key) {
        return entry.sections.map(function (s, i) { return s.leg === key ? sectionRow(s, i) : null; });
      }

      return parts.screen({
        name: 'entry',
        scroll: true,
        head: parts.hud(view),
        body: [
          el('div', { class: 'lead' }, [
            el('h2', { text: '走る区間を決める' }),
            el('p', { text: '秒は、' + Dopa.config.race.weathers[0].label + 'でふつうに走ったときの目安（−は速い）' }), // 表の先頭は、何も効かない天候
          ]),
          group(dayHead('1日目（往路）', entry.forecast.out), leg('out')),
          group(dayHead('2日目（復路）', entry.forecast.back), leg('back')),
          group(el('h2', { text: '補欠' }), slots.slice(count).map(function (id, n) { return benchRow(count + n); }).concat(entry.unavailable.map(outRow))),
          honorsRoom(slots.map(function (id) { return people[id]; })),
        ],
        foot: [
          picked === null
            ? summary(total(entry, lineup) - total(entry, entry.auto), lineup.join() !== entry.auto.join(), function () {
              local.slots = null;
              local.swapped = null;
              ui.redraw();
            })
            : detail(people[slots[picked]], pickedSection ? pickedSection.name : '補欠'),
          parts.button({ label: 'この並びで走る', key: 'go', primary: true, onclick: function (event) { ui.act({ type: 'enter', lineup: lineup }, event); } }),
        ],
      });
    },
    sample: SECOND_YEAR,
    presets: [
      {
        // 4区を選んだ
        preset: 'swap',
        sample: SECOND_YEAR,
        open: function () { return { picked: 3 }; },
        // 低い画面でも、選んだ行が下の帯に隠れないように
        after: function (root) { root.querySelector('.slot[aria-pressed="true"]').scrollIntoView({ block: 'nearest' }); },
      },
      {
        // 2日とも雪がありうる予報。4区を選んで、ほかの部員の転倒の見込みが出ている（いちばん文字が多い）
        preset: 'snow',
        sample: {
          what: '2日とも予報に雪があり、ありうる天候が2日とも4つで、補欠がいる', seed: 9, until: function (v) { return v.phase === 'entry'; },
          want: function (v) {
            var days = [v.entry.forecast.out, v.entry.forecast.back];
            return days.every(function (f) { return risky(f) && f.odds.length > 3; }) && v.members.length - v.entry.unavailable.length > v.entry.sections.length;
          },
        },
        open: function () { return { picked: 3 }; },
        after: function (root) { root.querySelector('.slot[aria-pressed="true"]').scrollIntoView({ block: 'nearest' }); },
      },
      {
        // 1区と4区を入れ替えたあと
        preset: 'swapped',
        sample: {
          what: '故障のいない2年目で、1区と4区を入れ替えると、おまかせより速い', seed: 2, until: SECOND_YEAR.until,
          want: function (v) {
            var fits = v.entry.fits;
            var a = v.entry.auto[0];
            var b = v.entry.auto[3];
            return SECOND_YEAR.want(v) && fits[b][0].sec + fits[a][3].sec < fits[a][0].sec + fits[b][3].sec;
          },
        },
        open: function () {
          var slots = autoSlots(ui.view());
          var first = slots[0];
          slots[0] = slots[3];
          slots[3] = first;
          return { slots: slots, swapped: [0, 3] };
        },
      },
      {
        // 補欠を選んで、下まで送った
        preset: 'end',
        sample: {
          what: '4年目で、故障で走れない部員がいて、補欠もいる', seed: 28, until: function (v) { return v.phase === 'entry' && v.year === 4; },
          want: function (v) { return v.entry.unavailable.length > 0 && v.members.length - v.entry.unavailable.length > v.entry.sections.length; },
        },
        open: function () { return { picked: ui.view().entry.sections.length }; },
        after: function () { globalThis.scrollTo(0, document.documentElement.scrollHeight); },
      },
    ],
  });
})();
