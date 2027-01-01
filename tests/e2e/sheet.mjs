// 基準画像を、縮めずに4枚ずつ横に並べた1枚にする（目で見るための道具。持ち主：e2e）
//
//   node tests/e2e/sheet.mjs recruit                      recruit の画面と全見本を、環境ごとに並べる
//   node tests/e2e/sheet.mjs --name recruit-marks         名前がちょうど同じものだけ（環境は全部）
//   node tests/e2e/sheet.mjs --target webkit-390x844 train
//   node tests/e2e/sheet.mjs --before <フォルダ> entry     フォルダの同じ名前の画像（作り直す前）を左、いまの画像を右に置く
//   引数なし                                              全部
//
// 書く先は .e2e/sheets/（リポジトリに入れない）。前に書いた1枚は、同じ名前なら上書きする。
// 並べた1枚を書いたあとで読み直し、どの画像の画素も元と同じことを自分で確かめる。違えば終了コード1。
// Node の標準機能だけで動く（zlib で PNG を読み書きする）。テストではない（*.e2e.mjs ではないので e2e は拾わない）
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync, inflateSync } from 'node:zlib';

const PER_SHEET = 4;
const GAP = 8; // 画像のあいだの帯（画像にはかからない）
const GAP_COLOR = [255, 0, 255, 255];
const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

// PNG を RGBA（1画素4バイト）にする。読めるのは8ビット・飛び越しなしの RGB と RGBA（基準画像はどちらか）
export function decode(png) {
  if (!png.subarray(0, 8).equals(SIGNATURE)) throw new Error('PNG ではない');
  let head = null;
  const idat = [];
  for (let at = 8; at < png.length;) {
    const size = png.readUInt32BE(at);
    const type = png.toString('latin1', at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + size);
    if (crc32(png.subarray(at + 4, at + 8 + size)) !== png.readUInt32BE(at + 8 + size)) throw new Error(`${type} の CRC が合わない`);
    if (type === 'IHDR') head = body;
    if (type === 'IDAT') idat.push(body);
    if (type === 'IEND') break;
    at += 12 + size;
  }
  const width = head.readUInt32BE(0);
  const height = head.readUInt32BE(4);
  const [depth, color, , , interlace] = head.subarray(8);
  if (depth !== 8 || interlace !== 0 || (color !== 2 && color !== 6)) throw new Error(`読めない形式（深さ ${depth}・色 ${color}・飛び越し ${interlace}）`);
  const bpp = color === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = inflateSync(Buffer.concat(idat));
  if (raw.length !== (stride + 1) * height) throw new Error('画素の数が合わない');
  const px = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    if (filter > 4) throw new Error(`知らないフィルター ${filter}`);
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x;
      const a = x >= bpp ? px[i - bpp] : 0;
      const b = y ? px[i - stride] : 0;
      const c = x >= bpp && y ? px[i - stride - bpp] : 0;
      let add = 0;
      if (filter === 1) add = a;
      else if (filter === 2) add = b;
      else if (filter === 3) add = (a + b) >> 1;
      else if (filter === 4) {
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[i] = raw[y * (stride + 1) + 1 + x] + add;
    }
  }
  if (bpp === 4) return { width, height, data: px };
  const data = Buffer.alloc(width * height * 4, 255);
  for (let i = 0; i < width * height; i++) px.copy(data, i * 4, i * 3, i * 3 + 3);
  return { width, height, data };
}

