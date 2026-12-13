import * as T from "three";

// The helmeted variant has flat base colors. Sample fabric in the unposed
// mesh's coordinates so the weave and dye pattern follow every joint.
let weave;
export function dress(material) {
  if (
    !/^Soldier_(Clothes|Fabric|Armor|Boots|Elements|Shoes)$/.test(material.name)
  )
    return;
  if (!weave) {
    weave = new T.TextureLoader().load("/assets/rough_linen_diff.jpg");
    weave.wrapS = weave.wrapT = T.RepeatWrapping;
    weave.anisotropy = 4;
  }
  const dye = material.name === "Soldier_Clothes";
  material.onBeforeCompile = (shader) => {
    shader.uniforms.textile = { value: weave };
    shader.uniforms.dye = { value: dye };
    shader.vertexShader =
      "varying vec3 patternPos; varying vec3 patternNormal;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
    #include <begin_vertex>
    patternPos=position;
    patternNormal=normal;`,
      );
    shader.fragmentShader =
      `
    varying vec3 patternPos;
    varying vec3 patternNormal;
    uniform sampler2D textile;
    uniform bool dye;
    float clothNoise(vec3 p){
      vec3 w=pow(abs(patternNormal),vec3(4.));
      w/=max(.001,dot(w,vec3(1.)));
      return dot(w,vec3(texture2D(textile,p.yz).r,texture2D(textile,p.zx).r,texture2D(textile,p.xy).r));
    }
    ` +
      shader.fragmentShader.replace(
        "#include <map_fragment>",
        `
    #include <map_fragment>
    vec3 coord=patternPos;
    float grain=clothNoise(coord*.94);
    float patches=clothNoise(coord*.22);
    float wear=clamp((grain-.45)*2.8+.6,.55,1.45);
    diffuseColor.rgb*=wear;
    if(dye){
      vec3 grid=floor(coord*134.)/134.;
      float field=sin(grid.y*43.+sin(grid.x*28.))*cos(grid.x*26.+grid.z*36.)+
        .56*sin(dot(grid,vec3(78.,62.,47.)))+1.4*(patches-.5);
      vec3 dyeColor=mix(vec3(.38,.38,.34),vec3(1.26,1.12,.91),smoothstep(-.23,-.1,field));
      dyeColor=mix(dyeColor,vec3(2.3,1.86,1.32),smoothstep(.74,.84,field));
      diffuseColor.rgb*=dyeColor;
    }
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.11,.08,.055),.44*(1.-smoothstep(0.,.39,coord.y+grain*.1)));
    `,
      );
  };
}
