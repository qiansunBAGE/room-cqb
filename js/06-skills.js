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
