import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { serviceHardware } from "./lift-hardware.js";

// This model is parked. Collapse its articulated parts into one instanced
// draw per material. Expand quantized coordinates before applying transforms.
export function parkLift(source, data) {
  let expected = 0;
  source.traverse((o) => {
    if (o.isMesh) expected += 2 * o.geometry.attributes.position.count;
  });
  if (data?.byteLength !== expected) {
    console.warn("Missing or outdated forklift bake, using original materials");
    return source;
  }
  const bounds = new T.Box3().setFromObject(source);
  const groups = new Map();
  let offset = 0;
  source.updateMatrixWorld(true);
  source.traverse((o) => {
    if (!o.isMesh) return;
    const g = new T.BufferGeometry();
    const n = o.geometry.attributes.position.count;
    for (const name of ["position", "normal", "uv"]) {
      const attr = o.geometry.getAttribute(name);
      if (!attr) continue;
      const dest = new T.BufferAttribute(
        new Float32Array(attr.itemSize * n),
        attr.itemSize,
      );
      for (let i = 0; i < n; i++)
        for (let j = 0; j < attr.itemSize; j++)
          dest.setComponent(i, j, attr.getComponent(i, j));
      g.setAttribute(name, dest);
    }
    g.setIndex(o.geometry.index);
    g.setAttribute(
      "exposurePair",
      new T.BufferAttribute(new Uint8Array(data, offset, n * 2), 2, true),
    );
    offset += n * 2;
    g.applyMatrix4(o.matrixWorld);
    if (o.name === "body") removeCabTrim(g, bounds);
    if (!groups.has(o.material)) groups.set(o.material, []);
    groups.get(o.material).push(g);
  });

  const parked = new T.Group();
  for (const [m, gs] of groups) {
    if (m.name === "bolt") {
      const hardware = serviceHardware(bounds);
      if (!gs[0].hasAttribute("uv"))
        for (const part of hardware) part.deleteAttribute("uv");
      gs.push(...hardware);
    }
    const merged = gs.length === 1 ? gs[0] : mergeGeometries(gs);
    parked.add(new T.Mesh(merged, m));
  }
  return parked;
}

// The seat and spinner are disconnected islands of the body atlas.
// Replace their triangles after reading the bake so vertex IDs stay stable.
function removeCabTrim(g, bounds) {
  const origin = bounds.getCenter(new T.Vector3());
  origin.y = bounds.min.y;
  const scale = new T.Vector3(1.48, 2.52, 4.15).divide(
    bounds.getSize(new T.Vector3()),
  );
  const p = g.attributes.position,
    v = new T.Vector3();
  const trim = new Uint8Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const { x, y, z } = v.fromBufferAttribute(p, i).sub(origin).multiply(scale);
    trim[i] =
      (Math.abs(x) < 0.39 && y > 1.21 && y < 2 && z > -0.98 && z < -0.31) ||
      (x > 0.118 &&
        x < 0.155 &&
        y > 1.529 &&
        y < 1.612 &&
        z > 0.133 &&
        z < 0.205);
  }
  const indices = g.index.array,
    kept = [];
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      c = indices[i + 2];
    if (!(trim[a] && trim[b] && trim[c])) kept.push(a, b, c);
  }
  g.setIndex(kept);
}

