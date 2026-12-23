// Combines static meshes that share a material, to keep draw calls low on phones.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export function bake(mesh, matrix) {
  let g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  const keep = ['position', 'normal', 'uv', ...(mesh.material.vertexColors ? ['color'] : [])];
  for (const n of Object.keys(g.attributes)) if (!keep.includes(n)) g.deleteAttribute(n);
  const count = g.attributes.position.count;
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  g.clearGroups();
  g.applyMatrix4(matrix);
  return g;
}

// merge every single-material mesh under `group` (matrices relative to the group)
export function mergeStatic(group) {
  group.updateMatrixWorld(true);
  const inv = group.matrixWorld.clone().invert(), lists = new Map(), dead = [];
  group.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || Array.isArray(o.material) || o.userData.keep) return;
    const key = o.material.uuid + (o.castShadow ? 'c' : '') + (o.receiveShadow ? 'r' : '');
    if (!lists.has(key)) lists.set(key, { material: o.material, cast: o.castShadow, receive: o.receiveShadow, geos: [] });
    lists.get(key).geos.push(bake(o, inv.clone().multiply(o.matrixWorld)));
    dead.push(o);
  });
  dead.forEach((o) => o.removeFromParent());
  for (const { material, cast, receive, geos } of lists.values()) {
    const m = new THREE.Mesh(mergeGeometries(geos), material);
    m.castShadow = cast; m.receiveShadow = receive; group.add(m);
  }
}
