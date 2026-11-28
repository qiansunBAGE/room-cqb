/* =========================================================================
 * 06a-heroes.js — 英雄注册表（数据表）
 * -------------------------------------------------------------------------
 * 每个英雄固定 3 个技能槽：skill_1 / skill_2 / ultimate。
 * 这里只放「展示 + 规则元数据」，具体实现由 06-skills.js 按 hero.id 分派，
 * 以后加英雄 = 往 list 里加一项 + 在 Skills 里加一个 cast 分支，不动 UI。
 * ========================================================================= */
(function (CQB) {
  'use strict';

  var LIST = [
    {
      id: 'recon',
      name: '侦察位',
      en: 'RECON',
      role: '情报 / 先手',
      glyph: '◎',
      color: '#5b8cff',
      desc: '用探测球逼出角落里的守军，再用穿墙连线读死全场走位；攒够 7 杀后隐身收割。',
      skills: {
        skill_1: {
          name: '探测球', type: 'charges', charges: 2,
          tag: '每回合 2 次',
          desc: '抛物线投出，可反弹 1 次；第二次落地 / 碰墙时炸开探测波。探测波会被墙体挡住，被扫到的敌人显示全队可见的红色高亮轮廓；队友不会被标记。'
        },
        skill_2: {
          name: '敌影连线', type: 'cooldown', cd: 40, duration: 10,
          tag: 'CD 40s / 持续 10s',
          desc: '按下瞬间开始计 40 秒冷却，随后 10 秒内显示自己与所有存活敌人的红色穿墙细直线，仅自己可见；队友不会被连线。'
        },
        ultimate: {
          name: '幽影潜行', type: 'kills', need: 7, duration: 10,
          tag: '7 杀充能',
          desc: '从开局或上次大招起累计 7 次击杀后可释放；完全隐形 10 秒，期间视野放大、移速 ×1.2。使用后击杀计数归零。'
        }
      }
    }
  ];

  CQB.Heroes = {
    list: LIST,
    get: function (id) {
      for (var i = 0; i < LIST.length; i++) if (LIST[i].id === id) return LIST[i];
      return LIST[0];
    },
    current: function (ctx) { return this.get(ctx.state.hero); }
  };
})(window.CQB);
