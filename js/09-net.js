/* =========================================================================
 * 09-net.js — ROOM CQB · 1v1 单挑联机客户端（ES5，零外部资源）
 * -------------------------------------------------------------------------
 * 挂到 window.CQB.Net1v1。房主跑 cqb-server.js（纯中转 + 计分权威），
 * 浏览器通过 WebSocket 通信。两个客户端各自对自己权威（自己移动 / 开火
 * 本地结算），服务端把 A 的 pose 转给 B、B 的转给 A；命中 hit 直接转发
 * 给对方，由对方本地 CQB.Combat.damagePlayer 结算。
 *
 * 与战斗模块的接口（按契约，由 05-combat.js 实现）：
 *   - CQB.Combat.fire 的 netplayer 分支：命中远端化身时调用
 *       CQB.Net1v1.localHit(ctx, target, part, dmg)
 *   - 收到对方 hit 时本模块调用
 *       CQB.Combat.damagePlayer(ctx, dmg, part, 'enemy')   // 仅 1v1：减 hp + emit damage:taken + hp≤0 时 emit player:down
 *   - 本地玩家 hp≤0 时监听 bus 'player:down' 处理死亡 / 3s 后复活 / 发 death
 *
 * 地图接口（由 03c-dock.js 实现）：CQB.Dock.build(ctx) 切到装卸货场地图，
 * 并提供 ctx.map.spawnAtk（单点）/ ctx.map.spawnDef（数组）。
 *
 * 出生：房主(A) 本地出生在 spawnAtk、远端在 spawnDef；客(B) 镜像。
 * 所有逻辑门控在 st.mode === 'duel'，绝不影响训练 / 3v3 团队战。
 * ========================================================================= */
