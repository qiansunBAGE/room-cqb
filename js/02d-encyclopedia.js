/* =========================================================================
 * 02d-encyclopedia.js — 武器图鉴（CODM 风格身体部位伤害图）
 * -------------------------------------------------------------------------
 * 自包含：自己注入 <style id="cqb-enc-style">，全屏面板全部动态创建，
 * 不依赖 css/hud.css（与 02c-tdmhud.js 同一思路），本地版与 Babylon
 * Playground 版都能直接工作。
 * 数据来源（按契约使用，由其它模块填充）：
 *   - CFG.weapons[id]：name/price/dmg/rpm/mag/reserve/auto/spread/reload/
 *     range/recoil/type/parts（parts = {head,neck,chest,stomach,arm,leg,foot} 倍率）
 *   - CFG.bodyParts：7 区域 {label,color,min,max,side?,dx?}
 * 缺失时做防御性合成，保证页面不崩。零外部资源：人体图用纯 SVG 绘制。
 * ========================================================================= */
(function (CQB) {
  'use strict';

  var STYLE_ID = 'cqb-enc-style';
  var ENC_ID = 'cqb-enc';

  /* 部位绘制顺序（自上而下，符合人体） */
  var PART_ORDER = ['head', 'neck', 'chest', 'stomach', 'arm', 'leg', 'foot'];

  /* 人体各部位在 SVG 中的几何（正面剪影，viewBox 0 0 220 392，中线 x=110） */
  var GEO = {
    head:    { shape: 'ellipse', cx: 110, cy: 42,  rx: 27, ry: 31 },
    neck:    { shape: 'rect', x: 97,  y: 70,  w: 26, h: 16, rx: 4 },
    chest:   { shape: 'rect', x: 66,  y: 86,  w: 88, h: 76, rx: 16 },
    stomach: { shape: 'rect', x: 74,  y: 162, w: 72, h: 70, rx: 12 },
    armL:    { shape: 'rect', x: 40,  y: 90,  w: 24, h: 130, rx: 12 },
    armR:    { shape: 'rect', x: 156, y: 90,  w: 24, h: 130, rx: 12 },
    legL:    { shape: 'rect', x: 72,  y: 232, w: 30, h: 118, rx: 12 },
    legR:    { shape: 'rect', x: 118, y: 232, w: 30, h: 118, rx: 12 },
    footL:   { shape: 'rect', x: 62,  y: 350, w: 40, h: 28, rx: 9 },
    footR:   { shape: 'rect', x: 118, y: 350, w: 40, h: 28, rx: 9 }
  };
  /* 逻辑部位 -> 一个或多个几何块 */
  var SHAPES = {
    head: ['head'], neck: ['neck'], chest: ['chest'], stomach: ['stomach'],
    arm: ['armL', 'armR'], leg: ['legL', 'legR'], foot: ['footL', 'footR']
  };
  /* 部位文字标注锚点（成对部位给左右两点） */
  var LABEL = {
    head: [{ x: 110, y: 40 }],
    neck: [{ x: 110, y: 82 }],
    chest: [{ x: 110, y: 120 }],
    stomach: [{ x: 110, y: 196 }],
    arm: [{ x: 52, y: 150 }, { x: 168, y: 150 }],
    leg: [{ x: 87, y: 290 }, { x: 133, y: 290 }],
    foot: [{ x: 82, y: 368 }, { x: 138, y: 368 }]
  };

  /* CFG.bodyParts 缺失时的兜底 7 区域（颜色取自 CODM 风格分区） */
  var DEFAULT_BODY = {
    head:    { label: '头部', color: '#ff5a5a' },
    neck:    { label: '颈部', color: '#ff9a3d' },
    chest:   { label: '胸部', color: '#4f8cff' },
    stomach: { label: '腹部', color: '#37b6e0' },
    arm:     { label: '手臂', color: '#7d5cff' },
    leg:     { label: '腿部', color: '#39c06a' },
    foot:    { label: '脚部', color: '#c9a227' }
  };

  var TYPE_CN = {
    pistol: '手枪', smg: '冲锋枪', rifle: '步枪', sniper: '狙击枪',
    shotgun: '霰弹枪', lmg: '机枪', marksman: '精确射手步枪'
  };

  var state = { selId: null, ctx: null };

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }
  function round(n) { return Math.round(n); }

  function cfg() { return (CQB.CFG || {}); }
  function bodyConfig() { return cfg().bodyParts || DEFAULT_BODY; }

  /* 武器类型中文：优先 w.type，否则按 id/name 推断 */
  function wType(w, id) {
    if (w && w.type) return TYPE_CN[w.type] || w.type;
    var key = (id || '').toLowerCase();
    if (/sniper|operator|狙/.test(key)) return '狙击枪';
    if (/spectre|smg|冲锋/.test(key)) return '冲锋枪';
    if (/vandal|rifle|步枪|突击/.test(key)) return '步枪';
    if (/ghost|classic|手枪|pistol/.test(key)) return '手枪';
    return '武器';
  }

  /* 每部位倍率：优先 w.parts（契约字段），否则由 headMul 合成合理默认 */
  function partsFor(w) {
    if (w && w.parts) return w.parts;
    var hm = (w && w.headMul) || 2.0;
    return {
      head: hm,
      neck: Math.round(hm * 0.7 * 10) / 10,
      chest: 1.0,
      stomach: 0.95,
      arm: 0.7,
      leg: 0.6,
      foot: 0.4
    };
  }

  function shapeSvg(g, fill, stroke, oneshot) {
    var s = '';
    if (g.shape === 'ellipse') {
      s = '<ellipse cx="' + g.cx + '" cy="' + g.cy + '" rx="' + g.rx + '" ry="' + g.ry + '"';
    } else {
      s = '<rect x="' + g.x + '" y="' + g.y + '" width="' + g.w + '" height="' + g.h + '" rx="' + (g.rx || 6) + '"';
    }
    s += ' fill="' + fill + '" fill-opacity="0.30" stroke="' + stroke + '" stroke-width="' + (oneshot ? 3 : 1.4) + '"/>';
    return s;
  }

  /* 生成人体 SVG：7 个彩色区域 + 每个区域标注倍率；一枪死区域红框 + 角标 */
  function buildFigure(w, parts, body, hp) {
    var shapes = '', labels = '', badges = '';
    for (var i = 0; i < PART_ORDER.length; i++) {
      var part = PART_ORDER[i];
      var bp = body[part] || { label: part, color: '#888' };
      var mult = parts[part];
      var dmg = w.dmg * mult;
      var oneshot = dmg >= hp;
      var fill = bp.color, stroke = oneshot ? '#e0243a' : bp.color;
      var geos = SHAPES[part];
      for (var j = 0; j < geos.length; j++) {
        shapes += shapeSvg(GEO[geos[j]], fill, stroke, oneshot);
      }
      /* 部位文字：标签 + 倍率（成对部位左右都标） */
      var pts = LABEL[part];
      for (var k = 0; k < pts.length; k++) {
        var p = pts[k];
        labels += '<text x="' + p.x + '" y="' + (p.y - 4) + '" text-anchor="middle" class="enc-rlabel">' + esc(bp.label) + '</text>';
        labels += '<text x="' + p.x + '" y="' + (p.y + 12) + '" text-anchor="middle" class="enc-rmult">×' + mult + '</text>';
        if (oneshot) {
          badges += '<g class="enc-badge"><rect x="' + (p.x + 18) + '" y="' + (p.y - 22) + '" width="30" height="15" rx="4"/>' +
            '<text x="' + (p.x + 33) + '" y="' + (p.y - 11) + '" text-anchor="middle">一枪死</text></g>';
        }
      }
    }
    return '<svg class="enc-fig" viewBox="0 0 220 392" preserveAspectRatio="xMidYMid meet">' +
      shapes + labels + badges + '</svg>';
  }

  /* 右侧/下方图例：部位 + 倍率 + 实际伤害 + 一枪死标记 */
  function buildLegend(w, parts, body, hp) {
    var rows = '';
    for (var i = 0; i < PART_ORDER.length; i++) {
      var part = PART_ORDER[i];
      var bp = body[part] || { label: part, color: '#888' };
      var mult = parts[part];
      var dmg = round(w.dmg * mult);
      var oneshot = (w.dmg * mult) >= hp;
      rows += '<div class="enc-lrow' + (oneshot ? ' enc-os' : '') + '">' +
        '<span class="enc-sw" style="background:' + bp.color + '"></span>' +
        '<span class="enc-lname">' + esc(bp.label) + '</span>' +
        '<span class="enc-lmult">×' + mult + '</span>' +
        '<span class="enc-ldmg">' + dmg + ' 伤害</span>' +
        (oneshot ? '<span class="enc-osbadge">一枪死</span>' : '') +
        '</div>';
    }
    return '<div class="enc-legend">' +
      '<div class="enc-legend-title">伤害倍率 · 基础伤害 ' + w.dmg + '</div>' +
      rows + '</div>';
  }

  function buildWeaponList(W) {
    var ids = Object.keys(W);
    var html = '';
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i], w = W[id];
      var type = wType(w, id);
      var sel = (id === state.selId) ? ' sel' : '';
      html += '<div class="enc-wcard' + sel + '" data-id="' + esc(id) + '">' +
        '<div class="enc-wname">' + esc(w.name) + '</div>' +
        '<div class="enc-wtype">' + type + '</div>' +
        '<div class="enc-wstats">' +
          '<span>伤害 <b>' + w.dmg + '</b></span>' +
          '<span>射速 <b>' + w.rpm + '</b></span>' +
          '<span>弹匣 <b>' + w.mag + '</b></span>' +
          '<span>射程 <b>' + w.range + '</b></span>' +
          '<span>换弹 <b>' + w.reload + 's</b></span>' +
          '<span>散布 <b>' + w.spread + '</b></span>' +
          '<span>后坐 <b>' + w.recoil + '</b></span>' +
        '</div>' +
        '<div class="enc-wprice">¥ ' + w.price + '</div>' +
      '</div>';
    }
    return html;
  }

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = [
      '#' + ENC_ID + ' { position: fixed; inset: 0; z-index: 1000; overflow: auto;',
      '  font-family: -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;',
      '  background: linear-gradient(180deg, #f0f8ff 0%, #e7f1fb 100%); color: #173a5e; }',
      '#' + ENC_ID + ' *, #' + ENC_ID + ' *::before, #' + ENC_ID + ' *::after { box-sizing: border-box; }',
      '#' + ENC_ID + ' .enc-head { position: sticky; top: 0; z-index: 2; display: flex;',
      '  align-items: center; gap: 14px; padding: 16px 22px;',
      '  background: rgba(240, 248, 255, .92); backdrop-filter: blur(4px);',
      '  border-bottom: 1px solid #cfe3f6; }',
      '#' + ENC_ID + ' .enc-title { margin: 0; font-size: 24px; font-weight: 700; letter-spacing: .04em; }',
      '#' + ENC_ID + ' .enc-title small { font-size: 12px; color: #6e8fae; font-weight: 500; margin-left: 8px; }>',
      '#' + ENC_ID + ' .enc-back { margin-left: auto; padding: 9px 16px; border-radius: 9px;',
      '  border: 1px solid #cfe3f6; background: #fff; color: #173a5e; font-size: 14px;',
      '  cursor: pointer; transition: .15s; }',
      '#' + ENC_ID + ' .enc-back:hover { background: #eaf3fd; border-color: #2f7fd1; }',
      '#' + ENC_ID + ' .enc-body { display: flex; gap: 18px; padding: 18px 22px 28px; align-items: flex-start; flex-wrap: wrap; }',
      '#' + ENC_ID + ' .enc-list { width: 320px; max-width: 92vw; display: flex; flex-direction: column; gap: 10px; }',
      '#' + ENC_ID + ' .enc-wcard { padding: 12px 14px; border-radius: 12px; border: 1px solid #cfe3f6;',
      '  background: #fff; cursor: pointer; transition: .15s; }',
      '#' + ENC_ID + ' .enc-wcard:hover { border-color: #8fc0ec; transform: translateY(-1px); }',
      '#' + ENC_ID + ' .enc-wcard.sel { border-color: #2f7fd1; box-shadow: 0 6px 18px rgba(47, 127, 209, .22); background: #f3f9ff; }',
      '#' + ENC_ID + ' .enc-wname { font-size: 15px; font-weight: 700; }',
      '#' + ENC_ID + ' .enc-wtype { display: inline-block; margin: 3px 0 6px; font-size: 11px; color: #2f7fd1;',
      '  background: #e6f1fd; border-radius: 6px; padding: 1px 8px; }',
      '#' + ENC_ID + ' .enc-wstats { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 11px; color: #6e8fae; }',
      '#' + ENC_ID + ' .enc-wstats b { color: #173a5e; }',
      '#' + ENC_ID + ' .enc-wprice { margin-top: 7px; font-size: 13px; font-weight: 700; color: #c98a16; }',
      '#' + ENC_ID + ' .enc-detail { flex: 1; min-width: 320px; display: flex; gap: 18px; flex-wrap: wrap; }',
      '#' + ENC_ID + ' .enc-figwrap { width: 260px; max-width: 92vw; background: #fff; border: 1px solid #cfe3f6;',
      '  border-radius: 14px; padding: 12px; }',
      '#' + ENC_ID + ' .enc-fig { width: 100%; height: auto; display: block; }',
      '#' + ENC_ID + ' .enc-rlabel { font-size: 11px; fill: #173a5e; font-weight: 600; }',
      '#' + ENC_ID + ' .enc-rmult { font-size: 13px; fill: #0c2747; font-weight: 700; }',
      '#' + ENC_ID + ' .enc-badge rect { fill: #e0243a; }',
      '#' + ENC_ID + ' .enc-badge text { font-size: 10px; fill: #fff; font-weight: 700; }',
      '#' + ENC_ID + ' .enc-legend { flex: 1; min-width: 260px; background: #fff; border: 1px solid #cfe3f6;',
      '  border-radius: 14px; padding: 14px 16px; }',
      '#' + ENC_ID + ' .enc-legend-title { font-size: 14px; font-weight: 700; margin-bottom: 10px; }',
      '#' + ENC_ID + ' .enc-lrow { display: flex; align-items: center; gap: 10px; padding: 7px 6px;',
      '  border-bottom: 1px dashed #e2eef8; font-size: 13px; }',
      '#' + ENC_ID + ' .enc-lrow:last-child { border-bottom: none; }',
      '#' + ENC_ID + ' .enc-sw { width: 14px; height: 14px; border-radius: 4px; flex: none; }',
      '#' + ENC_ID + ' .enc-lname { width: 48px; font-weight: 600; }',
      '#' + ENC_ID + ' .enc-lmult { width: 60px; color: #2f7fd1; font-weight: 700; }',
      '#' + ENC_ID + ' .enc-ldmg { color: #6e8fae; }',
      '#' + ENC_ID + ' .enc-lrow.enc-os { background: #fff1f3; border-radius: 8px; }',
      '#' + ENC_ID + ' .enc-osbadge { margin-left: auto; font-size: 11px; font-weight: 700; color: #fff;',
      '  background: #e0243a; border-radius: 6px; padding: 2px 8px; }'
    ].join('\n');
    (document.head || document.documentElement).appendChild(s);
  }

  function ensureDom() {
    var enc = document.getElementById(ENC_ID);
    if (!enc) {
      enc = document.createElement('div');
      enc.id = ENC_ID;
      enc.className = 'cqb-light';
      (document.body || document.documentElement).appendChild(enc);
    }
    return enc;
  }

  function renderDetail() {
    var W = cfg().weapons || {};
    var w = W[state.selId];
    if (!w) return;
    var body = bodyConfig();
    var parts = partsFor(w);
    var hp = (cfg().player && cfg().player.hp) || 100;
    var detail = document.getElementById('cqb-enc-detail');
    if (!detail) return;
    detail.innerHTML = buildFigure(w, parts, body, hp) + buildLegend(w, parts, body, hp);
  }

  function select(id) {
    var W = cfg().weapons || {};
    if (!W[id]) return;
    state.selId = id;
    var cards = document.querySelectorAll('#' + ENC_ID + ' .enc-wcard');
    Array.prototype.forEach.call(cards, function (c) {
      if (c.getAttribute('data-id') === id) c.classList.add('sel');
      else c.classList.remove('sel');
    });
    renderDetail();
  }

  var api = {
    open: function (ctx) {
      state.ctx = ctx;
      injectStyle();
      var enc = ensureDom();
      var W = cfg().weapons || {};
      var ids = Object.keys(W);
      if (!ids.length) { enc.innerHTML = '<div class="enc-head"><h1 class="enc-title">武器图鉴</h1></div><div style="padding:40px">暂无武器数据</div>'; return; }
      if (!state.selId || !W[state.selId]) state.selId = ids[0];

      enc.innerHTML =
        '<div class="enc-head">' +
          '<h1 class="enc-title">武器图鉴<small>CODM 风格身体部位伤害</small></h1>' +
          '<button type="button" class="enc-back" data-act="back">← 返回主菜单</button>' +
        '</div>' +
        '<div class="enc-body">' +
          '<div class="enc-list">' + buildWeaponList(W) + '</div>' +
          '<div class="enc-detail" id="cqb-enc-detail"></div>' +
        '</div>';

      /* 武器卡片点击 -> 选中并刷新部位图 */
      Array.prototype.forEach.call(enc.querySelectorAll('.enc-wcard'), function (c) {
        c.onclick = function () { select(c.getAttribute('data-id')); };
      });
      /* 返回按钮 -> 回到主菜单 */
      var back = enc.querySelector('.enc-back');
      if (back) back.onclick = function () { api.close(); if (CQB.UI && CQB.UI.startScreen) CQB.UI.startScreen(ctx); };

      renderDetail();
    },

    close: function () {
      var enc = document.getElementById(ENC_ID);
      if (enc && enc.parentNode) enc.parentNode.removeChild(enc);
    }
  };

  CQB.Encyclopedia = api;
})(window.CQB);
