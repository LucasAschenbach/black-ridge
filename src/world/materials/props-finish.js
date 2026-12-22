// Subtle scanned-surface variation over the barrier's authored PBR maps.
export function propFinish(name, material, applyMoss) {
  if (name !== "concrete_road_barrier_02" || !material?.isMeshStandardMaterial)
    return;
  material.userData.stone = true;
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `
        #include <map_fragment>
        vec2 projected=vec2(lightPosition.x+lightPosition.z,lightPosition.y+.24*lightPosition.z);
        vec3 grain=texture2D(mossRough,projected*.34).aaa;
        
        float runoff=texture2D(mossRough,projected*vec2(.21,.62)).a;
        float stain=smoothstep(.50,.83,grain.r*.55+runoff*.45);
        float foot=1.-smoothstep(.02,.34,lightPosition.y);
        vec3 cement=mix(vec3(.42,.405,.37),vec3(.29,.30,.29),stain*.36+foot*.25);
        diffuseColor.rgb*=mix(vec3(1.),cement,clamp(.24+stain*.31+foot*.3,0.,.72));
        diffuseColor.rgb*=.96+grain.g*.08;
      `,
    );
    applyMoss(shader, true);
  };
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + "-barrierSurface";
  material.needsUpdate = true;
}