// Project the fleet stencil onto both counterweight panels. Use the parked
// position for identity since visibility culling repacks the instance buffer.
function fleetSheet() {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 704;
  const ctx = canvas.getContext("2d");
  for (const [i, id] of ["18", "32", "07", "24"].entries()) {
    ctx.save();
    ctx.translate((i % 2) * 512, Math.floor(i / 2) * 256);
    ctx.fillStyle = "#ede6cd";
    ctx.font = "900 201px Arial";
    ctx.fillText(id, 185, 201);
    ctx.font = "bold 44px Arial";
    ctx.fillText("BR", 44, 108);
    ctx.fillRect(46, 125, 120, 6);
    ctx.font = "bold 27px Arial";
    ctx.fillText("2.5 TON", 44, 167);
    ctx.fillStyle = "#ffae32";
    for (let j = 0; j < 3; j++) {
      ctx.fillRect(45 + j * 37, 181, 31, 16);
    }
    ctx.clearRect(245, 30, 5, 200);
    ctx.clearRect(360, 30, 5, 200);
    ctx.restore();
  }
  // The bottle data plate shares the fleet-number atlas.
  ctx.translate(0, 512);
  ctx.fillStyle = "#cdc7ae";
  ctx.fillRect(6, 7, 623, 178);
  ctx.fillStyle = "#812717";
  ctx.fillRect(12, 13, 611, 43);
  ctx.fillStyle = "#f1e7cd";
  ctx.font = "bold 32px Arial";
  ctx.fillText("WARNING     •     LP GAS", 28, 46);
  ctx.fillStyle = "#252821";
  ctx.font = "bold 26px Arial";
  ctx.fillText("BR  /  LIFT SERVICES", 24, 91);
  ctx.font = "bold 18px Arial";
  for (const [j, line] of [
    "TARE   15.6 KG      TW  31.7",
    "CAPACITY   33.5 LB",
    "TESTED    06   86",
  ].entries())
    ctx.fillText(line, 25, 118 + 23 * j);
  ctx.fillRect(313, 65, 3, 111);
  ctx.font = "bold 32px monospace";
  ctx.fillText("L 8518973", 351, 104);
  for (let i = 0; i < 78; i++) {
    const w = 1 + ((i * 31) % 7);
    if (i % 3) ctx.fillRect(330 + 3.6 * i, 116, w, 46);
  }
  ctx.translate(757, 96);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = "#ede1ba";
  ctx.fillRect(-65, -65, 130, 130);
  ctx.fillStyle = "#c62c13";
  ctx.fillRect(-61, -61, 122, 122);
  ctx.rotate(-Math.PI / 4);
  ctx.fillStyle = "#fce4c5";
  ctx.fill(
    new Path2D(
      "M -21 3 Q -34 -8 -17 -34 Q -17 -17 -11 -22 Q -3 -28 -5 -60 Q 24 -41 16 -18 L 26 -31 Q 37 -10 19 3 L 9 3 Q 13 -4 3 -18 Q 0 -7 -8 -2 L -6 3 Z",
    ),
  );
  ctx.font = "bold 17px Arial";
  ctx.fillText("FLAMMABLE", -53, 23);
  ctx.font = "bold 23px Arial";
  ctx.fillText("2", -6, 54);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
export function liftFinish(material, oxide, bounds) {
  if (material.name === "chrome") {
    material.color.setHex(0xb07936);
    material.metalness = 0.69;
    material.roughness = 0.39;
  }
  const body = material.name === "forklift_body0";
  const rubber = material.name === "tyre";
  const rim = material.name === "rim";
  const fastener = material.name === "bolt";
  const lens = material.name === "lamp" || material.name === "red";
  if (!(body || rubber || rim || fastener || lens)) return;
  if (rim) {
    material.color.setHex(0x74746b);
    material.metalness = 0.53;
  }
  if (lens) {
    material.emissiveIntensity = 0.12;
    material.roughness = 0.22;
  }
  const sheet = body ? fleetSheet() : null;
  const origin = bounds.getCenter(new T.Vector3());
  origin.y = bounds.min.y;
  const fit = new T.Vector3(1.48, 2.52, 4.15).divide(
    bounds.getSize(new T.Vector3()),
  );
  material.customProgramCacheKey = () => "lift-yard-" + material.name;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.oxideLift = { value: oxide };
    shader.uniforms.liftOrigin = { value: origin };
    shader.uniforms.liftFit = { value: fit };
    shader.vertexShader =
      "uniform vec3 liftOrigin,liftFit;attribute vec2 exposurePair; varying vec2 liftAO; varying vec3 localLift;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
        #include <begin_vertex>
        liftAO=exposurePair;
        localLift=(position-liftOrigin)*liftFit;
      `,
      );
    if (body) {
      shader.uniforms.fleet = { value: sheet };
      shader.vertexShader =
        "varying float unitIndex;\n" +
        shader.vertexShader.replace(
          "liftAO=exposurePair;",
          "liftAO=exposurePair; unitIndex=dot(step(vec3(-20.,0.,12.),vec3(instanceMatrix[3].x)),vec3(1.));",
        );
      shader.fragmentShader =
        "uniform sampler2D fleet;varying float unitIndex;\n" +
        shader.fragmentShader;
    }
    shader.fragmentShader =
      "uniform sampler2D oxideLift; varying vec2 liftAO; varying vec3 localLift;\n" +
      shader.fragmentShader
        .replace(
          "#include <map_fragment>",
          `
        #include <map_fragment>
        vec3 lp=lightPosition;
        vec2 plane=${fastener ? "vec2(localLift.z-.42*localLift.x,localLift.y+.37*localLift.x)*4.7" : "vec2(lp.x+lp.z,lp.y-.24*lp.z+.18*lp.x)"};
        float stain=texture2D(oxideLift,plane*vec2(1.48,.63)).r;
        float fleck=texture2D(oxideLift,plane*3.86).g;
        float dust=1.-smoothstep(.08,.81,lp.y+.33*(stain-.24));
        float recess=1.-liftAO.x;
        float scratch=smoothstep(.33,.51,fleck+.17*liftAO.y+.09*stain);
        float polish=0., damp=0.;
        ${body ? bodySurface : rubber || rim ? wheelSurface(rubber) : lens ? lensSurface : boltSurface}
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.132,.103,.071),dust*(.045+.32*stain));
        diffuseColor.rgb*=1.-.49*recess;
      `,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `
        #include <normal_fragment_maps>
        ${
          body || fastener
            ? `
        // Use the gradients of the same oxide samples as the paint.
        vec3 dxLift=dFdx(-vViewPosition), dyLift=dFdy(-vViewPosition);
        vec3 uLift=cross(dyLift,normal), vLift=cross(normal,dxLift);
        float detLift=dot(dxLift,uLift);
        float relief=${body ? ".0016*fleck+.0024*stain+.0011*chip" : ".00042*fleck+.00019*stain"};
        vec3 slopeLift=(dFdx(relief)*uLift+dFdy(relief)*vLift)*sign(detLift);
        normal=normalize(normal-slopeLift/max(abs(detLift),1e-8));
        `
            : ""
        }
        `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
        #include <roughnessmap_fragment>
        roughnessFactor=clamp(${body ? "roughnessFactor*.55+.155" : "roughnessFactor"}+.14*stain+.12*dust+.09*recess-.18*polish,.22,.93);
        roughnessFactor=mix(roughnessFactor,.23+.23*stain,damp);
      `,
        )
        .replace(
          "#include <metalnessmap_fragment>",
          `
        #include <metalnessmap_fragment>
        ${rubber || lens ? "" : "metalnessFactor=mix(metalnessFactor,.74,polish);"}
      `,
        );
  };
}

