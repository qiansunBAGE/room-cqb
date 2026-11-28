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
