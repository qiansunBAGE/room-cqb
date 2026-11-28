# Room CQB

> 浏览器里的室内近距离战术射击（CQB）：**Babylon.js + Rapier（WASM）**，零外部美术资源，全部白盒建模 + 程序化音频。

**简体中文** ｜ [English](README.en.md)

![Babylon.js](https://img.shields.io/badge/Babylon.js-WebGL-orange.svg)
![Rapier](https://img.shields.io/badge/Rapier-WASM-blue.svg)
![no assets](https://img.shields.io/badge/external%20assets-0-brightgreen.svg)
![offline](https://img.shields.io/badge/file%3A%2F%2F-playable-success.svg)

无需联网加载模型、贴图或音频——所有几何体由代码生成，枪声/脚步/命中反馈由 WebAudio 现场合成。`file://` 双击能跑，也能整份粘进 Babylon Playground。

---

## 目录

- [玩法](#玩法)
- [快速开始](#快速开始)
- [联机](#联机)
- [技术结构](#技术结构)
- [构建与打包](#构建与打包)
- [版本线](#版本线)
- [已知限制](#已知限制)
- [License](#license)

---

## 玩法

第一人称室内 CQB：移动、开镜、点射、找掩体。AI 会**听声辨位**、沿 LKP（最后已知位置）搜索、贴墙架枪、压制射击。

| 操作 | 说明 |
|---|---|
| `WASD` | 移动 |
| 鼠标 | 视角 / 开火 |
| 右键 | 开镜（ADS） |
| `R` | 换弹 |
| `Shift` | 疾跑 |
| `Ctrl` | 蹲下 |
| `G` | 投掷物 |
| `Tab` | 查看记分板（不释放鼠标） |
| `Esc` | 设置 / 暂停 |

准镜有三种形态，按枪械自动套用：

- **红点**：圆环 + 镜片 + 自发光红点 + 光晕，ADS 时贴脸、瞄具放大
- **机瞄**：底座 + 两根立柱（缺口式照门）+ 准星，通过缺口压准星
- **高倍镜**：圆窗收放动画（150vmin → 64vmin），不硬切黑

---

## 快速开始

```bash
# 方式 1：双击
start.bat

# 方式 2：本地静态服务（推荐）
node serve.js
# 打开 http://127.0.0.1:8099
```

> 部分浏览器对 `file://` 下的 WASM / 模块加载有限制，起个静态服务最稳。

---

## 联机

`server/cqb-server.js` 是**零依赖手写 RFC6455 WebSocket 服务端**（不引 ws、不引 socket.io）：

```bash
node server/cqb-server.js      # 默认监听 8080
```

- 房间制：`duel`（2 人） / `tdm3`（6 人）
- 客户端连上后自动进入房间，位置/朝向/开火按固定频率同步
- 局域网开一局只需一台机器跑服务端

---

## 技术结构

```
index.html                 入口（本地版）
playground.js / .html      Playground 单文件版（tools/build-playground.js 拼装）
js/01-core.js  →  08-main.js
                           按序加载的模块，每个文件一个 IIFE
                           全部挂在 window.CQB 命名空间下
                           共享单一上下文 CQB.ctx + 有序系统注册表
css/                       界面样式
vendor/                    Babylon.js、Rapier WASM
server/cqb-server.js       联机服务端（零依赖）
tools/build-playground.js  构建单文件 Playground 版
tools/pack.js              打发布 zip（强制校验版本号）
serve.js                   本地静态服务（8099）
```

模块加载顺序即初始化顺序，每个模块在自己的 `init` 里向注册表挂系统，主循环按注册顺序 dispatch：输入 → 玩家 → 武器 → AI → 碰撞 → 特效 → HUD。

---

## 构建与打包

```bash
node tools/build-playground.js     # 生成 playground.js / playground.html
node tools/pack.js                 # 打 zip，版本号读 CFG.version
```

`pack.js` 会强制校验三处版本声明与 `CFG.version` 一致：

1. `index.html` 里的版本标签
2. `js/02-ui.js` 里的界面版本号
3. `playground.js` 里的构建版本

任一处不一致直接 `exit 1`，避免发出去的包版本号对不上。

---

## 版本线

| 版本 | 内容 |
|---|---|
| v0.0 | 原型：走廊 + 移动射击 |
| v0.1 | 英雄系统（血量/护甲） |
| v0.3 | 第一人称枪模（程序化建模） |
| v0.4 | 3v3 人机（工厂布局） |
| v0.5 | 场景与光照重构 |
| v0.6 | 大规模资源整合 |
| v0.7–v0.9 | 手感打磨；v0.9 加入投掷物与 Esc 设置 |
| v1.0 | **真光学准镜**：FOV 变焦 + 圆窗 + 密位分划板 |
| v1.1 | CODM 式开镜三分类（红点 / 机瞄 / 高倍） |
| v1.2 | 瞬狙手感 |
| v1.3 | Tab 不再释放鼠标 |
| **v1.4** | **人机强化**：LKP 搜索、听声辨位、点射节奏、掩体利用 |

历史版本 zip 见 **Releases**。

---

## 已知限制

- 联机只有 LAN 房间同步，没有匹配、没有服务端权威反作弊
- AI 是状态机 + 射线检测，不是导航网格寻路
- 高倍镜在低端核显上会掉帧（全屏后处理）

---

## License

© 2026 qiansunBAGE · 代码仅供学习交流。
