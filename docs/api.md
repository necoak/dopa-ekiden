# ドパ襷 エンジンとUIの約束

持ち主：PM（変えるときは PM の承認が要る。`CLAUDE.md`）。M1 のエンジンと M2 の画面は、この文書だけを見て別々に作れるようにします。範囲は企画書12節の「MVPで作るもの」だけです。

- 企画書だけでは決まらなかった所は、PO が決めたとおりに書いてあります（決定は `docs/decisions.md` の D-006〜D-016、改造は D-030〜、理由は `docs/backlog.md` の「M1 の前に決める論点」）
- **改造中（2026-12-23 から）**：段1・段2の約束は本文に写しました（2026-12-25。実物のコードと突き合わせた）。これから作る段3の約束は11.3節で、作り終わるまで、食い違う所は11.3節が勝ちます
- エンジンの入口は `Dopa.engine`（3節）です。中身は `Dopa.season` の関数を指すだけです。画面は `Dopa.season` を直に使いません

## 1. 原則

- エンジンは**純粋な関数**。状態と操作を受け取り、新しい状態とイベントを返す。DOM、`localStorage`、`Date.now()`、`Math.random()` に触らない
- 乱数はシード付き。**同じシードと同じ操作の並びなら、必ず同じ結果になる**
- **プレイヤーの選びは、ほかの人の運を動かさない**（下の「乱数の約束」）
- UIは**ゲームのルールを持たない**。状態とイベントを描くだけ。確率の計算や判定をUI側でやり直さない
- **UI は `state` の中を読まない。読むのは `view(state)` とイベントだけ**。まだ見せてはいけない値は `view` にもイベントにも入れない（7節「見せてはいけない値」）
- 状態は JSON にできる素の値だけ（関数・クラス・`undefined`・循環参照を入れない）
- 数値はすべて `src/engine/config.js`（`Dopa.config`）から読む

### 乱数の約束

乱数は1本の流れにせず、用途ごとの**名前付きの流れ**から引く。

```js
Dopa.rng.stream(seed, ...labels) -> rng   // 例：stream(seed, 'form', year, memberId)
```

流れは `seed` と名前だけで決まり、ほかの流れを何回引いたかに影響されない。state に乱数の途中の状態は持たない。

| 流れ（名前は dev-engine が決めてよいが、分け方はこのとおり） | 引くもの |
| --- | --- |
| 1年目の残りの部員（部員ごと） | 型、能力 |
| 大学名のおまかせ（`'school'`。年も部員も付けない） | 大学名、襷の色（この順）。`suggestSchool(seed)` と、`create` で大学名が空のときが、同じ流れを使う。だから `seed` が同じなら同じ名前になる |
| 勧誘（年・候補ごと） | 型、能力 |
| 段（年ごと。1年目の残りの部員は、部員ごと） | 候補6人の段の並び（高い2・ふつう2・低い2を混ぜる）。1年目の残りの部員は、3つの段から同じ確率で1つ |
| 見立て（部員ごと） | 段の中の見立て |
| 素質（部員ごと） | 見立ての確率から、素質。**この流れの結果は、開くまで見せない**（7節「見せてはいけない値」） |
| 名前（年ごと） | 部員と候補の名前（重なりを避けて引き直しても、能力の抽選は動かない） |
| 練習のリール（年・時期） | 5本の役と伸び |
| 練習の部員（年・時期・部員ごと） | 伸びのぶれ、覚醒、覚醒する能力、故障。方針や故障の有無にかかわらず、いつも同じ数を同じ順に引く |
| 予選会（年） | 予選会のぶれ |
| ライバル（年・校ごと） | その年の力、8区間の適性のぶれ、8区間の役（適性は 0〜100 に収めない。まれに100を超えてよい） |
| **当日の出来**（年・部員ごと） | 0以上1未満の数1つ。走る部員も補欠も引く |
| 天候（`'weather'`。年・日ごと。日は `'out'`／`'back'`） | 予報の型、天候（この順。予報の確率のとおりに引く） |
| アクシデント（`'accident'`。年・部員ごと。補欠も） | 0以上1未満の数2つ：起きるか、長さ（この順）。雪でなくても、いつも引く |
| ライバルの天候（`'rival-weather'`。年・校ごと） | 悪路のぶれ、スタミナのぶれ、アクシデントの数2つ（起きるか・長さ）× 4区・5区。いつも同じ数を同じ順に引く |

守ること（M1 のテストで確かめる）：

1. 同じ年・同じ部員なら、並べ方と声かけをどう変えても、ライバル15校の8区間のタイムは1秒も変わらない
2. ある部員の「当日の出来」の数は、どの区間に置いても、だれと並べても、声かけをしても変わらない
3. 今年の並べ方と声かけを変えても、翌年の勧誘の候補（型・能力・段・見立て・素質・名前）と、翌年の練習のリールは変わらない（名門度は契約の途中では動かない。翌年に予選会があるかどうかは、順位で変わってよい）
4. あとから抽選を足すときは、新しい名前の流れを足す。いまある流れの途中に差し込まない（画面の見本と基準画像が全部変わるため）
5. 天候・予報・アクシデントの数は、プレイヤーの選び（並べ方・朝の入れ替え・声かけ）で1つも変わらない。ライバルのタイムも変わらない（天候では変わる）
6. 天候が2日とも晴れなら、段1のエンジン（コミット `790f331`）と、全部の区間のタイム・役・順位・悔いが1秒も変わらない。**ただし、称号の本番力 +3（7節 result）が付いたあとの年は別**（+3 を 0 にすれば、契約の終わりまで同じ）
7. アクシデントは、起きるかの数が見込みより小さければ起きる。だから「落ち着け」は、アクシデントを消すことはあっても、足すことはない。同じ部員を4区と5区のどちらに置いても、使う数は同じ

**出来 → 役**：役を悪い順（ブレーキ → 粘り → 好走 → 快走 → 激走）に並べ、その部員の本番力とその区間の声かけで重みを直し、合計を1に割り戻して、当日の出来の数が入る役にする（0に近いほど悪い役、1に近いほどよい役）。天候の倍率（7節 race）も、重みに掛ける（掛ける順は関係ない。割り戻すのは最後に1回）。だから、同じ部員なら、置き場所を変えても**当日の出来の数は同じ**で、同じ声・同じ重みの区間なら役も同じになる。天候で役の重みが変わる区間（寒い日の5区など）に移すと、同じ出来でも役が変わることがある。「悔いの1区間」は、出来・天候・アクシデントの数をそのままにして、入れ替えた先の区間の決まりで計算し直す。

## 2. 名前空間

モジュールではなく、`globalThis.Dopa` に登録する普通のスクリプト（`docs/dev-plan.md` 8節）。読み込む順は `src/engine/order.json` → `src/ui/order.json`。

| 名前 | ファイル | 中身 | 持ち主 |
| --- | --- | --- | --- |
| `Dopa.config` | `config.js` | ゲームの数値 | dev-engine |
| `Dopa.util` | `util.js` | 共通の小道具（ランク、丸め、深いコピー） | dev-engine |
| `Dopa.rng` | `rng.js` | シード付き乱数（名前付きの流れ、正規分布） | dev-engine |
| `Dopa.slot` | `slot.js` | 役の抽選（練習・本番） | dev-engine |
| `Dopa.names` | `names.js` | 架空の名字・名前・ライバルの校名・おまかせの大学名の一覧 | dev-engine |
| `Dopa.member` | `member.js` | 部員の作成（型・見立て・素質）、総合、適性、向く区間、称号 | dev-engine |
| `Dopa.train` | `train.js` | 練習のスピン、覚醒、故障 | dev-engine |
| `Dopa.race` | `race.js` | 予選会、天候と予報、アクシデント、ライバル、おまかせの並び、いまの弱点、区間のタイム、順位、繰り上げ、朝の入れ替え、悔いの1区間 | dev-engine |
| `Dopa.season` | `season.js` | 年の流れ（create・apply・actions）と view | dev-engine |
| `Dopa.engine` | `engine.js` | 画面から使う入口（3節）。`Dopa.season` を指すだけ | dev-engine |
| `Dopa.save` | `save.js` | 保存の形と、周回で残るもの（8節） | dev-engine |
| `Dopa.sim` | `sim.js` | 自動プレイ（`tools/sim.mjs` と、画面の見本づくりが使う） | dev-engine |
| `Dopa.ui` | `src/ui/` | 画面 | dev-ui |

**画面が使ってよいもの**：`Dopa.engine`、`Dopa.save`、`Dopa.config` のうち `version`・`modes`・`school`・`storage`・`race.seedRank`（「シード権は8位以内」の文にだけ使う。シード権の判定は `view` の `seeded` を読む）・`prestige.range`（「名門度 47（100まで）」の文にだけ使う）・`member.paces`（素質の説明を並べる順にだけ使う）・`race.weathers` と `race.accident`（「雪なら転倒」の、天候の名前と呼び名にだけ使う）、見本を作るときの `Dopa.sim.choose`。ほかの数値や名前（役の名前、方針の倍率など）は `view` から受け取る。

## 3. エンジンの入口

```js
Dopa.engine.create(options) -> state
Dopa.engine.apply(state, action) -> { state, events }
Dopa.engine.view(state) -> view          // 画面が読むための形（7節）
Dopa.engine.actions(state) -> [action]   // いま出せる操作
Dopa.engine.suggestSchool(seed) -> { name, color }   // 大学名の「おまかせ」（学校の画面で使う）
```

- `apply` は渡された `state` を**書き換えない**。新しい `state` を返す
- 出せない操作を渡したら `{ state, events: [{ type: 'rejected', reason }] }` を返す（例外は投げない）。`state` は渡されたものそのまま
- `actions` が返すものは、どれもそのまま `apply` に渡せる。**先頭は、何も選ばずに進むときの操作**（先頭だけを選び続けても、必ず契約の終わりに着く）。`enter` は並べ方が多すぎるので、おまかせの並びの1つだけを返す（UI は `lineup` を差し替えて渡してよい）
- `actions` が空なら、契約が終わっている
- **`Dopa.season.view(state, 選び)`**：自動プレイ（`src/engine/sim.js`）とテストを速くするためのもの。**画面は渡さない**

| 選び | どこに | 中身 |
| --- | --- | --- |
| `{ light: true }` | 段2のエンジンだけ | `recruit.sections` と `train.last.members` を**入れない**（key がない）。ほかは同じ |
| `{ lazy: true }` | 段3のエンジンだけ | key は全部ある。重いものは、読まれたときに1度だけ作る（中身は同じ）。対象：`members`・`team`・`history`・`qualifyChance`・いまの局面の部分の全体と、その中の `recruit.sections`・`train.last.members`・`train.places[].chance` |

- 段3のエンジンは `light` を知らない（渡しても、ふつうの `view` が返る）

### create の options

| 名前 | 中身 |
| --- | --- |
| `seed` | 整数か文字列。UI は「はじめる」（`school` に入る）たびに新しく作る（`?seed=` があればそれ）。使い回すと、同じ部員・同じ運の契約になり、8節の `settle` が2回目を足さない |
| `mode` | `'normal'` / `'easy'`（接待）。省いたときと、知らない値のときは `'normal'`（`config.modes` の先頭。断らない） |
| `school` | `{ name, color }`。`name` は前後の空白を取り、`config.school.nameMaxLength`（8文字）で切り、切ったあとの末尾の空白も取る。空なら `suggestSchool(seed)` の名前。`color` は `config.school.colors` の `key`。知らない値なら先頭 |
| `carry` | 周回で残るもの。`Dopa.save.carry(profile)` の戻り値（8節）。省いたら名門度0・記録は最初の値 |

`create` の直後は1年目の `recruit`。前の監督が残した2〜4年生9人がいて、予選会の免除はない。

## 4. 局面（phase）

```
recruit ─recruit→ train ─train×3→（train のまま）─next→ qualifier（免除の年は飛ばす）─qualify→（qualifier のまま）─next→
  突破：entry ─enter→ race ─run×8→（race のまま）─next→ result ─next→ 翌年の recruit ／ contract
  落選：翌年の recruit ／ contract（2年続けて、または4年目）
```

| phase | 画面 | 出せる操作 | 主ボタン |
| --- | --- | --- | --- |
| `recruit` | `recruit` | `recruit` | 3人選ぶと押せる |
| `train`（3回まで） | `train` | `train` | スピン |
| `train`（3回終わった） | `train` | `next` | 予選会へ／区間エントリーへ |
| `qualifier`（回す前） | `qualifier` | `qualify` | 予選会に挑む |
| `qualifier`（回した後） | `qualifier` | `next` | 区間エントリーへ／来年の春へ／契約の判定へ |
| `entry` | `entry` | `enter` | この並びで走る |
| `race`（8区間まで） | `race` | `run`。1区の前と5区の前だけ `swap` も | スピン |
| `race`（8区間終わった） | `race` | `next` | 結果へ |
| `result` | `result` | `next` | 来年の春へ／契約の判定へ |
| `contract` | `contract` | なし | タイトルへ（UI の画面遷移） |

- **phase と画面は1対1**。結果を見せるために止まる所は、エンジンの phase が止まって `next` を待つ。UI は「まだ前の画面を見せている」という自分の状態を持たなくてよい（演出の途中の状態だけを持つ）
- 往路と復路のあいだ（4区と5区）では止まらない（V2）
- 予選会に落ちた年は `result` に行かない（V3）。卒業する4年生は `view.qualifier.graduates` で、予選会の画面に出す

### エンジンの外の画面

| 画面 | 読むもの | すること |
| --- | --- | --- |
| `title` | `config.version`、`config.modes`（`key`・`label`・説明の文 `note`。通常は「当たりは控えめ」、接待は「当たりが3倍、新入生が強く、故障は半分」）、`Dopa.save.profileView(profile)`（名門度、名鑑の人数）、`Dopa.save.runView(run)`（続きから。なければ出さない） | `unpack` の `broken` が `true` だったら、1行知らせる（D-019。見た目は見本 `title:broken`。出すのは開いた直後だけで、ほかの画面から戻ったら出さない）。名門度と「名鑑と記録」（`records` へ）は、`contracts` が1以上のときだけ出す。続きから：保存してあった `run` をそのまま `state` として使う（`create` は呼ばない）。はじめる：モードを選んで `school` へ。`run` があるときは2回押し（`data-confirm`。いまの契約が消える） |
| `school` | `config.school`（`nameMaxLength`・`colors`）、`Dopa.engine.suggestSchool(seed)` | 決めたら `create` → `recruit`。色の `key` に当てる実際の色は CSS（dev-ui）が持つ |
| `records` | `Dopa.save.profileView(profile)` | 名鑑と記録を見せる。主ボタン「タイトルへ」で `title` に戻る（何も書かない） |

## 5. 操作（action）

```js
{ type: 'recruit', picks: [0, 2, 5] }         // 候補の番号（candidates の index）を、ちょうど3つ。重なりは断る
{ type: 'train', policy: 'speed' }            // 方針を選んで1回スピンする。'speed' | 'distance' | 'hill' | 'tune'
{ type: 'qualify' }                           // 予選会（1スピン）
{ type: 'enter', lineup: [id, id, …] }        // 1区から8区の順に部員の id を8つ。重なり・走れない部員・知らない id は断る
{ type: 'run', call: null }                   // 次の1区間を走る（1スピン）。call は null | 'push'（行け！） | 'calm'（落ち着け）
{ type: 'swap', section, memberId }           // 朝の入れ替え：その日の区間 section の走者を、補欠の memberId と入れ替える
{ type: 'next' }                              // 結果を見終えて次へ
```

- **選んでいる途中（勧誘の3人、方針、区間の並べ替え、声かけ）は UI が持つ**。決めた操作だけをエンジンに渡す
- `train` の方針は、`view.train.policy`（前回の方針。年が変わっても持ち越す。契約の最初の1回は `config.train.defaultPolicy` ＝「スピード」）を選ばれた状態で見せる
- 声かけは1区間に1つまで。残りが0のとき `call` を付けたら断る。`call` を省くと `null`（声なし）と同じ。`actions` の並びは、`recruit` は番号の小さい順、`train` は前回の方針が先頭、`run` は声なしが先頭
- 1スピンに数えるのは `train`・`qualify`・`run`（1年に、予選会ありで12、免除で11、落選の年は4）。`swap` は数えない
- **朝の入れ替え `swap`**：出せるのは、`next` が 1 か 5（その日の最初の区間の前）で、その日にまだ入れ替えていなくて、走れる補欠がいるとき。1日1回（`config.race.swapsPerDay`）。取り消しはない（画面が、決める前に確かめる）。1日目に外れた部員は、2日目の補欠に入る。局面も `next` も進まず、変わるのは並びだけ（出来・天候・アクシデントの数・ライバル・声かけの残りは同じ）。悔いの1区間は、入れ替えたあとの並びから数える
- いま出せる種類が2つ以上ある局面では、`actions` の先頭は、いつも局面か区間が進むもの。`race` では `run`（声なし）→ 声かけ → `swap` の全部（多くて16）の順

## 6. イベント（events）

演出の順に並ぶ。**画面は、イベントがなくても `view` だけで描ける**（見本と「続きから」はイベントなしで開く）。イベントは動かすときの合図と、動く前の値に使う。

| type | いつ | 中身 |
| --- | --- | --- |
| `yearStarted` | 翌年の春になった | `year`、`exempt`（予選会の免除） |
| `joined` | 勧誘 | `members: [{ id, name, total, rank, sections, read, marks }]`（素質は入れない） |
| `reelStopped` | 練習。5つ、リールの順 | `ability`、`tier`、`tierLabel`、`base`（役の伸び。方針・合宿・ぶれを掛ける前）、`gain`（部員全員の平均の伸び。故障中の部員は0として入れ、覚醒の +8 と100で止まった分は入れない。小数1桁） |
| `opened` | その年の1回目の練習 | `memberId`、`name`、`pace: Pace`、`mood`（`'hit'`／`'even'`／`'miss'`）、`read: { key, label }`、`stake`。新入生3人ぶん、`members` の順に1人1つ |
| `awakened` | 練習 | `memberId`、`name`、`abilities: [key, key]`、`gain` |
| `reformed` | 練習（改心） | `memberId`、`name`、`pace: Pace`（変わったあと） |
| `injured` | 練習 | `memberId`、`name`、`outForRace`（秋の故障で、今年は走れない） |
| `recovered` | 練習 | `memberId`、`name`（休みの1回が終わった） |
| `rankUp` | 練習 | `memberId`、`name`、`rank`（総合のランクが上がった部員） |
| `qualified` | 予選会 | `passed`、`marginSec` |
| `raceStarted` | 区間エントリー | `lineup` |
| `weatherSet` | 1日目は `raceStarted` のあと。2日目は4区を走ったとき（`legFinished` のあと） | `leg`、`weather: Weather` |
| `swapped` | 朝の入れ替え | `leg`、`section`、`in: { id, name }`、`out: { id, name }`（`view.race.swaps` の1件と同じ） |
| `sectionRun` | 本番 | `run`（7節の Run と同じ形）、`rankBefore`、`rankAfter`（1区の前は `null`）、`gapBefore`、`gapAfter`（先頭との秒差） |
| `accident` | 本番。`sectionRun` のすぐあと、起きた校の数だけ | `view.race.accidents` の1件と同じ |
| `sectionRecord` | 本番 | `section`、`time`、`previous`（区間新） |
| `legFinished` | 本番（4区・8区のあと） | `leg`（`'out'`／`'back'`）、`rank`、`won` |
| `handoffLost` | 本番 | `section`（襷がつながらず、繰り上げスタートになる区間） |
| `raceFinished` | 本番（8区のあと） | `rank`、`seeded`、`won` |
| `graduated` | `next` で年が終わる（契約の最後の年も、解任の年も出る） | `members: [{ id, name, prizes }]`（`prizes` は在学中の区間賞の数）。このあとに、翌年があれば `yearStarted`、契約が終わるなら `contractEnded` が続く |
| `contractEnded` | 契約の終わり（`graduated` のあと） | `ending`、`cleared` |
| `rejected` | 断った | `reason` |

