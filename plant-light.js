// Leaves pass a little warm light from the back while retaining the colour
// of the blade in front of the sun. The directional light already includes
// the plant's shadow-map sample.
export function plantLighting(material, transmission, gloss) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.leafTransmission = { value: transmission };
    shader.uniforms.leafGloss = { value: gloss };
    shader.fragmentShader =
      "uniform float leafTransmission, leafGloss;\n" +
      shader.fragmentShader
        .replace(
          "#include <lights_fragment_end>",
          `
      #include <lights_fragment_end>
      reflectedLight.directSpecular *= leafGloss;
      reflectedLight.indirectSpecular *= leafGloss;
      `,
        )
        .replace(
          "#include <opaque_fragment>",
          `
      #if NUM_DIR_LIGHTS > 0
        float back = max(0.,dot(-nonPerturbedNormal,directLight.direction));
        float aligned = max(0.,dot(-normalize(vViewPosition),directLight.direction));
        vec3 transmitted = min(directLight.color, vec3(3.));
        outgoingLight += diffuseColor.rgb * transmitted * vec3(1.,.86,.42) *
          back * (.27+.73*aligned*aligned) * leafTransmission;
      #endif
      #include <opaque_fragment>
      `,
        );
  };
}
