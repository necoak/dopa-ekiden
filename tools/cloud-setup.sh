#!/bin/bash
# ドパ襷：claude.ai/code の環境の「セットアップスクリプト」欄に、
# このファイルの中身をそのまま貼る（S-01、docs/dev-plan.md 9節）。
# e2e（画面の回帰テスト）に要る npm のパッケージを package-lock.json のとおりに入れ、
# 足りなければブラウザ（Chromium・WebKit）も入れる。
# - エージェントは npm install・npm ci・npx を使わない。入れるのはこのスクリプトだけ
# - e2e.config.mjs と package-lock.json のあるリポジトリを全部探して npm ci をする
# - ブラウザは、要る版がもう置き場にあれば取得しない（標準イメージの /opt/pw-browsers）
# - 失敗しても必ず 0 で終わる（セッションは始まる）。最後の「e2e の準備：」の行が結果
# - 通信先：registry.npmjs.org。ブラウザを取得するときだけ cdn.playwright.dev、
#   playwright.download.prss.microsoft.com、Ubuntu のパッケージの置き場（root のとき）
# - DOPA_SETUP_DRY=1：何も入れずに、するはずのことだけを出す。全体は100行・1行200バイトまで
set +e -u
export E2E_TELEMETRY_DISABLED=1 DO_NOT_TRACK=1 NO_UPDATE_NOTIFIER=1
INSTALL_DIR=/opt/ms-playwright                  # 取得するときの置き場
BROWSER_DIRS=("$INSTALL_DIR" /opt/pw-browsers)  # 探す置き場（tools/e2e.mjs と同じ順）
DRY="${DOPA_SETUP_DRY:-}"
problems=""
log() { echo "[dopa-setup] $*"; }
bad() { problems="${problems:+$problems / }$*"; }

log "ユーザー：$(id -un 2>/dev/null)（uid $(id -u 2>/dev/null)） 今の場所：$(pwd)"
log "Node：$(node -v 2>/dev/null || echo なし) npm：$(npm -v 2>/dev/null || echo なし)"
log "日本語のフォント：$(fc-list :lang=ja 2>/dev/null | wc -l) 個"
[ -n "$DRY" ] && log "DOPA_SETUP_DRY：何も入れない"

# Node の版（e2e 0.26.1 は 22.22.3 以上、24 系なら 24.8 以上）
NODE_OK='const [a,b,c]=process.versions.node.split(".").map(Number);
process.exit(a>24||(a===24&&b>=8)||(a===22&&(b>22||(b===22&&c>=3)))?0:1)'
node -e "$NODE_OK" 2>/dev/null || bad "Node の版が足りない（22.22.3 以上が要る）"

# リポジトリを全部探す。スクリプトは、ふつうリポジトリを置いたフォルダで動く
repos=()
add_repo() {
  local d="$1" r
  [ -n "$d" ] && [ -f "$d/e2e.config.mjs" ] && [ -f "$d/package-lock.json" ] || return 0
  d="$(cd "$d" && pwd -P)"
  for r in ${repos[@]+"${repos[@]}"}; do [ "$r" = "$d" ] && return 0; done
  repos+=("$d")
}
for d in "${CLAUDE_PROJECT_DIR:-}" "$(pwd)" "$(pwd)"/* "${HOME:-/x}"/* /home/*/* /workspace/*; do
  add_repo "$d"
done
log "リポジトリ：${repos[*]:-見つからない}"
[ ${#repos[@]} -eq 0 ] && bad "リポジトリが見つからず、npm ci をしていない"

# そのリポジトリの e2e が使うブラウザの置き場の名前（playwright-core の browsers.json）
NEED_JS='const fs=require("fs"),d=process.argv[1];
const f=[d+"/node_modules/@e2e-dev/web/node_modules/playwright-core/browsers.json",
  d+"/node_modules/playwright-core/browsers.json"].find(x=>fs.existsSync(x));
if(!f)process.exit(1);
const r=Object.fromEntries(JSON.parse(fs.readFileSync(f,"utf8")).browsers.map(b=>[b.name,b.revision]));
console.log("chromium_headless_shell-"+r["chromium-headless-shell"]+" webkit-"+r.webkit);'
need_of() { node -e "$NEED_JS" "$1" 2>/dev/null; }
# 要るブラウザが全部そろっている置き場（なければ失敗）
have_dir() {
  local dir n ok
  for dir in "${BROWSER_DIRS[@]}"; do
    ok=1
    for n in $1; do [ -f "$dir/$n/INSTALLATION_COMPLETE" ] || ok=0; done
    [ "$ok" = 1 ] && { echo "$dir"; return 0; }
  done
  return 1
}

deps=""
[ "$(id -u 2>/dev/null)" = "0" ] && deps="--with-deps"
for repo in ${repos[@]+"${repos[@]}"}; do
  name="$(basename "$repo")"
  if [ -n "$DRY" ]; then
    log "$name：npm ci をするはず（$repo）"
  else
    log "$name：npm ci（$repo）"
    (cd "$repo" && npm ci --no-audit --no-fund) || { bad "$name：npm ci が通らなかった"; continue; }
  fi
  need="$(need_of "$repo")"
  if [ -z "$need" ]; then
    [ -n "$DRY" ] && log "$name：node_modules がまだない。要るブラウザは npm ci のあとで分かる"
    [ -z "$DRY" ] && bad "$name：playwright-core の browsers.json が読めない"
    continue
  fi
  if dir="$(have_dir "$need")"; then
    log "$name：ブラウザはもうある（$need、置き場 $dir）。取得しない"
    continue
  fi
  if [ -n "$DRY" ]; then log "$name：ブラウザを $INSTALL_DIR に入れるはず（$need）"; continue; fi
  log "$name：ブラウザを入れる（$need → $INSTALL_DIR $deps）"
  mkdir -p "$INSTALL_DIR" 2>/dev/null
  [ -w "$INSTALL_DIR" ] || { bad "$name：ブラウザの置き場（$INSTALL_DIR）に書けない"; continue; }
  (cd "$repo" && PLAYWRIGHT_BROWSERS_PATH="$INSTALL_DIR" \
    ./node_modules/.bin/e2e-web install chromium webkit $deps) || bad "$name：ブラウザを入れられなかった"
  chmod -R a+rwX "$INSTALL_DIR" 2>/dev/null
  have_dir "$need" >/dev/null || bad "$name：入れたあともブラウザがそろっていない（$need）"
done
for dir in "${BROWSER_DIRS[@]}"; do log "置き場 $dir：$(ls "$dir" 2>/dev/null | tr '\n' ' ')"; done

if [ -n "$problems" ]; then log "e2e の準備：足りない → $problems"
elif [ -n "$DRY" ]; then log "e2e の準備：判定していない（DOPA_SETUP_DRY。何も入れていない）"
else log "e2e の準備：OK"; fi
exit 0