- 練習の順は `reelStopped` → `opened` → `awakened` → `reformed` → `injured` → `recovered` → `rankUp`
- **改心**：もう開いているサボり癖の部員が覚醒したら、その回の終わりに凡才になる。その回の伸びは 0.4倍のまま。開いた回の覚醒では変わらない（1年目に残っている部員は最初から開いているので、1年目の春の覚醒でも変わる）。乱数は引き足さない

## 7. view（画面が読む形）

秒はすべて整数。「1時間3分12秒」「+1分20秒」の形にするのは UI。順位は1から。`rank` のうち能力・総合に付くものは G〜S の文字、大会のものは数。

### いつも入っているもの

```js
{
  phase, version,
  raceName,                    // 大会の名前（config.race.name。「初日峠駅伝」）
  mode: { key, label },
  school: { name, color },
  year, years,                 // 1〜4、4
  season: 'spring'|'summer'|'autumn'|'winter'|'newyear',   // 下の表
  prestige,                    // 名門度（この契約を始めたときの値）
  exempt,                      // 今年は予選会が免除（シード権がある）
  failStreak,                  // 続けて予選会に落ちた数（0〜2）。1なら「次に落ちたら解任」（4年目に落ちたあとは次がないので、言わない）。2年続けて落ちたあと（回した後の qualifier と contract）は 2
  members: [Member],           // 学年の高い順、同じ学年は id の順。recruit は9人、ほかは12人（contract は、最後の年の4年生が卒業する前の12人のまま）
  team: { abilities: [Ability], total, rank },   // 部員全員の平均。abilities の delta は、平均の見える数（切り捨て）が直前の練習で増えた分
  qualifyChance,               // いまの部員のままなら予選会を突破できる見込み（1〜99の整数、%）。秋の練習が終わるまでは故障中の部員も数え、終わったら canRun の部員だけ。免除の年と、予選会のあとは null
  history: [Year],             // 終わった年（年の順）
  recruit, train, qualifier, entry, race, result, contract   // 下の表の局面でだけ入る。ほかは null
}
```

| 入る局面 | 部分 | `season` |
| --- | --- | --- |
| `recruit` | `recruit` | `spring` |
| `train` | `train` | 次に回す回の `spring`／`summer`／`autumn`（3回終わったら `autumn`） |
| `qualifier` | `qualifier` | `autumn` |
| `entry` | `entry` | `winter` |
| `race` | `race` | `newyear` |
| `result` | `race` と `result` | `newyear` |
| `contract` | `contract` | `newyear` |

大会の日付は、view にも画面にも出さない（D-013）。画面では「正月」「1日目（往路）」「2日目（復路）」と言う。

```js
Member  = { id, name, grade, total, rank, abilities: [Ability],
            sections: [SectionRef],     // 向く区間（1〜3つ。区間の順）
            pace: Pace | null,          // 素質。開くまで null
            read: Read | null,          // 開くまでの見立て。開いたら null（pace と read は、いつもどちらか一方だけが null）
            isNew,          // 今年の春に入った
            injured,        // 故障中（次の練習は伸びない）
            canRun,         // 今年の予選会と正月を走れる。秋の練習が終わるまでは全員 true（春・夏の故障は秋までに治る）。終わったら、秋の練習で故障した部員だけ false
            prizes,         // 在学中の区間賞の数
            titles: [Title] }   // 称号。見せる順。なければ []。名前の横に1つだけ出すときは先頭
Ability = { key, label, value, rank, delta }   // value は切り捨て。delta は直前の練習1回で増えた数（練習の前は0）
Year    = { year, exempt, qualifier: { passed, marginSec } | null, ran,
            rank, outRank, backRank,            // 走らなかった年は null
            seeded, won, prizes, records, handoffsLost }   // prizes・records・handoffsLost は数
```

```js
SectionRef = { no, name, short }               // 「4区」「峠の上り」。short は性格の文（trait）の最初の「。」より前。エンジンが作り、config に別の文を持たない
Pace    = { key, label, note }                 // 素質。'genius' 天才 | 'early' 早熟 | 'normal' 凡才 | 'late' 晩成 | 'lazy' サボり癖
Stake   = { key, label, level }                // 賭けの大きさ。'small' 小 1 | 'mid' 中 2 | 'big' 大 3
Read    = { key, label, stake: Stake,          // 見立て。'finished' 完成型 | 'promising' 大器かも | 'steady' 堅実 | 'upside' 伸びしろ | 'gamble' 大ばくち
            odds: [{ key, label, note, percent }] }   // ありうる素質だけ（0% は入れない）。percent は整数で、合計はちょうど 100。config の表の順
Title   = { key, label }                       // 'face1'〜'face8'（○区の顔） | 'snow' 雪将軍 | 'rain' 雨将軍 | 'record' 記録破り | 'all' 万能 | 'section1'〜'section8'（区間の称号）
Weather  = { key, label, note }                // 'sunny' 晴れ | 'cold' 寒い | 'hot' 暑い | 'rain' 雨 | 'snow' 雪。note は、その天候で何が効くかの一言（画面はそのまま出す）
Forecast = { key, label, odds: [{ key, label, percent }] }   // 予報の型 'clear' 冬晴れ | 'chill' 冷え込み | 'wet' 雨模様 | 'snowy' 雪雲 | 'warm' 季節外れの陽気
                                               // odds は、ありうる天候だけ（0% は入れない）。percent は整数で、合計はちょうど 100。天候の表の順
```

- **称号**は保存せず、区間賞（部員の `prizes`）から、見せるときに数える（`Dopa.member.titles`）。順は企画書7節の表（○区の顔 → 雪将軍 → 雨将軍 → 記録破り → 万能 → 区間の称号）。**「○区の顔」が2つ、区間の称号が2つ以上あるときは、新しく取った区間が先**。画面は順を決めず、1つだけ見せる所では先頭を出す

- 2つの言葉を分ける：**見立て `read`** は見えるもの（素質の確率と賭けの大きさ）。**素質 `pace`** は隠すもの（最初の春の練習で開く）
- **開いているか**：その年に入った部員（`isNew`）で、今年の練習をまだ1回もしていない（`train.done === 0`）あいだだけ、閉じている。1年目に残っている部員は、最初から開いている
- 能力の `key`：`speed`（スピード）、`stamina`（スタミナ）、`mountain`（山）、`rough`（悪路）、`nerve`（本番力）。この順がリールの順
- 12人の一覧で見せるのは、名前・学年・総合・向く区間と、開いた素質だけ（企画書10節）。`abilities` は部員をタップしたときに使う
- **型は state と `config` の中だけにある**（画面に出さない。D-036）。5つの型の向く区間が、どの2つも同じにならないことをテストで見張る
- 方針の `key` は `speed`・`distance`・`hill`・`tune`。`hill` は山と悪路に効く（段3で行き先に替わる）

### recruit

```js
{
  pick: 3,
  weak: [SectionRef],                          // いまの弱点。0〜2つ。伸びしろの大きい順（同じなら区間の番号の順）
  candidates: [{ index, id, name, total, rank, // 6人。index の順（並べ替えない）。total・rank は本当の値
                 sections: [SectionRef],       // 向く区間
                 read: Read,
                 marks: [SectionRef] }]        // 補強の区間＝ sections のうち weak に入っているもの（0〜2つ。weak の順）。1つでもあれば「おすすめ」の印
}
```

- **`sections`（T-639 から）**：区間ごとの、いまの部員の戦力。8つ、1区から順。`[{ no, name, short, gain, weak, runner: { memberId, value, rank }, ranking: [{ memberId, value, rank }] }]`。`runner` は、いまの部員をいちばん速く並べたときの走者、`gain` は補強すると速くなる秒（0以上の整数）、`weak` は弱点か、`ranking` は部員の全員（適性の高い順）。故障中の部員も数え、天候を見ない
- **`plans`（T-639 から）**：3人組の案。形は 11.5節
- **候補に `pace`（素質）はない**。入らなかった候補の素質は、ずっと見せない
- **向く区間・見立ての確率・賭けの大きさ・弱点・印は、全部 view にある。画面は、確率・素質の文・当たり外れの判定・向く区間・弱点を自分で持たない、計算しない**。画面が持ってよいのは、見出しの言葉（「いまの弱点：」「○区の補強」「賭け」）と、並べ方・色だけ
- 向く区間と弱点の決まりは企画書3節。弱点は、故障中の部員も走れるものとして数え、能力は切り捨てずに使う（見える数から数えると、わずかに違うことがある）。伸びしろが 0秒以下の区間は、弱点に入れない

### train

```js
{
  done,                          // 3回終わった（next を待っている）
  index, count,                  // 次が何回目か（1〜3。done のときは3）、3
  camp,                          // 次の回が夏合宿
  policy,                        // 前回の方針
  policies: [{ key, label, effects: [{ ability, times }], injuryTimes }],   // 倍率（times）。書いていない能力は1倍
  reels: [{ key, label }],       // 5本
  last: null | {                 // 直前の1回の結果
    index, camp, policy,
    reels: [{ ability, tier, tierLabel, base, gain }],
    opened: [{ memberId, name, pace, mood, read, stake }],      // イベント opened から type を除いたもの。その年の1回目だけ。なければ []
    awakened: [{ memberId, name, abilities, gain }],
    reformed: [{ memberId, name, pace }],                       // 改心。なければ []
    injured: [{ memberId, name, outForRace }],
    recovered: [{ memberId, name }],
    members: [{ memberId, abilities: [{ key, before, value, rank, gain }] }]   // 部員の全員（一覧の順）× 5つの能力（リールの順）
  }
}
```

- **`last.members`（T-639 から）**：`before`・`value` は見せる整数（切り捨て）、`gain` ＝ `value − before`（`view.members[].abilities[].delta` と同じ数）。覚醒のぶんも入り、100 で止まったぶんは入らない。故障で休んだ部員も入れる（`gain` は 0）。`state` には足していない

### qualifier

```js
{ done, runners: 8,
  result: null | { passed, marginSec },   // marginSec は突破ラインとの差。正なら突破、負なら「あと○秒」。0にはならない
  dismissed,                              // この落選で解任になる
  isLastYear,                             // 4年目（next の先は契約の判定）
  graduates: null | [Member] }            // 落選の年だけ：走らずに卒業する4年生
```

回す前の見込みは `qualifyChance`。突破ラインの点数（内部の値）は入れない（U9）。

### entry

```js
{
  sections: [Section],                       // 8つ
  forecast: { out: Forecast, back: Forecast },    // 1日目（1〜4区）・2日目（5〜8区）の予報
  fits: { [memberId]: [{ value, rank, sec, slip }] },   // 走れる部員だけ。添え字0が1区。value は適性（切り捨て）、sec は、好走で走ったときの、適性50との差（秒。負が速い。役の平均は入れない）。
                                             // slip は、雪だったときに転倒する見込み（整数の%）。4区と5区で、その日の予報に雪があるときだけ。ほかは null
  auto: [id × 8],                            // おまかせの並び
  unavailable: [id]                          // 故障で走れない部員
}
Section = { no, name, leg: 'out'|'back', trait, short, abilities: [{ key, label }], secPerPoint }   // secPerPoint は区間の係数（適性1点が何秒か）
```

- 並べ替えは UI の中だけで行い、合計の見込みは `sec` を足して見せてよい。決めたら `enter`
- `value`・`rank`・`sec`・`auto` は天候を見ない（晴れのときの値）
- `auto` は**いちばん速い並びではない**：1区から順に、まだ置いていない走れる部員の中で、その区間の適性がいちばん高い部員を置く。同じなら総合の高いほう、それも同じなら id の順

### race

選びの材料（`handoff`・`field`・`ours`・`ask`・`choices`・`runs[].callSec`）は 11.5節「本番」。

```js
{
  done,                       // 8区間終わった
  sections: [Section],
  lineup: [{ section, memberId, name, grade }],
  next: 1〜8 | null,          // 次に走る区間
  nextHandoffLost,            // 次の区間（next）が繰り上げスタートになる（next が handoffsLost に入っている）
  callsLeft, callsMax,        // 3
  calls: [{ key, label, note }],   // 声かけの選択肢（残り0でも入れる）
  runs: [Run],                // 走り終えた区間
  rank, leaderGap,            // いまの総合順位、先頭との秒差。1区の前は null
  ahead, behind,              // すぐ前・すぐ後ろの校 { name, gapSec }。いなければ null
  standings: [{ rank, name, isMine, total, gapSec }] | null,   // 走り終えた区間までの16校。1区の前は null
  rankHistory: [rank, …],     // 区間ごとの、走り終えたときの総合順位（順位の推移）
  legs: { out: Leg | null, back: Leg | null },   // 4区・8区を終えたら入る
  handoffsLost: [section, …], // 繰り上げになった区間。襷を渡した時点で決まるので、まだ走っていない next も入る
  weather: { out: Weather | null, back: Weather | null },   // 発表した天候。まだの日は null（out は enter のあと、back は4区を走ったあとに入る）
  nextSlip: null | { percent, calm },   // 次に走る区間で、いま転倒する見込み（整数の%）。calm は「落ち着け」のとき。雪の4区・5区の前だけ
  accidents: [{ section, name, isMine, key, label, sec }],  // 走り終えた区間で起きたもの。16校ぶん。区間の順、同じ区間では自分の大学 → 一覧の順。name は校名
  swap: null | {              // 朝の入れ替え。いま入れ替えられるときだけ（5節）。走れる補欠が0人なら null
    leg, bench: [id],         // 走れて、並びに入っていない部員（一覧の順）
    sections: [no × 4],       // その日の4区間
    fits: { [memberId]: [{ section, value, rank, sec, slip }] } },   // 補欠と、その日の走者の、その日の4区間だけ。発表した天候での値（役の平均とアクシデントの秒は入れない）
  swaps: [{ leg, section, in: { id, name }, out: { id, name } }]    // した入れ替え（0〜2つ）
}
Run = { section, memberId, name, grade, call, tier, tierLabel, tierSec, time, sectionRank, isPrize, isRecord, rankAfter, gapAfter,
        weather,                       // その日の天候の key
        accident: null | { key, label, sec } }   // key は 'fall' 転倒 | 'stuck' 立ち往生（270秒以上）。time には sec が入っている。tierSec には入らない
Leg = { rank, time, won }     // 往路は1〜4区、復路は5〜8区だけの合計で比べる
```

- `time` は区間のタイム（基準のタイムを足したもの）、`total` はその合計
- 同じ秒のときは自分の大学を上にする。ライバルどうしは一覧の順
- `isPrize`＝区間1位（区間賞）。`isRecord`＝区間賞で、かつその区間の記録を破った（区間新）
- **声かけのボタンのそばに出すもの**（T-641 で 11.5節の3択の札に替わる。食い違う所は 11.5節が勝つ）：
    - 声の向き不向き：`calls[].note`（「本番力A以上に。低いと大失速しやすい」など）を、そのまま出す
    - 次に走る部員の本番力のランク：`view.members` のうち `id` が `lineup[next - 1].memberId` の部員の、`abilities` の `key: 'nerve'` の `rank`（`value` もある）。`next` が `null`（8区間終わった）なら出さない
    - 「この部員には得・賭け・損」の判定は、view にない。UI がランクから判定しない（1節）。要るなら、約束に足してから使う
- 襷が途切れるのは復路の中継所だけ（D-052）。道の上で、先頭から `config.race.handoff.limitSec` 以上おくれていたら、次の区間に付く。往路で `massStartSec` 以上おくれた校は、復路をその秒数あとから出る（道の上の差が縮む）。順位とタイムは変えない
- **区間のタイム**＝ 基準のタイム − 係数 ×（天候込みの適性 − 50）＋ 役の秒数 ＋ アクシデントの秒数。丸めるのは最後に1回だけ。天候込みの適性＝ 適性 ×（1 − 割合）＋ 混ぜる能力 × 割合。自分の大学・ライバル・悔い・記録の最初の値の、全部が同じ関数を通る
- **アクシデントが起きるのは、雪の4区と5区だけ**（1日目に1つ、2日目に1つなので「1校につき1日1回まで」は、いつも成り立つ）
- **入れ替えると何秒速くなるかは、view に入っていない**。画面が `swap.fits` の `sec` を、いまの走者のものから引き算して出す。転倒の見込みは、その秒に入らない（`slip` を並べて見せる）

### result（`race` も入っている）

```js
{
  rank, total, seeded, won,
  isLastYear,                  // 次は契約の判定
  newBestRank,                 // これまでの最高順位（carry と今回の契約の、去年まで）を更新した。これまで一度も走っていなければ true
  regret: null | {             // 悔いの1区間。null なら「これ以上の並びはなかった」
    kind: 'swap' | 'bench',    // 走った部員どうし／補欠と
    a: { section, memberId, name },
    b: { section: 1〜8 | null, memberId, name },   // bench のとき section は null（a の区間に b が入る）
    gainSec,                   // 何秒速くなったか（1以上）
    rank,                      // そのときの総合順位
    reach: 'win' | 'seed' | null,  // 実際には届かず、入れ替えていれば届いたもの（優勝が先）
    avoided: null | { name, label, sec }   // 実際に起きた自校のアクシデントのうち、この入れ替えなら起きなかったもの。name は転んだ部員
  },
  honors: [{ memberId, name, section, titles: [Title], nerveGain }],   // 今年の区間賞の部員（区間の順。同じ部員が2つ取ることはない）。titles は今年新しく付いた称号（なければ []）
  graduates: [Member]          // 今年で卒業する4年生
}
```

悔いの計算：走った部員どうしの28通りと、走った部員×走れる補欠（故障の部員を除く）の全部を試し、合計のタイムがいちばん小さくなる1つ。当日の出来・天候・アクシデントの数はそのまま（1節）、**声かけは区間に付いたまま**、ライバルのタイムもそのまま。同じ秒なら、先に試したほう（部員どうし → 補欠、区間の小さい順）。1秒も速くならなければ `null`。

- `avoided` が入るのは、入れ替えた先で、**動いた部員がだれも転ばないときだけ**（1人でも転ぶなら `null`）。4区と5区の両方で転んだ部員どうしを入れ替えても、同じ数を使うので、2つともなくなることはない（だから、入るのはいつも1つ）
- **本番力 +3**（`honors[].nerveGain`）は、今年**初めて**区間賞を取った、来年も残る部員だけ。ほかは 0：2回目から、4年生、**契約の最後の年はだれでも**。100 で頭打ちになる部員（本番力 98 など）でも、`nerveGain` は 3 のまま（実際に増えるのは 100 まで）。能力に足すのは、年を終えるとき（`next` で `graduated` のあと）

### contract

```js
{
  ending: 'legend' | 'renewal' | 'expired' | 'dismissed', endingLabel,   // 名将／続投の打診／任期満了／解任
  cleared,                     // 名将だけ true
  years: [Year],               // 務めた年
  bestRank, wins, seeds, prizes, records,   // この契約での値。bestRank は走っていなければ null
  prestige: { before, delta, after },   // delta は 0〜100 に収めたあとの、実際に動いた数（名門度0で解任なら 0、90で名将なら +10）
  alumni: [Alumnus]            // この契約で名鑑に入る卒業生
}
Alumnus = { id, name, school: { name, color }, mode, sections: [SectionRef], titles: [Title], total, rank,
             prizes: [{ year, section, time, isRecord, weather }] }   // 素質は入れない。weather は天候の key（改造の段1までに保存した区間賞にはない）
// mode は key の文字列（'normal' / 'easy'）。id は、ここでは部員の id。名鑑に入るときに付け替える（8節）。total・rank は卒業したときの値
```

