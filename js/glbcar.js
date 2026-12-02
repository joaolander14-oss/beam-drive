// ============================================================
//  Carros com modelo 3D real (.glb convertido no Blender por tools/convert_car.py).
//  Usa o CarModel como base (rodas físicas, faróis de feixe, peças externas que quebram) e troca a carroceria pelo modelo 3D:
//  pintura recolorida, luzes (freio/ré/setas/faróis) ligadas às do jogo e amassados nos vértices da própria malha.
// ============================================================
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { CarModel } from './carmodel.js';
import { CARS, ENGINES } from './data.js';

// arquivos em models/ (+ .json com eixos e dimensões, gerado pelo script do Blender)
export const GLB = {
  ferrari458: { file: 'models/ferrari458.glb', paint: /^body_color$/i, credit: 'Ferrari 458 Italia — vicenzo81 (CC BY 4.0), via three.js' },
  concept: { file: 'models/concept.glb', paint: /^paint/i, credit: 'Free Concept Car — Unity Fan (CC0), via Khronos glTF-Sample-Assets' },
  porsche930: { file: 'models/porsche930.glb', paint: /^paint$/i, credit: 'FREE 1975 Porsche 911 (930) Turbo — Lionsharp Studios (CC BY 4.0), Sketchfab' },
  milktruck: { file: 'models/milktruck.glb', paint: /^truck$/i, credit: 'Cesium Milk Truck — Cesium (CC BY 4.0), via Khronos glTF-Sample-Assets' },
};
const LIGHT = { tail: /taillight_glass|brakelight|^lights_red/i, head: /projector_glass|^headlight/i, sig: /turn_signal|signallight/i };

// carros que usam os modelos acima (além dos que já existem no jogo)
if (CARS.f458) CARS.f458.glb = 'ferrari458';
if (CARS.p930) CARS.p930.glb = 'porsche930';
if (CARS.mclaren720 && !CARS.concept) CARS.concept = { ...CARS.mclaren720, name: 'Carro Conceito (supercarro)', sub: 'Conceito · 720 cv · modelo 3D CC0', cls: 'Conceito', brand: 'Conceito', glb: 'concept', color: '#b8202a' };
if (CARS.kombi && !CARS.milktruck) CARS.milktruck = { ...CARS.kombi, name: 'Caminhão de Leite 1950 (Cesium)', sub: 'Clássico · utilitário · modelo 3D CC BY', cls: 'Clássico', brand: 'Cesium', glb: 'milktruck', color: '#e8e8e8', L: 5.0, W: 2.0, H: 2.4, WB: 2.9, mass: 2200 };

