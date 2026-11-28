#!/usr/bin/env node
/* =========================================================
   cqb-server.js — ROOM CQB · 1v1 单挑联机服务端（零依赖，Node 12+）
   ---------------------------------------------------------
   复用 VR OI 的 RFC6455 手写握手 / 帧编解码（http + crypto，不引 npm）。
   房间制：每个房间最多 2 人（1v1）。纯中转 + 计分权威。

   协议：JSON over WebSocket，端点 /ws?room=XXXX
    客户端 → 服务端：
      hello {name}                  进场（URL 带 room；第一个进来的为房主 A）
      pose  {x,z,yaw,pitch,vx,vz,sliding,ads}   位姿上报（≈15Hz）
      hit   {dmg, part}             命中上报（命中对方时由本地结算后发送）
      death                          倒下（本地 hp≤0 时发送，对方记 1 杀）
      msg   {text}                  聊天
    服务端 → 客户端：
      welcome {id, role, room, n, cap, lan}    进场确认
      join    {player}              对方进场
      leave   {id}                  对方离场
      pose    {id, ...}            转发对方位姿
      hit     {from, dmg, part}    转发命中（from=出手方 id）
      death   {id}                  对方倒下
      score   {killsA, killsB}      计分（收到 death 时更新）
      end     {winner, reason}      胜负（winner: A/B/draw；reason: kills/time/leave）
      msg     {id, name, text}      聊天转发

   计分权威：两个客户端各自对自己权威（自己移动 / 开火本地结算），
   服务端把 A 的 pose 转给 B、B 的转给 A；命中 hit 直接转发给
   对方，由对方本地 damagePlayer 结算；服务端维护每边 kills
   （收到对方 death 时 +1），先到 CFG.duel.kills（默认 15）或时间到
   （默认 300s）判胜负并 end。断线：另一人判胜。

   CLI： node cqb-server.js --port=8080
   ========================================================= */
'use strict';

const http  = require('http');
const crypto = require('crypto');
const os    = require('os');
const urlMod = require('url');

/* ---------------- 启动参数 ---------------- */
const OPT = { port: 8080 };
for (const a of process.argv.slice(2)){
  if (a.indexOf('--port=') === 0){
    const v = parseInt(a.slice(7), 10);
    if (v > 0 && v < 65536) OPT.port = v;
  } else if (a === '-h' || a === '--help'){
    console.log('用法: node cqb-server.js [--port=8080]');
    process.exit(0);
  }
}

/* ---------------- 规则常量（按房间 mode 区分） ----------------
   mode=duel（默认）：1v1 单挑，cap 2，先到 15 杀
   mode=tdm3       ：3v3 团队战，cap 6，先到 40 杀（分队：进房序号
                     1,3,5 → A 队；2,4,6 → B 队，与 id 奇偶一致）       */
const DUEL_CAP   = 2;       // 1v1 每房间人数上限
const DUEL_KILLS = 15;      // 1v1 先到 15 杀判胜
const TDM3_CAP   = 6;       // 3v3 每房间人数上限
const TDM3_KILLS = 40;      // 3v3 先到 40 杀判胜（队伍总击杀）
const ROOM_TIME  = 300;     // 单局时长（秒），时间到比击杀数

/* ---------------- 小工具 ---------------- */
function r2(v){ return Math.round(v * 100) / 100; }
function num(v){ const n = Number(v); return isFinite(n) ? n : 0; }
function int(v){ const n = parseInt(v, 10); return isNaN(n) ? 0 : n; }
function cleanGid(s){
  return String(s === undefined || s === null ? '' : s)
    .toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}
function cleanName(s){
  return String(s === undefined || s === null ? '' : s)
    .replace(/\s+/g, ' ').trim().slice(0, 12) || 'Player';
}
function ts(){ const d = new Date(); return ('0' + d.getHours()).slice(-2) + ':' +
  ('0' + d.getMinutes()).slice(-2) + ':' + ('0' + d.getSeconds()).slice(-2); }
function lanUrls(){
  const out = [];
  const ifs = os.networkInterfaces();
  for (const k in ifs) for (const it of ifs[k]){
    if (it.family === 'IPv4' && !it.internal) out.push('http://' + it.address + ':' + OPT.port);
  }
  return out;
}
const LAN = lanUrls();

/* =========================================================
   WebSocket（RFC 6455，手写）—— 复用 VR OI 实现
   ========================================================= */
const WSGUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

