import { DepthTexture, UnsignedIntType } from "three";

// Keep depth tile-local when the player switches the effect off. Three
// creates the attachments with the framebuffer, so change them together.
export function sampleDepth(buffer, enabled) {
  if (!!buffer.depthTexture === enabled) return;
  buffer.dispose();
  buffer.depthTexture = enabled
    ? new DepthTexture(buffer.width, buffer.height, UnsignedIntType)
    : null;
}

// Both cameras use the same 0.025–250 m world depth range.
export const depthFunction = ` float linearDepth(float depth){
   return 6.25/(250.-249.975*depth);
 }
`;

export const bilateralLight = `
 // Bilateral reconstruction preserves silhouettes at reduced resolution.
 vec3 resolveLight(sampler2D airMap,vec2 uv,float z){
   vec2 dims=vec2(textureSize(airMap,0));
   vec2 f=uv*dims-.5;
   vec2 base=floor(f);
   vec2 t=f-base;
   float weight=0.;vec3 value=vec3(0.);
   vec2 air=vec2(0.);
   for(int i=0;i<4;i++){
     vec2 o=vec2(i%2,i/2);
     // Always read the four level-zero neighbours. Derivatives across
     // a foreground edge must never choose a lower resolution here.
     vec4 sampleAir=texelFetch(airMap,ivec2(clamp(base+o,vec2(0.),dims-1.)),0);
     vec2 kernel=1.-abs(t-o);
     air+=sampleAir.ra*(kernel.x*kernel.y);
     float delta=abs(sampleAir.g*48.-z);
     float w=kernel.x*kernel.y/(1.+12.*delta*delta);
     value+=sampleAir.rba*w;
     weight+=w;
   }
   vec3 resolved=mix(vec3(0.,1.,0.),value/max(.0001,weight),smoothstep(.0,.018,weight));
   // Grilles, guy wires and individual mullions may have no corresponding
   // reduced-resolution depth sample. A long ray still sees the lit air in
   // front of them. Preserve its footprint instead of punching black holes
   // through the shafts. Keep contact shade and close silhouettes bilateral.
   resolved.xz=mix(resolved.xz,air,smoothstep(9.,19.,z));
   return resolved;
 }
 vec3 airColor(vec3 light){
   return vec3(1.,.62,.255)*light.z+vec3(1.,.675,.363)*light.x;
 }
`;

// The view model occupies the nearest eighth of the main depth buffer.
// Reject it at full resolution, even when a thin sight or barrel is lost
// on the integration grid. The separate scope field contains world only.
export const mobileScattering = `
${depthFunction}
${bilateralLight}
 vec3 scatteredLight(sampler2D airMap,sampler2D surface,vec2 uv){
   float depth=texture2D(surface,uv).r;
   if(depth<.126)return vec3(0.);
   return airColor(resolveLight(airMap,uv,min(48.,linearDepth(depth))));
 }
`;
