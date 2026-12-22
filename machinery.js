// Cheap world-space weathering for scanned machinery. Retain each scan's
// albedo, normal and packed ORM maps; the shared cargo oxide map supplies
// only low-frequency grime and corrosion variation.
export function machineryFinish(name, material, wear, relief) {
  if (
    !material?.isMeshStandardMaterial ||
    material.transparent ||
    material.transmission ||
    !wear ||
    !relief
  )
    return;
  if (name === "portable_generator") {
    generatorFinish(material, wear);
    return;
  }
  const kind =
    name === "overhead_crane" ? 0 : name === "exterior_aircon_unit" ? 2 : 3;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.machineryWear = { value: wear };
    shader.fragmentShader =
      "uniform sampler2D machineryWear;\n" +
      shader.fragmentShader
        .replace(
          "#include <map_fragment>",
          `
        #include <map_fragment>
        vec2 projected=vec2(lightPosition.x+lightPosition.z,lightPosition.y+.24*lightPosition.z);
        vec3 grime=texture2D(machineryWear,projected*.19).rgb;
        float vertical=clamp(lightPosition.y*.16,0.,1.);
        float drip=texture2D(machineryWear,projected*vec2(.31,.045)).g;
        float rust=smoothstep(.61,.82,grime.r*.57+drip*.25+(1.-vertical)*.19);
        float grit=grime.b*.11+rust*.24+(1.-vertical)*.12;
        diffuseColor.rgb*=1.-grit;
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.17,.067,.027),rust*${kind === 3 ? ".42" : ".27"});
      `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
        #include <roughnessmap_fragment>
        roughnessFactor=clamp(roughnessFactor+grit*.55+rust*.22,.24,.96);
      `,
        );
  };
  material.customProgramCacheKey = () => `machinery-${kind}`;
}

function generatorFinish(material, wear) {
  material.customProgramCacheKey = () => "generator-castings";
  material.onBeforeCompile = (shader) => {
    shader.uniforms.generatorWear = { value: wear };
    shader.vertexShader =
      "varying vec3 generatorPoint;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\ngeneratorPoint=position;",
      );
    shader.fragmentShader =
      "varying vec3 generatorPoint; uniform sampler2D generatorWear;\n" +
      shader.fragmentShader
        .replace(
          "#include <roughnessmap_fragment>",
          `
      #include <roughnessmap_fragment>
      vec3 gp=generatorPoint;
      vec3 gn=normalize(cross(dFdx(gp),dFdy(gp)));
      vec2 sheetUV=vec2(lightPosition.x+lightPosition.z,lightPosition.y+.28*lightPosition.z);
      float flake=texture2D(generatorWear,sheetUV*1.35).r;
      float swarf=texture2D(generatorWear,sheetUV*vec2(4.3,1.1)).r;
      float yellowPaint=smoothstep(.04,.19,diffuseColor.r-diffuseColor.b);
      float shoulder=max(smoothstep(.285,.384,abs(gp.x)),smoothstep(.173,.238,abs(gp.z)));
      float tankEdge=max(shoulder*(.35+.65*max(0.,gn.y)),1.-smoothstep(.004,.016,abs(gp.y-.367)));
      float topWet=smoothstep(.25,.55,lightPosition.y)*max(0.,gn.y);
      float cage=smoothstep(.348,.375,abs(gp.x))*(1.-yellowPaint);
      float bare=smoothstep(.49,.65,(1.-swarf)*.51+(1.-flake)*.34+tankEdge*.28)*yellowPaint;
      float ironPatina=smoothstep(.15,.55,flake)*bare;
      float joint=texelRoughness.r;
      diffuseColor.rgb*=mix(.72,1.06,smoothstep(.07,.87,joint));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.11,.057,.024),bare*.92);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.27,.245,.18),ironPatina*.75);
      float frameRub=cage*smoothstep(.48,.69,swarf)*(.28+.55*max(0.,gn.y));
      diffuseColor.rgb+=vec3(.058,.050,.037)*frameRub;

      // Stamped recoil cover. The slots break at the ribs, leaving the
      // maker's hub and the three retaining bolts from the scan exposed.
      vec2 rotor=gp.zy-vec2(.09,.209);
      float rho=length(rotor), radialAA=max(.0004,fwidth(rho));
      float starter=smoothstep(.25,.34,-gp.x)*smoothstep(.58,.88,-gn.x);
      float phase=atan(rotor.y,rotor.x+.00001)*3.;
      float ribs=smoothstep(.08,.38,abs(sin(phase+.46)));
      float rings=min(abs(rho-.065),abs(rho-.084));
      float slots=(1.-smoothstep(.002-radialAA,.0035+radialAA,rings))*starter*ribs;
      float rimBand=(1.-smoothstep(.0012,.0038+radialAA,abs(rho-.111)))*starter;
      diffuseColor.rgb*=1.-.69*slots;
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.18,.16,.12),rimBand*(.50+.32*flake));
      float panel=step(.223,gp.z)*smoothstep(.58,.89,gn.z)
                    *step(.065,gp.x)*step(gp.x,.119)*step(.402,gp.y)*step(gp.y,.456);
      float crown=clamp(topWet*.83+frameRub*.49+panel*.85,0.,.93);
      roughnessFactor=clamp(mix(roughnessFactor, .20+.16*flake,crown)
                           -.1*bare-.10*rimBand+.11*slots,.18,.91);
      `,
        )
        .replace(
          "#include <metalnessmap_fragment>",
          `
      #include <metalnessmap_fragment>
      metalnessFactor=mix(metalnessFactor,.64,clamp(ironPatina+rimBand*.8+frameRub*.5,0.,1.));
      `,
        );
  };
}
