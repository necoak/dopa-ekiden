# ドパ襷 開発ルール

このリポジトリは、スマホ縦画面で遊ぶ育成スロットゲーム「ドパ襷」を作る。ドパシリーズのテンプレート（`necoak/dopa-template`）から作った。シリーズで共通の決まりは `docs/decisions.md` の S-番号、テンプレートの使い方は `docs/template.md`。全エージェントがこのルールに従う。

## 正となる文書

- 仕様：`docs/game-design.md`（変更できるのはPOだけ）。**かんたん版は `docs/simple.md`**（書いてあることは、企画書より優先する）
- 開発計画と体制：`docs/dev-plan.md`
- エンジンとUIの約束：`docs/api.md`（変更はPMの承認が必要）
- タスクと割り当て表：`docs/backlog.md`（PMが更新）
- 進捗：`docs/status.md`（PMOが更新。次のセッションのPOが最初に読む）
- 決定記録：`docs/decisions.md`（決定はPO、記入はPM）
- 検証の記録：`docs/qa/log.md`（qaが追記）

長時間の作業では会話が要約され、コンテナが作り直されるとサブエージェントも消える。決まったことと進み具合は必ず上のファイルに書く。会話の記憶を当てにしない。

## 言語

報告、ドキュメント、コミットメッセージは日本語で書く。コードの識別子とファイル名は英語。

## 体制（誰が誰を起動するか）

サブエージェントは、さらにサブエージェントを起動できない（S-02）。だから、**エージェントを起動するのはPO（メインセッション）だけ**。

1. POがPM（`pm`）を起動し、マイルストーンの計画と**割り当て表**（`docs/backlog.md`）を受け取る
2. POが割り当て表の回の順に、実行部隊（`dev-engine`、`dev-ui`）を前面で起動する。1回の起動は1タスク（近いものの小さな束）
3. 実装のあと、画面に関わるタスクはテストエージェント（`e2e`）を、続けて `qa` を起動する。**実装した担当に検証させない。POが自分で実装したものも、必ず別に起動した qa が検証する**
4. qa が合格を出したら（`docs/qa/log.md` に合格の行）、POかPMがタスク単位でコミットし、POが push する
5. 困ったら、POがシニアPM（`senior-pm`）に相談する。マイルストーンの終わりとセッションを終える前に、POがPMO（`pmo`）を起動する

実装 → 検証 → コミットは、1つの作業ツリーの中では1つずつ順に進める。**検証（e2e・qa）が動いているあいだは、ほかのエージェントに作業ツリーを書かせない**（検証役は、止まっている作業ツリーを見る。わざと壊して確かめて戻すこともある）。同じときに2体を動かしてよいのは、持ち場が重ならず、どちらもビルドしない組み合わせか、**別々の作業ツリー（`git worktree`）で動くとき**だけ（D-067。1つの作業ツリーの中では、書くのはいつも1体。全部で3体まで。重い測定と e2e は重ねない）。くわしくは `docs/dev-plan.md` の3節。

## 外部通信の禁止

GitHubへの `git push` と `git pull` 以外の外部通信はしない。

- `npm install`、`npm ci`、`npx`、`pip install` を使わない。Node.js の標準機能だけで作る
- CDN、Webフォント、外部画像を使わない。フォントは端末のシステムフォント
- WebFetch、WebSearch、MCPサーバー、ブラウザのダウンロードを使わない
- 成果物の中に `http://` や `https://` の参照を入れない（`tools/check.mjs` で検査する）
- ヘッドレスのブラウザは、必ず `tools/shot.mjs` か `npm run e2e` から起動する（通信止めの設定が付く）。`google-chrome` を直接起動しない

例外は、画面の回帰テストの e2e だけ（S-01。ユーザーの承認：ドパ球 2026-12-07、ドパ拳 2026-12-09、ドパ襷 2026-12-22。テンプレートから作ったゲームも同じ形で使う）。

