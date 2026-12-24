/**
 * Motion graphics drawn inside the 3D world. Each one visualises something real:
 * where the gripper has been, the angle each joint is holding, the frame the
 * homography maps into, and what the RealSense can see.
 */
import * as THREE from 'three';
import type { Arm } from './arm';

const ACCENT = new THREE.Color('#91B7C7');
const UP = new THREE.Vector3(0, 1, 0);
const D = THREE.MathUtils.degToRad;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Beads marking the gripper tip's recent path, shrinking with age. */
function createTrail(scene: THREE.Scene) {
  const N = 72;
  const mesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.0017, 8, 6),
    new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, depthWrite: false }),
    N,
  );
  mesh.frustumCulled = false;
  scene.add(mesh);
  const pts = Array.from({ length: N }, () => ({ p: new THREE.Vector3(), born: -1e9 }));
  let head = 0;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), last = new THREE.Vector3(9, 9, 9);
  return (tip: THREE.Vector3, now: number, opacity: number) => {
    if (last.distanceToSquared(tip) > 0.0055 ** 2) {
      pts[head].p.copy(tip); pts[head].born = now;
      head = (head + 1) % N; last.copy(tip);
    }
    pts.forEach((b, i) => mesh.setMatrixAt(i, m.compose(b.p, q, s.setScalar(clamp01(1 - (now - b.born) / 2600)))));
    mesh.instanceMatrix.needsUpdate = true;
    (mesh.material as THREE.MeshBasicMaterial).opacity = opacity;
    mesh.visible = opacity > 0.01;
  };
}

/** Filled sectors at shoulder, elbow and wrist, sweeping exactly the joint's angle. */
function createJointSweeps(scene: THREE.Scene) {
  const SEG = 28, R = 0.052;
  const sweeps = [0, 1, 2].map(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEG + 2) * 3), 3));
    const idx: number[] = [];
    for (let i = 1; i <= SEG; i++) idx.push(0, i, i + 1);
    g.setIndex(idx);
    const fill = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, side: THREE.DoubleSide, depthTest: false, depthWrite: false }));
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEG + 1) * 3), 3));
    const edge = new THREE.Line(eg, new THREE.LineBasicMaterial({ color: ACCENT, transparent: true, depthTest: false }));
    fill.frustumCulled = edge.frustumCulled = false;
    fill.renderOrder = 15; edge.renderOrder = 16;
    scene.add(fill, edge);
    return { fill, edge, label: new THREE.Vector3() };
  });
  const axis = new THREE.Vector3(), dir = new THREE.Vector3(), c = new THREE.Vector3(), v = new THREE.Vector3();
  const update = (arm: Arm, amount: number) => {
    const on = amount > 0.01;
    const { q1, q2, q3, q4 } = arm.pose;
    axis.set(0, 0, -1).applyAxisAngle(UP, D(q1));
    // tilt from vertical; q2 is measured from the horizontal, q3 and q4 from the previous link
    let tilt = 90;
    [-q2, -q3, -q4].forEach((deg, i) => {
      const s = sweeps[i];
      s.fill.visible = s.edge.visible = on;
      if (on) {
        arm.j[i + 1].getWorldPosition(c);
        const fp = s.fill.geometry.attributes.position as THREE.BufferAttribute;
        const ep = s.edge.geometry.attributes.position as THREE.BufferAttribute;
        fp.setXYZ(0, c.x, c.y, c.z);
        for (let k = 0; k <= SEG; k++) {
          dir.copy(UP).applyAxisAngle(axis, D(tilt + deg * amount * (k / SEG)));
          v.copy(c).addScaledVector(dir, R);
          fp.setXYZ(k + 1, v.x, v.y, v.z); ep.setXYZ(k, v.x, v.y, v.z);
        }
        fp.needsUpdate = ep.needsUpdate = true;
        dir.copy(UP).applyAxisAngle(axis, D(tilt + deg / 2));
        s.label.copy(c).addScaledVector(dir, R + 0.018);
        (s.fill.material as THREE.MeshBasicMaterial).opacity = 0.2 * amount;
        (s.edge.material as THREE.LineBasicMaterial).opacity = 0.95 * amount;
      }
      tilt += deg;
    });
  };
  return { update, labels: sweeps.map((s) => s.label) };
}

