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
