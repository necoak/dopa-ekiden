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
  function callButton(ctx, key) {
    return ctx.root.querySelector('[data-key="call-' + key + '"]');
  }
  function pressed(ctx) {
    return kit.all(ctx, '.calls [aria-pressed="true"]').map(function (b) { return b.getAttribute('data-key').slice(5); }).join();
  }
  function runnerOf(v) {
    var id = v.race.lineup[v.race.next - 1].memberId;
    return v.members.filter(function (m) { return m.id === id; })[0];
  }
  // どの見本からでも同じ、見本なしの大会の1区の前から始める
  function fromStart(fn) {
    return kit.restoring(function (ctx) {
      ui.sample.phase('race', ui.previewSeed());
      ui.show('race');
      return fn(ctx);
    });
  }

  // いま出ている画面が view のとおりか。call は選んでいるはずの声（なければ null）。違えば理由、合っていれば ''
  function problem(ctx, call) {
    var v = ui.view();
    var r = v.race;
    var last = r.runs[r.runs.length - 1];
    var section = r.sections[(r.next || last.section) - 1];
    var shown = last ? r.sections[last.section - 1] : section; // 台に出ている結果の区間（4区のあとも1日目）
    var none = last ? 'なし' : '—';
    var want = {
      '.strip': v.raceName + (shown.leg === 'out' ? '1日目（往路）' : '2日目（復路）'),
      '.window': last ? last.tierLabel + ui.diff(last.tierSec) : '？',
      '.run': last
        ? r.sections[last.section - 1].name + last.name + ui.time(last.time) + '区間' + last.sectionRank + '位' + (last.isPrize ? '区間賞' : '') + (last.isRecord ? '区間新' : '')
        : 'これからスタート1スピンで1区間を走る',
      '.place': '総合' + (last ? r.rank + '位' : '—') + 'シード権は' + Dopa.config.race.seedRank + '位以内',
      '.gap': [
        '先頭との差' + (!last ? '—' : r.rank === 1 ? 'なし（首位）' : ui.span(r.leaderGap)),
        '前' + (r.ahead ? r.ahead.name + ui.span(r.ahead.gapSec) : none),
        '後ろ' + (r.behind ? r.behind.name + ui.span(r.behind.gapSec) : none),
      ].join('｜'),
      '.half-title': [['out', '往路'], ['back', '復路']].map(function (x) {
        var leg = r.legs[x[0]];
        return x[1] + ' ' + (leg ? leg.rank + '位' + (leg.won ? x[1] + '優勝' : '') : '—');
      }).join('｜'),
      '.cell': r.sections.map(function (s, i) { return s.name + (i < r.rankHistory.length ? r.rankHistory[i] + '位' : '—'); }).join('｜'),
      '.finish': r.done ? r.sections.length + '区間を走り終えた総合' + r.rank + '位合計 ' + ui.time(r.standings[r.rank - 1].total) : '',
    };
    var next = '結果へ';
    if (r.done) {
      if (kit.all(ctx, '.calls, .relay-runner, .relay-section').length) return '走り終えたのに、声かけか次の区間が出ている';
    } else {
      var m = runnerOf(v);
      var nerve = m.abilities.filter(function (a) { return a.key === 'nerve'; })[0];
      want['.relay-title'] = r.nextHandoffLost ? '襷がつながらない（繰り上げスタート）' : shown.leg !== section.leg ? '次の走者（ここから2日目の復路）' : '次の走者';
      want['.relay-section'] = section.name + section.trait;
      want['.relay-runner'] = m.name + m.grade + '年本番力 ' + nerve.rank + ' ' + nerve.value;
      want['.calls .note'] = r.calls.map(function (c) { return c.note; }).join('｜');
      want['.calls button'] = r.calls.map(function (c) { return c.label; }).join('｜');
      want['.calls-left'] = '残り' + r.callsLeft + '回';
      if (pressed(ctx) !== (call || '')) return '選んでいる声が「' + pressed(ctx) + '」';
      var off = kit.all(ctx, '.calls button').filter(function (b) { return b.disabled; }).length;
      if (off !== (r.callsLeft ? 0 : r.calls.length)) return '押せない声のボタンが ' + off + ' 個';
      next = call ? '「' + r.calls.filter(function (c) { return c.key === call; })[0].label + '」でスピン' : 'スピン';
    }
    for (var selector in want) {
      if (one(ctx, selector) !== want[selector]) return selector + ' が「' + one(ctx, selector) + '」（「' + want[selector] + '」のはず）';
    }
    return kit.hudProblem(ctx) || kit.primaryProblem(ctx, next) || layoutProblem(ctx);
  }

  function layoutProblem(ctx) {
    var bad = ui.fitProblems(ctx.root).concat(ui.nowrapProblems(ctx.root), ui.nameFitProblems(ctx.root));
    kit.all(ctx, '*').forEach(function (n) {
      if (n.clientWidth && n.scrollWidth > n.clientWidth + 1) bad.push(n.className + ' の中身が横にはみ出す: ' + n.textContent);
    });
    kit.all(ctx, '.machine, .lane, .run, .score, .relay, .calls .note').forEach(function (n) {
      if (n.scrollHeight > n.clientHeight + 1) bad.push(n.className + ' の中身が縦にはみ出す');
    });
    // 一言は、自分のボタンの真下にあること
    kit.all(ctx, '.calls .action').forEach(function (n) {
      var button = n.querySelector('button').getBoundingClientRect();
      var note = n.querySelector('.note').getBoundingClientRect();
      if (note.top < button.bottom || note.top - button.bottom > 12 || note.left > button.left + 1 || note.right < button.right - 1) bad.push('一言がボタンの下にない');
      // Chromium は印がなくても「。」のあとで折れるので、はみ出しだけでは WebKit の崩れに気づけない
      var marks = n.querySelectorAll('.note wbr').length;
      if (marks !== n.querySelector('.note').textContent.split(/。(?=.)/).length - 1) bad.push('一言の「。」のあとに折ってよい印がない');
    });
    return bad[0] || '';
  }

  // 主ボタンと声のボタンの場所
  function places(ctx) {
    return [kit.primary(ctx)].concat(kit.all(ctx, '.calls button')).map(function (n) {
      var r = n.getBoundingClientRect();
      return Math.round(r.top) + '-' + Math.round(r.bottom);
    }).join();
  }

  test('見本の条件', function (ctx) {
    var r = ui.view().race;
    var last = r.runs[r.runs.length - 1];
    switch (ctx.params.preset) {
      case 'mid':
        if (r.next !== 4 || last.tier !== 'brake' || !r.ahead || !r.behind) return '直前がブレーキで、前と後ろに校がいる4区の前でない';
        if (pressed(ctx) !== 'push') return '「行け！」を選んでいない';
        return runnerOf(ui.view()).abilities[4].rank === 'C' || '次の部員の本番力が C でない';
      case 'top':
        return (r.next === 5 && r.rank === 1 && !r.ahead && r.legs.out.won && last.isRecord) || '首位・往路優勝・区間新がそろっていない';
      case 'handoff':
        return (r.next === 8 && r.nextHandoffLost && r.callsLeft === 0) || '次が繰り上げスタートで、声の残りが0の所でない';
      case 'done':
        return (r.done && last.isPrize) || '8区間が終わって、8区が区間賞の所でない';
      default:
        return (r.runs.length === 0 && r.callsLeft === r.callsMax && pressed(ctx) === '') || '1区の前で、声なしの所でない';
    }
  });

  test('画面の文字が view のとおり', function (ctx) {
    return problem(ctx, ctx.params.preset === 'mid' ? 'push' : null) || true;
  });

  test('タイムの見せ方', function () {
    var got = [3792, 3600, 7199, 31430, 3518, 3599].map(ui.time).join('／');
    return got === '1時間3分12秒／1時間0分0秒／1時間59分59秒／8時間43分50秒／58分38秒／59分59秒' || got;
  });

  test('声のボタンは選ぶだけ。もう一度押すと外れ、もう片方を押すと替わる', fromStart(function (ctx) {
    var at = places(ctx);
    var steps = [['push', 'push'], ['push', null], ['calm', 'calm'], ['push', 'push'], ['calm', 'calm']];
    for (var i = 0; i < steps.length; i++) {
      callButton(ctx, steps[i][0]).click();
      if (ui.view().race.runs.length) return '声を選んだだけで走った';
      if (problem(ctx, steps[i][1])) return (i + 1) + '回目に押したあと：' + problem(ctx, steps[i][1]);
      if (places(ctx) !== at) return (i + 1) + '回目でボタンが動いた: ' + at + ' → ' + places(ctx);
    }
    return true;
  }));

  test('選んだ声がその区間に渡り、走ると外れる。残りが0になると押せない', fromStart(function (ctx) {
    var plan = ['push', null, 'calm', 'push', null];
    for (var i = 0; i < plan.length; i++) {
      if (plan[i]) callButton(ctx, plan[i]).click();
      kit.primary(ctx).click();
      var r = ui.view().race;
      var used = plan.slice(0, i + 1);
      if (r.runs.map(function (x) { return x.call; }).join() !== used.join()) return '渡った声が違う: ' + r.runs.map(function (x) { return x.call; }).join();
      if (r.callsLeft !== r.callsMax - used.filter(Boolean).length) return (i + 1) + '区のあとの残りが ' + r.callsLeft;
      if (problem(ctx, null)) return (i + 1) + '区のあと：' + problem(ctx, null);
    }
    var button = callButton(ctx, 'push');
    button.click();
    return (button.disabled && pressed(ctx) === '') || '残りが0なのに選べる';
  }));

  // 首位、最下位、往路優勝、繰り上げ、区間新が出る大会を、1区から結果まで。[シード, 年, 声]
  var RACES = [[1, 4, 'none'], [26, 4, 'none'], [1, 3, 'push'], [21, 4, 'smart']];
  test('8回押すと8区間が終わって「結果へ」になり、どの区間のあとも view のとおりで、ボタンが動かない', kit.restoring(function (ctx) {
    for (var i = 0; i < RACES.length; i++) {
      var where = 'シード' + RACES[i][0] + '・' + RACES[i][1] + '年目の';
      ui.sample.reach({ seed: RACES[i][0], ai: { call: RACES[i][2] }, until: function (v) { return v.phase === 'race' && v.year === RACES[i][1]; } });
      ui.show('race');
      var at = places(ctx);
      for (var n = 1; n <= 8; n++) {
        if (problem(ctx, null)) return where + n + '区の前：' + problem(ctx, null);
        if (places(ctx) !== at) return where + n + '区の前にボタンが動いた: ' + at + ' → ' + places(ctx);
        kit.primary(ctx).click();
        if (ui.view().race.runs.length !== n) return where + n + '回押して ' + ui.view().race.runs.length + ' 区間';
      }
      if (problem(ctx, null)) return where + '8区のあと：' + problem(ctx, null);
      if (places(ctx) !== at.split(',')[0]) return where + '8区のあとに主ボタンが動いた';
      kit.primary(ctx).click();
      if (ui.app.screen !== 'result') return where + '次の画面が ' + ui.app.screen;
    }
    return true;
  }));

  // まず出ない、いちばん長い文字を、view の写しで描く（state には触らない）
  test('文字がいちばん長くても崩れない', kit.restoring(function (ctx) {
    var original = ui.view;
    ui.sample.reach({ seed: 1, until: function (v) { return v.phase === 'race' && v.race.runs.length === 7; } });
    var base = original();
    // 名前は、いちばん長い見本（?name=long と同じ）
    if (!ui.longName.on()) base = ui.longName.apply(base);
    var tiers = [['brake', 'ブレーキ', 90], ['hold', '粘り', 20], ['good', '好走', 0], ['fast', '快走', -30], ['blaze', '激走', -60]];
    try {
      for (var i = 0; i < tiers.length * 2; i++) {
        var v = JSON.parse(JSON.stringify(base));
        var r = v.race;
        var t = tiers[i % tiers.length];
        var done = i >= tiers.length;
        v.members.forEach(function (m) { m.abilities.forEach(function (a) { Object.assign(a, { value: 100, rank: 'S' }); }); });
        Object.assign(r.runs[6], { tier: t[0], tierLabel: t[1], tierSec: t[2], time: 4559, sectionRank: 1, isPrize: true, isRecord: true });
        r.next = 1 + (i % 4) * 2;
        r.nextHandoffLost = i % 2 === 0;
        r.callsLeft = i % 4;
        r.rank = 16;
        r.leaderGap = 1259;
        r.ahead = { name: '海鳴国際大学', gapSec: 599 };
        r.behind = { name: '朧月文化大学', gapSec: 599 };
        r.rankHistory = [16, 15, 14, 13, 12, 11, 10];
        r.legs = { out: { rank: 1, time: 1, won: true }, back: { rank: 1, time: 1, won: true } };
        if (done) Object.assign(r, { done: true, next: null, nextHandoffLost: false, rankHistory: r.rankHistory.concat(16) });
        r.standings.forEach(function (s, k) { Object.assign(s, { isMine: k === 15, total: 35999 }); });
        ui.view = function () { return v; };
        ui.show('race');
        if (problem(ctx, null)) return (i + 1) + '：' + problem(ctx, null);
      }
      return true;
    } finally {
      ui.view = original;
    }
  }));
})();
