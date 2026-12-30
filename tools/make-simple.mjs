// 試遊ページ（非公開のアーティファクト）に載せる1枚を、dist/index.html から作る。替えるのは題名と、説明の1行だけ。
//   node tools/build.mjs のあとに  node tools/make-simple.mjs 出力先.html
import { readFileSync, writeFileSync } from 'node:fs';

const out = process.argv[2];
if (!out) {
  console.error('使い方: node tools/make-simple.mjs 出力先.html');
  process.exit(2);
}
const about = 'スマホ縦画面で遊ぶ、架空の大学駅伝の監督になる育成ガチャゲームの、かんたん版の試遊版。新入生ガチャと、選手がどれだけ伸びるかの練習ガチャを引き、本番は予報を見て3つの並びから選んで8区間を走る。最長10年で総合優勝を目指す。続きは端末の中に保存する。青を基調にした画面で、駅伝シミュレーションやガチャゲームに近い。';
const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
const title = '<title>ドパ襷</title>';
if (html.split(title).length !== 2) throw new Error('dist/index.html の題名がちょうど1つではない');
writeFileSync(out, html.replace(title, () => `<title>ドパ襷 かんたん版</title>\n<meta name="claude:search" content="${about}">`));
