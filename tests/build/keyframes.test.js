'use strict';
// CSS は1枚につながるので、@keyframes の名前が2つのファイルで重なると、あとのほうが勝って、別の画面の動きに化ける。
// 止めた見本の絵には出ないので、名前だけをここで見る。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', '..', 'src', 'styles');

test('@keyframes の名前が、CSS の全部のファイルを通して重ならない', () => {
  const seen = new Map();
  for (const file of fs.readdirSync(DIR).filter((f) => f.endsWith('.css'))) {
    for (const [, name] of fs.readFileSync(path.join(DIR, file), 'utf8').matchAll(/@keyframes\s+([\w-]+)/g)) {
      assert.ok(!seen.has(name), `${name} が ${seen.get(name)} と ${file} にある`);
      seen.set(name, file);
    }
  }
  assert.ok(seen.size > 20);
});
