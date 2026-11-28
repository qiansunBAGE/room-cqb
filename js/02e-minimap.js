/* =========================================================================
 * 02e-minimap.js — ROOM CQB · 小地图（CODM 风格旋转小地图）
 * -------------------------------------------------------------------------
 * V0.6 新增。做法参考 Babylon 官方论坛的成熟结论：静态地图用离屏 canvas
 * 预渲染一次，每帧只做「平移 + 旋转 + drawImage」，比第二相机 / RTT 便宜
 * 得多；小地图随玩家旋转（自机箭头恒指上，COD/CODM 式）。
 *
 * 数据源：ctx.map.walls（03-map.addBox 生成，注释里就写明「同时喂小地图」）。
 * 只画「挡得住站立玩家」的实体（minY<1.55 且 maxY>0.35，与 nav 同判）；
 * 矮掩体（maxY≤1.2）用浅色区分。
 *
 * ★ 隐私规则：绝不显示敌人位置——只画：
 *   - tdm：ctx.bots 里 team==='ally' 且 alive 的队友 bot（蓝点）
 *   - duel3（联机 3v3）：CQB.Net3v3.getTeammates()（蓝点）
 *   出屏队友在边缘画小箭头指示方位。
 *
 * 开关：CFG.hud.minimap（设置面板可切），主菜单 / 结算时自动隐藏。
 * ========================================================================= */