結果カードは、`school`・`mode`・`version` とこの部分だけで描ける。解任は名将より先に見る。

### 見せてはいけない値

`view` とイベントに**入れてはいけない**もの。M1 の検証で、入れた値だけを変えた state から同じ view が出ることで確かめる。画面の担当は、足りなくても `state` を直に読まず、PM に足すよう頼む。

| 値 | いつまで |
| --- | --- |
| 候補の5つの能力 | 入部するまで（入らなかった候補は、ずっと） |
| **素質**（`pace`・`mood`・伸びの倍率） | 入部して最初の春の練習を回すまで（入らなかった候補は、ずっと） |
| 部員の当日の出来と、そこから出る役 | その区間を走るまで。補欠の出来は、`result` でも数や役としては出さない（`regret` に出る名前と秒だけ） |
| ライバルの**区間ごとの強さ**（天候を見ない適性を 1〜100 に収めた整数とランク）と、その順 | 区間エントリー（`entry`）まで。**本番（`race` の局面）だけ、見せてよい**（11.5節の `field`・`ours`。D-047）。`result` にも `view.race` が残るので、`ours[].order`（うちが何番目か）は残る。`field` は `null` |
| ライバルのその年の力、強さの小数と100を超えたぶん、当日の出来、役 | ずっと（タイムと順位だけを見せる） |
| まだ走っていない区間のライバルのタイム、これからの順位、区間賞・区間新になるか | その区間を走るまで |
| 予選会の点数とぶれ、突破ラインの点数 | ずっと（秒と見込みの%だけ） |
| 決まった天候 | 1日目は `enter` まで、2日目は4区を走り終えるまで（予報の確率は、`entry` から見せる） |
| 部員のアクシデントの数（起きるか・長さ）と、起きるかどうか | その区間を走るまで。走らなかった部員のぶんは、`regret` に出る秒と `avoided` だけ |
| ライバルの悪路・スタミナ・転倒の見込み | ずっと（起きたアクシデントの校名と秒だけを見せる） |
| 悔いの1区間 | `result` に着くまで（`race` の `done` では出さない） |
| `seed` | ずっと。ただし、**本番のライバルの強さだけは `seed` から決まる**（`view` を作るたびに `Dopa.race.rivalFits(seed, year)` で計算し直す。`state` には入れていない）。だから「`seed` だけを替えても `view` が同じ」は、`race`・`result` の局面では成り立たない |

**素質を漏らさない**。確かめ方（T-610 のテストと、qa が書く `tests/flow/`）：

1. 勧誘の state の候補の素質だけを、ほかの4つに1つずつ替える（見立ての確率にない素質も含む）→ `view`・`actions`・`recruit` のイベント・入部したあとの `view`・`next` などを断ったときのイベントが、1文字も変わらない
2. 練習を1回したら `opened` に出て、`view.members[].pace` が入り、`read` が `null` になる
3. 選ばなかった候補の素質だけを替えても、契約の終わりまで `view` とイベントが同じ
4. 総合からも漏れない：1年目の春の候補だけで、同じ見立ての中の、素質ごとの総合の平均の差が 0.5 以内（2万人）
5. `Dopa.sim.choose` が、1 の state のどれでも同じ操作を返す
6. 保存データには素質が入っている（開いたあとに閉じて「続きから」で選び直せるのも、知っていて受け入れる。D-036 (8)）

## 8. 保存と、周回で残るもの

保存は1つの文字列にまとめ、`dopaekiden.v1`（`config.storage.key`）に置く。形の版は、`pack` が 2、state（途中の契約）が 4。

- state の候補と部員は、`type`・`read`・`pace` の key を持つ。`run` を読むときは、3つとも知っている key であることを確かめる（組み合わせの確率までは見ない）
- state の `sky` は、今年の予報と天候（`{ out: { forecast, weather }, back: { … } }`。どちらも key）。`entry` に着いたときに引く。**春はいつも `null`** なので、保存データには天候が残らない
- 区間賞の1件は `weather`（天候の key）を持つ。ない（段1までに保存した）ものも、そのまま読める（天候の称号が付かないだけで、`broken` にしない）。**知らない天候の key は `broken: true`**：名鑑ならその1件を捨て、途中の契約の中なら `run` を `null` にする
- 名鑑の保存の形は `type: { key, label }` を持つ。`sections` と `titles` は、契約の view（`view.contract.alumni`）と `profileView()` が、見せるときに付ける
- 版3 より前の途中の契約は読めない（`run` は `null`、`broken: true`。名門度・名鑑・記録は残る）。`pack` の版1 は全部空になる

中身は2つ。

- `profile`：周回で残るもの（名門度、記録、名鑑）
- `run`：途中の契約（年の区切りの `state`）。なければ `null`

```js
Dopa.save.emptyProfile() -> profile
Dopa.save.carry(profile) -> carry               // create の options.carry に渡す { prestige, bestRank, records }（records は profile と同じ形）
Dopa.save.checkpoint(state) -> run | null       // いま保存してよい state なら、その state。年の区切りでなければ null
Dopa.save.settle(profile, state) -> profile     // 契約が終わったとき、結果を profile に足す。元の profile は書き換えない
Dopa.save.pack({ profile, run }) -> string
Dopa.save.unpack(string | null) -> { profile, run, broken }
Dopa.save.profileView(profile) -> ProfileView
Dopa.save.runView(run) -> { school, mode: { key, label }, year, years, exempt } | null
```

`profile` の形（画面は中を読まない。読むのは `profileView`）：

```js
profile = {
  prestige, contracts, wins,     // 名門度、契約を終えた回数（減らない）、優勝の回数。最初は 0
  bestRank,                      // 総合の最高順位。なければ null
  records: [null | { time, holder: { name, school } }],   // 1区から順に8つ。null は「まだ最初の値」。school は大学名の文字列
  alumni: [Alumnus],             // 足した順（古い → 新しい）。id は下の決まりで付け替えたもの
  lastSeed                       // 最後に足した契約の state.seed。なければ null。profileView には出さない
}
```

- **二重に足さない目印は `lastSeed`**：`settle` は、`state.seed === profile.lastSeed` なら何も足さない。足したら `lastSeed` を `state.seed` にする。覚えるのは最後の1つだけでよい（契約は1つずつしか進まず、足すのと同じ書き込みで `run` が `null` になる）。はじめるたびに UI が新しい `seed` を作ることが前提なので、テストで何回も足すときは契約ごとに違う `seed` を使う
- **名鑑の `id` は `c{契約の番号}-{部員の id}`**（例：`c3-m014`）。契約の番号は、その契約を足したあとの `contracts`（最初の契約が 1）。部員の id は契約ごとに同じものが出るので、`settle` が足すときに付け替える（`state` と `view.contract.alumni` の id は部員の id のまま）。`seed` は id に使わない
- **年の区切り＝毎年の春、勧誘の画面に着いたとき**（`phase === 'recruit'`。1年目の `create` の直後も）。続きからは、その年の春からやり直す。乱数は年と用途で決まるので、同じ選びなら同じ結果になる
- **周回で残るものは、契約が終わったとき（`contract`）に一度だけ足す**。途中の契約を捨てたら、その契約のぶんは残らない。`settle` は `contract` でない state には何も足さず、同じ契約を2回渡しても1回分しか足さない
- UI の手順（読み書きは `src/ui/storage.js`。必ず try/catch）：

| いつ | すること |
| --- | --- |
| 起動 | 読む → `unpack` → `profile`・`run` を持つ。読めなければ `unpack(null)` と同じ扱い |
| はじめる | `create({ seed, mode, school, carry: carry(profile) })` → `pack({ profile, run: checkpoint(state) })` を書く |
| `next` のたび | `checkpoint(state)` が `null` でなければ、`run` を差し替えて書く |
| `contract` に着いた | `profile = settle(profile, state)`、`run = null` で書く |
| 続きから | 持っている `run` を `state` にする。書かない |
| 勧誘の画面の「タイトルへ」 | `state` を手放して `title` へ。`run`（この春の `state`）は持ったまま。書かない |

- **書くのは、上の表の3つの時（はじめる・翌年の春・`contract`）だけ**。開いただけでは書かない（壊れた保存を直して書き戻すのも、次に書く時）
- **書けなくても進める**：`profile` と `run` は UI が手元に持ち、開いているあいだはそれを使う。書くのに失敗したら、次の勧誘の画面で1行知らせる（見本 `recruit:unsaved`）。確認用の URL で書かないのは、失敗に数えない

- `unpack` は例外を投げない。`broken` は、捨てたか直した所が1つでもあれば `true`

| 渡されたもの | `profile` | `run` | `broken` |
| --- | --- | --- | --- |
| `null`・空文字 | 空 | `null` | `false` |
| JSON として読めない、保存データの形の版が違う | 空 | `null` | `true` |
| `run` だけが読めない（state の形の版が違う、部員の数が合わない、など） | 生かす | `null` | `true` |
| `profile` だけが読めない | 空 | **生かす** | `true` |
| `profile` の一部の項目がおかしい | 下のとおり、その項目だけ直す | 生かす | `true` |

- `profile` の直し方：数の文字列（`"50"`）は数に直す。ほかの数でない値は最初の値にする。範囲を外れた数は、名門度と回数は範囲に収め、最高順位と `lastSeed` は `null` にする。読めない区間の記録は、その区間だけ `null`（最初の値）にする。名鑑の壊れた1件は、その1件だけを捨てる。名鑑に同じ `id` が2件あれば、先にあるほう（古いほう）を残し、あとの1件を捨てる。`contracts` が、残った名鑑の `id` の契約の番号（`c3-m014` なら 3）のいちばん大きいものより小さければ、その番号まで引き上げる（次に足す `id` が重ならないように）。どれも `broken` は `true`
- `?seed=`・`?screen=`・`?preset=`・`?name=`・`?selftest` で開いたときは保存しない（読みもしない）

```js
ProfileView = {
  prestige, contracts, wins, bestRank,           // 契約を終えた回数、優勝の回数、総合の最高順位（なければ null）
  sections: [{ no, name, time, holder: { name, school } | null }],   // holder が null なら「前からの大会記録」
  alumni: [Alumnus], alumniMax                   // 新しい順。20人まで
}
```

| 残るもの | 決まり |
| --- | --- |
| 名門度 | 終わり方ごとに1回：名将 +20、続投の打診 +8、任期満了 +3、解任 −5。0〜100 に収める。接待でも同じ。効くのは勧誘の候補の初期能力（+名門度 ÷ 100 × 8）だけ |
| 名鑑 | 在学中に区間賞を取り、この契約の間に**卒業した**部員（最後の年の4年生を含む）。20人を超えたら古い順に消す |
| 記録 | 区間の記録は、`carry` で渡した値とこの契約での区間新のうち速いほう。1件もない区間（`null`）は最初の値を使う。最初の値は、`config.race.firstRecord`（適性80・激走）から、区間のタイムを出すのと同じ関数で計算する（`Dopa.race.firstRecords()`。`profile` には書かない）。通常と接待は分けない |

## 9. 画面の約束（tools/shot.mjs と e2e と品質ゲートが読む）

| 約束 | 中身 |
| --- | --- |
| `Dopa.ui.listScreens()` | 撮れる画面の名前の配列 |
| `Dopa.ui.listPresets()` | 見本の配列（`{ screen, preset }`）。`?screen=X&preset=名前` で開ける |
| `Dopa.ui.registerSelfTest(名前, fn, { screen })` | 自己テストの項目を足す登録口（`src/ui/testapi.js`。本番の1枚にも入る）。`fn(ctx)` は `true` / `false` / 文字列（不合格の理由）/ `{ ok, detail }` を返す。Promise でもよい。`screen` を付けるとその画面のときだけ動く |
| `Dopa.ui.runSelfTest()` | 登録された項目を走らせる（`src/ui/selftest*.js`。検査用の `dist/index.test.html` にだけ入り、本番の1枚には入らない）。全画面に共通の項目は `src/ui/selftest.js` |
| `<html data-ready="1">` | 起動が終わったら立てる。失敗したら `data-ready="error"` と `data-error` |
| `<html data-selftest="running" / "pass" / "fail">` | `?selftest` のとき。項目が0件でも `fail` |
| `<pre id="selftest-result">` | 自己テストの結果の JSON（`{ screen, viewport: { width, height }, passed, failed, results: [{ name, ok, detail }] }`） |
| `#app[data-screen="名前"]` | いま出ている画面 |
| `#app[data-screen-unknown="値"]` | 知らない `?screen=` が来たとき |
| `Dopa.ui.tapGuard.ms` | 連打よけの長さ（ミリ秒。既定は 400）。押して画面か局面が進んでから（2回押しのボタンは、1回目を押してからも）この間、`data-primary` と `data-confirm` のボタンを人が押しても（`event.isTrusted`）何もしない。見た目は変えない。開いた直後には効かせない。テストは 0 にしてよいが、連打よけそのもののテストは 0 にしない。M4 から、演出が終わったとき（飛ばしたときも）からも、同じ間よける（下の「演出」） |
| `Dopa.ui.motion.ms` | 演出の段ごとの長さ（ミリ秒）の表。`{ train: { reel, huge, dopa, open, awake }, qualifier: { wait }, race: { reel, slip, gap, rank, sash, sky }, result: { regret }, contract: { cheer } }`。書くのはここだけ（遊びの数値ではないので `config.js` には置かない）。テストは、途中を見るために長くしてよい |
| `#app[data-beat="名前"]` | 演出のいまの段。演出していないときは、この印がない |
| `#app[data-live]` | 演出が本当に動いているあいだだけ付く。段で止めた見本には付かない（動く CSS は、この印の中にだけ書く。例外は次の行だけ） |
| `#app[data-running]` | **T-637 から**。本番の画面で、終わらない動き（走者の足、降る雪と雨）を動かしてよいあいだだけ付く。演出中でなくても付く。付ける条件は3つとも：`race` の画面、動きを減らす設定でない、そのページで人が1回でも押したあと（`event.isTrusted`）。だから、開いただけの見本・`?selftest`・基準画像には付かず、止まった絵になる。終わらない動きは、この印の中にだけ書く。描き直しのたびに動きが最初に戻らないように、時計は `#app` の style（`--clock`）に置く。`#app` の**中身**は、この印があってもなくても同じ |
| `#app[aria-busy]` | 演出中だけ付く。読み上げを、最後の見た目の1回にするためのもの |
| `[data-weather="天候の key"]` | 天候の見た目（色と絵は CSS が持つ）。本番の画面の全体と台、天候の札、発表の札、区間エントリーの予報の行に付く。発表の段（`sky`）より前に、その日の天候を付けない |
| `[data-calm]` | 転倒の見込みの帯で、「落ち着け」を選んでいるあいだだけ付く（「落ち着けなら」のほうを強く見せる） |

### 画面側の目印（自己テストが読む）

| 目印 | 中身 |
| --- | --- |
| `data-primary` | その画面でふつうに進む主ボタン（企画書 V1） |
| `data-confirm` | 2回押しのボタン（途中の契約を消して新しく始める、など、取り返せない選択）。いちばん下の行に置かない |
| `data-nowrap` | 1行で見せる文字（能力名、秒差など）。折れたら不合格 |
| `data-name` | 部員と大学の名前。`"clip"` は末尾を「…」で省いてよい小さな枠 |
| `data-runner` / `data-mine` | **T-637 から**。本番の窓の走者1人。値は校名（`standings[].name` のまま）。自分の大学には `data-mine` も付く。**1区を走り終えて順位が出る段までは、値を空にする**（一覧の順は力の弱い順なので、校名を並べると、見せてはいけない「ライバルの力」が分かる） |
| `data-roster` / `data-field` | **T-638 から**。選手の一覧の入れ物（値は一覧の名前）と、その中の1人ぶんの項目（値は項目の名前）。1人ぶんは `data-roster` のすぐ下の `[data-person]`。共通の自己テストが、同じ一覧の全員で、項目の名前と順・左の位置（差 0.5px 以内）・行の高さが同じかを見る。行の形を途中で変えない（組が分かれていても、同じ一覧なら同じ値を付ける） |
| `data-allow-overflow` / `data-allow-scroll` | はみ出し／縦に1画面の検査から外す（意図したものだけ） |
| CSS の `--tap-min`・`--fs-min` | タップする場所の最小（44px）と、文字の最小（12px。企画書 U6） |

### 端末の使えない場所と、本番の高さの割り振り（T-640 から）

| 約束 | 中身 |
| --- | --- |
| CSS の `--inset-top`・`--inset-right`・`--inset-bottom`・`--inset-left` | 端末の使えない場所（時計や操作の帯）の幅。`src/styles/base.css` の `:root` の4行だけが `env(safe-area-inset-*, 0px)` を読む。**`env()` を書いてよいのはここだけ**で、ほかの CSS は必ずこの変数を通す（`tests/build/inset.test.js` が見る。ヘッドレスでは `env()` を変えられないので、道具がこの変数に値を入れて確かめる） |
| `tools/shot.mjs --sizes 幅x高さ+上+下` | 使えない場所のある大きさ。例：`402x874+116+34`（高さは端末の全体。使えるのは 724）。`--inset-top`・`--inset-bottom` に入れる。左右は入れられない。`+上+下` は省ける。画像の名前は `402x874-inset116-34`。既定の大きさは `390x844,360x640,402x874+116+34`。e2e は `tests/e2e/support.mjs` の `setDevice` で、同じ変数に入れる |
| `Dopa.ui.usable()`、`kit.room()` | 使える場所の上端と下端（`{ top, bottom }`）、使える高さ。自己テスト用（検査用の1枚にだけ入る） |
| 自己テストで、演出の終わりを待つとき | **決まった時間を待たない**（重い機械で落ちる）。`kit.untilDone()`（`Dopa.ui.selfTestKit`）を使う。演出が終わるまで、長くても5秒待つ。5秒を過ぎても失敗にはならないので、呼んだ側が結果を確かめる |

本番（`race`）の高さは、画面の高さではなく**残りの高さ**で決める：

- 入れ物は2つ。`stage`＝ `.race .body`（画面の高さ − 帯58・ボタン78 − 上下の使えない場所。424px より低くしない）、`road`＝窓の道（`.road`）。割り振りは `@container stage`・`@container road` で書く。`screen-race.css`・`race-view.css`・`race-board.css` の `@media` に `height` を書かない（同じテストが見る。幅の `@media` は書いてよい）
- `stage` の高さは式で書く（`flex: 1` で伸ばすと 0 と数えられ、`@container` がどれも効かない）
- **先に、次の走者（146px か 170px）と窓の道（92px 以上。`stage` がいちばん低い段だけ 76px 以上）をとり、余りを台と順位表へ回す**
- 区切りの数の正は CSS。おもなもの：順位表が9校になる `stage` 484px、全16校になる 604px（使える高さ 740px。T-641 で 644px ＝ 780px に上げる）。道は、100px 未満で札を詰め、155px 以上（幅360px 以上）で札を大きくする

見本（`listPresets()`）は、開くたびに同じ見た目になるようにする（乱数を固定し、時刻や終わらないアニメーションを入れない）。e2e が基準画像と許容0画素で比べる（S-01）。

### 画面の見本（`src/ui/samples.js`。UI の内部の約束）

見本は「条件」と「控えのシード」で書く。

