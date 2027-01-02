import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';

export function meshToGeometry(m) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(m.vertices, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(m.normals, 3));
  g.setIndex(Array.isArray(m.triangles) ? m.triangles : new THREE.BufferAttribute(m.triangles, 1));
  return g;
}
export function edgesToGeometry(e) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(e.lines, 3));
  return g;
}

const AXIS_COLORS = [0xe5484d, 0x30a46c, 0x0090ff];

export class Viewer {
  constructor(el) {
    this.el = el;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xf4f3ef);
    this.camera = new THREE.PerspectiveCamera(40, 1, 1, 20000);
    this.camera.up.set(0, 0, 1);
    this.camera.position.set(300, -400, 300);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true });
    this.renderer.setPixelRatio(window.devicePixelRatio);
    el.appendChild(this.renderer.domElement);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8778, 1.6));
    const d = new THREE.DirectionalLight(0xffffff, 1.4); d.position.set(1, -1.5, 2); this.scene.add(d);
    this.grid = new THREE.GridHelper(1000, 20, 0xc9c6bb, 0xdedbd2);
    this.grid.rotation.x = Math.PI / 2; this.scene.add(this.grid);
    this.vormGroup = new THREE.Group(); this.scene.add(this.vormGroup);
    this.pieceGroup = new THREE.Group(); this.scene.add(this.pieceGroup);
    this.planeGroup = new THREE.Group(); this.scene.add(this.planeGroup);
    this.pickGroup = new THREE.Group(); this.scene.add(this.pickGroup);
    this.zoneGroup = new THREE.Group(); this.scene.add(this.zoneGroup);
    this.snapGroup = new THREE.Group(); this.scene.add(this.snapGroup);
    this.snaps = [];
    this.onHover = null;
    this.raycaster = new THREE.Raycaster();
    this.pieces = [];
    this.onPick = null; this.onSelect = null;
    this._down = null;
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', (e) => { this._down = [e.clientX, e.clientY]; });
    dom.addEventListener('pointermove', (e) => this._move(e));
    dom.addEventListener('pointerup', (e) => {
      if (!this._down || Math.hypot(e.clientX - this._down[0], e.clientY - this._down[1]) > 4) return;
      this._click(e);
    });
    new ResizeObserver(() => this.resize()).observe(el);
    this.resize();
    this._initCube();
    const loop = () => { this.controls.update(); this.renderer.render(this.scene, this.camera); this._renderCube(); requestAnimationFrame(loop); };
    loop();
  }
  // ---- navigatiekubus (rechtsboven): draait mee, klik op vlak/rand/hoek = kijkrichting ----
  _initCube() {
    const S = 120;
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    r.setPixelRatio(window.devicePixelRatio); r.setSize(S, S);
    Object.assign(r.domElement.style, { position: 'absolute', top: '10px', right: '10px', width: S + 'px', height: S + 'px', cursor: 'pointer', zIndex: 5 });
    if (getComputedStyle(this.el).position === 'static') this.el.style.position = 'relative';
    this.el.appendChild(r.domElement);
    this.cubeRenderer = r;
    this.cubeScene = new THREE.Scene();
    this.cubeCam = new THREE.OrthographicCamera(-2.2, 2.2, 2.2, -2.2, 0.1, 20);
    const face = (txt) => {
      const c = document.createElement('canvas'); c.width = c.height = 128;
      const g = c.getContext('2d');
      g.fillStyle = '#d9d6cf'; g.fillRect(0, 0, 128, 128);
      g.strokeStyle = '#a9a59a'; g.lineWidth = 4; g.strokeRect(2, 2, 124, 124);
      g.fillStyle = '#3d3a33'; g.font = '600 30px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, 64, 66);
      const t = new THREE.CanvasTexture(c); t.anisotropy = 4;
      return new THREE.MeshBasicMaterial({ map: t });
    };
    // gebouwd in Y-op, daarna +90° rond X: lokaal +x Rechts, -x Links, +y Boven, -y Onder, +z Voor (-Y), -z Achter (+Y)
    const cube = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), ['Rechts', 'Links', 'Boven', 'Onder', 'Voor', 'Achter'].map(face));
    cube.rotation.x = Math.PI / 2;
    this.cubeScene.add(cube);
    this.cubeMesh = cube;
    this.cubeScene.add(new THREE.LineSegments(new THREE.EdgesGeometry(cube.geometry), new THREE.LineBasicMaterial({ color: 0x8a8678 })).rotateX(Math.PI / 2));
    // assen vanuit de hoek (-1,-1,-1)
    const o = new THREE.Vector3(-1.25, -1.25, -1.25);
    for (const [d, c] of [[[1, 0, 0], 0xe5484d], [[0, 1, 0], 0x7cb342], [[0, 0, 1], 0x2f7fe0]]) {
      const g = new THREE.BufferGeometry().setFromPoints([o, o.clone().add(new THREE.Vector3(...d).multiplyScalar(2.9))]);
      this.cubeScene.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: c })));
      const lc = document.createElement('canvas'); lc.width = lc.height = 64;
      const lg = lc.getContext('2d'); lg.fillStyle = '#' + c.toString(16).padStart(6, '0'); lg.font = '700 48px system-ui, sans-serif'; lg.textAlign = 'center'; lg.textBaseline = 'middle';
      lg.fillText('XYZ'[d.indexOf(1)], 32, 34);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(lc), depthTest: false }));
      sp.position.copy(o.clone().add(new THREE.Vector3(...d).multiplyScalar(3.25))); sp.scale.set(0.55, 0.55, 1);
      this.cubeScene.add(sp);
    }
    const ray = new THREE.Raycaster();
    r.domElement.addEventListener('pointerdown', (e) => {
      const b = r.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1), this.cubeCam);
      const hit = ray.intersectObject(cube)[0];
      if (!hit) return;
      const p = hit.point, q = (v) => (Math.abs(v) > 0.6 ? Math.sign(v) : 0);
      this.viewFrom([q(p.x), q(p.y), q(p.z)]);
    });
  }
  _renderCube() {
    if (!this.cubeRenderer) return;
    const d = this.camera.position.clone().sub(this.controls.target).normalize();
    this.cubeCam.position.copy(d.multiplyScalar(6));
    this.cubeCam.up.copy(this.camera.up);
    this.cubeCam.lookAt(0, 0, 0);
    this.cubeRenderer.render(this.cubeScene, this.cubeCam);
  }
  // camera in richting dir (vanaf het doel), zelfde afstand
  viewFrom(dir) {
    const v = new THREE.Vector3(...dir);
    if (v.lengthSq() === 0) return;
    if (!v.x && !v.y) v.y = -1e-3; // recht van boven/onder: OrbitControls heeft een kleine helling nodig
    const t = this.controls.target, dist = this.camera.position.distanceTo(t);
    this.camera.position.copy(t.clone().add(v.normalize().multiplyScalar(dist)));
    this.camera.lookAt(t);
    this.controls.update();
  }
  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    if (this.camera.isOrthographicCamera) this._orthoFrustum(); else { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  }
  _orthoFrustum(height) {
    const c = this.camera, w = this.el.clientWidth || 1, h = this.el.clientHeight || 1;
    const H = height ?? (c.top - c.bottom);
    c.top = H / 2; c.bottom = -H / 2; c.left = -H * w / h / 2; c.right = H * w / h / 2;
    c.updateProjectionMatrix();
  }
  // isometrisch (orthografisch, kijkrichting (1,-1,1)) of gewoon perspectief
  setIso(on) {
    const old = this.camera, tgt = this.controls.target.clone();
    const dist = old.position.distanceTo(tgt) / (old.isOrthographicCamera ? 1 : 1);
    let cam;
    if (on) {
      const H = old.isOrthographicCamera ? (old.top - old.bottom) / old.zoom : 2 * dist * Math.tan((old.fov * Math.PI) / 360);
      cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -20000, 20000);
      this.camera = cam; this._orthoFrustum(H);
      cam.position.copy(tgt.clone().add(new THREE.Vector3(1, -1, 1).normalize().multiplyScalar(Math.max(dist, 200))));
    } else {
      if (!old.isOrthographicCamera) return;
      cam = new THREE.PerspectiveCamera(40, (this.el.clientWidth || 1) / (this.el.clientHeight || 1), 1, 20000);
      const H = (old.top - old.bottom) / old.zoom;
      const d = H / 2 / Math.tan((40 * Math.PI) / 360);
      cam.position.copy(tgt.clone().add(new THREE.Vector3(1.1, -1.6, 1.1).normalize().multiplyScalar(d)));
      this.camera = cam;
    }
    cam.up.set(0, 0, 1);
    this.controls.object = cam;
    cam.lookAt(tgt);
    this.controls.update();
  }
  _clear(group) {
    for (const c of [...group.children]) { group.remove(c); c.traverse((o) => { o.geometry?.dispose(); }); }
  }
  setVorm(mesh, edges, { opacity = 1 } = {}) {
    this._clear(this.vormGroup);
    if (!mesh) return;
    const mat = new THREE.MeshStandardMaterial({ color: 0xc8b89a, roughness: 0.7, transparent: opacity < 1, opacity, side: THREE.DoubleSide, depthWrite: opacity >= 1, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 });
    const m = new THREE.Mesh(meshToGeometry(mesh), mat); m.userData.vorm = true;
    this.vormGroup.add(m);
    if (edges) this.vormGroup.add(new THREE.LineSegments(edgesToGeometry(edges), new THREE.LineBasicMaterial({ color: 0x5b5446 })));
    if (this.sec) this._applySection();
  }
  // patronen op de vorm: [{mesh, color}]
  setPatronen(list) {
    if (!this.patGroup) { this.patGroup = new THREE.Group(); this.scene.add(this.patGroup); }
    this._clear(this.patGroup);
    for (const { mesh, color } of list) this.patGroup.add(new THREE.Mesh(meshToGeometry(mesh), new THREE.MeshStandardMaterial({ color, roughness: 0.7, side: THREE.DoubleSide })));
    if (this.sec) this._applySection();
  }
  setVormOpacity(o) {
    this.vormGroup.children.forEach((c) => { if (c.isMesh) { c.material.opacity = o; c.material.transparent = o < 1; c.material.depthWrite = o >= 1; } });
  }
  showVorm(v) { this.vormGroup.visible = v; }
  setPieces(list, center) {
    this._clear(this.pieceGroup);
    this.pieces = [];
    this.center = center;
    for (const p of list) {
      const g = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.85, metalness: 0, polygonOffset: true, polygonOffsetFactor: 1 });
      const mesh = new THREE.Mesh(meshToGeometry(p.mesh), mat); mesh.userData.piece = p;
      g.add(mesh);
      g.add(new THREE.LineSegments(edgesToGeometry(p.edges), new THREE.LineBasicMaterial({ color: 0x3d3a33, transparent: true, opacity: 0.55 })));
      g.userData = { dir: p.dir, base: p.color, mesh };
      this.pieceGroup.add(g);
      this.pieces.push(g);
    }
    if (this.sec) this._applySection();
  }
  showPieces(v) { this.pieceGroup.visible = v; }
  // maatlijnen in wereldcoördinaten (stap 1/2)
  setDims(list) {
    if (!this.dimGroup) { this.dimGroup = new THREE.Group(); this.scene.add(this.dimGroup); }
    for (const c of [...this.dimGroup.children]) { this.dimGroup.remove(c); c.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); }); }
    for (const d of list || []) this.dimGroup.add(this._dim(d));
  }
  // ---- doorsnede: axis 0/1/2 of null, t 0..1 over de zichtbare inhoud, flip = andere helft tonen ----
  setSection(axis, t = 0.5, flip = false) {
    this.sec = axis == null ? null : { axis, t, flip };
    this._applySection();
  }
  _applySection() {
    const groups = [this.pieceGroup, this.vormGroup, this.motherGroup].filter(Boolean);
    for (const c of this._caps || []) { c.parent?.remove(c); if (c.isLineSegments || c.userData.ownGeo) c.geometry.dispose(); }
    this._caps = [];
    const setClip = (planes) => [...groups, this.patGroup].filter(Boolean).forEach((g) => g.traverse((o) => { if (o.material && !o.isSprite) { o.material.clippingPlanes = planes; o.material.needsUpdate = true; } }));
    if (!this.sec) { setClip(null); this.renderer.localClippingEnabled = false; this.secPlane = null; return; }
    const box = new THREE.Box3();
    for (const g of groups) if (g.visible && g.children.length) box.expandByObject(g);
    if (box.isEmpty()) return;
    const a = this.sec.axis, lo = box.min.getComponent(a), hi = box.max.getComponent(a);
    const pos = lo + (hi - lo) * this.sec.t;
    const n = new THREE.Vector3(); n.setComponent(a, this.sec.flip ? 1 : -1);
    const plane = new THREE.Plane(n, this.sec.flip ? -pos : pos); // behoudt de kant waar n·p + c >= 0
    this.secPlane = plane; this.secPos = pos;
    this.renderer.localClippingEnabled = true;
    setClip([plane]);
    // gevulde snede per deel (stencil): wit met arcering in de blokkleur, zonder dat binnenvlakken (tand/groef) doorschijnen
    const size = box.getSize(new THREE.Vector3()).length() * 2 + 100;
    let ord = 10;
    for (const g of [this.pieceGroup, this.motherGroup].filter(Boolean)) g.traverse((o) => {
      if (!o.isMesh || o.userData.cap || o.material.transparent) return;
      const st = (side, op) => new THREE.MeshBasicMaterial({
        side, clippingPlanes: [plane], colorWrite: false, depthWrite: false, depthTest: false,
        stencilWrite: true, stencilFunc: THREE.AlwaysStencilFunc, stencilFail: op, stencilZFail: op, stencilZPass: op,
      });
      for (const [side, op] of [[THREE.BackSide, THREE.IncrementWrapStencilOp], [THREE.FrontSide, THREE.DecrementWrapStencilOp]]) {
        const m = new THREE.Mesh(o.geometry, st(side, op));
        m.userData.cap = true; m.raycast = () => {}; m.renderOrder = ord;
        o.add(m); this._caps.push(m);
      }
      const c = o.material.color ? o.material.color.clone().multiplyScalar(0.8) : new THREE.Color(0x555555);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
        stencilWrite: true, stencilRef: 0, stencilFunc: THREE.NotEqualStencilFunc,
        stencilFail: THREE.ReplaceStencilOp, stencilZFail: THREE.ReplaceStencilOp, stencilZPass: THREE.ReplaceStencilOp,
      });
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.hatch = { value: c };
        sh.fragmentShader = 'uniform vec3 hatch;\n' + sh.fragmentShader.replace('#include <dithering_fragment>',
          '#include <dithering_fragment>\n  if (mod(gl_FragCoord.x + gl_FragCoord.y, 10.0) < 3.0) gl_FragColor.rgb = hatch;');
      };
      const cap = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
      const ctr = box.getCenter(new THREE.Vector3()); ctr.setComponent(a, pos);
      cap.position.copy(ctr);
      cap.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
      cap.userData.cap = true; cap.userData.ownGeo = true; cap.raycast = () => {}; cap.renderOrder = ord + 0.5;
      cap.onAfterRender = (r) => r.clearStencil();
      this.scene.add(cap); this._caps.push(cap);
      ord += 1;
      // rand rond het snijvlak
      const rim = this._sectionLines(o, plane);
      if (rim) { rim.renderOrder = ord + 1000; o.add(rim); this._caps.push(rim); }
    });
  }
  // snijlijnen van een mesh met een vlak (wereldcoördinaten), als lijnen in de lokale ruimte van de mesh
  _sectionLines(o, plane) {
    o.updateMatrixWorld(true);
    const lp = plane.clone().applyMatrix4(new THREE.Matrix4().copy(o.matrixWorld).invert());
    const pos = o.geometry.getAttribute('position'), idx = o.geometry.getIndex();
    if (!pos) return null;
    const n = idx ? idx.count : pos.count, out = [];
    const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
    const P = [A, B, C], d = [0, 0, 0];
    for (let t = 0; t < n; t += 3) {
      for (let k = 0; k < 3; k++) { P[k].fromBufferAttribute(pos, idx ? idx.getX(t + k) : t + k); d[k] = lp.distanceToPoint(P[k]); }
      const pts = [];
      for (let k = 0; k < 3; k++) {
        const k2 = (k + 1) % 3, a = d[k], b = d[k2];
        if ((a > 0) !== (b > 0) && Math.abs(a - b) > 1e-12) { const u = a / (a - b); pts.push(P[k].clone().lerp(P[k2], u)); }
      }
      if (pts.length === 2) out.push(pts[0].x, pts[0].y, pts[0].z, pts[1].x, pts[1].y, pts[1].z);
    }
    if (!out.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
    const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x222222 }));
    l.userData.cap = true; l.raycast = () => {}; l.renderOrder = 2;
    return l;
  }
  setExplode(f) {
    for (const g of this.pieces) { const d = g.userData.dir; g.position.set(d[0] * f, d[1] * f, d[2] * f); }
    this.explode = f; this._explodeMother();
    if (this.sec) this._applySection();
  }
  // printmal: delen met 'off' schuiven uiteen in hun losrichting (0 = gesloten mal)
  _explodeMother() {
    for (const g of this.motherItems || []) { const { pos = [0, 0, 0], off } = g.userData; if (off) g.position.set(...pos.map((v, k) => v + off[k] * (this.explode || 0))); }
  }
  highlight(uid) {
    for (const g of this.pieces) {
      const p = g.userData.mesh.userData.piece;
      g.userData.mesh.material.color.set(uid && p.uid === uid ? 0xffb224 : g.userData.base);
      g.userData.mesh.material.opacity = uid && p.uid !== uid ? 0.35 : 1;
      g.userData.mesh.material.transparent = !!uid && p.uid !== uid;
    }
  }
  // losse exemplaren kiezen (op index), ook als er meerdere gelijke delen zijn
  highlightDelen(idxs) {
    for (const g of this.pieces) {
      const m = g.userData.mesh;
      m.material.color.set(idxs.includes(m.userData.piece.idx) ? 0xffb224 : g.userData.base);
      m.material.opacity = 1; m.material.transparent = false;
    }
  }
  // ondersnijdingen van een onderdeel in rood tonen (analyze(mesh) -> {blockTri})
  markUndercuts(uid, analyze) {
    for (const g of this.pieces) {
      if (g.userData.overlay) { g.remove(g.userData.overlay); g.userData.overlay.geometry.dispose(); g.userData.overlay = null; }
      const p = g.userData.mesh.userData.piece;
      if (!uid || p.uid !== uid || !analyze) continue;
      const r = analyze(p.mesh, p);
      if (!r) continue;
      const mm = r.mesh || p.mesh;
      const idx = [];
      for (let t = 0; t < r.blockTri.length; t++) if (r.blockTri[t]) idx.push(mm.triangles[3 * t], mm.triangles[3 * t + 1], mm.triangles[3 * t + 2]);
      if (!idx.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(mm.vertices, 3));
      geo.setIndex(idx);
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xe5484d, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      g.add(m); g.userData.overlay = m;
    }
  }
  // patroonwanden markeren: list = [{idx (stuknummer in setPieces), start, count}] (driehoeken uit faceGroups)
  markFaces(list) {
    for (const o of this._faceMarks || []) { o.parent?.remove(o); o.geometry.dispose(); }
    this._faceMarks = [];
    for (const f of list || []) {
      const g = this.pieces?.[f.idx]; if (!g) continue;
      const mm = g.userData.mesh.userData.piece.mesh;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(mm.vertices, 3));
      geo.setIndex(Array.from(mm.triangles.slice(f.start, f.start + f.count)));
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xe0b04a, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      g.add(m); this._faceMarks.push(m);
    }
  }
  // ---- moedermallen-weergave ----
  setMother(items) {
    if (!this.motherGroup) { this.motherGroup = new THREE.Group(); this.scene.add(this.motherGroup); }
    this._clear(this.motherGroup);
    this.motherItems = [];
    for (const it of items) {
      const g = new THREE.Group();
      if (it.mesh) {
        const op = it.opacity ?? 1;
        const mat = new THREE.MeshStandardMaterial({ color: it.color, roughness: 0.8, transparent: op < 1, opacity: op, depthWrite: op >= 1, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1 });
        g.add(new THREE.Mesh(meshToGeometry(it.mesh), mat));
        if (it.edges) g.add(new THREE.LineSegments(edgesToGeometry(it.edges), new THREE.LineBasicMaterial({ color: 0x3d3a33, transparent: true, opacity: op < 1 ? 0.3 : 0.55 })));
      }
      if (it.label) g.add(this._label(it.label, it.labelAt, it.labelW));
      for (const d of it.dims || []) g.add(this._dim(d));
      g.position.set(...(it.pos || [0, 0, 0]));
      g.userData = it;
      this.motherGroup.add(g);
      this.motherItems.push(g);
    }
    this._explodeMother();
    if (this.sec) this._applySection();
  }
  _label(text, at, w = 120) {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 96;
    const x = c.getContext('2d'); x.font = '600 52px system-ui, sans-serif'; x.fillStyle = '#2b2a26'; x.fillText(text, 6, 66);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
    sp.scale.set(w, w * 96 / 1024, 1); sp.position.set(...(at || [0, 0, 0])); sp.center.set(0, 0.5);
    return sp;
  }
  // maatlijn van a naar b (lokaal), met eindstreepjes in richting 'tick' en tekst in het midden
  _dim({ a, b, text, tick = [0, 0, 1], size = 4 }) {
    const g = new THREE.Group();
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), T = new THREE.Vector3(...tick).normalize().multiplyScalar(size * 0.4);
    const pts = [A, B, A.clone().sub(T), A.clone().add(T), B.clone().sub(T), B.clone().add(T)];
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const ln = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x1d5fbf, depthTest: false }));
    ln.renderOrder = 20; g.add(ln);
    const c = document.createElement('canvas'); c.width = 256; c.height = 80;
    const x = c.getContext('2d'); x.font = '700 56px system-ui, sans-serif'; x.textAlign = 'center';
    const tw = Math.min(250, x.measureText(text).width + 20);
    x.fillStyle = 'rgba(255,255,255,0.85)'; x.fillRect(128 - tw / 2, 6, tw, 68);
    x.fillStyle = '#1d5fbf'; x.fillText(text, 128, 60);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
    sp.renderOrder = 21; sp.scale.set(size * 3.2, size, 1); sp.position.copy(A.clone().add(B).multiplyScalar(0.5));
    g.add(sp);
    return g;
  }
  showMother(v) { if (this.motherGroup) this.motherGroup.visible = v; }
  // per onderdeel (uid) en per rol (gips/master/kader/siliconen) tonen of verbergen
  setHidden(hiddenUids, hiddenRoles = new Set()) {
    for (const g of this.pieces || []) g.visible = !hiddenUids.has(g.userData.mesh.userData.piece.uid);
    for (const g of this.motherItems || []) g.visible = !hiddenUids.has(g.userData.uid) && !hiddenRoles.has(g.userData.role);
  }
  setPlanes(planes, bb) {
    this._clear(this.planeGroup);
    if (!bb) return;
    const pad = 20;
    this.planeMeshes = [];
    for (const pd of planes) {
      const { axis, pos, kind } = pd;
      const o = [0, 1, 2].filter((a) => a !== axis);
      const size = o.map((a) => bb.max[a] - bb.min[a] + 2 * pad);
      const geo = new THREE.PlaneGeometry(size[0], size[1]);
      const mat = new THREE.MeshBasicMaterial({ color: AXIS_COLORS[axis], transparent: true, opacity: kind === 'cut' ? 0.28 : 0.12, side: THREE.DoubleSide, depthWrite: false });
      const m = new THREE.Mesh(geo, mat);
      if (axis === 0) m.rotation.set(0, Math.PI / 2, 0);
      if (axis === 1) m.rotation.set(Math.PI / 2, 0, 0);
      const c = o.map((a) => (bb.min[a] + bb.max[a]) / 2);
      const p = [0, 0, 0]; p[axis] = pos; p[o[0]] = c[0]; p[o[1]] = c[1];
      m.position.set(...p);
      // vlak heeft lokale x,y; bij rotatie blijven breedte/hoogte goed voor x->(z,y)? corrigeer:
      if (axis === 0) { m.geometry.dispose(); m.geometry = new THREE.PlaneGeometry(size[1], size[0]); }
      m.userData = { plane: pd, base: kind === 'cut' ? 0.28 : 0.12 };
      this.planeMeshes.push(m);
      this.planeGroup.add(m);
      const edge = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), new THREE.LineBasicMaterial({ color: AXIS_COLORS[axis], transparent: true, opacity: kind === 'cut' ? 0.9 : 0.4 }));
      edge.position.copy(m.position); edge.rotation.copy(m.rotation);
      m.userData.edge = edge;
      this.planeGroup.add(edge);
    }
  }
  // gekozen vlak duidelijk tonen, de rest dimmen
  highlightPlane(key) {
    for (const m of this.planeMeshes || []) {
      const on = key && m.userData.plane.key === key;
      m.material.opacity = key ? (on ? 0.55 : m.userData.base * 0.5) : m.userData.base;
      m.userData.edge.material.opacity = key ? (on ? 1 : 0.2) : (m.userData.plane.kind === 'cut' ? 0.9 : 0.4);
      m.userData.edge.material.linewidth = on ? 2 : 1;
    }
  }
  setPickPoints(pts) {
    this._clear(this.pickGroup);
    for (const p of pts) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(2.2, 16, 12), new THREE.MeshBasicMaterial({ color: 0xff2d78 }));
      s.position.set(...p); this.pickGroup.add(s);
    }
  }
  fit(bb, k = 1.25) {
    const c = new THREE.Vector3((bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2, (bb.min[2] + bb.max[2]) / 2);
    const size = Math.max(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]);
    this.controls.target.copy(c);
    if (this.camera.isOrthographicCamera) {
      this.camera.position.copy(c.clone().add(new THREE.Vector3(1, -1, 1).normalize().multiplyScalar(size * 3)));
      this.camera.zoom = 1; this._orthoFrustum(size * k * 1.6);
    } else this.camera.position.copy(c.clone().add(new THREE.Vector3(1.1, -1.6, 1.1).multiplyScalar(size * k)));
    this.grid.position.set(c.x, c.y, bb.min[2] - 0.01);
  }
  // ---- randen aanklikken (afronden) ----
  // list = [{key, pts, aan}] of null; bijPunt(p) geeft de randen van het aangeklikte vlak; onRanden(keys) bij een klik
  setRanden(list, bijPunt = null, onRanden = null) {
    if (!this.randGroup) { this.randGroup = new THREE.Group(); this.scene.add(this.randGroup); }
    for (const c of [...this.randGroup.children]) { this.randGroup.remove(c); c.geometry.dispose(); c.material.dispose(); }
    this.randen = list; this.bijPunt = bijPunt; this.onRanden = onRanden;
    this.renderer.domElement.style.cursor = '';
    for (const r of list || []) {
      const l = new Line2(new LineGeometry().setPositions(r.pts.flat()), new LineMaterial({ linewidth: 4 }));
      l.userData = r; l.renderOrder = 5;
      this.randGroup.add(l);
    }
    this._hoverRanden([]);
  }
  _hoverRanden(keys) {
    for (const l of this.randGroup.children) {
      const h = keys.includes(l.userData.key);
      l.material.color.set(h ? 0xff2d78 : l.userData.aan ? 0x2f6f5e : 0x1d4ed8);
      l.material.linewidth = h ? 6 : 4;
    }
    this.renderer.domElement.style.cursor = keys.length ? 'pointer' : '';
  }
  // dicht bij een zichtbare rand: die rand; anders alle randen van het vlak onder de muis
  _randHit(e) {
    const { r } = this._ndc(e), mx = e.clientX - r.left, my = e.clientY - r.top;
    const scherm = (p) => { const v = new THREE.Vector3(...p).project(this.camera); return [(v.x + 1) / 2 * r.width, (1 - v.y) / 2 * r.height]; };
    let best = null, bd = 9;
    for (const rd of this.randen) {
      const S = rd.pts.map(scherm);
      for (let i = 0; i < S.length - 1; i++) {
        const [ax, ay] = S[i], dx = S[i + 1][0] - ax, dy = S[i + 1][1] - ay;
        const t = Math.max(0, Math.min(1, ((mx - ax) * dx + (my - ay) * dy) / (dx * dx + dy * dy || 1)));
        const d = Math.hypot(ax + t * dx - mx, ay + t * dy - my);
        if (d >= bd || this._occluded(rd.pts[i].map((v, k) => v + t * (rd.pts[i + 1][k] - v)))) continue;
        bd = d; best = rd.key;
      }
    }
    if (best) return [best];
    const p = this._surfaceHit(e);
    return p ? this.bijPunt(p) : [];
  }
  // ---- snappunten ----
  setSnaps(snaps) {
    this._clear(this.snapGroup);
    this.snaps = snaps || [];
    if (!this.snaps.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.snaps.flatMap((s) => s.p), 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ color: 0x1d4ed8, size: 7, sizeAttenuation: false }));
    pts.renderOrder = 10;
    this.snapGroup.add(pts);
    this.snapMarker = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: 0xff2d78, depthTest: false }));
    this.snapMarker.renderOrder = 11; this.snapMarker.visible = false;
    this.snapGroup.add(this.snapMarker);
  }
  _ndc(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    return { ndc: new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), r };
  }
  _nearestSnap(e, maxPx = 14) {
    const { r } = this._ndc(e);
    let best = null, bd = maxPx;
    const v = new THREE.Vector3();
    for (const s of this.snaps) {
      v.set(...s.p).project(this.camera);
      if (v.z > 1) continue;
      const x0 = (v.x + 1) / 2 * r.width + r.left, y0 = (1 - v.y) / 2 * r.height + r.top;
      if (Math.hypot(x0 - e.clientX, y0 - e.clientY) >= bd) continue;
      if (this._occluded(s.p)) continue;
      const x = (v.x + 1) / 2 * r.width + r.left, y = (1 - v.y) / 2 * r.height + r.top;
      const d = Math.hypot(x - e.clientX, y - e.clientY);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }
  _occluded(p) {
    const target = new THREE.Vector3(...p), cam = this.camera;
    // iso: evenwijdige kijkstralen, dus vanaf ver achter het punt langs de kijkrichting
    const dir = cam.isOrthographicCamera ? cam.getWorldDirection(new THREE.Vector3()).multiplyScalar(5000) : target.clone().sub(cam.position);
    const dist = dir.length();
    this.raycaster.set(target.clone().sub(dir), dir.clone().normalize());
    this.raycaster.camera = cam;
    const hit = this.raycaster.intersectObjects(this.vormGroup.children.filter((c) => c.isMesh), false)[0];
    return hit && hit.distance < dist - 0.3;
  }
  _surfaceHit(e) {
    const { ndc } = this._ndc(e);
    this.raycaster.setFromCamera(ndc, this.camera);
    if (this.pickPlaneZ != null) {
      // vrij punt op een horizontaal vlak (bv. bovenkant van de vorm voor het gietgat)
      const pt = new THREE.Vector3();
      const ok = this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -this.pickPlaneZ), pt);
      return ok ? pt.toArray().map((v) => Math.round(v * 10) / 10) : null;
    }
    const hit = this.raycaster.intersectObjects(this.vormGroup.children.filter((c) => c.isMesh), false)[0];
    return hit ? hit.point.toArray().map((v) => Math.round(v * 10) / 10) : null;
  }
  _move(e) {
    if (this.randen && !this.onPick) { if (!e.buttons) this._hoverRanden(this._randHit(e)); return; }
    if (!this.onPick || !this.snapMarker) return;
    const s = e.shiftKey ? null : this._nearestSnap(e, 10);
    const scale = this.camera.position.distanceTo(this.controls.target) / 250;
    this.snapMarker.scale.setScalar(Math.max(0.8, scale * 2));
    if (s) { this.snapMarker.position.set(...s.p); this.snapMarker.visible = true; this.snapMarker.material.color.set(0xff2d78); this.onHover?.(s); return; }
    // geen snappunt: vrij punt op het oppervlak / pickvlak tonen
    const p = this._surfaceHit(e);
    if (p) { this.snapMarker.position.set(...p); this.snapMarker.visible = true; this.snapMarker.material.color.set(0x2f6f5e); this.onHover?.({ kind: 'vrij punt', p }); }
    else { this.snapMarker.visible = false; this.onHover?.(null); }
  }
  // ---- zones ----
  setZones(zones, bb) {
    this._clear(this.zoneGroup);
    if (!bb) return;
    for (const { axis, a, b } of zones) {
      const lo = bb.min.map((v) => v - 6), hi = bb.max.map((v) => v + 6);
      lo[axis] = a; hi[axis] = Math.max(b, a + 0.4);
      const size = hi.map((v, i) => v - lo[i]);
      const geo = new THREE.BoxGeometry(...size);
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: AXIS_COLORS[axis], transparent: true, opacity: 0.1, depthWrite: false }));
      m.position.set(...lo.map((v, i) => v + size[i] / 2));
      this.zoneGroup.add(m);
      const ed = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: AXIS_COLORS[axis], transparent: true, opacity: 0.6 }));
      ed.position.copy(m.position);
      this.zoneGroup.add(ed);
    }
  }
  _click(e) {
    const { ndc } = this._ndc(e);
    this.raycaster.setFromCamera(ndc, this.camera);
    if (this.onPick) {
      const s = e.shiftKey ? null : this._nearestSnap(e, 10);
      if (s) { this.onPick(s.p, s.kind); return; }
      const p = this._surfaceHit(e);
      if (p) this.onPick(p, 'oppervlak');
      return;
    }
    if (this.onVlak) {
      const h = this.raycaster.intersectObjects(this.vormGroup.children.filter((c) => c.userData.vorm), false)[0];
      if (h) this.onVlak(h.point.toArray(), h.face.normal.toArray());
      return;
    }
    if (this.randen) { const keys = this._randHit(e); if (keys.length) this.onRanden(keys); return; }
    if (this.onSelect && this.pieceGroup.visible && this.pieces.length) {
      const hit = this.raycaster.intersectObjects(this.pieces.map((g) => g.userData.mesh), false)[0];
      this.onSelect(hit ? hit.object.userData.piece : null, hit);
      if (hit) return;
    }
    if (this.onPlane && this.planeGroup.visible) {
      const hits = this.raycaster.intersectObjects(this.planeMeshes || [], false);
      // snijvlakken gaan voor naden; anders het dichtstbijzijnde
      const h = hits.find((x) => x.object.userData.plane.kind === 'cut') || hits[0];
      this.onPlane(h ? h.object.userData.plane : null);
    }
  }
}
