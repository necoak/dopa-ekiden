// e2e のテストの共通の下ごしらえ（S-01。持ち主：e2e）
import { existsSync, readFileSync } from 'node:fs';

export const TARGETS_FILE = new URL('./targets.json', import.meta.url);

// 開く1枚。自己テスト入りの検査用（dist/index.test.html）。本番の dist/index.html では ?selftest が動かない。
// app.open には必ずこの名前から始まる道を渡す（'index.html' と書くと本番の1枚が開き、自己テストを待って時間切れになる）
export const PAGE = 'index.test.html';

// 比較の設定。しきい値0.1・許容0画素（ドパ球の PoC で、揺れ0件と1文字の変化の検出を両立した値）。
// 0.26.1 は設定ファイルの expect でまとめて決められないので、ここから渡す。通すために緩めない
export const SHOT = { threshold: 0.1, maxDiffPixels: 0 };

// 高さ560でも1画面に収める約束の画面（企画書「画面構成・UI」。プレイ中の画面）。
// 360×640 の環境で、360×560 でも自己テストと比較を回す。画面を足すのは dev-ui と相談して、タスクの中で行う
export const SHORT_SCREENS = ['train', 'qualifier', 'race'];
export const SHORT_VIEWPORT = { width: 360, height: 560 };

// 使えない場所（上の時計とブラウザの帯・下の操作の帯）のあるスマホ。ユーザーの iPhone の大きさ（docs/backlog.md T-640 の2）。
// height は端末の全体で、top と bottom がそのうちの使えないぶん
export const NOTCHED = { width: 402, height: 874, top: 116, bottom: 34 };

// 画面の大きさと、使えない場所（top・bottom。なければ 0）を決める。app.open の前に呼ぶ。
// env(safe-area-inset-*) はヘッドレスのブラウザでは変えられないので、ページのスクリプトより先に、<html> の style へ CSS の変数を書く
// （tools/shot.mjs の insetSource と同じ書き方）。addInitScript は積み重なり、あとから呼んだものが勝つので、同じテストの中で何度替えてもよい
export async function setDevice(browser, { width, height, top = 0, bottom = 0 }) {
  await browser.setViewport({ width, height });
  await browser.addInitScript((insets) => {
    const put = () => {
      const { style } = document.documentElement ?? {};
      if (!style) return false;
      for (const [name, px] of insets) {
        if (px) style.setProperty(name, `${px}px`);
        else style.removeProperty(name);
      }
      return true;
    };
    if (!put()) new MutationObserver((_, o) => { if (put()) o.disconnect(); }).observe(document, { childList: true });
  }, [['--inset-top', top], ['--inset-bottom', bottom]]);
}

// 使えない場所が、本当に画面に入っているか：[上の余白, 主ボタンの下の余白]（px。主ボタンのない画面では、下は null）
export const readInsets = (browser) => browser.evaluate(() => {
  const button = document.querySelector('#app [data-primary]');
  return [parseFloat(getComputedStyle(document.querySelector('#app .screen')).paddingTop), button ? innerHeight - button.getBoundingClientRect().bottom : null];
});

// listScreens() と listPresets() から、撮る対象の一覧を作る（画面ごとに、画面そのもの → 見本の順）
export function toTargets({ screens, presets }) {
  const out = [];
  for (const screen of screens) {
    out.push({ screen, preset: null });
    for (const p of presets) if (p.screen === screen) out.push({ screen, preset: p.preset });
  }
  return out;
}

// 画面を開く道（?screen=…&preset=…&selftest）
export function pathOf(t, { selftest = true } = {}) {
  const q = [`screen=${encodeURIComponent(t.screen)}`];
  if (t.preset) q.push(`preset=${encodeURIComponent(t.preset)}`);
  if (selftest) q.push('selftest');
  return `${PAGE}?${q.join('&')}`;
}

// 画面と見本の一覧（npm run e2e:targets で dist から作り直す。targets.e2e.mjs が実物との食い違いを検査する）
export function loadTargets() {
  if (!existsSync(TARGETS_FILE)) return []; // targets.e2e.mjs が落ちて、npm run e2e:targets で作るよう知らせる
  return JSON.parse(readFileSync(TARGETS_FILE, 'utf8')).map((t) => ({
    ...t,
    name: t.preset ? `${t.screen}-${t.preset}` : t.screen,
    path: pathOf(t),
  }));
}

