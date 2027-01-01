// 区間エントリーの画面（局面 entry。D-076）。問いは1つ：「この並びで走る？」。いちばん速い並び（view.entry.best）がはじめから入っていて、主ボタンだけで進む。
//   走る8人の小さいカード（1日目・2日目に分けて、見出しに予報）：区間・顔・姓・その区間の力。予報の天候に強い人は、丸い印が光る。雪で転びうる区間だけ、上の縁に「転倒 32%」。
//   カードを押すと、「4区を、だれに走らせる？」の板：走れる全員から選ぶ（いまの人が先頭、2番目が黄色い印の人。残りは、その区間の力が強い順）。押すと、すぐ入る：選んだ人といまの人が、場所を入れ替わる。
//     黄色い印（best）は、板を開いたときの並びから替えて、全体がいちばん速くなる人。だれに替えても速くならなければ、いまの人（D-077）。
//   緑の帯：はじめは「いちばん速い並び」。替えたら、いちばん速い並びより何秒おそくなるか。
//   「全員の能力を見る」：全員を共通の選手の行で（走る区間に効く能力の強調つき）。下から出す板で。
// local：{ slots: [部員の id。先頭から、区間の数だけが1区から順の走者、残りが補欠], at: 板を開いている区間（0が1区）, base: 板を開いたときの slots, table: 全員の能力の板を開いているか }
// - 適性・秒・転倒の見込みは view.entry.fits のまま。画面でするのは、並びの合計（sec の足し算）と、いちばん速い並びとの差だけ（docs/api.md 7節）
// - 天候は、予報の見出しと、fits の slip（雪だったときの転倒の見込み。起きない区間は null）だけ。秒には混ぜない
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

  // 予報：転倒が起きうる天候があれば、その％。なければ、予報の名前だけ
  function risk(forecast) {
    return forecast.odds.filter(function (o) { return o.key === parts.hazard().weather.key; })[0];
  }
  // 見出し：「1日目　雪 25%」
  function day(name, forecast) {
    var r = risk(forecast);
    return el('div', { class: 'day' }, [el('h2', { 'data-nowrap': true, text: name }), r ? el('strong', { class: 'snow-chip', 'data-nowrap': true, text: r.label + ' ' + r.percent + '%' }) : text('day-sky', forecast.label)]);
  }
  function slipText(slip) {
    return parts.hazard().weather.label + 'なら' + parts.hazard().label + ' ' + slip + '%';
  }
  function slipShort(slip) { return parts.hazard().label + ' ' + slip + '%'; } // せまい所。雪のことは、見出しの札か、板の1行目で分かる
  function byId(view) {
    var people = {};
    view.members.forEach(function (m) { people[m.id] = m; });
    return people;
  }

  // ---- 緑の帯 ----

  // いちばん速い並びより、何秒おそいか。sec は整数にしたものの和なので、まれに 0 以下になる（そのときは「同じ速さ」）
  function late(entry, lineup) { return total(entry, lineup) - total(entry, entry.best); }
  function isBest(entry, lineup) { return lineup.join() === entry.best.join(); }
  function speed(entry, lineup) {
    var diff = late(entry, lineup);
    return isBest(entry, lineup) ? 'いちばん速い' : diff > 0 ? [ui.span(diff), el('small', { text: ' おそくなる' })] : 'いちばんと同じ速さ';
  }

  // ---- 板：この区間を、だれに走らせる？ ----

  // 黄色い印を付ける人：base の at 番目の人と場所を入れ替えて、全体の合計がいちばん小さくなる人。同じ秒なら、いまの人 → list の順。
  // いちばん速い並びのときは、いつもいまの人（sec は整数なので、まれに、足し算だけが小さくなる人がいる）
  function fastestAt(entry, base, at, list) {
    var count = entry.sections.length;
    if (isBest(entry, base.slice(0, count))) return base[at];
    function sum(id) { return total(entry, crossed(base, at, base.indexOf(id)).slice(0, count)); }
    return list.reduce(function (a, id) { return sum(id) < sum(a) ? id : a; }, base[at]);
  }

  // o：{ at: 区間（0が1区）, base: 開いたときの並び, slots: いまの並び, onpick(id) }
  function runnerSheet(view, o) {
    var entry = view.entry;
    var count = entry.sections.length;
    var section = entry.sections[o.at];
    var people = byId(view);
    var now = o.base[o.at]; // 開いたときの走者
    var chosen = o.slots[o.at];
    var list = o.base.slice().sort(function (a, b) {
      return (b === now) - (a === now) || entry.fits[b][o.at].value - entry.fits[a][o.at].value || o.base.indexOf(a) - o.base.indexOf(b);
    });
    var tip = fastestAt(entry, o.base, o.at, list);
    list = [now].concat(tip === now ? [] : tip, list.filter(function (id) { return id !== now && id !== tip; }));
    function place(i) { return i < count ? entry.sections[i].name : '補欠'; }
    return {
      title: section.name + 'を、だれに走らせる？',
      body: [
        parts.look(section.short + '。' + section.abilities.map(function (a) { return a.label; }).join('と') + 'が効く' + (entry.fits[now][o.at].slip === null ? '' : '。' + parts.hazard().label + 'は、' + parts.hazard().weather.label + 'のとき')),
        el('div', { class: 'runners' }, [parts.choose({
          group: 'runner', label: section.name + 'を走る人', size: 'big', value: chosen, onchange: o.onpick,
          options: list.map(function (id) {
            var m = people[id];
            var fit = entry.fits[id][o.at];
            return {
              key: id, title: ui.surname(m.name), best: id === tip, face: m.face, sash: view.school.color, onface: function () { ui.profile.open(id); },
              sub: [(id === now ? 'いまの' : '') + place(o.base.indexOf(id)), fit.slip !== null ? slipShort(fit.slip) : m.like ? m.like.label : null].filter(Boolean).join('・'),
              figure: { label: section.name + 'の力', value: parts.rank(fit.rank, fit.value) },
            };
          }),
        })]),
      ],
      foot: [parts.change({
        lead: (chosen === now ? 'いまの並びは、' : ui.surname(people[chosen].name) + 'に替えると、') + '全体で',
        to: speed(entry, o.slots.slice(0, count)),
        note: chosen === now ? null : ui.surname(people[now].name) + 'は ' + place(o.slots.indexOf(now)) + 'へ',
      })],
    };
  }

  // ---- 板：全員の能力（共通の選手の行） ----

  function abilities(view, slots) {
    var entry = view.entry;
    var count = entry.sections.length;
    var people = byId(view);
    function row(i) {
      var id = slots[i];
      var section = i < count ? entry.sections[i] : null;
      var slip = section && entry.fits[id][i].slip;
      return {
        member: people[id],
        tag: section ? { text: section.name, tone: 'section' } : { text: '補欠', tone: 'rest' },
        side: section ? [ui.diff(entry.fits[id][i].sec)] : null,
        marks: section ? section.abilities.map(function (a) { return a.key; }) : [],
        above: slip === null ? null : el('p', { class: 'slip-note' }, [text('snow-chip', slipText(slip))]), // 雪なら転ぶ区間の行のすぐ上にだけ
        lit: entry.lit.indexOf(id) >= 0,
      };
    }
    function group(name, rows, legend) {
      return rows.length ? el('section', { class: 'slots' }, [
        el('div', { class: 'slots-head' }, [el('h2', { 'data-nowrap': true, text: name }), legend || null]), parts.roster({ name: 'entry', sash: view.school.color, rows: rows }),
      ]) : null;
    }
    function leg(key) { return entry.sections.map(function (s, i) { return s.leg === key ? row(i) : null; }).filter(Boolean); }
    return [
      group('1日目（往路）', leg('out'), el('p', { class: 'legend' }, [el('span', { 'data-nowrap': true }, [el('i', { 'aria-hidden': 'true' }), '＝区間に効く']), text('', '秒は−が速い')])),
      group('2日目（復路）', leg('back')),
      group('走らない部員', slots.slice(count).map(function (_, n) { return row(count + n); }).concat(entry.unavailable.map(function (id) { return { member: people[id], tag: { text: '故障', tone: 'bad' } }; }))),
    ];
  }

  ui.registerScreen('entry', {
    render: function (local) {
      var view = ui.view();
      var entry = view.entry;
      var count = entry.sections.length;
      var slots = local.slots || firstSlots(view);
      var lineup = slots.slice(0, count);
      var changed = !isBest(entry, lineup);
      var people = byId(view);
      function cards(leg) {
        return parts.openers(entry.sections.map(function (s, i) {
          if (s.leg !== leg) return null;
          var m = people[lineup[i]];
          var fit = entry.fits[m.id][i];
          return parts.opener({
            key: 'slot-' + i, face: m.face, sash: view.school.color, title: ui.surname(m.name), mark: m.like && parts.like(m.like, entry.lit.indexOf(m.id) >= 0), sub: s.name,
            value: fit.rank + ' ' + fit.value, own: entry.best[i] !== m.id, flag: fit.slip === null ? null : slipShort(fit.slip), label: s.name + 'を走る人を替える',
            onclick: function () { Object.assign(local, { at: i, base: slots }); ui.redraw(); },
          });
        }).filter(Boolean));
      }
      var hurt = entry.unavailable.map(function (id) { return ui.surname(people[id].name); });
      return parts.screen({
        name: 'entry',
        scroll: true,
        head: parts.hud(view),
        body: [
          parts.ask('この並びで走る？'),
          parts.look(entry.lit.length ? '光る印の人は、予報の天候に強い' : '替えたい区間があれば、押す'),
          day('1日目', entry.forecast.out),
          cards('out'),
          day('2日目', entry.forecast.back),
          cards('back'),
          hurt.length ? parts.look('故障で走れない：' + hurt.join('・')) : null,
          parts.links([
            changed ? parts.link('いちばん速い並びに戻す', 'reset', function () { local.slots = null; ui.redraw(); }) : null,
            parts.link('全員の能力を見る', 'table', function () { local.table = true; ui.redraw(); }),
          ]),
        ],
        foot: [
          parts.change({ lead: changed ? '自分で替えた並びは、全体で' : 'この並びは', to: speed(entry, lineup) }),
          parts.button({ label: 'この並びで走る', key: 'go', primary: true, onclick: function (event) { ui.act({ type: 'enter', lineup: lineup }, event); } }),
        ],
      });
    },
    sheet: function (local) {
      var view = ui.view();
      if (local.at !== undefined) {
        return Object.assign(runnerSheet(view, {
          at: local.at, base: local.base, slots: local.slots || local.base,
          onpick: function (id) { local.slots = crossed(local.base, local.at, local.base.indexOf(id)); ui.redraw(); },
        }), { onclose: function () { local.at = undefined; ui.redraw(); } });
      }
      return local.table ? { title: '全員の能力', body: abilities(view, local.slots || firstSlots(view)), onclose: function () { local.table = false; ui.redraw(); } } : null;
    },
    sample: {
      what: '故障のいない2年目', seed: 2, until: function (v) { return v.phase === 'entry' && v.year === 2; },
      want: function (v) { return !v.entry.unavailable.length; },
    },
    presets: [
      {
        // 2日とも雪がありうる予報（4区と5区のカードに「雪なら転倒」）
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
        // 4区のカードを押した板。全員に、4区の力と、雪なら転ぶ見込みが出る。故障の部員もいる
        preset: 'pick',
        sample: {
          what: '1日目の予報に雪があり、4区の走者に称号が2つ以上あって、故障の部員と補欠がいる', seed: 44, until: function (v) { return v.phase === 'entry'; },
          want: function (v) {
            var runner = v.members.filter(function (m) { return m.id === v.entry.best[3]; })[0];
            return !!risk(v.entry.forecast.out) && runner.titles.length > 1 && v.entry.unavailable.length > 0 && v.members.length - v.entry.unavailable.length > v.entry.sections.length;
          },
        },
        open: function () { return { at: 3, base: firstSlots(ui.view()) }; },
      },
      {
        // 「全員の能力を見る」を押したところ
        preset: 'all',
        sample: {
          what: '1日目の予報に雪があり、4区の走者に称号が2つ以上あって、故障の部員と補欠がいる', seed: 44, until: function (v) { return v.phase === 'entry'; },
          want: function (v) {
            var runner = v.members.filter(function (m) { return m.id === v.entry.best[3]; })[0];
            return !!risk(v.entry.forecast.out) && runner.titles.length > 1 && v.entry.unavailable.length > 0 && v.members.length - v.entry.unavailable.length > v.entry.sections.length;
          },
        },
        open: function () { return { table: true }; },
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
