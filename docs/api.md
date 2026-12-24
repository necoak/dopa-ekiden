# ドパ襷 エンジンとUIの約束

持ち主：PM（変えるときは PM の承認が要る。`CLAUDE.md`）。M1 のエンジンと M2 の画面は、この文書だけを見て別々に作れるようにします。範囲は企画書12節の「MVPで作るもの」だけです。

- 企画書だけでは決まらなかった所は、PO が決めたとおりに書いてあります（決定は `docs/decisions.md` の D-006〜D-016、理由は `docs/backlog.md` の「M1 の前に決める論点」）
- **改造中（2026-12-23 から）**：段1の約束は本文に写しました（2026-12-24）。これから作る段2の約束は11.2節で、作り終わるまで、食い違う所は11.2節が勝ちます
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

守ること（M1 のテストで確かめる）：

1. 同じ年・同じ部員なら、並べ方と声かけをどう変えても、ライバル15校の8区間のタイムは1秒も変わらない
2. ある部員の「当日の出来」の数は、どの区間に置いても、だれと並べても、声かけをしても変わらない
3. 今年の並べ方と声かけを変えても、翌年の勧誘の候補（型・能力・段・見立て・素質・名前）と、翌年の練習のリールは変わらない（名門度は契約の途中では動かない。翌年に予選会があるかどうかは、順位で変わってよい）
4. あとから抽選を足すときは、新しい名前の流れを足す。いまある流れの途中に差し込まない（画面の見本と基準画像が全部変わるため）

**出来 → 役**：役を悪い順（ブレーキ → 粘り → 好走 → 快走 → 激走）に並べ、その部員の本番力とその区間の声かけで重みを直し、合計を1に割り戻して、当日の出来の数が入る役にする（0に近いほど悪い役、1に近いほどよい役）。だから、同じ部員・同じ声なら、置き場所を変えても役は同じになる。「悔いの1区間」はこの性質で計算する。

## 2. 名前空間

モジュールではなく、`globalThis.Dopa` に登録する普通のスクリプト（`docs/dev-plan.md` 8節）。読み込む順は `src/engine/order.json` → `src/ui/order.json`。

| 名前 | ファイル | 中身 | 持ち主 |
| --- | --- | --- | --- |
| `Dopa.config` | `config.js` | ゲームの数値 | dev-engine |
| `Dopa.util` | `util.js` | 共通の小道具（ランク、丸め、深いコピー） | dev-engine |
| `Dopa.rng` | `rng.js` | シード付き乱数（名前付きの流れ、正規分布） | dev-engine |
| `Dopa.slot` | `slot.js` | 役の抽選（練習・本番） | dev-engine |
| `Dopa.names` | `names.js` | 架空の名字・名前・ライバルの校名・おまかせの大学名の一覧 | dev-engine |
| `Dopa.member` | `member.js` | 部員の作成（型・見立て・素質）、総合、適性、向く区間 | dev-engine |
| `Dopa.train` | `train.js` | 練習のスピン、覚醒、故障 | dev-engine |
| `Dopa.race` | `race.js` | 予選会、ライバル、おまかせの並び、区間のタイム、順位、繰り上げ、悔いの1区間 | dev-engine |
| `Dopa.season` | `season.js` | 年の流れ（create・apply・actions）と view | dev-engine |
| `Dopa.engine` | `engine.js` | 画面から使う入口（3節）。`Dopa.season` を指すだけ | dev-engine |
| `Dopa.save` | `save.js` | 保存の形と、周回で残るもの（8節） | dev-engine |
| `Dopa.sim` | `sim.js` | 自動プレイ（`tools/sim.mjs` と、画面の見本づくりが使う） | dev-engine |
| `Dopa.ui` | `src/ui/` | 画面 | dev-ui |

