'use strict';
// 部員の顔と、趣味などのプロフィール（docs/api.md 11.8節）。Dopa.profiles。
//
// seed と部員の id だけで決まる。素質・見立て・型・能力・学年は受け取らない（だから、ここから漏れない）。
// どの数にも効かない。state にも保存にも入れない。
//
// 文を足すときの決まり（tests/engine/profiles.test.js が、形だけを確かめる。中身は人が読む）：
// - 実在の作品名・人物名・商品名・店の名・催しの名・キャラクターの名を書かない（登録商標の呼び名も。「プラモ」「カプセルトイ」のように言いかえる）
// - 好きなことを、好きなまま書く。人をばかにしない。性的なもの・未成年に関わるもの・酒やたばこ・賭け事は書かない
// - 強さ・故障・天候・順位にふれない（本当の数とくいちがうため）。どの2つを並べてもおかしくないように書く
// - 候補のうちに読んでも、4年生で読んでも、おかしくないように書く

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const profiles = {};

  // 顔の部品の key。絵は src/ui/face.js が持つ
  profiles.parts = {
    hair: ['short', 'buzz', 'spiky', 'mash', 'center', 'side', 'curly', 'knot', 'tail', 'messy', 'swept', 'mohawk'],
    color: ['black', 'cocoa', 'copper', 'gold', 'moss', 'navy'],
    brow: ['flat', 'arch', 'keen', 'soft', 'thick'],
    eye: ['round', 'bright', 'keen', 'sleepy', 'happy', 'droop'],
    mouth: ['smile', 'open', 'flat', 'smirk', 'cat', 'fang'],
    extra: ['none', 'square', 'circle', 'mole', 'freckles', 'sweat', 'plaster', 'band', 'nose'],
  };

  // 趣味：仲間の key → 文。最初の「。」までが、何が好きか。1人の2つは、べつの仲間から引く（似たものが並ばない）
  profiles.hobbies = {
    story: [
      'アニメ。最終回のあとは3日しんみりする',
      '美少女アニメ。作画の話なら3時間いける',
      '深夜アニメの実況。朝練の前の日は録画で',
      'ラノベ。合宿の荷物の半分は本',
      '異世界もの。転生しても走ると決めている',
      'マンガ。部室の本棚の3分の2は自分の',
      '特撮。変身ポーズの練習もまじめにやる',
      '声優ラジオ。ジョグのお供は毎回これ',
      'アニソン。最後の1キロは頭の中でサビ',
      'アニメの聖地めぐり。気づけば30キロ走っている',
    ],
    otaku: [
      '推し活。くつひもは推しの色',
      'フィギュア集め。ほこりは毎週はらう',
      '同人誌集め。即売会の行列も準備運動',
      'イラスト。部員全員の似顔絵がたまっていく',
      '衣装づくり。ほつれた襷も縫ってくれる',
      '歌声ソフトで曲づくり。勝手に応援歌を3曲書いた',
      '配信を見る。ストレッチの1時間がちょうどいい',
      'ご当地キャラ。会ったら必ず握手する',
      'カプセルトイ。同じのが4つ並んでいる',
    ],
    game: [
      'ゲーム。1日1時間の約束は守っている',
      '音ゲー。歩幅まで曲に合わせてしまう',
      'レトロゲーム。説明書から読む派',
      'RPG。最初の村から、なかなか出ない',
      'ボードゲーム。合宿の夜の主催者',
      '将棋。負けるとすぐ「もう一局」',
      '立体パズル。バスが着くまでに全部の面がそろう',
      'クイズ。寝言で早押しをしたことがある',
    ],
    food: [
      'ラーメンめぐり。行きも帰りも走って行く',
      '料理。当番の日は、みんなの帰りが早い',
      'コーヒー。豆をひく音で人が集まる',
      'パン屋めぐり。ジョグの道はパン屋で決める',
      'お菓子作り。計るのは、いつも1グラム単位',
    ],
    relax: [
      'サウナ。水風呂の入り方にうるさい',
      '銭湯めぐり。壁の絵を語らせると長い',
      '昼寝。どこでも3秒で寝られる',
      '筋トレ。腕の太さは駅伝に関係ないと知っている',
      'カラオケ。採点より気持ち',
      'ダンス。ゴールの決めポーズを考えている',
    ],
    out: [
      '釣り。待つのは少しも苦にならない',
      'キャンプ。火おこしの役はゆずらない',
      '自転車。走らない日も脚を回している',
      '天体観測。合宿の夜は望遠鏡をかつぐ',
      '写真。朝のジョグはカメラつき',
      '城めぐり。石垣を見ると坂を思い出す',
    ],
    ride: [
      '鉄道。時刻表を読むだけで旅ができる',
      '路線バス。終点まで乗って、走って帰る',
      '地図を読む。等高線を見ると脚がうずく',
    ],
    nature: [
      '猫。近所の猫の名前を全部言える',
      '植物。サボテンに名前をつけた',
      'メダカ。合宿の前は世話係を探し回る',
      '野鳥。ジョグの途中で急に止まる',
      '石拾い。ポケットがいつも重い',
    ],
    make: [
      'プラモ。ランナーと聞くと、部品の枠を思う',
      '古着。1枚ずつ、買った日の話がある',
      'ギター。弾ける曲は、まだ2つ',
      '文房具。練習日誌のペンが8色ある',
      '書道。「駅」の字だけ、妙にうまい',
      '落語。走りながら一席おぼえる',
      '手品。襷を消して怒られたことがある',
      '俳句。タイムより先に季語を考える',
    ],
    jog: [
      'しりとりをしながらのジョグ。「る」で攻めてくる',
      '神社めぐりのジョグ。お守りが増えすぎた',
      '単語帳をめくりながらの散歩。結局10キロ歩く',
    ],
  };

  profiles.foods = [
    '2日目のカレー', '卵かけごはん', '梅のおにぎり', 'からあげ', 'みそラーメン', '肉じゃが',
    '冷やし中華', '豚汁', 'チーズ入りハンバーグ', '焼きそばパン', 'メロンパン', 'バナナ',
    'かためのプリン', 'いちご大福', '焼き餃子', 'さばの塩焼き', '親子丼', 'オムライス',
    'きつねうどん', '明太子ごはん', '冷ややっこ', '納豆巻き', 'ポテトサラダ', '冬のみかん',
    '焼きいも', '半熟卵のチャーハン', 'クリームシチュー', 'たこ焼き', 'バニラアイス', '鉄板のナポリタン',
  ];

  profiles.phrases = [
    'あと1本、いけます', 'とりあえず走ろう', 'それ、1キロ何分？', 'おなかすいた', '靴ひも、よし',
    '大丈夫、たぶん', 'まあ、なんとかなる', '寝て起きたら考えます', 'ちょっとそこまで10キロ', '5分前には着いてます',
    'いただきますが先', '負けず嫌いなんで', '語ると長いですよ', 'ここだけの話ですけど', '水、飲みました？',
    'ストレッチは裏切らない', '理屈はあとで', 'それもまた駅伝', '言ってみただけです', 'じゃんけんなら負けません',
    'お先にどうぞ', 'ひとまず深呼吸', '完全に理解した', '語彙がなくなりました', 'むしろ、ありですね',
    'そこ、段差あります', 'ジャージが正装です', '本気は朝ごはんのあと', 'ふつうにうれしいです', 'えっ、もう集合？',
  ];

  const hobbyList = Object.entries(profiles.hobbies).flatMap(([group, texts]) => texts.map((text) => ({ group, text })));

  // 契約ごとの並び（seed だけで決まる。同じ seed で何度も呼ばれるので、直前のものを覚えておく）。
  // 部員の通し番号の順に使うので、番号の近い人どうし（同じ部にいる人と候補）は、同じものにならない
  let last = { seed: null };
  function decksOf(seed) {
    if (last.seed === seed) return last;
    const { hair, color } = profiles.parts;
    const looks = Dopa.rng.stream(seed, 'face');
    const words = Dopa.rng.stream(seed, 'profile');
    last = {
      seed,
      hairs: looks.shuffle(hair),
      colors: looks.shuffle(color),
      turns: looks.shuffle(color.map((_, i) => i)),
      hobbies: words.shuffle(hobbyList),
      foods: words.shuffle(profiles.foods),
      phrases: words.shuffle(profiles.phrases),
    };
    return last;
  }
  const at = (list, i) => list[i % list.length];

  // 顔 { hair, color, brow, eye, mouth, extra }（どれも key）。
  // 髪型は12人で一巡りし、一巡りごとに髪の色がずれる（72通りを使い切るまで、髪型と色の両方が同じ人は出ない）
  profiles.face = function (seed, id) {
    const { hairs, colors, turns } = decksOf(seed);
    const { brow, eye, mouth, extra } = profiles.parts;
    const i = Dopa.member.serialOf(id) - 1;
    const rng = Dopa.rng.stream(seed, 'face', id);
    return {
      hair: at(hairs, i),
      color: at(colors, (i % hairs.length) + at(turns, Math.floor(i / hairs.length))),
      brow: rng.pick(brow),
      eye: rng.pick(eye),
      mouth: rng.pick(mouth),
      extra: rng.pick(extra),
    };
  };

  // プロフィール { hobbies: [文, 文], food, phrase }。1つ目の趣味は、同じ部のだれとも重ならない
  profiles.of = function (seed, id) {
    const decks = decksOf(seed);
    const i = Dopa.member.serialOf(id) - 1;
    const first = at(decks.hobbies, i);
    const second = Dopa.rng.stream(seed, 'profile', id).pick(hobbyList.filter((h) => h.group !== first.group));
    return { hobbies: [first.text, second.text], food: at(decks.foods, i), phrase: at(decks.phrases, i) };
  };

  Dopa.profiles = profiles;
})(typeof globalThis !== 'undefined' ? globalThis : this);