// app.open の前に呼ぶ。返す配列に、外部への通信（止めたもの）が入る。
// - 例外、Promise の拒否、console.error を window.__dopaProblems に記録する（e2e には page.on('console') がない）
// - http・https の通信はすべて止めて記録する（dist は外部を参照しない。CLAUDE.md「外部通信の禁止」）
// - WebSocket は route を通らない（T-502 で確かめた）。作った時点で止めて、window.__dopaProblems に記録する
// - e2e（の中の Playwright）がページで処理を動かすと、ページは「ユーザーの操作の直後」になる。
//   音や振動の自己テストが崩れるので、navigator.userActivation を「操作なし」に固定する（active: true は対照の実験用）
export async function guard(browser, { active = false } = {}) {
  const net = [];
  await browser.route(/^https?:/, async (route) => {
    const r = route.request;
    net.push(`外部への通信: ${typeof r?.url === 'function' ? r.url() : (r?.url ?? String(r))}`);
    await route.abort();
  });
  await browser.addInitScript((act) => {
    const w = window;
    w.__dopaProblems = [];
    // WebKit は file:// の1枚で起きた例外の中身を伏せることがある（message が 'Script error.'）。伏せられても1件として数える
    addEventListener('error', (e) => w.__dopaProblems.push(`例外: ${e.message || (e.error && e.error.message) || String(e)}`));
    addEventListener('unhandledrejection', (e) => w.__dopaProblems.push(`Promise の拒否: ${String(e.reason)}`));
    const original = console.error.bind(console);
    console.error = (...a) => {
      w.__dopaProblems.push(`console.error: ${a.map(String).join(' ')}`);
      original(...a);
    };
    w.WebSocket = new Proxy(w.WebSocket, {
      construct(_, [url]) {
        w.__dopaProblems.push(`外部への通信: ${url}`);
        throw new Error('WebSocket は止めている');
      },
    });
    Object.defineProperty(navigator, 'userActivation', {
      value: { isActive: act, hasBeenActive: act },
      configurable: true,
      writable: true,
    });
  }, active);
  return net;
}

// app.open の前に呼ぶ。localStorage・sessionStorage を変える操作（setItem・removeItem・clear）を window.__dopaStorage に記録する。
// 操作は止めない。プロパティへの代入（localStorage.x = …）は記録に出ないので、localStorage.length も合わせて見る
export async function watchStorage(browser) {
  await browser.addInitScript(() => {
    const w = window;
    w.__dopaStorage = [];
    for (const name of ['setItem', 'removeItem', 'clear']) {
      const original = Storage.prototype[name];
      Storage.prototype[name] = function (...a) {
        w.__dopaStorage.push(`${name}: ${a.map(String).join(' = ')}`);
        return original.apply(this, a);
      };
    }
  });
}

// ?selftest の結果（html[data-selftest] と pre#selftest-result。docs/api.md 9節）を待って読む。横スクロールと記録した問題も返す
export async function readSelftest(browser, { timeoutMs = 30_000 } = {}) {
  const until = Date.now() + timeoutMs;
  let state = null;
  while (Date.now() < until) {
    state = await browser.evaluate(() => document.documentElement.getAttribute('data-selftest'));
    if (state === 'pass' || state === 'fail') break;
    await new Promise((r) => setTimeout(r, 100));
  }
  const r = await browser.evaluate(() => {
    const pre = document.getElementById('selftest-result');
    const st = pre && pre.textContent ? JSON.parse(pre.textContent) : null;
    return {
      count: st ? st.results.length : 0,
      failed: st ? st.results.filter((x) => !x.ok).map((x) => `${x.name}: ${x.detail}`) : null,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth,
      innerHeight,
      problems: window.__dopaProblems || ['記録がない（guard を呼んでいない）'],
    };
  });
  if (r.failed === null) r.failed = [state === 'pass' || state === 'fail' ? '自己テストの結果が読めない' : `自己テストが ${timeoutMs / 1000} 秒で終わらない（state=${state}）`];
  else if (r.count === 0) r.failed = ['自己テストが0件（登録されていない）'];
  return r;
}

// ページの準備（html[data-ready="1"]）を待つ
export async function waitReady(browser, { timeoutMs = 30_000 } = {}) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (await browser.evaluate(() => document.documentElement.getAttribute('data-ready') === '1')) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`ページの準備が ${timeoutMs / 1000} 秒で終わらない`);
}

// 連打よけ（docs/api.md 9節の tapGuard）を切る。開くたびに、waitReady のあとで呼ぶ。
// 続けて押して先へ進む通しのテストだけで使う（1タップごとに0.4秒待つと、1契約で30秒ほど延びる）。既定のままの連打と、ふつうの速さで進む道は tapguard.e2e.mjs が見る
export async function noTapGuard(browser) {
  await browser.evaluate(() => { globalThis.Dopa.ui.tapGuard.ms = 0; });
}

