// 本番の順位表（全体が1つのボタン）と、それを押すと開く「これまで」（区間ごとの順位、往路と復路、全16校）。見た目は src/styles/race-board.css。
// 数はどれも view.race の standings・rankHistory・legs・accidents・handoff のまま
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var el = ui.el;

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

  // 襷がつながらない線（先頭から limitSec 秒）を、並んだ行（teams の順）の中の、超えた校のすぐ上に入れる。だれも超えていなければ、いちばん下。
  // 超えた校の行には印（data-over）を付ける。limitSec が null なら、線を出さない
  function cutoff(rows, teams, limitSec) {
    if (limitSec === null) return rows;
    var over = teams.filter(function (t) { return t.gapSec >= limitSec; }).length;
    rows.slice(rows.length - over).forEach(function (n) { n.setAttribute('data-over', ''); });
    return rows.slice(0, rows.length - over).concat(text('cutoff', 'ここから襷がつながらない'), rows.slice(rows.length - over));
  }

  // o：{ race: 順位の側の race, slips: 印を付けるアクシデント, showSec, move, from: 前の並び（行を動かすときだけ。なければ null）,
  //      line: 襷がつながらない線を出すか（この区間の襷渡しで数えるか）, onopen }
  ui.raceBoard = function (o) {
    var teams = o.race.standings;
    var sets = SIZES.map(function (n) { return shown(teams, n); });
    return el('button', { type: 'button', class: 'teams', 'data-key': 'log-open', onclick: o.onopen }, [
      el('span', { class: 'teams-head' }, [text('', Dopa.config.race.seedRank + '位までシード権'), text('teams-more', 'これまで')]),
      el('span', { class: 'rows' }, cutoff(teams.map(function (t, i) {
        var attrs = { style: o.from && slide(o.from, sets, teams, i) };
        // data-in6・data-in9：その大きさの表にいる。data-skip6・data-skip9：その表で、すぐ下の順位が飛ぶ
        sets.forEach(function (set, k) {
          var at = set.indexOf(i);
          attrs['data-in' + SIZES[k]] = at >= 0;
          attrs['data-skip' + SIZES[k]] = at >= 0 && at < set.length - 1 && set[at + 1] !== i + 1;
        });
        return row(t, slipOf(t, o.slips), o.showSec, t.isMine ? o.move : null, attrs);
      }), teams, o.line ? o.race.handoff.limitSec : null)),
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

  ui.raceLog = function (race, slips) {
    return el('section', { class: 'past' }, [
      el('div', { class: 'course' }, [half(race, 'out', '往路'), half(race, 'back', '復路')]),
      el('div', { class: 'past-rows' }, cutoff(race.standings.map(function (t) {
        var slip = slipOf(t, slips);
        var node = row(t, slip, false, null, null);
        if (slip) node.insertBefore(text('row-slip', slip.label + ' ' + ui.diff(slip.sec)), node.lastChild);
        return node;
      }), race.standings, race.handoff.counts ? race.handoff.limitSec : null)),
    ]);
  };
})();