```js
sample: {
  what: '4年目に総合優勝',                // 必ず書く。見せたいもの（合わないときの知らせに使う）
  seed: 11,                               // 控えのシード
  seeds: [1, 2, 3],                       // seed の代わり。契約を続けて終えたあとを見せるとき（最後の契約を until で止める）
  until: function (view) { … },           // 止まる所。省いたら契約の終わり
  want: function (view, before, kept) { … },   // 見せたいものがそろっているか。ちょうど true のときだけ合う。省いたら until だけ
  press: true,                            // 止まった所から1回押した「あと」の view で want を見る（演出の途中で止める見本）
  ai: { … }, school,                      // いつもの決め方・おまかせの大学から、変えるときだけ
}
ui.sample.find(sample) -> [使ったシード]
```

- `until` が真になる所ごとに `want` を見て、両方が真になった最初の所で止める。`before` は `press` のときだけ、押す前の `view`（ほかは `null`）。`kept` は `seeds` のときだけ、周回で残るものの `profileView`（ほかは `null`）
- 控えで合えばそれを使う。だめなら 1 から順に（`seeds` が n 個なら n 個ずつずらして）探し、最初に合ったものを使う。**エンジンを合計 45000手まで**進めてもなければ例外 → `data-ready="error"`。同じビルドなら、いつも同じものが出る
- `until`・`want` が読むのは `view`（と `kept`）だけ。順位や秒差などのちょうどの値を条件にしない。自己テストの「見本の条件」は、同じ条件を `ui.sample.fits` で見る（2か所に書かない）
- 控えを使わなかったら `<html data-sample-seed="見つけたシード">` が立つ。自己テストの中で探し直したものも含めて、`Dopa.ui.sample.moved`（`[{ what, seeds }]`）に残る。どちらも不合格にはしない。画面の担当は、終わる前に控えに書き写す（開くのが遅くなるため）

### 演出（M4。UI の内部の約束で、エンジンには関係しない）

- **先に進めて、あとから見せる**：押した時に、操作をエンジンに渡し、保存も済ませる。演出は、その結果を段（beat）に分けて見せるだけ。途中で閉じても、失うものは演出がないときと同じ
- **段の順**（名前は `data-beat` の値）：

| 画面 | 段の順 | 段がないとき |
| --- | --- | --- |
| `train` | `reel`（5本が左から順に止まる）→ `huge` か `dopa` → `open`（素質が1人ずつ開く。3つの区切り。1200ミリ秒以下）→ `awake` | 特大以上がなければ `huge`・`dopa` はない（両方あれば `dopa` だけ）。`open` は `opened` があるとき（その年の1回目）だけ。覚醒がなければ `awake` はない |
| `qualifier` | `wait` | 回す前の画面 |
| `race` | `reel` → `slip`（アクシデント。700ミリ秒）→ `gap`（先頭との秒差）→ `rank`（順位）→ `sash`（襷が渡る。次が繰り上げなら途切れる）→ `sky`（天候の発表。700ミリ秒） | いま走った区間でだれにもアクシデントがなければ `slip` はない。総合順位が変わらなければ `rank` はない（1区のあとは必ずある）。8区のあとは `sash` はない。`sky` は4区のあとだけ。`enter` で本番に入ったときは `sky` だけを通る |
| `result` | `regret`（悔いの1区間） | — |
| `contract` | `cheer` | `cleared` のときだけある |

- `slip` より前に、アクシデントを文字にも属性にも出さない。`sky` より前に、2日目の天候を出さない
- **本番の中継（T-637 から。段の名前・順・長さは変わらない）**：走者の場所と先頭との差は `gap` の段から、番号・順位表・「首位」・▲▼ は `rank` の段から新しくなる（順位が変わらない回は、`rank` の段がないので `sash` から。8区のあとは演出の終わりから）。それより前は、どちらも `cue.before.race` の値で描く。`gap` の段のあいだ、窓の番号の札は出さない（姿と番号が食い違わないように）。`gap` より前に、新しい場所を style にも書かない
- 窓と順位表が使うのは `standings`・`rank`・`leaderGap`・`ahead`・`behind`・`accidents`・`legs`・`rankHistory`・`weather` だけ。校どうしの差を、画面で引き算しない
- **出すとき**：動きを減らす設定（`prefers-reduced-motion: reduce`）でなく、**人が押して**（`event.isTrusted`）進んだときだけ。ページを開いた直後、`click()` で進んだとき、描き直しでは出さない。動きを減らす設定では、段を1つも通らず、すぐ最後の見た目になる
- **押したとき**（1つの決まり。全画面で同じ）：

| いつ | 人が押すと |
| --- | --- |
| 演出が始まってから `tapGuard.ms`（0.4秒）まで | どこを押しても、何も起きない（連打で演出を消さない） |
| そのあと、演出が終わるまで | どこを押しても、最後の見た目になる。それだけで、進まない・選ばれない |
| 最後の見た目になってから（終わっても、飛ばしても）0.4秒 | 主ボタンと2回押しのボタンだけ、受け付けない |
| そのあと | ふつうに押せる |

- 演出の途中で `click()` が来たら（自己テスト、テストの早送り）、演出を終わらせてから、そのままボタンに効く
- **最後の見た目は、演出がないときと同じ**：演出が終わったあとの `#app` の中身は、動きを減らす設定で同じ操作をしたときと同じ（印や要素を残さない）
- **見本で段を止める**：段ごとの見た目は、`data-beat` などの印だけで決める（アニメーションの途中の位置に頼らない）。見本は段を1つ選んで止める。動きを減らす設定でも同じ見た目になる。止めた見本を押すと、最後の見た目になる

### タイトルのシリーズの案内（S-09。UI の内部の約束で、エンジンには関係しない）

公開先のホスト名で、タイトル画面の下のほうに1行を出し分ける。見分けも文言も UI が持つ（エンジンの state・view には入れない）。

| 約束 | 中身 |
| --- | --- |
| 文言と見分けの文字 | UI の1か所（1つのオブジェクト）にだけ書く：ホスト名の終わり `.pages.dev`・`.github.io`、リンクの文言「ドパシリーズのほかのゲーム」、リンク先 `../`、案内の文言「新しい場所で遊べます：dopa-games.pages.dev（ここで遊んだ名鑑は引き継がれません）」。テンプレートから作るゲームは、ここだけを差し替える |
| `Dopa.ui.seriesLinkKind(hostname)` | 純粋な関数。`.pages.dev` で終わる → `'link'`、`.github.io` で終わる → `'moved'`、それ以外（空・`localhost`・`127.0.0.1`・`pages.dev.example.com` など）→ `null` |
| 見本なしの `title` | `location.hostname` を `seriesLinkKind` に渡して決める |
| 見本 `title:series-link` ／ `title:moved` | 見分けを `'link'` ／ `'moved'` に上書きする（ホスト名を見ない）。上書きは見本の中だけ |
| `[data-series="link"]` | `'link'` のとき。`<a href="../">`（`href` はちょうど `../`。`https://` もホスト名も入れない） |
| `[data-series="moved"]` | `'moved'` のとき。リンクにしない文字（`<a>` でなく、中にも `<a>`・`href` を持たない） |
| `null` のとき | 案内の要素を作らない（空の箱も置かない）。ふつうのタイトルの見た目は変わらない |

### URL の引数

| 引数 | 中身 |
| --- | --- |
| `?screen=名前` | その画面を直接開く |
| `?preset=名前` | その画面の見本 |
| `?seed=N` | 乱数のシードを固定する（このとき保存しない） |
| `?selftest` | 画面内の自己テストを走らせる |
| `?sim` | 同じエンジンで数万人分を回し、結果を出す（0.1 では作らない。`tools/sim.mjs` で測る） |
| `?name=long` | 名前の折れの確認。大学名を8文字の見本に、部員の名前を7文字（姓3・空白・名3）の見本にして見せる。`?screen=`（と `?preset=`）に付けて使う。UI が `view`（と、`title`・`records` が読む `runView`・`profileView`）の写しの名前だけを差し替え、`state` は変えない。部員の名前は、一覧の側でも7文字までにする |

### ビルドが書き入れる版（S-08）

`tools/build.mjs` は、`dist/index.html` と `dist/index.test.html` の `<head>` の中に `<meta name="dopa-version" content="（Dopa.config.version）">` をちょうど1つ書き入れる。版の正は `src/engine/config.js`（ビルドは config を実行して読み、数字を自分で持たない）。ハブ（`necoak/dopa-games`）の公開の仕組みがこれを読む。

## 9.5 自動プレイとバランス検証の入口

```js
Dopa.sim.choose(state, ai) -> action | null     // ai の決め方で、次の操作を1つ返す。終わっていれば null
Dopa.sim.career({ seed, mode, prestige, ai }) -> row
Dopa.sim.careers({ n, mode, prestige, ai, seedFrom }) -> [row]
Dopa.sim.summary(rows) -> { n, winRate, noSeedRate, dismissedRate, firstQualifierFailRate, meanRank, meanRankByYear: [4], unfinished, spinsOk }
```

- `ai`：`{ recruit: 'total' | 'pace' | 'type' | 'mark' | 'gamble' | 'safe' | 'rough' | 'random', policy: 'random' | 方針の key, lineup: 'fit' | 'forecast' | 'total' | 'random' | 'auto', call: 'none' | 'smart' | 'push' | 'snow' | 'advised', swap: 'none' | 'morning' }`（`swap` は省いたら `'none'`。`'rough'` は参考だけ）。それぞれの中身は `docs/backlog.md` の「自動プレイの決め方」・「自動プレイの決め方（改造）」・「段2の不変条件と、自動プレイ」（重なる所は、あとのほうが正）。`recruit: 'random'` は、6人から重なりなしで3人を抽選する。`choose` は、素質が開いていない人は `read.odds` の確率と `config.member.paces` の倍率から期待値を出し、型は `sections` から引く（`Dopa.member.typeOfSections`）。`fit` は、`view.entry.fits` の `sec` の合計がいちばん小さい並び（総当たりとの突き合わせも `sec` で行う）。`choose` が**決めるのに読むのは `view` と `config` だけ**（人が知らない値を使わない。`state.seed` は、AI の抽選の種にだけ使う）
- AI の抽選は、`state.seed` から、ゲームとは別の名前の流れ（`'ai'`・用途・年・番号）で引く。部員の名前は種に入れない。同じ `seed` なら、どの AI でもライバルと候補は同じ（I7 は同じ `seed` どうしで比べる）
- `row`：`{ seed, mode, ending, wins, seeds, bestRank, years: [{ year, exempt, passed, ran, rank, spins, picked, fitSec, weak, marked, weather, power, slips, swaps, rivalSlips, topSlip, handoffsLost }], spins, ended }`。`picked` は `[{ type, read, pace, marked }]`（その春に選んだ3人。`pace` は本当の素質。**測るために `state` から取る**ので、`choose` には渡さない）。`fitSec` は、`enter` で渡した並びの `fits` の `sec` の合計（走らなかった年は `null`）。`weak` は `[区間の番号]`、`marked` は印の付いた候補の数。`weather` は `{ out, back }` の天候の key、`power` は**実力順位**（天候も役もアクシデントもないときの合計で、16校を並べた順位。測るために state から取る）。どちらも、走らなかった年は `null`。`slips`・`rivalSlips` は自校・ライバルのアクシデントの数、`topSlip` は力の上位3校のどれかに起きたか、`swaps` は朝の入れ替えの数、`handoffsLost` は繰り上げの数。`passed` は、予選会が免除の年は `null`。`rank` は、正月を走らなかった年は `null`
- `winRate` は、優勝が1回以上の割合（解任で終わったものも含む）。クリアの割合とは別
- 平均順位（`meanRank`・`meanRankByYear`）は、正月を走った年だけで数える。走った年が1つもなければ `null`
- 朝の入れ替えの AI（`'morning'`）は、期待値が `config.sim.morning.minGainSec`（1秒）以上よくなるときだけ入れ替える
- `tools/sim.mjs` は、この入口だけを使って企画書「バランス設計」の不変条件を測る（`docs/dev-plan.md` 8節）。画面の見本は `choose` で局面を進めてよい（`ui` にゲームの判断を書かない）

### 勧誘の `config` の置き場（`--set` で動かす道にもなる）

| 道 | 中身 |
| --- | --- |
| `member.paces.<key>` | `label`・`growthTimes`・`note`・`mood`（`'hit'`：天才・晩成、`'even'`：早熟・凡才、`'miss'`：サボり癖）・`awakenTo`（サボり癖だけ `'normal'`。改心の先） |
| `member.stakes.<small・mid・big>` | 賭けの大きさの `label`・`level` |
| `member.tiers.<high・mid・low>` | `initial`（+9・0・−8）と `reads.<key>`：`label`・`share`（段の中の割合）・`stake`・`paces.<key>.prob`（合計 1、どれも 0.01 の倍数） |
| `recruit.tiers` | 候補6人の段（高い2・ふつう2・低い2） |
| `recruit.suitFrom` 0.8、`recruit.weak` `{ max: 2, secondFrom: 0.5 }` | 向く区間と弱点の決まりの数 |

- 確率の合計が 1 でない `config` は、`Dopa.member` が例外を投げる（`--set` で片方だけ動かしたときの取り違えを防ぐ）
- 素質の倍率は、**練習のスピンの中では**役の伸びにだけ掛ける（覚醒の +8 には掛けない）。1年目に残っている部員は、学年が1つ上がるごとの +8 にも掛ける
- 段・見立て・素質は、1節の表のとおり別々の名前の流れから引く。型と能力の流れは、引く数も順もいまのまま

### 天候・アクシデント・称号の `config` の置き場

| 道 | 中身 |
| --- | --- |
| `race.weathers` | `key` を持つ配列（先頭が晴れ）。`label`・`note`・`effects`（`sections`：区間の番号の一覧、`mix`：`{ ability, weight }` か `null`、`tierTimes`：役の重みの倍率）。書いていない区間は、晴れと同じ |
| `race.forecasts` | `key` を持つ配列。`label`・`weight`（型の重み）・`odds`（`{ key: 天候, prob }`。合計1、どれも 0.01 の倍数。合わなければ `Dopa.race` が例外を投げる） |
| `race.accident` | `weather`（`'snow'`）・`sections`（`[4, 5]`）・`base`・`baseRough`・`slope`・`range`・`sec`（長さの幅）・`kinds`（`key` を持つ配列。`fall` 転倒は `from` 150秒から、`stuck` 立ち往生は 270秒から。短い順に書き、秒が `from` 以上のもののうち、いちばん下の呼び名になる） |
| `call.kinds.<声>.accidentTimes` | アクシデントの見込みに掛ける倍率（「落ち着け」0.5、「行け！」1） |
| `race.rivals.rough`・`race.rivals.staminaSpread` | ライバルの悪路 ＝ `base` ＋ `pull` ×（その年の力 − `base`）＋ ぶれ `spread`。スタミナ ＝ その年の力 ＋ ぶれ |
| `race.swapsPerDay` | 朝の入れ替えの回数（1日に1） |
| `title` | 称号の名前と見せる順（`kinds`）、本番力の +3（`nerveGain`） |
| `sim.morning.minGainSec` | 朝の入れ替えの AI の線（1秒） |

`--set` では、配列の中を `key` で指せる（例：`race.accident.kinds.stuck.from=300`）。

## 10. 変えるとき

この約束を変えるときは、PM の承認が要ります（`CLAUDE.md`）。変えたら、この文書と `docs/decisions.md` の両方を直してから、エンジンとUIの担当に伝えます。

## 11. 改造で変える約束（D-030〜D-038。`docs/remodel.md`）

**読み方**：いま作っているのは **11.5節**（選びの材料。段2のエンジンの上。声の札・得意な天候・去年の区間は、その終わりのほう）と、そのあとの **11.6節**（個人メニューと夏の行き先。段3のエンジンの上）。11.7節（毎年の契約更新）・11.8節（顔とプロフィール）は、いつ作るかがユーザーの返事待ち。段1・段2の約束は、本文（1〜9.5節）に写した。段3の実装（`docs/backlog.md` の T-631〜T-636）が終わるまで、本文と食い違う所は **11.3節が勝つ**。段3の終わりに PM が本文へ写し、11.3 を縮める。規則と数値の正は企画書。

コードとテストの注にある「11.1節」「11.2節」は、次の所に写してある（節の番号は使い回さない）。

| 前の節 | 写した先 |
| --- | --- |
| 11.1（段1の別名） | なくなった（T-621 で消した）。素質・見立て・向く区間・弱点・印は7節、`mood` は6・7節、AI と `config` は9.5節 |
| 11.2 天候・予報・アクシデント | 7節（Weather・Forecast・entry・race・Run）、6節（イベント）、9.5節（`config`） |
| 11.2 乱数 | 1節の表と「守ること」5〜7 |
| 11.2 朝の入れ替え | 5節（`swap`）、7節 race の `swap`・`swaps` |
| 11.2 称号 | 7節（Title・`titles`・`honors`）、8節（保存） |
| 11.2 見せてはいけない値、自動プレイ、演出 | 7節の終わり、9.5節、9節 |

### 11.3 段3の約束（お金・行き先・営業・スポンサー。T-631〜T-636）

**行き先と自動プレイの所は、11.6節が勝つ**（夏だけになり、`blocked`・`sold`・`perYear` は消える。費用も替わる）。お金・スポンサー・保存の読み替えは、ここが正。

**論点 R3-1〜R3-17（`docs/backlog.md`「段3の論点」）は推奨どおりに決まった（D-039・D-040）。** 約束を**変える**（方針を行き先に替える、`qualifyChance` の意味を変える）ので、作る前にシニアPM の点検を通した（2026-12-25）。

変えないもの：区間の数、スピンの数（12・11・4）、局面（phase）、リールの本数、段（beat）の名前と長さ、`pack` の版（2）、勧誘の約束（R3-3。候補に費用は付かない）。

#### なくなるもの

| いま | 段3で |
| --- | --- |
| 操作の `policy`、`config.train.policies`・`defaultPolicy`、`view.train.policy`・`policies`、`last.policy` | `place`・`places` に**替える**（別名は残さない）。前回の行き先は覚えない（R3-6） |
| `config.train.camp`、`view.train.camp`、`last.camp` | 消える。夏だけの倍率はなくなる（R3-1） |
| AI の `policy` | `place` に替える |

#### 行き先と操作

```js
{ type: 'train', place: 'home' }        // 行き先を選んで1回スピンする。'home' | 'cross' | 'altitude' | 'abroad' | 'sales'

view.money = { amount, sponsors, sponsorsMax }    // いつも入っている。部費（万円の整数）、スポンサーの社数、その上限（5）

view.train = {
  done, index, count, reels,            // いまのまま
  places: [Place],                      // 5つ。config の表の順。先頭は、いつも自校。3回終わったあと（done）は []
  last                                  // 直前の1回。policy・camp の代わりに place（key）と sponsor を持つ
}
Place = {
  key, label, name,                     // label は札の短い名前（「高所」）、name は「高所トレ」
  cost, income,                         // 万円の整数。使わない・入らないなら 0
  effects: [{ ability, times }],        // 伸びの倍率。書いていない能力は1倍
  injuryTimes,                          // 故障の倍率
  jackpot,                              // 5本のうち1本でも特大以上が出る見込み（整数の%。モードの倍率も入れたもの）
  chance: 数 | null,                    // この回をここにして、残りの回を自校で回したときの、秋の予選会の突破の見込み（1〜99 の整数、%）。免除の年と、blocked のときは null
  sponsors: 0 | 1,                      // 行くと増えるスポンサーの社数。上限に着いていれば 0
  blocked: null | 'money' | 'used'      // いま選べない理由。部費が足りない／今年はもう行った（営業は年1回）
}
last.sponsor = null | { before, after }  // 営業のとき。上限なら before と after が同じ
```

