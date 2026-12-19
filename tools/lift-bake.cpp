// Bake open hemispheres and exposed corners into two bytes per vertex.
#include "scene-rays.h"
struct Vertex { V p,n; };
int main(int argc,char** argv){
  if(argc!=3)return 1;
  FILE* in=fopen(argv[1],"rb");
  unsigned count,indices;
  if(!in||!fread(&count,4,1,in)||!fread(&indices,4,1,in))return 2;
  vector<Vertex> verts(count);
  for(auto& v:verts){
    if(fread(&v.p,4,3,in)!=3||fread(&v.n,4,3,in)!=3)return 3;
  }
  for(unsigned i=0;i<indices;i+=3){
    unsigned idx[3];
    if(fread(idx,4,3,in)!=3)return 4;
    V a=verts.at(idx[0]).p,b=verts.at(idx[1]).p,c=verts.at(idx[2]).p;
    triangles.push_back({a,b-a,c-a,{},{},(a+b+c)/3.f});
  }
  fclose(in);
  build(0,triangles.size());
  vector<unsigned char> dataOut(count*2);
  for(unsigned i=0;i<count;i++){
    auto [p,n]=verts[i];
    float occ=0,edge=0;
    for(int j=0;j<192;j++){
      float y=(j+.5f)/96-1,r=sqrtf(1-y*y),a=j*2.39996323f;
      V d={cosf(a)*r,y,sinf(a)*r};
      float facing=dot(d,n);
      if(facing<-.58f)continue;
      Ray ray(p+.003f*n,d);
      ray.t=facing>0?.94f:.046f;
      if(ray.trace()){
        if(facing>0)occ+=facing*(1-ray.t/.94f);
      }else if(facing<-.12f)edge+=1;
    }
    dataOut[i*2]=roundf(255*clamp(1-occ/48,0.f,1.f));
    dataOut[i*2+1]=roundf(255*min(1.f,edge/32));
  }
  FILE* out=fopen(argv[2],"wb");
  if(!out)return 5;
  if(fwrite(dataOut.data(),1,dataOut.size(),out)!=dataOut.size())return 6;
  fclose(out);
}
