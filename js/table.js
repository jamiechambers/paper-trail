// The bar top: a three.js scene with lacquered wood, a warm pendant light,
// coasters with real thickness, a small 2D physics sim for sliding and
// knocking them about, and a "held" mode for turning one over in your hand.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const T = 0.32;                 // coaster thickness (cm)
const ROUND_R = 5.1;            // 10.2 cm round coaster
const SQUARE_S = 9.6, SQUARE_CR = 0.55;
const REST_Y = T / 2;
const LIFT_Y = 2.4;
const PHI = 0.62;               // camera tilt from straight down (rad)
const FOV = 30;
const SPACING = 13.5;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const damp = (a, b, l, dt) => a + (b - a) * (1 - Math.exp(-l * dt));
const rand = (a, b) => a + Math.random() * (b - a);
const buzz = ms => { if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(ms); };

/* ---------------- procedural textures ---------------- */
function woodTextures(renderer) {
  // Wood grain from noise stretched hard along the plank: streaky, irregular, natural.
  const W = 1024, H = 1024, PL = 4, ph = H / PL;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const noiseCanvas = (cols, rows, lo, hi) => {
    const n = document.createElement('canvas'); n.width = cols + 1; n.height = rows;
    const x = n.getContext('2d'), im = x.createImageData(cols + 1, rows);
    for (let y = 0; y < rows; y++) {
      const row = []; for (let i = 0; i < cols; i++) row.push(lo + Math.random() * (hi - lo));
      row.push(row[0]); // wrap so the texture tiles left-to-right
      row.forEach((v, i) => { const k = (y * (cols + 1) + i) * 4; im.data[k] = im.data[k + 1] = im.data[k + 2] = v; im.data[k + 3] = 255; });
    }
    x.putImageData(im, 0, 0); return n;
  };
  const stretch = (n, alpha, mode, yOff = 0, hgt = H) => {
    ctx.save(); ctx.globalAlpha = alpha; ctx.globalCompositeOperation = mode; ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    const cols = n.width - 1, cw = W / cols;
    ctx.drawImage(n, 0, 0, n.width, n.height, -cw / 2, yOff, W + cw, hgt);
    ctx.restore();
  };
  for (let p = 0; p < PL; p++) {
    const tone = 0.85 + Math.random() * 0.3;
    ctx.fillStyle = `rgb(${92 * tone | 0},${55 * tone | 0},${31 * tone | 0})`;
    ctx.fillRect(0, p * ph, W, ph);
    // broad figure, then progressively finer streaks
    stretch(noiseCanvas(6, 22, 40, 215), 0.55, 'overlay', p * ph, ph);
    stretch(noiseCanvas(10, 70, 0, 255), 0.35, 'soft-light', p * ph, ph);
    stretch(noiseCanvas(16, 180, 0, 255), 0.45, 'overlay', p * ph, ph);
    stretch(noiseCanvas(24, 256, 60, 255), 0.5, 'multiply', p * ph, ph);
  }
  // per-pixel specks + plank seams
  const img = ctx.getImageData(0, 0, W, H), d = img.data;
  for (let y = 0; y < H; y++) {
    const ly = y % ph, seam = ly < 2 || ly > ph - 3 ? 0.3 : ly < 4 || ly > ph - 5 ? 0.7 : 1;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4, n = 1 + (Math.random() - 0.5) * 0.09;
      d[i] *= n * seam; d[i + 1] *= n * seam; d[i + 2] *= n * seam;
    }
  }
  ctx.putImageData(img, 0, 0);
  // roughness: lacquer, slightly rougher in the dark grain
  const r = document.createElement('canvas'); r.width = W; r.height = H;
  const rtx = r.getContext('2d'); rtx.filter = 'grayscale(1) invert(1) contrast(0.5) brightness(0.62)'; rtx.drawImage(c, 0, 0);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  const rough = new THREE.CanvasTexture(r);
  for (const t of [map, rough]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = renderer.capabilities.getMaxAnisotropy(); }
  return { map, rough };
}

function fiberTexture() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const ctx = c.getContext('2d'), img = ctx.createImageData(S, S), d = img.data;
  for (let i = 0; i < S * S; i++) { const v = 128 + (Math.random() - 0.5) * 70; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
  ctx.putImageData(img, 0, 0);
  ctx.globalAlpha = 0.35; ctx.filter = 'blur(1px)'; ctx.drawImage(c, 0, 0); // soften
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3);
  return t;
}

function pulpTexture() {
  const S = 128, c = document.createElement('canvas'); c.width = c.height = S;
  const ctx = c.getContext('2d'), img = ctx.createImageData(S, S), d = img.data;
  for (let i = 0; i < S * S; i++) {
    const n = (Math.random() - 0.5) * 26, y = (i / S) | 0, layer = Math.sin(y * 0.9) * 6;
    d[i * 4] = 226 + n + layer; d[i * 4 + 1] = 214 + n + layer; d[i * 4 + 2] = 190 + n + layer; d[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(8, 1);
  return t;
}

function blankBackTexture() {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 40, S / 2, S / 2, S * 0.7);
  g.addColorStop(0, '#efe4cc'); g.addColorStop(1, '#d9cba9');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  const img = ctx.getImageData(0, 0, S, S), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 16; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  ctx.putImageData(img, 0, 0);
  ctx.strokeStyle = 'rgba(120,80,40,.28)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(S / 2, S / 2, S * 0.36, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = 'rgba(110,72,36,.5)'; ctx.textAlign = 'center';
  ctx.font = 'italic 34px Fraunces, Georgia, serif'; ctx.fillText('Beer Atlas', S / 2, S / 2 + 4);
  ctx.font = '600 13px "Inter Tight", sans-serif'; ctx.fillText('B A C K   N O T   C A P T U R E D', S / 2, S / 2 + 36);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function ringTexture() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const ctx = c.getContext('2d');
  const r0 = S * 0.36;
  for (let i = 0; i < 260; i++) {
    const a = Math.random() * Math.PI * 2, len = rand(0.1, 0.6);
    ctx.strokeStyle = `rgba(255,255,255,${rand(0.05, 0.22)})`; ctx.lineWidth = rand(1, 4);
    ctx.beginPath(); ctx.arc(S / 2, S / 2, r0 + rand(-3, 3), a, a + len); ctx.stroke();
  }
  ctx.filter = 'blur(1.5px)'; ctx.drawImage(c, 0, 0);
  const t = new THREE.CanvasTexture(c); return t;
}

/* ---------------- geometry ---------------- */
function roundShape(r) { const s = new THREE.Shape(); s.absarc(0, 0, r, 0, Math.PI * 2, false); return s; }
function squareShape(size, cr) {
  const h = size / 2, s = new THREE.Shape();
  s.moveTo(-h + cr, -h); s.lineTo(h - cr, -h); s.absarc(h - cr, -h + cr, cr, -Math.PI / 2, 0, false);
  s.lineTo(h, h - cr); s.absarc(h - cr, h - cr, cr, 0, Math.PI / 2, false);
  s.lineTo(-h + cr, h); s.absarc(-h + cr, h - cr, cr, Math.PI / 2, Math.PI, false);
  s.lineTo(-h, -h + cr); s.absarc(-h + cr, -h + cr, cr, Math.PI, Math.PI * 1.5, false);
  return s;
}
const GEO = {};
function geometries(kind) {
  if (GEO[kind]) return GEO[kind];
  const square = kind === 'square';
  const shape = square ? squareShape(SQUARE_S, SQUARE_CR) : roundShape(ROUND_R);
  const size = square ? SQUARE_S : ROUND_R * 2;
  // straight edge: the photo covers the full top, so no thin rim shimmers from afar
  const depth = T;
  const body = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 72 });
  body.rotateX(-Math.PI / 2); body.translate(0, -depth / 2, 0);
  const face = new THREE.ShapeGeometry(shape, 72);
  const uv = face.attributes.uv, pos = face.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / size * 0.985 + 0.5, pos.getY(i) / size * 0.985 + 0.5);
  const top = face.clone(); top.rotateX(-Math.PI / 2); top.translate(0, T / 2, 0);
  const bot = face.clone(); bot.rotateX(Math.PI / 2); bot.rotateY(Math.PI); bot.translate(0, -T / 2, 0);
  return (GEO[kind] = { body, top, bot, size, square, r: square ? SQUARE_S * 0.56 : ROUND_R + 0.05, rb: square ? Math.hypot(SQUARE_S / 2 - SQUARE_CR, SQUARE_S / 2 - SQUARE_CR) + SQUARE_CR + 0.05 : ROUND_R + 0.05 });
}