- 自校は、いつでも選べて、`cost` は 0。だから行き詰まらない。営業は `cost` 0・`income` 60
- `actions`：先頭は**自校**。そのうしろに、`blocked` が `null` の行き先を表の順。選べない行き先は断る（理由つき。`state` はそのまま）
- 処理の順：部費を引く → スピン（伸び → 覚醒 → 改心 → 故障）→ 営業なら部費を足し、スポンサーを足す。故障で伸びない部員がいても、費用は同じ
- **乱数は1つも足さない**。海外の「特大以上が3倍」は役の**重みだけ**を替え、引く回数と順は変えない（モードの倍率と掛け合わせる。接待なら9倍）。だから、同じ年・同じ回なら：自校・クロカン・高所・営業の役は同じで、**海外の役は、どのリールも自校より悪くならない**
- **`qualifyChance` の意味を変える**（R3-7）：秋の練習が終わるまでは「**残りの回を全部自校で回したときの**、秋の予選会の突破の見込み」。いまは「いまの部員のままなら」で、1年目の春に 16% などと出るが、実際は7〜8割が突破する。秋の練習が終わったら、いまと同じ（`canRun` の部員だけで数える）。`places[].chance` は、同じ計算で、次の回だけをその行き先にしたもの。だから先頭（自校）の `chance` は `qualifyChance` と同じ
- `recruit` の局面の `qualifyChance` は `null`（部員が9人しかいない。どの画面も読まない）
- 見込みに使ってよいのは、見えている値だけ（能力、開いた素質、開いていない人は見立ての確率、`config`）。`seed` にも関係しない。故障・覚醒・伸びのぶれ・リールのぶれも入れ、`config` から導く（合わせ込んだ定数を置かない）。計算のしかたは dev-engine が決め、当たり具合を確かめる（T-632 の完了条件）
- ファイル：見込みは `src/engine/outlook.js`（`Dopa.outlook.chance`）、部費とスポンサーは `src/engine/money.js`（`Dopa.money.budget`・`addSponsors`）。持ち主は dev-engine。画面は使わない

#### お金とスポンサー

```js
Budget = {
  income,                                              // 来年の春に入る部費（万円）。items の合計
  items: [{ key, label, amount }],                     // 'base' 大学から | 'result' 今年の成績 | 'sponsor' スポンサー。0 でも入れる
  sponsors: { before, after, max }                     // 今年の成績での増減。上限なら before と after が同じことがある
}
view.result.budget    = null | Budget                  // 契約の最後の年は null
view.qualifier.budget = null | Budget                  // 予選会に落ちて、来年があるときだけ
```

- 春の部費 ＝ 残り ＋ 収入。収入は、年が変わるとき（`next` → `startYear`）に入る。1年目の春は「成績なし」で、大学 ＋ 0 ＋ スポンサー2社。予選落ち（`failed`）と同じにしない（社数は減らさない）
- **先にスポンサーの増減、次に収入**：今年シード権を取って1社増えたら、来年の収入は増えたあとの社数で数える
- 社数は 0〜5。増える・減るは、上限と下限で止める。優勝した年は +2（シード権 +1、優勝 +1）
- 契約の終わりの残りは、どこにも数えない・残さない（R3-11）。`view.contract` は変えない
- `budget` は、年を終えるときと**同じ関数**で計算する（画面に出した額と、実際に入る額が食い違わないように）

イベント（6節に足す）：

| type | いつ | 中身 |
| --- | --- | --- |
| `sponsored` | 営業に行った練習（`reelStopped` のあと、`opened` の前） | `before`、`after`、`income` |
| `yearStarted`（足す） | いまのまま | `income`、`money`（入ったあとの部費） |

#### state と保存

- state に `money`（0以上の整数）と `sponsors`（0〜上限）を足す。`train` は `{ done, sold, last, teamDelta }`（`sold`：今年、営業に行った。`policy` は消える）
- **state の版は 5。版4 の途中の契約は、捨てずに読み替える**（R3-14）：`sponsors` は、はじめ1社から、終わった年の成績を順に当てて数え直す。`money` は、その春の収入だけ（前の年からの残りは 0）。`train.policy` は捨てる。読み替えたら `broken` は `false`（ほかに直した所がなければ）。読み替えたものを書くのは、いつもの時（次の春か、契約の終わり）
- 読み替えは読み込み（`unpack`）の中で、`budget` と同じ関数で数える。読み替えただけで `broken` を `true` にしない（いまの `run !== data.run` の見方だと必ず真になるので直す）
- 版4 より前は、いまと同じ（`run` は `null`、`broken: true`）。名鑑・記録・名門度は、何も変えずに読める

#### 見せてはいけない値（7節に足す）

| 値 | いつまで |
| --- | --- |
| リールの役（どの行き先なら何が出るか） | 回すまで。`jackpot` と `chance` は、`seed` に関係しない値 |
| 開いていない素質が、`chance` から分かること | 最初の練習まで。見立ての確率だけを使う（素質だけを替えた state で、`view` が1文字も変わらない） |

#### `config` の置き場（値は出発点。R3-2 で決め、T-633 で測って動かす）

| 道 | 中身 |
| --- | --- |
| `train.places` | `key` を持つ配列（先頭が自校）。`label`・`name`・`cost`・`income`・`effects`・`hugeTimes`（特大以上の重みの倍率）・`injuryTimes`・`sponsors`・`perYear`（年に何回まで。なければ `null`） |
| `money.base` 100、`money.results` | 大学からの分、前の年の成績ごとの分（`failed` 0・`ran` 20・`seeded` 40・`top3` 60・`won` 80）。`money.topRank` 3（「3位以内」の3） |
| `money.sponsor` | `income` 20（1社あたり）・`start` 2・`range` `[0, 5]`・`change`（`failed` −1・`seeded` +1・`won` +1） |

#### 自動プレイ（9.5節を変える）

- `ai.place`：`'random'`（選べる行き先から抽選。営業は除く。I1〜I17 の既定）、行き先の key（選べない回は自校）、`'use'`（使い切り）、`'sell'`（1年目の春だけ営業、ほかは使い切り）、`'sellAlways'`（毎年の春に営業、ほかは使い切り）。中身は `docs/backlog.md`「段3の不変条件と、自動プレイ」
- `row.years[]` に足す：`places`（3回の行き先の key）、`income`（その春の収入）、`huge`（回ごとに、特大以上が1本でも出たか。真偽 × 3）、`money`・`sponsors`（**その年の成績で動く前**の残りと社数。練習の費用と営業のぶんは入っている。来年の収入と、シード権・優勝・予選落ちでの増減は入っていない）。`row` に `moneyLeft`（契約の終わりの残り。最後の年の `money` と同じ）
- **`use` の「違う行き先」の数え方**：残りの回の組と、**すぐ前の1回**に行った所を合わせて、何種類あるか（2回前は数えない）。前の回が営業なら、どの組にも同じだけ足されるので、比べ方に効かない。費用も種類も同じなら、表の先のものが多い組。組の中で費用が同じなら、表の先から行く
- **`ai.place` は省けない**：省くか、知らない key を渡すと、最初の練習の回で例外になる（既定に落とさない）。いつも書く（ふつうは `'random'`）
- 自動プレイが読む `view` は `{ lazy: true }`（3節）。重い項目を `view` に足すときは、`season.js` の `put` に入れる

#### 画面の目印（9節に足す）

- 行き先の札は `data-key="place-<key>"`、台に `data-place="<key>"`（色は CSS）。**はずれでも当たりでも、行き先ごとの見た目は同じ**（止まるまで分からない）。段は足さず、長さも変えない

### 11.5 選びの材料（D-044〜D-049。T-640・T-641・T-639・T-642。段2のエンジンの上）

**足すだけ**：操作・局面・乱数・タイム・`state`・保存の形は、1つも変えない。論点 R5（`docs/backlog.md`「試遊の直し」）が推奨どおりなら、の形。計算は、見えている値と `config` だけで行い、**おすすめ・見込み・理由は全部 view にある**（画面で計算しない・選ばない）。

いまの作り（2026-12-26。`handoff` は合格（T-640）、ほかは検証前。段2と段3のどちらのエンジンにもある）：**ある** ＝ `recruit.sections`、`train.last.members`、本番の `handoff`・`field`・`ours`・`ask`・`choices`・`callSec`、`ai.call` の `'advised'`。**まだない** ＝ `recruit.plans`、`policies[]` の見込み、`train.sections`、`last` の `sections`・`sec`・`expected`（T-639）、`entry.best`・`race.advice`（T-642）。

```js
Reason = { key, section: SectionRef | null }           // 理由の種。文は画面が key ごとに1つ持つ（config に文を置かない）

// 勧誘（T-639）。先頭がおすすめ。3つ（どの2つも、少なくとも1人違う。作れなければ2つ）
view.recruit.plans = [{
  key: 'fill' | 'now' | 'gamble',                      // 弱い区間を埋める | すぐ走れる | 大化けに賭ける
  picks: [index × 3], best: true | false, reason: Reason,
  next: [{ no, id, value, rank }],                     // この案の3人のうち、来年の正月に走る見込みの所（契約の最後の年は、今年の正月）
  grown: { value, rank },                              // 4年生（か契約の終わり）での、3人の総合の平均の見込み
  spread: null | { index, hit: { value, rank }, miss: { value, rank }, percent }   // 賭けの案だけ。賭けがいちばん大きい1人（index は候補の番号）。percent は hit になる確率
}]

// 練習（T-639。段2の方針のまま）。策は policies に足す
view.train.policies[] += { sec, sections: [sec × 8], order, best, reason }   // order：1〜3 ＝ 画面に出す札の順（1 が best）、出さないものは null。次の回の見込み：8区間の合計と、区間ごとに速くなる秒（0以上の整数）
view.train.sections                                    // 7節 recruit の sections と同じ形（いまの部員12人）
view.train.last += {
  members: [{ memberId, abilities: [{ key, before, value, rank, gain }] }],   // 全員。覚醒のぶんも入る
  sections: [{ no, memberId, before: { value, rank }, value, rank, sec }],    // 回す前の表で走る人の、適性の前と後、速くなった秒（並びは回す前のまま）
  sec, expected                                        // 合計の秒と、回す前に見せていた見込み
}

// 本番（T-640・T-641）
view.race.handoff = { limitSec, leftSec, lineSec, counts }   // 襷が途切れる線（D-052。復路の中継所だけ）。counts：次に走る区間のあとの中継所で、途切れることがあるか（5・6・7区の前だけ true）。false なら leftSec・lineSec は null
                                                       // leftSec：線まであと何秒か（道の上の差で。0以下なら、いまの中継所で線に届いて途切れた。差が縮むのは次の区間から）。lineSec：順位表（合計の差）の中の、線の位置。ふだんは limitSec と同じ。差が縮んでいる校では、それより大きい
view.race.massStart = null | { limitSec, names: [校名], mine }   // 復路の一斉スタート。5区の前だけ。だれもいなければ null
view.race.field = null | { section, order, rows: [{ order, name, isMine, value, rank }] }   // 次の区間を走る16校の強さ（強い順。同じなら自分 → 一覧の順）。外の order は自分が何番目か、rows の order は1から16。value は 1〜100 の整数。走り終えたら null
view.race.ours = [{ section, memberId, value, rank, order }]                                // うちの8区間。order は16校の中で何番目か。朝の入れ替えで変わる
view.race.ask                                          // 次の区間の前に、声を聞くか（config.call.ask ＝ [4, 5, 8]）。声の残りが 0 なら false
view.race.choices = [] | [{ call, pass, passed, slip, best, reason }]   // ask のとき、いつも3枚。call は 'push' → null → 'calm' の順。pass：前を抜く見込み、passed：後ろに抜かれる見込み（0〜100 の整数の%。前がいなければ（首位）pass が、後ろがいなければ（最下位）passed が null）。slip は、転倒の見込み（整数の%。雪の4区・5区だけ。ほかは null）。reason は best の札だけに付く（ほかは null）
Run += { callSec }                                     // 声をかけたので、声なしより何秒変わったか（負が速い）。声なしなら null

// 区間エントリーと、朝の入れ替え（T-642）
view.entry.best = [id × 8]                             // いちばん速い並び（走れる部員だけ。天候は見ない）。auto は、自動プレイのために残す
view.race.advice = null | { section, out: { id, name }, in: { id, name }, sec, slip: null | { out, in }, reason }   // 期待値が config.race.advice.minGainSec（15秒）以上よくなる朝だけ。sec は何秒よくなるか（正）。reason.key は 'slip'（外れる人は転倒しやすい）・'weather'（入る人はその天候に強い）・'fast'（入る人のほうが速い見込み）
```

- **見せてよい値に変える（T-641 と同時に、7節「見せてはいけない値」の表を直す）**：ライバルの**区間ごとの強さ**（適性。`config` の範囲に収めた整数とランク）。`race` の局面だけ。**いままでどおり見せない**：ライバルの悪路・スタミナ・当日の出来・役・転倒、まだ走っていない区間のタイム、発表前の天候。`entry` までは、強さも見せない
- **本番（T-641）の決まりは、下の「本番（T-641）」**
- エンジンは、聞かない区間の `call` も、いままでどおり受ける（3回まで）
- `callSec` は、当日の出来とアクシデントの数をそのままにして、走った区間の決まりで計算し直す（悔いの1区間と同じ関数）。走り終える前には、どこにも出さない
- 勧誘の見込みは、候補の総合・向く区間・見立ての確率から出す（`Dopa.member.typical`）。5つの能力と素質は読まない。確かめ方は、7節「素質を漏らさない」の1を、`plans` にも広げる
- 案の決まり（R5-1・D-050）：先頭が `best`。おすすめは `fill`、**契約の最後の年だけ `now`**。計算に使う候補の総合は、画面に見せている整数（小数のまま使うと、見せていない能力の違いが案に出る）
- **T-639 の決まり（D-051）**
  - 案：`fill` ＝ 補強の印の決め方（`mark`）、`now` ＝ 総合の高い3人（`total`）、`gamble` ＝ 賭けの大きい3人（`gamble`）。同じ3人になったら1つにまとめ、おすすめの側の key を残す（案は2つか3つ）。`reason` は全部の案に付ける
  - 理由の key：勧誘 `fill`（弱い区間を埋める）・`fillNext`（いちばん弱い区間に向く子がいないので、次に弱い区間を埋める。`section` は埋める区間。いない区間は `weak[0]`）・`now`・`gamble`。練習 `weak`（弱い区間に効く）・`fast`（いちばん速くなる）
  - `next`：来年の新入生は数えない。いまの部員は素質の倍率、3人は見立ての期待値で伸ばし、いちばん速い並びで。理由の区間が先、あとは区間の番号順
  - `spread`：`hit` ＝ 当たりの素質の平均、`miss` ＝ 残りの平均
  - 伸びの見込み：`train.js` に「1人の、1回の伸びの期待値」を1つ（役の平均 × 倍率 × ぶれの平均 × 素質（開く前は見立ての期待値）＋ 覚醒。100 で止める。故障中は 0）。倍率は引数で受ける。5千回の平均と ±10% 以内
  - 練習のおすすめ：見込みの秒が大きい順に3つ。1つ目と2つ目の差が1割以内なら、いちばん弱い区間（`gain` が最大）の秒が大きいほうを `order: 1` に
  - `last.sections`・`sec`・`expected` は、回す操作の中で計算して `state.train.last` に入れる（春はいつも `null` なので、保存の形も版も変わらない）
  - 段2の `light` をやめ、段3と同じ `lazy`（読まれたときに作る）に
  - 作ってみて決まったこと（relay。検証前）：
    - `policies[]` の `reason` は `order: 1` の1枚だけ（ほかは `null`）。3回終わったあとは `sec`・`sections`・`order`・`reason` が `null`、`best` が `false`
    - `weak` は、いちばん弱い区間に効くとき（その区間の秒は必ず1以上）。いちばん速い札とは限らない。その区間が0秒なら `fast`
    - `fillNext`：弱点のどれにも向く子がいない春に、次に `gain` の大きい区間に向く子を先頭に入れる
    - `picks` は選んだ順（`fill` は向く子、`gamble` は `spread` の1人が先頭）。案の順は、おすすめ、あとは `fill` → `now` → `gamble`
    - `next` は1〜3年目は2〜3件、最後の年は `[]` のことがある。`last.sections`・`sec`・`expected` は、前の版の保存では `null`
    - `season.apply(state, action, { brief: true })`：自動プレイだけが使う。結果の秒の計算を省く。画面は渡さない
    - 数は `config.train.advice`（`cards`・`closeShare`・`basis`）
- 自動プレイ（段3のエンジンでの全部は 11.6節）：`ai.recruit`・`ai.policy`（段3のエンジンでは `ai.place`）・`ai.lineup`・`ai.call`・`ai.swap` に `'advised'`（いつもおすすめ）を足す。いまあるのは `ai.call` だけ：`choices` の `best` の `call` を返し、聞かれない区間は声なし。4節の表の、声かけの行は「聞く区間だけ」に直す

**声の札：作ってみて決まったこと（relay。検証前。D-066。上と食い違う所は、こちらが勝つ）**
- 札の key：`push`（行け！）・`calm`（落ち着け）・`water`（給水）・`cheer`（大声援）・`front`（前に付け）・`secret`（秘策）・`zone`（ゾーン）。`config.call.rares`（レア度の低い順）
- `choices[]`・`plain` の「8位以内で渡す％」は `top8`（1区の前だけ。ほかは `null`）。`plain` は走り終えたあと `null`
- `reason.key`：`sure`・`slip`・`chase`・`guard`・`both`・`even`。`chase`・`guard` は、その％が3枚の中でもいちばんのときだけ。`both` は、どちらかが声なしよりよいが、いちばんではないとき
- `moves.from` は配列。給水の「暑い日」は、粘り 0.6倍も残る
- 札の流れの「何回目の配りか」は1から。`row.years[].calls` は `[{ key, deals } × 8]`
- なくなったもの：`ask`・`callsLeft`・`callsMax`・`config.call.ask`・`max`・声なしの札
- `config.race.rivals.paceSec`（いまは仮の 22）：ライバルの全区間がその秒だけ速い。見込みの％にも入る。見えている強さは変わらない。決まりだけを見るテストは `tests/helpers/engine.js` の `loadEngineEven()`
- 自動プレイの `call`：`none`・`advised`・`dealer`（4区から激レアを狙って引き直す）・`early`（1区から）・`rarest`・`random`

#### 勧誘の表（T-648。D-057）

`view.recruit.plans` はなくす（自動プレイの `ai.recruit` の `'advised'` は、下の `suggest` を3回）。`recruit.sections`・`weak` は残す（練習・自動プレイが使う）。

```js
view.recruit.grid = {                                   // 選んでも変わらないもの
  isLastYear,
  now: [{ no, memberId, value, rank, leaves }],         // いま走る人（recruit.sections の runner と同じ）。leaves：4年（来年いない）
  members: [{ memberId, grade, leaves, at: no | null, now: [{ value, rank } × 8], next: null | [{ value, rank } × 8] }],   // 4年 → 3年 → 2年（同じ学年は state の順）。at：いま走る区間。next：来年の正月の見込み（4年は null）
  candidates: [{ index, next: [{ value, rank } × 8], grown: { value, rank }, spread: null | { hit, miss, percent } }]     // next：来年の正月（最後の年は今年の正月）の見込み。grown・spread：契約の終わりの総合の見込み
}
Dopa.engine.recruitBoard(state, picks) → {              // picks：取った候補の番号（0〜3人。順は問わない）。state は変えない
  next: [{ no, id | null, isNew, value | null, rank | null, down }],   // 来年の並び（いまの2・3年と picks で、いちばん速い並び）。人が足りない区間は id が null（「抜け」）。down：いま走る人が4年で、来年の見込みがいまより低い
  suggest: null | { index, reason: { key, section }, sec }             // 次におすすめの1人（picks が3人なら null）
}
```

