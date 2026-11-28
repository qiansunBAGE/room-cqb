/* =========================================================================
 * 03b-factory.js — 白盒「工厂」地图生成器（CQB.Factory）
 * -------------------------------------------------------------------------
 * 与 03-map.js 共用同一套地图契约：
 *  - 视觉与碰撞同源：所有墙 / 掩体 / 装饰一律走 CQB.Map.addBox()，一次
 *    调用同时产出 Babylon Mesh + Rapier 固定碰撞体，杜绝「能看不能撞」。
 *  - 地面碰撞由 Physics.create() 全程提供（visual:false），这里只补一块
 *    视觉地板网格；切换地图用 Map.clear(ctx,false) 保留 Rapier 地面。
 *  - y 为底面高度、h 为高度、w/d 为 x/z 尺寸；kind:'wall'|'cover'；
 *    nav:false 表示不注册 A* 障碍（门楣 / 高处管道 / 阶梯 / 装饰）。
 *  - 只依赖 Babylon MeshBuilder / StandardMaterial / DynamicTexture 与现有
 *    Map.addBox，零外部资源、不引入任何新全局。
 * 布局（俯视，外墙 44m × 30m，层高 5.5m）：
 *   西侧廊 / 中央装配大厅 / 东侧廊，隔墙 x=±13 各开 2 个 2.2m 门洞；
 *   中央：3 条传送带半高掩体 + 4 台机床；两廊：错落堆叠集装箱堆场；
 *   大厅东南角：6 级阶梯（每级 0.45m）通往 2.7m 二层平台；
 *   顶部横梁 / 天窗带、3m 以上管道、天车轨道均为 nav:false 装饰。
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var MAP = CQB.Map, U = CQB.Util;

  var Factory = {
    id: 'factory',
    name: '工厂',

    build: function (ctx) {
      /* 1) 清掉旧地图（保留 Physics.create 的 Rapier 地面） */
      MAP.clear(ctx, false);
      var m = ctx.map;

      /* 尺寸常量：外墙半尺寸 X/Z，层高 H，墙厚 T，门洞 DOOR / 门楣高 DOOR_H */
      var X = 22, Z = 15, W = X * 2, D = Z * 2;
      var H = 5.5, T = 0.3, DOOR = 2.2, DOOR_H = 2.6;
      var i, side, j;

      /* 局部便捷函数：仍走 Map.addBox，保证视觉 + 碰撞同源 */
      var add = function (o) { MAP.addBox(ctx, o); };

      /* 2) 边界：比实际外墙再外扩 2m（A* 栅格与出生点都基于它） */
      m.bounds = { minX: -X - 2, maxX: X + 2, minZ: -Z - 2, maxZ: Z + 2 };

      /* 3) 视觉地板（网格纹理，纯视觉；碰撞由 Rapier 地面提供） */
      var floor = BABYLON.MeshBuilder.CreateGround('cqb-floor', { width: W, height: D }, ctx.scene);
      var grid = new BABYLON.DynamicTexture('cqb-grid', { width: 128, height: 128 }, ctx.scene, false);
      var gc = grid.getContext();
      gc.fillStyle = '#2f3a40'; gc.fillRect(0, 0, 128, 128);
      gc.strokeStyle = '#46555c'; gc.lineWidth = 2;
      gc.strokeRect(1, 1, 126, 126);
      grid.update(); grid.uScale = W / 2; grid.vScale = D / 2;
      var fm = U.mat(ctx, '#3c4950'); fm.diffuseTexture = grid;
      floor.material = fm; floor.position.y = 0.005; floor.isPickable = false;
      floor.freezeWorldMatrix();
      m.meshes.push(floor);

      /* 4) 外围厂房墙（四面封死） */
      var OUT = '#9aa6ab';
      add({ x: 0, y: 0, z: -Z, w: W, h: H, d: T, color: OUT, tag: 'wall-outer' });
      add({ x: 0, y: 0, z: Z, w: W, h: H, d: T, color: OUT, tag: 'wall-outer' });
      add({ x: -X, y: 0, z: 0, w: T, h: H, d: D, color: OUT, tag: 'wall-outer' });
      add({ x: X, y: 0, z: 0, w: T, h: H, d: D, color: OUT, tag: 'wall-outer' });

      /* 5) 侧廊隔墙 x=±13：沿 z「墙-门-墙」分段，门洞宽 2.2m、门楣高 2.6m
       *    门洞中心 z=±5；门楣 / 门框柱高处或细窄，nav:false 不封 A* */
      var segs = [[-Z, -5 - DOOR / 2], [-5 + DOOR / 2, 5 - DOOR / 2], [5 + DOOR / 2, Z]];
      var doors = [-5, 5];
      for (side = -1; side <= 1; side += 2) {
        var wx = side * 13;
        for (i = 0; i < segs.length; i++) {
          var a = segs[i][0], b = segs[i][1];
          add({ x: wx, y: 0, z: (a + b) / 2, w: T, h: H, d: b - a, color: '#8b979c', tag: 'wall-partition' });
        }
        for (j = 0; j < doors.length; j++) {
          var dz = doors[j];
          /* 门楣：2.6m 以上，不挡站立玩家通行 */
          add({ x: wx, y: DOOR_H, z: dz, w: T, h: H - DOOR_H, d: DOOR, color: '#6e7a7f', tag: 'lintel', nav: false });
          /* 门框视觉柱：细窄，nav:false 保持门洞净宽在 A* 上畅通 */
          add({ x: wx, y: 0, z: dz - DOOR / 2 - 0.07, w: T + 0.08, h: DOOR_H, d: 0.14, color: '#ffc766', tag: 'doorframe', nav: false });
          add({ x: wx, y: 0, z: dz + DOOR / 2 + 0.07, w: T + 0.08, h: DOOR_H, d: 0.14, color: '#ffc766', tag: 'doorframe', nav: false });
        }
      }

      /* 6) 中央装配大厅：3 条半高传送带掩体 + 4 台大型机床箱体 */
      var belts = [-4, 0, 4];
      for (i = 0; i < belts.length; i++) {
        add({ x: 0, y: 0, z: belts[i], w: 16, h: 0.95, d: 1.2, color: '#4d7c86', kind: 'cover', tag: 'conveyor' });
        m.cover.push({ x: 0, z: belts[i] });
      }
      var machines = [[-6, -11], [0, -11], [-6, 11], [0, 11]];
      for (i = 0; i < machines.length; i++) {
        var mx = machines[i][0], mz = machines[i][1];
        add({ x: mx, y: 0, z: mz, w: 3, h: 1.9, d: 2.4, color: '#5d6f75', kind: 'cover', tag: 'machine' });
        m.cover.push({ x: mx, z: mz });
        /* 机床顶部控制箱：离地 1.9m，纯装饰不进 A* 障碍 */
        add({ x: mx + 0.8, y: 1.9, z: mz - 0.5, w: 0.8, h: 0.6, d: 0.8, color: '#6b7478', tag: 'machine-top', nav: false });
      }

      /* 7) 两侧集装箱堆场：每侧 3 个错落堆叠，单箱高 1.2~2.6m，可当高台掩体
       *    落地箱注册 A* 障碍；堆叠层离地 2.6m，nav:false（有碰撞、但脚下仍可通行） */
      var containers = [
        { x: -18,   z: -3,   w: 4,   d: 6, h: 2.6, y: 0,   c: '#3f6d8e' },
        { x: -17.5, z: 4,    w: 3.5, d: 4, h: 1.3, y: 0,   c: '#a05b3f' },
        { x: -18.5, z: -3.5, w: 3,   d: 5, h: 1.2, y: 2.6, c: '#4b7fa0', up: true },
        { x: 18,    z: 3,    w: 4,   d: 6, h: 2.6, y: 0,   c: '#3f6d8e' },
        { x: 17.5,  z: -4,   w: 3.5, d: 4, h: 1.3, y: 0,   c: '#a05b3f' },
        { x: 18.5,  z: 3.5,  w: 3,   d: 5, h: 1.2, y: 2.6, c: '#4b7fa0', up: true }
      ];
      for (i = 0; i < containers.length; i++) {
        var ct = containers[i];
        var co = { x: ct.x, y: ct.y, z: ct.z, w: ct.w, h: ct.h, d: ct.d,
                   color: ct.c, kind: 'cover', tag: 'container' };
        if (ct.up) co.nav = false;
        else m.cover.push({ x: ct.x, z: ct.z });
        add(co);
      }

      /* 8) 二层平台（大厅东南角）：6 级阶梯逐级 0.45m 抬到 2.7m
       *    阶梯每级 nav:false 让 A* 仍判定脚下可通行（Bot 靠物理跨台阶）；
       *    平台面 minY=2.25>1.55 自动不进 A*，底面净空 2.25m 仍可穿行，
       *    但平台面本身有完整碰撞体（可站人、能挡子弹）。 */
      var stepW = 0.6, stepD = 5, stepZ = 11.5;
      for (i = 0; i < 6; i++) {
        add({ x: 4.7 + i * stepW, y: 0, z: stepZ, w: stepW, h: 0.45 * (i + 1), d: stepD,
              color: '#7a8489', kind: 'cover', tag: 'platform-step', nav: false });
      }
      add({ x: 10, y: 2.25, z: stepZ, w: 4, h: 0.45, d: stepD, color: '#8d979b', kind: 'cover', tag: 'platform', nav: false });
      /* 平台三面半高护栏（西侧留阶梯入口），高处装饰，nav:false */
      add({ x: 10, y: 2.7, z: 14 - 0.1, w: 4, h: 1.0, d: 0.2, color: '#c0a040', tag: 'rail', nav: false });
      add({ x: 12 - 0.1, y: 2.7, z: stepZ, w: 0.2, h: 1.0, d: stepD, color: '#c0a040', tag: 'rail', nav: false });
      add({ x: 10, y: 2.7, z: 9 + 0.1, w: 4, h: 1.0, d: 0.2, color: '#c0a040', tag: 'rail', nav: false });

      /* 9) 顶部横梁 / 天窗带：横梁间留采光带，nav:false（离地 >3m 本就不挡 A*） */
      var beams = [-12, -6, 0, 6, 12];
      for (i = 0; i < beams.length; i++) {
        add({ x: 0, y: H - 0.35, z: beams[i], w: W, h: 0.35, d: 0.45, color: '#6d797e', tag: 'roof-beam', nav: false });
      }
      add({ x: 0, y: H - 0.25, z: 0, w: 0.4, h: 0.25, d: D, color: '#616d72', tag: 'roof-ridge', nav: false });

      /* 10) 管道（离地 3m 以上）+ 天车轨道（视觉装饰），一律 nav:false */
      var pipesZ = [-13, 13];
      for (i = 0; i < pipesZ.length; i++) {
        add({ x: 0, y: 3.4, z: pipesZ[i], w: W - 2, h: 0.22, d: 0.22, color: '#c0a040', tag: 'pipe', nav: false });
      }
      var pipesX = [-8, 0, 8];
      for (i = 0; i < pipesX.length; i++) {
        add({ x: pipesX[i], y: 3.9, z: 0, w: 0.22, h: 0.22, d: D - 2, color: '#a88b38', tag: 'pipe', nav: false });
      }
      var railsZ = [-6.5, 6.5];
      for (i = 0; i < railsZ.length; i++) {
        add({ x: 0, y: 4.5, z: railsZ[i], w: W - 2, h: 0.18, d: 0.3, color: '#55636a', tag: 'crane-rail', nav: false });
      }
      add({ x: 2, y: 4.35, z: 0, w: 0.5, h: 0.28, d: 13.3, color: '#d0a83c', tag: 'crane-bridge', nav: false });

      /* 11) 灯光：Map.clear 会删掉旧 cqb-hemi / cqb-l*，这里按同名重建 */
      var hemi = new BABYLON.HemisphericLight('cqb-hemi', U.v3(0, 1, 0), ctx.scene);
      hemi.intensity = 0.9; hemi.groundColor = new BABYLON.Color3(0.18, 0.21, 0.24);
      for (i = -2; i <= 2; i++) {
        var pl = new BABYLON.PointLight('cqb-l' + i, U.v3(i * 9, 4.2, 0), ctx.scene);
        pl.intensity = 0.30; pl.range = 16;
      }

      /* 12) 出生点：进攻 / 友军在西侧廊，防守方分散在东侧与大厅
       *     全部落在开阔可通行区（已避开外墙、隔墙、集装箱、机床、传送带）。
       *     友军点按 TeamAI 约定布置：位于玩家朝敌方向(+X) 6~9m 护卫环、
       *     沿 z 横向拉开到扇区两侧，避开玩家 +X 正前方中心线——否则友军
       *     bot 的 collider 会吃掉 Combat.fire 的子弹（ally 不掉血但挡枪）。
       *     注：西侧隔墙在 x=-13，纯 +X 6m 即撞墙，故友军带统一落在东侧
       *     条带 x=-14.5，靠 z 偏移凑出 6~9m 直线距离。 */
      m.spawnAtk = { x: -19, y: 0.9, z: 11 };
      m.spawnAlly = [
        { x: -14.5, y: 0.9, z: 4 },
        { x: -14.5, y: 0.9, z: 7 },
        { x: -14.5, y: 0.9, z: 14 }
      ];
      m.spawnDef = [
        { x: 19, y: 0.9, z: 11 },
        { x: 16, y: 0.9, z: 9 },
        { x: 20, y: 0.9, z: -11 },
        { x: 10, y: 0.9, z: 0 },
        { x: 3,  y: 0.9, z: 13 },
        { x: -3, y: 0.9, z: -12 },
        { x: 11, y: 0.9, z: -8 }
      ];

      /* 13) 重建 A* 栅格，并自检所有出生点确实落在可通行格 */
      MAP.rebuildNav(ctx);
      var all = [m.spawnAtk].concat(m.spawnAlly, m.spawnDef);
      for (i = 0; i < all.length; i++) {
        var cell = MAP.worldToCell(ctx, all[i].x, all[i].z);
        if (MAP.isBlocked(ctx, cell.ix, cell.iz)) {
          console.warn('[CQB Factory] 出生点可能被障碍覆盖:', all[i]);
        }
      }

      return { walls: m.walls.length, bounds: m.bounds };
    }
  };

  CQB.Factory = Factory;
})(window.CQB);
