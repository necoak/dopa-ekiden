// 本番の中継の窓：上から、いまの区間の帯、走っている校の道、直前の走者の帯。見た目は src/styles/race-view.css。
// 数はどれも view.race のまま（順位、前・後ろ・先頭との差、アクシデントの秒）。校どうしの差は計算しない。
//
// 道は4つの層：景色（.scene）→ 走者（.racers）→ 雨と雪（.sky-fall）→ 札（.pins）。
// 走者と札の横の場所は、style の --x（窓の左端が0、右端が1）だけで決まる。抜く動きは、前の場所（--from）からそこへ動くだけ。
// 動くもの：景色と雨と雪は、同じ絵を2回つないだ帯が1回ぶんずつ流れる（#app[data-running]）。走者の移動は gap の段だけ（#app[data-live]）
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

  // 絵は、入れ子のデータで持つ（dom.js の ui.svg）
  function path(cls, d) {
    return ['path', { class: cls, d: d }];
  }
  // 並べた点を結ぶ山なみ（下は箱の底まで）
  function ridge(cls, d) {
    return path(cls, 'M0 60L' + d + 'L400 60Z');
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
    return path(cls, repeat(n, function (i) {
      var x = from + i * step + (i * i * 7) % 9;
      var t = h * (0.78 + ((i * 5) % 4) / 10);
      return 'M' + x + ' ' + y + 'l' + (t * 0.3).toFixed(1) + ' ' + -t.toFixed(1) + 'l' + (t * 0.3).toFixed(1) + ' ' + t.toFixed(1) + 'z';
    }));
  }
  var LANDS = {
    pass: [
      ridge('ridge-far', '0 22L38 9L70 20L112 2L150 19L188 7L226 22L268 4L306 18L344 8L400 22'),
      ridge('ridge', '0 40L50 25L96 38L150 22L206 39L262 26L320 40L366 28L400 40'),
      firs('firs', 0, 16, 24, 60, 24),
    ],
    sea: [
      path('sea', 'M0 26H400V60H0Z'),
      path('wave', repeat(26, function (i) { return 'M' + scatter(i, 61, 380) + ' ' + (30 + (i * 11) % 24) + 'h' + (8 + (i * 5) % 12); })),
      path('ridge', 'M0 27C14 19 34 15 52 18C70 21 78 25 96 27Z'),
      path('ridge-far', 'M280 27C310 20 352 17 400 20V27Z'),
      path('boat', 'M203 25l3 4h15l4 -4zM212 24v-9l8 9z'),
    ],
    town: [
      ridge('ridge-far', '0 34C40 24 70 30 110 26C160 20 200 32 250 27C300 22 350 40 400 34'),
      path('town', repeat(15, function (i) {
        var x = i * 25 + (i * 5) % 7;
        var h = 15 + (i * 13) % 14;
        var w = 17 + (i * 3) % 6;
        return i % 3 ? 'M' + x + ' 60v' + -h + 'l' + w / 2 + ' -7l' + w / 2 + ' 7v' + h + 'z' : 'M' + x + ' 60v' + (-h - 9) + 'h' + (w - 3) + 'v' + (h + 9) + 'z';
      })),
      path('lamp', repeat(28, function (i) { return 'M' + (i * 13.7 + 5).toFixed(1) + ' ' + (47 + (i * 7) % 9) + 'h3v3h-3z'; })),
    ],
  };
  // 道のわきの柵：峠と海はガードレール、町は人の列
  var RAIL = [
    path('rail-post', repeat(20, function (i) { return 'M' + (i * 20 + 4) + ' 6v12h3v-12z'; })),
    path('rail', 'M0 4H400V11H0Z'),
    path('rail-line', 'M0 7.5H400'),
  ];
  var CROWD = [
    path('crowd', repeat(36, function (i) {
      var x = 6 + i * 10.8 + (i * 7) % 5;
      return 'M' + (x - 5).toFixed(1) + ' ' + (22 + (i * 5) % 4) + 'c0 -7 1 -9 3 -10a3.1 3.1 0 1 1 4 0c2 1 3 3 3 10z';
    })),
    path('flag', repeat(12, function (i) { return 'M' + (i * 31 + 13) + ' ' + (2 + (i * 5) % 5) + 'l8 -2v5l-8 2z'; })),
  ];
  var RAILS = { pass: RAIL, sea: RAIL, town: CROWD };

  // 道の真ん中の線（手前へ傾いた平行四辺形）
  var LINES = repeat(5, function (i) { return 'M' + (i * 80 + 22) + ' 12h44l-9 5h-44z'; });

  // 雨の筋と雪の粒。大きさの違う2つの層。長さ0の線は、丸い端だけが残って粒になる（引きのばしても丸いまま）
  function dots(list) {
    return list.map(function (p) { return 'M' + p[0] + ' ' + p[1] + 'h0'; }).join('');
  }
  function spread(n, a, b) {
    var list = [];
    for (var i = 0; i < n; i++) list.push([4 + scatter(i, a, 392), scatter(i, b, 156)]);
    return list;
  }
  var FAR_DROPS = path('far-drop', spread(70, 53, 31).map(function (p) { return 'M' + (p[0] + 1) + ' ' + p[1] + 'l-3 11'; }).join(''));
  var DROPS = path('drop', spread(34, 83, 47).map(function (p) { return 'M' + (p[0] + 3) + ' ' + p[1] + 'l-6 21'; }).join(''));
  var FAR_FLAKES = path('far-flake', dots(spread(90, 59, 37)));
  var FLAKES = path('flake', dots(spread(30, 97, 43)));
  // 日ざし（晴れ）・大きな日と、ゆらぐ空気（暑い）・冷たい風の筋（寒い）
  var LIGHT = {
    sunny: [path('ray', 'M352 0L190 160H232L366 0ZM366 0L262 160H330L380 0ZM340 0L96 160H124L350 0Z'), path('halo', 'M362 18h0'), path('sun', 'M362 18h0')],
    hot: [path('halo wide', 'M330 34h0'), path('halo', 'M330 34h0'), path('sun', 'M330 34h0')],
    cold: [path('gust', 'M2 26C60 14 110 40 178 26S290 16 330 28M60 60C130 48 190 74 262 58S370 50 398 60M2 96C50 84 96 108 160 94S240 86 290 96')],
  };
  var HAZE = path('haze', repeat(4, function (i) { return 'M' + (i % 2 ? 8 : 0) + ' ' + (8 + i * 9) + repeat(14, function () { return 'q7 -5 14 0t14 0'; }); }));

  // 絵を層に置く（窓の幅いっぱいが、いつも400）
  function art(cls, height, shapes) {
    return ui.svg(['svg', { class: cls, viewBox: '0 0 400 ' + height, preserveAspectRatio: 'none', 'aria-hidden': 'true', focusable: 'false' }, shapes]);
  }
  // 流れ続ける層：同じ絵を2枚。2枚目（.again）は、動いているあいだだけ出て、1枚目のうしろ（右か上）につながる
  function twice(cls, height, shapes) {
    return [cls, cls + ' again'].map(function (c) { return art(c, height, shapes); });
  }
  function shower(cls, shape) {
    return twice('sky-fall ' + cls, 160, [shape]);
  }

  function scene(section, weather) {
    var where = land(section);
    return el('div', { class: 'scene', 'data-land': where, 'aria-hidden': 'true' }, [
      LIGHT[weather] ? art('light', 160, LIGHT[weather]) : null,
    ].concat(twice('flow land', 60, LANDS[where]), twice('flow side', 26, RAILS[where]), [
      el('div', { class: 'way' }, twice('flow lines', 60, [path('line', LINES)]).concat(el('span', { class: 'verge' }))),
      weather === 'hot' ? art('shimmer', 44, [HAZE]) : null,
    ]));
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

  // ---- 4校の横の場所。窓の幅を1とした割合で決める（どの幅のスマホでも、同じ並び） ----

  // 2校の間：10秒以内・1分以内・それより遠い。両端に EDGE を残せないときは、遠い間だけを詰める（それでも、ふつうの間より広い）
  var SPACE = { near: 0.2, mid: 0.245, far: 0.29 };
  var EDGE = 0.105;
  var MINE_EDGE = 0.116; // 自分の大学は、絵が大きいぶん、もう少し内側に
  function spread4(levels) {
    var room = 1 - EDGE * 2;
    var fars = levels.filter(function (l) { return l === 'far'; }).length;
    var rest = levels.reduce(function (n, l) { return n + (l === 'far' ? 0 : SPACE[l]); }, 0);
    var far = fars ? Math.min(SPACE.far, (room - rest) / fars) : 0;
    var x = (1 - rest - far * fars) / 2;
    return [x].concat(levels.map(function (l) { return (x += l === 'far' ? far : SPACE[l]); }));
  }

  // 札の3つの行（番号・校名・差）の幅の見積もり。いちばん狭い幅320 で、いちばん大きい字のときの px。
  // 番号の行は、2桁と黄色い印が入る幅、差の行は「立ち往生」が入る幅を、いつもとっておく（段で場所が変わらず、番号や印が先に分かることもない）
  var NARROW = 320;
  function textWidth(t) {
    return t.split('').reduce(function (n, c) { return n + (/[0-9]/.test(c) ? 8.2 : c === ' ' ? 3.8 : 13); }, 6);
  }
  // bare：校名だけの札（gap の段）
  function rows(x, bare) {
    if (bare) return [0, (textWidth(shortName(x.team.name)) + 8) / NARROW, 0];
    return [x.team.isMine ? 84 : 64, textWidth(shortName(x.team.name)) + (x.team.isMine ? 6 : 0), Math.max(60, x.gap ? textWidth(x.gap) : 0)]
      .map(function (w) { return (w + 2) / NARROW; });
  }

  var UNDER = 0.045; // 札の真ん中から、走者がずれてよい幅（いちばん小さい札の半分）

  // 札の真ん中。走者の真上から始めて、同じ行どうしが重ならなくなるまで、左右に分け合って寄せる
  function pinPlaces(xs, wide) {
    var ps = xs.slice();
    function need(a, b) { return Math.max.apply(null, [0, 1, 2].map(function (r) { return (wide[a][r] + wide[b][r]) / 2; })); }
    function keep(i) {
      var half = Math.max.apply(null, wide[i]) / 2;
      ps[i] = Math.min(Math.max(ps[i], half), 1 - half);
    }
    for (var round = 0; round < 60; round++) {
      ps.forEach(function (_, i) { keep(i); });
      for (var a = 0; a < ps.length; a++) {
        for (var b = a + 1; b < ps.length; b++) {
          var over = need(a, b) - (ps[b] - ps[a]);
          if (over > 0) { ps[a] -= over / 2; ps[b] += over / 2; }
        }
      }
    }
    ps.forEach(function (_, i) { keep(i); });
    return ps;
  }

  // race の順位での、4校と場所：[{ team, gap: 札に出す差（なければ null）, x: 走者, pin: 札の真ん中 }]。左（後ろの校）から
  function field(race, bare) {
    var teams = ui.raceNearest(race.standings, [0], SHOWN).map(function (i) { return race.standings[i]; }).reverse();
    var list = teams.map(function (t, i) {
      return {
        team: t,
        gap: t.isMine ? null
          : teams[i - 1] && teams[i - 1].isMine ? '前 ' + ui.span(race.ahead.gapSec)
            : teams[i + 1] && teams[i + 1].isMine ? '後ろ ' + ui.span(race.behind.gapSec)
              : i === SHOWN - 1 ? '先頭 ' + ui.span(race.leaderGap) : null,
      };
    });
    var xs = spread4(teams.slice(1).map(function (t, i) {
      var back = teams[i];
      return back.isMine ? width(race.ahead.gapSec) : t.isMine ? width(race.behind.gapSec) : i + 1 === SHOWN - 1 ? width(back.gapSec) : apart(t, back); // いちばん右は1位
    }));
    var ps = pinPlaces(xs, list.map(function (x) { return rows(x, bare); }));
    // 走者は、必ず自分の札の下にいる
    list.forEach(function (x, i) {
      var edge = x.team.isMine ? MINE_EDGE : EDGE;
      x.x = Math.min(Math.max(xs[i], ps[i] - UNDER, edge), ps[i] + UNDER, 1 - edge);
      x.pin = ps[i];
    });
    return list;
  }

  // 窓の札の校名は、末尾の「大学」を省く
  function shortName(name) {
    return name.replace(/(.)大学$/, '$1');
  }
  ui.raceShortName = shortName;

  // ---- 動き（gap の段だけ。動かしているときだけ呼ぶ） ----

  function same(a, b) {
    return a.isMine === b.isMine && a.name === b.name;
  }
  // 窓の外から来るときと、窓の外へ出るときの場所
  var OUTSIDE = -0.16;

  // before の並びから after の並びへ：after の4校に、いた場所（from・pinFrom）と、いなかった校の印（enter）、自分を抜いていく校の印（over）を足す。
  // 返すのは、窓から出ていく校 [{ team, from, x }]。抜いた校は後ろ（左）へ流れて消え、抜かれて先へ行った校は、前の校と先頭のあいだへ消える。
  // 順位の動いた向き（上がれば抜く、下がれば抜かれる）のすれ違いがその中になければ、窓の外で本当にすれ違った校を1校足す（through。通り過ぎるだけ）
  function travel(before, after, list) {
    var old = field(before);
    function mine(l) { return l.filter(function (x) { return x.team.isMine; })[0]; }
    function between(l) { return (l[Math.min(l.indexOf(mine(l)) + 1, SHOWN - 1)].x + l[SHOWN - 1].x) / 2; } // 前の校と先頭のあいだ
    function place(race) { return race.standings.map(function (t) { return t.isMine; }).indexOf(true); }
    function ahead(race, team) { // 自分の大学より前か
      return race.standings.filter(function (t) { return t.isMine || same(t, team); })[0].isMine === false;
    }
    list.forEach(function (x) {
      var was = old.filter(function (o) { return same(o.team, x.team); })[0];
      x.enter = !was;
      x.from = was ? was.x : ahead(before, x.team) ? between(old) : OUTSIDE;
      x.pinFrom = was ? was.pin : x.from;
      x.over = !x.team.isMine && !ahead(before, x.team) && ahead(after, x.team);
    });
    var leaving = old.filter(function (o) { return !list.some(function (x) { return same(o.team, x.team); }); }).map(function (o) {
      return { team: o.team, from: o.x, x: ahead(after, o.team) ? between(list) : OUTSIDE, over: !ahead(before, o.team) && ahead(after, o.team) };
    });
    var up = place(before) - place(after);
    function crossed(team) { // 順位の動いた向きに、自分の大学とすれ違った校か
      return !team.isMine && ahead(before, team) === up > 0 && ahead(after, team) === up < 0;
    }
    if (!up || list.concat(leaving).some(function (x) { return crossed(x.team); })) return leaving;
    return leaving.concat({
      team: after.standings.filter(crossed)[0], through: true, over: up < 0,
      from: up > 0 ? between(old) : OUTSIDE, x: up > 0 ? OUTSIDE : between(list),
    });
  }

  // 足を止めた校は、道といっしょに、これだけ後ろへ流れる（左の端では動かない）
  var SAG = 0.04;
  function sags(x) { return x > EDGE + 0.05; }

  // 足の運びのずれ（ミリ秒）。校ごとに決まった数なので、並びが替わっても、足の動きが飛ばない。校名を出せないあいだは、並んだ順
  function lag(team, name, i) {
    if (team.isMine) return 0;
    return -(name ? name.split('').reduce(function (n, c) { return n + c.charCodeAt(0) * 97; }, 0) : (i + 1) * 170) % 640;
  }

  // 窓の1人。attrs：style とほかの印
  var STRIDES = ['run2', 'run1', 'run3', 'run2'];
  function racer(school, team, name, pose, i, attrs) {
    return el('div', Object.assign({ class: 'racer', 'data-runner': name, 'data-mine': team.isMine, 'data-sash': team.isMine ? school.color : null }, attrs, { style: '--lag: ' + lag(team, name, i) + 'ms; ' + attrs.style }), [
      ui.raceRunner(pose, team.isMine ? school.color : null, school.spare),
    ]);
  }
  function percent(name, n) {
    return '--' + name + ': ' + Math.round(n * 1000) / 1000 + '; ';
  }

  // o：{ race: 順位の側の race, slips: いま足を止めている校, marks: 印を残す校, bare: 番号と差を出さない, unnamed: 校名も出さない,
  //      from: 前の並びの race（走者を動かしているときだけ。なければ null）, surge: 自分の大学が前へ出る（1）か、下がる（−1）か（from のときだけ）,
  //      live: 動かしているか, way: 番号が上がった 'up'・下がった 'down'（rank の段だけ） }
  function four(school, o) {
    var list = field(o.race, o.bare);
    var leaving = o.from && o.from.standings ? travel(o.from, o.race, list) : [];
    // 1区：16校の横並びから、4校が前へ出てくる
    if (o.from && !o.from.standings) list.forEach(function (x, i) { x.enter = !x.team.isMine; x.from = x.pinFrom = x.team.isMine ? 0.22 : 0.4 + i * 0.12; });
    // 直前の区間で足を止めた校は、流れた所から走り出す
    if (o.from) list.concat(leaving).forEach(function (x) { if (slipOf(x.team, o.marks) && !x.enter && !x.through && sags(x.from)) x.from -= SAG; });
    function slipOf(team, all) { return all.filter(function (a) { return same(a, team); })[0]; }
    return [
      o.from && !o.from.standings ? pack(school, Dopa.config.race.rivals.count + 1, 'run', true) : null,
      el('div', { class: 'racers' }, list.map(function (x, i) {
        var slip = slipOf(x.team, o.slips);
        var sag = o.live && slip && sags(x.x) ? percent('sag', SAG) : '';
        return racer(school, x.team, o.unnamed ? '' : x.team.name, slip ? slip.key : STRIDES[i], i, {
          'data-enter': o.from && x.enter, 'data-over': o.from && x.over,
          style: percent('x', x.x) + sag + (o.from ? percent('from', x.from) + (x.team.isMine ? percent('surge', (o.surge || 0) * 0.07) : '') : ''),
        });
      }).concat(leaving.map(function (x, i) {
        // 通り過ぎるだけの校は、足の運びも、どの校でも同じ（名前から決めない）
        return el('div', { class: 'racer leaving', 'aria-hidden': 'true', 'data-enter': x.through, 'data-over': x.over, style: '--lag: ' + lag(x.team, x.through ? '' : x.team.name, i) + 'ms; ' + percent('x', x.x) + percent('from', x.from) }, [ui.raceRunner('run1', null)]);
      }), o.from && o.surge > 0 ? el('span', { class: 'gust-lines', 'aria-hidden': 'true', style: percent('x', list.filter(function (x) { return x.team.isMine; })[0].x) }) : [])),
      el('div', { class: 'pins', 'data-bare': o.bare }, list.map(function (x) {
        var t = x.team;
        var slip = slipOf(t, o.slips);
        var mark = slipOf(t, o.marks);
        return el('div', {
          class: 'pin', 'data-mine': t.isMine, 'data-sash': t.isMine ? school.color : null, 'data-slip': mark && mark.key, 'data-down': !!slip, 'data-way': t.isMine ? o.way : null,
          'data-enter': o.from && x.enter,
          style: percent('x', x.pin) + (o.from ? percent('from', x.pinFrom) : ''),
        }, [
          o.bare ? null : el('span', { class: 'pin-rank', 'data-nowrap': true }, [mark ? el('span', { class: 'pin-mark', 'aria-hidden': 'true' }) : null, el('strong', { text: String(t.rank) }), '位']),
          o.unnamed && !t.isMine ? null : el('span', { class: 'pin-name', 'data-name': true, text: shortName(t.name) }),
          slip ? text('pin-slip', slip.label) : x.gap && !o.bare ? text('pin-gap', x.gap) : null,
        ]);
      })),
    ].filter(Boolean);
  }

  // 1区を走り終えるまで：16校が、道を横切る線に並ぶ（手前から奥へ）。並び方は順位でも校名でもない。自分の大学は手前のほう。
  // leaving：1区を走り終えて、4校の窓に替わるところ（消えていく。目印は付けない）
  var MINE_AT = 2;
  function pack(school, count, pose, leaving) {
    var list = [];
    var x = 0;
    for (var i = 0; i < count; i++) {
      var size = 1 / (1 + i * 0.05);
      list.push({ mine: i === MINE_AT, x: x, size: size, depth: i / (count - 1) });
      x += size;
    }
    var span = list[count - 1].x;
    if (leaving) list.splice(MINE_AT, 1);
    return el('div', { class: 'racers pack' + (leaving ? ' leaving' : ''), 'aria-hidden': leaving && 'true' }, list.map(function (r, i) {
      var style = '--at: ' + (r.x / span).toFixed(3) + '; --size: ' + r.size.toFixed(3) + '; --depth: ' + r.depth.toFixed(3);
      return racer(school, { isMine: r.mine }, leaving ? null : '', pose === 'set' ? pose : STRIDES[i % 3], i, { style: style });
    }).reverse());
  }

  // ---- 窓の全体 ----

  // o：{ school: { color, spare: 自分の大学の走者が、予備の白い襷をかけているか }, section: 帯に出す区間（全部終わったら null）, heading: 区間がないときの文字, weather: 帯の天候（まだ言えないなら null）,
  //      sky: 景色の天候の key, ground: 景色の区間, pack: 横並びなら 'set' か 'run',
  //      elapsed: 走り出してからの時間（ミリ秒。動かしているときだけ）, field: four に渡すもの, report: 下の帯（要素）}
  ui.raceWindow = function (o) {
    return el('section', { class: 'view', 'data-weather': o.sky, 'data-waiting': o.pack === 'set' }, [
      el('div', { class: 'view-band' }, [
        o.section ? text('band-no', o.section.name) : null,
        text('band-trait', o.section ? o.section.trait : o.heading),
        o.day ? text('band-day', o.day) : null,
        o.weather ? parts.weather(o.weather) : null,
      ]),
      el('div', { class: 'road' }, [scene(o.ground, o.sky)].concat(
        o.pack ? [el('span', { class: 'start-line', 'aria-hidden': 'true', style: o.elapsed ? '--elapsed: ' + -o.elapsed + 'ms' : null }), pack(o.school, o.count, o.pack)] : four(o.school, o.field),
        o.sky === 'rain' ? shower('rain far', FAR_DROPS).concat(shower('rain', DROPS)) : o.sky === 'snow' ? shower('snow far', FAR_FLAKES).concat(shower('snow', FLAKES)) : []
      )),
      o.report,
    ]);
  };
})();
