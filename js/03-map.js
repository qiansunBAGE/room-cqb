/* =========================================================================
 * 03-map.js — GLB 地图加载模块 + 白盒教学楼生成器
 * -------------------------------------------------------------------------
 * 1) 视觉与碰撞同源：addBox() 一次调用同时产出 Babylon Mesh 与 Rapier 固定
 *    碰撞体，避免 VR OI 里「几何生成」和「碰撞注册」两套数据不同步的老坑。
 * 2) 外部 GLB：SceneLoader 导入 -> 取世界坐标顶点 -> ColliderDesc.convexHull
 *    生成凸包碰撞体；凸包失败自动退 trimesh / AABB。支持 URL / 本地 File /
 *    ?map=xxx.glb 三种入口，导入后自动重建 A* 栅格与出生点。
 * 3) 白盒优先：全部是 Box + 共享 StandardMaterial，freezeWorldMatrix，
 *    静态几何不参与每帧计算，碰撞性能优先。
 * ========================================================================= */
(function (CQB) {
  'use strict';
  var U = CQB.Util, P = CQB.Physics;

  var MAP = {
    /* ---------------------- 对外 API ---------------------- */
    init: function (dt, ctx) {
      ctx.map = { walls: [], bodies: [], meshes: [], bounds: null, grid: null, cell: 0.6, spawnAtk: null, spawnDef: [], cover: [] };
      this.buildWhitebox(ctx);
    },

    /* 一个函数产出视觉 + 碰撞；wall 数据同时喂 A* 与小地图 */
    addBox: function (ctx, o) {
      var hx = o.w / 2, hy = o.h / 2, hz = o.d / 2;
      var r = P.staticBox(ctx, {
        x: o.x, y: o.y + hy, z: o.z, hx: hx, hy: hy, hz: hz,
        color: o.color || '#8d979b', kind: o.kind || 'wall', tag: o.tag || '',
        matOpts: o.matOpts, visual: o.visual !== false, friction: 0.8
      });
      ctx.map.meshes.push(r.mesh); ctx.map.bodies.push(r.body);
      var rec = {
        minX: o.x - hx, maxX: o.x + hx, minY: o.y, maxY: o.y + o.h,
        minZ: o.z - hz, maxZ: o.z + hz, kind: o.kind || 'wall', tag: o.tag || ''
      };
      ctx.map.walls.push(rec);
      /* 只有「挡得住站立玩家」的实体才进导航障碍表 */
      if (o.nav !== false && rec.minY < 1.55 && rec.maxY > 0.35) {
        if (!ctx.map.navRects) ctx.map.navRects = [];
        ctx.map.navRects.push(rec);
      }
      return r;
    },

    /* ---------------------- 白盒：深外宝教学楼 ---------------------- */
    buildWhitebox: function (ctx) {
      this.clear(ctx, true);
      var m = ctx.map;
      m.bounds = { minX: -24, maxX: 24, minZ: -13, maxZ: 13 };
      var H = 3.2, T = 0.2, DOOR = 1.8, DOOR_H = 2.2;
      var rooms = [[-20, -8], [-6, 6], [8, 20]];
      var i, side, a, b, mx;

      /* 地板网格（纯视觉，碰撞由 Physics.create 的地面 cuboid 提供） */
      var g = BABYLON.MeshBuilder.CreateGround('cqb-floor', { width: 48, height: 26 }, ctx.scene);
      var grid = new BABYLON.DynamicTexture('cqb-grid', { width: 128, height: 128 }, ctx.scene, false);
      var c = grid.getContext();
      c.fillStyle = '#2a343a'; c.fillRect(0, 0, 128, 128);
      c.strokeStyle = '#3d4b51'; c.lineWidth = 2;
      c.strokeRect(1, 1, 126, 126);
      grid.update(); grid.uScale = 48; grid.vScale = 26;
      var gm = U.mat(ctx, '#39454b'); gm.diffuseTexture = grid;
      g.material = gm; g.position.y = 0.005; g.isPickable = false;
      g.freezeWorldMatrix();
      m.meshes.push(g);

      /* 走廊两侧长墙：按「墙-门-墙」分段，门楣高于视线不注册导航障碍 */
      for (side = -1; side <= 1; side += 2) {
        var wz = side * 2;
        for (i = 0; i < rooms.length; i++) {
          a = rooms[i][0]; b = rooms[i][1]; mx = (a + b) / 2;
          var leftW = mx - DOOR / 2 - a;
          this.addBox(ctx, { x: a + leftW / 2, y: 0, z: wz, w: leftW, h: H, d: T, color: '#a7b1b4', tag: 'wall-corridor' });
          var rightW = b - (mx + DOOR / 2);
          this.addBox(ctx, { x: mx + DOOR / 2 + rightW / 2, y: 0, z: wz, w: rightW, h: H, d: T, color: '#a7b1b4', tag: 'wall-corridor' });
          this.addBox(ctx, { x: mx, y: DOOR_H, z: wz, w: DOOR, h: H - DOOR_H, d: T, color: '#7d898d', tag: 'lintel', nav: false });
          /* 门框视觉提示 */
          this.addBox(ctx, { x: mx - DOOR / 2 - 0.06, y: 0, z: wz, w: 0.12, h: DOOR_H, d: 0.26, color: '#ffc766', tag: 'doorframe', visual: true, nav: false });
          this.addBox(ctx, { x: mx + DOOR / 2 + 0.06, y: 0, z: wz, w: 0.12, h: DOOR_H, d: 0.26, color: '#ffc766', tag: 'doorframe', visual: true, nav: false });
        }
      }

      /* 教室外轮廓：外墙 + 每间教室的左右隔墙（所有边界都封死） */
      for (side = -1; side <= 1; side += 2) {
        var z0 = side < 0 ? -11 : 2, z1 = side < 0 ? -2 : 11;
        var cz = (z0 + z1) / 2, cd = Math.abs(z1 - z0);
        var outerZ = side < 0 ? -11 : 11;
        this.addBox(ctx, { x: 0, y: 0, z: outerZ, w: 44, h: H, d: T, color: '#98a3a7', tag: 'wall-outer' });
        var edges = [];
        for (i = 0; i < rooms.length; i++) edges.push(rooms[i][0], rooms[i][1]);
        for (var ei = 0; ei < edges.length; ei++) {
          this.addBox(ctx, { x: edges[ei], y: 0, z: cz, w: T, h: H, d: cd, color: '#8d979b', tag: 'wall-room' });
        }
      }
      /* 补齐教室之间 2m 缺口对应的走廊墙，让走廊只通过 6 个门洞连教室 */
      var gaps = [[-8, -6], [6, 8]];
      for (var gi = 0; gi < gaps.length; gi++) {
        for (side = -1; side <= 1; side += 2) {
          this.addBox(ctx, {
            x: (gaps[gi][0] + gaps[gi][1]) / 2, y: 0, z: side * 2,
            w: gaps[gi][1] - gaps[gi][0], h: H, d: T,
            color: '#a7b1b4', tag: 'wall-corridor'
          });
        }
      }
      /* 走廊东西端墙 */
      this.addBox(ctx, { x: -22, y: 0, z: 0, w: T, h: H, d: 4, color: '#98a3a7', tag: 'wall-end' });
      this.addBox(ctx, { x: 22, y: 0, z: 0, w: T, h: H, d: 4, color: '#98a3a7', tag: 'wall-end' });

      /* 教室内：课桌掩体、讲台、柜子（掩体高度 0.78，蹲下会被完全挡住） */
      for (side = -1; side <= 1; side += 2) {
        for (i = 0; i < rooms.length; i++) {
          a = rooms[i][0]; b = rooms[i][1]; mx = (a + b) / 2;
          var zc = side < 0 ? -6.5 : 6.5;
          var offsets = [-3.6, 0, 3.6], zoffs = [zc - 2.1, zc + 2.1];
          for (var oi = 0; oi < offsets.length; oi++) {
            for (var zi = 0; zi < zoffs.length; zi++) {
              this.addBox(ctx, { x: mx + offsets[oi], y: 0, z: zoffs[zi], w: 1.5, h: 0.78, d: 0.75, color: '#4d7c86', kind: 'cover', tag: 'desk' });
              m.cover.push({ x: mx + offsets[oi], z: zoffs[zi] });
            }
          }
          this.addBox(ctx, { x: mx, y: 0, z: side < 0 ? -9.5 : 9.5, w: 2.6, h: 0.95, d: 0.8, color: '#5d6f75', kind: 'cover', tag: 'podium' });
          this.addBox(ctx, { x: b - 0.9, y: 0, z: side < 0 ? -3.2 : 3.2, w: 1.0, h: 1.7, d: 0.6, color: '#6b7478', tag: 'cabinet' });
        }
      }

      /* 走廊掩体：两处半高隔断，形成 peek 转角 */
      this.addBox(ctx, { x: -10, y: 0, z: -1.1, w: 0.35, h: 1.25, d: 1.6, color: '#556a70', kind: 'cover', tag: 'barricade' });
      this.addBox(ctx, { x: 10, y: 0, z: 1.1, w: 0.35, h: 1.25, d: 1.6, color: '#556a70', kind: 'cover', tag: 'barricade' });

      /* 天花板：给室内一个封闭感，同时防止跳出地图 */
      var ceil = BABYLON.MeshBuilder.CreateBox('cqb-ceil', { width: 44, height: 0.12, depth: 26 }, ctx.scene);
      ceil.position.set(0, H + 0.06, 0);
      ceil.material = U.mat(ctx, '#6d797e'); ceil.isPickable = false; ceil.freezeWorldMatrix();
      m.meshes.push(ceil);
      var ceilBody = P.staticBox(ctx, { x: 0, y: H + 0.06, z: 0, hx: 22, hy: 0.06, hz: 13, kind: 'ceiling', tag: 'ceiling', visual: false });
      m.bodies.push(ceilBody.body);

      /* A 点占领区（视觉圆盘 + 光柱，无碰撞） */
      var cp = CQB.CFG.capture.center, capR = CQB.CFG.capture.radius;
      var disc = BABYLON.MeshBuilder.CreateDisc('cqb-site', { radius: capR, tessellation: 40 }, ctx.scene);
      disc.rotation.x = Math.PI / 2; disc.position.set(cp.x, 0.02, cp.z);
      disc.material = U.mat(ctx, '#ffc766', { alpha: 0.22, backFaceCulling: false });
      disc.isPickable = false; m.meshes.push(disc);
      var beam = BABYLON.MeshBuilder.CreateCylinder('cqb-site-beam', { height: 2.6, diameter: 0.12, tessellation: 8 }, ctx.scene);
      beam.position.set(cp.x, 1.3, cp.z);
      beam.material = U.mat(ctx, '#ffc766', { alpha: 0.55, emissive: '#ffc766' });
      beam.isPickable = false; m.meshes.push(beam);

      /* 灯光：无阴影、无后处理，纯白盒 */
      var hemi = new BABYLON.HemisphericLight('cqb-hemi', U.v3(0, 1, 0), ctx.scene);
      hemi.intensity = 0.92; hemi.groundColor = new BABYLON.Color3(0.18, 0.21, 0.24);
      for (i = -2; i <= 2; i++) {
        var pl = new BABYLON.PointLight('cqb-l' + i, U.v3(i * 9, 2.85, 0), ctx.scene);
        pl.intensity = 0.32; pl.range = 14;
      }

      /* 出生点：进攻方走廊西端，防守方分散在教室 */
      m.spawnAtk = { x: -19, y: 0.9, z: 0 };
      m.spawnDef = [
        { x: -13, y: 0.9, z: -7.6 }, { x: 0, y: 0.9, z: -7.6 },
        { x: 13, y: 0.9, z: 7.6 }, { x: 0, y: 0.9, z: 7.6 },
        { x: -13, y: 0.9, z: 7.6 }, { x: 13, y: 0.9, z: -7.6 }
      ];
      this.rebuildNav(ctx);
    },

    /* ---------------------- 导航栅格（Bot A* 用） ---------------------- */
    rebuildNav: function (ctx) {
      var m = ctx.map, b = m.bounds, cell = m.cell;
      var nx = Math.ceil((b.maxX - b.minX) / cell), nz = Math.ceil((b.maxZ - b.minZ) / cell);
      var blocked = new Uint8Array(nx * nz);
      var rects = m.navRects || [];
      var R = 0.36; // Bot 半径
      for (var iz = 0; iz < nz; iz++) {
        for (var ix = 0; ix < nx; ix++) {
          var x = b.minX + (ix + 0.5) * cell, z = b.minZ + (iz + 0.5) * cell;
          for (var k = 0; k < rects.length; k++) {
            var r = rects[k];
            if (x > r.minX - R && x < r.maxX + R && z > r.minZ - R && z < r.maxZ + R) { blocked[iz * nx + ix] = 1; break; }
          }
        }
      }
      m.grid = { nx: nx, nz: nz, blocked: blocked, cell: cell, minX: b.minX, minZ: b.minZ };
    },

    worldToCell: function (ctx, x, z) {
      var g = ctx.map.grid;
      return {
        ix: U.clamp(Math.floor((x - g.minX) / g.cell), 0, g.nx - 1),
        iz: U.clamp(Math.floor((z - g.minZ) / g.cell), 0, g.nz - 1)
      };
    },
    cellToWorld: function (ctx, ix, iz) {
      var g = ctx.map.grid;
      return { x: g.minX + (ix + 0.5) * g.cell, z: g.minZ + (iz + 0.5) * g.cell };
    },
    isBlocked: function (ctx, ix, iz) {
      var g = ctx.map.grid;
      if (ix < 0 || iz < 0 || ix >= g.nx || iz >= g.nz) return true;
      return g.blocked[iz * g.nx + ix] === 1;
    },

    /* ---------------------- 清理（保留地面） ---------------------- */
    clear: function (ctx, keepGround) {
      var m = ctx.map; if (!m) return;
      for (var i = 0; i < m.bodies.length; i++) P.removeBody(ctx, m.bodies[i]);
      for (var j = 0; j < m.meshes.length; j++) if (m.meshes[j]) m.meshes[j].dispose();
      m.bodies = []; m.meshes = []; m.walls = []; m.navRects = []; m.cover = [];
      /* 灯光每次重建：反复切换白盒 / GLB 时不能累积点光源（Babylon 同时灯数有限） */
      var lights = ctx.scene.lights.slice();
      for (var l = 0; l < lights.length; l++) {
        if (lights[l].name === 'cqb-hemi' || lights[l].name.indexOf('cqb-l') === 0) lights[l].dispose();
      }
      if (!keepGround) {
        /* 天花板等额外刚体也一并清掉 */
        var rm = [];
        ctx.colliders.forEach(function (v) { if (v.tag === 'ceiling' || v.kind === 'ceiling') rm.push(v.body); });
        for (var k = 0; k < rm.length; k++) P.removeBody(ctx, rm[k]);
      }
    },

    /* ---------------------- 外部 GLB 导入 ---------------------- */
    importMesh: function (ctx, url) {
      var SL = BABYLON.SceneLoader;
      if (SL && typeof SL.ImportMeshAsync === 'function') {
        return SL.ImportMeshAsync('', '', url, ctx.scene, null, '.glb');
      }
      if (typeof BABYLON.ImportMeshAsync === 'function') {
        return BABYLON.ImportMeshAsync(url, ctx.scene, { pluginExtension: '.glb' });
      }
      return Promise.reject(new Error('当前 Babylon 版本没有 GLB 导入器'));
    },

    /* 取世界坐标顶点 + 索引；白盒 GLB 通常顶点很少，超限则降采样 */
    meshGeometry: function (mesh) {
      var pos = mesh.getVerticesData(BABYLON.VertexBuffer.PositionKind);
      if (!pos || pos.length < 9 || mesh.getTotalVertices() < 3) return null;
      mesh.computeWorldMatrix(true);
      var wm = mesh.getWorldMatrix();
      var n = pos.length / 3, step = Math.max(1, Math.ceil(n / 4000));
      var out = [], tmp = new BABYLON.Vector3(0, 0, 0);
      for (var i = 0; i < n; i += step) {
        BABYLON.Vector3.TransformCoordinatesFromFloatsToRef(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], wm, tmp);
        out.push(tmp.x, tmp.y, tmp.z);
      }
      var ind = mesh.getIndices();
      var bb = mesh.getBoundingInfo().boundingBox;
      return {
        points: new Float32Array(out),
        indices: ind ? new Uint32Array(ind) : null,
        count: out.length / 3,
        minX: bb.minimumWorld.x, maxX: bb.maximumWorld.x,
        minY: bb.minimumWorld.y, maxY: bb.maximumWorld.y,
        minZ: bb.minimumWorld.z, maxZ: bb.maximumWorld.z
      };
    },

    /* 核心：给 GLB 网格生成凸包碰撞体（mode 可强制 trimesh / aabb） */
    addHull: function (ctx, mesh, mode) {
      var geo = this.meshGeometry(mesh);
      if (!geo) return null;
      var r = P.staticHull(ctx, {
        points: geo.points, indices: geo.indices, force: mode,
        cx: (geo.minX + geo.maxX) / 2, cy: (geo.minY + geo.maxY) / 2, cz: (geo.minZ + geo.maxZ) / 2,
        hx: Math.max(0.02, (geo.maxX - geo.minX) / 2),
        hy: Math.max(0.02, (geo.maxY - geo.minY) / 2),
        hz: Math.max(0.02, (geo.maxZ - geo.minZ) / 2),
        mesh: mesh, tag: 'glb:' + mesh.name,
        kind: /floor|ground|地面|地板/i.test(mesh.name) ? 'floor' : 'wall'
      });
      ctx.map.bodies.push(r.body);
      ctx.map.meshes.push(mesh);
      var wall = { minX: geo.minX, maxX: geo.maxX, minY: geo.minY, maxY: geo.maxY, minZ: geo.minZ, maxZ: geo.maxZ, kind: r.shape, tag: 'glb' };
      ctx.map.walls.push(wall);
      ctx.map.navRects = ctx.map.navRects || [];
      /* 地板类不进障碍表，否则整张图会被封死 */
      if (geo.minY < 1.55 && geo.maxY > 0.5) ctx.map.navRects.push(wall);
      return r;
    },

    /**
     * 载入外部 GLB 地图。
     * @param {object} ctx  全局上下文
     * @param {string|File} src  外部 URL / 用户选择的 .glb 文件
     * @param {object} opts {colliderMode:'convexHull'|'trimesh'|'aabb'|'none', only:RegExp, scale:number}
     */
    loadGLB: async function (ctx, src, opts) {
      opts = opts || {};
      var isFile = typeof src !== 'string';
      var url = isFile ? URL.createObjectURL(src) : src;
      var label = isFile ? src.name : src;
      CQB.UI.toast('正在导入 GLB：' + label, 3);
      try {
        await CQB.ensureLoaders(ctx);
        var res = await this.importMesh(ctx, url);
        var meshes = (res.meshes || []).filter(function (m) { return m.getTotalVertices && m.getTotalVertices() > 0; });
        if (!meshes.length) throw new Error('GLB 里没有可用网格');

        /* 清掉白盒，但保留 Rapier 地面 */
        this.clear(ctx, false);
        var skip = /nocoll|decor|volume|light|trigger/i, only = opts.only || null;
        var mode = opts.colliderMode || 'convexHull';
        var made = 0, shapes = {};
        for (var i = 0; i < meshes.length; i++) {
          var mesh = meshes[i];
          mesh.isPickable = false;
          if (!mesh.material) mesh.material = U.mat(ctx, '#98a3a7');
          if (skip.test(mesh.name) || (only && !only.test(mesh.name))) { ctx.map.meshes.push(mesh); continue; }
          if (mode === 'none') { ctx.map.meshes.push(mesh); continue; }
          var r = this.addHull(ctx, mesh, mode);
          if (r) { shapes[r.shape] = (shapes[r.shape] || 0) + 1; made++; }
        }

        /* 依据导入网格重算边界 / 出生点 */
        var bb = { minX: 1e9, maxX: -1e9, minZ: 1e9, maxZ: -1e9 };
        meshes.forEach(function (mesh) {
          if (!mesh.getBoundingInfo) return;
          mesh.computeWorldMatrix(true);
          var b = mesh.getBoundingInfo().boundingBox;
          bb.minX = Math.min(bb.minX, b.minimumWorld.x); bb.maxX = Math.max(bb.maxX, b.maximumWorld.x);
          bb.minZ = Math.min(bb.minZ, b.minimumWorld.z); bb.maxZ = Math.max(bb.maxZ, b.maximumWorld.z);
        });
        if (bb.minX > 1e8) bb = { minX: -24, maxX: 24, minZ: -13, maxZ: 13 };
        ctx.map.bounds = { minX: bb.minX - 2, maxX: bb.maxX + 2, minZ: bb.minZ - 2, maxZ: bb.maxZ + 2 };
        this.rebuildNav(ctx);
        var sp = this.autoSpawns(ctx);
        ctx.map.spawnAtk = sp.atk; ctx.map.spawnDef = sp.def;

        /* 站点放到地图中心；灯光重新给一盏 */
        var hemi = ctx.scene.getLightByName('cqb-hemi');
        if (!hemi) { var hl = new BABYLON.HemisphericLight('cqb-hemi', U.v3(0, 1, 0), ctx.scene); hl.intensity = 0.95; }

        var info = Object.keys(shapes).map(function (k) { return k + '×' + shapes[k]; }).join(' ') || '无碰撞体';
        CQB.UI.toast('GLB 导入完成：' + meshes.length + ' 网格 / ' + made + ' 碰撞体（' + info + '）', 4);
        ctx.bus.emit('map:loaded', { meshes: meshes.length, colliders: made });
        /* 新地图立刻重开一回合 */
        if (CQB.Economy) CQB.Economy.restart(ctx);
        return { meshes: meshes.length, colliders: made, shapes: shapes };
      } catch (e) {
        console.error('[CQB GLB]', e);
        CQB.UI.toast('GLB 导入失败：' + e.message, 5);
        throw e;
      } finally {
        if (isFile) setTimeout(function () { URL.revokeObjectURL(url); }, 3000);
      }
    },

    resetWhitebox: function (ctx) {
      this.buildWhitebox(ctx);
      if (CQB.Economy) CQB.Economy.restart(ctx);
      CQB.UI.toast('已切回白盒教学楼地图', 2.5);
    },

    /* 从可通行格子里自动挑出生点：进攻方靠一侧，防守方尽量远离 */
    autoSpawns: function (ctx) {
      var g = ctx.map.grid, b = ctx.map.bounds, free = [];
      for (var iz = 0; iz < g.nz; iz += 2) {
        for (var ix = 0; ix < g.nx; ix += 2) {
          if (!this.isBlocked(ctx, ix, iz)) free.push(this.cellToWorld(ctx, ix, iz));
        }
      }
      if (!free.length) free.push({ x: 0, z: 0 });
      var atk = free.reduce(function (best, p) { return p.x < best.x ? p : best; }, free[0]);
      var mid = { x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 };
      free.sort(function (p, q) { return U.dist2D(q, mid) - U.dist2D(p, mid); });
      var def = [], used = [];
      for (var i = 0; i < free.length && def.length < CQB.CFG.round.botCount + 2; i++) {
        var p = free[i];
        if (U.dist2D(p, atk) < 8) continue;
        var ok = true;
        for (var j = 0; j < used.length; j++) if (U.dist2D(p, used[j]) < 4) ok = false;
        if (ok) { def.push({ x: p.x, y: 0.9, z: p.z }); used.push(p); }
      }
      while (def.length < CQB.CFG.round.botCount + 2) def.push({ x: mid.x, y: 0.9, z: mid.z });
      return { atk: { x: atk.x, y: 0.9, z: atk.z }, def: def };
    }
  };

  CQB.Map = MAP;
})(window.CQB);
