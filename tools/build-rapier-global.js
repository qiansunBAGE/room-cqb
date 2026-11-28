/* 把 vendor/rapier.mjs（ESM）转成 classic script 版 vendor/rapier.global.js。
 * 原因：file:// 打开页面时 ESM 动态 import 会被 CORS 拦掉，只能走 CDN 下载
 * 4.3MB WASM（十几秒）。classic script 不受此限制，可离线秒开。
 * 真实 Babylon Playground 没有本地 vendor，仍走 CDN 动态 import。
 * 用法：node tools/build-rapier-global.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'vendor', 'rapier.mjs');
const OUT = path.join(ROOT, 'vendor', 'rapier.global.js');

const src = fs.readFileSync(SRC, 'utf8');
const idx = Math.max(src.lastIndexOf('export{'), src.lastIndexOf('export {'));
if (idx < 0) throw new Error('找不到 ESM 导出语句');
const brace = src.indexOf('{', idx);
const end = src.indexOf('};', brace);
if (end < 0) throw new Error('导出语句未闭合');

const list = src.slice(brace + 1, end).split(',').map(s => s.trim()).filter(Boolean).map(item => {
  const p = item.split(/\s+as\s+/);
  const local = p[0].trim();
  const exported = (p[1] || p[0]).trim();
  return JSON.stringify(exported) + ': ' + local;
});
const body = src.slice(0, idx);
// 安全校验：主体里不能残留 ESM 语法（classic script 会直接语法错误）
if (/\bimport\.meta\b/.test(body) || /(^|[;\n])\s*(import|export)\s*[{*]/.test(body)) {
  throw new Error('主体里仍有 ESM 语句，需要人工处理');
}

const out = '/* 自动生成，勿手改：由 tools/build-rapier-global.js 从 rapier.mjs 转换 */\n' +
  '(function () {\n' + body + '\n' +
  'window.RAPIER = {\n  ' + list.join(',\n  ') + '\n};\n' +
  '})();\n';
fs.writeFileSync(OUT, out, 'utf8');
console.log('生成', OUT, out.length, 'chars, 导出', list.length, '项');
