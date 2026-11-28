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
