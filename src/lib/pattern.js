// Patroonplaat: een geprinte plaat met reliëf uit een hoogtekaart (wit = hoog), die in een
// uitsparing van de siliconen mal ligt. Het reliëf komt zo op het holtevlak van het gipsdeel
// (wit = diepst in het gips = hoogst op de klei).

// PNG/JPG -> hoogtekaart {w, h, v: Float32Array 0..1}; met transparantie telt de dekking mee
export async function loadHeightmap(file) {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, 1024 / Math.max(bmp.width, bmp.height));
  const w = Math.max(2, Math.round(bmp.width * s)), h = Math.max(2, Math.round(bmp.height * s));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.drawImage(bmp, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  const v = new Float32Array(w * h);
  let alpha = false;
  for (let i = 0; i < w * h; i++) if (d[4 * i + 3] < 250) { alpha = true; break; }
  for (let i = 0; i < w * h; i++) {
    const lum = (0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2]) / 255;
    v[i] = alpha ? (d[4 * i + 3] / 255) * lum : lum;
  }
  return { w, h, v, name: file.name, preview: c.toDataURL('image/png') };
}

// hoogte 0..1 op beeldcoördinaten (u, v), v = 0 onderaan het beeld; herhaalt (wrap) of klemt
export function sampler(hm, wrap) {
  return (u, v) => {
    if (wrap) { u %= 1; v %= 1; if (u < 0) u += 1; if (v < 0) v += 1; }
    else { u = Math.min(1, Math.max(0, u)); v = Math.min(1, Math.max(0, v)); }
    const fx = u * hm.w - 0.5, fy = (1 - v) * hm.h - 0.5; // beeldrij 0 = bovenaan
    const x0 = Math.floor(fx), y0 = Math.floor(fy), ax = fx - x0, ay = fy - y0;
    const at = (i, j) => wrap
      ? hm.v[((j % hm.h + hm.h) % hm.h) * hm.w + ((i % hm.w + hm.w) % hm.w)]
      : hm.v[Math.min(hm.h - 1, Math.max(0, j)) * hm.w + Math.min(hm.w - 1, Math.max(0, i))];
    return (at(x0, y0) * (1 - ax) + at(x0 + 1, y0) * ax) * (1 - ay) + (at(x0, y0 + 1) * (1 - ax) + at(x0 + 1, y0 + 1) * ax) * ay;
  };
}

// gesloten mesh: plaat W x D (mm), onderkant z = 0, vlak op z = base, reliëf tot base + depth.
// Plaat gecentreerd rond (0, 0). Geeft {vertices, triangles, normals}.
// rDir/upDir: beeldassen (rechts/boven op de klei) in het vlak van de plaat; fit: beeld precies over de plaat, anders herhalen met tegelbreedte tileW
export function patternPlate(W, D, hm, { base = 3, depth = 1.5, tileW = 40, res, undercut = 0, rDir = [1, 0], upDir = [0, 1], fit = true } = {}) {
  const r = res || Math.max(0.25, Math.sqrt((W * D) / 200000));
  const nx = Math.max(2, Math.ceil(W / r) + 1), ny = Math.max(2, Math.ceil(D / r) + 1);
  const S = Math.abs(W * rDir[0]) + Math.abs(D * rDir[1]), Tt = Math.abs(W * upDir[0]) + Math.abs(D * upDir[1]);
  const smp = sampler(hm, !fit), tileH = tileW * hm.h / hm.w;
  const f = (px, py) => { // px, py vanaf de hoek (0..W, 0..D)
    const x = px - W / 2, y = py - D / 2;
    const s = x * rDir[0] + y * rDir[1] + S / 2, t = x * upDir[0] + y * upDir[1] + Tt / 2;
    return fit ? smp(s / S, t / Tt) : smp(s / tileW, t / tileH);
  };
  const V = [], T = [];
  const x = (i) => -W / 2 + (W * i) / (nx - 1), y = (j) => -D / 2 + (D * j) / (ny - 1);
  // bovenvlak
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) V.push(x(i), y(j), base + depth * f(x(i) + W / 2, y(j) + D / 2));
  const top = (i, j) => j * nx + i;
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = top(i, j), b = top(i + 1, j), c = top(i + 1, j + 1), d = top(i, j + 1);
    T.push(a, b, c, a, c, d);
  }
  // rand: per zijde een strook van de bovenrand naar de onderrand (waaier naar de hoeken)
  const ring = [];
  for (let i = 0; i < nx; i++) ring.push(top(i, 0));
  for (let j = 1; j < ny; j++) ring.push(top(nx - 1, j));
  for (let i = nx - 2; i >= 0; i--) ring.push(top(i, ny - 1));
  for (let j = ny - 2; j > 0; j--) ring.push(top(0, j));
  // per bovenrandpunt het onderste punt op dezelfde plaats
  // onderkant 'undercut' breder dan het vlak (achtersnede): de plaat klikt onder de siliconen lip
  const grow = (v, half) => (Math.abs(Math.abs(v) - half) < 1e-6 ? Math.sign(v) * (half + undercut) : v);
  const bot = ring.map((t) => { const k = V.length / 3; V.push(grow(V[3 * t], W / 2), grow(V[3 * t + 1], D / 2), 0); return k; });
  for (let k = 0; k < ring.length; k++) {
    const k2 = (k + 1) % ring.length;
    T.push(ring[k], bot[k], bot[k2], ring[k], bot[k2], ring[k2]);
  }
  // bodem: waaier vanuit het midden over de onderste randpunten
  const cIdx = V.length / 3; V.push(0, 0, 0);
  for (let k = 0; k < bot.length; k++) T.push(cIdx, bot[(k + 1) % bot.length], bot[k]);
  return withNormals({ vertices: new Float32Array(V), triangles: new Uint32Array(T) });
}

export function withNormals(m) {
  const V = m.vertices, T = m.triangles, N = new Float32Array(V.length);
  for (let t = 0; t < T.length; t += 3) {
    const a = 3 * T[t], b = 3 * T[t + 1], c = 3 * T[t + 2];
    const ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2];
    const vx = V[c] - V[a], vy = V[c + 1] - V[a + 1], vz = V[c + 2] - V[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const p of [a, b, c]) { N[p] += nx; N[p + 1] += ny; N[p + 2] += nz; }
  }
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  return { ...m, normals: N };
}

export function meshSTL(m, [dx, dy, dz] = [0, 0, 0]) {
  const V = m.vertices, T = m.triangles, n = T.length / 3;
  const buf = new ArrayBuffer(84 + 50 * n), dv = new DataView(buf);
  dv.setUint32(80, n, true);
  let o = 84;
  for (let t = 0; t < T.length; t += 3) {
    const p = [0, 1, 2].map((k) => [V[3 * T[t + k]] + dx, V[3 * T[t + k] + 1] + dy, V[3 * T[t + k] + 2] + dz]);
    const u = p[1].map((v, i) => v - p[0][i]), w = p[2].map((v, i) => v - p[0][i]);
    const nn = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const l = Math.hypot(...nn) || 1;
    for (const v of nn) { dv.setFloat32(o, v / l, true); o += 4; }
    for (const q of p) for (const v of q) { dv.setFloat32(o, v, true); o += 4; }
    o += 2;
  }
  return new Uint8Array(buf);
}

export function translateMesh(m, [dx, dy, dz]) {
  const V = new Float32Array(m.vertices);
  for (let i = 0; i < V.length; i += 3) { V[i] += dx; V[i + 1] += dy; V[i + 2] += dz; }
  return { ...m, vertices: V };
}
