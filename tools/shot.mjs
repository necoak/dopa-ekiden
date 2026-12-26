#!/usr/bin/env node
// 画面のスクリーンショットと自己テスト。dist/index.test.html（自己テスト入りの検査用の1枚）を
// ヘッドレスChromeで file:// として開き、
// ?screen= ごとに決まったサイズで撮って docs/qa/shots/<画面>-<幅>x<高さ>.png に保存する。
// UI が登録した見本（Dopa.ui.listPresets、?screen=X&preset=名前）も撮り、<画面>-<見本>-<幅>x<高さ>.png に保存する。
// あわせて横スクロール、起動エラー、コンソールのエラー、外部への通信、?selftest の結果を読んで表にする。
// 保存データ（localStorage）は、どのページも開く前に消す（前の撮影の保存が次の撮影に響かない）。
// 撮ったあとに localStorage に何か残っていたら問題として数える（見本と自己テストは本物の保存を読み書きしない約束）。
// Node.js の標準機能だけを使う。Chrome とは DevTools Protocol（--remote-debugging-pipe）で直接話す。
//
// 使い方:
//   node tools/shot.mjs                 全画面と全部の見本（UI に登録された一覧から取る）
//   node tools/shot.mjs title           指定した画面とその見本だけ（複数可）
//   node tools/shot.mjs create:genius   指定した見本だけ（画面名:見本名）
// オプション:
//   --no-build          先に node tools/build.mjs を呼ばない
//   --seed N            各画面の URL に &seed=N を付ける
//   --name long         各画面の URL に &name=long を付ける（選手の名前を8文字の見本にする。名前の折れの確認）。
//                       画像は <画面>[-<見本>]-namelong-<幅>x<高さ>.png に保存する（ふつうの画像を上書きしない）
//   --sizes WxH,WxH     撮るサイズ（既定 390x844,360x640,402x874+116+34）。幅x高さ+上+下 と書くと、端末の使えない場所
//                       （時計や操作の帯）を、画面の CSS の変数 --inset-top・--inset-bottom に入れて撮る。高さは端末の全体
//   --motion normal     動きを減らす設定をやめる（既定は reduce。撮るたびに絵が変わらないようにする）
//   --details           合格した項目も含め、自己テストの全項目の detail を表のあとに出す
//   --no-presets        見本を撮らない（画面そのものだけ）
//   --eval FILE         撮ったあと、各ページで FILE の JavaScript（式）を評価し、結果を出す（多数の seed を通しで回す検査など）。
//                       結果が { ok: false, ... } なら問題として数える。文字列ならそのまま出す
//   --no-extra          画面ごとの追加サイズ（EXTRA_SIZES。practice の 360x560 など）を撮らない
//   --dist PATH         撮る HTML を指定する（既定 dist/index.test.html）。一時コピーに不具合を入れて、自己テストが気づくかを
//                       確かめるときに使う。Chrome の起動と通信止めの設定は既定と同じ。指定したときはビルドしない。
//                       自己テストの入っていない1枚（本番の dist/index.html）を指定したときは、
//                       画像と起動のエラー（横スクロール・例外・外部通信・localStorage も）だけを見る
//   --out DIR           画像の保存先（既定 docs/qa/shots。--dist を指定したときの既定は、その HTML と同じ場所の shots/）
//   --help
//
// Chrome の場所: 環境変数 CHROME_PATH、なければ /usr/bin/google-chrome
// 終了コード: 0 全部合格 / 1 問題あり（横スクロール、起動エラー、自己テスト不合格など）/ 2 Chrome がない・道具の失敗

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SHORT_SCREENS, SHORT_VIEWPORT } from '../tests/e2e/support.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// 既定は自己テスト入りの検査用の1枚（本番の dist/index.html には自己テストが入らない）
const DEFAULT_DIST = join(ROOT, 'dist', 'index.test.html');
const DEFAULT_OUT_DIR = join(ROOT, 'docs', 'qa', 'shots');
// 撮る HTML と画像の保存先（--dist / --out で変わる。main の最初に決める）
let DIST = DEFAULT_DIST;
let OUT_DIR = DEFAULT_OUT_DIR;
// 3つ目は、上116・下34 が使えない 402×874（iPhone のアプリの中で開いた大きさ。試遊で、中継の窓がつぶれた。D-048）
const DEFAULT_SIZES = '390x844,360x640,402x874+116+34';
// 画面ごとに既定へ足すサイズ（--sizes を指定したときと --no-extra のときは足さない）。
// プレイ画面は高さ560以上でどの局面でも1画面に収める（POの暫定の決定）ので、下限の高さも撮る
// 高さ560でも1画面に収める約束の画面（プレイ中の画面）。名前と大きさは tests/e2e/support.mjs の1か所に置く
// （テストエージェントが画面を足すと、e2e が回せないセッションの shot でも同じ画面を 360x560 で撮る）
const EXTRA_SIZES = Object.fromEntries(SHORT_SCREENS.map((s) => [s, [`${SHORT_VIEWPORT.width}x${SHORT_VIEWPORT.height}`]]));
const DEFAULT_CHROME = '/usr/bin/google-chrome';

