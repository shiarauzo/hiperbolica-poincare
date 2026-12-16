import React, { useMemo } from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { ThreeCanvas } from "@remotion/three";
import { useThree } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import * as THREE from "three";
import {
  T3, V3, C, TMAX, hyp, proj, lerp, lerp3, add3, sub3, mul3, unit3, norm3, rotz,
  geod, geodSMax, geodEnds, buildTiling, geodSamples, mob, cmul, cexp, cabs,
} from "./math";

// ---------------- timing helpers ----------------
const ease = Easing.inOut(Easing.cubic);
const ramp = (f: number, a: number, b: number, e = ease) =>
  interpolate(f, [a, b], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: e });
const env = (f: number, a: number, b: number, c: number, d: number) => ramp(f, a, b) * (1 - ramp(f, c, d));

// ---------------- palette ----------------
const CYAN = "#46d5ff";
const CYAN2 = "#9be9ff";
const YELLOW = "#ffd43b";
const MAGENTA = "#ff3df2";
const GREEN = "#43ff8e";
const RED = "#ff4d5e";
const WHITE = "#ffffff";
const GRID = "#5a5a5a";

// ---------------- camera / layout constants ----------------
const FOV = 40;
const DISK_PX = 470; // on-screen radius of the unit disk in the final top-down view
const H = 1920;
const D_TOP = H / 2 / (Math.tan((FOV / 2) * (Math.PI / 180)) * DISK_PX);

// scene timeline (frames @30fps)
export const DURATION = 1260;

// ---------------- primitives ----------------
type LineProps = { pts: V3[]; color: string; w?: number; op?: number; glow?: number; dashed?: boolean; dash?: number };
const NeonLine: React.FC<LineProps> = ({ pts, color, w = 2, op = 1, glow = 1, dashed = false, dash = 0.07 }) => {
  if (op <= 0.004 || pts.length < 2) return null;
  const p = pts.map(T3);
  const common = {
    points: p, color, transparent: true, depthWrite: false, toneMapped: false,
    blending: THREE.AdditiveBlending, dashed, dashSize: dash, gapSize: dash * 0.75,
  } as const;
  return (
    <>
      {glow > 0 ? <Line {...common} lineWidth={w * 4.5} opacity={Math.min(1, op * 0.14 * glow)} /> : null}
      <Line {...common} lineWidth={w} opacity={Math.min(1, op)} />
    </>
  );
};

const Segs: React.FC<{ segs: V3[]; color: string; w?: number; op?: number }> = ({ segs, color, w = 1, op = 1 }) => {
  if (op <= 0.004 || segs.length < 2) return null;
  return (
    <Line segments points={segs.map(T3)} color={color} lineWidth={w} transparent opacity={op}
      depthWrite={false} toneMapped={false} />
  );
};

const Dot: React.FC<{ p: V3; color: string; op: number; r?: number }> = ({ p, color, op, r = 0.045 }) => {
  if (op <= 0.004) return null;
  return (
    <group position={T3(p)}>
      <mesh>
        <sphereGeometry args={[r, 24, 24]} />
        <meshBasicMaterial color={color} transparent opacity={op} toneMapped={false} />
      </mesh>
      <mesh>
        <sphereGeometry args={[r * 2.4, 24, 24]} />
        <meshBasicMaterial color={color} transparent opacity={op * 0.22} depthWrite={false}
          blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>
      <mesh>
        <sphereGeometry args={[r * 4.2, 24, 24]} />
        <meshBasicMaterial color={color} transparent opacity={op * 0.08} depthWrite={false}
          blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>
    </group>
  );
};

