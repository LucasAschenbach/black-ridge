// Use the same inverse-distance scale in the coverage pass and the
// full-resolution resolve. Depth 0..1/8 belongs to the viewmodel camera.
// Leave a little depth of field around the front sight, then let the blur
// diameter grow linearly in dioptres, rolling off near the eye.
export const weaponCircle = `
 uniform vec2 weaponPower;
 float weaponCircle(float power) {
   float r=max(0.,(power-.82)*.294);
   return min(.86,r)+.14*(1.-exp2(-10.3*max(r-.86,0.)));
 }`;

// Form opposed pairs on two staggered rings. Bake offsets once so the GPU
// sees constant vectors and independent texture fetches. No sharp centre
// sample, temporal jitter or dependence on screen aspect.
function ring(pairs, radius, phase) {
  const taps = [];
  for (let i = 0; i < pairs; i++) {
    const angle = ((i + phase) * Math.PI) / pairs;
    const x = (Math.cos(angle) * radius).toFixed(6);
    const y = (Math.sin(angle) * radius).toFixed(6);
    for (const sign of ["+", "-"])
      taps.push(
        `sum+=textureLod(frame,p${sign}stepUV*vec2(${x},${y}),mip).rgb;`,
      );
  }
  return taps.join("\n   ");
}

export const apertureFilter = `
 vec3 disc(vec2 p,float radius){
   float mip=clamp(log2(max(1.,radius*.63)),0.,4.7);
   vec2 stepUV=pixel*radius;
   vec3 sum=vec3(0.);
   ${ring(2, 0.365, 0.125)}
   ${ring(4, 0.755, 0.75)}
   return sum*(1./12.);
 }
 // The contact and air grid is already low-pass filtered. Four bilinear
 // footprints on its mip chain cover the same disc as the colour gather.
 // Include distance so the indoor veil can't redraw a sharp silhouette.
 vec4 lightDisc(sampler2D grid,vec2 p,float radius){
   float span=radius*pixel.y*float(textureSize(grid,0).y);
   float mip=log2(max(1.,.82*span));
   vec2 d=.34*pixel*radius;
   return .25*(textureLod(grid,p+d,mip)+textureLod(grid,p-d,mip)
              +textureLod(grid,p+vec2(d.x,-d.y),mip)
              +textureLod(grid,p-vec2(d.x,-d.y),mip));
 }`;