// 待ち時間（ミリ秒）
const TOTAL_TIMEOUT_MS = 1_800_000; // 全体の上限。超えたら Chrome を止めて終わる（dopa-yakyu では --motion normal の全撮影が 600 秒を超えたので 1800 秒にした）
const COMMAND_TIMEOUT_MS = 60_000; // DevTools の1命令の上限（本番の自己テストは、画面を止めたまま15秒ほどかかる。混んでいる機械では、もっと）
// 1画面の読み込みと自己テストの上限。dopa-yakyu では自己テストが46件になり、title の画面は実測 8〜9 秒
// （押しっぱなしの U3 とドラフトの押し間違い対策で6秒ほど）。10 秒では背の低い画面でときどき足りなかったので 20 秒にした。
// 固まったページを見つける役目は残る（1画面でもこれを超えれば不合格として出る）
const PAGE_TIMEOUT_MS = 90_000;
const EVAL_TIMEOUT_MS = 300_000; // --eval の1回の上限
const EVAL_TOTAL_TIMEOUT_MS = 900_000; // --eval を使うときの全体の上限
const POLL_MS = 50;
const CLOSE_GRACE_MS = 2_000;

// リポジトリの中はリポジトリからの相対パス、外（一時コピーなど）は絶対パスで出す
const rel = (p) => {
  const r = relative(ROOT, p);
  return r.startsWith('..') || resolve(r) === r ? p : r.split(sep).join('/');
};

// ---- 引数 ----

function usage() {
  console.log(
    [
      '使い方: node tools/shot.mjs [画面名 | 画面名:見本名 ...] [--no-build] [--seed N] [--name long] [--sizes 390x844,360x640,402x874+116+34] [--motion normal|reduce] [--details] [--no-presets] [--no-extra] [--eval FILE] [--dist PATH] [--out DIR]',
      '  画面名を省くと、UI に登録された全画面と全部の見本を撮ります。',
      '  出力: docs/qa/shots/<画面>-<幅>x<高さ>.png、見本は docs/qa/shots/<画面>-<見本>-<幅>x<高さ>.png',
      '  --dist PATH で別の HTML（一時コピーなど）を撮ります（ビルドはしません）。画像はその HTML と同じ場所の shots/ に保存します（--out で変更）。',
      '  自己テストの入っていない1枚（本番の dist/index.html）を撮るときは、画像と起動のエラーだけを見ます。',
      `  既定のサイズ ${DEFAULT_SIZES} に、画面ごとの追加 ${Object.entries(EXTRA_SIZES).map(([k, v]) => `${k}=${v.join('/')}`).join(', ')} を足します（--sizes か --no-extra で足さない）。`,
    ].join('\n'),
  );
}

function parseSize(s) {
  const m = /^\s*(\d+)x(\d+)(?:\+(\d+)\+(\d+))?\s*$/.exec(s);
  if (!m) throw new Error(`--sizes は 幅x高さ か 幅x高さ+上+下 をカンマでつなげてください: ${s}`);
  const size = { width: Number(m[1]), height: Number(m[2]), top: Number(m[3] || 0), bottom: Number(m[4] || 0) };
  size.name = `${size.width}x${size.height}${size.top || size.bottom ? `-inset${size.top}-${size.bottom}` : ''}`;
  return size;
}

