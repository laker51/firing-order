import * as THREE from 'three';
import { CYLINDERS, pinDistance, STROKE, THROW, cylinderAngle, intakeLift, exhaustLift, burn, strokeOf, type Cylinder } from '../engine/cycle.ts';
import type { Part, Pointer } from '../engine/engine.ts';
import type { Readings } from '../engine/performance.ts';

// The engine, built from code: no model file. The crank lies along z with the propeller at +z, y is up, and the pilot's
// right is -x. Castings are cut by one plane; everything that moves is left whole, as on a museum engine.

export const COLOURS = {
  enamel: '#56666c', barrel: '#474c4c', aluminium: '#c2c5bf', steel: '#8f979a', cut: '#ad221a', magneto: '#23282a',
  lead: '#d8a21c', exhaust: '#7d5741', brass: '#b08a3e',
};

const CASE = { x: 1.42, top: 1.25, floor: -1.72, front: 2.75, rear: -2.75, wall: 0.17 };
const PIN_Z: Record<Cylinder, number> = { 1: 1.8, 2: 0.6, 3: -0.6, 4: -1.8 };
const CAM_Y = -1.28;
const CROWN = 0.55;

export interface Named { part: Part; cylinder?: Cylinder; side?: 'left' | 'right'; position?: 'top' | 'bottom' }

interface CylinderRig {
  group: THREE.Group; sleeve: THREE.Group; head: THREE.Group; cover: THREE.Group; piston: THREE.Group; rod: THREE.Group;
  valves: { intake: THREE.Group; exhaust: THREE.Group }; springs: { intake: THREE.Mesh; exhaust: THREE.Mesh };
  rockers: { intake: THREE.Mesh; exhaust: THREE.Mesh };
  gas: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  spark: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
}

const outwardAngle = (c: Cylinder) => (c % 2 ? Math.PI / 2 : -Math.PI / 2);

export class EngineModel {
  readonly root = new THREE.Group();
  readonly cut = new THREE.Plane(new THREE.Vector3(0, -1, 0), 4);
  readonly pickable: THREE.Mesh[] = [];
  private crank = new THREE.Group();
  private cam = new THREE.Group();
  private rigs = {} as Record<Cylinder, CylinderRig>;
  private topLeads = new THREE.Group();
  private pipes = new THREE.Group();
  // One cylinder burns at a time, so one light moves to whichever that is.
  private flame = new THREE.PointLight('#ff9a3c', 0, 4.5, 1.6);
  private drift: { object: THREE.Object3D; home: THREE.Vector3; away: THREE.Vector3 }[] = [];
  private lit: { mesh: THREE.Mesh; material: THREE.Material }[] = [];
  private materials: Record<'enamel' | 'barrel' | 'aluminium' | 'steel' | 'magneto' | 'lead' | 'exhaust' | 'brass', THREE.MeshStandardMaterial>;
  private cutFace: THREE.MeshBasicMaterial;
  private port: THREE.MeshStandardMaterial;

  constructor() {
    const metal = (color: string, metalness: number, roughness: number, cut = false) =>
      new THREE.MeshStandardMaterial({ color, metalness, roughness, ...(cut ? { clippingPlanes: [this.cut], clipShadows: true } : {}) });
    this.materials = {
      enamel: metal(COLOURS.enamel, 0.15, 0.42, true), barrel: metal(COLOURS.barrel, 0.55, 0.5, true),
      aluminium: metal(COLOURS.aluminium, 0.5, 0.48, true), steel: metal(COLOURS.steel, 0.85, 0.28),
      magneto: metal(COLOURS.magneto, 0.2, 0.5), lead: metal(COLOURS.lead, 0, 0.6), exhaust: metal(COLOURS.exhaust, 0.6, 0.55),
      brass: metal(COLOURS.brass, 0.8, 0.35),
    };
    // The inside of a solid only shows where the plane has opened it, so a flat red there reads as painted cut metal.
    this.cutFace = new THREE.MeshBasicMaterial({ color: COLOURS.cut, side: THREE.BackSide, clippingPlanes: [this.cut], toneMapped: false });
    this.port = new THREE.MeshStandardMaterial({ color: '#8b8f8b', roughness: 0.8, side: THREE.BackSide, clippingPlanes: [this.cut] });

    this.buildCase();
    this.buildCrank();
    this.buildCam();
    CYLINDERS.forEach((c) => this.buildCylinder(c));
    this.buildInduction();
    this.buildMagnetos();
    this.root.add(this.topLeads, this.flame);
  }

