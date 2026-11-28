/* =========================================================================
 * 09b-net3v3.js — ROOM CQB · 联机 3v3 团队战客户端（ES5，零外部资源）
 * -------------------------------------------------------------------------
 * V0.6 新增。挂 window.CQB.Net3v3，与 CQB.Net1v1 共用同一台零依赖服务端
 * （server/cqb-server.js，URL 带 &mode=tdm3）与同一套「各端对自身权威 + 
 * 服务端纯中转计分」模型：
 *   - pose 15Hz 上报 → 服务端转发给房内其他人
 *   - hit {to,dmg,part} → 服务端精准转发给被命中者，由其本地
 *     CQB.Combat.damagePlayer 结算；★友军伤害关闭（本地直接吞掉）
 *   - shot（开火节流 10Hz）→ 服务端广播，他人播放远端枪声 + 声纹事件
 *   - death {by:最后命中者} → 服务端按 by 的队伍 +1 分，先到 40 杀或
 *     300 秒判胜；倒地 3s 后在己方出生位复活
 * 分队：服务端按进房序号 id 奇偶分队（1,3,5→A；2,4,6→B），welcome 带
 * team；队友蓝色 + 头顶名牌，敌人红色无名牌。
 *
 * 与战斗模块的接口：
 *   - Combat.fire 的 netplayer 分支（mode==='duel3'）：调
 *     CQB.Net3v3.localHit(ctx, target, part, dmg)——友军目标直接忽略
 *   - Combat.fire 的 duel3 射线 predicate：用 CQB.Net3v3.isTeammate(ref)
 *     让队友化身不挡子弹
 *   - 收到 hit → CQB.Combat.damagePlayer(ctx, dmg, part, 'enemy')
 * 地图：CQB.Nuketown.build(ctx)（小镇庭院），spawnAtk 单点 + spawnDef 3 点，
 * A 队用 spawnAtk + z 偏移展开 3 个出生位，B 队用 spawnDef[0..2]。
 *
 * v0.7 新增：接入 CQB.Loadout —— 进房/复活前弹出装备面板，确认后直接生效。
 * ========================================================================= */
