// Snow spray, sparks, falling snow, carve trails, the avalanche and falling ice.
import * as THREE from 'three';
import * as C from './course.js';
import { at } from './world.js';
import { clamp, lerp, rng, noise } from './util.js';
import { mergeStatic } from './merge.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export class Particles {
  constructor(scene, max, { additive = false, layer = 0, gravity = 9, drag = 1.5 } = {}) {
    this.max = max; this.i = 0; this.gravity = gravity; this.drag = drag;
    this.pos = new Float32Array(max * 3); this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max); this.dur = new Float32Array(max); this.size = new Float32Array(max * 2); this.col = new Float32Array(max * 3); this.a = new Float32Array(max);
    const g = this.geo = new THREE.BufferGeometry();
    const attr = (arr, n) => new THREE.BufferAttribute(arr, n).setUsage(THREE.DynamicDrawUsage);
    this.sz = new Float32Array(max);
    g.setAttribute('position', attr(this.pos, 3)); g.setAttribute('color', attr(this.col, 3)); g.setAttribute('psize', attr(this.sz, 1)); g.setAttribute('alpha', attr(this.a, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, vertexColors: true,
      uniforms: { scale: { value: 500 } },
      vertexShader: `attribute float psize; attribute float alpha; uniform float scale; varying vec3 vC; varying float vA;
        void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*mv; gl_PointSize = min(psize*scale/max(0.5,-mv.z), 180.0); vC=color; vA=alpha*smoothstep(0.6,2.5,-mv.z); }`,
      fragmentShader: `varying vec3 vC; varying float vA;
        void main(){ vec2 p = gl_PointCoord-0.5; float d = 1.0-smoothstep(0.12,0.5,length(p)); if(d*vA<0.01) discard; gl_FragColor = vec4(vC, d*vA); }`,
    });
    this.mat = mat;
    this.points = new THREE.Points(g, mat); this.points.frustumCulled = false; this.points.layers.set(layer); scene.add(this.points);
  }
  emit(p, v, color, size, life, grow = 0, alpha = 1) {
    const i = this.i = (this.i + 1) % this.max, j = i * 3;
    this.pos[j] = p.x; this.pos[j + 1] = p.y; this.pos[j + 2] = p.z;
    this.vel[j] = v.x; this.vel[j + 1] = v.y; this.vel[j + 2] = v.z;
    this.col[j] = color.r; this.col[j + 1] = color.g; this.col[j + 2] = color.b;
    this.life[i] = this.dur[i] = life; this.size[i * 2] = size; this.size[i * 2 + 1] = grow; this.a[i] = alpha; this.sz[i] = size;
  }
  update(dt) {
    const k = Math.exp(-this.drag * dt);
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const j = i * 3;
      if (this.life[i] <= 0) { this.sz[i] = 0; this.a[i] = 0; continue; }
      this.vel[j] *= k; this.vel[j + 1] = this.vel[j + 1] * k - this.gravity * dt; this.vel[j + 2] *= k;
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] += this.vel[j + 1] * dt; this.pos[j + 2] += this.vel[j + 2] * dt;
      const t = 1 - this.life[i] / this.dur[i];
      this.sz[i] = this.size[i * 2] + this.size[i * 2 + 1] * t;
      this.a[i] = Math.min(this.a[i], (1 - t) * 1.4);
    }
    for (const n of ['position', 'color', 'psize', 'alpha']) this.geo.attributes[n].needsUpdate = true;
  }
  clear() { this.life.fill(0); this.sz.fill(0); this.a.fill(0); }
}

