# ドパ襷

スマホ縦画面で遊ぶ育成スロットゲーム。ドパシリーズのテンプレート（`necoak/dopa-template`）から作った（テンプレートのままなら、中身は見本のゲーム：能力3つ・10スピンで総合を目標まで上げる）。企画書は `docs/game-design.md`。

成果物は `dist/index.html` の1枚で、サーバーも外部通信もなしで動く。

## 新しいゲームを作る

`docs/template.md` を読む。短く言うと：

```
node tools/init-game.mjs --name ドパ駅伝 --slug dopa-ekiden --key dopaekiden --tagline "ドーパミン駅伝"
node tools/gate.mjs --quick
```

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
```