**画面が使ってよいもの**：`Dopa.engine`、`Dopa.save`、`Dopa.config` のうち `version`・`modes`・`school`・`storage`・`race.seedRank`（「シード権は8位以内」の文にだけ使う。シード権の判定は `view` の `seeded` を読む）・`prestige.range`（「名門度 47（100まで）」の文にだけ使う）、見本を作るときの `Dopa.sim.choose`。ほかの数値や名前（役の名前、方針の倍率など）は `view` から受け取る。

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
| `race`（8区間まで） | `race` | `run` | スピン |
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
{ type: 'next' }                              // 結果を見終えて次へ
```

- **選んでいる途中（勧誘の3人、方針、区間の並べ替え、声かけ）は UI が持つ**。決めた操作だけをエンジンに渡す
- `train` の方針は、`view.train.policy`（前回の方針。年が変わっても持ち越す。契約の最初の1回は `config.train.defaultPolicy` ＝「スピード」）を選ばれた状態で見せる
- 声かけは1区間に1つまで。残りが0のとき `call` を付けたら断る。`call` を省くと `null`（声なし）と同じ。`actions` の並びは、`recruit` は番号の小さい順、`train` は前回の方針が先頭、`run` は声なしが先頭
- 1スピンに数えるのは `train`・`qualify`・`run`（1年に、予選会ありで12、免除で11、落選の年は4）

## 6. イベント（events）

演出の順に並ぶ。**画面は、イベントがなくても `view` だけで描ける**（見本と「続きから」はイベントなしで開く）。イベントは動かすときの合図と、動く前の値に使う。

| type | いつ | 中身 |
| --- | --- | --- |
| `yearStarted` | 翌年の春になった | `year`、`exempt`（予選会の免除） |
| `joined` | 勧誘 | `members: [{ id, name, total, rank, sections, read, marks }]`（素質は入れない。T-621 までは別名も入る。11.1節） |
| `reelStopped` | 練習。5つ、リールの順 | `ability`、`tier`、`tierLabel`、`base`（役の伸び。方針・合宿・ぶれを掛ける前）、`gain`（部員全員の平均の伸び。故障中の部員は0として入れ、覚醒の +8 と100で止まった分は入れない。小数1桁） |
| `opened` | その年の1回目の練習 | `memberId`、`name`、`pace: Pace`、`mood`（`'hit'`／`'even'`／`'miss'`）、`read: { key, label }`、`stake`。新入生3人ぶん、`members` の順に1人1つ |
| `awakened` | 練習 | `memberId`、`name`、`abilities: [key, key]`、`gain` |
| `reformed` | 練習（改心） | `memberId`、`name`、`pace: Pace`（変わったあと） |
| `injured` | 練習 | `memberId`、`name`、`outForRace`（秋の故障で、今年は走れない） |
| `recovered` | 練習 | `memberId`、`name`（休みの1回が終わった） |
| `rankUp` | 練習 | `memberId`、`name`、`rank`（総合のランクが上がった部員） |
| `qualified` | 予選会 | `passed`、`marginSec` |
| `raceStarted` | 区間エントリー | `lineup` |
| `sectionRun` | 本番 | `run`（7節の Run と同じ形）、`rankBefore`、`rankAfter`（1区の前は `null`）、`gapBefore`、`gapAfter`（先頭との秒差） |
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
            prizes }        // 在学中の区間賞の数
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
```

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
    recovered: [{ memberId, name }]
  }
}
```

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
  fits: { [memberId]: [{ value, rank, sec }] },   // 走れる部員だけ。添え字0が1区。value は適性（切り捨て）、sec は、好走で走ったときの、適性50との差（秒。負が速い。役の平均は入れない）
  auto: [id × 8],                            // おまかせの並び
  unavailable: [id]                          // 故障で走れない部員
}
Section = { no, name, leg: 'out'|'back', trait, short, abilities: [{ key, label }], secPerPoint }   // secPerPoint は区間の係数（適性1点が何秒か）
```

- 並べ替えは UI の中だけで行い、合計の見込みは `sec` を足して見せてよい。決めたら `enter`
- `auto` は**いちばん速い並びではない**：1区から順に、まだ置いていない走れる部員の中で、その区間の適性がいちばん高い部員を置く。同じなら総合の高いほう、それも同じなら id の順