// 「何も選ばずに進む」（操作の先頭だけを選ぶ。docs/api.md 3節）を続けたときの道を、シード1から count 個ぶん、ページの中のエンジンで調べる。
// いま開いているページの名門度と記録から始める（契約を終えたあとに呼べば、次の契約の道になる）。
// 数値の調整でシードごとの道が変わっても、テストが見たい場面（落選の年、故障のいるエントリーなど）を選び直せるように、シードを直書きせずに使う。
// 返すもの：[{ seed, phases: 通った局面, ending: 契約の終わり方（docs/api.md 7節の contract.ending）, alumni: 名鑑に入る卒業生の数, springs: [{ year, weak: 弱点の数, marked: 補強の印が付いた候補の数 }], entries: [{ year, out: 走れない部員の数, best・worst: 2人の入れ替え1回で変わる合計の秒（いちばん速い・遅い）, risky: 予報に雪があって、転倒が起きうる区間の番号 }] }]
export async function readRoads(browser, { mode = 'normal', count = 60 } = {}) {
  return browser.evaluate(([m, n]) => {
    const { engine, save, ui } = globalThis.Dopa;
    const carry = save.carry(ui.app.profile);
    const swaps = (v) => {
      const { auto, fits, unavailable } = v.entry;
      const bench = v.members.map((x) => x.id).filter((id) => !auto.includes(id) && !unavailable.includes(id));
      const order = [...auto, ...bench];
      const sec = (id, i) => (i < auto.length ? fits[id][i].sec : 0);
      const out = [];
      for (let a = 0; a < auto.length; a++) for (let b = a + 1; b < order.length; b++) out.push(sec(order[b], a) + sec(order[a], b) - sec(order[a], a) - sec(order[b], b));
      return { year: v.year, out: unavailable.length, best: Math.min(...out), worst: Math.max(...out), risky: v.entry.sections.map((s) => s.no).filter((_, i) => fits[auto[0]][i].slip !== null) };
    };
    return Array.from({ length: n }, (_, k) => {
      const seed = k + 1;
      const road = { seed, phases: [], ending: null, alumni: 0, springs: [], entries: [] };
      let state = engine.create({ seed, mode: m, school: engine.suggestSchool(seed), carry });
      for (;;) {
        const v = engine.view(state);
        if (road.phases.at(-1) !== v.phase) {
          road.phases.push(v.phase);
          if (v.phase === 'recruit') road.springs.push({ year: v.year, weak: v.recruit.weak.length, marked: v.recruit.candidates.filter((c) => c.marks.length).length });
          if (v.phase === 'entry') road.entries.push(swaps(v));
        }
        const action = engine.actions(state)[0];
        if (!action) return { ...road, ending: v.contract.ending, alumni: v.contract.alumni.length };
        state = engine.apply(state, action).state;
      }
    });
  }, [mode, count]);
}

// 画面が次に決めるシードを、これにする（画面は Math.random から1回ごとのシードを作る）
export async function useSeed(browser, seed) {
  await browser.evaluate((v) => { Math.random = () => v; }, (seed + 0.5) / 4294967296);
}

// #app の全部（外側のタグの印も、中身も）。同じ操作をした2つの画面を1文字ずつ比べるときに使う。
// 除くのは2つだけ：動きを減らす設定では付かない data-running と、描き直すたびに変わる時計 --clock（docs/api.md 9節。本番の画面の、終わらない動きの約束）
export const appHtml = (browser) => browser.evaluate(() => {
  const root = document.getElementById('app');
  const shell = root.cloneNode(false);
  shell.removeAttribute('data-running');
  if (/^--clock: -?\d+ms;?$/.test(shell.getAttribute('style') ?? '')) shell.removeAttribute('style');
  return shell.outerHTML.replace('></', () => `>${root.innerHTML}</`);
});

// 撮る直前に呼ぶ。自己テストがボタンを操作した跡（フォーカスの枠）は回によって残ったり消えたりするので、
// フォーカスを外し、描き終わるのを待つ。画面そのものの見た目は変えない。通すための塗りつぶしやしきい値の緩めには使わない
export async function settle(browser) {
  await browser.evaluate(() => new Promise((done) => {
    const el = document.activeElement;
    if (el && el !== document.body && typeof el.blur === 'function') el.blur();
    requestAnimationFrame(() => requestAnimationFrame(() => done(true)));
  }));
}
