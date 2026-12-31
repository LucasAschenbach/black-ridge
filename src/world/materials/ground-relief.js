import { MeshStandardMaterial } from "three";
import { sunlight } from "../../render/daylight.js";

export const fineRelief = { value: true };
export const groundSun = { value: sunlight };

// The road, its material boundaries and small props must all agree on
// the same world-space height. A dry joint is about 8 mm below the crown.
export const pavingField = `
 uniform bool fineRelief;
 uniform sampler2D paving;
 uniform vec3 groundSun;
 vec2 courseUV(vec2 p){return p.yx*vec2(.3125,-.3125);}
 float padEdge(vec2 p){
   vec2 lip=abs(p-vec2(8.264,7.011))-vec2(12.,8.);
   return max(lip.x,lip.y);
 }
 float reliefMetres(float h){return .010*(h-.51);}
 // The sun atlas can't resolve a joint. Trace a short distance across
 // its actual height field, keeping sky lighting out of the comparison.
 float obstruction(vec2 p,float t){
   vec2 uv=courseUV(p+t*groundSun.xz);
   return reliefMetres(textureLod(paving,uv,.75).b)-t*groundSun.y;
 }
 float groundShadow(vec2 p,float lift){
   float ridge=max(obstruction(p,.003),obstruction(p,.009));
   return smoothstep(.0001,.0019,ridge-lift);
 }
`;

// Walk from the top of a block towards its bed. On the flat upper faces
// the second sample normally brackets the hit. Interpolate the crossing
// so the surface does not pop between layers as the camera travels.
export const paverRay = `
 float firstSurface(vec2 uv,vec2 slope,vec2 dx,vec2 dy){
   float previous=1.-textureGrad(paving,uv+slope*reliefMetres(1.),dx,dy).b;
   for(int i=1;i<=4;i++){
     float h=1.-.25*float(i);
     float gap=h-textureGrad(paving,uv+slope*reliefMetres(h),dx,dy).b;
     if(gap<=0.) return h-.25*gap/max(.0001,previous-gap);
     previous=gap;
   }
   return 0.;
 }
`;

export function gravelMaterial({ paving, silt }) {
  const chips = new MeshStandardMaterial({ roughness: 0.74 });
  chips.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { paving, silt, fineRelief, groundSun });
    shader.vertexShader =
      "varying vec2 chipLift;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
       // Height above the local slab in metres and in instance units.
       chipLift=vec2(length(instanceMatrix[1].xyz),1.)*(position.y+.22);`,
      );
    shader.fragmentShader =
      pavingField +
      `
      varying vec2 chipLift;
      uniform sampler2D silt;
    ` +
      shader.fragmentShader
        .replace(
          "#include <roughnessmap_fragment>",
          `
        #include <roughnessmap_fragment>
        vec2 stoneUV=lightPosition.xz+lightPosition.y*vec2(.71,-.92);
        vec3 fleck=texture2D(silt,stoneUV*2.7).rgb;
        float exposed=smoothstep(.01,.51,chipLift.y);
        float grain=smoothstep(.14,.72,fleck.b);
        diffuseColor.rgb*=(.55+.49*exposed)*(.66+.81*grain);
        roughnessFactor=.50+.32*exposed-.16*grain;
      `,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `
        #include <normal_fragment_maps>
        vec2 grit=(fleck.rg-.5)*.65;
        normal=normalize(normal+mat3(viewMatrix)*vec3(grit.x,.07,-grit.y));
      `,
        )
        .replace(
          "#include <lights_fragment_maps>",
          `
        if(fineRelief && chipLift.x<.006 && padEdge(lightPosition.xz)<0.){
          float nearStone=1.-smoothstep(3.,8.,length(vViewPosition));
          if(nearStone>0.){
            float visibility=1.-nearStone*groundShadow(lightPosition.xz,chipLift.x);
            reflectedLight.directDiffuse*=visibility;
            reflectedLight.directSpecular*=visibility;
          }
        }
        #include <lights_fragment_maps>
      `,
        )
        .replace(
          "#include <aomap_fragment>",
          `
        #include <aomap_fragment>
        // The socket in the road blocks ambient sky near the base, even
        // on the shaded side where there is no direct light to occlude.
        reflectedLight.indirectDiffuse*=.62+.38*exposed;
        reflectedLight.indirectSpecular*=.47+.53*exposed;
      `,
        );
  };
  return chips;
}
