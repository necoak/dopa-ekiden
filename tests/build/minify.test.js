'use strict';
// tools/minify.mjs（ビルドの「小さくする変換」）の回帰テスト（ドパ球の同じテストを移した。S-04）。
// JS は「縮小後のコードを vm で評価した値が、縮小前と同じ」を確かめる。あわせて行数が変わらないことも見る。
// CSS は縮小後の文字列を答えと突き合わせる。
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const MINIFY = pathToFileURL(path.join(__dirname, '..', '..', 'tools', 'minify.mjs')).href;

let m;
test.before(async () => {
  m = await import(MINIFY);
});

// コードを新しい文脈で評価し、最後の式の値を返す。値は JSON で比べられる形にする
function run(code) {
  const value = vm.runInNewContext(code, {}, { filename: 'case.js' });
  return JSON.parse(JSON.stringify({ v: value === undefined ? null : value }));
}

// 縮小の前後で評価した値が同じで、縮小後も構文として読め、行数が同じ
function same(name, code, expectedValue) {
  test(`JS: ${name}`, () => {
    const out = m.minifyJs(code, name);
    m.checkJs(code, out, name);
    const before = run(code);
    const after = run(out);
    assert.deepEqual(after, before, `縮小後の値が違う\n--- 縮小後 ---\n${out}`);
    if (expectedValue !== undefined) assert.deepEqual(before.v, expectedValue, '縮小前の値が想定と違う（テストの書き誤り）');
    assert.equal(out.replace(/\n$/, '').split('\n').length, code.replace(/\n+$/, '').split('\n').length, '行数が変わった');
  });
}

// ---- テンプレート文字列 ----

same('テンプレートの本文の //', 'var t = `a // b`;\nt', 'a // b');
same('テンプレートの本文の /* */', 'var t = `a /* b */ c`;\nt', 'a /* b */ c');
same('テンプレートの本文の字下げと行末の空白', 'var t = `\n    one  \n\ttwo\t\n  three`;\nt', '\n    one  \n\ttwo\t\n  three');
same("テンプレートの本文の ' と \"", 'var t = `x\'y "z"`;\nt', 'x\'y "z"');
same('テンプレートの本文の ` のエスケープと \\${', 'var t = `a\\`b \\${c}`;\nt', 'a`b ${c}');
same("${} の中の '}'", "var t = `[${'}'}]`;\nt", '[}]');
same('${} の入れ子のテンプレート', 'var y = 2;\nvar t = `a${ `x${y}` }b`;\nt', 'ax2b');
same('${} の中のオブジェクトの { }', 'var t = `${ ({ a: { b: 1 } }).a.b }-${[1, 2].map(function (v) { return v * 2; }).join(",")}`;\nt', '1-2,4');
same('${} の中のコメントと割り算', 'var a = 8, b = 2;\nvar t = `${a / b /* 割る */}|${ // 行コメント\n  a }`;\nt', '4|8');
same('${} の中の正規表現', 'var t = `${/a\\/b/.test("a/b")}`;\nt', 'true');
same('${} が複数行にまたがる', 'var x = 3;\nvar t = `head ${\n    x\n  }   tail  \n  more`;\nt', 'head 3   tail  \n  more');
same('テンプレートのあとの割り算', 'var t = `6`;\nvar r = `${t}` / 2;\nr', 3);
same('タグ付きテンプレート', 'function tag(s, v) { return s.raw.join("|") + v; }\nvar r = tag`a // ${1} /* b */`;\nr', 'a // | /* b */1');

// ---- 文字列・正規表現 ----

same("文字列の中の // と /*", "var s = 'a // b' + \"c /* d */ e\";\ns", 'a // bc /* d */ e');
same('文字列の中のバッククォート', "var s = 'x`y' + \"`\";\ns", 'x`y`');
same('文字列の行の継続', "var s = 'a\\\n  b';\ns", 'a  b');
same('正規表現の中の // と /*', 'var r = /a\\/\\/b|c\\/\\*d/;\n[r.test("a//b"), r.test("c/*d"), r.source]', [true, true, 'a\\/\\/b|c\\/\\*d']);
same('正規表現の文字クラスの中の /', 'var r = /[/]+x/g;\n"//x/x".match(r)', ['//x', '/x']);
same('正規表現の中の引用符', 'var r = /\'"`/;\nr.test("\'\\"`")', true);

// ---- 割り算と正規表現の見分け ----

same(') のあとの割り算', 'var a = 6, b = 3, g = 2;\n(a + b) / 3 / g', 1.5);
same('] のあとの割り算', 'var x = [8, 4];\nx[0] / x[1] / 2', 1);
same('識別子と数のあとの割り算', 'var a = 9, b = 3;\na / b / 1.5', 2);
same('++ と -- のあとの割り算', 'var i = 4, j = 9;\nvar r = [i++ / 2, j-- / 3];\nr.concat([i, j])', [2, 3, 5, 8]);
same('return のあとの正規表現', 'function f(s) {\n  return /b+/.exec(s)[0];\n}\nf("abbbc")', 'bbb');
same('typeof・in などの語のあとの正規表現', 'var r = typeof /x/;\nr', 'object');
same('( , = : [ ! のあとの正規表現', 'var o = { k: /k/ }, a = [/a/], f = (/f/).test("f");\nvar n = !/z/.test("q");\n[o.k.source, a[0].source, f, n]', ['k', 'a', true, true]);
same('割り算と正規表現が同じ行', 'var a = 10, b = 2;\nvar r = a / b + "/".replace(/\\//g, "-") + a / b;\nr', '5-5');

