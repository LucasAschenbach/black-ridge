import * as T from "three";
import { sunlight } from "../../render/daylight.js";
import { currents } from "../../render/vapour.js";

// Log-spaced survey rings and the matching surface-light atlas are baked
// together in tools/cascade-terrain.py. Bearings increase clockwise from
// north. Elevation is stored as rise/run in signed 16-bit integers.
function basin(buffer) {
  const view = new DataView(buffer);
  const columns = view.getUint16(0, true),
    count = view.getUint16(2, true);
  let byte = 4;
  const layers = [];
  for (let i = 0; i < count; i++) {
    const rows = view.getUint32(byte, true);
    const near = view.getFloat32(byte + 4, true);
    const far = view.getFloat32(byte + 8, true);
    const origin = view.getFloat32(byte + 12, true);
    const span = view.getFloat32(byte + 16, true);
    const heights = new Int16Array(buffer, byte + 20, rows * columns);
    byte += 20 + heights.byteLength;
    const rings = [];
    // Only keep faces which can emerge above a closer crest from somewhere
    // in the yard. A column's horizon includes the lateral foreground that
    // could occlude it from both ends of a 76 m baseline.
    const skyline = new Float32Array(columns).fill(-1);
    for (let row = 0; row < rows; row++) {
      const t = row / (rows - 1);
      const r = near * Math.pow(far / near, t);
      const line = heights.subarray(row * columns, (row + 1) * columns);
      const pad = Math.ceil((38 * columns) / (2 * Math.PI * r));
      const visible = new Uint8Array(columns);
      for (let x = 0; x < columns; x++) {
        const y = line[x] / 32760;
        visible[x] = +(y > skyline[x] - 0.008 - 24 / r);
        if (y <= skyline[x]) continue;
        let low = y;
        for (let j = x - pad; j <= x + pad; j++)
          low = Math.min(low, line[(j + columns) % columns] / 32760);
        skyline[x] = Math.max(skyline[x], low - 25 / r);
      }
      rings.push({ r, v: origin + t * span, line, visible });
    }
    layers.push(rings);
  }
  return { layers, columns };
}

// The ordinary far plane clips all three ranges. Test the four side
// planes against each wedge in direction space, retaining the camera
// offset at the nearest radius (including for reflected cameras).
function sector(index, count, crown = 0) {
  const centre = ((index + 0.5) * 2 * Math.PI) / count;
  const x = Math.sin(centre),
    z = -Math.cos(centre);
  const pad = Math.PI / count + crown;
  return (frustum) => {
    if (!frustum.planes) return true;
    for (let j = 0; j < 4; j++) {
      const { normal: n, constant } = frustum.planes[j];
      const rise = n.y >= 0 ? (crown ? 0.59 : 1) : -1;
      if (
        x * n.x + z * n.z + rise * n.y + pad + Math.max(0, constant / 159) <
        0
      )
        return false;
    }
    return true;
  };
}

