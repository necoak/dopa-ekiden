'use strict';
// 名前の一覧（企画書3節「名前」、6節「ライバル15校」、9節「権利」）。
// 実在の名前と重ならないかの最後の判断は、qa が一覧を目で見て行う。ここは、あとから足したときの歯止め。

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');

const Dopa = loadEngineFast();
const names = structuredClone({
  surnames: Dopa.names.surnames, givenNames: Dopa.names.givenNames, rivals: Dopa.names.rivals, schools: Dopa.names.schools,
});
const length = (s) => Array.from(s).length;

// 駅伝・長距離・マラソンの選手や指導者に多い姓。この姓を一覧に入れなければ、どの名と組んでも、その人の姓名にならない
const RUNNER_SURNAMES = `
九鬼 鏑木 苅部 為末 山縣 桐生 末續 朝原 塚原 高平 飯塚 多田 泉谷 村竹 橋岡 北口 室伏 江里口 藤光 小池 坂井 柳田 豊田 安部 黒川 戸邉 醍醐
柏原 今井 神野 大迫 設楽 服部 中村 鈴木 佐藤 竹澤 渡辺 渡邉 瀬古 相澤 田澤 吉居 三浦 黒田 若林 伊藤 川内 高岡 野口 高橋 有森 田中
大八木 酒井 原 藤原 山本 井上 太田 近藤 岸本 湯浅 飯田 小野田 森田 吉田 一色 久保田 下田 秋山 田村 橋詰 梶谷 梶原 中山 窪田 村山
大塚 其田 工藤 片西 山野 花尾 篠原 帰山 山川 桑田 円 鍵山 安原 唐澤 石原 塩澤 名取 松崎 長田 市村 小松 花岡 溝口 駒田 阿部 中野
吉中 堀尾 舟津 畝 島田 上野 高林 徳本 諏訪 松宮 油谷 国近 尾方 佐々木 藤田 犬伏 宗 谷口 森下 松野 西村 早田 小島 君原 円谷 寺沢
重松 宇佐美 喜多 児玉 新宅 米重 金井 花田 櫛部 武井 小林 三代 岩水 松下 中川 塩川 伊達 揖斐 内田 北村 大西 小野 深津 宇賀地 星
油布 撹上 千葉 早川 高見 出岐 小椋 山田 矢沢 平賀 三田 八木 猪俣 志方 武田 高田 井戸 永山 安井 千明 半澤 鎌田 井川 石塚 山口
宮岡 伊福 宇野 田口 口町 堀 小笹 西山 吉川 今西 定方 宮下 前田 松山 石田 梅崎 奥山 九嶋 清野 緒方 村上 的場 塩尻 橋本 難波 野村
石井 浅井 村尾 寺田 土方 浦野 青木 藤木 臼井 中西 平林 伊地知 上原 嘉数 高山 米満 嶋津 葛西 福田 三上 石津 榎木 小野寺 濱野 小暮
石丸 黒木 若狭 藤川 川崎 村井 安藤 貞永 林 竹石 岩見 神林 新村 湯原 横田 池田 中倉 西久保 目片 宮坂 関口 山内 倉本 塩出 鳥井
宇田川 荒巻 平松 小原 折田 館澤 鬼塚 阪口 川端 春日 湊谷 羽生 郡司 西川 西田 川上 佐伯 本間 竹村 兵藤 檜垣 町澤 竹内 苗村 三須
千守 園木 居田 浦田 溜池 白川 柴田 岡田 菊地 菊池 松村 雲井 西岡 菅原 砂岡 斎藤 坪田 坂東 増田 土井 坪井 松本 河田 細迫 宗像
松永 清水 後藤田 中谷 馬場 二岡 堀合 伊勢 山下 加藤 神戸 伊東 白鳥 金子 青柿 鎧坂 大六野 有村 横手 木村 籔下 坂口 手嶋 櫛田 富田
小澤 漆畑 尾崎 大湊 平田 横井 遠藤 小森 鳥飼 谷村 細谷 新井 日高 福島 楠岡 藤本 矢野 本田 小町 城越 大内 山崎 大野 越川 荻野
西方 川口 巻田 宮本 新妻 真船 山谷 丹所 菅野 白井 楠木 市田 大久保 倉田 小田 上田 田代 上村 市谷 永戸 砂川 橘田 平 柳 永田 車田
真柄 小指 宍倉 菖蒲 日野 和田 堀端 北島 石川 山岸 岡本 園田 木滑 中本 作田 聞谷 赤崎 星岳 河合 古賀 市山 砂田 楠 河村 荒井 飯澤
土佐 渋井 福士 弘山 赤羽 新谷 一山 松田 廣中 五島 加世田 細田 鍋島 木崎 浅利 市橋 大南 坂本 藤永 岩出 谷川 小鴨 朝比奈 志水
真木 安部 人見 阿久津 保科 仁科 小早川 早瀬 小田切 城戸 真鍋 加納 金栗 桐生 山縣 末續 朝原 為末 室伏`.trim().split(/\s+/);