// ---- コメントと自動セミコロン挿入 ----

same('行コメントと行末の空白', 'var a = 1; // コメント   \nvar b = 2;    \na + b', 3);
same('1行のブロックコメント', 'var a = 1 /* c */ + /* d */ 2;\na', 3);
same('改行を含むブロックコメントのあとの自動セミコロン挿入', 'function f() {\n  return /* 説明\n  */ 1;\n}\nvar a = 1\nvar b = a /*\n*/ ++a;\n[f(), a, b]', [null, 2, 1]);
same('return の直後の改行コメント', 'function f() {\n  return /*\n  */ 5;\n}\nf()', null);
same('字下げを消しても意味が同じ', 'var s = 0;\nfor (var i = 0; i < 3; i++) {\n    if (i) {\n        s += i;\n    }\n}\ns', 3);

test('JS: 閉じていないテンプレート文字列は MinifyError', () => {
  assert.throws(() => m.minifyJs('var t = `abc;\n', 'bad.js'), (e) => e instanceof m.MinifyError && /テンプレート/.test(e.message));
});

test('JS: 閉じていない文字列は MinifyError', () => {
  assert.throws(() => m.minifyJs("var s = 'abc;\n", 'bad.js'), (e) => e instanceof m.MinifyError && /文字列/.test(e.message));
});

test("JS: テンプレートの本文の ' で「閉じていない文字列」にならない", () => {
  assert.doesNotThrow(() => m.minifyJs("var t = `x'y`;\n", 'ok.js'));
});

test('JS: 構文が壊れたら checkJs が MinifyError', () => {
  assert.throws(() => m.checkJs('var a = 1;\n', 'var a = ;\n', 'x.js'), (e) => e instanceof m.MinifyError);
  // 元から読めないときは縮小のせいではないので止めない
  assert.doesNotThrow(() => m.checkJs('var = ;\n', 'var = ;\n', 'x.js'));
});

// ---- CSS ----

function css(name, input, expected) {
  test(`CSS: ${name}`, () => {
    assert.equal(m.minifyCss(input, name), expected);
  });
}

css('コメントと空白', '/* 見出し */\n.a  {\n  color : red ;\n  margin: 0  auto;\n}\n', '.a{color :red;margin:0 auto}\n');
css('文字列の中は変えない', '.a::before { content: "a  /* b */  ;{ }"; }\n.b { font-family: \'X  Y\', sans-serif; }\n', '.a::before{content:"a  /* b */  ;{ }"}.b{font-family:\'X  Y\',sans-serif}\n');
css('@media', '@media (max-width: 400px) and (min-height: 560px) {\n  .a { top: 0; }\n}\n', '@media (max-width:400px) and (min-height:560px){.a{top:0}}\n');
css('calc の演算子の空白', '.a { width: calc(100% - 2 * 8px); height: calc(var(--h) + 4px); }\n', '.a{width:calc(100% - 2 * 8px);height:calc(var(--h) + 4px)}\n');
css('a :hover の前の空白は残す', 'a :hover { color: red; }\na:hover, b > c { x: 1 }\n', 'a :hover{color:red}a:hover,b > c{x:1}\n');

test('CSS: 閉じていない文字列とコメントは MinifyError', () => {
  assert.throws(() => m.minifyCss('.a { content: "x; }\n', 'bad.css'), (e) => e instanceof m.MinifyError);
  assert.throws(() => m.minifyCss('.a { /* x }\n', 'bad.css'), (e) => e instanceof m.MinifyError);
});

// ---- 文字列の \u の書き方は縮小で文字に戻さない ----
// 画面に出さない言葉（傷病名など。tools/check.mjs が dist を検査する）を自己テストが照合に使うときは、
// \u の書き方で持ち、成果物の文字には出さない。縮小がこの書き方を変えないことを確かめる

test('JS: 文字列の \\u の書き方はそのまま残る（成果物に元の文字が出ない）', () => {
  const code = "var w = ['\\u672c\\u5841\\u6253', '\\u30b4\\u30ed'];\nw.join(',')\n";
  const out = m.minifyJs(code, 'escape.js');
  m.checkJs(code, out, 'escape.js');
  assert.ok(out.includes('\\u672c\\u5841\\u6253') && out.includes('\\u30b4\\u30ed'), `\\u の書き方が消えた\n${out}`);
  assert.ok(!out.includes(String.fromCharCode(0x672c, 0x5841, 0x6253)), '元の文字に戻った');
  assert.equal(run(out).v, run(code).v);
});
