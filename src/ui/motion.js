// 演出の土台（docs/api.md 9節「演出」）。押した結果を、段（beat）に分けて順に見せる。ゲームのルールは持たない。
//
// しくみ：操作はもうエンジンに渡して、保存も済んでいる（flow.js の ui.act）。ここは「いまどの段か」（ui.app.cue）を進めて、
// そのたびに画面を描き直すだけ。終わったら cue を消してもう一度描くので、最後の見た目は、演出がないときと必ず同じになる。
//
// 画面のファイルでの使い方（ui.registerScreen に渡すもの）
//   beats: function (cue) → ['reel', 'gap', …]   今回通る段。順は下の ms の表のとおり。演出しない操作なら []
//   skipTo: ['deal']                              押して飛ばしても、ここからは見せる段（お楽しみの所）
//   steps: { reel: 3 }                            段を等分して、その区切りでも描き直すとき（なければ1つ）
//   render: function (local, cue) → 要素          cue がなければ最後の見た目。ui.view() はいつも「あと」の値を返すので、
//                                                 まだ来ていない段の値には cue.before（押す前の view）を使う
//   presets: [{ preset, sample, hold: { beat: 'gap', step: 0 } }]
//                                                 sample で押す前まで進めておくと（press: true）、次の1回を押して、その段で止めた見本になる
// 押すボタン：onclick: function (event) { ui.act(操作, event); }（event を渡さないと、演出しない）
//
// cue：{ name: いまの段, step: 段の中の何番目か（0から）, beats, before, events, live: 本当に動かしているか（止めた見本は false）,
//        reached(段): その段まで来たか（通らない段は、順で後ろの段に進んだら来たことにする）, find(type): 今回のイベント（なければ undefined）,
//        elapsed(): 段が始まってからの、決まりの時間（ミリ秒。描き直しをまたいで動き続ける見た目に使う） }
//
// 見た目（CSS）：#app[data-beat="段"] が付く。動かす @keyframes は、必ず #app[data-live] の中にだけ書く。
//   止めた見本には data-live が付かないので、動かさなくても段の見た目になっていること（途中の位置に頼らない）
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var app = ui.app;

  // 段の長さ（ミリ秒）。書くのはここだけ。並びが段の順。上限は docs/backlog.md の M4
  var motion = {
    ms: {
      train: { reel: 1000, huge: 500, dopa: 1000, open: 1200, awake: 400 }, // open はその年の1回目だけ（全部そろって 3.6秒）
      qualifier: { wait: 800 },
      // slip は、だれかにアクシデントが起きたときだけ。sky は1日に1回。deal は次の区間の札が1枚ずつめくれる（毎区間と、引き直したとき）。
      // charge は、その3枚にドパ級があるときだけ、めくれる前の一拍（deal と合わせて 1.2秒）
      race: { reel: 600, slip: 700, gap: 400, rank: 360, sash: 360, sky: 700, charge: 600, deal: 600 },
      result: { regret: 800 },
      review: { rise: 600 },
      contract: { cheer: 1200 },
    },
    // 演出のあいだの主ボタンの文言（押すと最後の見た目になる）
    skipLabel: 'タップで飛ばす',
  };

  var timer = null;
  var listening = false;

  function calm() {
    return globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  // 画面 name で、いま（操作を渡したあと）見せる段の列。段がなければ null
  function cueOf(name, before, events, live) {
    var def = ui.findScreen(name);
    if (!def || !def.beats) return null;
    var order = Object.keys(motion.ms[name]);
    var cue = {
      screen: name,
      name: null,
      step: 0,
      before: before,
      events: events,
      live: live,
      reached: function (beat) { return order.indexOf(beat) <= order.indexOf(cue.name); },
      find: function (type) { return events.filter(function (e) { return e.type === type; })[0]; },
      elapsed: function () { return Math.round(cue.step * stepMs(cue)); },
    };
    cue.beats = def.beats(cue);
    cue.name = cue.beats[0];
    return cue.beats.length ? cue : null;
  }

  function stepsOf(cue) {
    var steps = ui.findScreen(cue.screen).steps;
    return (steps && steps[cue.name]) || 1;
  }

  // 段の1つの区切りの長さ（ミリ秒）
  function stepMs(cue) {
    return motion.ms[cue.screen][cue.name] / stepsOf(cue);
  }

  // 次の区切りへ。もうなければ false
  function advance(cue) {
    if (cue.step + 1 < stepsOf(cue)) {
      cue.step += 1;
      return true;
    }
    cue.name = cue.beats[cue.beats.indexOf(cue.name) + 1];
    cue.step = 0;
    return cue.name !== undefined;
  }

  function wait(cue) {
    clearTimeout(timer);
    timer = setTimeout(function () {
      if (app.cue !== cue) return; // もう終わったか、ほかの画面に替わった
      if (!advance(cue)) return motion.finish();
      ui.redraw();
      wait(cue);
    }, stepMs(cue));
  }

  // 飛ばしても見せる段（画面の skipTo。札をめくる所など）で、まだ来ていないもの。なければ undefined
  // その段まで来ていたら、もう飛ばし先はない：押すのは、多くて2回（ドパ級の、めくれる前の一拍があっても。H-030）
  function skipTarget(cue) {
    var keep = ui.findScreen(cue.screen).skipTo || [];
    if (keep.indexOf(cue.name) >= 0) return undefined;
    return cue.beats.slice(cue.beats.indexOf(cue.name) + 1).filter(function (beat) { return keep.indexOf(beat) >= 0; })[0];
  }

  // 演出のあいだの押し：どこを押しても、ボタンには届かせない。始まってすぐ（連打よけの間）は何もせず、そのあとは最後の見た目にする
  // （飛ばしても見せる段が先にあれば、そこから続ける）。
  // click()（自己テスト、早送り）は、終わらせてから、そのままボタンに効かせる
  function onclick(event) {
    if (!app.cue) return;
    if (event.isTrusted) {
      event.preventDefault();
      event.stopPropagation();
      if (ui.tapGuard.blocks(event)) return;
      var next = skipTarget(app.cue);
      if (next && app.cue.live) {
        app.cue.name = next;
        app.cue.step = 0;
        ui.redraw();
        ui.tapGuard.start();
        wait(app.cue);
        return;
      }
    }
    var radio = !event.isTrusted && event.target.type === 'radio' ? event.target.getAttribute('data-key') : null;
    motion.finish();
    if (radio === null) return;
    // 選ぶ札（ラジオ）は、描き直しで画面から外れると、押しても選ばれない。新しい札を押し直す（もうなければ、何もしない）
    var fresh = document.querySelector('#app [data-key="' + radio + '"]');
    if (fresh) fresh.click();
  }

  function listen() {
    if (listening) return;
    listening = true;
    document.addEventListener('click', onclick, true);
    // 裏に回ったら、その場で最後の見た目にしておく
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && app.cue && app.cue.live) motion.finish();
    });
  }

  // 演出を始める（いまの局面の画面を、最初の段で出す）。段がなければ何もせず false
  motion.start = function (before, events) {
    var cue = cueOf(ui.view().phase, before, events, true);
    if (!cue) return false;
    listen();
    ui.show(cue.screen, null, cue); // ここから tapGuard.ms のあいだは、押しても飛ばない
    wait(cue);
    return true;
  };

  // 人が押したときに呼ぶ（flow.js の ui.act）。動きを減らす設定なら始めない
  motion.play = function (before, events) {
    return !calm() && motion.start(before, events);
  };

  // 最後の見た目にする。ここから tapGuard.ms のあいだ、主ボタンは効かない
  motion.finish = function () {
    clearTimeout(timer);
    app.cue = null;
    ui.redraw();
    ui.tapGuard.start();
  };

  // 段を1つ選んで止めた cue（見本用）。操作を渡して、beat の step 番目で止める
  motion.hold = function (action, beat, step) {
    var before = ui.view();
    var events = ui.step(action);
    var cue = cueOf(ui.view().phase, before, events, false);
    if (!cue || cue.beats.indexOf(beat) < 0) throw new Error('この操作では段 ' + beat + ' を通りません');
    listen();
    cue.name = beat;
    cue.step = step || 0;
    return cue;
  };

  ui.motion = motion;
})();