test('部員の姓と名：3文字まで、一覧の中に重なりがなく、名簿として十分な数がある', () => {
  for (const [label, list] of [['姓', names.surnames], ['名', names.givenNames]]) {
    assert.deepEqual(list.filter((s) => length(s) < 1 || length(s) > 3 || /\s/.test(s)), [], `${label}の長さ`);
    assert.equal(new Set(list).size, list.length, `${label}の重なり`);
    assert.ok(list.length >= 100, `${label}が ${list.length} しかない`);
  }
});

test('部員の姓に、駅伝・長距離の有名な選手の姓がない', () => {
  assert.deepEqual(names.surnames.filter((s) => RUNNER_SURNAMES.includes(s)), []);
});

test('部員の姓は120。作品の登場人物や実在の学校を思わせるので替えた姓が、戻っていない', () => {
  assert.equal(names.surnames.length, 120);
  assert.deepEqual(['有栖川', '来栖', '久我山'].filter((s) => names.surnames.includes(s)), []);
});

// 既存の作品のよく知られた登場人物や有名な実在の人と、同じ姓名（読みが同じものも）になる組み合わせ。
// 担当の知識で挙げたもの。姓か名のどちらかを一覧に入れなければ、出ない（D-028）
const KNOWN_PEOPLE = {
  黛: '千尋', 氷室: '竜也', 朝霧: '竜也 海斗', 芹沢: '竜也', 柊: '司 一颯 伊吹', 伏見: '司',
  瀬名: '新 新太', 加賀美: '新 新太 隼人', 天童: '新 新太', 風間: '仁 迅 千景', 東雲: '秋人 総一郎', 南雲: '慶一郎',
  秋月: '凌 諒', 鳴沢: '凌 諒', 速水: '凌 諒 奏', 天宮: '凌 諒 空良', 雨宮: '空良', 真壁: '和樹 隼', 蓮見: '拓真 慧斗',
  葛城: '巧 拓海 拓己', 西条: '巧 拓海 拓己', 茅野: '楓', 財前: '光流 碧 蒼', 雪村: '碧 蒼', 藤堂: '碧 蒼',
  緑川: '光流 隼', 伊集院: '光流 隼人 怜', 鏑木: '虎鉄', 龍崎: '薫', 土門: '薫', 桜庭: '薫 和樹 晴人 陽翔 遥人',
  綾瀬: '千早', 天城: '海斗 快斗 晴人 陽翔 遥人', 結城: '晴', 千歳: '千里 朔', 霜月: '隼', 冴島: '泰我',
  草薙: '直哉 尚弥 匡', 葉山: '隼人 虎太郎', 近衛: '昴', 七瀬: '理久', 磯貝: '祐真', 榊: '亮介', 早乙女: '勇希',
};
// 2026-12-23 の一斉点検で挙がった組（D-029）。姓を替えて消した
const AUDITED_PEOPLE = {
  帆足: '万里', 鏑木: '楓', 諸星: '暖', 芹沢: '友也', 柚木: '司 周', 桐島: '陽翔 晴人 遥人 海斗 快斗', 霧島: '海斗 快斗 陽翔 晴人 遥人',
  舟越: '英治', 鷹取: '迅', 榊: '夏樹', 神楽: '怜', 氷室: '伊月', 雨宮: '柾', 真壁: '仁', 郷田: '仁', 財前: '暁', 藤堂: '尚弥 直哉 志音',
  浜名: '千尋', 鳴海: '昌平', 萩尾: '望', 九鬼: '巧', 沢渡: '朔', 二階堂: '進', 新堂: '冬樹', 犬飼: '武蔵 友也', 御子柴: '岳人',
  桃井: '望 進', 加賀美: '泰我', 近衛: '奏多', 西園寺: '右京 奏多', 天童: '海里', 衣笠: '奨吾', 九条: '壮真 颯真', 霜月: '海里', 生駒: '仁', 早乙女: '怜',
};