const UP = new THREE.Vector3(0, 1, 0);
const Arrow: React.FC<{ from: V3; to: V3; color: string; op: number; w?: number; head?: number }> = ({
  from, to, color, op, w = 3, head = 0.13,
}) => {
  const v = sub3(to, from);
  const len = norm3(v);
  if (op <= 0.004 || len < 1e-3) return null;
  const h = Math.min(head, len * 0.45);
  const u = unit3(v);
  const shaftEnd = sub3(to, mul3(u, h * 0.9));
  const conePos = sub3(to, mul3(u, h / 2));
  const q = new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(...T3(u)));
  return (
    <>
      <NeonLine pts={[from, shaftEnd]} color={color} w={w} op={op} />
      <mesh position={T3(conePos)} quaternion={q}>
        <coneGeometry args={[h * 0.38, h, 24]} />
        <meshBasicMaterial color={color} transparent opacity={op} toneMapped={false} />
      </mesh>
    </>
  );
};

// ---------------- camera rig ----------------
const CameraRig: React.FC<{ f: number }> = ({ f }) => {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const orbit = f / 840;
  const top = ramp(f, 845, 965);
  const psi = lerp(-1.05, -0.55, orbit) + 0.12 * top + 0.0008 * Math.max(0, f - 965);
  const elev = lerp(0.45, 1.5695, top);
  const dist = lerp(12.8, D_TOP, Easing.inOut(Easing.quad)(top));
  const target: V3 = [0, 0, lerp(1.15, 0, top)];
  const pos: V3 = add3(target, [
    dist * Math.cos(elev) * Math.cos(psi),
    dist * Math.cos(elev) * Math.sin(psi),
    dist * Math.sin(elev),
  ]);
  camera.fov = FOV;
  camera.near = 0.1;
  camera.far = 200;
  camera.position.set(...T3(pos));
  camera.up.set(0, 1, 0);
  camera.lookAt(new THREE.Vector3(...T3(target)));
  camera.updateProjectionMatrix();
  return null;
};

// ---------------- 3D plot box ----------------
const BX = 2.4, Z0 = -1.2, Z1 = 2.4, STEP = 0.6;
const gridSegs: V3[] = (() => {
  const s: V3[] = [];
  for (let a = -BX; a <= BX + 1e-6; a += STEP) {
    s.push([a, -BX, Z0], [a, BX, Z0]); // floor
    s.push([-BX, a, Z0], [BX, a, Z0]);
    s.push([-BX, a, Z0], [-BX, a, Z1]); // wall x = -BX
    s.push([a, BX, Z0], [a, BX, Z1]); // wall y = +BX
  }
  for (let z = Z0; z <= Z1 + 1e-6; z += STEP) {
    s.push([-BX, -BX, z], [-BX, BX, z]);
    s.push([-BX, BX, z], [BX, BX, z]);
  }
  return s;
})();

const Axes: React.FC<{ op: number }> = ({ op }) => {
  if (op <= 0.004) return null;
  const ticks: V3[] = [];
  const tl = 0.07;
  for (const k of [-2, -1, 1, 2]) {
    ticks.push([k, -tl, 0], [k, tl, 0]);
    ticks.push([-tl, k, 0], [tl, k, 0]);
  }
  for (const k of [-1, 1, 2]) ticks.push([-tl, 0, k], [tl, 0, k]);
  return (
    <>
      <Arrow from={[-BX, 0, 0]} to={[2.75, 0, 0]} color={WHITE} op={op * 0.85} w={1.6} head={0.16} />
      <Arrow from={[0, -BX, 0]} to={[0, 2.75, 0]} color={WHITE} op={op * 0.85} w={1.6} head={0.16} />
      <Arrow from={[0, 0, Z0]} to={[0, 0, 2.85]} color={WHITE} op={op * 0.85} w={1.6} head={0.16} />
      <Segs segs={ticks} color={WHITE} w={1.6} op={op * 0.85} />
    </>
  );
};

// ---------------- hyperboloid mesh (with morph u -> Poincaré disk) ----------------
const NC = 10, NR = 24;
const meshPt = (t: number, phi: number, u: number): V3 => {
  const a = hyp(t, phi);
  const r = Math.tanh(t / 2);
  return lerp3(a, [r * Math.cos(phi), r * Math.sin(phi), 0], u);
};

