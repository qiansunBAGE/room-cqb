/* 把 js/*.js + css/hud.css 合并成一份可直接粘贴进 Babylon Playground 的代码。
 * 用法：node tools/build-playground.js
 * 产出：playground.js（Playground 主产物）、playground.html（本地模拟验证页）
 * 说明：模块文件是唯一真源，改完模块后重跑本脚本即可，不要手改 playground.js。 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const VERSION = (read('js/01-core.js').match(/version:\s*'([\d.]+)'/) || [, '0.0'])[1];
const write = (p, s) => { fs.writeFileSync(path.join(ROOT, p), s, 'utf8'); console.log('  -> ' + p + '  ' + s.length + ' chars'); };

const css = read('css/hud.css');
const files = ['01-core.js', '02-ui.js', '02b-settings.js', '02c-tdmhud.js', '02d-encyclopedia.js', '02e-minimap.js', '02f-audioviz.js', '03-map.js', '03b-factory.js', '03c-dock.js', '03d-nuketown.js', '04-player.js', '04b-viewmodel.js', '04c-scope.js', '05-combat.js', '05c-teamai.js', '05d-throwables.js', '06a-heroes.js', '06-skills.js', '07-economy.js', '07b-tdm.js', '07c-loadout.js', '09-net.js', '09b-net3v3.js', '08-main.js'];
const modules = files.map((f) => '\n/* ===== 模块：js/' + f + ' ===== */\n' + read('js/' + f)).join('\n');

const banner = `/* ============================================================================
 * ROOM CQB v${VERSION} — Babylon.js Playground 单文件版（自动生成，勿手改）
 * 版本：V${VERSION}，与 Room CQB v${VERSION}.zip / 本地工程一致
 * 生成命令：node tools/build-playground.js
 * 用法：打开 https://playground.babylonjs.com/ ，把本文件全部内容粘进代码区，点 Run。
 * ----------------------------------------------------------------------------
 * 技术栈：原生 Babylon.js（相机 / 网格 / 粒子 / GLB 导入）+ Rapier WASM（碰撞 / 射线）
 *   - 本地验证页/离线环境用 classic script 版 Rapier（vendor/rapier.global.js，
 *     WASM 已内联，file:// 也能秒开）；真实 Playground 没有本地 vendor，
 *     自动走 CDN 动态 import @dimforge/rapier3d-compat@0.21.0，多源兜底。
 *   - 若 Playground 未内置 GLB loader，启动时会自动注入 Babylon loaders 脚本。
 *   - DOM HUD / 商店 / 小地图由 JS 动态创建，不依赖任何 HTML 文件。
 * 模块划分（按顺序拼接，各自 IIFE 隔离）：
 *   01 核心配置与上下文 / 02 DOM HUD / 02b 键位与设置面板 / 03 GLB 地图与凸包碰撞 /
 *   04 玩家控制器 / 04b 第一人称持枪模型与动作 / 05 射线战斗与训练 Bot /
 *   05c 3v3 团队战 AI / 06a 英雄表 / 06 三技能运行时 / 07 回合经济 /
 *   07b 团队战规则 / 07c 3v3 装备选择 / 08 启动与主循环
 * 模式：主界面可选训练（回合攻防）或 3v3 人机团队战（工厂地图、5 分钟 / 150 杀，
 *       4 档人机强度）。Bot 全部用本地规则 AI（行为树 + 效用评分 + A*），不调用 LLM。
 * 英雄系统：主界面先选英雄（当前侦察位），每英雄 3 技能：
 *   技能1 探测球（每回合 2 次，抛物线 + 反弹一次 + 穿墙判定探测波）
 *   技能2 敌影连线（按下即计 40s CD，10s 红色穿墙细线）
 *   大招 幽影潜行（7 杀充能，隐形 10s + 视野放大 + 移速 ×1.2）
 * 操作：开始界面与设置面板会列出全部键位，并可在设置里重绑（自动保存）；
 *       默认 WASD/Shift/Ctrl/左键/R/B/C/Q/X/G/F/H/M/O。
 * 控制台：CQB.loadMap('xxx.glb') / CQB.whitebox() / CQB.setColliderMode('trimesh')
 * ============================================================================ */`;

const pg = banner + `
var createScene = function () {
    var scene = new BABYLON.Scene(engine);

    /* 重复点 Run 时清掉上一次的 HUD，避免面板叠加 */
    var oldUI = document.getElementById('cqb-ui');
    if (oldUI) oldUI.innerHTML = '';
    var oldStyle = document.getElementById('cqb-style');
    if (oldStyle) oldStyle.parentNode.removeChild(oldStyle);

    var CQB_CSS = ${JSON.stringify(css)};

    /* 模块只定义一次，避免重复绑定全局输入事件 */
    if (!window.CQB || !window.CQB._modulesLoaded) {
${modules}
        window.CQB._modulesLoaded = true;
    }

    var game = window.CQB;
    game.CSS = CQB_CSS;
    game.boot(engine, canvas, scene).catch(function (e) { console.error('[ROOM CQB]', e); });
    return scene;
};`;
write('playground.js', pg);

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>ROOM CQB v${VERSION} — Playground 版本地验证</title>
<link rel="icon" href="data:,">
<style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#080d11}#renderCanvas{width:100%;height:100%;display:block;outline:none}#stage{position:relative;width:100%;height:100%}</style>
</head>
<body>
<div id="stage"><canvas id="renderCanvas"></canvas></div>
<script src="vendor/babylon.js"></script>
<script src="vendor/babylonjs.loaders.min.js"></script>
<script src="vendor/rapier.global.js"></script>
<script src="playground.js"></script>
<script>
var canvas = document.getElementById('renderCanvas');
var engine = new BABYLON.Engine(canvas, true, { stencil: true });
var scene = createScene();
engine.runRenderLoop(function () { scene.render(); });
window.addEventListener('resize', function () { engine.resize(); });
</script>
</body>
</html>`;
write('playground.html', html);
console.log('完成：把 playground.js 内容粘贴到 https://playground.babylonjs.com/ 即可运行。');
