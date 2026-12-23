// Snow spray, sparks, falling snow, carve trails, the avalanche and falling ice.
import * as THREE from 'three';
import * as C from './course.js';
import { at } from './world.js';
import { clamp, lerp, rng, noise } from './util.js';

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

export function snowfall(scene, count) {
  const r = rng(5), pos = new Float32Array(count * 3);
  for (let i = 0; i < count * 3; i++) pos[i] = r();
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { time: { value: 0 }, center: { value: V() }, scale: { value: 500 } },
    vertexShader: `uniform float time; uniform vec3 center; uniform float scale; varying float vA;
      void main(){ vec3 box = vec3(44.0,24.0,44.0);
        vec3 p = position*box + vec3(sin(time*0.7+position.x*20.0)*0.8 + time*1.3, -time*(1.4+position.y), cos(time*0.5+position.z*17.0)*0.8);
        p = mod(p - center, box) - box*0.5 + center;
        vec4 mv = modelViewMatrix*vec4(p,1.0); gl_Position = projectionMatrix*mv;
        gl_PointSize = min((0.028+0.03*position.x)*scale/max(1.0,-mv.z), 14.0); vA = smoothstep(0.8,4.0,-mv.z)*0.8; }`,
    fragmentShader: `varying float vA; void main(){ float d=1.0-smoothstep(0.1,0.5,length(gl_PointCoord-0.5)); gl_FragColor=vec4(0.85,0.92,1.0,d*vA); }`,
  });
  const pts = new THREE.Points(g, mat); pts.frustumCulled = false; scene.add(pts);
  return { mat, update(cam, t) { mat.uniforms.center.value.copy(cam.position); mat.uniforms.time.value = t; } };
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
      uniforms: { time: { value: 0 } },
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
      fragmentShader: `varying vec3 vN; varying vec3 vV; varying vec3 vW; varying float vH;
        void main(){
          vec3 N = normalize(vN), Vn = normalize(vV);
          float sun = clamp(dot(N, normalize(vec3(-0.4,0.75,0.3)))*0.6+0.45, 0.0, 1.0);
          vec3 c = mix(vec3(0.09,0.12,0.30), vec3(0.78,0.86,1.0), sun*sun);
          c *= 0.7 + 0.35*vH;
          c += vec3(0.45,0.12,0.55)*pow(1.0-abs(dot(N,Vn)),2.0)*0.35;
          float dist = length(vV);
          c = mix(c, vec3(0.08,0.1,0.26), 1.0-exp(-dist*0.0042));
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
  }

  // s = front of the slide, gap = how far behind the rider it is
  update(dt, t, s, gap, visible) {
    this.clouds.visible = this.debris.visible = visible;
    this.spray.update(dt);
    if (!visible) return;
    this.mat.uniforms.time.value = t;
    const grow = clamp(1.55 - gap / 90, 0.7, 1.45);
    const p = V(), sc = V();
    for (let i = 0; i < this.count; i++) {
      const d = this.seeds[i];
      const roll = t * d.speed + d.phase;
      const hw = C.halfWidth(s) + 3;
      const back = d.back * 44;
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
    const col = new THREE.Color(0xc9dcff);
    for (let i = 0; i < 6; i++) {
      const lat = (Math.random() * 2 - 1) * C.halfWidth(s), ss = s + Math.random() * 3 - 1;
      at(ss, lat, C.baseY(ss) + Math.random() * 5 * grow, p);
      const hd = C.heading(ss), sp = 24 + Math.random() * 12;
      this.spray.emit(p, V(Math.sin(hd) * sp, 2 + Math.random() * 9, -Math.cos(hd) * sp), col, 0.8, 0.9, 3.2, 0.55);
    }
  }
}

// per-rider copies of the dynamic hazards
export class Hazards {
  constructor(scene, layer, mats, shard) {
    const root = this.root = new THREE.Group(); scene.add(root);
    this.ice = C.FALLING.map((f) => {
      const g = new THREE.Group();
      const block = new THREE.Group();
      for (let k = 0; k < 4; k++) {
        const m = new THREE.Mesh(shard, mats.iceMat); m.castShadow = true;
        m.scale.set(f.r * (k ? 0.5 : 0.85), f.h * (k ? 0.6 : 1), f.r * (k ? 0.5 : 0.85));
        if (k) { m.position.set(Math.cos(k * 2.1) * 0.6, 0, Math.sin(k * 2.1) * 0.6); m.rotation.set(Math.sin(k) * 0.4, 0, Math.cos(k) * 0.4); }
        block.add(m);
      }
      const warn = new THREE.Mesh(new THREE.RingGeometry(f.r * 0.8, f.r * 1.15, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.3, 1.4), transparent: true, side: THREE.DoubleSide, depthWrite: false }));
      warn.rotation.x = -Math.PI / 2;
      const gy = C.groundY(f.s, f.d);
      block.position.copy(at(f.s, f.d, gy + 30)); warn.position.copy(at(f.s, f.d, gy + 0.25));
      g.add(block, warn); g.visible = false; root.add(g);
      return { f, g, block, warn, gy, t: -1 };
    });
    // slabs that break away as the collapsing gap is approached
    const gap = C.GAPS.find((g) => g.collapse);
    this.gap = gap; this.slabs = []; const r = rng(8);
    for (let ss = gap.a + 1.75; ss < gap.b; ss += 3.5) for (let d = -9; d <= 9; d += 3) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.8, 3.4), mats.iceMat);
      const home = at(ss, d, C.baseY(ss) - 0.45);
      m.position.copy(home); m.rotation.y = -C.heading(ss); root.add(m);
      this.slabs.push({ m, home, delay: r() * 0.5 + (ss - gap.a) * 0.03, spin: V(r() - 0.5, r() - 0.5, r() - 0.5) });
    }
    this.collapseT = -1;
    root.traverse((o) => o.layers.set(layer));
  }
  reset() {
    for (const i of this.ice) { i.t = -1; i.g.visible = false; }
    this.collapseT = -1;
  }
  update(dt, racer, onSmash) {
    for (const i of this.ice) {
      if (racer.fallen.has(i.f.id) && i.t < 0) { i.t = 0; i.g.visible = true; }
      if (i.t < 0) continue;
      const before = i.t; i.t += dt;
      const fall = Math.max(0, 30 - 60 * i.t * i.t);
      i.block.position.y = i.gy - 0.1 + fall;
      i.warn.material.opacity = fall > 0 ? 0.55 + 0.45 * Math.sin(i.t * 22) : 0;
      if (before < 0.707 && i.t >= 0.707) onSmash(i.f, i.block.position);
    }
    if (racer.s > this.gap.a - 55 && this.collapseT < 0) this.collapseT = 0;
    if (racer.s < this.gap.a - 90) this.collapseT = -1;
    if (this.collapseT >= 0) this.collapseT += dt;
    for (const s of this.slabs) {
      const t = Math.max(0, this.collapseT - s.delay);
      s.m.position.set(s.home.x, s.home.y - 9 * t * t, s.home.z);
      s.m.rotation.x = s.spin.x * t * 2; s.m.rotation.z = s.spin.z * t * 2;
      s.m.visible = t < 2.5;
    }
  }
}