const Hyperboloid: React.FC<{ f: number; u: number; op: number }> = ({ f, u, op }) => {
  const els: React.ReactNode[] = [];
  // radial (meridian) lines grow from the vertex
  for (let j = 0; j < NR; j++) {
    const g = ramp(f, 130 + j * 2.2, 205 + j * 2.2);
    if (g <= 0) continue;
    const phi = (2 * Math.PI * j) / NR;
    const pts: V3[] = [];
    const n = 36;
    for (let i = 0; i <= n; i++) pts.push(meshPt((TMAX * g * i) / n, phi, u));
    els.push(<NeonLine key={"r" + j} pts={pts} color={CYAN2} w={1.5} op={op * 0.5} glow={0.6} />);
  }
  // circles sweep in
  for (let k = 1; k <= NC; k++) {
    const c = ramp(f, 170 + k * 10, 225 + k * 10);
    if (c <= 0) continue;
    const t = (k * TMAX) / NC;
    const pts: V3[] = [];
    const n = Math.max(2, Math.ceil(120 * c));
    for (let i = 0; i <= n; i++) pts.push(meshPt(t, (2 * Math.PI * c * i) / n - 0.9, u));
    els.push(<NeonLine key={"c" + k} pts={pts} color={CYAN} w={1.7} op={op * 0.7} glow={0.8} />);
  }
  return <>{els}</>;
};

// extra rings/radii that only exist in the disk after the morph: t keeps growing, rings pile up at the rim
const DiskExtras: React.FC<{ f: number; op: number }> = ({ f, op }) => {
  if (op <= 0.004) return null;
  const els: React.ReactNode[] = [];
  const g = ramp(f, 958, 1005);
  if (g > 0) {
    for (let j = 0; j < NR; j++) {
      const phi = (2 * Math.PI * j) / NR;
      const r0 = Math.tanh(TMAX / 2), r1 = lerp(r0, 0.999, g);
      els.push(<NeonLine key={"xr" + j} pts={[[r0 * Math.cos(phi), r0 * Math.sin(phi), 0], [r1 * Math.cos(phi), r1 * Math.sin(phi), 0]]} color={CYAN2} w={1.5} op={op * 0.5} glow={0.6} />);
    }
  }
  for (let k = NC + 1; k <= NC + 24; k++) {
    const a = ramp(f, 960 + (k - NC) * 1.3, 972 + (k - NC) * 1.3);
    if (a <= 0) continue;
    const r = Math.tanh(((k * TMAX) / NC) / 2);
    const pts: V3[] = [];
    for (let i = 0; i <= 160; i++) {
      const ph = (2 * Math.PI * i) / 160;
      pts.push([r * Math.cos(ph), r * Math.sin(ph), 0]);
    }
    els.push(<NeonLine key={"xc" + k} pts={pts} color={CYAN} w={1.4} op={op * a * 0.7} glow={0.5} />);
  }
  return <>{els}</>;
};

const LightCone: React.FC<{ op: number }> = ({ op }) => {
  if (op <= 0.004) return null;
  const els: React.ReactNode[] = [];
  const zt = 2.4;
  for (let j = 0; j < 12; j++) {
    const ph = (2 * Math.PI * j) / 12 + 0.13;
    els.push(<NeonLine key={"g" + j} pts={[[0, 0, 0], [zt * Math.cos(ph), zt * Math.sin(ph), zt]]} color="#a9cfe3" w={1.6} op={op} glow={0.4} dashed dash={0.06} />);
  }
  for (const z of [1, 2, zt]) {
    const pts: V3[] = [];
    for (let i = 0; i <= 120; i++) pts.push([z * Math.cos((2 * Math.PI * i) / 120), z * Math.sin((2 * Math.PI * i) / 120), z]);
    els.push(<NeonLine key={"cc" + z} pts={pts} color="#a9cfe3" w={1.6} op={op} glow={0.4} dashed dash={0.06} />);
  }
  return <>{els}</>;
};

