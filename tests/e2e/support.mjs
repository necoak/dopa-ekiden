// e2e のテストの共通の下ごしらえ（S-01。持ち主：e2e）
import { existsSync, readFileSync } from 'node:fs';

export const TARGETS_FILE = new URL('./targets.json', import.meta.url);

// 開く1枚。自己テスト入りの検査用（dist/index.test.html）。本番の dist/index.html では ?selftest が動かない。
// app.open には必ずこの名前から始まる道を渡す（'index.html' と書くと本番の1枚が開き、自己テストを待って時間切れになる）
export const PAGE = 'index.test.html';

// 比較の設定。しきい値0.1・許容0画素（ドパ球の PoC で、揺れ0件と1文字の変化の検出を両立した値）。
// 0.26.1 は設定ファイルの expect でまとめて決められないので、ここから渡す。通すために緩めない
export const SHOT = { threshold: 0.1, maxDiffPixels: 0 };

// 高さ560でも崩さない約束の画面（企画書「画面構成・UI」。プレイ中の画面）。360×640 の環境で、360×560 でも自己テストと比較を回す。
// recruit と train は、送ってよい画面（T-639 の17）。主ボタンと札の全部が送らずに見えることは、画面の自己テストが見る。
// 画面を足すのは dev-ui と相談して、タスクの中で行う
export const SHORT_SCREENS = ['recruit', 'train', 'qualifier', 'race', 'review'];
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
// - window.__next(state)：state で、何も選ばずに主ボタンを押したら渡る操作。おすすめのある所（勧誘の1人ずつ・個人メニューと夏の予算・区間エントリーの並び・朝の2択・声の札）は、
//   はじめから選ばれているおすすめ。ほかは操作の先頭（docs/api.md 3節）。画面を動かさずに道を調べるとき（readRoads など）に使う
export async function guard(browser, { active = false } = {}) {
  const net = [];
  await browser.addInitScript(() => {
    window.__next = (state) => {
      const { season, engine, config } = globalThis.Dopa;
      const v = season.view(state, { lazy: true }); // 使わない所は計算しない
      if (v.phase === 'recruit') {
        const picks = [];
        while (picks.length < config.recruit.pick) picks.push(engine.recruitBoard(state, picks).suggest.index); // 1人取るたびに、次のおすすめ
        return { type: 'recruit', picks };
      }
      if (v.phase === 'train' && !v.train.done) return { type: 'train', place: v.train.board.place, menus: { ...v.train.board.menus }, keep: v.train.menus.filter((m) => m.own !== null).map((m) => m.memberId) };
      if (v.phase === 'entry') return { type: 'enter', lineup: v.entry.best }; // はじめから入っている、いちばん速い並び
      if (v.phase === 'race' && v.race.advice) return { type: 'swap', section: v.race.advice.section, memberId: v.race.advice.in.id }; // 朝の2択。「替える」がはじめから選ばれている
      const call = v.phase === 'race' && v.race.choices.find((x) => x.best);
      if (call) return { type: 'run', call: call.call };
      return engine.actions(state)[0];
    };
  });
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
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`ページの準備が ${timeoutMs / 1000} 秒で終わらない`);
}

// 連打よけ（docs/api.md 9節の tapGuard）を切る。開くたびに、waitReady のあとで呼ぶ。
// 続けて押して先へ進む通しのテストだけで使う（1タップごとに0.4秒待つと、1契約で30秒ほど延びる）。既定のままの連打と、ふつうの速さで進む道は tapguard.e2e.mjs が見る
export async function noTapGuard(browser) {
  await browser.evaluate(() => { globalThis.Dopa.ui.tapGuard.ms = 0; });
}

