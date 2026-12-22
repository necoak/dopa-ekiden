// ドパ襷のビルドで使う「小さくする変換」（tools/build.mjs から呼ぶ。tests/build/minify.test.js で確かめる）。
// Node.js の標準機能だけを使う。変換できないときは MinifyError を投げる（build.mjs がビルド失敗として止める）。
//
// - CSS: コメントを消し、空白をまとめ、{ } ; , の前後と : のあとの空白を消す。文字列の中は変えない
// - JS: 行コメントとブロックコメントを消し、行頭の字下げと行末の空白を消す。改行は消さない
//   （自動セミコロン挿入の意味を変えないため。行番号も src と同じに保ち、エラーの「ファイル名:行」がそのまま使える）。
//   文字列・テンプレート文字列（本文の字下げ・行末の空白も含む）・正規表現の中は変えない。
//   checkJs で、変換後に構文として読めるかを確かめる
//
// 割り算と正規表現の見分け：直前の意味のある文字（コメントと空白を除く）で決める。
// ) ] 識別子 数 文字列 テンプレート ++ -- のあとは割り算、それ以外の記号と return などの語のあとは正規表現。
// 「if (x) /re/.test(s)」のように ) のあとに正規表現を書くと割り算と読むので、src ではそう書かない

import vm from 'node:vm';

export class MinifyError extends Error {
  constructor(message) {
    super(message);
    this.name = 'MinifyError';
  }
}

const fail = (message) => {
  throw new MinifyError(message);
};

// CSS: コメントを消し、空白をまとめる。文字列（'…' と "…"）の中は変えない
export function minifyCss(text, name = 'css') {
  let out = '';
  let i = 0;
  const n = text.length;
  let pendingSpace = false;
  // 前後の空白を消してよい区切り（: は「あと」だけ消す。セレクタの「a :hover」の前の空白は意味を持つため）
  const noSpaceAround = '{};,';
  const flushSpace = (next) => {
    if (!pendingSpace) return;
    pendingSpace = false;
    const last = out[out.length - 1];
    if (out === '' || noSpaceAround.includes(last) || last === ':' || noSpaceAround.includes(next)) return;
    out += ' ';
  };
  while (i < n) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) fail(`${name}: 閉じていない CSS のコメントがあります`);
      i = end + 2;
      pendingSpace = true; // コメントは区切りとして働くので空白に置き換える
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f') {
      pendingSpace = true;
      i++;
      continue;
    }
    if (c === '"' || c === "'") {
      flushSpace(c);
      let j = i + 1;
      while (j < n && text[j] !== c) {
        if (text[j] === '\\') j++;
        else if (text[j] === '\n') fail(`${name}: 閉じていない CSS の文字列があります`);
        j++;
      }
      if (j >= n) fail(`${name}: 閉じていない CSS の文字列があります`);
      out += text.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    flushSpace(c);
    // 区切りの最後の ; は } の前では要らない
    if (c === '}' && out[out.length - 1] === ';') out = out.slice(0, -1);
    out += c;
    i++;
  }
  return out + '\n';
}

// JS の正規表現が始まりうる直前の記号と語（それ以外の / は割り算）
const REGEX_AFTER_CHARS = new Set('(,=:[!&|?{};+-*%<>~^'.split(''));
const REGEX_AFTER_WORDS = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'instanceof', 'yield', 'await']);
const isIdentChar = (c) => /[A-Za-z0-9_$\u0080-￿]/.test(c);

