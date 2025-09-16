import * as THREE from "three";
import type { LocalizationPose } from "./immersal";

export interface ARInitOptions {
  videoEl: HTMLVideoElement;
  canvasEl: HTMLCanvasElement;
}

export interface PlacedObject {
  id: string;
  object3D: THREE.Object3D;
}

export class ARScene {
  private readonly videoEl: HTMLVideoElement;
  private readonly canvasEl: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly worldRoot: THREE.Group; // Updated from localization pose
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private animationHandle: number | null = null;
  private placedObjects: PlacedObject[] = [];
  private resizeObserver?: ResizeObserver;
  private dragging: {
    active: boolean;
    object: THREE.Object3D | null;
    dragPlane: THREE.Plane; // world-space plane
    grabOffset: THREE.Vector3; // object-space offset from its origin to hit point
  } = { active: false, object: null, dragPlane: new THREE.Plane(), grabOffset: new THREE.Vector3() };

  constructor(options: ARInitOptions) {
    this.videoEl = options.videoEl;
    this.canvasEl = options.canvasEl;

    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvasEl, alpha: true, antialias: true, preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(window.devicePixelRatio);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.01, 1000);
    this.worldRoot = new THREE.Group();
    this.worldRoot.matrixAutoUpdate = false;
    this.scene.add(this.worldRoot);

    // Lighting
    const ambient = new THREE.AmbientLight(0xffffff, 0.6);
    const dir = new THREE.DirectionalLight(0xffffff, 0.6);
    dir.position.set(1, 2, 1);
    this.scene.add(ambient, dir);

    // A simple ground grid to visualize origin when no real pose is present
    const grid = new THREE.GridHelper(4, 8);
    this.worldRoot.add(grid);