// falling snow, driving blizzard or rising embers, depending on the track
export function weather(scene, count) {
  const max = Math.round(count * 2.2);
  const r = rng(5), pos = new Float32Array(max * 3);
  for (let i = 0; i < max * 3; i++) pos[i] = r();
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { time: { value: 0 }, center: { value: V() }, scale: { value: 500 }, color: { value: new THREE.Color() }, fall: { value: 1.4 }, drift: { value: 1.3 }, size: { value: 1 } },
    vertexShader: `uniform float time; uniform vec3 center; uniform float scale, fall, drift, size; varying float vA;
      void main(){ vec3 box = vec3(44.0,24.0,44.0);
        float gust = 1.0 + 0.35*sin(time*0.9 + position.z*3.0);
        vec3 p = position*box + vec3(sin(time*0.7+position.x*20.0)*0.8 + time*drift*gust, -time*fall*(0.7+position.y*0.7), cos(time*0.5+position.z*17.0)*0.8);
        p = mod(p - center, box) - box*0.5 + center;
        vec4 mv = modelViewMatrix*vec4(p,1.0); gl_Position = projectionMatrix*mv;
        gl_PointSize = min((0.028+0.03*position.x)*size*scale/max(1.0,-mv.z), 14.0); vA = smoothstep(0.8,4.0,-mv.z)*0.8; }`,
    fragmentShader: `uniform vec3 color; varying float vA; void main(){ float d=1.0-smoothstep(0.1,0.5,length(gl_PointCoord-0.5)); gl_FragColor=vec4(color,d*vA); }`,
  });
  const pts = new THREE.Points(g, mat); pts.frustumCulled = false; scene.add(pts);
  return {
    mat,
    set(w) {
      const u = mat.uniforms;
      u.color.value.setHex(w.color, THREE.LinearSRGBColorSpace).multiplyScalar(w.glow ? 2.4 : 1);
      u.fall.value = w.fall; u.drift.value = w.drift; u.size.value = w.size;
      mat.blending = w.glow ? THREE.AdditiveBlending : THREE.NormalBlending;
      g.setDrawRange(0, Math.min(max, Math.round(count * w.amount)));
    },
    update(cam, t, indoors = false) { pts.visible = !indoors; mat.uniforms.center.value.copy(cam.position); mat.uniforms.time.value = t; },
  };
}

// the groove the board cuts into the snow
export class Trail {
  constructor(scene, layer = 0) {
    this.N = 200; this.n = 0; this.pts = [];
    const g = this.geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(this.N * 2 * 3); this.a = new Float32Array(this.N * 2);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('alpha', new THREE.BufferAttribute(this.a, 1));
    const idx = []; for (let i = 0; i < this.N - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3,
      vertexShader: 'attribute float alpha; varying float vA; void main(){ vA=alpha; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'varying float vA; void main(){ gl_FragColor=vec4(0.06,0.14,0.38,vA); }',
    }));
    this.mesh.frustumCulled = false; this.mesh.layers.set(layer); scene.add(this.mesh);
  }
  add(center, right, width, alpha) {
    const last = this.pts[0];
    if (last && last.c.distanceToSquared(center) < 0.2) return;
    if (last && last.c.distanceToSquared(center) > 25) alpha = 0;
    this.pts.unshift({ c: center.clone(), r: right.clone(), w: width, a: alpha });
    if (this.pts.length > this.N) this.pts.pop();
    for (let i = 0; i < this.N; i++) {
      const p = this.pts[i] || this.pts[this.pts.length - 1];
      this.pos.set([p.c.x + p.r.x * p.w, p.c.y + p.r.y * p.w + 0.035, p.c.z + p.r.z * p.w, p.c.x - p.r.x * p.w, p.c.y - p.r.y * p.w + 0.035, p.c.z - p.r.z * p.w], i * 6);
      const a = this.pts[i] ? p.a * (1 - i / this.N) : 0;
      this.a[i * 2] = this.a[i * 2 + 1] = a;
    }
    this.geo.attributes.position.needsUpdate = this.geo.attributes.alpha.needsUpdate = true;
  }
  clear() { this.pts = []; this.a.fill(0); this.geo.attributes.alpha.needsUpdate = true; }
}

