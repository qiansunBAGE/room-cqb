/* 把 ROOM CQB 工程打成发布包（零依赖 Node 版，替代 pack.py —— 本机没有可用 Python）。
 * 用法：node tools/pack.js
 * 产物：Room CQB压缩包/Room CQB v<版本>.zip（版本号读 js/01-core.js 的 CFG.version）
 * 结构：无顶层目录，条目直接是 index.html / css/ / js/ / vendor/ ...
 * 排除：Room CQB压缩包 / _tmp / .git / node_modules / __pycache__ / node-portable
 *       （node-portable 是 135MB 便携运行时，联机才需要，不进包）
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const OUTDIR = path.join(ROOT, 'Room CQB压缩包');
/* 版本号唯一来源是 js/01-core.js 的 CFG.version，打包名与一致性校验都跟它走 */
const VERSION = (fs.readFileSync(path.join(ROOT, 'js/01-core.js'), 'utf8').match(/version:\s*'([\d.]+)'/) || [, '0.0'])[1];
const OUT = path.join(OUTDIR, 'Room CQB v' + VERSION + '.zip');
const SKIP_DIRS = new Set(['Room CQB压缩包', '_tmp', '.git', '.workbuddy', 'node_modules', '__pycache__', 'node-portable']);
const SKIP_EXT = new Set(['.pyc', '.zip', '.log']);

/* ---------------- 最小 ZIP 写入（deflate，无 zip64） ---------------- */
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = 0 ^ -1;
  for (let i = 0; i < buf.length; i++) c = (c >>> 8) ^ CRC_TABLE[(c ^ buf[i]) & 0xFF];
  return (c ^ -1) >>> 0;
}
function dosTime(d) {
  return {
    time: ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((d.getSeconds() / 2) & 31),
    date: (((d.getFullYear() - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31)
  };
}

const entries = [];
(function walk(dir, rel) {
  for (const name of fs.readdirSync(dir)) {
    const abs = path.join(dir, name);
    const r = rel ? rel + '/' + name : name;
    const st = fs.statSync(abs);
    if (st.isDirectory()) {
      if (SKIP_DIRS.has(name)) continue;
      entries.push({ name: r + '/', dir: true, mtime: st.mtime });
      walk(abs, r);
    } else {
      if (SKIP_EXT.has(path.extname(name).toLowerCase())) continue;
      entries.push({ name: r, dir: false, abs, mtime: st.mtime, size: st.size });
    }
  }
})(ROOT, '');
entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

fs.mkdirSync(OUTDIR, { recursive: true });
const chunks = [];
const central = [];
let offset = 0;

for (const e of entries) {
  const nameBuf = Buffer.from(e.name, 'utf8');
  const { time, date } = dosTime(e.mtime);
  if (e.dir) {
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(0, 14);
    local.writeUInt32LE(0, 18);
    local.writeUInt32LE(0, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, nameBuf);
    central.push({ nameBuf, time, date, crc: 0, csize: 0, usize: 0, offset, dir: true });
    offset += local.length + nameBuf.length;
  } else {
    const raw = fs.readFileSync(e.abs);
    const def = zlib.deflateRawSync(raw, { level: 9 });
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);              // deflate
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(def.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, nameBuf, def);
    central.push({ nameBuf, time, date, crc, csize: def.length, usize: raw.length, offset, dir: false });
    offset += local.length + nameBuf.length + def.length;
  }
}

const cdStart = offset;
for (const c of central) {
  const cd = Buffer.alloc(46);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt16LE(20, 4);
  cd.writeUInt16LE(20, 6);
  cd.writeUInt16LE(0x0800, 8);
  cd.writeUInt16LE(c.dir ? 0 : 8, 10);
  cd.writeUInt16LE(c.time, 12);
  cd.writeUInt16LE(c.date, 14);
  cd.writeUInt32LE(c.crc, 16);
  cd.writeUInt32LE(c.csize, 20);
  cd.writeUInt32LE(c.usize, 24);
  cd.writeUInt16LE(c.nameBuf.length, 28);
  cd.writeUInt16LE(0, 30);
  cd.writeUInt16LE(0, 32);
  cd.writeUInt16LE(0, 34);
  cd.writeUInt16LE(0, 36);
  cd.writeUInt32LE(c.dir ? 0x10 : 0, 38);
  cd.writeUInt32LE(c.offset, 42);
  chunks.push(cd, c.nameBuf);
  offset += cd.length + c.nameBuf.length;
}
const eocd = Buffer.alloc(22);
eocd.writeUInt32LE(0x06054b50, 0);
eocd.writeUInt16LE(0, 4);
eocd.writeUInt16LE(0, 6);
eocd.writeUInt16LE(central.length, 8);
eocd.writeUInt16LE(central.length, 10);
eocd.writeUInt32LE(offset - cdStart, 12);
eocd.writeUInt32LE(cdStart, 16);
eocd.writeUInt16LE(0, 20);
chunks.push(eocd);

fs.writeFileSync(OUT, Buffer.concat(chunks));

/* ---------------- 校验 ---------------- */
const names = entries.map((e) => e.name);
const need = ['index.html', 'js/07b-tdm.js', 'js/07c-loadout.js', 'js/05d-throwables.js', 'js/04c-scope.js', 'js/04b-viewmodel.js',
  'js/09b-net3v3.js', 'js/02e-minimap.js', 'js/02f-audioviz.js', 'js/03d-nuketown.js',
  'server/cqb-server.js', 'vendor/rapier.global.js', 'playground.js'];
const missing = need.filter((n) => names.indexOf(n) < 0);
const size = fs.statSync(OUT).size;

/* 版本一致性校验：三处声明必须都等于 CFG.version，防止「改了代码忘了改版本号」 */
const declares = {
  'index.html title': (fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').match(/ROOM CQB v([\d.]+)/) || [, ''])[1],
  'js/02-ui.js 徽标': (fs.readFileSync(path.join(ROOT, 'js/02-ui.js'), 'utf8').indexOf("CQB.CFG.version") >= 0 ? VERSION : ''),
  'playground.js 注释': (fs.readFileSync(path.join(ROOT, 'playground.js'), 'utf8').match(/ROOM CQB v([\d.]+)/) || [, ''])[1]
};
const drift = Object.keys(declares).filter((k) => declares[k] !== VERSION);

console.log('版本 :', 'v' + VERSION);
console.log('输出 :', OUT);
console.log('条目 :', entries.length, ' 大小:', (size / 1048576).toFixed(2) + ' MB');
console.log('缺失 :', missing.length ? missing.join(', ') : '无');
console.log('版本一致:', drift.length ? '否 -> ' + drift.join(', ') : '是');
if (missing.length || drift.length) { console.error('打包校验失败'); process.exit(1); }
console.log('OK');