function terrainMesh(layers, columns, side, stone, mobile) {
  const step = mobile ? 2 : 1;
  const width = columns / (2 * step),
    stride = width + 1;
  const size = layers.reduce((n, l) => n + l.length * stride, 0);
  const positions = new Float32Array(size * 3);
  const tex = new Float32Array(size * 2);
  const detail = new Float32Array(size * 4);
  const strips = Array.from({ length: 32 }, () => []);
  let i = 0;
  for (const [k, layer] of layers.entries()) {
    let last;
    for (const { r, v, line, visible } of layer) {
      for (let j = 0; j <= width; j++, i++) {
        const x = ((side * width + j) * step) % columns;
        const angle = x * ((2 * Math.PI) / columns);
        positions[i * 3] = r * Math.sin(angle);
        positions[i * 3 + 1] = (r * line[x]) / 32760;
        positions[i * 3 + 2] = -r * Math.cos(angle);
        tex[i * 2] = (j / width + side) * 0.5;
        tex[i * 2 + 1] = v;
        // Project talus and forest detail across the steep face rather
        // than down onto the nearly vertical shelves. Vertices retain
        // fixed material coordinates as the eye moves past each spur.
        const az = j / width + side;
        const u = az + (k === 1 ? 0.455 : 0.93) + 0.036 * Math.sin(3 * angle);
        const slope = line[x] / 32760;
        detail[i * 4] = u;
        detail[i * 4 + 1] =
          0.618 + (slope - 0.398) * 1.57 + 0.024 * Math.sin(8 * Math.PI * u);
        detail[i * 4 + 2] = slope;
        detail[i * 4 + 3] = k;
        if (!j || !last) continue;
        // Include hidden-by-neighbour votes at both ends and at any skipped
        // bearing so a narrow exposed peak can't open a hole in the mesh.
        const before = (x || columns) - step;
        if (visible[x] || visible[before] || last[x] || last[before] ||
            (mobile && (visible[before+1] || last[before+1])))
          strips[Math.floor(((j - 1) * strips.length) / width)].push(
            i - stride - 1,
            i - stride,
            i,
            i - stride - 1,
            i,
            i - 1,
          );
      }
      last = visible;
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new T.BufferAttribute(tex, 2));
  geo.setAttribute("detail", new T.BufferAttribute(detail, 4));
  const bounds = [0];
  const tests = strips.map((indices, j) => {
    bounds.push(bounds[j] + indices.length);
    return sector(strips.length * side + j, strips.length * 2);
  });
  const indices = new Uint32Array(bounds.at(-1));
  strips.forEach((s, j) => indices.set(s, bounds[j]));
  geo.setIndex(new T.BufferAttribute(indices, 1));
  const mesh = new T.Mesh(geo, stone);
  mesh.intersectsFrustum = (frustum) => {
    let a = 0,
      b = tests.length;
    while (a < b && !tests[a](frustum)) a++;
    if (a === b) return false;
    while (!tests[b - 1](frustum)) b--;
    geo.setDrawRange(bounds[a], bounds[b] - bounds[a]);
    return true;
  };
  return mesh;
}

const mountainVertex = `
  attribute vec4 detail;
  varying vec4 strata;
  varying vec2 tex;
  varying vec3 ray;
  void main() {
    tex = uv;
    strata = detail;
    ray = position - cameraPosition;
    vec4 p = projectionMatrix * vec4(mat3(viewMatrix)*ray, 1.);
    // Use the narrow interval beyond the arena for all the distant land.
    // Preserve perspective and ordering even in planar reflections.
    p.z = p.w*(.999987 - .063/length(ray));
    gl_Position = p;
  }
`;
const mountainAir = `
  uniform vec3 solar;
  uniform highp sampler3D airField;
  uniform float age;
  varying vec2 tex;
  varying vec3 ray;
  vec3 valley(vec3 land) {
    float dist=length(ray);
    vec3 dir=ray/dist;
    float light=max(0.,dot(dir,solar));
    float low=1.-smoothstep(.102,.438,dir.y);
    float forward=.44*pow(light,7.)+.67*pow(light,46.);
    // Every sightline to the mountains crosses the damp air around the
    // yard. Steep rays leave that layer earlier, then accumulate thinner
    // haze out to the ridge. Tree crowns and terrain share this path.
    float basin=1.-smoothstep(.10,.48,dir.y);
    float opticalDepth=dist*(.00022+.00018*low)+min(dist,480.)*(.00062+.00155*basin);
    float air=1.-exp(-opticalDepth);
    vec3 haze=vec3(.122,.17,.221)+.064*low;
    vec3 col=mix(land,haze,.026+air*.88);
    // Wisps wrap a contour in world space, leaving the closer side of
    // each spur visible. The second bank lifts through the rock chimney.
    vec3 p=ray+cameraPosition;
    vec3 uvw=p*vec3(.00128,.006,.00128);
    uvw.x+=age*.00186;
    float body=textureLod(airField,uvw,0.).x;
    uvw.y+=(body-.5)*.24;
    float wisp=textureLod(airField,uvw*vec3(3.2,2.4,2.35)-vec3(age*.0017),0.).x;
    float bed=p.y+81.*(body-.5)+18.*(wisp-.5);
    float mist=1.-smoothstep(5.,94.,abs(bed-117.-.048*p.x+.038*p.z));
    mist+=.8*(1.-smoothstep(5.,185.,abs(bed-312.+.069*p.x+.094*p.z)));
    float cover=mist*smoothstep(.338,.826,.73*body+.27*wisp);
    // A band of stratus crosses the valley in front of the upper
    // forest. Terminate on the incoming terrain, not at the sky.
    vec3 parcel=cameraPosition+dir*726.;
    vec3 plume=(parcel+vec3(age*1.6,0.,0.))*vec3(.0017,.009,.0017);
    float base=textureLod(airField,plume*.73,0.).x;
    float curl=textureLod(airField,plume*vec3(3.43,1.66,3.43),0.).x;
    float bank=parcel.y-191.-.055*parcel.z+(base-.5)*53.+(curl-.5)*28.;
    float veil=(1.-smoothstep(4.,74.,abs(bank)))*smoothstep(.325,.83,.65*base+.35*curl);
    float crossing=smoothstep(646.,924.,dist);
    float hazeMix=1.-(1.-.34*cover)*(1.-.55*veil*crossing);
    col=mix(col,vec3(.28,.337,.395)+vec3(.166,.126,.082)*forward,hazeMix);
    col+=vec3(.131,.091,.058)*forward*(.42+.45*low+.3*air);
    return col;
  }
`;

// Individual crowns sit on the survey triangles. Sample only the uphill
// side and keep the bottom of each trunk below the corresponding facet.
function foothills(layers, columns, uniforms, needles, mobile) {
  let seed = 921;
  const rand = () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296;
  const sectors = Array.from({ length: 8 }, () => []);
  for (const [k, layer] of layers.entries()) {
    if (k === 2) break;
    const skyline = new Float32Array(columns);
    for (let j = 1; j < layer.length; j++) {
      const row = layer[j],
        previous = layer[j - 1];
      for (let x = 0; x < columns; x++) {
        const y = row.line[x] / 32760;
        const old = skyline[x];
        skyline[x] = Math.max(old, y);
        if (y < 0.055 || y < old - 0.018 || (k && y > 0.359)) continue;
        const rise = y - previous.line[x] / 32760;
        if (rise < -0.018 || rise > 0.064) continue;
        const next = (x + 1) % columns;
        const rich = k ? 0.954 : 1.48;
        const count = Math.min(
          7,
          Math.floor(rand() + rich * (0.83 + Math.max(0, rise) * 95)),
        );
        for (let n = 0; n < count; n++) {
          const u = rand(),
            v = rand(),
            angle = (x + u) * ((2 * Math.PI) / columns);
          const r = T.MathUtils.lerp(previous.r, row.r, v);
          const rise =
            (1 - Math.max(u, v)) * previous.line[x] * previous.r +
            Math.min(u, v) * row.line[next] * row.r +
            (u > v
              ? (u - v) * previous.line[next] * previous.r
              : (v - u) * row.line[x] * row.r);
          const h = rise / 32760;
          const size = (k ? 9.5 : 6.1) * (0.49 + 0.84 * rand());
          // Thin the understorey after sampling to preserve the positions
          // and outline of the tallest trees across presets.
          if (mobile && (size < (k ? 9.6 : 6.3) || n > 1)) continue;
          const roots = sectors[Math.floor((x * sectors.length) / columns)];
          roots.push(
            r * Math.sin(angle),
            h - size * 0.161,
            -r * Math.cos(angle),
            size,
          );
        }
      }
    }
  }
  const mat = new T.ShaderMaterial({
    uniforms: { ...uniforms, crown: { value: needles } },
    alphaToCoverage: true,
    vertexShader: `
      attribute vec4 root;
      varying vec3 ray;
      varying vec2 tex;
      varying float sunSide;
      uniform vec3 solar;
      void main(){
        vec3 axis=normalize(vec3(-root.z,0.,root.x));
        vec3 offset=axis*position.x*.5+vec3(0.,position.y,0.);
        ray=root.xyz+offset*root.w-cameraPosition;
        vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*ray,1.);
        p.z=p.w*(.999987 - .063/length(ray));
        gl_Position=p;
        float id=float(gl_InstanceID);
        float variant=fract(id*.618034);
        float face=fract(id*.32187)>.5?1.:-1.;
        tex=vec2((floor(variant*8.)+.5+position.x*face)*.125,position.y);
        sunSide=(.48+fract(id*.27183)*.83)*(.57+.84*position.y+.54*dot(axis,solar)*position.x);
      }
    `,
    fragmentShader: `
      uniform sampler2D crown;
      varying float sunSide;
      ${mountainAir}
      void main() {
        vec4 data=texture2D(crown,tex,-.29);
        float a=smoothstep(.15,.795,data.a);
        if(a<.055)discard;
        float lit=sunSide*data.r;
        vec3 needles=vec3(.005,.009,.009)+vec3(.009,.015,.006)*lit;
        needles+=vec3(.149,.079,.014)*smoothstep(.873,1.54,lit);
        gl_FragColor=vec4(valley(needles),a);
        #include <colorspace_fragment>
      }
    `,
  });
  return sectors.map((roots, i) => {
    const geo = new T.InstancedBufferGeometry();
    geo.setAttribute(
      "position",
      new T.Float32BufferAttribute(
        [-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0],
        3,
      ),
    );
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    geo.setAttribute(
      "root",
      new T.InstancedBufferAttribute(new Float32Array(roots), 4),
    );
    geo.instanceCount = roots.length / 4;
    const forest = new T.Mesh(geo, mat);
    forest.renderOrder = 6;
    forest.intersectsFrustum = sector(i, sectors.length, 0.022);
    forest.name = "Basin timberline";
    return forest;
  });
}

export function ridgeline(world, loader) {
  const mobile = world.userData.mobile;
  function detail(name) {
    const tex = loader.load("/ridge/" + name + ".webp");
    tex.colorSpace = T.SRGBColorSpace;
    tex.wrapS = T.MirroredRepeatWrapping;
    tex.anisotropy = 4;
    return { value: tex };
  }
  const climate = {
    cirque: detail("alps"),
    faults: { value: loader.load("/ridge/alps-slope.webp") },
    firs: detail("treeline"),
    solar: { value: sunlight },
    airField: { value: currents },
    age: { value: 0 },
  };
  climate.faults.value.wrapS = T.MirroredRepeatWrapping;
  const radiance = loader.load("/ridge/basin.webp");
  radiance.colorSpace = T.SRGBColorSpace;
  radiance.flipY = false;
  radiance.wrapS = T.RepeatWrapping;
  radiance.anisotropy = 4;
  const needles = loader.load("/ridge/firs.webp");
  const reader = new T.FileLoader(loader.manager).setResponseType(
    "arraybuffer",
  );
  reader.load("/ridge/basin.bin", (data) => {
    const { layers, columns } = basin(data);
    world.add(...foothills(layers, columns, climate, needles, mobile));
    const stone = new T.ShaderMaterial({
      uniforms: { ...climate, rock: { value: radiance } },
      side: T.DoubleSide,
      vertexShader: mountainVertex,
      fragmentShader: `
          uniform sampler2D rock, cirque, faults, firs;
          varying vec4 strata;
          ${mountainAir}
          void main(){
            vec3 c=texture2D(rock,tex,.56).rgb;
            float deep=smoothstep(.02,.88,strata.w);
            // Shift the grain of the outcrops with the painted slope, and use
            // finer relief towards the snow line.
            vec2 rockUV=vec2(2.*strata.x+.852-.046*cos(15.708*strata.x)
                -.089*(strata.z-.42),
                strata.y);
            vec4 r=texture2D(cirque,rockUV,-.35);
            // Additional faces for crags which crest above a low saddle in
            // the atlas. Both projections have constant vertical scale.
            float shelf=strata.x*2.5+.69*strata.z+.023*sin(31.4159*strata.x);
            vec2 high=vec2(.111+.193*abs(fract(shelf)*2.-1.),
                clamp(.196+strata.z*1.04+sin(strata.x*15.708)*.023,.196,.841));
            vec4 top=texture2D(cirque,high,-.16);
            vec3 crag=mix(top.rgb,r.rgb,r.a);
            vec3 fissure=texture2D(faults,rockUV,-.42).rgb;
            float facets=dot(fissure.xy-.5,vec2(1.05,.968))+(fissure.b-.54)*.64;
            crag*=1.+r.a*clamp(facets,-.56,.54);
            vec2 grove=vec2(strata.x*3.0+.106,clamp(strata.z*1.42+.069,.02,.71));
            vec4 f=texture2D(firs,grove,-.28);
            vec3 pines=f.rgb*vec3(.177,.214,.22);
            float peak=deep*smoothstep(.244,.419,strata.z);
            vec3 alpine=mix(pines,crag*vec3(.226,.259,.296),peak);
            float lift=clamp(.528+c.g*7.04,.537,1.37);
            float alpha=mix(f.a,max(top.a,r.a),peak);
            vec3 base=mix(min(c,vec3(.034,.049,.043)),c,peak);
            vec3 material=mix(base,alpine*(lift*mix(1.,.876,peak)),(.912-.11*peak)*alpha);
            // High-frequency fractured rock breaks up the reflected texture.
            vec2 fine=vec2(strata.x*5.+strata.z*.548, 3.13*strata.z+.032*cos(18.84956*strata.x));
            fine.y=.735-.371*abs(fract(fine.y)*2.-1.);
            vec3 cleft=texture2D(faults,fine,-.21).rgb;
            float edge=dot(cleft.xy-.5,vec2(.774,1.22))+(cleft.b-.5)*.51;
            material*=1.+peak*clamp(1.96*edge,-.54,.70);
            gl_FragColor=vec4(valley(material),1.);
            #include <colorspace_fragment>
          }
        `,
    });
    for (let side = 0; side < 2; side++) {
      const range = terrainMesh(layers, columns, side, stone, mobile);
      range.name = side ? "West ridge" : "East ridge";
      range.renderOrder = 5;
      world.add(range);
    }
  });
  return (time) => {
    climate.age.value = time;
  };
}

// The site HDR probe supplies the incident light. The higher-resolution
// photographed sky is a separate upper hemisphere, shared by the water
// and glazed facade captures. The buried horizon hides its original sun.
export function stormFront(world, loader) {
  const clouds = loader.load("/ridge/weather.webp");
  clouds.wrapS = T.RepeatWrapping;
  const storm = loader.load("/ridge/squall.webp");
  storm.colorSpace = T.SRGBColorSpace;
  const dome = world.userData.mobile ? new T.SphereGeometry(1, 64, 32) :
    new T.SphereGeometry(1, 128, 64);
  const sky = new T.Mesh(
    dome,
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: {
        clouds: { value: clouds },
        storm: { value: storm },
        solar: { value: sunlight },
      },
      vertexShader: `
    varying vec3 ray;
    varying vec2 field;
    void main(){
      ray=position;
      field=vec2(1.2895-uv.x,(uv.y-.5)*2.);
      vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*ray,1.);
      gl_Position=p.xyww;
    }`,
      fragmentShader: `
    varying vec3 ray;
    varying vec2 field;
    uniform sampler2D clouds,storm;
    uniform vec3 solar;
    void main(){
      vec3 d=normalize(ray);
      float sun=max(0.,dot(d,solar));
      float dist=length(d-solar);
      float height=.106+.894*pow(max(0.,field.y),.701);
      vec3 packedSky=texture2D(clouds,vec2(field.x,height),-.21).rgb;
      vec3 sky=(exp2(4.3*packedSky)-1.)*.5;
      float horizon=1.-smoothstep(.0,.48,d.y);
      // Retain cool shadow detail and a neutral break under the clouds.
      float level=dot(sky,vec3(.27,.63,.1));
      vec3 density=mix(vec3(level),sky,.47);
      vec3 radiance=pow(max(density,vec3(.01)),vec3(1.54))*vec3(.081,.102,.136);
      radiance+=vec3(.014,.022,.035)+horizon*vec3(.033,.055,.067);
      // A lower bank catches the sun at the advancing edge. Use a
      // tangent projection here to cross the panorama's seam without
      // stretching the narrow silver rims or burning out the whole sky.
      vec3 right=normalize(cross(solar,vec3(0.,1.,0.)));
      vec2 plane=vec2(dot(d,right),dot(d,cross(right,solar)));
      vec2 windowUV=vec2(.214,.222)+plane*vec2(.365,1.095);
      vec3 gap=texture2D(storm,windowUV).rgb;
      float cover=smoothstep(.57,.867,sun)*smoothstep(.0,.063,windowUV.x)*(1.-smoothstep(.85,1.,windowUV.y));
      vec3 bank=max(vec3(.015),1.42*gap-.141);
      vec3 lower=vec3(.023,.036,.055)+pow(bank,vec3(1.51))*vec3(.39,.47,.59);
      radiance=mix(radiance,lower*(.81+.16*level),cover);
      float silver=pow(sun,12.)*pow(max(0.,bank.g),2.1)*cover;
      vec3 direct=vec3(1.,.704,.421);
      radiance+=vec3(1.,.712,.442)*silver*1.88;
      radiance+=direct*(.0042/(dist+.046)+.00133/(dist*dist+.0002));
      radiance+=vec3(1.,.855,.64)*(1.-smoothstep(.0065,.012,dist))*16.;
      gl_FragColor=vec4(radiance,1.);
      #include <colorspace_fragment>
    }`,
    }),
  );
  sky.frustumCulled = false;
  sky.name = "Break in the weather";
  sky.renderOrder = 10;
  world.add(sky);
}