export class Avalanche {
  constructor(scene, layer, count) {
    const r = rng(31 + layer);
    this.count = count;
    const geo = new THREE.IcosahedronGeometry(1, 4);
    const mat = this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { time: { value: 0 }, dark: { value: new THREE.Vector3(0.09, 0.12, 0.3) }, light: { value: new THREE.Vector3(0.78, 0.86, 1) }, rim: { value: new THREE.Vector3(0.45, 0.12, 0.55) } },
      vertexShader: `uniform float time; varying vec3 vN; varying vec3 vV; varying vec3 vW; varying float vH;
        float h(vec3 p){ return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453); }
        float n(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),
                     mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
        void main(){
          vec3 seed = instanceMatrix[3].xyz*0.13;
          vec3 q = position*2.3 + seed*0.2 + vec3(0.0, time*1.6, time*0.9);
          float k = n(q) + 0.5*n(q*2.2) + 0.25*n(q*4.6);
          vec3 p = position*(0.55 + k*0.55);
          vec4 w = modelMatrix*instanceMatrix*vec4(p,1.0);
          vW = w.xyz; vH = k;
          vN = normalize(mat3(modelMatrix*instanceMatrix)*normalize(position + (k-0.9)*normal*0.4));
          vV = cameraPosition - w.xyz;
          gl_Position = projectionMatrix*viewMatrix*w;
        }`,
      fragmentShader: `uniform vec3 dark, light, rim; varying vec3 vN; varying vec3 vV; varying vec3 vW; varying float vH;
        void main(){
          vec3 N = normalize(vN), Vn = normalize(vV);
          float sun = clamp(dot(N, normalize(vec3(-0.4,0.75,0.3)))*0.6+0.45, 0.0, 1.0);
          vec3 c = mix(dark, light, sun*sun);
          c *= 0.7 + 0.35*vH;
          c += rim*pow(1.0-abs(dot(N,Vn)),2.0)*0.45;
          float dist = length(vV);
          c = mix(c, dark, 1.0-exp(-dist*0.0042));
          float a = smoothstep(0.05,0.9,abs(dot(N,Vn))) * smoothstep(1.0,5.0,dist);
          if(a<0.02) discard;
          gl_FragColor = vec4(c, a*0.92);
        }`,
    });
    this.clouds = new THREE.InstancedMesh(geo, mat, count);
    this.clouds.frustumCulled = false; this.clouds.layers.set(layer); this.clouds.renderOrder = 3; scene.add(this.clouds);
    this.seeds = Array.from({ length: count }, (_, i) => ({ x: r() * 2 - 1, back: Math.pow(r(), 1.5), phase: r() * 6.28, size: 0.6 + r() * 0.9, speed: 1.6 + r() * 2 }))
      .sort((a, b) => b.back - a.back);
    const rock = new THREE.DodecahedronGeometry(1, 0);
    this.debris = new THREE.InstancedMesh(rock, new THREE.MeshStandardMaterial({ color: 0x8fb8ee, roughness: 0.4, flatShading: true, emissive: 0x0c1a44 }), 60);
    this.debris.frustumCulled = false; this.debris.layers.set(layer); this.debris.castShadow = true; scene.add(this.debris);
    this.spray = new Particles(scene, 500, { layer, gravity: 6, drag: 0.6 });
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler();
    this.scene = scene; this.layer = layer; this.style = 'avalanche'; this.sprayColor = 0xc9dcff; this.machine = null;
  }

  // restyle for a track: snow slide, storm front, eruption, plough machine or the giant
  set(chase) {
    this.style = chase.style;
    this.clouds.count = chase.style === 'machine' ? Math.round(this.count * 0.3) : this.count; // let the machine show
    const raw = (u, h) => u.value.set((h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255);
    raw(this.mat.uniforms.dark, chase.dark); raw(this.mat.uniforms.light, chase.light); raw(this.mat.uniforms.rim, chase.rim);
    this.debris.material.color.setHex(chase.debris);
    this.debris.material.emissive.setHex(chase.style === 'eruption' ? 0xff3a04 : 0x0c1a44);
    this.sprayColor = chase.style === 'eruption' ? 0x4a2a26 : chase.style === 'storm' ? 0xa8c8c4 : 0xc9dcff;
    if (this.machine) { this.machine.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); o.layers.disableAll(); }); this.scene.remove(this.machine); this.machine = null; }
    if (chase.style === 'machine') { this.machine = plough(); this.machine.traverse((o) => o.layers.set(this.layer)); this.scene.add(this.machine); }
  }

  // s = front of the slide, gap = how far behind the rider it is
  update(dt, t, s, gap, visible) {
    this.clouds.visible = this.debris.visible = visible;
    if (this.machine) this.machine.visible = visible;
    this.spray.update(dt);
    if (!visible) return;
    this.mat.uniforms.time.value = t;
    const style = this.style;
    const grow = clamp(1.55 - gap / 90, 0.7, 1.45) * (style === 'apocalypse' ? 1.5 : style === 'machine' ? 0.6 : 1);
    if (this.machine) {
      const m = this.machine, ms = s - 4.5;
      at(ms, 0, C.baseY(ms) + Math.sin(t * 17) * 0.06, m.position);
      m.rotation.y = -C.heading(ms); m.scale.x = (C.halfWidth(ms) + 0.8) / 10;
      m.userData.drum.rotation.x = -t * 9;
      m.userData.beacon.visible = Math.sin(t * 10) > 0;
    }
    const p = V(), sc = V();
    for (let i = 0; i < this.count; i++) {
      const d = this.seeds[i];
      const roll = t * d.speed + d.phase;
      const hw = C.halfWidth(s) + 3;
      const back = d.back * 44 + (style === 'machine' ? 9 : 0);
      const crest = (1 - Math.exp(-back / 7)) * 9 * grow;
      const ss = s - back - 2.6 + Math.cos(roll) * 1.9;
      const lat = d.x * hw + Math.sin(roll * 0.6) * 1.2;
      const y = C.baseY(ss) + (0.6 + crest * (0.25 + 0.75 * Math.abs(Math.sin(d.phase * 3)))) + Math.sin(roll) * 1.7 * grow;
      at(ss, lat, y, p);
      const size = d.size * (1.5 + back * 0.09) * grow * Math.min(1, 0.55 + back / 10);
      sc.setScalar(Math.min(size, 6.5));
      this.e.set(roll * 0.5, d.phase, 0);
      this.m.compose(p, this.q.setFromEuler(this.e), sc);
      this.clouds.setMatrixAt(i, this.m);
    }
    this.clouds.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < 60; i++) {
      const d = this.seeds[i % this.count], c = (t * (0.7 + (i % 5) * 0.13) + i * 0.377) % 1;
      const ss = s - 6 + c * 13, lat = ((i * 0.6180339) % 1 * 2 - 1) * (C.halfWidth(s) + 1);
      at(ss, lat, C.baseY(ss) + Math.sin(c * Math.PI) * (2 + (i % 4)) * grow + 0.3, p);
      this.e.set(t * 5 + i, t * 3 + d.phase, i);
      sc.setScalar((0.08 + (i % 7) * 0.05) * grow);
      this.m.compose(p, this.q.setFromEuler(this.e), sc);
      this.debris.setMatrixAt(i, this.m);
    }
    this.debris.instanceMatrix.needsUpdate = true;
    const col = new THREE.Color(this.sprayColor);
    for (let i = 0; i < (style === 'machine' ? 2 : 6); i++) {
      const lat = (Math.random() * 2 - 1) * C.halfWidth(s), ss = s + Math.random() * 3 - 1;
      at(ss, lat, C.baseY(ss) + Math.random() * 5 * grow, p);
      const hd = C.heading(ss), sp = 24 + Math.random() * 12;
      this.spray.emit(p, V(Math.sin(hd) * sp, 2 + Math.random() * 9, -Math.cos(hd) * sp), col, 0.8, 0.9, 3.2, 0.55);
      if (style === 'eruption' && i < 2) this.spray.emit(p, V((Math.random() - 0.5) * 14, 9 + Math.random() * 14, -Math.cos(hd) * sp), EMBER, 0.35, 1.2, 0, 1);
    }
  }
}
const EMBER = new THREE.Color(3, 0.8, 0.1);

