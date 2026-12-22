import * as T from "three";

// Bake chipped lips, a dark bore and fractured paint once per substrate.
// Rotation and scale vary per strike, with one instanced draw per material.
function crater(metal) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 192;
  const c = canvas.getContext("2d");
  c.translate(96, 96);
  const halo = c.createRadialGradient(0, 0, 6, 0, 0, 93);
  halo.addColorStop(0, "#120d09e0");
  halo.addColorStop(0.54, "#211d1888");
  halo.addColorStop(1, "#201e1900");
  c.fillStyle = halo;
  c.fillRect(-96, -96, 192, 192);
  let seed = 127;
  const rand = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  function ring(r, noise, fill) {
    c.fillStyle = fill;
    c.beginPath();
    for (let i = 0; i < 38; i++) {
      const a = (i * Math.PI) / 19,
        d = r * (1 + noise * (rand() - 0.5));
      c.lineTo(Math.cos(a) * d, Math.sin(a) * d);
    }
    c.closePath();
    c.fill();
  }
  for (let i = 0; i < (metal ? 8 : 16); i++) {
    c.rotate(rand() * 6.28);
    c.strokeStyle = metal ? "#eee3c98c" : "#211e1eb0";
    c.lineWidth = 0.6 + rand() * 2;
    c.beginPath();
    c.moveTo(20, 0);
    c.lineTo(41, rand() * 9);
    c.lineTo(51 + rand() * 37, rand() * 17 - 8);
    c.stroke();
  }
  const lip = c.createLinearGradient(-24, -40, 21, 35);
  lip.addColorStop(0, metal ? "#ede8d3" : "#c3b9a2");
  lip.addColorStop(0.54, "#756b5a");
  lip.addColorStop(0.7, "#362f29");
  lip.addColorStop(1, metal ? "#bcb8ad" : "#958977");
  ring(47, metal ? 0.52 : 0.83, lip);
  for (let i = 0; i < 145; i++) {
    c.rotate(rand() * 6.28);
    const d = 27 + rand() ** 2 * 53;
    c.fillStyle = rand() < 0.48 ? "#1b140c96" : "#ece1c185";
    c.fillRect(d, 0, 1 + rand() * 5, rand() * 3);
  }
  ring(33, 0.32, "#342f28");
  ring(27, 0.36, "#100e0b");
  ring(20, 0.27, "#050504");
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  const batch = new T.InstancedMesh(
    new T.PlaneGeometry(1, 1),
    new T.MeshStandardMaterial({
      metalness: metal ? 0.26 : 0,
      roughness: metal ? 0.53 : 0.91,
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    48,
  );
  batch.receiveShadow = true;
  batch.count = 0;
  batch.frustumCulled = false;
  return batch;
}

// Billboard streaks follow the projected flight vector. Dust expands in
// camera space and uses the same fixed-size simulation pool.
function plume(dust) {
  const g = new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(1, 1));
  for (const name of ["origin", "velocity", "state"])
    g.setAttribute(
      name,
      new T.InstancedBufferAttribute(new Float32Array(128 * 3), 3).setUsage(
        T.DynamicDrawUsage,
      ),
    );
  const mesh = new T.Mesh(
    g,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: dust ? T.NormalBlending : T.AdditiveBlending,
      defines: dust ? { DUST: 1 } : {},
      vertexShader: `
    attribute vec3 origin,velocity,state;
    varying vec2 coord;
    varying float energy;
    void main(){
      coord=uv*2.-1.;energy=state.x;
      vec4 p=modelViewMatrix*vec4(origin,1.);
      #ifdef DUST
        p.xy+=position.xy*state.y;
      #else
        vec3 v=mat3(modelViewMatrix)*velocity;
        vec2 trail=v.xy-v.z*p.xy/min(-.01,p.z);
        vec2 dir=normalize(trail+vec2(.0001));
        p.xy+=trail*(uv.x-1.)*state.z+vec2(-dir.y,dir.x)*position.y*state.y;
      #endif
      gl_Position=projectionMatrix*p;
    }`,
      fragmentShader: `
    varying vec2 coord;
    varying float energy;
    void main(){
      #ifdef DUST
        float f=max(0.,1.-dot(coord,coord));
        gl_FragColor=vec4(vec3(.21,.175,.131),f*f*energy*.21);
      #else
        float a=abs(coord.y);
        float hot=exp(-a*a*37.);
        float tail=smoothstep(-1.,.84,coord.x)*(1.-smoothstep(.75,1.,coord.x));
        gl_FragColor=vec4(mix(vec3(1.,.085,.009),vec3(3.9,1.94,.52),energy*hot),tail*(hot+.24*(1.-a))*energy);
      #endif
      #include <colorspace_fragment>
    }`,
    }),
  );
  mesh.frustumCulled = false;
  g.instanceCount = 0;
  return mesh;
}