// 「何も選ばずに進む」（主ボタンだけを押す。guard が足す window.__next の操作）を続けたときの道を、シード1から count 個ぶん、ページの中のエンジンで調べる。
// いま開いているページの名門度と記録から始める（契約を終えたあとに呼べば、次の契約の道になる）。
// 数値の調整でシードごとの道が変わっても、テストが見たい場面（落選の年、故障のいるエントリーなど）を選び直せるように、シードを直書きせずに使う。
// 返すもの：[{ seed, phases: 通った局面, ending: 契約の終わり方（docs/api.md 7節の contract.ending）, alumni: 名鑑に入る卒業生の数, prestige: 終わりの評判, springs: [{ year, reason: 1人目のおすすめの理由の key, gaps: 来年「抜け」になる区間の数, exempt: 予選会のない年か }], reviews: 契約更新の verdict の並び（1〜9年目）, entries: [{ year, out: 走れない部員の数, best・worst: 2人の入れ替え1回で変わる合計の秒（いちばん速い・遅い）, risky: 予報に雪があって、転倒が起きうる区間の番号, hands: 区間ごとの、配られた3枚の札の key とレア度（ 'push normal' など。引き直さない道）, advised: 区間ごとの、おすすめの札の key, advice: 朝の2択が出て、替えた区間の番号（1か5） }] }]
// from：始めのシード。years：この年の終わりまでで調べるのをやめる（1契約は10年あるので、はじめの年だけを見たいとき。ending は null）
export async function readRoads(browser, { mode = 'normal', count = 60, from = 1, years = Infinity } = {}) {
  return browser.evaluate(([m, n, first, stop]) => {
    const { engine, season, save, ui } = globalThis.Dopa;
    const carry = save.carry(ui.app.profile);
    const swaps = (v) => {
      const { best: auto, fits, unavailable } = v.entry; // いちばん速い並び
      const bench = v.members.map((x) => x.id).filter((id) => !auto.includes(id) && !unavailable.includes(id));
      const order = [...auto, ...bench];
      const sec = (id, i) => (i < auto.length ? fits[id][i].sec : 0);
      const out = [];
      for (let a = 0; a < auto.length; a++) for (let b = a + 1; b < order.length; b++) out.push(sec(order[b], a) + sec(order[a], b) - sec(order[a], a) - sec(order[b], b));
      return { year: v.year, out: unavailable.length, best: Math.min(...out), worst: Math.max(...out), risky: v.entry.sections.map((s) => s.no).filter((_, i) => fits[auto[0]][i].slip !== null), hands: [], advised: [], advice: [] };
    };
    return Array.from({ length: n }, (_, k) => {
      const seed = first + k;
      const road = { seed, phases: [], ending: null, alumni: 0, springs: [], reviews: [], entries: [] };
      let state = engine.create({ seed, mode: m, school: engine.suggestSchool(seed), carry });
      for (;;) {
        const v = season.view(state, { lazy: true });
        if (stop !== null && v.year > stop) return road;
        if (road.phases.at(-1) !== v.phase) {
          road.phases.push(v.phase);
          if (v.phase === 'recruit') {
            const { suggest, next } = engine.recruitBoard(state, []);
            road.springs.push({ year: v.year, reason: suggest.reason.key, gaps: next.filter((x) => x.id === null).length, exempt: v.exempt });
          }
          if (v.phase === 'entry') road.entries.push(swaps(v));
        }
        const action = window.__next(state);
        if (!action) return { ...road, ending: v.contract.ending, alumni: v.contract.alumni.length, prestige: v.contract.prestige.after };
        if (v.phase === 'review') road.reviews.push(v.review.verdict);
        if (v.phase === 'race' && action.type === 'swap') road.entries.at(-1).advice.push(v.race.next);
        if (v.phase === 'race' && action.type === 'run') {
          const e = road.entries.at(-1);
          e.hands.push(v.race.choices.map((c) => `${c.call} ${c.rare}`));
          e.advised.push(action.call);
        }
        state = season.apply(state, action, { brief: true }).state; // 結果の秒は使わないので、計算を省く
      }
    });
  }, [mode, count, from, Number.isFinite(years) ? years : null]);
}

