/* =========================================================================
 * 07c-loadout.js — 3v3 装备选择系统（进局前选主/副武器 + 装备，无商店经济）
 * -------------------------------------------------------------------------
 * 解决 v0.6 的 3v3 Bug：TDM / 联机 3v3 关闭了商店（07-economy.toggleShop 直接
 * 拦截），但开局从未给过任何武器，玩家只能拿着一把 classic 小手枪打满全场。
 *
 * 要点：
 *   - 独立 DOM 面板 #cqb-loadout（不复用 #cqb-overlay，避免被 UI.hideOverlay
 *     在模式启动流程末尾抹掉 —— v0.6 流程里的真实坑）
 *   - 全部装备免费，进局挑一次，写入 localStorage 下局沿用；B 键随时重开
 *   - 面板打开期间比赛暂停（TDM 计时 / 联机计时都会让路，见 07b / 09b）
 *   - 面板内 B 确认、H 返回（走 update 钩子，因为 overlay=true 会挡住 handleKeys）
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var CFG = CQB.CFG;
  var LS_KEY = 'cqb_loadout_v08';   /* 键名带版本：老版本的存档结构变了就换键，不做迁移 */

  var LO = {
    /* ---------------- 可选装备表（全部免费） ---------------- */
    PRIMARY: [
      { id: 'vandal',     name: 'VANDAL 突击步枪',    desc: '全自动 · 中远距主力', glyph: '▮' },
      { id: 'spectre',    name: 'SPECTRE 冲锋枪',     desc: '高射速 · 近距离压制', glyph: '▮' },
      { id: 'operator',   name: 'OPERATOR 狙击枪',    desc: '栓动 · 上半身一枪死', glyph: '▬' },
      { id: 'autosniper', name: 'AUTO-SNIPER 连发狙', desc: '连发 · 容错率更高',   glyph: '▬' },
      { id: 'dmr',        name: 'DMR 精确射手',       desc: '半自动 · 中远距点射', glyph: '▬' },
      { id: 'shotgun',    name: 'SHOTGUN 霰弹枪',     desc: '极近距 · 单发秒杀',   glyph: '▰' },
      { id: 'lmg',        name: 'LMG 轻机枪',         desc: '100 发 · 持续压制',   glyph: '▮' }
    ],
    SECONDARY: [
      { id: 'ghost',   name: 'GHOST 消音手枪',   desc: '消音 · 高伤 · 半自动', glyph: '▪' },
      { id: 'classic', name: 'CLASSIC 制式手枪', desc: '免费基础配枪',         glyph: '▪' }
    ],
    EQUIP: [
      { id: 'armor_light', name: '轻型护甲', desc: '+25 护甲 · 吸 1 发步枪', tag: 'armor' },
      { id: 'armor_heavy', name: '重型护甲', desc: '+50 护甲 · 拉满上限',   tag: 'armor' },
      { id: 'smoke',       name: '烟雾弹',   desc: '遮挡视线与声纹判定',    tag: 'tac' },
      { id: 'flash',       name: '闪光弹',   desc: '短时致盲敌人',          tag: 'tac' },
      { id: 'breach',      name: '破门锤',   desc: '快速破障',              tag: 'tac' }
    ],

    /* ---------------- 运行时状态 ---------------- */
    open: false,
    confirmed: false,
    el: null,
    pick: null,

    /* ---------------- 存档 ---------------- */
    load: function () {
      var d = { primary: 'vandal', secondary: 'classic', equip: ['armor_light'] };
      try {
        var raw = localStorage.getItem(LS_KEY);
        if (raw) {
          var p = JSON.parse(raw);
          if (p && p.primary) {
            d.primary = p.primary;
            d.secondary = p.secondary || 'classic';
            d.equip = Array.isArray(p.equip) ? p.equip : [];
          }
        }
      } catch (e) {}
      /* 存档里的枪可能已从配置表移除 → 回落到安全值，否则 apply() 静默失效 */
      if (!CFG.weapons[d.primary]) d.primary = 'vandal';
      if (!CFG.weapons[d.secondary]) d.secondary = 'classic';
      this.pick = d;
      return d;
    },
    save: function () {
      try { localStorage.setItem(LS_KEY, JSON.stringify(this.pick)); } catch (e) {}
    },

    /* ---------------- 生命周期 ---------------- */
    init: function (dt, ctx) {
      this.load();
      var self = this;
      /* 延后一拍再开面板：模式启动函数（startTDM / startNet3v3）在 emit 之后
         还会依次 hideOverlay / state.overlay=false / requestLock，
         同步开面板会被这些收尾动作冲掉。 */
      ctx.bus.on('tdm:start', function () { setTimeout(function () { self.maybeOpen(ctx); }, 0); });
      ctx.bus.on('net3v3:start', function () { setTimeout(function () { self.maybeOpen(ctx); }, 0); });
    },

    /* 面板内按键：overlay=true 会挡住 08-main 的 handleKeys，所以在 update 里自己处理 */
    update: function (dt, ctx) {
      if (!this.open) return;
      if (ctx.time < (this.ignoreUntil || 0)) return;
      var K = CQB.Keys;
      if (!K || !K.pressed) return;
      if (K.pressed(ctx.input, 'shop')) this.confirm(ctx);
      else if (K.pressed(ctx.input, 'help')) this.closePanel(ctx);
    },

    /* 未确认过就弹面板；确认过就直接套用 */
    maybeOpen: function (ctx) {
      if (this.confirmed) { this.apply(ctx); return; }
      this.openPanel(ctx);
    },

    /* ---------------- 应用装备到玩家状态 ---------------- */
    apply: function (ctx) {
      var st = ctx.state, p = this.pick;
      if (!p || !p.primary) return;
      var W = CFG.weapons[p.primary];
      if (!W) return;

      st.weapon = p.primary;
      st.mag = W.mag;
      st.reserve = W.reserve;
      st.reloading = 0;
      st.owned = st.owned || {};
      st.owned[p.primary] = true;
      st.secondary = p.secondary || 'classic';
      st.owned[st.secondary] = true;
      st.loadout = { primary: p.primary, secondary: st.secondary, equip: (p.equip || []).slice() };

      /* 护甲：轻型 25 / 重型 50，互斥取高者；取 max 避免复活时白送满甲 */
      var armor = 0;
      for (var i = 0; i < st.loadout.equip.length; i++) {
        var e = st.loadout.equip[i];
        if (e === 'armor_light') armor = Math.max(armor, 25);
        else if (e === 'armor_heavy') armor = Math.max(armor, 50);
      }
      st.armor = Math.max(st.armor || 0, armor);

      /* 战术装备数量跟着装备表走（烟雾 / 闪光 / 破门锤各 1，没选就是 0） */
      if (CQB.Throwables) CQB.Throwables.give(ctx, st.loadout.equip);

      if (CQB.Combat && CQB.Combat.equip) CQB.Combat.equip(ctx, p.primary);
      else if (CQB.ViewModel && CQB.ViewModel.equip) CQB.ViewModel.equip(ctx, p.primary);

      this.confirmed = true;
    },

    /* ---------------- 面板 ---------------- */
    ensureEl: function () {
      if (this.el && this.el.parentNode) return this.el;
      var host = document.getElementById('cqb-ui');
      var el = document.getElementById('cqb-loadout');
      if (!el) {
        el = document.createElement('div');
        el.id = 'cqb-loadout';
        el.className = 'hide cqb-light';
        (host || document.body).appendChild(el);
      }
      /* 挂到 body 时补字体，避免 #cqb-ui 的 font:inherit 规则失效导致走形 */
      if (!host) el.style.fontFamily = '-apple-system,"Segoe UI","Microsoft YaHei",sans-serif';
      this.el = el;
      return el;
    },

    openPanel: function (ctx) {
      /* 设置面板永远优先，先收起来 */
      if (CQB.Settings && ctx.state.settingsOpen) {
        CQB.Settings.cancel();
        ctx.state.settingsOpen = false;
      }
      if (CQB.UI && CQB.UI.el && CQB.UI.el['cqb-settings']) CQB.UI.el['cqb-settings'].classList.add('hide');

      this.load();
      this.open = true;
      /* 吞掉「开面板」这一帧的 B：主循环顺序是 handleKeys → 各系统 update，
         不屏蔽的话 B 会在同一帧里既开面板又立刻确认（面板一闪而过） */
      this.ignoreUntil = (ctx.time || 0) + 0.12;
      ctx.state.overlay = true;
      var el = this.ensureEl();
      el.innerHTML = this.render();
      el.classList.remove('hide');
      this.bind(el, ctx);
      try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
    },

    closePanel: function (ctx, relock) {
      this.open = false;
      if (this.el) this.el.classList.add('hide');
      if (ctx) {
        ctx.state.overlay = false;
        if (relock !== false && CQB.Player && CQB.Player.requestLock) CQB.Player.requestLock(ctx);
      }
    },

    /* 只切 class，不重建 DOM —— 否则面板滚动位置会被重置 */
    bind: function (el, ctx) {
      var self = this;
      Array.prototype.forEach.call(el.querySelectorAll('[data-cat]'), function (b) {
        b.onclick = function () {
          self.select(b.getAttribute('data-cat'), b.getAttribute('data-id'));
          self.paint(el);
        };
      });
      var ok = el.querySelector('.lo-confirm');
      if (ok) ok.onclick = function () { self.confirm(ctx); };
      var no = el.querySelector('.lo-cancel');
      if (no) no.onclick = function () { self.closePanel(ctx); };
    },

    paint: function (el) {
      var p = this.pick;
      Array.prototype.forEach.call(el.querySelectorAll('[data-cat]'), function (n) {
        var cat = n.getAttribute('data-cat'), id = n.getAttribute('data-id');
        var on = (cat === 'equip') ? (p.equip || []).indexOf(id) >= 0 : (p[cat] === id);
        n.classList.toggle('on', on);
      });
      var cur = el.querySelector('.lo-cur');
      if (cur) {
        var wp = CFG.weapons[p.primary], ws = CFG.weapons[p.secondary];
        cur.textContent = (wp ? wp.name : p.primary) + ' + ' + (ws ? ws.name : p.secondary);
      }
    },

    select: function (cat, id) {
      var p = this.pick;
      if (cat === 'primary') p.primary = id;
      else if (cat === 'secondary') p.secondary = id;
      else if (cat === 'equip') {
        var item = null, i;
        for (i = 0; i < this.EQUIP.length; i++) if (this.EQUIP[i].id === id) item = this.EQUIP[i];
        if (!item) return;
        p.equip = p.equip || [];
        var idx = p.equip.indexOf(id);
        if (item.tag === 'armor') {
          /* 护甲二选一：先清掉所有护甲再放（已选则点一下取消） */
          p.equip = p.equip.filter(function (e) { return e !== 'armor_light' && e !== 'armor_heavy'; });
          if (idx < 0) p.equip.push(id);
        } else {
          if (idx >= 0) p.equip.splice(idx, 1);
          else {
            var tac = p.equip.filter(function (e) { return e === 'smoke' || e === 'flash' || e === 'breach'; });
            if (tac.length < 2) p.equip.push(id);
            else if (CQB.UI && CQB.UI.toast) CQB.UI.toast('战术装备最多带 2 个', 1.4);
          }
        }
      }
      this.save();
    },

    confirm: function (ctx) {
      this.save();
      this.apply(ctx);
      this.closePanel(ctx);
      var W = CFG.weapons[this.pick.primary];
      if (CQB.UI && CQB.UI.toast) {
        CQB.UI.toast('装备已就绪：' + (W ? W.name : this.pick.primary) +
          ' · 护甲 ' + ctx.state.armor + ' · 按 1/2 切换主副武器', 2.6);
      }
    },

    /* B 键在 3v3 下改为重开本面板 */
    reopen: function (ctx) { this.openPanel(ctx); },

    render: function () {
      var p = this.pick;
      function cards(cat, list) {
        var h = '';
        for (var i = 0; i < list.length; i++) {
          var it = list[i];
          var on = (cat === 'equip') ? (p.equip || []).indexOf(it.id) >= 0 : (p[cat] === it.id);
          h += '<button class="lo-card' + (on ? ' on' : '') + '" data-cat="' + cat + '" data-id="' + it.id + '">' +
               '<span class="lo-glyph">' + (it.glyph || '◆') + '</span>' +
               '<span class="lo-name">' + it.name + '</span>' +
               '<span class="lo-desc">' + it.desc + '</span></button>';
        }
        return h;
      }
      var K = CQB.Keys, k = function (a) { return K ? K.kbd(a) : a; };
      var wp = CFG.weapons[p.primary], ws = CFG.weapons[p.secondary];
      return '<div class="lo-box">' +
        '<h1>3v3 装备</h1>' +
        '<p class="lo-sub">本模式没有商店 —— 全部武器免费，进局前挑一次，下局自动沿用。确认后按 1 切主武器、2 切副武器。</p>' +
        '<div class="lo-cols">' +
          '<div class="lo-col"><h2>主武器</h2><div class="lo-grid">' + cards('primary', this.PRIMARY) + '</div></div>' +
          '<div class="lo-col">' +
            '<h2>副武器</h2><div class="lo-grid tight">' + cards('secondary', this.SECONDARY) + '</div>' +
            '<h2>装备 <span class="lo-hint">护甲二选一 · 战术最多 2</span></h2>' +
            '<div class="lo-grid tight">' + cards('equip', this.EQUIP) + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="lo-foot">' +
          '<span class="lo-cur">' + (wp ? wp.name : p.primary) + ' + ' + (ws ? ws.name : p.secondary) + '</span>' +
          '<button class="lo-cancel btn">返回 [' + k('help') + ']</button>' +
          '<button class="lo-confirm btn primary">确认出战 [' + k('shop') + ']</button>' +
        '</div></div>';
    }
  };

  CQB.Loadout = LO;
})(window.CQB);