// yellow polar grid disk at z = 0, radius 1
const YellowDisk: React.FC<{ f: number; op: number; rimBoost: number }> = ({ f, op, rimBoost }) => {
  if (op <= 0.004) return null;
  const sweep = ramp(f, 345, 410);
  const els: React.ReactNode[] = [];
  for (const r of [0.25, 0.5, 0.75, 1]) {
    const pts: V3[] = [];
    const n = Math.max(2, Math.ceil(180 * sweep));
    for (let i = 0; i <= n; i++) {
      const ph = (2 * Math.PI * sweep * i) / n + 0.4;
      pts.push([r * Math.cos(ph), r * Math.sin(ph), 0]);
    }
    const rim = r === 1;
    els.push(<NeonLine key={"yc" + r} pts={pts} color={YELLOW} w={rim ? 2.4 + rimBoost : 1.4} op={op * (rim ? 1 : 0.55)} glow={rim ? 0.9 + rimBoost : 0.5} />);
  }
  for (let j = 0; j < 16; j++) {
    const ph = (2 * Math.PI * j) / 16;
    const l = ramp(f, 360 + j * 2, 400 + j * 2);
    if (l <= 0) continue;
    els.push(<NeonLine key={"yr" + j} pts={[[0, 0, 0], [l * Math.cos(ph), l * Math.sin(ph), 0]]} color={YELLOW} w={1.2} op={op * 0.45} glow={0.3} />);
  }
  return <>{els}</>;
};

// ---------------- the 3D scene ----------------
const S: V3 = [0, 0, -1];
const BETA_M = -0.85; // magenta geodesic azimuth
const BETA_G = BETA_M + 2.1; // green geodesic azimuth
const D_G = 0.6;