// 条件に合う最初の道（シード1から count まで）。1契約が10年あって全部を調べると長いので、少しずつ調べて、見つかったらやめる
export async function findRoad(browser, want, { count = 300, ...o } = {}) {
  const STEP = 5;
  for (let from = 1; from <= count; from += STEP) {
    const road = (await readRoads(browser, { ...o, from, count: STEP })).find(want);
    if (road) return road;
  }
  throw new Error(`見たい道がない（シード1〜${count}）：${want}`);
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

// ---- 襷がつながらない決まり（企画書6節、docs/decisions.md D-052。本番の画面の race.e2e.mjs と motion.e2e.mjs が使う） ----

// ページに window.__line(state) を足す。state で、出ているはずの線・「あと○秒で」・一斉スタートの知らせ（演出のない画面のもの）。
// view.race.handoff・massStart を写さず、走った秒と決まりから数え直す：
// - 往路の4区間では、何も起きない。5区は、先頭から massStartSec 以上おくれた校が、先頭のその秒数あとにまとめて出る
// - 5区・6区・7区の終わりの中継所で、先頭が通ってから limitSec たっても来ない校は、次の区間が繰り上げ（道の上の差は、次の区間から limitSec に縮む）
// - 線を出すのは、5・6・7区を走る前だけ。順位表は本当の差のままなので、線は、自分の大学にとっての位置（自分の差 ＋ 道の上の残り。途切れた中継所では、残りは負）
// 分の数（config.race.handoff）は setHandoff で替えられる。画面に出る分も、それに合わせて変わるはず
export async function installLine(browser) {
  await browser.evaluate(() => {
    const NEAR = 60; // 1分を切ったら、強く見せる（T-640 の5）
    const span = (sec) => (sec < 60 ? `${sec}秒` : sec % 60 ? `${Math.floor(sec / 60)}分${sec % 60}秒` : `${sec / 60}分`);
    window.__span = span;
    window.__line = (state) => {
      const { config, engine } = globalThis.Dopa;
      const { massStartSec, limitSec } = config.race.handoff;
      const v = engine.view(state).race;
      const n = v.runs.length;
      const next = n < 8 ? n + 1 : null;
      const times = [v.runs.map((r) => r.time), ...state.day.rivals.map((r) => r.times)];
      const from = (list) => list.map((x) => x - Math.min(...list));
      let gaps = from(times.map((t) => t.slice(0, 4).reduce((a, b) => a + b, 0)));
      const mass = gaps.map((g) => g >= massStartSec);
      gaps = gaps.map((g) => Math.min(g, massStartSec));
      const lost = []; // 自分の大学の襷が途切れた区間
      for (let no = 5; no <= n; no++) {
        gaps = from(gaps.map((g, k) => Math.min(g, limitSec) + times[k][no - 1]));
        if (no < 8 && gaps[0] >= limitSec) lost.push(no + 1);
      }
      const counts = [5, 6, 7].includes(next);
      const left = counts ? limitSec - gaps[0] : null;
      const mine = v.standings ? v.standings.find((t) => t.isMine).gapSec : null;
      const at = counts ? mine + left : null;
      const over = counts ? v.standings.filter((t) => t.gapSec >= at).length : 0;
      const lostNow = lost.includes(next);
      const near = !lostNow && left > 0 && left < NEAR;
      const inMass = n === 4 && mass[0];
      const late = lostNow ? '襷がつながらない（繰り上げスタート）' : null;
      return {
        rows: v.standings ? v.standings.map((t) => `${t.rank} ${t.name}`) : v.field.rows.map((t) => `${t.order} ${t.name}`),
        at: counts ? 16 - over : null, // 線の上にいる校の数（線がなければ null）
        over, // 線の下の印が付いた校の数
        cut: !counts ? null : `${near ? `あと${span(left)}で` : at === limitSec ? `先頭から${span(limitSec)}で` : 'ここから'}襷がつながらない`,
        hurry: near,
        late,
        warn: near ? `あと${span(left)}おくれると、襷がつながらない` : null, // 次に走る人の上の、赤い字
        head: n === 4 && mass.some(Boolean) ? `${mass.filter(Boolean).length}校が一斉スタート` : null,
        mass: inMass && !near ? `一斉スタート（先頭の${span(massStartSec)}あと）` : null, // 同じ場所なので、赤い字があれば出ない
        lost,
      };
    };
  });
}
export const wantLine = (browser) => browser.evaluate(() => { const { lost, ...rest } = window.__line(globalThis.Dopa.ui.app.state); return rest; });

// いま画面に出ているもの（wantLine と同じ形）。順位表は、結果を見る時は画面に、選ぶ時は「順位表を見る」の板の中にある（D-076）。
// 選ぶ時は、板の中身を作って読む（画面も、連打よけも動かさない。本物の押しでの開け閉めは motion.e2e.mjs と tapguard.e2e.mjs が見る）
export const readLine = (browser) => browser.evaluate(() => {
  const text = (s) => document.querySelector(`#app ${s}`)?.textContent ?? null;
  if (!document.querySelector('#app .live')) return { rows: [], at: null, over: 0, cut: null, hurry: false, late: null, warn: null, head: null, mass: null }; // 天候の発表の段には、窓も順位表もない
  let board = document.querySelector('#app .live .teams');
  const inSheet = !board;
  if (inSheet) {
    const box = document.createElement('div');
    box.append(...globalThis.Dopa.ui.findScreen('race').sheet({ log: true }).body.filter(Boolean));
    board = box.querySelector('.past') ?? box.querySelector('.teams');
  }
  const list = [...board.querySelector('.rows, .past-rows').querySelectorAll(':scope > :is(.row, .cutoff)')]; // 飛ばした順位を示す「…」の行は、数えない
  const at = list.findIndex((n) => n.classList.contains('cutoff'));
  const cuts = list.filter((n) => n.classList.contains('cutoff'));
  const head = inSheet ? board.querySelector('.past-mass')?.textContent.replace('2日目の朝に、', '') ?? null : board.matches('.field') ? null : board.querySelector('.teams-head > :first-child').textContent;
  return {
    rows: list.filter((n) => n.classList.contains('row')).map((n) => ['.row-rank', '.row-name'].map((s) => n.querySelector(s).textContent).join(' ')),
    at: at < 0 ? null : cuts.length > 1 ? `線が${cuts.length}本` : at,
    over: board.querySelectorAll('.row[data-over]').length,
    cut: cuts[0]?.textContent ?? null,
    hurry: cuts.some((n) => n.hasAttribute('data-hurry')),
    late: text('.relay-title.lost') ?? text('.lost-chip:not(.near)'),
    warn: text('.lost-chip.near'),
    head: head === '8位までシード権' ? null : head,
    mass: text('.mass'),
  };
});

// 分の数を、テストの中だけ小さく替える（線の近くの場面は、ふつうの数では、まず出ない）。本番の数は config のまま
export const setHandoff = (browser, massStartSec, limitSec) => browser.evaluate(([m, l]) => { Object.assign(globalThis.Dopa.config.race.handoff, { massStartSec: m, limitSec: l }); }, [massStartSec, limitSec]);

// 窓の走者の襷（T-639 の9の2）。mine：自分の大学の走者の、塗られている襷の色が、母校の色か白か（母校が白のときは、シャツの色も合わせて見る）。
// others：ほかの校の走者のうち、白い襷の印が付いた数。窓がなければ null
export const readSash = (browser) => browser.evaluate(() => {
  if (!document.querySelector('#app .road')) return null;
  const mine = document.querySelector('#app .racer[data-mine] .fig');
  const { color } = globalThis.Dopa.ui.view().school;
  const fill = getComputedStyle(mine.querySelector('.tasuki')).fill;
  // その色の襷の見本（.sash）と比べる
  const probe = document.body.appendChild(document.createElement('span'));
  probe.setAttribute('data-sash', color);
  probe.style.color = 'var(--sash)';
  const own = getComputedStyle(probe).color;
  probe.remove();
  const white = 'rgb(255, 255, 255)';
  const spare = mine.hasAttribute('data-spare');
  const look = own === white ? spare : fill === white ? true : fill === own ? false : null;
  return { mine: look !== spare ? `印は ${spare}、色は ${fill}（母校は ${own}）` : spare ? '白' : '母校', others: document.querySelectorAll('#app .racer:not([data-mine]) .fig[data-spare]').length };
});
