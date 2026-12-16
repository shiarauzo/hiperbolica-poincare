export type V3 = [number, number, number];
export type C = [number, number];

// math coords (z up) -> three coords (y up)
export const T3 = (p: V3): [number, number, number] => [p[0], p[2], -p[1]];

export const RMAX = 2; // hyperboloid drawn for x^2+y^2 <= RMAX^2
export const TMAX = Math.asinh(RMAX);
export const ZMAX = Math.sqrt(1 + RMAX * RMAX);

// Upper sheet of z^2 - x^2 - y^2 = 1 : (sinh t cos phi, sinh t sin phi, cosh t)
export const hyp = (t: number, phi: number): V3 => [
  Math.sinh(t) * Math.cos(phi),
  Math.sinh(t) * Math.sin(phi),
  Math.cosh(t),
];

// Projection from (0,0,-1) onto z=0 : (x,y,z) -> (x,y)/(1+z)
export const proj = (p: V3): V3 => [p[0] / (1 + p[2]), p[1] / (1 + p[2]), 0];

export const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
export const lerp3 = (a: V3, b: V3, u: number): V3 => [
  lerp(a[0], b[0], u),
  lerp(a[1], b[1], u),
  lerp(a[2], b[2], u),
];
export const add3 = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub3 = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul3 = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const norm3 = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const unit3 = (a: V3): V3 => mul3(a, 1 / (norm3(a) || 1));

export const rotz = (p: V3, b: number): V3 => [
  p[0] * Math.cos(b) - p[1] * Math.sin(b),
  p[0] * Math.sin(b) + p[1] * Math.cos(b),
  p[2],
];

// Geodesic = hyperboloid ∩ plane through origin  { x cosh d - z sinh d = 0 } rotated by beta about z.
// G(s) = Rz(beta) (cosh s sinh d, sinh s, cosh s cosh d)   (Minkowski-unit-speed)
export const geod = (d: number, beta: number, s: number): V3 =>
  rotz([Math.cosh(s) * Math.sinh(d), Math.sinh(s), Math.cosh(s) * Math.cosh(d)], beta);
// largest |s| with z <= ZMAX
export const geodSMax = (d: number) => Math.acosh(Math.max(1, ZMAX / Math.cosh(d)));
// endpoints of its image on the unit circle: Rz(beta)(tanh d, ±sech d)
export const geodEnds = (d: number, beta: number): [V3, V3] => [
  rotz([Math.tanh(d), 1 / Math.cosh(d), 0], beta),
  rotz([Math.tanh(d), -1 / Math.cosh(d), 0], beta),
];

// ---------- complex helpers for the Poincaré disk ----------
export const cadd = (a: C, b: C): C => [a[0] + b[0], a[1] + b[1]];
export const csub = (a: C, b: C): C => [a[0] - b[0], a[1] - b[1]];
export const cmul = (a: C, b: C): C => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
export const cconj = (a: C): C => [a[0], -a[1]];
export const cdiv = (a: C, b: C): C => {
  const d = b[0] * b[0] + b[1] * b[1];
  return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d];
};
export const cabs = (a: C) => Math.hypot(a[0], a[1]);
export const cexp = (th: number): C => [Math.cos(th), Math.sin(th)];
// disk automorphism sending a -> 0
export const mob = (a: C, z: C): C => cdiv(csub(z, a), csub([1, 0], cmul(cconj(a), z)));
export const mobInv = (a: C, z: C): C => cdiv(cadd(z, a), cadd([1, 0], cmul(cconj(a), z)));
// hyperbolic reflection of z in the geodesic through a and b
export const reflect = (a: C, b: C, z: C): C => {
  const bb = mob(a, b);
  const th = Math.atan2(bb[1], bb[0]);
  const w = cmul(cexp(2 * th), cconj(mob(a, z)));
  return mobInv(a, w);
};
// points along the geodesic segment p->q (exact: map p to 0, segment is straight there)
export const geodSamples = (p: C, q: C, n: number): C[] => {
  const m = mob(p, q);
  const out: C[] = [];
  for (let i = 0; i <= n; i++) {
    const l = i / n;
    out.push(mobInv(p, [m[0] * l, m[1] * l]));
  }
  return out;
};

// ---------- {p,q} tiling by reflecting the central polygon in its geodesic edges ----------
export type Tiling = { verts: C[]; edges: [number, number, number][] }; // edge: [i, j, generation]
export const buildTiling = (p: number, q: number, minSize: number, maxTiles: number): Tiling => {
  // central p-gon: cosh(center->vertex) = cot(pi/p) cot(pi/q); disk radius = tanh(d/2)
  const dv = Math.acosh(1 / (Math.tan(Math.PI / p) * Math.tan(Math.PI / q)));
  const rv = Math.tanh(dv / 2);
  const first: C[] = [];
  for (let k = 0; k < p; k++) first.push([rv * Math.cos((2 * Math.PI * k) / p + Math.PI / 2), rv * Math.sin((2 * Math.PI * k) / p + Math.PI / 2)]);
  const key = (z: C) => Math.round(z[0] * 2e5) + "," + Math.round(z[1] * 2e5);
  const vIndex = new Map<string, number>();
  const verts: C[] = [];
  const vid = (z: C) => {
    const k = key(z);
    let i = vIndex.get(k);
    if (i === undefined) {
      i = verts.length;
      verts.push(z);
      vIndex.set(k, i);
    }
    return i;
  };
  const edgeSet = new Map<string, [number, number, number]>();
  const seen = new Set<string>();
  type Poly = { c: C; v: C[]; g: number };
  const queue: Poly[] = [{ c: [0, 0], v: first, g: 0 }];
  seen.add(key([0, 0]));
  let head = 0;
  while (head < queue.length) {
    const P = queue[head++];
    for (let k = 0; k < p; k++) {
      const a = P.v[k], b = P.v[(k + 1) % p];
      const ia = vid(a), ib = vid(b);
      const ek = ia < ib ? ia + "_" + ib : ib + "_" + ia;
      if (!edgeSet.has(ek)) edgeSet.set(ek, [ia, ib, P.g]);
      if (queue.length >= maxTiles) continue;
      const c2 = reflect(a, b, P.c);
      const kk = key(c2);
      if (seen.has(kk)) continue;
      const v2 = P.v.map((z) => reflect(a, b, z)).reverse();
      let size = 0;
      for (const z of v2) size = Math.max(size, cabs(csub(z, c2)));
      seen.add(kk);
      if (size < minSize) continue;
      queue.push({ c: c2, v: v2, g: P.g + 1 });
    }
  }
  return { verts, edges: [...edgeSet.values()] };
};
