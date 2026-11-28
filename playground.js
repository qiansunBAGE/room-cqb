/* ============================================================================
 * ROOM CQB v1.4 — Babylon.js Playground 单文件版（自动生成，勿手改）
 * 版本：V1.4，与 Room CQB v1.4.zip / 本地工程一致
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
 * ============================================================================ */
var createScene = function () {
    var scene = new BABYLON.Scene(engine);

    /* 重复点 Run 时清掉上一次的 HUD，避免面板叠加 */
    var oldUI = document.getElementById('cqb-ui');
    if (oldUI) oldUI.innerHTML = '';
    var oldStyle = document.getElementById('cqb-style');
    if (oldStyle) oldStyle.parentNode.removeChild(oldStyle);

    var CQB_CSS = "/* =========================================================================\n * ROOM CQB — HUD / 菜单 / 设置面板样式\n * 视觉体系沿用 VR OI 的 main.css：深蓝黑底、蓝紫渐变主按钮、1px 细边框 +\n * 毛玻璃、8~14px 圆角、等宽字体显示数值、.15s~.2s 过渡。\n * 注意：本文件只管 #cqb-*，绝不写 html/body 规则（Playground 版会内联注入，\n * 不能污染编辑器页面）。本地版的全屏基础样式写在 index.html 的 <style> 里。\n * ========================================================================= */\n#cqb-ui {\n  --cqb-bg: #0b0d12;\n  --cqb-panel: rgba(18, 21, 29, .85);\n  --cqb-hudpanel: rgba(10, 13, 20, .72);\n  --cqb-line: #242a38;\n  --cqb-line2: #2a3448;\n  --cqb-fg: #d7dce8;\n  --cqb-dim: #7c869c;\n  --cqb-accent: #5b8cff;\n  --cqb-green: #38d39f;\n  --cqb-red: #ff5f6d;\n  --cqb-yellow: #ffcc57;\n  --cqb-purple: #a78bfa;\n  --cqb-cyan: #4fd1c5;\n  position: fixed; inset: 0; z-index: 20;\n  pointer-events: none; user-select: none;\n  color: var(--cqb-fg);\n  font-family: -apple-system, \"Segoe UI\", \"Microsoft YaHei\", sans-serif;\n  font-size: 12px; line-height: 1.5;\n  overflow: hidden;\n}\n#cqb-ui * { box-sizing: border-box; }\n#cqb-ui .mono, #cqb-ui .big, #cqb-ui .num { font-family: \"SF Mono\", Consolas, monospace; }\n#cqb-ui .pane {\n  background: var(--cqb-hudpanel); border: 1px solid var(--cqb-line2);\n  border-radius: 10px; backdrop-filter: blur(6px);\n  box-shadow: 0 12px 34px -18px #000;\n}\n#cqb-ui .hide { display: none !important; }\n#cqb-ui button { font: inherit; color: inherit; cursor: pointer; transition: .15s; }\n\n/* ---------------------------- 通用按钮 / 键帽 ---------------------------- */\n#cqb-ui .btn {\n  background: #1e2533; border: 1px solid #333e54; color: #cbd4e5;\n  padding: 9px 20px; border-radius: 8px; font-size: 13px;\n}\n#cqb-ui .btn:hover { background: #28313f; border-color: #4a5878; transform: translateY(-1px); }\n#cqb-ui .btn.primary {\n  background: linear-gradient(135deg, #3b6df0, #6b4ef0); border: none;\n  color: #fff; font-weight: 600;\n  box-shadow: 0 8px 30px -8px #4a6bffaa;\n}\n#cqb-ui .btn.primary:hover { filter: brightness(1.12); transform: translateY(-2px); }\n#cqb-ui kbd {\n  display: inline-block; background: #232a38; border: 1px solid #39415280;\n  border-bottom-width: 2px; border-radius: 5px; padding: 1px 7px;\n  font: 11px monospace; color: #cfd8ea; margin: 0 2px;\n}\n\n/* ---------------------------- 顶部计分栏 ---------------------------- */\n#cqb-top {\n  position: absolute; top: 18px; left: 50%; transform: translateX(-50%);\n  display: flex; align-items: stretch;\n  background: var(--cqb-hudpanel); border: 1px solid var(--cqb-line2);\n  border-radius: 10px; backdrop-filter: blur(6px);\n  box-shadow: 0 12px 34px -18px #000; overflow: hidden;\n}\n#cqb-top .cell { padding: 7px 16px; text-align: center; border-right: 1px solid var(--cqb-line); }\n#cqb-top .cell:last-child { border-right: 0; }\n#cqb-top .big { font-size: 20px; font-weight: 600; line-height: 1.15; }\n#cqb-top .lbl { font-size: 9px; color: var(--cqb-dim); letter-spacing: .16em; }\n#cqb-top .atk { color: var(--cqb-cyan); }\n#cqb-top .def { color: var(--cqb-red); }\n#cqb-top .money { color: var(--cqb-yellow); }\n#cqb-phase-tag { color: var(--cqb-yellow); font-size: 14px; letter-spacing: .1em; }\n#cqb-timer { font-family: \"SF Mono\", Consolas, monospace; color: var(--cqb-fg); }\n\n/* ---------------------------- 准星 / 命中 ---------------------------- */\n#cqb-cross { position: absolute; left: 50%; top: 50%; width: 40px; height: 40px; transform: translate(-50%, -50%); }\n#cqb-cross i { position: absolute; background: #eaf1ff; box-shadow: 0 0 3px #000; opacity: .95; }\n#cqb-cross .dot { width: 2px; height: 2px; left: 19px; top: 19px; border-radius: 50%; }\n#cqb-cross .t, #cqb-cross .b { width: 2px; height: 8px; left: 19px; }\n#cqb-cross .l, #cqb-cross .r { height: 2px; width: 8px; top: 19px; }\n#cqb-hitmark { position: absolute; left: 50%; top: 50%; width: 26px; height: 26px; transform: translate(-50%, -50%) rotate(45deg); opacity: 0; }\n#cqb-hitmark::before, #cqb-hitmark::after { content: ''; position: absolute; background: #fff; }\n#cqb-hitmark::before { left: 12px; top: 2px; width: 2px; height: 22px; }\n#cqb-hitmark::after { left: 2px; top: 12px; height: 2px; width: 22px; }\n#cqb-hitmark.on { opacity: 1; }\n#cqb-hitmark.kill::before, #cqb-hitmark.kill::after { background: var(--cqb-red); }\n\n/* ---------------------------- 左下：生命 / 护甲 ---------------------------- */\n#cqb-vitals { position: absolute; left: 20px; bottom: 20px; width: 230px; padding: 11px 14px; }\n#cqb-vitals .row { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 4px; font-size: 10px; color: var(--cqb-dim); letter-spacing: .1em; }\n#cqb-vitals .num { color: var(--cqb-fg); font-size: 16px; font-weight: 600; }\n.bar { height: 6px; background: #242c3c; border-radius: 3px; margin-bottom: 8px; overflow: hidden; }\n.bar > i { display: block; height: 100%; width: 100%; transition: width .15s linear; border-radius: 3px; }\n#cqb-hp-bar > i { background: linear-gradient(90deg, #ff6b78, #ffd0a0); }\n#cqb-ar-bar > i { background: linear-gradient(90deg, #5b8cff, #a9c4ff); }\n\n/* ---------------------------- 右下：弹药 + 设置按钮 ---------------------------- */\n#cqb-ammo { position: absolute; right: 20px; bottom: 20px; min-width: 200px; padding: 10px 16px; text-align: right; }\n#cqb-weapon-name { font-size: 10px; color: var(--cqb-dim); letter-spacing: .16em; }\n#cqb-ammo-num { font-family: \"SF Mono\", Consolas, monospace; font-size: 32px; font-weight: 600; line-height: 1.15; }\n#cqb-ammo-num small { font-size: 15px; color: var(--cqb-dim); }\n#cqb-reload { color: var(--cqb-yellow); font-size: 11px; height: 14px; }\n#cqb-btn-settings {\n  position: absolute; right: 20px; bottom: 112px; pointer-events: auto;\n  background: rgba(30, 36, 50, .8); border: 1px solid #333d52;\n  color: #9aa5bb; padding: 7px 16px; border-radius: 8px; font-size: 12px;\n}\n#cqb-btn-settings:hover { background: #28313f; border-color: #4a5878; }\n#cqb-fps { position: absolute; left: 20px; top: 16px; font: 11px \"SF Mono\", Consolas, monospace; color: var(--cqb-green); text-shadow: 0 0 8px #38d39f66; }\n\n/* ---------------------------- 底部技能栏 ---------------------------- */\n#cqb-skills { position: absolute; left: 50%; bottom: 20px; transform: translateX(-50%); display: flex; gap: 8px; }\n.skill {\n  width: 82px; padding: 8px 6px 7px; text-align: center; position: relative;\n  border: 1px solid var(--cqb-line2); border-radius: 10px;\n  background: var(--cqb-hudpanel); backdrop-filter: blur(6px); overflow: hidden;\n}\n.skill .key { font: 700 12px \"SF Mono\", Consolas, monospace; color: var(--cqb-accent); }\n.skill .nm { font-size: 10px; margin-top: 3px; white-space: nowrap; color: var(--cqb-fg); }\n.skill .st { font: 10px \"SF Mono\", Consolas, monospace; color: var(--cqb-dim); margin-top: 3px; height: 13px; }\n.skill .cd { position: absolute; left: 0; bottom: 0; height: 3px; background: var(--cqb-accent); width: 0; }\n.skill.ult .key { color: var(--cqb-yellow); }\n.skill.ult.ready { border-color: var(--cqb-yellow); box-shadow: 0 0 14px #ffcc5744; }\n.skill.empty { opacity: .45; }\n.skill .ult-fill { position: absolute; left: 0; top: 0; height: 100%; background: #ffcc5722; width: 0; }\n\n/* ---------------------------- 右上小地图 / 左上击杀信息 ---------------------------- */\n#cqb-minimap { position: absolute; right: 20px; top: 16px; width: 220px; height: 168px; padding: 6px; }\n#cqb-map-canvas { width: 100%; height: 100%; display: block; }\n#cqb-killfeed { position: absolute; left: 20px; top: 42px; width: 290px; }\n#cqb-killfeed div { background: rgba(13, 17, 26, .86); border-left: 3px solid var(--cqb-cyan); border-radius: 0 6px 6px 0; padding: 5px 10px; margin-bottom: 5px; font-size: 11px; }\n#cqb-killfeed b { color: var(--cqb-cyan); }\n#cqb-status { position: absolute; left: 20px; top: 176px; font-size: 11px; color: var(--cqb-yellow); }\n\n/* toast：VR OI 式左侧字幕堆叠，不再糊在准星上 */\n#cqb-toast { position: absolute; left: 20px; bottom: 178px; width: 320px; text-align: left; }\n#cqb-toast div {\n  background: rgba(13, 17, 26, .88); border-left: 3px solid var(--cqb-accent);\n  border-radius: 0 6px 6px 0; padding: 6px 11px; margin-bottom: 6px;\n  font-size: 12px; color: var(--cqb-fg); box-shadow: 0 8px 24px -8px #000c;\n  animation: cqbToastIn .24s cubic-bezier(.18,.89,.32,1.18);\n}\n@keyframes cqbToastIn { from { opacity: 0; transform: translateX(-14px); } to { opacity: 1; transform: none; } }\n\n/* ---------------------------- 商店 ---------------------------- */\n#cqb-shop { position: absolute; inset: 0; background: rgba(4,6,10,.82); backdrop-filter: blur(5px); pointer-events: auto; display: flex; align-items: center; justify-content: center; }\n#cqb-shop .box {\n  width: min(860px, 94vw); max-height: 88vh; overflow: auto; padding: 22px 26px;\n  background: #0f131b; border: 1px solid #232b3a; border-radius: 14px;\n  box-shadow: 0 30px 80px -20px #000;\n}\n#cqb-shop h2 { margin: 0 0 3px; font-size: 20px; letter-spacing: .18em; color: var(--cqb-accent); }\n#cqb-shop .sub { color: var(--cqb-dim); font-size: 11px; margin-bottom: 12px; }\n#cqb-shop h3 { font-size: 11px; color: var(--cqb-dim); letter-spacing: .16em; margin: 16px 0 8px; border-top: 1px solid var(--cqb-line); padding-top: 12px; font-weight: 600; }\n#cqb-shop .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 9px; }\n.card { border: 1px solid var(--cqb-line); border-radius: 9px; padding: 11px; background: #0d1119; }\n.card .n { font-size: 12px; font-weight: 600; color: #e8edf7; }\n.card .d { font-size: 10px; color: var(--cqb-dim); min-height: 30px; margin: 5px 0 8px; line-height: 1.5; }\n.card .price { color: var(--cqb-yellow); font: 12px \"SF Mono\", Consolas, monospace; }\n.card button { width: 100%; margin-top: 8px; padding: 6px; background: #1e2533; border: 1px solid #333e54; border-radius: 7px; color: #cbd4e5; font-size: 12px; }\n.card button:hover:not(:disabled) { background: #28313f; border-color: #4a5878; }\n.card button:disabled { opacity: .4; cursor: not-allowed; }\n.card.owned { border-color: var(--cqb-green); }\n#cqb-shop .close { margin-top: 18px; padding: 8px 22px; }\n\n/* ---------------------------- 遮罩层：开始 / 结算 / 帮助 ---------------------------- */\n#cqb-overlay { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: rgba(4,6,10,.82); backdrop-filter: blur(5px); pointer-events: auto; padding: 16px; }\n#cqb-overlay.start {\n  background: radial-gradient(ellipse at 50% 40%, #1b2333 0%, #07090d 70%);\n  backdrop-filter: none; overflow-y: auto; align-items: flex-start; padding: 44px 20px 60px;\n}\n#cqb-overlay .card2 {\n  width: min(560px, 92vw); max-height: 90vh; overflow-y: auto; padding: 26px 30px;\n  background: #0f131b; border: 1px solid #232b3a; border-radius: 14px;\n  box-shadow: 0 30px 80px -20px #000; text-align: center;\n}\n#cqb-overlay.start .card2 { width: min(700px, 94vw); background: var(--cqb-panel); border-color: var(--cqb-line); padding: 24px 30px 30px; }\n#cqb-overlay h1 { margin: 0 0 6px; font-size: 24px; letter-spacing: .16em; color: var(--cqb-accent); }\n#cqb-overlay h1.bad { color: var(--cqb-red); }\n#cqb-overlay.start h1.cqb-title {\n  font-size: 34px; letter-spacing: 6px; font-weight: 600; margin-bottom: 8px;\n  background: linear-gradient(90deg, #7aa2ff, #a78bfa, #4fd1c5);\n  -webkit-background-clip: text; background-clip: text; color: transparent;\n}\n#cqb-overlay .cqb-ver { font: 15px \"SF Mono\", Consolas, monospace; color: #8fa3d8; letter-spacing: 0; -webkit-text-fill-color: #8fa3d8; }\n#cqb-overlay .cqb-sub { font-size: 13px; letter-spacing: 2px; color: var(--cqb-dim); margin-bottom: 24px; }\n#cqb-overlay p { color: #aab3c5; font-size: 12px; line-height: 2; }\n#cqb-overlay .sub2 { color: #5d6880; font-size: 11px; }\n#cqb-overlay .keys { text-align: left; display: inline-block; margin: 8px 0 16px; color: #aab3c5; font-size: 12px; line-height: 2.1; }\n#cqb-overlay .keys b { color: var(--cqb-accent); display: inline-block; width: 88px; }\n#cqb-overlay .cqb-hint { font-size: 12px; line-height: 2; color: #aab3c5; text-align: center; }\n#cqb-overlay .cqb-hint .goal { color: var(--cqb-yellow); }\n#cqb-overlay button.cqb-main-btn {\n  display: block; margin: 20px auto 16px; padding: 13px 52px; font-size: 15px; letter-spacing: 4px;\n  background: linear-gradient(135deg, #3b6df0, #6b4ef0); color: #fff; border: none; border-radius: 10px;\n  box-shadow: 0 8px 30px -8px #4a6bffaa;\n}\n#cqb-overlay button.cqb-main-btn:hover { transform: translateY(-2px); box-shadow: 0 14px 36px -8px #4a6bffcc; }\n#cqb-overlay .cqb-corner {\n  position: absolute; top: 16px; z-index: 2; background: rgba(18,21,29,.8);\n  border: 1px solid var(--cqb-line); border-radius: 10px; padding: 8px 16px;\n  font-size: 12.5px; color: #9aa5bb; backdrop-filter: blur(6px);\n}\n#cqb-overlay .cqb-corner:hover { background: #28313f; border-color: #4a5878; }\n#cqb-overlay .mm-tl { left: 18px; } #cqb-overlay .mm-tr { right: 18px; }\n#cqb-overlay details.cqb-log { margin-top: 18px; text-align: left; font-size: 11px; color: var(--cqb-dim); border-top: 1px solid var(--cqb-line); padding-top: 10px; }\n#cqb-overlay details.cqb-log summary { cursor: pointer; color: #8fa3d8; }\n#cqb-overlay details.cqb-log ul { margin: 8px 0 0; padding-left: 18px; line-height: 1.9; }\n#cqb-overlay details.cqb-log ul.cv-sub { margin: 6px 0 2px; padding-left: 20px; line-height: 1.75; list-style: disc; }\n#cqb-overlay details.cqb-log ul.cv-sub li { margin: 3px 0; color: #8e99ae; }\n#cqb-overlay .cv { background: #5b8cff; color: #08101f; border-radius: 4px; padding: 1px 6px; font: 10px monospace; margin-right: 6px; }\n\n/* ---------------------------- 设置面板 ---------------------------- */\n#cqb-settings {\n  position: absolute; inset: 0; z-index: 35; display: flex; align-items: center; justify-content: center;\n  background: rgba(4,6,10,.82); backdrop-filter: blur(5px); pointer-events: auto; padding: 16px;\n}\n#cqb-settings .pbox {\n  width: min(560px, 94vw); max-height: 90vh; overflow-y: auto;\n  background: #0f131b; border: 1px solid #232b3a; border-radius: 14px;\n  box-shadow: 0 30px 80px -20px #000; padding: 22px 26px;\n}\n#cqb-settings h2 { margin: 0 0 2px; font-size: 18px; letter-spacing: .12em; color: var(--cqb-fg); }\n#cqb-settings .sub2 { font-size: 11px; color: #5d6880; margin-bottom: 6px; }\n.set-title { border-top: 1px solid var(--cqb-line); margin: 16px 0 6px; padding-top: 13px; font-size: 12px; color: var(--cqb-dim); letter-spacing: 1.5px; font-weight: 600; }\n.setting-row { display: flex; align-items: center; gap: 12px; margin: 8px 0; padding: 9px 13px; background: #0d1119; border: 1px solid #1e2532; border-radius: 9px; }\n.setting-row label { font-size: 12.5px; color: #aab3c5; min-width: 108px; flex-shrink: 0; }\n.setting-row input[type=range] { -webkit-appearance: none; appearance: none; flex: 1; height: 5px; border-radius: 3px; background: #242c3c; outline: none; cursor: pointer; min-width: 80px; }\n.setting-row input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 16px; height: 16px; border-radius: 50%; background: linear-gradient(135deg,#5b8cff,#8b6bff); cursor: pointer; box-shadow: 0 0 10px #5b8cff88; border: none; }\n.setting-row .val { font: 12.5px \"SF Mono\", Consolas, monospace; color: #dfe6f5; min-width: 52px; text-align: right; background: #161c27; border-radius: 5px; padding: 2px 6px; }\n.setting-row .spacer { flex: 1; }\n.keycap {\n  min-width: 108px; padding: 6px 12px; background: #232a38; border: 1px solid #394152;\n  border-bottom-width: 2px; border-radius: 6px; font: 12px \"SF Mono\", Consolas, monospace;\n  color: #cfd8ea; text-align: center; margin-left: auto;\n}\n.keycap:hover { background: #2e3849; border-color: var(--cqb-accent); }\n.keycap.waiting { background: #3b6df0; border-color: #8fa3ff; color: #fff; animation: cqbPulse 1s ease-in-out infinite; }\n.keycap.conflict { border-color: var(--cqb-red); color: var(--cqb-red); }\n@keyframes cqbPulse { 50% { opacity: .55; } }\n.toggle { width: 38px; height: 20px; border-radius: 10px; background: #242c3c; position: relative; cursor: pointer; flex-shrink: 0; margin-left: auto; }\n.toggle::after { content: ''; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: #7c869c; transition: .2s; }\n.toggle.on { background: #3b6df0; }\n.toggle.on::after { left: 20px; background: #fff; }\n#cqb-settings .row2 { display: flex; gap: 10px; margin-top: 18px; }\n#cqb-settings .row2 .btn { flex: 1; }\n#cqb-settings .tip { font-size: 11px; color: #5d6880; line-height: 1.8; margin-top: 10px; }\n\n/* ---------------------------- 英雄选择 ---------------------------- */\n.cqb-heroes { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; margin: 4px 0 12px; }\n.hero-card {\n  width: 190px; padding: 14px 10px; display: flex; flex-direction: column; align-items: center; gap: 3px;\n  background: #121824; border: 1px solid #2a3448; border-radius: 12px; color: var(--cqb-fg);\n}\n.hero-card:hover { border-color: var(--hero-color, #5b8cff); transform: translateY(-2px); }\n.hero-card.selected { border-color: var(--hero-color, #5b8cff); background: #192338; box-shadow: 0 0 0 1px var(--hero-color, #5b8cff) inset, 0 10px 30px -14px var(--hero-color, #5b8cff); }\n.hero-glyph { font-size: 32px; line-height: 1.2; color: var(--hero-color, #5b8cff); text-shadow: 0 0 18px currentColor; }\n.hero-name { font-size: 16px; font-weight: 600; letter-spacing: .12em; }\n.hero-en { font-size: 10px; color: var(--cqb-dim); letter-spacing: .08em; }\n.hero-desc { font-size: 11px; line-height: 1.8; color: #aab3c5; margin-bottom: 12px; }\n.hero-detail { text-align: left; border-top: 1px solid var(--cqb-line); padding-top: 12px; }\n.hd-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding: 7px 10px; margin-bottom: 6px; background: #0d1119; border: 1px solid #1e2532; border-radius: 9px; }\n.hd-row b { color: var(--cqb-accent); font-weight: 600; min-width: 34px; }\n.hd-row .hd-name { font-size: 12.5px; color: #e8edf7; }\n.hd-row .hd-tag { font: 10px \"SF Mono\", Consolas, monospace; color: var(--cqb-yellow); background: #242c3c; border-radius: 5px; padding: 2px 7px; margin-left: auto; }\n.hd-row p { flex-basis: 100%; margin: 0; font-size: 11px; line-height: 1.7; color: var(--cqb-dim); }\n\n/* ---------------------------- 位置暴露反馈 ---------------------------- */\n#cqb-expose-flash { position: absolute; inset: 0; pointer-events: none; opacity: 0; background: radial-gradient(ellipse at center, rgba(190,10,26,.55) 0%, rgba(20,0,2,.9) 100%); }\n#cqb-expose-flash.on { animation: cqbExpose 1s steps(1) 1; }\n@keyframes cqbExpose {\n  0%, 100% { opacity: 0; }\n  8%, 24%, 40%, 56%, 72% { opacity: .9; }\n  16%, 32%, 48%, 64%, 88% { opacity: 0; }\n}\n#cqb-exposed {\n  position: absolute; top: 88px; left: 50%; transform: translateX(-50%);\n  padding: 9px 26px; font-size: 15px; font-weight: 600; letter-spacing: .18em;\n  color: #fff; background: rgba(120, 8, 20, .92); border: 1px solid #ff5f6d;\n  border-radius: 8px; box-shadow: 0 0 30px #ff2b3d88, 0 10px 30px -10px #000;\n  animation: cqbExposeShake .18s linear 3;\n}\n@keyframes cqbExposeShake { 0%,100% { margin-left: 0; } 25% { margin-left: -5px; } 75% { margin-left: 5px; } }\n\n/* ---------------------------- 全屏反馈 ---------------------------- */\n#cqb-flash { position: absolute; inset: 0; background: #fff; opacity: 0; pointer-events: none; }\n#cqb-dmg { position: absolute; inset: 0; opacity: 0; pointer-events: none; background: radial-gradient(ellipse at center, transparent 42%, rgba(190,20,30,.72) 100%); }\n#cqb-vignette { position: absolute; inset: 0; pointer-events: none; background: radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,.45) 100%); }\n\n/* ---------------------------- 本地加载遮罩（仅 index.html） ---------------------------- */\n#cqb-boot { position: absolute; inset: 0; z-index: 40; display: flex; align-items: center; justify-content: center; background: linear-gradient(165deg, #eaf4ff 0%, #f6fbff 48%, #ffffff 100%); color: #173a5e; font: 14px/1.8 -apple-system, \"Segoe UI\", \"Microsoft YaHei\", sans-serif; text-align: center; transition: opacity .35s; }\n#cqb-boot.hidden { opacity: 0; pointer-events: none; }\n#cqb-boot h1 { letter-spacing: .3em; color: #2f7fd1; font-weight: 600; }\n#cqb-boot .boot-tip { color: #6e8fae; font-size: 12px; }\n#cqb-boot .err { color: #d9525f; max-width: 620px; }\n\n/* =========================================================================\n * V0.2 浅蓝白主界面（菜单层）\n * -------------------------------------------------------------------------\n * 只作用于 .cqb-light 容器：开始界面 / 帮助 / 结算 / 商店 / 设置。\n * 战斗 HUD（准星、血量、弹药、技能栏、小地图、计分栏）保持深色，\n * 保证在暗色 3D 场景里的可读性。装饰只有三处：淡蓝网格、顶部渐变细线、\n * 卡片对角细角标 —— 保持简洁。\n * ========================================================================= */\n.cqb-light {\n  --cqb-fg: #173a5e;\n  --cqb-dim: #6e8fae;\n  --cqb-line: #cfe3f6;\n  --cqb-line2: #b9d6ee;\n  --cqb-accent: #2f7fd1;\n  --cqb-panel: rgba(255, 255, 255, .9);\n  --cqb-yellow: #c67c12;\n  --cqb-green: #1c9c76;\n  --cqb-red: #d9525f;\n  color: var(--cqb-fg);\n}\n\n/* 开始界面：浅蓝渐变 + 淡光晕 + 极淡网格 */\n#cqb-overlay.start.cqb-light {\n  background:\n    radial-gradient(circle at 16% 10%, rgba(99, 179, 237, .20), transparent 42%),\n    radial-gradient(circle at 86% 86%, rgba(47, 127, 209, .14), transparent 46%),\n    linear-gradient(165deg, #eaf4ff 0%, #f6fbff 48%, #ffffff 100%);\n  backdrop-filter: none;\n}\n#cqb-overlay.start.cqb-light::before {\n  content: ''; position: absolute; inset: 0; pointer-events: none; z-index: 0;\n  background-image:\n    linear-gradient(rgba(47, 127, 209, .055) 1px, transparent 1px),\n    linear-gradient(90deg, rgba(47, 127, 209, .055) 1px, transparent 1px);\n  background-size: 36px 36px;\n  -webkit-mask-image: linear-gradient(to bottom, rgba(0,0,0,.65), transparent 82%);\n  mask-image: linear-gradient(to bottom, rgba(0,0,0,.65), transparent 82%);\n}\n#cqb-overlay.start.cqb-light::after {\n  content: ''; position: absolute; top: 0; left: 0; right: 0; height: 3px; z-index: 0;\n  background: linear-gradient(90deg, #2f7fd1, #7cc0f0 55%, transparent);\n}\n#cqb-overlay.cqb-light:not(.start) { background: rgba(233, 244, 255, .88); backdrop-filter: blur(6px); }\n#cqb-shop.cqb-light { background: rgba(233, 244, 255, .88); backdrop-filter: blur(6px); }\n#cqb-settings.cqb-light { background: rgba(233, 244, 255, .88); backdrop-filter: blur(6px); }\n\n.cqb-light .card2, .cqb-light .box, .cqb-light .pbox {\n  position: relative; z-index: 1;\n  background: rgba(255, 255, 255, .92);\n  border: 1px solid #cfe3f6;\n  box-shadow: 0 18px 50px -24px rgba(31, 94, 158, .42);\n  color: #173a5e;\n}\n/* 卡片对角细角标（唯一的几何装饰，用普通元素保证渲染稳定） */\n#cqb-overlay.start.cqb-light .cdec {\n  position: absolute; width: 20px; height: 20px; display: block; pointer-events: none;\n}\n#cqb-overlay.start.cqb-light .cdec.tl {\n  top: -1px; left: -1px; border-top-left-radius: 14px;\n  background:\n    linear-gradient(#8ec2ec, #8ec2ec) left top / 2px 100% no-repeat,\n    linear-gradient(#8ec2ec, #8ec2ec) left top / 100% 2px no-repeat;\n}\n#cqb-overlay.start.cqb-light .cdec.br {\n  bottom: -1px; right: -1px; border-bottom-right-radius: 14px;\n  background:\n    linear-gradient(#8ec2ec, #8ec2ec) right bottom / 2px 100% no-repeat,\n    linear-gradient(#8ec2ec, #8ec2ec) right bottom / 100% 2px no-repeat;\n}\n/* 标题与副标题 */\n#cqb-overlay.start.cqb-light h1.cqb-title {\n  background: linear-gradient(90deg, #2f7fd1, #4f9ee0, #7cc4ec);\n  -webkit-background-clip: text; background-clip: text; color: transparent;\n}\n#cqb-overlay.start.cqb-light .cqb-ver { -webkit-text-fill-color: #5b8bb5; color: #5b8bb5; }\n#cqb-overlay.start.cqb-light .cqb-sub::after {\n  content: ''; display: block; width: 120px; height: 2px; margin: 10px auto 0;\n  background: linear-gradient(90deg, transparent, #8ec2ec, transparent);\n}\n.cqb-light .cqb-sub, .cqb-light .hero-en, .cqb-light .sub2, .cqb-light p { color: #6e8fae; }\n.cqb-light h1, .cqb-light h2, .cqb-light .hero-name, .cqb-light .hd-name, .cqb-light .card .n { color: #173a5e; }\n.cqb-light .set-title { color: #6e8fae; border-top-color: #dcebf8; }\n.cqb-light .goal { color: #c67c12; }\n.cqb-light .hero-detail { border-top-color: #dcebf8; }\n.cqb-light .hero-desc { color: #6e8fae; }\n/* 英雄卡片 */\n.cqb-light .hero-card { background: #fff; border-color: #cfe3f6; color: #173a5e; }\n.cqb-light .hero-card:hover { border-color: #7fb8e8; background: #f8fcff; }\n.cqb-light .hero-card.selected {\n  background: #f0f8ff; border-color: #2f7fd1;\n  box-shadow: 0 0 0 1px #2f7fd1 inset, 0 12px 28px -18px rgba(47,127,209,.8);\n}\n.cqb-light .hero-glyph { color: #2f7fd1; text-shadow: 0 0 16px rgba(47,127,209,.28); }\n.cqb-light .hd-row { background: #f5faff; border-color: #dcebf8; }\n.cqb-light .hd-row b { color: #2f7fd1; }\n.cqb-light .hd-row .hd-tag { background: #e3f1ff; color: #2f7fd1; }\n.cqb-light .hd-row p { color: #6e8fae; }\n/* 键帽 / 按钮 */\n.cqb-light kbd { background: #fff; border-color: #cfe3f6; color: #2a5c8a; }\n.cqb-light .btn { background: #fff; border-color: #cfe3f6; color: #2a5c8a; }\n.cqb-light .btn:hover { background: #f0f8ff; border-color: #7fb8e8; }\n.cqb-light button.cqb-main-btn, .cqb-light .btn.primary {\n  background: linear-gradient(135deg, #3d8fe0, #63b3ed); color: #fff;\n  box-shadow: 0 10px 28px -12px rgba(47, 127, 209, .7);\n}\n.cqb-light button.cqb-main-btn:hover { box-shadow: 0 14px 32px -12px rgba(47, 127, 209, .85); }\n.cqb-light .cqb-corner { background: rgba(255,255,255,.86); border-color: #cfe3f6; color: #4a7ba6; }\n.cqb-light .cqb-corner:hover { background: #f0f8ff; border-color: #7fb8e8; }\n/* 版本记录 */\n.cqb-light .cv { background: #dbeafd; color: #1f5f9e; }\n.cqb-light details.cqb-log { border-top-color: #dcebf8; color: #6e8fae; }\n.cqb-light details.cqb-log summary { color: #2f7fd1; }\n.cqb-light details.cqb-log ul.cv-sub li { color: #6e8fae; }\n/* 设置面板 / 商店 */\n.cqb-light .setting-row { background: #f5faff; border-color: #dcebf8; }\n.cqb-light .setting-row label, .cqb-light .setting-row .val { color: #2a5c8a; }\n.cqb-light .setting-row .val { background: #fff; }\n.cqb-light .setting-row input[type=range] { background: #dcebf8; }\n.cqb-light .keycap { background: #fff; border-color: #cfe3f6; color: #2a5c8a; }\n.cqb-light .keycap:hover { background: #f0f8ff; border-color: #2f7fd1; }\n.cqb-light .toggle { background: #dcebf8; }\n.cqb-light .toggle.on { background: #2f7fd1; }\n.cqb-light .tip { color: #6e8fae; }\n.cqb-light h2 { color: #173a5e; }\n.cqb-light .sub { color: #6e8fae; }\n.cqb-light h3 { color: #6e8fae; border-top-color: #dcebf8; }\n.cqb-light .card { background: #fff; border-color: #dcebf8; }\n.cqb-light .card .d { color: #6e8fae; }\n.cqb-light .card .price { color: #c67c12; }\n.cqb-light .card button { background: #f0f8ff; border-color: #cfe3f6; color: #2a5c8a; }\n.cqb-light .card button:hover:not(:disabled) { background: #e3f1ff; border-color: #7fb8e8; }\n\n/* 原主题里带 id 的硬编码深色规则特异性更高，这里用同等级选择器补齐 */\n#cqb-shop.cqb-light .box,\n#cqb-settings.cqb-light .pbox,\n#cqb-overlay.cqb-light .card2 {\n  background: rgba(255, 255, 255, .94);\n  border-color: #cfe3f6;\n  box-shadow: 0 18px 50px -24px rgba(31, 94, 158, .42);\n}\n#cqb-settings.cqb-light .sub2,\n#cqb-settings.cqb-light .tip { color: #6e8fae; }\n#cqb-settings.cqb-light .toggle { background: #dcebf8; }\n#cqb-settings.cqb-light .toggle::after { background: #8aa9c6; }\n#cqb-settings.cqb-light .toggle.on { background: #2f7fd1; }\n#cqb-settings.cqb-light .toggle.on::after { background: #fff; }\n#cqb-shop.cqb-light .card button { background: #f0f8ff; border-color: #cfe3f6; color: #2a5c8a; }\n#cqb-shop.cqb-light .card button:hover:not(:disabled) { background: #e3f1ff; border-color: #7fb8e8; }\n#cqb-shop.cqb-light h2, #cqb-settings.cqb-light h2 { color: #173a5e; }\n#cqb-settings.cqb-light .setting-row .val { background: #fff; color: #2a5c8a; }\n\n/* =========================================================================\n * V0.4 主界面：模式选择 / 人机强度选择（浅色主题内）\n * ========================================================================= */\n.cqb-modes { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; margin: 4px 0 10px; }\n.cqb-light .mode-card {\n  width: 232px; display: flex; flex-direction: column; align-items: flex-start; gap: 3px;\n  padding: 12px 14px; background: #fff; border: 1px solid #cfe3f6; border-radius: 12px;\n  color: #173a5e; text-align: left;\n}\n.cqb-light .mode-card:hover { border-color: #7fb8e8; background: #f8fcff; transform: translateY(-2px); }\n.cqb-light .mode-card.selected {\n  background: #f0f8ff; border-color: #2f7fd1;\n  box-shadow: 0 0 0 1px #2f7fd1 inset, 0 12px 28px -18px rgba(47, 127, 209, .8);\n}\n.mode-glyph { font-size: 22px; line-height: 1.1; color: #2f7fd1; }\n.mode-name { font-size: 14px; font-weight: 600; letter-spacing: .06em; }\n.mode-en { font: 10px \"SF Mono\", Consolas, monospace; color: #6e8fae; letter-spacing: .1em; }\n.mode-desc { font-size: 10.5px; line-height: 1.5; color: #6e8fae; margin-top: 4px; }\n.cqb-diffs { display: flex; gap: 8px; flex-wrap: wrap; justify-content: center; margin: 2px 0 10px; }\n.cqb-light .diff-card {\n  min-width: 120px; display: flex; flex-direction: column; gap: 2px; padding: 8px 12px;\n  background: #fff; border: 1px solid #cfe3f6; border-radius: 9px;\n  color: #2a5c8a; text-align: left;\n}\n.cqb-light .diff-card:hover { border-color: #7fb8e8; background: #f0f8ff; }\n.cqb-light .diff-card.selected { background: #e3f1ff; border-color: #2f7fd1; color: #173a5e; }\n.cqb-light .diff-card b { font-size: 12px; }\n.cqb-light .diff-card span { font-size: 10px; line-height: 1.4; color: #6e8fae; }\n\n/* V0.5：武器图鉴入口按钮（浅色主题，与主菜单统一） */\n.cqb-light .enc-btn {\n  display: block; width: 100%; margin: 12px 0 2px; padding: 11px 16px;\n  border-radius: 11px; border: 1px solid #cfe3f6; background: #fff;\n  color: #173a5e; font-size: 14px; font-weight: 600; letter-spacing: .04em;\n  cursor: pointer; transition: .15s;\n}\n.cqb-light .enc-btn:hover { background: #eaf3fd; border-color: #2f7fd1; transform: translateY(-1px); }\n.cqb-light .enc-btn:active { transform: translateY(0); }\n\n\n/* =========================================================================\n * V0.8 — 3v3 装备选择面板（#cqb-loadout，独立于 #cqb-overlay）\n * ========================================================================= */\n#cqb-loadout {\n  position: absolute; inset: 0; z-index: 34;   /* 低于 #cqb-settings 的 35，保证设置能盖住面板 */\n  display: flex; align-items: center; justify-content: center;\n  background: rgba(4, 10, 18, .82); backdrop-filter: blur(7px);\n  pointer-events: auto;\n}\n#cqb-loadout.hide { display: none !important; }\n#cqb-loadout .lo-box {\n  width: min(1080px, 96vw); max-height: 90vh; overflow: auto;\n  background: #f7fbff; border: 1px solid #cfe3f6; border-radius: 16px;\n  padding: 22px 26px 18px; box-shadow: 0 30px 80px -24px rgba(9, 30, 52, .55);\n  color: #173a5e;\n}\n#cqb-loadout .lo-box h1 {\n  margin: 0 0 2px; font-size: 21px; letter-spacing: .18em; color: #173a5e; font-weight: 700;\n}\n#cqb-loadout .lo-sub { margin: 0 0 16px; font-size: 11.5px; color: #6e8fae; }\n#cqb-loadout .lo-cols { display: grid; grid-template-columns: 1.15fr .85fr; gap: 20px; }\n#cqb-loadout .lo-col h2 {\n  font-size: 11px; letter-spacing: .16em; color: #2f7fd1; font-weight: 700;\n  margin: 0 0 9px; padding-bottom: 7px; border-bottom: 1px solid #dcebf8;\n}\n#cqb-loadout .lo-col h2:not(:first-child) { margin-top: 16px; }\n#cqb-loadout .lo-hint { font-size: 9.5px; letter-spacing: 0; color: #93aec6; font-weight: 400; }\n#cqb-loadout .lo-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; }\n#cqb-loadout .lo-grid.tight { grid-template-columns: repeat(auto-fill, minmax(128px, 1fr)); }\n#cqb-loadout .lo-card {\n  display: flex; flex-direction: column; align-items: flex-start; gap: 2px;\n  padding: 10px 12px; text-align: left; cursor: pointer;\n  background: #fff; border: 1px solid #cfe3f6; border-radius: 10px;\n  color: #2a5c8a; transition: .15s;\n}\n#cqb-loadout .lo-card:hover { border-color: #7fb8e8; background: #f4faff; transform: translateY(-1px); }\n#cqb-loadout .lo-card.on {\n  border-color: #2f7fd1; background: #e8f3ff;\n  box-shadow: inset 0 0 0 1px #2f7fd1, 0 6px 18px -10px rgba(47, 127, 209, .9);\n}\n#cqb-loadout .lo-glyph { font-size: 15px; line-height: 1; color: #2f7fd1; }\n#cqb-loadout .lo-name { font-size: 12.5px; font-weight: 600; color: #173a5e; }\n#cqb-loadout .lo-desc { font-size: 10px; line-height: 1.45; color: #6e8fae; }\n#cqb-loadout .lo-foot {\n  display: flex; align-items: center; gap: 10px;\n  margin-top: 18px; padding-top: 14px; border-top: 1px solid #dcebf8;\n}\n#cqb-loadout .lo-cur {\n  flex: 1; font: 11.5px \"SF Mono\", Consolas, monospace; color: #2f7fd1; letter-spacing: .02em;\n}\n#cqb-loadout .btn {\n  background: #fff; border: 1px solid #cfe3f6; color: #2a5c8a;\n  padding: 9px 18px; border-radius: 9px; font-size: 12.5px; cursor: pointer; transition: .15s;\n}\n#cqb-loadout .btn:hover { background: #f0f8ff; border-color: #7fb8e8; }\n#cqb-loadout .btn.primary {\n  background: linear-gradient(135deg, #3b6df0, #2f7fd1); border: none; color: #fff;\n  font-weight: 600; box-shadow: 0 8px 22px -10px rgba(47, 127, 209, .95);\n}\n#cqb-loadout .btn.primary:hover { filter: brightness(1.08); transform: translateY(-1px); }\n@media (max-width: 760px) {\n  #cqb-loadout .lo-cols { grid-template-columns: 1fr; }\n}\n\n\n/* =========================================================================\n * V0.9 — 战术装备条（#cqb-tac）+ 设置面板「退出对局」按钮\n * ========================================================================= */\n#cqb-tac {\n  position: absolute; left: 18px; bottom: 150px; z-index: 12;\n  display: flex; gap: 8px; align-items: center;\n  font-size: 12px; color: #cfd9e6; pointer-events: none;\n  font-family: -apple-system, \"Segoe UI\", \"Microsoft YaHei\", sans-serif;\n  transition: opacity .18s;\n}\n#cqb-tac.hide { opacity: 0; }\n#cqb-tac .tac-item {\n  display: flex; align-items: center; gap: 5px;\n  padding: 4px 8px; border-radius: 8px;\n  background: rgba(10, 16, 24, .62); border: 1px solid rgba(120, 150, 190, .28);\n}\n#cqb-tac .tac-item.empty { opacity: .38; }\n#cqb-tac .tac-item i { font-style: normal; color: #8fb6ff; font-weight: 700; }\n#cqb-tac .tac-key kbd {\n  display: inline-block; min-width: 16px; padding: 1px 4px; border-radius: 4px;\n  background: rgba(140, 170, 210, .18); border: 1px solid rgba(150, 180, 220, .4);\n  font: 600 11px/1.3 -apple-system, \"Segoe UI\", sans-serif; color: #d8e6ff;\n}\n#cqb-settings .btn.danger {\n  background: rgba(255, 92, 110, .12); border-color: rgba(255, 110, 128, .5); color: #ff9aa6;\n}\n#cqb-settings .btn.danger:hover { background: rgba(255, 92, 110, .22); border-color: #ff7d8c; }\n.cqb-light #cqb-settings .btn.danger { background: #fff5f6; border-color: #ffc3cb; color: #c62d3d; }\n.cqb-light #cqb-settings .btn.danger:hover { background: #ffecef; border-color: #ff8f9d; }\n/* 设置面板顶部按钮行（v0.9：退出对局放到最显眼处，不用滚到底） */\n#cqb-settings .row2.top { margin: 6px 0 14px; }\n\n/* =========================================================================\n * V1.0 — 光学准镜（#cqb-scope）\n * 圆形视场：圆外纯黑（box-shadow 扩散铺满）+ 镜筒内壁暗角 + 镜片色散，\n * 分划板裁进圆内，缩放用 SVG 所以不糊。\n * ========================================================================= */\n#cqb-scope {\n  position: absolute; inset: 0; z-index: 9; pointer-events: none; opacity: 0;\n}\n#cqb-scope.hide { display: none; }\n#cqb-scope .sc-hole {\n  position: absolute; left: 50%; top: 50%; width: var(--sc-d, 64vmin); height: var(--sc-d, 64vmin);\n  transform: translate(-50%, -50%); border-radius: 50%;\n  box-shadow: 0 0 0 100vmax #000,\n              inset 0 0 3.2vmin 1.1vmin rgba(0, 0, 0, .96),\n              inset 0 0 .35vmin rgba(255, 255, 255, .14);\n}\n#cqb-scope .sc-glass {\n  position: absolute; left: 50%; top: 50%; width: calc(var(--sc-d, 64vmin) - 1vmin); height: calc(var(--sc-d, 64vmin) - 1vmin);\n  transform: translate(-50%, -50%); border-radius: 50%;\n  box-shadow: inset 0 0 6vmin rgba(70, 140, 220, .16),\n              inset 0 0 1.6vmin rgba(255, 90, 120, .10);\n  background: radial-gradient(circle at 38% 30%, rgba(255, 255, 255, .055), rgba(255, 255, 255, 0) 44%);\n}\n#cqb-scope .sc-reticle {\n  position: absolute; left: 50%; top: 50%; width: var(--sc-d, 64vmin); height: var(--sc-d, 64vmin);\n  transform: translate(-50%, -50%);\n  clip-path: circle(50% at 50% 50%);\n  filter: drop-shadow(0 0 .1vmin rgba(255, 255, 255, .55));\n}\n#cqb-scope .sc-info {\n  position: absolute; left: 50%; top: calc(50% + 21.5vmin); transform: translateX(-50%);\n  display: flex; align-items: baseline; gap: .8vmin;\n  color: #dfe8f2; letter-spacing: .16em; text-shadow: 0 0 .4vmin #000;\n  font: 600 12px/1 -apple-system, \"Segoe UI\", \"Microsoft YaHei\", sans-serif;\n}\n#cqb-scope .sc-zoom { font-size: 15px; color: #f0f6ff; }\n#cqb-scope .sc-name { opacity: .72; font-size: 11px; }\n#cqb-scope .sc-flash {\n  position: absolute; left: 50%; top: 50%; width: var(--sc-d, 64vmin); height: var(--sc-d, 64vmin);\n  transform: translate(-50%, -50%); border-radius: 50%; opacity: 0;\n  background: radial-gradient(circle, rgba(255, 255, 255, .92), rgba(255, 255, 255, .18) 58%, rgba(255, 255, 255, 0) 74%);\n}\n\n/* v1.0 打磨：镜片内壁压暗、镜圈细亮边、分划板加白描边提高可读性 */\n#cqb-scope .sc-glass {\n  box-shadow: inset 0 0 6vmin rgba(70, 140, 220, .14),\n              inset 0 0 2.2vmin rgba(255, 90, 120, .09),\n              inset 0 0 9vmin rgba(0, 0, 0, .45) !important;\n  background: radial-gradient(circle at 38% 30%, rgba(255, 255, 255, .028), rgba(255, 255, 255, 0) 46%) !important;\n}\n#cqb-scope .sc-glass::after {\n  content: ''; position: absolute; inset: 1.6%; border-radius: 50%;\n  border: .22vmin solid rgba(206, 228, 255, .12);\n  box-shadow: inset 0 0 .8vmin rgba(0, 0, 0, .6);\n}\n#cqb-scope .sc-reticle { filter: drop-shadow(0 0 .18vmin rgba(255, 255, 255, .85)) !important; }";

    /* 模块只定义一次，避免重复绑定全局输入事件 */
    if (!window.CQB || !window.CQB._modulesLoaded) {

/* ===== 模块：js/01-core.js ===== */
/* =========================================================================
 * 01-core.js — 配置表 / 上下文 / 事件总线 / 系统注册表 / 物理与音频基础设施
 * -------------------------------------------------------------------------
 * 设计来源：
 *  - VR OI：模块文件名即模块名、常量前缀分组、几何与碰撞同源、DOM HUD、
 *          realDt 钳制、共享材质缓存、加载失败要有兜底提示。
 *  - binRick/fps (ARCHITECTURE.md)：System 接口(init/fixedUpdate/update/
 *          lateUpdate/dispose) + 有序注册表 + EventBus + 缺模块可降级 +
 *          固定步长累加器 + 边沿触发输入在 endFrame 清除 + 全程序化音频。
 * 改进：所有子系统收敛到单一 CQB.ctx 上下文，模块只通过 CQB.XXX 暴露接口，
 *      不再像 VR OI 那样散落隐式全局；用 IIFE 保证拼接进 Playground 不冲突。
 * ========================================================================= */
(function (root) {
  'use strict';
  var CQB = root.CQB || (root.CQB = {});

  /* ------------------------------- 配置表 ------------------------------- */
  CQB.CFG = {
    /* 版本号唯一来源：主界面徽标 / 版本记录标题 / Playground 标题 / 打包文件名都读它 */
    version: '1.4',
    fixedHz: 60,
    physics: { gravity: -20, step: 1 / 60, maxSubSteps: 4 },

    player: {
      eyeStand: 1.62, eyeCrouch: 1.02, bodyCenter: 0.87,
      radius: 0.32, halfHeight: 0.55,
      speed: 4.7, sprintMul: 1.55, crouchMul: 0.52,
      accel: 16, jump: 6.0, mouseSens: 0.0022, maxPitch: 1.45,
      hp: 100, armorMax: 50, stepInterval: 0.42,
      /* V0.4 滑铲：疾跑中按蹲触发，初速更高、随后衰减，结束回蹲/站起 */
      slideSpeed: 9.2, slideTime: 0.62, slideCd: 1.1, slideEye: 0.72
    },

    round: { buyTime: 16, liveTime: 100, endTime: 5, botCount: 4, maxRounds: 13 },

    economy: {
      start: 800, win: 3000, lose: 1900, lossBonus: 500, maxLossBonus: 1500,
      kill: 200, capture: 300, maxMoney: 9000
    },

    /* 身体部位伤害：y 为相对脚部的高度（米）。side:true 表示该区域需
     * 横向偏移判定为四肢（arm/leg）。命中倍率由每把武器 CFG.weapons[*].parts 提供。 */
    bodyParts: {
      head:    { label: '头部', color: '#ff5f6d', min: 1.55, max: 2.10, side: false },
      neck:    { label: '颈部', color: '#ff9d5c', min: 1.38, max: 1.55, side: false },
      chest:   { label: '胸部', color: '#ffd166', min: 1.10, max: 1.38, side: false },
      stomach: { label: '腹部', color: '#8ad17a', min: 0.82, max: 1.10, side: false },
      arm:     { label: '手臂', color: '#5bc0de', min: 0.85, max: 1.45, side: true,  dx: 0.30 },
      leg:     { label: '腿部', color: '#7a8cff', min: 0.15, max: 0.95, side: true,  dx: 0.26 },
      foot:    { label: '脚部', color: '#b08cff', min: 0.00, max: 0.20, side: false }
    },

    /* 命中判定统一走 Rapier castRay；伤害/射速/弹匣只影响战斗手感。
     * 每把武器新增 parts（七部位倍率）与 type；headMul 字段保留作兜底但不再使用。
     * operator 单发栓动狙：dmg 165 × 上半身倍率 ≥ 100（一枪死）。 */
    weapons: {
      classic: { name: 'CLASSIC 制式手枪', price: 0,    dmg: 26,  headMul: 2.2, rpm: 400, mag: 12,  reserve: 36,  auto: false, spread: 0.012, reload: 1.35, range: 60,  recoil: 0.012, type: 'pistol',     parts: { head: 2.2, neck: 1.4,  chest: 1.0, stomach: 1.0, arm: 0.90, leg: 0.85, foot: 0.70 } },
      ghost:   { name: 'GHOST 消音手枪',   price: 500,  dmg: 30,  headMul: 3.0, rpm: 340, mag: 15,  reserve: 45,  auto: false, spread: 0.006, reload: 1.5,  range: 70,  recoil: 0.010, type: 'pistol',     parts: { head: 3.0, neck: 1.5,  chest: 1.0, stomach: 1.0, arm: 0.90, leg: 0.85, foot: 0.70 } },
      spectre: { name: 'SPECTRE 冲锋枪',   price: 1600, dmg: 22,  headMul: 1.8, rpm: 820, mag: 30,  reserve: 90,  auto: true,  spread: 0.024, reload: 2.0,  range: 45,  recoil: 0.008, type: 'smg',        parts: { head: 1.8, neck: 1.35, chest: 1.0, stomach: 1.0, arm: 0.88, leg: 0.85, foot: 0.70 } },
      vandal:  { name: 'VANDAL 突击步枪',  price: 2900, dmg: 40,  headMul: 2.5, rpm: 580, mag: 25,  reserve: 75,  auto: true,  spread: 0.011, reload: 2.3,  range: 90,  recoil: 0.014, type: 'ar',         parts: { head: 2.5, neck: 1.4,  chest: 1.0, stomach: 1.0, arm: 0.90, leg: 0.85, foot: 0.70 } },
      operator:{ name: 'OPERATOR 狙击枪',  price: 4700, dmg: 165, headMul: 2.0, rpm: 55,  mag: 5,   reserve: 20,  auto: false, spread: 0.002, reload: 3.2,  range: 140, recoil: 0.045, type: 'sniper',     zoom: 6, parts: { head: 2.0, neck: 1.5,  chest: 1.0, stomach: 1.0, arm: 0.90, leg: 0.85, foot: 0.70 } },
      shotgun: { name: 'SHOTGUN 霰弹枪',   price: 1400, dmg: 22,  headMul: 1.5, rpm: 70,  mag: 7,   reserve: 28,  auto: false, spread: 0.030, reload: 2.2,  range: 25,  recoil: 0.030, type: 'shotgun',    parts: { head: 1.5, neck: 1.3,  chest: 1.0, stomach: 1.0, arm: 0.95, leg: 0.95, foot: 0.80 } },
      lmg:     { name: 'LMG 轻机枪',       price: 3200, dmg: 28,  headMul: 2.2, rpm: 600, mag: 100, reserve: 200, auto: true,  spread: 0.020, reload: 4.5,  range: 90,  recoil: 0.012, type: 'lmg',        parts: { head: 2.2, neck: 1.4,  chest: 1.0, stomach: 1.0, arm: 0.90, leg: 0.85, foot: 0.70 } },
      dmr:     { name: 'DMR 精确射手步枪', price: 2100, dmg: 48,  headMul: 2.6, rpm: 300, mag: 20,  reserve: 60,  auto: false, spread: 0.008, reload: 2.4,  range: 90,  recoil: 0.020, type: 'dmr',        zoom: 3, parts: { head: 2.6, neck: 1.4,  chest: 1.0, stomach: 1.0, arm: 0.90, leg: 0.85, foot: 0.70 } },
      autosniper:{ name: 'AUTO-SNIPER 连发狙', price: 2600, dmg: 58, headMul: 2.5, rpm: 240, mag: 10, reserve: 30, auto: true,  spread: 0.010, reload: 3.0, range: 120, recoil: 0.030, type: 'autosniper', zoom: 4, parts: { head: 2.5, neck: 1.5,  chest: 1.0, stomach: 1.0, arm: 0.90, leg: 0.85, foot: 0.70 } }
    },

    /* 技能配置已迁移到 06a-heroes.js（英雄各自 3 技能），这里不再放全局技能表 */

    bot: {
      hp: 100, speed: 2.45, fireInterval: 1.25, damage: 13,
      accuracy: 0.62, viewRange: 36, reaction: 0.42,
      eye: 1.55, headTop: 1.78, radius: 0.34
    },

    capture: { radius: 3.2, time: 12, center: { x: 0, z: 0 } },
    audio: { maxDist: 34, master: 0.55 },
    /* V0.6 HUD 开关（设置面板可切） */
    hud: { minimap: true, audioviz: true },

    /* 本地优先 vendor（断网可跑），Playground 自动跳过第一条改走 CDN */
    rapierSources: [
      './vendor/rapier.mjs',
      'https://unpkg.com/@dimforge/rapier3d-compat@0.21.0/dist/rapier.mjs',
      'https://fastly.jsdelivr.net/npm/@dimforge/rapier3d-compat@0.21.0/dist/rapier.mjs',
      'https://cdn.jsdelivr.net/npm/@dimforge/rapier3d-compat@0.21.0/dist/rapier.mjs',
      'https://esm.sh/@dimforge/rapier3d-compat@0.21.0'
    ],
    loadersUrl: 'https://cdn.babylonjs.com/loaders/babylonjs.loaders.min.js'
  };

  /* ------------------------------ 通用工具 ------------------------------ */
  CQB.Util = {
    clamp: function (v, a, b) { return v < a ? a : (v > b ? b : v); },
    lerp: function (a, b, t) { return a + (b - a) * t; },
    rand: function (a, b) { return a + Math.random() * (b - a); },
    randInt: function (a, b) { return Math.floor(a + Math.random() * (b - a + 1)); },
    dist: function (a, b) { return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); },
    dist2D: function (a, b) { return Math.hypot(a.x - b.x, a.z - b.z); },
    v3: function (x, y, z) { return new BABYLON.Vector3(x || 0, y || 0, z || 0); },
    now: function () { return performance.now() * 0.001; },
    fmtTime: function (t) {
      t = Math.max(0, Math.ceil(t));
      return ('0' + Math.floor(t / 60)).slice(-2) + ':' + ('0' + (t % 60)).slice(-2);
    },
    /* 共享材质缓存：白盒阶段只用 StandardMaterial，零贴图零光照烘培 */
    mat: function (ctx, hex, opts) {
      var key = hex + '|' + JSON.stringify(opts || {});
      ctx.matCache = ctx.matCache || {};
      if (ctx.matCache[key]) return ctx.matCache[key];
      var m = new BABYLON.StandardMaterial('m' + Object.keys(ctx.matCache).length, ctx.scene);
      m.diffuseColor = BABYLON.Color3.FromHexString(hex);
      m.specularColor = new BABYLON.Color3(0.03, 0.03, 0.03);
      m.ambientColor = BABYLON.Color3.FromHexString(hex).scale(0.35);
      if (opts && opts.alpha !== undefined) m.alpha = opts.alpha;
      if (opts && opts.emissive) m.emissiveColor = BABYLON.Color3.FromHexString(opts.emissive);
      if (opts && opts.backFaceCulling === false) m.backFaceCulling = false;
      m.freeze();
      ctx.matCache[key] = m;
      return m;
    },
    /* 代码生成粒子贴图，无任何外部资源 */
    particleTexture: function (ctx) {
      if (ctx.tex && ctx.tex.particle) return ctx.tex.particle;
      var t = new BABYLON.DynamicTexture('cqb-particle', { width: 64, height: 64 }, ctx.scene, false);
      var g = t.getContext();
      var grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grd.addColorStop(0, 'rgba(255,255,255,1)');
      grd.addColorStop(0.45, 'rgba(255,255,255,.62)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
      t.update(); t.hasAlpha = true;
      ctx.tex = ctx.tex || {}; ctx.tex.particle = t;
      return t;
    },
    /* 线段与球是否相交：用于烟雾阻挡视线 / 球形技能范围 */
    segSphere: function (a, b, c, r) {
      var dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      var fx = a.x - c.x, fy = a.y - c.y, fz = a.z - c.z;
      var A = dx * dx + dy * dy + dz * dz;
      if (A < 1e-8) return (fx * fx + fy * fy + fz * fz) <= r * r;
      var B = 2 * (fx * dx + fy * dy + fz * dz);
      var C = fx * fx + fy * fy + fz * fz - r * r;
      var disc = B * B - 4 * A * C;
      if (disc < 0) return false;
      disc = Math.sqrt(disc);
      var t1 = (-B - disc) / (2 * A), t2 = (-B + disc) / (2 * A);
      return (t1 >= 0 && t1 <= 1) || (t2 >= 0 && t2 <= 1) || (t1 < 0 && t2 > 1);
    }
  };

  /* ---------------------------- 事件总线 ---------------------------- */
  CQB.Bus = {
    make: function () { this.map = {}; return this; },
    on: function (type, fn) { (this.map[type] || (this.map[type] = [])).push(fn); return this; },
    off: function (type, fn) {
      var a = this.map[type]; if (!a) return this;
      var i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); return this;
    },
    emit: function (type, payload) {
      var a = this.map[type]; if (!a) return;
      for (var i = 0; i < a.length; i++) {
        try { a[i](payload); } catch (e) { console.warn('[CQB bus]', type, e); }
      }
    }
  };

  /* --------------------- 单一上下文 + 有序系统表 --------------------- */
  CQB.makeCtx = function (engine, canvas, scene) {
    var bus = Object.create(CQB.Bus).make();
    return {
      engine: engine, canvas: canvas, scene: scene || null, camera: null,
      RAPIER: null, world: null,
      ready: false, time: 0, frame: 0, acc: 0,
      /* handle -> {kind,ref,mesh,tag}：碰撞体与视觉的唯一映射表 */
      colliders: new Map(),
      map: null, player: null, combat: null, skills: null, economy: null, ui: null,
      bus: bus, systems: [],
      input: {
        down: Object.create(null), pressed: Object.create(null),
        released: Object.create(null),
        lookX: 0, lookY: 0, fire: false, ads: false,
        locked: false, dragging: false
      },
      state: {
        phase: 'loading', phaseT: 0, round: 1,
        scoreAtk: 0, scoreDef: 0, lossStreak: 0,
        money: CQB.CFG.economy.start, hp: CQB.CFG.player.hp, armor: 0,
        weapon: 'classic', mag: 0, reserve: 0, reloading: 0,
        hero: 'recon', ultKills: 0, kills: 0, capture: 0, captured: false,
        charges: { skill_1: 2 },
        invisibleT: 0, ultSpeedMul: 1, ultFovMul: 1,
        /* V0.4 模式：training=原有回合训练，tdm=3v3 人机团队战 */
        mode: 'training', tdm: null, difficulty: 'normal', menuMode: 'training',
        sliding: 0, slideCd: 0, slideDir: { x: 0, z: 0 },
        buyOpen: false, overlay: true, muted: false, helpOpen: false,
        settingsOpen: false, showFps: false, fov: 1.15,
        lastRoundWin: null, lastReward: 0
      },
      matCache: {}, tex: {}, fx: [],
      smoke: [], marks: [], scans: [], bots: []
    };
  };
  CQB.ctx = null;

  /* 系统注册表：order 升序；缺失/报错的系统只警告，不拖垮整局（降级不崩溃） */
  CQB.register = function (ctx, name, order, sys) {
    sys.name = name; sys.order = order;
    ctx.systems.push(sys);
    ctx.systems.sort(function (a, b) { return a.order - b.order; });
    return sys;
  };
  /* 统一签名 hook(dt, ctx)，避免模块里的第二个参数拿到 undefined */
  CQB.callHook = function (ctx, hook, a) {
    var list = ctx.systems;
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      if (typeof s[hook] === 'function') {
        try { s[hook](a, ctx); } catch (e) { console.error('[CQB ' + s.name + '.' + hook + ']', e); }
      }
    }
  };

  /* ------------------------- 依赖加载（带兜底） ------------------------- */
  CQB.isPlayground = function () { return /playground\.babylonjs\.com/.test(root.location.hostname); };

  CQB.loadRapier = async function (ctx) {
    /* 本地版 / Playground 本地验证页：classic script 已把 RAPIER 挂到 window，
       file:// 下也能离线秒开，不必等 CDN 下载 4.3MB WASM。 */
    var G = root.RAPIER;
    if (G && typeof G.init === 'function' && G.World) {
      await G.init();
      ctx.RAPIER = G;
      console.log('[CQB] Rapier 来源：vendor/rapier.global.js（本地离线）');
      return G;
    }
    var list = CQB.CFG.rapierSources.slice();
    if (CQB.isPlayground()) list.shift(); // PG 上 ./vendor 必然 404，直接走 CDN
    var errors = [];
    for (var i = 0; i < list.length; i++) {
      /* 动态 import 的相对路径基准是「脚本所在目录」而不是页面，
         外部脚本 js/01-core.js 里写 ./vendor 会解析到 js/vendor。
         统一用 document.baseURI 解析，本地版与 Playground 版都正确。 */
      var url = new URL(list[i], document.baseURI).href;
      try {
        var mod = await import(/* webpackIgnore: true */ url);
        var R = mod.default || mod;
        if (R && typeof R.init === 'function' && R.World) {
          await R.init();
          ctx.RAPIER = R;
          console.log('[CQB] Rapier 来源：' + url);
          return R;
        }
        errors.push(url + ': 导出结构不符');
      } catch (e) { errors.push(url + ': ' + e.message); }
    }
    throw new Error('Rapier WASM 全部来源加载失败\n' + errors.join('\n'));
  };

  CQB.loadScript = function (url) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = url; s.onload = resolve;
      s.onerror = function () { reject(new Error('script 加载失败 ' + url)); };
      document.head.appendChild(s);
    });
  };

  CQB.ensureLoaders = async function (ctx) {
    var SL = BABYLON.SceneLoader;
    var hasGLB = SL && typeof SL.IsPluginForExtensionAvailable === 'function' && SL.IsPluginForExtensionAvailable('.glb');
    if (hasGLB || BABYLON.GLTFFileLoader) return;
    await CQB.loadScript(CQB.CFG.loadersUrl);
  };

  /* ---------------------------- 物理封装 ---------------------------- */
  CQB.Physics = {
    create: function (ctx) {
      var R = ctx.RAPIER;
      ctx.world = new R.World({ x: 0, y: CQB.CFG.physics.gravity, z: 0 });
      ctx.world.timestep = CQB.CFG.physics.step;
      /* 地面永远存在：GLB 地图即使没有地板也不会掉出世界（参考仓库的教训） */
      CQB.Physics.staticBox(ctx, {
        x: 0, y: -0.15, z: 0, hx: 80, hy: 0.15, hz: 60,
        kind: 'floor', tag: 'ground', visual: false
      });
    },

    /* 视觉与碰撞同源工厂（VR OI 的 solidWall 经验的 Rapier 版） */
    staticBox: function (ctx, o) {
      var R = ctx.RAPIER, desc = R.RigidBodyDesc.fixed().setTranslation(o.x, o.y, o.z);
      var body = ctx.world.createRigidBody(desc);
      var cd = R.ColliderDesc.cuboid(o.hx, o.hy, o.hz);
      if (o.friction !== undefined) cd.setFriction(o.friction);
      var col = ctx.world.createCollider(cd, body);
      var mesh = null;
      if (o.visual !== false && ctx.scene) {
        mesh = BABYLON.MeshBuilder.CreateBox('cqb-box', {
          width: o.hx * 2, height: o.hy * 2, depth: o.hz * 2
        }, ctx.scene);
        mesh.position.set(o.x, o.y, o.z);
        mesh.material = CQB.Util.mat(ctx, o.color || '#8a9498', o.matOpts);
        mesh.freezeWorldMatrix();
        mesh.isPickable = false;
      }
      CQB.Physics.register(ctx, col, { kind: o.kind || 'wall', tag: o.tag || '', mesh: mesh, body: body, ref: o.ref || null });
      return { body: body, collider: col, mesh: mesh };
    },

    /* GLB 专用：世界坐标点云凸包，失败自动退 trimesh / AABB
     * o.force = 'convexHull'(默认) | 'trimesh' | 'aabb' */
    staticHull: function (ctx, o) {
      var R = ctx.RAPIER, force = o.force || 'convexHull';
      var body = ctx.world.createRigidBody(R.RigidBodyDesc.fixed());
      var cd = null, used = force;
      if (force === 'aabb') {
        cd = R.ColliderDesc.cuboid(o.hx, o.hy, o.hz).setTranslation(o.cx, o.cy, o.cz);
      } else if (force === 'trimesh' && o.indices && o.indices.length) {
        cd = R.ColliderDesc.trimesh(o.points, o.indices); used = 'trimesh';
      } else {
        cd = R.ColliderDesc.convexHull(o.points); used = 'convexHull';
        if (!cd && o.indices && o.indices.length) {
          cd = R.ColliderDesc.trimesh(o.points, o.indices); used = 'trimesh';
        }
      }
      if (!cd) {
        cd = R.ColliderDesc.cuboid(o.hx, o.hy, o.hz).setTranslation(o.cx, o.cy, o.cz);
        used = 'aabb';
      }
      cd.setFriction(0.9);
      var col = ctx.world.createCollider(cd, body);
      CQB.Physics.register(ctx, col, {
        kind: o.kind || 'wall', tag: o.tag || 'glb', mesh: o.mesh || null,
        body: body, ref: null, shape: used
      });
      return { body: body, collider: col, shape: used };
    },

    register: function (ctx, col, meta) { meta.collider = col; ctx.colliders.set(col.handle, meta); return meta; },

    removeBody: function (ctx, body) {
      if (!body) return;
      var it = ctx.colliders.entries();
      for (var e = it.next(); !e.done; e = it.next()) {
        if (e.value[1].body === body) ctx.colliders.delete(e.value[0]);
      }
      try { ctx.world.removeRigidBody(body); } catch (e) { /* 已移除 */ }
    },

    /* 统一射线：返回最近命中 + 元数据。excludeBody 用于排除开枪者自己 */
    ray: function (ctx, origin, dir, maxToi, opts) {
      opts = opts || {};
      var R = ctx.RAPIER, len = Math.hypot(dir.x, dir.y, dir.z);
      if (len < 1e-6) return null;
      var d = { x: dir.x / len, y: dir.y / len, z: dir.z / len };
      var flags = R.QueryFilterFlags ? R.QueryFilterFlags.EXCLUDE_SENSORS : undefined;
      var pred = function (col) {
        var m = ctx.colliders.get(col.handle);
        if (opts.ignoreBots && m && (m.kind === 'bot' || m.kind === 'player')) return false;
        if (opts.predicate) return opts.predicate(m, col);
        return true;
      };
      var hit = ctx.world.castRay(
        new R.Ray({ x: origin.x, y: origin.y, z: origin.z }, d),
        maxToi, true, flags, undefined, undefined, opts.excludeBody || undefined, pred
      );
      if (!hit) return null;
      var toi = hit.timeOfImpact !== undefined ? hit.timeOfImpact : hit.toi;
      var meta = ctx.colliders.get(hit.collider.handle) || null;
      return {
        collider: hit.collider, meta: meta, kind: meta ? meta.kind : 'unknown',
        distance: toi, dir: d,
        point: { x: origin.x + d.x * toi, y: origin.y + d.y * toi, z: origin.z + d.z * toi }
      };
    },

    /* 带法线的射线：投掷物反弹用。普通命中仍走 ray()，互不干扰。 */
    rayNormal: function (ctx, origin, dir, maxToi, opts) {
      opts = opts || {};
      var R = ctx.RAPIER, len = Math.hypot(dir.x, dir.y, dir.z);
      if (len < 1e-6) return null;
      var d = { x: dir.x / len, y: dir.y / len, z: dir.z / len };
      var flags = R.QueryFilterFlags ? R.QueryFilterFlags.EXCLUDE_SENSORS : undefined;
      var pred = function (col) {
        var m = ctx.colliders.get(col.handle);
        if (opts.ignoreBots && m && (m.kind === 'bot' || m.kind === 'player')) return false;
        return true;
      };
      var ray = new R.Ray({ x: origin.x, y: origin.y, z: origin.z }, d);
      var hit = ctx.world.castRayAndGetNormal
        ? ctx.world.castRayAndGetNormal(ray, maxToi, true, flags, undefined, undefined, opts.excludeBody || undefined, pred)
        : ctx.world.castRay(ray, maxToi, true, flags, undefined, undefined, opts.excludeBody || undefined, pred);
      if (!hit) return null;
      var toi = hit.timeOfImpact !== undefined ? hit.timeOfImpact : hit.toi;
      return {
        collider: hit.collider,
        meta: ctx.colliders.get(hit.collider.handle) || null,
        distance: toi, dir: d,
        normal: hit.normal || { x: 0, y: 1, z: 0 },
        point: { x: origin.x + d.x * toi, y: origin.y + d.y * toi, z: origin.z + d.z * toi }
      };
    },

    /* 墙体遮挡：射线打到墙/掩体/地板就是被挡；Bot 不算遮挡物 */
    blocked: function (ctx, a, b, ignoreBots) {
      var dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      var len = Math.hypot(dx, dy, dz);
      if (len < 0.05) return false;
      var h = CQB.Physics.ray(ctx, a, { x: dx, y: dy, z: dz }, len - 0.06, { ignoreBots: ignoreBots !== false });
      if (!h) return false;
      return h.kind !== 'bot' && h.kind !== 'player';
    },

    /* 固定步长累加器：切标签页不会穿墙（VR OI 的 dt 钳制 + 参考仓库 120Hz 思路） */
    step: function (ctx, dt) {
      ctx.acc += Math.min(dt, 0.1);
      var n = 0, max = CQB.CFG.physics.maxSubSteps;
      while (ctx.acc >= CQB.CFG.physics.step && n < max) {
        CQB.callHook(ctx, 'fixedUpdate', CQB.CFG.physics.step);
        ctx.world.step();
        ctx.acc -= CQB.CFG.physics.step;
        n++;
      }
      if (n === max) ctx.acc = 0;
    }
  };

  /* --------------------- 程序化音频（无任何音频文件） ---------------------
   * 全部用 WebAudio 合成；脚步/枪声按「距离平方衰减 + 左右声像」播放，
   * 对应 CQB 的脚步声距离衰减需求。 */
  CQB.Audio = {
    ac: null, master: null, noise: null, listener: { x: 0, y: 0, z: 0, rx: 1, rz: 0 },

    init: function () {
      if (this.ac) return;
      var AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return;
      this.ac = new AC();
      this.master = this.ac.createGain();
      this.master.gain.value = CQB.CFG.audio.master;
      this.master.connect(this.ac.destination);
      var len = Math.floor(this.ac.sampleRate * 0.5);
      this.noise = this.ac.createBuffer(1, len, this.ac.sampleRate);
      var d = this.noise.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    },
    resume: function () { this.init(); if (this.ac && this.ac.state === 'suspended') this.ac.resume(); },
    setListener: function (pos, yaw) {
      this.listener.x = pos.x; this.listener.y = pos.y; this.listener.z = pos.z;
      this.listener.rx = Math.cos(yaw); this.listener.rz = -Math.sin(yaw); // right 向量
    },
    setMuted: function (m) { if (this.master) this.master.gain.value = m ? 0 : CQB.CFG.audio.master; },

    /* 位置声源：gain=(1-d/max)^2，pan=目标在右向量上的投影 */
    spatial: function (x, z) {
      var l = this.listener, dx = x - l.x, dz = z - l.z;
      var d = Math.hypot(dx, dz);
      var g = Math.pow(Math.max(0, 1 - d / CQB.CFG.audio.maxDist), 2);
      var pan = d > 0.01 ? CQB.Util.clamp((dx * l.rx + dz * l.rz) / d, -1, 1) : 0;
      return { gain: g, pan: pan, dist: d };
    },

    burst: function (o) {
      if (!this.ac) return;
      var ac = this.ac, t = ac.currentTime;
      var src = ac.createBufferSource(); src.buffer = this.noise;
      var flt = ac.createBiquadFilter();
      flt.type = o.type || 'lowpass'; flt.frequency.value = o.freq || 900;
      var g = ac.createGain();
      g.gain.setValueAtTime(o.gain || 0.3, t);
      g.gain.exponentialRampToValueAtTime(0.0008, t + (o.dur || 0.15));
      var p = ac.createStereoPanner ? ac.createStereoPanner() : null;
      src.connect(flt); flt.connect(g);
      if (p) { p.pan.value = o.pan || 0; g.connect(p); p.connect(this.master); }
      else g.connect(this.master);
      src.start(t); src.stop(t + (o.dur || 0.15) + 0.02);
    },

    tone: function (freq, dur, gain, type, slideTo) {
      if (!this.ac) return;
      var ac = this.ac, t = ac.currentTime;
      var o = ac.createOscillator(), g = ac.createGain();
      o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      g.gain.setValueAtTime(gain || 0.15, t);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
    },

    play: function (id, opt) {
      if (!this.ac) return;
      opt = opt || {};
      var s = opt.pos ? this.spatial(opt.pos.x, opt.pos.z) : { gain: 1, pan: 0, dist: 0 };
      var base = (opt.vol === undefined ? 1 : opt.vol) * s.gain;
      if (base < 0.002) return;
      switch (id) {
        case 'footstep': this.burst({ gain: 0.30 * base, freq: 330, dur: 0.10, pan: s.pan }); break;
        case 'gun':
          this.burst({ gain: 0.55 * base, freq: 2400, dur: 0.13, pan: s.pan });
          this.tone(150, 0.10, 0.22 * base, 'sawtooth', 55);
          break;
        case 'botgun': this.burst({ gain: 0.30 * base, freq: 1500, dur: 0.12, pan: s.pan }); break;
        case 'impact': this.burst({ gain: 0.16 * base, freq: 4200, dur: 0.06, pan: s.pan }); break;
        case 'flash':
          this.burst({ gain: 0.7 * base, freq: 6000, dur: 0.35, pan: s.pan });
          this.tone(2600, 0.5, 0.06 * base, 'sine', 800);
          break;
        case 'smoke': this.burst({ gain: 0.30 * base, freq: 700, dur: 0.5, pan: s.pan }); break;
        case 'ult':
          this.burst({ gain: 0.55 * base, freq: 900, dur: 0.7, pan: s.pan });
          this.tone(90, 0.7, 0.30 * base, 'sawtooth', 420);
          break;
        case 'reload': this.tone(420, 0.06, 0.10, 'square'); this.tone(620, 0.06, 0.07, 'square'); break;
        case 'hit': this.tone(880, 0.05, 0.11, 'square'); break;
        case 'kill': this.tone(660, 0.09, 0.14, 'square'); this.tone(990, 0.11, 0.12, 'square'); break;
        case 'hurt': this.tone(120, 0.18, 0.22, 'sawtooth', 60); break;
        case 'buy': this.tone(740, 0.07, 0.10, 'sine'); break;
        case 'deny': this.tone(180, 0.12, 0.12, 'square'); break;
        case 'round': this.tone(520, 0.16, 0.13, 'sine'); this.tone(780, 0.22, 0.11, 'sine'); break;
      }
    }
  };

  /* 供 UI 显示的致命错误 */
  CQB.fatal = function (e) {
    console.error('[CQB FATAL]', e);
    var el = document.getElementById('cqb-boot-msg');
    if (el) { el.textContent = '初始化失败：' + (e && e.message ? e.message : e); el.className = 'err'; }
    CQB.UI && CQB.UI.toast && CQB.UI.toast('初始化失败，请看控制台');
  };
})(window);


/* ===== 模块：js/02-ui.js ===== */
/* =========================================================================
 * 02-ui.js — DOM HUD / 商店 / 小地图 / 屏幕反馈
 * -------------------------------------------------------------------------
 * 沿用 VR OI 与 binRick/fps 的共同结论：HUD 全部用 DOM 覆盖层，文字清晰、
 * 零 draw call；每帧用差分写入避免无意义的 reflow；小地图走独立 2D canvas。
 * Playground 版不需要 index.html：所有节点由 build() 动态生成。
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var U = CQB.Util;
  var SLOTS = ['skill_1', 'skill_2', 'ultimate'];

  function h(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    return e;
  }
  function setText(el, txt) { if (el && el.textContent !== txt) el.textContent = txt; }
  function setWidth(el, w) { if (el) { var v = U.clamp(w, 0, 100).toFixed(0) + '%'; if (el.style.width !== v) el.style.width = v; } }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }

  CQB.UI = {
    el: {}, toasts: [], crossSpread: 0, dmgT: 0, flashT: 0, hitT: 0, mapTick: 0,

    /* Playground 单文件版把 css/hud.css 内容内联注入 */
    injectStyle: function (css) {
      if (!css || document.getElementById('cqb-style')) return;
      var s = document.createElement('style'); s.id = 'cqb-style'; s.textContent = css;
      document.head.appendChild(s);
    },

    build: function (host) {
      /* 重复运行（Playground 反复 Run）时清空瞬时状态 */
      this.toasts = []; this.crossSpread = 0; this.dmgT = 0; this.flashT = 0; this.hitT = 0; this.mapTick = 0;
      var ui = h('div'); ui.id = 'cqb-ui-inner';
      ui.innerHTML = [
        '<div id="cqb-vignette"></div>',
        '<div id="cqb-dmg"></div>',
        '<div id="cqb-flash"></div>',
        '<div id="cqb-expose-flash"></div>',
        '<div id="cqb-exposed" class="hide"></div>',
        '<div id="cqb-top">',
        '  <div class="cell"><div class="lbl">ATTACK</div><div class="big atk" id="cqb-score-a">0</div></div>',
        '  <div class="cell"><div class="lbl">ROUND</div><div class="big" id="cqb-round">1</div></div>',
        '  <div class="cell"><div class="lbl">PHASE</div><div class="big" id="cqb-phase-tag">准备</div><div class="lbl" id="cqb-timer">00:16</div></div>',
        '  <div class="cell"><div class="lbl">DEFENSE</div><div class="big def" id="cqb-score-d">0</div></div>',
        '  <div class="cell"><div class="lbl">CREDITS</div><div class="big money" id="cqb-money">800</div></div>',
        '</div>',
        '<div id="cqb-cross"><i class="dot"></i><i class="t"></i><i class="b"></i><i class="l"></i><i class="r"></i></div>',
        '<div id="cqb-hitmark"></div>',
        '<div id="cqb-vitals" class="pane">',
        '  <div class="row"><span>生命</span><span class="num" id="cqb-hp-num">100</span></div>',
        '  <div class="bar" id="cqb-hp-bar"><i></i></div>',
        '  <div class="row"><span>护甲</span><span class="num" id="cqb-ar-num">0</span></div>',
        '  <div class="bar" id="cqb-ar-bar"><i></i></div>',
        '</div>',
        '<div id="cqb-ammo" class="pane">',
        '  <div id="cqb-weapon-name">CLASSIC</div>',
        '  <div id="cqb-ammo-num">12<small> / 36</small></div>',
        '  <div id="cqb-reload"></div>',
        '</div>',
        '<div id="cqb-skills"></div>',
        '<div id="cqb-minimap" class="pane"><canvas id="cqb-map-canvas" width="332" height="280"></canvas></div>',
        '<div id="cqb-killfeed"></div>',
        '<div id="cqb-status"></div>',
        '<div id="cqb-toast"></div>',
        '<div id="cqb-fps" class="hide"></div>',
        '<button id="cqb-btn-settings">⚙ 设置</button>',
        '<div id="cqb-shop" class="hide cqb-light"></div>',
        '<div id="cqb-overlay"></div>'
      ].join('\n');
      host.appendChild(ui);

      var ids = ['cqb-top', 'cqb-score-a', 'cqb-score-d', 'cqb-round', 'cqb-phase-tag', 'cqb-timer', 'cqb-money',
        'cqb-cross', 'cqb-hitmark', 'cqb-hp-num', 'cqb-ar-num', 'cqb-hp-bar', 'cqb-ar-bar',
        'cqb-weapon-name', 'cqb-ammo-num', 'cqb-reload', 'cqb-skills', 'cqb-map-canvas',
        'cqb-killfeed', 'cqb-status', 'cqb-toast', 'cqb-shop', 'cqb-overlay', 'cqb-flash', 'cqb-dmg',
        'cqb-fps', 'cqb-btn-settings', 'cqb-expose-flash', 'cqb-exposed'];
      for (var i = 0; i < ids.length; i++) this.el[ids[i]] = document.getElementById(ids[i]);
      this.el.hpFill = this.el['cqb-hp-bar'].firstElementChild;
      this.el.arFill = this.el['cqb-ar-bar'].firstElementChild;
      this.el.mapCtx = this.el['cqb-map-canvas'].getContext('2d');

      var hero = CQB.Heroes.list[0], wrap = this.el['cqb-skills'], html = '';
      SLOTS.forEach(function (slot) {
        var d = hero.skills[slot];
        html += '<div class="skill ' + (slot === 'ultimate' ? 'ult' : '') + '" id="cqb-sk-' + slot + '">' +
          '<div class="ult-fill" id="cqb-ult-' + slot + '"></div>' +
          '<div class="key" id="cqb-skkey-' + slot + '">-</div>' +
          '<div class="nm" id="cqb-sknm-' + slot + '">' + d.name + '</div>' +
          '<div class="st" id="cqb-skst-' + slot + '"></div><div class="cd" id="cqb-skcd-' + slot + '"></div></div>';
      });
      wrap.innerHTML = html;
      SLOTS.forEach(function (slot) {
        var E = CQB.UI.el;
        E['sk-' + slot] = document.getElementById('cqb-sk-' + slot);
        E['skst-' + slot] = document.getElementById('cqb-skst-' + slot);
        E['skcd-' + slot] = document.getElementById('cqb-skcd-' + slot);
        E['ult-' + slot] = document.getElementById('cqb-ult-' + slot);
        E['skkey-' + slot] = document.getElementById('cqb-skkey-' + slot);
        E['sknm-' + slot] = document.getElementById('cqb-sknm-' + slot);
      });
      this.refreshKeyLabels();
    },

    /* 改键后立刻刷新所有显示键名的地方（技能栏 / 商店 / 帮助） */
    refreshKeyLabels: function (ctx) {
      var K = CQB.Keys;
      if (!K) return;
      var e = this.el;
      SLOTS.forEach(function (slot) {
        if (e['skkey-' + slot]) setText(e['skkey-' + slot], K.label(slot));
      });
      var close = e['cqb-shop'] && e['cqb-shop'].querySelector('.close');
      if (close) setText(close, '关闭 [' + K.label('shop') + ']');
    },

    /* 主界面选英雄后同步技能栏名称 */
    applyHero: function (ctx) {
      var hero = CQB.Heroes.current(ctx), e = this.el;
      SLOTS.forEach(function (slot) {
        if (e['sknm-' + slot]) setText(e['sknm-' + slot], hero.skills[slot].name);
      });
      this.refreshKeyLabels();
    },

    /* 探测波扫到敌人：1s 红黑快闪 + 屏幕上方「位置暴露」提示框 */
    positionExposed: function (n) {
      var f = this.el['cqb-expose-flash'], box = this.el['cqb-exposed'];
      if (f) { f.classList.remove('on'); void f.offsetWidth; f.classList.add('on'); }
      if (box) {
        box.textContent = '⚠ 位置暴露 · ' + n + ' 名敌人被标出';
        box.classList.remove('hide');
        clearTimeout(this._exposeT);
        this._exposeT = setTimeout(function () { box.classList.add('hide'); }, 2000);
      }
      CQB.Audio.play('hurt');
    },

    init: function (dt, ctx) { this.menuOpen = false; this.bind(ctx); },

    bind: function (ctx) {
      var bus = ctx.bus;
      var sb = document.getElementById('cqb-btn-settings');
      if (sb) sb.onclick = function () { CQB.Settings.toggle(ctx); };
      bus.on('kill', function (p) { CQB.UI.killfeed('<b>YOU</b> 淘汰 ' + esc(p.name) + ' <span style="color:#ffc766">+200</span>'); });
      bus.on('damage:taken', function (p) { CQB.UI.damage(p.amount); });
      bus.on('weapon:fire', function () { CQB.UI.crossSpread = Math.min(CQB.UI.crossSpread + 7, 22); });
      bus.on('round:end', function (p) { CQB.UI.result(ctx, p); });
      bus.on('round:start', function () { CQB.UI.hideOverlay(); });
      bus.on('toast', function (t) { CQB.UI.toast(typeof t === 'string' ? t : t.msg, t.dur); });
      bus.on('hitmarker', function (k) { CQB.UI.hitmarker(k && k.kill); });
    },

    /* ----------------------- 屏幕反馈 ----------------------- */
    toast: function (msg, dur) {
      var t = { msg: msg, t: dur || 2.2 };
      this.toasts.push(t);
      if (this.toasts.length > 4) this.toasts.shift();
      this.renderToasts();
    },
    renderToasts: function () {
      var el = this.el['cqb-toast']; if (!el) return;
      el.innerHTML = this.toasts.map(function (t) { return '<div>' + esc(t.msg) + '</div>'; }).join('');
    },
    killfeed: function (html) {
      var el = this.el['cqb-killfeed']; if (!el) return;
      var d = h('div', '', html); el.insertBefore(d, el.firstChild);
      while (el.children.length > 5) el.removeChild(el.lastChild);
      setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 6000);
    },
    hitmarker: function (kill) {
      this.hitT = 0.16;
      var e = this.el['cqb-hitmark']; if (!e) return;
      e.className = 'on' + (kill ? ' kill' : '');
    },
    flash: function (strength) { this.flashT = Math.max(this.flashT, strength || 1); },
    damage: function (amount) { this.dmgT = Math.min(1, this.dmgT + (amount || 10) / 45); },

    /* ----------------------- 遮罩层 ----------------------- */
    showOverlay: function (html, onBtn, cls) {
      var el = this.el['cqb-overlay']; if (!el) return;
      this.menuOpen = true;   /* HUD 层据此隐藏小地图 / 声纹条（v0.8 修：回主菜单残留） */
      el.className = 'cqb-light ' + (cls || ''); // V0.2：所有菜单遮罩统一浅蓝白
      el.innerHTML = '<div class="card2">' + html + '</div>';
      if (!onBtn) return;
      var acts = el.querySelectorAll('button[data-act]');
      if (acts.length) {
        Array.prototype.forEach.call(acts, function (b) {
          b.onclick = function () { onBtn(b.getAttribute('data-act')); };
        });
      } else {
        var btn = el.querySelector('button');
        if (btn) btn.onclick = onBtn;
      }
    },
    hideOverlay: function () {
      var el = this.el['cqb-overlay']; if (!el) return;
      el.className = 'hide'; el.innerHTML = '';
      this.menuOpen = false;
    },
    /* 开始界面：先选英雄，再进入训练（VR OI 的标题渐变 / 卡片 / 键帽 / 版本日志） */
    startScreen: function (ctx) {
      var K = CQB.Keys, k = function (a) { return K.kbd(a); };
      var hero = CQB.Heroes.current(ctx);
      var cards = CQB.Heroes.list.map(function (h) {
        return '<button class="hero-card ' + (h.id === ctx.state.hero ? 'selected' : '') +
          '" data-act="hero:' + h.id + '" style="--hero-color:' + h.color + '">' +
          '<span class="hero-glyph">' + h.glyph + '</span>' +
          '<span class="hero-name">' + h.name + '</span>' +
          '<span class="hero-en">' + h.en + ' · ' + h.role + '</span></button>';
      }).join('');
      var rows = SLOTS.map(function (slot) {
        var d = hero.skills[slot];
        return '<div class="hd-row"><b>' + k(slot) + '</b>' +
          '<span class="hd-name">' + d.name + '</span><span class="hd-tag">' + d.tag + '</span>' +
          '<p>' + d.desc + '</p></div>';
      }).join('');
      var menuMode = ctx.state.menuMode || 'training';
      var diffs = (CQB.TDM && CQB.TDM.DIFFICULTIES) || [
        { id: 'easy', name: '新兵', desc: '' }, { id: 'normal', name: '士兵', desc: '' },
        { id: 'hard', name: '精锐', desc: '' }, { id: 'veteran', name: '老兵', desc: '' }
      ];
      var modes = [
        { id: 'training', name: '训练模式', en: 'TRAINING', glyph: '◎', desc: '教学楼白盒 · 回合攻防 · 商店买枪 · 三技能' },
        { id: 'tdm', name: '3v3 人机对战', en: 'TEAM DEATHMATCH', glyph: '⚔', desc: '工厂地图 · 5 分钟 / 先到 150 杀 · 可选人机强度' },
        { id: 'duel', name: '1v1 单挑', en: 'DUEL', glyph: '🥊', desc: '装卸货场 · 1v1 联机对枪 · 上半身一枪死' },
        { id: 'tdm3', name: '3v3 联机团队战', en: '3V3 ONLINE', glyph: '🌐', desc: '小镇庭院 · 联机 3v3 · 友军免伤 · 小地图 / 声纹条' }
      ].map(function (m) {
        return '<button class="mode-card ' + (menuMode === m.id ? 'selected' : '') + '" data-act="mode:' + m.id + '">' +
          '<span class="mode-glyph">' + m.glyph + '</span>' +
          '<span class="mode-name">' + m.name + '</span>' +
          '<span class="mode-en">' + m.en + '</span>' +
          '<span class="mode-desc">' + m.desc + '</span></button>';
      }).join('');
      var diffHtml = menuMode === 'tdm'
        ? '<div class="set-title" style="text-align:left">人机强度</div><div class="cqb-diffs">' +
          diffs.map(function (d) {
            return '<button class="diff-card ' + (ctx.state.difficulty === d.id ? 'selected' : '') + '" data-act="diff:' + d.id + '">' +
              '<b>' + d.name + '</b><span>' + (d.desc || d.id) + '</span></button>';
          }).join('') + '</div>'
        : '';
      this.showOverlay(
        '<i class="cdec tl"></i><i class="cdec br"></i>' +
        '<button class="cqb-corner mm-tl" data-act="help">📖 帮助</button>' +
        '<button class="cqb-corner mm-tr" data-act="settings">⚙ 设置</button>' +
        '<h1 class="cqb-title">ROOM CQB<span class="cqb-ver">V' + CQB.CFG.version + '</span></h1>' +
        '<div class="cqb-sub">CLOSE QUARTERS BATTLE · TRAINING / 3V3 TDM / 1V1 DUEL / 3V3 ONLINE</div>' +
        '<div class="set-title" style="text-align:left">选择模式</div>' +
        '<div class="cqb-modes">' + modes + '</div>' +
        '<button class="enc-btn" data-act="encyclopedia">📖 武器图鉴 · 身体部位伤害</button>' +
        diffHtml +
        '<div class="set-title" style="text-align:left">选择英雄</div>' +
        '<div class="cqb-heroes">' + cards + '</div>' +
        '<div class="hero-desc">' + hero.desc + '</div>' +
        '<div class="hero-detail">' + rows + '</div>' +
        '<div class="cqb-hint">' +
          k('forward') + k('left') + k('back') + k('right') + ' 移动 · ' + k('sprint') + ' 冲刺 · ' + k('crouch') + ' 蹲 · ' + k('jump') + ' 跳 · ' + k('sprint') + '+' + k('crouch') + ' 滑铲<br>' +
          k('fire') + ' 开火 · ' + k('ads') + ' 瞄准 · ' + k('reload') + ' 换弹 · ' + k('shop') + ' 商店<br>' +
          k('tac_throw') + ' 投掷（烟雾 / 闪光）· ' + k('tac_melee') + ' 破门锤 · ' + k('settings') + ' 设置（对局中按 Esc）= 释放鼠标<br>' +
          '<span class="goal">' + (menuMode === 'tdm'
            ? '目标：5 分钟内击杀数领先，或任一方先达到 150 杀'
            : '目标：清空守军，或进入 A 点占领 12 秒') + '</span>' +
        '</div>' +
        '<div class="cqb-hint" style="color:#5d6880;font-size:11px">每个英雄 3 个技能 · 技能 1 每回合 2 次 · 技能 2 按下即计 40s 冷却 · 大招靠 7 杀</div>' +
        '<button class="cqb-main-btn" data-act="start">以「' + hero.name + '」' + (menuMode === 'tdm' ? '进入 3v3 对战' : (menuMode === 'duel' ? '进入 1v1 单挑' : (menuMode === 'tdm3' ? '进入 3v3 联机' : '进入训练'))) + '</button>' +
        '<details class="cqb-log"><summary>版本记录 · V' + CQB.CFG.version + '</summary><ul>' +
          '<li><span class="cv">V1.4</span>人机整体强化，参考 CS 系 bot / 开源 shooter-ai 的通用结构：<br>' +
            '① 感知有记忆：看见就记「最后已知位置」，队友 22m 内互相 callout 共享（带 1.4m 噪声），过期作废不再追亡灵；<br>' +
            '② 听觉独立成一路：玩家开枪会按难度半径（14/20/26/34m）把附近敌兵引过来，且只给带误差的大致方位；<br>' +
            '③ 转向限速（3~12 弧度/秒）：不再瞬转身爆头，对枪时有真实转身时间；<br>' +
            '④ 点射节奏 + 弹匣 + 换弹：打完一个点射要回正，换弹期完全哑火，连发后坐让越打越飘；<br>' +
            '⑤ 压制与掩体：子弹落在 2.6m 内会压制 1.5s（命中率 −40%），残血 / 被压制时环形采样找真正挡住威胁的掩体；<br>' +
            '⑥ 对枪走位：进入射界后横向拉扯换向，残血会拉开距离，不再是站桩靶子。</li>' +
          '<li><span class="cv">V1.3</span>修「双击 / 长按 Tab 会把鼠标放出来」：根因不在游戏键位，而是浏览器的默认 Tab 焦点切换 —— 焦点离开 canvas 后 pointer lock 被浏览器强制释放。现在对局中每一次 Tab keydown 都 preventDefault（长按的连续 keydown 全覆盖），设置 / 帮助面板与改键捕获时仍然放行，键盘用户照样能用 Tab 切控件。</li>' +
          '<li><span class="cv">V1.2</span>瞬狙手感：命中散布改由「瞄具就位程度」决定，不再按住右键就自动精准——开镜进程 ap ≥ 55% 判定为架稳（CODM 的 quick-scope 判定），此时散布压到 0.28×；没架稳按腰射打，带镜枪腰射额外罚 5.5×，所以「贴脸瞬间开枪」能中、纯腰射甩狙打不中。<br>' +
            '每把枪有独立开镜时间（狙击 0.30s / 连发狙 0.27s / DMR 0.24s / 步枪 0.17s / 冲锋枪 0.15s / 手枪 0.13s），收镜比开镜快 30%，方便连续瞬狙；镜筒展开速度与开镜时间同步。</li>' +
          '<li><span class="cv">V1.1</span>开镜整体换成 CODM 那套手感：瞄具分三类 —— 红点镜（VANDAL / SPECTRE / LMG，圆环外壳 + 半透明镜片 + 自发光红点带光晕）、机械瞄具（CLASSIC / GHOST / SHOTGUN，缺口式照门 + 细准星）、高倍镜（OPERATOR 6× / AUTO-SNIPER 4× / DMR 3×）。<br>' +
            '开镜插值从 14 提到 26（约 0.12s 贴脸），枪身前推 30mm 并放大 2%、带 0.8° 侧倾，做出推镜感；机瞄 / 红点的视野收窄从 0.75 改成 0.88（CODM 只轻微拉近，不再整屏缩小），持械移动速度 0.8 → 0.72。<br>' +
            '高倍镜的圆窗改成可收放：开镜瞬间镜筒从罩住整屏收到 64vmin 圆窗，收镜反向展开，配合变焦不再是"啪一下切黑"。</li>' +
          '<li><span class="cv">V1.0.1</span>机瞄修好了：后照门从一整块实心方块改成「底座 + 两根立柱」的缺口式，准星削到 9mm 宽——原来那块 78mm 宽的后照门在 0.5m 近景里显示约 125px，开镜时等于拿黑板糊住准心，现在是通过缺口看准星。</li>' +
          '<li><span class="cv">V1.0</span>开镜换成真正的光学准镜：狙击枪 ADS 不再把白盒镜筒怼到屏幕中心挡视野，而是把相机 FOV 收到 base/倍率（OPERATOR 6× / AUTO-SNIPER 4× / DMR 3×，逐像素真实放大，不是贴图拉伸），配合圆形光学视场（圆外纯黑 + 镜筒内壁暗角 + 镜片色散）与密位分划板（十字 / 密位点 / 测距梯 / 中心红点）；开镜时整把枪与双臂一起隐藏，鼠标灵敏度按倍率缩放（6× 下只有 1/4.7，不然一动就飞出画面），分划板随呼吸与开火后坐游走，开镜瞬间有镜片反光 + 机械声。</li>' +
          '<li><span class="cv">V0.9</span>Esc 键接管设置：对局中按 Esc 释放鼠标的同时弹出设置页（原来要按 O，Esc 只放鼠标什么都不做），设置里新增「退出对局」按钮（停掉团队战 / 联机接管、清 bot 与远端化身、回主界面）。<br>' +
            '战术投掷物做出来了：' + '<b>烟雾弹</b>（落地展开 16s 的烟团，真实遮挡 BOT 视线与小地图，穿烟看不见人）、' + '<b>闪光弹</b>（15m 内且不隔墙的敌人致盲 3.2s，背对只吃弱闪，玩家正对会被白屏糊住）、' + '<b>破门锤</b>（2.4m 近战，260 伤害一锤一个）。投掷键与近战键可在设置里改，HUD 左下角显示剩余数量，3v3 的装备面板里勾选的战术装备就是进局带的量。</li>' +
          '<li><span class="cv">V0.8.1</span>侦察位技能收紧为「只侦察敌人」：探测球的红色高亮轮廓、敌影连线的穿墙红线都不再作用在队友身上（v0.8 会把 3 名友军一起标红、连成一屏红线，既遮挡视野又没有信息量）；技能说明同步标注「队友不会被标记」。</li>' +
          '<li><span class="cv">V0.8</span>枪模与持枪动作整体重做，按 CoD ViewModel 分层：root → 锁骨 → 大臂 → 小臂 → 手 → 武器挂载点完整骨骼链，腰射 / 开镜 / 疾跑 / 蹲 / 滑铲五层姿态插值，鼠标惯性摆动与待机呼吸，开火二阶阻尼弹簧后坐，三段式换弹（抽匣 → 插匣 → 拉栓，弹匣中段下坠隐藏）；开镜按枪身长度自动前推 + FOV 收窄 + 准星淡出。' +
            '<b>根因修复</b>：枪模与手臂此前用相机局部坐标调用 setAbsolutePosition（该 API 按世界坐标解释），整条骨骼链被搬到世界原点，枪漂在离角色 8 米外的地上；改为父级相对局部偏移后，武器挂载点距相机 0.686 m、开镜瞄具落在准心线上（相机空间 y ≈ -0.013）。<br>' +
            '新增 3v3 装备选择面板（人机 3v3 / 联机 3v3 共用，7 主武器 / 2 副武器 / 护甲与战术装备，全部免费，B 键随时重开，选择本地记忆），修复 3v3 开局只有默认手枪。<br>' +
            '同时修：联机命中判定引用未声明变量导致 ReferenceError（打不中人）、数字键切换武器按对象索引取枪（选 LMG / DMR 后切不回）、装备面板打开时比赛不暂停（计时照跑、人机开局就打）、设置面板被新面板遮住、训练循环重启只改数据不换枪模。</li>' +
          '<li><span class="cv">V0.7</span>枪模骨骼系统重建的中间构建（对应 Room CQB v0.7.zip，未单独撰写发布说明），遗留问题已在 V0.8 一并修完。</li>' +
          '<li><span class="cv">V0.6</span>加入小地图（旋转视角，只显示队友不显示敌人）、声纹条（参考三角洲行动 / 暗区突围：仅显示敌方动静，波形振幅=噪声强度，能量偏向=声源左右方位）、联机 3v3 团队战（小镇庭院地图，分队计分、友军免伤、队友名牌）、新地图「小镇庭院」（参考 COD 核弹小镇）。</li>' +
          '<li><span class="cv">V0.5</span>加入更多枪械（参考现实数值）、身体部位伤害倍率系统（每把枪每个部位倍率不同，单发狙上半身一枪死）、动作骨骼系统（持枪更逼真，参考 CoD）、1v1 单挑联机（参考 VR OI，装卸货场地图）、武器图鉴（含身体部位图，CODM 风格）。</li>' +
          '<li><span class="cv">V0.4</span>加入滑铲动作（疾跑中按蹲，视点压低 + 速度衰减 + 持枪收枪姿态）、3v3 人机团队战（5 分钟 / 先到 150 杀，可选 4 档人机强度，规则 AI 含团队协同与重生）、工厂白盒地图；主界面可选训练 / 对战模式。</li>' +
          '<li><span class="cv">V0.3</span>加入第一人称持枪模型与程序化动作系统：按武器变形的白盒枪模、举镜瞄准（武器对齐准星 / FOV 收窄 / 准星淡出）、疾跑下压侧倾、移动摆动、鼠标惯性摆动、开火后坐弹簧、换弹下压；分层姿态叠加，参考 CoD ViewModel。</li>' +
          '<li><span class="cv">V0.2</span>主界面改为浅蓝 + 白色简洁配色，加入淡蓝网格、顶部渐变细线、卡片对角细角标；帮助 / 结算 / 商店 / 设置面板同步浅色，战斗 HUD 保留深色以保证可读性。</li>' +
          '<li><span class="cv">V0.1</span>首个正式版，本版包含：' +
            '<ul class="cv-sub">' +
              '<li>英雄系统：主界面选英雄；侦察位三技能 —— 探测球（每回合 2 次，抛物线 + 反弹一次 + 探测波被墙遮挡 + 红色轮廓与「位置暴露」反馈）、敌影连线（按下即计 40s CD，10s 红色穿墙细线）、幽影潜行（7 杀充能，隐形 10s + 视野放大 + 移速 ×1.2）</li>' +
              '<li>画面与界面：全屏渲染修复、VR OI 风格 HUD / 开始界面 / 商店、设置面板可改键位与灵敏度 / FOV / 音量</li>' +
              '<li>核心玩法：Babylon.js + Rapier 白盒 CQB、GLB 外部地图导入并生成凸包碰撞体、射线命中与墙体遮挡、回合经济、Bot A* 寻路</li>' +
              '<li>交付形态：可离线运行的本地工程 + 可直接粘贴 Babylon Playground 的单文件代码</li>' +
            '</ul>' +
          '</li>' +
        '</ul></details>',
        function (act) {
          if (act === 'encyclopedia') { if (CQB.Encyclopedia) CQB.Encyclopedia.open(ctx); else CQB.UI.toast('图鉴模块未加载', 2); return; }
          if (act === 'mode:duel') { ctx.state.menuMode = 'duel'; CQB.UI.startScreen(ctx); return; }
          if (act.indexOf('mode:') === 0) {
            ctx.state.menuMode = act.slice(5);
            CQB.UI.startScreen(ctx);
            return;
          }
          if (act.indexOf('diff:') === 0) {
            ctx.state.difficulty = act.slice(5);
            CQB.UI.startScreen(ctx);
            return;
          }
          if (act.indexOf('hero:') === 0) {
            var id = act.slice(5);
            CQB.Skills.setHero(ctx, id);
            CQB.UI.applyHero(ctx);
            CQB.UI.startScreen(ctx);
            return;
          }
          if (act === 'settings') { CQB.Settings.open(ctx); return; }
          if (act === 'help') { ctx._helpFromStart = true; CQB.UI.help(ctx); return; }
          CQB.Audio.resume();
          if (ctx.state.menuMode === 'tdm') {
            if (CQB.startTDM) CQB.startTDM(ctx.state.difficulty);
            else CQB.UI.toast('团队战模块未加载', 2);
            return;
          }
          if (ctx.state.menuMode === 'duel') {
            if (CQB.Net1v1 && CQB.Net1v1.connectUI) CQB.Net1v1.connectUI(ctx);
            else if (CQB.startDuel) CQB.startDuel(ctx);
            else CQB.UI.toast('单挑模块未加载', 2);
            return;
          }
          if (ctx.state.menuMode === 'tdm3') {
            if (CQB.Net1v1 && CQB.Net1v1.connectUI) CQB.Net1v1.connectUI(ctx, 'tdm3');
            else if (CQB.startNet3v3) CQB.startNet3v3(ctx);
            else CQB.UI.toast('3v3 联机模块未加载', 2);
            return;
          }
          CQB.UI.hideOverlay();
          ctx.state.overlay = false;
          CQB.Player.requestLock(ctx);
        }, 'start'
      );
    },
    result: function (ctx, p) {
      var win = p.win;
      this.showOverlay(
        '<h1 class="' + (win ? '' : 'bad') + '">' + (win ? '回合胜利' : '回合失败') + '</h1>' +
        '<p>' + esc(p.reason || '') + '</p>' +
        '<p>本回合收入 <span style="color:#ffc766">+' + p.reward + '</span> 信用点 · 击杀 ' + ctx.state.kills +
          ' · 大招充能 ' + ctx.state.ultKills + '/' + CQB.Heroes.current(ctx).skills.ultimate.need + '</p>' +
        '<p>比分 ' + ctx.state.scoreAtk + ' : ' + ctx.state.scoreDef + ' &nbsp; 第 ' + ctx.state.round + ' 回合</p>' +
        '<button class="btn primary" data-act="close">继续</button>',
        function () {
          CQB.UI.hideOverlay();
          if (CQB.Economy) CQB.Economy.skipEnd(ctx);
          CQB.Player.requestLock(ctx);
        }
      );
    },
    help: function (ctx) {
      if (ctx.state.helpOpen) { this.closeHelp(ctx); return; }
      ctx.state.helpOpen = true;
      var K = CQB.Keys, k = function (a) { return K.kbd(a); };
      this.showOverlay(
        '<h1>操作 / 机制</h1><div class="keys">' +
        '<b>移动</b>' + k('forward') + k('left') + k('back') + k('right') + '，' + k('sprint') + ' 冲刺，' + k('crouch') + ' 蹲（降低视线与脚步声），' + k('jump') + ' 跳<br>' +
        '<b>射击</b>' + k('fire') + ' 射线开火（Rapier castRay，墙真实挡弹），' + k('ads') + ' 瞄准，' + k('reload') + ' 换弹<br>' +
        '<b>战术装备</b>' + k('tac_throw') + ' 投掷（先烟雾后闪光；烟雾遮挡视线与小地图，闪光致盲敌人），' + k('tac_melee') + ' 破门锤近战（2.4m 内一锤击杀）<br>' +
        '<b>暂停</b>对局中按 Esc = 释放鼠标并打开设置页，设置里有「退出对局」<br>' +
        '<b>武器</b>' + k('weapon_1') + '…' + k('weapon_5') + ' 切换已购武器<br>' +
        '<b>英雄技能</b>' + k('skill_1') + ' 探测球（每回合 2 次）· ' + k('skill_2') + ' 敌影连线（CD 40s）· ' + k('ultimate') + ' 幽影潜行（7 杀）<br>' +
        '<b>界面</b>' + k('shop') + ' 商店 · ' + k('settings') + ' 设置（可改键位）· ' + k('help') + ' 帮助 · ' + k('mute') + ' 静音<br>' +
        '<b>地图</b>' + k('map_glb') + ' 导入外部 GLB · ' + k('map_whitebox') + ' 切回白盒 · Esc 关闭面板</div>' +
        '<p>地图：走廊 + 六间教室白盒；导入的 GLB 会自动为网格生成凸包碰撞体。探测波会被墙体挡住，红线与红色轮廓仅自己 / 全队可见；大招从开局或上次使用起累计 7 杀充能。</p>' +
        '<p class="sub2">所有键位都能在「设置」里重绑，改动即时生效并自动保存。</p>' +
        '<button class="btn primary" data-act="close">返回</button>',
        function () { CQB.UI.closeHelp(ctx); }
      );
      if (document.pointerLockElement) document.exitPointerLock();
    },
    closeHelp: function (ctx) {
      ctx.state.helpOpen = false;
      if (ctx._helpFromStart) {
        ctx._helpFromStart = false;
        ctx.state.overlay = true;
        CQB.UI.startScreen(ctx);
      } else {
        CQB.UI.hideOverlay();
        CQB.UI.setShop(ctx, false);
        CQB.Player.requestLock(ctx);
      }
    },

    /* ----------------------- 商店 ----------------------- */
    setShop: function (ctx, open) {
      var el = this.el['cqb-shop']; if (!el) return;
      ctx.state.buyOpen = !!open;
      if (!open) { el.classList.add('hide'); return; }
      /* 面板互斥：打开商店时收起设置面板 */
      if (ctx.state.settingsOpen && CQB.Settings) {
        CQB.Settings.cancel();
        ctx.state.settingsOpen = false;
        CQB.Settings.el.classList.add('hide');
      }
      if (document.pointerLockElement) document.exitPointerLock();
      this.renderShop(ctx);
      el.classList.remove('hide');
    },
    renderShop: function (ctx) {
      var el = this.el['cqb-shop'], st = ctx.state, W = CQB.CFG.weapons;
      var items = [];
      Object.keys(W).forEach(function (id) {
        if (W[id].price === 0) return;
        items.push({ group: '武器', id: 'weapon:' + id, name: W[id].name, price: W[id].price,
          desc: '伤害 ' + W[id].dmg + ' · ' + W[id].mag + ' 发 · ' + (W[id].auto ? '全自动' : '半自动'),
          owned: !!(st.owned && st.owned[id]) });
      });
      items.push({ group: '护甲', id: 'armor:light', name: '轻型护甲', price: 400, desc: '+25 护甲，吸收约 1 发步枪弹', owned: st.armor === 25 });
      items.push({ group: '护甲', id: 'armor:heavy', name: '重型护甲', price: 1000, desc: '+50 护甲，护甲上限拉满', owned: st.armor === 50 });
      /* 英雄技能不再靠商店购买：技能 1 每回合重置次数，技能 2 每回合重置冷却 */

      var groups = {}, order = [];
      items.forEach(function (it) { if (!groups[it.group]) { groups[it.group] = []; order.push(it.group); } groups[it.group].push(it); });
      var K = CQB.Keys;
      var html = '<div class="box"><h2>回合商店</h2><div class="sub">信用点 <span style="color:#ffc766">' +
        st.money + '</span> · 第 ' + st.round + ' 回合 · 按 ' + K.label('shop') + ' 关闭（准备阶段与回合中均可购买）</div>';
      order.forEach(function (g) {
        html += '<h3>' + g + '</h3><div class="grid">';
        groups[g].forEach(function (it) {
          var can = it.owned || st.money >= it.price;
          html += '<div class="card ' + (it.owned ? 'owned' : '') + '"><div class="n">' + it.name + '</div>' +
            '<div class="d">' + it.desc + '</div><div class="price">¥ ' + it.price + '</div>' +
            '<button data-id="' + it.id + '" ' + (can ? '' : 'disabled') + '>' + (it.owned ? '装备' : (can ? '购买' : '余额不足')) + '</button></div>';
        });
        html += '</div>';
      });
      html += '<button class="close btn">关闭 [' + K.label('shop') + ']</button></div>';
      el.innerHTML = html;
      var self = this;
      Array.prototype.forEach.call(el.querySelectorAll('button[data-id]'), function (b) {
        b.onclick = function () {
          var r = CQB.Economy.buy(ctx, b.getAttribute('data-id'));
          CQB.Audio.play(r.ok ? 'buy' : 'deny');
          if (!r.ok) self.toast(r.msg);
          else self.toast(r.msg);
          self.renderShop(ctx);
        };
      });
      el.querySelector('.close').onclick = function () { self.setShop(ctx, false); CQB.Player.requestLock(ctx); };
    },

    /* ----------------------- 小地图 ----------------------- */
    drawMap: function (ctx) {
      var c = this.el.mapCtx; if (!c || !ctx.map) return;
      var W = 332, H = 280, b = ctx.map.bounds || { minX: -25, maxX: 25, minZ: -16, maxZ: 16 };
      var sx = W / (b.maxX - b.minX), sz = H / (b.maxZ - b.minZ), s = Math.min(sx, sz) * 0.94;
      var ox = (W - (b.maxX - b.minX) * s) / 2, oz = (H - (b.maxZ - b.minZ) * s) / 2;
      function X(x) { return ox + (x - b.minX) * s; }
      function Z(z) { return oz + (z - b.minZ) * s; }
      c.clearRect(0, 0, W, H);
      c.fillStyle = '#0b1119'; c.fillRect(0, 0, W, H);
      c.strokeStyle = 'rgba(91,140,255,.09)'; c.lineWidth = 1;
      for (var gx = 0; gx < W; gx += 28) { c.beginPath(); c.moveTo(gx, 0); c.lineTo(gx, H); c.stroke(); }
      for (var gz = 0; gz < H; gz += 28) { c.beginPath(); c.moveTo(0, gz); c.lineTo(W, gz); c.stroke(); }
      var walls = ctx.map.walls || [];
      c.fillStyle = 'rgba(160,186,216,.62)';
      for (var i = 0; i < walls.length; i++) {
        var w = walls[i];
        c.fillRect(X(w.minX), Z(w.minZ), Math.max(1.5, (w.maxX - w.minX) * s), Math.max(1.5, (w.maxZ - w.minZ) * s));
      }
      /* 占点 */
      var cp = CQB.CFG.capture.center;
      c.strokeStyle = '#ffc766'; c.lineWidth = 2;
      c.beginPath(); c.arc(X(cp.x), Z(cp.z), CQB.CFG.capture.radius * s, 0, Math.PI * 2); c.stroke();
      /* 烟雾 */
      c.fillStyle = 'rgba(190,200,205,.4)';
      (ctx.smoke || []).forEach(function (sm) {
        c.beginPath(); c.arc(X(sm.c.x), Z(sm.c.z), sm.r * s, 0, Math.PI * 2); c.fill();
      });
      /* Bot：被标记时才显示，符合 CQB 信息战 */
      (ctx.bots || []).forEach(function (bot) {
        if (!bot.alive) return;
        if (!bot.marked && !CQB.Combat.playerCanSee(ctx, bot)) return;
        c.fillStyle = bot.marked ? '#ff2b3d' : '#ff5f6d';
        c.beginPath(); c.arc(X(bot.pos.x), Z(bot.pos.z), 3.4, 0, Math.PI * 2); c.fill();
      });
      /* 玩家 + 朝向 */
      if (ctx.player) {
        var p = ctx.player.pos, yaw = ctx.player.yaw;
        c.fillStyle = '#5b8cff'; c.beginPath(); c.arc(X(p.x), Z(p.z), 4.5, 0, Math.PI * 2); c.fill();
        c.strokeStyle = '#5b8cff'; c.lineWidth = 2; c.beginPath();
        c.moveTo(X(p.x), Z(p.z));
        c.lineTo(X(p.x + Math.sin(yaw) * 3), Z(p.z + Math.cos(yaw) * 3)); c.stroke();
      }
      c.strokeStyle = 'rgba(120,150,180,.28)'; c.lineWidth = 1;
      c.strokeRect(.5, .5, W - 1, H - 1);
    },

    /* ----------------------- 每帧更新（差分写 DOM） ----------------------- */
    update: function (dt, ctx) {
      var e = this.el, st = ctx.state;
      if (!e['cqb-phase-tag']) return;

      setText(e['cqb-score-a'], String(st.scoreAtk));
      setText(e['cqb-score-d'], String(st.scoreDef));
      setText(e['cqb-round'], String(st.round));
      setText(e['cqb-phase-tag'], st.phase === 'buy' ? '准备' : st.phase === 'live' ? '交战' : st.phase === 'end' ? '结算' : '加载');
      setText(e['cqb-timer'], U.fmtTime(st.phaseT));
      setText(e['cqb-money'], String(st.money));
      setText(e['cqb-hp-num'], String(Math.max(0, Math.ceil(st.hp))));
      setText(e['cqb-ar-num'], String(st.armor));
      setWidth(e.hpFill, st.hp / CQB.CFG.player.hp * 100);
      setWidth(e.arFill, st.armor / CQB.CFG.player.armorMax * 100);

      var W = CQB.CFG.weapons[st.weapon];
      setText(e['cqb-weapon-name'], W.name.toUpperCase());
      var ammoHtml = st.mag + '<small> / ' + st.reserve + '</small>';
      if (e['cqb-ammo-num'].innerHTML !== ammoHtml) e['cqb-ammo-num'].innerHTML = ammoHtml;
      setText(e['cqb-reload'], st.reloading > 0 ? '换弹中…' : (st.mag === 0 ? '按 ' + CQB.Keys.label('reload') + ' 换弹' : ''));

      /* 英雄 3 技能栏：次数 / 冷却 / 击杀充能 */
      var hero = CQB.Heroes.current(ctx);
      SLOTS.forEach(function (slot) {
        var box = e['sk-' + slot], txt = e['skst-' + slot], cd = e['skcd-' + slot], def = hero.skills[slot];
        if (!box) return;
        if (slot === 'skill_1') {
          var ch = st.charges.skill_1 || 0;
          box.classList.toggle('empty', ch <= 0);
          setText(txt, '×' + ch + ' / ' + def.charges);
          setWidth(cd, ch / def.charges * 100);
        } else if (slot === 'skill_2') {
          var t = CQB.Skills.cdLeft(ctx, slot);
          box.classList.toggle('empty', t > 0);
          setText(txt, t > 0 ? Math.ceil(t) + 's' :
            (CQB.Skills.linkT > 0 ? '生效 ' + Math.ceil(CQB.Skills.linkT) + 's' : 'READY'));
          setWidth(cd, (1 - t / def.cd) * 100);
        } else {
          var ready = st.ultKills >= def.need;
          setWidth(e['ult-' + slot], st.ultKills / def.need * 100);
          box.classList.toggle('ready', ready || st.invisibleT > 0);
          box.classList.toggle('empty', !ready && st.invisibleT <= 0);
          setText(txt, st.invisibleT > 0 ? '隐形 ' + Math.ceil(st.invisibleT) + 's' :
            (ready ? 'READY' : st.ultKills + '/' + def.need + ' 杀'));
          setWidth(cd, st.ultKills / def.need * 100);
        }
      });

      /* 状态行：占点 / 隐形 / 扫描 */
      var status = [];
      if (st.phase === 'live' && !st.captured) status.push('A 点占领 ' + Math.floor(st.capture / CQB.CFG.capture.time * 100) + '%');
      if (st.invisibleT > 0) status.push('幽影潜行 ' + st.invisibleT.toFixed(1) + 's');
      if (CQB.Skills.linkT > 0) status.push('敌影连线 ' + Math.ceil(CQB.Skills.linkT) + 's');
      if (ctx.scans && ctx.scans.length) status.push('扫描目标 ×' + ctx.scans.length);
      setText(e['cqb-status'], status.join('   '));

      /* FPS（设置里可开关） */
      if (st.showFps) {
        e['cqb-fps'].classList.remove('hide');
        setText(e['cqb-fps'], Math.round(ctx.engine.getFps()) + ' FPS');
      } else e['cqb-fps'].classList.add('hide');

      /* 准星扩散与屏幕反馈 */
      this.crossSpread = Math.max(0, this.crossSpread - dt * 34);
      var sp = 6 + this.crossSpread + (ctx.player && ctx.player.crouching ? -2 : 0);
      var cr = e['cqb-cross'];
      if (cr) {
        cr.querySelector('.t').style.top = (20 - sp - 8) + 'px';
        cr.querySelector('.b').style.top = (20 + sp) + 'px';
        cr.querySelector('.l').style.left = (20 - sp - 8) + 'px';
        cr.querySelector('.r').style.left = (20 + sp) + 'px';
      }
      if (this.hitT > 0) { this.hitT -= dt; if (this.hitT <= 0 && e['cqb-hitmark']) e['cqb-hitmark'].className = ''; }
      if (this.flashT > 0) { this.flashT = Math.max(0, this.flashT - dt * 1.8); e['cqb-flash'].style.opacity = Math.min(1, this.flashT).toFixed(3); }
      if (this.dmgT > 0) { this.dmgT = Math.max(0, this.dmgT - dt * 1.6); e['cqb-dmg'].style.opacity = (this.dmgT * 0.85).toFixed(3); }

      for (var i = this.toasts.length - 1; i >= 0; i--) {
        this.toasts[i].t -= dt;
        if (this.toasts[i].t <= 0) { this.toasts.splice(i, 1); this.renderToasts(); }
      }
      if (++this.mapTick % 4 === 0) this.drawMap(ctx);
    }
  };
})(window.CQB);


/* ===== 模块：js/02b-settings.js ===== */
/* =========================================================================
 * 02b-settings.js — 键位映射 + 设置面板（VR OI 设置框架的 CQB 版）
 * -------------------------------------------------------------------------
 * VR OI 把按键硬编码在 e.code 分支里、设置面板只管滑块，没有改键；
 * 这里补上完整的一层动作抽象：
 *   action(语义) -> code[] (KeyboardEvent.code / Mouse0..Mouse2)
 *   - 所有模块只查询 Keys.down / Keys.pressed，不再碰具体键码
 *   - 设置面板列出全部动作，点键帽后按任意键或鼠标键即可重绑
 *   - 冲突自动交换、Esc 取消、localStorage 持久化、可一键恢复默认
 * 另含视角灵敏度 / FOV / 音量 / 静音 / FPS 开关，即改即生效。
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var U = CQB.Util;
  var STORE = 'cqb_settings_v2'; // v2：技能槽从 C/Q/E/X 改为 skill_1/skill_2/ultimate

  /* 动作表：分组 / 语义 / 默认键（数组 = 允许多个物理键触发同一动作） */
  var GROUPS = [
    { name: '移动', list: [
      { id: 'forward', name: '前进', def: ['KeyW'] },
      { id: 'back', name: '后退', def: ['KeyS'] },
      { id: 'left', name: '左移', def: ['KeyA'] },
      { id: 'right', name: '右移', def: ['KeyD'] },
      { id: 'jump', name: '跳跃', def: ['Space'] },
      { id: 'crouch', name: '蹲下', def: ['ControlLeft', 'ControlRight', 'KeyZ'] },
      { id: 'sprint', name: '冲刺', def: ['ShiftLeft', 'ShiftRight'] }
    ] },
    { name: '战斗', list: [
      { id: 'fire', name: '开火', def: ['Mouse0'] },
      { id: 'ads', name: '瞄准', def: ['Mouse2'] },
      { id: 'reload', name: '换弹', def: ['KeyR'] },
      { id: 'tac_throw', name: '投掷战术装备', def: ['KeyE'] },
      { id: 'tac_melee', name: '破门锤近战', def: ['KeyV'] },
      { id: 'skill_1', name: '技能 1（探测球）', def: ['KeyC'] },
      { id: 'skill_2', name: '技能 2（敌影连线）', def: ['KeyQ'] },
      { id: 'ultimate', name: '大招（幽影潜行）', def: ['KeyX'] },
      { id: 'weapon_1', name: '1 号武器', def: ['Digit1'] },
      { id: 'weapon_2', name: '2 号武器', def: ['Digit2'] },
      { id: 'weapon_3', name: '3 号武器', def: ['Digit3'] },
      { id: 'weapon_4', name: '4 号武器', def: ['Digit4'] },
      { id: 'weapon_5', name: '5 号武器', def: ['Digit5'] }
    ] },
    { name: '界面', list: [
      { id: 'shop', name: '回合商店', def: ['KeyB'] },
      { id: 'settings', name: '设置（Esc 释放鼠标）', def: ['Escape'] },
      { id: 'help', name: '帮助', def: ['KeyH'] },
      { id: 'mute', name: '静音切换', def: ['KeyM'] },
      { id: 'map_glb', name: '导入 GLB', def: ['KeyG'] },
      { id: 'map_whitebox', name: '切回白盒', def: ['KeyF'] }
    ] }
  ];

  var ACTIONS = {};
  GROUPS.forEach(function (g) { g.list.forEach(function (a) { ACTIONS[a.id] = a; }); });

  function defaults() {
    var o = {};
    Object.keys(ACTIONS).forEach(function (id) { o[id] = ACTIONS[id].def.slice(); });
    return o;
  }

  var data = {
    keys: defaults(), sens: 10, fov: 68, vol: 55, muted: false, showFps: false,
    minimap: true, audioviz: true
  };

  /* --------------------------- 键名显示 --------------------------- */
  var SPECIAL = {
    Space: '空格', Escape: 'Esc', Tab: 'Tab', Enter: '回车', Backspace: '退格',
    ControlLeft: '左 Ctrl', ControlRight: '右 Ctrl', ShiftLeft: '左 Shift', ShiftRight: '右 Shift',
    AltLeft: '左 Alt', AltRight: '右 Alt', Backquote: '`', CapsLock: 'Caps',
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
    Mouse0: '鼠标左键', Mouse1: '鼠标中键', Mouse2: '鼠标右键', Mouse3: '鼠标侧键1', Mouse4: '鼠标侧键2'
  };
  function codeLabel(code) {
    if (SPECIAL[code]) return SPECIAL[code];
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit\d$/.test(code)) return code.slice(5);
    if (/^Numpad/.test(code)) return '小键盘 ' + code.slice(6);
    if (/^F\d+$/.test(code)) return code;
    return code;
  }

  /* --------------------------- 键位 API --------------------------- */
  var Keys = {
    GROUPS: GROUPS, ACTIONS: ACTIONS,
    data: data,

    codes: function (action) { return data.keys[action] || []; },
    label: function (action) {
      var a = this.codes(action);
      if (!a.length) return '未绑定';
      return codeLabel(a[0]) + (a.length > 1 ? ' +' + (a.length - 1) : '');
    },
    kbd: function (action) { return '<kbd>' + this.label(action) + '</kbd>'; },
    down: function (inp, action) {
      var a = this.codes(action);
      for (var i = 0; i < a.length; i++) if (inp.down[a[i]]) return true;
      return false;
    },
    pressed: function (inp, action) {
      var a = this.codes(action);
      for (var i = 0; i < a.length; i++) if (inp.pressed[a[i]]) return true;
      return false;
    },
    /* 是否需要阻止浏览器默认行为（空格滚动 / 方向键滚动等） */
    shouldPrevent: function (code) {
      /* Tab 不在这里拦：它是否阻止默认行为取决于"在不在对局里"，
         交给 04-player 的 keydown 判断（面板打开时要放行，键盘用户得靠 Tab 切控件） */
      if (/^(Escape|F5|F11|F12|Tab)$/.test(code)) return false;
      var bound = false;
      Object.keys(data.keys).forEach(function (id) { if (data.keys[id].indexOf(code) >= 0) bound = true; });
      return bound;
    },
    /* 冲突：把 code 从别的动作里摘掉，返回被影响的动作名 */
    resolveConflict: function (code, keepAction) {
      var hit = [];
      Object.keys(data.keys).forEach(function (id) {
        if (id === keepAction) return;
        var arr = data.keys[id];
        var idx = arr.indexOf(code);
        if (idx >= 0) { arr.splice(idx, 1); hit.push(ACTIONS[id] ? ACTIONS[id].name : id); }
      });
      return hit;
    }
  };

  /* --------------------------- 设置持久化 --------------------------- */
  function load(ctx) {
    try {
      var raw = JSON.parse(localStorage.getItem(STORE) || '{}');
      if (raw.keys && typeof raw.keys === 'object') {
        Object.keys(ACTIONS).forEach(function (id) {
          var v = raw.keys[id];
          if (Array.isArray(v) && v.every(function (c) { return typeof c === 'string'; })) {
            data.keys[id] = v.slice(0, 4); // 允许空数组 = 该动作被解绑
          } else if (typeof v === 'string' && v) {
            data.keys[id] = [v];
          }
        });
      }
      if (typeof raw.sens === 'number') data.sens = U.clamp(raw.sens, 1, 20);
      if (typeof raw.fov === 'number') data.fov = U.clamp(raw.fov, 55, 100);
      if (typeof raw.vol === 'number') data.vol = U.clamp(raw.vol, 0, 100);
      if (typeof raw.muted === 'boolean') data.muted = raw.muted;
      if (typeof raw.showFps === 'boolean') data.showFps = raw.showFps;
      if (typeof raw.minimap === 'boolean') data.minimap = raw.minimap;
      if (typeof raw.audioviz === 'boolean') data.audioviz = raw.audioviz;
    } catch (e) { /* 存档损坏就用默认值 */ }
    apply(ctx);
  }
  var saveTimer = null;
  function saveNow() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    try { localStorage.setItem(STORE, JSON.stringify(data)); } catch (e) {}
  }
  /* 滑块拖动用防抖；改键 / 开关这类一次性操作立即写入 */
  function save() {
    if (saveTimer) return;
    saveTimer = setTimeout(function () { saveTimer = null; saveNow(); }, 200);
  }
  function apply(ctx) {
    /* 灵敏度滑块 1..20 -> 0.0004..0.005 rad/px */
    CQB.CFG.player.mouseSens = 0.0004 + (data.sens - 1) / 19 * 0.0046;
    ctx.state.fov = data.fov * Math.PI / 180;
    ctx.state.showFps = data.showFps;
    ctx.state.muted = data.muted;
    CQB.CFG.audio.master = data.vol / 100;
    if (CQB.Audio.master) CQB.Audio.master.gain.value = data.muted ? 0 : CQB.CFG.audio.master;
    if (CQB.CFG.hud) {
      CQB.CFG.hud.minimap = data.minimap;
      CQB.CFG.hud.audioviz = data.audioviz;
    }
  }
  function reset(ctx) {
    data.keys = defaults();
    data.sens = 10; data.fov = 68; data.vol = 55; data.muted = false; data.showFps = false;
    data.minimap = true; data.audioviz = true;
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    try { localStorage.removeItem(STORE); } catch (e) {}
    apply(ctx); Settings.sync();
    CQB.UI.toast('设置已恢复默认', 2);
  }

  /* --------------------------- 设置面板 --------------------------- */
  var Settings = {
    pending: null, el: null,

    init: function (dt, ctx) {
      this.build(ctx);
      load(ctx);
      this.sync();
      this.bind(ctx);
    },

    build: function (ctx) {
      var host = document.getElementById('cqb-ui');
      var root = document.createElement('div');
      root.id = 'cqb-settings'; root.className = 'hide cqb-light';
      root.innerHTML = [
        '<div class="pbox">',
        '  <h2>设置</h2>',
        '  <div class="sub2">游戏不会暂停 · 改键立即生效并自动保存 · Esc 关闭</div>',
        '  <div class="row2 top"><button class="btn danger" id="cqb-set-quit">退出对局</button><button class="btn" id="cqb-set-reset">恢复默认</button><button class="btn primary" id="cqb-set-close">返回游戏</button></div>',
        '  <div class="set-title">键位（点击右侧键帽，然后按任意键或鼠标键）</div>',
        '  <div id="cqb-keyrows"></div>',
        '  <div class="set-title">视角与声音</div>',
        '  <div class="setting-row"><label>鼠标灵敏度</label><input type="range" id="cqb-s-sens" min="1" max="20" step="1"><span class="val" id="cqb-v-sens"></span></div>',
        '  <div class="setting-row"><label>视野 FOV</label><input type="range" id="cqb-s-fov" min="55" max="100" step="1"><span class="val" id="cqb-v-fov"></span></div>',
        '  <div class="setting-row"><label>音量</label><input type="range" id="cqb-s-vol" min="0" max="100" step="1"><span class="val" id="cqb-v-vol"></span></div>',
        '  <div class="setting-row"><label>静音</label><div class="toggle" id="cqb-t-mute"></div></div>',
        '  <div class="setting-row"><label>显示 FPS</label><div class="toggle" id="cqb-t-fps"></div></div>',
        '  <div class="setting-row"><label>小地图</label><div class="toggle" id="cqb-t-mm"></div></div>',
        '  <div class="setting-row"><label>声纹条</label><div class="toggle" id="cqb-t-av"></div></div>',
        '  <div class="tip">提示：键位冲突时会自动把旧动作解绑；鼠标键也可绑定到键盘动作。点击画面可重新锁定鼠标。点「返回游戏」或按 Esc 继续。</div>',
        '</div>'
      ].join('\n');
      host.appendChild(root);
      this.el = root;
      this.rows = root.querySelector('#cqb-keyrows');
      this.renderKeys();
    },

    renderKeys: function () {
      var html = '';
      GROUPS.forEach(function (g) {
        html += '<div class="set-title">' + g.name + '</div>';
        g.list.forEach(function (a) {
          var extra = (data.keys[a.id] || []).length > 1 ? ' <span class="sub2">(+' + ((data.keys[a.id] || []).length - 1) + ')</span>' : '';
          html += '<div class="setting-row"><label>' + a.name + extra + '</label><span class="spacer"></span>' +
            '<button class="keycap" data-action="' + a.id + '">' + Keys.label(a.id) + '</button></div>';
        });
      });
      this.rows.innerHTML = html;
    },

    sync: function () {
      if (!this.el) return;
      var q = function (id) { return document.getElementById(id); };
      q('cqb-s-sens').value = data.sens; q('cqb-v-sens').textContent = data.sens.toFixed(0);
      q('cqb-s-fov').value = data.fov; q('cqb-v-fov').textContent = data.fov + '°';
      q('cqb-s-vol').value = data.vol; q('cqb-v-vol').textContent = data.vol + '%';
      q('cqb-t-mute').classList.toggle('on', data.muted);
      q('cqb-t-fps').classList.toggle('on', data.showFps);
      q('cqb-t-mm').classList.toggle('on', data.minimap);
      q('cqb-t-av').classList.toggle('on', data.audioviz);
      this.renderKeys();
    },

    bind: function (ctx) {
      var self = this, root = this.el, q = function (id) { return document.getElementById(id); };

      ['sens', 'fov', 'vol'].forEach(function (k) {
        q('cqb-s-' + k).addEventListener('input', function (e) {
          data[k] = parseFloat(e.target.value);
          apply(ctx); self.sync(); save();
        });
      });
      q('cqb-t-mute').addEventListener('click', function () { data.muted = !data.muted; apply(ctx); self.sync(); saveNow(); });
      q('cqb-t-fps').addEventListener('click', function () { data.showFps = !data.showFps; apply(ctx); self.sync(); saveNow(); });
      q('cqb-t-mm').addEventListener('click', function () { data.minimap = !data.minimap; apply(ctx); self.sync(); saveNow(); });
      q('cqb-t-av').addEventListener('click', function () { data.audioviz = !data.audioviz; apply(ctx); self.sync(); saveNow(); });
      q('cqb-set-reset').addEventListener('click', function () { reset(ctx); });
      q('cqb-set-close').addEventListener('click', function () { self.close(ctx); });
      q('cqb-set-quit').addEventListener('click', function () {
        /* 先收面板再退：退出流程会重建开始界面，面板不关会叠在上面 */
        self.pending = null;
        ctx.state.settingsOpen = false;
        self.el.classList.add('hide');
        if (CQB.quitMatch) CQB.quitMatch(ctx);
        else { CQB.UI.hideOverlay(); CQB.UI.startScreen(ctx); }
      });

      this.rows.addEventListener('click', function (e) {
        var btn = e.target.closest ? e.target.closest('.keycap') : null;
        if (!btn) return;
        if (self.pending) self.cancel();
        self.pending = btn.getAttribute('data-action');
        btn.textContent = '按任意键…'; btn.classList.add('waiting');
        document.addEventListener('keydown', self._capture, true);
        document.addEventListener('mousedown', self._capture, true);
        document.addEventListener('wheel', self._block, true);
      });

      /* Esc 统一管所有面板（浏览器默认 Esc 会释放指针锁，正好配合）。
         v0.9：对局中按 Esc = 释放鼠标 + 打开设置页（取代原来的 O 键）。
         这里 stopImmediatePropagation，避免同一次 keydown 又被 04-player 记成
         settings 动作、导致主循环 handleKeys 再 toggle 一次把面板关掉。 */
      document.addEventListener('keydown', function (e) {
        if (e.code !== 'Escape') return;
        if (self.pending) { e.stopImmediatePropagation(); self.cancel(); return; }
        if (ctx.state.settingsOpen) { e.stopImmediatePropagation(); self.close(ctx); return; }
        if (ctx.state.buyOpen) { e.stopImmediatePropagation(); CQB.UI.setShop(ctx, false); return; }
        if (ctx.state.helpOpen) { e.stopImmediatePropagation(); CQB.UI.closeHelp(ctx); return; }
        if (CQB.Loadout && CQB.Loadout.open) { e.stopImmediatePropagation(); CQB.Loadout.closePanel(ctx); return; }
        /* 对局进行中（界面遮罩已收起）：开设置页 */
        if (!ctx.state.overlay) { e.stopImmediatePropagation(); self.open(ctx); }
      });
    },

    _block: function (e) { e.preventDefault(); e.stopImmediatePropagation(); },

    _capture: function (e) {
      var self = CQB.Settings;
      if (!self.pending) return;
      e.preventDefault(); e.stopImmediatePropagation();
      var code = e.type === 'mousedown' ? 'Mouse' + e.button : e.code;
      if (code === 'Escape') { self.cancel(); return; }
      var action = self.pending;
      var old = data.keys[action].slice();
      var hit = Keys.resolveConflict(code, action);
      data.keys[action] = [code];
      /* 若两个动作完全撞车，把旧键还给被顶掉的那个动作 */
      if (hit.length && old.length) {
        var victim = null;
        Object.keys(ACTIONS).forEach(function (id) {
          if (!victim && hit.indexOf(ACTIONS[id].name) >= 0 && !data.keys[id].length) victim = id;
        });
        if (victim) data.keys[victim] = [old[0]];
      }
      self.cancel();
      saveNow();
      apply(CQB.ctx);
      self.sync();
      CQB.UI.refreshKeyLabels(CQB.ctx);
      CQB.UI.toast(hit.length ? ('已绑定 ' + codeLabel(code) + '（' + hit.join('、') + ' 已解绑）') : ('已绑定 ' + codeLabel(code)), 2);
    },

    cancel: function () {
      this.pending = null;
      document.removeEventListener('keydown', this._capture, true);
      document.removeEventListener('mousedown', this._capture, true);
      document.removeEventListener('wheel', this._block, true);
      this.renderKeys();
    },

    open: function (ctx) {
      if (ctx.state.settingsOpen) return;
      ctx.state.settingsOpen = true;
      CQB.UI.setShop(ctx, false);
      this.el.classList.remove('hide');
      this.sync();
      try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
    },
    close: function (ctx) {
      if (this.pending) this.cancel();
      ctx.state.settingsOpen = false;
      this.el.classList.add('hide');
      if (!ctx.state.overlay) CQB.Player.requestLock(ctx);
    },
    toggle: function (ctx) { if (ctx.state.settingsOpen) this.close(ctx); else this.open(ctx); },

    setMuted: function (ctx, v) {
      data.muted = !!v;
      apply(ctx); this.sync(); saveNow();
    },
  };

  CQB.Keys = Keys;
  CQB.Settings = Settings;
})(window.CQB);


/* ===== 模块：js/02c-tdmhud.js ===== */
/* =========================================================================
 * 02c-tdmhud.js — 团队死斗独立 HUD（计分板 + 结算面板）
 * -------------------------------------------------------------------------
 * 自包含：自己注入 <style id="cqb-tdm-style">，DOM 全部动态创建，
 * 不依赖 css/hud.css，因此本地版与 Babylon Playground 版都能直接工作。
 * 数据来自 ctx.state.tdm（由 07b-tdm.js 维护），事件来自 ctx.bus。
 * 只负责显示：不生成 Bot、不改经济、不写其它模块的状态。
 * ========================================================================= */
(function (CQB) {
  'use strict';

  var STYLE_ID = 'cqb-tdm-style';
  var HUD_ID = 'cqb-tdm-hud';
  var RESULT_ID = 'cqb-tdm-result';
  /* 与 07b-tdm.js 的 DIFFICULTIES 对应；CQB.TDM 存在时以它为准（单一数据源） */
  var DIFF_NAMES = { easy: '新兵', normal: '士兵', hard: '精锐', veteran: '老兵' };

  var CSS = [
    '#cqb-tdm-hud, #cqb-tdm-result { font-family: -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif; }',
    '#cqb-tdm-hud {',
    '  position: absolute; top: 78px; left: 50%; transform: translateX(-50%);',
    '  z-index: 30; min-width: 360px; max-width: 92vw;',
    '  padding: 8px 18px 9px; border-radius: 10px;',
    '  background: rgba(11, 13, 18, .82);',
    '  border: 1px solid rgba(91, 140, 255, .35);',
    '  box-shadow: 0 6px 24px rgba(0, 0, 0, .45);',
    '  color: #e8edf6; text-align: center; pointer-events: none; display: none;',
    '}',
    '#cqb-tdm-hud .tdm-row { display: flex; align-items: center; justify-content: center; gap: 26px; }',
    '#cqb-tdm-hud .tdm-side, #cqb-tdm-hud .tdm-mid { min-width: 84px; }',
    '#cqb-tdm-hud .tdm-lbl { font-size: 10px; letter-spacing: .14em; color: #93a0b5; }',
    '#cqb-tdm-hud .tdm-num, #cqb-tdm-hud .tdm-time { font: 600 24px/1.15 "SF Mono", Consolas, monospace; }',
    '#cqb-tdm-hud .tdm-ally .tdm-num { color: #5b8cff; }',
    '#cqb-tdm-hud .tdm-enemy .tdm-num { color: #ff5f6d; }',
    '#cqb-tdm-hud .tdm-time { color: #ffcc57; }',
    '#cqb-tdm-hud .tdm-hint { margin-top: 6px; font-size: 11px; color: #aab6c8; }',
    '#cqb-tdm-hud .tdm-slide { margin-top: 3px; font-size: 11px; color: #5b8cff; }',
    '#cqb-tdm-result {',
    '  position: absolute; inset: 0; z-index: 60; display: none;',
    '  align-items: center; justify-content: center;',
    '  background: rgba(4, 6, 10, .78); backdrop-filter: blur(5px);',
    '  pointer-events: auto; padding: 16px;',
    '}',
    '#cqb-tdm-result .tdm-card {',
    '  width: 360px; max-width: 92vw; padding: 26px 28px 24px; border-radius: 14px;',
    '  background: rgba(11, 13, 18, .96);',
    '  border: 1px solid rgba(91, 140, 255, .35);',
    '  box-shadow: 0 18px 60px rgba(0, 0, 0, .6);',
    '  text-align: center; color: #e8edf6;',
    '}',
    '#cqb-tdm-result .tdm-title { margin: 0 0 10px; font-size: 30px; font-weight: 700; letter-spacing: .06em; }',
    '#cqb-tdm-result .tdm-title.win { color: #5b8cff; }',
    '#cqb-tdm-result .tdm-title.lose { color: #ff5f6d; }',
    '#cqb-tdm-result .tdm-title.draw { color: #ffcc57; }',
    '#cqb-tdm-result .tdm-score { font: 600 20px/1.3 "SF Mono", Consolas, monospace; margin-bottom: 8px; }',
    '#cqb-tdm-result .tdm-reason { font-size: 13px; color: #c7d2e2; margin-bottom: 4px; min-height: 18px; }',
    '#cqb-tdm-result .tdm-diff { font-size: 12px; color: #93a0b5; margin-bottom: 22px; }',
    '#cqb-tdm-result .tdm-actions { display: flex; gap: 12px; justify-content: center; }',
    '#cqb-tdm-result .tdm-actions button {',
    '  flex: 1; padding: 10px 14px; border-radius: 8px; font-size: 14px;',
    '  border: 1px solid #3a4a68; background: #1a2230; color: #e8edf6;',
    '  cursor: pointer; transition: .15s;',
    '}',
    '#cqb-tdm-result .tdm-actions button:hover { background: #28313f; border-color: #4a5878; transform: translateY(-1px); }',
    '#cqb-tdm-result .tdm-actions button.primary { background: #5b8cff; border-color: #5b8cff; color: #08101f; font-weight: 600; }',
    '#cqb-tdm-result .tdm-actions button.primary:hover { filter: brightness(1.12); }'
  ].join('\n');

  var HUD_HTML = [
    '<div class="tdm-row">',
    '  <div class="tdm-side tdm-ally"><div class="tdm-lbl">我方</div><div class="tdm-num" id="cqb-tdm-ally">0</div></div>',
    '  <div class="tdm-mid"><div class="tdm-lbl">剩余时间</div><div class="tdm-time" id="cqb-tdm-time">05:00</div></div>',
    '  <div class="tdm-side tdm-enemy"><div class="tdm-lbl">敌方</div><div class="tdm-num" id="cqb-tdm-enemy">0</div></div>',
    '</div>',
    '<div class="tdm-hint" id="cqb-tdm-hint">先到 150 杀 / 5 分钟 · 难度：--</div>',
    '<div class="tdm-slide" id="cqb-tdm-slide"></div>'
  ].join('');

  var RESULT_HTML = [
    '<div class="tdm-card">',
    '  <h1 class="tdm-title win" id="cqb-tdm-title">胜利</h1>',
    '  <div class="tdm-score" id="cqb-tdm-score">我方 0 : 0 敌方</div>',
    '  <div class="tdm-reason" id="cqb-tdm-reason"></div>',
    '  <div class="tdm-diff" id="cqb-tdm-diff">难度：--</div>',
    '  <div class="tdm-actions">',
    '    <button type="button" class="primary" id="cqb-tdm-again">再来一局</button>',
    '    <button type="button" id="cqb-tdm-menu">返回主界面</button>',
    '  </div>',
    '</div>'
  ].join('');

  var root = null, result = null, parts = {}, currentCtx = null, barShown = false;

  function setText(node, txt) { if (node && node.textContent !== txt) node.textContent = txt; }

  function fmtTime(t) {
    t = Math.max(0, Math.ceil(t));
    return ('0' + Math.floor(t / 60)).slice(-2) + ':' + ('0' + (t % 60)).slice(-2);
  }

  function difficultyName(id) {
    var list = CQB.TDM && CQB.TDM.DIFFICULTIES;
    if (list) for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].name;
    return DIFF_NAMES[id] || id || '标准';
  }

  /* 再来一局用：优先 ctx.state.difficulty，回退 ctx.state.tdm.difficulty */
  function getDifficulty(ctx) {
    var st = (ctx && ctx.state) || {};
    return st.difficulty || (st.tdm && st.tdm.difficulty) || 'normal';
  }

  function releaseLock() {
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
  }

  function showBar() { if (root && !barShown) { root.style.display = 'block'; barShown = true; } }
  function hideBar() { if (root && barShown) { root.style.display = 'none'; barShown = false; } }

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = CSS;
    (document.head || document.documentElement).appendChild(s);
  }

  function cacheParts() {
    function $ (id) { return document.getElementById(id); }
    parts.ally = $('cqb-tdm-ally');
    parts.enemy = $('cqb-tdm-enemy');
    parts.time = $('cqb-tdm-time');
    parts.hint = $('cqb-tdm-hint');
    parts.slide = $('cqb-tdm-slide');
    parts.rTitle = $('cqb-tdm-title');
    parts.rScore = $('cqb-tdm-score');
    parts.rReason = $('cqb-tdm-reason');
    parts.rDiff = $('cqb-tdm-diff');
    parts.rAgain = $('cqb-tdm-again');
    parts.rMenu = $('cqb-tdm-menu');
  }

  function ensureDom() {
    var host = document.getElementById('cqb-ui');
    if (!host) {
      host = document.createElement('div');
      host.id = 'cqb-ui';
      host.style.position = (CQB.isPlayground && CQB.isPlayground()) ? 'absolute' : 'fixed';
      host.style.inset = '0';
      host.style.zIndex = '20';
      host.style.pointerEvents = 'none';
      (document.body || document.documentElement).appendChild(host);
    }

    root = document.getElementById(HUD_ID);
    if (!root) {
      root = document.createElement('div');
      root.id = HUD_ID;
      root.innerHTML = HUD_HTML;
      host.appendChild(root);
    }
    result = document.getElementById(RESULT_ID);
    if (!result) {
      result = document.createElement('div');
      result.id = RESULT_ID;
      result.innerHTML = RESULT_HTML;
      host.appendChild(result);
    }
    cacheParts();

    if (parts.rAgain && !parts.rAgain._tdmBound) {
      parts.rAgain._tdmBound = true;
      parts.rMenu._tdmBound = true;
      parts.rAgain.onclick = function () {
        releaseLock();
        if (CQB.startTDM) CQB.startTDM(getDifficulty(currentCtx));
        api.hideResult();
      };
      parts.rMenu.onclick = function () {
        releaseLock();
        if (CQB.startTraining) CQB.startTraining();
        api.hideResult();
      };
    }

    /* 默认隐藏：每次 build 都归一化，适配 Playground 反复 Run */
    root.style.display = 'none'; barShown = false;
    result.style.display = 'none';
  }

  var api = {
    build: function (ctx) {
      currentCtx = ctx;
      injectStyle();
      ensureDom();
      if (!ctx.bus || !ctx.bus.on) return;
      ctx.bus.on('tdm:end', function (p) { api.showResult(ctx, p); });
      ctx.bus.on('tdm:start', function () { api.hideResult(); showBar(); });
    },

    update: function (dt, ctx) {
      var st = ctx.state;
      if (st.mode !== 'tdm' || !st.tdm) { hideBar(); return; }
      showBar();
      var t = st.tdm;
      setText(parts.ally, String(t.allyKills));
      setText(parts.enemy, String(t.enemyKills));
      setText(parts.time, fmtTime(t.timeLeft));
      setText(parts.hint, '先到 ' + t.target + ' 杀 / 5 分钟 · 难度：' + difficultyName(t.difficulty));
      setText(parts.slide, st.sliding > 0 ? '滑铲中…' : '');
    },

    showResult: function (ctx, p) {
      if (ctx) currentCtx = currentCtx || ctx;
      p = p || {};
      var winner = p.winner || 'draw';
      var cls = winner === 'ally' ? 'win' : (winner === 'enemy' ? 'lose' : 'draw');
      var title = winner === 'ally' ? '胜利' : (winner === 'enemy' ? '失败' : '平局');
      setText(parts.rTitle, title);
      if (parts.rTitle) parts.rTitle.className = 'tdm-title ' + cls;
      setText(parts.rScore, '我方 ' + (p.allyKills || 0) + ' : ' + (p.enemyKills || 0) + ' 敌方');
      setText(parts.rReason, p.reason || '');
      setText(parts.rDiff, '难度：' + difficultyName(getDifficulty(ctx)));
      if (result) result.style.display = 'flex';
    },

    hideResult: function () {
      if (result) result.style.display = 'none';
    }
  };

  CQB.TDMHUD = api;
})(window.CQB);


/* ===== 模块：js/02d-encyclopedia.js ===== */
/* =========================================================================
 * 02d-encyclopedia.js — 武器图鉴（CODM 风格身体部位伤害图）
 * -------------------------------------------------------------------------
 * 自包含：自己注入 <style id="cqb-enc-style">，全屏面板全部动态创建，
 * 不依赖 css/hud.css（与 02c-tdmhud.js 同一思路），本地版与 Babylon
 * Playground 版都能直接工作。
 * 数据来源（按契约使用，由其它模块填充）：
 *   - CFG.weapons[id]：name/price/dmg/rpm/mag/reserve/auto/spread/reload/
 *     range/recoil/type/parts（parts = {head,neck,chest,stomach,arm,leg,foot} 倍率）
 *   - CFG.bodyParts：7 区域 {label,color,min,max,side?,dx?}
 * 缺失时做防御性合成，保证页面不崩。零外部资源：人体图用纯 SVG 绘制。
 * ========================================================================= */
(function (CQB) {
  'use strict';

  var STYLE_ID = 'cqb-enc-style';
  var ENC_ID = 'cqb-enc';

  /* 部位绘制顺序（自上而下，符合人体） */
  var PART_ORDER = ['head', 'neck', 'chest', 'stomach', 'arm', 'leg', 'foot'];

  /* 人体各部位在 SVG 中的几何（正面剪影，viewBox 0 0 220 392，中线 x=110） */
  var GEO = {
    head:    { shape: 'ellipse', cx: 110, cy: 42,  rx: 27, ry: 31 },
    neck:    { shape: 'rect', x: 97,  y: 70,  w: 26, h: 16, rx: 4 },
    chest:   { shape: 'rect', x: 66,  y: 86,  w: 88, h: 76, rx: 16 },
    stomach: { shape: 'rect', x: 74,  y: 162, w: 72, h: 70, rx: 12 },
    armL:    { shape: 'rect', x: 40,  y: 90,  w: 24, h: 130, rx: 12 },
    armR:    { shape: 'rect', x: 156, y: 90,  w: 24, h: 130, rx: 12 },
    legL:    { shape: 'rect', x: 72,  y: 232, w: 30, h: 118, rx: 12 },
    legR:    { shape: 'rect', x: 118, y: 232, w: 30, h: 118, rx: 12 },
    footL:   { shape: 'rect', x: 62,  y: 350, w: 40, h: 28, rx: 9 },
    footR:   { shape: 'rect', x: 118, y: 350, w: 40, h: 28, rx: 9 }
  };
  /* 逻辑部位 -> 一个或多个几何块 */
  var SHAPES = {
    head: ['head'], neck: ['neck'], chest: ['chest'], stomach: ['stomach'],
    arm: ['armL', 'armR'], leg: ['legL', 'legR'], foot: ['footL', 'footR']
  };
  /* 部位文字标注锚点（成对部位给左右两点） */
  var LABEL = {
    head: [{ x: 110, y: 40 }],
    neck: [{ x: 110, y: 82 }],
    chest: [{ x: 110, y: 120 }],
    stomach: [{ x: 110, y: 196 }],
    arm: [{ x: 52, y: 150 }, { x: 168, y: 150 }],
    leg: [{ x: 87, y: 290 }, { x: 133, y: 290 }],
    foot: [{ x: 82, y: 368 }, { x: 138, y: 368 }]
  };

  /* CFG.bodyParts 缺失时的兜底 7 区域（颜色取自 CODM 风格分区） */
  var DEFAULT_BODY = {
    head:    { label: '头部', color: '#ff5a5a' },
    neck:    { label: '颈部', color: '#ff9a3d' },
    chest:   { label: '胸部', color: '#4f8cff' },
    stomach: { label: '腹部', color: '#37b6e0' },
    arm:     { label: '手臂', color: '#7d5cff' },
    leg:     { label: '腿部', color: '#39c06a' },
    foot:    { label: '脚部', color: '#c9a227' }
  };

  var TYPE_CN = {
    pistol: '手枪', smg: '冲锋枪', rifle: '步枪', sniper: '狙击枪',
    shotgun: '霰弹枪', lmg: '机枪', marksman: '精确射手步枪'
  };

  var state = { selId: null, ctx: null };

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }
  function round(n) { return Math.round(n); }

  function cfg() { return (CQB.CFG || {}); }
  function bodyConfig() { return cfg().bodyParts || DEFAULT_BODY; }

  /* 武器类型中文：优先 w.type，否则按 id/name 推断 */
  function wType(w, id) {
    if (w && w.type) return TYPE_CN[w.type] || w.type;
    var key = (id || '').toLowerCase();
    if (/sniper|operator|狙/.test(key)) return '狙击枪';
    if (/spectre|smg|冲锋/.test(key)) return '冲锋枪';
    if (/vandal|rifle|步枪|突击/.test(key)) return '步枪';
    if (/ghost|classic|手枪|pistol/.test(key)) return '手枪';
    return '武器';
  }

  /* 每部位倍率：优先 w.parts（契约字段），否则由 headMul 合成合理默认 */
  function partsFor(w) {
    if (w && w.parts) return w.parts;
    var hm = (w && w.headMul) || 2.0;
    return {
      head: hm,
      neck: Math.round(hm * 0.7 * 10) / 10,
      chest: 1.0,
      stomach: 0.95,
      arm: 0.7,
      leg: 0.6,
      foot: 0.4
    };
  }

  function shapeSvg(g, fill, stroke, oneshot) {
    var s = '';
    if (g.shape === 'ellipse') {
      s = '<ellipse cx="' + g.cx + '" cy="' + g.cy + '" rx="' + g.rx + '" ry="' + g.ry + '"';
    } else {
      s = '<rect x="' + g.x + '" y="' + g.y + '" width="' + g.w + '" height="' + g.h + '" rx="' + (g.rx || 6) + '"';
    }
    s += ' fill="' + fill + '" fill-opacity="0.30" stroke="' + stroke + '" stroke-width="' + (oneshot ? 3 : 1.4) + '"/>';
    return s;
  }

  /* 生成人体 SVG：7 个彩色区域 + 每个区域标注倍率；一枪死区域红框 + 角标 */
  function buildFigure(w, parts, body, hp) {
    var shapes = '', labels = '', badges = '';
    for (var i = 0; i < PART_ORDER.length; i++) {
      var part = PART_ORDER[i];
      var bp = body[part] || { label: part, color: '#888' };
      var mult = parts[part];
      var dmg = w.dmg * mult;
      var oneshot = dmg >= hp;
      var fill = bp.color, stroke = oneshot ? '#e0243a' : bp.color;
      var geos = SHAPES[part];
      for (var j = 0; j < geos.length; j++) {
        shapes += shapeSvg(GEO[geos[j]], fill, stroke, oneshot);
      }
      /* 部位文字：标签 + 倍率（成对部位左右都标） */
      var pts = LABEL[part];
      for (var k = 0; k < pts.length; k++) {
        var p = pts[k];
        labels += '<text x="' + p.x + '" y="' + (p.y - 4) + '" text-anchor="middle" class="enc-rlabel">' + esc(bp.label) + '</text>';
        labels += '<text x="' + p.x + '" y="' + (p.y + 12) + '" text-anchor="middle" class="enc-rmult">×' + mult + '</text>';
        if (oneshot) {
          badges += '<g class="enc-badge"><rect x="' + (p.x + 18) + '" y="' + (p.y - 22) + '" width="30" height="15" rx="4"/>' +
            '<text x="' + (p.x + 33) + '" y="' + (p.y - 11) + '" text-anchor="middle">一枪死</text></g>';
        }
      }
    }
    return '<svg class="enc-fig" viewBox="0 0 220 392" preserveAspectRatio="xMidYMid meet">' +
      shapes + labels + badges + '</svg>';
  }

  /* 右侧/下方图例：部位 + 倍率 + 实际伤害 + 一枪死标记 */
  function buildLegend(w, parts, body, hp) {
    var rows = '';
    for (var i = 0; i < PART_ORDER.length; i++) {
      var part = PART_ORDER[i];
      var bp = body[part] || { label: part, color: '#888' };
      var mult = parts[part];
      var dmg = round(w.dmg * mult);
      var oneshot = (w.dmg * mult) >= hp;
      rows += '<div class="enc-lrow' + (oneshot ? ' enc-os' : '') + '">' +
        '<span class="enc-sw" style="background:' + bp.color + '"></span>' +
        '<span class="enc-lname">' + esc(bp.label) + '</span>' +
        '<span class="enc-lmult">×' + mult + '</span>' +
        '<span class="enc-ldmg">' + dmg + ' 伤害</span>' +
        (oneshot ? '<span class="enc-osbadge">一枪死</span>' : '') +
        '</div>';
    }
    return '<div class="enc-legend">' +
      '<div class="enc-legend-title">伤害倍率 · 基础伤害 ' + w.dmg + '</div>' +
      rows + '</div>';
  }

  function buildWeaponList(W) {
    var ids = Object.keys(W);
    var html = '';
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i], w = W[id];
      var type = wType(w, id);
      var sel = (id === state.selId) ? ' sel' : '';
      html += '<div class="enc-wcard' + sel + '" data-id="' + esc(id) + '">' +
        '<div class="enc-wname">' + esc(w.name) + '</div>' +
        '<div class="enc-wtype">' + type + '</div>' +
        '<div class="enc-wstats">' +
          '<span>伤害 <b>' + w.dmg + '</b></span>' +
          '<span>射速 <b>' + w.rpm + '</b></span>' +
          '<span>弹匣 <b>' + w.mag + '</b></span>' +
          '<span>射程 <b>' + w.range + '</b></span>' +
          '<span>换弹 <b>' + w.reload + 's</b></span>' +
          '<span>散布 <b>' + w.spread + '</b></span>' +
          '<span>后坐 <b>' + w.recoil + '</b></span>' +
        '</div>' +
        '<div class="enc-wprice">¥ ' + w.price + '</div>' +
      '</div>';
    }
    return html;
  }

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = [
      '#' + ENC_ID + ' { position: fixed; inset: 0; z-index: 1000; overflow: auto;',
      '  font-family: -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;',
      '  background: linear-gradient(180deg, #f0f8ff 0%, #e7f1fb 100%); color: #173a5e; }',
      '#' + ENC_ID + ' *, #' + ENC_ID + ' *::before, #' + ENC_ID + ' *::after { box-sizing: border-box; }',
      '#' + ENC_ID + ' .enc-head { position: sticky; top: 0; z-index: 2; display: flex;',
      '  align-items: center; gap: 14px; padding: 16px 22px;',
      '  background: rgba(240, 248, 255, .92); backdrop-filter: blur(4px);',
      '  border-bottom: 1px solid #cfe3f6; }',
      '#' + ENC_ID + ' .enc-title { margin: 0; font-size: 24px; font-weight: 700; letter-spacing: .04em; }',
      '#' + ENC_ID + ' .enc-title small { font-size: 12px; color: #6e8fae; font-weight: 500; margin-left: 8px; }>',
      '#' + ENC_ID + ' .enc-back { margin-left: auto; padding: 9px 16px; border-radius: 9px;',
      '  border: 1px solid #cfe3f6; background: #fff; color: #173a5e; font-size: 14px;',
      '  cursor: pointer; transition: .15s; }',
      '#' + ENC_ID + ' .enc-back:hover { background: #eaf3fd; border-color: #2f7fd1; }',
      '#' + ENC_ID + ' .enc-body { display: flex; gap: 18px; padding: 18px 22px 28px; align-items: flex-start; flex-wrap: wrap; }',
      '#' + ENC_ID + ' .enc-list { width: 320px; max-width: 92vw; display: flex; flex-direction: column; gap: 10px; }',
      '#' + ENC_ID + ' .enc-wcard { padding: 12px 14px; border-radius: 12px; border: 1px solid #cfe3f6;',
      '  background: #fff; cursor: pointer; transition: .15s; }',
      '#' + ENC_ID + ' .enc-wcard:hover { border-color: #8fc0ec; transform: translateY(-1px); }',
      '#' + ENC_ID + ' .enc-wcard.sel { border-color: #2f7fd1; box-shadow: 0 6px 18px rgba(47, 127, 209, .22); background: #f3f9ff; }',
      '#' + ENC_ID + ' .enc-wname { font-size: 15px; font-weight: 700; }',
      '#' + ENC_ID + ' .enc-wtype { display: inline-block; margin: 3px 0 6px; font-size: 11px; color: #2f7fd1;',
      '  background: #e6f1fd; border-radius: 6px; padding: 1px 8px; }',
      '#' + ENC_ID + ' .enc-wstats { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 11px; color: #6e8fae; }',
      '#' + ENC_ID + ' .enc-wstats b { color: #173a5e; }',
      '#' + ENC_ID + ' .enc-wprice { margin-top: 7px; font-size: 13px; font-weight: 700; color: #c98a16; }',
      '#' + ENC_ID + ' .enc-detail { flex: 1; min-width: 320px; display: flex; gap: 18px; flex-wrap: wrap; }',
      '#' + ENC_ID + ' .enc-figwrap { width: 260px; max-width: 92vw; background: #fff; border: 1px solid #cfe3f6;',
      '  border-radius: 14px; padding: 12px; }',
      '#' + ENC_ID + ' .enc-fig { width: 100%; height: auto; display: block; }',
      '#' + ENC_ID + ' .enc-rlabel { font-size: 11px; fill: #173a5e; font-weight: 600; }',
      '#' + ENC_ID + ' .enc-rmult { font-size: 13px; fill: #0c2747; font-weight: 700; }',
      '#' + ENC_ID + ' .enc-badge rect { fill: #e0243a; }',
      '#' + ENC_ID + ' .enc-badge text { font-size: 10px; fill: #fff; font-weight: 700; }',
      '#' + ENC_ID + ' .enc-legend { flex: 1; min-width: 260px; background: #fff; border: 1px solid #cfe3f6;',
      '  border-radius: 14px; padding: 14px 16px; }',
      '#' + ENC_ID + ' .enc-legend-title { font-size: 14px; font-weight: 700; margin-bottom: 10px; }',
      '#' + ENC_ID + ' .enc-lrow { display: flex; align-items: center; gap: 10px; padding: 7px 6px;',
      '  border-bottom: 1px dashed #e2eef8; font-size: 13px; }',
      '#' + ENC_ID + ' .enc-lrow:last-child { border-bottom: none; }',
      '#' + ENC_ID + ' .enc-sw { width: 14px; height: 14px; border-radius: 4px; flex: none; }',
      '#' + ENC_ID + ' .enc-lname { width: 48px; font-weight: 600; }',
      '#' + ENC_ID + ' .enc-lmult { width: 60px; color: #2f7fd1; font-weight: 700; }',
      '#' + ENC_ID + ' .enc-ldmg { color: #6e8fae; }',
      '#' + ENC_ID + ' .enc-lrow.enc-os { background: #fff1f3; border-radius: 8px; }',
      '#' + ENC_ID + ' .enc-osbadge { margin-left: auto; font-size: 11px; font-weight: 700; color: #fff;',
      '  background: #e0243a; border-radius: 6px; padding: 2px 8px; }'
    ].join('\n');
    (document.head || document.documentElement).appendChild(s);
  }

  function ensureDom() {
    var enc = document.getElementById(ENC_ID);
    if (!enc) {
      enc = document.createElement('div');
      enc.id = ENC_ID;
      enc.className = 'cqb-light';
      (document.body || document.documentElement).appendChild(enc);
    }
    return enc;
  }

  function renderDetail() {
    var W = cfg().weapons || {};
    var w = W[state.selId];
    if (!w) return;
    var body = bodyConfig();
    var parts = partsFor(w);
    var hp = (cfg().player && cfg().player.hp) || 100;
    var detail = document.getElementById('cqb-enc-detail');
    if (!detail) return;
    detail.innerHTML = buildFigure(w, parts, body, hp) + buildLegend(w, parts, body, hp);
  }

  function select(id) {
    var W = cfg().weapons || {};
    if (!W[id]) return;
    state.selId = id;
    var cards = document.querySelectorAll('#' + ENC_ID + ' .enc-wcard');
    Array.prototype.forEach.call(cards, function (c) {
      if (c.getAttribute('data-id') === id) c.classList.add('sel');
      else c.classList.remove('sel');
    });
    renderDetail();
  }

  var api = {
    open: function (ctx) {
      state.ctx = ctx;
      injectStyle();
      var enc = ensureDom();
      var W = cfg().weapons || {};
      var ids = Object.keys(W);
      if (!ids.length) { enc.innerHTML = '<div class="enc-head"><h1 class="enc-title">武器图鉴</h1></div><div style="padding:40px">暂无武器数据</div>'; return; }
      if (!state.selId || !W[state.selId]) state.selId = ids[0];

      enc.innerHTML =
        '<div class="enc-head">' +
          '<h1 class="enc-title">武器图鉴<small>CODM 风格身体部位伤害</small></h1>' +
          '<button type="button" class="enc-back" data-act="back">← 返回主菜单</button>' +
        '</div>' +
        '<div class="enc-body">' +
          '<div class="enc-list">' + buildWeaponList(W) + '</div>' +
          '<div class="enc-detail" id="cqb-enc-detail"></div>' +
        '</div>';

      /* 武器卡片点击 -> 选中并刷新部位图 */
      Array.prototype.forEach.call(enc.querySelectorAll('.enc-wcard'), function (c) {
        c.onclick = function () { select(c.getAttribute('data-id')); };
      });
      /* 返回按钮 -> 回到主菜单 */
      var back = enc.querySelector('.enc-back');
      if (back) back.onclick = function () { api.close(); if (CQB.UI && CQB.UI.startScreen) CQB.UI.startScreen(ctx); };

      renderDetail();
    },

    close: function () {
      var enc = document.getElementById(ENC_ID);
      if (enc && enc.parentNode) enc.parentNode.removeChild(enc);
    }
  };

  CQB.Encyclopedia = api;
})(window.CQB);


/* ===== 模块：js/02e-minimap.js ===== */
/* =========================================================================
 * 02e-minimap.js — ROOM CQB · 小地图（CODM 风格旋转小地图）
 * -------------------------------------------------------------------------
 * V0.6 新增。做法参考 Babylon 官方论坛的成熟结论：静态地图用离屏 canvas
 * 预渲染一次，每帧只做「平移 + 旋转 + drawImage」，比第二相机 / RTT 便宜
 * 得多；小地图随玩家旋转（自机箭头恒指上，COD/CODM 式）。
 *
 * 数据源：ctx.map.walls（03-map.addBox 生成，注释里就写明「同时喂小地图」）。
 * 只画「挡得住站立玩家」的实体（minY<1.55 且 maxY>0.35，与 nav 同判）；
 * 矮掩体（maxY≤1.2）用浅色区分。
 *
 * ★ 隐私规则：绝不显示敌人位置——只画：
 *   - tdm：ctx.bots 里 team==='ally' 且 alive 的队友 bot（蓝点）
 *   - duel3（联机 3v3）：CQB.Net3v3.getTeammates()（蓝点）
 *   出屏队友在边缘画小箭头指示方位。
 *
 * 开关：CFG.hud.minimap（设置面板可切），主菜单 / 结算时自动隐藏。
 * ========================================================================= */
(function (CQB) {
  'use strict';

  var VIEW = 176;          // 小地图边长（CSS px）
  var HALF = VIEW / 2;
  var PPM  = 3.6;          // 屏幕像素 / 米（视野半径 ≈ 24m）
  var SCALE = 3;           // 预渲染 canvas 像素 / 米
  var EDGE = HALF - 10;    // 出屏箭头贴边半径

  var M = {
    mapCv: null,           // 离屏预渲染
    mapOrigin: null,       // 世界 → 预渲染像素 的原点偏移（含 1m 边距）
    cv: null, cx: null,    // 可见 canvas
    inited: false
  };
  CQB.Minimap = M;

  /* ---------------- DOM 注入 ---------------- */
  function ensureDom() {
    if (M.cv) return;
    if (!document.getElementById('cqb-mm-style')) {
      var st = document.createElement('style');
      st.id = 'cqb-mm-style';
      st.textContent =
        '#cqb-minimap{position:fixed;top:12px;left:12px;z-index:55;border-radius:12px;' +
        'border:1px solid rgba(120,150,175,.45);box-shadow:0 3px 14px rgba(0,0,0,.45);' +
        'background:#0b1117;display:none;pointer-events:none;}';
      (document.getElementById('cqb-ui') || document.body).appendChild(st);
    }
    M.cv = document.createElement('canvas');
    M.cv.id = 'cqb-minimap';
    M.cv.width = VIEW; M.cv.height = VIEW;
    M.cv.style.width = VIEW + 'px'; M.cv.style.height = VIEW + 'px';
    (document.getElementById('cqb-ui') || document.body).appendChild(M.cv);
    M.cx = M.cv.getContext('2d');
    M.inited = true;
  }

  /* ---------------- 地图预渲染（map:loaded / 每次切图触发） ---------------- */
  function prerender(ctx) {
    var m = ctx.map;
    if (!m || !m.walls || !m.bounds) return;
    var b = m.bounds, pad = 1;
    var w = Math.ceil((b.maxX - b.minX + pad * 2) * SCALE);
    var h = Math.ceil((b.maxZ - b.minZ + pad * 2) * SCALE);
    if (w <= 0 || h <= 0 || w > 4096 || h > 4096) return;
    var cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    var c = cv.getContext('2d');
    c.fillStyle = '#141c23';
    c.fillRect(0, 0, w, h);
    M.mapOrigin = { x: (b.minX - pad) * SCALE, y: (b.minZ - pad) * SCALE };

    for (var i = 0; i < m.walls.length; i++) {
      var r = m.walls[i];
      /* 与 nav 同判：挡得住站立玩家的才画 */
      if (!(r.minY < 1.55 && r.maxY > 0.35)) continue;
      var low = r.maxY <= 1.2;                      // 矮掩体
      c.fillStyle = low ? '#3c4b57' : '#5a6b78';
      c.fillRect((r.minX - b.minX + pad) * SCALE, (r.minZ - b.minZ + pad) * SCALE,
                 Math.max(1.5, (r.maxX - r.minX) * SCALE), Math.max(1.5, (r.maxZ - r.minZ) * SCALE));
    }
    /* 外框 */
    c.strokeStyle = '#465868'; c.lineWidth = 2;
    c.strokeRect(1, 1, w - 2, h - 2);
    M.mapCv = cv;
  }

  /* ---------------- 工具 ---------------- */
  function norm(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }

  /* 队友列表统一出口：tdm → ally bots；duel3 → 联机队友；其余 → [] */
  function teammates(ctx) {
    var out = [];
    if (ctx.state.mode === 'tdm' && ctx.bots) {
      for (var i = 0; i < ctx.bots.length; i++) {
        var b = ctx.bots[i];
        if (b.team === 'ally' && b.alive !== false && b.pos) {
          out.push({ x: b.pos.x, z: b.pos.z, dead: b.alive === false });
        }
      }
    } else if (ctx.state.mode === 'duel3' && CQB.Net3v3 && CQB.Net3v3.getTeammates) {
      out = CQB.Net3v3.getTeammates();
    }
    return out;
  }

  /* 圆头小箭头（贴边指示出屏队友） */
  function edgeArrow(c, x, y, ang) {
    c.save();
    c.translate(x, y); c.rotate(ang);
    c.fillStyle = '#69b7ff';
    c.beginPath();
    c.moveTo(6, 0); c.lineTo(-4, -4.5); c.lineTo(-4, 4.5);
    c.closePath(); c.fill();
    c.restore();
  }

  /* ---------------- 每帧 ---------------- */
  M.update = function (dt, ctx) {
    if (!M.inited) ensureDom();
    var st = ctx.state;
    var show = CQB.CFG.hud && CQB.CFG.hud.minimap && M.mapCv &&
               !st.overlay && !st.settingsOpen && !(CQB.UI && CQB.UI.menuOpen) && st.phase !== 'loading';
    M.cv.style.display = show ? 'block' : 'none';
    if (!show) return;

    var P = CQB.Player;
    if (!P || !P.pos) return;
    var px = P.pos.x, pz = P.pos.z, yaw = P.yaw || 0;
    var c = M.cx;

    c.clearRect(0, 0, VIEW, VIEW);
    c.fillStyle = '#0b1117';
    c.fillRect(0, 0, VIEW, VIEW);

    /* 旋转角：让玩家朝向恒指屏幕上方（推导见文件头注释） */
    var rot = yaw + Math.PI;
    var k = PPM / SCALE;

    c.save();
    /* 圆角矩形裁剪 */
    c.beginPath();
    var rr = 12;
    c.moveTo(rr, 0);
    c.arcTo(VIEW, 0, VIEW, VIEW, rr);
    c.arcTo(VIEW, VIEW, 0, VIEW, rr);
    c.arcTo(0, VIEW, 0, 0, rr);
    c.arcTo(0, 0, VIEW, 0, rr);
    c.closePath();
    c.clip();

    c.translate(HALF, HALF);
    c.rotate(rot);
    c.scale(k, k);
    c.drawImage(M.mapCv, -(px * SCALE - M.mapOrigin.x), -(pz * SCALE - M.mapOrigin.y));
    c.restore();

    /* 世界 → 小地图屏幕坐标（与上面同一变换，手算点用） */
    function toScreen(wx, wz) {
      var dx = wx - px, dz = wz - pz;
      var cs = Math.cos(rot), sn = Math.sin(rot);
      return { x: HALF + (dx * cs - dz * sn) * PPM, y: HALF + (dx * sn + dz * cs) * PPM };
    }

    /* 视野扇形（自机视野方向提示，CODM 式） */
    c.save();
    c.translate(HALF, HALF);
    c.fillStyle = 'rgba(255,255,255,0.07)';
    c.beginPath();
    c.moveTo(0, 0);
    c.arc(0, 0, 62, -Math.PI / 2 - 0.6, -Math.PI / 2 + 0.6);
    c.closePath();
    c.fill();
    c.restore();

    /* 队友蓝点（★只画队友，绝不画敌人） */
    var mates = teammates(ctx);
    for (var i = 0; i < mates.length; i++) {
      var t = mates[i];
      var s = toScreen(t.x, t.z);
      var dx = s.x - HALF, dy = s.y - HALF;
      var d = Math.hypot(dx, dy);
      if (d <= EDGE) {
        c.fillStyle = '#69b7ff';
        c.strokeStyle = 'rgba(6,12,18,.85)';
        c.lineWidth = 2;
        c.beginPath(); c.arc(s.x, s.y, 4.2, 0, Math.PI * 2); c.fill(); c.stroke();
      } else {
        edgeArrow(c, HALF + dx / d * EDGE, HALF + dy / d * EDGE, Math.atan2(dy, dx));
      }
    }

    /* 自机箭头（白，恒指上） */
    c.save();
    c.translate(HALF, HALF);
    c.fillStyle = '#ffffff';
    c.strokeStyle = 'rgba(6,12,18,.9)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(0, -7); c.lineTo(5.5, 6); c.lineTo(0, 3); c.lineTo(-5.5, 6);
    c.closePath(); c.fill(); c.stroke();
    c.restore();

    /* 北向指示：把「北」画到旋转后的正确位置 */
    var n = toScreen(px, pz - 6);      // 北 = -Z 方向取一点
    var nx = n.x - HALF, ny = n.y - HALF;
    var nd = Math.hypot(nx, ny) || 1;
    c.save();
    c.translate(HALF + nx / nd * (EDGE - 2), HALF + ny / nd * (EDGE - 2));
    c.fillStyle = '#9fe6b0';
    c.font = 'bold 10px Consolas,monospace';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('N', 0, 0);
    c.restore();
  };

  /* 事件：切图后重预渲染（由 08-main 注册或此处直接挂 bus） */
  CQB.registerLate = CQB.registerLate || {};
  M.hookBus = function (ctx) {
    if (!ctx || !ctx.bus) return;
    ctx.bus.on('map:loaded', function () { M.mapCv = null; });
    /* map:loaded 由 Map.buildWhitebox 发出；factory/dock/nuketown 走 addBox 路径
       时地图内容在 build 返回前就绪 —— 保险起见每帧发现 walls 变化也重建 */
    M._wallCount = -1;
  };

  /* 每帧开头（update 内）：walls 数量变了 → 重预渲染 */
  var _origUpdate = M.update;
  M.update = function (dt, ctx) {
    if (!M.inited) ensureDom();
    var wc = ctx.map && ctx.map.walls ? ctx.map.walls.length : -1;
    if (wc !== M._wallCount) {
      M._wallCount = wc;
      if (wc > 0) prerender(ctx);
    }
    _origUpdate(dt, ctx);
  };
})(window.CQB);


/* ===== 模块：js/02f-audioviz.js ===== */
/* =========================================================================
 * 02f-audioviz.js — ROOM CQB · 声纹条（三角洲行动 / 暗区突围风格）
 * -------------------------------------------------------------------------
 * V0.6 新增。思路：包装 CQB.Audio.play，拦截一切「带世界坐标的声音事件」
 * （bot 枪声 / bot 脚步 / 联机远端枪声 / 换弹 / 雷点等），按
 *   - 距离包络（与音效同款 (1-d/maxDist)^2）
 *   - 声像 pan（右向量投影，左负右正）
 *   - 敌我：★只显示敌方动静（队友 / 自己的声音一律不进声纹条）
 * 汇成噪声事件流，驱动底部中央的「声纹波形条」：
 *   - 波形振幅 = 当前噪声包络（有动静立刻起尖峰，指数衰减回落）
 *   - 能量左右偏移 = pan（敌在左 → 波形能量偏左，参考三角洲的声纹表现）
 *   - 颜色：敌方红（队友 / 自身不显示 —— 自家枪声不带 pos，天然过滤）
 * 另在波形条两端画方向箭头：侧后方有敌情时亮起（左响闪左，右响闪右）。
 *
 * 零侵入：不改任何调用点（仅 05c-teamai 的两处声音补 team 标记）；
 * 开关 CFG.hud.audioviz（设置面板可切）；主菜单自动隐藏。
 * ========================================================================= */
(function (CQB) {
  'use strict';

  var W = 380, H = 64;          // 声纹条尺寸（CSS px）
  var BARS = 47;                // 波形柱数
  var BW = 6, GAP = 2;          // 柱宽 / 间隙
  var MAXDIST = 34;             // 与 CFG.audio.maxDist 一致

  var V = {
    cv: null, cx: null,
    level: 0,                   // 当前包络 0..1.2
    pan: 0,                     // 平滑后的左右偏向
    panT: 0,                    // 包络存在的偏向权重（无声音时归中）
    hist: [],                   // {v, team} 采样历史
    noises: [],                 // 活动噪声事件（方向箭头用）
    lastTeam: 0                 // -1 队友 / 1 敌方（最近一次主导）
  };
  CQB.AudioViz = V;

  /* ---------------- DOM ---------------- */
  function ensureDom() {
    if (V.cv) return;
    if (!document.getElementById('cqb-av-style')) {
      var st = document.createElement('style');
      st.id = 'cqb-av-style';
      st.textContent =
        '#cqb-audioviz{position:fixed;bottom:14px;left:50%;transform:translateX(-50%);' +
        'z-index:55;border-radius:10px;border:1px solid rgba(120,150,175,.35);' +
        'background:rgba(8,13,19,.62);display:none;pointer-events:none;}';
      (document.getElementById('cqb-ui') || document.body).appendChild(st);
    }
    V.cv = document.createElement('canvas');
    V.cv.id = 'cqb-audioviz';
    V.cv.width = W; V.cv.height = H;
    V.cv.style.width = W + 'px'; V.cv.style.height = H + 'px';
    (document.getElementById('cqb-ui') || document.body).appendChild(V.cv);
    V.cx = V.cv.getContext('2d');
  }

  /* ---------------- 噪声事件分类 ---------------- */
  var LOUD = {
    gun: 1.0, botgun: 1.0,
    footstep: 0.42,
    reload: 0.28, deny: 0.2, buy: 0.2,
    flash: 0.8, explosion: 1.2, smoke: 0.4,
    impact: 0        /* 自家子弹着弹点（pos=命中点），不计入声纹 */
  };

  function onNoise(id, opt) {
    var lv = LOUD[id] !== undefined ? LOUD[id] : 0.3;
    if (!lv || !opt || !opt.pos) return;
    var P = CQB.Player;
    if (!P || !P.pos || !CQB.Audio.listener) return;
    var L = CQB.Audio.listener;
    var dx = opt.pos.x - L.x, dz = opt.pos.z - L.z;
    var d = Math.hypot(dx, dz);
    if (d < 2.2) return;                              // 贴脸（多半是自己）忽略
    if (opt.team === 'ally') return;                  // ★队友声纹不显示（只提示敌方动静）
    var g = Math.pow(Math.max(0, 1 - d / MAXDIST), 2);
    if (g < 0.004) return;
    var team = opt.team === 'ally' ? -1 : 1;          // 未标注按敌方
    var ev = {
      lv: lv * g * 1.35,
      pan: d > 0.5 ? (dx * L.rx + dz * L.rz) / d : 0, // 右向量投影
      team: team, age: 0
    };
    V.noises.push(ev);
    if (V.noises.length > 24) V.noises.shift();
    V.level = Math.min(1.25, V.level + ev.lv);
    V.pan = V.pan * 0.4 + ev.pan * 0.6;
    V.panT = 1;
    V.lastTeam = team;
  }

  /* ---------------- 包装 Audio.play（一次） ---------------- */
  function wrap() {
    if (!CQB.Audio || CQB.Audio.__vizWrapped) return;
    CQB.Audio.__vizWrapped = true;
    var orig = CQB.Audio.play;
    CQB.Audio.play = function (id, opt) {
      try { onNoise(id, opt); } catch (e) {}
      return orig.apply(this, arguments);
    };
  }

  /* ---------------- 每帧 ---------------- */
  V.update = function (dt, ctx) {
    ensureDom();
    var st = ctx.state;
    var show = CQB.CFG.hud && CQB.CFG.hud.audioviz && !st.overlay &&
               !(CQB.UI && CQB.UI.menuOpen) && !st.settingsOpen && st.phase !== 'loading';
    V.cv.style.display = show ? 'block' : 'none';
    if (!show) return;

    /* 包络衰减 + 噪声事件老化 */
    V.level *= Math.exp(-dt * 2.8);
    if (V.level < 0.003) { V.level = 0; V.panT = Math.max(0, V.panT - dt * 3); }
    for (var i = V.noises.length - 1; i >= 0; i--) {
      V.noises[i].age += dt;
      if (V.noises[i].age > 1.0) V.noises.splice(i, 1);
    }

    /* 采样入历史（每帧一条，保留最近 BARS 条） */
    V.hist.push({ v: V.level, team: V.lastTeam });
    if (V.hist.length > BARS) V.hist.shift();

    var c = V.cx;
    c.clearRect(0, 0, W, H);
    var mid = H / 2;

    /* 噪声能量整体左右偏移：敌在左 → 波形往左挤 */
    var shift = V.pan * 26 * V.panT;

    /* 波形柱（上下对称，三角洲式） */
    for (var b = 0; b < BARS; b++) {
      var s = V.hist[b] || { v: 0, team: 1 };
      var hgt = Math.max(1.5, s.v * (H * 0.36));
      var x = 6 + b * (BW + GAP) + shift;
      if (x < 4 || x > W - BW - 4) continue;
      var flick = s.v > 0.02 ? (0.82 + 0.18 * Math.sin(ctx.time * 40 + b)) : 0.5;
      c.fillStyle = s.team < 0
        ? 'rgba(105,183,255,' + (0.85 * flick) + ')'
        : 'rgba(255,107,87,' + (0.9 * flick) + ')';
      c.fillRect(x, mid - hgt, BW, hgt * 2);
    }

    /* 中线 */
    c.fillStyle = 'rgba(160,180,200,0.28)';
    c.fillRect(4, mid - 0.5, W - 8, 1);

    /* 方向箭头：侧向有动静时在对应端点亮起 */
    for (var n = 0; n < V.noises.length; n++) {
      var ev = V.noises[n];
      if (Math.abs(ev.pan) < 0.28) continue;
      var a = Math.max(0, 1 - ev.age / 1.0);
      var right = ev.pan > 0;
      var ax = right ? W - 12 : 12;
      var dir = right ? 1 : -1;
      c.fillStyle = ev.team < 0
        ? 'rgba(105,183,255,' + a + ')'
        : 'rgba(255,107,87,' + a + ')';
      c.beginPath();
      c.moveTo(ax + 5 * dir, mid - 6);
      c.lineTo(ax + 5 * dir, mid + 6);
      c.lineTo(ax - 4 * dir, mid);
      c.closePath(); c.fill();
    }
  };

  /* 模块加载即包装（晚于 01-core） */
  wrap();
})(window.CQB);


/* ===== 模块：js/03-map.js ===== */
/* =========================================================================
 * 03-map.js — GLB 地图加载模块 + 白盒教学楼生成器
 * -------------------------------------------------------------------------
 * 1) 视觉与碰撞同源：addBox() 一次调用同时产出 Babylon Mesh 与 Rapier 固定
 *    碰撞体，避免 VR OI 里「几何生成」和「碰撞注册」两套数据不同步的老坑。
 * 2) 外部 GLB：SceneLoader 导入 -> 取世界坐标顶点 -> ColliderDesc.convexHull
 *    生成凸包碰撞体；凸包失败自动退 trimesh / AABB。支持 URL / 本地 File /
 *    ?map=xxx.glb 三种入口，导入后自动重建 A* 栅格与出生点。
 * 3) 白盒优先：全部是 Box + 共享 StandardMaterial，freezeWorldMatrix，
 *    静态几何不参与每帧计算，碰撞性能优先。
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var U = CQB.Util, P = CQB.Physics;

  var MAP = {
    /* ---------------------- 对外 API ---------------------- */
    init: function (dt, ctx) {
      ctx.map = { walls: [], bodies: [], meshes: [], bounds: null, grid: null, cell: 0.6, spawnAtk: null, spawnDef: [], cover: [] };
      this.buildWhitebox(ctx);
    },

    /* 一个函数产出视觉 + 碰撞；wall 数据同时喂 A* 与小地图 */
    addBox: function (ctx, o) {
      var hx = o.w / 2, hy = o.h / 2, hz = o.d / 2;
      var r = P.staticBox(ctx, {
        x: o.x, y: o.y + hy, z: o.z, hx: hx, hy: hy, hz: hz,
        color: o.color || '#8d979b', kind: o.kind || 'wall', tag: o.tag || '',
        matOpts: o.matOpts, visual: o.visual !== false, friction: 0.8
      });
      ctx.map.meshes.push(r.mesh); ctx.map.bodies.push(r.body);
      var rec = {
        minX: o.x - hx, maxX: o.x + hx, minY: o.y, maxY: o.y + o.h,
        minZ: o.z - hz, maxZ: o.z + hz, kind: o.kind || 'wall', tag: o.tag || ''
      };
      ctx.map.walls.push(rec);
      /* 只有「挡得住站立玩家」的实体才进导航障碍表 */
      if (o.nav !== false && rec.minY < 1.55 && rec.maxY > 0.35) {
        if (!ctx.map.navRects) ctx.map.navRects = [];
        ctx.map.navRects.push(rec);
      }
      return r;
    },

    /* ---------------------- 白盒：深外宝教学楼 ---------------------- */
    buildWhitebox: function (ctx) {
      this.clear(ctx, true);
      var m = ctx.map;
      m.bounds = { minX: -24, maxX: 24, minZ: -13, maxZ: 13 };
      var H = 3.2, T = 0.2, DOOR = 1.8, DOOR_H = 2.2;
      var rooms = [[-20, -8], [-6, 6], [8, 20]];
      var i, side, a, b, mx;

      /* 地板网格（纯视觉，碰撞由 Physics.create 的地面 cuboid 提供） */
      var g = BABYLON.MeshBuilder.CreateGround('cqb-floor', { width: 48, height: 26 }, ctx.scene);
      var grid = new BABYLON.DynamicTexture('cqb-grid', { width: 128, height: 128 }, ctx.scene, false);
      var c = grid.getContext();
      c.fillStyle = '#2a343a'; c.fillRect(0, 0, 128, 128);
      c.strokeStyle = '#3d4b51'; c.lineWidth = 2;
      c.strokeRect(1, 1, 126, 126);
      grid.update(); grid.uScale = 48; grid.vScale = 26;
      var gm = U.mat(ctx, '#39454b'); gm.diffuseTexture = grid;
      g.material = gm; g.position.y = 0.005; g.isPickable = false;
      g.freezeWorldMatrix();
      m.meshes.push(g);

      /* 走廊两侧长墙：按「墙-门-墙」分段，门楣高于视线不注册导航障碍 */
      for (side = -1; side <= 1; side += 2) {
        var wz = side * 2;
        for (i = 0; i < rooms.length; i++) {
          a = rooms[i][0]; b = rooms[i][1]; mx = (a + b) / 2;
          var leftW = mx - DOOR / 2 - a;
          this.addBox(ctx, { x: a + leftW / 2, y: 0, z: wz, w: leftW, h: H, d: T, color: '#a7b1b4', tag: 'wall-corridor' });
          var rightW = b - (mx + DOOR / 2);
          this.addBox(ctx, { x: mx + DOOR / 2 + rightW / 2, y: 0, z: wz, w: rightW, h: H, d: T, color: '#a7b1b4', tag: 'wall-corridor' });
          this.addBox(ctx, { x: mx, y: DOOR_H, z: wz, w: DOOR, h: H - DOOR_H, d: T, color: '#7d898d', tag: 'lintel', nav: false });
          /* 门框视觉提示 */
          this.addBox(ctx, { x: mx - DOOR / 2 - 0.06, y: 0, z: wz, w: 0.12, h: DOOR_H, d: 0.26, color: '#ffc766', tag: 'doorframe', visual: true, nav: false });
          this.addBox(ctx, { x: mx + DOOR / 2 + 0.06, y: 0, z: wz, w: 0.12, h: DOOR_H, d: 0.26, color: '#ffc766', tag: 'doorframe', visual: true, nav: false });
        }
      }

      /* 教室外轮廓：外墙 + 每间教室的左右隔墙（所有边界都封死） */
      for (side = -1; side <= 1; side += 2) {
        var z0 = side < 0 ? -11 : 2, z1 = side < 0 ? -2 : 11;
        var cz = (z0 + z1) / 2, cd = Math.abs(z1 - z0);
        var outerZ = side < 0 ? -11 : 11;
        this.addBox(ctx, { x: 0, y: 0, z: outerZ, w: 44, h: H, d: T, color: '#98a3a7', tag: 'wall-outer' });
        var edges = [];
        for (i = 0; i < rooms.length; i++) edges.push(rooms[i][0], rooms[i][1]);
        for (var ei = 0; ei < edges.length; ei++) {
          this.addBox(ctx, { x: edges[ei], y: 0, z: cz, w: T, h: H, d: cd, color: '#8d979b', tag: 'wall-room' });
        }
      }
      /* 补齐教室之间 2m 缺口对应的走廊墙，让走廊只通过 6 个门洞连教室 */
      var gaps = [[-8, -6], [6, 8]];
      for (var gi = 0; gi < gaps.length; gi++) {
        for (side = -1; side <= 1; side += 2) {
          this.addBox(ctx, {
            x: (gaps[gi][0] + gaps[gi][1]) / 2, y: 0, z: side * 2,
            w: gaps[gi][1] - gaps[gi][0], h: H, d: T,
            color: '#a7b1b4', tag: 'wall-corridor'
          });
        }
      }
      /* 走廊东西端墙 */
      this.addBox(ctx, { x: -22, y: 0, z: 0, w: T, h: H, d: 4, color: '#98a3a7', tag: 'wall-end' });
      this.addBox(ctx, { x: 22, y: 0, z: 0, w: T, h: H, d: 4, color: '#98a3a7', tag: 'wall-end' });

      /* 教室内：课桌掩体、讲台、柜子（掩体高度 0.78，蹲下会被完全挡住） */
      for (side = -1; side <= 1; side += 2) {
        for (i = 0; i < rooms.length; i++) {
          a = rooms[i][0]; b = rooms[i][1]; mx = (a + b) / 2;
          var zc = side < 0 ? -6.5 : 6.5;
          var offsets = [-3.6, 0, 3.6], zoffs = [zc - 2.1, zc + 2.1];
          for (var oi = 0; oi < offsets.length; oi++) {
            for (var zi = 0; zi < zoffs.length; zi++) {
              this.addBox(ctx, { x: mx + offsets[oi], y: 0, z: zoffs[zi], w: 1.5, h: 0.78, d: 0.75, color: '#4d7c86', kind: 'cover', tag: 'desk' });
              m.cover.push({ x: mx + offsets[oi], z: zoffs[zi] });
            }
          }
          this.addBox(ctx, { x: mx, y: 0, z: side < 0 ? -9.5 : 9.5, w: 2.6, h: 0.95, d: 0.8, color: '#5d6f75', kind: 'cover', tag: 'podium' });
          this.addBox(ctx, { x: b - 0.9, y: 0, z: side < 0 ? -3.2 : 3.2, w: 1.0, h: 1.7, d: 0.6, color: '#6b7478', tag: 'cabinet' });
        }
      }

      /* 走廊掩体：两处半高隔断，形成 peek 转角 */
      this.addBox(ctx, { x: -10, y: 0, z: -1.1, w: 0.35, h: 1.25, d: 1.6, color: '#556a70', kind: 'cover', tag: 'barricade' });
      this.addBox(ctx, { x: 10, y: 0, z: 1.1, w: 0.35, h: 1.25, d: 1.6, color: '#556a70', kind: 'cover', tag: 'barricade' });

      /* 天花板：给室内一个封闭感，同时防止跳出地图 */
      var ceil = BABYLON.MeshBuilder.CreateBox('cqb-ceil', { width: 44, height: 0.12, depth: 26 }, ctx.scene);
      ceil.position.set(0, H + 0.06, 0);
      ceil.material = U.mat(ctx, '#6d797e'); ceil.isPickable = false; ceil.freezeWorldMatrix();
      m.meshes.push(ceil);
      var ceilBody = P.staticBox(ctx, { x: 0, y: H + 0.06, z: 0, hx: 22, hy: 0.06, hz: 13, kind: 'ceiling', tag: 'ceiling', visual: false });
      m.bodies.push(ceilBody.body);

      /* A 点占领区（视觉圆盘 + 光柱，无碰撞） */
      var cp = CQB.CFG.capture.center, capR = CQB.CFG.capture.radius;
      var disc = BABYLON.MeshBuilder.CreateDisc('cqb-site', { radius: capR, tessellation: 40 }, ctx.scene);
      disc.rotation.x = Math.PI / 2; disc.position.set(cp.x, 0.02, cp.z);
      disc.material = U.mat(ctx, '#ffc766', { alpha: 0.22, backFaceCulling: false });
      disc.isPickable = false; m.meshes.push(disc);
      var beam = BABYLON.MeshBuilder.CreateCylinder('cqb-site-beam', { height: 2.6, diameter: 0.12, tessellation: 8 }, ctx.scene);
      beam.position.set(cp.x, 1.3, cp.z);
      beam.material = U.mat(ctx, '#ffc766', { alpha: 0.55, emissive: '#ffc766' });
      beam.isPickable = false; m.meshes.push(beam);

      /* 灯光：无阴影、无后处理，纯白盒 */
      var hemi = new BABYLON.HemisphericLight('cqb-hemi', U.v3(0, 1, 0), ctx.scene);
      hemi.intensity = 0.92; hemi.groundColor = new BABYLON.Color3(0.18, 0.21, 0.24);
      for (i = -2; i <= 2; i++) {
        var pl = new BABYLON.PointLight('cqb-l' + i, U.v3(i * 9, 2.85, 0), ctx.scene);
        pl.intensity = 0.32; pl.range = 14;
      }

      /* 出生点：进攻方走廊西端，防守方分散在教室 */
      m.spawnAtk = { x: -19, y: 0.9, z: 0 };
      m.spawnDef = [
        { x: -13, y: 0.9, z: -7.6 }, { x: 0, y: 0.9, z: -7.6 },
        { x: 13, y: 0.9, z: 7.6 }, { x: 0, y: 0.9, z: 7.6 },
        { x: -13, y: 0.9, z: 7.6 }, { x: 13, y: 0.9, z: -7.6 }
      ];
      this.rebuildNav(ctx);
    },

    /* ---------------------- 导航栅格（Bot A* 用） ---------------------- */
    rebuildNav: function (ctx) {
      var m = ctx.map, b = m.bounds, cell = m.cell;
      var nx = Math.ceil((b.maxX - b.minX) / cell), nz = Math.ceil((b.maxZ - b.minZ) / cell);
      var blocked = new Uint8Array(nx * nz);
      var rects = m.navRects || [];
      var R = 0.36; // Bot 半径
      for (var iz = 0; iz < nz; iz++) {
        for (var ix = 0; ix < nx; ix++) {
          var x = b.minX + (ix + 0.5) * cell, z = b.minZ + (iz + 0.5) * cell;
          for (var k = 0; k < rects.length; k++) {
            var r = rects[k];
            if (x > r.minX - R && x < r.maxX + R && z > r.minZ - R && z < r.maxZ + R) { blocked[iz * nx + ix] = 1; break; }
          }
        }
      }
      m.grid = { nx: nx, nz: nz, blocked: blocked, cell: cell, minX: b.minX, minZ: b.minZ };
    },

    worldToCell: function (ctx, x, z) {
      var g = ctx.map.grid;
      return {
        ix: U.clamp(Math.floor((x - g.minX) / g.cell), 0, g.nx - 1),
        iz: U.clamp(Math.floor((z - g.minZ) / g.cell), 0, g.nz - 1)
      };
    },
    cellToWorld: function (ctx, ix, iz) {
      var g = ctx.map.grid;
      return { x: g.minX + (ix + 0.5) * g.cell, z: g.minZ + (iz + 0.5) * g.cell };
    },
    isBlocked: function (ctx, ix, iz) {
      var g = ctx.map.grid;
      if (ix < 0 || iz < 0 || ix >= g.nx || iz >= g.nz) return true;
      return g.blocked[iz * g.nx + ix] === 1;
    },

    /* ---------------------- 清理（保留地面） ---------------------- */
    clear: function (ctx, keepGround) {
      var m = ctx.map; if (!m) return;
      for (var i = 0; i < m.bodies.length; i++) P.removeBody(ctx, m.bodies[i]);
      for (var j = 0; j < m.meshes.length; j++) if (m.meshes[j]) m.meshes[j].dispose();
      m.bodies = []; m.meshes = []; m.walls = []; m.navRects = []; m.cover = [];
      /* 灯光每次重建：反复切换白盒 / GLB 时不能累积点光源（Babylon 同时灯数有限） */
      var lights = ctx.scene.lights.slice();
      for (var l = 0; l < lights.length; l++) {
        if (lights[l].name === 'cqb-hemi' || lights[l].name.indexOf('cqb-l') === 0) lights[l].dispose();
      }
      if (!keepGround) {
        /* 天花板等额外刚体也一并清掉 */
        var rm = [];
        ctx.colliders.forEach(function (v) { if (v.tag === 'ceiling' || v.kind === 'ceiling') rm.push(v.body); });
        for (var k = 0; k < rm.length; k++) P.removeBody(ctx, rm[k]);
      }
    },

    /* ---------------------- 外部 GLB 导入 ---------------------- */
    importMesh: function (ctx, url) {
      var SL = BABYLON.SceneLoader;
      if (SL && typeof SL.ImportMeshAsync === 'function') {
        return SL.ImportMeshAsync('', '', url, ctx.scene, null, '.glb');
      }
      if (typeof BABYLON.ImportMeshAsync === 'function') {
        return BABYLON.ImportMeshAsync(url, ctx.scene, { pluginExtension: '.glb' });
      }
      return Promise.reject(new Error('当前 Babylon 版本没有 GLB 导入器'));
    },

    /* 取世界坐标顶点 + 索引；白盒 GLB 通常顶点很少，超限则降采样 */
    meshGeometry: function (mesh) {
      var pos = mesh.getVerticesData(BABYLON.VertexBuffer.PositionKind);
      if (!pos || pos.length < 9 || mesh.getTotalVertices() < 3) return null;
      mesh.computeWorldMatrix(true);
      var wm = mesh.getWorldMatrix();
      var n = pos.length / 3, step = Math.max(1, Math.ceil(n / 4000));
      var out = [], tmp = new BABYLON.Vector3(0, 0, 0);
      for (var i = 0; i < n; i += step) {
        BABYLON.Vector3.TransformCoordinatesFromFloatsToRef(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], wm, tmp);
        out.push(tmp.x, tmp.y, tmp.z);
      }
      var ind = mesh.getIndices();
      var bb = mesh.getBoundingInfo().boundingBox;
      return {
        points: new Float32Array(out),
        indices: ind ? new Uint32Array(ind) : null,
        count: out.length / 3,
        minX: bb.minimumWorld.x, maxX: bb.maximumWorld.x,
        minY: bb.minimumWorld.y, maxY: bb.maximumWorld.y,
        minZ: bb.minimumWorld.z, maxZ: bb.maximumWorld.z
      };
    },

    /* 核心：给 GLB 网格生成凸包碰撞体（mode 可强制 trimesh / aabb） */
    addHull: function (ctx, mesh, mode) {
      var geo = this.meshGeometry(mesh);
      if (!geo) return null;
      var r = P.staticHull(ctx, {
        points: geo.points, indices: geo.indices, force: mode,
        cx: (geo.minX + geo.maxX) / 2, cy: (geo.minY + geo.maxY) / 2, cz: (geo.minZ + geo.maxZ) / 2,
        hx: Math.max(0.02, (geo.maxX - geo.minX) / 2),
        hy: Math.max(0.02, (geo.maxY - geo.minY) / 2),
        hz: Math.max(0.02, (geo.maxZ - geo.minZ) / 2),
        mesh: mesh, tag: 'glb:' + mesh.name,
        kind: /floor|ground|地面|地板/i.test(mesh.name) ? 'floor' : 'wall'
      });
      ctx.map.bodies.push(r.body);
      ctx.map.meshes.push(mesh);
      var wall = { minX: geo.minX, maxX: geo.maxX, minY: geo.minY, maxY: geo.maxY, minZ: geo.minZ, maxZ: geo.maxZ, kind: r.shape, tag: 'glb' };
      ctx.map.walls.push(wall);
      ctx.map.navRects = ctx.map.navRects || [];
      /* 地板类不进障碍表，否则整张图会被封死 */
      if (geo.minY < 1.55 && geo.maxY > 0.5) ctx.map.navRects.push(wall);
      return r;
    },

    /**
     * 载入外部 GLB 地图。
     * @param {object} ctx  全局上下文
     * @param {string|File} src  外部 URL / 用户选择的 .glb 文件
     * @param {object} opts {colliderMode:'convexHull'|'trimesh'|'aabb'|'none', only:RegExp, scale:number}
     */
    loadGLB: async function (ctx, src, opts) {
      opts = opts || {};
      var isFile = typeof src !== 'string';
      var url = isFile ? URL.createObjectURL(src) : src;
      var label = isFile ? src.name : src;
      CQB.UI.toast('正在导入 GLB：' + label, 3);
      try {
        await CQB.ensureLoaders(ctx);
        var res = await this.importMesh(ctx, url);
        var meshes = (res.meshes || []).filter(function (m) { return m.getTotalVertices && m.getTotalVertices() > 0; });
        if (!meshes.length) throw new Error('GLB 里没有可用网格');

        /* 清掉白盒，但保留 Rapier 地面 */
        this.clear(ctx, false);
        var skip = /nocoll|decor|volume|light|trigger/i, only = opts.only || null;
        var mode = opts.colliderMode || 'convexHull';
        var made = 0, shapes = {};
        for (var i = 0; i < meshes.length; i++) {
          var mesh = meshes[i];
          mesh.isPickable = false;
          if (!mesh.material) mesh.material = U.mat(ctx, '#98a3a7');
          if (skip.test(mesh.name) || (only && !only.test(mesh.name))) { ctx.map.meshes.push(mesh); continue; }
          if (mode === 'none') { ctx.map.meshes.push(mesh); continue; }
          var r = this.addHull(ctx, mesh, mode);
          if (r) { shapes[r.shape] = (shapes[r.shape] || 0) + 1; made++; }
        }

        /* 依据导入网格重算边界 / 出生点 */
        var bb = { minX: 1e9, maxX: -1e9, minZ: 1e9, maxZ: -1e9 };
        meshes.forEach(function (mesh) {
          if (!mesh.getBoundingInfo) return;
          mesh.computeWorldMatrix(true);
          var b = mesh.getBoundingInfo().boundingBox;
          bb.minX = Math.min(bb.minX, b.minimumWorld.x); bb.maxX = Math.max(bb.maxX, b.maximumWorld.x);
          bb.minZ = Math.min(bb.minZ, b.minimumWorld.z); bb.maxZ = Math.max(bb.maxZ, b.maximumWorld.z);
        });
        if (bb.minX > 1e8) bb = { minX: -24, maxX: 24, minZ: -13, maxZ: 13 };
        ctx.map.bounds = { minX: bb.minX - 2, maxX: bb.maxX + 2, minZ: bb.minZ - 2, maxZ: bb.maxZ + 2 };
        this.rebuildNav(ctx);
        var sp = this.autoSpawns(ctx);
        ctx.map.spawnAtk = sp.atk; ctx.map.spawnDef = sp.def;

        /* 站点放到地图中心；灯光重新给一盏 */
        var hemi = ctx.scene.getLightByName('cqb-hemi');
        if (!hemi) { var hl = new BABYLON.HemisphericLight('cqb-hemi', U.v3(0, 1, 0), ctx.scene); hl.intensity = 0.95; }

        var info = Object.keys(shapes).map(function (k) { return k + '×' + shapes[k]; }).join(' ') || '无碰撞体';
        CQB.UI.toast('GLB 导入完成：' + meshes.length + ' 网格 / ' + made + ' 碰撞体（' + info + '）', 4);
        ctx.bus.emit('map:loaded', { meshes: meshes.length, colliders: made });
        /* 新地图立刻重开一回合 */
        if (CQB.Economy) CQB.Economy.restart(ctx);
        return { meshes: meshes.length, colliders: made, shapes: shapes };
      } catch (e) {
        console.error('[CQB GLB]', e);
        CQB.UI.toast('GLB 导入失败：' + e.message, 5);
        throw e;
      } finally {
        if (isFile) setTimeout(function () { URL.revokeObjectURL(url); }, 3000);
      }
    },

    resetWhitebox: function (ctx) {
      this.buildWhitebox(ctx);
      if (CQB.Economy) CQB.Economy.restart(ctx);
      CQB.UI.toast('已切回白盒教学楼地图', 2.5);
    },

    /* 从可通行格子里自动挑出生点：进攻方靠一侧，防守方尽量远离 */
    autoSpawns: function (ctx) {
      var g = ctx.map.grid, b = ctx.map.bounds, free = [];
      for (var iz = 0; iz < g.nz; iz += 2) {
        for (var ix = 0; ix < g.nx; ix += 2) {
          if (!this.isBlocked(ctx, ix, iz)) free.push(this.cellToWorld(ctx, ix, iz));
        }
      }
      if (!free.length) free.push({ x: 0, z: 0 });
      var atk = free.reduce(function (best, p) { return p.x < best.x ? p : best; }, free[0]);
      var mid = { x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 };
      free.sort(function (p, q) { return U.dist2D(q, mid) - U.dist2D(p, mid); });
      var def = [], used = [];
      for (var i = 0; i < free.length && def.length < CQB.CFG.round.botCount + 2; i++) {
        var p = free[i];
        if (U.dist2D(p, atk) < 8) continue;
        var ok = true;
        for (var j = 0; j < used.length; j++) if (U.dist2D(p, used[j]) < 4) ok = false;
        if (ok) { def.push({ x: p.x, y: 0.9, z: p.z }); used.push(p); }
      }
      while (def.length < CQB.CFG.round.botCount + 2) def.push({ x: mid.x, y: 0.9, z: mid.z });
      return { atk: { x: atk.x, y: 0.9, z: atk.z }, def: def };
    }
  };

  CQB.Map = MAP;
})(window.CQB);


/* ===== 模块：js/03b-factory.js ===== */
/* =========================================================================
 * 03b-factory.js — 白盒「工厂」地图生成器（CQB.Factory）
 * -------------------------------------------------------------------------
 * 与 03-map.js 共用同一套地图契约：
 *  - 视觉与碰撞同源：所有墙 / 掩体 / 装饰一律走 CQB.Map.addBox()，一次
 *    调用同时产出 Babylon Mesh + Rapier 固定碰撞体，杜绝「能看不能撞」。
 *  - 地面碰撞由 Physics.create() 全程提供（visual:false），这里只补一块
 *    视觉地板网格；切换地图用 Map.clear(ctx,false) 保留 Rapier 地面。
 *  - y 为底面高度、h 为高度、w/d 为 x/z 尺寸；kind:'wall'|'cover'；
 *    nav:false 表示不注册 A* 障碍（门楣 / 高处管道 / 阶梯 / 装饰）。
 *  - 只依赖 Babylon MeshBuilder / StandardMaterial / DynamicTexture 与现有
 *    Map.addBox，零外部资源、不引入任何新全局。
 * 布局（俯视，外墙 44m × 30m，层高 5.5m）：
 *   西侧廊 / 中央装配大厅 / 东侧廊，隔墙 x=±13 各开 2 个 2.2m 门洞；
 *   中央：3 条传送带半高掩体 + 4 台机床；两廊：错落堆叠集装箱堆场；
 *   大厅东南角：6 级阶梯（每级 0.45m）通往 2.7m 二层平台；
 *   顶部横梁 / 天窗带、3m 以上管道、天车轨道均为 nav:false 装饰。
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var MAP = CQB.Map, U = CQB.Util;

  var Factory = {
    id: 'factory',
    name: '工厂',

    build: function (ctx) {
      /* 1) 清掉旧地图（保留 Physics.create 的 Rapier 地面） */
      MAP.clear(ctx, false);
      var m = ctx.map;

      /* 尺寸常量：外墙半尺寸 X/Z，层高 H，墙厚 T，门洞 DOOR / 门楣高 DOOR_H */
      var X = 22, Z = 15, W = X * 2, D = Z * 2;
      var H = 5.5, T = 0.3, DOOR = 2.2, DOOR_H = 2.6;
      var i, side, j;

      /* 局部便捷函数：仍走 Map.addBox，保证视觉 + 碰撞同源 */
      var add = function (o) { MAP.addBox(ctx, o); };

      /* 2) 边界：比实际外墙再外扩 2m（A* 栅格与出生点都基于它） */
      m.bounds = { minX: -X - 2, maxX: X + 2, minZ: -Z - 2, maxZ: Z + 2 };

      /* 3) 视觉地板（网格纹理，纯视觉；碰撞由 Rapier 地面提供） */
      var floor = BABYLON.MeshBuilder.CreateGround('cqb-floor', { width: W, height: D }, ctx.scene);
      var grid = new BABYLON.DynamicTexture('cqb-grid', { width: 128, height: 128 }, ctx.scene, false);
      var gc = grid.getContext();
      gc.fillStyle = '#2f3a40'; gc.fillRect(0, 0, 128, 128);
      gc.strokeStyle = '#46555c'; gc.lineWidth = 2;
      gc.strokeRect(1, 1, 126, 126);
      grid.update(); grid.uScale = W / 2; grid.vScale = D / 2;
      var fm = U.mat(ctx, '#3c4950'); fm.diffuseTexture = grid;
      floor.material = fm; floor.position.y = 0.005; floor.isPickable = false;
      floor.freezeWorldMatrix();
      m.meshes.push(floor);

      /* 4) 外围厂房墙（四面封死） */
      var OUT = '#9aa6ab';
      add({ x: 0, y: 0, z: -Z, w: W, h: H, d: T, color: OUT, tag: 'wall-outer' });
      add({ x: 0, y: 0, z: Z, w: W, h: H, d: T, color: OUT, tag: 'wall-outer' });
      add({ x: -X, y: 0, z: 0, w: T, h: H, d: D, color: OUT, tag: 'wall-outer' });
      add({ x: X, y: 0, z: 0, w: T, h: H, d: D, color: OUT, tag: 'wall-outer' });

      /* 5) 侧廊隔墙 x=±13：沿 z「墙-门-墙」分段，门洞宽 2.2m、门楣高 2.6m
       *    门洞中心 z=±5；门楣 / 门框柱高处或细窄，nav:false 不封 A* */
      var segs = [[-Z, -5 - DOOR / 2], [-5 + DOOR / 2, 5 - DOOR / 2], [5 + DOOR / 2, Z]];
      var doors = [-5, 5];
      for (side = -1; side <= 1; side += 2) {
        var wx = side * 13;
        for (i = 0; i < segs.length; i++) {
          var a = segs[i][0], b = segs[i][1];
          add({ x: wx, y: 0, z: (a + b) / 2, w: T, h: H, d: b - a, color: '#8b979c', tag: 'wall-partition' });
        }
        for (j = 0; j < doors.length; j++) {
          var dz = doors[j];
          /* 门楣：2.6m 以上，不挡站立玩家通行 */
          add({ x: wx, y: DOOR_H, z: dz, w: T, h: H - DOOR_H, d: DOOR, color: '#6e7a7f', tag: 'lintel', nav: false });
          /* 门框视觉柱：细窄，nav:false 保持门洞净宽在 A* 上畅通 */
          add({ x: wx, y: 0, z: dz - DOOR / 2 - 0.07, w: T + 0.08, h: DOOR_H, d: 0.14, color: '#ffc766', tag: 'doorframe', nav: false });
          add({ x: wx, y: 0, z: dz + DOOR / 2 + 0.07, w: T + 0.08, h: DOOR_H, d: 0.14, color: '#ffc766', tag: 'doorframe', nav: false });
        }
      }

      /* 6) 中央装配大厅：3 条半高传送带掩体 + 4 台大型机床箱体 */
      var belts = [-4, 0, 4];
      for (i = 0; i < belts.length; i++) {
        add({ x: 0, y: 0, z: belts[i], w: 16, h: 0.95, d: 1.2, color: '#4d7c86', kind: 'cover', tag: 'conveyor' });
        m.cover.push({ x: 0, z: belts[i] });
      }
      var machines = [[-6, -11], [0, -11], [-6, 11], [0, 11]];
      for (i = 0; i < machines.length; i++) {
        var mx = machines[i][0], mz = machines[i][1];
        add({ x: mx, y: 0, z: mz, w: 3, h: 1.9, d: 2.4, color: '#5d6f75', kind: 'cover', tag: 'machine' });
        m.cover.push({ x: mx, z: mz });
        /* 机床顶部控制箱：离地 1.9m，纯装饰不进 A* 障碍 */
        add({ x: mx + 0.8, y: 1.9, z: mz - 0.5, w: 0.8, h: 0.6, d: 0.8, color: '#6b7478', tag: 'machine-top', nav: false });
      }

      /* 7) 两侧集装箱堆场：每侧 3 个错落堆叠，单箱高 1.2~2.6m，可当高台掩体
       *    落地箱注册 A* 障碍；堆叠层离地 2.6m，nav:false（有碰撞、但脚下仍可通行） */
      var containers = [
        { x: -18,   z: -3,   w: 4,   d: 6, h: 2.6, y: 0,   c: '#3f6d8e' },
        { x: -17.5, z: 4,    w: 3.5, d: 4, h: 1.3, y: 0,   c: '#a05b3f' },
        { x: -18.5, z: -3.5, w: 3,   d: 5, h: 1.2, y: 2.6, c: '#4b7fa0', up: true },
        { x: 18,    z: 3,    w: 4,   d: 6, h: 2.6, y: 0,   c: '#3f6d8e' },
        { x: 17.5,  z: -4,   w: 3.5, d: 4, h: 1.3, y: 0,   c: '#a05b3f' },
        { x: 18.5,  z: 3.5,  w: 3,   d: 5, h: 1.2, y: 2.6, c: '#4b7fa0', up: true }
      ];
      for (i = 0; i < containers.length; i++) {
        var ct = containers[i];
        var co = { x: ct.x, y: ct.y, z: ct.z, w: ct.w, h: ct.h, d: ct.d,
                   color: ct.c, kind: 'cover', tag: 'container' };
        if (ct.up) co.nav = false;
        else m.cover.push({ x: ct.x, z: ct.z });
        add(co);
      }

      /* 8) 二层平台（大厅东南角）：6 级阶梯逐级 0.45m 抬到 2.7m
       *    阶梯每级 nav:false 让 A* 仍判定脚下可通行（Bot 靠物理跨台阶）；
       *    平台面 minY=2.25>1.55 自动不进 A*，底面净空 2.25m 仍可穿行，
       *    但平台面本身有完整碰撞体（可站人、能挡子弹）。 */
      var stepW = 0.6, stepD = 5, stepZ = 11.5;
      for (i = 0; i < 6; i++) {
        add({ x: 4.7 + i * stepW, y: 0, z: stepZ, w: stepW, h: 0.45 * (i + 1), d: stepD,
              color: '#7a8489', kind: 'cover', tag: 'platform-step', nav: false });
      }
      add({ x: 10, y: 2.25, z: stepZ, w: 4, h: 0.45, d: stepD, color: '#8d979b', kind: 'cover', tag: 'platform', nav: false });
      /* 平台三面半高护栏（西侧留阶梯入口），高处装饰，nav:false */
      add({ x: 10, y: 2.7, z: 14 - 0.1, w: 4, h: 1.0, d: 0.2, color: '#c0a040', tag: 'rail', nav: false });
      add({ x: 12 - 0.1, y: 2.7, z: stepZ, w: 0.2, h: 1.0, d: stepD, color: '#c0a040', tag: 'rail', nav: false });
      add({ x: 10, y: 2.7, z: 9 + 0.1, w: 4, h: 1.0, d: 0.2, color: '#c0a040', tag: 'rail', nav: false });

      /* 9) 顶部横梁 / 天窗带：横梁间留采光带，nav:false（离地 >3m 本就不挡 A*） */
      var beams = [-12, -6, 0, 6, 12];
      for (i = 0; i < beams.length; i++) {
        add({ x: 0, y: H - 0.35, z: beams[i], w: W, h: 0.35, d: 0.45, color: '#6d797e', tag: 'roof-beam', nav: false });
      }
      add({ x: 0, y: H - 0.25, z: 0, w: 0.4, h: 0.25, d: D, color: '#616d72', tag: 'roof-ridge', nav: false });

      /* 10) 管道（离地 3m 以上）+ 天车轨道（视觉装饰），一律 nav:false */
      var pipesZ = [-13, 13];
      for (i = 0; i < pipesZ.length; i++) {
        add({ x: 0, y: 3.4, z: pipesZ[i], w: W - 2, h: 0.22, d: 0.22, color: '#c0a040', tag: 'pipe', nav: false });
      }
      var pipesX = [-8, 0, 8];
      for (i = 0; i < pipesX.length; i++) {
        add({ x: pipesX[i], y: 3.9, z: 0, w: 0.22, h: 0.22, d: D - 2, color: '#a88b38', tag: 'pipe', nav: false });
      }
      var railsZ = [-6.5, 6.5];
      for (i = 0; i < railsZ.length; i++) {
        add({ x: 0, y: 4.5, z: railsZ[i], w: W - 2, h: 0.18, d: 0.3, color: '#55636a', tag: 'crane-rail', nav: false });
      }
      add({ x: 2, y: 4.35, z: 0, w: 0.5, h: 0.28, d: 13.3, color: '#d0a83c', tag: 'crane-bridge', nav: false });

      /* 11) 灯光：Map.clear 会删掉旧 cqb-hemi / cqb-l*，这里按同名重建 */
      var hemi = new BABYLON.HemisphericLight('cqb-hemi', U.v3(0, 1, 0), ctx.scene);
      hemi.intensity = 0.9; hemi.groundColor = new BABYLON.Color3(0.18, 0.21, 0.24);
      for (i = -2; i <= 2; i++) {
        var pl = new BABYLON.PointLight('cqb-l' + i, U.v3(i * 9, 4.2, 0), ctx.scene);
        pl.intensity = 0.30; pl.range = 16;
      }

      /* 12) 出生点：进攻 / 友军在西侧廊，防守方分散在东侧与大厅
       *     全部落在开阔可通行区（已避开外墙、隔墙、集装箱、机床、传送带）。
       *     友军点按 TeamAI 约定布置：位于玩家朝敌方向(+X) 6~9m 护卫环、
       *     沿 z 横向拉开到扇区两侧，避开玩家 +X 正前方中心线——否则友军
       *     bot 的 collider 会吃掉 Combat.fire 的子弹（ally 不掉血但挡枪）。
       *     注：西侧隔墙在 x=-13，纯 +X 6m 即撞墙，故友军带统一落在东侧
       *     条带 x=-14.5，靠 z 偏移凑出 6~9m 直线距离。 */
      m.spawnAtk = { x: -19, y: 0.9, z: 11 };
      m.spawnAlly = [
        { x: -14.5, y: 0.9, z: 4 },
        { x: -14.5, y: 0.9, z: 7 },
        { x: -14.5, y: 0.9, z: 14 }
      ];
      m.spawnDef = [
        { x: 19, y: 0.9, z: 11 },
        { x: 16, y: 0.9, z: 9 },
        { x: 20, y: 0.9, z: -11 },
        { x: 10, y: 0.9, z: 0 },
        { x: 3,  y: 0.9, z: 13 },
        { x: -3, y: 0.9, z: -12 },
        { x: 11, y: 0.9, z: -8 }
      ];

      /* 13) 重建 A* 栅格，并自检所有出生点确实落在可通行格 */
      MAP.rebuildNav(ctx);
      var all = [m.spawnAtk].concat(m.spawnAlly, m.spawnDef);
      for (i = 0; i < all.length; i++) {
        var cell = MAP.worldToCell(ctx, all[i].x, all[i].z);
        if (MAP.isBlocked(ctx, cell.ix, cell.iz)) {
          console.warn('[CQB Factory] 出生点可能被障碍覆盖:', all[i]);
        }
      }

      return { walls: m.walls.length, bounds: m.bounds };
    }
  };

  CQB.Factory = Factory;
})(window.CQB);


/* ===== 模块：js/03c-dock.js ===== */
/* =========================================================================
 * 03c-dock.js — 白盒「装卸货场」地图生成器（CQB.Dock）
 * -------------------------------------------------------------------------
 * 与 03-map.js / 03b-factory.js 共用同一套地图契约：
 *  - 视觉与碰撞同源：所有墙 / 掩体 / 装饰一律走 CQB.Map.addBox()，一次
 *    调用同时产出 Babylon Mesh + Rapier 固定碰撞体，杜绝「能看不能撞」。
 *  - 地面碰撞由 Physics.create() 全程提供（visual:false），这里只补一块
 *    视觉地板网格；切换地图用 Map.clear(ctx,false) 保留 Rapier 地面。
 *  - y 为底面高度、h 为高度、w/d 为 x/z 尺寸；kind:'wall'|'cover'；
 *    nav:false 表示不注册 A* 障碍（门楣 / 高处管道 / 横梁 / 天窗 / 堆叠层）。
 *  - 只依赖 Babylon MeshBuilder / StandardMaterial / DynamicTexture 与现有
 *    Map.addBox，零外部资源、不引入任何新全局。
 * 布局（俯视，外墙 40m × 28m，层高 5.5m，对称、适合 1v1 单挑）：
 *   南墙（z=+14）设 3 个装卸货口（门洞宽 2.4m、门楣高 2.8m，墙-门-墙分段），
 *   门外（内侧）各停 1 辆卡车拖厢作纵深掩体；仓库内部沿东西主通道摆 2~3 组
 *   并排集装箱（高 2.6m，中央两组叠成双层）+ 四角货箱堆 + 两台叉车剪影 +
 *   两列货架立柱；顶部横梁 / 天窗 / 管道 nav:false；灯光按 factory 同名重建。
 *   出生点：蓝方（玩家）在西侧、红方在东侧镜像各 4 点，西侧重兵分散 3 点。
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var MAP = CQB.Map, U = CQB.Util;

  var Dock = {
    id: 'dock',
    name: '装卸货场',

    build: function (ctx) {
      /* 1) 清掉旧地图（保留 Physics.create 的 Rapier 地面） */
      MAP.clear(ctx, false);
      var m = ctx.map;

      /* 尺寸常量：内墙半尺寸 X/Z，层高 H，墙厚 T，门洞 DOOR / 门楣高 DOOR_H */
      var X = 20, Z = 14, W = X * 2, D = Z * 2;
      var H = 5.5, T = 0.3, DOOR = 2.4, DOOR_H = 2.8;
      var i, j, k;

      /* 局部便捷函数：仍走 Map.addBox，保证视觉 + 碰撞同源 */
      var add = function (o) { MAP.addBox(ctx, o); };
      /* 掩体登记到 ctx.map.cover（战斗系统取点用，与 factory 一致） */
      var cover = function (o) { add(o); m.cover.push({ x: o.x, z: o.z }); };

      /* 2) 边界：比实际外墙再外扩 2m（A* 栅格与出生点都基于它） */
      m.bounds = { minX: -X - 2, maxX: X + 2, minZ: -Z - 2, maxZ: Z + 2 };

      /* 3) 视觉地板（网格纹理，纯视觉；碰撞由 Rapier 地面提供） */
      var floor = BABYLON.MeshBuilder.CreateGround('cqb-floor', { width: W, height: D }, ctx.scene);
      var grid = new BABYLON.DynamicTexture('cqb-grid', { width: 128, height: 128 }, ctx.scene, false);
      var gc = grid.getContext();
      gc.fillStyle = '#2f3a40'; gc.fillRect(0, 0, 128, 128);
      gc.strokeStyle = '#46555c'; gc.lineWidth = 2;
      gc.strokeRect(1, 1, 126, 126);
      grid.update(); grid.uScale = W / 2; grid.vScale = D / 2;
      var fm = U.mat(ctx, '#3c4950'); fm.diffuseTexture = grid;
      floor.material = fm; floor.position.y = 0.005; floor.isPickable = false;
      floor.freezeWorldMatrix();
      m.meshes.push(floor);

      /* 4) 外围厂房墙（四面封死）：北墙整面 + 东/西整面 + 南墙为装卸货墙 */
      var OUT = '#9aa6ab';
      add({ x: 0, y: 0, z: -Z, w: W, h: H, d: T, color: OUT, tag: 'wall-outer' });
      add({ x: -X, y: 0, z: 0, w: T, h: H, d: D, color: OUT, tag: 'wall-outer' });
      add({ x: X, y: 0, z: 0, w: T, h: H, d: D, color: OUT, tag: 'wall-outer' });

      /* 5) 南墙（z=+14）装卸货墙：3 个门洞（x=-12 / 0 / +12），
       *    按「墙-门-墙」分段；门楣 / 门框柱 nav:false 保证门洞净宽可走。 */
      var dockDoors = [-12, 0, 12];
      var segs = [[-X, -12 - DOOR / 2], [-12 + DOOR / 2, 0 - DOOR / 2],
                  [0 + DOOR / 2, 12 - DOOR / 2], [12 + DOOR / 2, X]];
      for (i = 0; i < segs.length; i++) {
        var a = segs[i][0], b = segs[i][1];
        add({ x: (a + b) / 2, y: 0, z: Z, w: b - a, h: H, d: T, color: '#8b979c', tag: 'wall-dock' });
      }
      for (j = 0; j < dockDoors.length; j++) {
        var dx = dockDoors[j];
        /* 门楣：2.8m 以上，不挡站立玩家通行 */
        add({ x: dx, y: DOOR_H, z: Z, w: DOOR, h: H - DOOR_H, d: T, color: '#6e7a7f', tag: 'lintel', nav: false });
        /* 门框视觉柱：细窄贴墙，nav:false 保持门洞净宽在 A* 上畅通 */
        add({ x: dx - DOOR / 2 - 0.07, y: 0, z: Z, w: 0.14, h: DOOR_H, d: T + 0.08, color: '#ffc766', tag: 'doorframe', nav: false });
        add({ x: dx + DOOR / 2 + 0.07, y: 0, z: Z, w: 0.14, h: DOOR_H, d: T + 0.08, color: '#ffc766', tag: 'doorframe', nav: false });
      }

      /* 6) 门外（内侧）卡车拖厢：每辆 = 厢体 + 车头 + 错落顶层，作纵深掩体。
       *    车头朝墙、厢体靠内，玩家出南门即面对卡车掩体；门洞本身保持净空。 */
      for (k = 0; k < dockDoors.length; k++) {
        var tx = dockDoors[k], tcol = k === 1 ? '#3f6d8e' : '#7a4a2a';
        cover({ x: tx, y: 0, z: 11, w: 3.0, d: 4.5, h: 2.6, color: tcol, kind: 'cover', tag: 'truck' });
        cover({ x: tx, y: 0, z: 8.4, w: 2.6, d: 1.4, h: 2.0, color: '#b0622c', kind: 'cover', tag: 'truck-cab' });
        if (k === 1) {
          /* 中间那辆叠一层错落上层（离地 2.6m，脚下仍可通行，nav:false） */
          add({ x: tx, y: 2.6, z: 11, w: 2.6, d: 4.0, h: 2.2, color: '#4b7fa0', kind: 'cover', tag: 'truck-top', nav: false });
        }
      }

      /* 7) 中央主通道（东西向，z≈0）两侧掩体：
       *    左/右两组各 2 个并排集装箱（高 2.6m），中央两组叠成双层 L 形。 */
      var containers = [
        { x: -8, z: 4 }, { x: -8, z: -4 }, { x: 8, z: 4 }, { x: 8, z: -4 },
        { x: 0, z: 5 }, { x: 0, z: -5 }
      ];
      for (i = 0; i < containers.length; i++) {
        var c = containers[i];
        cover({ x: c.x, y: 0, z: c.z, w: 4, d: 2.6, h: 2.6, color: '#3f6d8e', kind: 'cover', tag: 'container' });
        if (c.x === 0) { /* 中央两组叠第二层，nav:false（有碰撞、脚下可穿行） */
          add({ x: c.x, y: 2.6, z: c.z, w: 4, d: 2.6, h: 2.6, color: '#4b7fa0', kind: 'cover', tag: 'container-top', nav: false });
        }
      }

      /* 8) 四角货箱堆（0.8~1.5m，成组近距掩体）；每堆 3 个错落货箱。 */
      var crateClusters = [[-14, 6], [-14, -6], [14, 6], [14, -6]];
      for (i = 0; i < crateClusters.length; i++) {
        var cx = crateClusters[i][0], cz = crateClusters[i][1];
        cover({ x: cx, y: 0, z: cz, w: 1.2, d: 1.2, h: 0.9, color: '#8a6d3b', kind: 'cover', tag: 'crate' });
        cover({ x: cx - 0.9, y: 0, z: cz, w: 1.2, d: 1.2, h: 1.3, color: '#9a7a45', kind: 'cover', tag: 'crate' });
        cover({ x: cx + 0.9, y: 0, z: cz + 0.9, w: 1.2, d: 1.2, h: 1.5, color: '#7a5f33', kind: 'cover', tag: 'crate' });
      }

      /* 9) 两台叉车剪影（几个 box 拼：底盘 + 桅杆 + 货叉），位于南门间空档。 */
      var forklifts = [[-6, 11], [6, 11]];
      for (i = 0; i < forklifts.length; i++) {
        var fx = forklifts[i][0], fz = forklifts[i][1];
        cover({ x: fx, y: 0, z: fz, w: 2.0, d: 3.0, h: 0.9, color: '#c9a227', kind: 'cover', tag: 'forklift' });
        cover({ x: fx, y: 0.9, z: fz - 1.4, w: 0.3, d: 0.3, h: 2.2, color: '#3a3f42', kind: 'cover', tag: 'forklift-mast' });
        cover({ x: fx, y: 0.3, z: fz - 2.0, w: 1.6, d: 0.3, h: 0.25, color: '#3a3f42', kind: 'cover', tag: 'forklift-fork' });
      }

      /* 10) 两列货架立柱（细高 box）兼作掩体 / 视线分割；避开南门卡车与中央通道。 */
      var racksX = [-11, 11], racksZ = [-11, -7, -3, 3];
      for (i = 0; i < racksX.length; i++) {
        for (j = 0; j < racksZ.length; j++) {
          cover({ x: racksX[i], y: 0, z: racksZ[j], w: 0.4, d: 0.4, h: 3.6, color: '#5b6468', kind: 'cover', tag: 'rack' });
        }
      }

      /* 11) 顶部横梁 / 天窗带 / 管道：nav:false（离地 >3m 本就不挡 A*） */
      var beamsZ = [-10, -5, 0, 5, 10];
      for (i = 0; i < beamsZ.length; i++) {
        add({ x: 0, y: H - 0.35, z: beamsZ[i], w: W, h: 0.35, d: 0.45, color: '#6d797e', tag: 'roof-beam', nav: false });
      }
      var skylightsX = [-13, 0, 13];
      for (i = 0; i < skylightsX.length; i++) {
        add({ x: skylightsX[i], y: H - 0.2, z: 0, w: 1.2, h: 0.1, d: D - 4, color: '#bfe3ff', tag: 'skylight', nav: false, matOpts: { alpha: 0.4, emissive: '#9fd0ff' } });
      }
      var pipesZ = [-12, 12];
      for (i = 0; i < pipesZ.length; i++) {
        add({ x: 0, y: 3.4, z: pipesZ[i], w: W - 2, h: 0.22, d: 0.22, color: '#c0a040', tag: 'pipe', nav: false });
      }
      var pipesX = [-8, 0, 8];
      for (i = 0; i < pipesX.length; i++) {
        add({ x: pipesX[i], y: 3.9, z: 0, w: 0.22, h: 0.22, d: D - 2, color: '#a88b38', tag: 'pipe', nav: false });
      }

      /* 12) 灯光：Map.clear 会删掉旧 cqb-hemi / cqb-l*，这里按同名重建 */
      var hemi = new BABYLON.HemisphericLight('cqb-hemi', U.v3(0, 1, 0), ctx.scene);
      hemi.intensity = 0.9; hemi.groundColor = new BABYLON.Color3(0.18, 0.21, 0.24);
      var lx = [-15, -7.5, 0, 7.5, 15];
      for (i = 0; i < lx.length; i++) {
        var pl = new BABYLON.PointLight('cqb-l' + i, U.v3(lx[i], 4.5, 0), ctx.scene);
        pl.intensity = 0.30; pl.range = 16;
      }

      /* 13) 出生点：蓝方（玩家）在西、红方在东侧镜像各 4 点，
       *     全部落在开阔可通行区（已避开外墙、卡车、集装箱、货箱、货架、叉车）。
       *     友军点与蓝方同侧、沿 z 拉开，避开玩家 +X 正前方中心线。 */
      m.spawnAtk = { x: -18, y: 0.9, z: 0 };
      m.spawnAlly = [
        { x: -17, y: 0.9, z: -5 },
        { x: -17, y: 0.9, z: 5 },
        { x: -17, y: 0.9, z: 11 }
      ];
      m.spawnDef = [
        { x: 18, y: 0.9, z: -9 },
        { x: 18, y: 0.9, z: 0 },
        { x: 18, y: 0.9, z: 9 },
        { x: 17, y: 0.9, z: 0 }
      ];

      /* 14) 重建 A* 栅格，并自检所有出生点确实落在可通行格（R=0.36 膨胀） */
      MAP.rebuildNav(ctx);
      var all = [m.spawnAtk].concat(m.spawnAlly, m.spawnDef);
      var blockedCount = 0;
      for (i = 0; i < all.length; i++) {
        var cell = MAP.worldToCell(ctx, all[i].x, all[i].z);
        if (MAP.isBlocked(ctx, cell.ix, cell.iz)) {
          blockedCount++;
          console.warn('[CQB Dock] 出生点可能被障碍覆盖:', all[i]);
        }
      }
      if (blockedCount > 0) console.warn('[CQB Dock] 共 ' + blockedCount + ' 个出生点处于障碍区');

      return { walls: m.walls.length, bounds: m.bounds, navRects: (m.navRects || []).length };
    }
  };

  CQB.Dock = Dock;
})(window.CQB);


/* ===== 模块：js/03d-nuketown.js ===== */
/* =========================================================================
 * 03d-nuketown.js — 白盒「小镇庭院」地图生成器（CQB.Nuketown）
 * -------------------------------------------------------------------------
 * V0.6 新增，联机 3v3 专属地图。布局参考 COD 经典 Nuketown（核弹小镇）：
 *   紧凑对称的「双屋对峙庭院」——东西各一栋带门洞 / 窗户的假人测试屋，
 *   中央巴士 + 两台轿车掩体，南北围栏与货箱堆，四角矮墙。
 * 尺度比 Nuketown 略收紧（外墙 36m × 28m），鼓励快节奏遭遇战，适合 3v3。
 *
 * 与 03-map / 03b-factory / 03c-dock 共用同一套地图契约：
 *  - 所有实体走 CQB.Map.addBox()（视觉 + Rapier 碰撞同源）；
 *  - 切图用 Map.clear(ctx,false) 保留地面碰撞，重建视觉地板 + 同名灯光；
 *  - y=底面高、h=高、w/d=x/z 尺寸；nav:false 不进 A* 障碍（门楣 / 天花等）。
 * 出生点：蓝方（A 队）西侧、红方（B 队）东侧镜像，spawnAtk 单点 +
 * spawnAlly/spawnDef 各 3 点，全部落在庭院开阔区。
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var MAP = CQB.Map, U = CQB.Util;

  var Nuketown = {
    id: 'nuketown',
    name: '小镇庭院',

    build: function (ctx) {
      /* 1) 清旧地图（保留 Physics.create 的 Rapier 地面） */
      MAP.clear(ctx, false);
      var m = ctx.map;

      /* 尺寸：外墙半尺寸 X/Z，层高 H，墙厚 T，门洞 DOOR / 门楣 DOOR_H */
      var X = 18, Z = 14, H = 4.2, T = 0.3, DOOR = 3.0, DOOR_H = 2.6;
      var i;

      var add = function (o) { MAP.addBox(ctx, o); };

      /* 2) 外墙四面封死（南 z=+14 / 北 z=-14 / 西 x=-18 / 东 x=+18） */
      add({ x: 0, y: 0, z: -Z, w: X * 2 + T * 2, h: H, d: T, color: '#9aa4a8', kind: 'wall' });
      add({ x: 0, y: 0, z: Z, w: X * 2 + T * 2, h: H, d: T, color: '#9aa4a8', kind: 'wall' });
      add({ x: -X, y: 0, z: 0, w: T, h: H, d: Z * 2, color: '#9aa4a8', kind: 'wall' });
      add({ x: X, y: 0, z: 0, w: T, h: H, d: Z * 2, color: '#9aa4a8', kind: 'wall' });

      /* 3) 双屋对峙：sx=-1 西屋（棕） / sx=+1 东屋（绿），门洞朝中央庭院 */
      function house(sx) {
        /* 前墙 |x|=10（朝庭院），背墙 |x|=16（靠外墙，中门通侧巷） */
        var fx = sx * 10, bx = sx * 16;
        var col = sx < 0 ? '#b0876a' : '#7f9a86';
        /* 前墙：门洞居中（宽 DOOR），门两侧各 2m 直段，再往外 6m 直段到山墙角 */
        add({ x: fx, y: 0, z: -(DOOR / 2 + 5), w: T, h: H, d: 6, color: col, kind: 'wall' });
        add({ x: fx, y: 0, z: (DOOR / 2 + 5), w: T, h: H, d: 6, color: col, kind: 'wall' });
        add({ x: fx, y: 0, z: -(DOOR / 2 + 1), w: T, h: H, d: 2, color: col, kind: 'wall' });
        add({ x: fx, y: 0, z: (DOOR / 2 + 1), w: T, h: H, d: 2, color: col, kind: 'wall' });
        /* 前墙两扇窗（z=±5，宽 1.8：下墙裙 0..1 + 上墙 2.2..H） */
        for (i = -1; i <= 1; i += 2) {
          var wz = i * 5;
          add({ x: fx, y: 0, z: wz - 0.9, w: T, h: 1.0, d: 1.0, color: col, kind: 'wall' });
          add({ x: fx, y: 2.2, z: wz - 0.9, w: T, h: H - 2.2, d: 1.0, color: col, kind: 'wall' });
          add({ x: fx, y: 0, z: wz + 0.9, w: T, h: 1.0, d: 1.0, color: col, kind: 'wall' });
          add({ x: fx, y: 2.2, z: wz + 0.9, w: T, h: H - 2.2, d: 1.0, color: col, kind: 'wall' });
        }
        /* 门楣 */
        add({ x: fx, y: DOOR_H, z: 0, w: T, h: H - DOOR_H, d: DOOR, color: col, kind: 'wall', nav: false });
        /* 背墙：中门通侧巷 */
        add({ x: bx, y: 0, z: -(DOOR / 2 + 4), w: T, h: H, d: 8, color: col, kind: 'wall' });
        add({ x: bx, y: 0, z: (DOOR / 2 + 4), w: T, h: H, d: 8, color: col, kind: 'wall' });
        add({ x: bx, y: DOOR_H, z: 0, w: T, h: H - DOOR_H, d: DOOR, color: col, kind: 'wall', nav: false });
        /* 南北山墙（中央窗洞：两侧柱 + 下墙裙 + 上墙） */
        for (i = -1; i <= 1; i += 2) {
          var zc = i * 8;
          add({ x: sx * 13, y: 0, z: zc, w: 6, h: 1.0, d: T, color: col, kind: 'wall' });
          add({ x: sx * 13, y: 2.2, z: zc, w: 6, h: H - 2.2, d: T, color: col, kind: 'wall' });
          add({ x: sx * 12.6 - sx * 2.4, y: 0, z: zc, w: 1.2, h: H, d: T, color: col, kind: 'wall' });
          add({ x: sx * 12.6 + sx * 2.4, y: 0, z: zc, w: 1.2, h: H, d: T, color: col, kind: 'wall' });
        }
        /* 屋内隔墙（西屋偏北 / 东屋偏南，制造屋内迂回） */
        add({ x: sx * 13, y: 0, z: -sx * 2, w: T, h: 2.6, d: 7, color: '#8a9298', kind: 'wall' });
        /* 屋顶（不可达，nav:false） */
        add({ x: sx * 13, y: H - 0.25, z: 0, w: 6.6, h: 0.25, d: 16.6, color: '#6f7a80', kind: 'roof', nav: false });
      }
      house(-1);
      house(1);

      /* 4) 中央巴士（Nuketown 标志物）：2.6 宽 × 7.5 长 × 2.7 高 */
      add({ x: 0, y: 0, z: 0, w: 2.6, h: 2.7, d: 7.5, color: '#d9a520', kind: 'cover', tag: 'bus' });
      /* 车头盖 + 车尾梯（装饰，nav:false） */
      add({ x: 0, y: 2.7, z: -3.2, w: 2.2, h: 0.5, d: 1.4, color: '#c39218', kind: 'cover', nav: false });
      /* 巴士两侧轮拱矮台（可当垫脚掩体） */
      add({ x: -1.9, y: 0, z: -2.4, w: 1.0, h: 0.55, d: 1.6, color: '#2f3539', kind: 'cover' });
      add({ x: 1.9, y: 0, z: 2.4, w: 1.0, h: 0.55, d: 1.6, color: '#2f3539', kind: 'cover' });

      /* 5) 两台轿车（对角布置，镜像对称） */
      add({ x: -5.5, y: 0, z: -7.5, w: 1.9, h: 1.25, d: 4.2, color: '#4f6f8f', kind: 'cover', tag: 'car' });
      add({ x: 5.5, y: 0, z: 7.5, w: 1.9, h: 1.25, d: 4.2, color: '#8f4f4f', kind: 'cover', tag: 'car' });

      /* 6) 南北围栏（半高 1.1m，可越可穿射上部） */
      add({ x: -3, y: 0, z: -10.5, w: 6, h: 1.1, d: 0.15, color: '#7d8894', kind: 'cover', tag: 'fence' });
      add({ x: 3, y: 0, z: 10.5, w: 6, h: 1.1, d: 0.15, color: '#7d8894', kind: 'cover', tag: 'fence' });

      /* 7) 四角货箱堆（每角 2 个：1 个 1.5m + 1 个 0.9m 错位） */
      var corners = [[-15.5, -12.5], [15.5, -12.5], [-15.5, 12.5], [15.5, 12.5]];
      for (i = 0; i < corners.length; i++) {
        add({ x: corners[i][0], y: 0, z: corners[i][1], w: 1.5, h: 1.5, d: 1.5, color: '#8a6d3b', kind: 'cover', tag: 'crate' });
        add({ x: corners[i][0] + (corners[i][0] < 0 ? 1.8 : -1.8), y: 0, z: corners[i][1] + (corners[i][1] < 0 ? 0.4 : -0.4),
              w: 1.3, h: 0.9, d: 1.3, color: '#6d5630', kind: 'cover', tag: 'crate' });
      }

      /* 8) 庭院中部两侧灌木箱（0.8m 高，绿，遮视线不挡人） */
      add({ x: -8, y: 0, z: 5.5, w: 1.6, h: 0.8, d: 1.6, color: '#3f6b40', kind: 'cover', tag: 'bush' });
      add({ x: 8, y: 0, z: -5.5, w: 1.6, h: 0.8, d: 1.6, color: '#3f6b40', kind: 'cover', tag: 'bush' });

      /* 9) 侧巷掩体（外墙 |x|=18 与屋背 |x|=16 之间 2m 巷道，放个桶） */
      add({ x: -17, y: 0, z: -6, w: 0.9, h: 1.1, d: 0.9, color: '#5d7d5a', kind: 'cover', tag: 'barrel', nav: false });
      add({ x: 17, y: 0, z: 6, w: 0.9, h: 1.1, d: 0.9, color: '#5d7d5a', kind: 'cover', tag: 'barrel', nav: false });

      /* 10) 视觉地板：沥青庭院 + 停车线（DynamicTexture） */
      var g = BABYLON.MeshBuilder.CreateGround('cqb-nk-floor', { width: X * 2 + 1, height: Z * 2 + 1 }, ctx.scene);
      var tex = new BABYLON.DynamicTexture('cqb-nk-tex', { width: 256, height: 256 }, ctx.scene, false);
      var c = tex.getContext();
      c.fillStyle = '#3a4046'; c.fillRect(0, 0, 256, 256);
      c.strokeStyle = '#4a525a'; c.lineWidth = 3;
      for (i = 0; i < 5; i++) {
        c.beginPath(); c.moveTo(20 + i * 54, 0); c.lineTo(20 + i * 54, 256); c.stroke();
      }
      c.fillStyle = '#d8c25a';
      c.fillRect(118, 30, 4, 60); c.fillRect(134, 30, 4, 60);   // 中央停车线
      c.fillRect(118, 166, 4, 60); c.fillRect(134, 166, 4, 60);
      tex.update();
      var fmat = new BABYLON.StandardMaterial('cqb-nk-fmat', ctx.scene);
      fmat.diffuseTexture = tex;
      fmat.specularColor = new BABYLON.Color3(0.05, 0.05, 0.05);
      g.material = fmat; g.isPickable = false;

      /* 11) 灯光：Map.clear 会删旧灯，同名重建（暖色黄昏调） */
      var hemi = new BABYLON.HemisphericLight('cqb-hemi', U.v3(0, 1, 0), ctx.scene);
      hemi.intensity = 0.85;
      hemi.groundColor = new BABYLON.Color3(0.22, 0.19, 0.16);
      var lx = [-13, -4.5, 4.5, 13];
      for (i = 0; i < lx.length; i++) {
        var pl = new BABYLON.PointLight('cqb-l' + i, U.v3(lx[i], 3.8, 0), ctx.scene);
        pl.intensity = 0.32; pl.range = 17;
      }

      /* 12) 出生点：A 队（蓝）西庭院、B 队（红）东庭院，镜像对称 3+3 */
      m.bounds = { minX: -X - 2, maxX: X + 2, minZ: -Z - 2, maxZ: Z + 2 };
      m.spawnAtk = { x: -7.5, y: 0.9, z: 0 };
      m.spawnAlly = [
        { x: -7.5, y: 0.9, z: -4 },
        { x: -7.5, y: 0.9, z: 4 }
      ];
      m.spawnDef = [
        { x: 7.5, y: 0.9, z: 0 },
        { x: 7.5, y: 0.9, z: -4 },
        { x: 7.5, y: 0.9, z: 4 }
      ];

      /* 13) 重建 A* 栅格 + 出生点自检（R=0.36 膨胀，与 dock 一致） */
      MAP.rebuildNav(ctx);
      var all = [m.spawnAtk].concat(m.spawnAlly, m.spawnDef);
      var blocked = 0;
      for (i = 0; i < all.length; i++) {
        var cell = MAP.worldToCell(ctx, all[i].x, all[i].z);
        if (MAP.isBlocked(ctx, cell.ix, cell.iz)) {
          blocked++;
          console.warn('[CQB Nuketown] 出生点可能被障碍覆盖:', all[i]);
        }
      }
      if (blocked > 0) console.warn('[CQB Nuketown] 共 ' + blocked + ' 个出生点处于障碍区');

      return { walls: m.walls.length, bounds: m.bounds, navRects: (m.navRects || []).length };
    }
  };

  CQB.Nuketown = Nuketown;
})(window.CQB);


/* ===== 模块：js/04-player.js ===== */
/* =========================================================================
 * 04-player.js — 第一人称玩家控制器
 * -------------------------------------------------------------------------
 * 移动真源是 Rapier 动态胶囊刚体（lockRotations + CCD），不再自己写 AABB
 * 分轴滑动：墙体防穿由物理引擎负责，子弹射线查询的也是同一批 collider，
 * 因此不会出现 VR OI 那种「视觉墙」和「碰撞墙」对不上的问题。
 * 视角用 Pointer Lock 原始 delta；回弹只叠加在相机上，不写回 yaw/pitch
 * （沿用 VR OI 的 applyLook 思路）。脚步声同时是 Bot 的听觉感知事件。
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var U = CQB.Util, CFG = CQB.CFG, root = window;

  var Player = {
    pos: { x: 0, y: 0.9, z: 0 }, yaw: 0, pitch: 0,
    crouching: false, sprinting: false, ads: false,
    sensMul: 1,               /* 开镜倍率带来的灵敏度缩放（CQB.Scope 每帧写） */
    recoil: 0, bob: 0, stepDist: 0, jumpReq: false, dead: false,

    init: function (dt, ctx) {
      var R = ctx.RAPIER;
      /* 移除 boot 阶段的占位相机，避免场景里残留两条 camera */
      var prev = ctx.scene.activeCamera;
      if (prev && prev.name === 'cqb-boot-cam') prev.dispose();
      var cam = new BABYLON.UniversalCamera('cqb-camera', U.v3(0, 1.62, -19), ctx.scene);
      cam.minZ = 0.05; cam.maxZ = 300; cam.fov = 1.15;
      cam.inertia = 0; cam.angularSensibility = 0;
      if (cam.inputs && cam.inputs.clear) cam.inputs.clear(); // 完全自己接管输入
      ctx.scene.activeCamera = cam;
      ctx.camera = cam;

      var p = CFG.player;
      var body = ctx.world.createRigidBody(
        R.RigidBodyDesc.dynamic()
          .setTranslation(-19, p.bodyCenter, 0)
          .lockRotations()
          .setLinearDamping(0.2)
          .setCcdEnabled(true)
      );
      var col = ctx.world.createCollider(R.ColliderDesc.capsule(p.halfHeight, p.radius).setFriction(0.2), body);
      CQB.Physics.register(ctx, col, { kind: 'player', tag: 'player', body: body, mesh: null, ref: this });
      this.body = body; this.collider = col;
      this.bindInput(ctx);
      this.reset(ctx);
    },

    /* --------------------------- 输入绑定 --------------------------- */
    bindInput: function (ctx) {
      /* Playground 里反复点 Run 会重建 scene，但 DOM 事件只绑一次；
         事件内部统一从 CQB.ctx 取最新上下文，避免闭包持有旧 scene。 */
      if (CQB._inputBound) return;
      CQB._inputBound = true;
      var self = this;
      function cur() { return CQB.ctx; }
      function onCanvas(e) { var c = cur(); return c && e.target === c.canvas; }

      /* 键码统一为 KeyboardEvent.code 或 MouseN；语义查询全部交给 CQB.Keys */
      function blocked(c) {
        return c.state.overlay || c.state.buyOpen || c.state.helpOpen || c.state.settingsOpen;
      }
      document.addEventListener('keydown', function (e) {
        var c = cur(); if (CQB.Settings && CQB.Settings.pending) return;
        var inp = c.input, code = e.code;
        /* v1.3：修「双击 / 长按 Tab 把鼠标放出来」。
         * 根因不是游戏绑了 Tab，而是浏览器默认行为：Tab 会把焦点移出 canvas，
         * 而 pointer lock 在锁定元素失焦时会被浏览器强制释放 —— 表现就是"鼠标被放出来了"。
         * 长按 Tab 会连续触发 keydown，所以每一次都要吃掉默认行为。
         * 设置 / 帮助面板与改键捕获时不拦，键盘用户还要靠 Tab 切控件。 */
        if (code === 'Tab' && !c.state.settingsOpen && !c.state.helpOpen &&
            !c.state.buyOpen && !c.state.overlay) {
          e.preventDefault();
        }
        if (!inp.down[code]) inp.pressed[code] = true;
        inp.down[code] = true;
        if (CQB.Keys.shouldPrevent(code)) e.preventDefault();
        CQB.Audio.resume(); // 任意键盘手势都尝试解锁 WebAudio
      });
      document.addEventListener('keyup', function (e) {
        var inp = cur().input; inp.down[e.code] = false; inp.released[e.code] = true;
      });
      root.addEventListener('blur', function () {
        var inp = cur().input;
        inp.down = Object.create(null); inp.pressed = Object.create(null);
        inp.dragging = false;
      });
      document.addEventListener('click', function (e) {
        var c = cur();
        if (!onCanvas(e) || blocked(c)) return;
        if (!document.pointerLockElement) self.requestLock(c);
      });
      document.addEventListener('pointerlockchange', function () {
        var c = cur(), inp = c.input;
        inp.locked = document.pointerLockElement === c.canvas;
        if (!inp.locked && c.state.phase === 'live' && !blocked(c)) CQB.UI.toast('鼠标已释放，点击画面继续（也可按住左键拖拽转视角）', 2);
      });
      document.addEventListener('mousemove', function (e) {
        var c = cur(), inp = c.input;
        if (c.state.settingsOpen || (!inp.locked && !inp.dragging)) return;
        inp.lookX += e.movementX || 0;
        inp.lookY += e.movementY || 0;
      });
      document.addEventListener('mousedown', function (e) {
        var c = cur(); if (!onCanvas(e) || blocked(c)) return;
        if (CQB.Settings && CQB.Settings.pending) return;
        var inp = c.input, code = 'Mouse' + e.button;
        var isFire = CQB.Keys.codes('fire').indexOf(code) >= 0;
        /* 没拿到指针锁定时，开火键退化为拖拽转视角 */
        if (isFire && !inp.locked) { inp.dragging = true; return; }
        if (!inp.down[code]) inp.pressed[code] = true;
        inp.down[code] = true;
        CQB.Audio.resume();
      });
      document.addEventListener('mouseup', function (e) {
        var inp = cur().input, code = 'Mouse' + e.button;
        inp.down[code] = false; inp.released[code] = true;
        if (CQB.Keys.codes('fire').indexOf(code) >= 0) inp.dragging = false;
      });
      document.addEventListener('contextmenu', function (e) { if (onCanvas(e)) e.preventDefault(); });
    },

    requestLock: function (ctx) {
      try {
        if (ctx.canvas.requestPointerLock) {
          /* 新版 Chrome 返回 Promise；无头/被拒绝时会产生未处理的 rejection */
          var p = ctx.canvas.requestPointerLock();
          if (p && typeof p.catch === 'function') p.catch(function () {});
        }
      } catch (e) { /* 降级到拖拽 */ }
      CQB.Audio.resume();
    },

    /* --------------------------- 状态重置 --------------------------- */
    reset: function (ctx) {
      var sp = (ctx.map && ctx.map.spawnAtk) || { x: -19, y: 0.9, z: 0 };
      this.yaw = Math.PI / 2; // 面朝走廊 +X
      this.pitch = 0; this.recoil = 0; this.stepDist = 0; this.dead = false;
      this.crouching = false; this.sprinting = false; this.ads = false;
      this.pos.x = sp.x; this.pos.y = CFG.player.bodyCenter; this.pos.z = sp.z;
      this.body.setTranslation({ x: sp.x, y: CFG.player.bodyCenter, z: sp.z }, true);
      this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      this.syncCamera(ctx, 0);
    },

    eye: function (ctx) {
      var c = ctx.camera.position;
      return { x: c.x, y: c.y, z: c.z };
    },
    forward: function (ctx) {
      var d = ctx.camera.getForwardRay().direction;
      return { x: d.x, y: d.y, z: d.z };
    },
    addRecoil: function (ctx, v) { this.recoil += v; },

    /* --------------------------- 每物理步：移动 --------------------------- */
    fixedUpdate: function (fdt, ctx) {
      var inp = ctx.input, st = ctx.state, p = CFG.player, K = CQB.Keys;
      if (!this.body) return;
      var frozen = st.overlay || st.buyOpen || st.helpOpen || st.settingsOpen;
      /* V0.4 滑铲：疾跑中按下蹲键（边沿）触发，需要有水平速度且冷却结束 */
      var v0 = this.body.linvel(), h0 = Math.hypot(v0.x, v0.z);
      if (!frozen && st.slideCd <= 0 && st.sliding <= 0 && K.down(inp, 'sprint') &&
          K.pressed(inp, 'crouch') && h0 > 3.2 && Math.abs(v0.y) < 0.3) {
        st.slideDir = { x: v0.x / h0, z: v0.z / h0 };
        st.sliding = p.slideTime;
        st.slideCd = p.slideCd + p.slideTime;
        ctx.bus.emit('player:slide', { pos: this.pos, dir: st.slideDir });
        CQB.Audio.play('footstep', { vol: 0.9 });
      }
      if (st.slideCd > 0) st.slideCd = Math.max(0, st.slideCd - fdt);
      if (st.sliding > 0) st.sliding = Math.max(0, st.sliding - fdt);
      var sliding = st.sliding > 0;

      this.crouching = (K.down(inp, 'crouch') || sliding) && !frozen;
      this.sprinting = K.down(inp, 'sprint') && !this.crouching && !K.down(inp, 'ads') && !frozen && !sliding;
      this.ads = K.down(inp, 'ads') && !this.sprinting && !frozen && !sliding;
      var canMove = !frozen;

      var f = (canMove && K.down(inp, 'forward') ? 1 : 0) - (canMove && K.down(inp, 'back') ? 1 : 0);
      var r = (canMove && K.down(inp, 'right') ? 1 : 0) - (canMove && K.down(inp, 'left') ? 1 : 0);
      var len = Math.hypot(f, r);
      if (len > 0) { f /= len; r /= len; }
      var sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
      var speed = p.speed * (this.crouching ? p.crouchMul : 1) * (this.sprinting ? p.sprintMul : 1) *
        (this.ads ? 0.72 : 1) * (st.ultSpeedMul || 1);
      var vx = (sy * f + cy * r) * speed, vz = (cy * f - sy * r) * speed;
      if (sliding) {
        /* 沿触发瞬间的方向滑行，速度从 slideSpeed 衰减到约 1/3 */
        var sl = p.slideSpeed * (0.32 + 0.68 * (st.sliding / p.slideTime));
        vx = st.slideDir.x * sl; vz = st.slideDir.z * sl;
      }

      var v = this.body.linvel();
      var k = 1 - Math.exp(-p.accel * fdt);
      var ny = v.y;
      if (this.jumpReq && !sliding && Math.abs(v.y) < 0.15) { ny = p.jump; this.jumpReq = false; }
      this.body.setLinvel({
        x: sliding ? vx : U.lerp(v.x, vx, k),
        y: ny,
        z: sliding ? vz : U.lerp(v.z, vz, k)
      }, true);
      if (!frozen && !sliding && K.pressed(inp, 'jump')) {
        this.jumpReq = true;
        K.codes('jump').forEach(function (code) { delete inp.pressed[code]; });
      }
    },

    /* --------------------------- 每帧：视角 / 相机 / 声音 --------------------------- */
    update: function (dt, ctx) {
      var inp = ctx.input, st = ctx.state, p = CFG.player;
      /* 原始鼠标 delta 一帧消费一次 */
      if (!st.overlay && !st.buyOpen && !st.helpOpen && !st.settingsOpen) {
        var sens = p.mouseSens * (this.sensMul || 1);   /* v1.0 开镜倍率缩放 */
        this.yaw += inp.lookX * sens;
        this.pitch = U.clamp(this.pitch + inp.lookY * sens, -p.maxPitch, p.maxPitch);
      }
      /* lookX/lookY 由主循环在 endFrame 统一清零，让 viewmodel 也能读到本帧鼠标增量 */
      this.recoil *= Math.exp(-dt * 9);

      var t = this.body.translation();
      this.pos.x = t.x; this.pos.y = t.y; this.pos.z = t.z;
      this.syncCamera(ctx, dt);
      CQB.Audio.setListener(this.pos, this.yaw);

      /* 脚步：按位移触发，蹲下大幅降低音量与传播距离（Bot 听觉感知） */
      var horiz = Math.hypot(this.body.linvel().x, this.body.linvel().z);
      if (horiz > 0.8 && st.phase !== 'end' && !st.overlay && !st.settingsOpen) {
        this.stepDist += horiz * dt;
        var stride = this.crouching ? 1.25 : (this.sprinting ? 1.05 : 0.92);
        if (this.stepDist >= stride) {
          this.stepDist = 0;
          var loud = this.crouching ? 7 : (this.sprinting ? 26 : 17);
          CQB.Audio.play('footstep', { vol: this.crouching ? 0.28 : 0.55 });
          ctx.bus.emit('player:footstep', { pos: this.eye(ctx), loud: loud });
        }
      }
    },

    syncCamera: function (ctx, dt) {
      var p = CFG.player, cam = ctx.camera, st = ctx.state;
      this.bob += dt * (this.sprinting ? 15 : 10);
      var bobAmt = Math.min(1, Math.hypot(this.body.linvel().x, this.body.linvel().z) / p.speed);
      /* 滑铲时视点压到 slideEye，用插值避免高度跳变 */
      var targetEye = st.sliding > 0 ? p.slideEye : (this.crouching ? p.eyeCrouch : p.eyeStand);
      if (this.eyeCur === undefined) this.eyeCur = targetEye;
      this.eyeCur = U.lerp(this.eyeCur, targetEye, Math.min(1, dt * 14));
      cam.position.set(this.pos.x, this.pos.y + (this.eyeCur - p.bodyCenter) + Math.sin(this.bob) * 0.018 * bobAmt, this.pos.z);
      cam.rotation.x = this.pitch - this.recoil;
      cam.rotation.y = this.yaw;
      cam.rotation.z = 0;
      /* FOV 由设置面板控制（ctx.state.fov，弧度）；滑铲时略放大增强速度感 */
      var base = (st.fov || 1.15) * (st.ultFovMul || 1);
      /* v1.1 CODM 式：机瞄/红点只做轻微收窄（0.88），高倍镜的倍率由 04c-scope 单独接管 */
      var targetFov = this.ads ? base * 0.88 : (this.sprinting ? base * 1.045 : base);
      if (st.sliding > 0) targetFov *= 1.06;
      cam.fov = U.lerp(cam.fov, targetFov, Math.min(1, dt * 12));
    },

    /* --------------------------- 受伤 / 死亡 --------------------------- */
    damage: function (ctx, amount, fromPos) {
      var st = ctx.state;
      if (st.phase !== 'live' || this.dead) return;
      var rest = amount;
      if (st.armor > 0) {
        var absorbed = Math.min(st.armor, rest * 0.66);
        st.armor = Math.max(0, st.armor - absorbed);
        rest -= absorbed;
      }
      st.hp = Math.max(0, st.hp - rest);
      CQB.Audio.play('hurt', { vol: 0.8 });
      ctx.bus.emit('damage:taken', { amount: amount, from: fromPos });
      if (st.hp <= 0) {
        this.dead = true;
        if (st.mode === 'tdm' && CQB.TDM) {
          /* 团队战：玩家死亡不结束比赛，敌方记 1 杀，3 秒后满状态重生 */
          CQB.TDM.addKill(ctx, 'enemy');
          ctx.bus.emit('player:dead', { pos: this.pos });
          CQB.UI.toast('你被击倒，3 秒后重生', 2.5);
          var self = this;
          setTimeout(function () {
            var c2 = CQB.ctx;
            if (!c2 || c2.state.mode !== 'tdm' || (c2.state.tdm && c2.state.tdm.over)) return;
            var W = CQB.CFG.weapons[c2.state.weapon];
            c2.state.hp = CQB.CFG.player.hp;
            c2.state.armor = 0;
            c2.state.mag = W.mag; c2.state.reserve = W.reserve; c2.state.reloading = 0;
            c2.state.sliding = 0; c2.state.slideCd = 0;
            self.dead = false;
            CQB.Player.reset(c2);
            CQB.UI.toast('已重生', 1.5);
          }, 3000);
        } else {
          CQB.Economy.endRound(ctx, false, '你被守军击倒');
        }
      }
    }
  };

  CQB.Player = Player;

  /* 玩家脚部世界 Y：玩家胶囊中心(pos.y) 到脚 ≈0.9m（bodyCenter 0.87 ≈ 0.9）。
   * 联机模块用它同步远端玩家脚部高度；ctx.player 未注入时回退到 CQB.Player.pos。 */
  CQB.Player.footY = function (ctx) {
    var p = (ctx && ctx.player && ctx.player.pos) ? ctx.player.pos : CQB.Player.pos;
    return p.y - 0.9;
  };
})(window.CQB);


/* ===== 模块：js/04b-viewmodel.js ===== */
/* =========================================================================
 * 04b-viewmodel.js — 第一人称持枪模型 + 程序化动作系统（COD 风格骨骼层级版）
 * -------------------------------------------------------------------------
 * 参考 CoD ViewModel 设计：
 *   - 完整骨骼层级驱动：root → 肩/锁骨 → 大臂 → 小臂 → 手 → weaponMount
 *   - 武器挂在 weaponMount，所有部件 parent 到 weaponMount
 *   - 双臂可见白盒，随骨骼自然弯肘（两点约束 + 肘部偏移）
 *   - 姿态分层：HIP → ADS 插值、Sprint 侧倾、Crouch 下压、Slide 收枪
 *   - 叠加层：移动 bob、待机呼吸、鼠标惯性 sway、开火后坐弹簧、换弹动作
 *   - 关键：weaponMount 世界变换由分层数学直接求得，保证 ADS 时枪身瞄具
 *     精准落在屏幕中心（准星淡出交给武器机瞄/光瞄），双手自动跟到握把/护木
 *   - 渲染组 3：武器与手臂永远画在世界之上、不穿墙
 *   - 全部白盒生成，零外部资源。lateUpdate 在 Physics.step 之后调用。
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var U = CQB.Util;

  /* ======================== 武器外形表（与 01-core 同步） ======================== */
  var GUNS = {
    /* optic：CODM 那套光学分类 —— 红点(reddot) / 机械瞄具(iron) / 高倍镜(scope) */
    classic:   { len: .34, barrel: .13, mag: .13, stock: 0,    scope: false, optic: 'iron',   body: '#3c4650', magOffset: -.065 },
    ghost:     { len: .38, barrel: .20, mag: .14, stock: 0,    scope: false, optic: 'iron',   body: '#39434c', magOffset: -.07 },
    spectre:   { len: .46, barrel: .18, mag: .20, stock: .12,  scope: false, optic: 'reddot', body: '#37424c', magOffset: -.08 },
    vandal:    { len: .54, barrel: .26, mag: .17, stock: .16,  scope: false, optic: 'reddot', body: '#3d4854', magOffset: -.075 },
    operator:  { len: .72, barrel: .40, mag: .12, stock: .22,  scope: true,  optic: 'scope',  body: '#46515c', magOffset: -.06 },
    shotgun:   { len: .40, barrel: .18, mag: .10, stock: .14,  scope: false, optic: 'iron',   body: '#42342c', magOffset: -.055 },
    lmg:       { len: .66, barrel: .42, mag: .22, stock: .20,  scope: false, optic: 'reddot', body: '#3a444e', magOffset: -.10 },
    dmr:       { len: .60, barrel: .34, mag: .16, stock: .18,  scope: true,  optic: 'scope',  body: '#454f59', magOffset: -.07 },
    autosniper:{ len: .64, barrel: .40, mag: .14, stock: .20,  scope: true,  optic: 'scope',  body: '#4a5560', magOffset: -.07 },
  };

  /* v1.2 瞬狙：每把枪的开镜时间（秒）。狙击不是最慢的 —— 它必须够快才玩得出瞬狙，
   * 真正限制瞬狙的是"架稳判定"（见 05-combat 的散布门限），不是动画时长。 */
  var ADS_TIME = {
    operator: .30, autosniper: .27, dmr: .24,
    vandal: .17, spectre: .15, lmg: .22, shotgun: .17,
    classic: .13, ghost: .13
  };
  function adsTimeFor(id) { return ADS_TIME[id] || .16; }

  /* ======================== 基准姿态（相机局部坐标，+Z 朝前） ========================
   * 所有向量单位：米/弧度
   * HIP：腰射自然持枪
   * AIM：开镜——枪身瞄具中心对齐屏幕中心（相机 -Z 轴），左右眼偏移已在相机 FOV 处理
   * SPRINT：疾跑收枪下压侧倾
   * CROUCH：蹲姿微调（仅位置下压）
   * SLIDE：滑铲收枪贴胸
   * ========================================================================= */
  var POSES = {
    HIP:     { pos: { x:  .235, y: -.185, z:  .60 }, rot: { x:  .012, y: -.062, z:  .022 } },
    /* AIM 的 y 不写死：机瞄枪要让准星（y≈+.098）/ 光瞄枪要让镜筒（y≈+.115）
       正好落在屏幕中心，见 lateUpdate 里的 aimY(g) */
    AIM:     { pos: { x:  0,   y: -.098, z:  .50 }, rot: { x:  0,   y:  0,     z:  0     } },
    SPRINT:  { pos: { x:  .05, y: -.07,  z:  .02 }, rot: { x: -.22, y: -.12,  z:  .42 } },
    CROUCH:  { pos: { x:  0,   y: -.045, z:  0   }, rot: { x:  0,   y:  0,    z:  0    } },
    SLIDE:   { pos: { x:  .035, y: -.09, z: -.11 }, rot: { x:  .24, y:  .06,  z:  .24 } },
  };

  /* 开镜几何：让「瞄具中心」正好落在屏幕中心（相机局部 y=0, x=0），
     z 按枪长前推，保证机匣后部退到视野下沿、不糊住准心。
     返回 vs 缩放后的三个值，供 lateUpdate 使用。 */
  function aimGeom(g, vs) {
    var optic = g ? (g.optic || (g.scope ? 'scope' : 'iron')) : 'iron';
    /* 瞄准线高度按瞄具种类取：红点玻璃面 / 缺口 / 镜筒中心 */
    var sightY = (optic === 'scope' ? 0.115 : optic === 'reddot' ? 0.108 : 0.098) * vs;
    var len = (g ? g.len : 0.34) * vs;
    /* v1.1：CODM 的瞄具是"贴脸"的 —— 机瞄/红点把枪拉近，瞄具在屏幕上更大更清楚；
       高倍镜反而要往前推，否则镜筒后座会糊住圆心。 */
    var z = optic === 'scope' ? (0.34 + len * 0.5) : (0.30 + len * 0.32);
    return { y: -sightY, z: z };
  }

  /* ======================== 骨骼基准（相机局部坐标，固定肩点） ========================
   * 手臂其余关节每帧由「肩→肘→手」两点约束 + 肘部偏移解算
   * ========================================================================= */
  /* ⚠ z 必须为正：负值会把肩点放到相机背后，被近裁剪面切掉 → 手臂完全看不见
     （v0.6 就是这个毛病）。肩点摆在屏幕下沿稍前方，肘部向前下方弯，手再回到握把。 */
  var ROOT_BASE   = { x: 0,     y: -.20, z:  .16 };
  var SHOULDER_R  = { x:  0.23, y: -.255, z:  .20 };
  var SHOULDER_L  = { x: -0.20, y: -.275, z:  .16 };
  var BEND_R      = { x:  0.10, y: -.10,  z: -.14 };
  var BEND_L      = { x: -0.09, y: -.11,  z: -.15 };

  /* ======================== 材质/网格工厂 ======================== */
  function V3(x, y, z) { return new BABYLON.Vector3(x || 0, y || 0, z || 0); }
  function mat(ctx, hex, gloss) {
    var key = 'vm_' + hex + '_' + (gloss || 0);
    ctx.matCache = ctx.matCache || {};
    if (ctx.matCache[key]) return ctx.matCache[key];
    var m = new BABYLON.StandardMaterial(key, ctx.scene);
    m.diffuseColor = BABYLON.Color3.FromHexString(hex);
    m.specularColor = new BABYLON.Color3(gloss || .10, gloss || .10, (gloss || .10) + .02);
    m.ambientColor = BABYLON.Color3.FromHexString(hex).scale(.45);
    m.freeze();
    ctx.matCache[key] = m;
    return m;
  }
  function box(ctx, parent, name, w, h, d, x, y, z, color, gloss) {
    var m = BABYLON.MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, ctx.scene);
    m.parent = parent; m.position.set(x, y, z);
    m.material = mat(ctx, color, gloss);
    m.renderingGroupId = 3; m.isPickable = false;
    return m;
  }
  function tube(ctx, parent, name, dia, len, x, y, z, color) {
    var m = BABYLON.MeshBuilder.CreateCylinder(name, { diameter: dia, height: len, tessellation: 10 }, ctx.scene);
    m.parent = parent; m.position.set(x, y, z);
    m.rotation.x = Math.PI / 2;
    m.material = mat(ctx, color, .24);
    m.renderingGroupId = 3; m.isPickable = false;
    return m;
  }
  function orientTo(dir) {  // 让本地 +Z 对齐 dir
    var len = Math.hypot(dir.x, dir.y, dir.z);
    if (len < 1e-5) return { x: 0, y: 0, z: 0 };
    var nx = dir.x / len, ny = dir.y / len, nz = dir.z / len;
    return { x: Math.asin(-ny), y: Math.atan2(nx, nz), z: 0 };
  }
  function placeSeg(mesh, fromV, toV) {
    var dx = toV.x - fromV.x, dy = toV.y - fromV.y, dz = toV.z - fromV.z;
    var len = Math.hypot(dx, dy, dz);
    mesh.scaling.z = Math.max(0.001, len);
    mesh.position.set(dx * 0.5, dy * 0.5, dz * 0.5);
    var r = orientTo({ x: dx, y: dy, z: dz });
    mesh.rotation.set(r.x, r.y, r.z);
  }

  /* ======================== ViewModel 主对象 ======================== */
  var VM = {
    /* 骨骼 TransformNode */
    root: null, clavR: null, upArmR: null, foreArmR: null, handR: null, weaponMount: null,
    clavL: null, upArmL: null, foreArmL: null, handL: null,
    /* 可见臂段白盒 */
    upArmRmesh: null, foreArmRmesh: null, handRmesh: null,
    upArmLmesh: null, foreArmLmesh: null, handLmesh: null,
    /* 状态 */
    weapon: '', gun: null, parts: [], magMesh: null,
    t: 0, bobT: 0,
    adsT: 0, sprintT: 0, crouchT: 0, slideT: 0,
    swayX: 0, swayY: 0,
    /* 后坐弹簧：位置后冲 rc/rv，枪口上抬 rp/rpv，侧倾 rzKick */
    rc: 0, rv: 0, rp: 0, rpv: 0, rzKick: 0,
    /* 换弹 */
    reloadProg: 0, reloadStage: 0,
    lastWeapon: '',

    /* ---- 构建骨骼层级（全部 TransformNode，parent 到上一级 / 相机） ---- */
    buildBones: function (ctx) {
      var s = ctx.scene, self = this;
      function node(name, parent) {
        var n = new BABYLON.TransformNode(name, s);
        n.parent = parent; return n;
      }
      this.root = node('cqb-vm-root', ctx.camera);
      this.clavR = node('cqb-clavR', this.root);
      this.upArmR = node('cqb-upArmR', this.clavR);
      this.foreArmR = node('cqb-foreArmR', this.upArmR);
      this.handR = node('cqb-handR', this.foreArmR);
      this.weaponMount = node('cqb-weaponMount', this.handR);
      this.clavL = node('cqb-clavL', this.root);
      this.upArmL = node('cqb-upArmL', this.clavL);
      this.foreArmL = node('cqb-foreArmL', this.upArmL);
      this.handL = node('cqb-handL', this.foreArmL);
    },

    /* ---- 可见双臂白盒：大臂/小臂为可拉伸段，手部小盒 ---- */
    buildArms: function (ctx) {
      /* 尺寸偏细：0.4~0.7m 的近景里 0.12 宽的方盒会糊满屏幕，读不出是手臂 */
      var sleeve = '#39434f', glove = '#4a5563';
      function seg(name, bone, w, h, color) {
        var m = box(ctx, bone, name, w, h, 1, 0, 0, 0, color, .05);
        m.scaling.z = 0.3; return m;
      }
      /* 只画小臂 + 手：大臂离相机只有 0.2m，0.078 宽的方盒会糊成一片大灰块，
         CoD 的第一人称模型同样只露出小臂（袖子）与手套。 */
      this.upArmRmesh = null;
      this.upArmLmesh = null;
      this.foreArmRmesh = seg('cqb-armR-f', this.foreArmR, .062, .070, sleeve);
      this.foreArmLmesh = seg('cqb-armL-f', this.foreArmL, .062, .070, sleeve);
      this.handRmesh = box(ctx, this.handR, 'cqb-handR-m', .072, .072, .105, 0, -.012, -.006, glove, .06);
      this.handLmesh = box(ctx, this.handL, 'cqb-handL-m', .072, .068, .105, 0, -.008, .0, glove, .06);
    },

    init: function (dt, ctx) {
      this.buildBones(ctx);
      this.buildArms(ctx);
      this.equip(ctx, ctx.state.weapon);
      var self = this;
      ctx.bus.on('weapon:fire', function (p) { self.addRecoil(p && p.weapon); });
      ctx.bus.on('weapon:equip', function (p) { if (p && p.id) self.equip(ctx, p.id); });
      ctx.bus.on('round:start', function () {
        self.rc = 0; self.rv = 0; self.rp = 0; self.rpv = 0; self.rzKick = 0;
        self.reloadProg = 0; self.reloadStage = 0;
      });
    },

    /* ---- 按武器外形重建白盒枪身（部件全部 parent 到 weaponMount） ---- */
    equip: function (ctx, id) {
      if (!this.weaponMount) return;
      for (var i = 0; i < this.parts.length; i++) this.parts[i].dispose();
      this.parts = [];
      this.weapon = id;
      this.gun = GUNS[id] || GUNS.classic;
      var g = this.gun, r = this.weaponMount;
      var self = this;
      var B = function (n, w, h, d, x, y, z, c, gl) {
        var m = box(ctx, r, n, w, h, d, x, y, z, c, gl); self.parts.push(m); return m;
      };
      var T = function (n, dia, len, x, y, z, c) {
        var m = tube(ctx, r, n, dia, len, x, y, z, c); self.parts.push(m); return m;
      };
      var dark = '#20272f', metal = '#6a7885';

      /* 机匣 / 护木 / 枪管 / 枪口 */
      B('vm-receiver', .094, .102, g.len, 0, 0, 0, g.body, .18);
      B('vm-upper', .095, .035, g.len * .86, 0, .072, .01, dark, .12);
      B('vm-handguard', .085, .085, g.barrel * .82, 0, .008, g.len / 2 + g.barrel * .38, dark, .10);
      T('vm-barrel', .034, g.barrel, 0, .012, g.len / 2 + g.barrel * .62, metal);
      T('vm-muzzle', .046, .045, 0, .012, g.len / 2 + g.barrel * 1.18, dark);

      /* 弹匣 / 握把 / 枪托 */
      var mg = B('vm-mag', .072, g.mag, .09, 0, g.magOffset - g.mag / 2, .01, '#2e3741', .10);
      mg.rotation.x = -.16;
      this.magMesh = mg;
      var grip = B('vm-grip', .062, .16, .078, 0, -.15, -g.len * .24, dark, .06);
      grip.rotation.x = .26;
      if (g.stock > 0) {
        B('vm-stock', .082, .105, g.stock, 0, -.012, -g.len / 2 - g.stock / 2, g.body, .10);
        B('vm-butt', .09, .14, .028, 0, -.012, -g.len / 2 - g.stock, dark, .06);
      }

      /* 瞄具：高倍镜 / 红点 / 机械瞄具（CODM 三分类） */
      var optic = g.optic || (g.scope ? 'scope' : 'iron');
      if (optic === 'reddot') {
        /* 红点镜：底座 + 圆环外壳 + 半透明镜片 + 自发光红点（带一圈晕）。
           红点中心固定在 y=.108 的瞄准线上，开镜时正好落在屏幕中心。 */
        var rdZ = -g.len * .10;
        B('vm-rd-base', .034, .024, .054, 0, .084, rdZ, metal, .2);
        var ring = BABYLON.MeshBuilder.CreateTorus('vm-rd-ring', { diameter: .076, thickness: .009, tessellation: 20 }, ctx.scene);
        ring.parent = r; ring.position.set(0, .108, rdZ); ring.rotation.x = Math.PI / 2;
        ring.material = mat(ctx, dark, .24); ring.renderingGroupId = 3; ring.isPickable = false;
        self.parts.push(ring);
        var glass = BABYLON.MeshBuilder.CreateDisc('vm-rd-glass', { radius: .036, tessellation: 20 }, ctx.scene);
        glass.parent = r; glass.position.set(0, .108, rdZ + .004);
        var gm = new BABYLON.StandardMaterial('vm-rd-glass-mat', ctx.scene);
        gm.emissiveColor = BABYLON.Color3.FromHexString('#3a1020');
        gm.diffuseColor = new BABYLON.Color3(0, 0, 0);
        gm.alpha = .22; gm.backFaceCulling = false; gm.disableDepthWrite = true;
        glass.material = gm; glass.renderingGroupId = 3; glass.isPickable = false;
        self.parts.push(glass);
        var dot = BABYLON.MeshBuilder.CreateSphere('vm-rd-dot', { diameter: .0062, segments: 6 }, ctx.scene);
        dot.parent = r; dot.position.set(0, .108, rdZ + .007);
        var dm = new BABYLON.StandardMaterial('vm-rd-dot-mat', ctx.scene);
        dm.emissiveColor = BABYLON.Color3.FromHexString('#ff2a34');
        dm.diffuseColor = new BABYLON.Color3(0, 0, 0);
        dm.disableLighting = true;
        dot.material = dm; dot.renderingGroupId = 3; dot.isPickable = false;
        self.parts.push(dot);
        var halo = BABYLON.MeshBuilder.CreateSphere('vm-rd-halo', { diameter: .015, segments: 8 }, ctx.scene);
        halo.parent = r; halo.position.set(0, .108, rdZ + .007);
        var hm = new BABYLON.StandardMaterial('vm-rd-halo-mat', ctx.scene);
        hm.emissiveColor = BABYLON.Color3.FromHexString('#ff5a64');
        hm.diffuseColor = new BABYLON.Color3(0, 0, 0);
        hm.alpha = .28; hm.disableDepthWrite = true; hm.disableLighting = true;
        halo.material = hm; halo.renderingGroupId = 3; halo.isPickable = false;
        self.parts.push(halo);
      } else if (optic === 'scope') {
        T('vm-scope', .068, .24, 0, .115, -.02, dark);
        B('vm-scope-ring1', .078, .078, .022, 0, .115, -.13, metal, .3);
        B('vm-scope-ring2', .078, .078, .022, 0, .115, .09, metal, .3);
        B('vm-mount', .05, .035, .16, 0, .088, -.02, metal, .2);
      } else {
        /* v1.0.1 机瞄做“照门缺口”而不是一块实心方块：
         * 原来后方 .078 宽的整块后照门在 0.5m 近景里约 125px，等于把准心糊上一块黑板。
         * 现在改成「底座 + 两根立柱」，中间留 0.04 的缺口；准星削到 9mm 宽，
         * 开镜时是通过缺口看准星对准目标，跟真枪一致。 */
        var zR = -g.len * .26, zF = g.len / 2 + g.barrel * .55;
        B('vm-rs-base', .062, .011, .018, 0, .084, zR, metal, .18);
        B('vm-rs-l', .013, .032, .015, -.027, .099, zR, dark, .06);
        B('vm-rs-r', .013, .032, .015,  .027, .099, zR, dark, .06);
        B('vm-fs-base', .024, .009, .020, 0, .085, zF, metal, .18);
        B('vm-front-sight', .009, .030, .013, 0, .098, zF, dark, .06);
      }
    },

    /* ---- 开火后坐：给弹簧一个冲量，lateUpdate 里阻尼回正 ---- */
    addRecoil: function (id) {
      var W = CQB.CFG.weapons[id] || {};
      var k = U.clamp((W.recoil || .012) / .012, .6, 3.2);
      var ads = this.adsT;
      this.rv += 3.0 * k * (1 + ads * 0.3);
      this.rpv += 4.6 * k * (1 + ads * 0.5);
      this.rzKick += U.rand(-.012, .012) * k;
    },

    /* ---- 换弹触发（Combat.reload 调用） ---- */
    startReload: function () {
      if (this.reloadStage === 0) {
        this.reloadStage = 1;
        this.reloadProg = 0;
      }
    },

    /* ---- 每帧合成所有姿态层并解算骨骼（lateUpdate） ---- */
    lateUpdate: function (dt, ctx) {
      if (!this.root) return;
      var st = ctx.state, p = CQB.Player, inp = ctx.input;
      this.t += dt;
      var g = this.gun || GUNS.classic;
      var ads = !!p.ads, sprint = !!p.sprinting, crouch = !!p.crouching, sliding = st.sliding > 0;

      /* 1) 姿态权重：指数平滑过渡 */
      /* v1.2：开镜速度按枪表 —— 3/at 的时间常数 ≈ 0.95 在 at 秒内到位；收镜快 30% 便于连续瞬狙 */
      var at = adsTimeFor(st.weapon);
      var ks_ads = 1 - Math.exp(-dt * (ads ? 3 / at : 3 / (at * 0.7)));
      var ks_spr = 1 - Math.exp(-dt * 12);
      var ks_crc = 1 - Math.exp(-dt * 10);
      var ks_sld = 1 - Math.exp(-dt * 13);
      this.adsT    = U.lerp(this.adsT,    ads      ? 1 : 0, ks_ads);
      this.sprintT = U.lerp(this.sprintT, sprint   ? 1 : 0, ks_spr);
      this.crouchT = U.lerp(this.crouchT, crouch   ? 1 : 0, ks_crc);
      this.slideT  = U.lerp(this.slideT,  sliding  ? 1 : 0, ks_sld);
      var a = this.adsT;
      var s = this.sprintT * (1 - a * .92);
      var c = this.crouchT * (1 - a * .5);
      var sd = this.slideT;

      /* 2) 鼠标惯性摆动：整体上半身（肩+枪）朝转向反方向轻微滞后
         面板打开时不应用，否则「枪晃但视角不转」 */
      var uiBlocked = st.overlay || st.buyOpen || st.helpOpen || st.settingsOpen;
      var tx = uiBlocked ? 0 : U.clamp(-inp.lookX * .0016, -.05, .05);
      var ty = uiBlocked ? 0 : U.clamp(inp.lookY * .0012, -.04, .04);
      var ks = 1 - Math.exp(-dt * 9);
      this.swayX = U.lerp(this.swayX, tx, ks);
      this.swayY = U.lerp(this.swayY, ty, ks);

      /* 3) 后坐弹簧（二阶阻尼：位置后冲 + 枪口上抬 + 侧倾） */
      this.rv += (-this.rc * 120 - this.rv * 18) * dt; this.rc += this.rv * dt;
      this.rpv += (-this.rp * 150 - this.rpv * 20) * dt; this.rp += this.rpv * dt;
      this.rzKick *= Math.exp(-dt * 12);

      /* 4) 移动摆动：疾跑频率/幅度更大；静止保留呼吸 */
      var vel = p.body ? p.body.linvel() : { x: 0, z: 0 };
      var speed = Math.hypot(vel.x, vel.z);
      var moving = U.clamp(speed / CQB.CFG.player.speed, 0, 1);
      this.bobT += dt * (s > .5 ? 15 : 10) * Math.max(.25, moving);
      var amp = (s > .5 ? .028 : .014) * moving * (1 - a * .75);
      var bx = Math.sin(this.bobT) * amp;
      var by = Math.abs(Math.cos(this.bobT)) * amp * .85;
      var breath = Math.sin(this.t * 1.7) * .0038 * (1 - moving) * (1 - a);

      /* 5) 换弹动作进度 */
      if (st.reloading > 0) {
        var W = CQB.CFG.weapons[st.weapon];
        var reloadT = (W && W.reload) || 2.0;
        this.reloadProg = U.clamp(1 - st.reloading / reloadT, 0, 1);
        if (this.reloadProg < 0.35) this.reloadStage = 1;
        else if (this.reloadProg < 0.7) this.reloadStage = 2;
        else this.reloadStage = 3;
      } else {
        this.reloadProg = 0;
        this.reloadStage = 0;
      }
      var rl = Math.sin(Math.PI * this.reloadProg) * (this.reloadStage > 0 ? 1 : 0);

      /* 6) weaponMount 世界位置/旋转 = 分层叠加 */
      /* 枪身缩放（长枪在 0.5m 内视觉占比过大 → 按枪长轻微缩小） */
      var vs = U.clamp(1.02 - (g.len - 0.34) * 0.35, 0.82, 1.02);
      var aim = aimGeom(g, vs);
      /* 开镜"贴脸"：前推 30mm + 整体放大 2%，配合快速插值做出 CODM 那种推镜感 */
      var pull = a * 0.030;
      var wx = U.lerp(POSES.HIP.pos.x,   POSES.AIM.pos.x,   a) +
               POSES.SPRINT.pos.x * s + POSES.SLIDE.pos.x * sd + bx;
      var wy = U.lerp(POSES.HIP.pos.y,   aim.y,             a) +
               POSES.SPRINT.pos.y * s + POSES.SLIDE.pos.y * sd + by + breath -
               rl * .13 + this.crouchT * POSES.CROUCH.pos.y;
      var wz = U.lerp(POSES.HIP.pos.z,   aim.z,             a) +
               POSES.SPRINT.pos.z * s + POSES.SLIDE.pos.z * sd -
               this.rc * .11 - rl * .05 + pull;
      var wrx = U.lerp(POSES.HIP.rot.x,  POSES.AIM.rot.x,  a) +
                POSES.SPRINT.rot.x * s + POSES.SLIDE.rot.x * sd -
                this.rp * .6 + rl * .35;
      var wry = U.lerp(POSES.HIP.rot.y,  POSES.AIM.rot.y,  a) +
                POSES.SPRINT.rot.y * s + POSES.SLIDE.rot.y * sd;
      var wrz = U.lerp(POSES.HIP.rot.z,  POSES.AIM.rot.z,  a) +
                POSES.SPRINT.rot.z * s + POSES.SLIDE.rot.z * sd +
                rl * .5 + bx * 1.8 + this.rzKick + a * .014;   /* 开镜略侧倾，CODM 的枪身角度 */

      var wpos = V3(wx, wy, wz);

      /* 7) 上半身基准（root + 双肩）随 sway/呼吸整体轻微移动 */
      var sway = V3(this.swayX * 0.5, this.swayY * 0.5, 0);
      var rootPos = V3(ROOT_BASE.x, ROOT_BASE.y + breath, ROOT_BASE.z).add(sway);
      var rs = V3(SHOULDER_R.x, SHOULDER_R.y, SHOULDER_R.z).add(sway);
      var ls = V3(SHOULDER_L.x, SHOULDER_L.y, SHOULDER_L.z).add(sway);

      /* 8) 双手世界位置 = weaponMount 世界 + 握把/护木偏移（与枪身建模一致） */
      /* 与枪身建模一致：握把在 -0.15 处（略抬，保证右手进画面），护木在前方 30% */
      var gripOff = V3(0.015, -0.128, -g.len * 0.24);
      var handOff = V3(-0.025, -0.055, g.len * 0.30);
      var rh = wpos.add(gripOff);
      var lh = wpos.add(handOff);

      /* 9) 肘点 = 肩手中点 + 弯曲偏移（朝前弯肘） */
      var re = rs.add(rh).scale(0.5).add(V3(BEND_R.x, BEND_R.y, BEND_R.z));
      var le = ls.add(lh).scale(0.5).add(V3(BEND_L.x, BEND_L.y, BEND_L.z));

      /* 10) 解算骨骼
       * ⚠ v0.6 遗留 bug：这里原本用 node.setAbsolutePosition(v)，而 v 是**相机局部**
       *   坐标，setAbsolutePosition 却按**世界**坐标解释 → 相机在 (-8.3,1.6,0) 时
       *   整条骨骼链被搬到世界原点，枪离玩家 8 米躺在地上（这就是「枪模 bug」）。
       *   正确做法：所有骨骼 rotation 恒为 0、只是位置节点，且整条链的父节点就是相机，
       *   所以「局部偏移 = 目标点 − 父节点目标点」。root 的父就是相机，
       *   直接写相机局部坐标即可。 */
      var self = this;
      function loc(node, cur, parentCur) {
        node.position.set(cur.x - parentCur.x, cur.y - parentCur.y, cur.z - parentCur.z);
        node.rotation.set(0, 0, 0);
      }
      loc(this.root, rootPos, V3(0, 0, 0));      // root 父节点是相机 → 局部=相机局部
      loc(this.clavR, rs, rootPos);
      loc(this.upArmR, rs, rs);
      loc(this.foreArmR, re, rs);
      loc(this.handR, rh, re);
      loc(this.clavL, ls, rootPos);
      loc(this.upArmL, ls, ls);
      loc(this.foreArmL, le, ls);
      loc(this.handL, lh, le);

      /* weaponMount 相对 handR，旋转即相机空间下的枪身姿态 */
      this.weaponMount.position.set(wpos.x - rh.x, wpos.y - rh.y, wpos.z - rh.z);
      this.weaponMount.rotation.set(wrx, wry, wrz);
      this.weaponMount.scaling.set(vs * (1 + a * .02), vs * (1 + a * .02), vs * (1 + a * .02));
      this.weaponMount.computeWorldMatrix(true);

      /* 10.5) v1.0：高倍镜生效时整把枪与双臂一起隐藏 —— 视野交给 CQB.Scope 的圆形光学窗，
       *      这也是「实心白盒挡视线」的正面解法：不是把枪挪开，而是开镜后不再画它。 */
      var scopeT = st.scopeT || 0;
      var hideVm = scopeT > 0.5;
      if (this._vmHidden !== hideVm) {
        this._vmHidden = hideVm;
        if (this.root) this.root.setEnabled(!hideVm);
      }

      /* 11) 可见臂段摆到「肩→肘→手」两点之间 */
      if (this.foreArmRmesh) placeSeg(this.foreArmRmesh, re, rh);
      if (this.foreArmLmesh) placeSeg(this.foreArmLmesh, le, lh);

      /* 12) 换弹中段隐去弹匣（右手/小臂已随 weaponMount 下探） */
      if (this.magMesh) {
        this.magMesh.visibility = (this.reloadStage === 2 && this.reloadProg > 0.35 && this.reloadProg < 0.7) ? 0 : 1;
      }

      /* 13) 举镜时准星淡出，交给武器瞄具（CoD 式） */
      var cross = CQB.UI && CQB.UI.el ? CQB.UI.el['cqb-cross'] : null;
      if (cross) cross.style.opacity = (1 - Math.max(a * .9, (st.scopeT || 0))).toFixed(3);
    }
  };

  VM.adsTimeFor = adsTimeFor;
  CQB.ViewModel = VM;
})(window.CQB);

/* ===== 模块：js/04c-scope.js ===== */
/* =========================================================================
 * 04c-scope.js — 真正的光学准镜（v1.0）
 * -------------------------------------------------------------------------
 * 之前开镜的毛病：狙击枪 ADS 只是把白盒镜筒抬到屏幕中心，实心盒子糊住视野，
 * 既没有放大也没有准镜视场。这里改成 CoD / 真实狙击镜的做法：
 *
 *   1) 真实变焦：把相机 FOV 收到 base / zoom（operator 6×、AUTO-SNIPER 4×、
 *      DMR 3×）。用 FOV 收窄来放大是逐像素真实渲染，不是贴图拉伸，不会糊。
 *   2) 真实视场遮罩：圆外全黑（box-shadow 扩散铺满）+ 镜筒内壁暗角 +
 *      镜片边缘色散，只剩一个圆形光学视场。
 *   3) 分划板：十字 + 密位刻度 + 下方测距梯 + 中心红点，SVG 画，缩放不糊。
 *   4) 手感：开镜时鼠标灵敏度按倍率缩放（不然 6× 下动一下就飞出画面）、
 *      分划板随呼吸轻微游走、开火后坐把分划板顶一下再回正。
 *   5) 枪模在 k>0.5 时整体隐藏 —— 这才是"不挡视线"。
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var U = CQB.Util;

  /* 各枪倍率写进 CFG.weapons[*].zoom（0 = 机瞄，无准镜遮罩） */
  function zoomOf(ctx) {
    var W = CQB.CFG.weapons[ctx.state.weapon];
    return (W && W.zoom) || 0;
  }
  function smoothstep(x) { return x * x * (3 - 2 * x); }

  var S = {
    t: 0,               /* 0..1 开镜进度 */
    zoom: 1,
    el: null,
    reticle: null,
    zoomLabel: null,
    nameLabel: null,
    flashEl: null,
    flashT: 0,
    _lastZoom: 0,

    init: function (dt, ctx) {
      this.t = 0; this.zoom = 1; this._lastZoom = 0;
      ctx.state.scopeT = 0;
      this.build();
    },

    build: function () {
      var host = document.getElementById('cqb-ui') || document.body;
      var el = document.createElement('div');
      el.id = 'cqb-scope';
      el.className = 'hide';
      /* 分划板：视图 1000x1000，中心 500,500。细线 + 密位点 + 下方测距梯 */
      var dots = '';
      for (var i = 1; i <= 5; i++) {
        var d = i * 62;
        dots += '<circle cx="500" cy="' + (500 + d) + '" r="4.2" fill="#0d0f12"/>';
        dots += '<circle cx="' + (500 + d) + '" cy="500" r="4.2" fill="#0d0f12"/>';
        dots += '<circle cx="' + (500 - d) + '" cy="500" r="4.2" fill="#0d0f12"/>';
      }
      var ticks = '';
      for (var j = 1; j <= 8; j++) {
        var y = 500 + j * 62;
        var w = j % 2 === 0 ? 26 : 16;
        ticks += '<line x1="' + (500 - w) + '" y1="' + y + '" x2="' + (500 + w) + '" y2="' + y + '" stroke="#0d0f12" stroke-width="2.4"/>';
      }
      el.innerHTML =
        '<div class="sc-hole"></div>' +
        '<div class="sc-glass"></div>' +
        '<svg class="sc-reticle" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid meet">' +
          '<g class="sc-ret-g">' +
            '<line x1="500" y1="60"  x2="500" y2="430" stroke="#0d0f12" stroke-width="3"/>' +
            '<line x1="500" y1="570" x2="500" y2="600" stroke="#0d0f12" stroke-width="3"/>' +
            '<line x1="60"  y1="500" x2="430" y2="500" stroke="#0d0f12" stroke-width="3"/>' +
            '<line x1="570" y1="500" x2="940" y2="500" stroke="#0d0f12" stroke-width="3"/>' +
            '<line x1="500" y1="60"  x2="500" y2="430" stroke="rgba(255,255,255,.35)" stroke-width="1"/>' +
            '<line x1="60"  y1="500" x2="430" y2="500" stroke="rgba(255,255,255,.3)" stroke-width="1"/>' +
            dots + ticks +
            '<circle cx="500" cy="500" r="6" fill="#ff2b3d"/>' +
            '<circle cx="500" cy="500" r="2" fill="#ffe9ec"/>' +
          '</g>' +
        '</svg>' +
        '<div class="sc-info"><b class="sc-zoom">6×</b><span class="sc-name">OPERATOR</span></div>' +
        '<div class="sc-flash"></div>';
      host.appendChild(el);
      this.el = el;
      this.reticle = el.querySelector('.sc-reticle');
      this.retG = el.querySelector('.sc-ret-g');
      this.zoomLabel = el.querySelector('.sc-zoom');
      this.nameLabel = el.querySelector('.sc-name');
      this.flashEl = el.querySelector('.sc-flash');
    },

    /* 退出对局 / 换地图时收镜 */
    reset: function (ctx) {
      this.t = 0; this.flashT = 0;
      if (ctx && ctx.state) ctx.state.scopeT = 0;
      if (this.el) this.el.classList.add('hide');
      if (CQB.Player) CQB.Player.sensMul = 1;
    },

    update: function (dt, ctx) {
      if (!this.el) this.build();
      var st = ctx.state, P = CQB.Player, cam = ctx.camera;
      if (!P || !cam) return;

      var zoom = zoomOf(ctx);
      var blocked = st.overlay || st.buyOpen || st.helpOpen || st.settingsOpen ||
                    st.phase === 'loading' || P.dead;
      var want = zoom > 0 && P.ads && !blocked;

      /* 换枪 / 从带镜枪切走时立即收镜，避免圆窗残留上一把枪的倍率 */
      if (zoom !== this._lastZoom) {
        if (!zoom) this.t = 0;
        this._lastZoom = zoom;
        if (this.zoomLabel && zoom) {
          this.zoomLabel.textContent = zoom + '×';
          var W = CQB.CFG.weapons[st.weapon];
          this.nameLabel.textContent = W ? W.name.split(' ')[0] : '';
        }
      }

      /* v1.2：镜筒展开速度跟随该枪的开镜时间，和机瞄/红点用的是同一张表 */
      var at = (CQB.ViewModel && CQB.ViewModel.adsTimeFor) ? CQB.ViewModel.adsTimeFor(st.weapon) : 0.28;
      var ks = 1 - Math.exp(-dt * (want ? 3 / at : 3 / (at * 0.7)));
      var prev = this.t;
      this.t = U.lerp(this.t, want ? 1 : 0, ks);
      var k = smoothstep(U.clamp(this.t, 0, 1));
      st.scopeT = k;

      /* 开镜 / 收镜那一下的镜片反光 + 机械声 */
      if (prev < 0.5 && this.t >= 0.5) {
        this.flashT = 0.16;
        if (CQB.Audio && CQB.Audio.tone) CQB.Audio.tone(2100, 0.05, 0.09, 'square');
      } else if (prev > 0.5 && this.t <= 0.5) {
        if (CQB.Audio && CQB.Audio.tone) CQB.Audio.tone(1200, 0.05, 0.07, 'square');
      }

      /* ---- 真实变焦：FOV 收窄到 base / zoom ---- */
      var base = (st.fov || 1.15) * (st.ultFovMul || 1);
      var adsFov = base * 0.88;
      var zFov = Math.max(0.085, base / Math.max(1, zoom || 1));
      if (k > 0.001) cam.fov = U.lerp(adsFov, zFov, k);

      /* ---- 灵敏度按倍率缩放（6× 时只有 1/4.7） ---- */
      P.sensMul = U.lerp(1, 1 / Math.max(1, (zoom || 1) * 0.78), k);

      /* ---- 遮罩 / 分划板 ---- */
      var show = k > 0.02;
      this.el.classList.toggle('hide', !show);
      if (!show) return;
      this.el.style.opacity = k.toFixed(3);
      /* CODM 推镜：镜筒从"罩住整屏"收到 64vmin 的圆窗，进出都有收放感 */
      var dia = 64 + (1 - k) * 86;
      this.el.style.setProperty('--sc-d', dia.toFixed(1) + 'vmin');

      /* 分划板游走：呼吸 + 开火后坐（读 ViewModel 弹簧） */
      var vm = CQB.ViewModel || {};
      var rc = vm.rc || 0, rp = vm.rp || 0;
      var breathe = Math.sin((vm.t || 0) * 1.9) * 5.5 * (1 - 0.4 * k) + Math.cos((vm.t || 0) * 1.1) * 3.2;
      var swayX = (U.clamp((ctx.input.lookX || 0) * -0.16, -14, 14));
      var swayY = (U.clamp((ctx.input.lookY || 0) * -0.12, -10, 10));
      var ox = swayX + breathe * 0.45 + rc * 26;
      var oy = swayY + breathe + rp * 90;
      if (this.retG) this.retG.setAttribute('transform', 'translate(' + ox.toFixed(2) + ',' + oy.toFixed(2) + ')');

      /* 镜片反光衰减 */
      if (this.flashT > 0) {
        this.flashT = Math.max(0, this.flashT - dt);
        this.flashEl.style.opacity = (this.flashT / 0.16 * 0.85 * k).toFixed(3);
      } else if (this.flashEl) {
        this.flashEl.style.opacity = '0';
      }
    }
  };

  CQB.Scope = S;
})(window.CQB);


/* ===== 模块：js/05-combat.js ===== */
/* =========================================================================
 * 05-combat.js — 射线命中战斗 / 武器 / Bot AI / CQB 感知 / 占点
 * -------------------------------------------------------------------------
 * 命中判定统一用 Rapier world.castRay：墙、掩体、Bot、玩家都在同一套
 * collider 里，天然实现「墙体遮挡判断」，不需要 Babylon pickWithRay。
 * CQB 机制三件套：
 *   - 视线检测 = 墙遮挡(P.blocked) + 烟雾球遮挡(Util.segSphere) + 距离/视锥
 *   - 分级感知 awareness（参考 binRick/fps 的 graded awareness），不是二值
 *   - 脚步声距离衰减：Audio.spatial 的 (1-d/max)^2 + 左右声像；
 *     同时 'player:footstep' 事件驱动 Bot 的听觉调查
 * Bot 寻路：0.6m 栅格八向 A*（不切角）+ string pulling，代码从 VR OI
 * 的 nav.js 思路压缩而来，但碰撞数据直接取地图 navRects。
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var U = CQB.Util, P = CQB.Physics, CFG = CQB.CFG;

  /* ------------------------------ 二叉堆 ------------------------------ */
  function Heap() { this.a = []; }
  Heap.prototype.push = function (n) {
    var a = this.a, i = a.length; a.push(n);
    while (i > 0) { var p = (i - 1) >> 1; if (a[p].f <= n.f) break; a[i] = a[p]; i = p; }
    a[i] = n;
  };
  Heap.prototype.pop = function () {
    var a = this.a, top = a[0], last = a.pop();
    if (!a.length) return top;
    var i = 0;
    while (true) {
      var l = i * 2 + 1, r = l + 1; if (l >= a.length) break;
      var c = (r < a.length && a[r].f < a[l].f) ? r : l;
      if (a[c].f >= last.f) break;
      a[i] = a[c]; i = c;
    }
    a[i] = last; return top;
  };

  var Combat = {
    fireT: 0, lastPhase: '',

    init: function (dt, ctx) {
      ctx.bus.on('player:footstep', function (p) { Combat.onNoise(ctx, p); });
    },

    /* ------------------------------ 武器 ------------------------------ */
    equip: function (ctx, id) {
      var W = CFG.weapons[id]; if (!W) return false;
      var st = ctx.state;
      st.weapon = id; st.mag = W.mag; st.reserve = W.reserve; st.reloading = 0;
      ctx.bus.emit('weapon:equip', { id: id });
      return true;
    },
    reload: function (ctx) {
      var st = ctx.state, W = CFG.weapons[st.weapon];
      if (st.reloading > 0 || st.mag >= W.mag || st.reserve <= 0) return;
      st.reloading = W.reload;
      CQB.Audio.play('reload');
      if (CQB.ViewModel && CQB.ViewModel.startReload) CQB.ViewModel.startReload();
      ctx.bus.emit('weapon:reload', { weapon: st.weapon, phase: 'start' });
    },

    /* ----------------- 身体部位判定 -----------------
     * 输入：footY 目标脚部世界 Y；yaw 朝向；cx/cz 目标水平中心；point 命中世界点。
     * 做法：先按局部高度 y=point.y-footY 落入哪一部位区间筛；对 side:true 的
     * 手臂/腿部，再把命中点相对目标中心的水平偏移旋转 -yaw 得到局部横向分量，
     * 取绝对值 dxlat，仅当 dxlat > 该部位 dx 时才判为 arm/leg，否则降级为同高度
     * 的非 side 区域（arm 没超阈值→chest；leg 没超阈值→stomach / 否则 leg 中段）。
     * 返回部位 id 字符串。 */
    bodyPart: function (footY, yaw, cx, cz, point) {
      var parts = CFG.bodyParts;
      var y = point.y - footY;
      var dx = point.x - cx, dz = point.z - cz;
      var ca = Math.cos(-yaw), sa = Math.sin(-yaw);
      var lx = dx * ca - dz * sa;          // 旋转 -yaw 得到局部横向分量
      var dxlat = Math.abs(lx);

      /* 先判侧肢：手臂优先（更高），再腿部 */
      if (y >= parts.arm.min && y <= parts.arm.max && dxlat > parts.arm.dx) return 'arm';
      if (y >= parts.leg.min && y <= parts.leg.max && dxlat > parts.leg.dx) return 'leg';

      /* 非侧肢：按高度区间顺序匹配（head→neck→chest→stomach→foot） */
      var order = ['head', 'neck', 'chest', 'stomach', 'foot'];
      for (var i = 0; i < order.length; i++) {
        var k = order[i], p = parts[k];
        if (y >= p.min && y <= p.max) return k;
      }
      /* 落在区间缝隙 / 范围外：取垂直距离最近的部位 */
      var best = 'chest', bd = Infinity;
      for (var k2 in parts) {
        if (!parts.hasOwnProperty(k2)) continue;
        var q = parts[k2];
        var d = y < q.min ? q.min - y : (y > q.max ? y - q.max : 0);
        if (d < bd) { bd = d; best = k2; }
      }
      return best;
    },

    /* 仅 1v1 模式用：直接扣玩家血、发命中事件。不调用 Economy.endRound
     * （由联机模块处理）。先减护甲再减血（从简）。 */
    damagePlayer: function (ctx, dmg, part, from) {
      var st = ctx.state;
      if (st.phase !== 'live' || CQB.Player.dead) return;
      var rest = dmg;
      if (st.armor > 0) {
        var absorbed = Math.min(st.armor, rest * 0.66);
        st.armor = Math.max(0, st.armor - absorbed);
        rest -= absorbed;
      }
      st.hp = Math.max(0, st.hp - rest);
      ctx.bus.emit('damage:taken', { amount: rest, part: part, headshot: part === 'head' });
      if (st.hp <= 0 && !CQB.Player.dead) {
        st.hp = 0;
        CQB.Player.dead = true;
        ctx.bus.emit('player:down', { part: part, killer: from });
      }
    },

    /* 命中结果路由：bot / 远程玩家(netplayer, duel) 两个分支 */
    resolveHit: function (ctx, hit, W, eye) {
      if (hit.kind === 'bot' && hit.meta && hit.meta.ref) {
        var bot = hit.meta.ref;
        var fy = (bot.footY !== undefined) ? bot.footY : (bot.pos.y - 0.9);
        var part = this.bodyPart(fy, bot.yaw, bot.pos.x, bot.pos.z, hit.point);
        var headshot = part === 'head';
        var dmg = W.dmg * (W.parts[part] || 1);
        /* 团队战走 TeamAI 的击杀/计分/重生，训练走原回合逻辑 */
        if (ctx.state.mode === 'tdm' && CQB.TeamAI) CQB.TeamAI.hitBot(ctx, bot, dmg, part, headshot, eye);
        else this.damageBot(ctx, bot, dmg, part, eye);
      } else if (hit.kind === 'player' && hit.meta && hit.meta.kind === 'netplayer' &&
                 (st.mode === 'duel' || st.mode === 'duel3')) {
        /* 联机远端玩家：部位倍率后交给联机模块同步扣血。
           duel → Net1v1（1v1 单挑）；duel3 → Net3v3（3v3，友军目标由其吞掉） */
        var target = hit.meta.ref;
        if (target && target.footY !== undefined) {
          var part2 = this.bodyPart(target.footY, target.yaw || 0, target.pos.x, target.pos.z, hit.point);
          var dmg2 = W.dmg * (W.parts[part2] || 1);
          if (st.mode === 'duel3' && CQB.Net3v3 && CQB.Net3v3.localHit) {
            CQB.Net3v3.localHit(ctx, target, part2, dmg2);
          } else if (CQB.Net1v1 && CQB.Net1v1.localHit) {
            CQB.Net1v1.localHit(ctx, target, part2, dmg2);
          }
        }
      }
    },

    /* 射线命中判定：单发 hitscan，返回命中信息；
     * shotgun 发 8 条并行 pellet，每条各自散布/命中，只消耗 1 发 mag。 */
    fire: function (ctx) {
      var st = ctx.state;
      if (st.buyOpen || st.overlay || st.helpOpen || st.settingsOpen) return;
      if (st.phase !== 'live') {
        if (!this._buyHintT || ctx.time - this._buyHintT > 2) {
          this._buyHintT = ctx.time;
          CQB.UI.toast('交战阶段才能开火（准备阶段按 B 买枪）', 1.2);
        }
        return;
      }
      var W = CFG.weapons[st.weapon];
      if (st.reloading > 0 || this.fireT > 0) return;
      if (st.mag <= 0) { CQB.Audio.play('deny'); this.reload(ctx); return; }

      st.mag--;
      this.fireT = 60 / W.rpm;
      var eye = CQB.Player.eye(ctx), fwd = CQB.Player.forward(ctx);
      /* v1.2 瞬狙核心：散布由「瞄具就位程度」决定，而不是"按住右键就算瞄准"。
       *   ap = max(镜筒展开, 枪身上抬)；ap ≥ 0.55 视为架稳（CODM 的 quick-scope 判定），
       *   没架稳就按腰射散布打 —— 带镜枪腰射重罚 ×5.5，所以瞬狙必须贴着开镜节奏扣扳机。 */
      var ap = Math.max(ctx.state.scopeT || 0, (CQB.ViewModel && CQB.ViewModel.adsT) || 0);
      var need = W.zoom ? 0.70 : 0.55;   /* 带镜枪要 70% 镜筒才算架稳（约 0.12s），机瞄 55% */
      var settled = ap >= need ? 1 : ap * 0.45;
      var hipMul = W.zoom ? 28 : 1.6;   /* 带镜枪腰射重罚：0.002rad×28 ≈ 3.2°，逼你用瞬狙 */
      var spread = W.spread * U.lerp(hipMul, 0.28, settled) *
        (CQB.Player.crouching ? 0.7 : 1) * (CQB.Player.sprinting ? 1.8 : 1);
      /* 团队战里友军 bot 不该挡玩家子弹：predicate 返回 false 即跳过该 collider。
         不能用 ignoreBots，那会把敌方 bot 也一起忽略掉。 */
      var rayOpts = { excludeBody: CQB.Player.body };
      if (st.mode === 'tdm') {
        rayOpts.predicate = function (meta) {
          return !(meta && meta.kind === 'bot' && meta.team === 'ally');
        };
      } else if (st.mode === 'duel3') {
        /* 联机 3v3：队友化身不挡子弹（敌人正常判定），友军伤害在 Net3v3 关闭 */
        rayOpts.predicate = function (meta) {
          if (meta && meta.kind === 'netplayer' && meta.ref &&
              CQB.Net3v3 && CQB.Net3v3.isTeammate) return !CQB.Net3v3.isTeammate(meta.ref);
          return true;
        };
      }

      var self = this;
      function shootRay(dir) {
        var hit = P.ray(ctx, eye, dir, W.range, rayOpts);
        var len = Math.hypot(dir.x, dir.y, dir.z);
        var end = hit ? hit.point : {
          x: eye.x + dir.x / len * W.range,
          y: eye.y + dir.y / len * W.range,
          z: eye.z + dir.z / len * W.range
        };
        self.tracer(ctx, eye, end, st.weapon === 'operator' ? '#ffd88a' : '#9ef7ee');
        if (hit) {
          CQB.Audio.play('impact', { pos: hit.point });
          ctx.bus.emit('bullet:impact', { point: hit.point, kind: hit.kind });
          self.resolveHit(ctx, hit, W, eye);
        }
      }

      CQB.Audio.play('gun', { vol: W.auto ? 0.85 : 1 });
      CQB.Player.addRecoil(ctx, W.recoil);
      ctx.bus.emit('weapon:fire', { origin: eye, direction: fwd, weapon: st.weapon, spread: spread });

      if (W.type === 'shotgun') {
        /* 8 发并行 pellet：各自散布更大、各自命中伤害，只消耗 1 发 mag */
        var ps = spread * 3.0 + 0.04;
        for (var pIdx = 0; pIdx < 8; pIdx++) {
          var pdir = {
            x: fwd.x + U.rand(-ps, ps),
            y: fwd.y + U.rand(-ps, ps),
            z: fwd.z + U.rand(-ps, ps)
          };
          shootRay(pdir);
        }
        return;
      }
      var dir = {
        x: fwd.x + U.rand(-spread, spread),
        y: fwd.y + U.rand(-spread, spread),
        z: fwd.z + U.rand(-spread, spread)
      };
      shootRay(dir);
    },

    tracer: function (ctx, a, b, color) {
      var line = BABYLON.MeshBuilder.CreateLines('cqb-tracer', {
        points: [U.v3(a.x, a.y, a.z), U.v3(b.x, b.y, b.z)]
      }, ctx.scene);
      line.color = BABYLON.Color3.FromHexString(color);
      line.alpha = 0.85; line.isPickable = false;
      ctx.fx.push({ mesh: line, t: 0.09 });
    },

    damageBot: function (ctx, bot, dmg, part, from) {
      if (!bot.alive) return;
      var headshot = part === 'head';
      bot.hp -= dmg;
      bot.awareness = 1;
      bot.investigate = { x: CQB.Player.pos.x, z: CQB.Player.pos.z };
      CQB.Audio.play(headshot ? 'kill' : 'hit');
      ctx.bus.emit('damage:dealt', { target: bot, amount: dmg, headshot: headshot, part: part });
      ctx.bus.emit('hitmarker', { kill: false, head: headshot });
      if (bot.hp <= 0) this.killBot(ctx, bot, from);
    },

    killBot: function (ctx, bot, from) {
      if (!bot.alive || ctx.state.mode === 'tdm') return; // 团队战由 TeamAI 处理
      bot.alive = false;
      if (bot.collider) bot.collider.setEnabled(false);
      if (bot.root) {
        bot.root.setEnabled(false);
        var ghost = BABYLON.MeshBuilder.CreateBox('cqb-dead', { width: 0.7, height: 0.25, depth: 1.5 }, ctx.scene);
        ghost.position.set(bot.pos.x, 0.13, bot.pos.z);
        ghost.rotation.y = bot.yaw;
        ghost.material = U.mat(ctx, '#5a4448'); ghost.isPickable = false;
        ghost.freezeWorldMatrix();
        ctx.fx.push({ mesh: ghost, t: 12, dispose: true });
      }
      var st = ctx.state;
      st.kills++;
      st.money = Math.min(CFG.economy.maxMoney, st.money + CFG.economy.kill);
      var need = CQB.Heroes.current(ctx).skills.ultimate.need;
      st.ultKills = Math.min(need, (st.ultKills || 0) + 1); // 大招只按击杀充能
      CQB.Audio.play('kill');
      ctx.bus.emit('hitmarker', { kill: true });
      ctx.bus.emit('kill', { name: bot.name, pos: bot.pos });
      ctx.bus.emit('entity:death', { entity: bot, point: bot.pos });
      if (ctx.bots.filter(function (b) { return b.alive; }).length === 0) {
        CQB.Economy.endRound(ctx, true, '守军已全部清空');
      }
    },

    /* ------------------------------ Bot ------------------------------ */
    spawnBots: function (ctx, n) {
      var R = ctx.RAPIER, sp = ctx.map.spawnDef || [];
      for (var i = 0; i < n; i++) {
        var s = sp[i % (sp.length || 1)] || { x: 5, y: 0.9, z: 5 };
        var root = new BABYLON.TransformNode('cqb-bot-root-' + i, ctx.scene);
        root.position.set(s.x, 0, s.z);
        var bodyM = BABYLON.MeshBuilder.CreateBox('cqb-bot-body', { width: 0.56, height: 0.95, depth: 0.34 }, ctx.scene);
        bodyM.position.y = 0.95; bodyM.parent = root;
        bodyM.material = U.mat(ctx, '#c65a63'); bodyM.isPickable = false;
        var headM = BABYLON.MeshBuilder.CreateBox('cqb-bot-head', { width: 0.3, height: 0.3, depth: 0.3 }, ctx.scene);
        headM.position.y = 1.58; headM.parent = root;
        headM.material = U.mat(ctx, '#e7c39c'); headM.isPickable = false;
        var gunM = BABYLON.MeshBuilder.CreateBox('cqb-bot-gun', { width: 0.1, height: 0.12, depth: 0.75 }, ctx.scene);
        gunM.position.set(0.25, 1.18, 0.32); gunM.parent = root;
        gunM.material = U.mat(ctx, '#30383c'); gunM.isPickable = false;

        var rb = ctx.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(s.x, 0.84, s.z));
        var col = ctx.world.createCollider(R.ColliderDesc.capsule(0.5, CFG.bot.radius), rb);
        var bot = {
          id: i, name: '守军-' + (i + 1), root: root, body: rb, collider: col,
          pos: { x: s.x, y: 0.84, z: s.z }, spawn: { x: s.x, z: s.z },
          footY: 0.84 - 0.9,   /* 脚部世界 Y：pos.y(胶囊中心 0.84) - 0.9 ≈ 脚 */
          yaw: 0, hp: CFG.bot.hp, alive: true, awareness: 0, blindT: 0,
          marked: false, markT: 0, fireT: U.rand(0.2, 1.0), pathT: 0, path: [], pathIdx: 0,
          investigate: null, stepDist: 0, reaction: CFG.bot.reaction
        };
        P.register(ctx, col, { kind: 'bot', tag: 'bot', body: rb, mesh: bodyM, ref: bot });
        ctx.bots.push(bot);
      }
    },

    resetRound: function (ctx) {
      for (var i = 0; i < ctx.bots.length; i++) {
        var b = ctx.bots[i];
        if (b.root) b.root.dispose(false, false); // 共享材质不能跟着 dispose
        P.removeBody(ctx, b.body);
      }
      ctx.bots = [];
      /* 先回收扫描轮廓 mesh，再清空标记表（顺序反了会泄漏 mesh） */
      if (CQB.Skills && CQB.Skills.clearMarks) CQB.Skills.clearMarks(ctx);
      else { ctx.marks = []; ctx.scans = []; }
      this.fireT = 0;
      this.spawnBots(ctx, CFG.round.botCount);
      var W = CFG.weapons[ctx.state.weapon];
      ctx.state.mag = W.mag; ctx.state.reserve = W.reserve; ctx.state.reloading = 0;
      CQB.Player.dead = false;
    },

    /* 听觉：玩家脚步按 loud 米传播（蹲下 7m / 走 17m / 冲刺 26m） */
    onNoise: function (ctx, p) {
      for (var i = 0; i < ctx.bots.length; i++) {
        var b = ctx.bots[i]; if (!b.alive) continue;
        if (U.dist2D(b.pos, p.pos) < p.loud) {
          b.awareness = Math.max(b.awareness, 0.45);
          b.investigate = { x: p.pos.x, z: p.pos.z };
        }
      }
    },

    /* 玩家能否看到 Bot（小地图用）：墙遮挡 + 距离 */
    playerCanSee: function (ctx, bot) {
      if (!bot.alive) return false;
      if (U.dist2D(bot.pos, CQB.Player.pos) > 24) return false;
      var a = CQB.Player.eye(ctx), b = { x: bot.pos.x, y: bot.pos.y + 0.7, z: bot.pos.z };
      return !P.blocked(ctx, a, b, true) && !this.smokeBlocks(ctx, a, b);
    },

    smokeBlocks: function (ctx, a, b) {
      for (var i = 0; i < ctx.smoke.length; i++) {
        var s = ctx.smoke[i];
        if (U.segSphere(a, b, s.c, s.r)) return true;
      }
      return false;
    },

    /* Bot 视线：墙 + 烟雾 + 距离 + 视锥，返回是否通畅 */
    canSeePlayer: function (ctx, bot) {
      if (!bot.alive || bot.blindT > 0) return false;
      if (ctx.state.invisibleT > 0) return false; // 幽影潜行：完全隐形，Bot 失去视线
      var from = { x: bot.pos.x, y: bot.pos.y + 0.71, z: bot.pos.z };
      var to = CQB.Player.eye(ctx);
      var d = U.dist(from, to);
      if (d > CFG.bot.viewRange) return false;
      var dx = (to.x - from.x) / d, dz = (to.z - from.z) / d;
      var dot = Math.sin(bot.yaw) * dx + Math.cos(bot.yaw) * dz;
      if (dot < -0.25 && bot.awareness < 0.9) return false;
      if (P.blocked(ctx, from, to, true)) return false;
      if (this.smokeBlocks(ctx, from, to)) return false;
      return true;
    },

    /* ------------------------------ A* ------------------------------ */
    lineFree: function (ctx, a, b) {
      var g = ctx.map.grid, d = U.dist2D(a, b), n = Math.ceil(d / (g.cell * 0.45));
      for (var i = 1; i < n; i++) {
        var t = i / n, x = U.lerp(a.x, b.x, t), z = U.lerp(a.z, b.z, t);
        var c = CQB.Map.worldToCell(ctx, x, z);
        if (CQB.Map.isBlocked(ctx, c.ix, c.iz)) return false;
      }
      return true;
    },
    nearestFree: function (ctx, ix, iz) {
      if (!CQB.Map.isBlocked(ctx, ix, iz)) return { ix: ix, iz: iz };
      for (var r = 1; r <= 8; r++) {
        for (var dz = -r; dz <= r; dz++) for (var dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
          if (!CQB.Map.isBlocked(ctx, ix + dx, iz + dz)) return { ix: ix + dx, iz: iz + dz };
        }
      }
      return null;
    },
    findPath: function (ctx, from, to) {
      var g = ctx.map.grid; if (!g) return [];
      var a = CQB.Map.worldToCell(ctx, from.x, from.z), b = CQB.Map.worldToCell(ctx, to.x, to.z);
      a = this.nearestFree(ctx, a.ix, a.iz); b = this.nearestFree(ctx, b.ix, b.iz);
      if (!a || !b) return [];
      var nx = g.nx, nz = g.nz, total = nx * nz;
      var start = a.iz * nx + a.ix, goal = b.iz * nx + b.ix;
      if (start === goal) return [{ x: to.x, z: to.z }];
      var gs = new Float32Array(total); gs.fill(Infinity);
      var came = new Int32Array(total); came.fill(-1);
      var closed = new Uint8Array(total);
      var heap = new Heap(); gs[start] = 0;
      heap.push({ i: start, f: 0 });
      var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
      var found = false, guard = 0;
      while (heap.a.length && guard++ < 12000) {
        var cur = heap.pop().i;
        if (closed[cur]) continue;
        if (cur === goal) { found = true; break; }
        closed[cur] = 1;
        var cx = cur % nx, cz = (cur / nx) | 0;
        for (var k = 0; k < dirs.length; k++) {
          var ix = cx + dirs[k][0], iz = cz + dirs[k][1];
          if (ix < 0 || iz < 0 || ix >= nx || iz >= nz) continue;
          var ni = iz * nx + ix;
          if (closed[ni] || g.blocked[ni]) continue;
          /* 不切角：斜向移动时两个正交邻格都必须可走 */
          if (dirs[k][0] && dirs[k][1] && (g.blocked[cz * nx + ix] || g.blocked[iz * nx + cx])) continue;
          var cost = gs[cur] + (dirs[k][0] && dirs[k][1] ? 1.414 : 1);
          if (cost < gs[ni]) {
            gs[ni] = cost; came[ni] = cur;
            var hx = Math.abs(ix - b.ix), hz = Math.abs(iz - b.iz);
            var h = (hx + hz) + (1.414 - 2) * Math.min(hx, hz);
            heap.push({ i: ni, f: cost + h });
          }
        }
      }
      if (!found) return [];
      var cells = [], n = goal;
      while (n !== -1 && n !== start) { cells.push(CQB.Map.cellToWorld(ctx, n % nx, (n / nx) | 0)); n = came[n]; }
      cells.reverse();
      /* string pulling */
      var out = [], anchor = { x: from.x, z: from.z }, idx = 0;
      while (idx < cells.length) {
        var far = idx;
        for (var j = cells.length - 1; j > idx; j--) if (this.lineFree(ctx, anchor, cells[j])) { far = j; break; }
        out.push(cells[far]); anchor = cells[far]; idx = far + 1;
      }
      return out;
    },

    /* ------------------------------ Bot 每帧 ------------------------------ */
    updateBots: function (ctx, dt) {
      var st = ctx.state, self = this;
      if (st.phase !== 'live') return;
      for (var i = 0; i < ctx.bots.length; i++) {
        var b = ctx.bots[i]; if (!b.alive) continue;
        if (b.blindT > 0) b.blindT -= dt;
        /* marked / markT 由 06-skills.js 统一管理，避免双重递减 */
        var see = this.canSeePlayer(ctx, b);
        b.awareness = U.clamp(b.awareness + (see ? dt * 2.2 : -dt * 0.55), 0, 1);

        /* 路径重算（错开，避免同帧全算） */
        b.pathT -= dt;
        if (b.pathT <= 0) {
          b.pathT = U.rand(0.7, 1.1);
          var target = null;
          if (see && b.awareness > 0.3) {
            var d = U.dist2D(b.pos, CQB.Player.pos);
            if (d > 8) target = { x: CQB.Player.pos.x, z: CQB.Player.pos.z };
          } else if (b.investigate) {
            target = { x: b.investigate.x, z: b.investigate.z };
          } else if (Math.random() < 0.45) {
            target = { x: b.spawn.x + U.rand(-3, 3), z: b.spawn.z + U.rand(-3, 3) };
          }
          if (target) { b.path = this.findPath(ctx, b.pos, target); b.pathIdx = 0; }
          else b.path = [];
        }

        /* 沿路点移动 */
        var moved = 0;
        var wp = b.path[b.pathIdx];
        if (wp && b.blindT <= 0) {
          var dx = wp.x - b.pos.x, dz = wp.z - b.pos.z, l = Math.hypot(dx, dz);
          if (l < 0.35) { b.pathIdx++; }
          else {
            var sp = CFG.bot.speed * (b.blindT > 0 ? 0.3 : 1);
            var step = Math.min(l, sp * dt);
            b.pos.x += dx / l * step; b.pos.z += dz / l * step;
            b.yaw = Math.atan2(dx, dz);
            moved = step;
            b.body.setNextKinematicTranslation({ x: b.pos.x, y: b.pos.y, z: b.pos.z });
            b.root.position.set(b.pos.x, 0, b.pos.z);
            b.root.rotation.y = b.yaw;
            /* 脚步声：距离衰减 + 声像，玩家能听出 Bot 在哪 */
            b.stepDist += step;
            if (b.stepDist > 1.0) { b.stepDist = 0; CQB.Audio.play('footstep', { pos: b.pos, vol: 0.55 }); }
          }
        }
        if (see) b.yaw = Math.atan2(CQB.Player.pos.x - b.pos.x, CQB.Player.pos.z - b.pos.z), b.root.rotation.y = b.yaw;

        /* 开火：分级感知 > 阈值、有视线、未致盲 */
        b.fireT -= dt;
        if (see && b.awareness > 0.38 && b.fireT <= 0 && b.blindT <= 0) {
          b.fireT = CFG.bot.fireInterval * U.rand(0.8, 1.25);
          this.botShoot(ctx, b);
        }
      }
      /* 同步 bot.pos.y（kinematic 高度固定，保证射线高度正确） */
    },

    botShoot: function (ctx, bot) {
      var from = { x: bot.pos.x, y: bot.pos.y + 0.71, z: bot.pos.z };
      var to = CQB.Player.eye(ctx);
      var d = U.dist(from, to);
      var acc = CFG.bot.accuracy * (0.55 + bot.awareness * 0.45) * (CQB.Player.crouching ? 0.72 : 1);
      var miss = (1 - acc) * 0.16;
      var dir = {
        x: (to.x - from.x) / d + U.rand(-miss, miss),
        y: (to.y - from.y) / d + U.rand(-miss * 0.5, miss * 0.5),
        z: (to.z - from.z) / d + U.rand(-miss, miss)
      };
      var hit = P.ray(ctx, from, dir, d + 2, { excludeBody: bot.body });
      var end = hit ? hit.point : { x: from.x + dir.x * d, y: from.y + dir.y * d, z: from.z + dir.z * d };
      this.tracer(ctx, from, end, '#ff8a8a');
      CQB.Audio.play('botgun', { pos: from });
      if (hit && hit.kind === 'player') {
        CQB.Player.damage(ctx, CFG.bot.damage * U.rand(0.8, 1.2), from);
      }
    },

    /* ------------------------------ 占点 ------------------------------ */
    updateCapture: function (ctx, dt) {
      var st = ctx.state;
      if (st.phase !== 'live' || st.captured) return;
      var cp = CFG.capture.center;
      if (U.dist2D(CQB.Player.pos, cp) > CFG.capture.radius) return;
      /* 半径内有存活守军则视为争夺，进度冻结 */
      for (var i = 0; i < ctx.bots.length; i++) {
        var b = ctx.bots[i];
        if (b.alive && U.dist2D(b.pos, cp) < CFG.capture.radius + 2) return;
      }
      st.capture += dt;
      if (st.capture >= CFG.capture.time) {
        st.captured = true;
        st.money = Math.min(CFG.economy.maxMoney, st.money + CFG.economy.capture);
        CQB.Economy.endRound(ctx, true, 'A 点占领完成');
      }
    },

    /* ------------------------------ 主更新 ------------------------------ */
    update: function (dt, ctx) {
      var st = ctx.state;
      if (this.fireT > 0) this.fireT -= dt;
      if (st.reloading > 0) {
        st.reloading -= dt;
        if (st.reloading <= 0) {
          var W = CFG.weapons[st.weapon];
          var need = Math.min(W.mag - st.mag, st.reserve);
          st.mag += need; st.reserve -= need; st.reloading = 0;
          ctx.bus.emit('weapon:reload', { weapon: st.weapon, phase: 'end' });
        }
      }
      /* 连发 / 半自动 */
      var W2 = CFG.weapons[st.weapon], K = CQB.Keys;
      if (!st.settingsOpen && K.down(ctx.input, 'fire')) {
        if (W2.auto || K.pressed(ctx.input, 'fire')) this.fire(ctx);
      }
      /* 半自动：边沿状态用完即清，避免按住连发 */
      K.codes('fire').forEach(function (code) { delete ctx.input.pressed[code]; });

      /* 临时特效回收 */
      for (var i = ctx.fx.length - 1; i >= 0; i--) {
        ctx.fx[i].t -= dt;
        if (ctx.fx[i].t <= 0) {
          if (ctx.fx[i].mesh) ctx.fx[i].mesh.dispose();
          ctx.fx.splice(i, 1);
        }
      }
      /* 团队战里 Bot 由 TeamAI 全权接管，且不占点 */
      if (st.mode !== 'tdm') {
        this.updateBots(ctx, dt);
        this.updateCapture(ctx, dt);
      }
    }
  };

  CQB.Combat = Combat;
})(window.CQB);


/* ===== 模块：js/05c-teamai.js ===== */
/* =========================================================================
 * 05c-teamai.js — 团队死斗 (3v3 人机) Bot AI
 * -------------------------------------------------------------------------
 * 与训练模式 (05-combat.js 的 updateBots / killBot / damageBot) 完全解耦：
 *   - 自己生成 6 个 Bot（3 友军 ally / 3 敌军 enemy），自己跑 AI / 命中 /
 *     死亡重生 / 计分，不复用训练模式的回合结算逻辑。
 *   - 只复用基础设施：Physics.ray/blocked/register/removeBody、
 *     Combat.findPath、Map.worldToCell/isBlocked/cellToWorld、Util.*、
 *     Audio.play、Player.eye/pos/damage、TDM.addKill。
 *   - 拖尾弹道由本模块自行管理生命周期（不依赖 Combat.update 的 ctx.fx
 *     回收），这样即使 TDM 模式下 Combat.updateBots 被跳过也不会泄漏 mesh。
 * 玩家属于 ally 方：友军 Bot 以敌军 Bot 为目标并护卫玩家，敌军 Bot 以
 * 玩家 / 友军 Bot 为目标；同队之间绝不互相伤害（含玩家，友军不会误伤玩家）。
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var U = CQB.Util, P = CQB.Physics, CFG = CQB.CFG;

  /* ------------------------------ 难度参数表 ------------------------------
   * reaction   首次获得视线到开火的延迟(秒)，越小反应越快
   * accuracy   命中精度 0~1，越大散布越小
   * speed      移动速度 m/s
   * hp         单 Bot 血量（难度越高越厚）
   * aggression 进攻性：影响推进距离与开火间隔
   * teamwork   协同：影响集火加权、护卫半径、视野共享                      */
  /* v1.4 参数表（参考 CS 系 bot / 开源 shooter-ai 的常见旋钮）：
   *   hear     听觉半径：玩家开枪后多远会被"顺声摸过来"
   *   aimTurn  转向速度（弧度/秒）：真人不瞬转，这决定对枪时的"手感"
   *   burst    一次点射打几发；rest 点射之间的间隔（秒）
   *   strafe   对枪时的横向拉扯幅度（0 = 站桩）
   *   cover    残血 / 被压制时找掩体的意愿（0~1）                    */
  var DIFFICULTY_PARAMS = {
    easy:    { reaction: 1.05, accuracy: 0.42, speed: 1.9, hp: 70,  aggression: 0.35, teamwork: 0.20,
               hear: 14, aimTurn: 3.0, burst: 3, rest: 0.55, strafe: 0.0, cover: 0.20, mag: 30, rate: 0.65, dmg: 10 },
    normal:  { reaction: 0.72, accuracy: 0.58, speed: 2.3, hp: 100, aggression: 0.55, teamwork: 0.45,
               hear: 20, aimTurn: 5.0, burst: 4, rest: 0.38, strafe: 0.5, cover: 0.45, mag: 30, rate: 1.0, dmg: 14 },
    hard:    { reaction: 0.46, accuracy: 0.74, speed: 2.7, hp: 130, aggression: 0.75, teamwork: 0.70,
               hear: 26, aimTurn: 8.0, burst: 6, rest: 0.26, strafe: 0.9, cover: 0.70, mag: 30, rate: 1.45, dmg: 18 },
    veteran: { reaction: 0.28, accuracy: 0.88, speed: 3.1, hp: 160, aggression: 0.92, teamwork: 0.92,
               hear: 34, aimTurn: 12.0, burst: 9, rest: 0.17, strafe: 1.2, cover: 0.90, mag: 30, rate: 1.95, dmg: 22 }
  };

  var TEAM_COLOR = { ally: '#4a8fd8', enemy: '#c65a63' };
  var TRACER_COLOR = { ally: '#7fc4ff', enemy: '#ff8a8a' };
  var RESPAWN_T = 3;
  var VIEW_RANGE = CFG.bot.viewRange;   // 36
  var EYE_OFF = 0.71;                   // pos.y(0.84) + 0.71 = 1.55 ≈ CFG.bot.eye

  /* 自管理的拖尾弹道（不依赖 ctx.fx） */
  var tracers = [];

  function tracer(ctx, a, b, color) {
    if (!ctx.scene) return;
    var line = BABYLON.MeshBuilder.CreateLines('cqb-ta-tracer', {
      points: [U.v3(a.x, a.y, a.z), U.v3(b.x, b.y, b.z)]
    }, ctx.scene);
    line.color = BABYLON.Color3.FromHexString(color);
    line.alpha = 0.8;
    line.isPickable = false;
    tracers.push({ mesh: line, t: 0.08 });
  }
  function tickTracers(dt) {
    for (var i = tracers.length - 1; i >= 0; i--) {
      var tr = tracers[i];
      tr.t -= dt;
      if (tr.t <= 0) {
        try { tr.mesh.dispose(); } catch (e) { /* 已释放 */ }
        tracers.splice(i, 1);
      }
    }
  }
  function clearTracers() {
    for (var i = 0; i < tracers.length; i++) {
      try { tracers[i].mesh.dispose(); } catch (e) { /* 已释放 */ }
    }
    tracers.length = 0;
  }

  /* --------------------------- 出生点工具 --------------------------- */
  /* 把任意（单点 / 点数组）配置统一成 [{x,z}, ...] */
  function asPoints(v) {
    if (!v) return [];
    var arr = Array.isArray(v) ? v : [v], out = [];
    for (var i = 0; i < arr.length; i++) {
      var p = arr[i];
      if (p && typeof p.x === 'number' && typeof p.z === 'number') out.push({ x: p.x, z: p.z });
    }
    return out;
  }

  /* 保证出生点落在可通行格：被墙占住时螺旋搜最近的可通行格。
   * 这里显式用到 CQB.Map.worldToCell / isBlocked / cellToWorld。 */
  function sanitize(ctx, p) {
    var m = ctx.map;
    if (!m || !m.grid || !CQB.Map || !CQB.Map.worldToCell) {
      return { x: p.x, y: 0.84, z: p.z };
    }
    var c = CQB.Map.worldToCell(ctx, p.x, p.z);
    if (!CQB.Map.isBlocked(ctx, c.ix, c.iz)) return { x: p.x, y: 0.84, z: p.z };
    for (var r = 1; r <= 10; r++) {
      for (var dz = -r; dz <= r; dz++) for (var dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        if (!CQB.Map.isBlocked(ctx, c.ix + dx, c.iz + dz)) {
          var w = CQB.Map.cellToWorld(ctx, c.ix + dx, c.iz + dz);
          return { x: w.x, y: 0.84, z: w.z };
        }
      }
    }
    return { x: p.x, y: 0.84, z: p.z };
  }

  /* 候选点不足 n 时，按黄金角在基准点周围散布，避免多个 Bot 叠在一点 */
  function expand(ctx, pts, n) {
    if (!pts.length) pts = [{ x: 0, z: 0 }];
    var out = [];
    for (var i = 0; i < n; i++) {
      var base = pts[i % pts.length];
      var ring = Math.floor(i / pts.length);
      var ang = i * 2.399963229728653;
      var off = ring * 1.7;
      out.push(sanitize(ctx, {
        x: base.x + Math.cos(ang) * off,
        z: base.z + Math.sin(ang) * off
      }));
    }
    return out;
  }

  /* 兜底：地图没给出生点时，按 bounds + 导航栅格挑可通行点 */
  function freePoints(ctx, team) {
    var m = ctx.map || {};
    var b = m.bounds || { minX: -24, maxX: 24, minZ: -13, maxZ: 13 };
    var g = m.grid;
    /* 优先复用 Map.autoSpawns（已实现「攻方靠一侧 / 守方分散」） */
    if (g && CQB.Map && CQB.Map.autoSpawns && CQB.Map.isBlocked) {
      try {
        var s = CQB.Map.autoSpawns(ctx) || {};
        var arr = team === 'enemy' ? asPoints(s.def) : asPoints(s.atk);
        if (arr.length) return arr;
      } catch (e) { /* 走下面的手动扫描 */ }
    }
    var out = [];
    if (g && CQB.Map && CQB.Map.isBlocked) {
      for (var iz = 0; iz < g.nz; iz += 3) {
        for (var ix = 0; ix < g.nx; ix += 3) {
          if (!CQB.Map.isBlocked(ctx, ix, iz)) {
            out.push(CQB.Map.cellToWorld(ctx, ix, iz));
          }
        }
      }
    }
    if (!out.length) out.push({ x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 });
    /* ally 靠西侧（玩家出生侧），enemy 靠东侧，天然拉开阵线 */
    out.sort(function (p, q) { return team === 'enemy' ? q.x - p.x : p.x - q.x; });
    return out;
  }

  function spawnPoints(ctx, team, n) {
    var m = ctx.map || {}, pts = [];
    if (team === 'ally') {
      pts = asPoints(m.spawnAlly);
      if (!pts.length) {
        var atk = asPoints(m.spawnAtk)[0];
        if (atk) {
          /* 玩家出生点周围散布友军，形成护卫阵型 */
          pts = [
            { x: atk.x, z: atk.z + 1.8 },
            { x: atk.x - 1.5, z: atk.z - 1.4 },
            { x: atk.x + 1.5, z: atk.z - 1.4 }
          ];
        }
      }
      if (!pts.length) pts = asPoints(m.spawnDef);
    } else {
      pts = asPoints(m.spawnDef);
      if (!pts.length) pts = asPoints(m.spawnAlly);
    }
    if (!pts.length) pts = freePoints(ctx, team);
    return expand(ctx, pts, n);
  }

  /* --------------------------- Bot 工厂 --------------------------- */
  function makeBot(ctx, R, id, team, name, s, params, diff) {
    var root = new BABYLON.TransformNode('cqb-ta-root-' + id, ctx.scene);
    root.position.set(s.x, 0, s.z);

    /* 白盒人形：身体 / 头 / 枪 三个 box，全部 parent 到 TransformNode */
    var bodyM = BABYLON.MeshBuilder.CreateBox('cqb-ta-body-' + id,
      { width: 0.56, height: 0.95, depth: 0.34 }, ctx.scene);
    bodyM.position.y = 0.95; bodyM.parent = root;
    bodyM.material = U.mat(ctx, TEAM_COLOR[team]); bodyM.isPickable = false;
    var headM = BABYLON.MeshBuilder.CreateBox('cqb-ta-head-' + id,
      { width: 0.3, height: 0.3, depth: 0.3 }, ctx.scene);
    headM.position.y = 1.58; headM.parent = root;
    headM.material = U.mat(ctx, '#e7c39c'); headM.isPickable = false;
    var gunM = BABYLON.MeshBuilder.CreateBox('cqb-ta-gun-' + id,
      { width: 0.1, height: 0.12, depth: 0.75 }, ctx.scene);
    gunM.position.set(0.25, 1.18, 0.32); gunM.parent = root;
    gunM.material = U.mat(ctx, '#30383c'); gunM.isPickable = false;

    var body = ctx.world.createRigidBody(
      R.RigidBodyDesc.kinematicPositionBased().setTranslation(s.x, 0.84, s.z)
    );
    var col = ctx.world.createCollider(R.ColliderDesc.capsule(0.5, 0.34), body);

    var bot = {
      id: id, name: name, team: team,
      root: root, body: body, collider: col,
      pos: { x: s.x, y: 0.84, z: s.z },
      footY: s.y - 0.9,   /* 脚部世界 Y：pos.y(胶囊中心 0.84) - 0.9 ≈ 脚 */
      spawn: { x: s.x, z: s.z },
      yaw: 0, hp: params.hp, maxHp: params.hp,
      alive: true, awareness: 0,
      fireT: U.rand(0.2, 0.9), pathT: U.rand(0, 0.7),
      path: [], pathIdx: 0,
      investigate: null, stepDist: 0,
      respawnT: 0, difficulty: diff,
      /* 内部附加状态 */
      reactT: params.reaction, seeLast: false, focus: null,
      /* v1.4 新增状态：弹匣 / 换弹 / 点射 / 记忆点 / 压制 / 掩体 / 拉扯 */
      mag: params.mag || 30, maxMag: params.mag || 30, reloadT: 0,
      burstLeft: Math.round(params.burst || 4), burstShot: 0, restT: 0,
      lkp: null, suppressed: 0, cover: null, coverT: 0,
      strafe: 1, strafeT: U.rand(0.3, 1.4)
    };

    P.register(ctx, col, {
      kind: 'bot', tag: 'bot', body: body, mesh: bodyM,
      ref: bot, team: team
    });
    return bot;
  }

  /* --------------------------- 计分 / 死亡 --------------------------- */
  function addKill(ctx, killerTeam) {
    /* 先判断模块存在再调：TeamAI 可独立于 TDM 状态机被单元测试 */
    if (CQB.TDM && typeof CQB.TDM.addKill === 'function') {
      try { CQB.TDM.addKill(ctx, killerTeam); } catch (e) { /* 状态机未就绪 */ }
    }
  }

  function killBot(ctx, b, killerTeam) {
    if (!b.alive) return;                       // 防同帧重复结算
    b.alive = false;
    b.awareness = 0;
    b.focus = null;
    b.path = []; b.pathIdx = 0;
    b.respawnT = RESPAWN_T;
    if (b.collider) { try { b.collider.setEnabled(false); } catch (e) {} }
    if (b.root) b.root.setEnabled(false);
    addKill(ctx, killerTeam);
  }

  function respawn(ctx, b, params) {
    var s = b.spawn;
    b.hp = params.hp; b.maxHp = params.hp; b.alive = true;
    b.awareness = 0; b.reactT = params.reaction; b.seeLast = false; b.focus = null;
    b.fireT = U.rand(0.2, 0.8); b.pathT = U.rand(0, 0.6);
    b.path = []; b.pathIdx = 0; b.investigate = null; b.stepDist = 0;
    b.mag = b.maxMag; b.reloadT = 0; b.burstLeft = Math.round(params.burst || 4);
    b.burstShot = 0; b.restT = 0; b.lkp = null; b.suppressed = 0; b.cover = null; b.coverT = 0;
    b.respawnT = 0;
    b.pos.x = s.x; b.pos.y = 0.84; b.pos.z = s.z;
    b.yaw = 0;
    /* kinematic 刚体：立即归位 + 设定下一帧目标位，避免复活瞬间残留在死亡点 */
    try { b.body.setTranslation({ x: s.x, y: 0.84, z: s.z }, true); } catch (e) {}
    try { b.body.setNextKinematicTranslation({ x: s.x, y: 0.84, z: s.z }); } catch (e) {}
    if (b.collider) { try { b.collider.setEnabled(true); } catch (e) {} }
    if (b.root) {
      b.root.setEnabled(true);
      b.root.position.set(s.x, 0, s.z);
      b.root.rotation.y = 0;
    }
  }

  /* Bot 之间互射的内部扣血（不产生玩家命中反馈） */
  function hurtBot(ctx, b, dmg, killerTeam) {
    if (!b || !b.alive) return;
    b.hp -= dmg;
    b.awareness = 1;
    if (b.hp <= 0) killBot(ctx, b, killerTeam);
  }

  /* --------------------------- v1.4 感知与决策工具 ---------------------------
   * 参考 CS 系 bot 与开源 shooter-ai 的通用做法：
   *   1) 看见就记 LKP（最后已知位置），过期作废 —— 不追"亡灵"
   *   2) 队友之间 callout，共享 LKP（不是共享精确实时坐标）
   *   3) 枪声/爆炸是独立信息源，半径按难度给，且带方位噪声
   *   4) 残血 / 被压制优先找"挡住威胁"的掩体
   *   5) 转向有角速度上限，禁止瞬间转身爆头 */
  function notice(b, pos, ttl, boost) {
    if (!pos) return;
    b.lkp = { x: pos.x, z: pos.z, t: ttl };
    b.awareness = Math.max(b.awareness, boost || 0.5);
  }

  /* 一次噪声事件：radius 内、非本队的 bot 收到带误差的大致方位 */
  function hearNoise(ctx, pos, radius, team) {
    if (!pos) return;
    var bots = ctx.bots || [];
    for (var i = 0; i < bots.length; i++) {
      var b = bots[i];
      if (!b.alive || b.team === team) continue;
      var d = U.dist2D(b.pos, pos);
      if (d > radius) continue;
      var err = Math.min(2.6, d * 0.14);
      notice(b, { x: pos.x + U.rand(-err, err), z: pos.z + U.rand(-err, err) }, 3.4, 0.4);
    }
  }

  /* 环形采样找掩体：候选点必须「从那里看不到威胁」且离自己最近 */
  function pickCover(ctx, b, threat) {
    var best = null, bestD = Infinity;
    for (var a = 0; a < 14; a++) {
      var ang = (a / 14) * Math.PI * 2;
      for (var rr = 2.0; rr <= 6.4; rr += 1.5) {
        var raw = { x: b.pos.x + Math.cos(ang) * rr, z: b.pos.z + Math.sin(ang) * rr };
        var p = sanitize(ctx, raw);
        if (!p) continue;
        var self = Math.hypot(p.x - b.pos.x, p.z - b.pos.z);
        if (self < 1.4) continue;
        if (!P.blocked(ctx, { x: p.x, y: 1.55, z: p.z }, threat, true)) continue;
        if (self < bestD) { bestD = self; best = p; }
      }
    }
    return best;
  }

  /* 转向限速：返回剩余角度（弧度） */
  function turnTo(b, tx, tz, dt, params) {
    var want = Math.atan2(tx - b.pos.x, tz - b.pos.z);
    var d = want - b.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    var maxTurn = (params.aimTurn || 6) * dt;
    b.yaw += U.clamp(d, -maxTurn, maxTurn);
    if (b.root) b.root.rotation.y = b.yaw;
    return Math.abs(d);
  }

  /* --------------------------- 目标 / 视线 ---------------------------
   * 返回 {ref, pos, eye, isPlayer}；ref 为敌方 bot 对象或字符串 'player' */
  function pickTarget(ctx, b, bots, params, invisible) {
    var best = null, bestScore = Infinity;
    var i, j, c, d, score, focusBonus, mate;
    var pp = CQB.Player.pos;

    for (i = 0; i < bots.length; i++) {
      c = bots[i];
      if (!c.alive || c === b || c.team === b.team) continue;
      d = U.dist2D(b.pos, c.pos);
      /* 集火：同队已锁定该目标时按 teamwork 给距离打折，越会协同越集中火力 */
      focusBonus = 1;
      for (j = 0; j < bots.length; j++) {
        mate = bots[j];
        if (mate !== b && mate.alive && mate.team === b.team && mate.focus === c) {
          focusBonus = 1 - 0.35 * params.teamwork;
          break;
        }
      }
      score = d * focusBonus;
      if (score < bestScore) {
        bestScore = score;
        best = {
          ref: c, pos: c.pos,
          eye: { x: c.pos.x, y: c.pos.y + EYE_OFF, z: c.pos.z },
          isPlayer: false
        };
      }
    }

    /* 玩家属于 ally 方，只有 enemy bot 以玩家为目标；隐形时直接排除 */
    if (b.team === 'enemy' && !invisible && !CQB.Player.dead) {
      d = U.dist2D(b.pos, pp);
      score = d * 0.95;
      if (score < bestScore) {
        best = {
          ref: 'player', pos: pp,
          eye: CQB.Player.eye(ctx), isPlayer: true
        };
      }
    }
    return best;
  }

  /* 距离 ≤ 36m、视锥内、墙体不遮挡（墙会挡，其它 Bot 不算遮挡物） */
  function canSee(ctx, b, t, invisible) {
    if (!t) return false;
    if (t.isPlayer && invisible) return false;
    var from = { x: b.pos.x, y: b.pos.y + EYE_OFF, z: b.pos.z };
    var to = t.eye;
    var d = U.dist(from, to);
    if (d > VIEW_RANGE || d < 0.001) return false;
    var dx = (to.x - from.x) / d, dz = (to.z - from.z) / d;
    var dot = Math.sin(b.yaw) * dx + Math.cos(b.yaw) * dz;
    if (dot < -0.25 && b.awareness < 0.9) return false;
    if (P.blocked(ctx, from, to, true)) return false;
    /* 烟雾球同样遮挡视线（与训练模式 canSeePlayer 的 smokeBlocks 等价） */
    if (ctx.smoke && ctx.smoke.length) {
      for (var i = 0; i < ctx.smoke.length; i++) {
        var s = ctx.smoke[i];
        if (U.segSphere(from, to, s.c, s.r)) return false;
      }
    }
    return true;
  }

  /* --------------------------- 移动目标 --------------------------- */
  /* 友军护卫点：玩家朝敌人方向 6~9m 处（teamwork 越高越贴玩家），
   * 保证友军始终在玩家 6~12m 范围内 */
  function guardPoint(ctx, b, t, params) {
    var pp = CQB.Player.pos;
    var ring = 6 + (1 - params.teamwork) * 3;
    var ex = t && t.pos ? t.pos.x : pp.x + 8;
    var ez = t && t.pos ? t.pos.z : pp.z;
    var dx = ex - pp.x, dz = ez - pp.z, l = Math.hypot(dx, dz) || 1;
    return { x: pp.x + dx / l * ring, z: pp.z + dz / l * ring };
  }

  /* 视野共享：同队有人看得见敌人时，协同高的队伍会让无视线队友跟上 */
  function sharedSight(ctx, b, bots) {
    for (var i = 0; i < bots.length; i++) {
      var m = bots[i];
      if (m === b || !m.alive || m.team !== b.team) continue;
      if (m.focus && m.focus !== 'player' && m.focus.alive && U.dist2D(b.pos, m.pos) < 20) {
        return m.focus.pos;
      }
    }
    return null;
  }

  /* 返回本帧想要走到的 {x,z}；返回 null 表示保持射界、原地不移动 */
  function moveTarget(ctx, b, t, see, params, bots) {
    var pp = CQB.Player.pos, guard, d, keep;
    var threat = t ? t.eye : null;

    /* 0) 最高优先级：被压制 或 残血 → 找掩体缩着（cover 参数越高越愿意躲） */
    var lowHp = b.maxHp > 0 && (b.hp / b.maxHp) < 0.35;
    var wantCover = threat && ((b.suppressed > 0) || (lowHp && Math.random() < params.cover));
    if (wantCover) {
      if (!b.cover || b.coverT <= 0) {
        b.coverT = U.rand(1.4, 2.6);
        b.cover = pickCover(ctx, b, threat) ||
          { x: b.pos.x - (threat.x - b.pos.x) * 0.35, z: b.pos.z - (threat.z - b.pos.z) * 0.35 };
      }
      return b.cover;
    }

    if (b.team === 'ally') {
      guard = guardPoint(ctx, b, t, params);
      if (see && t && !t.isPlayer) {
        if (U.dist2D(b.pos, pp) > 12) return guard;                 // 离玩家太远 → 回防
        if (U.dist2D(b.pos, t.pos) > 26) return { x: t.pos.x, z: t.pos.z }; // 敌人太远才推进
        return null;                                                 // 保持射界原地开火
      }
      if (params.teamwork > 0.4) {
        var shared = sharedSight(ctx, b, bots);
        if (shared) return guardPoint(ctx, b, { pos: shared }, params);
      }
      if (b.lkp && b.lkp.t > 0) return { x: b.lkp.x, z: b.lkp.z };   // 队友报点也去压
      return guard;                                                   // 无视线：维持护卫阵型
    }

    /* 敌军：有目标就压上（aggression 越高贴得越近），到位后横向拉扯找角度 */
    if (see && t) {
      d = U.dist2D(b.pos, t.pos);
      keep = 6 + (1 - params.aggression) * 9;
      if (d > keep + 3) return { x: t.pos.x, z: t.pos.z };
      if (d < keep - 2) return { x: b.pos.x + (b.pos.x - t.pos.x) * 0.6, z: b.pos.z + (b.pos.z - t.pos.z) * 0.6 };
      if (params.strafe > 0.2) {
        var px = -(t.pos.z - b.pos.z), pz = (t.pos.x - b.pos.x);
        var l = Math.hypot(px, pz) || 1;
        return { x: b.pos.x + px / l * 2.6 * b.strafe, z: b.pos.z + pz / l * 2.6 * b.strafe };
      }
      return null;
    }
    if (b.lkp && b.lkp.t > 0) return { x: b.lkp.x, z: b.lkp.z };      // 追最后已知位置
    if (b.investigate) return { x: b.investigate.x, z: b.investigate.z };
    return { x: b.spawn.x + U.rand(-4, 4), z: b.spawn.z + U.rand(-4, 4) };
  }

  /* 沿 A* 路点移动：kinematic 目标位 + root 同步 + 脚步声 */
  function stepMove(ctx, b, dt, params) {
    var wp = b.path[b.pathIdx];
    if (!wp) return;
    var dx = wp.x - b.pos.x, dz = wp.z - b.pos.z, l = Math.hypot(dx, dz);
    if (l < 0.35) { b.pathIdx++; return; }
    var step = Math.min(l, params.speed * dt);
    b.pos.x += dx / l * step;
    b.pos.z += dz / l * step;
    b.yaw = Math.atan2(dx, dz);
    try { b.body.setNextKinematicTranslation({ x: b.pos.x, y: 0.84, z: b.pos.z }); } catch (e) {}
    b.root.position.set(b.pos.x, 0, b.pos.z);
    b.root.rotation.y = b.yaw;
    b.stepDist += step;
    if (b.stepDist > 1.0) {
      b.stepDist = 0;
      CQB.Audio.play('footstep', { pos: b.pos, vol: 0.55, team: b.team });
    }
  }

  /* --------------------------- 开火 --------------------------- */
  /* 单发伤害按难度缩放（v1.4）：老兵 22 点、新兵 10 点，玩家 100+50 甲能算出清楚的对枪窗口 */
  function botDmg(params) { return (params && params.dmg) || CFG.bot.damage; }

  function shoot(ctx, b, t, params) {
    var from = { x: b.pos.x, y: b.pos.y + EYE_OFF, z: b.pos.z };
    var to = t.eye;
    var d = U.dist(from, to) || 1;
    /* v1.4：命中率 = 基础精度 × 感知度 × 蹲姿 × 压制惩罚 × 连发后坐递增
     * 连发越到后面越飘（第一发最准），这是"对枪要打断点射"的物理来源 */
    var acc = params.accuracy * (0.55 + b.awareness * 0.45) * (CQB.Player.crouching ? 0.72 : 1);
    if (b.suppressed > 0) acc *= 0.6;
    acc *= Math.max(0.42, 1 - Math.max(0, (b.burstShot || 1) - 1) * 0.09);
    acc = U.clamp(acc, 0.05, 0.97);
    var miss = (1 - acc) * 0.18;
    var dir = {
      x: (to.x - from.x) / d + U.rand(-miss, miss),
      y: (to.y - from.y) / d + U.rand(-miss * 0.5, miss * 0.5),
      z: (to.z - from.z) / d + U.rand(-miss, miss)
    };

    CQB.Audio.play('botgun', { pos: b.pos, team: b.team });
    var hit = P.ray(ctx, from, dir, d + 2, { excludeBody: b.body });
    var end = hit ? hit.point : {
      x: from.x + dir.x * d, y: from.y + dir.y * d, z: from.z + dir.z * d
    };
    tracer(ctx, from, end, TRACER_COLOR[b.team]);

    if (!hit) return;

    if (hit.kind === 'player') {
      /* 玩家与友军同属 ally 方：只有 enemy bot 能伤害玩家，绝不伤害同队。
         玩家死亡的敌方记杀统一由 Player.damage 的 tdm 分支负责（唯一权威入口），
         这里不再计分，否则同一次死亡会被记两次。 */
      if (b.team === 'enemy') {
        CQB.Player.damage(ctx, botDmg(params) * U.rand(0.8, 1.2), from);
      }
    } else if (hit.kind === 'bot' && hit.meta && hit.meta.ref) {
      var victim = hit.meta.ref;
      /* 命中敌方 Bot 且不同队才扣血；同队（含自己）一律跳过 */
      if (victim.alive && victim !== b && hit.meta.team !== b.team) {
        hurtBot(ctx, victim, botDmg(params) * U.rand(0.8, 1.2), b.team);
      }
    }
  }

  /* --------------------------- 单 Bot 每帧 --------------------------- */
  function tickBot(ctx, b, dt, params, bots, invisible) {
    /* 0) v1.4 计时器：记忆点 / 压制 / 掩体冷却 / 换弹 / 拉扯换向 / 闪光 */
    if (b.lkp && b.lkp.t > 0) b.lkp.t -= dt;
    if (b.suppressed > 0) b.suppressed = Math.max(0, b.suppressed - dt);
    if (b.coverT > 0) b.coverT -= dt;
    if (b.blindT > 0) b.blindT = Math.max(0, b.blindT - dt);
    if (b.reloadT > 0) { b.reloadT -= dt; if (b.reloadT <= 0) b.mag = b.maxMag; }
    b.strafeT -= dt;
    if (b.strafeT <= 0) { b.strafeT = U.rand(0.8, 1.9); b.strafe = Math.random() < 0.5 ? -1 : 1; }
    if (b.restT > 0) b.restT -= dt;

    /* 1) 最近敌对目标 */
    var t = pickTarget(ctx, b, bots, params, invisible);
    b.focus = t ? t.ref : null;

    /* 2) 视线（闪光致盲期间完全看不见，也不会开火） */
    var see = b.blindT > 0 ? false : canSee(ctx, b, t, invisible);

    /* 2.5) 看见就记点 + 队友 callout（22m 内共享带噪声的 LKP） */
    if (see && t) {
      notice(b, t.pos, 4.5, 1);
      for (var mi = 0; mi < bots.length; mi++) {
        var mate = bots[mi];
        if (mate === b || !mate.alive || mate.team !== b.team) continue;
        if (U.dist2D(mate.pos, b.pos) > 22) continue;
        if (!mate.lkp || mate.lkp.t < 2) {
          mate.lkp = { x: t.pos.x + U.rand(-1.4, 1.4), z: t.pos.z + U.rand(-1.4, 1.4), t: 2.8 };
        }
      }
    }

    /* 3) 分级感知 + 反应计时（首次看到目标要等 reaction 秒才开火） */
    b.awareness = U.clamp(b.awareness + (see ? dt * 2.4 : -dt * 0.5), 0, 1);
    if (see) {
      if (!b.seeLast) b.reactT = params.reaction * U.rand(0.85, 1.15);
      b.reactT -= dt;
      if (t) b.investigate = { x: t.pos.x, z: t.pos.z };
    } else {
      b.reactT = params.reaction;
    }
    b.seeLast = see;

    /* 4) 转向限速：有视线瞄人，没视线朝记忆点看一眼（不瞬转） */
    if (see && t) turnTo(b, t.eye.x, t.eye.z, dt, params);
    else if (b.lkp && b.lkp.t > 0) turnTo(b, b.lkp.x, b.lkp.z, dt * 0.6, params);

    /* 5) 路径重算 0.7~1.1s（初始值错开，避免同帧全算）。
     *    终点先经 sanitize（worldToCell/isBlocked）保证落在可通行格。 */
    b.pathT -= dt;
    if (b.pathT <= 0) {
      b.pathT = U.rand(0.7, 1.1);
      var dest = moveTarget(ctx, b, t, see, params, bots);
      if (dest) {
        dest = sanitize(ctx, dest);
        b.path = (CQB.Combat && CQB.Combat.findPath)
          ? CQB.Combat.findPath(ctx, b.pos, dest)
          : [{ x: dest.x, z: dest.z }];
      } else {
        b.path = [];
      }
      b.pathIdx = 0;
    }

    /* 6) 移动 */
    stepMove(ctx, b, dt, params);

    /* 7) 开火：点射节奏 + 弹匣 + 换弹窗口
     *    打完一个点射要 rest 秒回正，换弹期完全哑火 —— 给玩家反打的窗口，
     *    也让"对枪"变成有节奏的博弈而不是无脑扫射。 */
    b.fireT -= dt;
    if (b.reloadT > 0) return;
    var canFire = see && b.awareness > 0.3 && b.reactT <= 0 && b.fireT <= 0;
    if (!canFire) return;

    if (b.restT > 0) return;                       // 点射间隔：枪口回正
    if (b.mag <= 0) { b.reloadT = U.rand(1.8, 2.6); return; }

    b.mag--;
    b.burstShot = (b.burstShot || 0) + 1;
    b.fireT = (CFG.bot.fireInterval / ((0.6 + params.aggression * 0.8) * (params.rate || 1))) * U.rand(0.85, 1.2);
    shoot(ctx, b, t, params);

    if (--b.burstLeft <= 0) {
      b.burstLeft = Math.round(params.burst || 4);
      b.burstShot = 0;
      b.restT = (params.rest || 0.3) * U.rand(0.85, 1.3);
    }
  }

  /* ============================== 对外 API ============================== */
  var TeamAI = {
    params: null,
    difficulty: 'normal',
    DIFFICULTY_PARAMS: DIFFICULTY_PARAMS,

    /* 生成 6 个 bot：3 友军 team:'ally' + 3 敌军 team:'enemy' */
    start: function (ctx, difficulty) {
      this.stop(ctx);   // 先清空上一局的 bot / 拖尾 / 状态

      var diff = (typeof difficulty === 'string' && DIFFICULTY_PARAMS[difficulty])
        ? difficulty : 'normal';
      var src = DIFFICULTY_PARAMS[diff], params = {}, k;
      for (k in src) if (Object.prototype.hasOwnProperty.call(src, k)) params[k] = src[k];
      this.difficulty = diff;
      this.params = params;

      var allySpawns = spawnPoints(ctx, 'ally', 3);
      var enemySpawns = spawnPoints(ctx, 'enemy', 3);
      var groups = [
        { team: 'ally', list: allySpawns, label: '友军' },
        { team: 'enemy', list: enemySpawns, label: '敌军' }
      ];
      var R = ctx.RAPIER, id = 0, gi, i, g;
      for (gi = 0; gi < groups.length; gi++) {
        g = groups[gi];
        for (i = 0; i < 3; i++) {
          ctx.bots.push(makeBot(ctx, R, id, g.team, g.label + '-' + (i + 1),
            g.list[i], params, diff));
          id++;
        }
      }
    },

    /* 每帧 AI + 命中 + 死亡重生 + 计分 */
    update: function (dt, ctx) {
      tickTracers(dt);

      /* v1.4 听觉 + 压制：两条总线事件统一在这里接，避免每个 bot 各挂一份监听 */
      if (!this._wired) {
        this._wired = true;
        ctx.bus.on('weapon:fire', function () {
          /* 玩家开枪：附近敌兵顺声摸过来（玩家属于 ally 方） */
          hearNoise(ctx, CQB.Player.pos, (CQB.TeamAI.params && CQB.TeamAI.params.hear) || 20, 'ally');
        });
        ctx.bus.on('bullet:impact', function (p) {
          if (!p || !p.point) return;
          var bs = ctx.bots || [];
          for (var i = 0; i < bs.length; i++) {
            var b = bs[i];
            if (!b.alive) continue;
            if (U.dist(b.pos, { x: p.point.x, y: b.pos.y, z: p.point.z }) < 2.6) {
              b.suppressed = 1.5;
              b.awareness = 1;
            }
          }
        });
      }
      /* 只在 3v3 团队战里接管 Bot；训练模式仍由 Combat.updateBots 驱动 */
      if (ctx.state.mode !== 'tdm' || ctx.state.phase !== 'live') return;
      var params = this.params || DIFFICULTY_PARAMS.normal;
      var bots = ctx.bots || [];
      var invisible = ctx.state.invisibleT > 0;
      var i;

      /* 死亡重生 */
      for (i = 0; i < bots.length; i++) {
        var b = bots[i];
        if (!b.alive) {
          b.respawnT -= dt;
          if (b.respawnT <= 0) respawn(ctx, b, params);
        }
      }
      /* 存活 Bot 的 AI（开火命中与计分在 shoot / killBot 内完成） */
      for (i = 0; i < bots.length; i++) {
        if (bots[i].alive) tickBot(ctx, bots[i], dt, params, bots, invisible);
      }
    },

    /* 玩家射线命中 Bot 时调用（由 Combat.fire 的 mode==='tdm' 分支转发）。
     * 第 4 参 part 为部位 id，第 5 参 head 为是否爆头布尔；只扣血 + 命中反馈；
     * 死亡给 'ally' 计分并进入重生，不调用 Combat.killBot。 */
    hitBot: function (ctx, bot, dmg, part, head, from) {
      if (!bot || !bot.alive) return;
      if (bot.team === 'ally') return;   // 友军不可伤害
      bot.hp -= dmg;
      bot.awareness = 1;
      bot.investigate = from
        ? { x: from.x, z: from.z }
        : { x: CQB.Player.pos.x, z: CQB.Player.pos.z };
      CQB.Audio.play(head ? 'kill' : 'hit');
      ctx.bus.emit('hitmarker', { kill: false, head: !!head, part: part });
      if (bot.hp <= 0) {
        ctx.bus.emit('hitmarker', { kill: true });
        killBot(ctx, bot, 'ally');        // 玩家击杀敌方 → ally 计分 + 3s 后重生
      }
    },

    /* 清理 bot / 拖尾 / 自身状态；ctx.state.mode 由 CQB.TDM.stop 负责复位 */
    stop: function (ctx) {
      var bots = ctx.bots || [];
      for (var i = 0; i < bots.length; i++) {
        var b = bots[i];
        /* 训练模式残留的扫描轮廓 mesh 先单独回收，再 dispose root */
        if (b.scanFill) { try { b.scanFill.dispose(); } catch (e) {} b.scanFill = null; }
        if (b.scanEdge) { try { b.scanEdge.dispose(); } catch (e) {} b.scanEdge = null; }
        if (b.root) { try { b.root.dispose(false, false); } catch (e) {} }
        if (b.body) P.removeBody(ctx, b.body);
      }
      ctx.bots = [];
      clearTracers();
      this.params = null;
      this.difficulty = 'normal';
    }
  };

  CQB.TeamAI = TeamAI;
})(window.CQB);


/* ===== 模块：js/05d-throwables.js ===== */
/* =========================================================================
 * 05d-throwables.js — 战术投掷物：烟雾弹 / 闪光弹 / 破门锤（v0.9）
 * -------------------------------------------------------------------------
 * 设计来源：CoD 系列的手雷手感 —— 短引信、落地即炸、投掷物本身不参与伤害。
 *   E 投掷：先扔烟雾，再扔闪光（各自独立计数，装备面板决定带什么）
 *   V 破门锤：2.4m 近战重击，命中敌人 260 伤害（一锤一个），砸墙只出声
 *
 * 与既有系统的接口（都是 v0.1~v0.6 早就留好的，这里只是终于有人往里写东西）：
 *   - ctx.smoke[]：{c:{x,y,z}, r, t, ps}，06-skills.update 每帧扣 t 并回收 ps，
 *     05-combat.smokeBlocks / 05c canSee 已经用它做视线遮挡，小地图也画圈
 *   - CQB.UI.flash(strength)：白闪遮罩（原本给大招用）
 *   - P.rayNormal / P.ray：投掷物弹道与近战射线，都走 Rapier
 *   - CQB.TeamAI.hitBot / CQB.Combat.damageBot：3v3 与训练模式各自的扣血入口
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var U = CQB.Util, P = CQB.Physics;

  var SPEED = 14.5, LIFT = 2.2, GRAV = 18, BOUNCE = 0.42, FUSE = 1.7;
  var SMOKE_R = 4.3, SMOKE_LIFE = 16;
  var FLASH_R = 15, FLASH_BLIND = 3.2;
  var MELEE_RANGE = 2.4, MELEE_DMG = 260;

  var KIND = {
    smoke: { color: '#c9d4dc', label: '烟雾弹' },
    flash: { color: '#ffd24a', label: '闪光弹' }
  };

  function c4(hex, a) {
    var c = BABYLON.Color3.FromHexString(hex);
    return new BABYLON.Color4(c.r, c.g, c.b, a);
  }
  function ballMat(scene, hex) {
    var m = new BABYLON.StandardMaterial('cqb-tac-mat', scene);
    m.diffuseColor = BABYLON.Color3.FromHexString(hex);
    m.emissiveColor = BABYLON.Color3.FromHexString(hex).scale(0.45);
    m.freeze();
    return m;
  }

  var T = {
    items: [],       /* 飞行中的投掷物 */
    el: null,
    sig: '',

    init: function (dt, ctx) {
      this.items = [];
      ctx.smoke = ctx.smoke || [];
      ctx.state.tac = ctx.state.tac || { smoke: 0, flash: 0, breach: 0 };
      var self = this;
      /* 回合 / 对局开局补满；3v3 的装备由 Loadout.apply 覆盖 */
      ctx.bus.on('round:start', function () { self.refill(ctx, undefined); });
      ctx.bus.on('tdm:start', function () { self.refill(ctx, ctx.state.loadout ? ctx.state.loadout.equip : []); });
      ctx.bus.on('net3v3:start', function () { self.refill(ctx, ctx.state.loadout ? ctx.state.loadout.equip : []); });
      this.refill(ctx, undefined);
      this.paint(ctx);
    },

    /* equip 为 undefined -> 训练 / 单挑默认各 1 个；为数组 -> 严格按装备表发 */
    refill: function (ctx, equip) {
      var c = { smoke: 0, flash: 0, breach: 0 };
      if (equip && equip.length !== undefined) {
        for (var i = 0; i < equip.length; i++) {
          if (c.hasOwnProperty(equip[i])) c[equip[i]] = 1;
        }
      } else {
        c.smoke = 1; c.flash = 1; c.breach = 1;
      }
      ctx.state.tac = c;
      this.paint(ctx);
      return c;
    },
    give: function (ctx, equip) { return this.refill(ctx, equip); },

    /* ------------------------------ 投掷 ------------------------------ */
    throwTac: function (ctx) {
      var st = ctx.state, c = st.tac;
      if (!c) { this.refill(ctx, undefined); c = st.tac; }
      var id = c.smoke > 0 ? 'smoke' : (c.flash > 0 ? 'flash' : null);
      if (!id) {
        CQB.UI.toast('没有可投掷的战术装备了（3v3 按 B 调整装备）', 1.8);
        CQB.Audio.play('deny');
        return;
      }
      c[id]--;
      this.spawn(ctx, id);
      CQB.Audio.play('reload');
      this.paint(ctx);
    },

    spawn: function (ctx, id) {
      var eye = CQB.Player.eye(ctx), f = CQB.Player.forward(ctx);
      var mesh = BABYLON.MeshBuilder.CreateSphere('cqb-tac-' + id, { diameter: 0.15, segments: 8 }, ctx.scene);
      mesh.material = ballMat(ctx.scene, KIND[id].color);
      mesh.isPickable = false;
      var pos = { x: eye.x + f.x * 0.5, y: eye.y + f.y * 0.5 - 0.06, z: eye.z + f.z * 0.5 };
      mesh.position.set(pos.x, pos.y, pos.z);
      this.items.push({
        id: id, mesh: mesh, pos: pos, t: 0, bounces: 0,
        vel: { x: f.x * SPEED, y: f.y * SPEED + LIFT, z: f.z * SPEED }
      });
    },

    updateItems: function (ctx, dt) {
      for (var i = this.items.length - 1; i >= 0; i--) {
        var b = this.items[i];
        b.t += dt;
        b.vel.y -= GRAV * dt;
        var step = { x: b.vel.x * dt, y: b.vel.y * dt, z: b.vel.z * dt };
        var len = Math.hypot(step.x, step.y, step.z) + 0.08;
        var hit = P.rayNormal(ctx, b.pos, step, len, {
          excludeBody: CQB.Player.body, ignoreBots: true
        });
        if (hit) {
          /* 落地 / 撞墙即引爆（CoD 手感：不等引信跑完） */
          this.detonate(ctx, b.id, hit.point);
          b.mesh.dispose(); this.items.splice(i, 1);
          continue;
        }
        b.pos.x += step.x; b.pos.y += step.y; b.pos.z += step.z;
        b.mesh.position.set(b.pos.x, b.pos.y, b.pos.z);
        if (b.t > FUSE || b.pos.y < -2) {
          this.detonate(ctx, b.id, b.pos);
          b.mesh.dispose(); this.items.splice(i, 1);
        }
      }
    },

    detonate: function (ctx, id, pt) {
      if (id === 'smoke') this.popSmoke(ctx, pt);
      else this.popFlash(ctx, pt);
    },

    /* ------------------------------ 烟雾 ------------------------------ */
    popSmoke: function (ctx, pt) {
      var center = { x: pt.x, y: pt.y + 0.9, z: pt.z };
      var ps = new BABYLON.ParticleSystem('cqb-smoke', 620, ctx.scene);
      ps.particleTexture = U.particleTexture(ctx);
      ps.emitter = U.v3(pt.x, pt.y + 0.45, pt.z);
      ps.createSphereEmitter(1.5, 1);
      ps.color1 = c4('#e2ebf1', 0.72);
      ps.color2 = c4('#9aa8b4', 0.5);
      ps.colorDead = new BABYLON.Color4(0.66, 0.71, 0.75, 0);
      ps.minSize = 2.2; ps.maxSize = 4.6;
      ps.minLifeTime = 3.4; ps.maxLifeTime = 6.5;
      ps.emitRate = 220;
      ps.blendMode = BABYLON.ParticleSystem.BLENDMODE_STANDARD;
      ps.gravity = U.v3(0.04, 0.10, 0.02);
      ps.direction1 = U.v3(-1, -0.1, -1); ps.direction2 = U.v3(1, 1, 1);
      ps.minEmitPower = 0.4; ps.maxEmitPower = 1.8;
      ps.updateSpeed = 0.02;
      ps.start();
      /* 只喷 2.4s 就停，剩下靠粒子自然消散 —— 喷满 16s 会堆到上千粒子 */
      var psT = setTimeout(function () { try { ps.stop(); } catch (e) {} }, 2400);
      /* 一层半透明球壳给烟团体积感（纯粒子在近景里是"薄纱"，不像烟） */
      var vol = BABYLON.MeshBuilder.CreateSphere('cqb-smoke-vol', { diameter: SMOKE_R * 1.75, segments: 12 }, ctx.scene);
      vol.position.set(center.x, center.y, center.z);
      var vmat = new BABYLON.StandardMaterial('cqb-smoke-vol-mat', ctx.scene);
      vmat.diffuseColor = new BABYLON.Color3(0, 0, 0);
      vmat.emissiveColor = BABYLON.Color3.FromHexString('#b9c5cf');
      vmat.alpha = 0.14; vmat.backFaceCulling = false;
      vmat.disableDepthWrite = true;
      vol.material = vmat; vol.isPickable = false;
      ctx.smoke.push({ c: center, r: SMOKE_R, t: SMOKE_LIFE, ps: ps, mesh: vol, mat: vmat, timer: psT });
      CQB.Audio.play('flash', { pos: pt });
      CQB.UI.toast('烟雾展开 · 视野与 BOT 视线被遮挡 ' + Math.round(SMOKE_LIFE) + 's', 1.8);
    },

    /* ------------------------------ 闪光 ------------------------------ */
    popFlash: function (ctx, pt) {
      var src = { x: pt.x, y: pt.y + 0.25, z: pt.z };
      var i, bot, to, d, blinded = 0;
      for (i = 0; i < ctx.bots.length; i++) {
        bot = ctx.bots[i];
        if (!bot.alive || bot.team === 'ally') continue;
        to = { x: bot.pos.x, y: bot.pos.y + 0.7, z: bot.pos.z };
        d = U.dist(src, to);
        if (d > FLASH_R) continue;
        if (P.blocked(ctx, src, to, true)) continue;   // 墙后不吃闪
        bot.blindT = FLASH_BLIND;
        blinded++;
      }
      /* 玩家：距离 + 朝向（背对只吃弱闪）+ 墙体遮挡 */
      var pe = CQB.Player.eye(ctx), pd = U.dist(pe, src);
      if (pd < FLASH_R && !CQB.Player.dead) {
        var f = CQB.Player.forward(ctx);
        var dx = (src.x - pe.x) / (pd || 1), dy = (src.y - pe.y) / (pd || 1), dz = (src.z - pe.z) / (pd || 1);
        var dot = f.x * dx + f.y * dy + f.z * dz;
        if (!P.blocked(ctx, pe, src, true)) CQB.UI.flash(dot > 0.15 ? 1 : 0.3);
      }
      CQB.Audio.play('flash', { pos: pt });
      CQB.UI.toast(blinded ? ('闪光生效 · ' + blinded + ' 名敌人被致盲 ' + FLASH_BLIND + 's') : '闪光引爆（附近没有敌人）', 1.8);
    },

    /* ------------------------------ 破门锤 ------------------------------ */
    melee: function (ctx) {
      var c = ctx.state.tac;
      if (!c || c.breach <= 0) {
        CQB.UI.toast('没有破门锤了（3v3 按 B 调整装备）', 1.6);
        CQB.Audio.play('deny');
        return;
      }
      c.breach--;
      var eye = CQB.Player.eye(ctx), f = CQB.Player.forward(ctx);
      var hit = P.ray(ctx, eye, { x: f.x, y: f.y, z: f.z }, MELEE_RANGE, { excludeBody: CQB.Player.body });
      var bot = (hit && hit.kind === 'bot' && hit.meta) ? hit.meta.ref : null;
      if (bot && bot.alive && bot.team !== 'ally') {
        if (ctx.state.mode === 'tdm' && CQB.TeamAI) CQB.TeamAI.hitBot(ctx, bot, MELEE_DMG, 'chest', false, eye);
        else CQB.Combat.damageBot(ctx, bot, MELEE_DMG, 'chest', eye);
        CQB.Audio.play('kill');
        CQB.UI.toast('破门锤命中', 1.0);
      } else {
        CQB.Audio.play('impact', { pos: hit ? hit.point : eye });
      }
      this.paint(ctx);
    },

    /* ------------------------------ HUD ------------------------------ */
    ensureEl: function () {
      if (this.el && this.el.parentNode) return this.el;
      var host = document.getElementById('cqb-ui') || document.body;
      var el = document.getElementById('cqb-tac');
      if (!el) {
        el = document.createElement('div');
        el.id = 'cqb-tac';
        el.className = 'hide';
        host.appendChild(el);
      }
      this.el = el;
      return el;
    },

    paint: function (ctx) {
      var el = this.ensureEl();
      if (!el) return;
      var c = ctx.state.tac || { smoke: 0, flash: 0, breach: 0 };
      var K = CQB.Keys;
      var row = function (key, name, n) {
        return '<span class="tac-item' + (n > 0 ? '' : ' empty') + '">' +
          '<b class="tac-key">' + K.kbd(key) + '</b>' + name + '<i>×' + (n || 0) + '</i></span>';
      };
      var sig = (c.smoke || 0) + '/' + (c.flash || 0) + '/' + (c.breach || 0);
      if (sig === this.sig) return;
      this.sig = sig;
      el.innerHTML = row('tac_throw', '烟雾', c.smoke) + row('tac_throw', '闪光', c.flash) + row('tac_melee', '破门锤', c.breach);
    },

    update: function (dt, ctx) {
      var st = ctx.state;
      this.updateItems(ctx, dt);
      this.paint(ctx);
      var el = this.el;
      if (!el) return;
      var show = !st.overlay && !st.settingsOpen && !(CQB.UI && CQB.UI.menuOpen) && st.phase !== 'loading';
      el.classList.toggle('hide', !show);
    },

    reset: function (ctx) {
      for (var i = 0; i < this.items.length; i++) {
        if (this.items[i].mesh) { try { this.items[i].mesh.dispose(); } catch (e) {} }
      }
      this.items = [];
      this.refill(ctx, undefined);
      this.sig = '';
      this.paint(ctx);
    }
  };

  CQB.Throwables = T;
})(window.CQB);


/* ===== 模块：js/06a-heroes.js ===== */
/* =========================================================================
 * 06a-heroes.js — 英雄注册表（数据表）
 * -------------------------------------------------------------------------
 * 每个英雄固定 3 个技能槽：skill_1 / skill_2 / ultimate。
 * 这里只放「展示 + 规则元数据」，具体实现由 06-skills.js 按 hero.id 分派，
 * 以后加英雄 = 往 list 里加一项 + 在 Skills 里加一个 cast 分支，不动 UI。
 * ========================================================================= */
(function (CQB) {
  'use strict';

  var LIST = [
    {
      id: 'recon',
      name: '侦察位',
      en: 'RECON',
      role: '情报 / 先手',
      glyph: '◎',
      color: '#5b8cff',
      desc: '用探测球逼出角落里的守军，再用穿墙连线读死全场走位；攒够 7 杀后隐身收割。',
      skills: {
        skill_1: {
          name: '探测球', type: 'charges', charges: 2,
          tag: '每回合 2 次',
          desc: '抛物线投出，可反弹 1 次；第二次落地 / 碰墙时炸开探测波。探测波会被墙体挡住，被扫到的敌人显示全队可见的红色高亮轮廓；队友不会被标记。'
        },
        skill_2: {
          name: '敌影连线', type: 'cooldown', cd: 40, duration: 10,
          tag: 'CD 40s / 持续 10s',
          desc: '按下瞬间开始计 40 秒冷却，随后 10 秒内显示自己与所有存活敌人的红色穿墙细直线，仅自己可见；队友不会被连线。'
        },
        ultimate: {
          name: '幽影潜行', type: 'kills', need: 7, duration: 10,
          tag: '7 杀充能',
          desc: '从开局或上次大招起累计 7 次击杀后可释放；完全隐形 10 秒，期间视野放大、移速 ×1.2。使用后击杀计数归零。'
        }
      }
    }
  ];

  CQB.Heroes = {
    list: LIST,
    get: function (id) {
      for (var i = 0; i < LIST.length; i++) if (LIST[i].id === id) return LIST[i];
      return LIST[0];
    },
    current: function (ctx) { return this.get(ctx.state.hero); }
  };
})(window.CQB);


/* ===== 模块：js/06-skills.js ===== */
/* =========================================================================
 * 06-skills.js — 英雄技能运行时（3 槽：skill_1 / skill_2 / ultimate）
 * -------------------------------------------------------------------------
 * 侦察位 recon：
 *  skill_1 探测球：抛物线投掷物，可反弹 1 次；第二次触地/碰墙炸开探测波。
 *           探测波用 Rapier 射线逐敌判定墙体遮挡；被扫到的敌人获得
 *           穿墙可见的红色填充轮廓（全队可见），并触发「位置暴露」屏幕反馈。
 *  skill_2 敌影连线：按下瞬间开始 40s 冷却；10s 内画自己到每个存活敌人的
 *           红色穿墙细直线，仅自己可见。
 *  ultimate 幽影潜行：累计 7 杀可放，使用后归零；完全隐形 10s + 视野放大
 *           + 移速 ×1.2（Bot 的视线检测在隐形期间直接失效）。
 * 技能参数全部来自 06a-heroes.js 的英雄表，本文件只管运行时与特效。
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var U = CQB.Util, P = CQB.Physics;

  var BALL_SPEED = 13.5, BALL_LIFT = 2.6, BALL_G = 17, BALL_BOUNCE = 0.62;
  var WAVE_RADIUS = 20, SCAN_TIME = 6;

  function c4(hex, a) {
    var c = BABYLON.Color3.FromHexString(hex);
    return new BABYLON.Color4(c.r, c.g, c.b, a);
  }
  function always() {
    return (BABYLON.Engine && BABYLON.Engine.ALWAYS) ||
           (BABYLON.Constants && BABYLON.Constants.ALWAYS) || 519;
  }
  function glowMat(name, scene, hex, wire, alpha) {
    var m = new BABYLON.StandardMaterial(name, scene);
    m.diffuseColor = new BABYLON.Color3(0, 0, 0);
    m.emissiveColor = BABYLON.Color3.FromHexString(hex);
    m.disableDepthWrite = true;
    m.depthFunction = always();   // 穿墙可见
    m.backFaceCulling = false;
    if (wire) m.wireframe = true;
    m.alpha = alpha !== undefined ? alpha : (wire ? 1 : 0.38);
    m.freeze();
    return m;
  }

  var Skills = {
    cd: { skill_1: 0, skill_2: 0, ultimate: 0 },
    projectiles: [], links: [], anims: [], linkT: 0,

    init: function (dt, ctx) {
      this.cd = { skill_1: 0, skill_2: 0, ultimate: 0 };
      this.projectiles = []; this.links = []; this.anims = []; this.linkT = 0;
      ctx.scans = [];
    },

    def: function (ctx, slot) {
      return CQB.Heroes.current(ctx).skills[slot];
    },
    cdLeft: function (ctx, slot) { return Math.max(0, this.cd[slot] || 0); },

    /* 选英雄后重置技能运行时（主界面点卡片时调用） */
    setHero: function (ctx, id) {
      ctx.state.hero = id;
      this.resetRound(ctx);
    },

    canCast: function (ctx, slot) {
      var st = ctx.state, def = this.def(ctx, slot);
      if (!def) return { ok: false, msg: '该英雄没有这个技能槽' };
      if (st.phase !== 'live') return { ok: false, msg: '交战阶段才能使用技能' };
      if (slot === 'skill_1') {
        if ((st.charges.skill_1 || 0) <= 0) return { ok: false, msg: '探测球本回合已用完' };
        if (this.cd.skill_1 > 0) return { ok: false, msg: '投掷间隔 ' + this.cd.skill_1.toFixed(1) + 's' };
        return { ok: true };
      }
      if (slot === 'skill_2') {
        if (this.cd.skill_2 > 0) return { ok: false, msg: '敌影连线冷却中 ' + Math.ceil(this.cd.skill_2) + 's' };
        return { ok: true };
      }
      if (st.ultKills < def.need) return { ok: false, msg: '大招充能 ' + st.ultKills + '/' + def.need + ' 击杀' };
      if (st.invisibleT > 0) return { ok: false, msg: '隐形尚未结束' };
      return { ok: true };
    },

    cast: function (ctx, slot) {
      var chk = this.canCast(ctx, slot);
      if (!chk.ok) { CQB.UI.toast(chk.msg, 1.4); CQB.Audio.play('deny'); return false; }
      var def = this.def(ctx, slot), st = ctx.state;
      if (slot === 'skill_1') {
        st.charges.skill_1--;
        this.cd.skill_1 = 0.35;       // 仅防同帧连点，不算技能冷却
        this.throwBall(ctx);
      } else if (slot === 'skill_2') {
        this.cd.skill_2 = def.cd;     // 按下瞬间即开始计时
        this.linkT = def.duration;
        CQB.Audio.play('round');
      } else {
        this.castUlt(ctx, def);
      }
      CQB.UI.toast('[' + CQB.Keys.label(slot) + '] ' + def.name, 1.2);
      return true;
    },

    /* ------------------------------ 技能 1：探测球 ------------------------------ */
    throwBall: function (ctx) {
      var eye = CQB.Player.eye(ctx), f = CQB.Player.forward(ctx);
      var mesh = BABYLON.MeshBuilder.CreateSphere('cqb-probe', { diameter: 0.24, segments: 10 }, ctx.scene);
      mesh.material = glowMat('cqb-probe-mat', ctx.scene, '#5b8cff', false, 1);
      mesh.renderingGroupId = 1; mesh.isPickable = false;
      var pos = { x: eye.x + f.x * 0.65, y: eye.y + f.y * 0.65 - 0.1, z: eye.z + f.z * 0.65 };
      mesh.position.set(pos.x, pos.y, pos.z);
      this.projectiles.push({
        mesh: mesh, pos: pos,
        vel: { x: f.x * BALL_SPEED, y: f.y * BALL_SPEED + BALL_LIFT, z: f.z * BALL_SPEED },
        bounces: 0, t: 0
      });
      CQB.Audio.play('reload');
    },

    updateProjectiles: function (ctx, dt) {
      for (var i = this.projectiles.length - 1; i >= 0; i--) {
        var b = this.projectiles[i];
        b.t += dt;
        b.vel.y -= BALL_G * dt;
        var step = { x: b.vel.x * dt, y: b.vel.y * dt, z: b.vel.z * dt };
        var hit = P.rayNormal(ctx, b.pos, step, Math.hypot(step.x, step.y, step.z) + 0.08, {
          excludeBody: CQB.Player.body, ignoreBots: true
        });
        if (hit) {
          b.bounces++;
          if (b.bounces >= 2 || b.t > 4.5) {
            this.detonate(ctx, hit.point);
            b.mesh.dispose(); this.projectiles.splice(i, 1);
            continue;
          }
          /* 第一次碰撞：按法线反射 v' = v - 2(v·n)n，损失部分动能 */
          var n = hit.normal || { x: 0, y: 1, z: 0 };
          var d = 2 * (b.vel.x * n.x + b.vel.y * n.y + b.vel.z * n.z);
          b.vel.x = (b.vel.x - d * n.x) * BALL_BOUNCE;
          b.vel.y = (b.vel.y - d * n.y) * BALL_BOUNCE;
          b.vel.z = (b.vel.z - d * n.z) * BALL_BOUNCE;
          b.pos = {
            x: hit.point.x + n.x * 0.08,
            y: hit.point.y + n.y * 0.08,
            z: hit.point.z + n.z * 0.08
          };
          CQB.Audio.play('impact', { pos: hit.point });
        } else {
          b.pos.x += step.x; b.pos.y += step.y; b.pos.z += step.z;
        }
        b.mesh.position.set(b.pos.x, b.pos.y, b.pos.z);
        if (b.t > 5) {
          this.detonate(ctx, b.pos);
          b.mesh.dispose(); this.projectiles.splice(i, 1);
        }
      }
    },

    detonate: function (ctx, pt) {
      var origin = { x: pt.x, y: pt.y + 0.15, z: pt.z };
      this.ring(ctx, origin, WAVE_RADIUS * 0.55, '#5b8cff', 0.55);
      this.burst(ctx, origin, {
        count: 140, rate: 500, size: [0.08, 0.3], life: [0.25, 0.7],
        colors: ['#5b8cff', '#a8c4ff'], power: 5, dur: 0.3, sphere: 0.3
      });
      CQB.Audio.play('flash', { pos: origin });
      var found = 0;
      for (var i = 0; i < ctx.bots.length; i++) {
        var bot = ctx.bots[i];
        if (!bot.alive) continue;
        if (bot.team === 'ally') continue;   /* 侦察只找敌人：自己人不需要被标出来 */
        var target = { x: bot.pos.x, y: bot.pos.y + 0.7, z: bot.pos.z };
        if (U.dist(origin, target) > WAVE_RADIUS) continue;
        if (P.blocked(ctx, origin, target, true)) continue; // 探测波被墙挡住
        this.mark(ctx, bot, SCAN_TIME);
        found++;
      }
      if (found) {
        CQB.UI.positionExposed(found);
        CQB.UI.toast('探测波暴露 ' + found + ' 名敌人位置', 2.2);
      } else {
        CQB.UI.toast('探测波未发现敌人（可能被墙体挡住）', 2);
      }
    },

    /* 红色高亮填充轮廓：靠 depthFunction=ALWAYS + disableDepthWrite 穿墙可见；
       渲染组必须保持 <3，避让占用 group 3 的第一人称武器，否则会被武器盖住 / 互相穿插 */
    mark: function (ctx, bot, dur) {
      if (!bot.alive) return;
      bot.marked = true; bot.markT = dur;
      if (!bot.scanFill) {
        bot.scanFill = BABYLON.MeshBuilder.CreateBox('cqb-scan-fill',
          { width: 0.74, height: 1.8, depth: 0.54 }, ctx.scene);
        bot.scanFill.material = glowMat('cqb-scan-fill-mat', ctx.scene, '#ff2b3d', false);
        bot.scanFill.renderingGroupId = 2; bot.scanFill.isPickable = false;
        bot.scanEdge = BABYLON.MeshBuilder.CreateBox('cqb-scan-edge',
          { width: 0.84, height: 1.9, depth: 0.64 }, ctx.scene);
        bot.scanEdge.material = glowMat('cqb-scan-edge-mat', ctx.scene, '#ff8a94', true);
        bot.scanEdge.renderingGroupId = 2; bot.scanEdge.isPickable = false;
      }
      bot.scanFill.setEnabled(true); bot.scanEdge.setEnabled(true);
      var hit = false;
      for (var i = 0; i < ctx.marks.length; i++) {
        if (ctx.marks[i].bot === bot) { ctx.marks[i].t = dur; hit = true; }
      }
      if (!hit) ctx.marks.push({ bot: bot, t: dur });
      if (!ctx.scans) ctx.scans = [];
      if (ctx.scans.indexOf(bot) < 0) ctx.scans.push(bot);
    },

    clearMark: function (bot) {
      bot.marked = false; bot.markT = 0;
      if (bot.scanFill) { bot.scanFill.dispose(); bot.scanFill = null; }
      if (bot.scanEdge) { bot.scanEdge.dispose(); bot.scanEdge = null; }
    },
    /* 回合切换 / 换地图时统一回收轮廓，避免 mesh 泄漏 */
    clearMarks: function (ctx) {
      for (var i = 0; i < ctx.marks.length; i++) this.clearMark(ctx.marks[i].bot);
      ctx.marks = []; ctx.scans = [];
    },

    /* ------------------------------ 技能 2：敌影连线 ------------------------------ */
    updateLinks: function (ctx, dt) {
      if (this.linkT <= 0) { if (this.links.length) this.clearLinks(); return; }
      this.linkT -= dt;
      var eye = CQB.Player.eye(ctx);
      /* 只连敌人：友军的连线没有信息量，还会把画面糊满红线 */
      var alive = [];
      for (var i = 0; i < ctx.bots.length; i++) {
        var cb = ctx.bots[i];
        if (cb.alive && cb.team !== 'ally') alive.push(cb);
      }
      for (var j = 0; j < alive.length; j++) {
        var b = alive[j];
        var pts = [
          U.v3(eye.x, eye.y - 0.15, eye.z),
          U.v3(b.pos.x, b.pos.y + 0.7, b.pos.z)
        ];
        if (!this.links[j]) {
          var line = BABYLON.MeshBuilder.CreateLines('cqb-link' + j, { points: pts, updatable: true }, ctx.scene);
          line.color = BABYLON.Color3.FromHexString('#ff2b3d');
          line.alpha = 0.82;
          line.renderingGroupId = 2;
          line.isPickable = false;
          if (line.material) {
            line.material.depthFunction = always();
            line.material.disableDepthWrite = true;
          }
          this.links[j] = line;
        } else {
          BABYLON.MeshBuilder.CreateLines('cqb-link' + j, { points: pts, instance: this.links[j] });
          this.links[j].setEnabled(true);
        }
      }
      for (var k = alive.length; k < this.links.length; k++) this.links[k].setEnabled(false);
      if (this.linkT <= 0) this.clearLinks();
    },
    clearLinks: function () {
      for (var i = 0; i < this.links.length; i++) if (this.links[i]) this.links[i].dispose();
      this.links = []; this.linkT = 0;
    },

    /* ------------------------------ 大招：幽影潜行 ------------------------------ */
    castUlt: function (ctx, def) {
      var st = ctx.state;
      st.ultKills = 0;                 // 用完重置计数
      st.invisibleT = def.duration;
      st.ultSpeedMul = 1.2;
      st.ultFovMul = 1.18;
      this.ring(ctx, CQB.Player.eye(ctx), 3.2, '#a78bfa', 0.7);
      this.burst(ctx, CQB.Player.eye(ctx), {
        count: 220, rate: 600, size: [0.1, 0.4], life: [0.35, 0.9],
        colors: ['#a78bfa', '#e2d4ff'], power: 7, dur: 0.45, sphere: 0.8
      });
      CQB.Audio.play('ult');
      CQB.UI.flash(0.22);
      CQB.UI.toast('幽影潜行：隐形 10s · 视野放大 · 移速 ×1.2', 3);
    },

    /* ------------------------------ 特效工厂 ------------------------------ */
    burst: function (ctx, pos, o) {
      var ps = new BABYLON.ParticleSystem('cqb-ps', o.count || 200, ctx.scene);
      ps.particleTexture = U.particleTexture(ctx);
      ps.emitter = U.v3(pos.x, pos.y, pos.z);
      ps.createSphereEmitter(o.sphere || 0.25, 1);
      ps.color1 = c4(o.colors[0] || '#ffffff', 1);
      ps.color2 = c4(o.colors[1] || '#ffffff', 0.8);
      ps.colorDead = new BABYLON.Color4(0.7, 0.7, 0.7, 0);
      ps.minSize = o.size[0]; ps.maxSize = o.size[1];
      ps.minLifeTime = o.life[0]; ps.maxLifeTime = o.life[1];
      ps.emitRate = o.rate;
      ps.blendMode = BABYLON.ParticleSystem.BLENDMODE_STANDARD;
      ps.gravity = U.v3(0, 0.03, 0);
      ps.direction1 = U.v3(-1, -1, -1); ps.direction2 = U.v3(1, 1, 1);
      ps.minEmitPower = o.power * 0.3; ps.maxEmitPower = o.power;
      ps.updateSpeed = 0.012;
      ps.start();
      setTimeout(function () { try { ps.stop(); } catch (e) {} }, o.dur * 1000);
      this.anims.push({ ps: ps, t: o.dur + o.life[1] + 0.3, dispose: true });
      return ps;
    },
    ring: function (ctx, c, radius, color, dur) {
      var m = BABYLON.MeshBuilder.CreateSphere('cqb-ring', { diameter: 0.3, segments: 12 }, ctx.scene);
      m.position.set(c.x, c.y, c.z);
      var mat = new BABYLON.StandardMaterial('cqb-ring-mat', ctx.scene);
      mat.emissiveColor = BABYLON.Color3.FromHexString(color);
      mat.diffuseColor = new BABYLON.Color3(0, 0, 0);
      mat.alpha = 0.28; mat.backFaceCulling = false;
      m.material = mat; m.isPickable = false;
      this.anims.push({ mesh: m, mat: mat, t: dur, dur: dur, grow: radius * 2, dispose: true });
    },

    /* ------------------------------ 生命周期 ------------------------------ */
    update: function (dt, ctx) {
      var st = ctx.state, i;
      for (i in this.cd) if (this.cd[i] > 0) this.cd[i] = Math.max(0, this.cd[i] - dt);

      /* 大招状态 */
      if (st.invisibleT > 0) {
        st.invisibleT -= dt;
        if (st.invisibleT <= 0) {
          st.invisibleT = 0; st.ultSpeedMul = 1; st.ultFovMul = 1;
          CQB.UI.toast('隐形结束', 1.5);
        }
      }

      this.updateProjectiles(ctx, dt);
      this.updateLinks(ctx, dt);

      /* 扫描轮廓跟随 + 过期 */
      for (i = ctx.marks.length - 1; i >= 0; i--) {
        var mk = ctx.marks[i], b = mk.bot;
        mk.t -= dt;
        if (b.scanFill && b.alive) {
          b.scanFill.position.set(b.pos.x, 0.92, b.pos.z);
          b.scanFill.rotation.y = b.yaw;
          b.scanEdge.position.set(b.pos.x, 0.92, b.pos.z);
          b.scanEdge.rotation.y = b.yaw;
        }
        if (mk.t <= 0 || !b.alive) {
          this.clearMark(b);
          var si = ctx.scans ? ctx.scans.indexOf(b) : -1;
          if (si >= 0) ctx.scans.splice(si, 1);
          ctx.marks.splice(i, 1);
        }
      }
      /* 烟雾数组保留给视线判定（当前英雄不产烟，留空即可） */
      for (i = ctx.smoke.length - 1; i >= 0; i--) {
        ctx.smoke[i].t -= dt;
        if (ctx.smoke[i].t <= 0) {
          var sk = ctx.smoke[i];
          if (sk.ps) { try { sk.ps.stop(); sk.ps.dispose(); } catch (e) {} }
          if (sk.mesh) { try { sk.mesh.dispose(); } catch (e) {} }
          if (sk.mat) { try { sk.mat.dispose(); } catch (e) {} }
          if (sk.timer) clearTimeout(sk.timer);
          ctx.smoke.splice(i, 1);
        }
      }
      /* 通用特效 */
      for (i = this.anims.length - 1; i >= 0; i--) {
        var an = this.anims[i]; an.t -= dt;
        if (an.grow && an.mesh) {
          var p = 1 - Math.max(0, an.t) / an.dur;
          an.mesh.scaling.setAll(0.3 + p * an.grow);
          if (an.mat) an.mat.alpha = 0.28 * (1 - p);
        }
        if (an.t <= 0) {
          if (an.mesh) an.mesh.dispose();
          if (an.mat) an.mat.dispose();
          if (an.ps) { try { an.ps.stop(); an.ps.dispose(); } catch (e) {} }
          this.anims.splice(i, 1);
        }
      }
    },

    resetRound: function (ctx) {
      this.cd = { skill_1: 0, skill_2: 0, ultimate: 0 };
      ctx.state.charges = { skill_1: this.def(ctx, 'skill_1').charges }; // 每回合重置使用次数
      ctx.state.ultSpeedMul = 1; ctx.state.ultFovMul = 1; ctx.state.invisibleT = 0;
      /* 注意：ultKills 跨回合累计，只在「使用大招 / 整轮重启」时归零 */
      for (var i = 0; i < this.projectiles.length; i++) this.projectiles[i].mesh.dispose();
      this.projectiles = [];
      this.clearLinks();
      this.clearMarks(ctx);
      for (var k = 0; k < ctx.smoke.length; k++) {
        var sk2 = ctx.smoke[k];
        if (sk2.ps) { try { sk2.ps.stop(); sk2.ps.dispose(); } catch (e) {} }
        if (sk2.mesh) { try { sk2.mesh.dispose(); } catch (e) {} }
        if (sk2.mat) { try { sk2.mat.dispose(); } catch (e) {} }
        if (sk2.timer) clearTimeout(sk2.timer);
      }
      ctx.smoke = [];
      for (var a = 0; a < this.anims.length; a++) {
        var an = this.anims[a];
        if (an.mesh) an.mesh.dispose();
        if (an.mat) an.mat.dispose();
        if (an.ps) { try { an.ps.stop(); an.ps.dispose(); } catch (e) {} }
      }
      this.anims = [];
    }
  };

  CQB.Skills = Skills;
})(window.CQB);


/* ===== 模块：js/07-economy.js ===== */
/* =========================================================================
 * 07-economy.js — 回合制攻防 / 经济 / 商店
 * -------------------------------------------------------------------------
 * 状态机：buy(16s 准备+购买) -> live(100s 交战) -> end(5s 结算) -> 下一回合
 * 胜利条件：清空守军 或 A 点占领 12 秒；失败：被击倒 或 时间耗尽。
 * 经济：胜 +3000 / 负 +1900（连败递增补偿）/ 击杀 +200 / 占点 +300，
 *      商店买武器、护甲与 Q/E 技能充能；C 每回合免费补满、X 靠充能。
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var U = CQB.Util, CFG = CQB.CFG;

  var Economy = {
    init: function (dt, ctx) {
      var st = ctx.state;
      st.money = CFG.economy.start;
      st.owned = { classic: true };
      CQB.Combat.equip(ctx, 'classic');
      this.startRound(ctx);
    },

    /* ------------------------------ 回合流程 ------------------------------ */
    startRound: function (ctx) {
      var st = ctx.state, W = CFG.weapons[st.weapon];
      st.phase = 'buy'; st.phaseT = CFG.round.buyTime;
      st.hp = CFG.player.hp; st.kills = 0;
      st.capture = 0; st.captured = false;
      st.mag = W.mag; st.reserve = W.reserve; st.reloading = 0;
      st.lastRoundWin = null;
      CQB.Player.reset(ctx);
      CQB.Combat.resetRound(ctx);
      CQB.Skills.resetRound(ctx);
      CQB.UI.setShop(ctx, false);
      CQB.UI.hideOverlay();
      CQB.Audio.play('round');
      ctx.bus.emit('round:start', { round: st.round });
      CQB.UI.toast('第 ' + st.round + ' 回合 · 购买阶段（按 B 打开商店）', 3);
    },

    endRound: function (ctx, win, reason) {
      var st = ctx.state;
      if (st.phase !== 'live' || st.mode === 'tdm') return; // 团队战由 TDM 判胜
      st.phase = 'end'; st.phaseT = CFG.round.endTime;
      if (win) st.scoreAtk++; else st.scoreDef++;
      var lossBonus = Math.min(CFG.economy.maxLossBonus, st.lossStreak * CFG.economy.lossBonus);
      var reward = win ? CFG.economy.win : CFG.economy.lose + lossBonus;
      st.money = Math.min(CFG.economy.maxMoney, st.money + reward);
      st.lossStreak = win ? 0 : st.lossStreak + 1;
      st.lastRoundWin = win; st.lastReward = reward;
      try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
      CQB.Audio.play('round');
      ctx.bus.emit('round:end', { win: win, reason: reason, reward: reward });
    },

    skipEnd: function (ctx) { if (ctx.state.phase === 'end') this.nextRound(ctx); },

    nextRound: function (ctx) {
      var st = ctx.state;
      st.round++;
      if (st.round > CFG.round.maxRounds) {
        st.round = 1; st.scoreAtk = 0; st.scoreDef = 0;
        st.money = CFG.economy.start; st.ultKills = 0; st.armor = 0;
        st.owned = { classic: true };
        /* 必须走 Combat.equip：它会同步 st.weapon/mag/reserve 并广播 weapon:equip，
           只写 st.weapon 会导致手里还是上一把枪的模型（v0.6 遗留不一致） */
        CQB.Combat.equip(ctx, 'classic');
        CQB.UI.toast('训练循环重启', 2.5);
      }
      CQB.UI.hideOverlay();
      this.startRound(ctx);
    },

    /* GLB 地图载入后重开当前回合 */
    restart: function (ctx) {
      var st = ctx.state;
      st.phase = 'buy'; st.phaseT = CFG.round.buyTime;
      st.hp = CFG.player.hp; st.capture = 0; st.captured = false; st.kills = 0;
      CQB.Player.reset(ctx);
      CQB.Combat.resetRound(ctx);
      CQB.Skills.resetRound(ctx);
      CQB.UI.hideOverlay();
      CQB.UI.setShop(ctx, false);
      ctx.bus.emit('round:start', { round: st.round, restarted: true });
      CQB.UI.toast('地图已更新，回合重新开始', 2.5);
    },

    /* ------------------------------ 商店 ------------------------------ */
    buy: function (ctx, id) {
      var st = ctx.state, parts = id.split(':'), kind = parts[0], key = parts[1];
      if (st.phase === 'end') return { ok: false, msg: '回合结算中' };
      var price = 0;
      if (kind === 'weapon') {
        var W = CFG.weapons[key];
        if (!W) return { ok: false, msg: '未知武器' };
        if (st.owned[key]) { CQB.Combat.equip(ctx, key); return { ok: true, msg: '已切换 ' + W.name }; }
        price = W.price;
        if (st.money < price) return { ok: false, msg: '信用点不足' };
        st.money -= price; st.owned[key] = true;
        CQB.Combat.equip(ctx, key);
        return { ok: true, msg: '购买 ' + W.name + '  -¥' + price };
      }
      if (kind === 'armor') {
        var val = key === 'heavy' ? CFG.player.armorMax : 25;
        price = key === 'heavy' ? 1000 : 400;
        if (st.armor >= val) return { ok: false, msg: '已有同级或更高护甲' };
        if (st.money < price) return { ok: false, msg: '信用点不足' };
        st.money -= price; st.armor = val;
        return { ok: true, msg: '护甲 +' + val + '  -¥' + price };
      }
      /* 英雄技能不进商店：技能 1 每回合重置次数，技能 2 每回合重置冷却 */
      return { ok: false, msg: '未知商品' };
    },

    /* 可用武器槽：3v3 由 Loadout 指定的主/副武器优先，其余按 CFG 顺序补齐
       （v0.6 直接用 Object.keys(CFG.weapons)[index]，键 1-5 只能命中原生前 5 把，
         选到 LMG/DMR/连发狙/霰弹后再也切不回来 —— v0.7 修掉） */
    slots: function (ctx) {
      var st = ctx.state, ids = Object.keys(CFG.weapons), out = [], seen = {};
      var lo = st.loadout;
      if (lo) {
        if (lo.primary && CFG.weapons[lo.primary]) { out.push(lo.primary); seen[lo.primary] = 1; }
        if (lo.secondary && CFG.weapons[lo.secondary]) { out.push(lo.secondary); seen[lo.secondary] = 1; }
      }
      for (var i = 0; i < ids.length; i++) {
        if (seen[ids[i]]) continue;
        if (st.owned && st.owned[ids[i]]) out.push(ids[i]);
      }
      return out;
    },

    switchWeapon: function (ctx, index) {
      var st = ctx.state, list = this.slots(ctx), id = list[index];
      if (!id) {
        var tip = (st.mode === 'tdm' || st.mode === 'duel3') ? '装备面板' : '商店';
        CQB.UI.toast('该槽位没有武器（按 B 打开' + tip + '）', 1.4);
        return;
      }
      if (st.weapon === id) return;
      CQB.Combat.equip(ctx, id);
      CQB.UI.toast('装备 ' + CFG.weapons[id].name, 1.2);
    },

    toggleShop: function (ctx) {
      /* v0.7：3v3（人机 / 联机）没有经济，B 键改为重开装备面板，而不是弹一句「没有商店」 */
      if (ctx.state.mode === 'tdm' || ctx.state.mode === 'duel3') {
        if (CQB.Loadout && CQB.Loadout.openPanel) CQB.Loadout.openPanel(ctx);
        else CQB.UI.toast('团队战没有商店，武器与技能免费', 1.5);
        return;
      }
      CQB.UI.setShop(ctx, !ctx.state.buyOpen);
      if (!ctx.state.buyOpen && !ctx.state.overlay && !ctx.state.settingsOpen && !ctx.state.helpOpen) {
        CQB.Player.requestLock(ctx);
      }
    },

    /* ------------------------------ 每帧 ------------------------------ */
    update: function (dt, ctx) {
      var st = ctx.state;
      /* 团队战由 TDM.update 独立计时，回合经济状态机必须让路 */
      if (st.mode === 'tdm' || st.phase === 'loading') return;
      st.phaseT -= dt;
      if (st.phase === 'buy' && st.phaseT <= 0) {
        st.phase = 'live'; st.phaseT = CFG.round.liveTime;
        CQB.UI.setShop(ctx, false);
        CQB.Audio.play('round');
        CQB.UI.toast('交战开始：清空守军或占领 A 点', 2.5);
        ctx.bus.emit('phase:live', { round: st.round });
      } else if (st.phase === 'live' && st.phaseT <= 0) {
        this.endRound(ctx, false, '进攻时间耗尽');
      } else if (st.phase === 'end' && st.phaseT <= 0) {
        this.nextRound(ctx);
      }
    }
  };

  CQB.Economy = Economy;
})(window.CQB);


/* ===== 模块：js/07b-tdm.js ===== */
/* =========================================================================
 * 07b-tdm.js — 团队死斗 (Team Deathmatch) 模式状态机（v0.7 接入 Loadout）
 * -------------------------------------------------------------------------
 * 3v3 人机团队战：5 分钟计时；任一方先达到 150 杀立即胜利；
 * 时间到按击杀数多者胜，相等为平局。
 * 只负责「比分 / 计时 / 结算事件」：Bot 生成由 CQB.TeamAI.start 负责，
 * 结算面板由 UI 订阅 'tdm:end' 显示；本模块不写 DOM、不介入经济回合。
 * v0.7 新增：接入 CQB.Loadout —— 进房/复活前弹出装备面板，确认后直接生效。
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var CFG = CQB.CFG;

  var TDM = {
    /* 难度档位：供 TeamAI 读取以调节 Bot 反应 / 枪法 / 协同 */
    DIFFICULTIES: [
      { id: 'easy',    name: '新兵', desc: '敌人反应慢、命中率低，适合熟悉地图与手感' },
      { id: 'normal',  name: '士兵', desc: '标准人机强度，攻守节奏均衡' },
      { id: 'hard',    name: '精锐', desc: '敌人枪法更准、协同更积极，压力明显提升' },
      { id: 'veteran', name: '老兵', desc: '最高强度，敌人频繁压枪与包抄，考验身法与配合' }
    ],

    /* ------------------------------ 开局 ------------------------------ */
    start: function (ctx, difficulty) {
      var st = ctx.state;
      st.mode = 'tdm';
      st.tdm = {
        timeLeft: 300,
        allyKills: 0,
        enemyKills: 0,
        target: 150,
        difficulty: difficulty,
        over: false,
        winner: null,
        reason: ''
      };

      st.phase = 'live';
      st.phaseT = 300;
      st.hp = CFG.player.hp;
      st.armor = 0;
      st.kills = 0;
      st.ultKills = 0;
      st.capture = 0;
      st.captured = false;
      st.money = 0;           // TDM 无金钱
      st.charges = { skill_1: 2 };
      st.reloading = 0;
      st.invisibleT = 0;
      st.ultSpeedMul = 1;
      st.ultFovMul = 1;

      if (CQB.UI && CQB.UI.setShop) CQB.UI.setShop(ctx, false);
      if (CQB.Player && CQB.Player.reset) CQB.Player.reset(ctx);

      /* 先给一份保底装配，保证即使 Loadout 面板还没确认也能正常开枪；
         面板确认后 Loadout.apply() 会覆盖它。 */
      var W0 = CFG.weapons['vandal'] || CFG.weapons['classic'];
      st.weapon = CFG.weapons['vandal'] ? 'vandal' : 'classic';
      st.mag = W0.mag; st.reserve = W0.reserve;
      st.owned = st.owned || {};
      st.owned[st.weapon] = true; st.owned['classic'] = true;
      if (CQB.Combat && CQB.Combat.equip) CQB.Combat.equip(ctx, st.weapon);

      /* tdm:start 广播后由 07c-loadout 延后一拍弹装备面板
         （必须晚于 startTDM 里后续的 hideOverlay / requestLock，否则面板会被冲掉） */
      ctx.bus.emit('tdm:start', { difficulty: difficulty });
    },

    /* ------------------------------ 每帧 ------------------------------ */
    update: function (dt, ctx) {
      var st = ctx.state;
      if (st.mode !== 'tdm' || !st.tdm || st.tdm.over) return;
      /* 装备面板 / 设置 / 商店打开时暂停计时，否则玩家还在选枪比赛就开打了 */
      if (st.overlay) return;
      var t = st.tdm;
      t.timeLeft -= dt;
      st.phaseT = t.timeLeft; // 每帧同步给 HUD 计时器
      if (t.timeLeft <= 0) {
        t.timeLeft = 0;
        st.phaseT = 0;
        var winner = t.allyKills > t.enemyKills ? 'ally' :
          (t.enemyKills > t.allyKills ? 'enemy' : 'draw');
        this.end(ctx, winner, '时间到');
      }
    },

    /* ------------------------------ 记杀 ------------------------------ */
    addKill: function (ctx, team) {
      var st = ctx.state;
      if (st.mode !== 'tdm' || !st.tdm || st.tdm.over) return;
      var t = st.tdm;
      if (team === 'ally') { t.allyKills++; st.kills++; }
      else if (team === 'enemy') { t.enemyKills++; }
      else return;
      if (t.allyKills >= t.target || t.enemyKills >= t.target) {
        this.end(ctx, team, '达成 ' + t.target + ' 杀');
      }
    },

    /* ------------------------------ 结算 ------------------------------ */
    end: function (ctx, winner, reason) {
      var st = ctx.state;
      var t = st.tdm;
      if (!t || t.over) return; // 防止同一帧重复结算
      t.over = true;
      t.winner = winner;
      t.reason = reason;
      st.phase = 'end';
      ctx.bus.emit('tdm:end', {
        winner: winner,
        reason: reason,
        allyKills: t.allyKills,
        enemyKills: t.enemyKills
      });
    },

    /* ------------------------------ 收尾 ------------------------------ */
    stop: function (ctx) {
      var st = ctx.state;
      st.mode = 'training';
      st.tdm = null;
      st.phase = 'buy';
      st.phaseT = CFG.round.buyTime;
      // 保留 Loadout 确认态：同一会话里再进 3v3 直接用上次的装配
      // （玩家想改装配按 B 重开面板）
    }
  };

  CQB.TDM = TDM;
})(window.CQB);

/* ===== 模块：js/07c-loadout.js ===== */
/* =========================================================================
 * 07c-loadout.js — 3v3 装备选择系统（进局前选主/副武器 + 装备，无商店经济）
 * -------------------------------------------------------------------------
 * 解决 v0.6 的 3v3 Bug：TDM / 联机 3v3 关闭了商店（07-economy.toggleShop 直接
 * 拦截），但开局从未给过任何武器，玩家只能拿着一把 classic 小手枪打满全场。
 *
 * 要点：
 *   - 独立 DOM 面板 #cqb-loadout（不复用 #cqb-overlay，避免被 UI.hideOverlay
 *     在模式启动流程末尾抹掉 —— v0.6 流程里的真实坑）
 *   - 全部装备免费，进局挑一次，写入 localStorage 下局沿用；B 键随时重开
 *   - 面板打开期间比赛暂停（TDM 计时 / 联机计时都会让路，见 07b / 09b）
 *   - 面板内 B 确认、H 返回（走 update 钩子，因为 overlay=true 会挡住 handleKeys）
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var CFG = CQB.CFG;
  var LS_KEY = 'cqb_loadout_v08';   /* 键名带版本：老版本的存档结构变了就换键，不做迁移 */

  var LO = {
    /* ---------------- 可选装备表（全部免费） ---------------- */
    PRIMARY: [
      { id: 'vandal',     name: 'VANDAL 突击步枪',    desc: '全自动 · 中远距主力', glyph: '▮' },
      { id: 'spectre',    name: 'SPECTRE 冲锋枪',     desc: '高射速 · 近距离压制', glyph: '▮' },
      { id: 'operator',   name: 'OPERATOR 狙击枪',    desc: '栓动 · 上半身一枪死', glyph: '▬' },
      { id: 'autosniper', name: 'AUTO-SNIPER 连发狙', desc: '连发 · 容错率更高',   glyph: '▬' },
      { id: 'dmr',        name: 'DMR 精确射手',       desc: '半自动 · 中远距点射', glyph: '▬' },
      { id: 'shotgun',    name: 'SHOTGUN 霰弹枪',     desc: '极近距 · 单发秒杀',   glyph: '▰' },
      { id: 'lmg',        name: 'LMG 轻机枪',         desc: '100 发 · 持续压制',   glyph: '▮' }
    ],
    SECONDARY: [
      { id: 'ghost',   name: 'GHOST 消音手枪',   desc: '消音 · 高伤 · 半自动', glyph: '▪' },
      { id: 'classic', name: 'CLASSIC 制式手枪', desc: '免费基础配枪',         glyph: '▪' }
    ],
    EQUIP: [
      { id: 'armor_light', name: '轻型护甲', desc: '+25 护甲 · 吸 1 发步枪', tag: 'armor' },
      { id: 'armor_heavy', name: '重型护甲', desc: '+50 护甲 · 拉满上限',   tag: 'armor' },
      { id: 'smoke',       name: '烟雾弹',   desc: '遮挡视线与声纹判定',    tag: 'tac' },
      { id: 'flash',       name: '闪光弹',   desc: '短时致盲敌人',          tag: 'tac' },
      { id: 'breach',      name: '破门锤',   desc: '快速破障',              tag: 'tac' }
    ],

    /* ---------------- 运行时状态 ---------------- */
    open: false,
    confirmed: false,
    el: null,
    pick: null,

    /* ---------------- 存档 ---------------- */
    load: function () {
      var d = { primary: 'vandal', secondary: 'classic', equip: ['armor_light'] };
      try {
        var raw = localStorage.getItem(LS_KEY);
        if (raw) {
          var p = JSON.parse(raw);
          if (p && p.primary) {
            d.primary = p.primary;
            d.secondary = p.secondary || 'classic';
            d.equip = Array.isArray(p.equip) ? p.equip : [];
          }
        }
      } catch (e) {}
      /* 存档里的枪可能已从配置表移除 → 回落到安全值，否则 apply() 静默失效 */
      if (!CFG.weapons[d.primary]) d.primary = 'vandal';
      if (!CFG.weapons[d.secondary]) d.secondary = 'classic';
      this.pick = d;
      return d;
    },
    save: function () {
      try { localStorage.setItem(LS_KEY, JSON.stringify(this.pick)); } catch (e) {}
    },

    /* ---------------- 生命周期 ---------------- */
    init: function (dt, ctx) {
      this.load();
      var self = this;
      /* 延后一拍再开面板：模式启动函数（startTDM / startNet3v3）在 emit 之后
         还会依次 hideOverlay / state.overlay=false / requestLock，
         同步开面板会被这些收尾动作冲掉。 */
      ctx.bus.on('tdm:start', function () { setTimeout(function () { self.maybeOpen(ctx); }, 0); });
      ctx.bus.on('net3v3:start', function () { setTimeout(function () { self.maybeOpen(ctx); }, 0); });
    },

    /* 面板内按键：overlay=true 会挡住 08-main 的 handleKeys，所以在 update 里自己处理 */
    update: function (dt, ctx) {
      if (!this.open) return;
      if (ctx.time < (this.ignoreUntil || 0)) return;
      var K = CQB.Keys;
      if (!K || !K.pressed) return;
      if (K.pressed(ctx.input, 'shop')) this.confirm(ctx);
      else if (K.pressed(ctx.input, 'help')) this.closePanel(ctx);
    },

    /* 未确认过就弹面板；确认过就直接套用 */
    maybeOpen: function (ctx) {
      if (this.confirmed) { this.apply(ctx); return; }
      this.openPanel(ctx);
    },

    /* ---------------- 应用装备到玩家状态 ---------------- */
    apply: function (ctx) {
      var st = ctx.state, p = this.pick;
      if (!p || !p.primary) return;
      var W = CFG.weapons[p.primary];
      if (!W) return;

      st.weapon = p.primary;
      st.mag = W.mag;
      st.reserve = W.reserve;
      st.reloading = 0;
      st.owned = st.owned || {};
      st.owned[p.primary] = true;
      st.secondary = p.secondary || 'classic';
      st.owned[st.secondary] = true;
      st.loadout = { primary: p.primary, secondary: st.secondary, equip: (p.equip || []).slice() };

      /* 护甲：轻型 25 / 重型 50，互斥取高者；取 max 避免复活时白送满甲 */
      var armor = 0;
      for (var i = 0; i < st.loadout.equip.length; i++) {
        var e = st.loadout.equip[i];
        if (e === 'armor_light') armor = Math.max(armor, 25);
        else if (e === 'armor_heavy') armor = Math.max(armor, 50);
      }
      st.armor = Math.max(st.armor || 0, armor);

      /* 战术装备数量跟着装备表走（烟雾 / 闪光 / 破门锤各 1，没选就是 0） */
      if (CQB.Throwables) CQB.Throwables.give(ctx, st.loadout.equip);

      if (CQB.Combat && CQB.Combat.equip) CQB.Combat.equip(ctx, p.primary);
      else if (CQB.ViewModel && CQB.ViewModel.equip) CQB.ViewModel.equip(ctx, p.primary);

      this.confirmed = true;
    },

    /* ---------------- 面板 ---------------- */
    ensureEl: function () {
      if (this.el && this.el.parentNode) return this.el;
      var host = document.getElementById('cqb-ui');
      var el = document.getElementById('cqb-loadout');
      if (!el) {
        el = document.createElement('div');
        el.id = 'cqb-loadout';
        el.className = 'hide cqb-light';
        (host || document.body).appendChild(el);
      }
      /* 挂到 body 时补字体，避免 #cqb-ui 的 font:inherit 规则失效导致走形 */
      if (!host) el.style.fontFamily = '-apple-system,"Segoe UI","Microsoft YaHei",sans-serif';
      this.el = el;
      return el;
    },

    openPanel: function (ctx) {
      /* 设置面板永远优先，先收起来 */
      if (CQB.Settings && ctx.state.settingsOpen) {
        CQB.Settings.cancel();
        ctx.state.settingsOpen = false;
      }
      if (CQB.UI && CQB.UI.el && CQB.UI.el['cqb-settings']) CQB.UI.el['cqb-settings'].classList.add('hide');

      this.load();
      this.open = true;
      /* 吞掉「开面板」这一帧的 B：主循环顺序是 handleKeys → 各系统 update，
         不屏蔽的话 B 会在同一帧里既开面板又立刻确认（面板一闪而过） */
      this.ignoreUntil = (ctx.time || 0) + 0.12;
      ctx.state.overlay = true;
      var el = this.ensureEl();
      el.innerHTML = this.render();
      el.classList.remove('hide');
      this.bind(el, ctx);
      try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
    },

    closePanel: function (ctx, relock) {
      this.open = false;
      if (this.el) this.el.classList.add('hide');
      if (ctx) {
        ctx.state.overlay = false;
        if (relock !== false && CQB.Player && CQB.Player.requestLock) CQB.Player.requestLock(ctx);
      }
    },

    /* 只切 class，不重建 DOM —— 否则面板滚动位置会被重置 */
    bind: function (el, ctx) {
      var self = this;
      Array.prototype.forEach.call(el.querySelectorAll('[data-cat]'), function (b) {
        b.onclick = function () {
          self.select(b.getAttribute('data-cat'), b.getAttribute('data-id'));
          self.paint(el);
        };
      });
      var ok = el.querySelector('.lo-confirm');
      if (ok) ok.onclick = function () { self.confirm(ctx); };
      var no = el.querySelector('.lo-cancel');
      if (no) no.onclick = function () { self.closePanel(ctx); };
    },

    paint: function (el) {
      var p = this.pick;
      Array.prototype.forEach.call(el.querySelectorAll('[data-cat]'), function (n) {
        var cat = n.getAttribute('data-cat'), id = n.getAttribute('data-id');
        var on = (cat === 'equip') ? (p.equip || []).indexOf(id) >= 0 : (p[cat] === id);
        n.classList.toggle('on', on);
      });
      var cur = el.querySelector('.lo-cur');
      if (cur) {
        var wp = CFG.weapons[p.primary], ws = CFG.weapons[p.secondary];
        cur.textContent = (wp ? wp.name : p.primary) + ' + ' + (ws ? ws.name : p.secondary);
      }
    },

    select: function (cat, id) {
      var p = this.pick;
      if (cat === 'primary') p.primary = id;
      else if (cat === 'secondary') p.secondary = id;
      else if (cat === 'equip') {
        var item = null, i;
        for (i = 0; i < this.EQUIP.length; i++) if (this.EQUIP[i].id === id) item = this.EQUIP[i];
        if (!item) return;
        p.equip = p.equip || [];
        var idx = p.equip.indexOf(id);
        if (item.tag === 'armor') {
          /* 护甲二选一：先清掉所有护甲再放（已选则点一下取消） */
          p.equip = p.equip.filter(function (e) { return e !== 'armor_light' && e !== 'armor_heavy'; });
          if (idx < 0) p.equip.push(id);
        } else {
          if (idx >= 0) p.equip.splice(idx, 1);
          else {
            var tac = p.equip.filter(function (e) { return e === 'smoke' || e === 'flash' || e === 'breach'; });
            if (tac.length < 2) p.equip.push(id);
            else if (CQB.UI && CQB.UI.toast) CQB.UI.toast('战术装备最多带 2 个', 1.4);
          }
        }
      }
      this.save();
    },

    confirm: function (ctx) {
      this.save();
      this.apply(ctx);
      this.closePanel(ctx);
      var W = CFG.weapons[this.pick.primary];
      if (CQB.UI && CQB.UI.toast) {
        CQB.UI.toast('装备已就绪：' + (W ? W.name : this.pick.primary) +
          ' · 护甲 ' + ctx.state.armor + ' · 按 1/2 切换主副武器', 2.6);
      }
    },

    /* B 键在 3v3 下改为重开本面板 */
    reopen: function (ctx) { this.openPanel(ctx); },

    render: function () {
      var p = this.pick;
      function cards(cat, list) {
        var h = '';
        for (var i = 0; i < list.length; i++) {
          var it = list[i];
          var on = (cat === 'equip') ? (p.equip || []).indexOf(it.id) >= 0 : (p[cat] === it.id);
          h += '<button class="lo-card' + (on ? ' on' : '') + '" data-cat="' + cat + '" data-id="' + it.id + '">' +
               '<span class="lo-glyph">' + (it.glyph || '◆') + '</span>' +
               '<span class="lo-name">' + it.name + '</span>' +
               '<span class="lo-desc">' + it.desc + '</span></button>';
        }
        return h;
      }
      var K = CQB.Keys, k = function (a) { return K ? K.kbd(a) : a; };
      var wp = CFG.weapons[p.primary], ws = CFG.weapons[p.secondary];
      return '<div class="lo-box">' +
        '<h1>3v3 装备</h1>' +
        '<p class="lo-sub">本模式没有商店 —— 全部武器免费，进局前挑一次，下局自动沿用。确认后按 1 切主武器、2 切副武器。</p>' +
        '<div class="lo-cols">' +
          '<div class="lo-col"><h2>主武器</h2><div class="lo-grid">' + cards('primary', this.PRIMARY) + '</div></div>' +
          '<div class="lo-col">' +
            '<h2>副武器</h2><div class="lo-grid tight">' + cards('secondary', this.SECONDARY) + '</div>' +
            '<h2>装备 <span class="lo-hint">护甲二选一 · 战术最多 2</span></h2>' +
            '<div class="lo-grid tight">' + cards('equip', this.EQUIP) + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="lo-foot">' +
          '<span class="lo-cur">' + (wp ? wp.name : p.primary) + ' + ' + (ws ? ws.name : p.secondary) + '</span>' +
          '<button class="lo-cancel btn">返回 [' + k('help') + ']</button>' +
          '<button class="lo-confirm btn primary">确认出战 [' + k('shop') + ']</button>' +
        '</div></div>';
    }
  };

  CQB.Loadout = LO;
})(window.CQB);

/* ===== 模块：js/09-net.js ===== */
/* =========================================================================
 * 09-net.js — ROOM CQB · 1v1 单挑联机客户端（ES5，零外部资源）
 * -------------------------------------------------------------------------
 * 挂到 window.CQB.Net1v1。房主跑 cqb-server.js（纯中转 + 计分权威），
 * 浏览器通过 WebSocket 通信。两个客户端各自对自己权威（自己移动 / 开火
 * 本地结算），服务端把 A 的 pose 转给 B、B 的转给 A；命中 hit 直接转发
 * 给对方，由对方本地 CQB.Combat.damagePlayer 结算。
 *
 * 与战斗模块的接口（按契约，由 05-combat.js 实现）：
 *   - CQB.Combat.fire 的 netplayer 分支：命中远端化身时调用
 *       CQB.Net1v1.localHit(ctx, target, part, dmg)
 *   - 收到对方 hit 时本模块调用
 *       CQB.Combat.damagePlayer(ctx, dmg, part, 'enemy')   // 仅 1v1：减 hp + emit damage:taken + hp≤0 时 emit player:down
 *   - 本地玩家 hp≤0 时监听 bus 'player:down' 处理死亡 / 3s 后复活 / 发 death
 *
 * 地图接口（由 03c-dock.js 实现）：CQB.Dock.build(ctx) 切到装卸货场地图，
 * 并提供 ctx.map.spawnAtk（单点）/ ctx.map.spawnDef（数组）。
 *
 * 出生：房主(A) 本地出生在 spawnAtk、远端在 spawnDef；客(B) 镜像。
 * 所有逻辑门控在 st.mode === 'duel'，绝不影响训练 / 3v3 团队战。
 * ========================================================================= */
(function (CQB) {
  'use strict';

  /* ---------------- 规则常量（与服务端一致） ---------------- */
  var DUEL_KILLS = 15;     // 先到 15 杀
  var DUEL_TIME  = 300;    // 单局时长（秒）
  var POSE_MS    = 66;     // 位姿上报间隔（≈15Hz）
  var RESPAWN_T  = 3.0;    // 倒地后复活时间（秒）

  /* ---------------- 本地设置 ---------------- */
  function lsGet(k, d){ try { var v = localStorage.getItem(k); return v === null ? d : v; } catch(e){ return d; } }
  function lsSet(k, v){ try { localStorage.setItem(k, v); } catch(e){} }
  function cleanRoom(s){ return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); }
  function r2(v){ return Math.round(v * 100) / 100; }
  function clamp(v, a, b){ return v < a ? a : (v > b ? b : v); }
  function escA(s){ return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  function loadPrefs(){
    Net.room = cleanRoom(lsGet('cqb1v1_room', ''));
    Net.name = (lsGet('cqb1v1_name', '') || 'Player').slice(0, 12);
    Net.host = lsGet('cqb1v1_host', '') || '';   // 空 = 同站点部署（用 location.host）
  }
  function savePrefs(){
    if (Net.room) lsSet('cqb1v1_room', Net.room);
    if (Net.name) lsSet('cqb1v1_name', Net.name);
    lsSet('cqb1v1_host', Net.host || '');
  }

  /* 服务端地址：优先 localStorage 存的地址（像 VR OI 的 relay 思路），
     否则用 location.host（同站点部署时）。mode: 'duel' | 'tdm3'（V0.6）。 */
  function wsUrl(room){
    var base;
    if (Net.host) base = Net.host.replace(/^http/i, 'ws').replace(/\/+$/, '');
    else base = (location.protocol === 'https:' ? 'wss://' : 'ws://') + (location.host || 'localhost');
    return base + '/ws?room=' + encodeURIComponent(room) + '&mode=' + (Net.mode || 'duel');
  }

  /* 远端化身：Babylon 人形 + kinematicPositionBased 胶囊 collider，
     meta={kind:'netplayer', ref} 供本地射线命中后做 bodyPart 判定。 */
  function buildRemote(ctx, x, z, yaw){
    var R = ctx.RAPIER, U = CQB.Util;
    var root = new BABYLON.TransformNode('cqb-net-remote', ctx.scene);
    root.position.set(x, 0, z);
    root.rotation.y = yaw;

    var matEnemy  = U.mat(ctx, '#c0392b');           // 敌方红
    var matSkin   = U.mat(ctx, '#e7c39c');
    var matLimb   = U.mat(ctx, '#cfd6da');

    var body = BABYLON.MeshBuilder.CreateBox('cqb-net-body', { width: 0.56, height: 0.95, depth: 0.34 }, ctx.scene);
    body.position.y = 0.95; body.parent = root; body.isPickable = false; body.material = matEnemy;
    var head = BABYLON.MeshBuilder.CreateBox('cqb-net-head', { width: 0.3, height: 0.3, depth: 0.3 }, ctx.scene);
    head.position.y = 1.58; head.parent = root; head.isPickable = false; head.material = matSkin;
    var armL = BABYLON.MeshBuilder.CreateBox('cqb-net-armL', { width: 0.16, height: 0.7, depth: 0.16 }, ctx.scene);
    armL.position.set(-0.36, 1.1, 0); armL.parent = root; armL.isPickable = false; armL.material = matLimb;
    var armR = BABYLON.MeshBuilder.CreateBox('cqb-net-armR', { width: 0.16, height: 0.7, depth: 0.16 }, ctx.scene);
    armR.position.set(0.36, 1.1, 0); armR.parent = root; armR.isPickable = false; armR.material = matLimb;
    var legL = BABYLON.MeshBuilder.CreateBox('cqb-net-legL', { width: 0.2, height: 0.85, depth: 0.2 }, ctx.scene);
    legL.position.set(-0.15, 0.42, 0); legL.parent = root; legL.isPickable = false; legL.material = matLimb;
    var legR = BABYLON.MeshBuilder.CreateBox('cqb-net-legR', { width: 0.2, height: 0.85, depth: 0.2 }, ctx.scene);
    legR.position.set(0.15, 0.42, 0); legR.parent = root; legR.isPickable = false; legR.material = matLimb;

    /* 胶囊 collider：与本地玩家同尺寸（capsule(halfHeight=0.55, radius=0.32)） */
    var rb = ctx.world.createRigidBody(
      R.RigidBodyDesc.kinematicPositionBased().setTranslation(x, CQB.CFG.player.bodyCenter, z)
    );
    var col = ctx.world.createCollider(
      R.ColliderDesc.capsule(CQB.CFG.player.halfHeight, CQB.CFG.player.radius), rb
    );
    var ref = { footY: 0, yaw: yaw, pos: { x: x, z: z }, dead: false };
    CQB.Physics.register(ctx, col, { kind: 'netplayer', tag: 'netplayer', body: rb, mesh: body, ref: ref });

    return {
      root: root, body: body, head: head, armL: armL, armR: armR, legL: legL, legR: legR,
      rb: rb, col: col, ref: ref,
      id: 0, name: 'Foe',
      tx: x, tz: z, tyaw: yaw,           // 插值目标
      dead: false, deadT: 0, visible: true
    };
  }

  function disposeRemote(ctx, r){
    if (!r) return;
    if (r.rb) CQB.Physics.removeBody(ctx, r.rb);
    if (r.root && r.root.dispose) r.root.dispose(false, false);
  }

  /* 把本地玩家放到指定出生点（绕过 Player.reset 的 spawnAtk 默认） */
  function placeLocal(ctx, sp, faceX, faceZ){
    var P = CQB.Player;
    P.pos.x = sp.x; P.pos.y = CQB.CFG.player.bodyCenter; P.pos.z = sp.z;
    P.body.setTranslation({ x: sp.x, y: CQB.CFG.player.bodyCenter, z: sp.z }, true);
    P.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    if (faceX !== undefined){
      P.yaw = Math.atan2(faceX - sp.x, faceZ - sp.z);
    }
    P.syncCamera(ctx, 0);
  }

  /* ---------------- HUD ---------------- */
  function ensureHud(){
    var el = document.getElementById('cqb1v1-hud');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'cqb1v1-hud';
    el.style.cssText = 'position:fixed;top:8px;left:50%;transform:translateX(-50%);' +
      'z-index:60;font:12px/1.5 Consolas,Menlo,monospace;color:#dfe9f2;' +
      'background:rgba(10,16,22,0.78);border:1px solid #2a3a48;border-radius:8px;' +
      'padding:6px 12px;pointer-events:none;text-align:center;max-width:90vw;' +
      'box-shadow:0 2px 10px rgba(0,0,0,.4);letter-spacing:.3px;';
    var banner = document.createElement('div');
    banner.id = 'cqb1v1-banner';
    banner.style.cssText = 'position:fixed;top:38%;left:50%;transform:translate(-50%,-50%);' +
      'z-index:70;font:600 22px/1.4 Consolas,Menlo,monospace;color:#fff;' +
      'background:rgba(8,12,18,.82);border:1px solid #33485a;border-radius:12px;' +
      'padding:18px 28px;pointer-events:none;text-align:center;display:none;' +
      'text-shadow:0 2px 8px #000;';
    (document.getElementById('cqb-ui') || document.body).appendChild(el);
    (document.getElementById('cqb-ui') || document.body).appendChild(banner);
    return el;
  }
  function hud(){ return document.getElementById('cqb1v1-hud'); }
  function banner(){ return document.getElementById('cqb1v1-banner'); }

  /* ---------------- 模块状态 ---------------- */
  var Net = {
    ws: null, room: '', id: 0, role: 'guest', name: 'Player', host: '',
    mode: 'duel',
    on: false, active: false, ended: false,
    ctx: null, remote: null,
    poseAt: 0, shotAt: 0, startTime: 0,
    killsA: 0, killsB: 0,
    localDown: false, downT: 0, respawnAt: 0,
    _onDown: null, _onFire: null
  };
  CQB.Net1v1 = Net;

  /* ---------------- 连接 ---------------- */
  function connect(role){
    disconnect();
    if (!Net.room) Net.room = genCode();
    Net.role = role;
    var url = wsUrl(Net.room);
    status('正在连接 ' + url + ' …');
    var ws;
    try { ws = new WebSocket(url); } catch(e){ status('连接失败：' + (e && e.message ? e.message : e)); return; }
    Net.ws = ws;
    ws.onopen = function () {
      Net.on = true;
      Net.ws.send(JSON.stringify({ t: 'hello', name: Net.name }));
    };
    ws.onmessage = function (ev) {
      var m = null; try { m = JSON.parse(ev.data); } catch(e){ return; }
      onMsg(m);
    };
    ws.onclose = function () {
      if (Net.ws !== ws) return;
      Net.on = false; Net.ws = null;
      if (!Net.ended){
        if (Net.active) status('连接已断开 —— 单机模式');
        else status('连不上联机服务端 —— 需先运行 server/cqb-server.js（host-1v1.bat）');
      }
    };
    ws.onerror = function () {};
  }

  function disconnect(){
    if (!Net.ws) return;
    var ws = Net.ws; Net.ws = null; Net.on = false;
    try { ws.close(); } catch(e){}
  }

  function send(o){
    if (!Net.ws || Net.ws.readyState !== 1) return;
    try { Net.ws.send(JSON.stringify(o)); } catch(e){}
  }

  function genCode(){
    var A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = '';
    for (var i = 0; i < 4; i++) s += A[(Math.random() * A.length) | 0];
    return s;
  }

  function status(text){
    var el = hud(); if (!el) return;
    el.textContent = text;
  }

  /* ---------------- 消息分发 ---------------- */
  function onMsg(m){
    if (!m || !m.t) return;
    switch (m.t){
      case 'welcome':
        Net.id = m.id | 0; Net.role = m.role; Net.on = true;
        Net.killsA = m.killsA | 0; Net.killsB = m.killsB | 0;
        savePrefs();
        status('房间 ' + m.room + ' · ' + (m.role === 'host' ? '房主 A' : '客 B') +
               ' · 你:' + Net.name + ' · 等待对手…');
        break;
      case 'join':
        onJoin(m.player);
        break;
      case 'leave':
        status('对手离场 —— 本局结束');
        break;
      case 'pose': {
        var r = Net.remote;
        if (r && !r.dead){
          r.tx = m.x; r.tz = m.z; r.tyaw = m.yaw;
          r.ref.pos.x = m.x; r.ref.pos.z = m.z; r.ref.yaw = m.yaw;
        }
        break;
      }
      case 'hit':
        /* 对方打中我：本地结算（减 hp + 受击特效由 Combat 处理） */
        if (CQB.Combat && CQB.Combat.damagePlayer){
          CQB.Combat.damagePlayer(Net.ctx, numSafe(m.dmg), m.part || 'chest', 'enemy');
        }
        break;
      case 'death':
        /* 对方倒下：标记远端化身倒地，3s 后由对方复活（poses 恢复） */
        if (Net.remote){
          Net.remote.dead = true; Net.remote.deadT = RESPAWN_T;
          Net.remote.root.rotation.x = -Math.PI / 2 * 0.85;   // 歪倒姿态
        }
        break;
      case 'score':
        Net.killsA = m.killsA | 0; Net.killsB = m.killsB | 0;
        break;
      case 'shot':
        /* 对方开枪：远端枪声（带位置）→ 声纹条自动捕获 */
        if (Net.remote && CQB.Audio && CQB.Audio.play && !Net.remote.dead){
          CQB.Audio.play('botgun', { pos: { x: Net.remote.ref.pos.x, z: Net.remote.ref.pos.z }, team: 'enemy' });
        }
        break;
      case 'msg':
        if (CQB.UI && CQB.UI.toast) CQB.UI.toast((m.name || '对手') + '：' + m.text, 2.0);
        break;
      case 'end':
        onEnd(m);
        break;
    }
  }

  function numSafe(v){ var n = Number(v); return isFinite(n) ? Math.max(0, n) : 0; }

  function onJoin(p){
    if (!p) return;
    if (!Net.remote){
      var ctx = Net.ctx;
      var mySpawn = (Net.role === 'host') ? ctx.map.spawnAtk : (ctx.map.spawnDef && ctx.map.spawnDef[0]);
      var foeSpawn = (Net.role === 'host')
        ? (ctx.map.spawnDef && ctx.map.spawnDef[0])
        : ctx.map.spawnAtk;
      if (!foeSpawn) foeSpawn = { x: 5, y: 0.9, z: 5 };
      var yaw = Math.atan2(mySpawn.x - foeSpawn.x, mySpawn.z - foeSpawn.z);
      Net.remote = buildRemote(ctx, foeSpawn.x, foeSpawn.z, yaw);
    }
    Net.remote.id = p.id | 0;
    Net.remote.name = p.name || 'Foe';
    Net.remote.root.setEnabled(true);
    Net.remote.dead = false; Net.remote.root.rotation.x = 0;
    Net.startTime = performance.now();   // 满员，计时开始
    status('房间 ' + Net.room + ' · 对手 ' + Net.remote.name + ' 已加入 —— 开打！');
    if (CQB.UI && CQB.UI.toast) CQB.UI.toast('对手 ' + Net.remote.name + ' 加入了 1v1 单挑！', 2.4);
  }

  function onEnd(m){
    Net.ended = true;
    var me = Net.id === 1 ? 'A' : 'B';
    var win = (m.winner === me) ? '你赢了！' : (m.winner === 'draw' ? '平局' : '你输了');
    var reason = m.reason === 'kills' ? '击杀数达标' :
                 m.reason === 'time' ? '时间到' :
                 m.reason === 'leave' ? '对手离开' :
                 m.reason === 'kick' ? (m.why || '被请出') : '对局结束';
    var txt = win + '\n' + reason + '\n比分 ' + Net.killsA + ' : ' + Net.killsB;
    var b = banner();
    if (b){
      b.style.display = 'block';
      b.textContent = txt;
    }
    if (CQB.UI && CQB.UI.toast) CQB.UI.toast(txt.replace(/\n/g, ' · '), 4);
    if (Net.ctx && Net.ctx.bus) Net.ctx.bus.emit('duel:end', { winner: m.winner, reason: m.reason, score: [Net.killsA, Net.killsB] });
    Net.active = false;
    if (Net.remote && Net.ctx) disposeRemote(Net.ctx, Net.remote);
    Net.remote = null;
    try { if (document.exitPointerLock) document.exitPointerLock(); } catch (e) {}
    setTimeout(function () {
      try { if (CQB.UI && CQB.UI.startScreen) CQB.UI.startScreen(CQB.ctx); } catch (e) {}
    }, 4500);
    disconnect();
  }

  /* ---------------- 公共 API ---------------- */
  /* 房主：创建房间并连接（role=host / A） */
  Net.createRoom = function (name, host) {
    loadPrefs();
    if (name) Net.name = String(name).slice(0, 12);
    if (host !== undefined) Net.host = host;
    if (!Net.room) Net.room = genCode();
    connect('host');
    return Net.room;
  };
  /* 客人：加入指定房间（role=guest / B） */
  Net.join = function (room, name, host) {
    Net.room = cleanRoom(room);
    if (name) Net.name = String(name).slice(0, 12);
    if (host !== undefined) Net.host = host;
    loadPrefs();
    connect('guest');
  };

  /* 主流程在 mode==='duel' 时调用：切地图、重置玩家、生成远端化身 */
  Net.start = function (ctx, role) {
    Net.ctx = ctx;
    if (role) Net.role = role;
    Net.active = true;
    Net.ended = false;
    Net.localDown = false;
    Net.killsA = 0; Net.killsB = 0;
    Net.startTime = performance.now();

    if (CQB.Dock && CQB.Dock.build) CQB.Dock.build(ctx);   // 切到装卸货场地图
    CQB.Player.reset(ctx);                                // 本地玩家按 spawnAtk 出生

    /* 房主(A) 出生在 spawnAtk，客(B) 出生在 spawnDef，确保两人分处两端 */
    var mySpawn = (Net.role === 'host') ? ctx.map.spawnAtk
                : (ctx.map.spawnDef && ctx.map.spawnDef[0]);
    var foeSpawn = (Net.role === 'host')
      ? (ctx.map.spawnDef && ctx.map.spawnDef[0])
      : ctx.map.spawnAtk;
    if (mySpawn) placeLocal(ctx, mySpawn, foeSpawn ? foeSpawn.x : mySpawn.x, foeSpawn ? foeSpawn.z : mySpawn.z);

    /* 远端化身：先建在对方出生点（对方进场后显示） */
    if (!Net.remote && foeSpawn){
      var yaw = Math.atan2(mySpawn ? mySpawn.x - foeSpawn.x : 0, mySpawn ? mySpawn.z - foeSpawn.z : 1);
      Net.remote = buildRemote(ctx, foeSpawn.x, foeSpawn.z, yaw);
      Net.remote.root.setEnabled(false);
    }

    ctx.state.phase = 'live';

    /* 监听本地玩家死亡，处理复活 + 上报 death */
    Net._onDown = function () {
      if (!Net.active) return;
      if (Net.localDown) return;
      Net.localDown = true;
      Net.respawnAt = performance.now() + RESPAWN_T * 1000;
      send({ t: 'death' });                       // 通知服务端：对方记 1 杀
      if (CQB.UI && CQB.UI.toast) CQB.UI.toast('你被击倒，' + RESPAWN_T + ' 秒后复活', 2.5, 1);
    };
    ctx.bus.on('player:down', Net._onDown);

    /* 本地开火 → 声播（10Hz 节流），对手播放远端枪声 + 声纹事件 */
    Net._onFire = function () {
      var now = performance.now();
      if (now - Net.shotAt < 100) return;
      Net.shotAt = now;
      send({ t: 'shot' });
    };
    ctx.bus.on('weapon:fire', Net._onFire);

    ensureHud();
    status('房间 ' + Net.room + ' · ' + (Net.role === 'host' ? '房主 A' : '客 B') +
           ' · 你:' + Net.name + (Net.on ? '' : ' · 未连接服务端'));
  };

  /* 每帧：位姿上报（15Hz）+ 远端插值 + 死亡/复活计时 + HUD */
  Net.update = function (dt, ctx) {
    if (!Net.active || !Net.ctx) return;
    ctx = ctx || Net.ctx;
    var P = CQB.Player;

    /* 位姿上报（15Hz 节流） */
    if (Net.on){
      var now = performance.now();
      if (now - Net.poseAt > POSE_MS){
        Net.poseAt = now;
        send({
          t: 'pose',
          x: r2(P.pos.x), z: r2(P.pos.z), yaw: r2(P.yaw), pitch: r2(P.pitch),
          vx: r2(P.body.linvel().x), vz: r2(P.body.linvel().z),
          sliding: ctx.state.sliding > 0 ? 1 : 0, ads: P.ads ? 1 : 0
        });
      }
    }

    /* 远端化身指数插值 */
    var r = Net.remote;
    if (r){
      if (r.dead){
        r.deadT -= dt;
        if (r.deadT <= 0){
          r.dead = false; r.root.rotation.x = 0;
          var fs = (Net.role === 'host') ? (ctx.map.spawnDef && ctx.map.spawnDef[0]) : ctx.map.spawnAtk;
          if (fs){ r.root.position.x = fs.x; r.root.position.z = fs.z; r.tx = fs.x; r.tz = fs.z; }
        }
      } else if (r.root.setEnabled && r.root.isEnabled && r.root.isEnabled()){
        var k = 1 - Math.exp(-dt * 12);
        r.root.position.x += (r.tx - r.root.position.x) * k;
        r.root.position.z += (r.tz - r.root.position.z) * k;
        var dy = r.tyaw - r.root.rotation.y;
        while (dy > Math.PI) dy -= Math.PI * 2;
        while (dy < -Math.PI) dy += Math.PI * 2;
        r.root.rotation.y += dy * k;
        r.ref.pos.x = r.root.position.x; r.ref.pos.z = r.root.position.z; r.ref.yaw = r.root.rotation.y;
      }
      /* 同步 kinematic collider（命中检测用） */
      if (r.rb){
        r.rb.setNextKinematicTranslation({ x: r.root.position.x, y: CQB.CFG.player.bodyCenter, z: r.root.position.z });
      }
    }

    /* 本地死亡 → 3s 后满血复活回出生点 */
    if (Net.localDown && performance.now() >= Net.respawnAt){
      Net.localDown = false;
      ctx.state.hp = CQB.CFG.player.hp;
      ctx.state.armor = 0;
      var sp = (Net.role === 'host') ? ctx.map.spawnAtk : (ctx.map.spawnDef && ctx.map.spawnDef[0]);
      if (sp) placeLocal(ctx, sp, r ? r.root.position.x : sp.x, r ? r.root.position.z : sp.z);
      P.dead = false;
      if (CQB.UI && CQB.UI.toast) CQB.UI.toast('已复活', 1.5);
    }

    updateHud(ctx);
  };

  function updateHud(ctx){
    var el = hud(); if (!el || Net.ended) return;
    var me = Net.id === 1 ? Net.killsA : Net.killsB;
    var foe = Net.id === 1 ? Net.killsB : Net.killsA;
    var remain = Math.max(0, DUEL_TIME - (performance.now() - Net.startTime) / 1000);
    var mm = Math.floor(remain / 60), ss = Math.floor(remain % 60);
    var timeStr = (Net.on ? '' : '⚠未连 ') + ('0' + mm).slice(-2) + ':' + ('0' + ss).slice(-2);
    var line = '1v1 ' + Net.room + ' · ' + (Net.role === 'host' ? 'A' : 'B') + ':' + Net.name +
               '  ' + me + ' : ' + foe + '  ' + timeStr;
    if (Net.localDown) line += '  〔你已倒下，复活中…〕';
    else if (Net.remote && !Net.remote.root.isEnabled()) line += '  〔等待对手〕';
    if (el.textContent !== line) el.textContent = line;
  }

  /* 命中闭环：本地 fire 命中远端化身时由 Combat.fire 的 netplayer 分支调用 */
  Net.localHit = function (ctx, target, part, dmg) {
    if (!Net.on || !Net.ws) return;
    send({ t: 'hit', dmg: Math.round(numSafe(dmg)), part: part || 'chest' });
    /* 本地命中反馈（射手侧命中标记） */
    if (ctx && ctx.bus) ctx.bus.emit('hitmarker', { kill: false, head: part === 'head' });
  };

  /* 聊天 */
  Net.msg = function (text) {
    if (text) send({ t: 'msg', text: String(text).slice(0, 80) });
  };

  /* 停止 / 返回：清化身、断 WS、复位 mode */
  Net.stop = function (ctx) {
    ctx = ctx || Net.ctx;
    if (Net._onDown && ctx && ctx.bus) ctx.bus.off('player:down', Net._onDown);
    if (Net._onFire && ctx && ctx.bus) ctx.bus.off('weapon:fire', Net._onFire);
    Net._onDown = null; Net._onFire = null;
    if (Net.remote && ctx) disposeRemote(ctx, Net.remote);
    Net.remote = null;
    disconnect();
    Net.active = false; Net.on = false; Net.localDown = false; Net.ended = false;
    var b = banner(); if (b) b.style.display = 'none';
    var el = hud(); if (el) el.textContent = '';
    if (ctx && ctx.state) ctx.state.mode = ctx.state.mode; // 由主流程复位 mode，这里不动
  };

  /* 联机连接大厅：创建 / 加入房间（昵称 + 服务器地址 + 房间码）。
     V0.6：mode='duel'（1v1 单挑）| 'tdm3'（3v3 联机团队战），仅文案与
     进场入口不同 —— 连接与持久化共用同一套。 */
  Net.connectUI = function (ctx, mode) {
    loadPrefs();
    Net.mode = (mode === 'tdm3') ? 'tdm3' : 'duel';
    var isT3 = Net.mode === 'tdm3';
    var title = isT3 ? '3v3 联机团队战' : '1v1 单挑联机';
    var rule = isT3
      ? '小镇庭院 · 先到 40 杀 / 5 分钟 · 按进房顺序分队。<br>把房间码发给好友，凑齐 3v3 开打（人少也可先玩）。'
      : '装卸货场 · 先到 15 杀 / 5 分钟。<br>一人「创建房间」，另一人填房间码「加入房间」。';
    var goLabel = isT3 ? '进入 3v3' : '进入单挑';
    function goMatch(){ if (isT3 && CQB.startNet3v3) CQB.startNet3v3(ctx); else CQB.startDuel(ctx); }
    var root = (document.getElementById('cqb-ui') || document.body);
    var old = document.getElementById('cqb-net-lobby');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var box = document.createElement('div');
    box.id = 'cqb-net-lobby';
    box.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;' +
      'background:rgba(6,10,15,.72);font-family:Consolas,Menlo,monospace;';
    root.appendChild(box);
    function close(){ if (box.parentNode) box.parentNode.removeChild(box); }
    function inp(){ return 'width:100%;box-sizing:border-box;background:#0c131a;border:1px solid #2c3b49;' +
      'border-radius:8px;color:#e6eef5;padding:8px 10px;font:13px Consolas,monospace;margin-top:3px;outline:none;'; }
    function btn(c){ return 'flex:1;cursor:pointer;border:none;border-radius:8px;color:#fff;' +
      'padding:9px 0;font:13px Consolas,monospace;background:' + c + ';'; }
    function renderA(){
      var p = document.createElement('div');
      p.style.cssText = 'min-width:330px;max-width:92vw;background:rgba(15,22,30,.97);border:1px solid #2a3a48;' +
        'border-radius:14px;padding:22px 24px;color:#e6eef5;box-shadow:0 14px 44px rgba(0,0,0,.55);';
      p.innerHTML =
        '<div style="font-size:18px;font-weight:600;color:#fff">' + title + '</div>' +
        '<div style="font-size:12px;color:#8294a6;margin:6px 0 12px">' + rule + '</div>' +
        '<div style="font-size:12px;color:#9fb0c0;margin-top:8px">你的昵称</div>' +
        '<input id="nl-name" value="' + escA(Net.name || 'Player') + '" maxlength="12" style="' + inp() + '">' +
        '<div style="font-size:12px;color:#9fb0c0;margin-top:8px">服务器地址（留空=同站点自动）</div>' +
        '<input id="nl-host" value="' + escA(Net.host || '') + '" placeholder="ws://IP:8080 或留空" style="' + inp() + '">' +
        '<div style="font-size:12px;color:#9fb0c0;margin-top:8px">房间码（加入时填，创建可留空自动生成）</div>' +
        '<input id="nl-room" value="' + escA(Net.room || '') + '" maxlength="6" placeholder="4 位房间码" style="' + inp() + ';text-transform:uppercase">' +
        '<div style="display:flex;gap:10px;margin-top:16px">' +
          '<button id="nl-create" style="' + btn('#2e7d5b') + '">创建房间</button>' +
          '<button id="nl-join" style="' + btn('#2f6db0') + '">加入房间</button>' +
          '<button id="nl-cancel" style="' + btn('#3a4654') + '">返回</button>' +
        '</div>' +
        '<div id="nl-msg" style="font-size:12px;color:#ffb4b4;margin-top:10px;min-height:16px"></div>';
      box.innerHTML = ''; box.appendChild(p);
      document.getElementById('nl-cancel').onclick = function () { close(); };
      document.getElementById('nl-create').onclick = function () {
        var code = cleanRoom(document.getElementById('nl-room').value) || genCode();
        var name = (document.getElementById('nl-name').value || 'Player').slice(0, 12);
        var host = (document.getElementById('nl-host').value || '').trim();
        Net.name = name; Net.host = host; Net.room = code;
        lsSet('cqb1v1_name', name); lsSet('cqb1v1_host', host); lsSet('cqb1v1_room', code);
        connect('host');
        renderB(code);
      };
      document.getElementById('nl-join').onclick = function () {
        var code = cleanRoom(document.getElementById('nl-room').value);
        if (!code) { document.getElementById('nl-msg').textContent = '请先填写房间码'; return; }
        var name = (document.getElementById('nl-name').value || 'Player').slice(0, 12);
        var host = (document.getElementById('nl-host').value || '').trim();
        Net.name = name; Net.host = host; Net.room = code;
        lsSet('cqb1v1_name', name); lsSet('cqb1v1_host', host); lsSet('cqb1v1_room', code);
        connect('guest');
        goMatch();
        close();
      };
    }
    function renderB(code){
      var p = document.createElement('div');
      p.style.cssText = 'min-width:330px;max-width:92vw;background:rgba(15,22,30,.97);border:1px solid #2a3a48;' +
        'border-radius:14px;padding:22px 24px;color:#e6eef5;box-shadow:0 14px 44px rgba(0,0,0,.55);text-align:center';
      p.innerHTML =
        '<div style="font-size:18px;font-weight:600;color:#fff">房间已创建</div>' +
        '<div style="font-size:12px;color:#8294a6;margin:8px 0 14px">把房间码发给好友，对方选「加入房间」并输入此码。</div>' +
        '<div style="font-size:34px;font-weight:700;letter-spacing:6px;color:#9fe6b0;margin:6px 0">' + escA(code) + '</div>' +
        '<button id="nl-copy" style="' + btn('#3a4654') + ';margin-bottom:10px">复制房间码</button>' +
        '<button id="nl-go" style="' + btn('#2e7d5b') + '">' + goLabel + '</button>' +
        '<button id="nl-back" style="' + btn('#3a4654') + ';margin-top:10px">返回</button>' +
        '<div id="nl-msg" style="font-size:12px;color:#9fe6b0;margin-top:10px;min-height:16px"></div>';
      box.innerHTML = ''; box.appendChild(p);
      document.getElementById('nl-copy').onclick = function () {
        try { if (navigator.clipboard) navigator.clipboard.writeText(code); } catch (e) {}
        document.getElementById('nl-msg').textContent = '已复制：' + code;
      };
      document.getElementById('nl-go').onclick = function () { goMatch(); close(); };
      document.getElementById('nl-back').onclick = function () { disconnect(); renderA(); };
    }
    renderA();
  };

  /* 设置项（供主流程 / UI 调用，localStorage 持久化） */
  Net.setHost = function (host){ Net.host = host || ''; savePrefs(); };
  Net.setName = function (name){ Net.name = String(name || 'Player').slice(0, 12); savePrefs(); };
  Net.setRoom = function (room){ Net.room = cleanRoom(room); savePrefs(); };
  Net.getRoom = function (){ return Net.room; };
  Net.getState = function (){ return { on: Net.on, active: Net.active, room: Net.room, id: Net.id, role: Net.role, killsA: Net.killsA, killsB: Net.killsB, ended: Net.ended }; };

  loadPrefs();
})(window.CQB);


/* ===== 模块：js/09b-net3v3.js ===== */
/* =========================================================================
 * 09b-net3v3.js — ROOM CQB · 联机 3v3 团队战客户端（ES5，零外部资源）
 * -------------------------------------------------------------------------
 * V0.6 新增。挂 window.CQB.Net3v3，与 CQB.Net1v1 共用同一台零依赖服务端
 * （server/cqb-server.js，URL 带 &mode=tdm3）与同一套「各端对自身权威 + 
 * 服务端纯中转计分」模型：
 *   - pose 15Hz 上报 → 服务端转发给房内其他人
 *   - hit {to,dmg,part} → 服务端精准转发给被命中者，由其本地
 *     CQB.Combat.damagePlayer 结算；★友军伤害关闭（本地直接吞掉）
 *   - shot（开火节流 10Hz）→ 服务端广播，他人播放远端枪声 + 声纹事件
 *   - death {by:最后命中者} → 服务端按 by 的队伍 +1 分，先到 40 杀或
 *     300 秒判胜；倒地 3s 后在己方出生位复活
 * 分队：服务端按进房序号 id 奇偶分队（1,3,5→A；2,4,6→B），welcome 带
 * team；队友蓝色 + 头顶名牌，敌人红色无名牌。
 *
 * 与战斗模块的接口：
 *   - Combat.fire 的 netplayer 分支（mode==='duel3'）：调
 *     CQB.Net3v3.localHit(ctx, target, part, dmg)——友军目标直接忽略
 *   - Combat.fire 的 duel3 射线 predicate：用 CQB.Net3v3.isTeammate(ref)
 *     让队友化身不挡子弹
 *   - 收到 hit → CQB.Combat.damagePlayer(ctx, dmg, part, 'enemy')
 * 地图：CQB.Nuketown.build(ctx)（小镇庭院），spawnAtk 单点 + spawnDef 3 点，
 * A 队用 spawnAtk + z 偏移展开 3 个出生位，B 队用 spawnDef[0..2]。
 *
 * v0.7 新增：接入 CQB.Loadout —— 进房/复活前弹出装备面板，确认后直接生效。
 * ========================================================================= */
(function (CQB) {
  'use strict';

  /* ---------------- 规则常量（与服务端一致，welcome 会覆盖） ---------------- */
  var T3_KILLS  = 40;      // 先到 40 杀（队伍）
  var T3_TIME   = 300;     // 单局时长（秒）
  var POSE_MS   = 66;      // 位姿上报间隔（≈15Hz）
  var SHOT_MS   = 100;     // 开火声播节流（10Hz）
  var RESPAWN_T = 3.0;     // 倒地后复活时间（秒）

  /* ---------------- 本地设置（与 1v1 共用 key，同一台服务器） ---------------- */
  function lsGet(k, d){ try { var v = localStorage.getItem(k); return v === null ? d : v; } catch(e){ return d; } }
  function lsSet(k, v){ try { localStorage.setItem(k, v); } catch(e){} }
  function cleanRoom(s){ return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); }
  function r2(v){ return Math.round(v * 100) / 100; }
  function escA(s){ return String(s).replace(/&/g, '&').replace(/"/g, '"').replace(/</g, '<').replace(/>/g, '>'); }
  function numSafe(v){ var n = Number(v); return isFinite(n) ? Math.max(0, n) : 0; }

  /* ---------------- 模块状态 ---------------- */
  var N = {
    ws: null, room: '', id: 0, team: 'A', role: 'guest', name: 'Player', host: '',
    on: false, active: false, ended: false,
    ctx: null, mates: {},                  // id -> 远端化身记录
    target: T3_KILLS,
    poseAt: 0, shotAt: 0, startTime: 0,
    killsA: 0, killsB: 0, myKills: 0,
    localDown: false, respawnAt: 0, lastHitBy: 0,
    _onDown: null, _onFire: null
  };
  CQB.Net3v3 = N;

  function loadPrefs(){
    N.room = cleanRoom(lsGet('cqb1v1_room', ''));
    N.name = (lsGet('cqb1v1_name', '') || 'Player').slice(0, 12);
    N.host = lsGet('cqb1v1_host', '') || '';
  }
  function savePrefs(){
    if (N.room) lsSet('cqb1v1_room', N.room);
    if (N.name) lsSet('cqb1v1_name', N.name);
    lsSet('cqb1v1_host', N.host || '');
  }
  function wsUrl(room){
    var base;
    if (N.host) base = N.host.replace(/^http/i, 'ws').replace(/\/+$/, '');
    else base = (location.protocol === 'https:' ? 'wss://' : 'ws://') + (location.host || 'localhost');
    return base + '/ws?room=' + encodeURIComponent(room) + '&mode=tdm3';
  }

  /* =========================================================
   * WebSocket 连接（复用 Net1v1 的 WsConn 逻辑，这里内联精简版）
   * ========================================================= */
  function connect(role){
    disconnect();
    if (!N.room) N.room = genCode();
    N.role = role;
    var ws;
    try { ws = new WebSocket(wsUrl(N.room)); } catch(e){ status('连接失败：' + (e && e.message ? e.message : e)); return; }
    N.ws = ws;
    ws.onopen = function () {
      N.on = true;
      N.ws.send(JSON.stringify({ t: 'hello', name: N.name }));
    };
    ws.onmessage = function (ev) {
      var m = null; try { m = JSON.parse(ev.data); } catch(e){ return; }
      onMsg(m);
    };
    ws.onclose = function () {
      if (N.ws !== ws) return;
      N.on = false; N.ws = null;
      if (!N.ended && !N.active) status('连不上联机服务端 —— 需先运行 server/host-1v1.bat');
    };
    ws.onerror = function () {};
  }
  function disconnect(){
    if (!N.ws) return;
    var ws = N.ws; N.ws = null; N.on = false;
    try { ws.close(); } catch(e){}
  }
  function send(o){
    if (!N.ws || N.ws.readyState !== 1) return;
    try { N.ws.send(JSON.stringify(o)); } catch(e){}
  }
  function genCode(){
    var A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = '';
    for (var i = 0; i < 4; i++) s += A[(Math.random() * A.length) | 0];
    return s;
  }
  function status(text){
    var el = hud(); if (el) el.textContent = text;
  }

  /* ---------------- HUD ---------------- */
  function ensureHud(){
    var el = document.getElementById('cqb3v3-hud');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'cqb3v3-hud';
    el.style.cssText = 'position:fixed;top:8px;left:50%;transform:translateX(-50%);' +
      'z-index:60;font:12px/1.5 Consolas,Menlo,monospace;color:#dfe9f2;' +
      'background:rgba(10,16,22,0.78);border:1px solid #2a3a48;border-radius:8px;' +
      'padding:6px 12px;pointer-events:none;text-align:center;max-width:90vw;' +
      'box-shadow:0 2px 10px rgba(0,0,0,.4);letter-spacing:.3px;';
    var banner = document.createElement('div');
    banner.id = 'cqb3v3-banner';
    banner.style.cssText = 'position:fixed;top:38%;left:50%;transform:translate(-50%,-50%);' +
      'z-index:70;font:600 22px/1.4 Consolas,Menlo,monospace;color:#fff;' +
      'background:rgba(8,12,18,.82);border:1px solid #33485a;border-radius:12px;' +
      'padding:18px 28px;pointer-events:none;text-align:center;display:none;' +
      'text-shadow:0 2px 8px #000;';
    (document.getElementById('cqb-ui') || document.body).appendChild(el);
    (document.getElementById('cqb-ui') || document.body).appendChild(banner);
    return el;
  }
  function hud(){ return document.getElementById('cqb3v3-hud'); }
  function banner(){ return document.getElementById('cqb3v3-banner'); }

  /* ---------------- 远端化身 ---------------- */
  /* 队友蓝 + 头顶名牌；敌人红。ref 带 team 供命中友军判定。 */
  function buildMate(ctx, p, x, z, yaw){
    var R = ctx.RAPIER, U = CQB.Util;
    var ally = (p.team === N.team);
    var root = new BABYLON.TransformNode('cqb3-mate-' + p.id, ctx.scene);
    root.position.set(x, 0, z);
    root.rotation.y = yaw;

    var matBody = U.mat(ctx, ally ? '#3a7bd5' : '#c0392b');
    var matSkin = U.mat(ctx, '#e7c39c');
    var matLimb = U.mat(ctx, ally ? '#a9c4e0' : '#cfd6da');

    var body = BABYLON.MeshBuilder.CreateBox('cqb3-body-' + p.id, { width: 0.56, height: 0.95, depth: 0.34 }, ctx.scene);
    body.position.y = 0.95; body.parent = root; body.isPickable = false; body.material = matBody;
    var head = BABYLON.MeshBuilder.CreateBox('cqb3-head-' + p.id, { width: 0.3, height: 0.3, depth: 0.3 }, ctx.scene);
    head.position.y = 1.58; head.parent = root; head.isPickable = false; head.material = matSkin;
    var armL = BABYLON.MeshBuilder.CreateBox('cqb3-armL-' + p.id, { width: 0.16, height: 0.7, depth: 0.16 }, ctx.scene);
    armL.position.set(-0.36, 1.1, 0); armL.parent = root; armL.isPickable = false; armL.material = matLimb;
    var armR = BABYLON.MeshBuilder.CreateBox('cqb3-armR-' + p.id, { width: 0.16, height: 0.7, depth: 0.16 }, ctx.scene);
    armR.position.set(0.36, 1.1, 0); armR.parent = root; armR.isPickable = false; armR.material = matLimb;
    var legL = BABYLON.MeshBuilder.CreateBox('cqb3-legL-' + p.id, { width: 0.2, height: 0.85, depth: 0.2 }, ctx.scene);
    legL.position.set(-0.15, 0.42, 0); legL.parent = root; legL.isPickable = false; legL.material = matLimb;
    var legR = BABYLON.MeshBuilder.CreateBox('cqb3-legR-' + p.id, { width: 0.2, height: 0.85, depth: 0.2 }, ctx.scene);
    legR.position.set(0.15, 0.42, 0); legR.parent = root; legR.isPickable = false; legR.material = matLimb;

    /* 队友头顶名牌 */
    var tag = null;
    if (ally){
      var tx = new BABYLON.DynamicTexture('cqb3-tag-' + p.id, { width: 256, height: 64 }, ctx.scene, true);
      var tc = tx.getContext();
      tc.clearRect(0, 0, 256, 64);
      tc.font = 'bold 34px Consolas,monospace';
      tc.textAlign = 'center'; tc.textBaseline = 'middle';
      tc.fillStyle = '#bfe0ff';
      tc.strokeStyle = 'rgba(6,12,18,0.9)'; tc.lineWidth = 6;
      tc.strokeText(p.name || 'Mate', 128, 34);
      tc.fillText(p.name || 'Mate', 128, 34);
      tx.update();
      var tm = new BABYLON.StandardMaterial('cqb3-tm-' + p.id, ctx.scene);
      tm.diffuseTexture = tx; tm.emissiveColor = new BABYLON.Color3(1, 1, 1);
      tm.disableLighting = true; tm.useAlphaFromDiffuseTexture = false;
      tx.hasAlpha = true;
      tag = BABYLON.MeshBuilder.CreatePlane('cqb3-tagp-' + p.id, { width: 1.5, height: 0.38 }, ctx.scene);
      tag.position.y = 2.05; tag.parent = root;
      tag.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL;
      tag.material = tm; tag.isPickable = false;
    }

    var rb = ctx.world.createRigidBody(
      R.RigidBodyDesc.kinematicPositionBased().setTranslation(x, CQB.CFG.player.bodyCenter, z)
    );
    var col = ctx.world.createCollider(
      R.ColliderDesc.capsule(CQB.CFG.player.halfHeight, CQB.CFG.player.radius), rb
    );
    var ref = { footY: 0, yaw: yaw, pos: { x: x, z: z }, dead: false,
                id: p.id | 0, team: p.team, name: p.name || 'Player' };
    CQB.Physics.register(ctx, col, { kind: 'netplayer', tag: 'netplayer', body: rb, mesh: body, ref: ref });

    return {
      root: root, tag: tag, rb: rb, col: col, ref: ref,
      id: p.id | 0, name: p.name || 'Player', team: p.team, ally: ally,
      tx: x, tz: z, tyaw: yaw,
      dead: false, deadT: 0
    };
  }
  function disposeMate(ctx, r){
    if (!r) return;
    if (r.rb) CQB.Physics.removeBody(ctx, r.rb);
    if (r.root && r.root.dispose) r.root.dispose(false, false);
  }

  /* 出生位：slot = ceil(id/2)（1..3）；A 队 spawnAtk + z 偏移，B 队 spawnDef */
  function teamSpawn(ctx, team, slot){
    var m = ctx.map;
    var off = [0, -4, 4][Math.max(0, Math.min(2, (slot || 1) - 1))] || 0;
    if (team === 'A' || !m.spawnDef || !m.spawnDef.length){
      var a = m.spawnAtk || { x: -7.5, z: 0 };
      return { x: a.x, y: a.y || 0.9, z: a.z + off };
    }
    var s = m.spawnDef[Math.min(m.spawnDef.length - 1, (slot || 1) - 1)] || m.spawnDef[0];
    return { x: s.x, y: s.y || 0.9, z: s.z };
  }
  function placeLocal(ctx, sp, faceX, faceZ){
    var P = CQB.Player;
    P.pos.x = sp.x; P.pos.y = CQB.CFG.player.bodyCenter; P.pos.z = sp.z;
    P.body.setTranslation({ x: sp.x, y: CQB.CFG.player.bodyCenter, z: sp.z }, true);
    P.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    if (faceX !== undefined) P.yaw = Math.atan2(faceX - sp.x, faceZ - sp.z);
    P.syncCamera(ctx, 0);
  }

  /* ---------------- 消息分发 ---------------- */
  function onMsg(m){
    if (!m || !m.t) return;
    var ctx = N.ctx;
    switch (m.t){
      case 'welcome':
        N.id = m.id | 0; N.role = m.role; N.team = m.team || ((N.id % 2 === 1) ? 'A' : 'B');
        N.on = true;
        if (m.target) N.target = m.target | 0;
        N.killsA = m.killsA | 0; N.killsB = m.killsB | 0;
        savePrefs();
        status('房间 ' + m.room + ' · ' + N.team + ' 队 · 你:' + N.name + ' · 等待玩家（' + (m.n | 0) + '/' + (m.cap || 6) + '）');
        break;
      case 'join':
        onJoin(m.player);
        break;
      case 'leave': {
        var r0 = N.mates[m.id];
        if (r0){
          if (ctx) disposeMate(ctx, r0);
          delete N.mates[m.id];
        }
        if (CQB.UI && CQB.UI.toast) CQB.UI.toast((r0 && r0.name ? r0.name : '玩家') + ' 离开了对局', 2);
        break;
      }
      case 'pose': {
        var r = N.mates[m.id];
        if (r && !r.dead){
          r.tx = m.x; r.tz = m.z; r.tyaw = m.yaw;
          r.ref.pos.x = m.x; r.ref.pos.z = m.z; r.ref.yaw = m.yaw;
        }
        break;
      }
      case 'hit':
        N.lastHitBy = m.from | 0;
        if (CQB.Combat && CQB.Combat.damagePlayer){
          CQB.Combat.damagePlayer(N.ctx, numSafe(m.dmg), m.part || 'chest', 'enemy');
        }
        break;
      case 'shot': {
        var rs = N.mates[m.from];
        if (rs && CQB.Audio && CQB.Audio.play && !rs.dead){
          CQB.Audio.play('botgun', { pos: { x: rs.ref.pos.x, z: rs.ref.pos.z }, team: rs.ally ? 'ally' : 'enemy' });
        }
        break;
      }
      case 'death': {
        var rd = N.mates[m.id];
        if (rd){
          rd.dead = true; rd.deadT = RESPAWN_T;
          rd.root.rotation.x = -Math.PI / 2 * 0.85;
          if (m.by === N.id){
            N.myKills++;
            if (CQB.UI && CQB.UI.toast) CQB.UI.toast('击杀 ' + rd.name + '！', 1.6);
          }
        }
        break;
      }
      case 'score':
        N.killsA = m.killsA | 0; N.killsB = m.killsB | 0;
        break;
      case 'msg':
        if (CQB.UI && CQB.UI.toast) CQB.UI.toast((m.name || '玩家') + '：' + m.text, 2.0);
        break;
      case 'end':
        onEnd(m);
        break;
    }
  }

  function onJoin(p){
    if (!p || !N.ctx) return;
    var ctx = N.ctx;
    var r = N.mates[p.id];
    if (!r){
      var slot = Math.ceil((p.id | 0) / 2) || 1;
      var sp = teamSpawn(ctx, p.team, slot);
      r = buildMate(ctx, p, sp.x, sp.z, Math.atan2(teamSpawn(ctx, p.team === 'A' ? 'B' : 'A', 1).x - sp.x,
                                                   teamSpawn(ctx, p.team === 'A' ? 'B' : 'A', 1).z - sp.z));
      N.mates[p.id] = r;
    }
    r.root.setEnabled(true);
    r.dead = false; r.root.rotation.x = 0;
  }

  function onEnd(m){
    N.ended = true;
    var win = (m.winner === N.team) ? '你所在的 ' + N.team + ' 队赢了！' :
              (m.winner === 'draw' ? '平局' : N.team + ' 队战败');
    var reason = m.reason === 'kills' ? '击杀数达标' :
                 m.reason === 'time' ? '时间到' :
                 m.reason === 'leave' ? '有人离场' :
                 m.reason === 'kick' ? (m.why || '被请出') : '对局结束';
    var myA = (N.team === 'A');
    var mine = myA ? N.killsA : N.killsB, foe = myA ? N.killsB : N.killsA;
    var txt = win + '\n' + reason + '\n比分 ' + mine + ' : ' + foe +
              ' · 你的击杀 ' + N.myKills;
    var b = banner();
    if (b){ b.style.display = 'block'; b.textContent = txt; }
    if (CQB.UI && CQB.UI.toast) CQB.UI.toast(txt.replace(/\n/g, ' · '), 4);
    if (N.ctx && N.ctx.bus) N.ctx.bus.emit('duel:end', { winner: m.winner, reason: m.reason, score: [N.killsA, N.killsB] });
    N.active = false;
    var ctx = N.ctx;
    for (var k in N.mates) disposeMate(ctx, N.mates[k]);
    N.mates = {};
    try { if (document.exitPointerLock) document.exitPointerLock(); } catch (e) {}
    setTimeout(function () {
      try { if (CQB.UI && CQB.UI.startScreen) CQB.UI.startScreen(CQB.ctx); } catch (e) {}
    }, 4500);
    disconnect();
  }

  /* ---------------- 公共 API ---------------- */
  N.createRoom = function (name, host) {
    loadPrefs();
    if (name) N.name = String(name).slice(0, 12);
    if (host !== undefined) N.host = host;
    if (!N.room) N.room = genCode();
    connect('host');
    return N.room;
  };
  N.join = function (room, name, host) {
    N.room = cleanRoom(room);
    if (name) N.name = String(name).slice(0, 12);
    if (host !== undefined) N.host = host;
    loadPrefs();
    connect('guest');
  };

  /* 主流程在 mode==='duel3' 时调用（connectUI 大厅连接完成后） */
  N.start = function (ctx, role) {
    N.ctx = ctx;
    if (role) N.role = role;
    N.active = true;
    N.ended = false;
    N.localDown = false;
    N.myKills = 0; N.lastHitBy = 0;
    N.killsA = 0; N.killsB = 0;
    N.startTime = performance.now();
    N.pauseAcc = 0; N.pausedAt = 0;

    if (CQB.Nuketown && CQB.Nuketown.build) CQB.Nuketown.build(ctx);
    CQB.Player.reset(ctx);

    /* 本地出生位：slot = ceil(id/2)；未收到 welcome 时先按 1 号位 */
    var slot = Math.ceil(N.id / 2) || 1;
    var sp = teamSpawn(ctx, N.team, slot);
    var foe = teamSpawn(ctx, N.team === 'A' ? 'B' : 'A', 1);
    placeLocal(ctx, sp, foe.x, foe.z);

    ctx.state.phase = 'live';

    /* 保底装配：即使 Loadout 面板尚未确认也能正常开枪 */
    var W0 = CQB.CFG.weapons['vandal'] || CQB.CFG.weapons['classic'];
    ctx.state.weapon = CQB.CFG.weapons['vandal'] ? 'vandal' : 'classic';
    ctx.state.mag = W0.mag; ctx.state.reserve = W0.reserve;
    ctx.state.owned = ctx.state.owned || {};
    ctx.state.owned[ctx.state.weapon] = true;
    ctx.state.owned['classic'] = true;
    if (CQB.Combat && CQB.Combat.equip) CQB.Combat.equip(ctx, ctx.state.weapon);

    /* 广播：由 07c-loadout 延后一拍弹出装备面板 */
    ctx.bus.emit('net3v3:start', {});

    /* 本地死亡 → 上报 death{by} + 3s 后复活 */
    N._onDown = function () {
      if (!N.active || N.localDown) return;
      N.localDown = true;
      N.respawnAt = performance.now() + RESPAWN_T * 1000;
      send({ t: 'death', by: N.lastHitBy });
      if (CQB.UI && CQB.UI.toast) CQB.UI.toast('你被击倒，' + RESPAWN_T + ' 秒后复活', 2.5, 1);
    };
    ctx.bus.on('player:down', N._onDown);

    /* 本地开火 → 声播（节流），他人播放远端枪声 + 声纹 */
    N._onFire = function () {
      var now = performance.now();
      if (now - N.shotAt < SHOT_MS) return;
      N.shotAt = now;
      send({ t: 'shot' });
    };
    ctx.bus.on('weapon:fire', N._onFire);

    ensureHud();
    status('房间 ' + N.room + ' · ' + N.team + ' 队 · 你:' + N.name +
           (N.on ? '' : ' · 未连接服务端'));
  };

  /* 每帧：位姿上报 + 化身插值 / 复活 + 本地复活 + HUD */
  N.update = function (dt, ctx) {
    if (!N.active || !N.ctx) return;
    ctx = ctx || N.ctx;
    var P = CQB.Player;

    /* overlay（装备面板 / 设置 / 帮助）打开时暂停：不报位姿、不推化身、不算比赛时间 */
    if (ctx.state.overlay) {
      if (!N.pausedAt) N.pausedAt = performance.now();
      updateHud(ctx);
      return;
    }
    if (N.pausedAt) {
      N.pauseAcc = (N.pauseAcc || 0) + (performance.now() - N.pausedAt);
      N.pausedAt = 0;
    }

    /* 位姿上报（15Hz） */
    if (N.on){
      var now = performance.now();
      if (now - N.poseAt > POSE_MS){
        N.poseAt = now;
        send({
          t: 'pose',
          x: r2(P.pos.x), z: r2(P.pos.z), yaw: r2(P.yaw), pitch: r2(P.pitch),
          vx: r2(P.body.linvel().x), vz: r2(P.body.linvel().z),
          sliding: ctx.state.sliding > 0 ? 1 : 0, ads: P.ads ? 1 : 0
        });
      }
    }

    /* 远端化身：插值 / 倒地计时 / 复活传送 */
    for (var k in N.mates){
      var r = N.mates[k];
      if (r.dead){
        r.deadT -= dt;
        if (r.deadT <= 0){
          r.dead = false; r.root.rotation.x = 0;
          var sp2 = teamSpawn(ctx, r.team, Math.ceil(r.id / 2) || 1);
          r.root.position.x = sp2.x; r.root.position.z = sp2.z;
          r.tx = sp2.x; r.tz = sp2.z;
        }
      } else {
        var kk = 1 - Math.exp(-dt * 12);
        r.root.position.x += (r.tx - r.root.position.x) * kk;
        r.root.position.z += (r.tz - r.root.position.z) * kk;
        var dy = r.tyaw - r.root.rotation.y;
        while (dy > Math.PI) dy -= Math.PI * 2;
        while (dy < -Math.PI) dy += Math.PI * 2;
        r.root.rotation.y += dy * kk;
        r.ref.pos.x = r.root.position.x; r.ref.pos.z = r.root.position.z; r.ref.yaw = r.root.rotation.y;
      }
      if (r.rb){
        r.rb.setNextKinematicTranslation({ x: r.root.position.x, y: CQB.CFG.player.bodyCenter, z: r.root.position.z });
      }
    }

    /* 本地复活：重新应用 Loadout 装备 */
    if (N.localDown && performance.now() >= N.respawnAt){
      N.localDown = false;
      ctx.state.hp = CQB.CFG.player.hp;
      ctx.state.armor = 0;
      var sp3 = teamSpawn(ctx, N.team, Math.ceil(N.id / 2) || 1);
      placeLocal(ctx, sp3, sp3.x, sp3.z * 2);
      P.dead = false;
      if (CQB.UI && CQB.UI.toast) CQB.UI.toast('已复活', 1.5);
      // 复活时重新应用装备（Loadout 已确认则直接 apply，未确认则弹面板）
      if (CQB.Loadout) {
        CQB.Loadout.apply(ctx);
      }
    }

    updateHud(ctx);
  };

  function updateHud(ctx){
    var el = hud(); if (!el || N.ended) return;
    var myA = (N.team === 'A');
    var mine = myA ? N.killsA : N.killsB, foe = myA ? N.killsB : N.killsA;
    var elapsed = (performance.now() - N.startTime - (N.pauseAcc || 0) - (N.pausedAt ? performance.now() - N.pausedAt : 0)) / 1000;
    var remain = Math.max(0, T3_TIME - elapsed);
    var mm = Math.floor(remain / 60), ss = Math.floor(remain % 60);
    var cnt = 1; for (var k in N.mates) cnt++;
    var line = '3v3 ' + N.room + ' · ' + N.team + ' 队:' + N.name +
               '  ' + mine + ' : ' + foe + ' （先到 ' + N.target + '）' +
               '  ' + ('0' + mm).slice(-2) + ':' + ('0' + ss).slice(-2) +
               '  击杀 ' + N.myKills +
               (N.on ? '  在线 ' + cnt + '/6' : '  ⚠未连服务端');
    if (N.localDown) line += '  〔你已倒下，复活中…〕';
    if (el.textContent !== line) el.textContent = line;
  }

  /* 命中入口（Combat.fire netplayer 分支）：★友军伤害关闭 */
  N.localHit = function (ctx, target, part, dmg) {
    if (!N.on || !N.ws) return;
    if (target && target.team === N.team) return;      // 队友：直接吞掉
    send({ t: 'hit', to: target ? target.id : 0, dmg: Math.round(numSafe(dmg)), part: part || 'chest' });
    if (ctx && ctx.bus) ctx.bus.emit('hitmarker', { kill: false, head: part === 'head' });
  };

  /* 射线 predicate 用：该化身是否我方队友（队友不挡子弹） */
  N.isTeammate = function (ref) {
    return !!(ref && ref.team === N.team);
  };

  /* 小地图用：存活的联机队友位置 */
  N.getMatesForMap = function () {
    var out = [];
    for (var k in N.mates) {
      var r = N.mates[k];
      if (!r.dead) out.push({ x: r.root.position.x, z: r.root.position.z, team: r.team, ally: r.ally, name: r.name });
    }
    return out;
  };

  /* 停止/清理 */
  N.stop = function (ctx) {
    if (!N.active) return;
    N.active = false;
    if (N._onDown && ctx && ctx.bus) ctx.bus.off('player:down', N._onDown);
    if (N._onFire && ctx && ctx.bus) ctx.bus.off('weapon:fire', N._onFire);
    for (var k in N.mates) disposeMate(ctx, N.mates[k]);
    N.mates = {};
    var h = hud(); if (h) h.textContent = '';
    var b = banner(); if (b) b.style.display = 'none';
    if (N.ws) { try { N.ws.close(); } catch(e){} N.ws = null; }
    N.on = false;
  };

})(window.CQB);

/* ===== 模块：js/08-main.js ===== */
/* =========================================================================
 * 08-main.js — 启动编排 / 主循环 / 全局快捷键
 * -------------------------------------------------------------------------
 * 同一份代码两种跑法：
 *  - 本地 index.html：CQB.boot(engine, canvas) 自建 scene 与 render loop
 *  - Babylon Playground：createScene() 里 CQB.boot(engine, canvas, scene)，
 *    scene 由 Playground 创建、render loop 由 Playground 驱动，本模块只挂
 *    scene.onBeforeRenderObservable，因此粘贴 playground.js 即可直接运行。
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var root = window;

  function bootMsg(t) {
    var el = document.getElementById('cqb-boot-msg');
    if (el) el.textContent = t;
  }

  function makeHost(ctx) {
    var host = document.getElementById('cqb-ui');
    if (host) return host;
    host = document.createElement('div'); host.id = 'cqb-ui';
    var parent = ctx.canvas.parentElement || document.body;
    if (parent !== document.body && getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
    /* 本地版用 fixed 铺满窗口；Playground 版必须只覆盖渲染区，不能盖住编辑器 */
    if (CQB.isPlayground && CQB.isPlayground()) { host.style.position = 'absolute'; host.style.inset = '0'; }
    parent.appendChild(host);
    return host;
  }

  function bindActions(ctx) {
    if (CQB._actionsBound) return; // Playground 反复 Run 不重复挂全局动作
    CQB._actionsBound = true;
    /* 外部 GLB 文件选择器（G 键） */
    var fi = document.createElement('input');
    fi.type = 'file'; fi.accept = '.glb,.gltf'; fi.style.display = 'none';
    fi.addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      if (f) CQB.Map.loadGLB(CQB.ctx, f, { colliderMode: 'convexHull' }).catch(function () {});
      fi.value = '';
    });
    document.body.appendChild(fi);

    CQB.openGLB = function (ctx2) {
      try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
      var url = root.prompt(
        '导入外部 GLB 地图\n直接填 URL，或点「取消」后再点「确定」选择本地 .glb 文件\n' +
        '碰撞模式可在控制台设置：CQB.setColliderMode("trimesh"|"aabb"|"convexHull")', '');
      if (url && url.trim()) CQB.Map.loadGLB(ctx2, url.trim(), { colliderMode: CQB.colliderMode || 'convexHull' }).catch(function () {});
      else if (url !== null) fi.click();
    };
    CQB.setColliderMode = function (m) {
      CQB.colliderMode = m;
      CQB.UI.toast('GLB 碰撞体模式：' + m, 2);
    };
    CQB.loadMap = function (url, mode) { return CQB.Map.loadGLB(CQB.ctx, url, { colliderMode: mode || 'convexHull' }); };
    CQB.whitebox = function () { CQB.Map.resetWhitebox(CQB.ctx); };

    /* V0.4 模式切换：主界面「进入对战 / 进入训练」与结算面板按钮都走这两个 API */
    CQB.startTDM = function (difficulty) {
      var ctx = CQB.ctx, d = difficulty || ctx.state.difficulty || 'normal';
      if (!CQB.Factory || !CQB.TDM || !CQB.TeamAI) { CQB.UI.toast('团队战模块未加载', 2); return; }
      CQB.TDM.stop(ctx);
      CQB.TeamAI.stop(ctx);
      CQB.Factory.build(ctx);                 // 切工厂地图 + 重建导航栅格 / 灯光 / 出生点
      CQB.TDM.start(ctx, d);                  // 重置玩家/计时/比分（必须先于 TeamAI）
      CQB.TeamAI.start(ctx, d);               // 生成 3 友军 + 3 敌军
      CQB.Skills.resetRound(ctx);
      CQB.UI.hideOverlay();
      ctx.state.overlay = false;
      CQB.Player.requestLock(ctx);
      CQB.UI.toast('3v3 团队战 · 工厂地图 · 5 分钟 / 先到 150 杀', 3);
    };
    CQB.startTraining = function () {
      var ctx = CQB.ctx;
      if (CQB.TeamAI) CQB.TeamAI.stop(ctx);
      if (CQB.TDM) CQB.TDM.stop(ctx);
      if (CQB.TDMHUD) {
        CQB.TDMHUD.hideResult();
        CQB.TDMHUD.update(0, ctx);            // 立刻收起团队战计分板
      }
      CQB.Map.buildWhitebox(ctx);             // 切回教学楼白盒（自带灯光）
      CQB.Economy.startRound(ctx);            // 重建训练 Bot 与回合状态
      ctx.state.overlay = true;
      CQB.UI.startScreen(ctx);
      try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
    };

    /* V0.5 1v1 单挑联机：主界面「单挑」入口调用。房主/客人都在本机跑完整游戏，
       服务端只做位姿中转 + 计分权威；远端玩家作为 netplayer 化身参与命中判定。 */
    CQB.startDuel = function () {
      var ctx = CQB.ctx;
      if (!CQB.Dock || !CQB.Net1v1) { CQB.UI.toast('单挑模块未加载', 2); return; }
      if (CQB.TeamAI) CQB.TeamAI.stop(ctx);
      if (CQB.TDM) CQB.TDM.stop(ctx);
      if (CQB.Net3v3) CQB.Net3v3.stop(ctx);
      if (CQB.TDMHUD) { CQB.TDMHUD.hideResult(); CQB.TDMHUD.update(0, ctx); }
      if (CQB.Economy && CQB.Economy.stop) CQB.Economy.stop(ctx);
      CQB.Dock.build(ctx);                   // 切装卸货场地图 + 重建导航 / 出生点
      CQB.Net1v1.start(ctx);                 // 设 mode='duel'、重置玩家、生成远端化身
      CQB.Skills.resetRound(ctx);
      CQB.UI.hideOverlay();
      ctx.state.overlay = false;
      CQB.Player.requestLock(ctx);
      CQB.UI.toast('1v1 单挑 · 装卸货场 · 先到 15 杀或 5 分钟', 3);
    };

    /* V0.6 联机 3v3 团队战：小镇庭院 · 先到 40 杀或 5 分钟。
       分队由服务端按进房顺序决定（1,3,5→A；2,4,6→B），友军伤害关闭。 */
    CQB.startNet3v3 = function () {
      var ctx = CQB.ctx;
      if (!CQB.Nuketown || !CQB.Net3v3) { CQB.UI.toast('3v3 联机模块未加载', 2); return; }
      if (CQB.TeamAI) CQB.TeamAI.stop(ctx);
      if (CQB.TDM) CQB.TDM.stop(ctx);
      if (CQB.Net1v1) CQB.Net1v1.stop(ctx);
      if (CQB.TDMHUD) { CQB.TDMHUD.hideResult(); CQB.TDMHUD.update(0, ctx); }
      if (CQB.Economy && CQB.Economy.stop) CQB.Economy.stop(ctx);
      ctx.state.mode = 'duel3';
      CQB.Nuketown.build(ctx);               // 切小镇庭院地图 + 重建导航 / 出生点
      CQB.Net3v3.start(ctx);                 // 重置玩家 / 出生位 / HUD / 事件监听
      CQB.Skills.resetRound(ctx);
      CQB.UI.hideOverlay();
      ctx.state.overlay = false;
      CQB.Player.requestLock(ctx);
      CQB.UI.toast('3v3 联机 · 小镇庭院 · 先到 40 杀或 5 分钟', 3);
    };


    /* V0.9 退出对局：从设置面板点「退出对局」调用。
       把每个模式的接管系统都停掉、清掉 bot 与联机化身，再回到主界面。
       不做地图重建（回主界面不渲染战斗场景，下次开局会自己切图）。 */
    CQB.quitMatch = function (ctx) {
      ctx = ctx || CQB.ctx;
      if (!ctx) return;
      var st = ctx.state, i, o;
      if (CQB.TeamAI) { try { CQB.TeamAI.stop(ctx); } catch (e) {} }
      if (CQB.TDM) { try { CQB.TDM.stop(ctx); } catch (e) {} }
      if (CQB.Net3v3) {
        o = CQB.Net3v3.mates || {};
        for (i in o) if (Object.prototype.hasOwnProperty.call(o, i)) {
          var mate = o[i];
          if (mate && mate.root) { try { mate.root.dispose(false, false); } catch (e) {} }
          if (mate && mate.body && CQB.Physics) { try { CQB.Physics.removeBody(ctx, mate.body); } catch (e) {} }
        }
        CQB.Net3v3.mates = {};
        try { if (CQB.Net3v3.ws) CQB.Net3v3.ws.close(); } catch (e) {}
        CQB.Net3v3.ws = null; CQB.Net3v3.on = false; CQB.Net3v3.active = false; CQB.Net3v3.ctx = null;
      }
      if (CQB.Net1v1) {
        var rm = CQB.Net1v1.remote;
        if (rm && rm.root) { try { rm.root.dispose(false, false); } catch (e) {} }
        if (rm && rm.body && CQB.Physics) { try { CQB.Physics.removeBody(ctx, rm.body); } catch (e) {} }
        CQB.Net1v1.remote = null;
        try { if (CQB.Net1v1.ws) CQB.Net1v1.ws.close(); } catch (e) {}
        CQB.Net1v1.ws = null; CQB.Net1v1.on = false; CQB.Net1v1.active = false; CQB.Net1v1.ctx = null;
      }
      if (CQB.Skills) {
        try { CQB.Skills.clearMarks(ctx); CQB.Skills.clearLinks(); } catch (e) {}
      }
      if (CQB.Throwables) { try { CQB.Throwables.reset(ctx); } catch (e) {} }
      for (i = 0; i < (ctx.smoke || []).length; i++) {
        var sm = ctx.smoke[i];
        if (sm && sm.ps) { try { sm.ps.stop(); sm.ps.dispose(); } catch (e) {} }
      }
      ctx.smoke = [];
      if (CQB.TDMHUD) { try { CQB.TDMHUD.hideResult(); CQB.TDMHUD.update(0, ctx); } catch (e) {} }
      if (CQB.Loadout) {
        CQB.Loadout.open = false;
        if (CQB.Loadout.el) CQB.Loadout.el.classList.add('hide');
      }
      st.mode = 'training'; st.tdm = null; st.phase = 'loading';
      st.buyOpen = false; st.settingsOpen = false; st.helpOpen = false;
      st.overlay = true; st.invisibleT = 0; st.ultSpeedMul = 1; st.ultFovMul = 1;
      st.sliding = 0; st.slideCd = 0;
      try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
      CQB.UI.startScreen(ctx);
      CQB.UI.toast('已退出对局', 1.6);
    };

    /* URL 参数 ?map=xxx.glb 自动导入（本地版可用） */
    try {
      var mapUrl = new URLSearchParams(root.location.search).get('map');
      if (mapUrl) setTimeout(function () { CQB.loadMap(mapUrl); }, 300);
    } catch (e) {}
  }

  function handleKeys(ctx) {
    var I = ctx.input, st = ctx.state, K = CQB.Keys;
    /* 设置键在任何界面都可用；面板打开时屏蔽游戏动作 */
    if (K.pressed(I, 'settings')) { CQB.Settings.toggle(ctx); return; }
    if (st.settingsOpen || st.overlay) return;
    if (K.pressed(I, 'shop')) { CQB.Economy.toggleShop(ctx); return; }
    if (K.pressed(I, 'help')) { CQB.UI.help(ctx); return; }
    if (st.buyOpen || st.helpOpen) return;
    if (K.pressed(I, 'mute')) {
      CQB.Settings.setMuted(ctx, !CQB.Settings.data.muted);
      CQB.UI.toast(CQB.Settings.data.muted ? '已静音' : '声音已开启', 1.2);
    }
    /* 团队战 / 单挑里禁止换地图，否则会把当前对战地图与导航栅格换掉 */
    if (K.pressed(I, 'map_glb') && st.mode !== 'tdm' && st.mode !== 'duel' && st.mode !== 'duel3') CQB.openGLB(ctx);
    if (K.pressed(I, 'map_whitebox') && st.mode !== 'tdm' && st.mode !== 'duel' && st.mode !== 'duel3') CQB.whitebox();
    if (K.pressed(I, 'reload')) CQB.Combat.reload(ctx);
    /* V0.9 战术装备：E 投掷（烟雾 → 闪光），V 破门锤 */
    if (CQB.Throwables) {
      if (K.pressed(I, 'tac_throw')) { CQB.Throwables.throwTac(ctx); return; }
      if (K.pressed(I, 'tac_melee')) { CQB.Throwables.melee(ctx); return; }
    }
    ['skill_1', 'skill_2', 'ultimate'].forEach(function (slot) {
      if (K.pressed(I, slot)) CQB.Skills.cast(ctx, slot);
    });
    for (var i = 1; i <= 5; i++) {
      if (K.pressed(I, 'weapon_' + i)) CQB.Economy.switchWeapon(ctx, i - 1);
    }
  }

  CQB.boot = async function (engine, canvas, scene) {
    var ctx = CQB.makeCtx(engine, canvas, scene);
    CQB.ctx = ctx;
    try {
      if (!ctx.scene) ctx.scene = new BABYLON.Scene(engine);
      ctx.scene.clearColor = new BABYLON.Color4(0.055, 0.075, 0.09, 1);
      ctx.scene.skipPointerMovePicking = true;
      ctx.scene.autoClear = true;
      /* 渲染组 3 专供第一人称武器：显式保证绘制前清深度。
         Babylon 默认每组 autoClear=true，这里写死以防 AUTOCLEAR 被改或以后扩展组。 */
      if (ctx.scene.setRenderingAutoClearDepthStencil) {
        ctx.scene.setRenderingAutoClearDepthStencil(3, true, true, true);
      }
      /* Playground 的 render loop 在 createScene 返回后立刻开始，但 boot 要等
         Rapier WASM；先放一个占位相机，避免空场景 render 抛 No camera defined。 */
      if (!ctx.scene.activeCamera) {
        var bootCam = new BABYLON.FreeCamera('cqb-boot-cam', new BABYLON.Vector3(0, 1.6, -3), ctx.scene);
        ctx.scene.activeCamera = bootCam;
      }

      bootMsg('正在加载 Rapier WASM（首次约 1~2 秒）…');
      await CQB.loadRapier(ctx);
      CQB.Physics.create(ctx);

      /* Playground 版把 css/hud.css 内联注入；本地版已由 <link> 加载 */
      if (CQB.CSS) CQB.UI.injectStyle(CQB.CSS);
      CQB.UI.build(makeHost(ctx));

      /* 有序系统注册表：顺序即依赖顺序（沿用 VR OI 的经验，收敛到显式表） */
      CQB.register(ctx, 'settings', 5, CQB.Settings);
      CQB.register(ctx, 'map', 10, CQB.Map);
      CQB.register(ctx, 'player', 20, CQB.Player);
      CQB.register(ctx, 'viewmodel', 25, CQB.ViewModel);
      /* V1.0 光学准镜：真实变焦 + 圆形视场遮罩（必须晚于 viewmodel 才能读到 scopeT 之外的相机） */
      if (CQB.Scope) CQB.register(ctx, 'scope', 26, CQB.Scope);
      CQB.register(ctx, 'combat', 30, CQB.Combat);
      if (CQB.TeamAI) CQB.register(ctx, 'teamai', 35, CQB.TeamAI);
      CQB.register(ctx, 'skills', 40, CQB.Skills);
      /* V0.9 战术投掷物（烟雾 / 闪光 / 破门锤） */
      if (CQB.Throwables) CQB.register(ctx, 'throwables', 42, CQB.Throwables);
      if (CQB.TDM) CQB.register(ctx, 'tdm', 45, CQB.TDM);
      CQB.register(ctx, 'economy', 50, CQB.Economy);
      /* V0.7 新增：装备选择系统（3v3 免费选枪，无经济） */
      if (CQB.Loadout) CQB.register(ctx, 'loadout', 52, CQB.Loadout);
      CQB.register(ctx, 'ui', 90, CQB.UI);
      /* TDM HUD 自带 DOM，不依赖 hud.css；包一层 system 让主循环驱动它 */
      if (CQB.TDMHUD) {
        if (CQB.TDMHUD.build) CQB.TDMHUD.build(ctx);
        CQB.register(ctx, 'tdmhud', 92, {
          update: function (dt, ctx2) { CQB.TDMHUD.update(dt, ctx2); }
        });
      }
      /* V0.5 1v1 联机：包一层 system 让主循环驱动它（内部自判 mode!=='duel' 直接 return） */
      if (CQB.Net1v1) CQB.register(ctx, 'net1v1', 93, {
        update: function (dt, ctx2) { CQB.Net1v1.update(dt, ctx2); }
      });
      /* V0.6 小地图 / 声纹条 / 3v3 联机 */
      if (CQB.Minimap) CQB.register(ctx, 'minimap', 94, {
        update: function (dt, ctx2) { CQB.Minimap.update(dt, ctx2); }
      });
      if (CQB.AudioViz) CQB.register(ctx, 'audioviz', 95, {
        update: function (dt, ctx2) { CQB.AudioViz.update(dt, ctx2); }
      });
      if (CQB.Net3v3) CQB.register(ctx, 'net3v3', 96, {
        update: function (dt, ctx2) { CQB.Net3v3.update(dt, ctx2); }
      });
      CQB.callHook(ctx, 'init', 0);

      bindActions(ctx);
      if (!CQB._resizeBound) {
        CQB._resizeBound = true;
        root.addEventListener('resize', function () { try { CQB.ctx.engine.resize(); } catch (e) {} });
      }

      /* 固定步长物理 + 帧率无关更新；endFrame 清理边沿触发输入 */
      ctx.scene.onBeforeRenderObservable.add(function () {
        if (!ctx.ready) return;
        var dt = Math.min(engine.getDeltaTime() / 1000, 0.05);
        ctx.time += dt; ctx.frame++;
        handleKeys(ctx);
        CQB.callHook(ctx, 'update', dt);
        CQB.Physics.step(ctx, dt);
        CQB.callHook(ctx, 'lateUpdate', dt);
        ctx.input.pressed = Object.create(null);
        ctx.input.released = Object.create(null);
        ctx.input.lookX = 0; ctx.input.lookY = 0;
      });

      ctx.ready = true;
      CQB.UI.startScreen(ctx);

      /* 本地版自己驱动渲染；Playground 版由编辑器驱动，不重复注册 */
      if (!scene) engine.runRenderLoop(function () { ctx.scene.render(); });
      bootMsg('就绪');
      return ctx.scene;
    } catch (e) {
      CQB.fatal(e);
      throw e;
    }
  };
})(window.CQB);
        window.CQB._modulesLoaded = true;
    }

    var game = window.CQB;
    game.CSS = CQB_CSS;
    game.boot(engine, canvas, scene).catch(function (e) { console.error('[ROOM CQB]', e); });
    return scene;
};