import './style.css';
import { ImmersalClient } from './immersal';
import { ARScene } from './ar';
import type * as THREE from 'three';

const videoEl = document.getElementById('camera') as HTMLVideoElement;
const canvasEl = document.getElementById('three') as HTMLCanvasElement;
const statusEl = document.getElementById('status') as HTMLSpanElement;
const tokenEl = document.getElementById('token') as HTMLInputElement;
const mapIdEl = document.getElementById('mapId') as HTMLInputElement;
const btnStart = document.getElementById('btnStart') as HTMLButtonElement;
const btnStop = document.getElementById('btnStop') as HTMLButtonElement;
const btnPlace = document.getElementById('btnPlace') as HTMLButtonElement;
const btnRotateL = document.getElementById('btnRotateL') as HTMLButtonElement;
const btnRotateR = document.getElementById('btnRotateR') as HTMLButtonElement;
const btnScaleUp = document.getElementById('btnScaleUp') as HTMLButtonElement;
const btnScaleDown = document.getElementById('btnScaleDown') as HTMLButtonElement;
const btnDelete = document.getElementById('btnDelete') as HTMLButtonElement;
const btnSaveContent = document.getElementById('btnSaveContent') as HTMLButtonElement;
const btnRefreshContent = document.getElementById('btnRefreshContent') as HTMLButtonElement;
const contentListEl = document.getElementById('contentList') as HTMLUListElement;

let ar: ARScene | null = null;
let immersal: ImmersalClient | null = null;
let selected: THREE.Object3D | null = null;
let isDragging = false;

async function startCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
  videoEl.srcObject = stream;
  await videoEl.play();
}

function stopCamera() {
  const stream = videoEl.srcObject as MediaStream | null;
  if (!stream) return;
  for (const t of stream.getTracks()) t.stop();
  videoEl.srcObject = null;
}

function setStatus(text: string) {
  statusEl.textContent = text;
}

async function start() {
  const token = tokenEl.value.trim();
  const mapId = Number(mapIdEl.value);
  if (!token || !mapId) {
    setStatus('Укажите token и mapId');
    return;
  }

  await startCamera();
  ar = new ARScene({ videoEl, canvasEl });
  ar.start();

  immersal = new ImmersalClient({ token, mapId, baseUrl: '' });
  await immersal.startLocalization(videoEl, (pose) => {
    ar?.updateLocalizationPose(pose);
    setStatus(`Localized. acc=${pose.accuracyMeters ?? 0}m`);
  });
}

async function stop() {
  immersal?.stopLocalization();
  ar?.stop();
  stopCamera();
  setStatus('Stopped');
}

function place() {
  if (!ar) return;
  const placed = ar.addPlacedBoxAtScreenPoint(window.innerWidth / 2, window.innerHeight / 2);
  if (placed) setStatus('Object placed');
}

function selectAtCenter() {
  if (!ar) return;
  // simplistic: pick nearest object to center ray
  const obj = ar.findObjectAtScreenPoint(window.innerWidth / 2, window.innerHeight / 2);
  selected = obj;
  setStatus(selected ? 'Selected object' : 'No object under center');
}

async function refreshContent() {
  if (!immersal) return;
  const items = await immersal.listContent();
  renderContentList(items);
}

function renderContentList(items: any[]) {
  contentListEl.innerHTML = '';
  for (const item of items) {
    const li = document.createElement('li');
    li.textContent = `${item.name} (${item.id})`;
    const del = document.createElement('button');
    del.textContent = 'Delete';
    del.addEventListener('click', async () => {
      await immersal?.deleteContent(item.id);
      await refreshContent();
    });
    const load = document.createElement('button');
    load.textContent = 'Load';
    load.addEventListener('click', async () => {
      if (!ar) return;
      ar.createBoxFromTransform(item.transform);
      setStatus('Content loaded');
    });
    const update = document.createElement('button');
    update.textContent = 'Update from selected';
    update.addEventListener('click', async () => {
      if (!ar || !immersal) return;
      if (!selected) selectAtCenter();
      if (!selected) { setStatus('No selection'); return; }
      const transform = ar.serializeObjectTransform(selected);
      await immersal.updateContent({ ...item, transform });
      await refreshContent();
      setStatus('Content updated');
    });
    li.appendChild(load);
    li.appendChild(update);
    li.appendChild(del);
    contentListEl.appendChild(li);
  }
}

async function saveCurrent() {
  if (!ar || !immersal) return;
  const name = `obj-${Date.now()}`;
  const last = ar.getPlacedObjects().at(-1)?.object3D;
  const target = selected ?? last;
  if (!target) { setStatus('Nothing to save'); return; }
  const transform = ar.serializeObjectTransform(target);
  await immersal.createContent({ mapId: (immersal as any).mapId ?? Number(mapIdEl.value), name, transform });
  await refreshContent();
}

btnStart.addEventListener('click', start);
btnStop.addEventListener('click', stop);
btnPlace.addEventListener('click', place);
btnRefreshContent.addEventListener('click', refreshContent);
btnSaveContent.addEventListener('click', saveCurrent);
btnRotateL.addEventListener('click', () => { if (ar && selected) { ar.rotateSelected(selected, -15); } else { selectAtCenter(); }});
btnRotateR.addEventListener('click', () => { if (ar && selected) { ar.rotateSelected(selected, 15); } else { selectAtCenter(); }});
btnScaleUp.addEventListener('click', () => { if (ar && selected) { ar.scaleSelected(selected, 1.1); } else { selectAtCenter(); }});
btnScaleDown.addEventListener('click', () => { if (ar && selected) { ar.scaleSelected(selected, 0.9); } else { selectAtCenter(); }});
btnDelete.addEventListener('click', () => { if (ar) { if (!selected) selectAtCenter(); if (selected) { ar.removeObject(selected); selected = null; }}});

const savedToken = localStorage.getItem('immersal-token');
const savedMapId = localStorage.getItem('immersal-mapId');
if (savedToken) tokenEl.value = savedToken;
if (savedMapId) mapIdEl.value = savedMapId;
tokenEl.addEventListener('change', () => localStorage.setItem('immersal-token', tokenEl.value));
mapIdEl.addEventListener('change', () => localStorage.setItem('immersal-mapId', mapIdEl.value));

// Canvas interactions: select and drag
canvasEl.addEventListener('pointerdown', (ev) => {
  if (!ar) return;
  const obj = ar.findObjectAtScreenPoint(ev.clientX, ev.clientY);
  if (obj) {
    selected = obj;
    isDragging = ar.beginDrag(ev.clientX, ev.clientY, obj);
    (ev.target as HTMLElement).setPointerCapture(ev.pointerId);
  } else {
    selected = null;
  }
});

canvasEl.addEventListener('pointermove', (ev) => {
  if (!ar) return;
  if (isDragging) {
    ar.updateDrag(ev.clientX, ev.clientY);
  }
});

canvasEl.addEventListener('pointerup', (ev) => {
  if (!ar) return;
  if (isDragging) {
    ar.endDrag();
    isDragging = false;
    (ev.target as HTMLElement).releasePointerCapture?.(ev.pointerId);
  }
});
