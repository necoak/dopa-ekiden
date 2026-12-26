// 縦に長くて幅の狭い端末と、高さの境目（700）と、上下に使えない場所のある端末（docs/backlog.md T-640 の2・3）でも、
// 全画面・全見本が自己テストに合格するかを見る（docs/decisions.md D-025。持ち主：e2e）
// 画像は撮らない。大きさは4つの環境に分けて受け持たせる。どの環境でもテストは飛ばさず、同じ大きさを2度回さない。
// だから、--target で環境を1つに絞ると、その環境の大きさだけになる。全部の大きさを見るのは npm run e2e（絞らない）
// ?name=long では回さない：2026-12-22 に同じ大きさで1回回して全部合格。直す前の CSS で落ちる画面も同じで、時間だけ約2分延びる
// 使えない場所のある端末は、環境を足さずにここで回す：環境を1つ足すと、ほかのテスト（約270本）も全部その環境で回り、基準画像も1そろい増える
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { NOTCHED, guard, loadTargets, readInsets, readSelftest, setDevice } from './support.mjs';

// 環境（ブラウザと、もとの幅）→ 受け持つ大きさ
const size = (width, height) => ({ width, height });
const SIZES = {
  'chromium-390': [size(390, 700), size(375, 812)],
  'chromium-360': [size(360, 800), size(360, 740)],
  'chromium-320': [size(320, 720), NOTCHED],
  'webkit-390': [size(375, 812), NOTCHED],
};

for (const t of loadTargets()) {
  test(`tall ${t.name}`, async ({ app, browser }) => {
    const net = await guard(browser);
    await browser.goto('about:blank'); // もとの大きさを読むため（1枚も開いていないと読めない）
    const env = await browser.evaluate(() => `${/Chrome\//.test(navigator.userAgent) ? 'chromium' : 'webkit'}-${innerWidth}`);
    const sizes = SIZES[env];
    if (!sizes) throw new Error(`環境 ${env} の受け持つ大きさが決まっていない（e2e.config.mjs を変えたら、SIZES も直す）`);
    for (const device of sizes) {
      const { width, height, top = 0, bottom = 0 } = device;
      await setDevice(browser, device);
      await app.open(t.path);
      const r = await readSelftest(browser);
      // 1つのテストで2つの大きさを見るので、どの大きさの不合格かを頭に付ける
      const at = (list) => list.map((x) => `${width}x${height}${top || bottom ? `+${top}+${bottom}` : ''} ${x}`);
      expect.soft([r.innerWidth, r.innerHeight]).toEqual([width, height]); // 決めた大きさで開いているか
      const [above, below] = await readInsets(browser);
      expect.soft(at([above === top ? null : `上の余白が ${above}`, below === null || below >= bottom ? null : `主ボタンの下が ${below}`].filter(Boolean))).toEqual([]); // 使えない場所が、画面に入っているか
      expect.soft(at(r.failed)).toEqual([]); // 自己テストの不合格（文字の折れとはみ出しを含む）
      expect.soft(at(r.scrollWidth > r.innerWidth ? [`横スクロール（中身の幅 ${r.scrollWidth}）`] : [])).toEqual([]);
      expect.soft(at([...r.problems, ...net.splice(0)])).toEqual([]); // 例外・console.error・外部への通信
    }
  });
}