(function (CQB) {
  'use strict';

  /* ---------------- 规则常量（与服务端一致，welcome 会覆盖） ---------------- */
  var T3_KILLS  = 40;      // 先到 40 杀（队伍）
  var T3_TIME   = 300;     // 单局时长（秒）
  var POSE_MS   = 66;      // 位姿上报间隔（≈15Hz）
  var SHOT_MS   = 100;     // 开火声播节流（10Hz）
  var RESPAWN_T = 3.0;     // 倒地后复活时间（秒）

  /* ---------------- 本地设置（与 1v1 共用 key，同一台服务器） ---------------- */
  function lsGet(k, d){ try { var v = localStorage.getItem(k); return v === null ? d : v; } catch(e){ return d; } }
  function lsSet(k, v){ try { localStorage.setItem(k, v); } catch(e){} }
  function cleanRoom(s){ return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); }
  function r2(v){ return Math.round(v * 100) / 100; }
  function escA(s){ return String(s).replace(/&/g, '&').replace(/"/g, '"').replace(/</g, '<').replace(/>/g, '>'); }
  function numSafe(v){ var n = Number(v); return isFinite(n) ? Math.max(0, n) : 0; }

  /* ---------------- 模块状态 ---------------- */
  var N = {
    ws: null, room: '', id: 0, team: 'A', role: 'guest', name: 'Player', host: '',
    on: false, active: false, ended: false,
    ctx: null, mates: {},                  // id -> 远端化身记录
    target: T3_KILLS,
    poseAt: 0, shotAt: 0, startTime: 0,
    killsA: 0, killsB: 0, myKills: 0,
    localDown: false, respawnAt: 0, lastHitBy: 0,
    _onDown: null, _onFire: null
  };
  CQB.Net3v3 = N;

  function loadPrefs(){
    N.room = cleanRoom(lsGet('cqb1v1_room', ''));
    N.name = (lsGet('cqb1v1_name', '') || 'Player').slice(0, 12);
    N.host = lsGet('cqb1v1_host', '') || '';
  }
  function savePrefs(){
    if (N.room) lsSet('cqb1v1_room', N.room);
    if (N.name) lsSet('cqb1v1_name', N.name);
    lsSet('cqb1v1_host', N.host || '');
  }
  function wsUrl(room){
    var base;
    if (N.host) base = N.host.replace(/^http/i, 'ws').replace(/\/+$/, '');
    else base = (location.protocol === 'https:' ? 'wss://' : 'ws://') + (location.host || 'localhost');
    return base + '/ws?room=' + encodeURIComponent(room) + '&mode=tdm3';
  }

  /* =========================================================
   * WebSocket 连接（复用 Net1v1 的 WsConn 逻辑，这里内联精简版）
   * ========================================================= */
  function connect(role){
    disconnect();
    if (!N.room) N.room = genCode();
    N.role = role;
    var ws;
    try { ws = new WebSocket(wsUrl(N.room)); } catch(e){ status('连接失败：' + (e && e.message ? e.message : e)); return; }
    N.ws = ws;
    ws.onopen = function () {
      N.on = true;
      N.ws.send(JSON.stringify({ t: 'hello', name: N.name }));
    };
    ws.onmessage = function (ev) {
      var m = null; try { m = JSON.parse(ev.data); } catch(e){ return; }
      onMsg(m);
    };
    ws.onclose = function () {
      if (N.ws !== ws) return;
      N.on = false; N.ws = null;
      if (!N.ended && !N.active) status('连不上联机服务端 —— 需先运行 server/host-1v1.bat');
    };
    ws.onerror = function () {};
  }
  function disconnect(){
    if (!N.ws) return;
    var ws = N.ws; N.ws = null; N.on = false;
    try { ws.close(); } catch(e){}
  }
  function send(o){
    if (!N.ws || N.ws.readyState !== 1) return;
    try { N.ws.send(JSON.stringify(o)); } catch(e){}
  }
  function genCode(){
    var A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = '';
    for (var i = 0; i < 4; i++) s += A[(Math.random() * A.length) | 0];
    return s;
  }
  function status(text){
    var el = hud(); if (el) el.textContent = text;
  }

  /* ---------------- HUD ---------------- */
  function ensureHud(){
    var el = document.getElementById('cqb3v3-hud');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'cqb3v3-hud';
    el.style.cssText = 'position:fixed;top:8px;left:50%;transform:translateX(-50%);' +
      'z-index:60;font:12px/1.5 Consolas,Menlo,monospace;color:#dfe9f2;' +
      'background:rgba(10,16,22,0.78);border:1px solid #2a3a48;border-radius:8px;' +
      'padding:6px 12px;pointer-events:none;text-align:center;max-width:90vw;' +
      'box-shadow:0 2px 10px rgba(0,0,0,.4);letter-spacing:.3px;';
    var banner = document.createElement('div');
    banner.id = 'cqb3v3-banner';
    banner.style.cssText = 'position:fixed;top:38%;left:50%;transform:translate(-50%,-50%);' +
      'z-index:70;font:600 22px/1.4 Consolas,Menlo,monospace;color:#fff;' +
      'background:rgba(8,12,18,.82);border:1px solid #33485a;border-radius:12px;' +
      'padding:18px 28px;pointer-events:none;text-align:center;display:none;' +
      'text-shadow:0 2px 8px #000;';
    (document.getElementById('cqb-ui') || document.body).appendChild(el);
    (document.getElementById('cqb-ui') || document.body).appendChild(banner);
    return el;
  }
  function hud(){ return document.getElementById('cqb3v3-hud'); }
  function banner(){ return document.getElementById('cqb3v3-banner'); }

  /* ---------------- 远端化身 ---------------- */
  /* 队友蓝 + 头顶名牌；敌人红。ref 带 team 供命中友军判定。 */
  function buildMate(ctx, p, x, z, yaw){
    var R = ctx.RAPIER, U = CQB.Util;
    var ally = (p.team === N.team);
    var root = new BABYLON.TransformNode('cqb3-mate-' + p.id, ctx.scene);
    root.position.set(x, 0, z);
    root.rotation.y = yaw;

    var matBody = U.mat(ctx, ally ? '#3a7bd5' : '#c0392b');
    var matSkin = U.mat(ctx, '#e7c39c');
    var matLimb = U.mat(ctx, ally ? '#a9c4e0' : '#cfd6da');

    var body = BABYLON.MeshBuilder.CreateBox('cqb3-body-' + p.id, { width: 0.56, height: 0.95, depth: 0.34 }, ctx.scene);
    body.position.y = 0.95; body.parent = root; body.isPickable = false; body.material = matBody;
    var head = BABYLON.MeshBuilder.CreateBox('cqb3-head-' + p.id, { width: 0.3, height: 0.3, depth: 0.3 }, ctx.scene);
    head.position.y = 1.58; head.parent = root; head.isPickable = false; head.material = matSkin;
    var armL = BABYLON.MeshBuilder.CreateBox('cqb3-armL-' + p.id, { width: 0.16, height: 0.7, depth: 0.16 }, ctx.scene);
    armL.position.set(-0.36, 1.1, 0); armL.parent = root; armL.isPickable = false; armL.material = matLimb;
    var armR = BABYLON.MeshBuilder.CreateBox('cqb3-armR-' + p.id, { width: 0.16, height: 0.7, depth: 0.16 }, ctx.scene);
    armR.position.set(0.36, 1.1, 0); armR.parent = root; armR.isPickable = false; armR.material = matLimb;
    var legL = BABYLON.MeshBuilder.CreateBox('cqb3-legL-' + p.id, { width: 0.2, height: 0.85, depth: 0.2 }, ctx.scene);
    legL.position.set(-0.15, 0.42, 0); legL.parent = root; legL.isPickable = false; legL.material = matLimb;
    var legR = BABYLON.MeshBuilder.CreateBox('cqb3-legR-' + p.id, { width: 0.2, height: 0.85, depth: 0.2 }, ctx.scene);
    legR.position.set(0.15, 0.42, 0); legR.parent = root; legR.isPickable = false; legR.material = matLimb;

    /* 队友头顶名牌 */
    var tag = null;
    if (ally){
      var tx = new BABYLON.DynamicTexture('cqb3-tag-' + p.id, { width: 256, height: 64 }, ctx.scene, true);
      var tc = tx.getContext();
      tc.clearRect(0, 0, 256, 64);
      tc.font = 'bold 34px Consolas,monospace';
      tc.textAlign = 'center'; tc.textBaseline = 'middle';
      tc.fillStyle = '#bfe0ff';
      tc.strokeStyle = 'rgba(6,12,18,0.9)'; tc.lineWidth = 6;
      tc.strokeText(p.name || 'Mate', 128, 34);
      tc.fillText(p.name || 'Mate', 128, 34);
      tx.update();
      var tm = new BABYLON.StandardMaterial('cqb3-tm-' + p.id, ctx.scene);
      tm.diffuseTexture = tx; tm.emissiveColor = new BABYLON.Color3(1, 1, 1);
      tm.disableLighting = true; tm.useAlphaFromDiffuseTexture = false;
      tx.hasAlpha = true;
      tag = BABYLON.MeshBuilder.CreatePlane('cqb3-tagp-' + p.id, { width: 1.5, height: 0.38 }, ctx.scene);
      tag.position.y = 2.05; tag.parent = root;
      tag.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL;
      tag.material = tm; tag.isPickable = false;
    }

    var rb = ctx.world.createRigidBody(
      R.RigidBodyDesc.kinematicPositionBased().setTranslation(x, CQB.CFG.player.bodyCenter, z)
    );
    var col = ctx.world.createCollider(
      R.ColliderDesc.capsule(CQB.CFG.player.halfHeight, CQB.CFG.player.radius), rb
    );
    var ref = { footY: 0, yaw: yaw, pos: { x: x, z: z }, dead: false,
                id: p.id | 0, team: p.team, name: p.name || 'Player' };
    CQB.Physics.register(ctx, col, { kind: 'netplayer', tag: 'netplayer', body: rb, mesh: body, ref: ref });

    return {
      root: root, tag: tag, rb: rb, col: col, ref: ref,
      id: p.id | 0, name: p.name || 'Player', team: p.team, ally: ally,
      tx: x, tz: z, tyaw: yaw,
      dead: false, deadT: 0
    };
  }
  function disposeMate(ctx, r){
    if (!r) return;
    if (r.rb) CQB.Physics.removeBody(ctx, r.rb);
    if (r.root && r.root.dispose) r.root.dispose(false, false);
  }

  /* 出生位：slot = ceil(id/2)（1..3）；A 队 spawnAtk + z 偏移，B 队 spawnDef */
  function teamSpawn(ctx, team, slot){
    var m = ctx.map;
    var off = [0, -4, 4][Math.max(0, Math.min(2, (slot || 1) - 1))] || 0;
    if (team === 'A' || !m.spawnDef || !m.spawnDef.length){
      var a = m.spawnAtk || { x: -7.5, z: 0 };
      return { x: a.x, y: a.y || 0.9, z: a.z + off };
    }
    var s = m.spawnDef[Math.min(m.spawnDef.length - 1, (slot || 1) - 1)] || m.spawnDef[0];
    return { x: s.x, y: s.y || 0.9, z: s.z };
  }
  function placeLocal(ctx, sp, faceX, faceZ){
    var P = CQB.Player;
    P.pos.x = sp.x; P.pos.y = CQB.CFG.player.bodyCenter; P.pos.z = sp.z;
    P.body.setTranslation({ x: sp.x, y: CQB.CFG.player.bodyCenter, z: sp.z }, true);
    P.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    if (faceX !== undefined) P.yaw = Math.atan2(faceX - sp.x, faceZ - sp.z);
    P.syncCamera(ctx, 0);
  }

  /* ---------------- 消息分发 ---------------- */
  function onMsg(m){
    if (!m || !m.t) return;
    var ctx = N.ctx;
    switch (m.t){
      case 'welcome':
        N.id = m.id | 0; N.role = m.role; N.team = m.team || ((N.id % 2 === 1) ? 'A' : 'B');
        N.on = true;
        if (m.target) N.target = m.target | 0;
        N.killsA = m.killsA | 0; N.killsB = m.killsB | 0;
        savePrefs();
        status('房间 ' + m.room + ' · ' + N.team + ' 队 · 你:' + N.name + ' · 等待玩家（' + (m.n | 0) + '/' + (m.cap || 6) + '）');
        break;
      case 'join':
        onJoin(m.player);
        break;
      case 'leave': {
        var r0 = N.mates[m.id];
        if (r0){
          if (ctx) disposeMate(ctx, r0);
          delete N.mates[m.id];
        }
        if (CQB.UI && CQB.UI.toast) CQB.UI.toast((r0 && r0.name ? r0.name : '玩家') + ' 离开了对局', 2);
        break;
      }
      case 'pose': {
        var r = N.mates[m.id];
        if (r && !r.dead){
          r.tx = m.x; r.tz = m.z; r.tyaw = m.yaw;
          r.ref.pos.x = m.x; r.ref.pos.z = m.z; r.ref.yaw = m.yaw;
        }
        break;
      }
      case 'hit':
        N.lastHitBy = m.from | 0;
        if (CQB.Combat && CQB.Combat.damagePlayer){
          CQB.Combat.damagePlayer(N.ctx, numSafe(m.dmg), m.part || 'chest', 'enemy');
        }
        break;
      case 'shot': {
        var rs = N.mates[m.from];
        if (rs && CQB.Audio && CQB.Audio.play && !rs.dead){
          CQB.Audio.play('botgun', { pos: { x: rs.ref.pos.x, z: rs.ref.pos.z }, team: rs.ally ? 'ally' : 'enemy' });
        }
        break;
      }
      case 'death': {
        var rd = N.mates[m.id];
        if (rd){
          rd.dead = true; rd.deadT = RESPAWN_T;
          rd.root.rotation.x = -Math.PI / 2 * 0.85;
          if (m.by === N.id){
            N.myKills++;
            if (CQB.UI && CQB.UI.toast) CQB.UI.toast('击杀 ' + rd.name + '！', 1.6);
          }
        }
        break;
      }
      case 'score':
        N.killsA = m.killsA | 0; N.killsB = m.killsB | 0;
        break;
      case 'msg':
        if (CQB.UI && CQB.UI.toast) CQB.UI.toast((m.name || '玩家') + '：' + m.text, 2.0);
        break;
      case 'end':
        onEnd(m);
        break;
    }
  }

  function onJoin(p){
    if (!p || !N.ctx) return;
    var ctx = N.ctx;
    var r = N.mates[p.id];
    if (!r){
      var slot = Math.ceil((p.id | 0) / 2) || 1;
      var sp = teamSpawn(ctx, p.team, slot);
      r = buildMate(ctx, p, sp.x, sp.z, Math.atan2(teamSpawn(ctx, p.team === 'A' ? 'B' : 'A', 1).x - sp.x,
                                                   teamSpawn(ctx, p.team === 'A' ? 'B' : 'A', 1).z - sp.z));
      N.mates[p.id] = r;
    }
    r.root.setEnabled(true);
    r.dead = false; r.root.rotation.x = 0;
  }

  function onEnd(m){
    N.ended = true;
    var win = (m.winner === N.team) ? '你所在的 ' + N.team + ' 队赢了！' :
              (m.winner === 'draw' ? '平局' : N.team + ' 队战败');
    var reason = m.reason === 'kills' ? '击杀数达标' :
                 m.reason === 'time' ? '时间到' :
                 m.reason === 'leave' ? '有人离场' :
                 m.reason === 'kick' ? (m.why || '被请出') : '对局结束';
    var myA = (N.team === 'A');
    var mine = myA ? N.killsA : N.killsB, foe = myA ? N.killsB : N.killsA;
    var txt = win + '\n' + reason + '\n比分 ' + mine + ' : ' + foe +
              ' · 你的击杀 ' + N.myKills;
    var b = banner();
    if (b){ b.style.display = 'block'; b.textContent = txt; }
    if (CQB.UI && CQB.UI.toast) CQB.UI.toast(txt.replace(/\n/g, ' · '), 4);
    if (N.ctx && N.ctx.bus) N.ctx.bus.emit('duel:end', { winner: m.winner, reason: m.reason, score: [N.killsA, N.killsB] });
    N.active = false;
    var ctx = N.ctx;
    for (var k in N.mates) disposeMate(ctx, N.mates[k]);
    N.mates = {};
    try { if (document.exitPointerLock) document.exitPointerLock(); } catch (e) {}
    setTimeout(function () {
      try { if (CQB.UI && CQB.UI.startScreen) CQB.UI.startScreen(CQB.ctx); } catch (e) {}
    }, 4500);
    disconnect();
  }

  /* ---------------- 公共 API ---------------- */
  N.createRoom = function (name, host) {
    loadPrefs();
    if (name) N.name = String(name).slice(0, 12);
    if (host !== undefined) N.host = host;
    if (!N.room) N.room = genCode();
    connect('host');
    return N.room;
  };
  N.join = function (room, name, host) {
    N.room = cleanRoom(room);
    if (name) N.name = String(name).slice(0, 12);
    if (host !== undefined) N.host = host;
    loadPrefs();
    connect('guest');
  };

  /* 主流程在 mode==='duel3' 时调用（connectUI 大厅连接完成后） */
  N.start = function (ctx, role) {
    N.ctx = ctx;
    if (role) N.role = role;
    N.active = true;
    N.ended = false;
    N.localDown = false;
    N.myKills = 0; N.lastHitBy = 0;
    N.killsA = 0; N.killsB = 0;
    N.startTime = performance.now();
    N.pauseAcc = 0; N.pausedAt = 0;

    if (CQB.Nuketown && CQB.Nuketown.build) CQB.Nuketown.build(ctx);
    CQB.Player.reset(ctx);

    /* 本地出生位：slot = ceil(id/2)；未收到 welcome 时先按 1 号位 */
    var slot = Math.ceil(N.id / 2) || 1;
    var sp = teamSpawn(ctx, N.team, slot);
    var foe = teamSpawn(ctx, N.team === 'A' ? 'B' : 'A', 1);
    placeLocal(ctx, sp, foe.x, foe.z);

    ctx.state.phase = 'live';

    /* 保底装配：即使 Loadout 面板尚未确认也能正常开枪 */
    var W0 = CQB.CFG.weapons['vandal'] || CQB.CFG.weapons['classic'];
    ctx.state.weapon = CQB.CFG.weapons['vandal'] ? 'vandal' : 'classic';
    ctx.state.mag = W0.mag; ctx.state.reserve = W0.reserve;
    ctx.state.owned = ctx.state.owned || {};
    ctx.state.owned[ctx.state.weapon] = true;
    ctx.state.owned['classic'] = true;
    if (CQB.Combat && CQB.Combat.equip) CQB.Combat.equip(ctx, ctx.state.weapon);

    /* 广播：由 07c-loadout 延后一拍弹出装备面板 */
    ctx.bus.emit('net3v3:start', {});

    /* 本地死亡 → 上报 death{by} + 3s 后复活 */
    N._onDown = function () {
      if (!N.active || N.localDown) return;
      N.localDown = true;
      N.respawnAt = performance.now() + RESPAWN_T * 1000;
      send({ t: 'death', by: N.lastHitBy });
      if (CQB.UI && CQB.UI.toast) CQB.UI.toast('你被击倒，' + RESPAWN_T + ' 秒后复活', 2.5, 1);
    };
    ctx.bus.on('player:down', N._onDown);

    /* 本地开火 → 声播（节流），他人播放远端枪声 + 声纹 */
    N._onFire = function () {
      var now = performance.now();
      if (now - N.shotAt < SHOT_MS) return;
      N.shotAt = now;
      send({ t: 'shot' });
    };
    ctx.bus.on('weapon:fire', N._onFire);

    ensureHud();
    status('房间 ' + N.room + ' · ' + N.team + ' 队 · 你:' + N.name +
           (N.on ? '' : ' · 未连接服务端'));
  };

  /* 每帧：位姿上报 + 化身插值 / 复活 + 本地复活 + HUD */
  N.update = function (dt, ctx) {
    if (!N.active || !N.ctx) return;
    ctx = ctx || N.ctx;
    var P = CQB.Player;

    /* overlay（装备面板 / 设置 / 帮助）打开时暂停：不报位姿、不推化身、不算比赛时间 */
    if (ctx.state.overlay) {
      if (!N.pausedAt) N.pausedAt = performance.now();
      updateHud(ctx);
      return;
    }
    if (N.pausedAt) {
      N.pauseAcc = (N.pauseAcc || 0) + (performance.now() - N.pausedAt);
      N.pausedAt = 0;
    }

    /* 位姿上报（15Hz） */
    if (N.on){
      var now = performance.now();
      if (now - N.poseAt > POSE_MS){
        N.poseAt = now;
        send({
          t: 'pose',
          x: r2(P.pos.x), z: r2(P.pos.z), yaw: r2(P.yaw), pitch: r2(P.pitch),
          vx: r2(P.body.linvel().x), vz: r2(P.body.linvel().z),
          sliding: ctx.state.sliding > 0 ? 1 : 0, ads: P.ads ? 1 : 0
        });
      }
    }

    /* 远端化身：插值 / 倒地计时 / 复活传送 */
    for (var k in N.mates){
      var r = N.mates[k];
      if (r.dead){
        r.deadT -= dt;
        if (r.deadT <= 0){
          r.dead = false; r.root.rotation.x = 0;
          var sp2 = teamSpawn(ctx, r.team, Math.ceil(r.id / 2) || 1);
          r.root.position.x = sp2.x; r.root.position.z = sp2.z;
          r.tx = sp2.x; r.tz = sp2.z;
        }
      } else {
        var kk = 1 - Math.exp(-dt * 12);
        r.root.position.x += (r.tx - r.root.position.x) * kk;
        r.root.position.z += (r.tz - r.root.position.z) * kk;
        var dy = r.tyaw - r.root.rotation.y;
        while (dy > Math.PI) dy -= Math.PI * 2;
        while (dy < -Math.PI) dy += Math.PI * 2;
        r.root.rotation.y += dy * kk;
        r.ref.pos.x = r.root.position.x; r.ref.pos.z = r.root.position.z; r.ref.yaw = r.root.rotation.y;
      }
      if (r.rb){
        r.rb.setNextKinematicTranslation({ x: r.root.position.x, y: CQB.CFG.player.bodyCenter, z: r.root.position.z });
      }
    }

    /* 本地复活：重新应用 Loadout 装备 */
    if (N.localDown && performance.now() >= N.respawnAt){
      N.localDown = false;
      ctx.state.hp = CQB.CFG.player.hp;
      ctx.state.armor = 0;
      var sp3 = teamSpawn(ctx, N.team, Math.ceil(N.id / 2) || 1);
      placeLocal(ctx, sp3, sp3.x, sp3.z * 2);
      P.dead = false;
      if (CQB.UI && CQB.UI.toast) CQB.UI.toast('已复活', 1.5);
      // 复活时重新应用装备（Loadout 已确认则直接 apply，未确认则弹面板）
      if (CQB.Loadout) {
        CQB.Loadout.apply(ctx);
      }
    }

    updateHud(ctx);
  };

  function updateHud(ctx){
    var el = hud(); if (!el || N.ended) return;
    var myA = (N.team === 'A');
    var mine = myA ? N.killsA : N.killsB, foe = myA ? N.killsB : N.killsA;
    var elapsed = (performance.now() - N.startTime - (N.pauseAcc || 0) - (N.pausedAt ? performance.now() - N.pausedAt : 0)) / 1000;
    var remain = Math.max(0, T3_TIME - elapsed);
    var mm = Math.floor(remain / 60), ss = Math.floor(remain % 60);
    var cnt = 1; for (var k in N.mates) cnt++;
    var line = '3v3 ' + N.room + ' · ' + N.team + ' 队:' + N.name +
               '  ' + mine + ' : ' + foe + ' （先到 ' + N.target + '）' +
               '  ' + ('0' + mm).slice(-2) + ':' + ('0' + ss).slice(-2) +
               '  击杀 ' + N.myKills +
               (N.on ? '  在线 ' + cnt + '/6' : '  ⚠未连服务端');
    if (N.localDown) line += '  〔你已倒下，复活中…〕';
    if (el.textContent !== line) el.textContent = line;
  }

  /* 命中入口（Combat.fire netplayer 分支）：★友军伤害关闭 */
  N.localHit = function (ctx, target, part, dmg) {
    if (!N.on || !N.ws) return;
    if (target && target.team === N.team) return;      // 队友：直接吞掉
    send({ t: 'hit', to: target ? target.id : 0, dmg: Math.round(numSafe(dmg)), part: part || 'chest' });
    if (ctx && ctx.bus) ctx.bus.emit('hitmarker', { kill: false, head: part === 'head' });
  };

  /* 射线 predicate 用：该化身是否我方队友（队友不挡子弹） */
  N.isTeammate = function (ref) {
    return !!(ref && ref.team === N.team);
  };

  /* 小地图用：存活的联机队友位置 */
  N.getMatesForMap = function () {
    var out = [];
    for (var k in N.mates) {
      var r = N.mates[k];
      if (!r.dead) out.push({ x: r.root.position.x, z: r.root.position.z, team: r.team, ally: r.ally, name: r.name });
    }
    return out;
  };

  /* 停止/清理 */
  N.stop = function (ctx) {
    if (!N.active) return;
    N.active = false;
    if (N._onDown && ctx && ctx.bus) ctx.bus.off('player:down', N._onDown);
    if (N._onFire && ctx && ctx.bus) ctx.bus.off('weapon:fire', N._onFire);
    for (var k in N.mates) disposeMate(ctx, N.mates[k]);
    N.mates = {};
    var h = hud(); if (h) h.textContent = '';
    var b = banner(); if (b) b.style.display = 'none';
    if (N.ws) { try { N.ws.close(); } catch(e){} N.ws = null; }
    N.on = false;
  };

})(window.CQB);