class WsConn {
  constructor(sock){
    this.sock = sock;
    this.buf = Buffer.alloc(0);
    this.frag = null;
    this.alive = true;
    this.room = '';
    this.pid = 0;                // 在本房间里的玩家 id（1=A 房主，2=B 客）
    sock.on('error', () => this.drop());
    sock.on('close', () => this.drop());
    /* 对端发 FIN 时只触发 'end'，不监听会卡在 CLOSE_WAIT 导致座位泄漏 */
    sock.on('end', () => this.drop());
    sock.on('data', c => this.feed(c));
  }
  feed(c){
    if (!this.alive) return;
    this.buf = this.buf.length ? Buffer.concat([this.buf, c]) : c;
    if (this.buf.length > (1 << 20)){ this.drop(); return; }
    for (;;){
      const f = this.readFrame();
      if (!f) break;
      if (!this.handleFrame(f)) break;
    }
  }
  readFrame(){
    const b = this.buf;
    if (b.length < 2) return null;
    const fin  = (b[0] & 0x80) !== 0;
    const op   = b[0] & 0x0f;
    const mask = (b[1] & 0x80) !== 0;
    let len = b[1] & 0x7f;
    let off = 2;
    if (len === 126){
      if (b.length < off + 2) return null;
      len = b.readUInt16BE(off); off += 2;
    } else if (len === 127){
      if (b.length < off + 8) return null;
      const big = b.readBigUInt64BE(off); off += 8;
      if (big > BigInt(1 << 22)){ this.drop(); return null; }
      len = Number(big);
    }
    let mk = null;
    if (mask){
      if (b.length < off + 4) return null;
      mk = b.slice(off, off + 4); off += 4;
    }
    if (b.length < off + len) return null;
    let payload = b.slice(off, off + len);
    if (mk){
      const p = Buffer.allocUnsafe(len);
      for (let i = 0; i < len; i++) p[i] = payload[i] ^ mk[i & 3];
      payload = p;
    }
    this.buf = b.slice(off + len);
    return { fin, op, payload };
  }
  handleFrame(f){
    const op = f.op;
    if (op === 0x8){ try { this.sendFrame(0x8, f.payload); } catch(e){} this.drop(); return false; }
    if (op === 0x9){ try { this.sendFrame(0xA, f.payload); } catch(e){} return true; }
    if (op === 0xA) return true;
    if (op === 0x1 || op === 0x2 || op === 0x0){
      if (op === 0x0){
        if (!this.frag) return true;
        this.frag.chunks.push(f.payload);
        if (!f.fin) return true;
        const msg = Buffer.concat(this.frag.chunks);
        const cop = this.frag.op;
        this.frag = null;
        this.onMessage(cop, msg);
        return true;
      }
      if (!f.fin){ this.frag = { op, chunks: [f.payload] }; return true; }
      this.onMessage(op, f.payload);
      return true;
    }
    return true;
  }
  onMessage(op, payload){
    if (op !== 0x1) return;
    let m = null;
    try { m = JSON.parse(payload.toString('utf8')); } catch(e){ return; }
    if (!m || typeof m.t !== 'string') return;
    try { onConnMsg(this, m); } catch(e){ console.error(e); }
  }
  send(obj){
    if (!this.alive) return;
    try { this.sendFrame(0x1, Buffer.from(JSON.stringify(obj), 'utf8')); } catch(e){}
  }
  sendFrame(op, payload){
    if (!this.alive) return;
    const len = payload.length;
    let head;
    if (len < 126){ head = Buffer.alloc(2); head[1] = len; }
    else if (len < 65536){
      head = Buffer.alloc(4); head[1] = 126; head.writeUInt16BE(len, 2);
    } else {
      head = Buffer.alloc(10); head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2);
    }
    head[0] = 0x80 | op;
    try { this.sock.write(Buffer.concat([head, payload])); } catch(e){}
  }
  finish(){ try { this.sock.end(); } catch(e){} }
  drop(){
    if (!this.alive) return;
    this.alive = false;
    try { this.sock.destroy(); } catch(e){}
    try { onConnDrop(this); } catch(e){ console.error(e); }
  }
}

/* =========================================================
   房间（每房最多 2 人）
   ========================================================= */
const rooms = new Map();          // gid -> Room

class Room {
  constructor(gid, mode){
    this.gid = gid;
    this.mode = mode === 'tdm3' ? 'tdm3' : 'duel';   // 房间模式（首个进房者决定）
    this.cap = this.mode === 'tdm3' ? TDM3_CAP : DUEL_CAP;
    this.target = this.mode === 'tdm3' ? TDM3_KILLS : DUEL_KILLS;
    this.players = new Map();      // id(1..cap) -> {id,name,team,conn,pose}
    this.kills = { a: 0, b: 0 };   // A / B 队（1v1 即两人）击杀数
    this.startedAt = 0;            // 第 2 人进场即开始计时
    this.ended = false;
  }
  get n(){ return this.players.size; }
}

function teamOf(id){ return (id % 2 === 1) ? 'A' : 'B'; }
function otherId(id){ return id === 1 ? 2 : 1; }

