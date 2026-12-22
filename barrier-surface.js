// The scan contains the steel lifting eyes as part of the concrete mesh.
// Its cap slopes down in local X. Use that profile to separate the two
// materials and let water wash the vertical face below each embedded eye.
export function finishBarrier(material) {
  const prior = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + "-forms";
  material.onBeforeCompile = function (shader, renderer) {
    prior.call(this, shader, renderer);
    shader.vertexShader =
      "varying vec3 formPoint;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nformPoint=position;",
      );
    shader.fragmentShader =
      "varying vec3 formPoint;\n" +
      shader.fragmentShader
        .replace(
          "#include <roughnessmap_fragment>",
          `
      #include <roughnessmap_fragment>
      vec3 formNormal=normalize(cross(dFdx(formPoint),dFdy(formPoint)));
      float formSide=smoothstep(.56,.86,abs(formNormal.z));
      float fromCap=1.006-.045*formPoint.x-formPoint.y;
      float eyeDistance=min(abs(formPoint.x+.434),abs(formPoint.x-.579));
      float ironEye=(1.-smoothstep(.064,.094,eyeDistance))*smoothstep(.002,.021,-fromCap);
      vec2 formUV=vec2(lightPosition.x+lightPosition.z,lightPosition.y);
      vec2 chipUV=abs(formNormal.y)>.62 ? lightPosition.xz : formUV;
      float aggregate=smoothstep(.907,.957,texture2D(mossRough,chipUV*4.9,.45).a);
      float capFace=max(formNormal.y,0.);
      float exposedEdge=max(1.-smoothstep(.015,.13,fromCap),smoothstep(.635,.765,abs(formPoint.x)));
      float cavities=1.-smoothstep(.60,.95,texelRoughness.r);
      float fractured=smoothstep(.58,.80,aggregate+.15*exposedEdge+.13*cavities)*exposedEdge*(1.-ironEye);

      // Recesses left by removable form ties. The smaller dark center is
      // the embedded metal end. The ochre bleed follows gravity below it.
      vec2 tie=vec2(abs(formPoint.x-.012)-.505,formPoint.y-.678);
      float radius=length(tie);
      float aa=max(.0006,fwidth(radius));
      float socket=(1.-smoothstep(.017-aa,.019+aa,radius))*formSide;
      float core=(1.-smoothstep(.010-aa,.012+aa,radius))*formSide;
      float lip=(1.-smoothstep(.001,.0035+aa,abs(radius-.019)))*formSide;
      float trailX=tie.x+.009*(aggregate-.49)+tie.y*.012;
      float track=(1.-smoothstep(.005,.028+max(0.,-tie.y)*.07,abs(trailX)))
                   *smoothstep(-.30,-.04,tie.y)*(1.-smoothstep(-.005,.014,tie.y))*formSide;
      float eyeFlow=(1.-smoothstep(.011,.09,eyeDistance+(.52-aggregate)*.058))
                    *smoothstep(-.012,.045,fromCap)*(1.-smoothstep(.08,.54,fromCap));
      float oxideBleed=clamp(track*.52+eyeFlow*.44,0.,.72)*(.25+.75*aggregate);
      diffuseColor.rgb*=mix(vec3(1.),vec3(.69,.355,.17),oxideBleed);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.041,.032,.025),socket*.75);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.21,.142,.077)*(.65+.65*aggregate),core*.87);
      diffuseColor.rgb+=vec3(.073,.064,.052)*lip*(.5+.5*sign(tie.y));
      // Narrow wet paths join into wider stains where the cap sheds rain.
      vec2 streams=vec2(lightPosition.x+.015*sin(formUV.y*4.6),formUV.y);
      float longRun=smoothstep(.907,.957,texture2D(mossRough,streams*vec2(.84,.19),1.6).a);
      float flowField=longRun*.49+mossNoise(streams*vec2(5.4,.65))*.31
                     +mossNoise(streams*vec2(19.,2.2))*.13+aggregate*.07;
      float rainwash=smoothstep(.43,.73,flowField+.22*eyeFlow-fromCap*.19)*formSide;
      float capFilm=smoothstep(.22,.74,capFace)*(.68+.30*aggregate);
      float washFilm=eyeFlow*.56+track*.45+foot*.39+rainwash*.77;
      float film=clamp(capFilm+washFilm-fractured*.22,0.,.97);
      diffuseColor.rgb*=1.-film*.47;
      diffuseColor.rgb*=1.-.24*cavities;
      diffuseColor.rgb+=vec3(.085,.074,.061)*fractured;
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.114,.064,.037)*(.71+.66*aggregate),ironEye*.65);
      roughnessFactor=mix(roughnessFactor,.15+.17*aggregate,film);
      roughnessFactor=mix(roughnessFactor,.41+.17*aggregate,ironEye);
      `,
        )
        .replace(
          "#include <metalnessmap_fragment>",
          "#include <metalnessmap_fragment>\nmetalnessFactor=max(metalnessFactor,ironEye*.64+core*.58);",
        )
        .replace(
          "#include <normal_fragment_maps>",
          `
      #include <normal_fragment_maps>
      normal=normalize(mix(normal,nonPerturbedNormal,.33*film));
      vec3 formAcross=normalize(cross(vec3(0.,1.,0.),faceWorld)+vec3(.0001,0.,0.))*sign(formNormal.z);
      float bevel=(1.-smoothstep(.002,.006+aa,abs(radius-.015)))*formSide;
      vec3 cone=(formAcross*tie.x+vec3(0.,tie.y,0.))/max(.002,radius);
      normal=normalize(normal-mat3(viewMatrix)*cone*(.88*bevel));
      `,
        );
  };
}
