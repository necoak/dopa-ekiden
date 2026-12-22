// e2e（e2e.com のテストランナー）の設定。画面の回帰テストに使う（S-01。持ち主：e2e）
// 回すときは npm run e2e（tools/e2e.mjs がビルドしてから、利用統計を止めて e2e を動かす）
import { web } from '@e2e-dev/web';
import { pathToFileURL } from 'node:url';

// dist をサーバーなしで直接開く。開けるのは dist/ の中だけ。
// テストが開くのは自己テスト入りの dist/index.test.html（tests/e2e/support.mjs の PAGE。
// 本番の dist/index.html には自己テストが入らない）。どちらもビルド（node tools/build.mjs）で作る
const app = { url: pathToFileURL('dist/index.test.html').href };

// スマホの縦画面として撮る。e2e はタッチを模擬しない（中身はパソコンのブラウザ）。サイズ・密度・設定だけを合わせる
const phone = { deviceScaleFactor: 1, reducedMotion: 'reduce', locale: 'ja-JP', timezoneId: 'Asia/Tokyo' };
const at = (browser, width, height) => web({ browser, viewport: { width, height }, ...phone });

// 環境の名前は「ブラウザ名-幅x高さ」（tools/e2e.mjs がここからブラウザ名を読む）。
// 幅は企画書の基準 390・360 と、崩さない下限の 320（V10）。WebKit は iPhone の見え方の代わり
export default {
  tests: 'tests/e2e/**/*.e2e.mjs', // tests/index.js が拾う *.test.js とは混ざらない
  retries: 0, // 落ちたら再実行で済ませず、原因を直す
  workers: 2, // メモリの少ない環境でも回るように
  targets: [
    { name: 'chromium-390x844', engine: at('chromium', 390, 844), app },
    { name: 'chromium-360x640', engine: at('chromium', 360, 640), app },
    { name: 'chromium-320x568', engine: at('chromium', 320, 568), app },
    { name: 'webkit-390x844', engine: at('webkit', 390, 844), app },
  ],
};
