/* =========================================================================
 * 07b-tdm.js — 团队死斗 (Team Deathmatch) 模式状态机（v0.7 接入 Loadout）
 * -------------------------------------------------------------------------
 * 3v3 人机团队战：5 分钟计时；任一方先达到 150 杀立即胜利；
 * 时间到按击杀数多者胜，相等为平局。
 * 只负责「比分 / 计时 / 结算事件」：Bot 生成由 CQB.TeamAI.start 负责，
 * 结算面板由 UI 订阅 'tdm:end' 显示；本模块不写 DOM、不介入经济回合。
 * v0.7 新增：接入 CQB.Loadout —— 进房/复活前弹出装备面板，确认后直接生效。
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var CFG = CQB.CFG;

  var TDM = {
    /* 难度档位：供 TeamAI 读取以调节 Bot 反应 / 枪法 / 协同 */
    DIFFICULTIES: [
      { id: 'easy',    name: '新兵', desc: '敌人反应慢、命中率低，适合熟悉地图与手感' },
      { id: 'normal',  name: '士兵', desc: '标准人机强度，攻守节奏均衡' },
      { id: 'hard',    name: '精锐', desc: '敌人枪法更准、协同更积极，压力明显提升' },
      { id: 'veteran', name: '老兵', desc: '最高强度，敌人频繁压枪与包抄，考验身法与配合' }
    ],

    /* ------------------------------ 开局 ------------------------------ */
    start: function (ctx, difficulty) {
      var st = ctx.state;
      st.mode = 'tdm';
      st.tdm = {
        timeLeft: 300,
        allyKills: 0,
        enemyKills: 0,
        target: 150,
        difficulty: difficulty,
        over: false,
        winner: null,
        reason: ''
      };

      st.phase = 'live';
      st.phaseT = 300;
      st.hp = CFG.player.hp;
      st.armor = 0;
      st.kills = 0;
      st.ultKills = 0;
      st.capture = 0;
      st.captured = false;
      st.money = 0;           // TDM 无金钱
      st.charges = { skill_1: 2 };
      st.reloading = 0;
      st.invisibleT = 0;
      st.ultSpeedMul = 1;
      st.ultFovMul = 1;

      if (CQB.UI && CQB.UI.setShop) CQB.UI.setShop(ctx, false);
      if (CQB.Player && CQB.Player.reset) CQB.Player.reset(ctx);

      /* 先给一份保底装配，保证即使 Loadout 面板还没确认也能正常开枪；
         面板确认后 Loadout.apply() 会覆盖它。 */
      var W0 = CFG.weapons['vandal'] || CFG.weapons['classic'];
      st.weapon = CFG.weapons['vandal'] ? 'vandal' : 'classic';
      st.mag = W0.mag; st.reserve = W0.reserve;
      st.owned = st.owned || {};
      st.owned[st.weapon] = true; st.owned['classic'] = true;
      if (CQB.Combat && CQB.Combat.equip) CQB.Combat.equip(ctx, st.weapon);

      /* tdm:start 广播后由 07c-loadout 延后一拍弹装备面板
         （必须晚于 startTDM 里后续的 hideOverlay / requestLock，否则面板会被冲掉） */
      ctx.bus.emit('tdm:start', { difficulty: difficulty });
    },

    /* ------------------------------ 每帧 ------------------------------ */
    update: function (dt, ctx) {
      var st = ctx.state;
      if (st.mode !== 'tdm' || !st.tdm || st.tdm.over) return;
      /* 装备面板 / 设置 / 商店打开时暂停计时，否则玩家还在选枪比赛就开打了 */
      if (st.overlay) return;
      var t = st.tdm;
      t.timeLeft -= dt;
      st.phaseT = t.timeLeft; // 每帧同步给 HUD 计时器
      if (t.timeLeft <= 0) {
        t.timeLeft = 0;
        st.phaseT = 0;
        var winner = t.allyKills > t.enemyKills ? 'ally' :
          (t.enemyKills > t.allyKills ? 'enemy' : 'draw');
        this.end(ctx, winner, '时间到');
      }
    },

    /* ------------------------------ 记杀 ------------------------------ */
    addKill: function (ctx, team) {
      var st = ctx.state;
      if (st.mode !== 'tdm' || !st.tdm || st.tdm.over) return;
      var t = st.tdm;
      if (team === 'ally') { t.allyKills++; st.kills++; }
      else if (team === 'enemy') { t.enemyKills++; }
      else return;
      if (t.allyKills >= t.target || t.enemyKills >= t.target) {
        this.end(ctx, team, '达成 ' + t.target + ' 杀');
      }
    },

    /* ------------------------------ 结算 ------------------------------ */
    end: function (ctx, winner, reason) {
      var st = ctx.state;
      var t = st.tdm;
      if (!t || t.over) return; // 防止同一帧重复结算
      t.over = true;
      t.winner = winner;
      t.reason = reason;
      st.phase = 'end';
      ctx.bus.emit('tdm:end', {
        winner: winner,
        reason: reason,
        allyKills: t.allyKills,
        enemyKills: t.enemyKills
      });
    },

    /* ------------------------------ 收尾 ------------------------------ */
    stop: function (ctx) {
      var st = ctx.state;
      st.mode = 'training';
      st.tdm = null;
      st.phase = 'buy';
      st.phaseT = CFG.round.buyTime;
      // 保留 Loadout 确认态：同一会话里再进 3v3 直接用上次的装配
      // （玩家想改装配按 B 重开面板）
    }
  };

  CQB.TDM = TDM;
})(window.CQB);