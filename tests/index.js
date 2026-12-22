'use strict';
// `node --test tests/` の入口。
// Node 22 の `node --test <ディレクトリ>` はディレクトリの中を探さず、このファイル（tests/index.js）を
// 1つのテストファイルとして実行する。そこで、tests/ の下を再帰的に探し、
// `*.test.js` と `*.test.mjs` をすべて読み込んでテストを登録する。
//
// - helpers/ やこのファイル自身など、`.test.js` / `.test.mjs` で終わらないファイルは読まない
// - node_modules と、名前が `.` で始まるディレクトリは探さない
// - 読み込む順は、tests/ からの相対パスを '/' 区切りにして文字列で並べた順（環境によらず同じ順）
// - `node --test`（引数なし）では Node が `**/*.test.js` を直接拾う。このファイルの名前は
//   Node の既定のパターン（*.test.*、*-test.*、*_test.*、test-*.*、test.*、test/ の下）に
//   当たらないので、二重には動かない
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = __dirname;
const TEST_FILE = /\.test\.(js|mjs)$/;

function collect(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collect(full, out);
    else if (entry.isFile() && TEST_FILE.test(entry.name)) out.push(full);
  }
  return out;
}

function relKey(file) {
  return path.relative(ROOT, file).split(path.sep).join('/');
}

function listTestFiles() {
  return collect(ROOT, []).sort((a, b) => {
    const ka = relKey(a);
    const kb = relKey(b);
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
}

async function main() {
  // 並び順どおりに1つずつ読み込む（.mjs は import()、.js は require）
  for (const file of listTestFiles()) {
    if (file.endsWith('.mjs')) await import(pathToFileURL(file).href);
    else require(file);
  }
}

if (require.main === module) {
  main().catch((err) => {
    process.exitCode = 1;
    throw err;
  });
}

module.exports = { listTestFiles };