// JS: コメント、行頭の字下げ、行末の空白を消す。改行は残す（行番号を src と同じに保つ）。
// 文字列・テンプレート文字列・正規表現は中身をそのまま写す
export function minifyJs(text, name = 'js') {
  const lines = []; // 出力の行
  let line = ''; // いまの行
  let atLineStart = true; // 行頭の字下げを読み飛ばしている途中
  let i = 0;
  const n = text.length;
  let prev = ''; // 直前の意味のある文字（コメントと空白を除く）
  let prevWord = ''; // 直前の語（識別子・キーワード）
  const templateDepth = []; // テンプレート文字列の ${ の中にいるとき、その時点の { の深さ
  let braces = 0;
  const where = (k) => `${name}:${text.slice(0, k).split('\n').length}`;

  const newline = () => {
    lines.push(line.replace(/[ \t]+$/, ''));
    line = '';
    atLineStart = true;
  };
  const put = (s) => {
    line += s;
    atLineStart = false;
  };
  // 複数行にまたがる文字の塊（テンプレート文字列など）はそのまま写す。中の改行で行を区切る（字下げと行末の空白は消さない）
  const putVerbatim = (s) => {
    const parts = s.split('\n');
    for (let k = 0; k < parts.length; k++) {
      if (k > 0) {
        lines.push(line);
        line = '';
      }
      line += parts[k];
    }
    atLineStart = false;
  };

  // テンプレート文字列の本文を、閉じる ` か ${ まで写す（i からそこまで）。${ で止まったら true。
  // 本文は i + skip から読む：開きの ` からなら skip = 1（` 自身を閉じと取り違えない）、${ … } のあとの続きなら 0
  const scanTemplate = (skip) => {
    const start = i;
    let j = i + skip;
    while (j < n) {
      const c = text[j];
      if (c === '\\') {
        j += 2;
        continue;
      }
      if (c === '`') {
        putVerbatim(text.slice(start, j + 1));
        i = j + 1;
        return false;
      }
      if (c === '$' && text[j + 1] === '{') {
        putVerbatim(text.slice(start, j + 2));
        i = j + 2;
        return true;
      }
      j++;
    }
    fail(`${where(start)} 閉じていないテンプレート文字列があります`);
  };
  // テンプレート文字列を読んだあと。${ で止まったら式の始まり（{ のあと）、閉じたら値のあと
  const afterTemplate = (inExpr) => {
    if (inExpr) {
      templateDepth.push(braces);
      prev = '{';
    } else {
      prev = '`';
    }
    prevWord = '';
  };

  while (i < n) {
    const c = text[i];
    const d = text[i + 1];
    if (c === '\n') {
      newline();
      i++;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') {
      if (!atLineStart && c !== '\r') put(c);
      i++;
      continue;
    }
    if (c === '/' && d === '/') {
      const end = text.indexOf('\n', i);
      i = end < 0 ? n : end;
      continue;
    }
    if (c === '/' && d === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) fail(`${where(i)} 閉じていないコメントがあります`);
      const body = text.slice(i, end + 2);
      // 改行を含むコメントは改行として働く（自動セミコロン挿入）。行数も保つ
      const breaks = body.split('\n').length - 1;
      if (breaks === 0) {
        if (!atLineStart) put(' ');
      } else {
        for (let k = 0; k < breaks; k++) newline();
      }
      i = end + 2;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && text[j] !== c) {
        if (text[j] === '\\') j++;
        else if (text[j] === '\n') fail(`${where(i)} 閉じていない文字列があります`);
        j++;
      }
      if (j >= n) fail(`${where(i)} 閉じていない文字列があります`);
      putVerbatim(text.slice(i, j + 1));
      i = j + 1;
      prev = c;
      prevWord = '';
      continue;
    }
    if (c === '`') {
      afterTemplate(scanTemplate(1));
      continue;
    }
    if (c === '}' && templateDepth.length > 0 && templateDepth[templateDepth.length - 1] === braces) {
      // ${ … } の終わり。テンプレート文字列の続きへ
      templateDepth.pop();
      put('}');
      i++;
      afterTemplate(scanTemplate(0));
      continue;
    }
    if ((c === '+' || c === '-') && d === c) {
      // ++ と -- のあとの / は割り算（「++/re/」は構文として成り立たない）
      put(c + d);
      i += 2;
      prev = ')';
      prevWord = '';
      continue;
    }
    if (c === '/') {
      const regexStart =
        prev === '' || REGEX_AFTER_CHARS.has(prev) || prev === '}' || (isIdentChar(prev) && REGEX_AFTER_WORDS.has(prevWord));
      if (regexStart) {
        let j = i + 1;
        let inClass = false;
        while (j < n) {
          const r = text[j];
          if (r === '\n') fail(`${where(i)} 正規表現の終わりが見つかりません（割り算と見分けられない書き方かもしれません）`);
          if (r === '\\') {
            j += 2;
            continue;
          }
          if (r === '[') inClass = true;
          else if (r === ']') inClass = false;
          else if (r === '/' && !inClass) break;
          j++;
        }
        if (j >= n) fail(`${where(i)} 正規表現の終わりが見つかりません`);
        j++;
        while (j < n && /[A-Za-z]/.test(text[j])) j++; // フラグ
        put(text.slice(i, j));
        i = j;
        prev = '/';
        prevWord = '';
        continue;
      }
    }
    if (isIdentChar(c)) {
      let j = i + 1;
      while (j < n && isIdentChar(text[j])) j++;
      const word = text.slice(i, j);
      put(word);
      prev = word[word.length - 1];
      prevWord = word;
      i = j;
      continue;
    }
    if (c === '{') braces++;
    else if (c === '}') braces--;
    put(c);
    prev = c;
    prevWord = '';
    i++;
  }
  if (templateDepth.length > 0) fail(`${name}: テンプレート文字列の \${ が閉じていません`);
  lines.push(line.replace(/[ \t]+$/, ''));
  // 末尾の空行は1つにまとめる（行番号には響かない）
  return lines.join('\n').replace(/\n+$/, '') + '\n';
}

// 変換のあとも構文として読めるか確かめる（実行はしない）。元が読めるのに変換後が読めなければ MinifyError
export function checkJs(original, minified, name = 'js') {
  const parses = (code) => {
    try {
      new vm.Script(code, { filename: name });
      return null;
    } catch (e) {
      return e;
    }
  };
  const after = parses(minified);
  if (after && !parses(original)) fail(`${name} を小さくしたら構文として読めなくなりました（${after.message}）。--no-minify で確かめてください`);
}