    this.handleResize();
    window.addEventListener("resize", () => this.handleResize());
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.canvasEl);
  }

  start() {
    const loop = () => {
      this.animationHandle = requestAnimationFrame(loop);
      this.renderer.render(this.scene, this.camera);
    };
    loop();
  }

  stop() {
    if (this.animationHandle !== null) {
      cancelAnimationFrame(this.animationHandle);
      this.animationHandle = null;
    }
  }

  updateLocalizationPose(pose: LocalizationPose) {
    // worldFromCamera is a 4x4 in column-major order
    const m = new THREE.Matrix4();
    m.fromArray(pose.worldFromCamera);
    // Camera should be the inverse of worldFromCamera
    const cameraFromWorld = new THREE.Matrix4().copy(m).invert();
    this.camera.matrixAutoUpdate = false;
    this.camera.matrix.copy(cameraFromWorld);
    this.camera.matrix.decompose(this.camera.position, this.camera.quaternion, this.camera.scale);
  }

  addPlacedBoxAtScreenPoint(clientX: number, clientY: number): PlacedObject | null {
    // Raycast against a horizontal plane at y = 0 in world space of worldRoot
    const rect = this.canvasEl.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * 2 - 1;
    const y = -(((clientY - rect.top) / rect.height) * 2 - 1);
    this.pointerNdc.set(x, y);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);

    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hitPoint = new THREE.Vector3();
    const hit = this.raycaster.ray.intersectPlane(plane, hitPoint);
    if (!hit) return null;

    const box = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.2, 0.2),
      new THREE.MeshStandardMaterial({ color: 0x00c2ff })
    );
    box.position.copy(hitPoint);
    this.worldRoot.add(box);

    const placed: PlacedObject = { id: crypto.randomUUID(), object3D: box };
    this.placedObjects.push(placed);
    return placed;
  }

  createBoxFromTransform(transform: {
    position: { x: number; y: number; z: number };
    rotationEulerDeg: { x: number; y: number; z: number };
    scale: { x: number; y: number; z: number };
  }): PlacedObject {
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.2, 0.2),
      new THREE.MeshStandardMaterial({ color: 0x00c2ff })
    );
    box.position.set(transform.position.x, transform.position.y, transform.position.z);
    const euler = new THREE.Euler(
      THREE.MathUtils.degToRad(transform.rotationEulerDeg.x),
      THREE.MathUtils.degToRad(transform.rotationEulerDeg.y),
      THREE.MathUtils.degToRad(transform.rotationEulerDeg.z),
      "XYZ"
    );
    box.quaternion.setFromEuler(euler);
    box.scale.set(transform.scale.x, transform.scale.y, transform.scale.z);
    this.worldRoot.add(box);
    const placed: PlacedObject = { id: crypto.randomUUID(), object3D: box };
    this.placedObjects.push(placed);
    return placed;
  }

  serializeObjectTransform(obj: THREE.Object3D) {
    const euler = new THREE.Euler().setFromQuaternion(obj.quaternion, "XYZ");
    return {
      position: { x: obj.position.x, y: obj.position.y, z: obj.position.z },
      rotationEulerDeg: {
        x: THREE.MathUtils.radToDeg(euler.x),
        y: THREE.MathUtils.radToDeg(euler.y),
        z: THREE.MathUtils.radToDeg(euler.z),
      },
      scale: { x: obj.scale.x, y: obj.scale.y, z: obj.scale.z },
    } as const;
  }

  clearAllPlaced() {
    for (const p of this.placedObjects) {
      this.worldRoot.remove(p.object3D);
    }
    this.placedObjects = [];
  }

  getPlacedObjects(): PlacedObject[] {
    return this.placedObjects.slice();
  }

  findObjectAtScreenPoint(clientX: number, clientY: number): THREE.Object3D | null {
    const rect = this.canvasEl.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * 2 - 1;
    const y = -(((clientY - rect.top) / rect.height) * 2 - 1);
    this.pointerNdc.set(x, y);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const meshes: THREE.Object3D[] = [];
    for (const p of this.placedObjects) meshes.push(p.object3D);
    const hits = this.raycaster.intersectObjects(meshes, true);
    if (hits.length === 0) return null;
    return hits[0].object;
  }

  beginDrag(clientX: number, clientY: number, object: THREE.Object3D): boolean {
    const rect = this.canvasEl.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * 2 - 1;
    const y = -(((clientY - rect.top) / rect.height) * 2 - 1);
    this.pointerNdc.set(x, y);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    // Define a drag plane parallel to ground (y=0)
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hitPoint = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(plane, hitPoint)) return false;
    this.dragging.active = true;
    this.dragging.object = object;
    this.dragging.dragPlane = plane;
    // grab offset in object space
    const objWorldInv = new THREE.Matrix4().copy(object.matrixWorld).invert();
    this.dragging.grabOffset.copy(hitPoint).applyMatrix4(objWorldInv);
    return true;
  }

  updateDrag(clientX: number, clientY: number) {
    if (!this.dragging.active || !this.dragging.object) return;
    const rect = this.canvasEl.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * 2 - 1;
    const y = -(((clientY - rect.top) / rect.height) * 2 - 1);
    this.pointerNdc.set(x, y);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hitPoint = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.dragging.dragPlane, hitPoint)) return;
    // compute new world position such that object local grab point lands on hitPoint
    const obj = this.dragging.object;
    const localGrab = this.dragging.grabOffset.clone();
    const localGrabWorld = obj.localToWorld(localGrab.clone());
    const delta = new THREE.Vector3().subVectors(hitPoint, localGrabWorld);
    obj.position.add(delta);
  }

  endDrag() {
    this.dragging.active = false;
    this.dragging.object = null;
  }

  rotateSelected(object: THREE.Object3D, deltaDegY: number) {
    const deltaRad = THREE.MathUtils.degToRad(deltaDegY);
    object.rotateY(deltaRad);
  }

  scaleSelected(object: THREE.Object3D, factor: number) {
    object.scale.multiplyScalar(factor);
  }

  removeObject(target: THREE.Object3D) {
    const idx = this.placedObjects.findIndex(p => p.object3D === target);
    if (idx >= 0) {
      this.worldRoot.remove(this.placedObjects[idx].object3D);
      this.placedObjects.splice(idx, 1);
    }
  }

  private handleResize() {
    const width = this.canvasEl.clientWidth || window.innerWidth;
    const height = this.canvasEl.clientHeight || window.innerHeight;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }
}