const bodySurface = `
  float yellow=smoothstep(.12,.48,diffuseColor.r-diffuseColor.b);
  vec3 painted=diffuseColor.rgb;
  painted=mix(painted,painted*vec3(1.,.72,.44),yellow*.83);
  float chip=smoothstep(.33,.53,fleck+.24*liftAO.y+.06*stain);
  polish=scratch*chip;
  vec2 labelUV=.5+vec2(-sign(localLift.x)*(localLift.z+1.49)/.72,(localLift.y-.946)/.36);
  vec2 tile=vec2(mod(unitIndex,2.),floor(unitIndex*.5));
  vec4 ink=texture2D(fleet,vec2(0.,3./11.)+(tile+clamp(labelUV,.01,.99))*vec2(.5,4./11.));
  painted=mix(painted,ink.rgb,step(.56,abs(localLift.x))*ink.a*(.66-.45*scratch));
  painted*=mix(.65,1.14,smoothstep(.02,.31,stain));
  painted=mix(painted,vec3(.118,.054,.023),chip*(.4+.58*yellow));
  painted=mix(painted,vec3(.33,.31,.26),polish*.76);

  vec3 bodyN=normalize(cross(dFdx(localLift),dFdy(localLift)));
  float flank=smoothstep(.52,.595,abs(localLift.x))*smoothstep(.53,.87,abs(bodyN.x));
  float counter=flank*(1.-smoothstep(-1.00,-.92,localLift.z));
  float belt=abs(localLift.y-(1.247-.15*(1.-smoothstep(-2.01,-1.89,localLift.z))));
  float heel=abs(localLift.z+2.01);
  float edge=(1.-smoothstep(.003,.040,min(belt,heel)+.030*(.23-stain)));
  float scuff=smoothstep(.15,.295,.46*stain+fleck)*edge*counter;
  painted=mix(painted,vec3(.24,.219,.174),scuff*.67);
  float boltDistance=min(abs(localLift.z+1.815),abs(localLift.z+1.032));
  float rustTail=(1.-smoothstep(.004,.023,boltDistance+.004*(stain-.2)))*
    max(0.,max(1.-abs(localLift.y-1.087)/.046,1.-abs(localLift.y-.717)/.051));
  painted*=mix(vec3(1.),vec3(.85,.51,.28),rustTail*counter*.64);
  vec2 cylinder=localLift.yz-vec2(1.5265,-1.73255);
  float tank=step(abs(localLift.x),.422)*step(length(cylinder),.19);
  float strap=1.-smoothstep(.021,.025,abs(abs(localLift.x)-.231));
  float run=1.-smoothstep(.024,.043,abs(abs(localLift.x)-.231));
  vec3 bottle=vec3(.227,.246,.242)*(.67+.66*stain);
  bottle=mix(bottle,vec3(.112,.047,.015),chip*.78);
  bottle*=1.-.49*run;
  bottle=mix(bottle,vec3(.045,.047,.05)*(.55+.7*fleck),strap);
  vec2 wrapUV=vec2(.427-localLift.x/.423,.52+cylinder.x/.079);
  vec4 decal=texture2D(fleet,clamp(wrapUV,.003,.997)*vec2(1.,3./11.));
  float decalMask=decal.a*step(.038,-cylinder.y)*tank*(1.-.58*chip);
  painted=mix(painted,bottle,tank);
  painted=mix(painted,decal.rgb*.92,decalMask);
  // Scuffed cast counterweight, oily deck, and pressed cylinder end caps.
  float rear=1.-smoothstep(-1.86,-1.69,localLift.z);
  float wear=smoothstep(.15,.43,stain+.45*fleck);
  painted*=mix(1.,.51+.65*wear,rear);
  float endCap=tank*smoothstep(.376,.412,abs(localLift.x));
  float weld=1.-smoothstep(.002,.006,abs(length(cylinder)-.126));
  painted=mix(painted,vec3(.17,.18,.17)*(.56+.68*wear+.36*weld),endCap);
  float skyward=max(0.,bodyN.y);
  damp=clamp(skyward*(.62+.31*stain)+counter*(.17+.54*stain)+.25*tank,0.,.92);
  polish=clamp(polish+scuff+.24*tank,0.,1.)*(1.-decalMask);
  diffuseColor.rgb=painted;
`;

