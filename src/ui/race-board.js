// 本番の順位表（全体が1つのボタン）と、それを押すと開く「これまで」（区間ごとの順位、往路と復路、全16校）。見た目は src/styles/race-board.css。
// 数はどれも view.race の standings・rankHistory・legs・accidents のまま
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

  // o：{ race: 順位の側の race, slips: 印を付けるアクシデント, showSec, move, onopen }
  ui.raceBoard = function (o) {
    var teams = o.race.standings;
    // 1位・シード権の境目・自分・前・後ろは、いつもいる。残りは、順位が自分に近い校
    var sets = SIZES.map(function (n) { return ui.raceNearest(teams, [0, Dopa.config.race.seedRank - 1], n); });
    return el('button', { type: 'button', class: 'teams', 'data-key': 'log-open', onclick: o.onopen }, [
      el('span', { class: 'teams-head' }, [text('', Dopa.config.race.seedRank + '位までシード権'), text('teams-more', 'これまで')]),
      el('span', { class: 'rows' }, teams.map(function (t, i) {
        var attrs = {};
        // data-in6・data-in9：その大きさの表にいる。data-skip6・data-skip9：その表で、すぐ下の順位が飛ぶ
        sets.forEach(function (set, k) {
          var at = set.indexOf(i);
          attrs['data-in' + SIZES[k]] = at >= 0;
          attrs['data-skip' + SIZES[k]] = at >= 0 && at < set.length - 1 && set[at + 1] !== i + 1;
        });
        return row(t, slipOf(t, o.slips), o.showSec, t.isMine ? o.move : null, attrs);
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

  ui.raceLog = function (race, slips) {
    return el('section', { class: 'past' }, [
      el('div', { class: 'course' }, [half(race, 'out', '往路'), half(race, 'back', '復路')]),
      el('div', { class: 'past-rows' }, race.standings.map(function (t) {
        var slip = slipOf(t, slips);
        var node = row(t, slip, false, null, null);
        if (slip) node.insertBefore(text('row-slip', slip.label + ' ' + ui.diff(slip.sec)), node.lastChild);
        return node;
      })),
    ]);
  };
})();
