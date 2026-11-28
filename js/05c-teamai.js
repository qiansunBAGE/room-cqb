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
