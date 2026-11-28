/* =========================================================================
 * 02b-settings.js — 键位映射 + 设置面板（VR OI 设置框架的 CQB 版）
 * -------------------------------------------------------------------------
 * VR OI 把按键硬编码在 e.code 分支里、设置面板只管滑块，没有改键；
 * 这里补上完整的一层动作抽象：
 *   action(语义) -> code[] (KeyboardEvent.code / Mouse0..Mouse2)
 *   - 所有模块只查询 Keys.down / Keys.pressed，不再碰具体键码
 *   - 设置面板列出全部动作，点键帽后按任意键或鼠标键即可重绑
 *   - 冲突自动交换、Esc 取消、localStorage 持久化、可一键恢复默认
 * 另含视角灵敏度 / FOV / 音量 / 静音 / FPS 开关，即改即生效。
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var U = CQB.Util;
  var STORE = 'cqb_settings_v2'; // v2：技能槽从 C/Q/E/X 改为 skill_1/skill_2/ultimate

  /* 动作表：分组 / 语义 / 默认键（数组 = 允许多个物理键触发同一动作） */
  var GROUPS = [
    { name: '移动', list: [
      { id: 'forward', name: '前进', def: ['KeyW'] },
      { id: 'back', name: '后退', def: ['KeyS'] },
      { id: 'left', name: '左移', def: ['KeyA'] },
      { id: 'right', name: '右移', def: ['KeyD'] },
      { id: 'jump', name: '跳跃', def: ['Space'] },
      { id: 'crouch', name: '蹲下', def: ['ControlLeft', 'ControlRight', 'KeyZ'] },
      { id: 'sprint', name: '冲刺', def: ['ShiftLeft', 'ShiftRight'] }
    ] },
    { name: '战斗', list: [
      { id: 'fire', name: '开火', def: ['Mouse0'] },
      { id: 'ads', name: '瞄准', def: ['Mouse2'] },
      { id: 'reload', name: '换弹', def: ['KeyR'] },
      { id: 'tac_throw', name: '投掷战术装备', def: ['KeyE'] },
      { id: 'tac_melee', name: '破门锤近战', def: ['KeyV'] },
      { id: 'skill_1', name: '技能 1（探测球）', def: ['KeyC'] },
      { id: 'skill_2', name: '技能 2（敌影连线）', def: ['KeyQ'] },
      { id: 'ultimate', name: '大招（幽影潜行）', def: ['KeyX'] },
      { id: 'weapon_1', name: '1 号武器', def: ['Digit1'] },
      { id: 'weapon_2', name: '2 号武器', def: ['Digit2'] },
      { id: 'weapon_3', name: '3 号武器', def: ['Digit3'] },
      { id: 'weapon_4', name: '4 号武器', def: ['Digit4'] },
      { id: 'weapon_5', name: '5 号武器', def: ['Digit5'] }
    ] },
    { name: '界面', list: [
      { id: 'shop', name: '回合商店', def: ['KeyB'] },
      { id: 'settings', name: '设置（Esc 释放鼠标）', def: ['Escape'] },
      { id: 'help', name: '帮助', def: ['KeyH'] },
      { id: 'mute', name: '静音切换', def: ['KeyM'] },
      { id: 'map_glb', name: '导入 GLB', def: ['KeyG'] },
      { id: 'map_whitebox', name: '切回白盒', def: ['KeyF'] }
    ] }
  ];

  var ACTIONS = {};
  GROUPS.forEach(function (g) { g.list.forEach(function (a) { ACTIONS[a.id] = a; }); });

  function defaults() {
    var o = {};
    Object.keys(ACTIONS).forEach(function (id) { o[id] = ACTIONS[id].def.slice(); });
    return o;
  }

  var data = {
    keys: defaults(), sens: 10, fov: 68, vol: 55, muted: false, showFps: false,
    minimap: true, audioviz: true
  };

  /* --------------------------- 键名显示 --------------------------- */
  var SPECIAL = {
    Space: '空格', Escape: 'Esc', Tab: 'Tab', Enter: '回车', Backspace: '退格',
    ControlLeft: '左 Ctrl', ControlRight: '右 Ctrl', ShiftLeft: '左 Shift', ShiftRight: '右 Shift',
    AltLeft: '左 Alt', AltRight: '右 Alt', Backquote: '`', CapsLock: 'Caps',
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
    Mouse0: '鼠标左键', Mouse1: '鼠标中键', Mouse2: '鼠标右键', Mouse3: '鼠标侧键1', Mouse4: '鼠标侧键2'
  };
  function codeLabel(code) {
    if (SPECIAL[code]) return SPECIAL[code];
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit\d$/.test(code)) return code.slice(5);
    if (/^Numpad/.test(code)) return '小键盘 ' + code.slice(6);
    if (/^F\d+$/.test(code)) return code;
    return code;
  }

  /* --------------------------- 键位 API --------------------------- */
  var Keys = {
    GROUPS: GROUPS, ACTIONS: ACTIONS,
    data: data,

    codes: function (action) { return data.keys[action] || []; },
    label: function (action) {
      var a = this.codes(action);
      if (!a.length) return '未绑定';
      return codeLabel(a[0]) + (a.length > 1 ? ' +' + (a.length - 1) : '');
    },
    kbd: function (action) { return '<kbd>' + this.label(action) + '</kbd>'; },
    down: function (inp, action) {
      var a = this.codes(action);
      for (var i = 0; i < a.length; i++) if (inp.down[a[i]]) return true;
      return false;
    },
    pressed: function (inp, action) {
      var a = this.codes(action);
      for (var i = 0; i < a.length; i++) if (inp.pressed[a[i]]) return true;
      return false;
    },
    /* 是否需要阻止浏览器默认行为（空格滚动 / 方向键滚动等） */
    shouldPrevent: function (code) {
      /* Tab 不在这里拦：它是否阻止默认行为取决于"在不在对局里"，
         交给 04-player 的 keydown 判断（面板打开时要放行，键盘用户得靠 Tab 切控件） */
      if (/^(Escape|F5|F11|F12|Tab)$/.test(code)) return false;
      var bound = false;
      Object.keys(data.keys).forEach(function (id) { if (data.keys[id].indexOf(code) >= 0) bound = true; });
      return bound;
    },
    /* 冲突：把 code 从别的动作里摘掉，返回被影响的动作名 */
    resolveConflict: function (code, keepAction) {
      var hit = [];
      Object.keys(data.keys).forEach(function (id) {
        if (id === keepAction) return;
        var arr = data.keys[id];
        var idx = arr.indexOf(code);
        if (idx >= 0) { arr.splice(idx, 1); hit.push(ACTIONS[id] ? ACTIONS[id].name : id); }
      });
      return hit;
    }
  };

  /* --------------------------- 设置持久化 --------------------------- */
  function load(ctx) {
    try {
      var raw = JSON.parse(localStorage.getItem(STORE) || '{}');
      if (raw.keys && typeof raw.keys === 'object') {
        Object.keys(ACTIONS).forEach(function (id) {
          var v = raw.keys[id];
          if (Array.isArray(v) && v.every(function (c) { return typeof c === 'string'; })) {
            data.keys[id] = v.slice(0, 4); // 允许空数组 = 该动作被解绑
          } else if (typeof v === 'string' && v) {
            data.keys[id] = [v];
          }
        });
      }
      if (typeof raw.sens === 'number') data.sens = U.clamp(raw.sens, 1, 20);
      if (typeof raw.fov === 'number') data.fov = U.clamp(raw.fov, 55, 100);
      if (typeof raw.vol === 'number') data.vol = U.clamp(raw.vol, 0, 100);
      if (typeof raw.muted === 'boolean') data.muted = raw.muted;
      if (typeof raw.showFps === 'boolean') data.showFps = raw.showFps;
      if (typeof raw.minimap === 'boolean') data.minimap = raw.minimap;
      if (typeof raw.audioviz === 'boolean') data.audioviz = raw.audioviz;
    } catch (e) { /* 存档损坏就用默认值 */ }
    apply(ctx);
  }
  var saveTimer = null;
  function saveNow() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    try { localStorage.setItem(STORE, JSON.stringify(data)); } catch (e) {}
  }
  /* 滑块拖动用防抖；改键 / 开关这类一次性操作立即写入 */
  function save() {
    if (saveTimer) return;
    saveTimer = setTimeout(function () { saveTimer = null; saveNow(); }, 200);
  }
  function apply(ctx) {
    /* 灵敏度滑块 1..20 -> 0.0004..0.005 rad/px */
    CQB.CFG.player.mouseSens = 0.0004 + (data.sens - 1) / 19 * 0.0046;
    ctx.state.fov = data.fov * Math.PI / 180;
    ctx.state.showFps = data.showFps;
    ctx.state.muted = data.muted;
    CQB.CFG.audio.master = data.vol / 100;
    if (CQB.Audio.master) CQB.Audio.master.gain.value = data.muted ? 0 : CQB.CFG.audio.master;
    if (CQB.CFG.hud) {
      CQB.CFG.hud.minimap = data.minimap;
      CQB.CFG.hud.audioviz = data.audioviz;
    }
  }
  function reset(ctx) {
    data.keys = defaults();
    data.sens = 10; data.fov = 68; data.vol = 55; data.muted = false; data.showFps = false;
    data.minimap = true; data.audioviz = true;
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    try { localStorage.removeItem(STORE); } catch (e) {}
    apply(ctx); Settings.sync();
    CQB.UI.toast('设置已恢复默认', 2);
  }

  /* --------------------------- 设置面板 --------------------------- */
  var Settings = {
    pending: null, el: null,

    init: function (dt, ctx) {
      this.build(ctx);
      load(ctx);
      this.sync();
      this.bind(ctx);
    },

    build: function (ctx) {
      var host = document.getElementById('cqb-ui');
      var root = document.createElement('div');
      root.id = 'cqb-settings'; root.className = 'hide cqb-light';
      root.innerHTML = [
        '<div class="pbox">',
        '  <h2>设置</h2>',
        '  <div class="sub2">游戏不会暂停 · 改键立即生效并自动保存 · Esc 关闭</div>',
        '  <div class="row2 top"><button class="btn danger" id="cqb-set-quit">退出对局</button><button class="btn" id="cqb-set-reset">恢复默认</button><button class="btn primary" id="cqb-set-close">返回游戏</button></div>',
        '  <div class="set-title">键位（点击右侧键帽，然后按任意键或鼠标键）</div>',
        '  <div id="cqb-keyrows"></div>',
        '  <div class="set-title">视角与声音</div>',
        '  <div class="setting-row"><label>鼠标灵敏度</label><input type="range" id="cqb-s-sens" min="1" max="20" step="1"><span class="val" id="cqb-v-sens"></span></div>',
        '  <div class="setting-row"><label>视野 FOV</label><input type="range" id="cqb-s-fov" min="55" max="100" step="1"><span class="val" id="cqb-v-fov"></span></div>',
        '  <div class="setting-row"><label>音量</label><input type="range" id="cqb-s-vol" min="0" max="100" step="1"><span class="val" id="cqb-v-vol"></span></div>',
        '  <div class="setting-row"><label>静音</label><div class="toggle" id="cqb-t-mute"></div></div>',
        '  <div class="setting-row"><label>显示 FPS</label><div class="toggle" id="cqb-t-fps"></div></div>',
        '  <div class="setting-row"><label>小地图</label><div class="toggle" id="cqb-t-mm"></div></div>',
        '  <div class="setting-row"><label>声纹条</label><div class="toggle" id="cqb-t-av"></div></div>',
        '  <div class="tip">提示：键位冲突时会自动把旧动作解绑；鼠标键也可绑定到键盘动作。点击画面可重新锁定鼠标。点「返回游戏」或按 Esc 继续。</div>',
        '</div>'
      ].join('\n');
      host.appendChild(root);
      this.el = root;
      this.rows = root.querySelector('#cqb-keyrows');
      this.renderKeys();
    },

    renderKeys: function () {
      var html = '';
      GROUPS.forEach(function (g) {
        html += '<div class="set-title">' + g.name + '</div>';
        g.list.forEach(function (a) {
          var extra = (data.keys[a.id] || []).length > 1 ? ' <span class="sub2">(+' + ((data.keys[a.id] || []).length - 1) + ')</span>' : '';
          html += '<div class="setting-row"><label>' + a.name + extra + '</label><span class="spacer"></span>' +
            '<button class="keycap" data-action="' + a.id + '">' + Keys.label(a.id) + '</button></div>';
        });
      });
      this.rows.innerHTML = html;
    },

    sync: function () {
      if (!this.el) return;
      var q = function (id) { return document.getElementById(id); };
      q('cqb-s-sens').value = data.sens; q('cqb-v-sens').textContent = data.sens.toFixed(0);
      q('cqb-s-fov').value = data.fov; q('cqb-v-fov').textContent = data.fov + '°';
      q('cqb-s-vol').value = data.vol; q('cqb-v-vol').textContent = data.vol + '%';
      q('cqb-t-mute').classList.toggle('on', data.muted);
      q('cqb-t-fps').classList.toggle('on', data.showFps);
      q('cqb-t-mm').classList.toggle('on', data.minimap);
      q('cqb-t-av').classList.toggle('on', data.audioviz);
      this.renderKeys();
    },

    bind: function (ctx) {
      var self = this, root = this.el, q = function (id) { return document.getElementById(id); };

      ['sens', 'fov', 'vol'].forEach(function (k) {
        q('cqb-s-' + k).addEventListener('input', function (e) {
          data[k] = parseFloat(e.target.value);
          apply(ctx); self.sync(); save();
        });
      });
      q('cqb-t-mute').addEventListener('click', function () { data.muted = !data.muted; apply(ctx); self.sync(); saveNow(); });
      q('cqb-t-fps').addEventListener('click', function () { data.showFps = !data.showFps; apply(ctx); self.sync(); saveNow(); });
      q('cqb-t-mm').addEventListener('click', function () { data.minimap = !data.minimap; apply(ctx); self.sync(); saveNow(); });
      q('cqb-t-av').addEventListener('click', function () { data.audioviz = !data.audioviz; apply(ctx); self.sync(); saveNow(); });
      q('cqb-set-reset').addEventListener('click', function () { reset(ctx); });
      q('cqb-set-close').addEventListener('click', function () { self.close(ctx); });
      q('cqb-set-quit').addEventListener('click', function () {
        /* 先收面板再退：退出流程会重建开始界面，面板不关会叠在上面 */
        self.pending = null;
        ctx.state.settingsOpen = false;
        self.el.classList.add('hide');
        if (CQB.quitMatch) CQB.quitMatch(ctx);
        else { CQB.UI.hideOverlay(); CQB.UI.startScreen(ctx); }
      });

      this.rows.addEventListener('click', function (e) {
        var btn = e.target.closest ? e.target.closest('.keycap') : null;
        if (!btn) return;
        if (self.pending) self.cancel();
        self.pending = btn.getAttribute('data-action');
        btn.textContent = '按任意键…'; btn.classList.add('waiting');
        document.addEventListener('keydown', self._capture, true);
        document.addEventListener('mousedown', self._capture, true);
        document.addEventListener('wheel', self._block, true);
      });

      /* Esc 统一管所有面板（浏览器默认 Esc 会释放指针锁，正好配合）。
         v0.9：对局中按 Esc = 释放鼠标 + 打开设置页（取代原来的 O 键）。
         这里 stopImmediatePropagation，避免同一次 keydown 又被 04-player 记成
         settings 动作、导致主循环 handleKeys 再 toggle 一次把面板关掉。 */
      document.addEventListener('keydown', function (e) {
        if (e.code !== 'Escape') return;
        if (self.pending) { e.stopImmediatePropagation(); self.cancel(); return; }
        if (ctx.state.settingsOpen) { e.stopImmediatePropagation(); self.close(ctx); return; }
        if (ctx.state.buyOpen) { e.stopImmediatePropagation(); CQB.UI.setShop(ctx, false); return; }
        if (ctx.state.helpOpen) { e.stopImmediatePropagation(); CQB.UI.closeHelp(ctx); return; }
        if (CQB.Loadout && CQB.Loadout.open) { e.stopImmediatePropagation(); CQB.Loadout.closePanel(ctx); return; }
        /* 对局进行中（界面遮罩已收起）：开设置页 */
        if (!ctx.state.overlay) { e.stopImmediatePropagation(); self.open(ctx); }
      });
    },

    _block: function (e) { e.preventDefault(); e.stopImmediatePropagation(); },

    _capture: function (e) {
      var self = CQB.Settings;
      if (!self.pending) return;
      e.preventDefault(); e.stopImmediatePropagation();
      var code = e.type === 'mousedown' ? 'Mouse' + e.button : e.code;
      if (code === 'Escape') { self.cancel(); return; }
      var action = self.pending;
      var old = data.keys[action].slice();
      var hit = Keys.resolveConflict(code, action);
      data.keys[action] = [code];
      /* 若两个动作完全撞车，把旧键还给被顶掉的那个动作 */
      if (hit.length && old.length) {
        var victim = null;
        Object.keys(ACTIONS).forEach(function (id) {
          if (!victim && hit.indexOf(ACTIONS[id].name) >= 0 && !data.keys[id].length) victim = id;
        });
        if (victim) data.keys[victim] = [old[0]];
      }
      self.cancel();
      saveNow();
      apply(CQB.ctx);
      self.sync();
      CQB.UI.refreshKeyLabels(CQB.ctx);
      CQB.UI.toast(hit.length ? ('已绑定 ' + codeLabel(code) + '（' + hit.join('、') + ' 已解绑）') : ('已绑定 ' + codeLabel(code)), 2);
    },

    cancel: function () {
      this.pending = null;
      document.removeEventListener('keydown', this._capture, true);
      document.removeEventListener('mousedown', this._capture, true);
      document.removeEventListener('wheel', this._block, true);
      this.renderKeys();
    },

    open: function (ctx) {
      if (ctx.state.settingsOpen) return;
      ctx.state.settingsOpen = true;
      CQB.UI.setShop(ctx, false);
      this.el.classList.remove('hide');
      this.sync();
      try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
    },
    close: function (ctx) {
      if (this.pending) this.cancel();
      ctx.state.settingsOpen = false;
      this.el.classList.add('hide');
      if (!ctx.state.overlay) CQB.Player.requestLock(ctx);
    },
    toggle: function (ctx) { if (ctx.state.settingsOpen) this.close(ctx); else this.open(ctx); },

    setMuted: function (ctx, v) {
      data.muted = !!v;
      apply(ctx); this.sync(); saveNow();
    },
  };

  CQB.Keys = Keys;
  CQB.Settings = Settings;
})(window.CQB);
