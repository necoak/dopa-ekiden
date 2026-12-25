// 本番の中継の窓：上から、いまの区間の帯、走っている校の道、直前の走者の帯。見た目は src/styles/race-view.css。
// 数はどれも view.race のまま（順位、前・後ろ・先頭との差、アクシデントの秒）。校どうしの差は計算しない。
//
// 道は4つの層：景色（.scene）→ 走者（.racers）→ 雨と雪（.sky-fall）→ 札（.pins）。
// 走者と札の横の場所は、同じ style の3つの数（--near・--mid・--far：窓の真ん中から、狭い・ふつう・広い間を何回ぶん右へ行くか）だけで決まる。
// 1回ぶんの長さは CSS が幅ごとに持つ。だから、抜く動きは、この3つの数を前から後へ動かすだけでよい
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var el = ui.el;
  var parts = ui.parts;

  function text(cls, t) {
    return el('span', { class: cls || null, 'data-nowrap': true, text: t });
  }

  // ---- 道の景色。地形は、その区間に効く能力で決まる（山 → 峠、悪路 → 海沿い、ほか → 町） ----

  function land(section) {
    var keys = section.abilities.map(function (a) { return a.key; });
    return keys.indexOf('mountain') >= 0 ? 'pass' : keys.indexOf('rough') >= 0 ? 'sea' : 'town';
  }

  // 並べた点を結ぶ山なみ（下は箱の底まで）
  function ridge(cls, d) {
    return '<path class="' + cls + '" d="M0 60L' + d + 'L400 60Z"/>';
  }
  function repeat(n, fn) {
    var out = '';
    for (var i = 0; i < n; i++) out += fn(i);
    return out;
  }
  // 決まった形で散らばる点（乱数は使わない。開くたびに同じ絵）
  function scatter(i, step, size) {
    return Math.round((i * step + (i * i * 37) % 29) % size * 10) / 10;
  }
  // もみの木の列
  function firs(cls, from, step, n, y, h) {
    return '<path class="' + cls + '" d="' + repeat(n, function (i) {
      var x = from + i * step + (i * i * 7) % 9;
      var t = h * (0.78 + ((i * 5) % 4) / 10);
      return 'M' + x + ' ' + y + 'l' + (t * 0.3).toFixed(1) + ' ' + -t.toFixed(1) + 'l' + (t * 0.3).toFixed(1) + ' ' + t.toFixed(1) + 'z';
    }) + '"/>';
  }
  var LANDS = {
    pass: ridge('ridge-far', '0 22L38 9L70 20L112 2L150 19L188 7L226 22L268 4L306 18L344 8L400 24') +
      ridge('ridge', '0 40L50 25L96 38L150 22L206 39L262 26L320 40L366 28L400 36') +
      firs('firs', 0, 16, 24, 60, 24),
    sea: '<path class="sea" d="M0 26H400V60H0Z"/>' +
      '<path class="wave" d="' + repeat(26, function (i) { return 'M' + scatter(i, 61, 380) + ' ' + (30 + (i * 11) % 24) + 'h' + (8 + (i * 5) % 12); }) + '"/>' +
      '<path class="ridge" d="M0 27C14 19 34 15 52 18C70 21 78 25 96 27Z"/><path class="ridge-far" d="M280 27C310 20 352 17 400 20V27Z"/>' +
      '<path class="boat" d="M203 25l3 4h15l4 -4zM212 24v-9l8 9z"/>',
    town: ridge('ridge-far', '0 34C40 24 70 30 110 26C160 20 200 32 250 27C300 22 350 32 400 25') +
      '<path class="town" d="' + repeat(15, function (i) {
        var x = i * 25 + (i * 5) % 7;
        var h = 15 + (i * 13) % 14;
        var w = 17 + (i * 3) % 6;
        return i % 3 ? 'M' + x + ' 60v' + -h + 'l' + w / 2 + ' -7l' + w / 2 + ' 7v' + h + 'z' : 'M' + x + ' 60v' + (-h - 9) + 'h' + (w - 3) + 'v' + (h + 9) + 'z';
      }) + '"/><path class="lamp" d="' + repeat(28, function (i) { return 'M' + (i * 13.7 + 5).toFixed(1) + ' ' + (47 + (i * 7) % 9) + 'h3v3h-3z'; }) + '"/>',
  };
  // 道のわきの柵：峠と海はガードレール、町は人の列
  var RAIL = '<path class="rail-post" d="' + repeat(20, function (i) { return 'M' + (i * 20 + 4) + ' 6v12h3v-12z'; }) + '"/><path class="rail" d="M0 4H400V11H0Z"/><path class="rail-line" d="M0 7.5H400"/>';
  var CROWD = '<path class="crowd" d="' + repeat(36, function (i) {
    var x = 6 + i * 10.8 + (i * 7) % 5;
    return 'M' + (x - 5).toFixed(1) + ' ' + (22 + (i * 5) % 4) + 'c0 -7 1 -9 3 -10a3.1 3.1 0 1 1 4 0c2 1 3 3 3 10z';
  }) + '"/><path class="flag" d="' + repeat(12, function (i) { return 'M' + (i * 31 + 13) + ' ' + (2 + (i * 5) % 5) + 'l8 -2v5l-8 2z'; }) + '"/>';
  var RAILS = { pass: RAIL, sea: RAIL, town: CROWD };

  // 道の真ん中の線（手前へ傾いた平行四辺形）
  var LINES = repeat(5, function (i) { return 'M' + (i * 82 + 22) + ' 12h44l-9 5h-44z'; });

  // 雨の筋と雪の粒。大きさの違う2つの層。長さ0の線は、丸い端だけが残って粒になる（引きのばしても丸いまま）
  function dots(list) {
    return list.map(function (p) { return 'M' + p[0] + ' ' + p[1] + 'h0'; }).join('');
  }
  function spread(n, a, b) {
    var list = [];
    for (var i = 0; i < n; i++) list.push([4 + scatter(i, a, 392), scatter(i, b, 156)]);
    return list;
  }
  var DROPS = '<path class="far-drop" d="' + spread(70, 53, 31).map(function (p) { return 'M' + (p[0] + 1) + ' ' + p[1] + 'l-3 11'; }).join('') + '"/>' +
    '<path class="drop" d="' + spread(34, 83, 47).map(function (p) { return 'M' + (p[0] + 3) + ' ' + p[1] + 'l-6 21'; }).join('') + '"/>';
  var FLAKES = '<path class="far-flake" d="' + dots(spread(90, 59, 37)) + '"/><path class="flake" d="' + dots(spread(30, 97, 43)) + '"/>';
  // 日ざし（晴れ）・大きな日と、ゆらぐ空気（暑い）・冷たい風の筋（寒い）
  var LIGHT = {
    sunny: '<path class="ray" d="M352 0L190 160H232L366 0ZM366 0L262 160H330L380 0ZM340 0L96 160H124L350 0Z"/><path class="halo" d="M362 18h0"/><path class="sun" d="M362 18h0"/>',
    hot: '<path class="halo wide" d="M330 34h0"/><path class="halo" d="M330 34h0"/><path class="sun" d="M330 34h0"/>',
    cold: '<path class="gust" d="M2 26C60 14 110 40 178 26S290 16 330 28M60 60C130 48 190 74 262 58S370 50 398 60M2 96C50 84 96 108 160 94S240 86 290 96"/>',
  };
  var HAZE = '<path class="haze" d="' + repeat(4, function (i) { return 'M' + (i % 2 ? 8 : 0) + ' ' + (8 + i * 9) + repeat(14, function () { return 'q7 -5 14 0t14 0'; }); }) + '"/>';

  // 絵を層に置く（viewBox の幅は、いつも窓の幅いっぱいの400）
  function art(cls, key, height, markup) {
    return ui.drawing(cls + key, '<svg class="' + cls + '" viewBox="0 0 400 ' + height + '" preserveAspectRatio="none" aria-hidden="true" focusable="false">' + markup + '</svg>');
  }

  function scene(section, weather) {
    var where = land(section);
    return el('div', { class: 'scene', 'data-land': where, 'aria-hidden': 'true' }, [
      LIGHT[weather] ? art('light', weather, 160, LIGHT[weather]) : null,
      art('land', where, 60, LANDS[where]),
      art('side', where, 26, RAILS[where]),
      el('div', { class: 'way' }, [art('lines', '', 60, '<path class="line" d="' + LINES + '"/><path class="line" d="M0 52H400V57H0Z"/>')]),
      weather === 'hot' ? art('shimmer', '', 44, HAZE) : null,
    ]);
  }

  // ---- 走っている4校 ----

  // 差（秒）の広さ：10秒以内は狭い、1分以内はふつう、それより遠ければ広い
  function width(sec) {
    return sec <= 10 ? 'near' : sec <= 60 ? 'mid' : 'far';
  }
  // 前と後ろのどちらも自分の大学でない2校は、view に差がない。先頭との差が、この目盛りをいくつまたぐかで見る（1つならふつう、2つ以上なら広い）
  var MARKS = [10, 60, 120, 240, 480];
  function apart(a, b) {
    var n = MARKS.filter(function (m) { return a.gapSec < m && b.gapSec >= m; }).length;
    return ['near', 'mid'][n] || 'far';
  }

  // 出す4校（順位の順）：1位・自分・すぐ前・すぐ後ろ。重なったら、順位が自分に近い校を足す（同じ近さなら前の校）
  var SHOWN = 4;
  ui.raceNearest = function (standings, must, size) {
    var me = standings.map(function (t) { return t.isMine; }).indexOf(true);
    var list = must.concat(me, me - 1, me + 1).filter(function (i, n, all) { return i >= 0 && i < standings.length && all.indexOf(i) === n; });
    for (var d = 2; list.length < size; d++) {
      [me - d, me + d].forEach(function (i) {
        if (list.length < size && i >= 0 && i < standings.length && list.indexOf(i) < 0) list.push(i);
      });
    }
    return list.sort(function (a, b) { return a - b; });
  };

  // race の順位での、4校と場所：[{ team, gap: 札に出す差（なければ null）, place: style }]。左（後ろの校）から
  function field(race) {
    var teams = ui.raceNearest(race.standings, [0], SHOWN).map(function (i) { return race.standings[i]; }).reverse();
    var steps = { near: 0, mid: 0, far: 0 };
    var spots = teams.map(function (t, i) {
      var back = teams[i - 1];
      if (back) steps[back.isMine ? width(race.ahead.gapSec) : t.isMine ? width(race.behind.gapSec) : i === SHOWN - 1 ? width(back.gapSec) : apart(t, back)] += 1; // いちばん右は1位
      return Object.assign({}, steps);
    });
    return teams.map(function (t, i) {
      var mine = teams[i + 1] && teams[i + 1].isMine;
      return {
        team: t,
        gap: t.isMine ? null
          : teams[i - 1] && teams[i - 1].isMine ? '前 ' + ui.span(race.ahead.gapSec)
            : mine ? '後ろ ' + ui.span(race.behind.gapSec)
              : i === SHOWN - 1 ? '先頭 ' + ui.span(race.leaderGap) : null,
        place: ['near', 'mid', 'far'].map(function (k) { return '--' + k + '-n: ' + (spots[i][k] - steps[k] / 2); }).join('; '),
      };
    });
  }

  // 窓の札の校名は、末尾の「大学」を省く
  function shortName(name) {
    return name.replace(/(.)大学$/, '$1');
  }

  // 窓の1人。slip：その校のアクシデント（足を止める段だけ）
  var STRIDES = ['run2', 'run1', 'run3', 'run2'];
  function racer(school, team, name, pose, style) {
    return el('div', { class: 'racer', 'data-runner': name, 'data-mine': team.isMine, 'data-sash': team.isMine ? school.color : null, style: style }, [
      ui.raceRunner(pose, team.isMine ? school.color : null),
    ]);
  }

  // o：{ race: 順位の側の race, slips: いま足を止めている校, marks: 印を残す校, bare: 番号と差を出さない, unnamed: 校名も出さない }
  function four(school, o) {
    var list = field(o.race);
    function slipOf(team, all) { return all.filter(function (a) { return a.isMine === team.isMine && a.name === team.name; })[0]; }
    var tight = list.some(function (x) { return x.team.isMine && shortName(x.team.name).length > 4; });
    return [
      el('div', { class: 'racers', 'data-long': tight }, list.map(function (x, i) {
        var slip = slipOf(x.team, o.slips);
        return racer(school, x.team, o.unnamed ? '' : x.team.name, slip ? slip.key : STRIDES[i], x.place);
      })),
      el('div', { class: 'pins', 'data-long': tight, 'data-bare': o.bare }, list.map(function (x) {
        var t = x.team;
        var slip = slipOf(t, o.slips);
        var mark = slipOf(t, o.marks);
        var name = o.unnamed && !t.isMine ? null : el('span', { class: 'pin-name', 'data-name': true, text: shortName(t.name) });
        var rank = o.bare ? null : el('span', { class: 'pin-rank', 'data-nowrap': true }, [el('strong', { text: String(t.rank) }), '位']);
        return el('div', { class: 'pin', 'data-mine': t.isMine, 'data-sash': t.isMine ? school.color : null, 'data-slip': mark && mark.key, 'data-down': !!slip, style: x.place }, [
          t.isMine ? name : rank,
          t.isMine ? rank : name,
          slip ? text('pin-slip', slip.label) : x.gap && !o.bare ? text('pin-gap', x.gap) : null,
          t.isMine ? el('span', { class: 'pin-point', 'aria-hidden': 'true' }) : null,
        ]);
      })),
    ];
  }

  // 1区を走り終えるまで：16校が、道を横切る線に並ぶ（手前から奥へ）。並び方は順位でも校名でもない。自分の大学は手前のほう
  var MINE_AT = 2;
  function pack(school, count, pose) {
    var list = [];
    var x = 0;
    for (var i = 0; i < count; i++) {
      var size = 1 / (1 + i * 0.05);
      list.push({ mine: i === MINE_AT, x: x, size: size, depth: i / (count - 1) });
      x += size;
    }
    var span = list[count - 1].x;
    return el('div', { class: 'racers pack' }, list.map(function (r, i) {
      var style = '--x: ' + (r.x / span).toFixed(3) + '; --size: ' + r.size.toFixed(3) + '; --depth: ' + r.depth.toFixed(3);
      return racer(school, { isMine: r.mine }, '', pose === 'set' ? pose : STRIDES[i % 3], style);
    }).reverse());
  }

  // ---- 窓の全体 ----

  // o：{ school, section: 帯に出す区間（全部終わったら null）, heading: 区間がないときの文字, weather: 帯の天候（まだ言えないなら null）,
  //      sky: 景色の天候の key, ground: 景色の区間, pack: 横並びなら 'set' か 'run', field: four に渡すもの, report: 下の帯（要素）}
  ui.raceWindow = function (o) {
    return el('section', { class: 'view', 'data-weather': o.sky }, [
      el('div', { class: 'view-band' }, [
        o.section ? text('band-no', o.section.name) : null,
        text('band-trait', o.section ? o.section.trait : o.heading),
        o.day ? text('band-day', o.day) : null,
        o.weather ? parts.weather(o.weather) : null,
      ]),
      el('div', { class: 'road' }, [scene(o.ground, o.sky)].concat(
        o.pack ? [el('span', { class: 'start-line', 'aria-hidden': 'true' }), pack(o.school, o.count, o.pack)] : four(o.school, o.field),
        o.sky === 'rain' ? art('sky-fall', o.sky, 160, DROPS) : null,
        o.sky === 'snow' ? art('sky-fall', o.sky, 160, FLAKES) : null
      )),
      o.report,
    ]);
  };
})();