- 見込みの出し方は D-051 の5のまま（`advice.grow`）。候補は `advice.fromCandidate`（見えている総合・向く区間・見立てだけ）
- 人が8人に足りないとき：能力0の人を足して並べ、その人の区間を「抜け」にする（係数の小さい区間から空く）
- `suggest`：残りの候補を1人ずつ足してみて、来年の並びの合計の秒がいちばん縮む人（最後の年は、今年の正月の並び）。同じなら、契約の終わりの見込みが高いほう。だれを足しても縮まなければ、契約の終わりの見込みがいちばん高い人
- `reason.key`：`empty`（その区間を走る人がいない）・`leave`（4年が抜けて、いまより弱くなる）・`faster`（その区間が速くなる）・`grow`（来年は控えの見込みだが、いちばん伸びる）・`bench`（最後の年で、正月は控えの見込み）。`section` は、その人が足した並びで走る区間（`grow`・`bench` は null）
- 重さ：勧誘の画面を1回描くのに、端末で困らないこと（このコンテナで `grid` と `recruitBoard` を合わせて 5ミリ秒以内）

**勧誘の表：作ってみて決まったこと（検証前。上と食い違う所は、こちらが勝つ）**
- `suggest.reason.section`：本人の区間がよくなるならそこ。ならなければ、実際によくなった区間（埋まった「抜け」、なければ秒の上がりがいちばん大きい所）。本人が走る区間は `next` の `id` で分かる。1秒も縮まないか、表の数がどこもよくならなければ `grow`・`bench` で `sec: 0`
- `suggest.sec` は画面に出さない（「抜け」があるうちは、能力0と比べた大きな数になる）
- 最後の年は `grid.members[].next` を4年も含めて全員ぶん出す（今年の正月）。`down` は全部 `false`。「抜け」も `down: false`
- `recruitBoard` は、勧誘の局面でない・知らない番号・重なり・4人以上なら例外
- `joined` の部員にも `like`・`face` が付く。`entry.lit` は走れる部員だけ。`state.lastRanks`（去年の区間順位）・`day.likes`。`config.race.likes`

#### 本番（T-641）

**聞く区間・3回まで・声なしの札・おすすめの決め方・理由の key は、下の「声の札（T-649）」が替える。** 見込みの計算は、ここのまま使う。

**抜く・抜かれる見込みの計算**（抽選しない。強さは見せる整数、自分の部員の本番力と悪路は小数のまま使う）：

| 使うもの | 自分 | 相手（すぐ前・すぐ後ろの校） |
| --- | --- | --- |
| 強さ | 天候を見ない適性（見せる整数）の差 × 区間の係数。**天候で適性が変わるぶんは入れない** | 同じ |
| 役の確率 | 本番力 ＋ その札の声 ＋ 発表した天候 | 本番力50（`race.rivals.nerve`）・声なし ＋ 同じ天候 |
| 転倒（雪の4区・5区） | 部員の悪路 ＋ その札の声 | **見えている強さから見込んだ悪路**（`race.rivals.rough` の `base ＋ pull ×（強さ − base）`）で数える。本当の悪路は使わない |
| いまの秒差 | `ahead.gapSec`・`behind.gapSec`。同じ秒なら自分が上（前には追いつけば抜いた、後ろには追いつかれただけなら抜かれていない） | — |

ライバルの本当の悪路・スタミナ・出来は使わないので、雨と雪の日は少しずれる。

**おすすめの決め方**（PO が 2026-12-26 に変えた。首位も同じ決まり。比べるのは見せる整数）：

1. 点 ＝ `pass − passed`（`null` は 0。だから首位は `passed` だけ、最下位は `pass` だけで比べる）
2. 点がいちばん大きい札が、声なしより `config.call.adviceMargin`（2）を**超えて**大きければ、その札（「行け！」と「落ち着け」が同点なら「行け！」）
3. そうでなければ声なし。ただし**雪の4区・5区**では、「落ち着け」の点が声なしより悪くても 2 以内なら、転倒が減る「落ち着け」

**`reason.key` の6つ**（`section` は、いつも次の区間。文は画面が key ごとに持つ）：

| key | 札 | 意味 | 一緒に見せられる数（必ずある） |
| --- | --- | --- | --- |
| `chase` | 行け！ | 声なしより、前を抜く見込みが増える | `ahead` の校名と秒差、`pass`（声なしより大きい） |
| `away` | 行け！ | 声なしより、抜かれる見込みが減る（引き離す） | `behind` の校名と秒差、`passed`（声なしより小さい） |
| `steady` | 落ち着け | 前を抜く見込みが増える（大失速しないから） | `ahead` の校名と秒差、`pass` |
| `guard` | 落ち着け | 抜かれる見込みが減る | `behind` の校名と秒差、`passed` |
| `slip` | 落ち着け | 転倒が減る。雪の4区・5区の「落ち着け」は、いつもこれ | この札と声なしの `slip`。`ahead`・`behind` は `null` のことがある |
| `plain` | 声なし | 声をかけるほどの差がない | 決まったものはない（`ahead`・`behind` は `null` のことがある） |

`chase` と `away`、`steady` と `guard` は、声なしとの差が大きいほう（同じなら `chase`・`steady`）。

**`config` と入口**：

- `config.call.ask`（`[4, 5, 8]`。声を聞く区間）、`config.call.adviceMargin`（2）
- `Dopa.race.rivalFits(seed, year)` → ライバル15校 × 8区間の適性（小数のまま。校は一覧の順。天候を見ない）。段3にあった `drawRivalFits` は、この名前にそろえた。返り値を、そのまま画面に渡さない
- `Dopa.race.viewRace(day, members, schoolName, rivalFits)`：4つ目を省くと `field` は `null`、`ours`・`choices` は `[]`（`ask` などほかは同じ）。`season.view` は、いつも渡す

#### 声の札（T-649。D-060）

上の「本番（T-641）」のうち、**聞く区間（`call.ask`）・3回まで（`call.max`）・声なしの札・おすすめの決め方・理由の6つ**は、ここが替える。残るのは、抜く・抜かれる見込みの計算、`field`・`ours`・`rivalFits`、`callSec`。

**`state.day` に足すもの**（保存は春だけなので、版は変えない）

```js
day.hand  = null | [key × 3]      // 次の区間の札（配った順）。8区間を走り終えたら null
day.deals = [n × 8]               // 区間ごとの、引き直した回数。残り ＝ config.call.deals − 合計
```

**配り方**：流れは `Dopa.rng.stream(seed, 'call', year, 区間の番号, その区間で何回目の配りか)`。新しい名前なので、ほかの抽選は1つも動かない。`share` の重みで1枚ずつ、同じ札は入れない。引き直しで前と同じ3枚の組になったら、同じ流れの続きから配り直す（引いたのに変わらない、をなくす）。配るのは、`enter`・`run`（次の区間があるとき）・`deal` の中。**先の区間の札は、`day` にも持たない**。

**操作**

```js
{ type: 'deal' }                  // 引き直す。3枚とも配り直す。局面も区間も進まない。スピンに数えない
{ type: 'run', call: key | null } // call は、いまの札の1枚。null は声なし（自動プレイのために残す。画面は送らない）
```

- `typesNow`（`race`）：`['run', 'deal'（残りがあれば）, 'swap'（出せれば）]`。`actions` の先頭は、いままでどおり区間が進む `run`（声なし → 札の3枚）、そのあと `deal`、`swap`
- 断る条件：札にない `call` ＝「配られていない札」、残りが 0 の `deal` ＝「いまは出せない操作」
- 朝の入れ替え（`swap`）をしても、札は替わらない（％だけが替わる）

**`view.race`**

```js
choices: [] | [{ call, label, rare, pass, passed, seed, slip, best, reason }]   // いつも3枚（走り終えたら []）。配った順のまま並べる
  // rare：'normal' ふつう | 'rare' レア | 'super' 激レア | 'dopa' ドパ級。pass・passed・slip は T-641 のまま
  // seed：1区の前だけ、シード圏（config.race.seedRank 位以内）で襷を渡す見込み（整数の%）。ほかの区間は null。1区は順位がないので pass・passed は null
plain: { pass, passed, seed, slip }      // 声をかけないときの同じ数（くらべる元。理由の裏づけ）
dealsLeft, dealsMax                      // 引き直しの残りと上限
calls: [{ key, label, note, rare }]      // 札の全部の説明（7種）
```

- **なくなる**：`ask`・`callsLeft`・`callsMax`、`config.call.ask`・`max`、「次に声をかけるのは ○区」、理由の key `away`・`steady`・`plain`
- **1区の％**：自分の役ごとに「ライバル15校のうち、自分より速い校が7校以下になる確率」を出して足す（15校の見えている強さ・声なし・天候で、1校ずつ `diffAtMost` を 0 秒差で）。いつも計算できる数で、「8位以内で渡す 62%」と読める。順位そのものは、3枚で同じ数になりやすいので使わない
- **おすすめ**：点 ＝ `pass − passed`（1区は `seed`）。いちばん大きい札。差が `config.call.adviceMargin`（2）以内の札どうしなら、平均の秒が速いほう。それも同じなら左。声なしは、すすめない（どの3枚にも、損をしない札が必ずある）
- **`reason.key`**（おすすめの札だけ。上から見て、最初に当てはまるもの）：`sure`（激レア以上。快走以上が決まり）→ `slip`（雪の4・5区で、転倒の見込みが `plain` より低い札）→ `chase`（`plain` より前を抜く見込みが増えるほうが大きい。1区は、シード圏の見込みが増える）→ `guard`（抜かれる見込みが減るほうが大きい）→ `even`（どれも変わらない）
- 漏れない：`hand` は次の区間のぶんだけなので、`view` に出てよい。引き直したあとの札は、どこにも出ない

**`config.call`**（出発点。数は下の「札の数」）

```js
call = {
  hand: 3, deals: 3, adviceMargin: 2,
  kinds: [{ key, label, note, rare, share, weightTimes: { 役の key: 倍率 }, moves: null | { from, to },   // moves：重みを移す（前に付け：hold → good）
            accidentTimes, inWeather: null | { weather, weightTimes } }],   // inWeather：その天候の日は、weightTimes の代わりにこちら（給水の暑い日）
}
```

`config.race.rivals.paceSec`（出発点 0）：ライバルの全校・全区間のタイムを、この秒だけ速くする。強さ合わせ（T-645）の手。**抜く・抜かれる見込みにも、同じ数を入れる**（見えている強さは替えない）。

`Dopa.slot.raceProbabilities` の順：役の重み × 本番力 → `moves` → 札の倍率 → 天候の倍率 → 割り戻す。

**イベント**：`dealt` ＝ `{ section, cards: [key × 3], again, left }`。`enter` では `raceStarted`・天候の発表のあと、`run` ではいちばん最後、`deal` ではこれだけ。`again`：引き直しか。画面は、これを合図にめくる演出を出す（なくても描ける）。

**自動プレイ**

| `ai.call` | 決め方 |
| --- | --- |
| `'none'` | 声なし。いままでどおり |
| `'advised'` | `best`。**引き直さない**（主ボタンだけの人は、引き直さないため） |
| `'dealer'` | 4区から先で、手に `super` 以上がなければ引き直す（残りがあるかぎり）。あとは `best` |
| `'early'` | 1区から同じことをする（使い切るのが早い人） |
| `'rarest'` | レア度のいちばん高い札。同じなら左 |
| `'random'` | 3枚から抽選（AI の流れ） |
| `'snow'` | 雪の4・5区で「落ち着け」が手にあれば、それ。ほかは `best` |

`'smart'`・`'push'`・`'askPush'`・`'askCalm'` はなくす（好きな声を、いつでも選べる前提のもの）。`row.years[].calls` に、札の key と引き直した回数を残す。

**札の数（手計算。晴れ。声なしとの差の秒。負が速い）**

いまの表（`docs/backlog.md` T-649）のまま：

| 札 | 本番力30 | 50 | 70 | 90 | 読み |
| --- | --- | --- | --- | --- | --- |
| 声なし（平均の秒） | +5.0 | +0.8 | −3.9 | −3.9 | 本番力70 から先は、ブレーキの重みが 0 |
| 行け！ | +32 | +19 | −11 | −11 | 本番力 62 くらいまで、いつも損 |
| 落ち着け | −4 | 0 | **+5** | **+5** | 本番力 55 から先は**損**（「損になりうるのは行け！だけ」は、正しくない） |
| 給水 | −4 | −2 | 0 | 0 | ほとんど効かない（暑い日は −12・−7・−3・−3） |
| 大声援 | −8 | −7 | −6 | −6 | **いつも前に付けより得**。行け！と同じくらい当たりが出て、危なくない |
| 前に付け | −5 | −5 | −5 | −5 | 大声援があると、選ばれない |
| 秘策 | −40 | −36 | −31 | −31 | あれば、いつも選ぶ |
| ゾーン | −65 | −61 | −56 | −56 | 同じ |

順番がほぼ決まっていて（ゾーン ＞ 秘策 ＞ 大声援 ＞ 前に付け ＞ 給水）、迷わない。前と後ろの差が 5〜70秒の16の場面、本番力 35〜75 で数えると、おすすめになる割合は、大声援 29・秘策 20・前に付け 18・行け！ 15・給水 14・ゾーン 3・**落ち着け 1%**。

**直しの案（PM の推奨。PO が決める）**。出やすさは変えない：

| 札 | 効き方 | 30 | 50 | 70 | 90 | 遊ぶ人の言葉 |
| --- | --- | --- | --- | --- | --- | --- |
| 行け！ | ブレーキ 8倍・粘り 0.6倍・快走と激走 4倍 | +12 | +1 | −16 | −16 | 本番力B 以上なら、ふつうの札でいちばん強い。低いと賭け |
| 落ち着け | ブレーキなし・粘り 0.5倍・快走と激走 0.7倍・転倒半分 | −10 | −6 | −1 | −1 | 本番力の低い子と、雪の峠に |
| 給水 | ブレーキ 0.5倍・粘り 0.6倍・快走と激走 1.2倍。暑い日は ブレーキなし・快走と激走 1.8倍 | −8 | −6 | −4 | −4 | だれにでも少し効く。暑い日は大当たり |
| 大声援 | 快走と激走 2.5倍 | −10 | −10 | −9 | −9 | 前を追うとき |
| 前に付け | ブレーキも粘りも出ない（その重みは好走へ）・快走と激走 1.4倍 | −16 | −12 | −8 | −8 | 崩れない。守るとき |
| 秘策・ゾーン | そのまま | −40・−65 | −36・−61 | −31・−56 | −31・−56 | — |

- おすすめの割合は、行け！ 23・前に付け 22・大声援 21・秘策 20・給水 7・落ち着け 5・ゾーン 3%（晴れ。雪と暑い日で、落ち着けと給水が増える）。**本番力で、よい札が入れ替わる**（低い子は前に付け・落ち着け、高い子は行け！）。いつも損・いつも同じ札が正解、はなくなる
- 給水だけは、いつも得だが小さい。「はずれの組をなくす札」なので、これでよい
- 1回の3枚に、レア以上が入るのは 79%、激レア以上 22%、ドパ級 2.8%。引き直しまで使う（11回配る）と、1大会に激レア以上が約2.5回、ドパ級は約27%の大会で出る
- **強くなるぶん**：いちばんよい札を選ぶと、1区間あたり平均 13〜15秒（直しの案なら 16〜20秒）速い。8区間で **約110〜150秒**（試遊②③の「3回」は、多くて数十秒）

#### 得意な天候（T-651。D-062）

```js
Like = null | { key: 'rain' | 'snow' | 'hot' | 'cold', label, mark }   // label「雨に強い」、mark「雨」（1文字の印）
view.members[].like、view.recruit.candidates[].like                     // 候補のあいだも見せる。入部しても同じ
view.entry.lit = [memberId]                                            // 予報のどちらかの日で、その人の得意な天候が config.race.likes.litPercent（30%）以上
view.race.advice += { like }                                           // 入る人の Like（その日の天候のときだけ。ほかは null）
Run += { like: null | { key, label, sec } }                            // 得意な天候の日に走ったので、何秒速くなったか（正）
```

- **決め方**：`Dopa.member.likeOf(seed, id)` ＝ `stream(seed, 'like', id)` の1つの数。部員の `id` は候補のときから変わらないので、入部しても同じ。`state` に持たない・保存の形も、ほかの抽選も動かない。引数は `seed` と `id` だけ（素質・見立て・型・能力から決めない ＝ 漏れない）。`day` には、作るときに `likes: { id: key | null }` を写す（`race.js` の関数が `seed` を受け取らなくて済むように）
- **確率（出発点）**：4つの天候が 20% ずつ、なし 20%（`config.race.likes.kinds[].share`）
- **効き方（PM の推奨。PO が決める）：適性 +12 ではなく、どの区間でも「45秒速い」**（`config.race.likes.sec`）。`race.outcome` で、役とアクシデントの秒と同じ所に足す。天候の `effectOn` の混ざり方・役の倍率には触らない（重ねて効く）。1能力の4区・7区でも、係数の小さい1区でも同じだけ効く
    - 理由（手計算）：+12 だと、4区は48秒だが 1区は12秒で、**1区・3区・6区では、控えの子がまず勝てない**（15秒速いには、走者との適性の差が 1区は無理、3・6区は 2点以内、2・5・7区は 6点以内、4区は 8点以内）。試遊の画像の部では、控えと走者の差は 4.5〜23点だった。控え4人のうち、その日の天候が得意な人がいて、しかも 15秒以上速い見込みは、**悪天候の日の1〜2割**
    - 45秒なら、係数の小さい区間（1日目の1・3区、2日目の6・8区）で、控えが入れる（1区なら 30点差まで）。**悪天候の日の4〜5割**（1日目 約5割、2日目 約4割）。+25 にしても同じくらいになるが、4区が100秒動いて強すぎる
    - 上限：控え4人のだれかが、その天候を得意な確率が 59%（15% ずつなら 48%）。これより多くは聞けない
    - 悪天候の日は、全体の約6割（寒い 21・雨 16・雪 14・暑い 9%）。だから 1大会に約0.5回聞く
    - 「雨の日は45秒速い」は、覚えるのも、走ったあとに言うのも簡単（「雨に強い 鷲尾：45秒速く走った」。いつも本当の数）
- **すすめ（`race.advice`）**：relay の `race.swapAdvice` を使い回す。`expectedParts` に `like`（得意なら −45）を1つ足すだけ。理由の key に `like` を足す（わけのうち `like` がいちばん大きいとき）。`swap.fits[].sec` にも入れる（食い違わないように）。`config.race.advice.minGainSec` は 15 のまま
- **いちばん速い並び（`entry.best`）・戦力の表・勧誘と練習の見込みには、入れない**（天候は、まだ決まっていない）。区間エントリーは、印と `lit` だけ
- `regret`（悔いの1区間）は、同じ `outcome` を通るので、ひとりでに合う
- ライバルには付けない（強くなるぶんは、T-645 で合わせる）
- 称号の「雨将軍」「雪将軍」と混ぜない：得意な天候は「○に強い」とだけ書き、称号の形（札）を使わない

#### 去年の区間（D-063。T-651 のエンジンの回に一緒に）