- テスト専用に `e2e` 0.26.1 と `@e2e-dev/web` 0.17.2 を devDependencies に入れる（`package.json`・`package-lock.json` で版を固定）。dist には入れない。ゲーム本体は引き続き Node.js の標準機能と外部参照なしで作る
- パッケージ（`npm ci`）と、足りないときのブラウザ（Chromium・WebKit）を入れるのは、クラウド環境のセットアップスクリプト（`tools/cloud-setup.sh`）だけ。エージェントは `npm install`・`npm ci`・`npx`・ブラウザの取得を使わない。足りなければ（`npm run e2e -- --check` が OK と出なければ）報告し、画面の確認は `tools/shot.mjs` で行う
- e2e の利用統計と新しい版の確認は止める（`npm run e2e` の入口 `tools/e2e.mjs` が環境変数を付ける）。e2e の AI の機能（agent ステップ、`e2e mcp`）は使わない
- e2e で開くページの外部への通信は、テストの下ごしらえ（`tests/e2e/support.mjs` の `guard`）がすべて止める

## 成果物とコマンド

成果物は `dist/index.html` の1枚。サーバーなしで、ファイルを直接開いても動く。

| 目的 | コマンド |
| --- | --- |
| **全ゲートを順に回して1つの表にする** | `node tools/gate.mjs`（バランスを省くなら `--quick`）。実装の担当（dev-engine・dev-ui）は必ず `--shot` を付ける（e2e を回さない。e2e は基準画像のない画面の画像を書き足すので、回すのはテストエージェントと qa と PO と、コミットが済んだ状態で回す PMO） |
| ビルド | `node tools/build.mjs` |
| テスト | `node --test tests/` |
| バランス検証 | `node tools/sim.mjs` |
| 通しプレイ1万回と保存の往復（ふだんのテストには100契約だけ入っている。M3 と M5 の終わりに回す） | `node tests/flow/long-play.js`（`--n`・`--from`。約1分） |
| 静的チェック | `node tools/check.mjs` |
| 画面のスクリーンショットと自己テスト | `node tools/shot.mjs`（ヘッドレスChrome、`$CHROME_PATH`。幅320は `--sizes 320x568`） |
| 画面の回帰テスト（基準画像との比較と自己テスト。回すのはテストエージェント `e2e`） | `npm run e2e`（絞るときは `npm run e2e -- --grep title`、`-- --target chromium-390x844`） |
| e2e が回せるかだけを確かめる | `npm run e2e -- --check` |
| 意図した見た目の変化を基準画像にする | `npm run e2e:update -- --grep <画面>` |
| 画面と見本の一覧を作り直す | `npm run e2e:targets` |

## ディレクトリの持ち主

自分の持ち場以外のファイルは書き換えない。必要ならPOに頼む。ツールが生成するもの（`dist/` と `docs/qa/shots/`）は持ち場の対象外で、誰がツールを動かして更新してもよい。`docs/qa/shots/` はその場で見るためのもので、リポジトリには入れない（見た目の記録は e2e の基準画像が正。S-06）。

| パス | 持ち主 |
| --- | --- |
| `src/engine/`、`tests/engine/`、`tests/helpers/`、`tests/index.js`、`tools/sim.mjs` | dev-engine |
| `src/ui/`、`src/styles/`、`src/index.html`、`tools/build.mjs`、`tools/minify.mjs`、`tools/shot.mjs`、`tests/build/` | dev-ui |
| `tests/flow/`、`tests/static/`、`tools/check.mjs`、`tools/check-words.mjs`、`tools/gate.mjs`、`docs/qa/` | qa |
| `tests/e2e/`（基準画像を含む）、`e2e.config.mjs`、`tools/e2e.mjs` | e2e（テストエージェント） |
| `docs/backlog.md`、`docs/decisions.md`、`docs/api.md` | pm |
| `docs/status.md` | pmo |
| `docs/game-design.md`、`docs/simple.md`、`docs/remodel.md`、`docs/changelog.md`、`docs/dev-plan.md`、`docs/template.md`、`CLAUDE.md`、`README.md`、`.claude/`、`package.json`、`package-lock.json`、`.gitignore`、`template.json`、`tools/cloud-setup.sh`、`tools/init-game.mjs`、`tools/make-trial.mjs`、`src/simple/`、`tests/simple/`、`tools/make-simple.mjs`、`tools/measure-simple.mjs`、`tools/measure-simple-print.mjs`、`tools/long-play-simple.mjs` | PO（メインセッション） |