export function createImpacts(scene, masonry = []) {
  const marks = [crater(false), crater(true)],
    clouds = [plume(false), plume(true)];
  scene.add(...marks, ...clouds);
  const basis = new T.Matrix4(),
    instance = new T.Matrix4(),
    normals = new T.Matrix3(),
    n = new T.Vector3(),
    axis = new T.Vector3(0, 0, 1),
    stamp = new T.Object3D();
  const cursor = [0, 0],
    pool = Array.from({ length: 128 }, () => ({
      p: new T.Vector3(),
      v: new T.Vector3(),
      life: 0,
    }));
  let next = 0;
  function hit(info, secondary = false) {
    const o = info.object,
      m = Array.isArray(o.material)
        ? o.material[info.face.materialIndex]
        : o.material;
    const metal = !(masonry.includes(m) || m?.userData?.stone);
    basis.copy(o.matrixWorld);
    if (o.isInstancedMesh) {
      o.getMatrixAt(info.instanceId, instance);
      basis.multiply(instance);
    }
    n.copy(info.face.normal).applyNormalMatrix(normals.getNormalMatrix(basis));
    if (info.normal && info.normal.dot(info.face.normal) < 0) n.negate();
    const type = +metal,
      batch = marks[type];
    stamp.position.copy(info.point).addScaledVector(n, 0.0016);
    stamp.quaternion.setFromUnitVectors(axis, n);
    stamp.rotateZ(Math.random() * 6.28);
    stamp.scale.setScalar(
      (metal ? 0.103 : 0.157) *
        (0.76 + Math.random() * 0.48) *
        (secondary ? 0.68 : 1),
    );
    stamp.updateMatrix();
    batch.setMatrixAt(cursor[type], stamp.matrix);
    cursor[type] = (cursor[type] + 1) % 48;
    batch.count = Math.min(48, batch.count + 1);
    batch.instanceMatrix.needsUpdate = true;
    const count = secondary ? 4 : metal ? 20 : 13;
    for (let i = 0; i < count; i++) {
      const a = pool[next];
      next = (next + 1) % pool.length;
      a.dust = !metal || i < 3;
      a.p.copy(stamp.position);
      a.v.randomDirection();
      a.v
        .addScaledVector(n, 0.22 + Math.random() * 0.9 - a.v.dot(n))
        .normalize()
        .multiplyScalar(
          a.dust ? 0.37 + Math.random() * 1.53 : 2 + Math.random() ** 2 * 11,
        );
      a.life = a.ttl = a.dust
        ? 0.16 + Math.random() * 0.34
        : 0.058 + Math.random() * 0.165;
      a.size = a.dust
        ? 0.17 + Math.random() * 0.28
        : 0.009 + Math.random() * 0.019;
    }
  }
  function tick(dt) {
    for (const cloud of clouds) cloud.geometry.instanceCount = 0;
    for (const a of pool) {
      if (a.life <= 0 || (a.life -= dt) <= 0) continue;
      a.v.y += (a.dust ? 0.31 : -12) * dt;
      a.v.multiplyScalar(Math.exp(-dt * (a.dust ? 3.7 : 2.6)));
      a.p.addScaledVector(a.v, dt);
      const g = clouds[+a.dust].geometry,
        i = g.instanceCount++,
        f = a.life / a.ttl;
      g.attributes.origin.setXYZ(i, a.p.x, a.p.y, a.p.z);
      g.attributes.velocity.setXYZ(i, a.v.x, a.v.y, a.v.z);
      g.attributes.state.setXYZ(
        i,
        f,
        a.size * (a.dust ? 1.18 - f : 0.48 + 0.52 * f),
        Math.min(0.016, a.ttl - a.life) * (0.46 + f * 0.7),
      );
    }
    for (const { geometry: g } of clouds)
      if (g.instanceCount)
        for (const k of ["origin", "velocity", "state"])
          g.attributes[k].needsUpdate = true;
  }
  return {
    hit,
    tick,
    reset() {
      for (const a of pool) a.life = 0;
      for (const m of marks) m.count = 0;
      cursor.fill(0);
      tick(0);
    },
  };
}
