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