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