```js
view.members[].last = null | { ran: true, section: SectionRef, rank: 数 | null } | { ran: false }
// null：1年生・1年目の全員・去年、正月を走っていない年（予選落ち）。ran: false：去年は控え
```

- 区間は `state.lastLineup` から。区間順位 `rank` は、relay（版4）では `null`。段3のエンジンでは `state.lastRanks`（`null | [順位 × 8]`。`lastLineup` と同じ順・同じ時に入れる）を版5 に足す。版4 の読み替えは `lastRanks: null`（区間だけ出る）
- 勧誘の局面では、今年の春に進級した人の「去年」が、そのまま入っている（`lastLineup` は年の始まりに残っている）

#### 段3のエンジンでの形（T-643a で写したとき。T-643b・c まで）

- `places[]` の `sec`・`sections`・`order`・`reason` は、`blocked` のとき `null`（`best` は `false`）。`order` の付く札は2枚か3枚。3回終わると `places` は `[]`
- 練習の見込みの幅は「±10% か ±2.5秒」（営業は合計が20秒ほどで、8区間の四捨五入が重なるため）

### 11.6 個人メニューと、夏だけの行き先（D-058・D-049・D-054。T-643・T-644・T-646）

**11.3節・11.5節と食い違う所は、この節が勝つ。** 2026-12-26 の夜に、前の形（1人だけを伸ばす）を、選手ごとの個人メニューに書き直した（D-058）。行き先（夏だけ）・見込みの土台・乱数・試す順は、D-054 のまま。

**2つに分かれている**：**個人メニュー**（操作の `menus`・`keep`、`trainBoard`）と、**行き先**（`place`、部費）。個人メニューだけを段2のエンジン（relay）に入れることもできる（`docs/backlog.md`「1月2日の3つの案」の B）。そのときの違いは、この節の終わりの「行き先のない版」。

#### 11.3節・11.5節から変わるもの

| 前 | これから |
| --- | --- |
| 全体の方針（スピード・距離・山・調整）、`policies[]`、`ai.policy` | **消す**。伸ばす所を決めるのは、選手ごとのメニュー |
| 行き先は春・夏・秋の3回 | **夏の1回だけ**。春と秋は自校だけ |
| `view.train.places` は、いつも5つ | いまの回に**受ける行き先の全部**（表の順）。春・秋は自校の1つ、夏は払えるもの |
| `places[].blocked`、断る理由 `'used'`、`config` の `perYear`、`state.train.sold` | **消す**（夏は年1回なので、ひとりでに守られる。払えないものは並べない） |
| 11.5節の `policies[]` の `sec`・`sections`・`order`・`best`・`reason` | `board.places[]` に付ける（メニューで数が替わるため） |
| `qualifyChance` は `places[0].chance` を読む | **自校で直接計算する**（おすすめのメニューで） |
| `config.train.advice.basis`（方針3つ） | `config.train.advice.camps`（合宿の2つ） |

#### 操作

```js
{ type: 'train', place, menus: { [memberId]: 1〜8 }, keep: [memberId] }
// place：'home' | 'cross' | 'altitude' | 'abroad' | 'sales'。いつも要る
// menus：この回の、その人のメニュー（めざす区間の番号）。書いていない人は「メニューなし」（どの能力も1倍）
// keep：自分で替えた人。その人の menus だけを state に残し、次の回も次の年も続ける。書いていない人の残りは消える（＝おすすめに戻す）。省いたら []
```

- **エンジンは、おすすめを入れない**（D-054 (2) のまま）。画面は、いつも12人ぶんの `menus` を書いて送る。だから、**おすすめの決め方を直しても、同じ操作の結果は1文字も変わらない**。省いたら全員メニューなし、`state.menus` は空になる
- だれでも・どの区間でも受ける（故障中の部員も、素質がまだ開いていない1年生も。12人ぶんなので、1人が外れても無駄にならない）
- `actions`：`place` だけを並べる（先頭は自校、あとは `places` の順）。`menus` の組は並べない。全部が、そのまま `apply` に通る

**断る条件**（上から順に見る。断ったら `state` はそのまま）：

| 条件 | 理由の文 |
| --- | --- |
| `place` が表にない・省いた | 知らない行き先 |
| 春か秋に、自校のほか | 行き先を選べるのは夏だけ |
| 費用が部費より多い | 部費が足りない |
| `menus` の key の部員がいない | 知らない部員 |
| `menus` の値が 1〜8 の整数でない | 知らない区間 |
| `keep` に、`menus` にない人・重なりがある | 残すメニューがない |

#### 計算

**伸び ＝ 役 × 行き先 × メニュー × 部員のぶれ × 素質**（そのあとに覚醒の +8。覚醒には、どの倍率も掛けない）

**メニューの倍率**（出発点。`config.train.menu`）：めざす区間に**効く能力の数**で決まる。区間の重み（0.6 と 0.4 など）は使わない。

| めざす区間 | 効く能力 | 効く能力の倍率 | ほかの能力の倍率 | 5つの合計 |
| --- | --- | --- | --- | --- |
| 4区・7区 | 1つ（山／スタミナ） | **1.8倍** | 0.8倍 | 5.0 |
| 1・2・3・5・6・8区 | 2つ | **1.6倍** | 0.6倍 | 5.0 |

- **合計がどれも 5.0** なので、自校なら、総合の伸びはメニューで変わらない。予選会は総合で決まるので、**春と秋の「突破の見込み」は、メニューを替えても動かない**（夏の合宿だけは、行き先と重なって少し動く）
- 重みに比例させる形（0.7 ＋ 1.5 × 重み）は使わない。1能力の区間が 2.2倍、2能力が 1.45倍になり、同じ係数の2区と7区で、1年の得が 10秒と 29秒に割れる（下の表の形なら 14秒と 19秒）
- 3区と6区は、効く能力が同じなので、メニューの中身も同じ。画面は区間の番号のまま出す（「どこを走らせるつもりか」を選ぶもの）
- 4区の人を5区で育てると、山が 1.6倍・悪路も 1.6倍。4区だけなら4区のメニュー（1.8倍）がいつも上

**1年（春 → 夏 → 秋）で、メニューなしより何秒多く速くなるか**（手計算。凡才・故障なし。夏はクロカンと高所の平均）

| 走る区間 | 適性の伸び：なし → その区間で | 差（点） | 係数 | **差（秒）** |
| --- | --- | --- | --- | --- |
| 1区 | 8.8 → 13.9 | +5.1 | 1.0 | **5** |
| 2区 | 9.7 → 15.3 | +5.6 | 2.5 | **14** |
| 3区 | 9.4 → 14.8 | +5.4 | 1.5 | **8** |
| 4区 | 9.6 → 16.9 | +7.3 | 4.0 | **29** |
| 5区 | 9.6 → 15.1 | +5.5 | 2.5 | **14** |
| 6区 | 9.4 → 14.8 | +5.4 | 1.5 | **8** |
| 7区 | 10.1 → 17.9 | +7.8 | 2.5 | **19** |
| 8区 | 9.3 → 14.6 | +5.3 | 2.0 | **11** |
| 8人とも、走る区間で | | | | **約108** |

**めざす区間と違う区間を走ると、損をする**（行 ＝ メニュー、列 ＝ 走る区間。メニューなしとの差の秒）

| メニュー | 1区 | 2区 | 3区 | 4区 | 5区 | 6区 | 7区 | 8区 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1区 | **5** | 2 | 3 | −15 | −9 | 3 | −10 | 1 |
| 2区 | 0 | **14** | 3 | −15 | −9 | 3 | 15 | 3 |
| 3・6区 | 0 | 2 | **8** | −15 | 2 | **8** | −10 | −7 |
| 4区 | −2 | −5 | −3 | **29** | 7 | −3 | −5 | −4 |
| 5区 | −3 | −9 | 0 | 22 | **14** | 0 | −10 | −7 |
| 7区 | −2 | 7 | −3 | −7 | −5 | −3 | **19** | 6 |
| 8区 | 1 | 3 | −5 | −15 | −9 | −5 | 15 | **11** |

- どの列も、その区間のメニューがいちばん大きい。4区が大きいのは、もともと「いちばん差がつく」区間（係数 4）だから。倍率の偏りではない
- **行き先と掛け合わせる**：クロカン（山・悪路 1.8）× 4区のメニュー ＝ 山 3.24倍、高所（スタミナ 2.2）× 7区 ＝ 3.96倍。5つの合計は、クロカンで 6.0（2区）〜7.6（5区）、高所で 6.1（5区）〜7.9（2区）。**合宿に合う人が多いほど、その合宿が効く**
- **強くなるぶんは大きい**：8人で1年に約108秒（前の「1人だけ」の形は約37秒）。3年続ければ、その3倍ちかく積み重なる。T-645 で、相手の強さを合わせる

**ふつうの練習より何秒多く速くなったか**

- `state.train.base = { [memberId]: { start: 能力5つ, plain: 能力5つ } }`（その年の1回目に全員ぶん作る）。`start` は年の始まりの能力、`plain` は「**同じ役・同じぶれ・同じ覚醒で、メニューの倍率だけを 1 にして進めた**」能力（故障で休む回はどちらも伸びない。100 の上限も別々）
- だから `plain` は、「同じ操作を `menus` なしでした契約の、その部員の能力」と**1文字も違わない**（テストで見る）
- 秒 ＝ 区間の係数 ×（いまの適性 − `plain` の適性）を四捨五入。負もある（めざす区間と違う区間を走った）

#### 持ち方と、おすすめ

- `state.menus = { [memberId]: 1〜8 }`：**自分で替えた人だけ**。年が変わっても残る。卒業した人・いない人のものは、年の始まりに消す。画面が送った `keep` で、毎回まるごと置きかわる
- その人のはじめの選び ＝ `state.menus` にあればそれ、なければおすすめ。画面で、おすすめと同じ区間を押したら、`keep` から外す（＝おすすめに戻る。次の回におすすめが替われば、付いて替わる）
- **おすすめの決め方**（`menus[].suggested`。D-058 (3)。毎回、いまの部員から計算し直す）：
    1. **いまの並びの8人**（`sections[].runner`。勧誘の表の「いま」と同じ人）：走る区間。`reason.key` は `run`
    2. **控えの1〜3年**（契約の最後の年は、しない）：4年生がいま走っている区間（多くて3つ）に、1人1区間で割り当てる。来年の正月に、その区間のメニューで育てた見込みの適性 × 係数の合計が、いちばん大きくなる組（多くて24通り）。同じなら、一覧で先の人が番号の小さい区間。`reason.key` は `next`（来年、抜ける○区へ）
    3. **残った控え**（4年の控え、区間が足りないとき、最後の年の控え）：いまの走者との秒の差（係数 ×（走者の適性 − 自分の適性））がいちばん小さい区間。同じなら番号の小さいほう。`reason.key` は `near`（いちばん出番に近い）
- 使うのは、見えている値だけ。素質が開く前の1年生は、見立ての期待値で伸ばす（`advice.fromMember`）
- 春のあとに素質が開くと、おすすめが替わることがある。**替わった人の割合を T-643c で数えて報告する**（春 → 夏 → 秋で 2割を超えるなら、PO に上げる。先回りで決まりを足さない）

#### 見込み（抽選しない。見えている値と `config` だけ）

| 見込み | 何を回すとみなすか |
| --- | --- |
| `places[]` の `sec`・`sections` | **次の1回だけ**を、その行き先と、渡したメニューで |
| `then`（正月） | 今年の残りの回の全部。この回は渡した `place`、このあとの夏は合宿2つの倍率の平均、秋は自校。もう終わった回は数えない |
| `next`（来年の正月） | 上に、来年の1年ぶん（自校・合宿2つの平均・自校）を、同じメニューで足す |
| 勧誘の表（11.5節） | 残りの年。**⑤からは、マスごとに「その区間のメニューで育てたら」の数にする**（`recruitBoard` の並びも、置いた区間のメニューで）。しないと、勧誘の「正月 C 54」が、次の画面で「B 61」になる |
| `chance`・`qualifyChance` | 次の1回をその行き先・そのメニューで、残りは自校（11.3節のまま） |

- どれも、同じ `Dopa.train.expectedGains` を使う（人の形に `menuTimes`：能力ごとの倍率を足し、`round.times` に掛ける）。開いていない素質は見立ての期待値、故障中の回は 0、100 で止める。これから起きる故障は `sec`・`then` に入れない（`chance` には、いままでどおり入れる）
- **`chance` へのメニューの入れ方**（`outlook.js`）：リールの分布は部員で共通なので、作り直さない。部員ごとに、次の回の伸び（`node.first`）へ「行き先 × メニューの倍率の合計 ÷ 行き先の倍率の合計」を掛ける。残りの回は自校なので比は 1（合計が 5.0 のため）。ばらつきの違いは入れず、当たりの確かめ（T-632 の条件2 の幅）で見る
- **海外は、特大以上の重みが3倍**：`expectedRolls` に `{ mode, hugeTimes: 行き先の hugeTimes }` を渡す（渡し忘れると、海外が約2割低く出る）
- `sec` は、区間ごとに四捨五入した整数の合計

#### view と、問い合わせの関数

```js
view.train = {
  done, index, count, reels,          // 11.3節のまま
  sections,                           // 7節 recruit の sections と同じ形（いまの並び）
  grid: [{ memberId, grade, leaves, at: no | null, now: [{ value, rank } × 8] }],   // 12人。4年 → 1年。勧誘の表（recruit.grid.members）と同じ形・同じ順
  menus: [{ memberId, own: no | null, suggested: { no, reason: { key: 'run' | 'next' | 'near', section: SectionRef } } }],   // grid と同じ順。own：自分で替えて残してあるもの
  places: [Place],                    // いま受ける行き先（表の順。先頭は自校）。done なら []。Place は 11.3節の形から blocked・chance を除いたもの
  board: Board | null,                // はじめの選び（own、なければ suggested）と、おすすめの行き先での Board。done なら null
  last                                // 下
}

Dopa.engine.trainBoard(state, { menus, place }) → Board    // state は変えない。画面は、メニューか行き先を替えるたびに呼ぶ。計算は画面でしない
// place を省いたら、そのメニューでのおすすめ。メニューは、おかしな値があれば例外（画面のまちがい）
Board = {
  place, menus,                       // 使ったもの
  members: [{ memberId,
              section: no | null, then: { value, rank } | null, next: { value, rank } | null,   // めざす区間の、正月と来年の正月（4年と最後の年は next が null）
              runs: no | null,        // 正月の見込みの並びで走る区間
              options: [{ no, then: { value, rank }, next: { value, rank } | null } × 8] }],     // その区間のメニューで育てたら。押した人の8つの札に使う
  team: [{ no, memberId, then: { value, rank }, sec } × 8],     // 正月の見込みの、いちばん速い並び。sec：いまの並びの、その区間の走者より何秒速いか
  sec,                                // team の合計
  diffSec,                            // 全員おすすめのときより、何秒速いか（負は遅い。同じ place で）
  places: [{ key, sec, sections: [sec × 8], order: 1 | 2 | 3 | null, best, reason, chance }]   // 次の1回。view.train.places と同じ順
}

view.train.last += {                  // 11.3節・11.5節のもの（place・sponsor・members・sections・sec・expected）に足す
  members[]: { menu: null | { section: SectionRef, before: { value, rank }, value, rank, extraSec } }   // その回の、めざす区間の前とあと。extraSec：この回、メニューなしより何秒多く速くなったか（0以上）
  extraSec                            // 並び（回す前のまま）の8人の、走る区間での合計。負もある
}
```

- `last.expected` ＝ その操作の行き先とメニューでの、回す前の見込み ＝ 押す前に見せていた `board.places[].sec`。**春も秋も同じ形で出せる**
- `chance` は、免除の年は `null`。`qualifyChance` ＝ はじめの選びのメニューでの、自校の `chance`
- 重いもの（`{ lazy: true }` で、読まれたときに作る）：`board`、`menus`、`grid`、`sections`、`last.members`、`qualifyChance`。`places` の配列と値段・`key` は、すぐ作る
- **重さ**：`trainBoard` は、このコンテナで1回 8ミリ秒以内（押すたびに呼ぶ）。`chance` が重ければ、そこだけ `lazy`

**夏の「予算をどう使うか」**（`board.places[]` の `order`・`best`・`reason`）

1. 合宿：`config.train.advice.camps`（クロカン・高所）のうち払えるもので、`sec` の大きいほうを1枚（同じなら表の先）
2. 海外：払えれば1枚
3. 営業：いつも1枚
4. **1 か 2 が払えないときだけ**、自校を1枚足す。だから、札は3枚か、自校と営業の2枚

- **おすすめ**：札の中で `sec` がいちばん大きいもの。1つ目と2つ目の差が1割以内なら、いちばん補強したい区間（`sections[].weak` で `gain` が最大）の秒が大きいほう。残りの `order` は `sec` の大きい順
- `reason.key`：`home`（おすすめが自校 ＝ 部費が足りない年）、`weak`（その行き先が**とくに伸ばす能力**が、いちばん補強したい区間に効いて、そこの秒が1以上の札で、1割以内の決まりで前に出たもの）、`fast`（ほか）。「とくに伸ばす能力」＝ 倍率が、その行き先の5つの中でいちばん低いものより高い能力（海外は全部 1.3倍なので「なし」）
- **メニューを替えると、おすすめの行き先も替わることがある**。画面は、行き先の札にまだ触っていなければ、付いて替える（表の数とおすすめを食い違わせない）

**結果の画面**（T-646。`state` には何も足さない）：

```js
view.result.menus = null | {          // 正月を走った年だけ。全員メニューなしなら null
  sec,                                // 走った8人の、走った区間での「ふつうの練習より速くなった秒」の合計（負もある）
  pick: null | {                      // 1人だけ。自分で替えた人のうち、走って sec がいちばん大きい人 → 自分で替えたが走らなかった人（一覧で先の人） → 全員のうち sec がいちばん大きい人
    memberId, name, isOwn, section: SectionRef,      // めざす区間
    from: { value, rank }, to: { value, rank },      // めざす区間の適性。年の始まり → 秋のあと
    ran: null | { section: SectionRef, rank, sec }, out: null | 'injured' | 'bench' }
}
view.result.rookies = [{ memberId, name, pace: Pace, mood }]   // この春に取った3人。素質はもう開いている（改心したあとなら、いまの素質）
view.result.calls = null | { count, sec }                      // 声の札で速くなった秒の合計（正が速い）。声なしだけなら null
```

- `pick` のめざす区間は、**秋の練習で送ったメニュー**。自動プレイの `{ brief: true }` で回した `state` では、`pick` は自分で替えた人の分しか出ない
- 「なければ○位」は作らない（D-054）。`sec` は天候を見ない適性での秒なので、文は「速くなった」まで

#### 例（手計算。通常モード、凡才、故障なし。`chance` は作った数）

1回の伸びの期待値：役の平均 2.41 × ぶれの平均 1.12 ＝ **2.70**、覚醒 0.13。海外は (2.95 × 1.12) × 1.3 ＝ 4.30 ＋ 0.13。