### race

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
  handoffsLost: [section, …]  // 繰り上げになった区間。襷を渡した時点で決まるので、まだ走っていない next も入る
}
Run = { section, memberId, name, grade, call, tier, tierLabel, tierSec, time, sectionRank, isPrize, isRecord, rankAfter, gapAfter }
Leg = { rank, time, won }     // 往路は1〜4区、復路は5〜8区だけの合計で比べる
```

- `time` は区間のタイム（基準のタイムを足したもの）、`total` はその合計
- 同じ秒のときは自分の大学を上にする。ライバルどうしは一覧の順
- `isPrize`＝区間1位（区間賞）。`isRecord`＝区間賞で、かつその区間の記録を破った（区間新）
- **声かけのボタンのそばに出すもの**（企画書5節。必ず見せる）：
    - 声の向き不向き：`calls[].note`（「本番力A以上に。低いと大失速しやすい」など）を、そのまま出す
    - 次に走る部員の本番力のランク：`view.members` のうち `id` が `lineup[next - 1].memberId` の部員の、`abilities` の `key: 'nerve'` の `rank`（`value` もある）。`next` が `null`（8区間終わった）なら出さない
    - 「この部員には得・賭け・損」の判定は、view にない。UI がランクから判定しない（1節）。要るなら、約束に足してから使う
- 繰り上げは、襷を渡すときに先頭から8分（480秒）以上遅れていたら、次の区間に付く。4区から5区は翌日の出発なので数えない。順位とタイムは変えない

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
    reach: 'win' | 'seed' | null   // 実際には届かず、入れ替えていれば届いたもの（優勝が先）
  },
  graduates: [Member]          // 今年で卒業する4年生
}
```

悔いの計算：走った部員どうしの28通りと、走った部員×走れる補欠（故障の部員を除く）の全部を試し、合計のタイムがいちばん小さくなる1つ。当日の出来はそのまま（1節）、**声かけは区間に付いたまま**、ライバルのタイムもそのまま。同じ秒なら、先に試したほう（部員どうし → 補欠、区間の小さい順）。1秒も速くならなければ `null`。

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
Alumnus = { id, name, school: { name, color }, mode, sections: [SectionRef], total, rank, prizes: [{ year, section, time, isRecord }] }   // 素質は入れない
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
| ライバルの力・適性・役 | ずっと（タイムと順位だけを見せる） |
| まだ走っていない区間のライバルのタイム、これからの順位、区間賞・区間新になるか | その区間を走るまで |
| 予選会の点数とぶれ、突破ラインの点数 | ずっと（秒と見込みの%だけ） |
| 悔いの1区間 | `result` に着くまで（`race` の `done` では出さない） |
| `seed` | ずっと |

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
- 名鑑の保存の形は `type: { key, label }` を持つ。`sections` は、契約の view（`view.contract.alumni`）と `profileView()` が、見せるときに付ける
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
| `Dopa.ui.motion.ms` | 演出の段ごとの長さ（ミリ秒）の表。`{ train: { reel, huge, dopa, open, awake }, qualifier: { wait }, race: { reel, gap, rank, sash }, result: { regret }, contract: { cheer } }`。書くのはここだけ（遊びの数値ではないので `config.js` には置かない）。テストは、途中を見るために長くしてよい |
| `#app[data-beat="名前"]` | 演出のいまの段。演出していないときは、この印がない |
| `#app[data-live]` | 演出が本当に動いているあいだだけ付く。段で止めた見本には付かない（動く CSS は、この印の中にだけ書く） |
| `#app[aria-busy]` | 演出中だけ付く。読み上げを、最後の見た目の1回にするためのもの |

### 画面側の目印（自己テストが読む）

| 目印 | 中身 |
| --- | --- |
| `data-primary` | その画面でふつうに進む主ボタン（企画書 V1） |
| `data-confirm` | 2回押しのボタン（途中の契約を消して新しく始める、など、取り返せない選択）。いちばん下の行に置かない |
| `data-nowrap` | 1行で見せる文字（能力名、秒差など）。折れたら不合格 |
| `data-name` | 部員と大学の名前。`"clip"` は末尾を「…」で省いてよい小さな枠 |
| `data-allow-overflow` / `data-allow-scroll` | はみ出し／縦に1画面の検査から外す（意図したものだけ） |
| CSS の `--tap-min`・`--fs-min` | タップする場所の最小（44px）と、文字の最小（12px。企画書 U6） |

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
| `race` | `reel` → `gap`（先頭との秒差）→ `rank`（順位）→ `sash`（襷が渡る。次が繰り上げなら途切れる） | 総合順位が変わらなければ `rank` はない（1区のあとは必ずある）。8区のあとは `sash` はない |
| `result` | `regret`（悔いの1区間） | — |
| `contract` | `cheer` | `cleared` のときだけある |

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

