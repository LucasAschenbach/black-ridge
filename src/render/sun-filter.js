import { ShaderChunk } from "three";

// Apply the station's fixed light frustum only to the world sun. The weapon,
// point/spot lights and fallback shadow formats retain their own filtering.
export const broadSun = { value: true };
const lightLoop = ShaderChunk.lights_fragment_begin.replace(
  "getShadow( directionalShadowMap[ i ]",
  "stationSun( directionalShadowMap[ i ]",
);
const shadows = `
#if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF )
uniform bool broadSun;
// Separable tents on the light's texel grid. A pair of adjacent texels
// can be filtered with one bilinear comparison. The phase follows the sun
// atlas, so camera motion and the reconstruction jitter never rotate it.
float tent3(sampler2DShadow image, vec2 stepUV, vec2 origin, vec2 f, float z){
  vec2 low=3.-2.*f, high=4.-low;
  vec4 uv=(origin.xyxy+vec4((f-1.)/low,1.+f/high))*stepUV.xyxy;
  vec2 a=vec2(low.x,high.x);
  return (low.y*dot(a,vec2(texture(image,vec3(uv.xy,z)),texture(image,vec3(uv.zy,z))))+
          high.y*dot(a,vec2(texture(image,vec3(uv.xw,z)),texture(image,vec3(uv.zw,z)))))/16.;
}
float tentRow(sampler2DShadow image,vec3 weight,vec3 x,float y,float z){
  return dot(weight,vec3(texture(image,vec3(x.x,y,z)),texture(image,vec3(x.y,y,z)),
                         texture(image,vec3(x.z,y,z))));
}
float tent5(sampler2DShadow image, vec2 stepUV, vec2 origin, vec2 f, float z){
  vec2 low=3.-2.*f, high=4.-low;
  vec2 a=(origin-1.+(f-1.)/low)*stepUV;
  vec2 b=(origin+(.4+.2*f))*stepUV;
  vec2 c=(origin+2.+f/high)*stepUV;
  vec3 weight=vec3(low.x,5.,high.x),x=vec3(a.x,b.x,c.x);
  return (low.y*tentRow(image,weight,x,a.y,z)+5.*tentRow(image,weight,x,b.y,z)+
          high.y*tentRow(image,weight,x,c.y,z))/81.;
}
float stationSun(sampler2DShadow image, vec2 size, float strength, float bias,
                 float radius, vec4 coord){
  vec3 p=coord.xyz/coord.w;
  p.z+=bias;
  if(any(lessThan(p.xy,vec2(0.))) || any(greaterThan(p,vec3(1.))))return 1.;
  vec2 texel=p.xy*size-.5;
  vec2 origin=floor(texel)+.5;
  vec2 f=fract(texel), stepUV=1./size;
  float direct=tent3(image,stepUV,origin,f,p.z);
  // The directional frustum spans 99.9 metres in depth. Compare again
  // four metres before the receiver. Broaden only the distant occluders
  // on a shadow boundary. Preserve tight contacts and keep the flat
  // interiors of a shadow at the four-sample cost.
  float edge=smoothstep(.0,.13,min(direct,1.-direct));
  if(broadSun && edge>.0001){
    float nearClear=tent3(image,stepUV,origin,f,p.z-.04);
    float distant=tent5(image,stepUV,origin,f,p.z-.04);
    direct=mix(direct,clamp(direct+distant-nearClear,0.,1.),edge);
  }
  return mix(1.,direct,strength);
}
#else
#define stationSun getShadow
#endif
`;

export function filterSun(shader) {
  shader.uniforms.broadSun = broadSun;
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <shadowmap_pars_fragment>",
    "#include <shadowmap_pars_fragment>\n" + shadows,
  ).replace("#include <lights_fragment_begin>", lightLoop);
}