  private mesh(geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D, named?: Named) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    if (named) { mesh.userData.named = named; this.pickable.push(mesh); }
    return mesh;
  }

  private casting(geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D, named?: Named) {
    const mesh = this.mesh(geometry, material, parent, named);
    mesh.userData.clipped = true;
    mesh.add(new THREE.Mesh(geometry, this.cutFace));
    return mesh;
  }

  private explodes(object: THREE.Object3D, x: number, y: number, z: number) {
    this.drift.push({ object, home: object.position.clone(), away: new THREE.Vector3(x, y, z) });
  }

  private rod(from: THREE.Vector3, to: THREE.Vector3, radius: number, material: THREE.Material, parent: THREE.Object3D, named?: Named) {
    const mesh = this.mesh(new THREE.CylinderGeometry(radius, radius, from.distanceTo(to), 16), material, parent, named);
    mesh.position.copy(from).lerp(to, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    return mesh;
  }

  private tube(points: [number, number, number][], radius: number, material: THREE.Material, parent: THREE.Object3D, named?: Named) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.35);
    return this.mesh(new THREE.TubeGeometry(curve, 48, radius, 14), material, parent, named);
  }

  private box(size: [number, number, number], at: [number, number, number], bevel = 0.05) {
    const [w, h, d] = size;
    const shape = new THREE.Shape();
    shape.moveTo(-w / 2 + bevel, -h / 2 + bevel);
    shape.lineTo(w / 2 - bevel, -h / 2 + bevel).lineTo(w / 2 - bevel, h / 2 - bevel).lineTo(-w / 2 + bevel, h / 2 - bevel).closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: d - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 });
    return geometry.translate(at[0], at[1], at[2] - d / 2 + bevel);
  }

  private buildCase() {
    const named: Named = { part: 'crankcase' };
    const { enamel } = this.materials;
    const { x, top, floor, front, rear, wall } = CASE;
    const depth = front - rear;
    for (const side of [-1, 1]) {
      const shape = new THREE.Shape();
      shape.moveTo(rear, floor).lineTo(front, floor).lineTo(front, top).lineTo(rear, top).closePath();
      for (const c of CYLINDERS) {
        if ((c % 2 ? -1 : 1) !== side) continue;
        shape.holes.push(new THREE.Path().absarc(PIN_Z[c], 0, 0.9, 0, Math.PI * 2, true));
      }
      const geometry = new THREE.ExtrudeGeometry(shape, { depth: wall, bevelEnabled: false, curveSegments: 40 });
      // Shape x runs along the engine's z.
      geometry.rotateY(-Math.PI / 2);
      geometry.translate(side > 0 ? x : -x + wall, 0, 0);
      this.casting(geometry, enamel, this.root, named);
    }
    const lid = new THREE.Group();
    this.casting(this.box([x * 2, wall, depth], [0, top, 0], 0.03), enamel, lid, named);
    this.root.add(lid);
    this.explodes(lid, 0, 1.8, 0);
    this.casting(this.box([x * 2 - wall * 2, wall, depth], [0, floor + wall / 2, 0], 0.03), enamel, this.root, named);

    const plate = (z: number, thickness: number, width: number) => {
      const shape = new THREE.Shape();
      shape.moveTo(-width, floor + wall).lineTo(width, floor + wall).lineTo(width, top - wall / 2).lineTo(-width, top - wall / 2).closePath();
      shape.holes.push(new THREE.Path().absarc(0, 0, 0.33, 0, Math.PI * 2, true));
      const geometry = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 32 });
      this.casting(geometry.translate(0, 0, z - thickness / 2), enamel, this.root, named);
    };
    plate(front - 0.1, 0.2, x - wall);
    plate(rear + 0.1, 0.2, x - wall);
    [1.2, 0, -1.2].forEach((z) => plate(z, 0.13, x - wall));

    const sump = new THREE.Group();
    this.casting(this.box([2.3, 0.75, 4.6], [0, floor - 0.42, 0], 0.12), enamel, sump, { part: 'oil_sump' });
    this.root.add(sump);
    this.explodes(sump, 0, -0.9, 0);
  }

  private buildCrank() {
    const { steel } = this.materials;
    const named: Named = { part: 'crankshaft' };
    const along = (z: number, length: number, radius: number, x = 0, y = 0, part = named) => {
      const mesh = this.mesh(new THREE.CylinderGeometry(radius, radius, length, 40), steel, this.crank, part);
      mesh.rotation.x = Math.PI / 2;
      mesh.position.set(x, y, z);
      return mesh;
    };
    [[2.72, 0.96], [1.2, 0.33], [0, 0.33], [-1.2, 0.33], [-2.62, 0.76]].forEach(([z, length]) => along(z, length, 0.29));
    for (const c of CYLINDERS) {
      const angle = Math.PI + (THROW[c] * Math.PI) / 180;
      const [px, py] = [Math.cos(angle) * (STROKE / 2), Math.sin(angle) * (STROKE / 2)];
      along(PIN_Z[c], 0.52, 0.25, px, py);
      for (const end of [-0.36, 0.36]) {
        const shape = new THREE.Shape();
        shape.absellipse(0, 0.2, 0.42, 0.8, 0, Math.PI * 2);
        const web = this.mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelSize: 0.02, bevelThickness: 0.02, curveSegments: 32 }), steel, this.crank, named);
        web.rotation.z = angle - Math.PI / 2;
        web.position.z = PIN_Z[c] + end - 0.06;
      }
    }
    const flange: Named = { part: 'propeller_flange' };
    along(3.35, 0.5, 0.42, 0, 0, flange);
    along(3.66, 0.16, 1.0, 0, 0, flange);
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      const bolt = this.mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.3, 6), this.materials.brass, this.crank, flange);
      bolt.rotation.x = Math.PI / 2;
      bolt.position.set(Math.cos(a) * 0.74, Math.sin(a) * 0.74, 3.8);
    }
    this.root.add(this.crank);
  }

  private buildCam() {
    const { steel, brass } = this.materials;
    const named: Named = { part: 'camshaft' };
    const shaft = this.mesh(new THREE.CylinderGeometry(0.13, 0.13, 5.6, 24), steel, this.cam, named);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = -0.1;
    for (const c of CYLINDERS) {
      for (const [kind, dz] of [['intake', 0.36], ['exhaust', -0.36]] as const) {
        const shape = new THREE.Shape();
        shape.absarc(0, 0, 0.19, Math.PI * 0.05, Math.PI * 0.95, true);
        shape.quadraticCurveTo(0, 0.52, 0.187, 0.03);
        const lobe = this.mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: false, curveSegments: 24 }), brass, this.cam, named);
        // The lobe's nose meets the follower when its valve is half way through its opening.
        const peak = kind === 'intake' ? 472 : 247;
        const fires = [1, 3, 2, 4].indexOf(c) * 180;
        const towards = c % 2 ? Math.PI : 0;
        lobe.rotation.z = towards - Math.PI / 2 + ((peak + fires) / 2) * (Math.PI / 180);
        lobe.position.z = PIN_Z[c] + dz - 0.08;
      }
    }
    const gear = this.mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.16, 48), steel, this.cam, named);
    gear.rotation.x = Math.PI / 2;
    gear.position.z = -2.95;
    this.cam.position.y = CAM_Y;
    this.root.add(this.cam);
  }

  private buildCylinder(c: Cylinder) {
    const m = this.materials;
    const up = c % 2 ? 1 : -1;
    const group = new THREE.Group();
    group.rotation.z = outwardAngle(c);
    group.position.z = PIN_Z[c];
    // Local y points out along the bore; `at` takes how far out, how high and how far forward.
    const at = (out: number, high: number, z: number): [number, number, number] => [up * high, out, z];
    const point = (...p: [number, number, number]) => new THREE.Vector3(...at(...p));
    const lathe = (points: [number, number][]) =>
      new THREE.LatheGeometry([...points, points[0]].map(([r, y]) => new THREE.Vector2(r, y)), 64);

    const sleeve = new THREE.Group();
    const barrel: [number, number][] = [[1.14, 1.42], [1.14, 1.56], [0.96, 1.56]];
    for (let i = 0; i < 12; i += 1) {
      const y = 1.66 + i * 0.155;
      barrel.push([0.96, y], [1.13, y], [1.13, y + 0.055], [0.96, y + 0.055]);
    }
    barrel.push([0.96, 3.55], [0.865, 3.55], [0.865, 1.2], [0.9, 1.2], [0.9, 1.42]);
    this.casting(lathe(barrel), m.barrel, sleeve, { part: 'cylinder', cylinder: c });
    group.add(sleeve);

    const head = new THREE.Group();
    const dome: [number, number][] = [];
    for (let i = 0; i < 5; i += 1) {
      const y = 3.42 + i * 0.2;
      dome.push([1.0, y], [1.17, y], [1.17, y + 0.09], [1.0, y + 0.09]);
    }
    dome.push([1.0, 4.45], [0.001, 4.45], [0.001, 3.86], [0.62, 3.84], [0.82, 3.7], [0.865, 3.56], [0.965, 3.56], [0.965, 3.42]);
    this.casting(lathe(dome), m.aluminium, head, { part: 'cylinder', cylinder: c });

    const valves = { intake: new THREE.Group(), exhaust: new THREE.Group() };
    const springs = {} as CylinderRig['springs'];
    const rockers = {} as CylinderRig['rockers'];
    for (const [kind, z] of [['intake', 0.4], ['exhaust', -0.4]] as const) {
      const named: Named = { part: kind === 'intake' ? 'intake_valve' : 'exhaust_valve', cylinder: c };
      const poppet = new THREE.LatheGeometry(
        [[0, 3.83], [0.31, 3.83], [0.31, 3.88], [0.1, 4.02], [0.05, 4.2], [0.05, 5.02], [0, 5.02]].map(([r, y]) => new THREE.Vector2(r, y)), 32);
      this.mesh(poppet, kind === 'intake' ? m.steel : m.exhaust, valves[kind], named);
      valves[kind].position.z = z;
      head.add(valves[kind]);
      // The port, seen from inside: a bend from the valve seat down to the pipe.
      const bend = new THREE.CatmullRomCurve3([point(3.86, 0, z), point(4.08, -0.08, z), point(4.18, -0.45, z), point(4.18, -1.2, z)]);
      head.add(new THREE.Mesh(new THREE.TubeGeometry(bend, 24, 0.25, 20), this.port));

      const coil = Array.from({ length: 90 }, (_, i) => {
        const a = (i / 89) * Math.PI * 2 * 5;
        return new THREE.Vector3(Math.cos(a) * 0.15, (i / 89) * 0.46, Math.sin(a) * 0.15);
      });
      springs[kind] = this.mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coil), 160, 0.026, 6), m.steel, head, named);
      springs[kind].position.set(0, 4.47, z);

      const arm = this.mesh(new THREE.CapsuleGeometry(0.075, 1.12, 6, 14), m.steel, head, named);
      arm.rotation.z = Math.PI / 2;
      arm.position.set(...at(5.06, -0.52, z));
      rockers[kind] = arm;
      this.rod(point(1.5, -1.36, z * 0.9), point(4.5, -1.24, z), 0.085, m.steel, head, { part: 'camshaft' });
    }

    const cover = new THREE.Group();
    const lid = this.box([1.62, 0.8, 1.42], [0, 0, 0], 0.12);
    lid.translate(up * -0.36, 4.86, 0);
    this.casting(lid, m.enamel, cover, { part: 'cylinder', cylinder: c });
    this.hollowCover(cover, up);
    head.add(cover);
    group.add(head);

    for (const position of ['top', 'bottom'] as const) {
      const s = position === 'top' ? 1 : -1;
      const named: Named = { part: 'spark_plug', cylinder: c, position };
      const plug = new THREE.Group();
      this.rod(point(3.78, 0.72 * s, 0), point(3.86, 1.2 * s, 0), 0.1, m.steel, plug, named);
      const nut = this.rod(point(3.86, 1.16 * s, 0), point(3.89, 1.34 * s, 0), 0.17, m.brass, plug, named);
      nut.geometry = new THREE.CylinderGeometry(0.17, 0.17, 0.18, 6);
      this.rod(point(3.89, 1.34 * s, 0), point(3.96, 1.72 * s, 0), 0.09, m.lead, plug, named);
      head.add(plug);
      if (position === 'top') plug.userData.top = true;
    }

    const piston = new THREE.Group();
    const crown: [number, number][] = [[0, CROWN], [0.84, CROWN]];
    for (const y of [0.44, 0.32, 0.2]) crown.push([0.85, y + 0.04], [0.81, y + 0.04], [0.81, y - 0.01], [0.85, y - 0.01]);
    crown.push([0.85, -0.42], [0.74, -0.42], [0.74, 0.12], [0, 0.2]);
    const crownMesh = this.mesh(
      new THREE.LatheGeometry(crown.reverse().map(([r, y]) => new THREE.Vector2(r, y)), 56),
      new THREE.MeshStandardMaterial({ color: '#d3d5cf', metalness: 0.55, roughness: 0.36, side: THREE.DoubleSide }), piston, { part: 'piston', cylinder: c });
    crownMesh.castShadow = true;
    const pin = this.mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.5, 20), m.steel, piston, { part: 'piston', cylinder: c });
    pin.rotation.x = Math.PI / 2;
    group.add(piston);

    const rod = new THREE.Group();
    const named: Named = { part: 'connecting_rod', cylinder: c };
    const ring = (outer: number, inner: number, y: number, depth: number) => {
      const shape = new THREE.Shape().absarc(0, 0, outer, 0, Math.PI * 2);
      shape.holes.push(new THREE.Path().absarc(0, 0, inner, 0, Math.PI * 2, true));
      this.mesh(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 32 }).translate(0, y, -depth / 2), m.steel, rod, named);
    };
    ring(0.42, 0.25, 0, 0.42);
    ring(0.27, 0.16, 2.18, 0.4);
    this.mesh(this.box([0.24, 1.6, 0.26], [0, 1.16, 0], 0.03), m.steel, rod, named);
    group.add(rod);

    const gas = new THREE.Mesh(new THREE.CylinderGeometry(0.855, 0.855, 1, 48, 1, true), new THREE.MeshBasicMaterial({
      transparent: true, opacity: 0.4, depthWrite: false, clippingPlanes: [this.cut], side: THREE.DoubleSide,
    }));
    group.add(gas);
    const spark = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 12), new THREE.MeshBasicMaterial({ color: '#dfeaff' }));
    spark.position.set(...at(3.7, -0.12, 0));
    group.add(spark);

    this.root.add(group);
    this.explodes(sleeve, 0, 1.5, 0);
    this.explodes(head, 0, 2.6, 0);
    this.explodes(cover, 0, 1.1, 0);
    this.rigs[c] = { group, sleeve, head, cover, piston, rod, valves, springs, rockers, gas, spark };
  }

  // The rocker cover is a shell: its inner wall, drawn from inside, turns the solid red block into a painted edge.
  private hollowCover(cover: THREE.Group, up: number) {
    const inner = this.box([1.4, 0.64, 1.2], [0, 0, 0], 0.08);
    inner.translate(up * -0.36, 4.82, 0);
    const mesh = new THREE.Mesh(inner, new THREE.MeshStandardMaterial({
      color: '#6b797e', roughness: 0.7, side: THREE.BackSide, clippingPlanes: [this.cut],
    }));
    cover.add(mesh);
  }

  private buildInduction() {
    const m = this.materials;
    const { pipes } = this;
    for (const c of CYLINDERS) {
      const s = c % 2 ? -1 : 1;
      const z = PIN_Z[c];
      this.tube([[s * 1.0, -2.2, z * 0.7 + 0.2], [s * 2.0, -2.3, z * 0.85 + 0.3], [s * 3.4, -2.15, z + 0.4], [s * 4.1, -1.75, z + 0.4], [s * 4.18, -1.1, z + 0.4]],
        0.19, m.steel, pipes, { part: 'intake_pipe', cylinder: c });
      this.tube([[s * 4.18, -1.1, z - 0.4], [s * 4.16, -1.9, z - 0.4], [s * 3.85, -2.75, z - 0.6], [s * 3.3, -3.05, -2.4], [s * 2.9, -3.15, -3.6]],
        0.21, m.exhaust, pipes, { part: 'exhaust_pipe', cylinder: c });
    }
    this.root.add(pipes);
    this.explodes(pipes, 0, -1.0, 0);

    const carburettor = new THREE.Group();
    const named: Named = { part: 'carburettor' };
    this.mesh(this.box([1.0, 0.5, 1.0], [0, -2.95, 0.2], 0.08), m.brass, carburettor, named);
    const throat = this.mesh(new THREE.CylinderGeometry(0.42, 0.5, 0.5, 40, 1, true), m.magneto, carburettor, named);
    throat.position.set(0, -3.42, 0.2);
    (throat.material as THREE.Material).side = THREE.DoubleSide;
    const bowl = this.mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.55, 36), m.brass, carburettor, named);
    bowl.position.set(0, -2.98, -0.6);
    this.root.add(carburettor);
    this.explodes(carburettor, 0, -1.7, 0);
  }

  private buildMagnetos() {
    const m = this.materials;
    const rear = new THREE.Group();
    this.casting(this.box([2.5, 2.1, 0.45], [0, -0.35, -2.98], 0.08), m.enamel, rear, { part: 'crankcase' });
    for (const side of ['left', 'right'] as const) {
      const s = side === 'right' ? -1 : 1;
      const named: Named = { part: 'magneto', side };
      this.mesh(this.box([0.82, 0.92, 0.75], [s * 0.72, -0.35, -3.58], 0.14), m.magneto, rear, named);
      const cap = this.mesh(new THREE.CylinderGeometry(0.4, 0.43, 0.3, 36), m.lead, rear, named);
      cap.rotation.x = Math.PI / 2;
      cap.position.set(s * 0.72, -0.35, -4.08);
    }
    this.root.add(rear);
    this.explodes(rear, 0, 0, -1.6);

    for (const c of CYLINDERS) {
      const s = c % 2 ? -1 : 1;
      const right = c % 2 === 1;
      const z = PIN_Z[c];
      // The magneto on this side fires the bottom plugs here and the top plugs across.
      const near = right ? -0.72 : 0.72;
      this.tube([[near, -0.55, -4.2], [near * 1.9, -0.9, -4.3], [s * 2.6, -1.7, -3.3], [s * 3.7, -2.2, z - 0.5], [s * 3.98, -1.72, z]],
        0.045, m.lead, this.root, { part: 'spark_plug', cylinder: c, position: 'bottom' });
      this.tube([[-near, -0.1, -4.2], [-near * 0.6, 1.1, -4.0], [s * 1.2, 1.75, -2.9], [s * 3.3, 2.05, z - 0.4], [s * 3.98, 1.72, z]],
        0.045, m.lead, this.topLeads, { part: 'spark_plug', cylinder: c, position: 'top' });
    }
  }

  // Puts every moving part where the crank angle says.
  pose(crank: number, readings: Readings, opened: number, exploded: number) {
    this.cut.constant = 2.4 * (1 - opened);
    const whole = opened < 0.5;
    this.topLeads.visible = whole && exploded < 0.05;
    this.crank.rotation.z = (crank * Math.PI) / 180;
    this.cam.rotation.z = (-crank * Math.PI) / 360;
    this.flame.intensity = 0;
    for (const { object, home, away } of this.drift) object.position.copy(home).addScaledVector(away, exploded);

    for (const c of CYLINDERS) {
      const rig = this.rigs[c];
      const angle = cylinderAngle(crank, c);
      const y = pinDistance(angle);
      rig.piston.position.y = y;
      const turn = Math.PI + ((THROW[c] + crank) * Math.PI) / 180 - outwardAngle(c);
      const [px, py] = [Math.cos(turn) * (STROKE / 2), Math.sin(turn) * (STROKE / 2)];
      rig.rod.position.set(px, py, 0);
      rig.rod.rotation.z = Math.atan2(y - py, -px) - Math.PI / 2;
      for (const [kind, lift] of [['intake', intakeLift(angle)], ['exhaust', exhaustLift(angle)]] as const) {
        rig.valves[kind].position.y = -0.24 * lift;
        rig.springs[kind].scale.y = 1 - 0.46 * lift;
        rig.rockers[kind].rotation.z = Math.PI / 2 + (c % 2 ? 1 : -1) * (0.09 - 0.2 * lift);
      }
      for (const child of rig.head.children) if (child.userData.top) child.visible = whole;

      const top = 3.8;
      const crown = y + CROWN;
      rig.gas.scale.y = Math.max(0.02, top - crown);
      rig.gas.position.y = (top + crown) / 2;
      const alive = Math.max(0, readings.work[c]);
      const fire = burn(angle) * (readings.rpm > 0 ? Math.min(1, alive) : 1);
      const stroke = strokeOf(crank, c);
      const tint = { intake: '#4f9fc4', compression: '#2f6f9c', power: '#e0803a', exhaust: '#5c5650' }[stroke];
      const live = stroke === 'power' && readings.rpm > 0 && alive === 0 ? '#2f6f9c' : tint;
      rig.gas.material.color.set(live).lerp(new THREE.Color('#ffdf9a'), fire);
      rig.gas.material.opacity = (0.38 + 0.5 * fire) * (exploded > 0.02 ? 0 : 1);
      if (fire > 0 && !whole && exploded < 0.02) {
        this.flame.intensity = 30 * fire;
        this.flame.position.set(c % 2 ? -3.62 : 3.62, 0, PIN_Z[c]);
      }
      const sincespark = (angle + 25) % 720;
      rig.spark.visible = sincespark < 16 && exploded < 0.02 && (readings.rpm === 0 || alive > 0);
    }
  }

  private matches(named: Named, pointer: Pointer) {
    return named.part === pointer.part && (!pointer.cylinder || !named.cylinder || named.cylinder === pointer.cylinder)
      && (!pointer.side || !named.side || named.side === pointer.side)
      && (!pointer.position || !named.position || named.position === pointer.position);
  }

  highlight(pointer: Pointer | null) {
    this.lit.forEach(({ mesh, material }) => { mesh.material = material; });
    this.lit = [];
    // The bottom plugs sit behind the pipes, which step aside while one is shown.
    this.pipes.visible = !(pointer?.part === 'spark_plug' && pointer.position === 'bottom');
    if (!pointer) return;
    for (const mesh of this.pickable) {
      if (!this.matches(mesh.userData.named, pointer)) continue;
      const material = mesh.material as THREE.MeshStandardMaterial;
      const bright = material.clone();
      bright.emissive.set('#f0c020');
      bright.emissiveIntensity = 0.62;
      this.lit.push({ mesh, material });
      mesh.material = bright;
    }
  }

  // Where a part is now, for the label's line and for the camera.
  anchor(pointer: Pointer): THREE.Vector3 {
    const c = pointer.cylinder ?? 1;
    const rig = this.rigs[c];
    const inCylinder = (object: THREE.Object3D, out: number, z = 0) => object.localToWorld(new THREE.Vector3(0, out, z));
    const world = (x: number, y: number, z: number) => this.root.localToWorld(new THREE.Vector3(x, y, z));
    const s = c % 2 ? -1 : 1;
    const spread = this.drift.find((d) => d.object === rig.head)!;
    const slide = spread.object.position.y - spread.home.y;
    switch (pointer.part) {
      case 'piston': return inCylinder(rig.piston, CROWN);
      case 'connecting_rod': return inCylinder(rig.rod, 1.1);
      case 'cylinder': return inCylinder(rig.sleeve, 2.6);
      case 'intake_valve': return inCylinder(rig.valves.intake, 3.95);
      case 'exhaust_valve': return inCylinder(rig.valves.exhaust, 3.95);
      case 'spark_plug': return world(s * (3.9 + slide), pointer.position === 'top' ? 1.35 : -1.35, PIN_Z[c]);
      case 'magneto': return world(pointer.side === 'left' ? 0.72 : -0.72, -0.1, -3.7);
      case 'camshaft': return world(0, CAM_Y, 0);
      case 'carburettor': return world(0, -3.0, 0.4);
      case 'intake_pipe': return world(s * 3.4, -2.15, PIN_Z[c] + 0.4);
      case 'exhaust_pipe': return world(s * 3.85, -2.7, PIN_Z[c] - 0.6);
      case 'oil_sump': return world(0.9, -2.1, 1.6);
      case 'crankcase': return world(1.3, 0, 2.6);
      case 'propeller_flange': return world(0, 0.5, 3.7);
      case 'crankshaft': return world(0, 0.2, 0);
    }
  }
}
