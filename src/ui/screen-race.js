// 本番の画面（局面 race）。上から：リールと直前の区間の結果、いまの順位と推移、次の走者と声かけ、主ボタン。
// 高さ560に収める。まとまりごとに高さが決まっていて、何が起きても主ボタンも声のボタンも動かない（CSS）。
// 順位・秒差・区間賞・繰り上げは、どれも view.race の値をそのまま出す。
// 演出（motion.js）の段：reel（リールが止まる）→ gap（先頭との差）→ rank（順位と前後の校・推移）→ sash（襷が渡る）。
// どのまとまりも、まだ来ていない段の値は cue.before.race（走る前の値）で描く。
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

  // 段 beat の値を見せてよいか（演出していなければ、いつもよい）
  function reached(cue, beat) {
    return !cue || cue.reached(beat);
  }
  function during(cue, beat) {
    return !!cue && cue.name === beat;
  }

  // ---- リール1本と、直前の区間の結果 ----

  // reel の段の3つの区切りのうち、2つは回っていて、最後の1つで止まる
  var SPIN_STEPS = 2;
  function spinning(cue) {
    return during(cue, 'reel') && cue.step < SPIN_STEPS;
  }

  function who(race, run) {
    return el('span', { class: 'run-who' }, [text('', find(race.sections, 'no', run.section).name), el('span', { 'data-name': true, text: run.name })]);
  }

  function result(race, last, cue) {
    if (!last) {
      return el('div', { class: 'run' }, [text('run-who', 'これからスタート'), text('', '1スピンで1区間を走る')]);
    }
    if (spinning(cue)) {
      return el('div', { class: 'run' }, [who(race, last), last.call ? text('', '「' + find(race.calls, 'key', last.call).label + '」') : null, text('', '走っている')]);
    }
    return el('div', { class: 'run', role: cue ? null : 'status' }, [
      who(race, last),
      text('run-time', ui.time(last.time)),
      el('span', { class: 'run-place' }, [
        text('', '区間' + last.sectionRank + '位'),
        last.isPrize ? text('medal', '区間賞') : null,
        last.isRecord ? text('medal record', '区間新') : null,
      ]),
    ]);
  }

  function machine(view, cue) {
    var race = view.race;
    var last = race.runs[race.runs.length - 1];
    var section = find(race.sections, 'no', last ? last.section : race.next); // 下に出ている結果の日。4区のあとも1日目
    // 止まったばかりの役は、跳ねるか沈む（data-hit。reel の終わりで動き、gap のあいだは形だけ残る）
    var hit = !spinning(cue) && (during(cue, 'reel') || during(cue, 'gap'));
    return el('section', { class: 'machine' }, [
      el('div', { class: 'strip' }, [text('', view.raceName), text('', section.leg === 'out' ? '1日目（往路）' : '2日目（復路）')]),
      el('div', { class: 'lane' }, [
        el('div', { class: 'reels' }, [
          el('div', { class: 'reel', 'data-hit': hit && last.tier }, [
            spinning(cue) ? parts.spinWindow(cue) : parts.reelWindow(last && { tier: last.tier, label: last.tierLabel, gain: ui.diff(last.tierSec) }),
          ]),
        ]),
        result(race, last, cue),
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

  function neighbors(race) {
    var started = race.rank !== null;
    return [neighbor('前', race.ahead, started), neighbor('後ろ', race.behind, started)];
  }

  // gap の段：先頭との差だけが新しくなる。前の値があれば、縮んだか広がったかを大きく出す（前後の校の行の場所を使う）。
  // 首位になっても「首位」とは言わない（順位は次の段）
  function moved(race, run) {
    var way = run.gapAfter > run.gapBefore ? ['wide', '広がった'] : run.gapAfter < run.gapBefore ? ['close', '縮んだ'] : ['same', '変わらない'];
    return [
      el('div', { class: 'gap gap-new' }, [text('gap-label', '先頭との差'), text('gap-sec', ui.span(run.gapAfter))]),
    ].concat(run.gapBefore === null ? neighbors(race) : el('p', { class: 'gap-move', 'data-move': way[0] }, [
      text('gap-from', ui.span(run.gapBefore) + 'から'),
      text('gap-way', way[1]),
    ]));
  }

  // rank の段：いくつ動いたか。1区のあと（前の順位がない）は、いつもの1行
  function climb(run) {
    var up = run.rankBefore - run.rankAfter;
    return el('span', { class: 'place-move', 'data-move': up > 0 ? 'up' : 'down', 'data-nowrap': true }, [
      el('strong', { text: (up > 0 ? '▲' : '▼') + Math.abs(up) }),
      run.rankBefore + '位から',
    ]);
  }

  // race：いま見せてよい順位の側の race（rank の段までは、走る前のもの）
  function standing(race, cue) {
    var started = race.rank !== null;
    var run = cue && cue.find('sectionRun');
    return el('div', { class: 'standing' }, [
      el('div', { class: 'place' }, [
        el('p', { class: started ? 'place-now' : 'place-now idle', 'data-nowrap': true }, ['総合', el('strong', { text: started ? String(race.rank) : '—' }), started ? '位' : null]),
        during(cue, 'rank') && run.rankBefore !== null ? climb(run) : text('place-goal', 'シード権は' + Dopa.config.race.seedRank + '位以内'),
      ]),
      el('div', { class: 'gaps' }, during(cue, 'gap')
        ? moved(race, run)
        : [gap('先頭との差', '', !started ? '—' : race.ahead ? ui.span(race.leaderGap) : 'なし（首位）')].concat(neighbors(race))),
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

  // no 区を走る部員（lineup の1行に、いまの本番力を足して描く）
  function runner(view, no) {
    var section = find(view.race.sections, 'no', no);
    var member = find(view.members, 'id', view.race.lineup[no - 1].memberId);
    var nerve = find(member.abilities, 'key', 'nerve');
    return [
      el('p', { class: 'relay-section' }, [text('relay-no', section.name), text('', section.trait)]),
      el('div', { class: 'relay-runner' }, [
        el('span', { class: 'relay-name', 'data-name': true, text: member.name }),
        text('', member.grade + '年'),
        el('span', { class: 'relay-nerve', 'data-nowrap': true }, [nerve.label + ' ', parts.rank(nerve.rank, nerve.value)]),
      ]),
    ];
  }

  // onchoose がなければ、押しても何も選ばれない。resting：演出のあいだの、選べない見た目
  function calls(race, chosen, onchoose, resting) {
    return el('div', { class: 'calls', role: 'group', 'aria-label': '声かけ' }, race.calls.map(function (c) {
      return parts.button({
        label: c.label,
        key: 'call-' + c.key,
        note: c.note,
        pressed: c.key === chosen,
        disabled: !resting && race.callsLeft === 0,
        resting: resting,
        onclick: race.callsLeft === 0 || race.done ? null : function () { onchoose(c.key === chosen ? null : c.key); },
      });
    }).concat(el('p', { class: 'calls-left' }, [text('', '残り'), el('strong', { 'data-nowrap': true, text: race.callsLeft + '回' })])));
  }

  function title(race, prefix) {
    var last = race.runs[race.runs.length - 1];
    var newDay = last && find(race.sections, 'no', last.section).leg !== find(race.sections, 'no', race.next).leg;
    return race.nextHandoffLost
      ? { lost: true, text: '襷がつながらない（繰り上げスタート）' }
      : { lost: false, text: prefix + (newDay ? '（ここから2日目の復路）' : '') };
  }

  function relay(view, chosen, onchoose) {
    var race = view.race;
    var t = title(race, '次の走者');
    return el('section', { class: 'relay' }, [
      el('p', { class: t.lost ? 'relay-title lost' : 'relay-title', role: t.lost ? 'status' : null, 'data-nowrap': true, text: t.text }),
    ].concat(runner(view, race.next), calls(race, chosen, onchoose, false)));
  }

  // sash の段より前：いま走っている部員（走り終えた部員）。声は選べない見た目
  function running(view, cue, onchoose) {
    var race = view.race;
    return el('section', { class: 'relay' }, [
      el('p', { class: 'relay-title', 'data-nowrap': true, text: spinning(cue) ? 'いま走っている' : '走り終えた' }),
    ].concat(runner(view, race.runs[race.runs.length - 1].section), calls(race, null, onchoose, true)));
  }

  // sash の段：襷の色の帯が、走り終えた部員（左）から次の部員（右）へ渡る。繰り上げなら、途中で2つに切れる
  function handoff(view, onchoose) {
    var race = view.race;
    var t = title(race, '襷をつなぐ');
    function side(no) {
      return el('div', { class: 'baton-side' }, [
        text('relay-no', find(race.sections, 'no', no).name),
        el('span', { class: 'relay-name', 'data-name': true, text: race.lineup[no - 1].name }),
      ]);
    }
    return el('section', { class: 'relay' }, [
      el('p', { class: t.lost ? 'relay-title lost' : 'relay-title', 'data-nowrap': true, text: t.text }),
      el('div', { class: t.lost ? 'baton lost' : 'baton', 'data-sash': view.school.color }, [
        side(race.runs[race.runs.length - 1].section),
        side(race.next),
        el('div', { class: 'baton-track', 'aria-hidden': 'true' }, [
          el('span', { class: 'baton-band' }),
          t.lost ? el('span', { class: 'baton-band torn' }) : null,
        ]),
      ]),
      calls(race, null, onchoose, true),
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

  // 見本の条件
  function lastRun(v) { return v.race.runs[v.race.runs.length - 1]; }
  function beforeThree(v) { return v.phase === 'race' && v.race.next === 3; }
  function afterThree(v) { return v.phase === 'race' && v.race.next === 4; }
  // 往路が終わって、復路の前
  function overnight(v) {
    var r = v.race;
    return v.phase === 'race' && r.next > 1 && r.sections[r.next - 1].leg === 'back' && r.sections[r.next - 2].leg === 'out';
  }

  var RISE = {
    what: '3区が快走と区間賞で、順位が上がる', seed: 2, press: true, until: beforeThree,
    want: function (v, before) { return lastRun(v).tier === 'fast' && lastRun(v).isPrize && v.race.rank < before.race.rank; },
  };

  ui.registerScreen('race', {
    render: function (local, cue) {
      var view = ui.view();
      var race = view.race;
      var placed = reached(cue, 'rank') ? race : cue.before.race; // 順位の側の値
      var call = local.call ? find(race.calls, 'key', local.call) : null;
      function onchoose(key) {
        local.call = key;
        ui.redraw();
      }
      return parts.screen({
        name: 'race',
        head: parts.hud(view),
        body: [
          machine(view, cue),
          el('section', { class: 'score' }, [standing(placed, cue), course(placed)]),
          during(cue, 'sash') ? handoff(view, onchoose)
            : cue ? running(view, cue, onchoose)
              : race.done ? finish(race) : relay(view, local.call, onchoose),
        ],
        foot: [
          parts.button({
            label: cue ? ui.motion.skipLabel : race.done ? '結果へ' : call ? '「' + call.label + '」でスピン' : 'スピン',
            key: 'go',
            primary: true,
            onclick: function (event) { ui.act(race.done ? { type: 'next' } : { type: 'run', call: call ? call.key : null }, event); },
          }),
        ],
      });
    },
    // 順位が変わらなければ rank はない（1区のあとは必ずある）。8区のあとは、渡す相手がいない
    beats: function (cue) {
      var run = cue.find('sectionRun');
      if (!run) return [];
      return ['reel', 'gap'].concat(run.rankBefore === run.rankAfter ? [] : 'rank', cue.find('raceFinished') ? [] : 'sash');
    },
    steps: { reel: SPIN_STEPS + 1 },
    sample: { what: '4年目の、1区の前', seed: 1, until: function (v) { return v.phase === 'race' && v.year === 4 && !v.race.runs.length; } },
    presets: [
      {
        // 「行け！」を選んだ
        preset: 'mid',
        sample: {
          what: '4区の前。直前がブレーキで、前と後ろに校がいて、次の部員の本番力がA以上でない', seed: 1, until: afterThree,
          want: function (v) {
            var nerve = find(find(v.members, 'id', v.race.lineup[v.race.next - 1].memberId).abilities, 'key', 'nerve').rank;
            return lastRun(v).tier === 'brake' && !!v.race.ahead && !!v.race.behind && nerve !== 'S' && nerve !== 'A';
          },
        },
        open: function () { return { call: 'push' }; },
      },
      {
        preset: 'top',
        sample: {
          what: '往路が終わって、首位で往路優勝。直前が区間新', seed: 26, until: overnight,
          want: function (v) { return v.race.rank === 1 && v.race.legs.out.won && lastRun(v).isRecord; },
        },
      },
      {
        preset: 'handoff',
        sample: {
          what: '最後の区間が繰り上げスタートで、声の残りが0', seed: 1, ai: { call: 'push' }, until: function (v) { return v.phase === 'race' && v.race.next === v.race.sections.length; },
          want: function (v) { return v.race.nextHandoffLost && v.race.callsLeft === 0; },
        },
      },
      {
        preset: 'done',
        sample: { what: '全部の区間が終わり、最後の区間が区間賞', seed: 21, until: function (v) { return v.phase === 'race' && v.race.done; }, want: function (v) { return lastRun(v).isPrize; } },
      },
      // ここから、演出の途中で止めたもの
      {
        // 3区が走っている。順位は前のまま
        preset: 'reel',
        sample: RISE,
        hold: { beat: 'reel' },
      },
      {
        // 順位はまだ前のまま
        preset: 'gap',
        sample: {
          what: '3区がブレーキで、先頭との差が30秒以上広がり、順位も変わる', seed: 1, press: true, until: beforeThree,
          want: function (v, before) { return lastRun(v).tier === 'brake' && v.race.leaderGap - before.race.leaderGap >= 30 && v.race.rank !== before.race.rank; },
        },
        hold: { beat: 'gap' },
      },
      {
        preset: 'rank',
        sample: RISE,
        hold: { beat: 'rank' },
      },
      {
        // 襷が、3区から4区へ渡る途中
        preset: 'sash',
        sample: {
          what: RISE.what + '。4区へ襷がつながる', seed: 2, press: true, until: beforeThree,
          want: function (v, before) { return RISE.want(v, before) && !v.race.nextHandoffLost; },
        },
        hold: { beat: 'sash' },
      },
      {
        preset: 'lost',
        sample: {
          what: '襷が途切れ、最後の区間が繰り上げスタート', seed: 1, ai: { call: 'push' }, press: true,
          until: function (v) { return v.phase === 'race' && v.race.next === v.race.sections.length - 1; }, want: function (v) { return v.race.nextHandoffLost; },
        },
        hold: { beat: 'sash' },
      },
    ],
  });
})();