function pubPlayer(p){
  return { id: p.id, name: p.name, team: p.team, x: r2(p.pose.x), z: r2(p.pose.z),
           yaw: r2(p.pose.yaw), pitch: r2(p.pose.pitch) };
}

function finishJoin(room, conn, id, name){
  const p = { id, name, team: teamOf(id), conn,
              pose: { x: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0, sliding: 0, ads: 0 } };
  room.players.set(id, p);
  conn.pid = id;
  conn.send({ t: 'welcome', id, team: p.team,
              role: id === 1 ? 'host' : 'guest', mode: room.mode,
              room: room.gid, n: room.n, cap: room.cap, target: room.target,
              lan: LAN, killsA: room.kills.a, killsB: room.kills.b });
  console.log(ts() + ' [room ' + room.gid + '] ' + name + ' 进场 → ' +
              (room.mode === 'tdm3' ? p.team + ' 队' : (id === 1 ? '房主 A' : '客 B')) +
              '（' + room.n + '/' + room.cap + '）');
  /* 通知双方彼此进场（互相可见；3v3 按队染色） */
  for (const q of room.players.values()){
    if (q.id === id) continue;
    conn.send({ t: 'join', player: pubPlayer(q) });
    q.conn.send({ t: 'join', player: pubPlayer(p) });
  }
  if (room.n >= 2 && !room.startedAt){
    room.startedAt = Date.now();
    console.log(ts() + ' [room ' + room.gid + '] 开局（' + room.n + '/' + room.cap +
                '），计时开始');
  }
}

function removePlayer(room, id){
  if (!room.players.has(id)) return;
  room.players.delete(id);
  /* 通知剩余玩家有人离场 */
  const leaveMsg = { t: 'leave', id: id };
  for (const q of room.players.values()) q.conn.send(leaveMsg);
  if (room.players.size === 0){ rooms.delete(room.gid); return; }
  /* 只剩 1 人（或 1v1 剩 1 人）：剩者判胜 */
  if (room.players.size <= 1){
    const left = room.players.values().next().value;
    endRoom(room, left.team, 'leave');
  }
}

function endRoom(room, winner, reason){
  if (room.ended) return;
  room.ended = true;
  const msg = { t: 'end', winner: winner, reason: reason,
                killsA: room.kills.a, killsB: room.kills.b };
  for (const p of room.players.values()){
    if (p.conn) p.conn.send(msg);
  }
  console.log(ts() + ' [room ' + room.gid + '] 结束：胜者 ' + winner +
              '（' + reason + '） ' + room.kills.a + ':' + room.kills.b);
  rooms.delete(room.gid);
}

function sendScore(room){
  const msg = { t: 'score', killsA: room.kills.a, killsB: room.kills.b };
  for (const p of room.players.values()) p.conn.send(msg);
}

/* =========================================================
   连接消息处理
   ========================================================= */
function onConnMsg(conn, m){
  if (m.t === 'hello'){ onHello(conn, m); return; }
  const room = rooms.get(cleanGid(conn.room));
  if (!room || room.ended) return;
  const p = room.players.get(conn.pid);
  if (!p) return;
  switch (m.t){
    case 'pose': {
      p.pose.x = num(m.x); p.pose.z = num(m.z); p.pose.yaw = num(m.yaw);
      p.pose.pitch = num(m.pitch); p.pose.vx = num(m.vx); p.pose.vz = num(m.vz);
      p.pose.sliding = m.sliding ? 1 : 0; p.pose.ads = m.ads ? 1 : 0;
      const fwd = { t: 'pose', id: p.id, x: r2(p.pose.x), z: r2(p.pose.z),
                    yaw: r2(p.pose.yaw), pitch: r2(p.pose.pitch),
                    vx: r2(p.pose.vx), vz: r2(p.pose.vz),
                    sliding: p.pose.sliding, ads: p.pose.ads };
      for (const q of room.players.values()){
        if (q.id !== conn.pid && q.conn) q.conn.send(fwd);
      }
      break;
    }
    case 'hit': {
      /* 命中上报：带目标 id（3v3 多人），转发给被命中者本地结算 */
      const o = room.players.get(int(m.to));
      if (o && o.conn && o.id !== conn.pid){
        o.conn.send({ t: 'hit', from: p.id,
                      dmg: Math.max(0, Math.round(num(m.dmg))),
                      part: String(m.part || 'chest') });
      }
      break;
    }
    case 'shot': {
      /* 开枪声播（10Hz 客户端节流）：别人播放远端枪声 + 声纹事件 */
      const fwd = { t: 'shot', from: p.id };
      for (const q of room.players.values()){
        if (q.id !== conn.pid && q.conn) q.conn.send(fwd);
      }
      break;
    }
    case 'death': {
      /* 倒下者 = 发送方；击杀者 = m.by（最后命中者），其队伍 +1 */
      const killer = room.players.get(int(m.by));
      const kteam = killer ? killer.team : teamOf(otherId(conn.pid));
      if (kteam === 'A') room.kills.a++; else room.kills.b++;
      const fwd = { t: 'death', id: p.id, by: killer ? killer.id : 0 };
      for (const q of room.players.values()) q.conn.send(fwd);
      sendScore(room);
      if (room.kills.a >= room.target || room.kills.b >= room.target){
        endRoom(room, room.kills.a >= room.target ? 'A' : 'B', 'kills');
      }
      break;
    }
    case 'msg': {
      const text = String(m.text === undefined ? '' : m.text).slice(0, 80);
      if (!text) break;
      const fwd = { t: 'msg', id: p.id, name: p.name, text: text };
      for (const q of room.players.values()){
        if (q.id !== conn.pid && q.conn) q.conn.send(fwd);
      }
      break;
    }
  }
}

