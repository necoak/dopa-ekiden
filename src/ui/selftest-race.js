// 本番の画面の自己テスト。検査用の1枚 dist/index.test.html にだけ入る。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var kit = ui.selfTestKit;

  function test(name, fn) {
    ui.registerSelfTest('本番：' + name, fn, { screen: 'race' });
  }
  function one(ctx, selector) {
    return kit.texts(ctx, selector).join('｜');
  }
  // 声の札（ラジオボタン）。key は札の key
  function callButton(ctx, key) {
    return ctx.root.querySelector('[data-key="call-' + key + '"]');
  }
  // 選ばれている札の key（札がなければ ''）
  function pressed(ctx) {
    return kit.all(ctx, '.opt input').filter(function (b) { return b.checked; }).map(function (b) { return b.value; }).join();
  }
  // おすすめの札の key
  function bestOf(r) {
    return r.choices.filter(function (c) { return c.best; }).map(function (c) { return c.call; }).join();
  }
  // おすすめでない札の key（左から）
  function othersOf(r) {
    return r.choices.filter(function (c) { return !c.best; }).map(function (c) { return c.call; });
  }
  function memberOf(v, id) {
    return v.members.filter(function (m) { return m.id === id; })[0];
  }
  // section の日にした、朝の入れ替えの印（していなければ ''）
  function noteText(r, section) {
    var done = r.swaps.filter(function (s) { return s.leg === section.leg; })[0];
    return done ? '入れ替えた：' + done.out.name.split(' ')[0] + '→' + done.in.name.split(' ')[0] : '';
  }
  // どの見本からでも同じ大会の、1区の前から始める
  var START = { what: '1区の前で、朝の2択がない', seed: 1, until: function (v) { return v.phase === 'race' && !v.race.runs.length && !v.race.advice; } };
  function fromStart(fn) {
    return kit.restoring(function (ctx) {
      ui.sample.find(START);
      ui.show('race');
      return fn(ctx);
    });
  }

  // ---- 選ぶ時（見せ方は D-076）。画面のファイルとは別に、ここで決まりから組み立てる ----

  var REASONS = {
    slip: Dopa.config.race.weathers.filter(function (w) { return w.key === 'snow'; })[0].label + 'の峠。' + Dopa.config.race.accident.kinds[0].label + 'が約半分に減る', chase: '前を抜くなら、これがいちばん', guard: '順位を守るなら、これがいちばん',
    both: '抜く・守るのつり合いがいちばん', even: 'どれも同じくらいの見込み',
  };
  var REASON_KEYS = ['sure', 'slip', 'chase', 'guard', 'both', 'even'];
  function reasonText(r) {
    var c = r.choices.filter(function (x) { return x.best; })[0];
    var key = c.reason.key;
    if (key === 'sure') return r.calls.filter(function (k) { return k.key === c.call; })[0].note; // 本物は、秘策とゾーンだけ：「…が、かならず出る」
    return !r.standings && key === 'chase' ? '8位以内に、いちばん近い' : !r.standings && key === 'both' ? '8位以内に近く、平均も速い' : REASONS[key];
  }
  var RARES = { normal: '', rare: 'レア', super: '激レア', dopa: 'ドパ級' };
  function rowOf(r, name) {
    return r.field.rows.filter(function (t) { return name === null ? t.isMine : !t.isMine && t.name === name; })[0];
  }
  function power(t) { return t.rank + ' ' + t.value; }
  function pickName(r, key) {
    return r.calls.filter(function (c) { return c.key === key; })[0].label;
  }
  // 札に出す数の種類：1区は8位以内。理由が転倒・抜く・守るなら、その数。なければ、3枚の差が大きいほう（同じなら、前を抜く）
  function kindOf(r) {
    var c = r.choices;
    if (c[0].top8 !== null) return 'top8';
    var key = c.filter(function (x) { return x.best; })[0].reason.key;
    var why = { slip: 'slip', chase: 'pass', guard: 'passed' }[key];
    if (why && c[0][why] !== null) return why;
    function wide(k) { var a = c.map(function (x) { return x[k]; }); return c[0][k] === null ? -1 : Math.max(a[0], a[1], a[2]) - Math.min(a[0], a[1], a[2]); }
    return wide('passed') > wide('pass') ? 'passed' : 'pass';
  }
  var KINDS = { top8: '8位以内', pass: '前を抜く', passed: '抜かれる', slip: '転倒' };
  // 札1枚の字
  function cardText(r, c) {
    return RARES[c.rare] + (c.best ? 'おすすめ' : '') + c.label + KINDS[kindOf(r)] + c[kindOf(r)] + '%';
  }
  // 緑の帯の字
  function changeText(r, key) {
    var c = r.choices.filter(function (x) { return x.call === key; })[0];
    var kind = kindOf(r);
    return '「' + c.label + '」なら' + { top8: '8位以内で渡す ' + c.top8, pass: '前を抜く ' + c.pass, passed: r.rank + '位を守る ' + (100 - c.passed), slip: '転倒 ' + c.slip }[kind] + '%' +
      ['pass', 'passed', 'slip'].filter(function (k) { return k !== kind && c[k] !== null && r.standings; }).concat(!r.standings && c.slip !== null ? 'slip' : []).map(function (k) { return KINDS[k] + ' ' + c[k] + '%'; }).join('');
  }
  // 線まであと何秒か（1分を切っているときだけ。なければ null）
  function hurryOf(r) {
    var h = r.handoff;
    return h.counts && !r.nextHandoffLost && h.leftSec > 0 && h.leftSec < 60 ? h.leftSec : null;
  }
  // v：その区間を走る前の view。o：{ chosen: 選んでいる札の key, open: めくれた枚数（めくれる演出のあいだだけ） }
  function handWant(v, o) {
    var r = v.race;
    var section = r.sections[r.next - 1];
    var who = r.lineup[r.next - 1];
    var dealing = o.open !== undefined;
    var note = r.next > 1 && r.sections[r.next - 2].leg === section.leg ? '' : noteText(r, section); // 入れ替えた朝だけ
    var alarm = dealing ? '' : r.nextHandoffLost ? '襷がつながらない（繰り上げスタート）' : hurryOf(r) ? 'あと' + ui.span(hurryOf(r)) + 'おくれると、襷がつながらない' : '';
    return {
      '.relay, .middle, .baton, .finish': '',
      '.lost-chip': alarm,
      '.mass': alarm || note ? '' : massText(r),
      '.next-label': alarm || (!note && massText(r)) ? '' : note || section.name + 'を走る',
      '.next-line': who.name + '力 ' + power(rowOf(r, null)) + '16校で ' + r.field.order + '番目',
      '.ask': 'どう声をかける？' + (r.dealsLeft ? '引き直す（あと' + r.dealsLeft + '回）' : ''),
      '.opt': r.choices.map(function (c, i) { return !dealing ? cardText(r, c) : i >= o.open ? '' : RARES[c.rare] + c.label + '\u00a0\u00a0'; }).join('｜'),
      '.look': dealing ? '' : o.chosen === bestOf(r) ? reasonText(r) : r.calls.filter(function (c) { return c.key === o.chosen; })[0].note,
      '[data-key="log-open"]': r.standings ? '順位表を見る' : '16校の強さ',
      '.change': dealing ? '\u00a0\u00a0' : changeText(r, o.chosen),
    };
  }
  // めくれる途中の3枚：めくれていない札は、どれも同じ絵で、字も、中身の分かる属性もない。めくれた札にも、くらべた結果（数・おすすめ・選んだ印）はまだない
  function dealtProblem(ctx, r, open) {
    var picks = kit.all(ctx, '.opt');
    if (picks.length !== 3) return '札が ' + picks.length + ' 枚';
    var backs = picks.slice(open);
    // 裏の札が持ってよい属性は、絵に要るものだけ
    function named(p) {
      return [p].concat(Array.prototype.slice.call(p.querySelectorAll('*'))).some(function (n) {
        return Array.prototype.some.call(n.attributes, function (a) { return ['class', 'aria-hidden', 'viewBox', 'd'].indexOf(a.name) < 0; });
      });
    }
    var top = r.choices.slice(0, open).concat(ui.app.cue.beats.indexOf('charge') >= 0 ? { rare: 'dopa' } : []).map(function (c) { return c.rare; });
    var glow = top.indexOf('dopa') >= 0 ? 'dopa' : top.indexOf('super') >= 0 ? 'super' : null;
    var got = ctx.root.querySelector('.calling').getAttribute('data-glow');
    if (got !== glow) return '選ぶ所の光り方が ' + got + '（めくれた札からは ' + glow + '）';
    if (backs.some(function (p) { return !p.isEqualNode(backs[0]) || p.textContent || named(p) || !p.querySelector('svg') || rectOf(p).height < 44; })) return 'めくれていない札から、中身が分かるか、札が見えない';
    if (kit.all(ctx, '.opt:not([aria-hidden])').length !== open || kit.all(ctx, '[data-key^="call-"]').length !== open) return 'めくれた札が ' + kit.all(ctx, '[data-key^="call-"]').length + ' 枚';
    if (kit.all(ctx, '.opt-best').length || /おすすめ|%/.test(kit.spoken(ctx.root.querySelector('.calling'))) || pressed(ctx) || ctx.root.querySelector('[data-call]')) return 'めくれる途中に、くらべた結果が出ている';
    for (var i = 0; i < open; i++) if (picks[i].getAttribute('data-rare') !== r.choices[i].rare) return 'めくれた札のレア度が違う';
    return '';
  }
  // 声の札の形。chosen：選ばれているはずの札の key
  function picksProblem(ctx, r, chosen) {
    var picks = kit.all(ctx, '.opt');
    if (picks.length !== 3 || picks.length !== r.choices.length) return '声の札が ' + picks.length + ' 枚';
    if (picks.some(function (p, i) { return p.getAttribute('data-rare') !== r.choices[i].rare || p.hasAttribute('data-open'); })) return '札のレア度の印が違うか、めくれる印が残っている';
    if (ctx.root.querySelector('.screen').getAttribute('data-call') !== r.choices.filter(function (c) { return c.call === chosen; })[0].rare) return '主ボタンの色の印が違う';
    if (pressed(ctx) !== chosen) return '選んでいる札が「' + pressed(ctx) + '」（「' + chosen + '」のはず）';
    // 色のほかに、丸い印の形でも分かる（選んでいるものだけ、輪が太い）
    var rings = picks.map(function (p) { return parseFloat(getComputedStyle(p.querySelector('.opt-dot')).borderTopWidth) > 4; });
    if (rings.some(function (on, i) { return on !== (r.choices[i].call === chosen); })) return '選んでいる札だけに、印が付いていない';
    // 札はどれも明るい地。まわりが暗くなっても（ドパ級）、札の中の字は濃いまま
    if (kit.all(ctx, '.opt-title, .opt-label, .opt-figure strong').some(function (n) { return lightOf(getComputedStyle(n).color) > 0.15; })) return '札の中の字が薄い';
    var boxes = picks.map(function (p) { return rectOf(p.querySelector('input')); });
    if (boxes.some(function (b) { return b.height < 44 || b.width < 44 || Math.abs(b.top - boxes[0].top) > 0.5 || Math.abs(b.width - boxes[0].width) > 0.5; })) return '札の大きさか並びがそろっていない: ' + boxes.map(function (b) { return Math.round(b.width) + '×' + Math.round(b.height); }).join();
    var lines = picks.map(function (p) { return ['.opt-title', '.opt-figure', '.opt-dot'].map(function (q) { return Math.round(rectOf(p.querySelector(q)).top); }).join(); });
    if (lines.some(function (l) { return l !== lines[0]; })) return '3枚の、名前・数・丸印の高さがそろっていない: ' + lines.join('／');
    for (var i = 0; i < picks.length; i++) {
      var face = rectOf(picks[i].querySelector('.opt-face'));
      var bits = Array.prototype.slice.call(picks[i].querySelectorAll('.opt-tag, .opt-title > span, .opt-label, .opt-figure strong, .opt-dot')).map(rectOf);
      for (var n = 0; n < bits.length; n++) {
        if (bits[n].left < face.left || bits[n].right > face.right || bits[n].top < face.top || bits[n].bottom > face.bottom) return '札の中身が、はみ出す: ' + picks[i].textContent;
        for (var k = n + 1; k < bits.length; k++) if (hits(bits[n], bits[k]) && bits[n].bottom > bits[k].top + 4) return '札の中の字が重なる: ' + picks[i].textContent;
      }
    }
    return '';
  }

  // ---- 天候とアクシデント（見せ方は企画書6節・10節、docs/api.md 11.2節） ----

  // いちばん新しく走った区間で起きた、ほかの校のアクシデント
  function rivalSlips(r) {
    var last = r.runs[r.runs.length - 1];
    return last ? r.accidents.filter(function (a) { return a.section === last.section && !a.isMine; }) : [];
  }
  // 下の帯の、ほかの校のまとめ（いなければ ''）：呼び名ごとの数
  function othersText(r) {
    var list = rivalSlips(r);
    var labels = list.map(function (a) { return a.label; }).filter(function (l, i, all) { return all.indexOf(l) === i; });
    return list.length ? '他校 ' + labels.map(function (l) { return l + list.filter(function (a) { return a.label === l; }).length; }).join('・') : '';
  }
  function fallText(x) {
    return x.accident ? x.accident.label + ' ' + ui.diff(x.accident.sec) : '';
  }
  // 画面の地・窓の景色・台の色の印が、見せてよい天候のものか（台がないときは machine が null、窓もないときは ''）
  function tintProblem(ctx, screen, machine) {
    var got = ['.screen', '.view', '.machine'].map(function (c) { var n = ctx.root.querySelector(c); return n && n.getAttribute('data-weather'); }).join();
    var want = [screen, machine === '' ? null : screen, machine || null].join();
    return got === want ? '' : '天候の印が ' + got + '（' + want + ' のはず）';
  }

  // ---- 中継の窓と順位表（見せ方は docs/backlog.md の T-637）。画面のファイルとは別に、ここで決まりから組み立てる ----

  function mineAt(r) {
    return r.standings.map(function (t) { return t.isMine; }).indexOf(true);
  }
  // 窓の4校（左から。順位の低い順）：1位・自分・前・後ろ。足りなければ、順位が自分に近い校（同じ近さなら前）
  function fieldOf(r) {
    var me = mineAt(r);
    var near = r.standings.map(function (t, i) { return i; }).sort(function (a, b) {
      return (b === 0) - (a === 0) || Math.abs(a - me) - Math.abs(b - me) || a - b;
    });
    return near.slice(0, 4).sort(function (a, b) { return b - a; }).map(function (i) { return r.standings[i]; });
  }
  function shortName(name) {
    return name.length > 2 && name.slice(-2) === '大学' ? name.slice(0, -2) : name;
  }
  // 札の差：前・後ろ・先頭（前の校が先頭なら「前」だけ）。ほかの校は書かない
  function gapText(r, t) {
    var at = r.standings.indexOf(t) - mineAt(r);
    return at === -1 ? '前 ' + ui.span(r.ahead.gapSec) : at === 1 ? '後ろ ' + ui.span(r.behind.gapSec) : at && t === r.standings[0] ? '先頭 ' + ui.span(r.leaderGap) : '';
  }
  function slipFor(r, t) {
    var last = r.runs[r.runs.length - 1];
    return r.accidents.filter(function (a) { return a.section === last.section && a.isMine === t.isMine && a.name === t.name; })[0];
  }
  // 走る人が、大きく、頭から足まで見えているか（人の見た目はそのままなので、道の高さと、札との重なりだけで決まる）。
  // 道の下限は、使える高さ 560 のときだけ 76px、それより高ければ 92px（低ければ、縦に送って 560 と同じ形）
  // 走者1人の、頭の上と足の下。まとまり（g）の箱は、曲げた手足のぶん、見える形より大きく出るので、形の1つずつで見る
  function bodyOf(n) {
    var shapes = Array.prototype.map.call(n.querySelectorAll('path, ellipse'), rectOf);
    return { top: Math.min.apply(null, shapes.map(function (r) { return r.top; })), bottom: Math.max.apply(null, shapes.map(function (r) { return r.bottom; })) };
  }
  function visibleProblem(ctx) {
    var road = rectOf(ctx.root.querySelector('.road'));
    var least = kit.room() > 568 ? 92 : 76;
    if (road.height < least) return '窓の道の高さが ' + road.height.toFixed(1) + 'px（' + least + ' 以上のはず）';
    var bad = '';
    kit.all(ctx, '.racer .fig-body').forEach(function (n) {
      var body = bodyOf(n);
      if (body.top < road.top - 0.5 || body.bottom > road.bottom + 0.5) bad = '走者の頭か足が、道の外に切れている: ' + [body.top - road.top, road.bottom - body.bottom].map(Math.round).join('・') + 'px';
    });
    return bad;
  }
  // 窓の中身。r：いまの race。field：走者の場所の側の race。o：{ down: 足を止めている段か, told: 印を出してよいか, bare: 番号を消す段か, named: 校名を出してよいか }
  function viewProblem(ctx, r, field, o) {
    var v = ui.view();
    var racers = kit.all(ctx, '.racer');
    var mine = kit.all(ctx, '.racer[data-mine]');
    if (mine.length !== 1 || !mine[0].querySelector('[data-sash="' + v.school.color + '"] svg')) return '自分の大学の走者が、襷の色で1人でない';
    if (racers.some(function (n) { return n.querySelectorAll('.arm, .thigh').length !== 4; })) return '走者に腕と足がない';
    if (visibleProblem(ctx)) return visibleProblem(ctx);
    if (!field.standings) {
      if (racers.length !== 16 || racers.some(function (n) { return n.getAttribute('data-runner') !== ''; }) || one(ctx, '.pin')) return '1区を走り終える前の窓に、16人が並んでいないか、校名か番号がある';
      return '';
    }
    var teams = fieldOf(field);
    if (racers.map(function (n) { return n.getAttribute('data-runner'); }).join() !== teams.map(function (t) { return o.named ? t.name : ''; }).join()) return '窓の走者が ' + racers.map(function (n) { return n.getAttribute('data-runner'); }).join();
    if (!racers[teams.map(function (t) { return t.isMine; }).indexOf(true)].hasAttribute('data-mine')) return '自分の大学の目印が、別の走者に付いている';
    var pins = kit.all(ctx, '.pin');
    for (var i = 0; i < teams.length; i++) {
      var t = teams[i];
      var slip = slipFor(r, t);
      var rank = o.bare ? '' : t.rank + '位';
      var name = o.named || t.isMine ? shortName(t.name) : '';
      var want = rank + name + (o.down && slip ? slip.label : o.bare ? '' : gapText(field, t));
      if (pins[i].textContent !== want) return '窓の札が「' + pins[i].textContent + '」（「' + want + '」のはず）';
      if ((pins[i].getAttribute('data-slip') || '') !== (o.told && slip ? slip.key : '')) return t.name + ' の札の、止まった印が違う';
      var pose = racers[i].querySelector('.fig').getAttribute('data-pose');
      if (o.down && slip ? pose !== slip.key : pose.indexOf('run') !== 0) return t.name + ' の姿が ' + pose;
    }
    return fieldProblem(ctx, field, teams);
  }

  function rectOf(n) { return n.getBoundingClientRect(); }
  function hits(a, b) { return a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5; }
  // 走者が右ほど前で、差が小さいほど近く、札の下にいて、札どうし・自分の大学の姿と札が重ならないか
  function fieldProblem(ctx, field, teams) {
    var xs = kit.all(ctx, '.racer').map(function (n) { return rectOf(n).left; });
    var me = teams.map(function (t) { return t.isMine; }).indexOf(true);
    var spans = [];
    if (field.behind) spans.push([field.behind.gapSec, xs[me] - xs[me - 1]]);
    if (field.ahead) spans.push([field.ahead.gapSec, xs[me + 1] - xs[me]]);
    if (mineAt(field) > 1) spans.push([teams[2].gapSec, xs[3] - xs[2]]);
    for (var i = 1; i < 4; i++) if (xs[i] - xs[i - 1] < 40) return '走者の並びが、順位の順でないか、近すぎる: ' + xs.map(Math.round).join();
    var level = function (sec) { return sec <= 10 ? 0 : sec <= 60 ? 1 : 2; };
    for (var a = 0; a < spans.length; a++) {
      for (var b = 0; b < spans.length; b++) {
        if (level(spans[a][0]) < level(spans[b][0]) && spans[a][1] > spans[b][1] - 5) return '差の小さいほうが近くない: ' + spans.map(function (x) { return x[0] + '秒 ' + Math.round(x[1]) + 'px'; }).join('／');
      }
    }
    var road = rectOf(ctx.root.querySelector('.road'));
    var pins = kit.all(ctx, '.pin');
    var parts = pins.map(function (p) { return Array.prototype.slice.call(p.children).filter(function (n) { return !n.matches('.pin-point'); }).map(rectOf); });
    for (i = 0; i < pins.length; i++) {
      var box = rectOf(pins[i]);
      if (!pins[i].textContent) continue; // 1区の gap の段：ほかの校の校名は、まだ出さない
      if (box.left < road.left - 0.5 || box.right > road.right + 0.5 || box.top < road.top - 0.5) return '札が窓の外: ' + pins[i].textContent;
      if (xs[i] < box.left || xs[i] > box.right) return '走者が札の下にいない: ' + pins[i].textContent;
      var figure = rectOf(kit.all(ctx, '.racer .fig-body')[i]);
      var head = bodyOf(kit.all(ctx, '.racer .fig-body')[i]).top;
      if (figure.height < 36 && !pins[i].hasAttribute('data-down')) return '走る姿が ' + figure.height.toFixed(1) + 'px';
      if (head < box.bottom - 1) return '札が走る姿に重なる: ' + pins[i].textContent + ' ' + (box.bottom - head).toFixed(1) + 'px';
      for (var k = i + 1; k < pins.length; k++) {
        if (parts[i].some(function (x) { return parts[k].some(function (y) { return hits(x, y); }); })) return '札が重なる: ' + pins[i].textContent + ' と ' + pins[k].textContent + ' ' + [rectOf(pins[i]).right, rectOf(pins[k]).left].map(Math.round).join('＞');
      }
    }
    // 4人の札は、番号・校名・差の行の高さがそろう。止まった印も、窓の中に全部見える
    var level4 = function (selector, side) { return kit.all(ctx, '.pin ' + selector).map(function (n) { return Math.round(rectOf(n)[side]); }).filter(function (y, n, all) { return all.indexOf(y) === n; }); };
    if (!ctx.root.querySelector('.pins[data-bare]') && (level4('.pin-rank', 'bottom').length > 1 || level4('.pin-name', 'top').length > 1 || level4('.pin-gap, .pin-slip', 'top').length > 1)) return '札の行の高さがそろっていない';
    if (kit.all(ctx, '.pin-mark').some(function (n) { return rectOf(n).left < road.left || rectOf(n).right > road.right || rectOf(n).width < 10; })) return '止まった印が切れている';
    // 順位は、窓の中でいちばん大きい字
    var size = function (n) { return parseFloat(getComputedStyle(n).fontSize); };
    var big = ctx.root.querySelector('.pin[data-mine] .pin-rank strong');
    if (big && !pins[me].hasAttribute('data-down') && kit.all(ctx, '.view *').some(function (n) { return n !== big && size(n) >= size(big); })) return '自分の大学の順位が、窓でいちばん大きい字でない';
    return '';
  }

  // 襷がつながらない線（超えた校の、出ている行のすぐ上。だれも超えていなければ、いちばん下）に1本。
  // line：出してよいか（この区間の襷渡しで数えるか）。seen：いま出ている行。where：表（'.rows' か、これまでの '.past-rows'）
  // hurry：線まであと何秒か（1分を切っているときだけ。なければ null）
  // h：その線の handoff
  function cutoffProblem(ctx, placed, line, seen, where, hurry, h) {
    var at = h.lineSec === undefined ? h.limitSec : h.lineSec;
    var list = kit.all(ctx, where + ' .cutoff');
    if (list.length !== (line ? 1 : 0)) return '襷がつながらない線が ' + list.length + ' 本';
    var over = kit.all(ctx, where + ' .row').filter(function (n) { return n.hasAttribute('data-over'); }).length;
    var late = line ? placed.standings.filter(function (t) { return t.gapSec >= at; }).length : 0;
    if (over !== late) return '線を超えた印が ' + over + ' 校（' + late + ' のはず）';
    if (!line) return '';
    if (list[0].textContent !== (hurry ? 'あと' + ui.span(hurry) + 'で' : at === h.limitSec ? '先頭から' + ui.span(h.limitSec) + 'で' : 'ここから') + '襷がつながらない') return '線の一言が「' + list[0].textContent + '」';
    if (list[0].hasAttribute('data-hurry') !== !!hurry) return '線の強さが違う';
    // 線のすぐ上の順位が、表に出ていないときだけ、線の上に「…」の行
    var more = kit.all(ctx, where + ' .more').filter(function (n) { return rectOf(n).height > 0; });
    var last = seen.filter(function (n) { return !n.hasAttribute('data-over'); }).pop();
    var gap = !!last && parseInt(last.textContent, 10) !== placed.standings.length - late;
    if (more.length !== (gap ? 1 : 0)) return gap ? '出していない順位があるのに、線の上に「…」がない' : '線の上に、いらない「…」がある';
    if (gap && (rectOf(more[0]).top < rectOf(last).bottom - 0.5 || rectOf(more[0]).bottom > rectOf(list[0]).top + 0.5)) return '「…」が、最後の行と線のあいだにない';
    var box = rectOf(list[0]);
    var teams = rectOf(ctx.root.querySelector(where));
    if (box.height < 12 || box.width < teams.width - 1 || box.bottom > teams.bottom + 0.5) return '線が、表の幅いっぱいに見えていない: ' + box.width + '×' + box.height;
    for (var i = 0; i < seen.length; i++) {
      var below = rectOf(seen[i]).top > box.top;
      if (below !== seen[i].hasAttribute('data-over')) return '線の場所が違う: ' + seen[i].textContent + ' が線の' + (below ? '下' : '上');
    }
    var goal = getComputedStyle(ctx.root.querySelector('.row[data-goal]'), '::after');
    var mine = getComputedStyle(list[0]);
    return mine.backgroundImage !== goal.backgroundImage && mine.backgroundColor !== goal.backgroundColor ? '' : '線が、シード権の線と同じ見た目';
  }
  // 自分の大学が一斉スタートに入っているときの知らせ
  function massText(r) {
    return r.massStart && r.massStart.mine ? '一斉スタート（先頭の' + ui.span(r.massStart.limitSec) + 'あと）' : '';
  }
  // 表に出る校の数（使える高さで決まる）
  function sizeNow() {
    return kit.room() >= 780 ? 16 : kit.room() >= 620 ? 9 : 6;
  }
  // 1区の前の、16校の強さの表（強い順）。低い画面では、いちばん強い校と、自分に近い校
  function strengthsProblem(ctx, field) {
    var rows = kit.all(ctx, '.rows .row');
    if (kit.all(ctx, '.cutoff').length) return '1区を走り終える前に、襷の線がある';
    if (one(ctx, '.teams-head') !== '1区を走る人の強さ強い順') return '強さの表の見出しが「' + one(ctx, '.teams-head') + '」';
    var want = field.rows.map(function (t) { return t.order + t.name + power(t); }).join('｜');
    if (one(ctx, '.rows .row') !== want) return '強さの表が「' + one(ctx, '.rows .row') + '」（「' + want + '」のはず）';
    var me = field.rows.map(function (t) { return t.isMine; }).indexOf(true);
    if (rows.map(function (n) { return n.hasAttribute('data-mine'); }).indexOf(true) !== me) return '強さの表の、自分の大学の印が違う';
    var near = field.rows.map(function (_, k) { return k; }).sort(function (a, b) { return (b === 0) - (a === 0) || Math.abs(a - me) - Math.abs(b - me) || a - b; }).slice(0, sizeNow()).sort(function (a, b) { return a - b; });
    var seen = rows.filter(function (n) { return rectOf(n).height > 0; });
    if (seen.map(function (n) { return rows.indexOf(n); }).join() !== near.join()) return '強さの表に出ている行が ' + seen.map(function (n) { return rows.indexOf(n) + 1; }).join();
    var box = rectOf(ctx.root.querySelector('.teams'));
    return seen.some(function (n) { return rectOf(n).height < 15.99 || rectOf(n).bottom > box.bottom + 0.5; }) ? '強さの表の行が低いか、はみ出す' : '';
  }

  // 順位表の中身。placed：番号の側の race。told：印を出してよいか。sec：差の代わりに秒を出す段か。move：自分の行に出す「▲2」（なければ null）。
  // counts：襷がつながらない線を出してよいか
  function boardProblem(ctx, r, placed, told, sec, move, counts) {
    var rows = kit.all(ctx, '.rows .row');
    if (!placed.standings) return strengthsProblem(ctx, placed.field);
    var ran = ui.app.cue ? ui.app.cue.before.race : r; // 線と一斉スタートは、走った区間のもの
    if (one(ctx, '.teams-head') !== (ran.massStart ? ran.massStart.names.length + '校が一斉スタート' : Dopa.config.race.seedRank + '位までシード権')) return '順位表の見出しが「' + one(ctx, '.teams-head') + '」';
    for (var i = 0; i < 16; i++) {
      var t = placed.standings[i];
      var slip = told ? slipFor(r, t) : null;
      var want = t.rank + t.name + (sec && slip ? '+' + ui.span(slip.sec) : t.isMine && move ? move : ui.span(t.gapSec));
      if (!rows[i] || rows[i].textContent !== want) return '順位表の行が「' + (rows[i] && rows[i].textContent) + '」（「' + want + '」のはず）';
      if (rows[i].hasAttribute('data-mine') !== t.isMine || (rows[i].getAttribute('data-slip') || '') !== (slip ? slip.key : '')) return '順位表の行の印が違う: ' + want;
    }
    // 高さで決まる校の数。1位・8位・自分・前・後ろは、いつもいる。残りは自分に近い順
    var size = sizeNow();
    var me = mineAt(placed);
    var must = [0, Dopa.config.race.seedRank - 1, me, me - 1, me + 1];
    var near = placed.standings.map(function (_, k) { return k; }).sort(function (a, b) {
      return (must.indexOf(b) >= 0) - (must.indexOf(a) >= 0) || Math.abs(a - me) - Math.abs(b - me) || a - b;
    }).slice(0, size).sort(function (a, b) { return a - b; });
    var seen = rows.filter(function (n) { return rectOf(n).height > 0; });
    if (seen.map(function (n) { return rows.indexOf(n); }).join() !== near.join()) return '順位表に出ている行が ' + seen.map(function (n) { return rows.indexOf(n) + 1; }).join() + '（' + near.map(function (k) { return k + 1; }).join() + ' のはず）';
    var box = rectOf(ctx.root.querySelector('.teams'));
    for (i = 0; i < seen.length; i++) {
      var line = rectOf(seen[i]);
      if (line.height < 15.99 || line.bottom > box.bottom + 0.5) return '順位表の行の高さが ' + line.height + 'px か、下にはみ出す';
      // 番号が飛ぶ所には、点線がある
      var skips = i < seen.length - 1 && near[i + 1] !== near[i] + 1;
      if ((getComputedStyle(seen[i], '::after').backgroundImage !== 'none') !== skips) return (near[i] + 1) + '位の下の点線が違う';
    }
    var cut = cutoffProblem(ctx, placed, counts, seen, '.rows', null, ran.handoff);
    if (cut) return cut;
    var style = getComputedStyle(rows[me]);
    return style.backgroundColor !== getComputedStyle(rows[me ? 0 : 1]).backgroundColor && Number(style.fontWeight) >= 700 ? '' : '自分の大学の行が、塗りと太字でない';
  }

  function dealing(cue) { return cue.name === 'charge' || cue.name === 'deal'; }

  // 帯（いまの区間）。no：区間の番号（全部終わったら null）。day：言ってよい天候（まだなら null）
  function bandText(v, no, day) {
    var r = v.race;
    var leg = no ? r.sections[no - 1].leg : 'back';
    return (no ? r.sections[no - 1].name + r.sections[no - 1].trait : v.raceName) + (leg === 'out' ? '1日目' : '2日目') + (day ? day.label : '');
  }
  function callText(r, run) {
    return run.call ? '「' + r.calls.filter(function (c) { return c.key === run.call; })[0].label + '」' : '';
  }
  // 声が効いた秒（声をかけた区間だけ）。gap の段を過ぎてから
  function effectText(r, run) {
    var name = '「' + pickName(r, run.call) + '」';
    if (run.callSec === 0) return '声がなくても同じだった';
    if (run.like) return run.callSec < 0 ? name + 'で ' + ui.span(run.callSec) + '速い' : name + 'が裏目 +' + ui.span(run.callSec);
    return run.callSec < 0 ? name + 'で ' + ui.span(run.callSec) + '速くなった' : name + 'が裏目。' + ui.span(run.callSec) + 'おそくなった';
  }
  // 天候に強い人が、その天候の日に走ったあと。gap の段を過ぎてから
  function likedText(run) {
    var cue = ui.app.cue;
    if (!run.like || (cue && ['reel', 'slip', 'gap'].indexOf(cue.name) >= 0)) return '';
    return run.like.label + '：' + ui.span(run.like.sec) + '速く走った';
  }
  // 下の帯：走り終えた走者
  function reportText(r, placed) {
    var run = r.runs[r.runs.length - 1];
    var leg = !r.done && r.sections[r.next - 1].leg !== r.sections[run.section - 1].leg ? placed.legs.out : null;
    if (run.call && !(ui.app.cue && ui.app.cue.name === 'reel')) {
      return (leg ? '往路' + (leg.won ? '優勝' : leg.rank + '位') : '') + r.sections[run.section - 1].name + run.name + (run.accident ? fallText(run) : run.isRecord ? '区間新' : run.isPrize ? '区間賞' : '区間' + run.sectionRank + '位') +
        ui.time(run.time) + likedText(run) + effectText(r, run);
    }
    return (leg ? '往路' + (leg.won ? '優勝' : leg.rank + '位') : '') + r.sections[run.section - 1].name + run.name + callText(r, run) + ui.time(run.time) +
      (run.accident && run.isPrize ? '' : '区間' + run.sectionRank + '位') + (run.isPrize ? '区間賞' : '') + (run.isRecord ? '区間新' : '') + fallText(run) + (!run.accident && likedText(run) || othersText(r));
  }

  // 選ぶ時の1行：区間・姓・役（足を止めたら、その秒）・区間の順位・順位の動き・右に、往路の順位と、声が効いた秒と、天候
  function briefText(r) {
    var run = r.runs[r.runs.length - 1];
    var h = r.rankHistory;
    var up = h.length > 1 ? h[h.length - 2] - h[h.length - 1] : 0;
    var leg = r.sections[r.next - 1].leg !== r.sections[run.section - 1].leg ? r.legs.out : null;
    return r.sections[run.section - 1].name + run.name.split(' ')[0] + (run.accident ? fallText(run) : run.tierLabel + ' ' + ui.diff(run.tierSec)) +
      (run.isRecord ? '区間新' : run.isPrize ? '区間賞' : '区間' + run.sectionRank + '位') + (up ? (up > 0 ? '▲' : '▼') + Math.abs(up) : '') +
      (leg ? '往路' + (leg.won ? '優勝' : leg.rank + '位') : '') + (run.call && run.callSec ? '「' + pickName(r, run.call) + '」' + ui.diff(run.callSec) : '') + (run.like ? run.like.label + ' −' + ui.span(run.like.sec) : '');
  }

  // 天候の発表の段。窓も台も声かけもなく、天候だけ
  function skyProblem(ctx) {
    var v = ui.view();
    var r = v.race;
    var leg = r.sections[r.next - 1].leg;
    var w = r.weather[leg];
    var want = (leg === 'out' ? '1日目（往路）' : '2日目（復路）') + 'の天候' + w.label + w.note;
    if (one(ctx, '.body') !== want) return '発表が「' + one(ctx, '.body') + '」（「' + want + '」のはず）';
    if (kit.all(ctx, '.sky')[0].getAttribute('data-weather') !== w.key) return '発表の色が違う';
    return tintProblem(ctx, w.key, '') || kit.hudProblem(ctx) || kit.primaryProblem(ctx, ui.motion.skipLabel) || layoutProblem(ctx);
  }

  // 演出の途中の画面が、その段までの値だけで描かれているか。前の値は cue.before（走る前の view）、あとの値は今回の run
  function beatProblem(ctx, cue) {
    if (ctx.root.getAttribute('data-beat') !== cue.name) return 'data-beat が ' + ctx.root.getAttribute('data-beat');
    if (cue.name === 'sky') return skyProblem(ctx);
    if (dealing(cue)) return restProblem(ctx, null, cue.name === 'deal' ? Math.min(cue.step, 3) : 0);
    var v = ui.view();
    var r = v.race;
    var run = r.runs[r.runs.length - 1];
    var beat = cue.name;
    var spin = beat === 'reel' && cue.step < 2;
    var odds = cue.before.race.nextSlip;
    var hidden = spin || (beat === 'reel' && !!odds); // 転倒が起きうる区間では、役が止まっても、タイムはまだ
    var told = beat !== 'reel'; // アクシデントを言ってよい
    var day = r.weather[r.sections[run.section - 1].leg];
    var before = cue.before.race;
    var placed = beat === 'rank' || beat === 'sash' ? r : before;
    var field = beat === 'reel' || beat === 'slip' ? before : r;
    var next = beat === 'sash' ? r.next : run.section;
    var up = before.rank === null ? 0 : before.rank - run.rankAfter;
    var who = r.sections[run.section - 1].name + run.name;
    var newDay = !r.done && r.sections[r.next - 1].leg !== r.sections[run.section - 1].leg;
    var want = {
      '.view-band': bandText(v, next, beat === 'sash' && newDay ? null : day), // 2日目の天候は、発表の段まで言わない
      '.strip': r.sections[run.section - 1].name + 'の走り',
      '.window': spin ? '' : run.tierLabel + ui.diff(run.tierSec),
      '.report': hidden ? who + callText(r, run) + '走っている'
        : beat === 'slip' ? who + callText(r, run) + fallText(run) + othersText(r)
          : beat === 'gap' ? who + callText(r, run) + ui.time(run.time) + '先頭との差' + (before.leaderGap === null ? '' : ui.span(before.leaderGap)) + ui.span(run.gapAfter) +
            (before.leaderGap === null ? '' : run.gapAfter > before.leaderGap ? '広がった' : run.gapAfter < before.leaderGap ? '縮んだ' : '変わらない')
            : reportText(r, placed),
      '.effect': (beat === 'rank' || beat === 'sash') && run.call ? effectText(r, run) : '',
      '.calling': '', '.change': '', '[data-key="log-open"]': '', // 次の選びも、次の区間の材料も、まだ出さない
      '.baton-side': beat === 'sash' ? who + '｜' + r.sections[r.next - 1].name + r.lineup[r.next - 1].name : '',
      '.relay-title': beat !== 'sash' ? '' : r.nextHandoffLost ? '襷がつながらない（繰り上げスタート）' : '襷をつなぐ' + (newDay ? '（ここから2日目の復路）' : ''),
      '.next-label': beat === 'sash' ? '' : r.sections[run.section - 1].name + 'を走る',
      '.next-line': beat === 'sash' ? '' : run.name + callText(r, run),
    };
    var seen = viewProblem(ctx, r, field, { down: beat === 'slip', told: told, bare: beat === 'gap', named: !!placed.standings }) ||
      boardProblem(ctx, r, placed, told, beat === 'slip', beat === 'rank' && up ? (up > 0 ? '▲' : '▼') + Math.abs(up) : null, before.handoff.counts);
    if (seen) return beat + '：' + seen;
    for (var selector in want) {
      if (one(ctx, selector) !== want[selector]) return beat + '：' + selector + ' が「' + one(ctx, selector) + '」（「' + want[selector] + '」のはず）';
    }
    if (tintProblem(ctx, day.key, day.key)) return beat + '：' + tintProblem(ctx, day.key, day.key);
    if (kit.all(ctx, '.baton-band').length !== (beat !== 'sash' ? 0 : r.nextHandoffLost ? 2 : 1)) return '襷の帯の数が違う';
    if (beat === 'sash' && kit.all(ctx, '.baton')[0].getAttribute('data-sash') !== v.school.color) return '渡る襷の色が違う';
    // 前の中継所で途切れていたら、渡るのは予備の白い襷
    if (beat === 'sash' && kit.all(ctx, '.baton')[0].hasAttribute('data-spare') !== r.handoffsLost.some(function (no) { return no < r.next; })) return '渡る襷が、予備の襷かどうかが違う';
    return kit.hudProblem(ctx) || kit.primaryProblem(ctx, ui.motion.skipLabel) || layoutProblem(ctx);
  }

  // いま出ている画面が view のとおりか。call は、押して選んだはずの声の札（押していなければ null ＝おすすめ）。違えば理由、合っていれば ''
  function problem(ctx, call) {
    if (ui.app.cue) return beatProblem(ctx, ui.app.cue);
    if (ctx.root.hasAttribute('data-beat') || ctx.root.hasAttribute('data-live') || ctx.root.hasAttribute('aria-busy')) return '演出の印が残っている';
    if (one(ctx, '.baton, .gap-way, .row-move, .spin, .pin-slip, .rows .row-slip, .sky, [data-hit], [aria-disabled]')) return '演出の要素が残っている';
    if (ui.app.local.log) return logProblem(ctx);
    return asked(ui.view()) ? morningProblem(ctx, ui.app.local.answer || 'swap') : restProblem(ctx, call, null);
  }
  // 演出のない画面と、札がめくれる段（open：めくれた枚数。演出のない画面は null）。札のほかは、同じ見た目
  // ask：朝の2択（下の askWant）。声の札の代わりに出ている
  function restProblem(ctx, call, open, ask) {
    var v = ui.view();
    var r = v.race;
    var last = r.runs[r.runs.length - 1];
    var section = r.sections[(r.next || last.section) - 1];
    var shown = last ? r.sections[last.section - 1] : section; // 台に出ている結果の区間（往路の最後の区間のあとも1日目）
    var today = r.weather[section.leg]; // 次に走る日の天候
    var want = {
      '.view-band': bandText(v, r.next, today),
      '.strip': r.done ? shown.name + 'の走り' : '', // 選ぶ時は、台と順位表がない
      '.window': r.done ? last.tierLabel + ui.diff(last.tierSec) : '',
      '.teams-head': r.done ? '8位までシード権' : '',
      '.report': !last ? v.raceName : r.done ? reportText(r, r) : briefText(r),
      '.past': '', // 過去の区間は、押すまで出さない
      '.finish': r.done ? '総合' + r.rank + '位' + r.sections.length + '区間を走り終えた合計 ' + ui.time(r.standings[r.rank - 1].total) + '順位表を見る' : '',
    };
    var next = '結果へ';
    if (r.done) {
      if (kit.all(ctx, '.opt, .calling, .change').length) return '走り終えたのに、声の札か次の区間が出ている';
    } else if (ask) {
      Object.assign(want, ask.want);
      next = ask.go;
    } else {
      var chosen = open === null ? call || bestOf(r) : null;
      Object.assign(want, handWant(v, open === null ? { chosen: chosen } : { open: open }));
      var bad = open === null ? picksProblem(ctx, r, chosen) : dealtProblem(ctx, r, open);
      if (bad) return bad;
      next = open === null ? '「' + pickName(r, chosen) + '」で走る' : ui.motion.skipLabel;
    }
    for (var selector in want) {
      if (one(ctx, selector) !== want[selector]) return selector + ' が「' + one(ctx, selector) + '」（「' + want[selector] + '」のはず）';
    }
    var seen = viewProblem(ctx, r, r, { down: false, told: true, bare: false, named: true }) || (r.done ? boardProblem(ctx, r, r, true, false, null, r.handoff.counts) : '');
    if (seen) return seen;
    if (/残り|声なし|次に声/.test(kit.spoken(ctx.root))) return '古い文がある';
    return tintProblem(ctx, today.key, r.done ? r.weather[shown.leg].key : null) || kit.hudProblem(ctx) || kit.primaryProblem(ctx, next) || layoutProblem(ctx);
  }

  // 「順位表を見る」の板が、view のとおりか。1区の前は、16校の強さだけ
  function logProblem(ctx) {
    var r = ui.view().race;
    var ran = !!r.standings;
    var want = {
      '.sheet-title': ran ? '順位表と、これまでの走り' : '16校の強さ',
      '.lately': ran ? reportText(r, r) : '',
      '.past-mass': r.massStart ? '2日目の朝に、' + r.massStart.names.length + '校が一斉スタート' : '',
      '.half-title': !ran ? '' : [['out', '往路'], ['back', '復路']].map(function (x) {
        var leg = r.legs[x[0]];
        return x[1] + ' ' + (leg ? leg.rank + '位' + (leg.won ? x[1] + '優勝' : '') : '—');
      }).join('｜'),
      '.cell': !ran ? '' : r.sections.map(function (s, i) { return s.name + (i < r.rankHistory.length ? r.rankHistory[i] + '位' : '—'); }).join('｜'),
      '.past-rows .row': !ran ? '' : r.standings.map(function (t) {
        var slip = slipFor(r, t);
        return t.rank + t.name + (slip ? slip.label + ' +' + ui.span(slip.sec) : '') + ui.span(t.gapSec);
      }).join('｜'),
      '.sheet .teams-head': r.field ? r.sections[r.field.section - 1].name + 'を走る人の強さ強い順' : '',
      '.sheet .rows .row': r.field ? r.field.rows.map(function (t) { return t.order + t.name + power(t); }).join('｜') : '',
    };
    for (var selector in want) {
      if (one(ctx, selector) !== want[selector]) return selector + ' が「' + one(ctx, selector) + '」（「' + want[selector] + '」のはず）';
    }
    if (kit.all(ctx, '.sheet .row').some(function (n) { return rectOf(n).height < 20; })) return '板の中に、隠れている行がある';
    var cut = ran && cutoffProblem(ctx, r, r.handoff.counts, kit.all(ctx, '.past-rows .row'), '.past-rows', hurryOf(r), r.handoff);
    if (cut) return cut;
    if (one(ctx, '[data-key="sheet-close"]') !== 'とじる') return '「とじる」がない';
    return kit.hudProblem(ctx) || layoutProblem(ctx);
  }

  // 朝の2択を、まだ答えていないか
  function asked(v) {
    return !v.race.done && !!v.race.advice && ui.app.answered !== v.year + v.race.sections[v.race.next - 1].leg;
  }
  // 朝の2択が、view.race.advice のとおりか。answer：選んでいるはずの札。文は、画面のファイルとは別に、ここで決まりから組み立てる
  function morningProblem(ctx, answer) {
    var v = ui.view();
    var r = v.race;
    var a = r.advice;
    var leg = r.sections[r.next - 1].leg;
    var into = memberOf(v, a.in.id);
    var out = memberOf(v, a.out.id);
    function family(m) { return m.name.split(' ')[0]; }
    var why = {
      like: a.like && a.like.label, slip: '転倒しにくい', fast: 'いま速い',
      weather: { snow: '雪の日に速い', rain: '雨の日に速い', cold: '寒い日に速い', hot: '暑い日に速い' }[r.weather[leg].key],
    }[a.reason.key];
    function card(m, title, sub, slip) { return title + sub + '・' + m.grade + '年' + (a.slip ? '転倒' + slip + '%' : ''); }
    var bad = restProblem(ctx, null, null, {
      go: answer === 'swap' ? family(into) + 'に替える' : family(out) + 'のまま',
      want: {
        '.ask': why + ' ' + family(into) + 'を、' + a.section + '区に入れる？' + (leg === 'out' ? '1日目' : '2日目') + 'の朝',
        '.opt': card(into, family(into) + 'に替えるおすすめ', '補欠', a.slip && a.slip.in) + '｜' + card(out, family(out) + 'のまま', 'いまの' + a.section + '区', a.slip && a.slip.out),
        '.change': answer === 'swap' ? family(into) + 'に替えると、' + a.section + '区は約' + ui.span(a.sec) + '速い' : family(out) + 'のままなら、' + a.section + '区はいまのまま',
        '.next-up, .links, .swap-note, .mass, .lost-chip': '',
      },
    });
    if (bad) return bad;
    if (pressed(ctx) !== answer) return '選んでいるほうが ' + pressed(ctx) + '（' + answer + ' のはず）';
    if (ctx.root.querySelector('[data-call]')) return '聞いているのに、主ボタンが声の札の色';
    var faces = kit.all(ctx, '.morning .face-pic');
    return faces.length === 2 && faces[0].isEqualNode(ui.face(into.face, 46, v.school.color)) && faces[1].isEqualNode(ui.face(out.face, 46, v.school.color)) ? '' : '2人の顔が違う';
  }
  // 主ボタンで1区間走る。朝の2択があれば、先に「そのまま」と答える
  function spin(ctx) {
    if (asked(ui.view())) {
      ctx.root.querySelector('[data-key="morning-keep"]').click();
      kit.primary(ctx).click();
    }
    kit.primary(ctx).click();
  }

  function layoutProblem(ctx) {
    var bad = ui.fitProblems(ctx.root).concat(ui.nowrapProblems(ctx.root), ui.nameFitProblems(ctx.root));
    // いちばん内側のものを言う
    kit.all(ctx, '*').reverse().forEach(function (n) {
      if (n.clientWidth && n.scrollWidth > n.clientWidth + 1) bad.push(n.className + ' の中身が横にはみ出す（' + n.scrollWidth + ' > ' + n.clientWidth + '）: ' + n.textContent);
    });
    // 高さは、動きのないときの形で測る（めくれる途中の札は、立体に回っていて、WebKit はその奥行きも中身の高さに数える。H-028）
    var live = ctx.root.getAttribute('data-live');
    ctx.root.removeAttribute('data-live');
    kit.all(ctx, '.view-band, .report, .report-lines, .middle, .machine, .teams, .rows, .relay, .choose, .opt-face, .change, .baton, .sky, .past, .past-rows').forEach(function (n) {
      if (n.scrollHeight > n.clientHeight + 1) bad.push(n.className + ' の中身が縦にはみ出す: ' + n.scrollHeight + ' > ' + n.clientHeight);
    });
    if (live !== null) ctx.root.setAttribute('data-live', live);
    // 選ぶ時と結果を見る時の、上から順のまとまり：重ならず、緑の帯か主ボタンに隠れない
    var foot = ctx.root.querySelector('.foot');
    kit.all(ctx, '.live, .calling, .next-words').forEach(function (box) {
      var kids = Array.prototype.slice.call(box.children);
      kids.forEach(function (n, i) {
        var under = kids[i + 1];
        function low(x) { return x.matches('.ask, .links') ? Math.max.apply(null, Array.prototype.filter.call(x.children, function (c) { return c.textContent; }).map(function (c) { return kit.inkRect(c).bottom; })) : rectOf(x).bottom; } // 下線の字の、押す所の余りは数えない
        function high(x) { return x.matches('.ask, .links') ? Math.min.apply(null, Array.prototype.filter.call(x.children, function (c) { return c.textContent; }).map(function (c) { return kit.inkRect(c).top; })) : rectOf(x).top; }
        if (under && high(under) < low(n) - 1) bad.push(n.className + ' と ' + under.className + ' が重なる（' + (low(n) - high(under)).toFixed(1) + 'px）');
        if (!ctx.root.querySelector('.sheet') && kit.room() >= 560 && low(n) > rectOf(foot).top + 1) bad.push(n.className + ' が下に隠れる（' + (low(n) - rectOf(foot).top).toFixed(1) + 'px）');
      });
    });
    // 引き直すの押す所は44px以上で、札に重なっても、字と印には重ならない
    kit.all(ctx, '.calling .link').forEach(function (n) {
      if (rectOf(n).height < 44 || rectOf(n).width < 44) bad.push('「' + n.textContent + '」の押す所が ' + rectOf(n).width + '×' + rectOf(n).height);
    });
    // 帯の1行・順位表の1行の中で、となりの文字と重ならない
    kit.all(ctx, '.view-band, .report-line, .report-leg, .row, .teams-head, .relay-title, .next-line, .ask, .calling .links, .change-row').forEach(function (n) {
      var shown = Array.prototype.filter.call(n.children, function (x) { return rectOf(x).height; }); // 幅の狭い画面で隠すものは、とばす
      for (var i = 1; i < shown.length && !n.matches('.report-leg'); i++) {
        if (rectOf(shown[i]).top < rectOf(shown[i - 1]).bottom - 3 && kit.inkRect(shown[i - 1]).right > rectOf(shown[i]).left + 0.5) bad.push(n.className + ' の中で「' + shown[i - 1].textContent + '」が次に重なる');
      }
    });
    return bad[0] || '';
  }

  // 主ボタンの場所
  function places(ctx) {
    var box = rectOf(kit.primary(ctx));
    return Math.round(box.top) + '-' + Math.round(box.bottom);
  }

  test('見本の条件', function (ctx) {
    var r = ui.view().race;
    var cue = ui.app.cue;
    if (kit.sampleProblem(ctx)) return kit.sampleProblem(ctx);
    switch (ctx.params.preset) {
      case 'reel':
        return (cue.name === 'reel' && cue.step === 0) || '回り始めた所でない';
      case 'gap':
        return cue.name === 'gap' || '先頭との差を見せている所でない';
      case 'rank':
        return cue.name === 'rank' || '順位を見せている所でない';
      case 'sash':
      case 'lost':
        return cue.name === 'sash' || '襷を渡している所でない';
      case 'slip':
        return cue.name === 'slip' || 'アクシデントを見せている所でない';
      case 'sky':
        return cue.name === 'sky' || '天候を発表している所でない';
      case 'snow':
        return (pressed(ctx) === 'calm' && kit.texts(ctx, '.opt-label')[0] === '転倒') || '「落ち着け」が選ばれた、転倒の見込みの札でない';
      case 'anchor':
        return (r.next === 8 && kit.texts(ctx, '.opt-label').join() === '抜かれる,抜かれる,抜かれる' && !kit.all(ctx, '.change-note').length) || '8区の前で、「抜かれる」だけの札でない';
      case 'called':
        return kit.all(ctx, '.effect.good').length === 1 || '「速くなった」が出ていない';
      case 'backfire':
        return kit.all(ctx, '.effect.bad').length === 1 || '「裏目」が出ていない';
      case 'swap':
        return (pressed(ctx) === 'swap' && kit.all(ctx, '.morning').length === 1) || '朝の2択で、替えるほうが選ばれていない';
      case 'like':
        return (kit.all(ctx, '.liked').length === 1 && kit.all(ctx, '.effect.good').length === 1) || '天候に強い人の1文と、声が効いた秒が並んでいない';
      case 'log':
        return kit.all(ctx, '.sheet .past').length === 1 || '順位表の板が開いていない';
      case 'mid':
        return pressed(ctx) === 'push' || '「行け！」が選ばれていない';
      case 'top':
        return !r.ahead || '前に校がいる';
      case 'near':
        return kit.all(ctx, '.lost-chip.near').length === 1 || '「あと○秒おくれると」が出ていない';
      case 'rare':
        return kit.all(ctx, '.opt[data-rare="super"]').length === 1 || '激レアの札がない';
      case 'dopa':
        return kit.all(ctx, '.opt[data-rare="dopa"]').length === 1 || 'ドパ級の札がない';
      case 'again':
        return (!r.dealsLeft && !kit.all(ctx, '[data-key="deal"]').length) || '残り0の、ボタンのない所でない';
      case 'deal':
        return (cue.name === 'deal' && kit.all(ctx, '.opt.turned').length === 1) || '2枚めくれた所でない';
      case 'charge':
        return (cue.name === 'charge' && kit.all(ctx, '.opt.turned').length === 3) || 'めくれる前の一拍でない';
      case 'mass':
        return ctx.root.querySelector('.mass') !== null || '自分の大学の一斉スタートが出ていない';
      case 'late':
        return kit.all(ctx, '.lost-chip:not(.near)').length === 1 || '襷がつながらない知らせがない';
      case 'handoff':
      case 'done':
        return true;
      default:
        return r.runs.length === 0 || '1区の前でない';
    }
  });

  test('画面の文字が view のとおり', function (ctx) {
    return problem(ctx, null) || true;
  });

  test('走る人が、道の中に、頭から足まで大きく見えている', function (ctx) {
    return !ctx.root.querySelector('.road') || visibleProblem(ctx) || true;
  });

  test('タイムの見せ方', function () {
    var got = [3792, 3600, 7199, 31430, 3518, 3599].map(ui.time).join('／');
    return got === '1時間3分12秒／1時間0分0秒／1時間59分59秒／8時間43分50秒／58分38秒／59分59秒' || got;
  });

  // 札の場所（主ボタンと、3枚の左上）
  function spotsOf(ctx) {
    return places(ctx) + '｜' + kit.all(ctx, '.opt').map(function (n) { return Math.round(rectOf(n).left) + '-' + Math.round(rectOf(n).top); }).join();
  }
  test('声の札：おすすめがはじめから選ばれていて、別の札を押すと、選びと、一言と、緑の帯が替わるだけ（走らない・動かない）。％は変わらない', kit.restoring(function (ctx) {
    var asks = [1, 4, 8];
    for (var i = 0; i < asks.length; i++) {
      reach(RACES[0], asks[i]);
      ui.show('race');
      var where = asks[i] + '区の前：';
      if (problem(ctx, null)) return where + problem(ctx, null);
      var at = spotsOf(ctx);
      var said = one(ctx, '.opt');
      var state = ui.app.state;
      var r = ui.view().race;
      var steps = othersOf(r).concat(bestOf(r), othersOf(r)[0], othersOf(r)[0]);
      for (var n = 0; n < steps.length; n++) {
        callButton(ctx, steps[n]).click();
        if (ui.app.state !== state) return where + '札を選んだだけで走った';
        if (problem(ctx, steps[n])) return where + (n + 1) + '回目に押したあと：' + problem(ctx, steps[n]);
        if (spotsOf(ctx) !== at || one(ctx, '.opt') !== said) return where + (n + 1) + '回目で、札が動いたか、中身が変わった';
      }
    }
    return true;
  }));

  // どの見本から始めても、まったく同じことをする項目：見本なしの画面でだけ走らせる（大きさごとには、いつも走る）
  function once(fn) {
    return function (ctx) { return ctx.params.preset ? { ok: true, detail: '見本なしの画面で見る' } : fn(ctx); };
  }
  // 押せる場所どうしと、押せる場所と緑の帯が重ならず、どれも 44px 以上
  function touchProblem(ctx) {
    var spots = kit.all(ctx, '.calling button, .calling .opt, .foot .change, .foot button');
    var boxes = spots.map(rectOf);
    function named(n) { return '「' + n.textContent + '」'; }
    for (var i = 0; i < spots.length; i++) {
      if (boxes[i].height < 43.9) return named(spots[i]) + 'の高さが ' + boxes[i].height.toFixed(1);
      for (var k = i + 1; k < spots.length; k++) {
        var wide = Math.min(boxes[i].right, boxes[k].right) - Math.max(boxes[i].left, boxes[k].left);
        var high = Math.min(boxes[i].bottom, boxes[k].bottom) - Math.max(boxes[i].top, boxes[k].top);
        if (wide > 0.1 && high > 0.1) return named(spots[i]) + 'と' + named(spots[k]) + 'が ' + high.toFixed(1) + 'px 重なる';
      }
    }
    return '';
  }
  test('選ぶ時、「引き直す」・札・「順位表を見る」・緑の帯・主ボタンの押せる場所が、重ならない', once(kit.restoring(function (ctx) {
    for (var no = 1; no <= 8; no++) {
      reach(RACES[0], no);
      ui.show('race');
      if (touchProblem(ctx)) return no + '区の前：' + touchProblem(ctx);
    }
    for (var day = 0; day < ADVISED.length; day++) {
      ui.sample.find(ADVISED[day]);
      ui.show('race');
      if (touchProblem(ctx)) return (day + 1) + '日目の朝：' + touchProblem(ctx);
    }
    return true;
  })));

  // 人の押しは作れないので、連打よけに「止める」と答えさせて押す
  test('選ぶ時に替わってすぐは、札も、朝の2択のカードも、選べない。過ぎたら選べる', once(kit.restoring(function (ctx) {
    var guard = ui.tapGuard;
    var blocks = guard.blocks;
    function tryBoth(other, now) { // 止めているあいだと、過ぎたあと
      guard.blocks = function () { return true; };
      click(ctx, other);
      guard.blocks = blocks;
      if (now() === other) return other + ' が、替わってすぐに選べる';
      click(ctx, other);
      return now() === other ? '' : other + ' が、過ぎても選べない';
    }
    function on(group) { return function () { return ctx.root.querySelector('input[name="' + group + '"]:checked').getAttribute('data-key'); }; }
    try {
      reach(RACES[0], 3);
      ui.show('race');
      var bad = tryBoth('call-' + othersOf(ui.view().race)[0], on('call')) || problem(ctx, othersOf(ui.view().race)[0]);
      if (bad) return bad;
      ui.sample.find(ADVISED[0]);
      ui.show('race');
      return tryBoth('morning-keep', on('morning')) || morningProblem(ctx, 'keep') || true;
    } finally {
      guard.blocks = blocks;
    }
  })));

  test('札の読み上げの名前は、名前・レア度・見込みの全部・おすすめ', once(kit.restoring(function (ctx) {
    for (var no = 1; no <= 8; no++) {
      reach(SNOWY, no);
      ui.show('race');
      var r = ui.view().race;
      var want = r.choices.map(function (c) {
        return [c.label, { rare: 'レア', super: '激レア', dopa: 'ドパ級' }[c.rare], c.top8 !== null && '8位以内 ' + c.top8 + '%', c.pass !== null && '前を抜く ' + c.pass + '%',
          c.passed !== null && '抜かれる ' + c.passed + '%', c.slip !== null && '転倒 ' + c.slip + '%', c.best && 'おすすめ'].filter(Boolean).join('、');
      }).join('／');
      var got = kit.all(ctx, '.calling input').map(function (n) { return n.getAttribute('aria-label'); }).join('／');
      if (got !== want) return no + '区の前：「' + got + '」（「' + want + '」のはず）';
    }
    return true;
  })));

  // 【動き】何も触らずに8タップ。途中の3・5・8区だけ、別の札に替える
  test('8区間の全部で3枚を配り、選んだ札（触らなければおすすめ）が渡り、1回押すと1区間だけ進み、走ったあとに効いた秒が出る', fromStart(function (ctx) {
    for (var no = 1; no <= 8; no++) {
      var r = ui.view().race;
      var want = no === 3 || no > 4 && no % 3 === 2 ? othersOf(r)[no % 2] : bestOf(r);
      if (want !== bestOf(r)) callButton(ctx, want).click();
      kit.primary(ctx).click();
      var runs = ui.view().race.runs;
      if (runs.length !== no) return no + '回押して ' + runs.length + ' 区間';
      if (runs[no - 1].call !== want) return no + '区に渡った声が ' + runs[no - 1].call + '（' + want + ' のはず）';
      if (no < 8 && kit.all(ctx, '.effect').length !== (runs[no - 1].callSec ? 1 : 0)) return no + '区のあとに、効いた秒がない';
      if (problem(ctx, null)) return no + '区のあと：' + problem(ctx, null);
    }
    return true;
  }));

  // 【動き】引き直すと、3枚が替わり、残りが1つ減る。区間は進まない。選びはおすすめにもどる。3回でボタンが消え、札も主ボタンも動かない
  test('引き直す：3枚が替わって残りが減り、区間は進まず、選びはおすすめにもどる。残り0でボタンがなくなり、何も動かない', fromStart(function (ctx) {
    kit.primary(ctx).click();
    var at = spotsOf(ctx);
    for (var left = 3; left > 0; left--) {
      var r = ui.view().race;
      if (one(ctx, '[data-key="deal"]') !== '引き直す（あと' + left + '回）') return 'ボタンが「' + one(ctx, '[data-key="deal"]') + '」';
      callButton(ctx, othersOf(r)[0]).click();
      click(ctx, 'deal');
      var now = ui.view().race;
      function keys(x) { return x.choices.map(function (c) { return c.call; }).sort().join(); }
      if (now.runs.length !== 1 || now.dealsLeft !== left - 1) return '引き直したら、' + now.runs.length + '区間・残り' + now.dealsLeft;
      if (keys(now) === keys(r)) return '引き直しても、同じ3枚';
      if (problem(ctx, null)) return (4 - left) + '回目：' + problem(ctx, null);
      if (spotsOf(ctx) !== at) return (4 - left) + '回目で、札か主ボタンが動いた: ' + at + ' → ' + spotsOf(ctx);
    }
    if (kit.all(ctx, '[data-key="deal"]').length) return '残り0なのに、ボタンがある';
    kit.primary(ctx).click();
    return problem(ctx, null) || ui.view().race.runs.length === 2 || '使い切ったあとに、走れない';
  }));

  // 人の押しは作れないので、演出を始める所（ui.motion.start）からあとを見る
  test('引き直す：3枚が裏返って、1枚ずつめくれ直す。途中で主ボタンを押すと、すぐ全部めくれて、直後の人の押しは効かない', withMs(60, function (ctx) {
    reach(RACES[0], 2);
    var before = ui.view();
    ui.motion.start(before, ui.step({ type: 'deal' }));
    var cue = ui.app.cue;
    if (!cue || cue.beats.join().replace('charge,', '') !== 'deal' || problem(ctx, null)) return Promise.resolve('始まり：' + (cue ? cue.beats.join() + ' ' + problem(ctx, null) : '演出がない'));
    ui.motion.finish(); // 人の1回目の押しで呼ばれるもの
    if (ui.app.cue || ui.view().race.runs.length !== 1 || problem(ctx, null)) return Promise.resolve('途中で押したあと：' + ui.view().race.runs.length + '区間 ' + problem(ctx, null));
    if (!ui.tapGuard.blocks({ isTrusted: true })) return Promise.resolve('めくれた直後の、人の押しを止めない');
    before = ui.view();
    ui.motion.start(before, ui.step({ type: 'deal' }));
    return kit.untilDone().then(function () { return !ui.app.cue && !problem(ctx, null) && ui.view().race.dealsLeft === 1 || '最後まで待ったあと：' + problem(ctx, null); });
  }));

  // 首位、最下位、往路優勝、繰り上げ、区間新が出る大会を、1区から結果まで。何が出るかで選ぶ（書き方は samples.js）
  function done(v) {
    return v.phase === 'race' && v.race.done;
  }
  // 順位が、上がった所（up が真）か下がった所があるか
  function moves(r, up) {
    return r.rankHistory.some(function (x, i) { return i > 0 && (up ? x < r.rankHistory[i - 1] : x > r.rankHistory[i - 1]); });
  }
  var RACES = [
    { what: '順位が上がりも下がりもする大会', seed: 1, until: done, want: function (v) { return moves(v.race, true) && moves(v.race, false); } },
    { what: '往路優勝と区間新のある大会', seed: 28, until: done, want: function (v) { return v.race.legs.out.won && v.race.runs.some(function (x) { return x.isRecord; }); } },
    {
      what: '最下位になり、最後の区間が繰り上げになる大会', seed: 37, ai: Object.assign({}, ui.sample.WEAK, { call: 'random' }), until: done,
      want: function (v) { return v.race.rankHistory.indexOf(v.race.standings.length) >= 0 && v.race.handoffsLost.indexOf(v.race.sections.length) >= 0; },
    },
    { what: '声を使い、最後の区間が区間賞の大会', seed: 8, ai: { call: 'advised' }, until: done, want: function (v) { return v.race.runs[v.race.runs.length - 1].isPrize; } },
  ];
  // 2日とも雪で、4区では自分の大学とほかの校が、5区ではだれも転ばないか、だれかが転ぶ大会。と、雪の4区でだれも転ばなかった大会
  function snowy(w) { return w.key === 'snow'; }
  var SNOWY = {
    what: '2日とも雪で、4区で自分の大学もほかの校も転倒した大会', seed: 28, ai: { call: 'none' }, until: done,
    want: function (v) { return snowy(v.race.weather.out) && snowy(v.race.weather.back) && !!v.race.runs[3].accident && v.race.accidents.some(function (a) { return a.section === 4 && !a.isMine; }); },
  };
  var CALM_SNOW = {
    what: '雪の4区で、自分の大学だけが無事だった大会', seed: 1, until: done,
    want: function (v) { return snowy(v.race.weather.out) && !v.race.runs[3].accident && v.race.accidents.some(function (a) { return a.section === 4; }); },
  };
  RACES.push(SNOWY, CALM_SNOW);
  // race の at 区を走る前まで進める
  function reach(race, at) {
    if (!race.found) race.found = { seed: ui.sample.find(race)[0], year: ui.view().year };
    ui.sample.reach({ seed: race.found.seed, ai: race.ai, until: function (v) { return v.phase === 'race' && v.year === race.found.year && v.race.next === at; } });
    var r = ui.view().race; // 朝の2択は、答えたことにする（2択そのものは、朝の2択の項目で見る）
    if (!r.done && r.advice) ui.app.answered = race.found.year + r.sections[at - 1].leg;
  }
  test('区間の数だけ押すと走り終えて「結果へ」になり、どの区間のあとも view のとおりで、ボタンが動かない', kit.restoring(function (ctx) {
    for (var i = 0; i < RACES.length; i++) {
      var where = RACES[i].what + 'の';
      reach(RACES[i], 1);
      ui.show('race');
      var at = places(ctx);
      var size = ui.view().race.sections.length;
      for (var n = 1; n <= size; n++) {
        if (problem(ctx, null)) return where + n + '区の前：' + problem(ctx, null);
        if (places(ctx) !== at) return where + n + '区の前にボタンが動いた: ' + at + ' → ' + places(ctx);
        spin(ctx);
        if (ui.view().race.runs.length !== n) return where + n + '回押して ' + ui.view().race.runs.length + ' 区間';
      }
      if (problem(ctx, null)) return where + '最後の区間のあと：' + problem(ctx, null);
      if (places(ctx) !== at) return where + '最後の区間のあとに主ボタンが動いた';
      kit.primary(ctx).click();
      if (ui.app.screen !== 'result') return where + '次の画面が ' + ui.app.screen;
    }
    return true;
  }));

  // ---- 演出（motion.js）。人の押しは作れないので、始める所からあとを確かめる。押したときの効き方は e2e が見る ----

  // fn のあいだ、同じ state の view を作り直さない（1つの段を確かめるのに10回ほど読む。画面は view を書き換えない）
  function remembered(fn) {
    var original = ui.view;
    var kept = { state: null, view: null };
    ui.view = function () {
      if (kept.state !== ui.app.state) kept = { state: ui.app.state, view: original() };
      return kept.view;
    };
    try {
      return fn();
    } finally {
      ui.view = original;
    }
  }
  function callOf(race) {
    return race.ai ? race.ai.call : 'none';
  }
  // 1区間走った、いまの view で、通るはずの段（順位が変わらなければ rank はなく、最後の区間のあとは sash がない。
  // slip はその区間でだれかに起きたときだけ、sky は往路の最後の区間のあとだけ、charge は次の3枚にドパ級があるときだけ）
  function beatsNow() {
    var h = ui.view().race.rankHistory;
    var r = ui.view().race;
    var last = r.runs[r.runs.length - 1];
    var slip = r.accidents.some(function (a) { return a.section === last.section; });
    var newDay = !r.done && r.sections[r.next - 1].leg !== r.sections[last.section - 1].leg;
    return 'reel' + (slip ? ',slip' : '') + ',gap' + (h[h.length - 1] === h[h.length - 2] ? '' : ',rank') + (r.done ? '' : ',sash') + (newDay ? ',sky' : '') + (r.done || asked(ui.view()) ? '' : (r.choices.some(function (c) { return c.rare === 'dopa'; }) ? ',charge' : '') + ',deal');
  }
  // race の at 区を走る前まで進め、1区間走らせて、そのときの（走る前の view とイベント）を返す
  function spinAt(race, at) {
    reach(race, at);
    var before = ui.view();
    return { before: before, events: ui.step(Dopa.sim.choose(ui.app.state, { call: callOf(race) })) };
  }
  // 1区走らせたあとの、通る段と、その途中の見た目を全部描いて、fn(cue) を呼ぶ。理由が返ったらそこで止める。
  // open：めくれる段は、この枚数めくれた所だけ描く（なければ 0〜3枚の全部）
  function eachBeat(race, at, fn, open) {
    reach(race, at);
    var cue = ui.motion.hold(Dopa.sim.choose(ui.app.state, { call: callOf(race) }), 'reel');
    var events = cue.events.slice();
    return remembered(function () {
      for (var i = 0; i < cue.beats.length; i++) {
        var beat = cue.beats[i];
        for (var step = 0; step < (beat === 'reel' ? 3 : beat === 'deal' ? 4 : 1); step++) {
          if (beat === 'deal' && open !== undefined && step !== open) continue;
          if (beat === 'reel' && open !== undefined && step === 1) continue; // 回っているあいだの2つの区切りは、同じ見た目（違うのは、流れの続きの位置だけ）
          cue.name = beat;
          cue.step = step;
          cue.live = false;
          cue.events.splice.apply(cue.events, [0, cue.events.length].concat(events)); // fn が書き換えていれば、もどす
          ui.show('race', null, cue);
          var bad = fn(cue);
          if (bad) return bad;
        }
      }
      return '';
    });
  }

  test('演出：段の順と、段ごとの長さの合計', function () {
    var ms = ui.motion.ms.race;
    var sum = ms.reel + ms.gap + ms.rank + ms.sash;
    if (Object.keys(ms).join() !== 'reel,slip,gap,rank,sash,sky,charge,deal') return '段の順が ' + Object.keys(ms).join();
    if (ms.slip > 700 || ms.sky > 700) return 'アクシデントか天候の発表が長い: ' + ms.slip + '・' + ms.sky;
    if (ms.deal > 600 || ms.charge + ms.deal > 1200) return '札のめくれる長さが ' + ms.charge + '・' + ms.deal;
    return sum <= 1800 && sum - ms.rank <= 1400 && sum + ms.deal <= 2400 && sum + ms.slip + ms.sky + ms.deal <= 3800 || '合計が ' + sum;
  });

  test('演出：どの区間のどの段も、その段までの値だけで描かれ、主ボタンが動かず、窓の道の高さも変わらない', kit.restoring(function (ctx) {
    var tall = null; // 窓の道の高さ
    function roadProblem() {
      var road = ctx.root.querySelector('.road'); // 天候の発表の段には、窓がない
      var now = road ? rectOf(road).height : tall;
      tall = tall || now;
      return Math.abs(now - tall) < 0.5 ? '' : '窓の道の高さが変わった: ' + tall + ' → ' + now;
    }
    for (var i = 0; i < RACES.length; i++) {
      reach(RACES[i], 1);
      var size = ui.view().race.sections.length;
      for (var n = 1; n <= size; n++) {
        var where = RACES[i].what + 'の' + n + '区・';
        var at = null;
        var beats = null;
        var bad = eachBeat(RACES[i], n, function (cue) {
          beats = cue.beats.join();
          at = at || places(ctx);
          return beatProblem(ctx, cue) || roadProblem() || (places(ctx) === at ? '' : cue.name + 'でボタンが動いた: ' + at + ' → ' + places(ctx));
        }, !i ? undefined : n % 3 === 2 ? n % 4 : -1); // めくれる段は、1つ目の大会で全部。ほかの大会では、3区間に1回
        if (bad) return where + bad;
        if (beats !== beatsNow()) return where + '段が ' + beats + '（' + beatsNow() + ' のはず）';
        ui.show('race');
        if (roadProblem()) return where + '最後の見た目：' + roadProblem(); // 中身は、上の「区間の数だけ押すと」が、同じ大会の同じ所で見ている
        if (places(ctx) !== at) return where + '最後の見た目でボタンが動いた';
      }
    }
    return true;
  }));

  // あとの段の値を別のものにしても、いまの段の画面は、文字も属性も1つも変わらない
  function hiddenTest(ctx, live) {
    var original = ui.view;
    reach(RACES[0], 1);
    var sections = original().race.sections;
    var size = sections.length;
    var outward = sections.filter(function (s) { return s.leg === 'out'; }).length; // 往路の最後の区間
    var plans = [[RACES[0], 1], [RACES[0], 3], [RACES[1], outward], [RACES[2], size - 1], [RACES[3], size], [SNOWY, outward], [SNOWY, outward + 1], [CALM_SNOW, outward], [RACES[3], outward], [RACES[3], outward + 1]];
    if (live) plans = [plans[1], plans[5]];
    function fake(v, beat, spin, veiled, open) {
      var r = v.race;
      // めくれていない札を、別の札に
      if (beat === 'charge' || beat === 'deal') {
        r.choices.forEach(function (c, i) {
          c.best = i === 2;
          c.reason = c.best ? { key: 'even', section: null } : null;
          if (i >= open) Object.assign(c, { call: 'zone', label: '別の札', rare: c.rare === 'dopa' ? 'normal' : 'dopa', pass: 77, passed: 77, top8: r.standings ? null : 77 });
        });
        return v;
      }
      var run = r.runs[r.runs.length - 1];
      v.members.forEach(function (m) { m.titles = [{ key: 'x', label: '別の称号' }]; });
      if (spin) Object.assign(run, { tier: 'x', tierLabel: '別の役', tierSec: 7 });
      // 転倒が起きうる区間：起きた・起きないも、秒も、タイムも、まだ分からない
      if (veiled) {
        run.accident = run.accident ? null : { key: 'fall', label: '転倒', sec: 200 };
        r.accidents = r.accidents.length ? [] : [{ section: run.section, name: '別の大学', isMine: false, key: 'fall', label: '転倒', sec: 200 }];
      }
      if (beat !== 'sky' && run.section === outward) {
        r.weather.back = { key: 'x', label: '別の天候', note: '別の一言' };
        r.nextSlip = r.nextSlip ? null : { percent: 99, calm: 49 };
        (r.choices || []).forEach(function (c) { c.slip = 99; });
      }
      if (spin || veiled) Object.assign(run, { time: 1, sectionRank: 9, isPrize: !run.isPrize, isRecord: !run.isRecord });
      if (beat === 'reel' || beat === 'slip') Object.assign(run, { gapAfter: 7 });
      if (beat === 'reel' || beat === 'slip') Object.assign(r, { leaderGap: 7, ahead: null, behind: null, standings: [] });
      // gap の段：走者の場所と先頭との差は新しいが、番号はまだ（順の並びは同じで、番号だけを別のものにする）
      if (beat === 'gap') r.standings.forEach(function (t, i) { t.rank = 50 + i; });
      if (beat === 'reel' || beat === 'slip' || beat === 'gap') {
        Object.assign(run, { rankAfter: 99 });
        Object.assign(r, { rank: 99, rankHistory: [99], legs: { out: null, back: null } });
      }
      // 線まであと何秒かは、rank の段から
      if (beat !== 'rank' && beat !== 'sash' && beat !== 'sky') r.handoff = { limitSec: 1, leftSec: 7, counts: !r.handoff.counts };
      r.massStart = { limitSec: 1, names: ['別の大学'], mine: true }; // 一斉スタートの知らせは、演出が終わってから
      // 声が効いた秒は、先頭との差が動く段（gap）が終わるまで、どこにも出ない
      if (beat === 'reel' || beat === 'slip' || beat === 'gap') Object.assign(run, { callSec: run.callSec === null ? null : 77 - run.callSec });
      // 次の区間の材料（強さ・見込み・おすすめ）は、襷を渡し終えて、次の走者の札が出るまで
      if (r.field) Object.assign(r, { field: { section: 1, order: 9, rows: [] }, ours: [], choices: [], dealsLeft: 9 });
      if (beat !== 'sash' && beat !== 'sky') Object.assign(r, { nextHandoffLost: !r.nextHandoffLost, handoffsLost: [] });
      return v;
    }
    try {
      for (var i = 0; i < plans.length; i++) {
        var bad = eachBeat(plans[i][0], plans[i][1], function (cue) {
          cue.live = live;
          if (live) ui.redraw();
          var shown = ctx.root.cloneNode(true);
          var other = fake(JSON.parse(JSON.stringify(original())), cue.name, cue.name === 'reel' && cue.step < 2, cue.name === 'reel' && !!cue.before.race.nextSlip, cue.name === 'deal' ? cue.step : 0);
          var run = other.race.runs[other.race.runs.length - 1];
          var events = cue.events;
          // イベントの側も同じだけ書き換える（段の順は、もう決まっている）
          cue.events.splice(0, events.length, { type: 'sectionRun', run: run, rankBefore: cue.find('sectionRun').rankBefore, gapBefore: cue.find('sectionRun').gapBefore, rankAfter: run.rankAfter, gapAfter: run.gapAfter });
          ui.view = function () { return other; };
          ui.redraw();
          var same = ctx.root.isEqualNode(shown);
          ui.view = original;
          return same ? '' : cue.name + ' の ' + cue.step + ' で、あとの段の値が見えている';
        });
        if (bad) return plans[i][1] + '区・' + bad;
      }
      return true;
    } finally {
      ui.view = original;
    }
  }
  test('演出：あとの段の結果が、画面のどこにも（属性にも）出ていない', kit.restoring(function (ctx) { return hiddenTest(ctx, false); }));
  test('演出：動かしているあいだも、あとの段の結果が、動きの行き先（style）にも出ていない', kit.restoring(function (ctx) { return hiddenTest(ctx, true); }));

  function sleep(ms) {
    return new Promise(function (done) { setTimeout(done, ms); });
  }
  // 段の長さを ms にして fn を呼び、終わったら戻す
  function withMs(ms, fn) {
    return kit.restoring(function (ctx) {
      var original = ui.motion.ms.race;
      ui.motion.ms.race = {};
      Object.keys(original).forEach(function (k) { ui.motion.ms.race[k] = ms; });
      function back() { ui.motion.ms.race = original; }
      return kit.lastly(function () { return fn(ctx); }, back);
    });
  }

  test('演出：最後まで待っても、途中で止めても、最後の見た目は演出がないときと同じ', withMs(30, function (ctx) {
    var plain;
    reach(RACES[2], 1);
    var size = ui.view().race.sections.length;
    var seen = [];
    var watch = new MutationObserver(function () {
      var beat = ctx.root.getAttribute('data-beat');
      if (beat && beat !== seen[seen.length - 1]) seen.push(beat);
    });
    watch.observe(ctx.root, { attributes: true });
    // toEnd が真なら終わりまで待つ。偽なら、始まって少しで止める
    function run(n, toEnd, race) {
      var spun = spinAt(race || RACES[2], n);
      ui.show('race');
      plain = ctx.root.cloneNode(true);
      seen = [];
      if (!ui.motion.start(spun.before, spun.events)) return Promise.resolve(n + '区で演出が始まらない');
      if (ctx.root.isEqualNode(plain)) return Promise.resolve(n + '区で最初から最後の見た目');
      return (toEnd ? kit.untilDone() : sleep(40)).then(function () {
        if (ui.app.cue && !toEnd) ui.motion.finish();
        if (ui.app.cue) return n + '区の演出が終わらない';
        if (!ctx.root.isEqualNode(plain)) return n + '区の最後の見た目が違う';
        return !toEnd || seen.join() === beatsNow() ? '' : n + '区で通った段が ' + seen.join();
      });
    }
    return run(1, true).then(function (bad) { return bad || run(size - 1, true); }).then(function (bad) { return bad || run(size, true); })
      .then(function (bad) { return bad || run(4, true, SNOWY); }).then(function (bad) { return bad || run(5, true, SNOWY); })
      .then(function (bad) { return bad || run(1, false); }).then(function (bad) { watch.disconnect(); return bad || true; });
  }));

  test('演出：途中の click() は、終わらせてからボタンに効く。画面が替わったら、段は片付く', withMs(60, function (ctx) {
    var spun = spinAt(RACES[0], 2);
    ui.motion.start(spun.before, spun.events);
    kit.primary(ctx).click();
    if (ui.app.cue || ui.view().race.runs.length !== 3 || problem(ctx, null)) return Promise.resolve('主ボタンの click() が次の区間に効かない ' + problem(ctx, null));
    spun = spinAt(RACES[0], 2);
    ui.motion.start(spun.before, spun.events);
    ui.show('title');
    var shown = ctx.root.cloneNode(true);
    return sleep(200).then(function () {
      return (ctx.root.isEqualNode(shown) && !ctx.root.hasAttribute('data-beat')) || '画面を替えたあとに、前の演出が動いた';
    });
  }));

  // 【動き】区間エントリーを出ると、1日目の天候の発表だけを通って、1区の前になる
  test('天候の発表：区間エントリーから入ると、発表 → 札がめくれる → 1区の前。発表の前の画面に、その日の天候はない', withMs(40, function (ctx) {
    ui.sample.find({ what: '区間エントリー', seed: 1, until: function (v) { return v.phase === 'entry'; } });
    var before = ui.view();
    if (before.race) return Promise.resolve('走る前から、大会の値がある');
    var events = ui.step(Dopa.sim.choose(ui.app.state, { lineup: 'fit' }));
    ui.show('race');
    var plain = ctx.root.cloneNode(true);
    ui.motion.start(before, events);
    var cue = ui.app.cue;
    if (!cue || cue.beats.join().replace('charge,', '') !== (asked(ui.view()) ? 'sky' : 'sky,deal') || problem(ctx, null)) return Promise.resolve('発表の段：' + (cue ? cue.beats.join() + ' ' + problem(ctx, null) : '始まらない'));
    return kit.untilDone().then(function () {
      return !ui.app.cue && ctx.root.isEqualNode(plain) && problem(ctx, null) === '' || '発表のあとが、1区の前でない ' + problem(ctx, null);
    });
  }));

  test('天候とアクシデントの動きは、どれも1回で、段のうちに終わる', kit.restoring(function (ctx) {
    var spun = spinAt(SNOWY, 4);
    ui.motion.start(spun.before, spun.events);
    var beats = ['slip', 'gap', 'rank', 'sash', 'sky', 'charge', 'deal'];
    for (var i = 0; i < beats.length; i++) {
      ui.app.cue.name = beats[i];
      ui.app.cue.step = beats[i] === 'deal' ? 3 : 0;
      ui.redraw();
      if (!document.getAnimations().length && !matchMedia('(prefers-reduced-motion: reduce)').matches) return beats[i] + '：動いていない';
      if (kit.liveProblem(ctx, ui.motion.ms.race[beats[i]])) return beats[i] + '：' + kit.liveProblem(ctx, ui.motion.ms.race[beats[i]]);
    }
    ui.motion.finish();
    return true;
  }));

  // 動きそのものを見る項目。動きを減らす設定では、動きの長さが 0 になるので見られない（tools/shot.mjs --motion normal で見る）
  function moving(fn) {
    return kit.restoring(function (ctx) {
      return matchMedia('(prefers-reduced-motion: reduce)').matches ? { ok: true, detail: '動きを減らす設定なので見ていない' } : fn(ctx);
    });
  }
  // 走者を、校名 → 横の場所
  function spots(ctx) {
    var at = {};
    kit.all(ctx, '.racer[data-runner]').forEach(function (n) { at[n.getAttribute('data-runner')] = rectOf(n).left; });
    return at;
  }
  test('gap の段の動き：前の並びの場所から始まり、上がったときは前にいた校を、下がったときは後ろにいた校が、自分の大学とすれ違う', moving(function (ctx) {
    var seen = { up: 0, down: 0 };
    for (var n = 2; n <= 8; n++) {
      reach(RACES[0], n);
      ui.show('race');
      var old = ui.view().race;
      var was = spots(ctx);
      var cue = ui.motion.hold(Dopa.sim.choose(ui.app.state, { call: callOf(RACES[0]) }), 'gap', 0);
      var now = ui.view().race;
      cue.live = true;
      ui.show('race', null, cue);
      var moving = document.getAnimations().filter(function (a) { return ctx.root.contains(a.effect.target); });
      moving.forEach(function (a) { a.pause(); a.currentTime = 0; });
      var start = spots(ctx);
      var slid = kit.all(ctx, '.racer.leaving').map(function (x) { return rectOf(x).left; });
      moving.forEach(function (a) { a.finish(); });
      var end = spots(ctx);
      var gone = kit.all(ctx, '.racer.leaving').map(function (x) { return rectOf(x).left; });
      var me = now.standings[mineAt(now)].name;
      var slips = now.accidents.filter(function (a) { return a.section === n; }).map(function (a) { return a.name; });
      for (var name in start) if (name in was && slips.indexOf(name) < 0 && Math.abs(was[name] - start[name]) > 1) return n + '区：' + name + ' が前の場所から動き出さない（' + was[name] + ' → ' + start[name] + '）';
      if (kit.all(ctx, '.racer.leaving').some(function (x) { return Number(getComputedStyle(x.querySelector('.fig')).opacity) > 0; })) return n + '区：窓を出た校が残っている';
      var up = mineAt(old) - mineAt(now);
      if (!up) continue;
      seen[up > 0 ? 'up' : 'down'] += 1;
      var side = function (x, mine) { return x > mine === up > 0; };
      var passed = Object.keys(end).some(function (k) { return side(start[k], start[me]) && !side(end[k], end[me]) && k !== me; }) ||
        slid.some(function (x, i) { return side(x, start[me]) && !side(gone[i], end[me]); });
      if (!passed) return n + '区：順位が ' + up + ' 動いたのに、だれともすれ違わない';
    }
    return seen.up > 0 && seen.down > 0 || '上がった回か、下がった回がない';
  }));

  // 自分の大学と前後が入れ替わった校（名前）。up が真なら抜いた校、偽なら抜かれた校
  function swapped(before, now, up) {
    function front(r) { return r.standings.slice(0, mineAt(r)).map(function (t) { return t.name; }); }
    var a = front(up ? before : now);
    var b = front(up ? now : before);
    return a.filter(function (name) { return b.indexOf(name) < 0; });
  }
  // 順位が動いた（up が真なら上がった）のに、その向きにすれ違った校が、走る前と後のどちらの窓にもいない回。
  // against：反対の向きにすれ違った校だけが、窓にいる
  function outside(seed, up, against) {
    return {
      what: '順位が' + (up ? '上がった' : '下がった') + 'のに、' + (up ? '抜いた' : '抜かれた') + '校が窓にいない区間' + (against ? '（反対の向きにすれ違った校は、いる）' : ''), seed: seed, press: true,
      until: function (v) { return v.phase === 'race' && !!v.race.standings && !v.race.done; },
      want: function (v, before) {
        var a = before.race;
        var b = v.race;
        if (mineAt(a) === mineAt(b) || mineAt(a) > mineAt(b) !== up) return false;
        var seen = fieldOf(a).concat(fieldOf(b)).map(function (t) { return t.name; });
        function inView(way) { return swapped(a, b, way).some(function (name) { return seen.indexOf(name) >= 0; }); }
        return !inView(up) && inView(!up) === against;
      },
    };
  }
  var OUTSIDES = [[outside(2, true, false), true], [outside(2, false, false), false], [outside(11, true, true), true], [outside(30, false, true), false]];
  // 走者と、前の場所（from）・行き先（x）。1区を走り終えるまでの横並びは含まない
  function tracks(ctx) {
    return kit.all(ctx, '.racers:not(.pack) .racer').map(function (n) {
      var style = getComputedStyle(n);
      return { node: n, mine: n.hasAttribute('data-mine'), from: parseFloat(style.getPropertyValue('--from')), x: parseFloat(style.getPropertyValue('--x')) };
    });
  }
  test('gap の段：順位が動いた回は、すれ違った校が窓にいなくても、本当にすれ違った1校が窓の外から出て、動いた向きにすれ違う。その前の段には、どこにも出ない', kit.restoring(function (ctx) {
    var calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (var i = 0; i < OUTSIDES.length; i++) {
      var what = OUTSIDES[i][0].what + '：';
      var up = OUTSIDES[i][1];
      ui.sample.find(OUTSIDES[i][0]);
      var before = ui.view().race;
      var state = ui.app.state;
      var action = Dopa.sim.choose(state, { call: 'none' });
      var beats = ui.motion.hold(action, 'gap').beats;
      for (var b = 0; b <= beats.indexOf('gap'); b++) {
        ui.app.state = state;
        var cue = ui.motion.hold(action, beats[b]);
        cue.live = true;
        ui.show('race', null, cue);
        if (beats[b] !== 'gap' && (kit.all(ctx, '.racer').length !== 4 || kit.all(ctx, '.racer[style*="--from"], .racer[data-over], .racer[data-enter]').length)) return what + beats[b] + ' の段に、もう出ている';
      }
      var list = tracks(ctx);
      var me = list.filter(function (t) { return t.mine; })[0];
      function crossing(way) { return list.filter(function (t) { return way ? t.from > me.from && t.x < me.x : t.from < me.from && t.x > me.x; }); }
      var right = crossing(up);
      if (right.length !== 1 || crossing(!up).length > swapped(before, ui.view().race, !up).length) return what + '動いた向きにすれ違う校が ' + right.length + '校、反対は ' + crossing(!up).length + '校';
      if (right[0].node.textContent || right[0].node.hasAttribute('data-runner') || right[0].node.getAttribute('aria-hidden') !== 'true') return what + '窓の外から出た校に、名前がある';
      if (calm) continue;
      // すれ違うところで、はっきり見えている。始めと終わりには、見えない
      var moving = document.getAnimations().filter(function (a) { return ctx.root.contains(a.effect.target); });
      var fig = right[0].node.querySelector('.fig');
      var seen = [];
      for (var ms = 0; ms <= 400; ms += 10) {
        moving.forEach(function (a) { a.pause(); a.currentTime = ms; });
        seen.push([rectOf(right[0].node).left > rectOf(me.node).left, Number(getComputedStyle(fig).opacity)]);
      }
      var at = seen.map(function (x) { return x[0]; }).indexOf(!up);
      if (at < 1 || seen[at - 1][1] < 0.9 || seen[at][1] < 0.9 || seen[0][1] > 0 || seen[seen.length - 1][1] > 0) return what + 'すれ違うところ（' + at * 10 + 'ミリ秒）で見えないか、始めか終わりに見えている: ' + seen.map(function (x) { return x[1].toFixed(1); }).join();
    }
    return true;
  }));

  // 窓の幅と、道の高さを替えて、走者の絵（どの姿でも）と足もとの輪が、窓の外に出ないか。幅と高さの組み合わせは、端末しだいでどれもありうる
  test('襷がつながらない線：超えた校のすぐ上（だれも超えていなければ、いちばん下）。1分を切ると、選ぶ時に「あと○秒おくれると」。数えない区間の前は出ない', kit.restoring(function (ctx) {
    var original = ui.view;
    // 16校の差を、1校あたり step 秒ずつにする。自分は now のまま。left：線までの残り
    // more：ほかに替えるもの { lineSec, massStart }
    function look(step, counts, lost, more) {
      var v = JSON.parse(JSON.stringify(original()));
      var r = v.race;
      r.standings.forEach(function (t, i) { t.gapSec = i * step; });
      var me = mineAt(r);
      Object.assign(r, { leaderGap: me * step, nextHandoffLost: lost });
      if (r.ahead) r.ahead.gapSec = step;
      if (r.behind) r.behind.gapSec = step;
      r.handoff = { limitSec: 480, leftSec: 480 - me * step, counts: counts };
      if (more && more.lineSec) r.handoff.lineSec = more.lineSec;
      r.massStart = more && more.massStart || null;
      ui.view = function () { return v; };
      // 結果を見る時の順位表に、線
      ui.show('race', null, { name: 'sash', step: 0, before: v, live: false, beats: ['reel', 'sash'], events: [], reached: function (x) { return ['charge', 'deal', 'sky'].indexOf(x) < 0; }, find: function () { return null; } });
      var seen = kit.all(ctx, '.rows .row').filter(function (n) { return rectOf(n).height > 0; });
      var bad = cutoffProblem(ctx, r, counts, seen, '.rows', null, r.handoff) || layoutProblem(ctx) || visibleProblem(ctx);
      // 選ぶ時は、1分を切ったときだけ、赤い字で知らせる
      if (!bad) {
        ui.show('race');
        if (kit.all(ctx, '.lost-chip.near').length !== (hurryOf(r) ? 1 : 0)) bad = 'あと何秒かの知らせが違う';
        if (!bad) bad = layoutProblem(ctx);
      }
      return bad && step + '秒ずつ・' + (counts ? '数える' : '数えない') + '：' + bad;
    }
    try {
      for (var no = 3; no <= 5; no += 2) {
        reach(RACES[0], no);
        // 自分が7番手より後ろなら、どの段でも線をまたげる
        var me = mineAt(original().race) || 1;
        var steps = [1, 33, 50, 100, Math.floor(479 / me), Math.floor(421 / me), Math.floor(419 / me), Math.ceil(480 / me)];
        for (var i = 0; i < steps.length; i++) {
          var bad = look(steps[i], true, false) || look(steps[i], false, false) || (me * steps[i] >= 480 && no < 5 ? look(steps[i], true, true) : '');
          if (bad) return no + '区の前：' + bad;
        }
        // 線の場所が「先頭から○分」とずれたとき。2日目の朝の一斉スタート（自分の大学が入る・入らない）
        for (var k = 0; k < 6; k++) {
          var mass = no === 5 && k > 1 ? { limitSec: 480, names: ['あ', 'い', 'う', 'え', 'お', 'か', 'き', 'く', 'け', 'こ', 'さ'], mine: k > 3 } : null;
          var odd = look(steps[k], true, false, { lineSec: k % 2 ? 480 : 615, massStart: mass }) || (problem(ctx, null) && k + '：' + problem(ctx, null));
          if (odd) return no + '区の前・線のずれと一斉スタート：' + odd;
        }
      }
      return true;
    } finally {
      ui.view = original;
    }
  }));

  test('走者の絵は、窓の幅（320〜430）と道の高さ（90〜330）がどの組み合わせでも、窓の左右にはみ出さない', kit.restoring(function (ctx) {
    var original = ui.view;
    // 自分の大学が、いちばん左（最下位）と、いちばん右（首位）
    function placed(v, last) {
      var mine = v.race.standings.filter(function (t) { return t.isMine; });
      var rest = v.race.standings.filter(function (t) { return !t.isMine; });
      v.race.standings = last ? rest.concat(mine) : mine.concat(rest);
      v.race.standings.forEach(function (t, i) { Object.assign(t, { rank: i + 1, gapSec: i * 200 }); });
      Object.assign(v.race, { rank: last ? 16 : 1, leaderGap: last ? 3000 : 0, ahead: last ? { name: rest[14].name, gapSec: 200 } : null, behind: last ? null : { name: rest[0].name, gapSec: 200 } });
      return v;
    }
    var bad = '';
    function look(where, poses) {
      ui.show('race');
      var view = ctx.root.querySelector('.view');
      var road = ctx.root.querySelector('.road');
      road.style.flex = 'none';
      // 姿を替えると全部の形が計算し直しになるので、いちばん外側で替える
      poses.forEach(function (pose) {
        kit.all(ctx, '.racer .fig').forEach(function (n) { n.setAttribute('data-pose', pose); });
        // まとまり（g）の箱は、中の形を全部含むので、いちばん外側だけを見れば足りる
        var shapes = kit.all(ctx, '.racer .fig, .racer .fig > *');
        [320, 360, 375, 390, 430].forEach(function (width) {
          view.style.width = width + 'px';
          view.style.setProperty('--w', width + 'px');
          // 足を止めた姿は、手が前へ出る。先頭のほうにいれば、そのぶん道といっしょに後ろへ流れる（--sag。幅の 0.04）
          var ahead = /run|set/.test(pose) ? 1 : width * 0.04;
          [90, 130, 170, 200, 250, 330].forEach(function (height) {
            if (bad) return;
            road.style.height = height + 'px';
            var box = rectOf(road);
            shapes.forEach(function (n) {
              var r = rectOf(n);
              if (r.width && (r.left < box.left - 1 || r.right > box.right + ahead)) bad = where + '・幅' + width + '・道の高さ' + height + '・' + pose + '：' + n.getAttribute('class') + ' が ' + Math.round(r.left - box.left) + '〜' + Math.round(r.right - box.left);
            });
          });
        });
      });
    }
    try {
      reach(RACES[0], 1);
      look('1区の前', ['set', 'run1', 'run2', 'run3']);
      reach(RACES[0], 3);
      [true, false].forEach(function (last) {
        var v = placed(JSON.parse(JSON.stringify(original())), last);
        ui.view = function () { return v; };
        look(last ? '最下位' : '首位', ['run1', 'run2', 'run3', 'fall', 'stuck']);
      });
      return bad || true;
    } finally {
      ui.view = original;
    }
  }));

  // （順位表が出ている、結果を見る時で見る）
  test('アクシデントの印は、窓の札も順位表の行も、「！」の入った黄色い四角（▲▼は順位の上がり下がりだけ）', kit.restoring(function (ctx) {
    reach(SNOWY, 4);
    ui.show('race', null, ui.motion.hold(Dopa.sim.choose(ui.app.state, { call: 'none' }), 'sash'));
    var marks = kit.all(ctx, '.pin-mark').map(function (n) { return [n, n]; }).concat(kit.all(ctx, '.rows .row[data-slip] .row-gap').map(function (n) { return [n, null]; }));
    if (!kit.all(ctx, '.pin-mark').length || marks.length === kit.all(ctx, '.pin-mark').length) return '窓か順位表に、印がない';
    for (var i = 0; i < marks.length; i++) {
      var mark = getComputedStyle(marks[i][0], '::before');
      var face = marks[i][1] ? getComputedStyle(marks[i][1]) : mark; // 地の色と形を持っているほう
      var where = marks[i][1] ? '窓' : '順位表';
      if (mark.content !== '"!"') return where + 'の印の中が ' + mark.content;
      if (face.clipPath !== 'none' || face.backgroundColor !== 'rgb(255, 194, 26)' || parseFloat(face.width) < 10 || parseFloat(face.height) < 12 || parseFloat(mark.fontSize) < 12) return where + 'の印の形か色か大きさが違う: ' + [face.clipPath, face.backgroundColor, face.width, face.height, mark.fontSize].join('・');
    }
    return true;
  }));

  test('走る動き：#app[data-running] の中でだけ動き、足は左右が半周ずれ、--clock で続きから始まる', moving(function (ctx) {
    reach(RACES[0], 3);
    ui.show('race');
    function endless() { return document.getAnimations().filter(function (a) { return ctx.root.contains(a.effect.target) && a.effect.getComputedTiming().iterations === Infinity; }); }
    if (ctx.root.hasAttribute('data-running') || endless().length) return '人が押す前から動いている';
    // 時計を ms に進めたときの、自分の大学の手前と奥のももの角度
    function thighs(ms) {
      ui.redraw();
      ctx.root.setAttribute('data-running', 'true');
      ctx.root.setAttribute('style', '--clock: ' + -ms + 'ms');
      endless().forEach(function (a) { a.pause(); a.currentTime = 0; });
      return ['.thigh:not(.far)', '.thigh.far'].map(function (c) {
        var m = new DOMMatrix(getComputedStyle(ctx.root.querySelector('.racer[data-mine] ' + c)).transform);
        return Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI);
      });
    }
    try {
      var a = thighs(160);
      var moving = endless();
      if (kit.all(ctx, '.racer').some(function (r) { return moving.filter(function (x) { return r.contains(x.effect.target); }).length < 10; })) return '動いていない走者がいる';
      var b = thighs(160 + 640);
      var c = thighs(480);
      if (a.join() !== b.join()) return '1周あとの形が違う: ' + a + '／' + b;
      return a[0] === c[1] && a[1] === c[0] && Math.abs(a[0] - a[1]) > 20 || '左右の足が半周ずれていない: ' + a + '／' + c;
    } finally {
      ctx.root.removeAttribute('data-running');
      ctx.root.removeAttribute('style');
    }
  }));
  test('走る動き：動きを減らす設定では、#app[data-running] が付いても止まっている', kit.restoring(function (ctx) {
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) return { ok: true, detail: '動きを減らす設定でないので見ていない' };
    reach(SNOWY, 4);
    ui.show('race');
    try {
      ctx.root.setAttribute('data-running', 'true');
      ctx.root.setAttribute('style', '--clock: 0ms');
      var moved = ['.flow', '.sky-fall', '.fig-body', '.thigh']  .filter(function (c) { return getComputedStyle(ctx.root.querySelector(c)).animationName === 'none'; });
      if (moved.length) return '動きが付いていない: ' + moved.join();
      var left = document.getAnimations().filter(function (a) { return a.effect.getComputedTiming().endTime > 1; });
      return !left.length || '止まらない: ' + left.map(function (a) { return a.animationName; }).join();
    } finally {
      ctx.root.removeAttribute('data-running');
      ctx.root.removeAttribute('style');
    }
  }));

  test('札の数は1枚に1つで、3枚とも同じ種類。1区は8位以内。いる校のぶんと、雪の4区・5区の転倒は、札か緑の帯のどちらかにある', kit.restoring(function (ctx) {
    for (var no = 1; no <= 8; no++) {
      reach(SNOWY, no);
      ui.show('race');
      if (problem(ctx, null)) return no + '区の前：' + problem(ctx, null);
      var labels = kit.texts(ctx, '.opt-label');
      if (labels.length !== 3 || labels.some(function (l) { return l !== labels[0]; })) return no + '区の前の、札の数の種類が ' + labels.join();
      var r = ui.view().race;
      var all = labels[0] + one(ctx, '.change-note');
      var want = [no === 1 && '8位以内', r.ahead && '前を抜く', r.behind && '抜かれる', (no === 4 || no === 5) && '転倒'].filter(Boolean);
      if (want.some(function (w) { return all.indexOf(w) < 0; })) return no + '区の前に、見込みが足りない: ' + all;
    }
    return true;
  }));

  // ---- 順位表の板 ----

  test('「順位表を見る」で板が開き、「とじる」と板の外でもどる。局面も、選んだ声も変わらない。1区の前は、16校の強さだけ', fromStart(function (ctx) {
    for (var n = 0; n <= 4; n += 2) {
      while (ui.view().race.runs.length < n) spin(ctx);
      var state = ui.app.state;
      callButton(ctx, othersOf(ui.view().race)[0]).click();
      var picked = pressed(ctx);
      var plain = ctx.root.cloneNode(true);
      click(ctx, 'log-open');
      if (logProblem(ctx)) return n + '区のあと：' + logProblem(ctx);
      if (n % 4) ctx.root.querySelector('.sheet-back').click();
      else click(ctx, 'sheet-close');
      if (ui.app.state !== state || !ctx.root.isEqualNode(plain) || pressed(ctx) !== picked) return n + '区のあと：もどっても、開く前と同じにならない';
    }
    return true;
  }));

  // 「とじる」と「走る」は、同じ場所にある。人の押しは作れないので、人の押しを受け付けるかを、連打よけに聞く
  test('板を閉じたとき、続けて押した主ボタンは効かない（連打よけ）', kit.restoring(function (ctx) {
    var guard = ui.tapGuard;
    var original = guard.ms;
    var human = { isTrusted: true };
    reach(RACES[0], 3);
    ui.show('race');
    guard.ms = 200;
    click(ctx, 'log-open');
    return kit.lastly(function () {
      return kit.sleep(guard.ms + 30).then(function () {
        if (guard.blocks(human)) return '押す前から、連打よけが効いている';
        click(ctx, 'sheet-close');
        return guard.blocks(human) || '閉じた直後の人の押しを止めない';
      });
    }, function () { guard.ms = original; });
  }));

  // ---- 色 ----

  // 色の明るさ（WCAG）
  function lightOf(rgb) {
    var c = rgb.match(/[0-9.]+/g).slice(0, 3).map(function (x) { return x / 255; }).map(function (x) { return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  // 色と、その下の地の明るさの比（WCAG）。塗りは、どれも透けない色
  function ratio(node) {
    var style = getComputedStyle(node);
    if (/, 0\)$|transparent/.test(style.backgroundColor)) return 0;
    var a = lightOf(style.color);
    var b = lightOf(style.backgroundColor);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  }
  test('番号・校名・差の札は、6色の襷のどれでも、透けない地の上で 4.5:1 以上。自分の大学の襷は、ほかの校と違う色', kit.restoring(function (ctx) {
    var original = ui.view;
    reach(SNOWY, 5);
    var v = original();
    ui.view = function () { return v; };
    try {
      var colors = Dopa.config.school.colors;
      for (var i = 0; i < colors.length; i++) {
        v.school.color = colors[i].key;
        ui.show('race');
        var bad = kit.all(ctx, '.pin-rank, .pin-name, .pin-gap').filter(function (n) { return ratio(n) < 4.5; })[0];
        if (bad) return colors[i].label + '：「' + bad.textContent + '」が ' + ratio(bad).toFixed(2) + ':1';
        var bands = kit.all(ctx, '.racer').map(function (n) { return getComputedStyle(n.querySelector('.tasuki')).fill; });
        if (bands.filter(function (c, k) { return bands.indexOf(c) === k; }).length !== 2) return colors[i].label + '：襷の色が、ほかの校と見分けられない';
      }
      return true;
    } finally {
      ui.view = original;
    }
  }));

  // 繰り上げでスタートした区間から最後まで、自分の大学の走者は、予備の白い襷（母校の襷は、もう戻らない）。
  // 校名の板と足もとの輪は、大学の色のまま。シャツも、白が見分けられる色（白い襷の大学だけは、いつもこの姿）
  test('繰り上げでスタートした区間から最後まで、自分の走者の襷は白く、シャツの色で見分けられる。途切れる演出の右側も白い', kit.restoring(function (ctx) {
    var original = ui.view;
    var white = 'rgb(255, 255, 255)';
    function fill(cls) { return getComputedStyle(ctx.root.querySelector('.racer[data-mine] ' + cls)).fill; }
    function back(sel) { return getComputedStyle(ctx.root.querySelector(sel)).backgroundColor; }
    reach(SNOWY, 6);
    var v = original();
    ui.view = function () { return v; };
    try {
      var colors = Dopa.config.school.colors.map(function (c) { return c.key; });
      for (var i = 0; i < colors.length; i++) {
        v.school.color = colors[i];
        for (var no = i ? 6 : 5; no <= (i ? 6 : 9); no++) { // 9 は、全部走り終えたあと。2色目からは、繰り上げの区間だけ
          Object.assign(v.race, no > 8 ? { next: null, done: true, swap: null, runs: v.race.runs.slice(0, 5).concat(Object.assign({}, v.race.runs[4], { section: 8 })) } : { next: no });
          v.race.handoffsLost = [6];
          ui.show('race');
          var spare = no >= 6;
          var name = colors[i] + 'の' + no + '区';
          if (ctx.root.querySelectorAll('.fig[data-spare]').length !== (spare ? 1 : 0)) return name + 'の前：予備の襷が ' + ctx.root.querySelectorAll('.fig[data-spare]').length + ' 人';
          if ((fill('.tasuki') === white) !== (spare || colors[i] === 'white')) return name + 'の前：襷の色が ' + fill('.tasuki');
          if (fill('.top') === fill('.tasuki')) return name + 'の前：襷がシャツと同じ色';
          if ((back('.pin[data-mine] .pin-name') === white) !== (colors[i] === 'white')) return name + 'の前：校名の板の色まで替わった';
        }
        Object.assign(v.race, original().race);
      }
    } finally {
      ui.view = original;
    }
    if (ctx.params.preset !== 'lost') return true; // 段ごとの見た目は、途切れる見本でだけ
    ui.sample.find(kit.sampleOf('race', 'lost'));
    return kit.eachBeat('race', { call: 'none' }, {}, function (cue) {
      var before = cue.before.race;
      var late = cue.name === 'sash' || cue.name === 'sky' || dealing(cue);
      var want = (late ? ui.view().race.handoffsLost : before.handoffsLost).some(function (n) { return n <= (late ? before.next + 1 : before.next); });
      if ((ctx.root.querySelectorAll('.fig[data-spare]').length === 1) !== want) return cue.name + 'の段で、予備の襷が違う';
      if (cue.name !== 'sash') return '';
      return back('.baton-band.torn') === white && back('.baton-band') !== white ? '' : '途切れた襷の、右側が白くない';
    }) || true;
  }));

  // ---- 朝の入れ替え ----

  function click(ctx, key) {
    ctx.root.querySelector('[data-key="' + key + '"]').click();
  }
  function lineupIds() {
    return ui.view().race.lineup.map(function (x) { return x.memberId; }).join();
  }
  // 顔は、次に走る本人のもの。名前の長さによらず、力にも「16校で」にも重ならない
  test('次に走る人に、顔と力と、16校で何番目かが出ていて、名前が長くても重ならない', kit.restoring(function (ctx) {
    var original = ui.view;
    reach(RACES[0], 3);
    var v = JSON.parse(JSON.stringify(original()));
    var who = v.race.lineup[v.race.next - 1];
    var m = memberOf(v, who.memberId);
    ui.view = function () { return v; };
    try {
      var names = ['森 迅', '久保寺 龍生', '水無瀬 凛太郎'];
      for (var i = 0; i < names.length; i++) {
        who.name = m.name = names[i];
        ui.show('race');
        if (problem(ctx, null)) return names[i] + '：' + problem(ctx, null);
        var face = ctx.root.querySelector('.next-up .face-pic');
        if (!face.isEqualNode(ui.face(m.face, 44, v.race.handoffsLost.length ? 'white' : v.school.color))) return '顔が、次に走る人のものでない';
        if (kit.all(ctx, '.next-words *').some(function (n) { return hits(rectOf(n), rectOf(face)); })) return '顔に字が重なる';
      }
      return true;
    } finally {
      ui.view = original;
    }
  }));

  // すすめのある朝
  var ADVISED = [
    { what: '1区の前で、入れ替えにすすめがある', seed: 2, until: function (v) { return v.phase === 'race' && v.race.next === 1 && !!v.race.advice; } },
    { what: '5区の前で、入れ替えにすすめがある', seed: 8, until: function (v) { return v.phase === 'race' && v.race.next === 5 && !!v.race.advice; } },
  ];
  // 【動き】何も触らずに主ボタンで替わる → 声の札 → 走る。「そのまま」なら並びは替わらない。答えたら、引き直しても、もう聞かない
  test('朝の2択：替えるほうが選ばれていて、主ボタンで並びが替わり、声の札へ進む。そのままなら変わらない。答えたら、その朝は聞かない', kit.restoring(function (ctx) {
    for (var day = 0; day < ADVISED.length; day++) {
      for (var k = 0; k < 2; k++) {
        var answer = ['swap', 'keep'][k];
        ui.sample.find(ADVISED[day]);
        ui.show('race');
        var where = (day + 1) + '日目に ' + answer + '：';
        var r = ui.view().race;
        if (!asked(ui.view()) || problem(ctx, null)) return where + (problem(ctx, null) || '聞いていない');
        var at = places(ctx);
        var lineup = lineupIds().split(',');
        if (k) {
          click(ctx, 'morning-keep');
          if (morningProblem(ctx, 'keep')) return where + morningProblem(ctx, 'keep');
        }
        kit.primary(ctx).click();
        if (!k) lineup[r.advice.section - 1] = r.advice.in.id;
        if (lineupIds() !== lineup.join() || ui.view().race.runs.length !== r.runs.length) return where + '走者の並びが ' + lineupIds();
        if (asked(ui.view()) || problem(ctx, null) || places(ctx) !== at) return where + '答えたあと：' + (problem(ctx, null) || 'まだ聞いているか、ボタンが動いた');
        if (!k && !noteText(ui.view().race, r.sections[r.next - 1])) return where + '入れ替えたあとに、印がない';
        if (ui.view().race.dealsLeft) {
          click(ctx, 'deal');
          if (kit.all(ctx, '.morning').length || problem(ctx, null)) return where + '引き直したあと：' + (problem(ctx, null) || 'また聞いている');
        }
        for (var n = 1; n <= 4; n++) {
          spin(ctx);
          if (ui.view().race.runs.length !== r.runs.length + n || problem(ctx, null)) return where + n + '回走ったあと：' + problem(ctx, null);
        }
      }
    }
    return true;
  }));

  // 札がめくれる演出は、答えたあとに見せる
  test('朝の2択：聞いているあいだは、声の札を見せない。答えると、札がめくれる段から始まる', kit.restoring(function (ctx) {
    ui.sample.find(ADVISED[1]);
    var before = ui.view();
    if (!asked(before)) return '聞く朝でない';
    ui.app.answered = before.year + 'back';
    var event = { type: 'dealt', cards: before.race.choices.map(function (c) { return c.call; }) };
    if (!ui.motion.start(before, [event])) return '答えたあとの演出が始まらない';
    var beats = ui.app.cue.beats.join().replace('charge,', '');
    var bad = problem(ctx, null);
    ui.motion.finish();
    if (beats !== 'deal' || bad) return '答えたあとの段が ' + beats + ' ' + bad;
    ui.app.answered = null;
    if (ui.motion.start(before, [event])) return '答える前なのに、札がめくれる';
    return true;
  }));

  test('朝の2択：すすめのない朝は、入れ替えられる朝でも、聞かないし、字もない', kit.restoring(function (ctx) {
    var CALM_MORNING = { what: '1区の前で、入れ替えられるが、すすめがない', seed: 1, until: function (v) { return v.phase === 'race' && v.race.next === 1 && !!v.race.swap && !v.race.advice; } };
    ui.sample.find(CALM_MORNING);
    ui.show('race');
    if (kit.all(ctx, '.morning, [data-key^="morning"]').length || /入れ替え|補欠/.test(kit.spoken(ctx.root))) return '入れ替えの字か札がある';
    return problem(ctx, null) || true;
  }));

  // 理由4つ × 天候4つ
  test('朝の2択：文字がいちばん長くても、理由がどれでも、同じ場所に収まる', kit.restoring(function (ctx) {
    var original = ui.view;
    ui.sample.find(ADVISED[1]);
    var v = original();
    if (!ui.longName.on()) v = ui.longName.apply(v);
    ui.view = function () { return v; };
    try {
      ui.show('race');
      var at = places(ctx);
      for (var i = 0; i < 16; i++) {
        var like = kit.likes[i % 4];
        v.race.weather.back = Dopa.config.race.weathers.filter(function (w) { return w.key === like.key; })[0];
        Object.assign(v.race.advice, { sec: 239, like: like, reason: { key: ['like', 'slip', 'weather', 'fast'][(i + (i >> 2)) % 4], section: null }, slip: like.key === 'snow' ? { in: 60, out: 60 } : null });
        for (var k = 0; k < 2; k++) {
          ui.show('race', { answer: ['swap', 'keep'][k] });
          if (problem(ctx, null) || places(ctx) !== at) return v.race.advice.reason.key + '・' + like.label + '：' + (problem(ctx, null) || '場所が動いた');
        }
      }
      return true;
    } finally {
      ui.view = original;
    }
  }));

  // まず出ない、いちばん長い文字を、view の写しで描く（state には触らない）
  test('文字がいちばん長くても崩れない', kit.restoring(function (ctx) {
    var original = ui.view;
    ui.sample.find({ what: '最後の区間だけを残した所', seed: 1, until: function (v) { return v.phase === 'race' && v.race.next === v.race.sections.length; } });
    var base = original();
    var size = base.race.sections.length;
    var at = size - 2; // 走り終えたばかりの区間（最後の1つ前）の、runs と lineup の中の場所
    // どの区間のあとも、2桁の順位
    var ranks = base.race.sections.map(function (s, n) { return 16 - n % 7; });
    // 名前は、いちばん長い見本（?name=long と同じ）
    if (!ui.longName.on()) base = ui.longName.apply(base);
    // 次の区間の材料を、いちばん長い字に：強さは 100、順は 16番目、見込みは3枚とも 100%（転倒は 60%）
    var turn = 0;
    function prepare(r) {
      r.field = { section: r.next, order: 16, rows: r.standings.map(function (t, k) { return { order: k + 1, name: t.name, isMine: t.isMine, value: 100, rank: 'S' }; }) };
      turn += 1;
      r.dealsLeft = turn % 4;
      // 名前の長い札を、レア度を替えながら
      r.choices = ['calm', 'front', ['cheer', 'secret', 'zone', 'water', 'push'][turn % 5]].map(function (call, k) {
        var best = k === turn % 3;
        var kind = r.calls.filter(function (c) { return c.key === call; })[0];
        return { call: call, label: kind.label, rare: ['normal', 'rare', 'super', 'dopa'][(turn + k) % 4], pass: r.ahead ? 100 - k * 4 : null, passed: r.behind ? 100 - turn % 9 : null, top8: null, slip: r.next === 4 || r.next === 5 ? 60 : null, best: best, reason: best ? { key: REASON_KEYS[turn % 6], section: null } : null };
      });
    }
    var tiers = [['brake', 'ブレーキ', 90], ['hold', '粘り', 20], ['good', '好走', 0], ['fast', '快走', -30], ['blaze', '激走', -60]];
    try {
      for (var i = 0; i < tiers.length * 3; i++) {
        var v = JSON.parse(JSON.stringify(base));
        var r = v.race;
        var t = tiers[i % tiers.length];
        var done = i >= tiers.length * 2;
        // 5つの天候を順に。2日目の朝の札には、どの天候の一言も出る
        var w = Dopa.config.race.weathers[(i >> 1) % Dopa.config.race.weathers.length];
        r.weather = { out: { key: w.key, label: w.label, note: w.note }, back: { key: w.key, label: w.label, note: w.note } };
        r.nextSlip = !done && (i % 4 === 0 || snowy(w)) ? { percent: 60, calm: 30 } : null;
        // 自分の大学の順位は、1位から最下位まで。前・後ろ・先頭との差は、いちばん長い字（1位なら、先頭との差はない）
        var place = [16, 7, 1, 15, 2, 9, 3][i % 7];
        var rivals = r.standings.filter(function (t) { return !t.isMine; });
        var mine = r.standings.filter(function (t) { return t.isMine; })[0];
        r.standings = rivals.slice(0, place - 1).concat(mine, rivals.slice(place - 1));
        r.standings.forEach(function (t, k) { Object.assign(t, { rank: k + 1, gapSec: k ? 1259 : 0, total: 35999 }); });
        r.ahead = place > 1 ? { name: r.standings[place - 2].name, gapSec: [599, 6, 48][i % 3] } : null;
        r.behind = place < 16 ? { name: r.standings[place].name, gapSec: [599, 6, 48][(i >> 2) % 3] } : null;
        r.rank = place;
        r.leaderGap = place > 1 ? 1259 : 0;
        // 自分の大学と、窓にいるほかの校に、いちばん長いアクシデント
        var falls = [mine].concat(fieldOf(r).filter(function (t) { return !t.isMine; }), rivals.slice(8, 10)).map(function (t, k) {
          return { section: at + 1, name: t.name, isMine: t.isMine, key: k === 4 ? 'fall' : 'stuck', label: k === 4 ? '転倒' : '立ち往生', sec: 359 };
        });
        var fell = i % 3 !== 2;
        r.accidents = fell ? falls : falls.slice(1);
        r.runs[at].accident = fell ? { key: 'stuck', label: '立ち往生', sec: 359 } : null;
        v.members.forEach(function (m) {
          m.abilities.forEach(function (a) { Object.assign(a, { value: 100, rank: 'S' }); });
          m.titles = kit.longTitles.slice(-1 - i % 3); // どれも、いちばん長い6文字
        });
        Object.assign(r.runs[at], { tier: t[0], tierLabel: t[1], tierSec: t[2], time: 4559, call: [null, 'cheer', 'calm'][i % 3], callSec: [null, 389, i % 2 ? 0 : -389][i % 3], sectionRank: fell ? 16 : 1, isPrize: !fell, isRecord: !fell, like: i % 4 < 2 ? { key: 'hot', label: '暑さに強い', sec: 60 } : null });
        r.next = [1, 4, 5, 8, 7, 5, 8, 3][i % 8];
        // 入れ替えた印は、いつも（朝の2択は、上の項目が見る）
        r.advice = null;
        r.swaps = [{ leg: 'out', section: 1, in: r.lineup[1], out: r.lineup[2] }, { leg: 'back', section: 5, in: r.lineup[3], out: r.lineup[4] }];
        r.nextHandoffLost = r.next >= size - 1 && i % 8 < 4;
        prepare(r);
        r.rankHistory = ranks.slice(0, size - 1);
        r.legs = { out: { rank: i % 2 ? 1 : 16, time: 1, won: i % 2 === 1 }, back: { rank: 1, time: 1, won: true } };
        if (done) Object.assign(r, { done: true, next: null, field: null, choices: [], advice: null, nextHandoffLost: false, rankHistory: r.rankHistory.concat(16) });
        ui.view = function () { return v; };
        ui.show('race');
        if (problem(ctx, null)) return (i + 1) + '：' + problem(ctx, null);
        ui.show('race', { log: true });
        if (problem(ctx, null)) return (i + 1) + 'の、これまで：' + problem(ctx, null);
        // 演出のどの段でも。前の値も、いちばん長いもの
        Object.assign(r.runs[at], { rankAfter: place, gapAfter: 1259 });
        r.done = false;
        r.next = r.next || size;
        r.lineup[r.next - 1].name = r.lineup[at].name;
        prepare(r);
        var before = JSON.parse(JSON.stringify(v));
        // 広がった・変わらない・縮んだ。どれも、いちばん長い秒差で
        var gapBefore = [1139, 1259, 1319][i % 3];
        Object.assign(before.race, { rank: place === 10 ? 11 : 10, leaderGap: gapBefore });
        var event = { type: 'sectionRun', run: r.runs[at], rankBefore: before.race.rank, rankAfter: place, gapBefore: gapBefore, gapAfter: 1259 };
        // 走る前に出ていた見込み（転倒の帯）は、あるときとないときの両方で
        before.race.nextSlip = i % 2 ? { percent: 60, calm: 30 } : null;
        before.race.next = [7, 5, 8][i % 3];
        before.race.advice = null;
        before.race.legs = { out: null, back: null }; // 往路の最後の区間を走り終える前には、まだない
        prepare(before.race);
        if (i % 3) r.runs[at].call = before.race.choices[i % 3].call; // 走る前の札の1枚
        var order = ['reel', 'slip', 'gap', 'rank', 'sash', 'sky', 'charge', 'deal'];
        for (var b = 0; b < 9; b++) {
          var name = ['reel', 'reel', 'reel', 'slip', 'gap', 'rank', 'sash', 'sky', 'deal'][b];
          ui.show('race', null, {
            name: name, step: b < 3 ? b : b === 8 ? 1 + i % 3 : 0, before: before, live: false, beats: i % 2 ? order : ['reel', 'deal'],
            reached: function (x) { return order.indexOf(x) <= order.indexOf(name); },
            find: function () { return event; },
          });
          if (problem(ctx, null)) return (i + 1) + 'の' + problem(ctx, null);
        }
      }
      return true;
    } finally {
      ui.view = original;
    }
  }));
})();
