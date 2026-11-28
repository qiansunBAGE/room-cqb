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