function wheelSurface(rubber) {
  return `
    bool front=localLift.z>-.48;
    vec2 axle=localLift.zy-(front?vec2(.302,.3755):vec2(-1.289,.307));
    vec2 radial=axle/(front?vec2(.360,.376):vec2(.290,.303));
    float rr=length(radial), aa=max(.002,fwidth(rr));
    float wheelAngle=atan(radial.y,radial.x+.00001);
    float side=smoothstep(front?.567:.503,front?.628:.557,abs(localLift.x));
    ${
      rubber
        ? `
    float bead=1.-smoothstep(.006,.010+aa,min(abs(rr-.598),abs(rr-.657)));
    float shoulder=smoothstep(.79,.88,rr)*(1.-smoothstep(.962,.992,rr));
    float tooth=sin(wheelAngle*54.+rr*35.);
    float ribs=smoothstep(-.4,.4,tooth)*(1.-smoothstep(.5,2.1,fwidth(wheelAngle)*54.));
    float rubberRelief=side*(.66*bead+.70*ribs*shoulder);
    diffuseColor.rgb=max(diffuseColor.rgb*1.14,vec3(.018,.021,.022));
    diffuseColor.rgb+=vec3(.054,.050,.041)*rubberRelief+vec3(.025,.023,.019)*stain;
    damp=clamp(.19+side*.21+shoulder*.29+bead*.15+.31*stain,0.,.85);
    `
        : `
    float flange=1.-smoothstep(.005,.023+aa,min(abs(rr-.538),abs(rr-.291)));
    float worn=side*(.23+.72*flange)*smoothstep(.075,.31,stain+.4*fleck);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.33,.287,.205),worn);
    diffuseColor.rgb*=1.-side*(1.-smoothstep(.27,.47,rr))*.23;
    polish=.14+.74*worn;
    damp=.19+.36*worn+.21*stain;
    `
    }
  `;
}

const lensSurface = `
  float opt=sin((localLift.x+localLift.z)*750.);
  diffuseColor.rgb*=.70+.17*opt*(1.-smoothstep(.0012,.008,fwidth(localLift.z+localLift.x)));
  damp=.65;
`;

const boltSurface = `
  float top=clamp(normalize(cross(dFdx(localLift),dFdy(localLift))).y,0.,1.);
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.27,.237,.17),.25+.54*top);
  diffuseColor.rgb*=mix(.48,1.,liftAO.x);
  polish=.25+.42*top;
  damp=.29+.18*stain;
  if(liftAO.y<.63 && localLift.y>.88){
    float trim=floor(liftAO.y*8.);
    float wear=smoothstep(.22,.51,stain+.6*fleck);
    vec3 base=trim<.5 ? vec3(.175,.161,.143) : trim<1.5 ? vec3(.033,.035,.038) :
      trim<2.5 ? vec3(.062,.059,.055) : trim<3.5 ? vec3(.15,.128,.097) : vec3(.46,.021,.009);
    diffuseColor.rgb=mix(base,vec3(.226,.168,.104),wear*.25)*(.64+.55*liftAO.x);
    polish=trim<.5 ? .68 : .04;
    damp=trim==2. ? .45 : .16;
  }else if(localLift.y>1.3){
    float valve=step(.453,localLift.x);
    float wheel=valve*step(1.612,localLift.y);
    vec3 plate=mix(vec3(.214,.246,.248),vec3(.385,.22,.07),valve);
    plate=mix(plate,vec3(.38,.028,.012),wheel);
    float chip=smoothstep(.41,.589,stain+.6*fleck);
    diffuseColor.rgb=mix(plate,vec3(.081,.036,.014),chip)*(.43+.55*liftAO.x+.29*stain);
    polish=.46+.22*valve-.35*wheel;
  }
`;