const Scene3D: React.FC<{ f: number }> = ({ f }) => {
  const u = ramp(f, 852, 955); // morph hyperboloid -> disk
  const gridOp = ramp(f, 0, 60) * lerp(1, 0.22, ramp(f, 860, 950)) * (1 - ramp(f, 1030, 1080));
  const axesOp = ramp(f, 25, 85) * (1 - ramp(f, 850, 900));
  const meshOp = ramp(f, 125, 140) * lerp(1, 0.55, ramp(f, 600, 640)) * lerp(1, 1.8, ramp(f, 845, 900)) * (1 - ramp(f, 1012, 1055));
  const coneOp = 0.6 * env(f, 230, 280, 560, 615);
  const sOp = env(f, 335, 365, 850, 890);
  const diskOp = ramp(f, 340, 360) * (1 - ramp(f, 1060, 1090));
  const rimBoost = 1.2 * env(f, 690, 720, 830, 860);

  // --- scene 3: moving point + projection ray ---
  const pOp = env(f, 395, 415, 585, 610);
  const tau = ramp(f, 405, 585, Easing.inOut(Easing.sin));
  const pathT = (x: number) => 0.18 + 1.18 * x;
  const pathPhi = (x: number) => -1.6 + 2 * Math.PI * 1.1 * x;
  const P = hyp(pathT(tau), pathPhi(tau));
  const Q = proj(P);
  const trailN = Math.max(2, Math.ceil(160 * tau));
  const trailH: V3[] = [], trailD: V3[] = [];
  for (let i = 0; i <= trailN; i++) {
    const x = (tau * i) / trailN;
    const h = hyp(pathT(x), pathPhi(x));
    trailH.push(h);
    trailD.push(proj(h));
  }
  const trailOp = env(f, 405, 420, 590, 650);
  const tt = pathT(tau), ph = pathPhi(tau);
  const dT = unit3([Math.cosh(tt) * Math.cos(ph), Math.cosh(tt) * Math.sin(ph), Math.sinh(tt)]);
  const dPhi = unit3([-Math.sin(ph), Math.cos(ph), 0]);

  // --- scene 4: geodesics ---
  const dM = 0.95 * ramp(f, 668, 760);
  const planeOp = 0.14 * env(f, 610, 640, 842, 875);
  const hypM = ramp(f, 620, 660);
  const arcM = ramp(f, 640, 675);
  const geoOp = 1 - ramp(f, 975, 1030);
  const hypG = ramp(f, 735, 775);
  const arcG = ramp(f, 750, 785);

  const hyperbola = (d: number, beta: number, grow: number): V3[] => {
    const sm = geodSMax(d) * grow;
    const out: V3[] = [];
    for (let i = 0; i <= 80; i++) {
      const s = -sm + (2 * sm * i) / 80;
      const g = geod(d, beta, s);
      out.push(lerp3(g, proj(g), u));
    }
    return out;
  };
  const arc = (d: number, beta: number, grow: number): V3[] => {
    const sm = 9 * grow;
    const out: V3[] = [];
    for (let i = 0; i <= 200; i++) {
      // denser sampling near the ends via sinh spacing
      const x = -1 + (2 * i) / 200;
      const s = (Math.sinh(3 * x) / Math.sinh(3)) * sm;
      out.push(proj(geod(d, beta, s)));
    }
    return out;
  };

  // plane x cosh d = z sinh d (rotated): spanned by w=(tanh d,0,1) and (0,1,0)
  const planeGeo = useMemo(() => new THREE.BufferGeometry(), []);
  {
    const w = rotz([Math.tanh(dM), 0, 1], BETA_M);
    const v = rotz([0, 1, 0], BETA_M);
    const c = (z: number, a: number) => T3(add3(mul3(w, z), mul3(v, a)));
    const arr = new Float32Array([...c(Z0, -BX), ...c(Z0, BX), ...c(Z1, BX), ...c(Z0, -BX), ...c(Z1, BX), ...c(Z1, -BX)]);
    planeGeo.setAttribute("position", new THREE.BufferAttribute(arr, 3));
    planeGeo.computeBoundingSphere();
  }
  const planeEdge = (() => {
    const w = rotz([Math.tanh(dM), 0, 1], BETA_M);
    const v = rotz([0, 1, 0], BETA_M);
    const c = (z: number, a: number) => add3(mul3(w, z), mul3(v, a));
    return [c(Z0, -BX), c(Z0, BX), c(Z1, BX), c(Z1, -BX), c(Z0, -BX)];
  })();

  // moving point along the magenta geodesic + its ray
  const gpOp = env(f, 680, 700, 820, 845);
  const sMove = geodSMax(dM) * 0.8 * Math.sin((2 * Math.PI * (f - 680)) / 150);
  const GP = geod(dM, BETA_M, sMove);
  const GQ = proj(GP);

  // right-angle markers where the arc meets the rim
  const markOp = ramp(f, 720, 750) * (1 - ramp(f, 845, 870)) * ramp(dM, 0.25, 0.5);
  const marks: V3[][] = [];
  if (markOp > 0) {
    const [e1, e2] = geodEnds(dM, BETA_M);
    for (const [E, O] of [[e1, e2], [e2, e1]] as [V3, V3][]) {
      const a = 0.075;
      const inward = mul3(E, -1);
      let tan: V3 = [-E[1], E[0], 0];
      // tangent pointing away from the other endpoint (outside the arc's bulge)
      if (tan[0] * (E[0] - O[0]) + tan[1] * (E[1] - O[1]) < 0) tan = mul3(tan, -1);
      marks.push([add3(E, mul3(tan, a)), add3(add3(E, mul3(tan, a)), mul3(inward, a)), add3(E, mul3(inward, a))]);
    }
  }

  return (
    <>
      <color attach="background" args={["#000000"]} />
      <CameraRig f={f} />
      <Segs segs={gridSegs} color={GRID} w={1.1} op={gridOp * 0.7} />
      <Axes op={axesOp} />
      <LightCone op={coneOp} />
      <Hyperboloid f={f} u={u} op={meshOp} />
      <DiskExtras f={f} op={meshOp} />
      <YellowDisk f={f} op={diskOp} rimBoost={rimBoost} />
      <Dot p={S} color="#ff6b9a" op={sOp} r={0.055} />

      {/* scene 3 */}
      <NeonLine pts={trailH} color={GREEN} w={2.4} op={trailOp * 0.9} />
      <NeonLine pts={trailD} color={GREEN} w={2.4} op={trailOp * 0.9} />
      <NeonLine pts={[P, S]} color={WHITE} w={1.8} op={pOp * 0.85} glow={0.4} dashed dash={0.08} />
      <Arrow from={P} to={add3(P, mul3(dT, 0.75))} color={YELLOW} op={pOp} />
      <Arrow from={P} to={add3(P, mul3(dPhi, 0.75))} color={MAGENTA} op={pOp} />
      <Arrow from={[0, 0, 0]} to={Q} color={RED} op={pOp} w={2.6} head={0.11} />
      <Dot p={P} color={WHITE} op={pOp} />
      <Dot p={Q} color={YELLOW} op={pOp} r={0.04} />

      {/* scene 4 */}
      {planeOp > 0.004 ? (
        <mesh geometry={planeGeo}>
          <meshBasicMaterial color={MAGENTA} transparent opacity={planeOp} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
        </mesh>
      ) : null}
      <NeonLine pts={planeEdge} color={MAGENTA} w={1.2} op={planeOp * 3} glow={0} />
      {hypM > 0 ? <NeonLine pts={hyperbola(dM, BETA_M, hypM)} color={MAGENTA} w={3.4} op={geoOp} glow={1.5} /> : null}
      {arcM > 0 ? <NeonLine pts={arc(dM, BETA_M, arcM)} color={MAGENTA} w={3.4} op={geoOp} glow={1.5} /> : null}
      {hypG > 0 ? <NeonLine pts={hyperbola(D_G, BETA_G, hypG)} color={GREEN} w={3.4} op={geoOp} glow={1.5} /> : null}
      {arcG > 0 ? <NeonLine pts={arc(D_G, BETA_G, arcG)} color={GREEN} w={3.4} op={geoOp} glow={1.5} /> : null}
      <NeonLine pts={[GP, S]} color={WHITE} w={1.6} op={gpOp * 0.8} glow={0.3} dashed dash={0.08} />
      <Dot p={GP} color={WHITE} op={gpOp} r={0.04} />
      <Dot p={GQ} color={MAGENTA} op={gpOp} r={0.04} />
      {marks.map((m, i) => (
        <NeonLine key={"m" + i} pts={m} color={WHITE} w={2.2} op={markOp} glow={0.4} />
      ))}
    </>
  );
};

