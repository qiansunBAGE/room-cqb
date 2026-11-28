/* =========================================================================
 * 02-ui.js — DOM HUD / 商店 / 小地图 / 屏幕反馈
 * -------------------------------------------------------------------------
 * 沿用 VR OI 与 binRick/fps 的共同结论：HUD 全部用 DOM 覆盖层，文字清晰、
 * 零 draw call；每帧用差分写入避免无意义的 reflow；小地图走独立 2D canvas。
 * Playground 版不需要 index.html：所有节点由 build() 动态生成。
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var U = CQB.Util;
  var SLOTS = ['skill_1', 'skill_2', 'ultimate'];

  function h(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    return e;
  }
  function setText(el, txt) { if (el && el.textContent !== txt) el.textContent = txt; }
  function setWidth(el, w) { if (el) { var v = U.clamp(w, 0, 100).toFixed(0) + '%'; if (el.style.width !== v) el.style.width = v; } }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }

  CQB.UI = {
    el: {}, toasts: [], crossSpread: 0, dmgT: 0, flashT: 0, hitT: 0, mapTick: 0,

    /* Playground 单文件版把 css/hud.css 内容内联注入 */
    injectStyle: function (css) {
      if (!css || document.getElementById('cqb-style')) return;
      var s = document.createElement('style'); s.id = 'cqb-style'; s.textContent = css;
      document.head.appendChild(s);
    },

    build: function (host) {
      /* 重复运行（Playground 反复 Run）时清空瞬时状态 */
      this.toasts = []; this.crossSpread = 0; this.dmgT = 0; this.flashT = 0; this.hitT = 0; this.mapTick = 0;
      var ui = h('div'); ui.id = 'cqb-ui-inner';
      ui.innerHTML = [
        '<div id="cqb-vignette"></div>',
        '<div id="cqb-dmg"></div>',
        '<div id="cqb-flash"></div>',
        '<div id="cqb-expose-flash"></div>',
        '<div id="cqb-exposed" class="hide"></div>',
        '<div id="cqb-top">',
        '  <div class="cell"><div class="lbl">ATTACK</div><div class="big atk" id="cqb-score-a">0</div></div>',
        '  <div class="cell"><div class="lbl">ROUND</div><div class="big" id="cqb-round">1</div></div>',
        '  <div class="cell"><div class="lbl">PHASE</div><div class="big" id="cqb-phase-tag">准备</div><div class="lbl" id="cqb-timer">00:16</div></div>',
        '  <div class="cell"><div class="lbl">DEFENSE</div><div class="big def" id="cqb-score-d">0</div></div>',
        '  <div class="cell"><div class="lbl">CREDITS</div><div class="big money" id="cqb-money">800</div></div>',
        '</div>',
        '<div id="cqb-cross"><i class="dot"></i><i class="t"></i><i class="b"></i><i class="l"></i><i class="r"></i></div>',
        '<div id="cqb-hitmark"></div>',
        '<div id="cqb-vitals" class="pane">',
        '  <div class="row"><span>生命</span><span class="num" id="cqb-hp-num">100</span></div>',
        '  <div class="bar" id="cqb-hp-bar"><i></i></div>',
        '  <div class="row"><span>护甲</span><span class="num" id="cqb-ar-num">0</span></div>',
        '  <div class="bar" id="cqb-ar-bar"><i></i></div>',
        '</div>',
        '<div id="cqb-ammo" class="pane">',
        '  <div id="cqb-weapon-name">CLASSIC</div>',
        '  <div id="cqb-ammo-num">12<small> / 36</small></div>',
        '  <div id="cqb-reload"></div>',
        '</div>',
        '<div id="cqb-skills"></div>',
        '<div id="cqb-minimap" class="pane"><canvas id="cqb-map-canvas" width="332" height="280"></canvas></div>',
        '<div id="cqb-killfeed"></div>',
        '<div id="cqb-status"></div>',
        '<div id="cqb-toast"></div>',
        '<div id="cqb-fps" class="hide"></div>',
        '<button id="cqb-btn-settings">⚙ 设置</button>',
        '<div id="cqb-shop" class="hide cqb-light"></div>',
        '<div id="cqb-overlay"></div>'
      ].join('\n');
      host.appendChild(ui);

      var ids = ['cqb-top', 'cqb-score-a', 'cqb-score-d', 'cqb-round', 'cqb-phase-tag', 'cqb-timer', 'cqb-money',
        'cqb-cross', 'cqb-hitmark', 'cqb-hp-num', 'cqb-ar-num', 'cqb-hp-bar', 'cqb-ar-bar',
        'cqb-weapon-name', 'cqb-ammo-num', 'cqb-reload', 'cqb-skills', 'cqb-map-canvas',
        'cqb-killfeed', 'cqb-status', 'cqb-toast', 'cqb-shop', 'cqb-overlay', 'cqb-flash', 'cqb-dmg',
        'cqb-fps', 'cqb-btn-settings', 'cqb-expose-flash', 'cqb-exposed'];
      for (var i = 0; i < ids.length; i++) this.el[ids[i]] = document.getElementById(ids[i]);
      this.el.hpFill = this.el['cqb-hp-bar'].firstElementChild;
      this.el.arFill = this.el['cqb-ar-bar'].firstElementChild;
      this.el.mapCtx = this.el['cqb-map-canvas'].getContext('2d');

      var hero = CQB.Heroes.list[0], wrap = this.el['cqb-skills'], html = '';
      SLOTS.forEach(function (slot) {
        var d = hero.skills[slot];
        html += '<div class="skill ' + (slot === 'ultimate' ? 'ult' : '') + '" id="cqb-sk-' + slot + '">' +
          '<div class="ult-fill" id="cqb-ult-' + slot + '"></div>' +
          '<div class="key" id="cqb-skkey-' + slot + '">-</div>' +
          '<div class="nm" id="cqb-sknm-' + slot + '">' + d.name + '</div>' +
          '<div class="st" id="cqb-skst-' + slot + '"></div><div class="cd" id="cqb-skcd-' + slot + '"></div></div>';
      });
      wrap.innerHTML = html;
      SLOTS.forEach(function (slot) {
        var E = CQB.UI.el;
        E['sk-' + slot] = document.getElementById('cqb-sk-' + slot);
        E['skst-' + slot] = document.getElementById('cqb-skst-' + slot);
        E['skcd-' + slot] = document.getElementById('cqb-skcd-' + slot);
        E['ult-' + slot] = document.getElementById('cqb-ult-' + slot);
        E['skkey-' + slot] = document.getElementById('cqb-skkey-' + slot);
        E['sknm-' + slot] = document.getElementById('cqb-sknm-' + slot);
      });
      this.refreshKeyLabels();
    },

    /* 改键后立刻刷新所有显示键名的地方（技能栏 / 商店 / 帮助） */
    refreshKeyLabels: function (ctx) {
      var K = CQB.Keys;
      if (!K) return;
      var e = this.el;
      SLOTS.forEach(function (slot) {
        if (e['skkey-' + slot]) setText(e['skkey-' + slot], K.label(slot));
      });
      var close = e['cqb-shop'] && e['cqb-shop'].querySelector('.close');
      if (close) setText(close, '关闭 [' + K.label('shop') + ']');
    },

    /* 主界面选英雄后同步技能栏名称 */
    applyHero: function (ctx) {
      var hero = CQB.Heroes.current(ctx), e = this.el;
      SLOTS.forEach(function (slot) {
        if (e['sknm-' + slot]) setText(e['sknm-' + slot], hero.skills[slot].name);
      });
      this.refreshKeyLabels();
    },

    /* 探测波扫到敌人：1s 红黑快闪 + 屏幕上方「位置暴露」提示框 */
    positionExposed: function (n) {
      var f = this.el['cqb-expose-flash'], box = this.el['cqb-exposed'];
      if (f) { f.classList.remove('on'); void f.offsetWidth; f.classList.add('on'); }
      if (box) {
        box.textContent = '⚠ 位置暴露 · ' + n + ' 名敌人被标出';
        box.classList.remove('hide');
        clearTimeout(this._exposeT);
        this._exposeT = setTimeout(function () { box.classList.add('hide'); }, 2000);
      }
      CQB.Audio.play('hurt');
    },

    init: function (dt, ctx) { this.menuOpen = false; this.bind(ctx); },

    bind: function (ctx) {
      var bus = ctx.bus;
      var sb = document.getElementById('cqb-btn-settings');
      if (sb) sb.onclick = function () { CQB.Settings.toggle(ctx); };
      bus.on('kill', function (p) { CQB.UI.killfeed('<b>YOU</b> 淘汰 ' + esc(p.name) + ' <span style="color:#ffc766">+200</span>'); });
      bus.on('damage:taken', function (p) { CQB.UI.damage(p.amount); });
      bus.on('weapon:fire', function () { CQB.UI.crossSpread = Math.min(CQB.UI.crossSpread + 7, 22); });
      bus.on('round:end', function (p) { CQB.UI.result(ctx, p); });
      bus.on('round:start', function () { CQB.UI.hideOverlay(); });
      bus.on('toast', function (t) { CQB.UI.toast(typeof t === 'string' ? t : t.msg, t.dur); });
      bus.on('hitmarker', function (k) { CQB.UI.hitmarker(k && k.kill); });
    },

    /* ----------------------- 屏幕反馈 ----------------------- */
    toast: function (msg, dur) {
      var t = { msg: msg, t: dur || 2.2 };
      this.toasts.push(t);
      if (this.toasts.length > 4) this.toasts.shift();
      this.renderToasts();
    },
    renderToasts: function () {
      var el = this.el['cqb-toast']; if (!el) return;
      el.innerHTML = this.toasts.map(function (t) { return '<div>' + esc(t.msg) + '</div>'; }).join('');
    },
    killfeed: function (html) {
      var el = this.el['cqb-killfeed']; if (!el) return;
      var d = h('div', '', html); el.insertBefore(d, el.firstChild);
      while (el.children.length > 5) el.removeChild(el.lastChild);
      setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 6000);
    },
    hitmarker: function (kill) {
      this.hitT = 0.16;
      var e = this.el['cqb-hitmark']; if (!e) return;
      e.className = 'on' + (kill ? ' kill' : '');
    },
    flash: function (strength) { this.flashT = Math.max(this.flashT, strength || 1); },
    damage: function (amount) { this.dmgT = Math.min(1, this.dmgT + (amount || 10) / 45); },

    /* ----------------------- 遮罩层 ----------------------- */
    showOverlay: function (html, onBtn, cls) {
      var el = this.el['cqb-overlay']; if (!el) return;
      this.menuOpen = true;   /* HUD 层据此隐藏小地图 / 声纹条（v0.8 修：回主菜单残留） */
      el.className = 'cqb-light ' + (cls || ''); // V0.2：所有菜单遮罩统一浅蓝白
      el.innerHTML = '<div class="card2">' + html + '</div>';
      if (!onBtn) return;
      var acts = el.querySelectorAll('button[data-act]');
      if (acts.length) {
        Array.prototype.forEach.call(acts, function (b) {
          b.onclick = function () { onBtn(b.getAttribute('data-act')); };
        });
      } else {
        var btn = el.querySelector('button');
        if (btn) btn.onclick = onBtn;
      }
    },
    hideOverlay: function () {
      var el = this.el['cqb-overlay']; if (!el) return;
      el.className = 'hide'; el.innerHTML = '';
      this.menuOpen = false;
    },
    /* 开始界面：先选英雄，再进入训练（VR OI 的标题渐变 / 卡片 / 键帽 / 版本日志） */
    startScreen: function (ctx) {
      var K = CQB.Keys, k = function (a) { return K.kbd(a); };
      var hero = CQB.Heroes.current(ctx);
      var cards = CQB.Heroes.list.map(function (h) {
        return '<button class="hero-card ' + (h.id === ctx.state.hero ? 'selected' : '') +
          '" data-act="hero:' + h.id + '" style="--hero-color:' + h.color + '">' +
          '<span class="hero-glyph">' + h.glyph + '</span>' +
          '<span class="hero-name">' + h.name + '</span>' +
          '<span class="hero-en">' + h.en + ' · ' + h.role + '</span></button>';
      }).join('');
      var rows = SLOTS.map(function (slot) {
        var d = hero.skills[slot];
        return '<div class="hd-row"><b>' + k(slot) + '</b>' +
          '<span class="hd-name">' + d.name + '</span><span class="hd-tag">' + d.tag + '</span>' +
          '<p>' + d.desc + '</p></div>';
      }).join('');
      var menuMode = ctx.state.menuMode || 'training';
      var diffs = (CQB.TDM && CQB.TDM.DIFFICULTIES) || [
        { id: 'easy', name: '新兵', desc: '' }, { id: 'normal', name: '士兵', desc: '' },
        { id: 'hard', name: '精锐', desc: '' }, { id: 'veteran', name: '老兵', desc: '' }
      ];
      var modes = [
        { id: 'training', name: '训练模式', en: 'TRAINING', glyph: '◎', desc: '教学楼白盒 · 回合攻防 · 商店买枪 · 三技能' },
        { id: 'tdm', name: '3v3 人机对战', en: 'TEAM DEATHMATCH', glyph: '⚔', desc: '工厂地图 · 5 分钟 / 先到 150 杀 · 可选人机强度' },
        { id: 'duel', name: '1v1 单挑', en: 'DUEL', glyph: '🥊', desc: '装卸货场 · 1v1 联机对枪 · 上半身一枪死' },
        { id: 'tdm3', name: '3v3 联机团队战', en: '3V3 ONLINE', glyph: '🌐', desc: '小镇庭院 · 联机 3v3 · 友军免伤 · 小地图 / 声纹条' }
      ].map(function (m) {
        return '<button class="mode-card ' + (menuMode === m.id ? 'selected' : '') + '" data-act="mode:' + m.id + '">' +
          '<span class="mode-glyph">' + m.glyph + '</span>' +
          '<span class="mode-name">' + m.name + '</span>' +
          '<span class="mode-en">' + m.en + '</span>' +
          '<span class="mode-desc">' + m.desc + '</span></button>';
      }).join('');
      var diffHtml = menuMode === 'tdm'
        ? '<div class="set-title" style="text-align:left">人机强度</div><div class="cqb-diffs">' +
          diffs.map(function (d) {
            return '<button class="diff-card ' + (ctx.state.difficulty === d.id ? 'selected' : '') + '" data-act="diff:' + d.id + '">' +
              '<b>' + d.name + '</b><span>' + (d.desc || d.id) + '</span></button>';
          }).join('') + '</div>'
        : '';
      this.showOverlay(
        '<i class="cdec tl"></i><i class="cdec br"></i>' +
        '<button class="cqb-corner mm-tl" data-act="help">📖 帮助</button>' +
        '<button class="cqb-corner mm-tr" data-act="settings">⚙ 设置</button>' +
        '<h1 class="cqb-title">ROOM CQB<span class="cqb-ver">V' + CQB.CFG.version + '</span></h1>' +
        '<div class="cqb-sub">CLOSE QUARTERS BATTLE · TRAINING / 3V3 TDM / 1V1 DUEL / 3V3 ONLINE</div>' +
        '<div class="set-title" style="text-align:left">选择模式</div>' +
        '<div class="cqb-modes">' + modes + '</div>' +
        '<button class="enc-btn" data-act="encyclopedia">📖 武器图鉴 · 身体部位伤害</button>' +
        diffHtml +
        '<div class="set-title" style="text-align:left">选择英雄</div>' +
        '<div class="cqb-heroes">' + cards + '</div>' +
        '<div class="hero-desc">' + hero.desc + '</div>' +
        '<div class="hero-detail">' + rows + '</div>' +
        '<div class="cqb-hint">' +
          k('forward') + k('left') + k('back') + k('right') + ' 移动 · ' + k('sprint') + ' 冲刺 · ' + k('crouch') + ' 蹲 · ' + k('jump') + ' 跳 · ' + k('sprint') + '+' + k('crouch') + ' 滑铲<br>' +
          k('fire') + ' 开火 · ' + k('ads') + ' 瞄准 · ' + k('reload') + ' 换弹 · ' + k('shop') + ' 商店<br>' +
          k('tac_throw') + ' 投掷（烟雾 / 闪光）· ' + k('tac_melee') + ' 破门锤 · ' + k('settings') + ' 设置（对局中按 Esc）= 释放鼠标<br>' +
          '<span class="goal">' + (menuMode === 'tdm'
            ? '目标：5 分钟内击杀数领先，或任一方先达到 150 杀'
            : '目标：清空守军，或进入 A 点占领 12 秒') + '</span>' +
        '</div>' +
        '<div class="cqb-hint" style="color:#5d6880;font-size:11px">每个英雄 3 个技能 · 技能 1 每回合 2 次 · 技能 2 按下即计 40s 冷却 · 大招靠 7 杀</div>' +
        '<button class="cqb-main-btn" data-act="start">以「' + hero.name + '」' + (menuMode === 'tdm' ? '进入 3v3 对战' : (menuMode === 'duel' ? '进入 1v1 单挑' : (menuMode === 'tdm3' ? '进入 3v3 联机' : '进入训练'))) + '</button>' +
        '<details class="cqb-log"><summary>版本记录 · V' + CQB.CFG.version + '</summary><ul>' +
          '<li><span class="cv">V1.4</span>人机整体强化，参考 CS 系 bot / 开源 shooter-ai 的通用结构：<br>' +
            '① 感知有记忆：看见就记「最后已知位置」，队友 22m 内互相 callout 共享（带 1.4m 噪声），过期作废不再追亡灵；<br>' +
            '② 听觉独立成一路：玩家开枪会按难度半径（14/20/26/34m）把附近敌兵引过来，且只给带误差的大致方位；<br>' +
            '③ 转向限速（3~12 弧度/秒）：不再瞬转身爆头，对枪时有真实转身时间；<br>' +
            '④ 点射节奏 + 弹匣 + 换弹：打完一个点射要回正，换弹期完全哑火，连发后坐让越打越飘；<br>' +
            '⑤ 压制与掩体：子弹落在 2.6m 内会压制 1.5s（命中率 −40%），残血 / 被压制时环形采样找真正挡住威胁的掩体；<br>' +
            '⑥ 对枪走位：进入射界后横向拉扯换向，残血会拉开距离，不再是站桩靶子。</li>' +
          '<li><span class="cv">V1.3</span>修「双击 / 长按 Tab 会把鼠标放出来」：根因不在游戏键位，而是浏览器的默认 Tab 焦点切换 —— 焦点离开 canvas 后 pointer lock 被浏览器强制释放。现在对局中每一次 Tab keydown 都 preventDefault（长按的连续 keydown 全覆盖），设置 / 帮助面板与改键捕获时仍然放行，键盘用户照样能用 Tab 切控件。</li>' +
          '<li><span class="cv">V1.2</span>瞬狙手感：命中散布改由「瞄具就位程度」决定，不再按住右键就自动精准——开镜进程 ap ≥ 55% 判定为架稳（CODM 的 quick-scope 判定），此时散布压到 0.28×；没架稳按腰射打，带镜枪腰射额外罚 5.5×，所以「贴脸瞬间开枪」能中、纯腰射甩狙打不中。<br>' +
            '每把枪有独立开镜时间（狙击 0.30s / 连发狙 0.27s / DMR 0.24s / 步枪 0.17s / 冲锋枪 0.15s / 手枪 0.13s），收镜比开镜快 30%，方便连续瞬狙；镜筒展开速度与开镜时间同步。</li>' +
          '<li><span class="cv">V1.1</span>开镜整体换成 CODM 那套手感：瞄具分三类 —— 红点镜（VANDAL / SPECTRE / LMG，圆环外壳 + 半透明镜片 + 自发光红点带光晕）、机械瞄具（CLASSIC / GHOST / SHOTGUN，缺口式照门 + 细准星）、高倍镜（OPERATOR 6× / AUTO-SNIPER 4× / DMR 3×）。<br>' +
            '开镜插值从 14 提到 26（约 0.12s 贴脸），枪身前推 30mm 并放大 2%、带 0.8° 侧倾，做出推镜感；机瞄 / 红点的视野收窄从 0.75 改成 0.88（CODM 只轻微拉近，不再整屏缩小），持械移动速度 0.8 → 0.72。<br>' +
            '高倍镜的圆窗改成可收放：开镜瞬间镜筒从罩住整屏收到 64vmin 圆窗，收镜反向展开，配合变焦不再是"啪一下切黑"。</li>' +
          '<li><span class="cv">V1.0.1</span>机瞄修好了：后照门从一整块实心方块改成「底座 + 两根立柱」的缺口式，准星削到 9mm 宽——原来那块 78mm 宽的后照门在 0.5m 近景里显示约 125px，开镜时等于拿黑板糊住准心，现在是通过缺口看准星。</li>' +
          '<li><span class="cv">V1.0</span>开镜换成真正的光学准镜：狙击枪 ADS 不再把白盒镜筒怼到屏幕中心挡视野，而是把相机 FOV 收到 base/倍率（OPERATOR 6× / AUTO-SNIPER 4× / DMR 3×，逐像素真实放大，不是贴图拉伸），配合圆形光学视场（圆外纯黑 + 镜筒内壁暗角 + 镜片色散）与密位分划板（十字 / 密位点 / 测距梯 / 中心红点）；开镜时整把枪与双臂一起隐藏，鼠标灵敏度按倍率缩放（6× 下只有 1/4.7，不然一动就飞出画面），分划板随呼吸与开火后坐游走，开镜瞬间有镜片反光 + 机械声。</li>' +
          '<li><span class="cv">V0.9</span>Esc 键接管设置：对局中按 Esc 释放鼠标的同时弹出设置页（原来要按 O，Esc 只放鼠标什么都不做），设置里新增「退出对局」按钮（停掉团队战 / 联机接管、清 bot 与远端化身、回主界面）。<br>' +
            '战术投掷物做出来了：' + '<b>烟雾弹</b>（落地展开 16s 的烟团，真实遮挡 BOT 视线与小地图，穿烟看不见人）、' + '<b>闪光弹</b>（15m 内且不隔墙的敌人致盲 3.2s，背对只吃弱闪，玩家正对会被白屏糊住）、' + '<b>破门锤</b>（2.4m 近战，260 伤害一锤一个）。投掷键与近战键可在设置里改，HUD 左下角显示剩余数量，3v3 的装备面板里勾选的战术装备就是进局带的量。</li>' +
          '<li><span class="cv">V0.8.1</span>侦察位技能收紧为「只侦察敌人」：探测球的红色高亮轮廓、敌影连线的穿墙红线都不再作用在队友身上（v0.8 会把 3 名友军一起标红、连成一屏红线，既遮挡视野又没有信息量）；技能说明同步标注「队友不会被标记」。</li>' +
          '<li><span class="cv">V0.8</span>枪模与持枪动作整体重做，按 CoD ViewModel 分层：root → 锁骨 → 大臂 → 小臂 → 手 → 武器挂载点完整骨骼链，腰射 / 开镜 / 疾跑 / 蹲 / 滑铲五层姿态插值，鼠标惯性摆动与待机呼吸，开火二阶阻尼弹簧后坐，三段式换弹（抽匣 → 插匣 → 拉栓，弹匣中段下坠隐藏）；开镜按枪身长度自动前推 + FOV 收窄 + 准星淡出。' +
            '<b>根因修复</b>：枪模与手臂此前用相机局部坐标调用 setAbsolutePosition（该 API 按世界坐标解释），整条骨骼链被搬到世界原点，枪漂在离角色 8 米外的地上；改为父级相对局部偏移后，武器挂载点距相机 0.686 m、开镜瞄具落在准心线上（相机空间 y ≈ -0.013）。<br>' +
            '新增 3v3 装备选择面板（人机 3v3 / 联机 3v3 共用，7 主武器 / 2 副武器 / 护甲与战术装备，全部免费，B 键随时重开，选择本地记忆），修复 3v3 开局只有默认手枪。<br>' +
            '同时修：联机命中判定引用未声明变量导致 ReferenceError（打不中人）、数字键切换武器按对象索引取枪（选 LMG / DMR 后切不回）、装备面板打开时比赛不暂停（计时照跑、人机开局就打）、设置面板被新面板遮住、训练循环重启只改数据不换枪模。</li>' +
          '<li><span class="cv">V0.7</span>枪模骨骼系统重建的中间构建（对应 Room CQB v0.7.zip，未单独撰写发布说明），遗留问题已在 V0.8 一并修完。</li>' +
          '<li><span class="cv">V0.6</span>加入小地图（旋转视角，只显示队友不显示敌人）、声纹条（参考三角洲行动 / 暗区突围：仅显示敌方动静，波形振幅=噪声强度，能量偏向=声源左右方位）、联机 3v3 团队战（小镇庭院地图，分队计分、友军免伤、队友名牌）、新地图「小镇庭院」（参考 COD 核弹小镇）。</li>' +
          '<li><span class="cv">V0.5</span>加入更多枪械（参考现实数值）、身体部位伤害倍率系统（每把枪每个部位倍率不同，单发狙上半身一枪死）、动作骨骼系统（持枪更逼真，参考 CoD）、1v1 单挑联机（参考 VR OI，装卸货场地图）、武器图鉴（含身体部位图，CODM 风格）。</li>' +
          '<li><span class="cv">V0.4</span>加入滑铲动作（疾跑中按蹲，视点压低 + 速度衰减 + 持枪收枪姿态）、3v3 人机团队战（5 分钟 / 先到 150 杀，可选 4 档人机强度，规则 AI 含团队协同与重生）、工厂白盒地图；主界面可选训练 / 对战模式。</li>' +
          '<li><span class="cv">V0.3</span>加入第一人称持枪模型与程序化动作系统：按武器变形的白盒枪模、举镜瞄准（武器对齐准星 / FOV 收窄 / 准星淡出）、疾跑下压侧倾、移动摆动、鼠标惯性摆动、开火后坐弹簧、换弹下压；分层姿态叠加，参考 CoD ViewModel。</li>' +
          '<li><span class="cv">V0.2</span>主界面改为浅蓝 + 白色简洁配色，加入淡蓝网格、顶部渐变细线、卡片对角细角标；帮助 / 结算 / 商店 / 设置面板同步浅色，战斗 HUD 保留深色以保证可读性。</li>' +
          '<li><span class="cv">V0.1</span>首个正式版，本版包含：' +
            '<ul class="cv-sub">' +
              '<li>英雄系统：主界面选英雄；侦察位三技能 —— 探测球（每回合 2 次，抛物线 + 反弹一次 + 探测波被墙遮挡 + 红色轮廓与「位置暴露」反馈）、敌影连线（按下即计 40s CD，10s 红色穿墙细线）、幽影潜行（7 杀充能，隐形 10s + 视野放大 + 移速 ×1.2）</li>' +
              '<li>画面与界面：全屏渲染修复、VR OI 风格 HUD / 开始界面 / 商店、设置面板可改键位与灵敏度 / FOV / 音量</li>' +
              '<li>核心玩法：Babylon.js + Rapier 白盒 CQB、GLB 外部地图导入并生成凸包碰撞体、射线命中与墙体遮挡、回合经济、Bot A* 寻路</li>' +
              '<li>交付形态：可离线运行的本地工程 + 可直接粘贴 Babylon Playground 的单文件代码</li>' +
            '</ul>' +
          '</li>' +
        '</ul></details>',
        function (act) {
          if (act === 'encyclopedia') { if (CQB.Encyclopedia) CQB.Encyclopedia.open(ctx); else CQB.UI.toast('图鉴模块未加载', 2); return; }
          if (act === 'mode:duel') { ctx.state.menuMode = 'duel'; CQB.UI.startScreen(ctx); return; }
          if (act.indexOf('mode:') === 0) {
            ctx.state.menuMode = act.slice(5);
            CQB.UI.startScreen(ctx);
            return;
          }
          if (act.indexOf('diff:') === 0) {
            ctx.state.difficulty = act.slice(5);
            CQB.UI.startScreen(ctx);
            return;
          }
          if (act.indexOf('hero:') === 0) {
            var id = act.slice(5);
            CQB.Skills.setHero(ctx, id);
            CQB.UI.applyHero(ctx);
            CQB.UI.startScreen(ctx);
            return;
          }
          if (act === 'settings') { CQB.Settings.open(ctx); return; }
          if (act === 'help') { ctx._helpFromStart = true; CQB.UI.help(ctx); return; }
          CQB.Audio.resume();
          if (ctx.state.menuMode === 'tdm') {
            if (CQB.startTDM) CQB.startTDM(ctx.state.difficulty);
            else CQB.UI.toast('团队战模块未加载', 2);
            return;
          }
          if (ctx.state.menuMode === 'duel') {
            if (CQB.Net1v1 && CQB.Net1v1.connectUI) CQB.Net1v1.connectUI(ctx);
            else if (CQB.startDuel) CQB.startDuel(ctx);
            else CQB.UI.toast('单挑模块未加载', 2);
            return;
          }
          if (ctx.state.menuMode === 'tdm3') {
            if (CQB.Net1v1 && CQB.Net1v1.connectUI) CQB.Net1v1.connectUI(ctx, 'tdm3');
            else if (CQB.startNet3v3) CQB.startNet3v3(ctx);
            else CQB.UI.toast('3v3 联机模块未加载', 2);
            return;
          }
          CQB.UI.hideOverlay();
          ctx.state.overlay = false;
          CQB.Player.requestLock(ctx);
        }, 'start'
      );
    },
    result: function (ctx, p) {
      var win = p.win;
      this.showOverlay(
        '<h1 class="' + (win ? '' : 'bad') + '">' + (win ? '回合胜利' : '回合失败') + '</h1>' +
        '<p>' + esc(p.reason || '') + '</p>' +
        '<p>本回合收入 <span style="color:#ffc766">+' + p.reward + '</span> 信用点 · 击杀 ' + ctx.state.kills +
          ' · 大招充能 ' + ctx.state.ultKills + '/' + CQB.Heroes.current(ctx).skills.ultimate.need + '</p>' +
        '<p>比分 ' + ctx.state.scoreAtk + ' : ' + ctx.state.scoreDef + ' &nbsp; 第 ' + ctx.state.round + ' 回合</p>' +
        '<button class="btn primary" data-act="close">继续</button>',
        function () {
          CQB.UI.hideOverlay();
          if (CQB.Economy) CQB.Economy.skipEnd(ctx);
          CQB.Player.requestLock(ctx);
        }
      );
    },
    help: function (ctx) {
      if (ctx.state.helpOpen) { this.closeHelp(ctx); return; }
      ctx.state.helpOpen = true;
      var K = CQB.Keys, k = function (a) { return K.kbd(a); };
      this.showOverlay(
        '<h1>操作 / 机制</h1><div class="keys">' +
        '<b>移动</b>' + k('forward') + k('left') + k('back') + k('right') + '，' + k('sprint') + ' 冲刺，' + k('crouch') + ' 蹲（降低视线与脚步声），' + k('jump') + ' 跳<br>' +
        '<b>射击</b>' + k('fire') + ' 射线开火（Rapier castRay，墙真实挡弹），' + k('ads') + ' 瞄准，' + k('reload') + ' 换弹<br>' +
        '<b>战术装备</b>' + k('tac_throw') + ' 投掷（先烟雾后闪光；烟雾遮挡视线与小地图，闪光致盲敌人），' + k('tac_melee') + ' 破门锤近战（2.4m 内一锤击杀）<br>' +
        '<b>暂停</b>对局中按 Esc = 释放鼠标并打开设置页，设置里有「退出对局」<br>' +
        '<b>武器</b>' + k('weapon_1') + '…' + k('weapon_5') + ' 切换已购武器<br>' +
        '<b>英雄技能</b>' + k('skill_1') + ' 探测球（每回合 2 次）· ' + k('skill_2') + ' 敌影连线（CD 40s）· ' + k('ultimate') + ' 幽影潜行（7 杀）<br>' +
        '<b>界面</b>' + k('shop') + ' 商店 · ' + k('settings') + ' 设置（可改键位）· ' + k('help') + ' 帮助 · ' + k('mute') + ' 静音<br>' +
        '<b>地图</b>' + k('map_glb') + ' 导入外部 GLB · ' + k('map_whitebox') + ' 切回白盒 · Esc 关闭面板</div>' +
        '<p>地图：走廊 + 六间教室白盒；导入的 GLB 会自动为网格生成凸包碰撞体。探测波会被墙体挡住，红线与红色轮廓仅自己 / 全队可见；大招从开局或上次使用起累计 7 杀充能。</p>' +
        '<p class="sub2">所有键位都能在「设置」里重绑，改动即时生效并自动保存。</p>' +
        '<button class="btn primary" data-act="close">返回</button>',
        function () { CQB.UI.closeHelp(ctx); }
      );
      if (document.pointerLockElement) document.exitPointerLock();
    },
    closeHelp: function (ctx) {
      ctx.state.helpOpen = false;
      if (ctx._helpFromStart) {
        ctx._helpFromStart = false;
        ctx.state.overlay = true;
        CQB.UI.startScreen(ctx);
      } else {
        CQB.UI.hideOverlay();
        CQB.UI.setShop(ctx, false);
        CQB.Player.requestLock(ctx);
      }
    },

    /* ----------------------- 商店 ----------------------- */
    setShop: function (ctx, open) {
      var el = this.el['cqb-shop']; if (!el) return;
      ctx.state.buyOpen = !!open;
      if (!open) { el.classList.add('hide'); return; }
      /* 面板互斥：打开商店时收起设置面板 */
      if (ctx.state.settingsOpen && CQB.Settings) {
        CQB.Settings.cancel();
        ctx.state.settingsOpen = false;
        CQB.Settings.el.classList.add('hide');
      }
      if (document.pointerLockElement) document.exitPointerLock();
      this.renderShop(ctx);
      el.classList.remove('hide');
    },
    renderShop: function (ctx) {
      var el = this.el['cqb-shop'], st = ctx.state, W = CQB.CFG.weapons;
      var items = [];
      Object.keys(W).forEach(function (id) {
        if (W[id].price === 0) return;
        items.push({ group: '武器', id: 'weapon:' + id, name: W[id].name, price: W[id].price,
          desc: '伤害 ' + W[id].dmg + ' · ' + W[id].mag + ' 发 · ' + (W[id].auto ? '全自动' : '半自动'),
          owned: !!(st.owned && st.owned[id]) });
      });
      items.push({ group: '护甲', id: 'armor:light', name: '轻型护甲', price: 400, desc: '+25 护甲，吸收约 1 发步枪弹', owned: st.armor === 25 });
      items.push({ group: '护甲', id: 'armor:heavy', name: '重型护甲', price: 1000, desc: '+50 护甲，护甲上限拉满', owned: st.armor === 50 });
      /* 英雄技能不再靠商店购买：技能 1 每回合重置次数，技能 2 每回合重置冷却 */

      var groups = {}, order = [];
      items.forEach(function (it) { if (!groups[it.group]) { groups[it.group] = []; order.push(it.group); } groups[it.group].push(it); });
      var K = CQB.Keys;
      var html = '<div class="box"><h2>回合商店</h2><div class="sub">信用点 <span style="color:#ffc766">' +
        st.money + '</span> · 第 ' + st.round + ' 回合 · 按 ' + K.label('shop') + ' 关闭（准备阶段与回合中均可购买）</div>';
      order.forEach(function (g) {
        html += '<h3>' + g + '</h3><div class="grid">';
        groups[g].forEach(function (it) {
          var can = it.owned || st.money >= it.price;
          html += '<div class="card ' + (it.owned ? 'owned' : '') + '"><div class="n">' + it.name + '</div>' +
            '<div class="d">' + it.desc + '</div><div class="price">¥ ' + it.price + '</div>' +
            '<button data-id="' + it.id + '" ' + (can ? '' : 'disabled') + '>' + (it.owned ? '装备' : (can ? '购买' : '余额不足')) + '</button></div>';
        });
        html += '</div>';
      });
      html += '<button class="close btn">关闭 [' + K.label('shop') + ']</button></div>';
      el.innerHTML = html;
      var self = this;
      Array.prototype.forEach.call(el.querySelectorAll('button[data-id]'), function (b) {
        b.onclick = function () {
          var r = CQB.Economy.buy(ctx, b.getAttribute('data-id'));
          CQB.Audio.play(r.ok ? 'buy' : 'deny');
          if (!r.ok) self.toast(r.msg);
          else self.toast(r.msg);
          self.renderShop(ctx);
        };
      });
      el.querySelector('.close').onclick = function () { self.setShop(ctx, false); CQB.Player.requestLock(ctx); };
    },

    /* ----------------------- 小地图 ----------------------- */
    drawMap: function (ctx) {
      var c = this.el.mapCtx; if (!c || !ctx.map) return;
      var W = 332, H = 280, b = ctx.map.bounds || { minX: -25, maxX: 25, minZ: -16, maxZ: 16 };
      var sx = W / (b.maxX - b.minX), sz = H / (b.maxZ - b.minZ), s = Math.min(sx, sz) * 0.94;
      var ox = (W - (b.maxX - b.minX) * s) / 2, oz = (H - (b.maxZ - b.minZ) * s) / 2;
      function X(x) { return ox + (x - b.minX) * s; }
      function Z(z) { return oz + (z - b.minZ) * s; }
      c.clearRect(0, 0, W, H);
      c.fillStyle = '#0b1119'; c.fillRect(0, 0, W, H);
      c.strokeStyle = 'rgba(91,140,255,.09)'; c.lineWidth = 1;
      for (var gx = 0; gx < W; gx += 28) { c.beginPath(); c.moveTo(gx, 0); c.lineTo(gx, H); c.stroke(); }
      for (var gz = 0; gz < H; gz += 28) { c.beginPath(); c.moveTo(0, gz); c.lineTo(W, gz); c.stroke(); }
      var walls = ctx.map.walls || [];
      c.fillStyle = 'rgba(160,186,216,.62)';
      for (var i = 0; i < walls.length; i++) {
        var w = walls[i];
        c.fillRect(X(w.minX), Z(w.minZ), Math.max(1.5, (w.maxX - w.minX) * s), Math.max(1.5, (w.maxZ - w.minZ) * s));
      }
      /* 占点 */
      var cp = CQB.CFG.capture.center;
      c.strokeStyle = '#ffc766'; c.lineWidth = 2;
      c.beginPath(); c.arc(X(cp.x), Z(cp.z), CQB.CFG.capture.radius * s, 0, Math.PI * 2); c.stroke();
      /* 烟雾 */
      c.fillStyle = 'rgba(190,200,205,.4)';
      (ctx.smoke || []).forEach(function (sm) {
        c.beginPath(); c.arc(X(sm.c.x), Z(sm.c.z), sm.r * s, 0, Math.PI * 2); c.fill();
      });
      /* Bot：被标记时才显示，符合 CQB 信息战 */
      (ctx.bots || []).forEach(function (bot) {
        if (!bot.alive) return;
        if (!bot.marked && !CQB.Combat.playerCanSee(ctx, bot)) return;
        c.fillStyle = bot.marked ? '#ff2b3d' : '#ff5f6d';
        c.beginPath(); c.arc(X(bot.pos.x), Z(bot.pos.z), 3.4, 0, Math.PI * 2); c.fill();
      });
      /* 玩家 + 朝向 */
      if (ctx.player) {
        var p = ctx.player.pos, yaw = ctx.player.yaw;
        c.fillStyle = '#5b8cff'; c.beginPath(); c.arc(X(p.x), Z(p.z), 4.5, 0, Math.PI * 2); c.fill();
        c.strokeStyle = '#5b8cff'; c.lineWidth = 2; c.beginPath();
        c.moveTo(X(p.x), Z(p.z));
        c.lineTo(X(p.x + Math.sin(yaw) * 3), Z(p.z + Math.cos(yaw) * 3)); c.stroke();
      }
      c.strokeStyle = 'rgba(120,150,180,.28)'; c.lineWidth = 1;
      c.strokeRect(.5, .5, W - 1, H - 1);
    },

    /* ----------------------- 每帧更新（差分写 DOM） ----------------------- */
    update: function (dt, ctx) {
      var e = this.el, st = ctx.state;
      if (!e['cqb-phase-tag']) return;

      setText(e['cqb-score-a'], String(st.scoreAtk));
      setText(e['cqb-score-d'], String(st.scoreDef));
      setText(e['cqb-round'], String(st.round));
      setText(e['cqb-phase-tag'], st.phase === 'buy' ? '准备' : st.phase === 'live' ? '交战' : st.phase === 'end' ? '结算' : '加载');
      setText(e['cqb-timer'], U.fmtTime(st.phaseT));
      setText(e['cqb-money'], String(st.money));
      setText(e['cqb-hp-num'], String(Math.max(0, Math.ceil(st.hp))));
      setText(e['cqb-ar-num'], String(st.armor));
      setWidth(e.hpFill, st.hp / CQB.CFG.player.hp * 100);
      setWidth(e.arFill, st.armor / CQB.CFG.player.armorMax * 100);

      var W = CQB.CFG.weapons[st.weapon];
      setText(e['cqb-weapon-name'], W.name.toUpperCase());
      var ammoHtml = st.mag + '<small> / ' + st.reserve + '</small>';
      if (e['cqb-ammo-num'].innerHTML !== ammoHtml) e['cqb-ammo-num'].innerHTML = ammoHtml;
      setText(e['cqb-reload'], st.reloading > 0 ? '换弹中…' : (st.mag === 0 ? '按 ' + CQB.Keys.label('reload') + ' 换弹' : ''));

      /* 英雄 3 技能栏：次数 / 冷却 / 击杀充能 */
      var hero = CQB.Heroes.current(ctx);
      SLOTS.forEach(function (slot) {
        var box = e['sk-' + slot], txt = e['skst-' + slot], cd = e['skcd-' + slot], def = hero.skills[slot];
        if (!box) return;
        if (slot === 'skill_1') {
          var ch = st.charges.skill_1 || 0;
          box.classList.toggle('empty', ch <= 0);
          setText(txt, '×' + ch + ' / ' + def.charges);
          setWidth(cd, ch / def.charges * 100);
        } else if (slot === 'skill_2') {
          var t = CQB.Skills.cdLeft(ctx, slot);
          box.classList.toggle('empty', t > 0);
          setText(txt, t > 0 ? Math.ceil(t) + 's' :
            (CQB.Skills.linkT > 0 ? '生效 ' + Math.ceil(CQB.Skills.linkT) + 's' : 'READY'));
          setWidth(cd, (1 - t / def.cd) * 100);
        } else {
          var ready = st.ultKills >= def.need;
          setWidth(e['ult-' + slot], st.ultKills / def.need * 100);
          box.classList.toggle('ready', ready || st.invisibleT > 0);
          box.classList.toggle('empty', !ready && st.invisibleT <= 0);
          setText(txt, st.invisibleT > 0 ? '隐形 ' + Math.ceil(st.invisibleT) + 's' :
            (ready ? 'READY' : st.ultKills + '/' + def.need + ' 杀'));
          setWidth(cd, st.ultKills / def.need * 100);
        }
      });

      /* 状态行：占点 / 隐形 / 扫描 */
      var status = [];
      if (st.phase === 'live' && !st.captured) status.push('A 点占领 ' + Math.floor(st.capture / CQB.CFG.capture.time * 100) + '%');
      if (st.invisibleT > 0) status.push('幽影潜行 ' + st.invisibleT.toFixed(1) + 's');
      if (CQB.Skills.linkT > 0) status.push('敌影连线 ' + Math.ceil(CQB.Skills.linkT) + 's');
      if (ctx.scans && ctx.scans.length) status.push('扫描目标 ×' + ctx.scans.length);
      setText(e['cqb-status'], status.join('   '));

      /* FPS（设置里可开关） */
      if (st.showFps) {
        e['cqb-fps'].classList.remove('hide');
        setText(e['cqb-fps'], Math.round(ctx.engine.getFps()) + ' FPS');
      } else e['cqb-fps'].classList.add('hide');

      /* 准星扩散与屏幕反馈 */
      this.crossSpread = Math.max(0, this.crossSpread - dt * 34);
      var sp = 6 + this.crossSpread + (ctx.player && ctx.player.crouching ? -2 : 0);
      var cr = e['cqb-cross'];
      if (cr) {
        cr.querySelector('.t').style.top = (20 - sp - 8) + 'px';
        cr.querySelector('.b').style.top = (20 + sp) + 'px';
        cr.querySelector('.l').style.left = (20 - sp - 8) + 'px';
        cr.querySelector('.r').style.left = (20 + sp) + 'px';
      }
      if (this.hitT > 0) { this.hitT -= dt; if (this.hitT <= 0 && e['cqb-hitmark']) e['cqb-hitmark'].className = ''; }
      if (this.flashT > 0) { this.flashT = Math.max(0, this.flashT - dt * 1.8); e['cqb-flash'].style.opacity = Math.min(1, this.flashT).toFixed(3); }
      if (this.dmgT > 0) { this.dmgT = Math.max(0, this.dmgT - dt * 1.6); e['cqb-dmg'].style.opacity = (this.dmgT * 0.85).toFixed(3); }

      for (var i = this.toasts.length - 1; i >= 0; i--) {
        this.toasts[i].t -= dt;
        if (this.toasts[i].t <= 0) { this.toasts.splice(i, 1); this.renderToasts(); }
      }
      if (++this.mapTick % 4 === 0) this.drawMap(ctx);
    }
  };
})(window.CQB);