export function encode({ width, height, data }) {
  const chunk = (type, body) => {
    const out = Buffer.alloc(12 + body.length);
    out.writeUInt32BE(body.length, 0);
    out.write(type, 4, 'latin1');
    body.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + body.length)), 8 + body.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 6, 0, 0, 0], 8);
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) data.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  return Buffer.concat([SIGNATURE, chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// 左から順に、上をそろえて置く
export function layOut(images) {
  const width = images.reduce((sum, m) => sum + m.width, 0) + GAP * (images.length - 1);
  const height = Math.max(...images.map((m) => m.height));
  const data = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set(GAP_COLOR, i * 4);
  const lefts = [];
  let left = 0;
  for (const m of images) {
    for (let y = 0; y < m.height; y++) m.data.copy(data, (y * width + left) * 4, y * m.width * 4, (y + 1) * m.width * 4);
    lefts.push(left);
    left += m.width + GAP;
  }
  return { sheet: { width, height, data }, lefts };
}

// 並べた1枚の中の画像が、元の画像と同じ画素か
export function same(sheet, m, left) {
  for (let y = 0; y < m.height; y++) {
    const at = (y * sheet.width + left) * 4;
    if (!sheet.data.subarray(at, at + m.width * 4).equals(m.data.subarray(y * m.width * 4, (y + 1) * m.width * 4))) return false;
  }
  return true;
}

function main(argv) {
  const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
  const shots = join(root, 'tests', 'e2e', 'screens.e2e.mjs-snapshots');
  const out = join(root, '.e2e', 'sheets');
  const opt = { target: null, name: null, before: null };
  const screens = [];
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^--/, '');
    if (key === argv[i]) screens.push(key);
    else if (key in opt && argv[i + 1]) opt[key] = argv[++i];
    else throw new Error(`知らない引数：${argv[i]}`);
  }
  const targets = JSON.parse(readFileSync(join(root, 'tests', 'e2e', 'targets.json'), 'utf8'));
  const names = targets
    .filter((t) => !screens.length || screens.includes(t.screen))
    .map((t) => (t.preset ? `${t.screen}-${t.preset}` : t.screen));

  // 環境（高さ560の画像は別の組）ごとに、targets.json の順で集める
  const files = readdirSync(shots).filter((f) => f.endsWith('-linux.png'));
  const groups = new Map();
  for (const n of names) {
    if (opt.name && n !== opt.name) continue;
    for (const f of files.sort()) {
      const m = f.startsWith(`${n}-`) && f.slice(n.length + 1).match(/^(\d+x\d+-)?((?:chromium|webkit)-\d+x\d+)-linux\.png$/);
      if (!m || (opt.target && m[2] !== opt.target)) continue;
      const key = opt.name ? opt.name : `${m[2]}${m[1] ? `-short-${m[1].slice(0, -1)}` : ''}`;
      if (!groups.has(key)) groups.set(key, []);
      if (opt.before) {
        const old = join(opt.before, f);
        if (existsSync(old)) groups.get(key).push(old, join(shots, f));
        else console.log(`（作り直す前の画像がない：${f}）`);
      } else groups.get(key).push(join(shots, f));
    }
  }

  mkdirSync(out, { recursive: true });
  let count = 0;
  let bad = 0;
  for (const [key, list] of groups) {
    for (let i = 0; i < list.length; i += PER_SHEET) {
      const part = list.slice(i, i + PER_SHEET);
      const images = part.map((f) => decode(readFileSync(f)));
      const { sheet, lefts } = layOut(images);
      const label = [opt.before ? 'pair' : 'sheet', screens.join('+') || (opt.name ? '' : 'all'), key, i / PER_SHEET + 1].filter(Boolean).join('-');
      const file = join(out, `${label}.png`);
      writeFileSync(file, encode(sheet));
      const back = decode(readFileSync(file)); // 書いたものを読み直して、元と比べる
      const wrong = part.filter((_, k) => !same(back, images[k], lefts[k]));
      bad += wrong.length;
      count += part.length;
      const label2 = (f) => (opt.before && f.startsWith(opt.before) ? '前：' : '') + basename(f, '-linux.png');
      console.log(`${relative(root, file)}（${sheet.width}x${sheet.height}）：${part.map(label2).join(' ｜ ')}${wrong.length ? `　画素が違う：${wrong.map(label2).join('、')}` : ''}`);
    }
  }
  console.log(`${count}枚を並べた。画素が元と同じ：${count - bad}枚、違う：${bad}枚`);
  if (!count) console.error('当てはまる基準画像がない');
  return bad || !count ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = main(process.argv.slice(2));
