import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Engine, Part, Pointer } from '../engine/engine.ts';
import { EngineModel, type Named } from './model.ts';

export const SLOWDOWN = 40;

const HOME = { from: new THREE.Vector3(-6.9, 10.2, 10.1), at: new THREE.Vector3(-0.1, -0.75, 0) };
// Parts under the engine or behind it need the camera to go there.
const LOOK: Partial<Record<Part, [number, number, number]>> = {
  magneto: [-3, 3.6, -7], carburettor: [-4, -3, 6], oil_sump: [5, -1.6, 6], camshaft: [-3, 6, 4], exhaust_pipe: [0, -2.2, 6],
  intake_pipe: [0, -2.2, 6], propeller_flange: [-3, 2.6, 6.5], crankshaft: [-1.5, 6.6, 3],
};

export interface LabelSpot { x: number; y: number; visible: boolean }

export class Stage {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  private controls: OrbitControls;
  private model = new EngineModel();
  private flight: { from: THREE.Vector3; at: THREE.Vector3 } | null = null;
  private opened = 0;
  private exploded = 0;
  private last = performance.now();
  private frame = 0;
  private pointer: Pointer | null = null;
  private apart = false;
  private stop: () => void;
  private calm = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly host: HTMLElement;
  private readonly engine: Engine;
  private readonly onLabel: (spot: LabelSpot) => void;

  constructor(host: HTMLElement, engine: Engine, onLabel: (spot: LabelSpot) => void) {
    this.host = host;
    this.engine = engine;
    this.onLabel = onLabel;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.localClippingEnabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    host.append(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    const sun = new THREE.DirectionalLight('#fff6e2', 2.6);
    sun.position.set(-6, 14, 7);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 34 });
    this.scene.add(sun, this.model.root);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ color: '#1c2a20', opacity: 0.34 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -4.4;
    floor.receiveShadow = true;
    this.scene.add(floor);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    Object.assign(this.controls, { enableDamping: true, enablePan: false, minDistance: 5, maxDistance: 26, maxPolarAngle: 2.2 });
    this.controls.addEventListener('start', () => { this.flight = null; });
    this.camera.position.copy(HOME.from);
    this.controls.target.copy(HOME.at);

    const resize = new ResizeObserver(() => this.resize());
    resize.observe(host);
    this.resize();
    const unsubscribe = engine.subscribe(() => this.sync());
    const canvas = this.renderer.domElement;
    let pressed: [number, number] | null = null;
    const down = (e: PointerEvent) => { pressed = [e.clientX, e.clientY]; };
    const up = (e: PointerEvent) => {
      if (pressed && Math.hypot(e.clientX - pressed[0], e.clientY - pressed[1]) < 5) this.pick(e);
      pressed = null;
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointerup', up);
    this.renderer.setAnimationLoop(() => this.draw());
    this.stop = () => {
      resize.disconnect();
      unsubscribe();
      this.renderer.setAnimationLoop(null);
      this.renderer.dispose();
      canvas.remove();
    };
  }

  dispose() { this.stop(); }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // A narrow window steps back instead of cropping the cylinders.
    this.camera.fov = w / h < 1.35 ? Math.min(62, 32 * (1.35 / (w / h))) : 32;
    this.camera.updateProjectionMatrix();
  }

  private sync() {
    const { pointer, exploded } = this.engine.snapshot();
    const apart = exploded > 0;
    if (pointer === this.pointer && apart === this.apart) return;
    const moved = pointer !== this.pointer;
    this.pointer = pointer;
    this.apart = apart;
    if (moved) this.model.highlight(pointer);
    if (!pointer) { this.home(); return; }
    const at = this.model.anchor(pointer);
    const away = LOOK[pointer.part] ?? [Math.sign(at.x) * 2.2 || -2.2, pointer.position === 'bottom' ? -3.6 : 6.2, 4.2];
    this.flight = { at, from: at.clone().add(new THREE.Vector3(...away).multiplyScalar(1.35)) };
  }

  // The whole engine in view, from further back once it is taken apart.
  private home() {
    const back = HOME.from.clone().sub(HOME.at).multiplyScalar(this.apart ? 1.55 : 1);
    this.flight = { from: back.add(HOME.at), at: HOME.at.clone() };
  }

  private pick(e: PointerEvent) {
    const box = this.renderer.domElement.getBoundingClientRect();
    const spot = new THREE.Vector2(((e.clientX - box.left) / box.width) * 2 - 1, -((e.clientY - box.top) / box.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(spot, this.camera);
    const hit = ray.intersectObjects(this.model.pickable, false)
      .find((h) => h.object.visible && !(h.object.userData.clipped && h.point.y > this.model.cut.constant));
    this.engine.point(hit ? { ...(hit.object.userData.named as Named) } : null);
  }

  private draw() {
    const now = performance.now();
    const seconds = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.frame += 1;
    this.engine.tick(seconds, SLOWDOWN);
    const state = this.engine.snapshot();
    const readings = this.engine.readings();
    const ease = this.calm.matches ? 1 : 1 - Math.exp(-seconds * 3.4);
    this.opened += ((state.sectioned ? 1 : 0) - this.opened) * ease;
    this.exploded += (state.exploded - this.exploded) * ease;
    this.model.pose(state.crank, readings, this.opened, this.exploded);

    const shake = this.calm.matches ? 0 : Math.min(1, readings.rpm / 1500) * (0.004 + 0.05 * readings.roughness);
    this.model.root.position.set(Math.sin(now / 17) * shake, Math.cos(now / 13) * shake * 0.7, 0);

    if (this.flight) {
      this.camera.position.lerp(this.flight.from, ease);
      this.controls.target.lerp(this.flight.at, ease);
      if (this.camera.position.distanceTo(this.flight.from) < 0.02) this.flight = null;
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);

    if (state.pointer) {
      const p = this.model.anchor(state.pointer).project(this.camera);
      const { clientWidth: w, clientHeight: h } = this.host;
      this.onLabel({ x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h, visible: p.z < 1 && Math.abs(p.x) < 1.1 && Math.abs(p.y) < 1.1 });
    }
  }
}