// How far a coaster reaches from its centre in world direction (nx, nz).
// Round: its radius. Square: depends on rotation, up to the rounded corner.
function reach(b, nx, nz) {
  if (!b.square) return b.r;
  const c = Math.cos(b.a), s = Math.sin(b.a);
  const h = SQUARE_S / 2 + 0.05;
  return (h - SQUARE_CR) * (Math.abs(nx * c - nz * s) + Math.abs(nx * s + nz * c)) + SQUARE_CR;
}

// Which coasters take part in collisions: everything resting or sliding on the
// table, plus a coaster in the last few centimetres of dropping in.
function solid(b) { return (b.mode === 'table' && b.y < 4) || (b.mode === 'drop' && !(b.dropDelay > 0) && b.y < 8); }

// A tilted disc dips by radius*sin(tilt). Keep its lowest edge above the wood.
function floorFor(b, tilt) {
  const t = Math.min(Math.abs(tilt), Math.PI);
  return b.rb * Math.abs(Math.sin(t)) + (T / 2) * Math.abs(Math.cos(t)) + 0.012;
}
const UP = new THREE.Vector3(0, 1, 0), _up = new THREE.Vector3();
function tiltOf(q) { _up.set(0, 1, 0).applyQuaternion(q); return Math.acos(clamp(_up.y, -1, 1)); }

/* ---------------- the table ---------------- */
export class Table {
  constructor(canvas, hooks = {}) {
    this.canvas = canvas;
    this.hooks = hooks;
    this.bodies = [];
    this.byId = new Map();
    this.pointers = new Map();
    this.held = null;
    this.mode = 'table';
    this.camTarget = new THREE.Vector3(0, 0, 0);
    this.camDist = 80; this.camDistGoal = 80;
    this.arena = { w: 40, d: 30 };
    this.awake = 2;
    this.clock = new THREE.Clock();
    this.tiltDevice = { x: 0, y: 0 };
    this.textureLoader = new THREE.TextureLoader();
    this.init();
  }