test('既存の作品の登場人物や有名な実在の人と同じ姓名になる組み合わせが、一覧から出ない', () => {
  const hits = [...Object.entries(KNOWN_PEOPLE), ...Object.entries(AUDITED_PEOPLE)].filter(([s]) => names.surnames.includes(s))
    .flatMap(([s, list]) => list.split(' ').filter((g) => names.givenNames.includes(g)).map((g) => `${s} ${g}`));
  assert.deepEqual(hits, []);
});

test('部員の名も120。T-505 で替えた姓と名が、戻っていない', () => {
  assert.equal(names.givenNames.length, 120);
  const surnames = '黛 桜庭 天城 朝霧 葉山 伏見 風間 東雲 速水 蓮見 葛城 西条 茅野 結城 千歳 冴島 草薙 七瀬 磯貝 柊 伊集院'.split(' ').concat(Object.keys(AUDITED_PEOPLE));
  const givenNames = '新 隼 碧 蒼 薫 凌 諒 昴 竜也 新太 隼人 光流 和樹 空良 虎鉄 千早 亮介 勇希 慶一郎'.split(' ');
  assert.deepEqual(surnames.filter((s) => names.surnames.includes(s)), []);
  assert.deepEqual(givenNames.filter((s) => names.givenNames.includes(s)), []);
});

test('部員の名に「大」がない（○○大 が大学の略称に見えるため）', () => {
  assert.deepEqual(names.givenNames.filter((s) => s.includes('大')), []);
});

test('ライバルは config の数（15校）、おまかせの大学は12。「〜大学」で8文字まで、どれも重ならない', () => {
  assert.equal(names.rivals.length, 15);
  assert.equal(names.rivals.length, Dopa.config.race.rivals.count);
  assert.equal(names.schools.length, 12);
  const all = [...names.rivals, ...names.schools];
  assert.equal(new Set(all).size, all.length);
  assert.deepEqual(all.filter((s) => !s.endsWith('大学') || length(s) > Dopa.config.school.nameMaxLength), []);
});

test('姓と名のすべての組み合わせと校名が、禁止語（tools/check-words.mjs）に当たらない', async () => {
  const { FORBIDDEN } = await import(pathToFileURL(path.join(ROOT, 'tools', 'check-words.mjs')).href);
  const patterns = FORBIDDEN.flatMap((g) => g.words.map((w) => new RegExp(w.pattern, 'iu')));
  const texts = [...names.rivals, ...names.schools];
  for (const s of names.surnames) for (const g of names.givenNames) texts.push(`${s} ${g}`, `${s}${g}`);
  const joined = texts.join('\n').normalize('NFKC');
  // まとめて当てて、当たったときだけ、どの名前かを探す
  const hits = patterns.filter((re) => re.test(joined)).map((re) => [re.source, texts.filter((t) => re.test(t)).slice(0, 5)]);
  assert.deepEqual(hits, []);
});

test('names.draw：「姓 名」の形で、いまいる部員とも、いっしょに引いた人どうしでも姓が重ならない', () => {
  for (let seed = 0; seed < 300; seed += 1) {
    const taken = Array.from(Dopa.names.draw(Dopa.rng.stream(seed, 'a'), 12, []));
    const drawn = Array.from(Dopa.names.draw(Dopa.rng.stream(seed, 'b'), 6, taken));
    for (const n of drawn) assert.match(n, /^\S{1,3} \S{1,3}$/);
    assert.equal(new Set([...taken, ...drawn].map((n) => n.split(' ')[0])).size, 18);
  }
});
