# Room CQB

浏览器端室内战术射击（CQB）游戏。纯前端 **Babylon.js + Rapier（WASM）**，零外部美术资源 —— 全部白盒建模 + 程序化音频，可 `file://` 离线直接跑，也能整份粘进 Babylon Playground。

## 快速开始

```bash
# 方式 1：直接双击
start.bat

# 方式 2：起本地静态服务（推荐）
node serve.js
# 打开 http://127.0.0.1:8099
```

## 玩法

室内近距离战斗：第一人称移动 + 开镜射击，AI 会听声、索敌、找掩体、点射压制。

- 单人 vs 人机（工厂 / 室内多种布局）
- 局域网联机：`server/cqb-server.js` 是**零依赖手写 RFC6455 WebSocket** 服务端，房间制（duel 2 人 / tdm3 6 人）

## 结构

```
index.html                 入口（本地版）
playground.js / .html      Playground 单文件版（tools/build-playground.js 拼装）
js/01-core → 08-main       按序加载的模块，每文件一个 IIFE，全挂在 window.CQB 下
                           单一上下文 CQB.ctx + 有序系统注册表
css/
vendor/                    Babylon.js、Rapier WASM
server/cqb-server.js       联机服务端（零依赖）
tools/build-playground.js  构建单文件版
tools/pack.js              打发布 zip（校验版本号一致性）
```

## 构建与打包

```bash
node tools/build-playground.js     # 生成 playground.js / playground.html
node tools/pack.js                 # 打 zip，版本号读 CFG.version
```

`pack.js` 会强制校验 `index.html` / `js/02-ui` / `playground.js` 三处版本声明与 `CFG.version` 一致，不一致直接退出。

## 版本线

v0.0 原型 → v0.1 英雄系统 → v0.3 第一人称枪模 → v0.4 3v3 人机（工厂）→ v0.9 投掷物 + Esc 设置 → v1.0 真光学准镜（FOV 变焦 + 圆窗 + 密位分划板）→ v1.1 CODM 式开镜三分类 → v1.2 瞬狙手感 → v1.3 Tab 不再释放鼠标 → **v1.4 人机强化（LKP / 听声 / 点射 / 掩体）**

历史版本 zip 见 Releases。

## License

© 2026 qiansunBAGE · 代码仅供学习交流