  init() {
    const renderer = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance', logarithmicDepthBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070504);
    scene.fog = new THREE.Fog(0x070504, 160, 420);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.16;

    const cam = this.camera = new THREE.PerspectiveCamera(FOV, 1, 3, 900);
    scene.add(cam);

    // the table
    const wood = woodTextures(renderer);
    const tile = 64; // cm covered by one texture tile
    const size = 900;
    wood.map.repeat.set(size / tile, size / tile); wood.rough.repeat.copy(wood.map.repeat);
    const tableMat = new THREE.MeshStandardMaterial({ map: wood.map, roughnessMap: wood.rough, roughness: 1, metalness: 0, color: 0xffffff });
    const table = this.tableMesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), tableMat);
    table.rotation.x = -Math.PI / 2; table.receiveShadow = true;
    scene.add(table);

    // old glass rings on the lacquer
    const ringTex = ringTexture();
    this.rings = [];
    for (let i = 0; i < 0; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.MeshBasicMaterial({ map: ringTex, color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; m.rotation.z = Math.random() * 6; m.position.y = 0.01; m.renderOrder = 1;
      scene.add(m); this.rings.push(m);
    }

    // light: warm pendant overhead + soft fill
    const spot = this.spot = new THREE.SpotLight(0xffd6a3, 6.5, 0, 0.62, 0.95, 0);
    spot.position.set(-8, 120, 18);
    spot.castShadow = true;
    spot.shadow.mapSize.set(2048, 2048);
    spot.shadow.camera.near = 60; spot.shadow.camera.far = 200;
    spot.shadow.bias = -0.0004; spot.shadow.normalBias = 0.06;
    scene.add(spot); scene.add(spot.target);
    const hemi = new THREE.HemisphereLight(0xffe2bd, 0x1a0e06, 0.22); scene.add(hemi);
    const rim = new THREE.DirectionalLight(0x9fb7ff, 0.18); rim.position.set(60, 40, -80); scene.add(rim);

    // light that follows the camera when a coaster is held up
    this.keyLight = new THREE.DirectionalLight(0xfff0dc, 0);
    this.keyLight.position.set(-6, 8, 6);
    this.keyTarget = new THREE.Object3D(); this.keyTarget.position.set(0, 0, -30);
    cam.add(this.keyLight); cam.add(this.keyTarget); this.keyLight.target = this.keyTarget;

    // veil that dims the table behind a held coaster
    this.veil = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x080503, transparent: true, opacity: 0, depthWrite: false }));
    this.veil.renderOrder = 10; this.veil.visible = false;
    cam.add(this.veil);

    // shared coaster materials
    this.fiber = fiberTexture();
    this.hiddenMat = new THREE.MeshBasicMaterial({ visible: false });
    this.edgeMat = new THREE.MeshStandardMaterial({ map: pulpTexture(), roughness: 0.92, color: 0xf2e8d4 });
    this.blankBack = blankBackTexture();

    this.raycaster = new THREE.Raycaster();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    this.bindInput();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  /* ---------- layout & camera ---------- */
  computeArena() {
    const n = Math.max(this.bodies.length, 6);
    const aspect = this.width / this.height;
    const ar = clamp(aspect * 1.25, 0.5, 2.4);
    const area = Math.max(n * 205, 1800);
    this.arena.w = Math.sqrt(area * ar) / 2;
    this.arena.d = Math.sqrt(area / ar) / 2;
    const { w, d } = this.arena;
    // spotlight pool sized to the arena
    const reach = Math.hypot(w, d) * 1.05;
    this.spot.angle = clamp(Math.atan(reach / 120), 0.3, 1.0);
    this.spot.shadow.camera.updateProjectionMatrix();
    // rings scattered near the edges
    this.rings.forEach((m, i) => {
      const a = i / this.rings.length * Math.PI * 2 + 0.6;
      m.position.x = Math.cos(a) * (w + 6 + i * 2); m.position.z = Math.sin(a) * (d + 4 + i);
    });
  }

  fitDistance() {
    const { w, d } = this.arena;
    const t = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const aspect = this.width / this.height;
    const distW = (w + 3) / (t * aspect);
    const distD = (d + 4) / t * Math.cos(PHI) * 1.08;
    return clamp(Math.max(distW, distD), 30, 420);
  }

  resize() {
    this.width = window.innerWidth; this.height = window.innerHeight;
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    const before = { ...this.arena };
    this.computeArena();
    this.rescale(before);
    if (this.bodies.length) this.separate(30);
    this.camDistGoal = this.fitDistance();
    if (!this._sized) { this.camDist = this.camDistGoal * 1.35; this._sized = true; }
    this.wake();
  }

  // Push apart any coasters that start out overlapping (old layouts, rotation).
  separate(iters = 80) {
    const list = this.bodies;
    for (let it = 0; it < iters; it++) {
      let any = false;
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const A = list[i], B = list[j];
        const dx = B.x - A.x, dz = B.z - A.z, d = Math.hypot(dx, dz) || 0.01;
        const nx = dx / d, nz = dz / d, o = reach(A, nx, nz) + reach(B, nx, nz) + 0.2 - d;
        if (o > 0) { any = true; A.x -= nx * o / 2; A.z -= nz * o / 2; B.x += nx * o / 2; B.z += nz * o / 2; }
      }
      this.clampAll();
      if (!any) break;
    }
  }

  rescale(from) {
    if (!from?.w || !from?.d) return;
    const kx = this.arena.w / from.w, kz = this.arena.d / from.d;
    if (Math.abs(kx - 1) < 0.02 && Math.abs(kz - 1) < 0.02) return;
    for (const b of this.bodies) { b.x *= kx; b.z *= kz; if (b.goal) { b.goal.x *= kx; b.goal.z *= kz; } }
  }

  updateCamera() {
    const c = this.camera, t = this.camTarget;
    c.position.set(t.x, t.y + this.camDist * Math.cos(PHI), t.z + this.camDist * Math.sin(PHI));
    c.lookAt(t);
    c.updateMatrixWorld();
  }

  wake(sec = 1.5) { this.awake = Math.max(this.awake, sec); }

  /* ---------- coasters ---------- */
  makeBody(data) {
    const g = geometries(data.shape === 'square' ? 'square' : 'round');
    const group = new THREE.Group();
    const frontMat = new THREE.MeshStandardMaterial({ color: 0xd8ccb2, roughness: 0.62, bumpMap: this.fiber, bumpScale: 0.9 });
    const backMat = new THREE.MeshStandardMaterial({ color: 0xd8ccb2, roughness: 0.66, bumpMap: this.fiber, bumpScale: 0.9 });
    const body = new THREE.Mesh(g.body, [this.hiddenMat, this.edgeMat]); body.castShadow = true; body.receiveShadow = true;
    const top = new THREE.Mesh(g.top, frontMat); top.receiveShadow = true; top.castShadow = true;
    const bot = new THREE.Mesh(g.bot, backMat); bot.castShadow = true;
    group.add(body, top, bot);
    const b = {
      id: data.id, data, group, frontMat, backMat, r: g.r, rb: g.rb, square: g.square, I: 0.5 * g.r * g.r,
      x: 0, z: 0, a: 0, vx: 0, vz: 0, w: 0, y: REST_Y, vy: 0,
      tiltX: 0, tiltZ: 0, drag: null, hover: false, mode: 'table',
      heldPos: new THREE.Vector3(), heldQuat: new THREE.Quaternion(), heldVel: new THREE.Vector3(),
    };
    for (const m of [body, top, bot]) m.userData.body = b;
    this.scene.add(group);
    this.loadFaces(b);
    return b;
  }

  loadTex(url) {
    return new Promise(res => {
      if (!url) return res(null);
      this.textureLoader.load(url, t => {
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
        res(t);
      }, undefined, () => res(null));
    });
  }

  async loadFaces(b) {
    const [f, k] = await Promise.all([this.loadTex(b.data.frontUrl), this.loadTex(b.data.backUrl)]);
    for (const [mat, tex] of [[b.frontMat, f], [b.backMat, k || this.blankBack]]) {
      if (mat.map && mat.map !== this.blankBack) mat.map.dispose();
      mat.map = tex; mat.color.set(tex ? 0xffffff : 0xd8ccb2); mat.needsUpdate = true;
    }
    this.wake();
  }

  setCoasters(list, layout = {}, { intro = false } = {}) {
    for (const b of this.bodies) this.disposeBody(b);
    this.bodies = []; this.byId.clear();
    for (const d of list) { const b = this.makeBody(d); this.bodies.push(b); this.byId.set(d.id, b); }
    this.computeArena();
    this.camDistGoal = this.fitDistance();
    const pos = layout.pos || layout;
    const missing = this.bodies.filter(b => !Array.isArray(pos[b.id]));
    for (const b of this.bodies) {
      const l = pos[b.id];
      if (Array.isArray(l)) { b.x = l[0]; b.z = l[1]; b.a = l[2]; }
    }
    if (layout.arena) this.rescale(layout.arena);
    this.placeScattered(missing, true);
    this.clampAll();
    this.separate();
    if (intro) {
      const order = [...this.bodies].sort(() => Math.random() - 0.5);
      order.forEach((b, i) => this.dropIn(b, 260 + i * 85, 34 + Math.random() * 20));
    }
    this.wake(3);
  }

  placeScattered(list, instant) {
    const { w, d } = this.arena;
    for (const b of list) {
      let best = null, bestScore = -Infinity;
      for (let t = 0; t < 40; t++) {
        const x = rand(-w + b.r, w - b.r), z = rand(-d + b.r, d - b.r);
        let min = 1e9;
        for (const o of this.bodies) if (o !== b && (o.placed || !list.includes(o))) min = Math.min(min, Math.hypot(o.x - x, o.z - z) - o.r - b.r);
        if (min > bestScore) { bestScore = min; best = [x, z]; }
        if (min > 3) break;
      }
      b.placed = true;
      if (instant) { b.x = best[0]; b.z = best[1]; b.a = rand(-Math.PI, Math.PI); }
      else b.goal = { x: best[0], z: best[1], a: b.a + rand(-1.5, 1.5) };
    }
    for (const b of list) delete b.placed;
  }

  dropIn(b, delayMs, height = 40) {
    b.mode = 'drop'; b.y = height; b.vy = 0; b.dropDelay = delayMs / 1000;
    b.tumble = { ax: rand(-1, 1), az: rand(-1, 1), amt: rand(0.6, 1.4) };
    b.group.visible = false;
    this.wake(3);
  }

  addCoaster(data, { drop = true } = {}) {
    const b = this.makeBody(data);
    this.bodies.push(b); this.byId.set(data.id, b);
    const before = { ...this.arena };
    this.computeArena(); this.rescale(before);
    // land on a clear patch of table as close as possible to the middle of the view
    const spot = this.freeSpot(b, this.camTarget.x, this.camTarget.z);
    b.x = spot[0]; b.z = spot[1];
    b.a = rand(-0.5, 0.5);
    if (drop) this.dropIn(b, 350, 46);
    this.camDistGoal = this.fitDistance();
    return b;
  }

  freeSpot(b, cx, cz) {
    const { w, d } = this.arena, gap = 0.6;
    let best = null, bestRoom = -Infinity;
    const clear = (x, z) => {
      if (!(x > -w + b.rb && x < w - b.rb && z > -d + b.rb && z < d - b.rb)) return false;
      let room = Infinity;
      for (const o of this.bodies) if (o !== b) room = Math.min(room, Math.hypot(o.x - x, o.z - z) - o.rb - b.rb);
      if (room > bestRoom) { bestRoom = room; best = [x, z]; }
      return room >= gap;
    };
    for (let r = 0; r < Math.max(w, d) * 2; r += 1.5) {
      const steps = Math.max(1, Math.round(r * 1.2)), off = Math.random() * Math.PI * 2;
      for (let i = 0; i < steps; i++) {
        const th = off + i / steps * Math.PI * 2, x = cx + Math.cos(th) * r, z = cz + Math.sin(th) * r;
        if (clear(x, z)) return [x, z];
      }
    }
    return best || [clamp(cx, -w + b.r, w - b.r), clamp(cz, -d + b.r, d - b.r)];
  }

  updateCoaster(data) {
    const b = this.byId.get(data.id); if (!b) return;
    const shapeChanged = (b.data.shape === 'square') !== (data.shape === 'square');
    if (shapeChanged) {
      const keep = { x: b.x, z: b.z, a: b.a, mode: b.mode };
      const wasHeld = this.held === b;
      this.disposeBody(b);
      const nb = this.makeBody(data); Object.assign(nb, keep);
      this.bodies[this.bodies.indexOf(b)] = nb; this.byId.set(data.id, nb);
      if (wasHeld) { this.held = nb; nb.mode = 'held'; nb.heldPos.copy(b.heldPos); nb.heldQuat.copy(b.heldQuat); nb.flip = b.flip; nb.flipGoal = b.flipGoal; nb.turnX = 0; nb.flipVel = 0; }
    } else {
      const changedPhotos = b.data.frontUrl !== data.frontUrl || b.data.backUrl !== data.backUrl;
      b.data = data;
      if (changedPhotos) this.loadFaces(b);
    }
    this.wake();
  }

  removeCoaster(id) {
    const b = this.byId.get(id); if (!b) return;
    if (this.held === b) this.putDown(true);
    this.disposeBody(b);
    this.bodies.splice(this.bodies.indexOf(b), 1); this.byId.delete(id);
    this.computeArena();
    this.wake();
  }

  disposeBody(b) {
    this.scene.remove(b.group);
    for (const m of [b.frontMat, b.backMat]) { if (m.map && m.map !== this.blankBack) m.map.dispose(); m.dispose(); }
  }

  layout() {
    const pos = {};
    for (const b of this.bodies) pos[b.id] = [+b.x.toFixed(2), +b.z.toFixed(2), +b.a.toFixed(3)];
    return { arena: { w: this.arena.w, d: this.arena.d }, pos };
  }

  arrange(kind) {
    if (this.held) this.putDown();
    const list = [...this.bodies];
    const { w, d } = this.arena;
    if (kind === 'scatter') {
      this.placeScattered(list, false);
      for (const b of list) { b.goal.delay = Math.random() * 0.25; }
    } else if (kind === 'grid') {
      list.sort((a, b) => (a.data.date || '9').localeCompare(b.data.date || '9'));
      const cols = Math.max(1, Math.round(Math.sqrt(list.length * (w / d))));
      const rows = Math.ceil(list.length / cols);
      const sx = Math.min(SPACING, (w * 2 - 4) / cols), sz = Math.min(SPACING, (d * 2 - 4) / rows);
      list.forEach((b, i) => {
        const cx = i % cols, cz = (i / cols) | 0;
        b.goal = { x: (cx - (cols - 1) / 2) * sx, z: (cz - (rows - 1) / 2) * sz, a: 0, delay: i * 0.035 };
      });
    } else if (kind === 'spiral') {
      list.sort((a, b) => (a.data.date || '9').localeCompare(b.data.date || '9'));
      const golden = Math.PI * (3 - Math.sqrt(5));
      const scale = Math.min(w, d) / Math.sqrt(list.length + 1) * 0.98;
      list.forEach((b, i) => {
        const r = Math.sqrt(i + 0.6) * Math.max(scale, 6.2), th = i * golden;
        b.goal = { x: Math.cos(th) * r * (w / Math.min(w, d)) * 0.9, z: Math.sin(th) * r, a: th + Math.PI / 2, delay: i * 0.04 };
      });
    }
    // untangle the target spots first so nothing lands on anything
    const saved = list.map(b => [b.x, b.z, b.a]);
    list.forEach(b => { if (b.goal) { b.x = b.goal.x; b.z = b.goal.z; b.a = b.goal.a; } });
    this.separate(150);
    list.forEach((b, i) => { if (b.goal) { b.goal.x = b.x; b.goal.z = b.z; } [b.x, b.z, b.a] = saved[i]; });
    // every coaster gets its own flight lane; all lift together, slide, then set down together
    list.forEach((b, i) => { if (b.goal) { b.goal.h = 1.3 + i * 0.4; b.goal.delay = 0; } });
    for (const b of list) if (b.goal) { b.goal.t = 0; b.mode = 'goal'; b.goal.from = { x: b.x, z: b.z, a: b.a }; let da = b.goal.a - b.a; da = Math.atan2(Math.sin(da), Math.cos(da)); b.goal.a = b.a + da; }
    this.camTarget.set(0, 0, 0);
    this.camDistGoal = this.fitDistance();
    this.wake(3);
  }

  clampAll() {
    const { w, d } = this.arena;
    for (const b of this.bodies) { b.x = clamp(b.x, -w + b.r * 0.6, w - b.r * 0.6); b.z = clamp(b.z, -d + b.r * 0.6, d - b.r * 0.6); }
  }

  focusOn(id) {
    const b = this.byId.get(id); if (!b) return;
    this.camTarget.set(b.x, 0, b.z);
  }

  /* ---------- picking up ---------- */
  ordered() { return [...this.bodies].sort((a, b) => (a.data.date || '').localeCompare(b.data.date || '') || String(a.data.createdAt || '').localeCompare(String(b.data.createdAt || ''))); }

  pickUp(id) {
    const b = this.byId.get(id); if (!b) return;
    if (this.held && this.held !== b) this.release(this.held);
    if (b.drag) b.drag = null;
    this.held = b; this.mode = 'held';
    b.mode = 'held';
    b.heldPos.set(b.x, b.y, b.z);
    b.heldQuat.copy(b.group.quaternion);
    b.heldVel.set(0, 0, 0);
    b.flip = 0; b.flipGoal = 0; b.flipVel = 0; b.turnX = 0; b.turnXVel = 0; b.liftT = 0;
    this.veil.visible = true;
    this.hooks.onPick?.(b.data);
    this.hooks.sound?.('lift');
    this.wake(2);
  }

  release(b) {
    b.mode = 'return'; b.retT = 0;
  }

  putDown(silent) {
    const b = this.held; if (!b) return;
    this.release(b);
    this.held = null; this.mode = 'table';
    if (!silent) this.hooks.onPutDown?.();
    this.wake(2);
  }

  step(delta) {
    const order = this.ordered();
    if (!this.held) return;
    const i = order.indexOf(this.held);
    const next = order[(i + delta + order.length) % order.length];
    if (next && next !== this.held) { this.pickUp(next.id); this.hooks.sound?.('flip'); }
  }

  flipHeld() {
    const b = this.held; if (!b) return;
    b.flipGoal = (Math.round(b.flipGoal / Math.PI) + 1) * Math.PI;
    this.hooks.sound?.('flip');
    this.wake(2);
  }

  heldSide() {
    const b = this.held; if (!b) return 'front';
    return Math.abs(Math.round(b.flipGoal / Math.PI)) % 2 ? 'back' : 'front';
  }

  displayPose(b, outPos, outQuat) {
    const cam = this.camera;
    const f = this.frame || { x0: 0, y0: 70, x1: this.width, y1: this.height * 0.55 };
    const t = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const size = b.r * 2 * 0.98;
    const cx = (f.x0 + f.x1) / 2, cy = (f.y0 + f.y1) / 2;
    const avail = Math.max(80, Math.min(f.x1 - f.x0, f.y1 - f.y0) * 0.9);
    const ndcX = cx / this.width * 2 - 1, ndcY = -(cy / this.height * 2 - 1);
    const frac = avail / this.height;
    // frac: fraction of viewport height the coaster should span
    const dist = size / (frac * 2 * t);
    const v = new THREE.Vector3(ndcX, ndcY, 0.5).unproject(cam).sub(cam.position).normalize();
    outPos.copy(cam.position).addScaledVector(v, dist);
    // orient: face toward the camera, image-up = camera-up
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
    const toCam = v.clone().negate();
    const r2 = new THREE.Vector3().crossVectors(up, toCam).normalize();
    const u2 = new THREE.Vector3().crossVectors(toCam, r2).normalize();
    const m = new THREE.Matrix4().makeBasis(r2, toCam, u2.negate());
    outQuat.setFromRotationMatrix(m);
    return dist;
  }

  /* ---------- input ---------- */
  ndc(e) { return new THREE.Vector2(e.clientX / this.width * 2 - 1, -(e.clientY / this.height) * 2 + 1); }
  hitBody(e) {
    this.raycaster.setFromCamera(this.ndc(e), this.camera);
    const meshes = []; for (const b of this.bodies) if (b.group.visible && b.mode !== 'held') meshes.push(...b.group.children);
    const hit = this.raycaster.intersectObjects(meshes, false)[0];
    return hit ? { body: hit.object.userData.body, point: hit.point } : null;
  }
  floorPoint(e, y = 0) {
    this.raycaster.setFromCamera(this.ndc(e), this.camera);
    this.plane.constant = -y;
    const p = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.plane, p) ? p : null;
  }

  bindInput() {
    const c = this.canvas;
    c.addEventListener('pointerdown', e => this.onDown(e));
    c.addEventListener('pointermove', e => this.onMove(e));
    c.addEventListener('pointerup', e => this.onUp(e));
    c.addEventListener('pointercancel', e => this.onUp(e, true));
    c.addEventListener('pointerleave', () => { if (this.hovered) { this.hovered.hover = false; this.hovered = null; this.canvas.className = ''; this.wake(); } });
    c.addEventListener('wheel', e => {
      e.preventDefault();
      if (this.held) { this.held.flipGoal += Math.sign(e.deltaY) * Math.PI; this.hooks.sound?.('flip'); this.wake(); return; }
      this.camDistGoal = clamp(this.camDistGoal * Math.exp(e.deltaY * 0.0012), 22, this.fitDistance() * 1.5);
      this.wake();
    }, { passive: false });
    c.addEventListener('contextmenu', e => e.preventDefault());
  }

  onDown(e) {
    this.hooks.onInteract?.();
    try { this.canvas.setPointerCapture(e.pointerId); } catch {}
    const p = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), lx: e.clientX, ly: e.clientY, lt: performance.now() };
    this.pointers.set(e.pointerId, p);
    this.wake(2);

    if (this.held) {
      if (this.pointers.size === 1) { this.turn = { p, vx: 0, vy: 0 }; this.held.turning = true; }
      return;
    }

    if (this.pointers.size === 2) {
      // second finger: stop any drag, start pinch
      for (const b of this.bodies) if (b.drag) b.drag = null;
      this.pan = null;
      const [a, b] = [...this.pointers.values()];
      this.pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y), dist0: this.camDistGoal };
      return;
    }
    if (this.pointers.size > 2) return;

    const hit = this.hitBody(e);
    if (hit) {
      const b = hit.body;
      if (b.mode === 'goal' || b.mode === 'drop' || b.mode === 'return') b.mode = 'table';
      const lx = hit.point.x - b.x, lz = hit.point.z - b.z;
      // into body-local coordinates
      const c = Math.cos(b.a), s = Math.sin(b.a);
      b.drag = { pointer: p.id, lx: lx * c - lz * s, lz: lx * s + lz * c, target: this.floorPoint(e, REST_Y) || new THREE.Vector3(b.x, 0, b.z) };
      b.drag.target.x = hit.point.x; b.drag.target.z = hit.point.z;
      this.dragging = b;
      this.canvas.className = 'grabbing';
      this.hooks.sound?.('pick');
      buzz(6);
    } else {
      const fp = this.floorPoint(e);
      this.pan = fp ? { grab: fp, p, vx: 0, vz: 0 } : null;
      this.canvas.className = 'grabbing';
    }
  }

  onMove(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) {
      // hover (mouse only)
      if (e.pointerType === 'mouse' && !this.held) {
        const hit = this.hitBody(e);
        const b = hit?.body || null;
        if (b !== this.hovered) {
          if (this.hovered) this.hovered.hover = false;
          this.hovered = b; if (b) b.hover = true;
          this.canvas.className = b ? 'grab' : '';
          this.wake();
        }
      }
      return;
    }
    const now = performance.now();
    const dtp = Math.max(1, now - p.lt);
    const mx = e.clientX - p.lx, my = e.clientY - p.ly;
    p.vx = mx / dtp; p.vy = my / dtp;
    p.lx = p.x = e.clientX; p.ly = p.y = e.clientY; p.lt = now;
    this.wake(1);

    if (this.held && this.turn && this.turn.p === p) {
      const b = this.held;
      b.flip += mx * 0.011; b.flipGoal = b.flip;
      b.turnX = clamp(b.turnX + my * 0.008, -1.1, 1.1);
      this.turn.vx = p.vx; this.turn.vy = p.vy;
      return;
    }

    if (this.pinch && this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      this.camDistGoal = clamp(this.pinch.dist0 * this.pinch.d0 / Math.max(d, 10), 22, this.fitDistance() * 1.5);
      this.camDist = this.camDistGoal;
      return;
    }

    const b = this.dragging;
    if (b && b.drag && b.drag.pointer === p.id) {
      const fp = this.floorPoint(e, REST_Y);
      if (fp) b.drag.target.copy(fp);
      return;
    }
    if (this.pan && this.pan.p === p) {
      this.updateCamera();
      const fp = this.floorPoint(e);
      if (fp) {
        const dx = fp.x - this.pan.grab.x, dz = fp.z - this.pan.grab.z;
        this.camTarget.x -= dx; this.camTarget.z -= dz;
        this.pan.vx = -dx / (dtp / 1000); this.pan.vz = -dz / (dtp / 1000);
        this.clampCam();
      }
    }
  }

  onUp(e, cancelled) {
    const p = this.pointers.get(e.pointerId);
    this.pointers.delete(e.pointerId);
    if (!p) return;
    const moved = Math.hypot(e.clientX - p.sx, e.clientY - p.sy);
    const quick = performance.now() - p.t < 320;
    const isTap = !cancelled && moved < 9 && quick;

    if (this.held) {
      if (this.turn && this.turn.p === p) {
        const b = this.held;
        b.turning = false;
        if (isTap) {
          // tap on empty space puts it down; tap on the coaster flips it
          const onCoaster = this.hitHeld(e);
          if (onCoaster) this.flipHeld(); else this.putDown();
        } else {
          const vel = (this.turn.vx || 0) * 0.011 * 1000; // rad/s
          const projected = b.flip + vel * 0.12;
          b.flipGoal = Math.round(projected / Math.PI) * Math.PI;
          if (Math.abs(b.flipGoal - b.flip) > 0.3) this.hooks.sound?.('flip');
        }
        this.turn = null;
      }
      this.wake(2);
      return;
    }

    if (this.pinch && this.pointers.size < 2) { this.pinch = null; this.pan = null; return; }

    const b = this.dragging;
    if (b && b.drag && b.drag.pointer === p.id) {
      b.drag = null; this.dragging = null;
      this.canvas.className = b.hover ? 'grab' : '';
      if (isTap) { this.pickUp(b.id); return; }
      // cap the flick
      const sp = Math.hypot(b.vx, b.vz);
      if (sp > 260) { b.vx *= 260 / sp; b.vz *= 260 / sp; }
      b.landing = true;
      this.wake(3);
      return;
    }
    if (this.pan && this.pan.p === p) {
      this.panVel = { x: clamp(this.pan.vx, -300, 300), z: clamp(this.pan.vz, -300, 300) };
      if (isTap) { this.panVel = null; this.recenter = true; this.camDistGoal = this.fitDistance(); }
      this.pan = null; this.canvas.className = '';
    }
  }

  hitHeld(e) {
    if (!this.held) return false;
    this.raycaster.setFromCamera(this.ndc(e), this.camera);
    return this.raycaster.intersectObjects(this.held.group.children, false).length > 0;
  }

  clampCam() {
    const { w, d } = this.arena;
    this.camTarget.x = clamp(this.camTarget.x, -w, w);
    this.camTarget.z = clamp(this.camTarget.z, -d, d);
  }

  setFrame(f) { this.frame = f; this.wake(0.5); }

  setDeviceTilt(x, y) { this.tiltDevice.x = x; this.tiltDevice.y = y; if (this.held) this.wake(0.3); }

  /* ---------- simulation ---------- */
  physics(dt) {
    const bodies = this.bodies;
    const K = 520, C = 2 * Math.sqrt(K) * 0.9;
    const { w, d } = this.arena;
    let moving = false;
    let slideEnergy = 0;

    for (const b of bodies) {
      if (b.mode === 'drop') {
        if (b.dropDelay > 0) { b.dropDelay -= dt; moving = true; continue; }
        b.group.visible = true;
        b.vy -= 320 * dt; b.y += b.vy * dt;
        if (b.y <= REST_Y) {
          const impact = -b.vy;
          b.y = REST_Y;
          if (impact > 40) { b.vy = impact * 0.22; this.hooks.sound?.('land', clamp(impact / 120, 0.2, 1)); if (!b.droppedOnce) { buzz(10); b.droppedOnce = true; } }
          else { b.vy = 0; b.mode = 'table'; b.tumble = null; }
        }
        moving = true;
        continue;
      }
      if (b.mode === 'goal') {
        const g = b.goal;
        if (g.delay > 0) { g.delay -= dt; moving = true; continue; }
        g.t = Math.min(1, g.t + dt / 1.1);
        const ss = (a, c, x) => { const k = clamp((x - a) / (c - a), 0, 1); return k * k * (3 - 2 * k); };
        const p = clamp((g.t - 0.18) / 0.64, 0, 1), e = p < 0.5 ? 4 * p ** 3 : 1 - Math.pow(-2 * p + 2, 3) / 2;
        b.x = g.from.x + (g.x - g.from.x) * e; b.z = g.from.z + (g.z - g.from.z) * e; b.a = g.from.a + (g.a - g.from.a) * e;
        b.y = REST_Y + (g.h || 1.8) * Math.min(ss(0, 0.18, g.t), 1 - ss(0.82, 1, g.t));
        if (g.t >= 1) { b.mode = 'table'; b.goal = null; b.vx = b.vz = b.w = 0; b.y = REST_Y; this.hooks.sound?.('land', 0.25); }
        moving = true;
        continue;
      }
      if (b.mode !== 'table') continue;

      if (b.drag) {
        const c = Math.cos(b.a), s = Math.sin(b.a);
        const rx = b.drag.lx * c + b.drag.lz * s, rz = -b.drag.lx * s + b.drag.lz * c;
        const gx = b.x + rx, gz = b.z + rz;
        const pvx = b.vx + b.w * rz, pvz = b.vz - b.w * rx;
        const Fx = K * (b.drag.target.x - gx) - C * pvx;
        const Fz = K * (b.drag.target.z - gz) - C * pvz;
        b.vx += Fx * dt; b.vz += Fz * dt;
        b.w += (rz * Fx - rx * Fz) / b.I * dt * 0.55;
        b.w *= Math.exp(-5 * dt);
        moving = true;
      } else {
        const sp = Math.hypot(b.vx, b.vz);
        if (sp > 0) {
          const ns = Math.max(0, sp * Math.exp(-1.7 * dt) - 9 * dt);
          b.vx *= ns / sp; b.vz *= ns / sp;
          slideEnergy = Math.max(slideEnergy, ns);
        }
        b.w = Math.sign(b.w) * Math.max(0, Math.abs(b.w) * Math.exp(-2.4 * dt) - 0.6 * dt);
      }
      b.x += b.vx * dt; b.z += b.vz * dt; b.a += b.w * dt;

      // walls (soft, bouncy)
      const m = b.r * 0.6;
      if (b.x < -w + m) { b.x = -w + m; b.vx = Math.abs(b.vx) * 0.35; }
      if (b.x > w - m) { b.x = w - m; b.vx = -Math.abs(b.vx) * 0.35; }
      if (b.z < -d + m) { b.z = -d + m; b.vz = Math.abs(b.vz) * 0.35; }
      if (b.z > d - m) { b.z = d - m; b.vz = -Math.abs(b.vz) * 0.35; }

      // height & tilt
      const goalY = b.drag ? LIFT_Y : b.hover ? REST_Y + 0.35 : REST_Y;
      const ky = 260, cy = 2 * Math.sqrt(ky) * 0.55;
      b.vy += (ky * (goalY - b.y) - cy * b.vy) * dt; b.y += b.vy * dt;
      if (b.y < REST_Y) {
        if (b.landing && b.vy < -6) { this.hooks.sound?.('land', clamp(-b.vy / 40, 0.15, 0.7)); }
        b.landing = false;
        b.y = REST_Y; b.vy = 0;
      }
      const tgx = b.drag ? clamp(b.vz * 0.004, -0.3, 0.3) : 0;
      const tgz = b.drag ? clamp(-b.vx * 0.004, -0.3, 0.3) : 0;
      const tr = b.drag ? 10 : 22;
      b.tiltX = damp(b.tiltX, tgx, tr, dt); b.tiltZ = damp(b.tiltZ, tgz, tr, dt);
      const fl = floorFor(b, Math.hypot(b.tiltX, b.tiltZ));
      if (b.y < fl) { b.y = fl; if (b.vy < 0 && fl > REST_Y + 0.02) b.vy = 0; }

      if (Math.hypot(b.vx, b.vz) > 0.05 || Math.abs(b.w) > 0.01 || Math.abs(b.y - goalY) > 0.01 || Math.abs(b.vy) > 0.05) moving = true;
    }

    // collisions (only bodies near the table surface). A few relaxation passes
    // so a crowded pile settles without coasters sinking into each other.
    for (let pass = 0; pass < 8; pass++) {
      for (let i = 0; i < bodies.length; i++) {
        const A = bodies[i]; if (!solid(A)) continue;
        for (let j = i + 1; j < bodies.length; j++) {
          const B = bodies[j]; if (!solid(B)) continue;
          const dx = B.x - A.x, dz = B.z - A.z, rb = A.rb + B.rb;
          const d2 = dx * dx + dz * dz;
          if (d2 >= rb * rb) continue;
          const dist = Math.sqrt(d2) || 0.001, nx = d2 ? dx / dist : 1, nz = d2 ? dz / dist : 0;
          const overlap = reach(A, nx, nz) + reach(B, nx, nz) - dist;
          if (overlap <= 0) continue;
          const mA = A.drag || A.mode === 'drop' ? 8 : 1, mB = B.drag || B.mode === 'drop' ? 8 : 1, imA = 1 / mA, imB = 1 / mB, sum = imA + imB;
          const k = pass === 7 ? 1 : 0.85;
          A.x -= nx * overlap * k * imA / sum; A.z -= nz * overlap * k * imA / sum;
          B.x += nx * overlap * k * imB / sum; B.z += nz * overlap * k * imB / sum;
          moving = true;
          if (pass) continue;
          const rvx = B.vx - A.vx, rvz = B.vz - A.vz;
          const vn = rvx * nx + rvz * nz;
          if (vn < 0) {
            const jn = -(1 + 0.45) * vn / sum;
            A.vx -= jn * nx * imA; A.vz -= jn * nz * imA;
            B.vx += jn * nx * imB; B.vz += jn * nz * imB;
            // glancing blows set them spinning
            const tx = -nz, tz = nx, vt = rvx * tx + rvz * tz;
            A.w += vt * 0.012 * imA; B.w -= vt * 0.012 * imB;
            if (jn > 18) this.hooks.sound?.('clack', clamp(jn / 160, 0.08, 0.9));
          }
        }
      }
    }
    this.hooks.slide?.(slideEnergy);
    return moving;
  }

  animateHeld(dt) {
    let moving = false;
    const target = new THREE.Vector3(), q = new THREE.Quaternion();
    for (const b of this.bodies) {
      if (b.mode === 'held') {
        this.displayPose(b, target, q);
        // turn state: springs toward the nearest face unless a finger is on it
        if (!b.turning) {
          const kf = 70, cf = 2 * Math.sqrt(kf) * 0.62;
          b.flipVel += (kf * (b.flipGoal - b.flip) - cf * b.flipVel) * dt; b.flip += b.flipVel * dt;
          b.turnX = damp(b.turnX, 0, 6, dt);
        }
        b.liftT = Math.min(1, (b.liftT || 0) + dt);
        const idle = performance.now() / 1000;
        const bob = Math.sin(idle * 1.3) * 0.04;
        const qTurn = new THREE.Quaternion().setFromEuler(new THREE.Euler(b.turnX + this.tiltDevice.y * 0.25 + Math.sin(idle * 0.9) * 0.025, 0, b.flip + this.tiltDevice.x * 0.25, 'XYZ'));
        q.multiply(qTurn);
        // arc: rise off the table before coming to the hand
        const k = 90, c = 2 * Math.sqrt(k) * 0.78;
        const goal = target.clone(); goal.y += bob;
        if (b.liftT < 0.18) goal.lerp(new THREE.Vector3(b.x, 14, b.z), 0.7);
        b.heldVel.addScaledVector(goal.sub(b.heldPos), k * dt).multiplyScalar(Math.max(0, 1 - c * dt / 1));
        b.heldPos.addScaledVector(b.heldVel, dt);
        b.heldQuat.slerp(q, 1 - Math.exp(-9 * dt));
        b.heldPos.y = Math.max(b.heldPos.y, floorFor(b, tiltOf(b.heldQuat)));
        b.group.position.copy(b.heldPos); b.group.quaternion.copy(b.heldQuat);
        moving = true;
      } else if (b.mode === 'return') {
        b.retT = Math.min(1, b.retT + dt / 0.7);
        const goal = new THREE.Vector3(b.x, REST_Y, b.z);
        const qGoal = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.a);
        const e = 1 - Math.pow(1 - b.retT, 3);
        const arc = Math.sin(b.retT * Math.PI) * 6;
        b.heldPos.lerp(goal, Math.min(1, e * 0.35 + dt * 6)); b.heldPos.y = Math.max(b.heldPos.y, goal.y + arc * (1 - b.retT));
        b.heldQuat.slerp(qGoal, 1 - Math.exp(-10 * dt));
        b.heldPos.y = Math.max(b.heldPos.y, floorFor(b, tiltOf(b.heldQuat)) + (1 - b.retT) * 1.5);
        b.group.position.copy(b.heldPos); b.group.quaternion.copy(b.heldQuat);
        if (b.retT >= 1 && b.heldPos.distanceTo(goal) < 0.2 && tiltOf(b.heldQuat) < 0.03) {
          b.mode = 'table'; b.y = REST_Y; b.vy = -12; b.landing = true; b.vx = b.vz = b.w = 0;
          this.hooks.sound?.('land', 0.35);
        }
        moving = true;
      }
    }
    // veil & key light
    const want = this.held ? 1 : 0;
    this.veilAmt = damp(this.veilAmt || 0, want, 6, dt);
    this.veil.material.opacity = this.veilAmt * 0.72;
    this.veil.visible = this.veilAmt > 0.005;
    this.keyLight.intensity = this.veilAmt * 2.4;
    if (this.held) {
      const dist = this.displayPose(this.held, target, q);
      this.veil.position.set(0, 0, -(dist + 9));
      const h = 2 * (dist + 9) * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * 1.2;
      this.veil.scale.set(h * this.camera.aspect + 10, h + 10, 1);
    }
    if (Math.abs(this.veilAmt - want) > 0.004) moving = true;
    return moving;
  }

  syncMeshes() {
    const yAxis = new THREE.Vector3(0, 1, 0);
    const qYaw = new THREE.Quaternion(), qTilt = new THREE.Quaternion(), e = new THREE.Euler();
    for (const b of this.bodies) {
      if (b.mode === 'held' || b.mode === 'return') continue;
      b.group.position.set(b.x, b.y, b.z);
      qYaw.setFromAxisAngle(yAxis, b.a);
      if (b.mode === 'drop' && b.tumble) {
        const h = clamp((b.y - REST_Y) / 30, 0, 1) * b.tumble.amt;
        e.set(b.tumble.ax * h, 0, b.tumble.az * h);
      } else e.set(b.tiltX, 0, b.tiltZ);
      qTilt.setFromEuler(e);
      b.group.quaternion.copy(qTilt).multiply(qYaw);
      b.group.position.y = Math.max(b.y, floorFor(b, tiltOf(b.group.quaternion)));
    }
  }

  loop() {
    requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 1 / 30);
    // camera easing + pan inertia
    if (this.panVel && !this.pan) {
      this.camTarget.x += this.panVel.x * dt; this.camTarget.z += this.panVel.z * dt;
      this.panVel.x *= Math.exp(-5 * dt); this.panVel.z *= Math.exp(-5 * dt);
      this.clampCam();
      if (Math.hypot(this.panVel.x, this.panVel.z) < 0.5) this.panVel = null; else this.wake(0.2);
    }
    if (this.recenter) {
      this.camTarget.x = damp(this.camTarget.x, 0, 5, dt); this.camTarget.z = damp(this.camTarget.z, 0, 5, dt);
      if (Math.hypot(this.camTarget.x, this.camTarget.z) < 0.05 || this.pan || this.pointers.size) this.recenter = false; else this.wake(0.2);
    }
    const prevDist = this.camDist;
    this.camDist = damp(this.camDist, this.camDistGoal, this.held ? 3 : 4, dt);
    if (Math.abs(prevDist - this.camDist) > 0.01) this.wake(0.2);
    if (this.awake <= 0) return;
    this.awake -= dt;
    this.updateCamera();
    // spot follows the table centre, not the camera
    this.spot.target.position.set(0, 0, 0);
    const sub = 3;
    let moving = false;
    for (let i = 0; i < sub; i++) moving = this.physics(dt / sub) || moving;
    moving = this.animateHeld(dt) || moving;
    this.syncMeshes();
    if (moving || this.pointers.size) this.wake(0.4);
    else if (!this._saveQueued) { this._saveQueued = true; setTimeout(() => { this._saveQueued = false; this.hooks.onSettle?.(this.layout()); }, 400); }
    this.renderer.render(this.scene, this.camera);
    if (!this.firstFrame) { this.firstFrame = true; this.hooks.onFirstFrame?.(); }
  }
}