// ---------------- final: {7,3} tiling in SVG, aligned with the top-down disk ----------------
const TilingSVG: React.FC<{ f: number }> = ({ f }) => {
  const tiling = useMemo(() => buildTiling(7, 3, 0.0035, 4500), []);
  const op = ramp(f, 1040, 1080);
  if (op <= 0.004) return null;
  const reveal = interpolate(f, [1045, 1115], [0, 7.2], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.quad) });
  // Möbius motion: z -> e^{i th} (z - a)/(1 - conj(a) z)
  const m = ramp(f, 1095, 1170);
  const tm = Math.max(0, f - 1095) / 30;
  const amp = 0.42 * m;
  const a: C = [amp * Math.sin(0.55 * tm), amp * 0.8 * Math.sin(0.37 * tm + 0.6) * m];
  const rot = cexp(0.05 * tm);
  const F = (z: C): C => cmul(rot, mob(a, z));
  const tv = tiling.verts.map(F);
  const cx = 540, cy = 960, R = DISK_PX;
  let d = "";
  const fade: string[] = [];
  for (const [i, j, g] of tiling.edges) {
    const vis = reveal - g;
    if (vis <= 0) continue;
    const p = tv[i], q = tv[j];
    const lenPx = cabs([p[0] - q[0], p[1] - q[1]]) * R;
    if (lenPx < 0.6) continue;
    const n = Math.min(24, Math.max(1, Math.ceil(lenPx / 10)));
    const pts = n === 1 ? [p, q] : geodSamples(p, q, n);
    let s = "M" + (cx + pts[0][0] * R).toFixed(1) + " " + (cy - pts[0][1] * R).toFixed(1);
    for (let k = 1; k < pts.length; k++) s += "L" + (cx + pts[k][0] * R).toFixed(1) + " " + (cy - pts[k][1] * R).toFixed(1);
    if (vis >= 1) d += s;
    else fade.push(s);
  }
  const partial = reveal - Math.floor(reveal);
  return (
    <AbsoluteFill style={{ opacity: op }}>
      <svg width={1080} height={1920} viewBox="0 0 1080 1920">
        <defs>
          <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="6" />
          </filter>
          <radialGradient id="vign" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#0a2230" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#000" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx={cx} cy={cy} r={R} fill="url(#vign)" />
        <path d={d} stroke={CYAN} strokeWidth={6} strokeOpacity={0.18} fill="none" strokeLinejoin="round" />
        <path d={d} stroke={CYAN2} strokeWidth={1.8} fill="none" strokeLinejoin="round" strokeLinecap="round" />
        <path d={fade.join("")} stroke={CYAN2} strokeWidth={1.8} strokeOpacity={partial} fill="none" />
        <circle cx={cx} cy={cy} r={R} stroke={YELLOW} strokeWidth={10} strokeOpacity={0.35} fill="none" filter="url(#glow)" />
        <circle cx={cx} cy={cy} r={R} stroke={YELLOW} strokeWidth={3.5} fill="none" />
      </svg>
    </AbsoluteFill>
  );
};

