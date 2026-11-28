/* =========================================================================
 * 02f-audioviz.js — ROOM CQB · 声纹条（三角洲行动 / 暗区突围风格）
 * -------------------------------------------------------------------------
 * V0.6 新增。思路：包装 CQB.Audio.play，拦截一切「带世界坐标的声音事件」
 * （bot 枪声 / bot 脚步 / 联机远端枪声 / 换弹 / 雷点等），按
 *   - 距离包络（与音效同款 (1-d/maxDist)^2）
 *   - 声像 pan（右向量投影，左负右正）
 *   - 敌我：★只显示敌方动静（队友 / 自己的声音一律不进声纹条）
 * 汇成噪声事件流，驱动底部中央的「声纹波形条」：
 *   - 波形振幅 = 当前噪声包络（有动静立刻起尖峰，指数衰减回落）
 *   - 能量左右偏移 = pan（敌在左 → 波形能量偏左，参考三角洲的声纹表现）
 *   - 颜色：敌方红（队友 / 自身不显示 —— 自家枪声不带 pos，天然过滤）
 * 另在波形条两端画方向箭头：侧后方有敌情时亮起（左响闪左，右响闪右）。
 *
 * 零侵入：不改任何调用点（仅 05c-teamai 的两处声音补 team 标记）；
 * 开关 CFG.hud.audioviz（设置面板可切）；主菜单自动隐藏。
 * ========================================================================= */
