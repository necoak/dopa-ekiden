// かんたん版の1枚を、dist/index.html から作る。いまの版の dist は変えない。
//   node tools/build.mjs のあとに  node tools/make-simple.mjs 出力先.html
// src/simple/ の CSS を <style> で、JS を <script> で、本体のうしろに足す（起動は DOMContentLoaded なので、置きかえが先に済む）。
import { readFileSync, writeFileSync } from 'node:fs';

const out = process.argv[2];
if (!out) {
  console.error('使い方: node tools/make-simple.mjs 出力先.html');
  process.exit(2);
}
const read = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const about = 'スマホ縦画面で遊ぶ、架空の大学駅伝の監督になる育成ガチャゲームの、かんたん版の試遊版。新入生ガチャと、選手がどれだけ伸びるかの練習ガチャを引き、本番は予報を見て3つの並びから選んで8区間を走る。最長10年で総合優勝を目指す。続きは端末の中に保存する。青を基調にした画面で、駅伝シミュレーションやガチャゲームに近い。';
const swap = (html, mark, text) => {
  if (html.split(mark).length !== 2) throw new Error('目印がちょうど1つではない: ' + mark);
  return html.replace(mark, () => text);
};
let html = read('dist/index.html');
html = swap(html, '<title>ドパ襷</title>', `<title>ドパ襷 かんたん版</title>\n<meta name="claude:search" content="${about}">`);
html = swap(html, '</head>', `<style>\n${read('src/simple/simple.css')}</style>\n</head>`);
html = swap(html, '</body>', ['policy.js', 'simple.js'].map((name) => `<script>\n${read('src/simple/' + name)}</script>\n`).join('') + '</body>');
writeFileSync(out, html);
