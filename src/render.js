// Renderer, lighting, and a per-view HDR pipeline (bloom, motion blur, grading),
// which works for full screen and split screen alike.
import * as THREE from 'three';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

export const QUALITY = {
  low: { ratio: 0.75, maxRatio: 1, bloom: false, shadows: 0, msaa: 0, snow: 700, ava: 70, particles: 500, far: 300 },
  medium: { ratio: 1, maxRatio: 1.35, bloom: true, shadows: 1024, msaa: 2, snow: 1600, ava: 110, particles: 900, far: 380 },
  high: { ratio: 1, maxRatio: 2, bloom: true, shadows: 2048, msaa: 4, snow: 3000, ava: 160, particles: 1600, far: 470 },
};

const composite = () => new THREE.ShaderMaterial({
  depthTest: false, depthWrite: false,
  uniforms: {
    map: { value: null }, blur: { value: 0 }, exposure: { value: 1.1 }, danger: { value: 0 }, flash: { value: 0 }, dof: { value: 0 }, time: { value: 0 }, mirror: { value: 0 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }',
  fragmentShader: `uniform sampler2D map; uniform float blur, exposure, danger, flash, dof, time, mirror; varying vec2 vUv;
    vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.0,1.0); }
    void main(){
      vec2 st = vec2(mix(vUv.x, 1.0-vUv.x, mirror), vUv.y);
      vec2 c = vUv - vec2(0.5,0.52); float r = length(c);
      vec3 col = texture2D(map, st).rgb;
      float amt = blur*smoothstep(0.18,0.75,r);
      if(amt>0.001){
        vec3 acc = col;
        for(int i=1;i<8;i++) acc += texture2D(map, vUv - c*amt*0.085*float(i)/7.0).rgb;
        col = acc/8.0;
        col.r = mix(col.r, texture2D(map, vUv - c*amt*0.022).r, 0.5);
        col.b = mix(col.b, texture2D(map, vUv + c*amt*0.022).b, 0.5);
      }
      if(dof>0.001){
        float k = dof*smoothstep(0.12,0.55,abs(vUv.y-0.45)+max(0.0,abs(c.x)-0.25))*0.008;
        vec3 acc = col;
        for(int i=0;i<10;i++){ float a=float(i)*2.399; float rr=sqrt(float(i)+1.0)/3.2; acc += texture2D(map, vUv+vec2(cos(a),sin(a))*rr*k).rgb; }
        col = mix(col, acc/11.0, min(1.0,dof*1.5));
      }
      col *= exposure;
      col = aces(col);
      float luma = dot(col, vec3(0.299,0.587,0.114));
      col = mix(vec3(luma), col, 1.12);
      col += vec3(-0.004,0.0,0.014)*(1.0-luma);
      col *= 1.0 - 0.42*smoothstep(0.38,0.95,r);
      col = mix(col, vec3(0.75,0.05,0.32)*(0.4+luma), danger*smoothstep(0.2,0.8,r)*(0.55+0.2*sin(time*9.0)));
      col += flash*vec3(0.7,0.85,1.0);
      col = pow(max(col,0.0), vec3(1.0/2.2));
      col += (fract(sin(dot(vUv*913.0+time,vec2(12.9898,78.233)))*43758.5453)-0.5)/255.0;
      if(mirror>0.5 && (vUv.x<0.008||vUv.x>0.992||vUv.y<0.025||vUv.y>0.975)) col = vec3(1.0,0.22,0.62);
      gl_FragColor = vec4(col,1.0);
    }`,
});

export class Gfx {
  constructor(canvas) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    r.setPixelRatio(1);
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadScene = new THREE.Scene();
    this.mat = composite();
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); this.quad.frustumCulled = false; this.quadScene.add(this.quad);
    this.views = [];
    this.qualityName = 'medium';
    this.scaleDown = 1;
    this.w = 1; this.h = 1;
  }

  get q() { return QUALITY[this.qualityName]; }

  setQuality(name) { this.qualityName = name; this.dispose(); this.resize(this.w, this.h); }

  dispose() { this.views.forEach((v) => { v.rt.dispose(); v.bloom.dispose(); }); this.views = []; }

  resize(w, h) {
    this.w = w; this.h = h;
    const q = this.q;
    this.ratio = Math.min(window.devicePixelRatio || 1, q.maxRatio) * q.ratio * this.scaleDown;
    this.renderer.setSize(Math.round(w * this.ratio), Math.round(h * this.ratio), false);
    this.dispose();
  }

  view(i, w, h) {
    let v = this.views[i];
    if (!v || v.w !== w || v.h !== h) {
      if (v) { v.rt.dispose(); v.bloom.dispose(); }
      const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.q.msaa });
      const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.55, 0.55, 0.92);
      v = this.views[i] = { w, h, rt, bloom };
    }
    return v;
  }

  // rect in CSS pixels, origin top-left
  render(index, scene, camera, rect, fx) {
    const r = this.renderer;
    const w = Math.max(2, Math.round(rect.w * this.ratio)), h = Math.max(2, Math.round(rect.h * this.ratio));
    const v = this.view(index, w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    r.setRenderTarget(v.rt); r.setScissorTest(false); r.clear(); r.render(scene, camera);
    if (this.q.bloom) v.bloom.render(r, null, v.rt, 0, false);
    const u = this.mat.uniforms;
    u.map.value = v.rt.texture; u.blur.value = fx.blur || 0; u.danger.value = fx.danger || 0; u.flash.value = fx.flash || 0;
    u.dof.value = fx.dof || 0; u.mirror.value = fx.mirror ? 1 : 0; u.time.value = fx.time || 0; u.exposure.value = fx.exposure || 1.1;
    r.setRenderTarget(null);
    const x = Math.round(rect.x * this.ratio), y = Math.round((this.h - rect.y - rect.h) * this.ratio);
    r.setViewport(x, y, w, h); r.setScissor(x, y, w, h); r.setScissorTest(true);
    r.render(this.quadScene, this.quadCam);
    r.setScissorTest(false);
    r.setViewport(0, 0, this.renderer.domElement.width, this.renderer.domElement.height);
  }
}