// ---------------- captions ----------------
type Cap = { from: number; to: number; title: string; formula?: string; sub?: string; size?: number };
const CAPS: Cap[] = [
  { from: 8, to: 118, title: "¿Cómo se ve el espacio hiperbólico?", size: 84 },
  { from: 128, to: 325, title: "El hiperboloide", formula: "z² − x² − y² = 1" },
  { from: 335, to: 598, title: "Proyectamos cada punto hacia (0, 0, −1)", formula: "(x, y, z) ↦ (x, y) / (1 + z)", size: 64 },
  { from: 608, to: 842, title: "Las líneas rectas se vuelven arcos", sub: "que cortan el borde en ángulo recto", size: 68 },
  { from: 872, to: 1028, title: "El disco de Poincaré", size: 80 },
  { from: 1050, to: 1300, title: "Infinito… dentro de un círculo", size: 76 },
];

const Caption: React.FC<{ f: number; c: Cap }> = ({ f, c }) => {
  const a = ramp(f, c.from, c.from + 16) * (1 - ramp(f, c.to - 14, c.to));
  if (a <= 0.004) return null;
  const y = (1 - ramp(f, c.from, c.from + 18, Easing.out(Easing.cubic))) * 24;
  return (
    <div style={{ position: "absolute", top: 150, left: 80, right: 150, textAlign: "center", opacity: a, transform: "translateY(" + y + "px)" }}>
      <div style={{ fontFamily: "Inter", fontWeight: 800, fontSize: c.size ?? 72, lineHeight: 1.1, color: "#fff", letterSpacing: -1, textShadow: "0 0 24px rgba(120,220,255,0.35)" }}>
        {c.title}
      </div>
      {c.formula ? (
        <div style={{ marginTop: 26, fontFamily: "Noto Serif", fontStyle: "italic", fontWeight: 500, fontSize: 60, color: CYAN2, textShadow: "0 0 18px rgba(70,213,255,0.6)", whiteSpace: "nowrap" }}>
          {c.formula}
        </div>
      ) : null}
      {c.sub ? (
        <div style={{ marginTop: 20, fontFamily: "Inter", fontWeight: 600, fontSize: 48, color: "#ffffff", textShadow: "0 0 16px rgba(255,61,242,0.45)" }}>{c.sub}</div>
      ) : null}
    </div>
  );
};

export const Hiperbolica: React.FC = () => {
  const f = useCurrentFrame();
  const { width, height } = useVideoConfig();
  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      <ThreeCanvas width={width} height={height} gl={{ antialias: true }} camera={{ fov: FOV, near: 0.1, far: 200, position: [10, 5, 10] }}>
        <Scene3D f={f} />
      </ThreeCanvas>
      <TilingSVG f={f} />
      {CAPS.map((c, i) => (
        <Caption key={i} f={f} c={c} />
      ))}
    </AbsoluteFill>
  );
};
