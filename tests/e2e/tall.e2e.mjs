// 縦に長くて幅の狭い端末と、高さの境目（700）でも、全画面・全見本が自己テストに合格するかを見る（docs/decisions.md D-025。持ち主：e2e）
// 画像は撮らない。大きさは4つの環境に分けて受け持たせる。どの環境でもテストは飛ばさず、同じ大きさを2度回さない。
// だから、--target で環境を1つに絞ると、その環境の大きさだけになる。全部の大きさを見るのは npm run e2e（絞らない）
// ?name=long では回さない：2026-12-22 に同じ大きさで1回回して全部合格。直す前の CSS で落ちる画面も同じで、時間だけ約2分延びる
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { guard, loadTargets, readSelftest } from './support.mjs';

// 環境（ブラウザと、もとの幅）→ 受け持つ大きさ
const SIZES = {
  'chromium-390': [[390, 700], [375, 812]],
  'chromium-360': [[360, 800], [360, 740]],
  'chromium-320': [[320, 720]],
  'webkit-390': [[375, 812]],
};

for (const t of loadTargets()) {
  test(`tall ${t.name}`, async ({ app, browser }) => {
    const net = await guard(browser);
    await browser.goto('about:blank'); // もとの大きさを読むため（1枚も開いていないと読めない）
    const env = await browser.evaluate(() => `${/Chrome\//.test(navigator.userAgent) ? 'chromium' : 'webkit'}-${innerWidth}`);
    const sizes = SIZES[env];
    if (!sizes) throw new Error(`環境 ${env} の受け持つ大きさが決まっていない（e2e.config.mjs を変えたら、SIZES も直す）`);
    for (const [width, height] of sizes) {
      await browser.setViewport({ width, height });
      await app.open(t.path);
      const r = await readSelftest(browser);
      // 1つのテストで2つの大きさを見るので、どの大きさの不合格かを頭に付ける
      const at = (list) => list.map((x) => `${width}x${height} ${x}`);
      expect.soft([r.innerWidth, r.innerHeight]).toEqual([width, height]); // 決めた大きさで開いているか
      expect.soft(at(r.failed)).toEqual([]); // 自己テストの不合格（文字の折れとはみ出しを含む）
      expect.soft(at(r.scrollWidth > r.innerWidth ? [`横スクロール（中身の幅 ${r.scrollWidth}）`] : [])).toEqual([]);
      expect.soft(at([...r.problems, ...net.splice(0)])).toEqual([]); // 例外・console.error・外部への通信
    }
  });
}
