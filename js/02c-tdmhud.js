/* =========================================================================
 * 02c-tdmhud.js — 团队死斗独立 HUD（计分板 + 结算面板）
 * -------------------------------------------------------------------------
 * 自包含：自己注入 <style id="cqb-tdm-style">，DOM 全部动态创建，
 * 不依赖 css/hud.css，因此本地版与 Babylon Playground 版都能直接工作。
 * 数据来自 ctx.state.tdm（由 07b-tdm.js 维护），事件来自 ctx.bus。
 * 只负责显示：不生成 Bot、不改经济、不写其它模块的状态。
 * ========================================================================= */
(function (CQB) {
  'use strict';

  var STYLE_ID = 'cqb-tdm-style';
  var HUD_ID = 'cqb-tdm-hud';
  var RESULT_ID = 'cqb-tdm-result';
  /* 与 07b-tdm.js 的 DIFFICULTIES 对应；CQB.TDM 存在时以它为准（单一数据源） */
  var DIFF_NAMES = { easy: '新兵', normal: '士兵', hard: '精锐', veteran: '老兵' };

  var CSS = [
    '#cqb-tdm-hud, #cqb-tdm-result { font-family: -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif; }',
    '#cqb-tdm-hud {',
    '  position: absolute; top: 78px; left: 50%; transform: translateX(-50%);',
    '  z-index: 30; min-width: 360px; max-width: 92vw;',
    '  padding: 8px 18px 9px; border-radius: 10px;',
    '  background: rgba(11, 13, 18, .82);',
    '  border: 1px solid rgba(91, 140, 255, .35);',
    '  box-shadow: 0 6px 24px rgba(0, 0, 0, .45);',
    '  color: #e8edf6; text-align: center; pointer-events: none; display: none;',
    '}',
    '#cqb-tdm-hud .tdm-row { display: flex; align-items: center; justify-content: center; gap: 26px; }',
    '#cqb-tdm-hud .tdm-side, #cqb-tdm-hud .tdm-mid { min-width: 84px; }',
    '#cqb-tdm-hud .tdm-lbl { font-size: 10px; letter-spacing: .14em; color: #93a0b5; }',
    '#cqb-tdm-hud .tdm-num, #cqb-tdm-hud .tdm-time { font: 600 24px/1.15 "SF Mono", Consolas, monospace; }',
    '#cqb-tdm-hud .tdm-ally .tdm-num { color: #5b8cff; }',
    '#cqb-tdm-hud .tdm-enemy .tdm-num { color: #ff5f6d; }',
    '#cqb-tdm-hud .tdm-time { color: #ffcc57; }',
    '#cqb-tdm-hud .tdm-hint { margin-top: 6px; font-size: 11px; color: #aab6c8; }',
    '#cqb-tdm-hud .tdm-slide { margin-top: 3px; font-size: 11px; color: #5b8cff; }',
    '#cqb-tdm-result {',
    '  position: absolute; inset: 0; z-index: 60; display: none;',
    '  align-items: center; justify-content: center;',
    '  background: rgba(4, 6, 10, .78); backdrop-filter: blur(5px);',
    '  pointer-events: auto; padding: 16px;',
    '}',
    '#cqb-tdm-result .tdm-card {',
    '  width: 360px; max-width: 92vw; padding: 26px 28px 24px; border-radius: 14px;',
    '  background: rgba(11, 13, 18, .96);',
    '  border: 1px solid rgba(91, 140, 255, .35);',
    '  box-shadow: 0 18px 60px rgba(0, 0, 0, .6);',
    '  text-align: center; color: #e8edf6;',
    '}',
    '#cqb-tdm-result .tdm-title { margin: 0 0 10px; font-size: 30px; font-weight: 700; letter-spacing: .06em; }',
    '#cqb-tdm-result .tdm-title.win { color: #5b8cff; }',
    '#cqb-tdm-result .tdm-title.lose { color: #ff5f6d; }',
    '#cqb-tdm-result .tdm-title.draw { color: #ffcc57; }',
    '#cqb-tdm-result .tdm-score { font: 600 20px/1.3 "SF Mono", Consolas, monospace; margin-bottom: 8px; }',
    '#cqb-tdm-result .tdm-reason { font-size: 13px; color: #c7d2e2; margin-bottom: 4px; min-height: 18px; }',
    '#cqb-tdm-result .tdm-diff { font-size: 12px; color: #93a0b5; margin-bottom: 22px; }',
    '#cqb-tdm-result .tdm-actions { display: flex; gap: 12px; justify-content: center; }',
    '#cqb-tdm-result .tdm-actions button {',
    '  flex: 1; padding: 10px 14px; border-radius: 8px; font-size: 14px;',
    '  border: 1px solid #3a4a68; background: #1a2230; color: #e8edf6;',
    '  cursor: pointer; transition: .15s;',
    '}',
    '#cqb-tdm-result .tdm-actions button:hover { background: #28313f; border-color: #4a5878; transform: translateY(-1px); }',
    '#cqb-tdm-result .tdm-actions button.primary { background: #5b8cff; border-color: #5b8cff; color: #08101f; font-weight: 600; }',
    '#cqb-tdm-result .tdm-actions button.primary:hover { filter: brightness(1.12); }'
  ].join('\n');

  var HUD_HTML = [
    '<div class="tdm-row">',
    '  <div class="tdm-side tdm-ally"><div class="tdm-lbl">我方</div><div class="tdm-num" id="cqb-tdm-ally">0</div></div>',
    '  <div class="tdm-mid"><div class="tdm-lbl">剩余时间</div><div class="tdm-time" id="cqb-tdm-time">05:00</div></div>',
    '  <div class="tdm-side tdm-enemy"><div class="tdm-lbl">敌方</div><div class="tdm-num" id="cqb-tdm-enemy">0</div></div>',
    '</div>',
    '<div class="tdm-hint" id="cqb-tdm-hint">先到 150 杀 / 5 分钟 · 难度：--</div>',
    '<div class="tdm-slide" id="cqb-tdm-slide"></div>'
  ].join('');

  var RESULT_HTML = [
    '<div class="tdm-card">',
    '  <h1 class="tdm-title win" id="cqb-tdm-title">胜利</h1>',
    '  <div class="tdm-score" id="cqb-tdm-score">我方 0 : 0 敌方</div>',
    '  <div class="tdm-reason" id="cqb-tdm-reason"></div>',
    '  <div class="tdm-diff" id="cqb-tdm-diff">难度：--</div>',
    '  <div class="tdm-actions">',
    '    <button type="button" class="primary" id="cqb-tdm-again">再来一局</button>',
    '    <button type="button" id="cqb-tdm-menu">返回主界面</button>',
    '  </div>',
    '</div>'
  ].join('');

  var root = null, result = null, parts = {}, currentCtx = null, barShown = false;

  function setText(node, txt) { if (node && node.textContent !== txt) node.textContent = txt; }

  function fmtTime(t) {
    t = Math.max(0, Math.ceil(t));
    return ('0' + Math.floor(t / 60)).slice(-2) + ':' + ('0' + (t % 60)).slice(-2);
  }

  function difficultyName(id) {
    var list = CQB.TDM && CQB.TDM.DIFFICULTIES;
    if (list) for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].name;
    return DIFF_NAMES[id] || id || '标准';
  }

  /* 再来一局用：优先 ctx.state.difficulty，回退 ctx.state.tdm.difficulty */
  function getDifficulty(ctx) {
    var st = (ctx && ctx.state) || {};
    return st.difficulty || (st.tdm && st.tdm.difficulty) || 'normal';
  }

  function releaseLock() {
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
  }

  function showBar() { if (root && !barShown) { root.style.display = 'block'; barShown = true; } }
  function hideBar() { if (root && barShown) { root.style.display = 'none'; barShown = false; } }

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = CSS;
    (document.head || document.documentElement).appendChild(s);
  }

  function cacheParts() {
    function $ (id) { return document.getElementById(id); }
    parts.ally = $('cqb-tdm-ally');
    parts.enemy = $('cqb-tdm-enemy');
    parts.time = $('cqb-tdm-time');
    parts.hint = $('cqb-tdm-hint');
    parts.slide = $('cqb-tdm-slide');
    parts.rTitle = $('cqb-tdm-title');
    parts.rScore = $('cqb-tdm-score');
    parts.rReason = $('cqb-tdm-reason');
    parts.rDiff = $('cqb-tdm-diff');
    parts.rAgain = $('cqb-tdm-again');
    parts.rMenu = $('cqb-tdm-menu');
  }

  function ensureDom() {
    var host = document.getElementById('cqb-ui');
    if (!host) {
      host = document.createElement('div');
      host.id = 'cqb-ui';
      host.style.position = (CQB.isPlayground && CQB.isPlayground()) ? 'absolute' : 'fixed';
      host.style.inset = '0';
      host.style.zIndex = '20';
      host.style.pointerEvents = 'none';
      (document.body || document.documentElement).appendChild(host);
    }

    root = document.getElementById(HUD_ID);
    if (!root) {
      root = document.createElement('div');
      root.id = HUD_ID;
      root.innerHTML = HUD_HTML;
      host.appendChild(root);
    }
    result = document.getElementById(RESULT_ID);
    if (!result) {
      result = document.createElement('div');
      result.id = RESULT_ID;
      result.innerHTML = RESULT_HTML;
      host.appendChild(result);
    }
    cacheParts();

    if (parts.rAgain && !parts.rAgain._tdmBound) {
      parts.rAgain._tdmBound = true;
      parts.rMenu._tdmBound = true;
      parts.rAgain.onclick = function () {
        releaseLock();
        if (CQB.startTDM) CQB.startTDM(getDifficulty(currentCtx));
        api.hideResult();
      };
      parts.rMenu.onclick = function () {
        releaseLock();
        if (CQB.startTraining) CQB.startTraining();
        api.hideResult();
      };
    }

    /* 默认隐藏：每次 build 都归一化，适配 Playground 反复 Run */
    root.style.display = 'none'; barShown = false;
    result.style.display = 'none';
  }

  var api = {
    build: function (ctx) {
      currentCtx = ctx;
      injectStyle();
      ensureDom();
      if (!ctx.bus || !ctx.bus.on) return;
      ctx.bus.on('tdm:end', function (p) { api.showResult(ctx, p); });
      ctx.bus.on('tdm:start', function () { api.hideResult(); showBar(); });
    },

    update: function (dt, ctx) {
      var st = ctx.state;
      if (st.mode !== 'tdm' || !st.tdm) { hideBar(); return; }
      showBar();
      var t = st.tdm;
      setText(parts.ally, String(t.allyKills));
      setText(parts.enemy, String(t.enemyKills));
      setText(parts.time, fmtTime(t.timeLeft));
      setText(parts.hint, '先到 ' + t.target + ' 杀 / 5 分钟 · 难度：' + difficultyName(t.difficulty));
      setText(parts.slide, st.sliding > 0 ? '滑铲中…' : '');
    },

    showResult: function (ctx, p) {
      if (ctx) currentCtx = currentCtx || ctx;
      p = p || {};
      var winner = p.winner || 'draw';
      var cls = winner === 'ally' ? 'win' : (winner === 'enemy' ? 'lose' : 'draw');
      var title = winner === 'ally' ? '胜利' : (winner === 'enemy' ? '失败' : '平局');
      setText(parts.rTitle, title);
      if (parts.rTitle) parts.rTitle.className = 'tdm-title ' + cls;
      setText(parts.rScore, '我方 ' + (p.allyKills || 0) + ' : ' + (p.enemyKills || 0) + ' 敌方');
      setText(parts.rReason, p.reason || '');
      setText(parts.rDiff, '难度：' + difficultyName(getDifficulty(ctx)));
      if (result) result.style.display = 'flex';
    },

    hideResult: function () {
      if (result) result.style.display = 'none';
    }
  };

  CQB.TDMHUD = api;
})(window.CQB);
