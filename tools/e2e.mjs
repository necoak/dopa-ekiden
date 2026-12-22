// e2e（画面の回帰テスト）の入口。npm run e2e から呼ぶ（S-01。持ち主：e2e）
//
//   npm run e2e                         ビルドしてから全部を回す
//   npm run e2e -- --grep title         画面を絞る（後ろの引数はそのまま e2e run に渡す）
//   npm run e2e -- --target webkit-390x844
//   npm run e2e:update                  意図した見た目の変化を基準画像にする（--update-snapshots）
//   npm run e2e:targets                 画面と見本の一覧（tests/e2e/targets.json）を dist から作り直す
//   --no-build                          ビルドを省く
//   --check                             回さずに、準備ができているかだけを出す（終了コード 0：回せる / 3：足りない）
//
// e2e の利用統計と新しい版の確認は、ここで環境変数を付けて止める（設定ファイルでは止められない）。
// パッケージとブラウザは入れない。クラウドでは環境のセットアップスクリプト（tools/cloud-setup.sh）が入れる。
// 足りないときは終了コード 3 で終わる（テストの不合格の 1 と分ける。tools/gate.mjs が「回せない」と読む）。
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const NOT_READY = 3;
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const take = (flag) => {
  const i = args.indexOf(flag);
  if (i < 0) return false;
  args.splice(i, 1);
  return true;
};
const noBuild = take('--no-build');
const writeTargets = take('--write-targets');
const checkOnly = take('--check');

const notReady = (lines) => {
  for (const l of lines) console.error(`e2e: ${l}`);
  console.error('e2e: エージェントは自分で入れず（npm install・npm ci・npx・ブラウザの取得は禁止）、このことを報告してください。');
  process.exit(NOT_READY);
};

const [major, minor, patch] = process.versions.node.split('.').map(Number);
const nodeOk = major > 24 || (major === 24 && minor >= 8) || (major === 22 && (minor > 22 || (minor === 22 && patch >= 3)));
if (!nodeOk) notReady([`Node ${process.versions.node} では動きません（22.22.3 以上、24 系なら 24.8 以上）`]);

const cli = join(root, 'node_modules', 'e2e', 'dist', 'cli', 'bin.js');
if (!existsSync(cli)) {
  notReady(['node_modules に e2e がありません。クラウドでは環境のセットアップスクリプト（tools/cloud-setup.sh）が入れます。']);
}

const env = { ...process.env, E2E_TELEMETRY_DISABLED: '1', DO_NOT_TRACK: '1', NO_UPDATE_NOTIFIER: '1' };

let runArgs = ['run', ...args];
if (writeTargets) {
  env.DOPA_WRITE_TARGETS = '1';
  runArgs = ['run', '--target', 'chromium-390x844', '--grep', '^targets$', ...args];
}

// 使うブラウザがそろっている置き場を探す。e2e は足りないブラウザを実行のたびに自動で取得し、
// それを止める設定がない（同梱の説明書 reference/web.mdx「Installing browsers」）。エージェントがブラウザを取得しないように、ここで止める
const found = await findBrowsers(runArgs);
if (!found.dir) {
  notReady([
    `ブラウザがありません：${found.need.join('、')}`,
    `探した置き場：${found.tried.map((t) => `${t.dir}（足りない：${t.missing.join('、')}）`).join(' ／ ')}`,
    'クラウドでは環境のセットアップスクリプト（tools/cloud-setup.sh）が入れます。',
    '足りない環境を外して回すときは --target で選びます（例：--target chromium-390x844）。',
  ]);
}
env.PLAYWRIGHT_BROWSERS_PATH = found.dir;

if (checkOnly) {
  console.log(`e2e の準備：OK（Node ${process.versions.node}、ブラウザ ${found.need.join('・')}、置き場 ${found.dir}）`);
  process.exit(0);
}

if (!noBuild) {
  const b = spawnSync(process.execPath, [join(root, 'tools', 'build.mjs')], { cwd: root, stdio: 'inherit', env });
  if (b.status !== 0) process.exit(b.status ?? 1);
}

const r = spawnSync(process.execPath, [cli, ...runArgs], { cwd: root, stdio: 'inherit', env });
process.exit(r.status ?? 1);

// 選んだ環境（--target。なければ e2e.config.mjs の全部）のブラウザが全部そろっている置き場を、候補の順に探す。
// 環境の名前は「ブラウザ名-幅x高さ」（e2e.config.mjs）。ブラウザの版は e2e が使う playwright-core の browsers.json から読む。
//
// 置き場の候補（上から）：
//   1. 環境変数 PLAYWRIGHT_BROWSERS_PATH（あれば）
//   2. /opt/ms-playwright（tools/cloud-setup.sh が入れる場所）
//   3. /opt/pw-browsers（クラウドの標準イメージの置き場。版が合えばそのまま使える）
//   4. OS ごとの既定の置き場（手元の PC）
// ドパ球では 1 だけを見ていて、環境変数の指す場所が空だとほかにあっても回せなかった（2026-12-09 に確かめた）
async function findBrowsers(list) {
  const targets = [];
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (a === '--target' && list[i + 1]) targets.push(...list[++i].split(','));
    else if (a.startsWith('--target=')) targets.push(...a.slice('--target='.length).split(','));
  }
  let names = targets;
  if (!names.length) {
    const config = (await import(pathToFileURL(join(root, 'e2e.config.mjs')).href)).default;
    names = config.targets.map((t) => t.name);
  }
  const browsers = [...new Set(names.map((n) => n.split('-')[0]))];

  const pwDir = [join(root, 'node_modules', '@e2e-dev', 'web', 'node_modules', 'playwright-core'), join(root, 'node_modules', 'playwright-core')]
    .find((d) => existsSync(join(d, 'browsers.json')));
  if (!pwDir) return { dir: null, need: ['playwright-core の browsers.json が見つからない'], tried: [] };
  const rev = Object.fromEntries(JSON.parse(readFileSync(join(pwDir, 'browsers.json'), 'utf8')).browsers.map((b) => [b.name, b.revision]));
  const dirOf = { chromium: `chromium_headless_shell-${rev['chromium-headless-shell']}`, webkit: `webkit-${rev.webkit}`, firefox: `firefox-${rev.firefox}` };
  const need = browsers.map((b) => dirOf[b] || `${b}（不明な環境の名前）`);

  const fallback = process.platform === 'win32'
    ? join(env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'ms-playwright')
    : process.platform === 'darwin'
      ? join(homedir(), 'Library', 'Caches', 'ms-playwright')
      : join(env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'ms-playwright');
  const fromEnv = env.PLAYWRIGHT_BROWSERS_PATH && env.PLAYWRIGHT_BROWSERS_PATH !== '0' ? [env.PLAYWRIGHT_BROWSERS_PATH] : [];
  const linux = process.platform === 'linux' ? ['/opt/ms-playwright', '/opt/pw-browsers'] : [];
  const candidates = [...new Set([...fromEnv, ...linux, fallback])];

  const tried = [];
  for (const dir of candidates) {
    const missing = browsers
      .filter((b) => !dirOf[b] || !existsSync(join(dir, dirOf[b], 'INSTALLATION_COMPLETE')))
      .map((b) => dirOf[b] || b);
    if (!missing.length) return { dir, need, tried };
    tried.push({ dir, missing });
  }
  return { dir: null, need, tried };
}