// the city's runaway snow-clearing machine: auger drum, armoured body, floodlights
function plough() {
  const g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0x2a2c48, metalness: 0.85, roughness: 0.35 });
  const hazard = new THREE.MeshStandardMaterial({ color: 0xe8a018, metalness: 0.4, roughness: 0.5 });
  const lamp = (c) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(3.5), toneMapped: false });
  const box = (w, h, d, mat, x, y, z, parent = g) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };
  const drum = new THREE.Group(); drum.position.set(0, 1.5, -2.6); g.add(drum);
  const core = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 20, 12), steel); core.rotation.z = Math.PI / 2; drum.add(core);
  for (let i = 0; i < 60; i++) {
    const a = i * 0.9, tooth = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1, 5), i % 7 ? steel : hazard);
    tooth.position.set(-9.8 + i * 0.33, Math.cos(a) * 1.45, Math.sin(a) * 1.45); tooth.rotation.x = a; drum.add(tooth);
  }
  box(20.4, 0.8, 1, hazard, 0, 3.4, -1.6);
  for (let x = -9; x <= 9; x += 3) box(1.1, 0.82, 1.02, steel, x, 3.4, -1.6);
  box(15, 4.2, 5, steel, 0, 3.4, 1.6); box(8, 2.2, 3, steel, 0, 6.5, 1.8);
  box(6.6, 0.7, 0.2, lamp(0x2ff3ff), 0, 6.7, 0.25);
  for (const x of [-6, -4, 4, 6]) box(1.1, 0.5, 0.2, lamp(0xfff0c0), x, 4.6, -0.95);
  for (const x of [-8.6, 8.6]) box(2.4, 3.4, 5.4, steel, x, 1.7, 1.6);
  const beacon = box(0.8, 0.5, 0.8, lamp(0xff3040), 0, 7.9, 1.8);
  beacon.userData.keep = true;
  mergeStatic(drum);
  g.remove(drum); mergeStatic(g); g.add(drum);
  g.userData = { drum, beacon };
  return g;
}

