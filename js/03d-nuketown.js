/* =========================================================================
 * 03d-nuketown.js — 白盒「小镇庭院」地图生成器（CQB.Nuketown）
 * -------------------------------------------------------------------------
 * V0.6 新增，联机 3v3 专属地图。布局参考 COD 经典 Nuketown（核弹小镇）：
 *   紧凑对称的「双屋对峙庭院」——东西各一栋带门洞 / 窗户的假人测试屋，
 *   中央巴士 + 两台轿车掩体，南北围栏与货箱堆，四角矮墙。
 * 尺度比 Nuketown 略收紧（外墙 36m × 28m），鼓励快节奏遭遇战，适合 3v3。
 *
 * 与 03-map / 03b-factory / 03c-dock 共用同一套地图契约：
 *  - 所有实体走 CQB.Map.addBox()（视觉 + Rapier 碰撞同源）；
 *  - 切图用 Map.clear(ctx,false) 保留地面碰撞，重建视觉地板 + 同名灯光；
 *  - y=底面高、h=高、w/d=x/z 尺寸；nav:false 不进 A* 障碍（门楣 / 天花等）。
 * 出生点：蓝方（A 队）西侧、红方（B 队）东侧镜像，spawnAtk 单点 +
 * spawnAlly/spawnDef 各 3 点，全部落在庭院开阔区。
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var MAP = CQB.Map, U = CQB.Util;

  var Nuketown = {
    id: 'nuketown',
    name: '小镇庭院',

    build: function (ctx) {
      /* 1) 清旧地图（保留 Physics.create 的 Rapier 地面） */
      MAP.clear(ctx, false);
      var m = ctx.map;

      /* 尺寸：外墙半尺寸 X/Z，层高 H，墙厚 T，门洞 DOOR / 门楣 DOOR_H */
      var X = 18, Z = 14, H = 4.2, T = 0.3, DOOR = 3.0, DOOR_H = 2.6;
      var i;

      var add = function (o) { MAP.addBox(ctx, o); };

      /* 2) 外墙四面封死（南 z=+14 / 北 z=-14 / 西 x=-18 / 东 x=+18） */
      add({ x: 0, y: 0, z: -Z, w: X * 2 + T * 2, h: H, d: T, color: '#9aa4a8', kind: 'wall' });
      add({ x: 0, y: 0, z: Z, w: X * 2 + T * 2, h: H, d: T, color: '#9aa4a8', kind: 'wall' });
      add({ x: -X, y: 0, z: 0, w: T, h: H, d: Z * 2, color: '#9aa4a8', kind: 'wall' });
      add({ x: X, y: 0, z: 0, w: T, h: H, d: Z * 2, color: '#9aa4a8', kind: 'wall' });

      /* 3) 双屋对峙：sx=-1 西屋（棕） / sx=+1 东屋（绿），门洞朝中央庭院 */
      function house(sx) {
        /* 前墙 |x|=10（朝庭院），背墙 |x|=16（靠外墙，中门通侧巷） */
        var fx = sx * 10, bx = sx * 16;
        var col = sx < 0 ? '#b0876a' : '#7f9a86';
        /* 前墙：门洞居中（宽 DOOR），门两侧各 2m 直段，再往外 6m 直段到山墙角 */
        add({ x: fx, y: 0, z: -(DOOR / 2 + 5), w: T, h: H, d: 6, color: col, kind: 'wall' });
        add({ x: fx, y: 0, z: (DOOR / 2 + 5), w: T, h: H, d: 6, color: col, kind: 'wall' });
        add({ x: fx, y: 0, z: -(DOOR / 2 + 1), w: T, h: H, d: 2, color: col, kind: 'wall' });
        add({ x: fx, y: 0, z: (DOOR / 2 + 1), w: T, h: H, d: 2, color: col, kind: 'wall' });
        /* 前墙两扇窗（z=±5，宽 1.8：下墙裙 0..1 + 上墙 2.2..H） */
        for (i = -1; i <= 1; i += 2) {
          var wz = i * 5;
          add({ x: fx, y: 0, z: wz - 0.9, w: T, h: 1.0, d: 1.0, color: col, kind: 'wall' });
          add({ x: fx, y: 2.2, z: wz - 0.9, w: T, h: H - 2.2, d: 1.0, color: col, kind: 'wall' });
          add({ x: fx, y: 0, z: wz + 0.9, w: T, h: 1.0, d: 1.0, color: col, kind: 'wall' });
          add({ x: fx, y: 2.2, z: wz + 0.9, w: T, h: H - 2.2, d: 1.0, color: col, kind: 'wall' });
        }
        /* 门楣 */
        add({ x: fx, y: DOOR_H, z: 0, w: T, h: H - DOOR_H, d: DOOR, color: col, kind: 'wall', nav: false });
        /* 背墙：中门通侧巷 */
        add({ x: bx, y: 0, z: -(DOOR / 2 + 4), w: T, h: H, d: 8, color: col, kind: 'wall' });
        add({ x: bx, y: 0, z: (DOOR / 2 + 4), w: T, h: H, d: 8, color: col, kind: 'wall' });
        add({ x: bx, y: DOOR_H, z: 0, w: T, h: H - DOOR_H, d: DOOR, color: col, kind: 'wall', nav: false });
        /* 南北山墙（中央窗洞：两侧柱 + 下墙裙 + 上墙） */
        for (i = -1; i <= 1; i += 2) {
          var zc = i * 8;
          add({ x: sx * 13, y: 0, z: zc, w: 6, h: 1.0, d: T, color: col, kind: 'wall' });
          add({ x: sx * 13, y: 2.2, z: zc, w: 6, h: H - 2.2, d: T, color: col, kind: 'wall' });
          add({ x: sx * 12.6 - sx * 2.4, y: 0, z: zc, w: 1.2, h: H, d: T, color: col, kind: 'wall' });
          add({ x: sx * 12.6 + sx * 2.4, y: 0, z: zc, w: 1.2, h: H, d: T, color: col, kind: 'wall' });
        }
        /* 屋内隔墙（西屋偏北 / 东屋偏南，制造屋内迂回） */
        add({ x: sx * 13, y: 0, z: -sx * 2, w: T, h: 2.6, d: 7, color: '#8a9298', kind: 'wall' });
        /* 屋顶（不可达，nav:false） */
        add({ x: sx * 13, y: H - 0.25, z: 0, w: 6.6, h: 0.25, d: 16.6, color: '#6f7a80', kind: 'roof', nav: false });
      }
      house(-1);
      house(1);

      /* 4) 中央巴士（Nuketown 标志物）：2.6 宽 × 7.5 长 × 2.7 高 */
      add({ x: 0, y: 0, z: 0, w: 2.6, h: 2.7, d: 7.5, color: '#d9a520', kind: 'cover', tag: 'bus' });
      /* 车头盖 + 车尾梯（装饰，nav:false） */
      add({ x: 0, y: 2.7, z: -3.2, w: 2.2, h: 0.5, d: 1.4, color: '#c39218', kind: 'cover', nav: false });
      /* 巴士两侧轮拱矮台（可当垫脚掩体） */
      add({ x: -1.9, y: 0, z: -2.4, w: 1.0, h: 0.55, d: 1.6, color: '#2f3539', kind: 'cover' });
      add({ x: 1.9, y: 0, z: 2.4, w: 1.0, h: 0.55, d: 1.6, color: '#2f3539', kind: 'cover' });

      /* 5) 两台轿车（对角布置，镜像对称） */
      add({ x: -5.5, y: 0, z: -7.5, w: 1.9, h: 1.25, d: 4.2, color: '#4f6f8f', kind: 'cover', tag: 'car' });
      add({ x: 5.5, y: 0, z: 7.5, w: 1.9, h: 1.25, d: 4.2, color: '#8f4f4f', kind: 'cover', tag: 'car' });

      /* 6) 南北围栏（半高 1.1m，可越可穿射上部） */
      add({ x: -3, y: 0, z: -10.5, w: 6, h: 1.1, d: 0.15, color: '#7d8894', kind: 'cover', tag: 'fence' });
      add({ x: 3, y: 0, z: 10.5, w: 6, h: 1.1, d: 0.15, color: '#7d8894', kind: 'cover', tag: 'fence' });

      /* 7) 四角货箱堆（每角 2 个：1 个 1.5m + 1 个 0.9m 错位） */
      var corners = [[-15.5, -12.5], [15.5, -12.5], [-15.5, 12.5], [15.5, 12.5]];
      for (i = 0; i < corners.length; i++) {
        add({ x: corners[i][0], y: 0, z: corners[i][1], w: 1.5, h: 1.5, d: 1.5, color: '#8a6d3b', kind: 'cover', tag: 'crate' });
        add({ x: corners[i][0] + (corners[i][0] < 0 ? 1.8 : -1.8), y: 0, z: corners[i][1] + (corners[i][1] < 0 ? 0.4 : -0.4),
              w: 1.3, h: 0.9, d: 1.3, color: '#6d5630', kind: 'cover', tag: 'crate' });
      }

      /* 8) 庭院中部两侧灌木箱（0.8m 高，绿，遮视线不挡人） */
      add({ x: -8, y: 0, z: 5.5, w: 1.6, h: 0.8, d: 1.6, color: '#3f6b40', kind: 'cover', tag: 'bush' });
      add({ x: 8, y: 0, z: -5.5, w: 1.6, h: 0.8, d: 1.6, color: '#3f6b40', kind: 'cover', tag: 'bush' });

      /* 9) 侧巷掩体（外墙 |x|=18 与屋背 |x|=16 之间 2m 巷道，放个桶） */
      add({ x: -17, y: 0, z: -6, w: 0.9, h: 1.1, d: 0.9, color: '#5d7d5a', kind: 'cover', tag: 'barrel', nav: false });
      add({ x: 17, y: 0, z: 6, w: 0.9, h: 1.1, d: 0.9, color: '#5d7d5a', kind: 'cover', tag: 'barrel', nav: false });

      /* 10) 视觉地板：沥青庭院 + 停车线（DynamicTexture） */
      var g = BABYLON.MeshBuilder.CreateGround('cqb-nk-floor', { width: X * 2 + 1, height: Z * 2 + 1 }, ctx.scene);
      var tex = new BABYLON.DynamicTexture('cqb-nk-tex', { width: 256, height: 256 }, ctx.scene, false);
      var c = tex.getContext();
      c.fillStyle = '#3a4046'; c.fillRect(0, 0, 256, 256);
      c.strokeStyle = '#4a525a'; c.lineWidth = 3;
      for (i = 0; i < 5; i++) {
        c.beginPath(); c.moveTo(20 + i * 54, 0); c.lineTo(20 + i * 54, 256); c.stroke();
      }
      c.fillStyle = '#d8c25a';
      c.fillRect(118, 30, 4, 60); c.fillRect(134, 30, 4, 60);   // 中央停车线
      c.fillRect(118, 166, 4, 60); c.fillRect(134, 166, 4, 60);
      tex.update();
      var fmat = new BABYLON.StandardMaterial('cqb-nk-fmat', ctx.scene);
      fmat.diffuseTexture = tex;
      fmat.specularColor = new BABYLON.Color3(0.05, 0.05, 0.05);
      g.material = fmat; g.isPickable = false;

      /* 11) 灯光：Map.clear 会删旧灯，同名重建（暖色黄昏调） */
      var hemi = new BABYLON.HemisphericLight('cqb-hemi', U.v3(0, 1, 0), ctx.scene);
      hemi.intensity = 0.85;
      hemi.groundColor = new BABYLON.Color3(0.22, 0.19, 0.16);
      var lx = [-13, -4.5, 4.5, 13];
      for (i = 0; i < lx.length; i++) {
        var pl = new BABYLON.PointLight('cqb-l' + i, U.v3(lx[i], 3.8, 0), ctx.scene);
        pl.intensity = 0.32; pl.range = 17;
      }

      /* 12) 出生点：A 队（蓝）西庭院、B 队（红）东庭院，镜像对称 3+3 */
      m.bounds = { minX: -X - 2, maxX: X + 2, minZ: -Z - 2, maxZ: Z + 2 };
      m.spawnAtk = { x: -7.5, y: 0.9, z: 0 };
      m.spawnAlly = [
        { x: -7.5, y: 0.9, z: -4 },
        { x: -7.5, y: 0.9, z: 4 }
      ];
      m.spawnDef = [
        { x: 7.5, y: 0.9, z: 0 },
        { x: 7.5, y: 0.9, z: -4 },
        { x: 7.5, y: 0.9, z: 4 }
      ];

      /* 13) 重建 A* 栅格 + 出生点自检（R=0.36 膨胀，与 dock 一致） */
      MAP.rebuildNav(ctx);
      var all = [m.spawnAtk].concat(m.spawnAlly, m.spawnDef);
      var blocked = 0;
      for (i = 0; i < all.length; i++) {
        var cell = MAP.worldToCell(ctx, all[i].x, all[i].z);
        if (MAP.isBlocked(ctx, cell.ix, cell.iz)) {
          blocked++;
          console.warn('[CQB Nuketown] 出生点可能被障碍覆盖:', all[i]);
        }
      }
      if (blocked > 0) console.warn('[CQB Nuketown] 共 ' + blocked + ' 个出生点处于障碍区');

      return { walls: m.walls.length, bounds: m.bounds, navRects: (m.navRects || []).length };
    }
  };

  CQB.Nuketown = Nuketown;
})(window.CQB);
