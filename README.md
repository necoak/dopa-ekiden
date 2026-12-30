# ドパ襷

スマホ縦画面で遊ぶ育成ガチャゲーム。架空の大学の駅伝部の監督になり、最長10年のあいだに正月の大学駅伝（架空）で総合優勝を目指す。ドパシリーズのテンプレート（`necoak/dopa-template`）から作った。企画書は `docs/game-design.md`。**公開するのは、選ぶことを減らした「かんたん版」**（仕様は `docs/simple.md`。企画書より優先する）。

成果物は `dist/index.html` の1枚で、サーバーも外部通信もなしで動く。

## 遊び方

`dist/index.html` をブラウザで開く（スマホの縦画面向け）。1年は約2分、最長10年。新入生ガチャと練習ガチャを引き、天気予報を見て並びを決めると、本番は自動で走る。毎年の春に、その端末のブラウザの中に自動で保存する。音は右上のボタンで切りかえる（iPhone のマナーモードでは鳴らない）。

いまの版と変わったところは `docs/changelog.md` にある。

## 開発

Claude Code のクラウドセッションで、マルチエージェントのチーム（PO・PM・シニアPM・PMO・dev-engine・dev-ui・qa・e2e）が作る。

| 知りたいこと | 読むもの |
| --- | --- |
| いまどこまで進んでいるか | `docs/status.md` |
| 全員が守るルール | `CLAUDE.md` |
| テンプレートの使い方と変更の記録 | `docs/template.md` |
| 体制、進め方、クラウド環境の設定、次のセッションの始め方 | `docs/dev-plan.md`（3節・9節・11節） |
| タスクと割り当て表 | `docs/backlog.md` |
| 決めたこと（シリーズ共通の S-番号を含む） | `docs/decisions.md` |

```
node tools/gate.mjs          # 全ゲート（ビルド・テスト・静的チェック・画面・バランス）を1つの表に
node tools/gate.mjs --quick  # バランスを省く
node tools/make-simple.mjs 出力先.html  # 試遊ページ用の1枚を作る（docs/simple.md）
node --test tests/simple/simple.test.js  # かんたん版の通しのテスト
```