(function (CQB) {
  'use strict';

  /* ---------------- 规则常量（与服务端一致） ---------------- */
  var DUEL_KILLS = 15;     // 先到 15 杀
  var DUEL_TIME  = 300;    // 单局时长（秒）
  var POSE_MS    = 66;     // 位姿上报间隔（≈15Hz）
  var RESPAWN_T  = 3.0;    // 倒地后复活时间（秒）

  /* ---------------- 本地设置 ---------------- */
  function lsGet(k, d){ try { var v = localStorage.getItem(k); return v === null ? d : v; } catch(e){ return d; } }
  function lsSet(k, v){ try { localStorage.setItem(k, v); } catch(e){} }
  function cleanRoom(s){ return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); }
  function r2(v){ return Math.round(v * 100) / 100; }
  function clamp(v, a, b){ return v < a ? a : (v > b ? b : v); }
  function escA(s){ return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  function loadPrefs(){
    Net.room = cleanRoom(lsGet('cqb1v1_room', ''));
    Net.name = (lsGet('cqb1v1_name', '') || 'Player').slice(0, 12);
    Net.host = lsGet('cqb1v1_host', '') || '';   // 空 = 同站点部署（用 location.host）
  }
  function savePrefs(){
    if (Net.room) lsSet('cqb1v1_room', Net.room);
    if (Net.name) lsSet('cqb1v1_name', Net.name);
    lsSet('cqb1v1_host', Net.host || '');
  }

  /* 服务端地址：优先 localStorage 存的地址（像 VR OI 的 relay 思路），
     否则用 location.host（同站点部署时）。mode: 'duel' | 'tdm3'（V0.6）。 */
  function wsUrl(room){
    var base;
    if (Net.host) base = Net.host.replace(/^http/i, 'ws').replace(/\/+$/, '');
    else base = (location.protocol === 'https:' ? 'wss://' : 'ws://') + (location.host || 'localhost');
    return base + '/ws?room=' + encodeURIComponent(room) + '&mode=' + (Net.mode || 'duel');
  }

  /* 远端化身：Babylon 人形 + kinematicPositionBased 胶囊 collider，
     meta={kind:'netplayer', ref} 供本地射线命中后做 bodyPart 判定。 */
  function buildRemote(ctx, x, z, yaw){
    var R = ctx.RAPIER, U = CQB.Util;
    var root = new BABYLON.TransformNode('cqb-net-remote', ctx.scene);
    root.position.set(x, 0, z);
    root.rotation.y = yaw;

    var matEnemy  = U.mat(ctx, '#c0392b');           // 敌方红
    var matSkin   = U.mat(ctx, '#e7c39c');
    var matLimb   = U.mat(ctx, '#cfd6da');

    var body = BABYLON.MeshBuilder.CreateBox('cqb-net-body', { width: 0.56, height: 0.95, depth: 0.34 }, ctx.scene);
    body.position.y = 0.95; body.parent = root; body.isPickable = false; body.material = matEnemy;
    var head = BABYLON.MeshBuilder.CreateBox('cqb-net-head', { width: 0.3, height: 0.3, depth: 0.3 }, ctx.scene);
    head.position.y = 1.58; head.parent = root; head.isPickable = false; head.material = matSkin;
    var armL = BABYLON.MeshBuilder.CreateBox('cqb-net-armL', { width: 0.16, height: 0.7, depth: 0.16 }, ctx.scene);
    armL.position.set(-0.36, 1.1, 0); armL.parent = root; armL.isPickable = false; armL.material = matLimb;
    var armR = BABYLON.MeshBuilder.CreateBox('cqb-net-armR', { width: 0.16, height: 0.7, depth: 0.16 }, ctx.scene);
    armR.position.set(0.36, 1.1, 0); armR.parent = root; armR.isPickable = false; armR.material = matLimb;
    var legL = BABYLON.MeshBuilder.CreateBox('cqb-net-legL', { width: 0.2, height: 0.85, depth: 0.2 }, ctx.scene);
    legL.position.set(-0.15, 0.42, 0); legL.parent = root; legL.isPickable = false; legL.material = matLimb;
    var legR = BABYLON.MeshBuilder.CreateBox('cqb-net-legR', { width: 0.2, height: 0.85, depth: 0.2 }, ctx.scene);
    legR.position.set(0.15, 0.42, 0); legR.parent = root; legR.isPickable = false; legR.material = matLimb;

    /* 胶囊 collider：与本地玩家同尺寸（capsule(halfHeight=0.55, radius=0.32)） */
    var rb = ctx.world.createRigidBody(
      R.RigidBodyDesc.kinematicPositionBased().setTranslation(x, CQB.CFG.player.bodyCenter, z)
    );
    var col = ctx.world.createCollider(
      R.ColliderDesc.capsule(CQB.CFG.player.halfHeight, CQB.CFG.player.radius), rb
    );
    var ref = { footY: 0, yaw: yaw, pos: { x: x, z: z }, dead: false };
    CQB.Physics.register(ctx, col, { kind: 'netplayer', tag: 'netplayer', body: rb, mesh: body, ref: ref });

    return {
      root: root, body: body, head: head, armL: armL, armR: armR, legL: legL, legR: legR,
      rb: rb, col: col, ref: ref,
      id: 0, name: 'Foe',
      tx: x, tz: z, tyaw: yaw,           // 插值目标
      dead: false, deadT: 0, visible: true
    };
  }

  function disposeRemote(ctx, r){
    if (!r) return;
    if (r.rb) CQB.Physics.removeBody(ctx, r.rb);
    if (r.root && r.root.dispose) r.root.dispose(false, false);
  }

  /* 把本地玩家放到指定出生点（绕过 Player.reset 的 spawnAtk 默认） */
  function placeLocal(ctx, sp, faceX, faceZ){
    var P = CQB.Player;
    P.pos.x = sp.x; P.pos.y = CQB.CFG.player.bodyCenter; P.pos.z = sp.z;
    P.body.setTranslation({ x: sp.x, y: CQB.CFG.player.bodyCenter, z: sp.z }, true);
    P.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    if (faceX !== undefined){
      P.yaw = Math.atan2(faceX - sp.x, faceZ - sp.z);
    }
    P.syncCamera(ctx, 0);
  }

  /* ---------------- HUD ---------------- */
  function ensureHud(){
    var el = document.getElementById('cqb1v1-hud');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'cqb1v1-hud';
    el.style.cssText = 'position:fixed;top:8px;left:50%;transform:translateX(-50%);' +
      'z-index:60;font:12px/1.5 Consolas,Menlo,monospace;color:#dfe9f2;' +
      'background:rgba(10,16,22,0.78);border:1px solid #2a3a48;border-radius:8px;' +
      'padding:6px 12px;pointer-events:none;text-align:center;max-width:90vw;' +
      'box-shadow:0 2px 10px rgba(0,0,0,.4);letter-spacing:.3px;';
    var banner = document.createElement('div');
    banner.id = 'cqb1v1-banner';
    banner.style.cssText = 'position:fixed;top:38%;left:50%;transform:translate(-50%,-50%);' +
      'z-index:70;font:600 22px/1.4 Consolas,Menlo,monospace;color:#fff;' +
      'background:rgba(8,12,18,.82);border:1px solid #33485a;border-radius:12px;' +
      'padding:18px 28px;pointer-events:none;text-align:center;display:none;' +
      'text-shadow:0 2px 8px #000;';
    (document.getElementById('cqb-ui') || document.body).appendChild(el);
    (document.getElementById('cqb-ui') || document.body).appendChild(banner);
    return el;
  }
  function hud(){ return document.getElementById('cqb1v1-hud'); }
  function banner(){ return document.getElementById('cqb1v1-banner'); }

  /* ---------------- 模块状态 ---------------- */
  var Net = {
    ws: null, room: '', id: 0, role: 'guest', name: 'Player', host: '',
    mode: 'duel',
    on: false, active: false, ended: false,
    ctx: null, remote: null,
    poseAt: 0, shotAt: 0, startTime: 0,
    killsA: 0, killsB: 0,
    localDown: false, downT: 0, respawnAt: 0,
    _onDown: null, _onFire: null
  };
  CQB.Net1v1 = Net;

  /* ---------------- 连接 ---------------- */
  function connect(role){
    disconnect();
    if (!Net.room) Net.room = genCode();
    Net.role = role;
    var url = wsUrl(Net.room);
    status('正在连接 ' + url + ' …');
    var ws;
    try { ws = new WebSocket(url); } catch(e){ status('连接失败：' + (e && e.message ? e.message : e)); return; }
    Net.ws = ws;
    ws.onopen = function () {
      Net.on = true;
      Net.ws.send(JSON.stringify({ t: 'hello', name: Net.name }));
    };
    ws.onmessage = function (ev) {
      var m = null; try { m = JSON.parse(ev.data); } catch(e){ return; }
      onMsg(m);
    };
    ws.onclose = function () {
      if (Net.ws !== ws) return;
      Net.on = false; Net.ws = null;
      if (!Net.ended){
        if (Net.active) status('连接已断开 —— 单机模式');
        else status('连不上联机服务端 —— 需先运行 server/cqb-server.js（host-1v1.bat）');
      }
    };
    ws.onerror = function () {};
  }

  function disconnect(){
    if (!Net.ws) return;
    var ws = Net.ws; Net.ws = null; Net.on = false;
    try { ws.close(); } catch(e){}
  }

  function send(o){
    if (!Net.ws || Net.ws.readyState !== 1) return;
    try { Net.ws.send(JSON.stringify(o)); } catch(e){}
  }

  function genCode(){
    var A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = '';
    for (var i = 0; i < 4; i++) s += A[(Math.random() * A.length) | 0];
    return s;
  }

  function status(text){
    var el = hud(); if (!el) return;
    el.textContent = text;
  }

  /* ---------------- 消息分发 ---------------- */
  function onMsg(m){
    if (!m || !m.t) return;
    switch (m.t){
      case 'welcome':
        Net.id = m.id | 0; Net.role = m.role; Net.on = true;
        Net.killsA = m.killsA | 0; Net.killsB = m.killsB | 0;
        savePrefs();
        status('房间 ' + m.room + ' · ' + (m.role === 'host' ? '房主 A' : '客 B') +
               ' · 你:' + Net.name + ' · 等待对手…');
        break;
      case 'join':
        onJoin(m.player);
        break;
      case 'leave':
        status('对手离场 —— 本局结束');
        break;
      case 'pose': {
        var r = Net.remote;
        if (r && !r.dead){
          r.tx = m.x; r.tz = m.z; r.tyaw = m.yaw;
          r.ref.pos.x = m.x; r.ref.pos.z = m.z; r.ref.yaw = m.yaw;
        }
        break;
      }
      case 'hit':
        /* 对方打中我：本地结算（减 hp + 受击特效由 Combat 处理） */
        if (CQB.Combat && CQB.Combat.damagePlayer){
          CQB.Combat.damagePlayer(Net.ctx, numSafe(m.dmg), m.part || 'chest', 'enemy');
        }
        break;
      case 'death':
        /* 对方倒下：标记远端化身倒地，3s 后由对方复活（poses 恢复） */
        if (Net.remote){
          Net.remote.dead = true; Net.remote.deadT = RESPAWN_T;
          Net.remote.root.rotation.x = -Math.PI / 2 * 0.85;   // 歪倒姿态
        }
        break;
      case 'score':
        Net.killsA = m.killsA | 0; Net.killsB = m.killsB | 0;
        break;
      case 'shot':
        /* 对方开枪：远端枪声（带位置）→ 声纹条自动捕获 */
        if (Net.remote && CQB.Audio && CQB.Audio.play && !Net.remote.dead){
          CQB.Audio.play('botgun', { pos: { x: Net.remote.ref.pos.x, z: Net.remote.ref.pos.z }, team: 'enemy' });
        }
        break;
      case 'msg':
        if (CQB.UI && CQB.UI.toast) CQB.UI.toast((m.name || '对手') + '：' + m.text, 2.0);
        break;
      case 'end':
        onEnd(m);
        break;
    }
  }

  function numSafe(v){ var n = Number(v); return isFinite(n) ? Math.max(0, n) : 0; }

  function onJoin(p){
    if (!p) return;
    if (!Net.remote){
      var ctx = Net.ctx;
      var mySpawn = (Net.role === 'host') ? ctx.map.spawnAtk : (ctx.map.spawnDef && ctx.map.spawnDef[0]);
      var foeSpawn = (Net.role === 'host')
        ? (ctx.map.spawnDef && ctx.map.spawnDef[0])
        : ctx.map.spawnAtk;
      if (!foeSpawn) foeSpawn = { x: 5, y: 0.9, z: 5 };
      var yaw = Math.atan2(mySpawn.x - foeSpawn.x, mySpawn.z - foeSpawn.z);
      Net.remote = buildRemote(ctx, foeSpawn.x, foeSpawn.z, yaw);
    }
    Net.remote.id = p.id | 0;
    Net.remote.name = p.name || 'Foe';
    Net.remote.root.setEnabled(true);
    Net.remote.dead = false; Net.remote.root.rotation.x = 0;
    Net.startTime = performance.now();   // 满员，计时开始
    status('房间 ' + Net.room + ' · 对手 ' + Net.remote.name + ' 已加入 —— 开打！');
    if (CQB.UI && CQB.UI.toast) CQB.UI.toast('对手 ' + Net.remote.name + ' 加入了 1v1 单挑！', 2.4);
  }

  function onEnd(m){
    Net.ended = true;
    var me = Net.id === 1 ? 'A' : 'B';
    var win = (m.winner === me) ? '你赢了！' : (m.winner === 'draw' ? '平局' : '你输了');
    var reason = m.reason === 'kills' ? '击杀数达标' :
                 m.reason === 'time' ? '时间到' :
                 m.reason === 'leave' ? '对手离开' :
                 m.reason === 'kick' ? (m.why || '被请出') : '对局结束';
    var txt = win + '\n' + reason + '\n比分 ' + Net.killsA + ' : ' + Net.killsB;
    var b = banner();
    if (b){
      b.style.display = 'block';
      b.textContent = txt;
    }
    if (CQB.UI && CQB.UI.toast) CQB.UI.toast(txt.replace(/\n/g, ' · '), 4);
    if (Net.ctx && Net.ctx.bus) Net.ctx.bus.emit('duel:end', { winner: m.winner, reason: m.reason, score: [Net.killsA, Net.killsB] });
    Net.active = false;
    if (Net.remote && Net.ctx) disposeRemote(Net.ctx, Net.remote);
    Net.remote = null;
    try { if (document.exitPointerLock) document.exitPointerLock(); } catch (e) {}
    setTimeout(function () {
      try { if (CQB.UI && CQB.UI.startScreen) CQB.UI.startScreen(CQB.ctx); } catch (e) {}
    }, 4500);
    disconnect();
  }

  /* ---------------- 公共 API ---------------- */
  /* 房主：创建房间并连接（role=host / A） */
  Net.createRoom = function (name, host) {
    loadPrefs();
    if (name) Net.name = String(name).slice(0, 12);
    if (host !== undefined) Net.host = host;
    if (!Net.room) Net.room = genCode();
    connect('host');
    return Net.room;
  };
  /* 客人：加入指定房间（role=guest / B） */
  Net.join = function (room, name, host) {
    Net.room = cleanRoom(room);
    if (name) Net.name = String(name).slice(0, 12);
    if (host !== undefined) Net.host = host;
    loadPrefs();
    connect('guest');
  };

  /* 主流程在 mode==='duel' 时调用：切地图、重置玩家、生成远端化身 */
  Net.start = function (ctx, role) {
    Net.ctx = ctx;
    if (role) Net.role = role;
    Net.active = true;
    Net.ended = false;
    Net.localDown = false;
    Net.killsA = 0; Net.killsB = 0;
    Net.startTime = performance.now();

    if (CQB.Dock && CQB.Dock.build) CQB.Dock.build(ctx);   // 切到装卸货场地图
    CQB.Player.reset(ctx);                                // 本地玩家按 spawnAtk 出生

    /* 房主(A) 出生在 spawnAtk，客(B) 出生在 spawnDef，确保两人分处两端 */
    var mySpawn = (Net.role === 'host') ? ctx.map.spawnAtk
                : (ctx.map.spawnDef && ctx.map.spawnDef[0]);
    var foeSpawn = (Net.role === 'host')
      ? (ctx.map.spawnDef && ctx.map.spawnDef[0])
      : ctx.map.spawnAtk;
    if (mySpawn) placeLocal(ctx, mySpawn, foeSpawn ? foeSpawn.x : mySpawn.x, foeSpawn ? foeSpawn.z : mySpawn.z);

    /* 远端化身：先建在对方出生点（对方进场后显示） */
    if (!Net.remote && foeSpawn){
      var yaw = Math.atan2(mySpawn ? mySpawn.x - foeSpawn.x : 0, mySpawn ? mySpawn.z - foeSpawn.z : 1);
      Net.remote = buildRemote(ctx, foeSpawn.x, foeSpawn.z, yaw);
      Net.remote.root.setEnabled(false);
    }

    ctx.state.phase = 'live';

    /* 监听本地玩家死亡，处理复活 + 上报 death */
    Net._onDown = function () {
      if (!Net.active) return;
      if (Net.localDown) return;
      Net.localDown = true;
      Net.respawnAt = performance.now() + RESPAWN_T * 1000;
      send({ t: 'death' });                       // 通知服务端：对方记 1 杀
      if (CQB.UI && CQB.UI.toast) CQB.UI.toast('你被击倒，' + RESPAWN_T + ' 秒后复活', 2.5, 1);
    };
    ctx.bus.on('player:down', Net._onDown);

    /* 本地开火 → 声播（10Hz 节流），对手播放远端枪声 + 声纹事件 */
    Net._onFire = function () {
      var now = performance.now();
      if (now - Net.shotAt < 100) return;
      Net.shotAt = now;
      send({ t: 'shot' });
    };
    ctx.bus.on('weapon:fire', Net._onFire);

    ensureHud();
    status('房间 ' + Net.room + ' · ' + (Net.role === 'host' ? '房主 A' : '客 B') +
           ' · 你:' + Net.name + (Net.on ? '' : ' · 未连接服务端'));
  };

  /* 每帧：位姿上报（15Hz）+ 远端插值 + 死亡/复活计时 + HUD */
  Net.update = function (dt, ctx) {
    if (!Net.active || !Net.ctx) return;
    ctx = ctx || Net.ctx;
    var P = CQB.Player;

    /* 位姿上报（15Hz 节流） */
    if (Net.on){
      var now = performance.now();
      if (now - Net.poseAt > POSE_MS){
        Net.poseAt = now;
        send({
          t: 'pose',
          x: r2(P.pos.x), z: r2(P.pos.z), yaw: r2(P.yaw), pitch: r2(P.pitch),
          vx: r2(P.body.linvel().x), vz: r2(P.body.linvel().z),
          sliding: ctx.state.sliding > 0 ? 1 : 0, ads: P.ads ? 1 : 0
        });
      }
    }

    /* 远端化身指数插值 */
    var r = Net.remote;
    if (r){
      if (r.dead){
        r.deadT -= dt;
        if (r.deadT <= 0){
          r.dead = false; r.root.rotation.x = 0;
          var fs = (Net.role === 'host') ? (ctx.map.spawnDef && ctx.map.spawnDef[0]) : ctx.map.spawnAtk;
          if (fs){ r.root.position.x = fs.x; r.root.position.z = fs.z; r.tx = fs.x; r.tz = fs.z; }
        }
      } else if (r.root.setEnabled && r.root.isEnabled && r.root.isEnabled()){
        var k = 1 - Math.exp(-dt * 12);
        r.root.position.x += (r.tx - r.root.position.x) * k;
        r.root.position.z += (r.tz - r.root.position.z) * k;
        var dy = r.tyaw - r.root.rotation.y;
        while (dy > Math.PI) dy -= Math.PI * 2;
        while (dy < -Math.PI) dy += Math.PI * 2;
        r.root.rotation.y += dy * k;
        r.ref.pos.x = r.root.position.x; r.ref.pos.z = r.root.position.z; r.ref.yaw = r.root.rotation.y;
      }
      /* 同步 kinematic collider（命中检测用） */
      if (r.rb){
        r.rb.setNextKinematicTranslation({ x: r.root.position.x, y: CQB.CFG.player.bodyCenter, z: r.root.position.z });
      }
    }

    /* 本地死亡 → 3s 后满血复活回出生点 */
    if (Net.localDown && performance.now() >= Net.respawnAt){
      Net.localDown = false;
      ctx.state.hp = CQB.CFG.player.hp;
      ctx.state.armor = 0;
      var sp = (Net.role === 'host') ? ctx.map.spawnAtk : (ctx.map.spawnDef && ctx.map.spawnDef[0]);
      if (sp) placeLocal(ctx, sp, r ? r.root.position.x : sp.x, r ? r.root.position.z : sp.z);
      P.dead = false;
      if (CQB.UI && CQB.UI.toast) CQB.UI.toast('已复活', 1.5);
    }

    updateHud(ctx);
  };

  function updateHud(ctx){
    var el = hud(); if (!el || Net.ended) return;
    var me = Net.id === 1 ? Net.killsA : Net.killsB;
    var foe = Net.id === 1 ? Net.killsB : Net.killsA;
    var remain = Math.max(0, DUEL_TIME - (performance.now() - Net.startTime) / 1000);
    var mm = Math.floor(remain / 60), ss = Math.floor(remain % 60);
    var timeStr = (Net.on ? '' : '⚠未连 ') + ('0' + mm).slice(-2) + ':' + ('0' + ss).slice(-2);
    var line = '1v1 ' + Net.room + ' · ' + (Net.role === 'host' ? 'A' : 'B') + ':' + Net.name +
               '  ' + me + ' : ' + foe + '  ' + timeStr;
    if (Net.localDown) line += '  〔你已倒下，复活中…〕';
    else if (Net.remote && !Net.remote.root.isEnabled()) line += '  〔等待对手〕';
    if (el.textContent !== line) el.textContent = line;
  }

  /* 命中闭环：本地 fire 命中远端化身时由 Combat.fire 的 netplayer 分支调用 */
  Net.localHit = function (ctx, target, part, dmg) {
    if (!Net.on || !Net.ws) return;
    send({ t: 'hit', dmg: Math.round(numSafe(dmg)), part: part || 'chest' });
    /* 本地命中反馈（射手侧命中标记） */
    if (ctx && ctx.bus) ctx.bus.emit('hitmarker', { kill: false, head: part === 'head' });
  };

  /* 聊天 */
  Net.msg = function (text) {
    if (text) send({ t: 'msg', text: String(text).slice(0, 80) });
  };

  /* 停止 / 返回：清化身、断 WS、复位 mode */
  Net.stop = function (ctx) {
    ctx = ctx || Net.ctx;
    if (Net._onDown && ctx && ctx.bus) ctx.bus.off('player:down', Net._onDown);
    if (Net._onFire && ctx && ctx.bus) ctx.bus.off('weapon:fire', Net._onFire);
    Net._onDown = null; Net._onFire = null;
    if (Net.remote && ctx) disposeRemote(ctx, Net.remote);
    Net.remote = null;
    disconnect();
    Net.active = false; Net.on = false; Net.localDown = false; Net.ended = false;
    var b = banner(); if (b) b.style.display = 'none';
    var el = hud(); if (el) el.textContent = '';
    if (ctx && ctx.state) ctx.state.mode = ctx.state.mode; // 由主流程复位 mode，这里不动
  };

  /* 联机连接大厅：创建 / 加入房间（昵称 + 服务器地址 + 房间码）。
     V0.6：mode='duel'（1v1 单挑）| 'tdm3'（3v3 联机团队战），仅文案与
     进场入口不同 —— 连接与持久化共用同一套。 */
  Net.connectUI = function (ctx, mode) {
    loadPrefs();
    Net.mode = (mode === 'tdm3') ? 'tdm3' : 'duel';
    var isT3 = Net.mode === 'tdm3';
    var title = isT3 ? '3v3 联机团队战' : '1v1 单挑联机';
    var rule = isT3
      ? '小镇庭院 · 先到 40 杀 / 5 分钟 · 按进房顺序分队。<br>把房间码发给好友，凑齐 3v3 开打（人少也可先玩）。'
      : '装卸货场 · 先到 15 杀 / 5 分钟。<br>一人「创建房间」，另一人填房间码「加入房间」。';
    var goLabel = isT3 ? '进入 3v3' : '进入单挑';
    function goMatch(){ if (isT3 && CQB.startNet3v3) CQB.startNet3v3(ctx); else CQB.startDuel(ctx); }
    var root = (document.getElementById('cqb-ui') || document.body);
    var old = document.getElementById('cqb-net-lobby');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var box = document.createElement('div');
    box.id = 'cqb-net-lobby';
    box.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;' +
      'background:rgba(6,10,15,.72);font-family:Consolas,Menlo,monospace;';
    root.appendChild(box);
    function close(){ if (box.parentNode) box.parentNode.removeChild(box); }
    function inp(){ return 'width:100%;box-sizing:border-box;background:#0c131a;border:1px solid #2c3b49;' +
      'border-radius:8px;color:#e6eef5;padding:8px 10px;font:13px Consolas,monospace;margin-top:3px;outline:none;'; }
    function btn(c){ return 'flex:1;cursor:pointer;border:none;border-radius:8px;color:#fff;' +
      'padding:9px 0;font:13px Consolas,monospace;background:' + c + ';'; }
    function renderA(){
      var p = document.createElement('div');
      p.style.cssText = 'min-width:330px;max-width:92vw;background:rgba(15,22,30,.97);border:1px solid #2a3a48;' +
        'border-radius:14px;padding:22px 24px;color:#e6eef5;box-shadow:0 14px 44px rgba(0,0,0,.55);';
      p.innerHTML =
        '<div style="font-size:18px;font-weight:600;color:#fff">' + title + '</div>' +
        '<div style="font-size:12px;color:#8294a6;margin:6px 0 12px">' + rule + '</div>' +
        '<div style="font-size:12px;color:#9fb0c0;margin-top:8px">你的昵称</div>' +
        '<input id="nl-name" value="' + escA(Net.name || 'Player') + '" maxlength="12" style="' + inp() + '">' +
        '<div style="font-size:12px;color:#9fb0c0;margin-top:8px">服务器地址（留空=同站点自动）</div>' +
        '<input id="nl-host" value="' + escA(Net.host || '') + '" placeholder="ws://IP:8080 或留空" style="' + inp() + '">' +
        '<div style="font-size:12px;color:#9fb0c0;margin-top:8px">房间码（加入时填，创建可留空自动生成）</div>' +
        '<input id="nl-room" value="' + escA(Net.room || '') + '" maxlength="6" placeholder="4 位房间码" style="' + inp() + ';text-transform:uppercase">' +
        '<div style="display:flex;gap:10px;margin-top:16px">' +
          '<button id="nl-create" style="' + btn('#2e7d5b') + '">创建房间</button>' +
          '<button id="nl-join" style="' + btn('#2f6db0') + '">加入房间</button>' +
          '<button id="nl-cancel" style="' + btn('#3a4654') + '">返回</button>' +
        '</div>' +
        '<div id="nl-msg" style="font-size:12px;color:#ffb4b4;margin-top:10px;min-height:16px"></div>';
      box.innerHTML = ''; box.appendChild(p);
      document.getElementById('nl-cancel').onclick = function () { close(); };
      document.getElementById('nl-create').onclick = function () {
        var code = cleanRoom(document.getElementById('nl-room').value) || genCode();
        var name = (document.getElementById('nl-name').value || 'Player').slice(0, 12);
        var host = (document.getElementById('nl-host').value || '').trim();
        Net.name = name; Net.host = host; Net.room = code;
        lsSet('cqb1v1_name', name); lsSet('cqb1v1_host', host); lsSet('cqb1v1_room', code);
        connect('host');
        renderB(code);
      };
      document.getElementById('nl-join').onclick = function () {
        var code = cleanRoom(document.getElementById('nl-room').value);
        if (!code) { document.getElementById('nl-msg').textContent = '请先填写房间码'; return; }
        var name = (document.getElementById('nl-name').value || 'Player').slice(0, 12);
        var host = (document.getElementById('nl-host').value || '').trim();
        Net.name = name; Net.host = host; Net.room = code;
        lsSet('cqb1v1_name', name); lsSet('cqb1v1_host', host); lsSet('cqb1v1_room', code);
        connect('guest');
        goMatch();
        close();
      };
    }
    function renderB(code){
      var p = document.createElement('div');
      p.style.cssText = 'min-width:330px;max-width:92vw;background:rgba(15,22,30,.97);border:1px solid #2a3a48;' +
        'border-radius:14px;padding:22px 24px;color:#e6eef5;box-shadow:0 14px 44px rgba(0,0,0,.55);text-align:center';
      p.innerHTML =
        '<div style="font-size:18px;font-weight:600;color:#fff">房间已创建</div>' +
        '<div style="font-size:12px;color:#8294a6;margin:8px 0 14px">把房间码发给好友，对方选「加入房间」并输入此码。</div>' +
        '<div style="font-size:34px;font-weight:700;letter-spacing:6px;color:#9fe6b0;margin:6px 0">' + escA(code) + '</div>' +
        '<button id="nl-copy" style="' + btn('#3a4654') + ';margin-bottom:10px">复制房间码</button>' +
        '<button id="nl-go" style="' + btn('#2e7d5b') + '">' + goLabel + '</button>' +
        '<button id="nl-back" style="' + btn('#3a4654') + ';margin-top:10px">返回</button>' +
        '<div id="nl-msg" style="font-size:12px;color:#9fe6b0;margin-top:10px;min-height:16px"></div>';
      box.innerHTML = ''; box.appendChild(p);
      document.getElementById('nl-copy').onclick = function () {
        try { if (navigator.clipboard) navigator.clipboard.writeText(code); } catch (e) {}
        document.getElementById('nl-msg').textContent = '已复制：' + code;
      };
      document.getElementById('nl-go').onclick = function () { goMatch(); close(); };
      document.getElementById('nl-back').onclick = function () { disconnect(); renderA(); };
    }
    renderA();
  };

  /* 设置项（供主流程 / UI 调用，localStorage 持久化） */
  Net.setHost = function (host){ Net.host = host || ''; savePrefs(); };
  Net.setName = function (name){ Net.name = String(name || 'Player').slice(0, 12); savePrefs(); };
  Net.setRoom = function (room){ Net.room = cleanRoom(room); savePrefs(); };
  Net.getRoom = function (){ return Net.room; };
  Net.getState = function (){ return { on: Net.on, active: Net.active, room: Net.room, id: Net.id, role: Net.role, killsA: Net.killsA, killsB: Net.killsB, ended: Net.ended }; };

  loadPrefs();
})(window.CQB);