(function (CQB) {
  'use strict';

  var W = 380, H = 64;          // 声纹条尺寸（CSS px）
  var BARS = 47;                // 波形柱数
  var BW = 6, GAP = 2;          // 柱宽 / 间隙
  var MAXDIST = 34;             // 与 CFG.audio.maxDist 一致

  var V = {
    cv: null, cx: null,
    level: 0,                   // 当前包络 0..1.2
    pan: 0,                     // 平滑后的左右偏向
    panT: 0,                    // 包络存在的偏向权重（无声音时归中）
    hist: [],                   // {v, team} 采样历史
    noises: [],                 // 活动噪声事件（方向箭头用）
    lastTeam: 0                 // -1 队友 / 1 敌方（最近一次主导）
  };
  CQB.AudioViz = V;

  /* ---------------- DOM ---------------- */
  function ensureDom() {
    if (V.cv) return;
    if (!document.getElementById('cqb-av-style')) {
      var st = document.createElement('style');
      st.id = 'cqb-av-style';
      st.textContent =
        '#cqb-audioviz{position:fixed;bottom:14px;left:50%;transform:translateX(-50%);' +
        'z-index:55;border-radius:10px;border:1px solid rgba(120,150,175,.35);' +
        'background:rgba(8,13,19,.62);display:none;pointer-events:none;}';
      (document.getElementById('cqb-ui') || document.body).appendChild(st);
    }
    V.cv = document.createElement('canvas');
    V.cv.id = 'cqb-audioviz';
    V.cv.width = W; V.cv.height = H;
    V.cv.style.width = W + 'px'; V.cv.style.height = H + 'px';
    (document.getElementById('cqb-ui') || document.body).appendChild(V.cv);
    V.cx = V.cv.getContext('2d');
  }

  /* ---------------- 噪声事件分类 ---------------- */
  var LOUD = {
    gun: 1.0, botgun: 1.0,
    footstep: 0.42,
    reload: 0.28, deny: 0.2, buy: 0.2,
    flash: 0.8, explosion: 1.2, smoke: 0.4,
    impact: 0        /* 自家子弹着弹点（pos=命中点），不计入声纹 */
  };

  function onNoise(id, opt) {
    var lv = LOUD[id] !== undefined ? LOUD[id] : 0.3;
    if (!lv || !opt || !opt.pos) return;
    var P = CQB.Player;
    if (!P || !P.pos || !CQB.Audio.listener) return;
    var L = CQB.Audio.listener;
    var dx = opt.pos.x - L.x, dz = opt.pos.z - L.z;
    var d = Math.hypot(dx, dz);
    if (d < 2.2) return;                              // 贴脸（多半是自己）忽略
    if (opt.team === 'ally') return;                  // ★队友声纹不显示（只提示敌方动静）
    var g = Math.pow(Math.max(0, 1 - d / MAXDIST), 2);
    if (g < 0.004) return;
    var team = opt.team === 'ally' ? -1 : 1;          // 未标注按敌方
    var ev = {
      lv: lv * g * 1.35,
      pan: d > 0.5 ? (dx * L.rx + dz * L.rz) / d : 0, // 右向量投影
      team: team, age: 0
    };
    V.noises.push(ev);
    if (V.noises.length > 24) V.noises.shift();
    V.level = Math.min(1.25, V.level + ev.lv);
    V.pan = V.pan * 0.4 + ev.pan * 0.6;
    V.panT = 1;
    V.lastTeam = team;
  }

  /* ---------------- 包装 Audio.play（一次） ---------------- */
  function wrap() {
    if (!CQB.Audio || CQB.Audio.__vizWrapped) return;
    CQB.Audio.__vizWrapped = true;
    var orig = CQB.Audio.play;
    CQB.Audio.play = function (id, opt) {
      try { onNoise(id, opt); } catch (e) {}
      return orig.apply(this, arguments);
    };
  }

  /* ---------------- 每帧 ---------------- */
  V.update = function (dt, ctx) {
    ensureDom();
    var st = ctx.state;
    var show = CQB.CFG.hud && CQB.CFG.hud.audioviz && !st.overlay &&
               !(CQB.UI && CQB.UI.menuOpen) && !st.settingsOpen && st.phase !== 'loading';
    V.cv.style.display = show ? 'block' : 'none';
    if (!show) return;

    /* 包络衰减 + 噪声事件老化 */
    V.level *= Math.exp(-dt * 2.8);
    if (V.level < 0.003) { V.level = 0; V.panT = Math.max(0, V.panT - dt * 3); }
    for (var i = V.noises.length - 1; i >= 0; i--) {
      V.noises[i].age += dt;
      if (V.noises[i].age > 1.0) V.noises.splice(i, 1);
    }

    /* 采样入历史（每帧一条，保留最近 BARS 条） */
    V.hist.push({ v: V.level, team: V.lastTeam });
    if (V.hist.length > BARS) V.hist.shift();

    var c = V.cx;
    c.clearRect(0, 0, W, H);
    var mid = H / 2;

    /* 噪声能量整体左右偏移：敌在左 → 波形往左挤 */
    var shift = V.pan * 26 * V.panT;

    /* 波形柱（上下对称，三角洲式） */
    for (var b = 0; b < BARS; b++) {
      var s = V.hist[b] || { v: 0, team: 1 };
      var hgt = Math.max(1.5, s.v * (H * 0.36));
      var x = 6 + b * (BW + GAP) + shift;
      if (x < 4 || x > W - BW - 4) continue;
      var flick = s.v > 0.02 ? (0.82 + 0.18 * Math.sin(ctx.time * 40 + b)) : 0.5;
      c.fillStyle = s.team < 0
        ? 'rgba(105,183,255,' + (0.85 * flick) + ')'
        : 'rgba(255,107,87,' + (0.9 * flick) + ')';
      c.fillRect(x, mid - hgt, BW, hgt * 2);
    }

    /* 中线 */
    c.fillStyle = 'rgba(160,180,200,0.28)';
    c.fillRect(4, mid - 0.5, W - 8, 1);

    /* 方向箭头：侧向有动静时在对应端点亮起 */
    for (var n = 0; n < V.noises.length; n++) {
      var ev = V.noises[n];
      if (Math.abs(ev.pan) < 0.28) continue;
      var a = Math.max(0, 1 - ev.age / 1.0);
      var right = ev.pan > 0;
      var ax = right ? W - 12 : 12;
      var dir = right ? 1 : -1;
      c.fillStyle = ev.team < 0
        ? 'rgba(105,183,255,' + a + ')'
        : 'rgba(255,107,87,' + a + ')';
      c.beginPath();
      c.moveTo(ax + 5 * dir, mid - 6);
      c.lineTo(ax + 5 * dir, mid + 6);
      c.lineTo(ax - 4 * dir, mid);
      c.closePath(); c.fill();
    }
  };

  /* 模块加载即包装（晚于 01-core） */
  wrap();
})(window.CQB);
