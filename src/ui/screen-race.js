// 本番の画面（局面 race）。上から：リールと直前の区間の結果、いまの順位と推移、次の走者と声かけ、主ボタン。
// 高さ560に収める。まとまりごとに高さが決まっていて、何が起きても主ボタンも声のボタンも動かない（CSS）。
// 順位・秒差・区間賞・繰り上げは、どれも view.race の値をそのまま出す。
// 演出（M4）を差し込みやすいように、動くものごとに関数を分けてある：machine（リールが止まる）、standing（秒差と順位）、
// course（推移と往路・復路）、relay（襷が渡る）。
// local：{ call: 選んだ声の key（なければ声なし）}。走ると画面が出し直され、選びは外れる
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var el = ui.el;
  var parts = ui.parts;

  function text(cls, t) {
    return el('span', { class: cls || null, 'data-nowrap': true, text: t });
  }
  function find(list, key, value) {
    return list.filter(function (x) { return x[key] === value; })[0];
  }

  // ---- リール1本と、直前の区間の結果 ----

  function result(race, last) {
    if (!last) {
      return el('div', { class: 'run' }, [text('run-who', 'これからスタート'), text('', '1スピンで1区間を走る')]);
    }
    return el('div', { class: 'run', role: 'status' }, [
      el('span', { class: 'run-who' }, [text('', find(race.sections, 'no', last.section).name), el('span', { 'data-name': true, text: last.name })]),
      text('run-time', ui.time(last.time)),
      el('span', { class: 'run-place' }, [
        text('', '区間' + last.sectionRank + '位'),
        last.isPrize ? text('medal', '区間賞') : null,
        last.isRecord ? text('medal record', '区間新') : null,
      ]),
    ]);
  }

  function machine(view) {
    var race = view.race;
    var last = race.runs[race.runs.length - 1];
    var section = find(race.sections, 'no', last ? last.section : race.next); // 下に出ている結果の日。4区のあとも1日目
    return el('section', { class: 'machine' }, [
      el('div', { class: 'strip' }, [text('', view.raceName), text('', section.leg === 'out' ? '1日目（往路）' : '2日目（復路）')]),
      el('div', { class: 'lane' }, [
        el('div', { class: 'reels' }, [
          el('div', { class: 'reel' }, [parts.reelWindow(last && { tier: last.tier, label: last.tierLabel, gain: ui.diff(last.tierSec) })]),
        ]),
        result(race, last),
      ]),
    ]);
  }

  // ---- いまの順位と、前後の校 ----

  function gap(label, name, value) {
    return el('div', { class: 'gap' }, [text('gap-label', label), text('gap-name', name), text('gap-sec', value)]);
  }

  // team は { name, gapSec }。まだ走っていなければ「—」、いなければ「なし」
  function neighbor(label, team, started) {
    return team ? gap(label, team.name, ui.span(team.gapSec)) : gap(label, '', started ? 'なし' : '—');
  }

  function standing(race) {
    var started = race.rank !== null;
    return el('div', { class: 'standing' }, [
      el('div', { class: 'place' }, [
        el('p', { class: started ? 'place-now' : 'place-now idle', 'data-nowrap': true }, ['総合', el('strong', { text: started ? String(race.rank) : '—' }), started ? '位' : null]),
        text('place-goal', 'シード権は' + Dopa.config.race.seedRank + '位以内'),
      ]),
      el('div', { class: 'gaps' }, [
        gap('先頭との差', '', !started ? '—' : race.ahead ? ui.span(race.leaderGap) : 'なし（首位）'),
        neighbor('前', race.ahead, started),
        neighbor('後ろ', race.behind, started),
      ]),
    ]);
  }

  // ---- 順位の推移：往路と復路に分けて、区間ごとの総合順位 ----

  function half(race, key, label) {
    var leg = race.legs[key];
    return el('div', { class: 'half', role: 'group', 'aria-label': label }, [
      el('p', { class: 'half-title' }, [text('', label + ' ' + (leg ? leg.rank + '位' : '—')), leg && leg.won ? text('medal', label + '優勝') : null]),
      el('div', { class: 'cells' }, race.sections.map(function (s, i) {
        if (s.leg !== key) return null;
        var rank = race.rankHistory[i];
        return el('div', { class: 'cell', 'data-now': i === race.rankHistory.length - 1 }, [
          text('cell-name', s.name),
          text('cell-rank', rank === undefined ? '—' : rank + '位'),
        ]);
      })),
    ]);
  }

  function course(race) {
    return el('div', { class: 'course' }, [half(race, 'out', '往路'), half(race, 'back', '復路')]);
  }

  // ---- 次の走者と声かけ ----

  function relay(view, chosen, onchoose) {
    var race = view.race;
    var section = find(race.sections, 'no', race.next);
    var runner = find(view.members, 'id', race.lineup[race.next - 1].memberId);
    var nerve = find(runner.abilities, 'key', 'nerve');
    var last = race.runs[race.runs.length - 1];
    var newDay = last && find(race.sections, 'no', last.section).leg !== section.leg;
    return el('section', { class: 'relay' }, [
      race.nextHandoffLost
        ? el('p', { class: 'relay-title lost', role: 'status', 'data-nowrap': true, text: '襷がつながらない（繰り上げスタート）' })
        : el('p', { class: 'relay-title', 'data-nowrap': true, text: newDay ? '次の走者（ここから2日目の復路）' : '次の走者' }),
      el('p', { class: 'relay-section' }, [text('relay-no', section.name), text('', section.trait)]),
      el('div', { class: 'relay-runner' }, [
        el('span', { class: 'relay-name', 'data-name': true, text: runner.name }),
        text('', runner.grade + '年'),
        el('span', { class: 'relay-nerve', 'data-nowrap': true }, [nerve.label + ' ', parts.rank(nerve.rank, nerve.value)]),
      ]),
      el('div', { class: 'calls', role: 'group', 'aria-label': '声かけ' }, race.calls.map(function (c) {
        return parts.button({
          label: c.label,
          key: 'call-' + c.key,
          note: c.note,
          pressed: c.key === chosen,
          disabled: race.callsLeft === 0,
          onclick: function () { onchoose(c.key === chosen ? null : c.key); },
        });
      }).concat(el('p', { class: 'calls-left' }, [text('', '残り'), el('strong', { 'data-nowrap': true, text: race.callsLeft + '回' })]))),
    ]);
  }

  // 8区間が終わったあと
  function finish(race) {
    return el('section', { class: 'relay finish', role: 'status' }, [
      el('p', { 'data-nowrap': true, text: race.sections.length + '区間を走り終えた' }),
      el('p', { class: 'finish-rank', 'data-nowrap': true, text: '総合' + race.rank + '位' }),
      el('p', { 'data-nowrap': true, text: '合計 ' + ui.time(find(race.standings, 'isMine', true).total) }),
    ]);
  }

  ui.registerScreen('race', {
    render: function (local) {
      var view = ui.view();
      var race = view.race;
      var call = local.call ? find(race.calls, 'key', local.call) : null;
      return parts.screen({
        name: 'race',
        head: parts.hud(view),
        body: [
          machine(view),
          el('section', { class: 'score' }, [standing(race), course(race)]),
          race.done ? finish(race) : relay(view, local.call, function (key) {
            local.call = key;
            ui.redraw();
          }),
        ],
        foot: [
          race.done
            ? parts.button({ label: '結果へ', key: 'go', primary: true, onclick: function () { ui.act({ type: 'next' }); } })
            : parts.button({ label: call ? '「' + call.label + '」でスピン' : 'スピン', key: 'go', primary: true, onclick: function () { ui.act({ type: 'run', call: call ? call.key : null }); } }),
        ],
      });
    },
    // ?seed= がなければ、見本 mid と同じ大会の、1区の前
    open: function (seed) {
      if (ui.fixedSeed() === null) at({ seed: 1, year: 4, runs: 0 });
      else ui.sample.phase('race', seed);
    },
    presets: [
      {
        // 直前がブレーキ、前と後ろに校がいて、「行け！」を選んだ
        preset: 'mid',
        open: function () {
          at({ seed: 1, year: 4, runs: 3 });
          return { call: 'push' };
        },
      },
      {
        // 首位で往路優勝。直前が区間新
        preset: 'top',
        open: function () { at({ seed: 26, year: 4, runs: 4 }); },
      },
      {
        // 次が繰り上げスタート。声の残りが0
        preset: 'handoff',
        open: function () { at({ seed: 1, year: 3, runs: 7, ai: { call: 'push' } }); },
      },
      {
        // 8区間が終わった。8区が区間賞
        preset: 'done',
        open: function () { at({ seed: 21, year: 4, runs: 8 }); },
      },
    ],
  });

  // その年の大会で、runs 区間を走り終えた所まで進める
  function at(o) {
    ui.sample.reach({ seed: o.seed, ai: o.ai, until: function (v) { return v.phase === 'race' && v.year === o.year && v.race.runs.length === o.runs; } });
  }
})();
