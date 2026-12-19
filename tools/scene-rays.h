#pragma once
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstring>
#include <cstdio>
#include <thread>
#include <vector>
using namespace std;
using V = float __attribute__((ext_vector_type(3)));
V rgb(float v) {return V{v,v,v};}
float dot(V a,V b){V c=a*b;return c.x+c.y+c.z;}
V cross(V a,V b){return a.yzx*b.zxy-a.zxy*b.yzx;}
V unit(V a){return a/sqrtf(dot(a,a));}
V lo(V a,V b){return a<b?a:b;}
V hi(V a,V b){return a>b?a:b;}
struct Tri{V a,b,c,color,normal,center;};
struct Node{V min,max;int start,end,left,right;};
vector<Tri> triangles;
vector<Node> nodes;
int build(int start,int end){
  Node b{rgb(1e8),rgb(-1e8),start,end,0,0};
  int id=nodes.size();
  nodes.push_back(b);
  V a=b.min,z=b.max;
  for(int j=start;j<end;j++){
    const Tri& t=triangles[j];
    b.min=lo(b.min,lo(t.a,t.a+lo(t.b,t.c)));
    b.max=hi(b.max,hi(t.a,t.a+hi(t.b,t.c)));
    a=lo(a,t.center);z=hi(z,t.center);
  }
  b.min-=.00001f;b.max+=.00001f;
  if(end-start>6){
    V d=z-a;int axis=d.x>d.y?0:1;if(d.z>d[axis])axis=2;
    int pivot=(start+end)/2;auto first=triangles.begin();
    nth_element(first+start,first+pivot,first+end,[axis](const Tri& l,const Tri& r){return l.center[axis]<r.center[axis];});
    b.left=build(start,pivot);b.right=build(pivot,end);
  }
  nodes[id]=b;return id;
}
struct Ray{
  V o,d,inv;
  float t=55;
  const Tri* hit=nullptr;
  Ray(V p,V v):o(p),d(v),inv(1.f/v){}
  bool trace(int i=0,bool shadow=false){
    const Node& n=nodes[i];
    V a=(n.min-o)*inv,b=(n.max-o)*inv,m=lo(a,b),M=hi(a,b);
    if(max(max(m.x,m.y),max(m.z,0.f))>min(min(M.x,M.y),min(M.z,t)))return false;
    if(n.left){
      bool l=trace(n.left,shadow);
      if(shadow&&l)return true;
      return trace(n.right,shadow)||l;
    }
    bool found=false;
    for(int j=n.start;j<n.end;j++){
      const Tri& f=triangles[j];
      V p=cross(d,f.c);float det=dot(f.b,p);
      if(fabsf(det)<1e-9f)continue;
      V s=o-f.a;float u=dot(s,p)/det;
      if(u<0||u>1)continue;
      V q=cross(s,f.b);float v=dot(d,q)/det;
      if(v<0||u+v>1)continue;
      float dist=dot(f.c,q)/det;
      if(dist>.002f&&dist<t){
        if(shadow)return true;
        t=dist;hit=&f;found=true;
      }
    }
    return found;
  }
};
