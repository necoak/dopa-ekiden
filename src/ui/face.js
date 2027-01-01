// 部員の顔（自作のSVG）。見た目（色・線）は src/styles/face.css。
// 部品の key は、エンジンの view の face（docs/api.md 11.8節。一覧は Dopa.profiles.parts）。ここは、key ごとの形だけを持つ。
// 64×64 の紙に、下から順に重ねる：後ろの髪 → 首とユニフォーム → 耳と顔 → 目・口 → 髪 → 眉 → そのほか
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;

  function path(cls, d) {
    return ['path', { class: cls, d: d }];
  }
  function oval(cls, cx, cy, rx, ry) {
    return ['ellipse', { class: cls, cx: cx, cy: cy, rx: rx, ry: ry || rx }];
  }
  // 左右に同じ形（目・眉・耳など）：left と、まん中（x = 32）で折り返したもの → 部品の配列。
  // 折り返せるように、左右のある線は M・L・C・Q・Z（どれも大文字。数は x と y の組）だけで書く
  function flip(x) { return Math.round((64 - x) * 10) / 10; }
  function both(left) {
    var a = left[1];
    if (!a.d) return [left, oval(a.class, flip(a.cx), a.cy, a.rx, a.ry)];
    return [path(a.class, a.d + a.d.replace(/([\d.]+) ([\d.]+)/g, function (_, x, y) { return flip(x) + ' ' + y; }))];
  }

  // 髪：back は顔の後ろ、front は顔の前。side は刈り上げの所（うすい色）
  var HAIR = {
    short: { front: 'M15 32C11 16 19 7 32 7C45 7 53 16 49 32L46.5 32C47 27 45.5 23 42.5 20.5C36 25 27 25 21.5 21.5C18.5 24 17 27 17.5 32Z' },
    buzz: { side: 'M16.3 28C14.5 16 22 11 32 11C42 11 49.5 16 47.7 28C46 22 42 18.5 32 18.5C22 18.5 18 22 16.3 28Z' },
    spiky: { front: 'M15 33L8.5 25L14 22.5L8.5 14L17.5 14L18 5L27 9.5L33 1.5L38 8.5L47.5 5L47 13.5L55.5 14.5L50.5 22.5L55.5 26L49 33L46.5 32L44.5 23L40 27.5L35.5 21.5L30 28L25.5 21.5L20 27L17.5 32Z' },
    mash: { front: 'M14.5 32.5C8 16 19 6 32 6C45 6 56 16 49.5 32.5C48.3 33.8 47 33 46.7 31L46 27.5C38 30.3 26 30.3 18 27.5L17.3 31C17 33 15.7 33.8 14.5 32.5Z', shine: 'M21 16.5C25 13 32 12 38 13.2' },
    center: { front: 'M12.5 39C7.5 18 18 6.5 32 6.5C46 6.5 56.5 18 51.5 39C48.5 38 47 36 46.5 32C43 29 36 23 32 14.5C28 23 21 29 17.5 32C17 36 15.5 38 12.5 39Z' },
    side: { front: 'M15 32C10 17 18 7 31 7C46 5 54 16 49 32L46.5 32C47 26 45 23 42.5 21C36 23.5 28 21 22.5 14.5C23.5 21 21 25 17.5 27.5Z', shine: 'M22.5 14.5C22 12 22.5 10 23.5 8.5' },
    curly: { front: 'M14.5 33C9 33.5 6 28 9.5 24C5 20 8 13 13 13.5C13 7.5 20 4.5 24 7.5C27 2.5 36 2.5 39.5 7C44.5 4.5 51 8 50.5 13.5C56 13.5 58.5 20 54.5 24C58 28 55 33.5 49.5 33C46 33 45 29 46 26C42 28 38.5 26.5 37.5 23.5C35 27 29 27 26.5 23.5C25 26.5 21.5 28 18 26C19 29 18 33 14.5 33Z' },
    knot: { back: 'M32 12C23 12 23 1 32 1C41 1 41 12 32 12Z', side: 'M16.3 29C14.5 17 22 11 32 11C42 11 49.5 17 47.7 29C46 22 42 18 32 18C22 18 18 22 16.3 29Z', front: 'M20 21C19 12 25 8.5 32 8.5C39 8.5 45 12 44 21C41 18 37 16.8 32 16.8C27 16.8 23 18 20 21Z' },
    tail: { back: 'M40 42C48 42 54 45 55 51C56 56 53 60 55 64C49 64 45 60 45 55C45 51 43 49 39 48Z', front: 'M15 32C10.5 16 19 7 32 7C45 7 53.5 16 49 32L46.5 32C47 25 43 19.5 37 18.5C38 21.5 36.5 25 33.5 27.5C33.5 23 30.5 19 27 17.5C22 20 18 25 17.5 32Z' },
    messy: { front: 'M15 33C9.5 33 8 28 11.5 26C6.5 25 6.5 18.5 11.5 18C13 11 19 7 27.5 7C29 3.5 34 .5 39.5 2C37 3.5 36 5.5 36.5 7.5C43 8 48 11 50 15.5C53.5 13.5 57.5 15 58.5 18.5C55 18 53 19.5 52 22C53 26 52 30 49 33L46.5 32C47.5 27 45.5 23 41 21.5C40 25 35 27 30.5 26.5L31 22C28 26 23 26.5 19 25.5C17.5 27 17.3 30 17.5 32Z' },
    swept: { front: 'M15.5 31C8.5 16 14.5 4 28 3.5C36 -.5 52 2.5 54 11.5C55 17 52 25 48.5 31C48 24 45 19.5 40 18.5C32 21.5 22 19.5 19.5 21C17.5 23 16.5 27 15.5 31Z', shine: 'M24 13C31 14.5 40 13.5 46 9.5' },
    mohawk: { side: 'M16.3 29C14.5 17 22 12 32 12C42 12 49.5 17 47.7 29C46 22 42 19 32 19C22 19 18 22 16.3 29Z', front: 'M21 21C18.5 11 24 2 33 1.5C41 2 45.5 10 43 21C39.5 18.5 36.5 23 32 23C27.5 23 24.5 18.5 21 21Z' },
  };

  // 左の目・眉。右は折り返し。目のまん中は (24.5, 35)
  var EYE = {
    round: [oval('ink', 24.5, 35, 2.5, 3.4)],
    bright: [oval('ink', 24.5, 35, 3.3, 4.2), path('glint', 'M25.3 33L25.4 33.3')],
    keen: [path('ink', 'M20.5 32.5L28.5 34.3C28.3 37.6 26.7 38.8 24.8 38.6C22.6 38.3 21 36 20.5 32.5Z')],
    sleepy: [path('ink', 'M20.8 35L28.2 35C28 38 26.5 39 24.5 39C22.5 39 21 38 20.8 35Z'), path('line', 'M20 34.7L29 34.7')],
    happy: [path('line', 'M20.5 36.5C22 32.3 27 32.3 28.5 36.5')],
    droop: [oval('ink', 24.8, 35.4, 2.5, 3.2), path('line', 'M28.3 31.8C25 31 22 32.2 20.3 35.3')],
  };
  var BROW = {
    flat: 'M20.5 28.5L27.5 28.5',
    arch: 'M20 29C22 26.4 25.5 26.2 28 27.6',
    keen: 'M20.3 26.8L28 29.3',
    soft: 'M20 29.6C22 28.7 25 27.2 27.5 27',
    thick: 'M20 28.6C22 27.2 25 27.2 27.8 28.2',
  };
  var MOUTH = {
    smile: [path('line', 'M27.5 42.5C29.5 45.3 34.5 45.3 36.5 42.5')],
    open: [path('tongue', 'M26.8 41.8C29 42.6 35 42.6 37.2 41.8C37 48.2 27 48.2 26.8 41.8Z')],
    flat: [path('line', 'M29 43.5L35 43.5')],
    smirk: [path('line', 'M28 44C31.5 45 35 44.2 37.5 41.3')],
    cat: [path('line', 'M26.8 42.3C27.5 45 31.3 45 32 42.5C32.7 45 36.5 45 37.2 42.3')],
    fang: [path('tongue', 'M26.8 41.8C29 42.6 35 42.6 37.2 41.8C36.5 46.5 27.5 46.5 26.8 41.8Z'), path('white', 'M28.5 42.2L31.3 42.5L29.7 45Z')],
  };
  // front は、髪より前
  var EXTRA = {
    none: {},
    square: { front: [path('glass', 'M18.5 30.5L29.5 30.5L28.5 40L19.5 40ZM45.5 30.5L34.5 30.5L35.5 40L44.5 40ZM29.3 33Q32 31.5 34.7 33')] },
    circle: { front: [path('glass', 'M18 35.3A6 6 0 1 0 30 35.3A6 6 0 1 0 18 35.3ZM34 35.3A6 6 0 1 0 46 35.3A6 6 0 1 0 34 35.3ZM29.8 34Q32 32.3 34.2 34')] },
    mole: { skin: [oval('ink', 39.5, 41.5, 1.1)] },
    freckles: { skin: both(path('freckle', 'M20.5 40.5L20.6 40.5M23 42L23.1 42M25.5 40.5L25.6 40.5')) },
    sweat: { front: [path('drop', 'M51.5 20C54.5 24 56 26 56 28.3C56 33.3 48.3 33.3 48.3 28.3C48.3 26 49.5 24 51.5 20Z')] },
    plaster: { skin: [path('tape', 'M38 41.5L45 38.2L46.2 40.9L39.2 44.2Z')] },
    band: { front: [path('band', 'M14.6 25.5C24 20 40 20 49.4 25.5L49 30C39 24.8 25 24.8 15 30Z')] },
    nose: { skin: [path('tape', 'M28 37.8L36 37.8L36 40.8L28 40.8Z')] },
  };

  var SHIRT = [
    path('neck', 'M26.5 44L37.5 44L38 55L26 55Z'),
    path('shirt', 'M8 65C8 57 14 53.5 25.5 51.5C27.5 57 36.5 57 38.5 51.5C50 53.5 56 57 56 65Z'),
  ];
  var SASH = path('cross', 'M17.5 53.3L25 51.6C29 57 37 61.5 46 65L31.5 65C25 62 20 58 17.5 53.3Z');
  var HEAD = both(path('skin', 'M20 31C13 28.5 11.5 38 20 38.5Z')).concat(
    [path('skin', 'M16.5 29C15.5 13 48.5 13 47.5 29C48 42 41 50 32 50C23 50 16 42 16.5 29Z')],
    both(path('cheek', 'M20 41L22 41'))
  );
  var FAR = '0 0 64 64';
  var NEAR = '5 1 54 54'; // 小さいときは、顔に寄る
  var SMALL = 40; // これより小さい（px）と、小さいときの見せ方

  // 顔の絵。face：view の face。size：幅と高さ（px）。
  // sash：襷の色の key。渡すと、襷をかけている。省くと、襷なし（まだ入部していない候補など）
  ui.face = function (face, size, sash) {
    var hair = HAIR[face.hair];
    var extra = EXTRA[face.extra];
    var layers = [].concat(
      hair.back ? [path('hair', hair.back)] : [], SHIRT, sash ? [SASH] : [], HEAD, extra.skin || [],
      EYE[face.eye].reduce(function (list, p) { return list.concat(both(p)); }, []), MOUTH[face.mouth],
      hair.side ? [path('cut', hair.side)] : [], hair.front ? [path('hair', hair.front)] : [], hair.shine ? [path('shine', hair.shine)] : [],
      both(path(face.brow === 'thick' ? 'bold' : 'brow', BROW[face.brow])), extra.front || []
    );
    return ui.el('span', { class: 'face-pic', 'data-hair': face.hair, 'data-color': face.color, 'data-small': size < SMALL, 'data-sash': sash || null, 'aria-hidden': 'true', style: '--face: ' + size + 'px' }, [
      ui.svg(['svg', { viewBox: size < SMALL ? NEAR : FAR }, layers]),
    ]);
  };
})();
