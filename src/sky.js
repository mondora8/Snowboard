// Sky dome and distant horizon for the active track.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm, rng } from './util.js';
import { Geo, mix } from './world.js';
import * as T from './textures.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const col = (h) => new THREE.Color(h);

export function buildSky(scene, theme) {
  const S = theme.sky;
  // the shader writes display-space colours, so hand it raw sRGB values
  const raw = (h) => new THREE.Vector3((h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      time: { value: 0 }, high: { value: raw(S.high) }, low: { value: raw(S.low) }, glow: { value: raw(S.glow) }, moonCol: { value: raw(S.moon) },
      aurora: { value: S.aurora }, stars: { value: S.stars }, moonSize: { value: S.moonSize }, smoke: { value: S.smoke || 0 }, lightning: { value: S.lightning || 0 },
    },
    vertexShader: 'varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `varying vec3 p; uniform float time, aurora, stars, moonSize, smoke, lightning; uniform vec3 high, low, glow, moonCol;
      float h(vec2 v){ return fract(sin(dot(v,vec2(127.1,311.7)))*43758.5453); }
      float n(vec2 v){ vec2 i=floor(v), f=fract(v); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
      void main(){
        float y = p.y; float a = atan(p.x, -p.z);
        vec3 c = mix(low, high, smoothstep(-0.05,0.55,y));
        c += glow*exp(-pow((y-0.02)*7.0,2.0))*(0.5+0.5*exp(-pow(a*1.4,2.0)));
        for(int i=0;i<3;i++){
          float fi=float(i);
          float band = y - 0.22 - fi*0.09 - 0.09*n(vec2(a*2.2+fi*7.0+time*0.03, fi));
          float cur = exp(-abs(band)*(band>0.0?11.0:45.0));
          float str = 0.35+0.65*n(vec2(a*26.0+time*0.25+fi*3.0, fi*4.0));
          vec3 ac = i==0?vec3(0.1,0.95,0.8): i==1?vec3(0.25,0.55,1.0):vec3(0.7,0.2,0.95);
          c += ac*cur*str*0.32*aurora*n(vec2(a*1.7-time*0.02+fi*11.0, 3.0));
        }
        if(smoke>0.0){
          vec2 q = vec2(a*3.0 + time*0.05, y*7.0 - time*0.02);
          float k = n(q) * 0.6 + n(q*2.3) * 0.3 + n(q*5.1) * 0.1;
          c = mix(c, high*0.5 + glow*0.25*(1.0-smoothstep(0.0,0.4,y)), smoke*smoothstep(0.42,0.75,k)*smoothstep(0.0,0.12,y));
        }
        c *= 0.55; // keep the night deep behind the neon
        vec2 g = vec2(a*160.0, y*160.0); vec2 id=floor(g);
        float star = step(0.985, h(id)) * smoothstep(0.35,0.0,length(fract(g)-0.5));
        c += vec3(0.8,0.9,1.0)*star*stars*smoothstep(0.08,0.3,y)*(0.6+0.4*sin(time*2.0+h(id)*40.0));
        float moon = dot(p, normalize(vec3(-0.35,0.42,-0.84)));
        c += moonCol*1.15*smoothstep(moonSize,moonSize+0.0002,moon) + moonCol*vec3(0.12,0.15,0.22)*pow(max(moon,0.0),90.0);
        if(lightning>0.0){
          float t = floor(time*1.3); float on = step(0.86, h(vec2(t,7.0))) * step(0.5, fract(time*11.0));
          c += vec3(0.45,0.55,0.8)*on*exp(-pow((a-(h(vec2(t,3.0))-0.5)*4.0)*1.6,2.0))*smoothstep(0.5,0.05,y);
        }
        gl_FragColor = vec4(c,1.0);
      }`,
  }));
  sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);

  const H = theme.horizon, ranges = new THREE.Group(), textures = [];
  const layers = [[760, 190, 0], [620, 130, 2], [470, 80, 4]];
  layers.forEach(([radius, height, seed], k) => {
    const color = H.colors[k], hs = height * H.height;
    const flat = (geo, order = k) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide, depthWrite: false }));
      m.renderOrder = -9 + order; m.frustumCulled = false; ranges.add(m); return m;
    };
    if (H.kind === 'skyline') { // rings of distant towers
      const tex = T.windowsTex(theme.neon[k], k + 9); textures.push(tex);
      const mat = new THREE.MeshBasicMaterial({ map: tex, color: col(0xffffff).multiplyScalar(0.75 - (2 - k) * 0.16), fog: false, depthWrite: false });
      const r = rng(40 + k), towers = [];
      for (let i = 0; i < 60; i++) {
        const a = (i / 60) * Math.PI * 2 + r() * 0.05, w = 22 + r() * 34, h = 90 + r() * hs * 2;
        const geo = new THREE.PlaneGeometry(w, h + 200), uv = geo.attributes.uv;
        for (let j = 0; j < uv.count; j++) uv.setXY(j, uv.getX(j) * (w / 26), uv.getY(j) * ((h + 200) / 52));
        towers.push(geo.rotateY(-a).translate(Math.sin(a) * radius, (h - 200) / 2, -Math.cos(a) * radius));
      }
      const m = new THREE.Mesh(mergeGeometries(towers), mat); m.renderOrder = -9 + k; m.frustumCulled = false; ranges.add(m);
      return;
    }
    const geo = new Geo(), N = 180;
    for (let i = 0; i < N; i++) {
      const v = (ii, top) => {
        const w = ii % N, a = w / N * Math.PI * 2;
        let peak = Math.pow(fbm(Math.cos(a) * 5 + seed * 3, Math.sin(a) * 5, 5), 2.2) * hs * 2.4;
        if (H.kind === 'treeline') peak = peak * 0.55 + (w % 2 ? 26 - k * 5 : 4) * (1 + fbm(w * 0.7, k));
        if (H.kind === 'volcano') { // one great cone, smaller hills around it
          const da = Math.atan2(Math.sin(a + 0.25), Math.cos(a + 0.25));
          peak = peak * 0.6 + (k === 2 ? 0 : Math.max(0, 1 - Math.abs(da) / 0.55) * (k ? 120 : 260));
          if (k === 0 && Math.abs(da) < 0.09) peak = Math.min(peak, 232); // the crater
        }
        const y = top === 2 ? peak : top === 1 ? peak * 0.72 : -260;
        const c = top === 2 ? mix(color, H.snow, H.kind === 'volcano' ? (peak > 160 ? 0.9 : 0.15) : 0.45 - k * 0.1) : col(color);
        return geo.v(V(Math.sin(a) * radius, y, -Math.cos(a) * radius), c);
      };
      geo.quad(v(i, 0), v(i + 1, 0), v(i + 1, 1), v(i, 1)); geo.quad(v(i, 1), v(i + 1, 1), v(i + 1, 2), v(i, 2));
    }
    flat(geo.build());
  });
  scene.add(ranges);
  return {
    follow(cam, time) {
      sky.position.copy(cam.position); ranges.position.set(cam.position.x, cam.position.y - 90, cam.position.z);
      sky.material.uniforms.time.value = time;
    },
    dispose() {
      for (const root of [sky, ranges]) { root.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); scene.remove(root); }
      textures.forEach((t) => t.dispose());
    },
  };
}
