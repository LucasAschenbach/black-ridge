// Project packed scan data in metres after static batching. The long members
// and the small splice plates have the same size pits and exposed flakes.
export function structuralFinish(material, wear, relief, oxide) {
  material.map = wear;
  material.normalMap = relief;
  material.normalScale.setScalar(0.81);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.scaleOxide = { value: oxide };
    shader.vertexShader = shader.vertexShader.replace(
      "#include <uv_vertex>",
      `
      #include <uv_vertex>
      vec2 steelUV=abs(normal.y)>.8?position.xz:vec2(abs(normal.x)>.7?position.z:position.x,position.y);
      vMapUv=steelUV*.53;
      vNormalMapUv=vMapUv;
      `,
    );
    shader.fragmentShader =
      "uniform sampler2D scaleOxide;\n" +
      shader.fragmentShader
        .replace(
          "#include <map_fragment>",
          `
        vec3 grain=texture2D(map,vMapUv).rgb;
        vec3 fleck=texture2D(scaleOxide,vMapUv*3.4).rgb;
        float run=texture2D(scaleOxide,vMapUv*vec2(2.4,.28)).g;
        float foot=1.-smoothstep(.0,.94,lightPosition.y);
        float pit=grain.r*.56+fleck.r*.61+run*.48+foot*.081;
        pit-=.072*(1.-smoothstep(.055,.32,diffuseColor.r));
        float bare=smoothstep(.551,.626,pit);
        float oxide=smoothstep(.606,.685,pit);
        diffuseColor.rgb*=clamp(.27+grain.g*.82+grain.b*.27-run*.46,.21,1.);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.245,.224,.183),bare*.52);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.27,.088,.024)*(.24+fleck.g+run),oxide);
        diffuseColor.rgb*=1.-foot*.54;
      `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `float roughnessFactor=clamp(.21+.55*grain.b+oxide*.31-bare*.1,.26,.94);`,
        );
  };
}