(function (CQB) {
  'use strict';

  var VIEW = 176;          // 小地图边长（CSS px）
  var HALF = VIEW / 2;
  var PPM  = 3.6;          // 屏幕像素 / 米（视野半径 ≈ 24m）
  var SCALE = 3;           // 预渲染 canvas 像素 / 米
  var EDGE = HALF - 10;    // 出屏箭头贴边半径

  var M = {
    mapCv: null,           // 离屏预渲染
    mapOrigin: null,       // 世界 → 预渲染像素 的原点偏移（含 1m 边距）
    cv: null, cx: null,    // 可见 canvas
    inited: false
  };
  CQB.Minimap = M;

  /* ---------------- DOM 注入 ---------------- */
  function ensureDom() {
    if (M.cv) return;
    if (!document.getElementById('cqb-mm-style')) {
      var st = document.createElement('style');
      st.id = 'cqb-mm-style';
      st.textContent =
        '#cqb-minimap{position:fixed;top:12px;left:12px;z-index:55;border-radius:12px;' +
        'border:1px solid rgba(120,150,175,.45);box-shadow:0 3px 14px rgba(0,0,0,.45);' +
        'background:#0b1117;display:none;pointer-events:none;}';
      (document.getElementById('cqb-ui') || document.body).appendChild(st);
    }
    M.cv = document.createElement('canvas');
    M.cv.id = 'cqb-minimap';
    M.cv.width = VIEW; M.cv.height = VIEW;
    M.cv.style.width = VIEW + 'px'; M.cv.style.height = VIEW + 'px';
    (document.getElementById('cqb-ui') || document.body).appendChild(M.cv);
    M.cx = M.cv.getContext('2d');
    M.inited = true;
  }

  /* ---------------- 地图预渲染（map:loaded / 每次切图触发） ---------------- */
  function prerender(ctx) {
    var m = ctx.map;
    if (!m || !m.walls || !m.bounds) return;
    var b = m.bounds, pad = 1;
    var w = Math.ceil((b.maxX - b.minX + pad * 2) * SCALE);
    var h = Math.ceil((b.maxZ - b.minZ + pad * 2) * SCALE);
    if (w <= 0 || h <= 0 || w > 4096 || h > 4096) return;
    var cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    var c = cv.getContext('2d');
    c.fillStyle = '#141c23';
    c.fillRect(0, 0, w, h);
    M.mapOrigin = { x: (b.minX - pad) * SCALE, y: (b.minZ - pad) * SCALE };

    for (var i = 0; i < m.walls.length; i++) {
      var r = m.walls[i];
      /* 与 nav 同判：挡得住站立玩家的才画 */
      if (!(r.minY < 1.55 && r.maxY > 0.35)) continue;
      var low = r.maxY <= 1.2;                      // 矮掩体
      c.fillStyle = low ? '#3c4b57' : '#5a6b78';
      c.fillRect((r.minX - b.minX + pad) * SCALE, (r.minZ - b.minZ + pad) * SCALE,
                 Math.max(1.5, (r.maxX - r.minX) * SCALE), Math.max(1.5, (r.maxZ - r.minZ) * SCALE));
    }
    /* 外框 */
    c.strokeStyle = '#465868'; c.lineWidth = 2;
    c.strokeRect(1, 1, w - 2, h - 2);
    M.mapCv = cv;
  }

  /* ---------------- 工具 ---------------- */
  function norm(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }

  /* 队友列表统一出口：tdm → ally bots；duel3 → 联机队友；其余 → [] */
  function teammates(ctx) {
    var out = [];
    if (ctx.state.mode === 'tdm' && ctx.bots) {
      for (var i = 0; i < ctx.bots.length; i++) {
        var b = ctx.bots[i];
        if (b.team === 'ally' && b.alive !== false && b.pos) {
          out.push({ x: b.pos.x, z: b.pos.z, dead: b.alive === false });
        }
      }
    } else if (ctx.state.mode === 'duel3' && CQB.Net3v3 && CQB.Net3v3.getTeammates) {
      out = CQB.Net3v3.getTeammates();
    }
    return out;
  }

  /* 圆头小箭头（贴边指示出屏队友） */
  function edgeArrow(c, x, y, ang) {
    c.save();
    c.translate(x, y); c.rotate(ang);
    c.fillStyle = '#69b7ff';
    c.beginPath();
    c.moveTo(6, 0); c.lineTo(-4, -4.5); c.lineTo(-4, 4.5);
    c.closePath(); c.fill();
    c.restore();
  }

  /* ---------------- 每帧 ---------------- */
  M.update = function (dt, ctx) {
    if (!M.inited) ensureDom();
    var st = ctx.state;
    var show = CQB.CFG.hud && CQB.CFG.hud.minimap && M.mapCv &&
               !st.overlay && !st.settingsOpen && !(CQB.UI && CQB.UI.menuOpen) && st.phase !== 'loading';
    M.cv.style.display = show ? 'block' : 'none';
    if (!show) return;

    var P = CQB.Player;
    if (!P || !P.pos) return;
    var px = P.pos.x, pz = P.pos.z, yaw = P.yaw || 0;
    var c = M.cx;

    c.clearRect(0, 0, VIEW, VIEW);
    c.fillStyle = '#0b1117';
    c.fillRect(0, 0, VIEW, VIEW);

    /* 旋转角：让玩家朝向恒指屏幕上方（推导见文件头注释） */
    var rot = yaw + Math.PI;
    var k = PPM / SCALE;

    c.save();
    /* 圆角矩形裁剪 */
    c.beginPath();
    var rr = 12;
    c.moveTo(rr, 0);
    c.arcTo(VIEW, 0, VIEW, VIEW, rr);
    c.arcTo(VIEW, VIEW, 0, VIEW, rr);
    c.arcTo(0, VIEW, 0, 0, rr);
    c.arcTo(0, 0, VIEW, 0, rr);
    c.closePath();
    c.clip();

    c.translate(HALF, HALF);
    c.rotate(rot);
    c.scale(k, k);
    c.drawImage(M.mapCv, -(px * SCALE - M.mapOrigin.x), -(pz * SCALE - M.mapOrigin.y));
    c.restore();

    /* 世界 → 小地图屏幕坐标（与上面同一变换，手算点用） */
    function toScreen(wx, wz) {
      var dx = wx - px, dz = wz - pz;
      var cs = Math.cos(rot), sn = Math.sin(rot);
      return { x: HALF + (dx * cs - dz * sn) * PPM, y: HALF + (dx * sn + dz * cs) * PPM };
    }

    /* 视野扇形（自机视野方向提示，CODM 式） */
    c.save();
    c.translate(HALF, HALF);
    c.fillStyle = 'rgba(255,255,255,0.07)';
    c.beginPath();
    c.moveTo(0, 0);
    c.arc(0, 0, 62, -Math.PI / 2 - 0.6, -Math.PI / 2 + 0.6);
    c.closePath();
    c.fill();
    c.restore();

    /* 队友蓝点（★只画队友，绝不画敌人） */
    var mates = teammates(ctx);
    for (var i = 0; i < mates.length; i++) {
      var t = mates[i];
      var s = toScreen(t.x, t.z);
      var dx = s.x - HALF, dy = s.y - HALF;
      var d = Math.hypot(dx, dy);
      if (d <= EDGE) {
        c.fillStyle = '#69b7ff';
        c.strokeStyle = 'rgba(6,12,18,.85)';
        c.lineWidth = 2;
        c.beginPath(); c.arc(s.x, s.y, 4.2, 0, Math.PI * 2); c.fill(); c.stroke();
      } else {
        edgeArrow(c, HALF + dx / d * EDGE, HALF + dy / d * EDGE, Math.atan2(dy, dx));
      }
    }

    /* 自机箭头（白，恒指上） */
    c.save();
    c.translate(HALF, HALF);
    c.fillStyle = '#ffffff';
    c.strokeStyle = 'rgba(6,12,18,.9)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(0, -7); c.lineTo(5.5, 6); c.lineTo(0, 3); c.lineTo(-5.5, 6);
    c.closePath(); c.fill(); c.stroke();
    c.restore();

    /* 北向指示：把「北」画到旋转后的正确位置 */
    var n = toScreen(px, pz - 6);      // 北 = -Z 方向取一点
    var nx = n.x - HALF, ny = n.y - HALF;
    var nd = Math.hypot(nx, ny) || 1;
    c.save();
    c.translate(HALF + nx / nd * (EDGE - 2), HALF + ny / nd * (EDGE - 2));
    c.fillStyle = '#9fe6b0';
    c.font = 'bold 10px Consolas,monospace';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('N', 0, 0);
    c.restore();
  };

  /* 事件：切图后重预渲染（由 08-main 注册或此处直接挂 bus） */
  CQB.registerLate = CQB.registerLate || {};
  M.hookBus = function (ctx) {
    if (!ctx || !ctx.bus) return;
    ctx.bus.on('map:loaded', function () { M.mapCv = null; });
    /* map:loaded 由 Map.buildWhitebox 发出；factory/dock/nuketown 走 addBox 路径
       时地图内容在 build 返回前就绪 —— 保险起见每帧发现 walls 变化也重建 */
    M._wallCount = -1;
  };

  /* 每帧开头（update 内）：walls 数量变了 → 重预渲染 */
  var _origUpdate = M.update;
  M.update = function (dt, ctx) {
    if (!M.inited) ensureDom();
    var wc = ctx.map && ctx.map.walls ? ctx.map.walls.length : -1;
    if (wc !== M._wallCount) {
      M._wallCount = wc;
      if (wc > 0) prerender(ctx);
    }
    _origUpdate(dt, ctx);
  };
})(window.CQB);