// Só o modelo do carro em uso fica na memória: ao trocar de carro, o modelo antigo é descartado (após alguns segundos, para
// não recarregar à toa se você voltar logo), e nada é baixado antes de o carro ser escolhido.
const loader = new GLTFLoader(), cache = new Map();
loader.setDRACOLoader(new DRACOLoader().setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/libs/draco/gltf/'));   // modelos comprimidos (~1 MB cada)
function loadGlb(key) {
  let e = cache.get(key);
  if (!e) {
    const def = GLB[key];
    e = { refs: 0, timer: 0, p: Promise.all([loader.loadAsync(def.file), fetch(def.file.replace(/\.glb$/, '.json')).then(r => r.json())]).then(([g, info]) => ({ scene: g.scene, info })) };
    e.p.catch(() => cache.delete(key)); cache.set(key, e);
  }
  e.refs++; clearTimeout(e.timer);
  return e.p;
}
function releaseGlb(key) {
  const e = cache.get(key); if (!e) return;
  if (--e.refs > 0) return;
  e.timer = setTimeout(() => {
    if (e.refs > 0 || cache.get(key) !== e) return;
    cache.delete(key);
    e.p.then(({ scene }) => scene.traverse(o => { if (o.isMesh) { o.geometry.dispose(); for (const m of [].concat(o.material)) { for (const k in m) if (m[k] && m[k].isTexture) m[k].dispose(); m.dispose(); } } })).catch(() => {});
  }, 20000);
}

export class GlbCarModel extends CarModel {
  constructor(spec, cfg) {
    super(spec, cfg);
    this.glb = null; this.dentSets = [];
    this._key = spec.car.glb;
    loadGlb(this._key).then(d => this.attach(d)).catch(e => console.warn('modelo 3D indisponível, usando carroceria padrão:', e.message || e));
  }

  attach({ scene, info }) {
    if (this._disposed) return;
    const { spec, car } = this, def = GLB[car.glb];
    const g = new THREE.Group(), root = scene.clone(true);
    this.paintMats = []; this.lightMats = { tail: [], head: [], sig: [] };
    root.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true; o.frustumCulled = true;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const cl = mats.map(m => {
        const n = m.name || '';
        if (def.paint.test(n)) { const c = m.clone(); c.color.set(this.cfg.paint); this.paintMats.push(c); return c; }
        for (const k in LIGHT) if (LIGHT[k].test(n)) { const c = m.clone(); this.lightMats[k].push(c); return c; }
        return m;
      });
      o.material = Array.isArray(o.material) ? cl : cl[0];
    });
    g.add(root);
    // alinha eixos: eixo dianteiro do modelo (x = +wb/2) fica no eixo dianteiro da física
    const k = spec.WB / info.wheelbase; g.scale.setScalar(k);
    g.position.set(spec.a - k * info.wheelbase / 2, -spec.cgH, 0);
    this.root.add(g); this.glb = g; this.glbRoot = root; this.glbK = k;
    // esconde a carroceria procedural (mantém as peças externas que quebram: asa, splitter, etc.)
    for (const m of [...this.low.meshes, ...this.gh.meshes]) m.visible = false;
    const keep = new Set(this.details.filter(d => d.part).map(d => d.mesh));
    for (const ch of this.bodyGroup.children) if (!keep.has(ch)) ch.visible = false;
    for (const d of this.details) if (!d.part) d.mesh.visible = false;
    this.root.traverse(o => { if (o.isSpotLight) o.position.y = Math.max(o.position.y, -spec.cgH + 0.55); });
  }

  setPaint(hex) { super.setPaint(hex); if (this.paintMats) for (const m of this.paintMats) m.color.set(hex); }

  update(v, dt, extras) {
    super.update(v, dt, extras);
    if (!this.glb) return;
    const L = this.lightMats;
    for (const m of L.head) { m.emissive = m.emissive || new THREE.Color(); m.emissive.set(0xfff2d0); m.emissiveIntensity = this.lensMat.emissiveIntensity * 0.9; }
    for (const m of L.tail) { m.emissive = m.emissive || new THREE.Color(); m.emissive.set(0xff1010); m.emissiveIntensity = this.tailMat.emissiveIntensity * 0.9; }
    if (this.sigMat) L.sig.forEach((m, i) => { m.emissive = m.emissive || new THREE.Color(); m.emissive.set(0xff9a10); m.emissiveIntensity = this.sigMat[i % 2].emissiveIntensity; });
  }

  // ---- amassados: desloca os vértices da própria malha do modelo ----
  dentLocal(lp, ln, speed) {
    if (!this.glb) { super.dentLocal(lp, ln, speed); return; }
    this.root.updateMatrixWorld(true);
    const e = Math.max(0, speed - 1.2), depth = Math.min(1.2, Math.max(0.01, 0.0075 * Math.pow(e, 1.45))), rad = Math.min(2.3, Math.max(0.55, 0.55 + 0.055 * speed)), maxD = 0.35 + depth * 1.25;
    const pW = lp.clone().applyMatrix4(this.root.matrixWorld), dW = ln.clone().applyQuaternion(this.root.quaternion).normalize();
    const hits = [pW];
    if (speed > 7 && Math.abs(ln.x) > 0.6) for (const sz of [-1, 1]) hits.push(new THREE.Vector3(lp.x, lp.y, lp.z + sz * this.car.W * 0.36).applyMatrix4(this.root.matrixWorld));
    const k = this.glbK, tmp = new THREE.Vector3(), inv = new THREE.Matrix4();
    this.glbRoot.traverse(o => {
      if (!o.isMesh || (o.material && o.material.transparent && !/glass/i.test(o.material.name || ''))) return;
      const geo = o.geometry; if (!geo.attributes.position) return;
      if (!o.userData.dent) { o.geometry = geo.clone(); o.userData.dent = { rest: o.geometry.attributes.position.array.slice(), geo: o.geometry }; this.dentSets.push(o); }
      const pos = o.geometry.attributes.position, st = o.userData.dent; if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      inv.copy(o.matrixWorld).invert();
      const dL = dW.clone().transformDirection(inv).normalize(), sc = new THREE.Vector3().setFromMatrixScale(o.matrixWorld).x || 1;
      let any = false;
      for (let h = 0; h < hits.length; h++) {
        const pL = hits[h].clone().applyMatrix4(inv), rl = rad / sc, dep = depth * (h ? 0.7 : 1) / sc, mx = maxD / sc;
        const bs = o.geometry.boundingSphere; if (pL.distanceTo(bs.center) > bs.radius + rl) continue;
        const a = pos.array, r0 = st.rest;
        for (let i = 0; i < a.length; i += 3) {
          const dx = a[i] - pL.x, dy = a[i + 1] - pL.y, dz = a[i + 2] - pL.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (d > rl) continue;
          const f = Math.pow(1 - d / rl, 1.5);
          let nx = a[i] + dL.x * dep * f, ny = a[i + 1] + dL.y * dep * f, nz = a[i + 2] + dL.z * dep * f;
          const ox = nx - r0[i], oy = ny - r0[i + 1], oz = nz - r0[i + 2], od = Math.sqrt(ox * ox + oy * oy + oz * oz);
          if (od > mx) { const q = mx / od; nx = r0[i] + ox * q; ny = r0[i + 1] + oy * q; nz = r0[i + 2] + oz * q; }
          a[i] = nx; a[i + 1] = ny; a[i + 2] = nz; any = true;
        }
      }
      if (any) { pos.needsUpdate = true; o.geometry.computeVertexNormals(); o.geometry.computeBoundingSphere(); }
    });
    // peças soltas/deslocadas (retrovisores etc. do modelo base ficam; as peças externas procedurais seguem o CarModel)
    super.dentLocal(lp, ln, speed);
  }

  repair() {
    super.repair();
    for (const o of this.dentSets) { const st = o.userData.dent; st.geo.attributes.position.array.set(st.rest); st.geo.attributes.position.needsUpdate = true; st.geo.computeVertexNormals(); st.geo.computeBoundingSphere(); }
  }

  dispose() { if (!this._disposed) releaseGlb(this._key); this._disposed = true; if (this.glb) this.root.remove(this.glb); super.dispose(); for (const o of this.dentSets) o.userData.dent.geo.dispose(); }   // a malha base é compartilhada (cache): só descarta as cópias amassáveis
}

// escolhe o modelo certo para o carro
export function makeCarModel(spec, cfg, BikeModel, CarModelBase) {
  if (spec.car.bike) return new BikeModel(spec, cfg);
  if (spec.car.glb && GLB[spec.car.glb]) return new GlbCarModel(spec, cfg);
  return new CarModelBase(spec, cfg);
}