- `ai`：`{ recruit: 'total' | 'pace' | 'type' | 'mark' | 'gamble' | 'safe' | 'random', policy: 'random' | 方針の key, lineup: 'fit' | 'total' | 'random' | 'auto', call: 'none' | 'smart' | 'push' }`。それぞれの中身は `docs/backlog.md` の「自動プレイの決め方」と「自動プレイの決め方（改造）」（勧誘と方針は、あとのほうが正）。`recruit: 'random'` は、6人から重なりなしで3人を抽選する。`choose` は、素質が開いていない人は `read.odds` の確率と `config.member.paces` の倍率から期待値を出し、型は `sections` から引く（`Dopa.member.typeOfSections`）。`fit` は、`view.entry.fits` の `sec` の合計がいちばん小さい並び（総当たりとの突き合わせも `sec` で行う）。`choose` が**決めるのに読むのは `view` と `config` だけ**（人が知らない値を使わない。`state.seed` は、AI の抽選の種にだけ使う）
- AI の抽選は、`state.seed` から、ゲームとは別の名前の流れ（`'ai'`・用途・年・番号）で引く。部員の名前は種に入れない。同じ `seed` なら、どの AI でもライバルと候補は同じ（I7 は同じ `seed` どうしで比べる）
- `row`：`{ seed, mode, ending, wins, seeds, bestRank, years: [{ year, exempt, passed, ran, rank, spins, picked, fitSec, weak, marked }], spins, ended }`。`picked` は `[{ type, read, pace, marked }]`（その春に選んだ3人。`pace` は本当の素質。**測るために `state` から取る**ので、`choose` には渡さない）。`fitSec` は、`enter` で渡した並びの `fits` の `sec` の合計（走らなかった年は `null`）。`weak` は `[区間の番号]`、`marked` は印の付いた候補の数。`passed` は、予選会が免除の年は `null`。`rank` は、正月を走らなかった年は `null`
- `winRate` は、優勝が1回以上の割合（解任で終わったものも含む）。クリアの割合とは別
- 平均順位（`meanRank`・`meanRankByYear`）は、正月を走った年だけで数える。走った年が1つもなければ `null`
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

## 10. 変えるとき

この約束を変えるときは、PM の承認が要ります（`CLAUDE.md`）。変えたら、この文書と `docs/decisions.md` の両方を直してから、エンジンとUIの担当に伝えます。

## 11. 改造で変える約束（D-030・D-031・D-033〜D-037。`docs/remodel.md`）

**読み方**：段1は本文に写した（2026-12-24）。段2の実装（`docs/backlog.md` の T-622〜T-629）が終わるまで、本文と食い違う所は **11.2節が勝つ**。段2の終わりに PM が本文へ写し、11.2 を縮める。規則と数値の正は企画書。

### 11.1 段1の別名（T-621 で消す）

段1の約束は本文に写した。残っているのは、`view` とイベントにだけある次の別名（state と `profile` にはない。画面はもう読んでいない）。**T-621 が終わったら、この節を消す。**

| 別名 | 中身 |
| --- | --- |
| 候補の `pace` | **段**から決めた値（高い＝`early`、ふつう＝`normal`、低い＝`late` の `Pace`）。本当の素質ではない |
| `view.recruit.openings` | 卒業で空く区間（state の `lastLineup` は、段4で使うので残す） |
| `Member`・`Alumnus`・候補・イベント `joined` の `type`・`specialty` | `{ key, label, abilities }` |
| 候補とイベント `joined` の `stars`・`starsMax`・`starsLabel`、`config.recruit.rumor`、AI の `'rumor'` | 企画書にはない仮のもの |

### 11.2 段2の約束（天候・予報・アクシデント・朝の入れ替え・称号。T-622〜T-629）

規則と数値の正は企画書6節（PO が T-622 の前に書き足す）。ここは形だけ。**区間の数・スピンの数（12・11・4）・局面（phase）・保存の `pack` の版（2）と state の版（4）は変えない。**

#### 天候と、その置き場