/** 50 mm workspace grid that draws itself across the mat. */
function createGrid(scene: THREE.Scene, x0: number, x1: number, z0: number, z1: number) {
  const p: number[] = [], y = 0.0028, STEP = 0.05, CUT = 14;
  const line = (ax: number, az: number, bx: number, bz: number) => {
    for (let i = 0; i < CUT; i++) {
      const a = i / CUT, b = (i + 1) / CUT;
      p.push(ax + (bx - ax) * a, y, az + (bz - az) * a, ax + (bx - ax) * b, y, az + (bz - az) * b);
    }
  };
  for (let x = x0; x <= x1 + 1e-6; x += STEP) line(x, z0, x, z1);
  for (let z = z0; z <= z1 + 1e-6; z += STEP) line(x0, z, x1, z);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  const mesh = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: ACCENT, transparent: true, depthWrite: false }));
  scene.add(mesh);
  const count = p.length / 3;
  return (amount: number) => {
    mesh.visible = amount > 0.01;
    g.setDrawRange(0, Math.floor((count * clamp01(amount * 1.15)) / 2) * 2);
    (mesh.material as THREE.LineBasicMaterial).opacity = 0.34 * amount;
  };
}

/** The RealSense's view cone onto the mat, visible while flying toward the lens. */
function createFrustum(scene: THREE.Scene, corners: THREE.Vector3[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(16 * 3), 3));
  const mesh = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: ACCENT, transparent: true, depthWrite: false }));
  mesh.frustumCulled = false;
  scene.add(mesh);
  return (lens: THREE.Vector3, amount: number) => {
    mesh.visible = amount > 0.01;
    if (!mesh.visible) return;
    const p = g.attributes.position as THREE.BufferAttribute;
    corners.forEach((c, i) => {
      const n = corners[(i + 1) % 4];
      p.setXYZ(i * 4, lens.x, lens.y, lens.z); p.setXYZ(i * 4 + 1, c.x, c.y, c.z);
      p.setXYZ(i * 4 + 2, c.x, c.y, c.z); p.setXYZ(i * 4 + 3, n.x, n.y, n.z);
    });
    p.needsUpdate = true;
    (mesh.material as THREE.LineBasicMaterial).opacity = amount;
  };
}

/** Expanding ring that answers a tap. */
function createRipple(scene: THREE.Scene) {
  const mesh = new THREE.Mesh(
    new THREE.RingGeometry(0.92, 1, 56),
    new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, side: THREE.DoubleSide, depthWrite: false }),
  );
  mesh.rotation.x = -Math.PI / 2; mesh.visible = false;
  scene.add(mesh);
  let born = -1e9;
  return {
    at(p: THREE.Vector3, now: number) { mesh.position.set(p.x, 0.004, p.z); born = now; },
    update(now: number) {
      const t = (now - born) / 900;
      mesh.visible = t >= 0 && t < 1;
      if (!mesh.visible) return;
      const e = 1 - (1 - t) ** 4;
      mesh.scale.setScalar(0.016 + 0.05 * e);
      (mesh.material as THREE.MeshBasicMaterial).opacity = 1 - t;
    },
  };
}

export function createFx(scene: THREE.Scene, matCorners: THREE.Vector3[]) {
  const xs = matCorners.map((c) => c.x), zs = matCorners.map((c) => c.z);
  return {
    trail: createTrail(scene),
    joints: createJointSweeps(scene),
    grid: createGrid(scene, Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)),
    frustum: createFrustum(scene, matCorners),
    ripple: createRipple(scene),
  };
}