function onHello(conn, m){
  if (conn.pid) return;
  const gid = cleanGid(conn.room);
  if (!gid){ kick(conn, '缺少房间号'); return; }
  let room = rooms.get(gid);
  if (room && room.ended){ rooms.delete(gid); room = null; }
  if (!room){
    room = new Room(gid, conn.mode);
    rooms.set(gid, room);
  }
  /* 后来者与房间模式不符（1v1 房进了 tdm3 请求）：按房间模式处理 */
  if (room.n >= room.cap){ kick(conn, '房间已满（' + room.cap + ' 人）'); return; }
  const id = room.n + 1;                       // 1=房主；3v3 按 id 奇偶分队
  finishJoin(room, conn, id, cleanName(m.name));
}

function kick(conn, why){
  if (!conn.alive) return;
  conn.send({ t: 'end', winner: 'draw', reason: 'kick', why: why, killsA: 0, killsB: 0 });
  conn.finish();
}

function onConnDrop(conn){
  const pid = conn.pid;
  conn.pid = 0;
  if (!pid) return;
  const room = rooms.get(cleanGid(conn.room));
  if (room) removePlayer(room, pid);
}

/* =========================================================
   HTTP + WS 升级
   ========================================================= */
const server = http.createServer((req, res) => {
  const pth = urlMod.parse(req.url).pathname;
  if (pth === '/healthz'){
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size,
                             modes: ['duel', 'tdm3'] }));
    return;
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('ROOM CQB server — WebSocket endpoint: /ws?room=XXXX&mode=duel|tdm3');
});

server.on('clientError', (err, socket) => {
  try { socket.destroy(); } catch(e){}
});

server.on('upgrade', (req, socket) => {
  const u = urlMod.parse(req.url, true);
  if (u.pathname !== '/ws'){ socket.destroy(); return; }
  const key = req.headers['sec-websocket-key'];
  if (!key || String(req.headers.upgrade || '').toLowerCase() !== 'websocket'){
    socket.destroy(); return;
  }
  const accept = crypto.createHash('sha1').update(key + WSGUID).digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\n' +
               'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
               'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  const conn = new WsConn(socket);
  conn.room = cleanGid(u.query.room);
  conn.mode = (u.query.mode === 'tdm3') ? 'tdm3' : 'duel';
  console.log('[ws] 新连接 room=' + (conn.room || '-') + ' mode=' + conn.mode);
});

server.listen(OPT.port, () => {
  console.log('');
  console.log('  ROOM CQB · 联机服务端（零依赖）');
  console.log('  --------------------------------------------');
  console.log('  端口：' + OPT.port);
  console.log('  1v1 单挑：/ws?room=XXXX          先到 ' + DUEL_KILLS + ' 杀');
  console.log('  3v3 团队：/ws?room=XXXX&mode=tdm3 先到 ' + TDM3_KILLS + ' 杀');
  console.log('  时长：' + ROOM_TIME + ' 秒，时间到比击杀数');
  if (LAN.length){
    console.log('  本机地址（局域网联机用）：');
    for (const a of LAN) console.log('    ' + a);
  } else {
    console.log('  本机地址：http://127.0.0.1:' + OPT.port + '（没找到局域网 IP）');
  }
  console.log('  --------------------------------------------');
  console.log('');
});

/* 时间到判负：每秒检查一次满员房间的计时 */
setInterval(() => {
  const now = Date.now();
  for (const room of Array.from(rooms.values())){
    if (room.ended || !room.startedAt) continue;
    if (now - room.startedAt >= ROOM_TIME * 1000){
      let winner = 'draw';
      if (room.kills.a > room.kills.b) winner = 'A';
      else if (room.kills.b > room.kills.a) winner = 'B';
      endRoom(room, winner, 'time');
    }
  }
}, 1000);