```js
Weather  = { key, label, note }     // 'sunny' 晴れ | 'cold' 寒い | 'hot' 暑い | 'rain' 雨 | 'snow' 雪。note は、その天候で何が効くかの1文（画面はそのまま出す）
Forecast = { key, label, odds: [{ key, label, percent }] }   // 予報の型 'clear' 冬晴れ | 'chill' 冷え込み | 'wet' 雨模様 | 'snowy' 雪雲 | 'warm' 季節外れの陽気。
                                                             // odds は、ありうる天候だけ（0% は入れない）。percent は整数で、合計はちょうど 100。config の天候の表の順

view.entry.forecast = { out: Forecast, back: Forecast }      // 1日目（1〜4区）・2日目（5〜8区）
view.entry.fits[id][i] = { value, rank, sec, slip }          // slip を足す：雪だったときに転倒する見込み（整数の%）。4区と5区で、その日の予報に雪があるときだけ。ほかは null
                                                             // value・rank・sec は、いまのまま（晴れのとき）。auto（おまかせ）も、いまのまま天候を見ない

view.race.weather   = { out: Weather | null, back: Weather | null }   // 決まっていない日は null。out は enter のあと、back は4区を走ったあとに入る
view.race.nextSlip  = null | { percent, calm }               // 次に走る区間で、いま転倒する見込み（整数の%）。calm は「落ち着け」のとき。雪の4区・5区の前だけ
view.race.accidents = [{ section, name, isMine, key, label, sec }]    // 走り終えた区間で起きたもの。16校ぶん。区間の順、同じ区間では自分の大学 → 一覧の順。name は校名
Run に足す：weather（天候の key）、accident: null | { key, label, sec }   // key は 'fall' 転倒 | 'stuck' 立ち往生。time には sec が入っている。tierSec には入らない

view.result.regret に足す：avoided: null | { name, label, sec }       // 実際に起きた自校のアクシデントのうち、この入れ替えなら起きなかったもの（2つあれば sec の大きいほう）
```

- **決まる順**：区間のタイム ＝ 基準のタイム − 係数 ×（天候込みの適性 − 50）＋ 役の秒数 ＋ アクシデントの秒数。最後に1回だけ丸める。天候込みの適性 ＝ 適性 ×（1 − 割合）＋ 混ぜる能力 × 割合
- **役の重み**に、天候の倍率を掛ける（本番力・声かけの倍率と、かけ算の順は関係ない。合計を1に割り戻すのは最後に1回）
- **アクシデントが起きるのは雪の4区と5区だけ**（1日目に1つ、2日目に1つなので「1校につき1日1回まで」は、いつも成り立つ）。「落ち着け」は見込みを半分にする（`call.kinds.calm.accidentTimes`）
- 記録の最初の値、予選会、おまかせの並び、いまの弱点は、天候を見ない

#### 乱数（1節に足す。どれも新しい流れ。いまある流れは1つも動かさない）

| 流れ | 引くもの |
| --- | --- |
| 天候（年・日ごと。日は `'out'`／`'back'`） | 予報の型、天候（この順。予報の確率のとおりに引く） |
| アクシデント（年・部員ごと。補欠も） | 0以上1未満の数2つ：起きるか、長さ。雪でなくても、いつも引く |
| ライバルの天候（年・校ごと） | 悪路、スタミナ、アクシデントの数2つ × 4区・5区。いつも同じ数を同じ順に引く |

1節の「守ること」に足す：

5. **天候・予報・アクシデントの数は、プレイヤーの選び（並べ方・朝の入れ替え・声かけ）で1つも変わらない**。ライバルのタイムも変わらない（天候では変わる）
6. **天候が2日とも晴れなら、段1のエンジン（コミット `790f331`）と、全部の区間のタイム・役・順位・悔いが1秒も変わらない**
7. 起きるかの数が見込みより小さければ起きる。だから「落ち着け」は、アクシデントを消すことはあっても、足すことはない。同じ部員を4区と5区のどちらに置いても、使う数は同じ

1節の「だから、同じ部員・同じ声なら、置き場所を変えても役は同じになる」は、**「当日の出来の数は同じ。ただし、天候で役の重みが変わる区間（寒い日の5区など）に移すと、同じ出来でも役が変わることがある」**に直す。悔いの1区間は、天候・出来・アクシデントの数をそのままにして、入れ替えた先の区間の決まりで計算し直す。

#### 朝の入れ替え

```js
{ type: 'swap', section, memberId }     // その日の区間 section の走者を、補欠の memberId と入れ替える

view.race.swap = null | {               // いま入れ替えられるときだけ（下の決まり）
  leg, bench: [id],                     // 走れて、並びに入っていない部員（一覧の順）
  sections: [no × 4],                   // その日の4区間
  fits: { [memberId]: [{ section, value, rank, sec, slip }] }   // 補欠と、その日の走者の、その日の区間だけ（4つ）。決まった天候での値（sec も天候込み。役の平均とアクシデントは入れない）
}
view.race.swaps = [{ leg, section, in: { id, name }, out: { id, name } }]   // した入れ替え（0〜2つ）
```

