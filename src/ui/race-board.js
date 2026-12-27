// 本番の順位表（結果を見る時に出る。押せない）と、「順位表を見る」の板の中身（区間ごとの順位、往路と復路、全16校）。見た目は src/styles/race-board.css。
// 数はどれも view.race の standings・rankHistory・legs・accidents・handoff のまま
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var el = ui.el;
  var parts = ui.parts;

  function text(cls, t) {
    return el('span', { class: cls || null, 'data-nowrap': true, text: t });
  }
  function slipOf(team, slips) {
    return slips.filter(function (a) { return a.isMine === team.isMine && a.name === team.name; })[0];
  }

  // 高さの低い画面で出す校の数（高い画面では全部。どの高さで何校かは CSS が決める）
  var SIZES = [6, 9];

  // 順位表の1行。slip：直前の区間のアクシデント。showSec：先頭との差の代わりに、その秒を出す。move：いくつ動いたか（自分の行だけ。なければ null）
  function row(team, slip, showSec, move, attrs) {
    return el('span', Object.assign({ class: 'row', 'data-mine': team.isMine, 'data-slip': slip && slip.key, 'data-goal': team.rank === Dopa.config.race.seedRank }, attrs), [
      text('row-rank', String(team.rank)),
      el('span', { class: 'row-name', 'data-name': true, text: team.name }),
      showSec && slip ? text('row-gap row-slip', ui.diff(slip.sec)) : move ? text('row-gap row-move', move) : text('row-gap', ui.span(team.gapSec)),
    ]);
  }

  // 行の動き：前の並びでいた所から、いくつぶん動いてくるか（--from6・--from9・--from16。その大きさの表の行の数。前にいなかった校は、その場で）
  function slide(from, sets, teams, i) {
    var was = from.map(function (t) { return t.isMine === teams[i].isMine && t.name === teams[i].name; }).indexOf(true);
    return SIZES.concat(teams.length).map(function (n, k) {
      var now = k < SIZES.length ? sets[k] : teams.map(function (_, at) { return at; });
      var old = k < SIZES.length ? shown(from, n) : now;
      return '--from' + n + ': ' + (now.indexOf(i) < 0 || old.indexOf(was) < 0 ? 0 : old.indexOf(was) - now.indexOf(i));
    }).join('; ');
  }
  // n 校の表に出す校。1位・シード権の境目・自分・前・後ろは、いつもいる。残りは、順位が自分に近い校
  function shown(teams, n) {
    return ui.raceNearest(teams, [0, Dopa.config.race.seedRank - 1], n);
  }

  // i 番目の行の印。data-in6・data-in9：その大きさの表にいる。data-skip6・data-skip9：その表で、すぐ下の順位が飛ぶ
  function membership(sets, i) {
    var attrs = {};
    sets.forEach(function (set, k) {
      var at = set.indexOf(i);
      attrs['data-in' + SIZES[k]] = at >= 0;
      attrs['data-skip' + SIZES[k]] = at >= 0 && at < set.length - 1 && set[at + 1] !== i + 1;
    });
    return attrs;
  }

  // 襷がつながらない線（view.race.handoff の lineSec。なければ limitSec）を、並んだ行（teams の順）の中の、超えた校のすぐ上に入れる。だれも超えていなければ、いちばん下。
  // 超えた校の行には印（data-over）を付ける。handoff が null なら、線を出さない。
  // 線の場所と「先頭から○分」が同じときだけ、分を書く（一斉スタートや繰り上げのあとは、合計の差の中の線の場所がずれる）。
  // hurry：自分の大学が線まであと何秒か（板の中で、近くて、強く見せるときだけ。なければ null）。
  // sets：低い画面の表に出す校（6校・9校）。線のすぐ上の順位が表に出ていなければ、線の上に「…」の細い行を入れる（data-in6・data-in9 の表だけ。
  // ないと、最後の行の次の順位から、もうつながらないと読める）
  function cutoff(rows, teams, handoff, hurry, sets) {
    if (!handoff) return rows;
    var limitSec = handoff.limitSec;
    var lineSec = handoff.lineSec === undefined || handoff.lineSec === null ? limitSec : handoff.lineSec;
    var over = teams.filter(function (t) { return t.gapSec >= lineSec; }).length;
    rows.slice(rows.length - over).forEach(function (n) { n.setAttribute('data-over', ''); });
    var above = rows.length - over - 1; // 線のすぐ上の校
    var hidden = {};
    (sets || []).forEach(function (set, k) { hidden['data-in' + SIZES[k]] = above >= 0 && set.indexOf(above) < 0; });
    var line = text('cutoff', (hurry ? 'あと' + ui.span(hurry) + 'で' : lineSec === limitSec ? '先頭から' + ui.span(limitSec) + 'で' : 'ここから') + '襷がつながらない');
    if (hurry) line.setAttribute('data-hurry', '');
    return rows.slice(0, rows.length - over).concat(sets ? el('span', Object.assign({ class: 'more', 'aria-hidden': 'true' }, hidden)) : [], line, rows.slice(rows.length - over));
  }

  // o：{ race: 順位の側の race, slips: 印を付けるアクシデント, showSec, move, from: 前の並び（行を動かすときだけ。なければ null）,
  //      handoff: 線を出すときの view.race.handoff（出さないなら null）,
  //      mass: 一斉スタートの校の数（なければ 0。見出しが、その知らせになる） }
  ui.raceBoard = function (o) {
    var teams = o.race.standings;
    var sets = SIZES.map(function (n) { return shown(teams, n); });
    return el('section', { class: 'teams' }, [
      el('p', { class: 'teams-head' }, [o.mass ? text('teams-mass', o.mass + '校が一斉スタート') : text('', Dopa.config.race.seedRank + '位までシード権')]),
      el('div', { class: 'rows' }, cutoff(teams.map(function (t, i) {
        var attrs = { style: o.from && slide(o.from, sets, teams, i) };
        return row(t, slipOf(t, o.slips), o.showSec, t.isMine ? o.move : null, Object.assign(attrs, membership(sets, i)));
      }), teams, o.handoff, null, sets)),
    ]);
  };

  // 1区の前：順位表と同じ場所・同じ形で、16校の、その区間の強さ（強い順）。低い画面では、いちばん強い校と、自分に近い校。押せない。
  // field は view.race.field、heading は見出し
  ui.raceField = function (field, heading) {
    var sets = SIZES.map(function (n) { return ui.raceNearest(field.rows, [0], n); });
    return el('section', { class: 'teams field' }, [
      el('p', { class: 'teams-head' }, [text('', heading), text('', '強い順')]),
      el('div', { class: 'rows' }, field.rows.map(function (t, i) {
        var attrs = { class: 'row', 'data-mine': t.isMine };
        return el('span', Object.assign(attrs, membership(sets, i)), [text('row-rank', String(t.order)), el('span', { class: 'row-name', 'data-name': true, text: t.name }), parts.rank(t.rank, t.value)]);
      })),
    ]);
  };

  // ---- これまで ----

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

  // hurry：線まであと何秒か（近いときだけ。なければ null）
  ui.raceLog = function (race, slips, hurry) {
    return el('section', { class: 'past' }, [
      race.massStart ? text('past-mass', '2日目の朝に、' + race.massStart.names.length + '校が一斉スタート') : null,
      el('div', { class: 'course' }, [half(race, 'out', '往路'), half(race, 'back', '復路')]),
      el('div', { class: 'past-rows' }, cutoff(race.standings.map(function (t) {
        var slip = slipOf(t, slips);
        var node = row(t, slip, false, null, null);
        if (slip) node.insertBefore(text('row-slip', slip.label + ' ' + ui.diff(slip.sec)), node.lastChild);
        return node;
      }), race.standings, race.handoff.counts ? race.handoff : null, hurry, null)),
    ]);
  };
})();