// その画面で撮るサイズ（既定のサイズ＋画面ごとの追加）
function sizesFor(opts, screen) {
  if (opts.sizesGiven || !opts.extra || !EXTRA_SIZES[screen]) return opts.sizeList;
  const list = opts.sizeList.slice();
  for (const s of EXTRA_SIZES[screen]) {
    const size = parseSize(s);
    if (!list.some((x) => x.name === size.name)) list.push(size);
  }
  return list;
}

function parseArgs(argv) {
  const opts = { screens: [], build: true, dist: null, out: null, seed: null, name: null, sizes: DEFAULT_SIZES, sizesGiven: false, extra: true, evalFile: null, motion: 'reduce', details: false, presets: true };
  for (let i = 0; i < argv.length; i++) {
    let arg = argv[i];
    let value = null;
    const eq = arg.indexOf('=');
    if (arg.startsWith('--') && eq > 0) {
      value = arg.slice(eq + 1);
      arg = arg.slice(0, eq);
    }
    const takeValue = () => {
      if (value !== null) return value;
      if (i + 1 >= argv.length) throw new Error(`${arg} には値が要ります`);
      return argv[++i];
    };
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--no-build') opts.build = false;
    else if (arg === '--details') opts.details = true;
    else if (arg === '--no-presets') opts.presets = false;
    else if (arg === '--no-extra') opts.extra = false;
    else if (arg === '--eval') opts.evalFile = takeValue();
    else if (arg === '--dist') opts.dist = takeValue();
    else if (arg === '--out') opts.out = takeValue();
    else if (arg === '--seed') {
      const v = takeValue();
      if (!/^-?\d+$/.test(v)) throw new Error(`--seed は整数にしてください: ${v}`);
      opts.seed = v;
    } else if (arg === '--name') {
      const v = takeValue();
      if (v !== 'long') throw new Error(`--name は long だけです: ${v}`);
      opts.name = v;
    } else if (arg === '--sizes') {
      opts.sizes = takeValue();
      opts.sizesGiven = true;
    }
    else if (arg === '--motion') {
      const v = takeValue();
      if (v !== 'normal' && v !== 'reduce') throw new Error(`--motion は normal か reduce: ${v}`);
      opts.motion = v;
    } else if (arg.startsWith('-')) throw new Error(`知らないオプションです: ${arg}`);
    else if (!/^[A-Za-z0-9_-]+(:[A-Za-z0-9_-]+)?$/.test(arg)) throw new Error(`画面名に使えない文字があります: ${arg}`);
    else opts.screens.push(arg);
  }
  opts.sizeList = opts.sizes.split(',').map(parseSize);
  return opts;
}

// ---- Chrome と DevTools Protocol（パイプ） ----

class Browser {
  constructor(chromePath) {
    this.userDataDir = mkdtempSync(join(tmpdir(), 'dopa-shot-'));
    const args = [
      '--headless',
      '--no-sandbox',
      '--remote-debugging-pipe',
      `--user-data-dir=${this.userDataDir}`,
      '--window-size=390,844',
      '--hide-scrollbars',
      '--mute-audio',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-sync',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-domain-reliability',
      '--disable-default-apps',
      '--no-pings',
      '--disable-features=Translate,OptimizationHints,MediaRouter',
      // 外部通信をしない: 名前解決をすべて失敗させる（file:// だけを開く）
      '--host-resolver-rules=MAP * ~NOTFOUND',
      'about:blank',
    ];
    // fd 3 = Chrome が読む（こちらが書く）、fd 4 = Chrome が書く（こちらが読む）
    this.proc = spawn(chromePath, args, { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
    this.stderr = '';
    this.proc.stderr.on('data', (d) => {
      if (this.stderr.length < 20_000) this.stderr += d.toString();
    });
    this.exited = false;
    this.proc.on('exit', () => {
      this.exited = true;
      for (const p of this.pending.values()) p.reject(new Error('Chrome が終了しました'));
      this.pending.clear();
    });
    this.proc.on('error', (e) => {
      this.exited = true;
      this.spawnError = e;
    });
    this.writer = this.proc.stdio[3];
    this.reader = this.proc.stdio[4];
    this.writer.on('error', () => {});
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Set();
    let buf = Buffer.alloc(0);
    this.reader.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      let end;
      while ((end = buf.indexOf(0)) !== -1) {
        const text = buf.subarray(0, end).toString('utf8');
        buf = buf.subarray(end + 1);
        let msg;
        try {
          msg = JSON.parse(text);
        } catch {
          continue;
        }
        this.dispatch(msg);
      }
    });
  }

