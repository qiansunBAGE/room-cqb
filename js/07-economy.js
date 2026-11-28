/* =========================================================================
 * 07-economy.js — 回合制攻防 / 经济 / 商店
 * -------------------------------------------------------------------------
 * 状态机：buy(16s 准备+购买) -> live(100s 交战) -> end(5s 结算) -> 下一回合
 * 胜利条件：清空守军 或 A 点占领 12 秒；失败：被击倒 或 时间耗尽。
 * 经济：胜 +3000 / 负 +1900（连败递增补偿）/ 击杀 +200 / 占点 +300，
 *      商店买武器、护甲与 Q/E 技能充能；C 每回合免费补满、X 靠充能。
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var U = CQB.Util, CFG = CQB.CFG;

  var Economy = {
    init: function (dt, ctx) {
      var st = ctx.state;
      st.money = CFG.economy.start;
      st.owned = { classic: true };
      CQB.Combat.equip(ctx, 'classic');
      this.startRound(ctx);
    },

    /* ------------------------------ 回合流程 ------------------------------ */
    startRound: function (ctx) {
      var st = ctx.state, W = CFG.weapons[st.weapon];
      st.phase = 'buy'; st.phaseT = CFG.round.buyTime;
      st.hp = CFG.player.hp; st.kills = 0;
      st.capture = 0; st.captured = false;
      st.mag = W.mag; st.reserve = W.reserve; st.reloading = 0;
      st.lastRoundWin = null;
      CQB.Player.reset(ctx);
      CQB.Combat.resetRound(ctx);
      CQB.Skills.resetRound(ctx);
      CQB.UI.setShop(ctx, false);
      CQB.UI.hideOverlay();
      CQB.Audio.play('round');
      ctx.bus.emit('round:start', { round: st.round });
      CQB.UI.toast('第 ' + st.round + ' 回合 · 购买阶段（按 B 打开商店）', 3);
    },

    endRound: function (ctx, win, reason) {
      var st = ctx.state;
      if (st.phase !== 'live' || st.mode === 'tdm') return; // 团队战由 TDM 判胜
      st.phase = 'end'; st.phaseT = CFG.round.endTime;
      if (win) st.scoreAtk++; else st.scoreDef++;
      var lossBonus = Math.min(CFG.economy.maxLossBonus, st.lossStreak * CFG.economy.lossBonus);
      var reward = win ? CFG.economy.win : CFG.economy.lose + lossBonus;
      st.money = Math.min(CFG.economy.maxMoney, st.money + reward);
      st.lossStreak = win ? 0 : st.lossStreak + 1;
      st.lastRoundWin = win; st.lastReward = reward;
      try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
      CQB.Audio.play('round');
      ctx.bus.emit('round:end', { win: win, reason: reason, reward: reward });
    },

    skipEnd: function (ctx) { if (ctx.state.phase === 'end') this.nextRound(ctx); },

    nextRound: function (ctx) {
      var st = ctx.state;
      st.round++;
      if (st.round > CFG.round.maxRounds) {
        st.round = 1; st.scoreAtk = 0; st.scoreDef = 0;
        st.money = CFG.economy.start; st.ultKills = 0; st.armor = 0;
        st.owned = { classic: true };
        /* 必须走 Combat.equip：它会同步 st.weapon/mag/reserve 并广播 weapon:equip，
           只写 st.weapon 会导致手里还是上一把枪的模型（v0.6 遗留不一致） */
        CQB.Combat.equip(ctx, 'classic');
        CQB.UI.toast('训练循环重启', 2.5);
      }
      CQB.UI.hideOverlay();
      this.startRound(ctx);
    },

    /* GLB 地图载入后重开当前回合 */
    restart: function (ctx) {
      var st = ctx.state;
      st.phase = 'buy'; st.phaseT = CFG.round.buyTime;
      st.hp = CFG.player.hp; st.capture = 0; st.captured = false; st.kills = 0;
      CQB.Player.reset(ctx);
      CQB.Combat.resetRound(ctx);
      CQB.Skills.resetRound(ctx);
      CQB.UI.hideOverlay();
      CQB.UI.setShop(ctx, false);
      ctx.bus.emit('round:start', { round: st.round, restarted: true });
      CQB.UI.toast('地图已更新，回合重新开始', 2.5);
    },

    /* ------------------------------ 商店 ------------------------------ */
    buy: function (ctx, id) {
      var st = ctx.state, parts = id.split(':'), kind = parts[0], key = parts[1];
      if (st.phase === 'end') return { ok: false, msg: '回合结算中' };
      var price = 0;
      if (kind === 'weapon') {
        var W = CFG.weapons[key];
        if (!W) return { ok: false, msg: '未知武器' };
        if (st.owned[key]) { CQB.Combat.equip(ctx, key); return { ok: true, msg: '已切换 ' + W.name }; }
        price = W.price;
        if (st.money < price) return { ok: false, msg: '信用点不足' };
        st.money -= price; st.owned[key] = true;
        CQB.Combat.equip(ctx, key);
        return { ok: true, msg: '购买 ' + W.name + '  -¥' + price };
      }
      if (kind === 'armor') {
        var val = key === 'heavy' ? CFG.player.armorMax : 25;
        price = key === 'heavy' ? 1000 : 400;
        if (st.armor >= val) return { ok: false, msg: '已有同级或更高护甲' };
        if (st.money < price) return { ok: false, msg: '信用点不足' };
        st.money -= price; st.armor = val;
        return { ok: true, msg: '护甲 +' + val + '  -¥' + price };
      }
      /* 英雄技能不进商店：技能 1 每回合重置次数，技能 2 每回合重置冷却 */
      return { ok: false, msg: '未知商品' };
    },

    /* 可用武器槽：3v3 由 Loadout 指定的主/副武器优先，其余按 CFG 顺序补齐
       （v0.6 直接用 Object.keys(CFG.weapons)[index]，键 1-5 只能命中原生前 5 把，
         选到 LMG/DMR/连发狙/霰弹后再也切不回来 —— v0.7 修掉） */
    slots: function (ctx) {
      var st = ctx.state, ids = Object.keys(CFG.weapons), out = [], seen = {};
      var lo = st.loadout;
      if (lo) {
        if (lo.primary && CFG.weapons[lo.primary]) { out.push(lo.primary); seen[lo.primary] = 1; }
        if (lo.secondary && CFG.weapons[lo.secondary]) { out.push(lo.secondary); seen[lo.secondary] = 1; }
      }
      for (var i = 0; i < ids.length; i++) {
        if (seen[ids[i]]) continue;
        if (st.owned && st.owned[ids[i]]) out.push(ids[i]);
      }
      return out;
    },

    switchWeapon: function (ctx, index) {
      var st = ctx.state, list = this.slots(ctx), id = list[index];
      if (!id) {
        var tip = (st.mode === 'tdm' || st.mode === 'duel3') ? '装备面板' : '商店';
        CQB.UI.toast('该槽位没有武器（按 B 打开' + tip + '）', 1.4);
        return;
      }
      if (st.weapon === id) return;
      CQB.Combat.equip(ctx, id);
      CQB.UI.toast('装备 ' + CFG.weapons[id].name, 1.2);
    },

    toggleShop: function (ctx) {
      /* v0.7：3v3（人机 / 联机）没有经济，B 键改为重开装备面板，而不是弹一句「没有商店」 */
      if (ctx.state.mode === 'tdm' || ctx.state.mode === 'duel3') {
        if (CQB.Loadout && CQB.Loadout.openPanel) CQB.Loadout.openPanel(ctx);
        else CQB.UI.toast('团队战没有商店，武器与技能免费', 1.5);
        return;
      }
      CQB.UI.setShop(ctx, !ctx.state.buyOpen);
      if (!ctx.state.buyOpen && !ctx.state.overlay && !ctx.state.settingsOpen && !ctx.state.helpOpen) {
        CQB.Player.requestLock(ctx);
      }
    },

    /* ------------------------------ 每帧 ------------------------------ */
    update: function (dt, ctx) {
      var st = ctx.state;
      /* 团队战由 TDM.update 独立计时，回合经济状态机必须让路 */
      if (st.mode === 'tdm' || st.phase === 'loading') return;
      st.phaseT -= dt;
      if (st.phase === 'buy' && st.phaseT <= 0) {
        st.phase = 'live'; st.phaseT = CFG.round.liveTime;
        CQB.UI.setShop(ctx, false);
        CQB.Audio.play('round');
        CQB.UI.toast('交战开始：清空守军或占领 A 点', 2.5);
        ctx.bus.emit('phase:live', { round: st.round });
      } else if (st.phase === 'live' && st.phaseT <= 0) {
        this.endRound(ctx, false, '进攻时间耗尽');
      } else if (st.phase === 'end' && st.phaseT <= 0) {
        this.nextRound(ctx);
      }
    }
  };

  CQB.Economy = Economy;
})(window.CQB);