- 出せるのは、`next` が 1 か 5（その日の最初の区間の前）で、その日にまだ入れ替えていないとき。1日1回。取り消しはない（画面が、決める前に確かめる）。1日目に外れた部員は、2日目の補欠に入る。1日目に走った部員は入らない（並びに入っているので）
- 局面も `next` も進まない。**スピンに数えない**。`day.lineup` が変わるだけで、出来・天候・アクシデントの数・ライバル・声かけの残りは変わらない
- `season.apply` は「いま出せる種類は1つ」（`typeNow`）で断っている。**種類の集合**に直す。`actions` の先頭は `run`（声なし）のまま、そのうしろに声かけ、最後に `swap` の全部（多くて16）。「先頭だけを選び続けると必ず終わりに着く」は変わらない
- 悔いの1区間は、入れ替えたあとの並びから数える

#### 称号

```js
Title = { key, label }                  // 'section1'〜'section8' | 'face1'〜'face8'（○区の顔） | 'snow' | 'rain' | 'record' | 'all'
Member・Alumnus に足す：titles: [Title]  // 見せる順（企画書の表の順）。なければ []。名前の横に1つだけ出すときは先頭
view.result.honors = [{ memberId, name, section, titles: [Title], nerveGain }]   // 今年の区間賞の部員（区間の順）。titles は今年新しく付いたもの（なければ []）。nerveGain は 3 か 0
区間賞の1件（prizes[]）に足す：weather（天候の key）
```

- **称号は保存しない。区間賞（`prizes`）から、見せるときに数える**（`Dopa.member.titles(prizes)`）。だから名鑑の大きさは、区間賞1つにつき `"weather":"snow"` の約17文字しか増えない（名鑑20人がいっぱいでも約1.4KB）
- `weather` のない前の保存データも、そのまま読める（天候の称号が付かないだけ。`broken` にしない）。知らない天候の key なら、その1件の部員は、いまの「名鑑の壊れた1件」と同じ扱い
- **本番力 +3**（`title.nerveGain`）は、年を終えるとき（`next` で `graduated` のあと、学年が上がるとき）に、**初めて**区間賞を取った、来年も残る部員に足す。100で止める。4年生には足さない（`nerveGain` は 0）。区間賞を取った所では足さない（その大会の残りの区間と、悔いの計算が動くため）
- 名鑑の `total`・`rank`（卒業したときの値）は、いまのまま

#### イベント（6節に足す）

| type | いつ | 中身 |
| --- | --- | --- |
| `weatherSet` | `raceStarted` のあと（1日目）と、4区の `legFinished` のあと（2日目。`handoffLost` より後ろ） | `leg`、`weather: Weather` |
| `swapped` | 朝の入れ替え | `leg`、`section`、`in`、`out`（`view.race.swaps` の1件と同じ） |
| `accident` | `sectionRun` のすぐあと。起きた校の数だけ | `view.race.accidents` の1件と同じ |

#### 見せてはいけない値（7節に足す）

| 値 | いつまで |
| --- | --- |
| 決まった天候 | 1日目は `enter` まで、2日目は4区を走り終えるまで（予報の確率は、`entry` から見せる） |
| アクシデントの数（部員の起きるか・長さ）と、起きるかどうか | その区間を走るまで。走らなかった部員のぶんは、`regret` に出る秒と `avoided` だけ |
| ライバルの悪路・スタミナ・見込み | ずっと（起きたアクシデントの校名・秒だけを見せる） |

確かめ方：2日目の天候、部員のアクシデントの数、ライバルの悪路だけを替えた state で、まだ見せない時期の `view`・`actions`・イベントが1文字も変わらない。

#### `config` の置き場（値は出発点。R2-1 で決め、T-624 で測って動かす）

| 道 | 中身 |
| --- | --- |
| `race.weathers.<key>` | `label`・`note`・`effects`（`sections`：区間の番号の一覧、`mix`：`{ ability, weight }` か `null`、`tierTimes`：役の重みの倍率）。書いていない区間は、晴れと同じ |
| `race.forecasts.<key>` | `label`・`weight`（型の重み）・`odds.<天候>.prob`（合計1、どれも 0.01 の倍数。合わなければ例外） |
| `race.accident` | `weather`（`'snow'`）・`sections`（`[4, 5]`）・`base` 0.30・`baseRough` 50・`slope` 0.010・`range` `[0.02, 0.6]`・`sec` `[150, 360]`・`kinds`（`fall` 転倒、`stuck` 立ち往生 と、そう呼ぶ秒の下限 270） |
| `race.rivals.rough` `{ base: 50, pull: 0.5, spread: 10 }`、`race.rivals.staminaSpread` 7 | ライバルの悪路 ＝ base ＋ pull ×（その年の力 − base）＋ ぶれ。スタミナ ＝ その年の力 ＋ ぶれ |
| `race.swapsPerDay` 1、`title`（称号の名前と順、`nerveGain`） | — |