  dispatch(msg) {
    if (msg.id !== undefined && this.pending.has(msg.id)) {
      const p = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new Error(`${p.method}: ${msg.error.message}`));
      else p.resolve(msg.result);
      return;
    }
    if (msg.method) for (const fn of this.listeners) fn(msg);
  }

  send(method, params = {}, sessionId, timeoutMs = COMMAND_TIMEOUT_MS) {
    if (this.exited) return Promise.reject(new Error('Chrome が動いていません'));
    const id = this.nextId++;
    const msg = { id, method, params };
    if (sessionId) msg.sessionId = sessionId;
    return new Promise((resolvePromise, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method} が ${timeoutMs}ms で返りませんでした`));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolvePromise, reject, timer, method });
      this.writer.write(JSON.stringify(msg) + '\0');
    });
  }

  on(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  // 必ず終わらせる。まず Browser.close、返らなければ強制終了
  async close() {
    if (!this.exited) {
      const exited = new Promise((r) => this.proc.once('exit', r));
      try {
        await Promise.race([this.send('Browser.close'), new Promise((r) => setTimeout(r, CLOSE_GRACE_MS))]);
      } catch {
        // 閉じる途中の失敗は無視して強制終了へ進む
      }
      await Promise.race([exited, new Promise((r) => setTimeout(r, CLOSE_GRACE_MS))]);
      if (!this.exited) {
        this.proc.kill('SIGKILL');
        await Promise.race([exited, new Promise((r) => setTimeout(r, CLOSE_GRACE_MS))]);
      }
    }
    this.removeTemp();
  }

  killNow() {
    try {
      if (!this.exited) this.proc.kill('SIGKILL');
    } catch {
      // すでに終わっている
    }
    this.removeTemp();
  }

  removeTemp() {
    try {
      rmSync(this.userDataDir, { recursive: true, force: true });
    } catch {
      // 一時ディレクトリが消せなくても結果には響かない
    }
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ページを1枚用意する
async function openPage(browser) {
  const { targetInfos } = await browser.send('Target.getTargets');
  let target = targetInfos.find((t) => t.type === 'page');
  let targetId = target ? target.targetId : null;
  if (!targetId) ({ targetId } = await browser.send('Target.createTarget', { url: 'about:blank' }));
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const page = (method, params, timeoutMs) => browser.send(method, params, sessionId, timeoutMs);

  // ページで起きたことを集める
  const events = { consoleErrors: [], exceptions: [], external: [] };
  browser.on((msg) => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === 'Runtime.consoleAPICalled' && (msg.params.type === 'error' || msg.params.type === 'assert')) {
      const text = msg.params.args.map((a) => (a.value !== undefined ? String(a.value) : a.description || a.type)).join(' ');
      events.consoleErrors.push(text);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      events.exceptions.push((d.exception && d.exception.description) || d.text);
    } else if (msg.method === 'Network.requestWillBeSent') {
      const url = msg.params.request.url;
      if (!/^(file|data|blob|about):/i.test(url)) events.external.push(url);
    }
  });

  await page('Page.enable');
  await page('Runtime.enable');
  await page('Network.enable');
  // 念のため、ページからの http(s)/ws(s) を止める（止めたものも external に数える）
  await page('Network.setBlockedURLs', { urls: ['http://*', 'https://*', 'ws://*', 'wss://*'] });
  // 毎回まっさらな保存データで開く（ページのスクリプトより先に動く）
  await page('Page.addScriptToEvaluateOnNewDocument', { source: CLEAR_STORAGE });
  return { page, events };
}

async function evaluate(page, expression, timeoutMs) {
  const res = await page('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, timeoutMs);
  if (res.exceptionDetails) {
    throw new Error(`評価に失敗: ${(res.exceptionDetails.exception && res.exceptionDetails.exception.description) || res.exceptionDetails.text}`);
  }
  return res.result.value;
}

// 端末の使えない場所を入れる（env(safe-area-inset-*) は、ヘッドレスでは変えられない）。ページのスクリプトより先に、
// <html> ができしだい、その style に書く
const insetSource = (size) => `(() => {
  const put = () => {
    const h = document.documentElement;
    if (!h) return false;
    h.style.setProperty('--inset-top', '${size.top}px');
    h.style.setProperty('--inset-bottom', '${size.bottom}px');
    return true;
  };
  if (!put()) new MutationObserver((_, o) => { if (put()) o.disconnect(); }).observe(document, { childList: true });
})()`;
let insetScript = null;
async function setInsets(page, size) {
  if (insetScript) await page('Page.removeScriptToEvaluateOnNewDocument', { identifier: insetScript });
  insetScript = null;
  if (!size.top && !size.bottom) return;
  ({ identifier: insetScript } = await page('Page.addScriptToEvaluateOnNewDocument', { source: insetSource(size) }));
}

async function setViewport(page, size, motion) {
  await setInsets(page, size);
  await page('Emulation.setDeviceMetricsOverride', {
    width: size.width,
    height: size.height,
    deviceScaleFactor: 1,
    mobile: true,
    screenWidth: size.width,
    screenHeight: size.height,
  });
  await page('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await page('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: motion === 'reduce' ? 'reduce' : 'no-preference' }],
  });
}

// URL を開き、起動と自己テストの結果が出るまで待つ
async function load(page, url, wantSelftest) {
  await page('Page.navigate', { url });
  const deadline = Date.now() + PAGE_TIMEOUT_MS;
  const probe = `(() => {
    const h = document.documentElement;
    return {
      href: location.href,
      readyState: document.readyState,
      ready: h ? h.getAttribute('data-ready') : null,
      selftest: h ? h.getAttribute('data-selftest') : null,
    };
  })()`;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await evaluate(page, probe);
    } catch {
      last = null; // 遷移中は評価できないことがある
    }
    if (last && last.href === url && last.readyState === 'complete') {
      const selftestDone = last.selftest === 'pass' || last.selftest === 'fail';
      if (wantSelftest ? selftestDone : last.ready === '1') return { timedOut: false };
    }
    await sleep(POLL_MS);
  }
  return { timedOut: true, last };
}

// ページを開くたびに、ページのスクリプトより先に localStorage を消す（about:blank などで使えなくても止めない）
const CLEAR_STORAGE = 'try { localStorage.clear(); } catch (e) {}';

// 画面の状態を測る
const MEASURE = `(() => {
  const h = document.documentElement;
  const app = document.getElementById('app');
  const pre = document.getElementById('selftest-result');
  let selftest = null;
  if (pre && pre.textContent) {
    try { selftest = JSON.parse(pre.textContent); } catch (e) { selftest = { parseError: String(e) }; }
  }
  const box = document.getElementById('boot-errors');
  return {
    innerWidth: innerWidth,
    innerHeight: innerHeight,
    insetTop: parseFloat(getComputedStyle(document.querySelector('.screen') || h).paddingTop),
    scrollWidth: h.scrollWidth,
    scrollHeight: h.scrollHeight,
    ready: h.getAttribute('data-ready'),
    preset: h.getAttribute('data-preset'),
    bootErrors: Number(h.getAttribute('data-boot-errors')),
    bootErrorText: box ? box.textContent : '',
    screen: app ? app.getAttribute('data-screen') : null,
    screenUnknown: app ? app.getAttribute('data-screen-unknown') : null,
    selftestState: h.getAttribute('data-selftest'),
    selftest: selftest,
    storageKeys: (() => {
      try {
        const keys = [];
        for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
        return keys;
      } catch (e) {
        return null;
      }
    })(),
  };
})()`;

function buildUrl(screen, seed, preset, name) {
  const base = pathToFileURL(DIST).href;
  let q = `?screen=${encodeURIComponent(screen)}`;
  if (seed !== null) q += `&seed=${encodeURIComponent(seed)}`;
  if (preset) q += `&preset=${encodeURIComponent(preset)}`;
  if (name) q += `&name=${encodeURIComponent(name)}`;
  q += '&selftest';
  return base + q;
}

// ---- 表示 ----

function cellWidth(s) {
  let w = 0;
  for (const ch of s) w += /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/.test(ch) ? 2 : 1;
  return w;
}

function printTable(head, rows) {
  const widths = head.map((h, i) => Math.max(cellWidth(h), ...rows.map((r) => cellWidth(r[i]))));
  const line = (cells) => '| ' + cells.map((c, i) => c + ' '.repeat(widths[i] - cellWidth(c))).join(' | ') + ' |';
  console.log(line(head));
  console.log('|' + widths.map((w) => '-'.repeat(w + 2)).join('|') + '|');
  for (const r of rows) console.log(line(r));
}

// ---- 本体 ----

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`引数の誤り: ${e.message}`);
    usage();
    return 2;
  }
  if (opts.help) {
    usage();
    return 0;
  }

  if (opts.dist !== null) {
    DIST = resolve(opts.dist);
    opts.build = false; // 指定した HTML を撮る。リポジトリの dist は作り直さない
  }
  if (opts.out !== null) OUT_DIR = resolve(opts.out);
  else if (opts.dist !== null) OUT_DIR = join(dirname(DIST), 'shots');

  if (opts.build) {
    const r = spawnSync(process.execPath, [join(ROOT, 'tools', 'build.mjs')], { stdio: 'inherit' });
    if (r.status !== 0) {
      console.error('ビルドに失敗したため撮影していません。');
      return 2;
    }
  }
  let evalSource = null;
  if (opts.evalFile) {
    try {
      evalSource = readFileSync(resolve(opts.evalFile), 'utf8');
    } catch (e) {
      console.error(`--eval のファイルを読めません: ${e.message}`);
      return 2;
    }
  }
  if (!existsSync(DIST)) {
    console.error(`${rel(DIST)} がありません。${opts.dist !== null ? '--dist のパスを確かめてください。' : '先に node tools/build.mjs を実行してください。'}`);
    return 2;
  }

  const chromePath = process.env.CHROME_PATH || DEFAULT_CHROME;
  if (!existsSync(chromePath)) {
    console.error(`Chrome が見つかりません（${chromePath}）。スクリーンショットも自己テストも実行していません（見ていません）。`);
    console.error('CHROME_PATH に Chrome の実行ファイルを指定してください。');
    return 2;
  }

  const started = Date.now();
  const browser = new Browser(chromePath);
  const totalTimeout = evalSource ? EVAL_TOTAL_TIMEOUT_MS : TOTAL_TIMEOUT_MS;
  const watchdog = setTimeout(() => {
    console.error(`全体が ${totalTimeout / 1000} 秒を超えたため、Chrome を止めて終わります。`);
    browser.killNow();
    process.exit(2);
  }, totalTimeout);
  const onSignal = () => {
    browser.killNow();
    process.exit(130);
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  process.on('exit', () => browser.killNow());

  const rows = [];
  let hasSelfTest = true;
  const problems = [];
  const details = [];
  const evalOutputs = [];
  try {
    await sleep(0);
    if (browser.spawnError) throw new Error(`Chrome を起動できません: ${browser.spawnError.message}`);
    const { page, events } = await openPage(browser);

    // 画面の一覧を UI に問い合わせる
    await setViewport(page, opts.sizeList[0], opts.motion);
    const listUrl = pathToFileURL(DIST).href;
    const listLoad = await load(page, listUrl, false);
    const known = await evaluate(
      page,
      `(globalThis.Dopa && Dopa.ui && typeof Dopa.ui.listScreens === 'function') ? Dopa.ui.listScreens() : null`,
    );
    if (!Array.isArray(known) || known.length === 0) {
      throw new Error(
        `画面の一覧を取れませんでした（Dopa.ui.listScreens）${listLoad.timedOut ? '。起動が終わっていません' : ''}`,
      );
    }
    const presetList = await evaluate(
      page,
      `(globalThis.Dopa && Dopa.ui && typeof Dopa.ui.listPresets === 'function') ? Dopa.ui.listPresets() : []`,
    );
    // 自己テストの入っている1枚か（本番の dist/index.html には入らない）。
    // 入っていなければ、画像と起動のエラーだけを見る（?selftest の結果は待たない）
    hasSelfTest = await evaluate(
      page,
      `!!(globalThis.Dopa && Dopa.ui && typeof Dopa.ui.runSelfTest === 'function')`,
    );
    if (!hasSelfTest) {
      console.log(`${rel(DIST)} には自己テストが入っていません（画像と起動のエラーだけを見ます）。`);
    }
    const knownPresets = Array.isArray(presetList) ? presetList.map((p) => `${p.screen}:${p.preset}`) : [];
    // 撮るもの: { screen, preset, name }（name はファイル名と表に使う）
    const targets = [];
    // 同じものを2回撮らない（「school:kids-win school」のように重なって指定したとき）
    const addTarget = (screen, preset) => {
      const name = preset ? `${screen}-${preset}` : screen;
      if (!targets.some((t) => t.name === name)) targets.push({ screen, preset, name });
    };
    const wanted = opts.screens.length > 0 ? opts.screens : known;
    for (const w of wanted) {
      const [screen, preset] = w.split(':');
      if (!known.includes(screen)) throw Object.assign(new Error(`知らない画面名です: ${screen}（登録済み: ${known.join(', ')}）`), { usage: true });
      if (preset) {
        if (!knownPresets.includes(w)) throw Object.assign(new Error(`知らない見本です: ${w}（登録済み: ${knownPresets.join(', ') || 'なし'}）`), { usage: true });
        addTarget(screen, preset);
        continue;
      }
      addTarget(screen, null);
      if (opts.presets) for (const k of knownPresets) if (k.split(':')[0] === screen) addTarget(screen, k.split(':')[1]);
    }

    mkdirSync(OUT_DIR, { recursive: true });
    for (const { screen, preset, name } of targets) {
      for (const size of sizesFor(opts, screen)) {
        const label = `${name} ${size.name}`;
        events.consoleErrors.length = 0;
        events.exceptions.length = 0;
        events.external.length = 0;

        await setViewport(page, size, opts.motion);
        const url = buildUrl(screen, opts.seed, preset, opts.name);
        const loaded = await load(page, url, hasSelfTest);
        const m = await evaluate(page, MEASURE);
        const shot = await page('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
        const file = join(OUT_DIR, `${name}${opts.name ? `-name${opts.name}` : ''}-${size.name}.png`);
        writeFileSync(file, Buffer.from(shot.data, 'base64'));

        const issues = [];
        if (loaded.timedOut) {
          issues.push(`${PAGE_TIMEOUT_MS}ms 待っても${hasSelfTest ? '自己テストの結果が出ませんでした' : '起動が終わりませんでした'}`);
        }
        if (m.innerWidth !== size.width || m.innerHeight !== size.height) {
          issues.push(`表示領域が指定と違います: ${m.innerWidth}x${m.innerHeight}`);
        }
        if (size.top && m.insetTop !== size.top) issues.push(`使えない場所の値が画面に入っていません: ${m.insetTop}（${size.top} のはず）`);
        const hscroll = m.scrollWidth > m.innerWidth;
        if (hscroll) issues.push(`横スクロールあり: scrollWidth=${m.scrollWidth} > innerWidth=${m.innerWidth}`);
        if (!(m.bootErrors === 0)) issues.push(`起動エラー ${m.bootErrors}件: ${m.bootErrorText}`);
        if (m.ready !== '1') issues.push('起動が終わっていません（html[data-ready] が 1 でない）');
        if (m.screenUnknown !== null) issues.push(`知らない画面名として扱われました: ${m.screenUnknown}`);
        else if (m.screen !== screen) issues.push(`出た画面が違います: ${m.screen}`);
        if (preset && m.preset !== preset) issues.push(`見本が読み込まれていません: ${preset}（html[data-preset]=${m.preset}）`);
        for (const t of events.exceptions) issues.push(`例外: ${t}`);
        for (const t of events.consoleErrors) issues.push(`console.error: ${t}`);
        for (const u of events.external) issues.push(`外部への通信: ${u}`);
        if (Array.isArray(m.storageKeys) && m.storageKeys.length > 0) {
          issues.push(`localStorage に書き込みが残っています（見本・自己テストは書かない約束）: ${m.storageKeys.join(', ')}`);
        }

        let selftestCell;
        const st = m.selftest;
        if (!hasSelfTest) {
          // 自己テストの入っていない1枚（本番）：画像と起動のエラーだけを見る
          selftestCell = '入っていない';
        } else if (m.selftestState === 'pass' && st && st.failed === 0) {
          selftestCell = `合格 ${st.passed}/${st.passed}`;
        } else if (st && Array.isArray(st.results)) {
          selftestCell = `不合格 ${st.passed}/${st.passed + st.failed}`;
          for (const r of st.results) if (!r.ok) issues.push(`自己テスト「${r.name}」: ${r.detail}`);
        } else {
          selftestCell = `結果なし（${m.selftestState ?? '未実行'}）`;
          issues.push('自己テストの結果が DOM にありません');
        }

        if (evalSource) {
          let out;
          try {
            out = await evaluate(page, evalSource, EVAL_TIMEOUT_MS);
          } catch (e) {
            out = { ok: false, text: e.message };
          }
          const text = out && typeof out === 'object' ? String(out.text ?? JSON.stringify(out)) : String(out);
          evalOutputs.push({ label, text });
          if (out && typeof out === 'object' && out.ok === false) issues.push(`--eval の結果が不合格: ${text.split('\n')[0]}`);
        }

        rows.push([
          name,
          size.name,
          hscroll ? `あり(${m.scrollWidth})` : 'なし',
          String(m.bootErrors),
          selftestCell,
          issues.length === 0 ? 'OK' : `NG(${issues.length})`,
          rel(file),
        ]);
        if (issues.length > 0) problems.push({ label, issues, selftest: st });
        if (st && Array.isArray(st.results)) details.push({ label, results: st.results });
      }
    }
  } catch (e) {
    console.error(`撮影の途中で失敗しました: ${e.message}`);
    // Chrome の出力のうち、コンテナでいつも出る dbus の行は省く
    const chromeLog = browser.stderr
      .split('\n')
      .filter((l) => l.trim() && !/dbus/i.test(l))
      .slice(-10);
    if (!e.usage && chromeLog.length > 0) console.error(`Chrome の出力（抜粋）:\n${chromeLog.join('\n')}`);
    clearTimeout(watchdog);
    await browser.close();
    return 2;
  }

  clearTimeout(watchdog);
  await browser.close();

  console.log('');
  printTable(['画面', 'サイズ', '横スクロール', '起動エラー', '自己テスト', '判定', '画像'], rows);
  if (opts.details) {
    for (const d of details) {
      console.log(`\n[自己テスト] ${d.label}`);
      for (const r of d.results) console.log(`  ${r.ok ? '○' : '×'} ${r.name}: ${r.detail}`);
    }
  }
  for (const o of evalOutputs) console.log(`\n[eval] ${o.label}\n${o.text}`);
  for (const p of problems) {
    console.log(`\n[NG] ${p.label}`);
    for (const i of p.issues) console.log(`  - ${i}`);
  }
  const secs = ((Date.now() - started) / 1000).toFixed(1);
  if (DIST !== DEFAULT_DIST) console.log(`\n撮った HTML: ${rel(DIST)}（画像: ${rel(OUT_DIR)}）`);
  if (!hasSelfTest) console.log('この1枚には自己テストが入っていないため、見たのは画像と起動のエラーだけです（自己テストは走っていません）。');
  console.log(`\n${rows.length}枚を撮影（${secs}秒、動きを減らす設定: ${opts.motion}${opts.seed !== null ? `、seed=${opts.seed}` : ''}${opts.name ? `、name=${opts.name}` : ''}）`);
  console.log(problems.length === 0 ? '結果: すべて合格' : `結果: 問題あり（${problems.length}件）`);
  return problems.length === 0 ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(`shot.mjs の失敗: ${e && e.stack ? e.stack : e}`);
    process.exit(2);
  },
);
