/* =========================================================================
 * 04c-scope.js — 真正的光学准镜（v1.0）
 * -------------------------------------------------------------------------
 * 之前开镜的毛病：狙击枪 ADS 只是把白盒镜筒抬到屏幕中心，实心盒子糊住视野，
 * 既没有放大也没有准镜视场。这里改成 CoD / 真实狙击镜的做法：
 *
 *   1) 真实变焦：把相机 FOV 收到 base / zoom（operator 6×、AUTO-SNIPER 4×、
 *      DMR 3×）。用 FOV 收窄来放大是逐像素真实渲染，不是贴图拉伸，不会糊。
 *   2) 真实视场遮罩：圆外全黑（box-shadow 扩散铺满）+ 镜筒内壁暗角 +
 *      镜片边缘色散，只剩一个圆形光学视场。
 *   3) 分划板：十字 + 密位刻度 + 下方测距梯 + 中心红点，SVG 画，缩放不糊。
 *   4) 手感：开镜时鼠标灵敏度按倍率缩放（不然 6× 下动一下就飞出画面）、
 *      分划板随呼吸轻微游走、开火后坐把分划板顶一下再回正。
 *   5) 枪模在 k>0.5 时整体隐藏 —— 这才是"不挡视线"。
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var U = CQB.Util;

  /* 各枪倍率写进 CFG.weapons[*].zoom（0 = 机瞄，无准镜遮罩） */
  function zoomOf(ctx) {
    var W = CQB.CFG.weapons[ctx.state.weapon];
    return (W && W.zoom) || 0;
  }
  function smoothstep(x) { return x * x * (3 - 2 * x); }

  var S = {
    t: 0,               /* 0..1 开镜进度 */
    zoom: 1,
    el: null,
    reticle: null,
    zoomLabel: null,
    nameLabel: null,
    flashEl: null,
    flashT: 0,
    _lastZoom: 0,

    init: function (dt, ctx) {
      this.t = 0; this.zoom = 1; this._lastZoom = 0;
      ctx.state.scopeT = 0;
      this.build();
    },

    build: function () {
      var host = document.getElementById('cqb-ui') || document.body;
      var el = document.createElement('div');
      el.id = 'cqb-scope';
      el.className = 'hide';
      /* 分划板：视图 1000x1000，中心 500,500。细线 + 密位点 + 下方测距梯 */
      var dots = '';
      for (var i = 1; i <= 5; i++) {
        var d = i * 62;
        dots += '<circle cx="500" cy="' + (500 + d) + '" r="4.2" fill="#0d0f12"/>';
        dots += '<circle cx="' + (500 + d) + '" cy="500" r="4.2" fill="#0d0f12"/>';
        dots += '<circle cx="' + (500 - d) + '" cy="500" r="4.2" fill="#0d0f12"/>';
      }
      var ticks = '';
      for (var j = 1; j <= 8; j++) {
        var y = 500 + j * 62;
        var w = j % 2 === 0 ? 26 : 16;
        ticks += '<line x1="' + (500 - w) + '" y1="' + y + '" x2="' + (500 + w) + '" y2="' + y + '" stroke="#0d0f12" stroke-width="2.4"/>';
      }
      el.innerHTML =
        '<div class="sc-hole"></div>' +
        '<div class="sc-glass"></div>' +
        '<svg class="sc-reticle" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid meet">' +
          '<g class="sc-ret-g">' +
            '<line x1="500" y1="60"  x2="500" y2="430" stroke="#0d0f12" stroke-width="3"/>' +
            '<line x1="500" y1="570" x2="500" y2="600" stroke="#0d0f12" stroke-width="3"/>' +
            '<line x1="60"  y1="500" x2="430" y2="500" stroke="#0d0f12" stroke-width="3"/>' +
            '<line x1="570" y1="500" x2="940" y2="500" stroke="#0d0f12" stroke-width="3"/>' +
            '<line x1="500" y1="60"  x2="500" y2="430" stroke="rgba(255,255,255,.35)" stroke-width="1"/>' +
            '<line x1="60"  y1="500" x2="430" y2="500" stroke="rgba(255,255,255,.3)" stroke-width="1"/>' +
            dots + ticks +
            '<circle cx="500" cy="500" r="6" fill="#ff2b3d"/>' +
            '<circle cx="500" cy="500" r="2" fill="#ffe9ec"/>' +
          '</g>' +
        '</svg>' +
        '<div class="sc-info"><b class="sc-zoom">6×</b><span class="sc-name">OPERATOR</span></div>' +
        '<div class="sc-flash"></div>';
      host.appendChild(el);
      this.el = el;
      this.reticle = el.querySelector('.sc-reticle');
      this.retG = el.querySelector('.sc-ret-g');
      this.zoomLabel = el.querySelector('.sc-zoom');
      this.nameLabel = el.querySelector('.sc-name');
      this.flashEl = el.querySelector('.sc-flash');
    },

    /* 退出对局 / 换地图时收镜 */
    reset: function (ctx) {
      this.t = 0; this.flashT = 0;
      if (ctx && ctx.state) ctx.state.scopeT = 0;
      if (this.el) this.el.classList.add('hide');
      if (CQB.Player) CQB.Player.sensMul = 1;
    },

    update: function (dt, ctx) {
      if (!this.el) this.build();
      var st = ctx.state, P = CQB.Player, cam = ctx.camera;
      if (!P || !cam) return;

      var zoom = zoomOf(ctx);
      var blocked = st.overlay || st.buyOpen || st.helpOpen || st.settingsOpen ||
                    st.phase === 'loading' || P.dead;
      var want = zoom > 0 && P.ads && !blocked;

      /* 换枪 / 从带镜枪切走时立即收镜，避免圆窗残留上一把枪的倍率 */
      if (zoom !== this._lastZoom) {
        if (!zoom) this.t = 0;
        this._lastZoom = zoom;
        if (this.zoomLabel && zoom) {
          this.zoomLabel.textContent = zoom + '×';
          var W = CQB.CFG.weapons[st.weapon];
          this.nameLabel.textContent = W ? W.name.split(' ')[0] : '';
        }
      }

      /* v1.2：镜筒展开速度跟随该枪的开镜时间，和机瞄/红点用的是同一张表 */
      var at = (CQB.ViewModel && CQB.ViewModel.adsTimeFor) ? CQB.ViewModel.adsTimeFor(st.weapon) : 0.28;
      var ks = 1 - Math.exp(-dt * (want ? 3 / at : 3 / (at * 0.7)));
      var prev = this.t;
      this.t = U.lerp(this.t, want ? 1 : 0, ks);
      var k = smoothstep(U.clamp(this.t, 0, 1));
      st.scopeT = k;

      /* 开镜 / 收镜那一下的镜片反光 + 机械声 */
      if (prev < 0.5 && this.t >= 0.5) {
        this.flashT = 0.16;
        if (CQB.Audio && CQB.Audio.tone) CQB.Audio.tone(2100, 0.05, 0.09, 'square');
      } else if (prev > 0.5 && this.t <= 0.5) {
        if (CQB.Audio && CQB.Audio.tone) CQB.Audio.tone(1200, 0.05, 0.07, 'square');
      }

      /* ---- 真实变焦：FOV 收窄到 base / zoom ---- */
      var base = (st.fov || 1.15) * (st.ultFovMul || 1);
      var adsFov = base * 0.88;
      var zFov = Math.max(0.085, base / Math.max(1, zoom || 1));
      if (k > 0.001) cam.fov = U.lerp(adsFov, zFov, k);

      /* ---- 灵敏度按倍率缩放（6× 时只有 1/4.7） ---- */
      P.sensMul = U.lerp(1, 1 / Math.max(1, (zoom || 1) * 0.78), k);

      /* ---- 遮罩 / 分划板 ---- */
      var show = k > 0.02;
      this.el.classList.toggle('hide', !show);
      if (!show) return;
      this.el.style.opacity = k.toFixed(3);
      /* CODM 推镜：镜筒从"罩住整屏"收到 64vmin 的圆窗，进出都有收放感 */
      var dia = 64 + (1 - k) * 86;
      this.el.style.setProperty('--sc-d', dia.toFixed(1) + 'vmin');

      /* 分划板游走：呼吸 + 开火后坐（读 ViewModel 弹簧） */
      var vm = CQB.ViewModel || {};
      var rc = vm.rc || 0, rp = vm.rp || 0;
      var breathe = Math.sin((vm.t || 0) * 1.9) * 5.5 * (1 - 0.4 * k) + Math.cos((vm.t || 0) * 1.1) * 3.2;
      var swayX = (U.clamp((ctx.input.lookX || 0) * -0.16, -14, 14));
      var swayY = (U.clamp((ctx.input.lookY || 0) * -0.12, -10, 10));
      var ox = swayX + breathe * 0.45 + rc * 26;
      var oy = swayY + breathe + rp * 90;
      if (this.retG) this.retG.setAttribute('transform', 'translate(' + ox.toFixed(2) + ',' + oy.toFixed(2) + ')');

      /* 镜片反光衰减 */
      if (this.flashT > 0) {
        this.flashT = Math.max(0, this.flashT - dt);
        this.flashEl.style.opacity = (this.flashT / 0.16 * 0.85 * k).toFixed(3);
      } else if (this.flashEl) {
        this.flashEl.style.opacity = '0';
      }
    }
  };

  CQB.Scope = S;
})(window.CQB);