#### 自動プレイ（9.5節に足す）

- `ai` に足す：`lineup: 'forecast'`（予報の確率での、秒の期待値の合計がいちばん小さい並び）、`call: 'snow'`（雪の4区・5区の前だけ、期待値がよくなるなら「落ち着け」）、`swap: 'none' | 'morning'`（省いたら `'none'`。決まった天候で、期待値が1秒以上よくなる入れ替えのうち、いちばんよい1つ）。どれも `view` と `config` だけから決める
- `row.years[]` に足す：`weather`（`{ out, back }` の key。走らなかった年は `null`）、`power`（**実力順位**：天候も役もアクシデントもないときの合計で、16校を並べた順位。測るために state から取る）、`slips`（自校のアクシデントの数）、`swaps`（入れ替えの数）

#### 演出（9節「演出」に足す）

- `race` の段：`reel` → **`slip`**（アクシデント。`accidents` に、いま走った区間のものがあるときだけ）→ `gap` → `rank` → `sash` → **`sky`**（天候の発表。4区のあとだけ）。`enter` で本番に入ったときは `sky` だけ
- `Dopa.ui.motion.ms.race.slip`・`.sky` は、どちらも 700 以下
- `slip` より前に、アクシデントを文字にも属性にも出さない。`sky` より前に、2日目の天候を出さない

### 11.3 段3・4で足すものの置き場（見通し。細かい形は段の前に書く）

| 段 | 足すもの | 置き場 |
| --- | --- | --- |
| 3 | お金・スポンサー | いつも入っている `view.money`（いまの財布、スポンサーの社数と**上限**）。社数は0〜**5社**（D-034）。上限は `config` に置き、画面は view の上限を読んで「スポンサー 5社（上限）」と出す（画面が数を持たない）。シード権・優勝・営業のどれで増えても、上限を超えない。営業を選ぶ前に見せる「+1社」も、上限のときは増えないと分かるようにする。候補に `cost`（見立てには値段を付けない）。「ひとこと」は落とした（D-036）。財布を超える `recruit` は断る。0円の3人がいるので `actions` は空にならない |
| 3 | 行き先 | `view.train.policies`・`policy` と操作の `policy` を、`places`・`place` に**替える**（足すのではない。段3の約束を書いたら、シニアPM の点検が要る）。`camp` は消える。`actions` の先頭は「前回の行き先が、いまの財布で払えて、営業でなければそれ。だめなら自校」。海外トレは役の**重みだけ**を替え、乱数を引く回数は変えない |
| 4 | 担当区間 | 局面 `plan` を `recruit` と `train` のあいだに足す。画面は `entry` を使うので、4節の「phase と画面は1対1」はここだけ崩れる：`src/ui/flow.js` の `showState`（いまは局面の名前の画面をそのまま出す）を直す。局面 `plan` でも **`view.entry` を入れ**、`fits` は**全員ぶん**（12人。並べるのは8人と補欠4人）。操作 `{ type: 'plan', lineup }`。冬の `entry.auto` は「おまかせ」のまま残し、`entry.planned` を足す |
| 4 | 設備 | `view.train.gear`。操作 `buy`・`repair`（スピンに数えない。局面は進まない） |

- **新しい抽選は、すべて新しい名前の流れから引く**（1節の「守ること」4）。いまある抽選は動かさない
- それでも、**段3・4の基準画像は、段ごとに遊びの画面がほぼ全部変わる**（天候・お金・行き先・担当区間は、部員の伸びと順位を動かすので、見本の中の数と名前が変わる）。段ごとに、段1の T-608 と同じくらい（約2時間半）の作り直しを見込む
- 局面が進まない操作（`buy`・`repair`）を足すときは、段2で `swap` のために作った「出せる種類の集合」に足す。`actions` の先頭は、いつも局面が進む操作にする