```js
// 1年目の春。4区の走者 m05（2年、山 45）と、控えの m09（2年）。4年生が 2区・5区・3区を走っている
menus: [ …, { memberId: 'm05', own: null, suggested: { no: 4, reason: { key: 'run', section: 4区 } } },
             { memberId: 'm09', own: null, suggested: { no: 2, reason: { key: 'next', section: 2区 } } }, … ]
board.members[m05] = { section: 4, then: { value: 61, rank: 'B' }, next: { value: 78, rank: 'A' }, runs: 4,
                       options: [ …, { no: 2, … }, …, { no: 4, then: { value: 61, rank: 'B' }, … }, { no: 5, … }, … ] }
// 4区の正月：45 ＋ 16.9 ＝ 61.9 → 61。メニューなしなら 45 ＋ 9.6 ＝ 54.6 → 54。来年の正月：61.9 ＋ 16.9 ＝ 78.8 → 78

// 2年目からの夏。8人とも、走る区間のメニュー。部費 240
board.places: [
  { key: 'home',     sec: 81,  sections: [4, 11, 7, 20, 11, 7, 12, 9],   order: null, … },
  { key: 'cross',    sec: 109, sections: [4, 11, 9, 35, 20, 9, 12, 9],   order: null, … },
  { key: 'altitude', sec: 116, sections: [5, 21, 9, 20, 11, 9, 27, 14],  order: 2, … },
  { key: 'abroad',   sec: 130, sections: [7, 18, 11, 31, 18, 11, 20, 14], order: 1, best: true, reason: { key: 'fast', section: null }, … },
  { key: 'sales',    sec: 41,  sections: [2, 6, 3, 10, 6, 3, 6, 5],      order: 3, … },
]
// メニューなしなら 49・67・70・78・26（T-643b は、この数で確かめる）
// 部費 120 なら：海外が places から消え、札は 高所・自校・営業 の3枚。部費 60 なら 自校・営業 の2枚で、おすすめは自校（home）

// 春を回したあとの m05（役 4 × ぶれ 1.1 ＝ 4.4。4区のメニューで山 1.8倍）
state.train.base.m05 = { start: { mountain: 45, … }, plain: { mountain: 49.4, … } }
last.members[m05].menu = { section: 4区, before: { value: 45, rank: 'D' }, value: 52, rank: 'C', extraSec: 14 }   // 45 ＋ 7.92 ＝ 52.9。4 ×（52.92 − 49.4）＝ 14.1
```

#### state と保存

```js
state.menus = {}                                      // 上の「持ち方」
state.train = { done, base, last, teamDelta }         // sold は消す。base は null か、上の形
```

- 年の始まりで `train.base` は `null`、`menus` は残る。保存は春（勧誘の前）と契約の終わりだけなので、保存の中では `base` はいつも `null`
- `save.js` の形の検査：`menus` ＝ key が、いまの部員（9人）の `id` だけ・値が 1〜8 の整数。`base: same(null)`。おかしければ、ほかの項目と同じに `run` を捨てて `broken: true`
- **state の版は 5 のまま**（段3の版5 は、まだだれの端末にもない）。**同じ版5 に、去年の区間順位（11.5節の `lastRanks`）も入れる。** 試遊⑤で、はじめてユーザーの端末に入る。そのあとに `state` の形を変えるなら版6（11.7節の契約更新を、あとの版にするときは、これになる）
- 版4 の読み替え：11.3節のもの ＋ `menus: {}`、`lastRanks: null`、`base: null`
- `apply` の `{ brief: true }`（自動プレイだけ）で省いてよいのは、見せるだけの数（`last` の `sections`・`sec`・`expected`・`extraSec`・`members[].menu`）。部費・スポンサー・`menus`・`base` は省かない

#### 乱数（11.3節の書き方を直す）

**引く数と順は、行き先とメニューで変わらない**（1つも足さない）。結果は、次のように変わる：

| 替えたもの | 変わるもの | 変わらないもの |
| --- | --- | --- |
| だれかのメニュー | その部員の、役からの伸びだけ | 役・ぶれ・覚醒・改心・故障・ほかの部員・ライバル・翌年の候補 |
| 海外 | 役（どのリールも、自校と同じかよい） | 故障が出るか |
| 高所 | 故障（確率が2倍。自校で故障する人は、高所でも故障する）。故障した人は次の回を休む | 役 |
| クロカン・営業 | 伸びの倍率だけ | 役・故障 |

#### 見せてはいけない値（7節に足す）

- 開いていない素質だけを替えた state で、`view.train` の全部と、どの `menus`・`place` での `trainBoard` も、1文字も変わらない
- `seed` だけを替えた state で、`view.train`（`last` を除く）と `trainBoard` が同じ

#### `config`（値は出発点。T-645 で測って決める）

| 道 | 中身 |
| --- | --- |
| `train.menu` | `[{ count: 1, hit: 1.8, rest: 0.8 }, { count: 2, hit: 1.6, rest: 0.6 }]`（`count` ＝ 効く能力の数。どれも合計 5.0。テストで見張る） |
| `train.places` | 11.3節のもの。`perYear` を消す。費用は クロカン 80・高所 80・海外 200、営業の `income` 60 |
| `train.placeSeason` | `'summer'` |
| `train.advice` | `{ closeShare: 0.1, camps: ['cross', 'altitude'] }`（`cards` は消す） |
| `sim.reader` | `{ gambleUntil: 2 }` |

#### 自動プレイ（9.5節・11.3節を変える）

- `ai.place`：夏にだけ効く（春と秋は、いつも自校）。`places` にあるものからだけ選ぶ

| 値 | 決め方 |
| --- | --- |
| `'random'`（I1〜I17 の既定） | 営業を除く4つの `key`（`config` の順）を混ぜ、`places` にある先頭。混ぜるのは払えないものも入れた4つ（いまの作りと同じ） |
| 行き先の `key` | いつもそこ。`places` になければ自校 |
| `'use'` | 営業を除いて、費用がいちばん高いもの。同じなら `sec` の大きいほう |
| `'sell'`・`'sellAlways'` | 1年目の夏だけ・毎年の夏に、営業。ほかの夏は `use` |
| `'advised'` | `best` |
| `'camp'` | 合宿の札（`order` のある、`camps` のもの）。なければ `best` |

- `ai.menu`（いつも12人ぶんを書いて送る。`keep` は []）

| 値 | 決め方 |
| --- | --- |
| `'advised'`（**I1〜I20 の既定**） | おすすめ |
| `'none'` | メニューなし（参考の表だけ。画面では、だれもできない） |
| `'suit'` | 全員、いまの適性がいちばん高い区間（同じなら番号の小さいほう）＝「得意を伸ばす」 |
| `'next'` | 4年は走る区間、1〜3年は全員、来年の並び（`recruitBoard` と同じ並べ方。4年が抜けたあと）で走る区間、並びに入らなければおすすめ ＝「来年に向けて育てる」 |

- **I1〜I20 にも、おすすめのメニューを持たせる理由**（D-055 C を替える。PO の判断）：1人だけのときは「測り方を変えない」ために外した。こんどは**全員にいつも入っている、遊びの決まり**で、メニューなしの契約は画面からは作れない。外したまま相手を強くすると、「おすすめの人」を 25% 以下に下げたとき、メニューのない I1 の AI が 10% を割る。腕を比べる条件は、両方の AI が同じメニューなので、意味は変わらない
- `ai.place`・`ai.menu`・`ai.call` は省けない（省くか、知らない値なら例外。`src/ui/samples.js` と自己テストの AI も書く）
- `ai.reader: true`（I23）：ほかは `'advised'` のまま、勧誘は `gambleUntil` 年目まで `'gamble'`（賭けの大きい3人）、声の札は `'dealer'`（11.5節）
- `row.years[]`：`places`・`huge`・`income`・`money`・`sponsors` は 11.3節のまま。足す：`menuSec`（`view.result.menus.sec` と同じ数。走らなかった年は `null`）

#### ファイルを移すときの注意（T-643a）

- `train.js`・`slot.js`・`save.js`・`season.js`・`sim.js`・`config.js` は、段2（relay）と段3（もとの場所）の**両方で変わっている**。ファイルごと写さない
- **`slot.js` は、こんどは手で合わせる**：段3の `hugeTimes`（練習の役）と、声の札の `moves`・`inWeather`（本番の役）の両方が要る。`save.js` は、④まで変わっていなければ段3のものを残す
- `advice.js` は写して、直すのは `spinChoices`（札の組は呼ぶ側が決めて渡す、理由の `boosts`、人の形に `menuTimes`）と、勧誘の表の見込み（区間のメニューで）
- `lazy` の作り（`put`・`once`）は、relay のものにそろえる

#### 作ってみて決まったこと（検証前。上と食い違う所は、こちらが勝つ。D-069）

- おすすめの「走る区間」は、**正月の見込みの並び**で決める
- 春と秋の `board.places[0]` は `order: null`・`best: true`・`reason: null`。秒・順・理由・突破の％は `view.train.places` でなく **`board.places`** にある。`trainBoard` で `place` を省くと、そのメニューでのおすすめが `board.place` に入る
- 画面は、いつも12人ぶんの `menus` を送る（送らないと、全員メニューなし）。`keep` は自分で替えた人の全員を毎回送る
- `weak` は「とくに伸ばす能力が効く」か「1割以内の決まりで前に出た」。`fast` は、いちばん速いときだけ
- 候補の `grown`・`spread` は、いちばん向く区間のメニューで育てたときの数
- `state.train.last` は、中に部員の id ごとの `menus` を持つ（`view` では `members[].menu`）。`Dopa.season.menuSec(state)` は `row.menuSec` のため
- 11.5節の得意な天候は 60秒、ライバルにもある（D-068）
- **声の札の「抜く・抜かれる」（と1区の「8位以内」）に、相手の得意な天候を入れるときは、平均の秒ではなく「20%の確率で60秒速い」を2通りに分けて足す**（平均で数えると、晴れ以外の日に％が平均 5.5pt・最大 31pt ずれる。qa の数え直し、2026-12-27）。相手のだれが得意かは、ここから分からない（確率だけを使う）
- 勧誘のすすめの `grow`（いちばん伸びる）は、表に見えている契約の終わりの数がいちばん高い候補。`bench` も同じ

#### 行き先のない版（個人メニューだけを relay に入れるとき）

- 操作は `{ type: 'train', menus, keep }`。`policy` は受けない。春・夏・秋とも、聞くものは何もない（夏は、いまの夏合宿の倍率 1.4・故障2倍のまま）
- `then` の夏は、`config.train.camp` の倍率。`board.places` は1つ（`key: 'home'`。費用なし）。`trainBoard` の `place` は省く。画面は札を出さない
- state の版は 5（relay の版4 に `menus`・`lastRanks`・`train.base` を足したもの）。部費を足す段3の版は 6 にずらす（どちらも、まだだれの端末にもない）

### 11.7 毎年の契約更新と、最長10年（D-061。T-650。段3のエンジンの上）

**いつ作るか**：形（`state`・`view`）は 11.6節の版に**入れない**。1月2日の案（`docs/backlog.md`）で A か C が選ばれたら、T-643c のすぐあと（同じ版5 に入り、読み替えが1回で済む）。B なら公開のあとの 0.2 で、版を1つ上げる（読み替えは約30分の仕事。版4 → 5 と同じ作り）。

**局面を1つ足す**：`review`（契約更新）。画面と1対1。

```
result ─next→ review ─next→ 翌年の recruit
qualifier（落選）─next→ review ─next→ 翌年の recruit（続投）／ contract（解任）
10年目の result（か、落選した qualifier）─next→ contract（勇退）
```

**`config.contract`**（出発点）

```js
contract = {
  years: 10, dismissFails: 2,
  spare: { reputation: 40, cost: 20 },   // 2年続けて落ちても、評判が40以上なら1年だけ続投。評判を20使う
  endings: [ legend 名将（10年務めて優勝1回以上。クリア） | retired 勇退（10年務めた） | dismissed 解任 ],   // 続投の打診・任期満了は、なくなる
}
prestige = { range: [0, 100], rookieBonusMax: 8, byYear: { failed: -8, ran: 1, seeded: 4, top3: 7, won: 12 } }   // 前の byEnding は、なくなる
money.perReputation = 0.5                // 評判1につき、来年の部費が 0.5万円（0 → 0、100 → 50）
```

- **評判 ＝ 名門度**（中の名前は `prestige` のまま。画面の字は「評判」）。毎年、その年の成績のいちばんよい1つで動く（`money.results` と同じ分け方・同じ関数）。0〜100 で止める。次の監督には、契約の終わりの値をそのまま引き継ぐ
- **続投の決まり（PM の推奨。PO が決める）**：「評判が 0 になったら解任」は使えない。**最初の監督は評判 0 から始まる**ので、1年目の落選で必ず終わる。代わりに「2年続けて予選会に落ちたら解任。ただし評判 40 以上なら、評判を 20 使って1年だけ続投」。評判が首をつなぐ、と言える
- **予算**：11.3節の `Budget.items` に `reputation`（評判）を1つ足すだけ。順は 大学 → 評判 → 成績 → スポンサー。先に評判とスポンサーを動かし、次に収入
- 新入生の強さ（評判 ÷ 100 × 8）は、**その春の評判**で効く。10年のうちに自分で上げた分が、自分に返る

**`state`**：`prestige` が毎年動く（いまは契約のあいだ動かない）。足す：`prestigeStart`（契約の始まりの値）、`history[]` に `prestige: { before, after }`・`income`・`spared`（評判で続投した年か）。`phase` に `review`。保存は、いまのまま春と契約の終わりだけ（`review` では保存しない）

**読み替え（版4 の4年契約の途中）**：年・部員・記録はそのまま、10年まで続く。評判は、契約の始まりの値に、終わった年の成績を順に当てて数え直す（スポンサーと同じやり方）。もう終わった契約の名門度は変えない

**`view`**

```js
view.review = {
  verdict: 'renewed' | 'spared' | 'dismissed',        // 続投 | 評判で続投 | 解任
  result: 'failed' | 'ran' | 'seeded' | 'top3' | 'won', rank,
  reputation: { before, delta, after },
  budget: null | Budget,                              // 解任なら null
  next: null | { year, left, leaves: [{ memberId, name, section: no | null }] }   // 来年は何年目か、残りの年、抜ける4年生と走った区間
}
view.stake = { key: 'free' | 'spare' | 'must', reputation }   // いつも入っている、来年の契約の見通し。free：今年落ちても続投、spare：落ちたら評判を使って続投、must：落ちたら解任
view.contract.years                                   // 最大10行。prestige は { before: 始まり, delta, after }
```

- `isLastYear` は10年目だけ。**「残りの年」を使う所は、どれも「その人が卒業するまで」で頭打ちにする**：`advice` の `yearsLeft`、`sim` の `growthLeft`・`recruiters.type`（いまは `contract.years − year + 1` のまま使っていて、10年にすると、1年生が10年伸びる見積もりになる）
- `Dopa.save`：名鑑は20人まで。1契約で最大30人が卒業するので、**自分の契約だけであふれる**。上限を 40 に上げる（`storage.maxAlumni`）

#### 作ってみて決まったこと（2026-12-27。上と食い違う所は、ここが勝つ。D-071）

- `review` で出せる操作は `next` だけ。`review` に入る `next` のイベントは空で、`graduated`・`yearStarted`・`contractEnded` は `review` を送ったときに出る
- **`review` のあいだは、評判・部費・部員・`history`・`members[].last` はまだ動かない**。前とあとの数は `view.review` にある
- `view.stake`：`review` では「来年落ちたらどうなるか」。解任と `contract` では null。今年の予選会を通ったあとと、免除の年は `free`
- `review.next.left` は、来年も入れた残りの年。`history[].income` は次の春の収入（来年がなければ null）。`failStreak` は 2 を超えることがある
- 夏の札の `reason` に `save` と `place`：`{ key: 'save', section: null, place: 'abroad' }` ＝「来年の夏、海外に行ける」。ほかの理由では `place: null`
- メニューの理由 `next` は「来年の正月に走る区間へ」。「〜が抜ける○区へ」と書けるのは、その区間のいまの走者が4年のときだけ
- `board.diffSec` は、まれに正になる（おすすめが来年も見るため）
- 数：`config.train.slowdown`（80 から上は伸び半分）、`train.advice.laterTimes`、`money.perReputation`（端数は切り捨て）
- 勧誘の `grown`・`spread` は「4年の正月」（契約の終わりが先なら、最後の正月）の数
- 画面：`review` の見本は、なし（続投）・`spared`・`dismissed`・`won`。`contract` は、なし（勇退）・`legend`・`cheer`・`end`（解任）・`alumni`。演出の段は `review: { rise: 600 }`（評判が動いた年だけ）。上の帯は「○年目（最長10年）」と `view.stake` の3通り
- 見本のシードを探すときは `view(state, { lazy: true })`。`sample.past` は、`seeds` の最後より前の契約の決め方
- `review.next.exempt`：来年、予選会が免除か（真偽。H-031）。画面は `review.result` から判断せず、これを読む
- 自動プレイの決め方に、`menu: 'random'`・`swap: 'random'`・`call: 'left'`・`call: 札の key`（手にあれば必ずそれ、なければおすすめ）を足した。`tools/sim.mjs` は `--part 1|2|3` で分けて回せる
- 自動プレイ：`row.years[]` に `prestige`・`spared`、`summary` に `yearWinRate`・`winsByYear`

### 11.8 顔とプロフィール（D-064。T-652）

```js
view.members[].face、view.recruit.candidates[].face = { hair, color, brow, eye, mouth, extra }   // どれも key。絵は画面が組み立てる（SVG。画像は使わない）
Dopa.engine.profile(state, id) → { hobbies: [文, 文], food, phrase }                             // 詳細を開いたときだけ呼ぶ。知らない id なら null
```

- **決め方**：`stream(seed, 'face', …)` と `stream(seed, 'profile', id)`。引数は `seed` と `id` だけ。能力・素質・見立て・型・学年を受け取らない（だから漏れない）。`state`・保存・ほかの抽選は動かない
- **同じ顔を作らない**：髪型 × 髪の色の組（12 × 6 ＝ 72通り）を、`seed` で混ぜて、部員の通し番号の順に使う。同じ部にいる人と候補は、番号が 33以内にそろうので、髪型と色の両方が同じ2人は出ない。眉・目・口・めがねなどは、べつに抽選
- 趣味は 40種以上・食べ物 30種・口ぐせ 30種（`src/engine/profiles.js`。`names.js` の仲間）。実在の作品名・人物名・商品名・店の名を書かない。人をばかにしない
- 絵の部品は `src/ui/face.js`（1つの関数 `ui.face(face, 大きさ)`）。色は CSS の変数

### 11.4 段4で足すものの置き場（見通し。細かい形は段の前に書く）

**2026-12-26（D-045・D-049）**：下の表の「担当区間」は作らない（局面 `plan`・操作 `plan`・`entry.planned` も）。代わりは 11.6節の「個人メニュー」。「設備」は、公開のあとに見直す。

| 足すもの | 置き場 |
| --- | --- |
| 担当区間 | 局面 `plan` を `recruit` と `train` のあいだに足す。画面は `entry` を使うので、4節の「phase と画面は1対1」はここだけ崩れる：`src/ui/flow.js` の `showState`（いまは局面の名前の画面をそのまま出す）を直す。局面 `plan` でも **`view.entry` を入れ**、`fits` は**全員ぶん**（12人。並べるのは8人と補欠4人）。操作 `{ type: 'plan', lineup }`。冬の `entry.auto` は「おまかせ」のまま残し、`entry.planned` を足す。state の `lastLineup`（去年の並び）は、このために残してある |
| 設備 | `view.train.gear`。操作 `buy`・`repair`（スピンに数えない。局面は進まない）。部費は段3の `money` を使う |

- **新しい抽選は、すべて新しい名前の流れから引く**（1節の「守ること」4）。いまある抽選は動かさない
- 段4の基準画像も、遊びの画面がほぼ全部変わる。e2e の全部は1回 約36分（2回で約1時間10分）なので、作り直しと判定で約3時間を見込む
- 局面が進まない操作（`buy`・`repair`）は、`src/engine/season.js` の「出せる種類の一覧」（`typesNow`。`swap` のために作った）に足す。`actions` の先頭は、いつも局面か区間が進む操作にする