// per-rider copies of everything that moves: each rider has their own timing
export class Hazards {
  constructor(scene, layer, world) {
    const root = this.root = new THREE.Group(); scene.add(root); this.scene = scene;
    const { iceMat, metal, basaltMat, bark, snowCap, solidMat } = world.materials;
    const { shard, GEOS } = world.geos;
    const glow = world.glow, theme = world.theme, id = C.TRACK.id;
    const mesh = (geo, mat, parent, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };
    const box = (w, h, d, mat, parent, x, y, z) => mesh(new THREE.BoxGeometry(w, h, d), mat, parent, x, y, z);
    const ringGeo = (r) => new THREE.RingGeometry(r * 0.8, r * 1.15, 32).rotateX(-Math.PI / 2);
    const warnMat = () => new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.3, 1.4), transparent: true, side: THREE.DoubleSide, depthWrite: false });

    this.falling = C.FALLING.map((f) => {
      const g = new THREE.Group(), body = new THREE.Group();
      const gy = C.groundY(f.s, f.d);
      if (f.kind === 'tree') { // a pine trunk that topples across the trail
        const trunk = mesh(new THREE.CylinderGeometry(0.34, 0.5, 4.2, 8), bark, body); trunk.rotation.z = Math.PI / 2;
        const cap = mesh(new THREE.CylinderGeometry(0.2, 0.26, 4, 6), snowCap, body, 0, 0.34, 0); cap.rotation.z = Math.PI / 2;
        for (let k = 0; k < 5; k++) mesh(new THREE.ConeGeometry(0.5, 1.1, 7), solidMatPlain(0x0f3a3c), body, -1.8 + k * 0.9, 0.4, 0.2).rotation.x = 1.1;
      } else if (f.kind === 'meteor') {
        mesh(GEOS.lavarock[f.id % 3], solidMat, body, 0, 0.8, 0).scale.setScalar(1.3);
        mesh(new THREE.IcosahedronGeometry(1.45, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.7, 0.1), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }), body, 0, 0.8, 0);
      } else if (f.kind === 'sign') {
        box(2.6, 1.5, 0.2, metal, body, 0, 0.9, 0);
        box(2.3, 1.2, 0.24, glow(theme.neon[f.id % 3], 1.8), body, 0, 0.9, 0);
        box(0.14, 0.9, 0.14, metal, body, -1.1, 1.9, 0); box(0.14, 0.9, 0.14, metal, body, 1.1, 1.9, 0);
      } else for (let k = 0; k < 4; k++) {
        const m = mesh(shard, iceMat, body);
        m.scale.set(f.r * (k ? 0.5 : 0.85), f.h * (k ? 0.6 : 1), f.r * (k ? 0.5 : 0.85));
        if (k) { m.position.set(Math.cos(k * 2.1) * 0.6, 0, Math.sin(k * 2.1) * 0.6); m.rotation.set(Math.sin(k) * 0.4, 0, Math.cos(k) * 0.4); }
      }
      const warn = mesh(ringGeo(f.r), warnMat(), g); warn.castShadow = false;
      mergeStatic(body);
      at(f.s, f.d, gy + 30, body.position); at(f.s, f.d, gy + 0.25, warn.position); body.rotation.y = -C.heading(f.s);
      g.add(body); g.visible = false; root.add(g);
      return { f, g, body, warn, gy, t: -1 };
    });

    this.movers = C.MOVERS.map((m) => {
      const g = new THREE.Group(), spin = new THREE.Group(); g.add(spin);
      if (m.kind === 'block') { mesh(GEOS.block[m.id % 2], solidMat, spin).scale.set(m.r, m.h * 0.65, m.r); spin.position.y = m.h * 0.4; }
      else if (m.kind === 'boulder') { mesh(GEOS.rock[m.id % 3], solidMat, spin).scale.setScalar(m.r); spin.position.y = m.r * 0.85; }
      else if (m.kind === 'debris') { // rolling log
        const log = mesh(new THREE.CylinderGeometry(0.6, 0.6, 2.4, 10), bark, spin); log.rotation.x = Math.PI / 2;
        for (const z of [-1.22, 1.22]) mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.06, 10), solidMatPlain(0x9a7048), spin, 0, 0, z).rotation.x = Math.PI / 2;
        box(0.18, 1.5, 0.18, snowCap, spin, 0, 0, 0.5); spin.position.y = 0.6;
      } else { // runaway barrier cart
        box(m.r * 2, 0.55, 1, metal, spin, 0, 0.5, 0); box(m.r * 2.05, 0.16, 1.05, glow(theme.neon[1], 2.4), spin, 0, 0.82, 0);
        box(0.3, 0.3, 0.3, glow(0xffb020, 3), spin, 0, 1.1, 0);
        for (const x of [-m.r * 0.7, m.r * 0.7]) box(0.4, 0.18, 1.1, basaltMat, spin, x, 0.12, 0);
      }
      mergeStatic(spin); root.add(g);
      return { m, g, spin };
    });

    this.lasers = C.LASERS.map((l) => {
      const w = l.d1 - l.d0, g = new THREE.Group();
      for (const y of [0.45, 0.95]) box(w, 0.07, 0.07, glow(0xff1840, 4), g, 0, y, 0);
      const fan = mesh(new THREE.PlaneGeometry(w, 1.1), new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 0.1, 0.3), transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }), g, 0, 0.6, 0); fan.castShadow = false;
      const dm = (l.d0 + l.d1) / 2;
      at(l.s, dm, C.groundY(l.s, dm), g.position); g.rotation.y = -C.heading(l.s); root.add(g);
      return { l, g };
    });

    this.mines = C.MINES.map((m) => {
      const g = new THREE.Group(), rock = mesh(GEOS.lavarock[m.id % 3], solidMat, g, 0, 0.3, 0);
      rock.scale.set(0.9, 0.8, 0.9);
      const core = mesh(new THREE.IcosahedronGeometry(0.55, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 0.5, 0.05), wireframe: true }), g, 0, 0.55, 0); core.scale.setScalar(1.5);
      const warn = mesh(ringGeo(m.blast), warnMat(), g, 0, 0.2, 0); warn.castShadow = false;
      at(m.s, m.d, C.groundY(m.s, m.d), g.position); root.add(g);
      return { m, g, rock, core, warn };
    });

    // moving platforms over chasms
    this.platforms = C.GAPS.filter((g) => g.platform).map((gap) => {
      const p = gap.platform, len = gap.b - gap.a, g = new THREE.Group();
      box(p.w * 2, 0.6, len, id === 'city' ? metal : id === 'inferno' ? basaltMat : iceMat, g, 0, -0.3, 0);
      for (const x of [-p.w, p.w]) box(0.12, 0.14, len, glow(theme.neon[0], 2.6), g, x, 0.03, 0);
      const s = (gap.a + gap.b) / 2;
      g.rotation.order = 'YXZ'; g.rotation.set(-Math.atan((C.baseY(gap.a) - C.baseY(gap.b)) / len), -C.heading(s), 0); root.add(g);
      return { gap, g, s };
    });

    // slabs that break away as a collapsing span is approached
    const r = rng(8);
    this.collapses = C.GAPS.filter((g) => g.collapse).map((gap) => {
      const slabs = [];
      const hw = Math.floor(C.halfWidth(gap.a) / 3) * 3;
      for (let ss = gap.a + 1.75; ss < gap.b; ss += 3.5) for (let d = -hw; d <= hw; d += 3) {
        if (gap.bridges.some((br) => Math.abs(d - br.d) < br.w + 1.5)) continue;
        const m = box(2.9, 0.8, 3.4, id === 'city' ? metal : id === 'inferno' ? basaltMat : iceMat, root, 0, 0, 0);
        const home = at(ss, d, C.baseY(ss) - 0.45);
        m.position.copy(home); m.rotation.y = -C.heading(ss);
        slabs.push({ m, home, delay: r() * 0.5 + (ss - gap.a) * 0.03, spin: V(r() - 0.5, r() - 0.5, r() - 0.5) });
      }
      return { gap, slabs, t: -1 };
    });
    root.traverse((o) => o.layers.set(layer));
  }
  reset() {
    for (const i of this.falling) { i.t = -1; i.g.visible = false; }
    for (const c of this.collapses) c.t = -1;
  }
  update(dt, racer, onSmash, sys) {
    const time = racer.time || 0;
    for (const i of this.falling) {
      if (racer.fallen?.has(i.f.id) && i.t < 0) { i.t = 0; i.g.visible = true; }
      if (i.t < 0) continue;
      const before = i.t; i.t += dt;
      const fall = Math.max(0, 30 - 60 * i.t * i.t);
      i.body.position.y = i.gy + (i.f.kind === 'tree' ? 0.45 : -0.1) + fall;
      if (i.f.kind === 'tree') i.body.rotation.x = fall * 0.05;
      if (i.f.kind === 'meteor' && fall > 0 && sys) sys.emit(i.body.position, V(Math.random() - 0.5, 2, Math.random() - 0.5), EMBER, 0.6, 0.6, 1.5, 0.8);
      i.warn.material.opacity = fall > 0 ? 0.55 + 0.45 * Math.sin(i.t * 22) : 0;
      if (before < 0.707 && i.t >= 0.707) onSmash(i.f, i.body.position);
    }
    for (const { m, g, spin } of this.movers) {
      const d = C.moverD(m, time), prev = spin.userData.d ?? d; spin.userData.d = d;
      at(m.s, d, C.groundY(m.s, d), g.position); g.rotation.y = -C.heading(m.s);
      if (m.kind === 'boulder' || m.kind === 'debris') spin.rotation.z -= (d - prev) / 0.8;
    }
    for (const { l, g } of this.lasers) g.visible = C.cycleOn(l, time);
    for (const { m, g, rock, core, warn } of this.mines) {
      const armed = racer.mines?.[m.id];
      const gone = armed === null;
      rock.visible = core.visible = !gone;
      warn.material.opacity = typeof armed === 'number' ? 0.5 + 0.5 * Math.sin(time * 26) : 0;
      core.rotation.y = time * 3;
      core.scale.setScalar(typeof armed === 'number' ? 1.5 + (time - armed) * 0.5 : 1.3);
      g.visible = true;
    }
    for (const { gap, g, s } of this.platforms) {
      const d = C.platformD(gap.platform, time);
      at(s, d, (C.baseY(gap.a) + C.baseY(gap.b)) / 2, g.position);
    }
    for (const c of this.collapses) {
      if (racer.s > c.gap.a - 55 && c.t < 0) c.t = 0;
      if (racer.s < c.gap.a - 90) c.t = -1;
      if (c.t >= 0) c.t += dt;
      for (const s of c.slabs) {
        const t = Math.max(0, c.t - s.delay);
        s.m.position.set(s.home.x, s.home.y - 9 * t * t, s.home.z);
        s.m.rotation.x = s.spin.x * t * 2; s.m.rotation.z = s.spin.z * t * 2;
        s.m.visible = t < 2.5;
      }
    }
    // snow pouring across the run
    if (sys) for (const z of C.SLIDES) {
      if (!C.cycleOn(z, time) || Math.abs(racer.s - z.s0) > 120) continue;
      for (let k = 0; k < 5; k++) {
        const s = z.s0 + Math.random() * (z.s1 - z.s0), d = z.side * C.halfWidth(s), p = at(s, d, C.baseY(s) + 0.4 + Math.random() * 1.5);
        const across = at(s, d - z.side * 12, C.baseY(s) + 0.4).sub(p);
        sys.emit(p, across.multiplyScalar(1.3), WHITE, 0.5, 0.9, 1.6, 0.7);
      }
    }
  }
  dispose() {
    this.root.traverse((o) => { o.geometry?.dispose?.(); });
    this.scene.remove(this.root);
  }
}
const WHITE = new THREE.Color(0xe8f0ff);
const plain = new Map();
function solidMatPlain(hex) {
  if (!plain.has(hex)) plain.set(hex, new THREE.MeshStandardMaterial({ color: hex, roughness: 0.9, flatShading: true }));
  return plain.get(hex);
}