export function makeLights(scene, renderer, quality) {
  const hemi = new THREE.HemisphereLight(); scene.add(hemi);
  const sun = new THREE.DirectionalLight();
  const rim = new THREE.DirectionalLight();
  const fill = new THREE.DirectionalLight();
  scene.add(sun, sun.target, rim, rim.target, fill, fill.target);
  if (quality.shadows) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(quality.shadows, quality.shadows);
    const c = sun.shadow.camera; c.left = -22; c.right = 22; c.top = 22; c.bottom = -22; c.near = 1; c.far = 90;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;
  }
  let envTarget = null;
  // environment map with neon strips, so ice, goggles and boards reflect the current track
  function theme(t) {
    const L = t.light;
    hemi.color.setHex(L.sky); hemi.groundColor.setHex(L.ground); hemi.intensity = L.hemi;
    sun.color.setHex(L.sun); sun.intensity = L.sunI; rim.color.setHex(L.rim); rim.intensity = L.rimI; fill.color.setHex(L.fill); fill.intensity = L.fillI;
    const env = new THREE.Scene();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, uniforms: { top: { value: new THREE.Color(t.sky.low) }, bottom: { value: new THREE.Color(L.ground) } },
      vertexShader: 'varying vec3 p; void main(){ p=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top, bottom; varying vec3 p; void main(){ vec3 c = p.y>0.0 ? mix(top*3.0+0.05, top*0.6, p.y) : mix(bottom+top, bottom*0.3, -p.y); gl_FragColor=vec4(c,1.0); }',
    }));
    env.add(dome);
    for (const [color, x, y, z, w, h] of [[t.neon[0], -30, 6, -10, 3, 22], [t.neon[1], 30, 3, -14, 3, 16], [t.neon[2], 6, 2, 30, 26, 3], [L.sun, -12, 30, -18, 9, 9]]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(4), side: THREE.DoubleSide }));
      m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m);
    }
    const pmrem = new THREE.PMREMGenerator(renderer);
    envTarget?.dispose();
    envTarget = pmrem.fromScene(env, 0.02);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.6;
    pmrem.dispose();
    env.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  }
  return {
    sun, theme,
    aim(p) {
      sun.position.set(p.x - 16, p.y + 30, p.z + 12); sun.target.position.set(p.x, p.y, p.z - 8);
      rim.position.set(p.x + 20, p.y + 6, p.z - 24); rim.target.position.copy(p);
      fill.position.set(p.x - 14, p.y + 4, p.z + 20); fill.target.position.copy(p);
    },
  };
}
