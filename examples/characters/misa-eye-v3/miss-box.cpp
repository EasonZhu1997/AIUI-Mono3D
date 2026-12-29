// Offline only. Bound R2 f32 projected triangles over yaw boxes. A hidden
// sample must lose to a *guaranteed* strictly nearer sample in the R2 set.
// The generated table contains only source-triangle membership, never pixels.
#include <algorithm>
#include <array>
#include <cassert>
#include <cfloat>
#include <cmath>
#include <cstdio>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <limits>
#include <thread>
#include <atomic>
#include <vector>
using namespace std;
#ifdef MISA_ORBIT_ROWS
// Optional R2 build for one complete clip, with the normal 0.95x camera.
constexpr int ROWS=MISA_ORBIT_ROWS,SECTORS=32,FIRST=0;
static_assert(ROWS==150||ROWS==300);
#ifdef MISA_ORBIT_ZOOM_1025
constexpr float ZOOM=1.025f;
#else
constexpr float ZOOM=.95f;
#endif
constexpr float MIN_WIDTH=.001f;
#else
constexpr int ROWS=150,SECTORS=3,FIRST=7;
constexpr float ZOOM=1.025f,MIN_WIDTH=.000001f;
#endif
constexpr int V=869,T=1000,W=480,H=352;
struct Vertex {float p[6];uint16_t bone,tone;};
struct Mesh {Vertex v[V];uint16_t idx[3*T];int16_t tracks[ROWS][324];uint8_t original[4][32][128];} mesh;
struct Interval {
 float l,h;
 Interval()=default;
 Interval(float x):l(x),h(x){}
 Interval(float lo,float hi):l(lo),h(hi){}
};
// Monotone operations round the same way as Wasm. Do not use fast math or FMA.
using I=Interval;
I hull(I a,I b){return {min(a.l,b.l),max(a.h,b.h)};}
I operator+(I a,I b){return {a.l+b.l,a.h+b.h};}
I operator-(I a,I b){return {a.l-b.h,a.h-b.l};}
I bounds(float a,float b,float c,float d){return {min(min(a,b),min(c,d)),max(max(a,b),max(c,d))};}
I operator*(I a,I b){return bounds(a.l*b.l,a.l*b.h,a.h*b.l,a.h*b.h);}
I operator/(I a,I b){
 assert(b.l>0||b.h<0);
 return bounds(a.l/b.l,a.l/b.h,a.h/b.l,a.h/b.h);
}
struct Point {I x,y,z;int id;};
int welded[V];
int edge(Point a,Point b){return 1+min(a.id,b.id)*V+max(a.id,b.id);}
struct Boundary{int id,next;float lower;};
using Mask=array<uint8_t,128>;
Mask masks[SECTORS][ROWS];
struct Sample {int pixel;float upper;};
struct Sweep {
 Point v[V];
 float guaranteed[W*H]={};
 int head[W*H]={};
 vector<Boundary> pending;
 // A shared edge is evaluated with the exact same sorted endpoints.
 // If the other two boundaries lie on opposite sides of pixel i, one of
 // the two intervals covers i for every ceil(edge), including equality.
 void pairEdge(int p,int id,float lower){
  for(int t=head[p];t;t=pending[t-1].next){
   auto &e=pending[t-1];
   if(e.id==-id)guaranteed[p]=max(guaranteed[p],min(lower,e.lower));
  }
  pending.push_back({id,head[p],lower});head[p]=int(pending.size());
 }
 vector<Sample> samples;
 int begin[T],end[T];
 bool kept[T];
 Sweep(){samples.reserve(100000);}
 bool project(int row,I a,I b){
  I joint[27][12];
  for(int j=0;j<27;j++)for(int n=0;n<4;n++){
   auto src=mesh.tracks[row]+j*12+n;
   float s=n==3?.0001f:1.f/30000.f,x=src[0]*s,y=src[4]*s-(n==3?1.078f:0.f),z=src[8]*s;
   auto d=joint[j]+n;
   d[0]=a*x+b*z;
   d[4]=y;
   d[8]=I(0.f)-b*x+a*z;
  }
  for(int i=0;i<V;i++){
   auto &p=mesh.v[i];auto m=joint[p.bone];
   auto dot=[&](int k){return m[k]*p.p[0]+m[k+1]*p.p[1]+m[k+2]*p.p[2];};
   I iz=I(-1.f)/(dot(8)+(m[11]-5.6f)),s=I(352.f/2.55f*5.6f*ZOOM)*iz;
   auto &pt=v[i];
   pt={I(240.f)+(dot(0)+m[3])*s,I(176.f)-(dot(4)+m[7])*s,iz,welded[i]};
#ifdef MISA_ORBIT_ROWS
   if(!(pt.x.l>0&&pt.x.h<W&&pt.y.l>0&&pt.y.h<H&&iz.l>0))return false;
#else
   assert(pt.x.l>0&&pt.x.h<W&&pt.y.l>0&&pt.y.h<H&&iz.l>0);
#endif
  }
  return true;
 }
 // If the vertex order or projected triangle width could become singular,
 // retain that face and never use it to reject a different face.
 bool raster(Point a,Point b,Point c){
  if(a.y.l>b.y.l)swap(a,b);
  if(b.y.l>c.y.l)swap(b,c);
  if(a.y.l>b.y.l)swap(a,b);
  if(a.y.h>=b.y.l||b.y.h>=c.y.l)return false;
  I dy=c.y-a.y,dx=c.x-a.x,slope=dx/dy,rel=(b.y-a.y)/dy,w=b.x-a.x-rel*dx;
  // The wider guard in the orbit build also bounds the light gradient:
  // 2*252/.001 over at most 480 pixels of offset and 480 additions is
  // well within the trapping signed palette conversion, even before
  // considering visibility. Never drop a potential arithmetic trap.
  if(w.l<=MIN_WIDTH&&w.h>=-MIN_WIDTH)return false;
  I dz=c.z-a.z,step=(b.z-a.z-dz*rel)/w,top=(b.x-a.x)/(b.y-a.y),bottom=(c.x-b.x)/(c.y-b.y),zs=dz/dy;
  int a0=ceilf(a.y.l),a1=ceilf(a.y.h),b0=ceilf(b.y.l),b1=ceilf(b.y.h),c0=ceilf(c.y.l),c1=ceilf(c.y.h);
  for(int row=a0;row<c1;row++){
   I y{float(row)},la=y-a.y,x=a.x+slope*la;
   I u=row<b0?a.x+top*la:b.x+bottom*(y-b.y);
   if(row>=b0&&row<b1)u=hull(u,a.x+top*la);
   int lo=ceilf(min(x.l,u.l)),hi=ceilf(max(x.h,u.h));
   if(lo>=hi)continue;
   if(lo<0||hi>W)return false;
   // The possible span includes any pixel attained by either edge.
   // The certain span uses the latest possible start and earliest end.
   int lastStart=ceilf(min(x.h,u.h)),firstEnd=ceilf(max(x.l,u.l));
   bool certain=row>=a1&&row<c0;
   I initial=a.z+zs*la,z(0.f);
   for(int i=lo;i<hi;i++){
    // The first pixel is evaluated from x. Subsequent pixels add the f32
    // step. Keep both paths where the start pixel is uncertain.
    if(i>lo)z=z+step;
    if(i<=lastStart){
     I at=initial+step*(I(float(i))-x);
     z=i==lo?at:hull(z,at);
    }
    int p=row*W+i;
    if(certain){
     if(i>=lastStart&&i<firstEnd)guaranteed[p]=max(guaranteed[p],z.l);
     else if(x.l<=i&&i<x.h){
      if(u.h<=i||i<u.l)pairEdge(p,(u.h<=i?1:-1)*edge(a,c),z.l);
     }else if(u.l<=i&&i<u.h&&(row<b0||row>=b1)){
      if(x.h<=i||i<x.l)pairEdge(p,(x.h<=i?1:-1)*(row<b0?edge(a,b):edge(b,c)),z.l);
     }
    }
    samples.push_back({p,z.h});
   }
  }
  return true;
 }
 void run(int row,int k,I a,I b){
  samples.clear();pending.clear();
  const auto orig=mesh.original[(row*4)/ROWS][FIRST+k];
  auto &out=masks[k][row];
#ifdef MISA_ORBIT_ROWS
  // The output is a union. No remaining interval can add another bit.
  if(!memcmp(out.data(),orig,128))return;
#endif
  if(!project(row,a,b)){
   // No clipping proof. Restore every original bit for this row/sector.
   memcpy(out.data(),orig,128);
   return;
  }
  for(int i=0;i<T;i++){
   if(!(orig[i/8]&(1<<(i%8))))continue;
   begin[i]=int(samples.size());
   auto q=mesh.idx+3*i;
   kept[i]=!raster(v[q[0]],v[q[1]],v[q[2]]);
   end[i]=int(samples.size());
  }
  for(int i=0;i<T;i++){
   if(!(orig[i/8]&(1<<(i%8)))||(out[i/8]&(1<<(i%8))))continue;
   bool keep=kept[i];
   for(int j=begin[i];!keep&&j<end[i];j++){
    auto p=samples[j];keep=!(p.upper<guaranteed[p.pixel]);
   }
   if(keep)out[i/8]|=1<<(i%8);
  }
  for(auto &q:samples){guaranteed[q.pixel]=0;head[q.pixel]=0;}
 }
};
#ifdef MISA_ORBIT_ROWS
// Cover the actual f32 ratio bins in cpu.ts::sector, including ties,
// both signs, axes and diagonals. No camera or pixel is sampled here.
static void orbit(Sweep &s,int row,int n){
 const float limits[]={0,.09849140335716425f,.3033466836073424f,.5345111359507916f,.8206787908286602f,1};
 for(int level=0;level<5;level++){
  const int divs=(level==0||level==4)?n/2:n;
  const double left=limits[level],right=limits[level+1];
  for(int i=0;i<divs;i++){
   // Division rounds by <= 2^-24 on [0,1]. From the kernel's norm
   // test, |fl(fl(a*a)+fl(b*b))-1| < 1e-6, the true radius differs
   // from 1 by < 2e-6. Enclose both errors and the final f32 casts.
   const double l=max(0.,left+(right-left)*i/divs-2e-7);
   const double h=min(1.,left+(right-left)*(i+1)/divs+2e-7);
   const double n0=1./sqrt(1+l*l),n1=1./sqrt(1+h*h);
   I major(float(n1-3e-6),float(n0+3e-6)),minor(float(l*n0-3e-6),float(h*n1+3e-6));
   for(int j=0;j<8;j++){
    int k=level;I a=major,b=minor;
    if(j&1){swap(a,b);k=8-k;}
    if(j&2){a=I(-a.h,-a.l);k=16-k;}
    if(j&4){b=I(-b.h,-b.l);k=(-k)&31;}
    s.run(row,k,a,b);
   }
  }
 }
}
#endif
int main(int argc,char **argv){
 static_assert(sizeof(mesh)==28*V+6000+648*ROWS+16384);
 static_assert(numeric_limits<float>::is_iec559);
 assert(argc==5);
 FILE *f=fopen(argv[1],"rb");assert(f&&fread(&mesh,sizeof(mesh),1,f)==1);fclose(f);
 for(int i=0;i<V;i++){
  welded[i]=i;
  for(int j=0;j<i;j++)if(mesh.v[j].bone==mesh.v[i].bone&&!memcmp(mesh.v[i].p,mesh.v[j].p,12)){welded[i]=j;break;}
 }
 int n=atoi(argv[3]),threads=atoi(argv[4]);assert(n>0&&threads>=1&&threads<=4);
#ifdef MISA_ORBIT_ROWS
 assert(n>=2&&n%2==0);
 static_assert(FLT_EVAL_METHOD==0&&numeric_limits<float>::round_style==round_to_nearest);
 for(auto &v:mesh.v)assert(v.bone<27);
 for(auto i:mesh.idx)assert(i<V);
#endif
 atomic<int>cursor{0};
 auto job=[&](){
  auto s=new Sweep;
  for(;;){
   int row=cursor++;if(row>=ROWS)break;
#ifdef MISA_ORBIT_ROWS
   orbit(*s,row,n);
#else
   for(int k=0;k<3;k++){
    // R2 selects by min/max = tan(yaw offset), threshold .0984914.
    // With |cos| <= .21 and sin positive the side boundary in |cos|
    // is about .098017; overlap the three ranges to include rounding.
    double low[]={.097,-.099,-.211},high[]={.211,.099,-.097};
    int blocks=k==1?2*n:n;
    for(int i=0;i<blocks;i++){
     auto edge=[&](int p){return float(low[k]+(high[k]-low[k])*p/blocks);};
     I a(edge(i),edge(i+1));
     // For |fl(fl(a*a)+fl(b*b))-1| < 1e-6 and b>0, this
     // comfortably contains all eligible b incl. the final float rounding.
     double amin=a.l<=0&&a.h>=0?0:min(abs(a.l),abs(a.h)),amax=max(abs(a.l),abs(a.h));
     I b(float(sqrt(1-amax*amax)-.000002),float(sqrt(1-amin*amin)+.000002));
     s->run(row,k,a,b);
    }
   }
#endif
  }
  delete s;
 };
 vector<thread>pool;for(int i=0;i<threads;i++)pool.emplace_back(job);
 for(auto &t:pool)t.join();
 f=fopen(argv[2],"wb");assert(f&&fwrite(masks,sizeof(masks),1,f)==1);fclose(f);
 for(auto &block:masks){
  int faces=0;for(auto &mask:block)for(auto c:mask)faces+=__builtin_popcount(c);
  printf("mean triangles %.2f\n",faces/float(ROWS));
 }
}
