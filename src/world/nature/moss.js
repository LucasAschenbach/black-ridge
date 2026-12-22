// Project the same scanned colony across concrete pours and Jersey barriers.
// The world coordinates must stay independent of the smoothed vertex normals.
// Otherwise the UVs shear into spikes across every bevel, especially on props
// far from the origin. Only the normal-map basis depends on orientation.
export function mossLayer(texture, aggregate) {
  const maps = {
    mossColor: { value: texture("assets/concrete_moss_diff_1k") },
    mossBumps: { value: texture("assets/concrete_moss_nor_gl_1k", 1, true) },
    mossRough: { value: aggregate },
  };
  return (s, barrier = false) => {
    Object.assign(s.uniforms, maps);
    s.fragmentShader =
      `uniform sampler2D mossColor,mossBumps,mossRough;
      float mossNoise(vec2 p){
        vec2 i=floor(p),u=fract(p);
        u=u*u*(3.-2.*u);
        vec4 h=fract((i.x+vec4(0.,1.,0.,1.))*.1031+(i.y+vec4(0.,0.,1.,1.))*.1197);
        h*=h+33.33;
        h=fract(h*(h+h));
        return mix(mix(h.x,h.y,u.x),mix(h.z,h.w,u.x),u.y);
      }
      ` +
      s.fragmentShader.replace(
        "#include <normal_fragment_maps>",
        `
     vec3 faceWorld=inverseTransformDirection(normal,viewMatrix);
     #include <normal_fragment_maps>
     vec2 colonies=vec2(lightPosition.x+lightPosition.z,lightPosition.y)*.86;
     vec2 dxCol=dFdx(colonies),dyCol=dFdy(colonies);
     vec3 across=vec3(faceWorld.z,0.,-faceWorld.x);
     across*=sign(across.x+across.z)*inversesqrt(max(.05,dot(across,across)));
     vec3 along=vec3(0.,1.,0.)-faceWorld*faceWorld.y;
     // Pockets in the cement catch a dark core and a grazing highlight on
     // opposite lips. Project this in metres, independent of each scan's UVs.
     float detail=1.-smoothstep(.004,.016,max(length(dxCol),length(dyCol)));
     if (detail>.001){
       vec3 chip=textureGrad(mossRough,colonies,dxCol,dyCol).rgb;
       vec2 slope=chip.rg*2.-vec2(256./255.);
       normal=normalize(normal+mat3(viewMatrix)*(across*slope.x+along*slope.y)*(.9*detail));
       diffuseColor.rgb*=max(.15,1.+1.68*detail*(chip.b-.62745));
       roughnessFactor=clamp(roughnessFactor+(chip.b-.62745)*.24*detail,.15,1.);
     }
     float elevation=lightPosition.y*${barrier ? "2.85" : "1.17"};
     if(elevation<1.6){
       vec3 greenery=textureGrad(mossColor,colonies,dxCol,dyCol).rgb;
       float moisture=textureGrad(mossRough,colonies*.38,dxCol*.38,dyCol*.38).a;
       float growth=${barrier ? "stain*.32+grain.g*.5" : "wash*.45+staining*.43+runoff*.42"};
       vec2 flow=colonies+vec2(dot(lightPosition.xz,vec2(.13,.21)),0.);
       float spread=mossNoise(flow*vec2(1.7,2.1))*.72+mossNoise(flow*6.4)*.36+mossNoise(flow*25.)*.19;
       float fringe=moisture*.32+greenery.g*2.6+growth*.35+spread-.65-.77*elevation;
       ${barrier?"":`
       float seep=(1.-smoothstep(-32.8,-31.8,lightPosition.x));
       float dripLine=mossNoise(flow*vec2(21.,2.8));
       float patches=mossNoise(flow*vec2(2.4,.74));
       fringe+=.093*spread+seep*(.68*dripLine+.47*spread-.692+.77*(patches-.5));
       greenery*=vec3(1.26,1.43,.88)*(.36+.92*dripLine+.42*spread);`}
       float cover=smoothstep(.29,.64,fringe)*(1.-smoothstep(.85,1.58,elevation));
       vec3 tufts=textureGrad(mossBumps,colonies,dxCol,dyCol).xyz*2.-1.;
       vec3 relief=mat3(viewMatrix)*(across*tufts.x+along*tufts.y);
       normal=normalize(normal+relief*(1.12*cover));
       diffuseColor.rgb=mix(diffuseColor.rgb,greenery*vec3(.74,.78,.62)*(.57+.41*growth),cover*.87);
       roughnessFactor=mix(roughnessFactor,clamp(moisture+.18,.63,1.),cover);
     }
   `,
      );
  };
}
