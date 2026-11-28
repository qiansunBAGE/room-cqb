/* =========================================================================
 * 03c-dock.js — 白盒「装卸货场」地图生成器（CQB.Dock）
 * -------------------------------------------------------------------------
 * 与 03-map.js / 03b-factory.js 共用同一套地图契约：
 *  - 视觉与碰撞同源：所有墙 / 掩体 / 装饰一律走 CQB.Map.addBox()，一次
 *    调用同时产出 Babylon Mesh + Rapier 固定碰撞体，杜绝「能看不能撞」。
 *  - 地面碰撞由 Physics.create() 全程提供（visual:false），这里只补一块
 *    视觉地板网格；切换地图用 Map.clear(ctx,false) 保留 Rapier 地面。
 *  - y 为底面高度、h 为高度、w/d 为 x/z 尺寸；kind:'wall'|'cover'；
 *    nav:false 表示不注册 A* 障碍（门楣 / 高处管道 / 横梁 / 天窗 / 堆叠层）。
 *  - 只依赖 Babylon MeshBuilder / StandardMaterial / DynamicTexture 与现有
 *    Map.addBox，零外部资源、不引入任何新全局。
 * 布局（俯视，外墙 40m × 28m，层高 5.5m，对称、适合 1v1 单挑）：
 *   南墙（z=+14）设 3 个装卸货口（门洞宽 2.4m、门楣高 2.8m，墙-门-墙分段），
 *   门外（内侧）各停 1 辆卡车拖厢作纵深掩体；仓库内部沿东西主通道摆 2~3 组
 *   并排集装箱（高 2.6m，中央两组叠成双层）+ 四角货箱堆 + 两台叉车剪影 +
 *   两列货架立柱；顶部横梁 / 天窗 / 管道 nav:false；灯光按 factory 同名重建。
 *   出生点：蓝方（玩家）在西侧、红方在东侧镜像各 4 点，西侧重兵分散 3 点。
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var MAP = CQB.Map, U = CQB.Util;

  var Dock = {
    id: 'dock',
    name: '装卸货场',

    build: function (ctx) {
      /* 1) 清掉旧地图（保留 Physics.create 的 Rapier 地面） */
      MAP.clear(ctx, false);
      var m = ctx.map;

      /* 尺寸常量：内墙半尺寸 X/Z，层高 H，墙厚 T，门洞 DOOR / 门楣高 DOOR_H */
      var X = 20, Z = 14, W = X * 2, D = Z * 2;
      var H = 5.5, T = 0.3, DOOR = 2.4, DOOR_H = 2.8;
      var i, j, k;

      /* 局部便捷函数：仍走 Map.addBox，保证视觉 + 碰撞同源 */
      var add = function (o) { MAP.addBox(ctx, o); };
      /* 掩体登记到 ctx.map.cover（战斗系统取点用，与 factory 一致） */
      var cover = function (o) { add(o); m.cover.push({ x: o.x, z: o.z }); };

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

      /* 4) 外围厂房墙（四面封死）：北墙整面 + 东/西整面 + 南墙为装卸货墙 */
      var OUT = '#9aa6ab';
      add({ x: 0, y: 0, z: -Z, w: W, h: H, d: T, color: OUT, tag: 'wall-outer' });
      add({ x: -X, y: 0, z: 0, w: T, h: H, d: D, color: OUT, tag: 'wall-outer' });
      add({ x: X, y: 0, z: 0, w: T, h: H, d: D, color: OUT, tag: 'wall-outer' });

      /* 5) 南墙（z=+14）装卸货墙：3 个门洞（x=-12 / 0 / +12），
       *    按「墙-门-墙」分段；门楣 / 门框柱 nav:false 保证门洞净宽可走。 */
      var dockDoors = [-12, 0, 12];
      var segs = [[-X, -12 - DOOR / 2], [-12 + DOOR / 2, 0 - DOOR / 2],
                  [0 + DOOR / 2, 12 - DOOR / 2], [12 + DOOR / 2, X]];
      for (i = 0; i < segs.length; i++) {
        var a = segs[i][0], b = segs[i][1];
        add({ x: (a + b) / 2, y: 0, z: Z, w: b - a, h: H, d: T, color: '#8b979c', tag: 'wall-dock' });
      }
      for (j = 0; j < dockDoors.length; j++) {
        var dx = dockDoors[j];
        /* 门楣：2.8m 以上，不挡站立玩家通行 */
        add({ x: dx, y: DOOR_H, z: Z, w: DOOR, h: H - DOOR_H, d: T, color: '#6e7a7f', tag: 'lintel', nav: false });
        /* 门框视觉柱：细窄贴墙，nav:false 保持门洞净宽在 A* 上畅通 */
        add({ x: dx - DOOR / 2 - 0.07, y: 0, z: Z, w: 0.14, h: DOOR_H, d: T + 0.08, color: '#ffc766', tag: 'doorframe', nav: false });
        add({ x: dx + DOOR / 2 + 0.07, y: 0, z: Z, w: 0.14, h: DOOR_H, d: T + 0.08, color: '#ffc766', tag: 'doorframe', nav: false });
      }

      /* 6) 门外（内侧）卡车拖厢：每辆 = 厢体 + 车头 + 错落顶层，作纵深掩体。
       *    车头朝墙、厢体靠内，玩家出南门即面对卡车掩体；门洞本身保持净空。 */
      for (k = 0; k < dockDoors.length; k++) {
        var tx = dockDoors[k], tcol = k === 1 ? '#3f6d8e' : '#7a4a2a';
        cover({ x: tx, y: 0, z: 11, w: 3.0, d: 4.5, h: 2.6, color: tcol, kind: 'cover', tag: 'truck' });
        cover({ x: tx, y: 0, z: 8.4, w: 2.6, d: 1.4, h: 2.0, color: '#b0622c', kind: 'cover', tag: 'truck-cab' });
        if (k === 1) {
          /* 中间那辆叠一层错落上层（离地 2.6m，脚下仍可通行，nav:false） */
          add({ x: tx, y: 2.6, z: 11, w: 2.6, d: 4.0, h: 2.2, color: '#4b7fa0', kind: 'cover', tag: 'truck-top', nav: false });
        }
      }

      /* 7) 中央主通道（东西向，z≈0）两侧掩体：
       *    左/右两组各 2 个并排集装箱（高 2.6m），中央两组叠成双层 L 形。 */
      var containers = [
        { x: -8, z: 4 }, { x: -8, z: -4 }, { x: 8, z: 4 }, { x: 8, z: -4 },
        { x: 0, z: 5 }, { x: 0, z: -5 }
      ];
      for (i = 0; i < containers.length; i++) {
        var c = containers[i];
        cover({ x: c.x, y: 0, z: c.z, w: 4, d: 2.6, h: 2.6, color: '#3f6d8e', kind: 'cover', tag: 'container' });
        if (c.x === 0) { /* 中央两组叠第二层，nav:false（有碰撞、脚下可穿行） */
          add({ x: c.x, y: 2.6, z: c.z, w: 4, d: 2.6, h: 2.6, color: '#4b7fa0', kind: 'cover', tag: 'container-top', nav: false });
        }
      }

      /* 8) 四角货箱堆（0.8~1.5m，成组近距掩体）；每堆 3 个错落货箱。 */
      var crateClusters = [[-14, 6], [-14, -6], [14, 6], [14, -6]];
      for (i = 0; i < crateClusters.length; i++) {
        var cx = crateClusters[i][0], cz = crateClusters[i][1];
        cover({ x: cx, y: 0, z: cz, w: 1.2, d: 1.2, h: 0.9, color: '#8a6d3b', kind: 'cover', tag: 'crate' });
        cover({ x: cx - 0.9, y: 0, z: cz, w: 1.2, d: 1.2, h: 1.3, color: '#9a7a45', kind: 'cover', tag: 'crate' });
        cover({ x: cx + 0.9, y: 0, z: cz + 0.9, w: 1.2, d: 1.2, h: 1.5, color: '#7a5f33', kind: 'cover', tag: 'crate' });
      }

      /* 9) 两台叉车剪影（几个 box 拼：底盘 + 桅杆 + 货叉），位于南门间空档。 */
      var forklifts = [[-6, 11], [6, 11]];
      for (i = 0; i < forklifts.length; i++) {
        var fx = forklifts[i][0], fz = forklifts[i][1];
        cover({ x: fx, y: 0, z: fz, w: 2.0, d: 3.0, h: 0.9, color: '#c9a227', kind: 'cover', tag: 'forklift' });
        cover({ x: fx, y: 0.9, z: fz - 1.4, w: 0.3, d: 0.3, h: 2.2, color: '#3a3f42', kind: 'cover', tag: 'forklift-mast' });
        cover({ x: fx, y: 0.3, z: fz - 2.0, w: 1.6, d: 0.3, h: 0.25, color: '#3a3f42', kind: 'cover', tag: 'forklift-fork' });
      }

      /* 10) 两列货架立柱（细高 box）兼作掩体 / 视线分割；避开南门卡车与中央通道。 */
      var racksX = [-11, 11], racksZ = [-11, -7, -3, 3];
      for (i = 0; i < racksX.length; i++) {
        for (j = 0; j < racksZ.length; j++) {
          cover({ x: racksX[i], y: 0, z: racksZ[j], w: 0.4, d: 0.4, h: 3.6, color: '#5b6468', kind: 'cover', tag: 'rack' });
        }
      }

      /* 11) 顶部横梁 / 天窗带 / 管道：nav:false（离地 >3m 本就不挡 A*） */
      var beamsZ = [-10, -5, 0, 5, 10];
      for (i = 0; i < beamsZ.length; i++) {
        add({ x: 0, y: H - 0.35, z: beamsZ[i], w: W, h: 0.35, d: 0.45, color: '#6d797e', tag: 'roof-beam', nav: false });
      }
      var skylightsX = [-13, 0, 13];
      for (i = 0; i < skylightsX.length; i++) {
        add({ x: skylightsX[i], y: H - 0.2, z: 0, w: 1.2, h: 0.1, d: D - 4, color: '#bfe3ff', tag: 'skylight', nav: false, matOpts: { alpha: 0.4, emissive: '#9fd0ff' } });
      }
      var pipesZ = [-12, 12];
      for (i = 0; i < pipesZ.length; i++) {
        add({ x: 0, y: 3.4, z: pipesZ[i], w: W - 2, h: 0.22, d: 0.22, color: '#c0a040', tag: 'pipe', nav: false });
      }
      var pipesX = [-8, 0, 8];
      for (i = 0; i < pipesX.length; i++) {
        add({ x: pipesX[i], y: 3.9, z: 0, w: 0.22, h: 0.22, d: D - 2, color: '#a88b38', tag: 'pipe', nav: false });
      }

      /* 12) 灯光：Map.clear 会删掉旧 cqb-hemi / cqb-l*，这里按同名重建 */
      var hemi = new BABYLON.HemisphericLight('cqb-hemi', U.v3(0, 1, 0), ctx.scene);
      hemi.intensity = 0.9; hemi.groundColor = new BABYLON.Color3(0.18, 0.21, 0.24);
      var lx = [-15, -7.5, 0, 7.5, 15];
      for (i = 0; i < lx.length; i++) {
        var pl = new BABYLON.PointLight('cqb-l' + i, U.v3(lx[i], 4.5, 0), ctx.scene);
        pl.intensity = 0.30; pl.range = 16;
      }

      /* 13) 出生点：蓝方（玩家）在西、红方在东侧镜像各 4 点，
       *     全部落在开阔可通行区（已避开外墙、卡车、集装箱、货箱、货架、叉车）。
       *     友军点与蓝方同侧、沿 z 拉开，避开玩家 +X 正前方中心线。 */
      m.spawnAtk = { x: -18, y: 0.9, z: 0 };
      m.spawnAlly = [
        { x: -17, y: 0.9, z: -5 },
        { x: -17, y: 0.9, z: 5 },
        { x: -17, y: 0.9, z: 11 }
      ];
      m.spawnDef = [
        { x: 18, y: 0.9, z: -9 },
        { x: 18, y: 0.9, z: 0 },
        { x: 18, y: 0.9, z: 9 },
        { x: 17, y: 0.9, z: 0 }
      ];

      /* 14) 重建 A* 栅格，并自检所有出生点确实落在可通行格（R=0.36 膨胀） */
      MAP.rebuildNav(ctx);
      var all = [m.spawnAtk].concat(m.spawnAlly, m.spawnDef);
      var blockedCount = 0;
      for (i = 0; i < all.length; i++) {
        var cell = MAP.worldToCell(ctx, all[i].x, all[i].z);
        if (MAP.isBlocked(ctx, cell.ix, cell.iz)) {
          blockedCount++;
          console.warn('[CQB Dock] 出生点可能被障碍覆盖:', all[i]);
        }
      }
      if (blockedCount > 0) console.warn('[CQB Dock] 共 ' + blockedCount + ' 个出生点处于障碍区');

      return { walls: m.walls.length, bounds: m.bounds, navRects: (m.navRects || []).length };
    }
  };

  CQB.Dock = Dock;
})(window.CQB);
