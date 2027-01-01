// 公開版の音。音のファイルは持たず、効果音も曲も、その場で波の形から作って鳴らす（Web Audio）。曲と効果音は、このゲームのために作ったもの。
//   sound.play(名前, 値)   効果音。名前は下の SE の表
//   sound.scene(名前)      曲を替える（下の SONGS の表。null で止める）。同じ曲なら続ける
//   sound.next()           音の切りかえ：音あり → 効果音だけ → 音なし。端末に残す
// 鳴らせない端末・押す前・音なしでは、何もしない（遊びは止めない）。どの画面で何を鳴らすかは simple.js の hear
// iPhone：はじめに押すまでは鳴らない。ふつうのままだと、マナーモード（消音）で鳴らないので、音楽と同じ扱いにする（asMedia）。
//   その代わり、ほかのアプリの音楽は止まる。「音なし」にすると、手放す
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var KEY = 'dopaekiden.simple.sound';
  var MODES = ['all', 'se', 'off'];
  var LEVEL = { master: 1, se: 0.75, bgm: 0.4 }; // 大きさ

  var ctx = null;
  var bus = {}; // master・se・bgm
  var broken = false;
  var mode = 'all';
  var wanted = null; // 鳴らしたい曲
  try {
    var kept = globalThis.localStorage.getItem(KEY);
    if (MODES.indexOf(kept) >= 0) mode = kept;
  } catch (e) { /* 読めない端末では、音ありから */ }

  // 1つの音で失敗しても、遊びも、次の音も止めない
  function quiet(fn) { try { return fn(); } catch (e) { return null; } }

  // ---- 音の部品 ----

  function hz(note) { return 440 * Math.pow(2, (note - 69) / 12); }
  function gainTo(to, value) {
    var g = ctx.createGain();
    g.gain.value = value;
    g.connect(to);
    return g;
  }
  // 音の大きさの形：すぐ立ち上がり、dur 秒で消える
  function shape(to, at, dur, vol, attack) {
    var g = gainTo(to, 0);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + (attack || 0.006));
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    return g;
  }
  // 1つの音。note：高さ（69＝ラ）。o：{ type, slide: 終わりの高さ, attack }
  function tone(to, at, note, dur, vol, o) {
    var osc = ctx.createOscillator();
    osc.type = (o && o.type) || 'triangle';
    osc.frequency.setValueAtTime(hz(note), at);
    if (o && o.slide) osc.frequency.exponentialRampToValueAtTime(hz(o.slide), at + dur);
    osc.connect(shape(to, at, dur, vol, o && o.attack));
    osc.start(at);
    osc.stop(at + dur + 0.02);
  }
  var hiss = null; // ざらざらした音のもと（1秒）
  function noise(to, at, dur, vol, kind, from, till) {
    if (!hiss) {
      hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      var data = hiss.getChannelData(0);
      var x = 12345;
      for (var i = 0; i < data.length; i++) { x = (x * 1103515245 + 12345) % 2147483648; data[i] = x / 1073741824 - 1; }
    }
    var src = ctx.createBufferSource();
    src.buffer = hiss;
    src.loop = true;
    var f = ctx.createBiquadFilter();
    f.type = kind;
    f.frequency.setValueAtTime(from, at);
    if (till) f.frequency.exponentialRampToValueAtTime(till, at + dur);
    src.connect(f);
    f.connect(shape(to, at, dur, vol));
    src.start(at);
    src.stop(at + dur + 0.02);
  }
  // 続けて鳴らす：notes を gap 秒ずつずらす
  function run(to, at, notes, gap, dur, vol, o) { notes.forEach(function (n, i) { tone(to, at + i * gap, n, dur, vol, o); }); }
  function chord(to, at, notes, dur, vol, o) { notes.forEach(function (n) { tone(to, at, n, dur, vol, o); }); }
  function drum(to, at, vol) { tone(to, at, 57, 0.16, vol, { type: 'sine', slide: 33 }); } // スマホの小さいスピーカーでも聞こえる高さから
  function clap(to, at, vol) { noise(to, at, 0.14, vol, 'bandpass', 1900); }
  var SQUARE = { type: 'square' };
  var SINE = { type: 'sine' };

  // ---- 効果音：名前 → function (to, at, 値) ----

  var SE = {
    tap: function (s, t) { tone(s, t, 84, 0.05, 0.16, SINE); },
    // ガチャを引く。値：通常・レア・スーパー（よい券ほど、長く高く上がる）
    pull: function (s, t, kind) {
      noise(s, t, 0.07, 0.5, 'bandpass', 1400);
      drum(s, t, 0.6);
      if (kind === 'rare') run(s, t + 0.03, [72, 79], 0.05, 0.2, 0.2);
      if (kind === 'super') { run(s, t + 0.03, [72, 76, 79, 84], 0.045, 0.3, 0.2); noise(s, t, 0.4, 0.16, 'highpass', 6000); }
    },
    // 札が回る：カタカタが、だんだん速く高くなる。値：{ kind: 券, best: いちばんよい当たり, sec: 回る秒 }
    spin: function (s, t, x) {
      var end = x.sec - 0.07; // めくれる直前に、一瞬の間
      var up = { normal: 0, rare: 3, super: 7 }[x.kind] || 0;
      for (var at = 0, gap = 0.1, i = 0; at < end; at += gap, gap = Math.max(0.034, gap * 0.93), i++) {
        noise(s, t + at, 0.025, 0.4, 'bandpass', 1500 + i * 60);
        tone(s, t + at, 60 + up + i * 0.7, 0.05, 0.13, SQUARE);
      }
      if (!x.best) return;
      var from = end * 0.45;
      if (x.best === 'super') return run(s, t + from, [72, 76, 79, 84, 88], (end - from) / 5, 0.25, 0.2);
      noise(s, t + from, end - from, 0.4, 'bandpass', 500, 7000);
      tone(s, t + from, 55, end - from, 0.22, { type: 'sawtooth', slide: 79, attack: 0.3 });
      for (var k = 0; k < 4; k++) drum(s, t + from + k * (end - from) / 4, 0.4 + k * 0.1);
    },
    // 当たり：画面いっぱいの1人。値：{ tier: super か dopa, i: 続けて何人めか（1人ごとに高くなる） }
    hit: function (s, t, x) {
      var up = x.i * 2;
      function at(notes) { return notes.map(function (n) { return n + up; }); }
      drum(s, t, 0.8);
      clap(s, t, 0.4);
      if (x.tier !== 'dopa') {
        noise(s, t, 0.7, 0.2, 'highpass', 5000);
        run(s, t, at([67, 72, 76, 79, 84, 88]), 0.05, 0.3, 0.2, SQUARE);
        chord(s, t + 0.32, at([72, 76, 79, 84]), 0.7, 0.13);
        return;
      }
      noise(s, t, 1.5, 0.26, 'highpass', 4000);
      run(s, t, at([60, 64, 67, 72, 76, 79, 84, 88, 91, 96]), 0.042, 0.3, 0.17, SQUARE);
      [0.46, 0.6, 0.74].forEach(function (d, n) {
        drum(s, t + d, 0.55);
        chord(s, t + d, at([[65, 69, 72], [67, 71, 74], [72, 76, 79]][n]), n === 2 ? 0.95 : 0.13, 0.11, SQUARE);
      });
      run(s, t + 0.8, at([84, 88, 91, 96, 91, 96, 100, 103]), 0.07, 0.45, 0.13);
    },
    // 札がめくれる。値：レア度（RARE。null はふつう）。いちばんの当たりは hit
    card: function (s, t, rare) {
      noise(s, t, 0.09, 0.4, 'highpass', 2500);
      if (rare === 'super' || rare === 'dopa') { drum(s, t, 0.5); run(s, t + 0.02, [72, 76, 79, 84], 0.06, 0.4, 0.22); }
      else if (rare === 'rare') run(s, t + 0.02, [76, 81], 0.07, 0.3, 0.24);
      else if (rare === 'miss') tone(s, t + 0.02, 57, 0.3, 0.32, { slide: 50 });
      else tone(s, t + 0.02, 74, 0.2, 0.26);
    },
    // 1人の伸び。値：{ i: 何人め, tier: 札の色, news: 覚醒・故障など }
    grow: function (s, t, x) {
      var base = 67 + [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26][x.i % 12];
      if (x.news === 'bad') return tone(s, t, 58, 0.24, 0.4, { type: 'sawtooth', slide: 46 });
      if (x.news === 'good') { drum(s, t, 0.6); run(s, t, [base, base + 4, base + 7, base + 12], 0.04, 0.34, 0.24); return noise(s, t, 0.4, 0.14, 'highpass', 5000); }
      if (x.tier === 'super' || x.tier === 'dopa') { drum(s, t, 0.5); return run(s, t, [base, base + 4, base + 7, base + 12], 0.035, 0.3, 0.24); }
      if (x.tier === 'rare') return run(s, t, [base, base + 4, base + 7], 0.04, 0.24, 0.24);
      if (x.tier === 'soft') return run(s, t, [base, base + 7], 0.05, 0.2, 0.22);
      tone(s, t, base, 0.12, 0.2);
    },
    // 季節の1枚。値：0 春・1 夏・2 秋
    season: function (s, t, i) { run(s, t, [[72, 76, 79, 83, 88], [69, 74, 76, 81, 86], [84, 79, 76, 71, 69]][i], 0.11, 0.8, 0.2, SINE); noise(s, t, 0.9, 0.09, 'bandpass', [2600, 700, 1500][i], [4200, 1600, 600][i]); },
    // 券をもらった。値：いちばんよい券
    ticket: function (s, t, kind) { run(s, t + 0.45, kind === 'super' ? [79, 84, 88, 91, 96] : [79, 84, 88], 0.08, 0.45, 0.24); noise(s, t + 0.45, 0.35, 0.14, 'highpass', 6000); },
    change: function (s, t) { run(s, t + 0.2, [72, 67, 76], 0.1, 0.22, 0.24); },
    mix: function (s, t, i) { noise(s, t, 0.035, 0.45, 'bandpass', 2200 + (i % 3) * 400); },
    land: function (s, t, i) { noise(s, t, 0.04, 0.4, 'bandpass', 1500); tone(s, t, 72 + (i % 8), 0.1, 0.22); },
    decide: function (s, t) { drum(s, t, 0.5); chord(s, t, [67, 72, 76], 0.4, 0.14, SQUARE); },
    // 天候の発表。値：天候の key
    sky: function (s, t, key) {
      if (key === 'rain') { noise(s, t, 1.1, 0.24, 'highpass', 3500); return run(s, t, [76, 72, 69], 0.14, 0.4, 0.2, SINE); }
      if (key === 'snow') return run(s, t, [91, 88, 95, 86], 0.15, 0.7, 0.16, SINE);
      if (key === 'cold') { noise(s, t, 1.1, 0.4, 'bandpass', 400, 1400); return tone(s, t + 0.1, 69, 0.5, 0.2, SINE); }
      run(s, t, [72, 79, 84], 0.11, 0.5, 0.22, SINE);
    },
    // 1区間を走る：足音
    run: function (s, t) { for (var i = 0; i < 8; i++) noise(s, t + i * 0.155, 0.05, 0.5 + i * 0.06, 'lowpass', i % 2 ? 900 : 700); },
    slip: function (s, t) { tone(s, t, 76, 0.45, 0.32, { type: 'sawtooth', slide: 48 }); noise(s, t + 0.1, 0.25, 0.35, 'lowpass', 1200); },
    // 区間の順位。値：1〜16
    place: function (s, t, rank) {
      if (rank === 1) { drum(s, t, 0.7); run(s, t, [72, 76, 79, 84], 0.055, 0.45, 0.26); return noise(s, t, 0.5, 0.14, 'highpass', 6000); }
      if (rank <= 3) return run(s, t, [74, 79, 83], 0.055, 0.32, 0.25);
      if (rank <= 8) return run(s, t, [72, 76], 0.06, 0.24, 0.24);
      run(s, t, [64, 60], 0.09, 0.24, 0.26);
    },
    up: function (s, t) { run(s, t, [76, 79, 84], 0.05, 0.16, 0.18, SQUARE); },
    down: function (s, t) { run(s, t, [67, 62], 0.08, 0.18, 0.15, SQUARE); },
    roll: function (s, t) { for (var i = 0; i < 16; i++) noise(s, t + i * 0.05, 0.05, 0.4 + i * 0.05, 'bandpass', 900); },
    // 総合優勝：1.9秒のファンファーレ
    win: function (s, t) {
      [[0, 67], [0.14, 67], [0.28, 67], [0.42, 72], [0.78, 71], [0.96, 74], [1.14, 79]].forEach(function (x, i) {
        var last = i === 6;
        [0, -5, -8].forEach(function (d, n) { tone(s, t + x[0], x[1] + d, last ? 1.3 : 0.24, n ? 0.12 : 0.24, SQUARE); });
        drum(s, t + x[0], 0.6);
      });
      noise(s, t + 1.14, 1.5, 0.26, 'highpass', 4500);
      run(s, t + 1.3, [84, 88, 91, 96, 100], 0.08, 0.6, 0.16);
    },
    good: function (s, t) { run(s, t, [67, 72, 76, 79], 0.11, 0.4, 0.26); chord(s, t + 0.46, [72, 76, 84], 0.8, 0.18); },
    bad: function (s, t) { run(s, t, [67, 65, 62, 58], 0.2, 0.42, 0.28); },
  };
  // 大きい所では、そのあいだ曲を下げる（秒）
  var DUCK = { win: 3, spin: 0.8, hit: 1.4, good: 1.4, bad: 1.4, roll: 0.9, ticket: 1.2 };

  // ---- 曲：8小節をくり返す。1小節は8つに分ける。lead は「高さ」「-（のばす）」「.（休み）」 ----

  var SONGS = {
    // 春〜秋と結果：のんびり
    day: {
      beat: 0.31, lead: 'triangle', leadVol: 0.26, pluck: 0.11, bass: 0.34, hat: 0.05, kick: 0,
      chords: [[53, 57, 60, 64], [55, 59, 62, 65], [52, 55, 59, 62], [57, 60, 64, 67], [50, 53, 57, 60], [55, 59, 62, 65], [48, 52, 55, 59], [48, 52, 55, 60]],
      notes: ['72 . 69 72 - . 76 -', '74 - - . 71 . 67 .', '71 . 74 71 - . 67 -', '69 - - - . . 64 67', '69 . 72 69 - . 65 -', '67 . 71 74 - . 79 -', '76 - . 74 72 . 71 .', '72 - - - . . . .'],
    },
    // 並びを決める：しずかに、少し緊張
    think: {
      beat: 0.29, lead: 'sine', leadVol: 0.2, pluck: 0.1, bass: 0.36, hat: 0.07, kick: 0.22,
      chords: [[50, 57, 60, 65], [50, 57, 60, 65], [46, 53, 58, 62], [48, 55, 60, 64], [50, 57, 60, 65], [43, 50, 58, 62], [45, 52, 57, 61], [45, 52, 57, 61]],
      notes: ['. . . . 77 - 76 -', '74 - - - . . . .', '. . 70 . 74 - 77 -', '76 - - - 72 - . .', '. . . . 74 - 77 -', '79 - 77 - 74 - 70 -', '73 - - - . . 76 -', '73 - - - . . . .'],
    },
    // 本番：走る
    race: {
      beat: 0.2, lead: 'square', leadVol: 0.1, pluck: 0.09, bass: 0.36, hat: 0.1, kick: 0.5, clap: 0.2, pulse: true,
      chords: [[45, 57, 60, 64], [41, 57, 60, 65], [43, 55, 59, 62], [48, 55, 60, 64], [45, 57, 60, 64], [41, 53, 57, 60], [43, 55, 59, 62], [40, 56, 59, 64]],
      notes: ['76 - . 76 74 . 72 .', '69 - - . 72 - 77 -', '74 - . 74 76 . 74 .', '72 - - - 67 - . .', '69 . 72 . 76 - 81 -', '79 - 77 - 72 - . .', '74 . 71 . 74 . 79 -', '80 - - - 76 - . .'],
    },
  };
  Object.keys(SONGS).forEach(function (k) { SONGS[k].notes = SONGS[k].notes.join(' ').split(' '); });

  var AHEAD = 0.7; // この秒数だけ、先に並べておく（画面の描き直しで少し止まっても、曲は切れない）
  var LOOP = 150; // 並べ足す間隔（ミリ秒）
  var player = null; // { name, song, out, step, at }
  var ticking = null;
  var spinning = null; // いま鳴っている、回る音

  function schedule(p) {
    var s = p.song;
    var i = p.step % s.notes.length;
    var bar = s.chords[Math.floor(i / 8)];
    var beat = i % 8;
    var note = s.notes[i];
    if (note !== '.' && note !== '-') {
      var long = 1;
      while (s.notes[i + long] === '-') long += 1;
      tone(p.out, p.at, +note, s.beat * long * 1.05, s.leadVol, { type: s.lead, attack: 0.015 });
    }
    if (s.pulse || beat % 2 === 0) tone(p.out, p.at, bar[[1, 2, 3, 2][(s.pulse ? beat : beat / 2) % 4]] + 12, s.beat * 1.6, s.pluck);
    if (s.pulse || beat === 0 || beat === 5) tone(p.out, p.at, bar[0] + (s.pulse && beat % 4 === 3 ? 12 : 0), s.beat * (s.pulse ? 0.9 : 2.4), s.bass);
    if (s.kick && beat % 4 === 0) drum(p.out, p.at, s.kick);
    if (s.clap && beat % 4 === 2) clap(p.out, p.at, s.clap);
    if (s.hat && (s.pulse ? beat % 2 === 1 : beat % 2 === 0)) noise(p.out, p.at, 0.04, s.hat, 'highpass', 7000);
  }
  function fill() {
    clearTimeout(ticking);
    if (!player || broken) return;
    quiet(function () {
      if (ctx.state === 'running') {
        if (player.at < ctx.currentTime) player.at = ctx.currentTime + 0.05; // 止まっていた分は、飛ばす
        while (player.at < ctx.currentTime + AHEAD) {
          schedule(player);
          player.step += 1;
          player.at += player.song.beat;
        }
      }
    });
    ticking = setTimeout(fill, LOOP);
  }
  function stop() {
    if (!player) return;
    var out = player.out;
    player = null;
    clearTimeout(ticking);
    out.gain.setTargetAtTime(0, ctx.currentTime, 0.12);
    setTimeout(function () { quiet(function () { out.disconnect(); }); }, 900); // 先に並べた音ごと、消す
  }
  function follow() {
    if (!ctx || broken) return;
    var name = mode === 'all' ? wanted : null;
    if (player ? player.name === name : !name) return;
    quiet(function () {
      stop();
      if (!name) return;
      player = { name: name, song: SONGS[name], out: gainTo(bus.bgm, 1), step: 0, at: ctx.currentTime + 0.25 };
      fill();
    });
  }

  // ---- 鳴らせるようにする ----

  function open() {
    var Context = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Context) { broken = true; return; }
    try { ctx = new Context(); } catch (e) { broken = true; return; }
    var limit = ctx.createDynamicsCompressor(); // 重なっても割れないように
    limit.connect(ctx.destination);
    bus.master = gainTo(limit, LEVEL.master);
    bus.se = gainTo(bus.master, LEVEL.se);
    bus.bgm = gainTo(bus.master, LEVEL.bgm);
  }
  // 人が押すたびに呼ぶ：はじめて押したときに用意し、止められていたら（電話、裏に回ったあとなど）また始める
  function wake() {
    if (broken || mode === 'off') return;
    quiet(function () { asMedia(true); });
    quiet(function () {
      if (ctx && stuck()) drop();
      if (!ctx) open();
      if (!ctx || ctx.state === 'running') return;
      resume();
      var src = ctx.createBufferSource(); // 押したその場で、無音を1つ鳴らす（iPhone で、音の出口を開けるため）
      src.buffer = ctx.createBuffer(1, 1, 22050);
      src.connect(ctx.destination);
      src.start(0);
    });
    follow();
  }
  // iPhone の消音のスイッチは、ふつうの Web Audio を黙らせる。音楽と同じ扱い（playback）にすると鳴る。
  // この指定がない古い iPhone と、指定が効かない枠の中（試遊ページなど。入れても auto のまま）では、無音の音声を流しておくと、同じ扱いになる
  var still = null; // 無音の音声
  function asMedia(on) {
    var nav = globalThis.navigator;
    if (!nav) return;
    var session = nav.audioSession;
    if (session) {
      var type = on ? 'playback' : 'auto';
      try { if (session.type !== type) session.type = type; } catch (e) { /* 効かなければ、下の方法で */ }
      if (on && session.type === type) return;
    }
    if (!on) { if (still) still.pause(); return; }
    var phone = /iP(hone|ad|od)/.test(nav.userAgent || '') || (/Mac/.test(nav.userAgent || '') && nav.maxTouchPoints > 1);
    if (!phone) return;
    if (!still) {
      still = document.createElement('audio');
      still.loop = true;
      still.src = 'data:audio/wav;base64,' + globalThis.btoa(String.fromCharCode.apply(null, silence()));
    }
    if (still.paused === false) return;
    var going = still.play();
    if (going && going.catch) going.catch(function (e) {
      // 枠の決まりで data: が使えないときは、次に押したとき、blob: で試す
      if (e && e.name === 'NotSupportedError' && /^data:/.test(still.src) && globalThis.URL && globalThis.Blob) still.src = globalThis.URL.createObjectURL(new globalThis.Blob([new Uint8Array(silence())], { type: 'audio/wav' }));
    });
  }
  // 0.5秒の無音（WAV。8000Hz・8ビット・4000個）
  function silence() {
    var bytes = [82, 73, 70, 70, 196, 15, 0, 0, 87, 65, 86, 69, 102, 109, 116, 32, 16, 0, 0, 0, 1, 0, 1, 0, 64, 31, 0, 0, 64, 31, 0, 0, 1, 0, 8, 0, 100, 97, 116, 97, 160, 15, 0, 0];
    while (bytes.length < 4044) bytes.push(128);
    return bytes;
  }
  // 「鳴っている」と言いながら、時計が進んでいない（裏から戻ったあとなどに、iPhone で起きる）→ 作り直す
  var seen = null; // 前に押したとき：{ at: 時刻, clock: 音の時計 }
  function stuck() {
    var now = performance.now();
    var was = seen;
    if (was && now - was.at < 500) return false;
    seen = { at: now, clock: ctx.currentTime, state: ctx.state };
    return !!was && was.state === 'running' && ctx.state === 'running' && was.clock === ctx.currentTime;
  }
  function drop() {
    var old = ctx;
    clearTimeout(ticking);
    ctx = null;
    player = null;
    spinning = null;
    hiss = null;
    seen = null;
    var going = old.close && old.close();
    if (going && going.catch) going.catch(function () { /* もう使わない */ });
  }
  function resume() {
    var going = ctx.resume();
    if (going && going.catch) going.catch(function () { /* 次に押したときに、また試す */ });
  }
  function hold() {
    var going = ctx.suspend();
    if (going && going.catch) going.catch(function () { /* 止められなくても、続ける */ });
  }

  var sound = {
    names: Object.keys(SE), songs: Object.keys(SONGS),
    mode: function () { return mode; },
    usable: function () { return !broken; },
    play: function (name, value) {
      if (!ctx || broken || mode === 'off' || document.hidden) return;
      quiet(function () {
        var out = bus.se;
        if (name !== 'tap') sound.hush();
        if (name === 'spin') out = spinning = gainTo(bus.se, 1);
        SE[name](out, ctx.currentTime + 0.01, value);
        if (!DUCK[name]) return;
        var g = bus.bgm.gain;
        g.cancelScheduledValues(ctx.currentTime);
        g.setTargetAtTime(LEVEL.bgm * 0.25, ctx.currentTime, 0.04);
        g.setTargetAtTime(LEVEL.bgm, ctx.currentTime + DUCK[name], 0.3);
      });
    },
    // 回る音の残りを止める（先に並べてあるので、飛ばしたときに要る）
    hush: function () {
      if (!spinning) return;
      var out = spinning;
      spinning = null;
      quiet(function () { out.gain.setTargetAtTime(0, ctx.currentTime, 0.02); });
      setTimeout(function () { quiet(function () { out.disconnect(); }); }, 300);
    },
    scene: function (name) { wanted = name; follow(); },
    next: function () {
      mode = MODES[(MODES.indexOf(mode) + 1) % MODES.length];
      if (!(Dopa.ui.params && Dopa.ui.params.guarded)) try { globalThis.localStorage.setItem(KEY, mode); } catch (e) { /* 書けない端末では、開いている間だけ */ }
      follow();
      if (mode === 'off') quiet(function () { asMedia(false); if (ctx) hold(); });
      wake();
      return mode;
    },
  };
  Dopa.simple.sound = sound;

  if (globalThis.addEventListener) {
    ['touchend', 'click', 'keydown'].forEach(function (type) {
      globalThis.addEventListener(type, function (event) { if (event.isTrusted) wake(); }, true);
    });
  }
  // 裏に回ったら止める。戻ったら続ける（端末が許さなければ、次に押したとき）
  document.addEventListener('visibilitychange', function () {
    if (!ctx || broken) return;
    quiet(function () {
      seen = null;
      if (document.hidden) { hold(); asMedia(false); } else if (mode !== 'off') { asMedia(true); resume(); }
    });
  });
})();