`docs/backlog.md` のタスクの状態の列（未着手・作業中・QA待ち・完了・差し戻し）、宿題の行の追加、PMに聞かれたことへのPOの返事、POの決定（`docs/decisions.md`）をそのまま写すだけの完了条件・割り当て表の直しは、POも書いてよい（起動の前後に書く。PMを毎回起動しなくて済むように）。タスクの分け直しや完了条件の作り直しは、PMに頼む。

## コードの決まり

- ゲームの数値はすべて `src/engine/config.js` に置く。コードに数値を直書きしない
- エンジンは画面に依存しない純粋な関数にする。乱数はシード付きにして、同じシードなら同じ結果にする
- UIはゲームのルールを持たない。エンジンの状態とイベントを描くだけ
- 画面を足したら、`Dopa.ui.listScreens()` と見本（`listPresets()`）と自己テスト（`registerSelfTest`）に登録する。登録のない画面は、画面のゲートに検査されない
- localStorage の読み書きは必ず try/catch で包み、使えなくても遊べるようにする
- 実在の大会名・団体名・チーム名・選手名、既存のゲームの作品名と能力名を使わない。大会名・チーム名・対戦相手名などはすべて架空にする（題材ごとの決まりは企画書の「権利」の節。禁止語の一覧は `tools/check-words.mjs`）
- 競技や題材の一般名詞（ポジション名、技の一般名など）は使ってよい

## 検証の決まり

- 合格・完了と言えるのは、自分で回して見たものだけ。記録（`docs/backlog.md` の「完了」、`docs/status.md`）を、事実より先に進めない。検証の前に「合格」「完了」と書かない
- ゲートの表の「回していないもの」と「注意」の行は、合格の行と同じ重さで読む（回していないものを合格と数えない）
- 見ていないもの（演出のテンポ、音、振動、実機での見え方）は合格にせず、`docs/qa/device-check.md` に回す
- 通すためにテストを緩めない：テストを外す・飛ばす、しきい値や許容画素を上げる、塗りつぶしを足す、合格するまで回し直す、をしない。必要だと思ったら、理由を添えてPOに上げる
- e2e の基準画像を足す・更新するのは、タスクが「見た目を変える」と書いた画面だけ。更新した画像は、テストエージェントと qa が自分の目で見る

## Git

- 作業ブランチは、セッション開始時にチェックアウトされているブランチ（クラウドが決める。`docs/status.md` に書く）。ほかのブランチには push しない
- 実行部隊（dev-engine、dev-ui、qa、e2e、pmo、senior-pm）は git の状態を変えない
- コミットするのはPOかPM。QAの合格（`docs/qa/log.md` の行）を確かめてから、タスク単位でコミットする（例：`T-202: タイトルとモード選択の画面`）
- 途中で途切れそうなとき（長い作業の区切り、セッションを終える前）は、POが `T-番号（途中）: 作業を退避する` でコミットしてよい。QAの合格は要らないが、タスクは「完了」にしない
- push するのはPOだけ。**タスクのコミットごとに push する**（コンテナが作り直されると、push していないものは消える）
- PRは、ユーザーが頼んだときだけ作る。ふだんは push 後に `https://github.com/necoak/dopa-ekiden/compare/<ブランチ>` を報告する
