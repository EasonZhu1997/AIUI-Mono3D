// Offline conservative angular occlusion, eye-v3 only.
// A bit set means rasterize the face, in original order, with both sides.
// Proof uses parity, not oriented normals or a list of sampled winners.
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdio>
#include <cstdint>
#include <cstring>
#include <cassert>
#include <map>
#include <thread>
#include <atomic>
using namespace std;
constexpr int N=869,M=1000,W=384,H=416,B=32;
constexpr double F=740,D=5.6;
using Key=pair<int,int>;
struct Vertex{float pos[6];uint16_t bone,tone;};
int comp[M];
struct Id{int v[3],edges[3];};
struct R{double u,v,z,x,y,dx,dy,dz;};
struct Item{double limit;int id;bool open;};
Vertex vert[N];int16_t tracks[1350][324];Id faces[M];
int uniqueEdges=0;
uint8_t masks[8][4][B][128]={};
struct Sweep{
 R p[N];Item work[M*2];int len;
 uint16_t cells[H][W];bool odd[3*M];
 float guaranteed[H][W];
 // The proof persists as a lower bound after a new component introduces
 // additional uncertain boundary cells. Each component can occlude alone.
 void certify(R a,R b,R c,float lower,bool clear){
  int l=up(min({a.x-a.dx,b.x-b.dx,c.x-c.dx})),r=int(max({a.x+a.dx,b.x+b.dx,c.x+c.dx}));
  int t=up(min({a.y-a.dy,b.y-b.dy,c.y-c.dy})),bm=int(max({a.y+a.dy,b.y+b.dy,c.y+c.dy}));
  if(clear){
   const double dx=max({a.dx,b.dx,c.dx}),dy=max({a.dy,b.dy,c.dy});
   l=max(0,up(min({a.x,b.x,c.x})-dx));r=min(W-1,int(max({a.x,b.x,c.x})+dx));
   t=max(0,up(min({a.y,b.y,c.y})-dy));bm=min(H-1,int(max({a.y,b.y,c.y})+dy));
  }
  for(int y=t;y<=bm;y++){
   if(clear){memset(cells[y]+l,0,(r-l+1)*2);continue;}
   for(int x=l;x<=r;x++)if(cells[y][x]==1)guaranteed[y][x]=max(guaranteed[y][x],lower);
  }
 }
 static int up(double x){return int(ceil(x));}
 // Mark a superset of every 1x1 grid cell meeting this swept edge.
 // Each projected vertex stays in a small box. Convex interpolation
 // between the endpoints stays in the nominal edge plus the larger box.
 void edge(R a,R b,int id){
  if(a.y>b.y)swap(a,b);
  const int delta=odd[id]?-2:2;
  odd[id]=!odd[id];
  const double dy=max(a.dy,b.dy),dx=max(a.dx,b.dx);
  const double slope=b.y>a.y?(b.x-a.x)/(b.y-a.y):0;
  const int top=max(0,up(a.y-dy)),end=min(H-1,int(b.y+dy));
  for(int y=top;y<=end;y++){
   const double x0=y-dy<=a.y?a.x:a.x+slope*(y-dy-a.y);
   const double x1=y+dy>=b.y?b.x:a.x+slope*(y+dy-a.y);
   const int l=max(0,up(min(x0,x1)-dx)),r=min(W-1,int(max(x0,x1)+dx));
   for(int x=l;x<=r;x++)cells[y][x]+=delta;
  }
 }
 void insert(int i,R a,R b,R c){
  const auto &f=faces[i];
  edge(a,b,f.edges[0]);edge(b,c,f.edges[1]);edge(c,a,f.edges[2]);
  if(a.y>b.y)swap(a,b);
  if(b.y>c.y)swap(b,c);
  if(a.y>b.y)swap(a,b);
  const double ac=(c.x-a.x)/(c.y-a.y),ab=b.y==a.y?0:(b.x-a.x)/(b.y-a.y),bc=b.y==c.y?0:(c.x-b.x)/(c.y-b.y);
  for(int y=up(a.y);y<up(c.y);y++){
   int u=up(a.x+ac*(y-a.y)),v=y<b.y?up(a.x+ab*(y-a.y)):up(b.x+bc*(y-b.y));
   if(u>v)swap(u,v);
   for(int x=u;x<v;x++)cells[y][x]^=1;
  }
 }
 bool hidden(R a,R b,R c,double upper){
  // First fail cheap point tests. A false negative just enables a triangle.
  if(guaranteed[int(a.y+.5)][int(a.x+.5)]<=upper||guaranteed[int(b.y+.5)][int(b.x+.5)]<=upper||guaranteed[int(c.y+.5)][int(c.x+.5)]<=upper)return false;
  if(a.y>b.y)swap(a,b);
  if(b.y>c.y)swap(b,c);
  if(a.y>b.y)swap(a,b);
  const double dx=max({a.dx,b.dx,c.dx}),dy=max({a.dy,b.dy,c.dy});
  const double ac=(c.x-a.x)/(c.y-a.y),ab=b.y==a.y?0:(b.x-a.x)/(b.y-a.y),bc=b.y==c.y?0:(c.x-b.x)/(c.y-b.y);
  if(a.y-dy<0||c.y+dy>=H||min({a.x,b.x,c.x})-dx<0||max({a.x,b.x,c.x})+dx>=W)return false;
  for(int y=up(a.y-dy);y<=int(c.y+dy);y++){
   const double t0=max(y-dy,a.y),t1=min(y+dy,c.y);
   const double u0=a.x+ac*(t0-a.y),u1=a.x+ac*(t1-a.y);
   const double v0=t0<b.y?a.x+ab*(t0-a.y):b.x+bc*(t0-b.y);
   const double v1=t1<b.y?a.x+ab*(t1-a.y):b.x+bc*(t1-b.y);
   double l=min({u0,u1,v0,v1}),r=max({u0,u1,v0,v1});
   if(t0<=b.y&&b.y<=t1){l=min(l,b.x);r=max(r,b.x);}
   int from=up(l-dx),to=int(r+dx);
   for(int x=from;x<=to;x++)if(guaranteed[y][x]<=upper)return false;
  }
  return true;
 }
 // Lower bound on projected triangle width throughout the angular interval.
 // Projected determinant = focal^2 * triple product / (t0*t1*t2).
 bool stable(const R &a,const R &b,const R &c,double delta){
  double x1=b.u-a.u,y1=b.v-a.v,z1=a.z-b.z,x2=c.u-a.u,y2=c.v-a.v,z2=a.z-c.z;
  double nx=y1*z2-z1*y2,ny=z1*x2-x1*z2,nz=x1*y2-y1*x2;
  double vol=abs(nx*a.u+ny*a.v+nz*(D-a.z));
  double variation=D*(abs(nx)*delta+abs(nz)*delta*delta*.5);
  double t=D-min({a.z-a.dz,b.z-b.dz,c.z-c.dz});
  double minArea=F*F*(vol-variation)/(t*t*t);
  double span=max({a.y+a.dy,b.y+b.dy,c.y+c.dy})-min({a.y-a.dy,b.y-b.dy,c.y-c.dy});
  double width=max({a.x+a.dx,b.x+b.dx,c.x+c.dx})-min({a.x-a.dx,b.x-b.dx,c.x-c.dx});
  return minArea>.12*span+.015*(span+width)+.15;
 }
 void pose(int frame,double yaw,double delta,uint8_t *mask){
  len=0;memset(odd,0,sizeof odd);memset(cells,0,sizeof cells);for(auto &row:guaranteed)fill(row,row+W,-100.0f);
  double A=cos(yaw),S=sin(yaw);
  for(int i=0;i<N;i++){
   const auto &src=vert[i];auto m=tracks[frame]+src.bone*12;
   auto q=[&](int n){return (src.pos[0]*double(m[n])+src.pos[1]*double(m[n+1])+src.pos[2]*double(m[n+2]))/30000.+m[n+3]*.0001;};
   double u=q(0),v=q(4)-1.078,z=q(8);
   auto &r=p[i];r.u=A*u+S*z;r.v=v;r.z=-S*u+A*z;
   double t=D-r.z;
   double du=abs(r.z)*delta+abs(r.u)*.5*delta*delta+.00001;
   r.dz=abs(r.u)*delta+abs(r.z)*.5*delta*delta+.00001;
   r.x=W*.5+F*r.u/t;r.y=H*.5-F*r.v/t;
   r.dx=.515+F*(du+abs(r.u/t)*r.dz)/(t-r.dz);
   r.dy=.515+F*(.00001+abs(r.v/t)*r.dz)/(t-r.dz);
   if(t-r.dz<4||t+r.dz>7.2||r.x-r.dx<2||r.x+r.dx>W-2||r.y-r.dy<2||r.y+r.dy>H-2){
    memset(mask,255,125);return;
   }
  }
  for(int i=0;i<M;i++){
   const auto &f=faces[i];auto a=p[f.v[0]],b=p[f.v[1]],c=p[f.v[2]];
   if(!stable(a,b,c,delta)){mask[i>>3]|=1<<(i&7);continue;}
   const double near=max({a.z+a.dz,b.z+b.dz,c.z+c.dz});
   const double far=min({a.z-a.dz,b.z-b.dz,c.z-c.dz});
   if(near-far>.75){mask[i>>3]|=1<<(i&7);continue;}
   if ((b.x-a.x)*(c.y-a.y)<(c.x-a.x)*(b.y-a.y))work[len++]={far-.025,i,true};

  }
  sort(work,work+len,[](const Item&a,const Item&b){if(comp[a.id]!=comp[b.id])return comp[a.id]<comp[b.id];return a.limit==b.limit?a.open<b.open:a.limit>b.limit;});
  int begin=0;
  for(int j=0;j<len;j++){
   auto z=work[j];int i=z.id;const auto &f=faces[i];auto a=p[f.v[0]],b=p[f.v[1]],c=p[f.v[2]];
   insert(i,a,b,c);
   certify(a,b,c,float(z.limit),false);
   if(j+1==len||comp[work[j+1].id]!=comp[i]){
    memset(odd,0,sizeof odd);
    while(begin<=j){
     const auto &g=faces[work[begin++].id];
     certify(p[g.v[0]],p[g.v[1]],p[g.v[2]],0,true);
    }
   }
  }
  for(int i=0;i<M;i++){
   if(mask[i>>3]&(1<<(i&7)))continue;
   const auto &f=faces[i];auto a=p[f.v[0]],b=p[f.v[1]],c=p[f.v[2]];
   const double near=max({a.z+a.dz,b.z+b.dz,c.z+c.dz});
   if(!hidden(a,b,c,near+.025))mask[i>>3]|=1<<(i&7);
  }
 }
};
int main(int argc,char **argv){
 assert(argc==7);
 FILE *f=fopen(argv[1],"rb");assert(f);uint16_t ix[3*M];
 assert(fread(vert,sizeof(Vertex),N,f)==N);assert(fread(ix,2,3*M,f)==3*M);assert(fread(tracks,sizeof tracks,1,f)==1);fclose(f);
 map<Key,int> em;
 int welded[N];for(int i=0;i<N;i++){
  welded[i]=i;
  for(int j=0;j<i;j++)if(vert[i].bone==vert[j].bone&&!memcmp(vert[i].pos,vert[j].pos,12)){welded[i]=j;break;}
 }


 for(int i=0;i<M;i++){
  auto &g=faces[i];
  for(int j=0;j<3;j++)g.v[j]=ix[i*3+j];
  for(int j=0;j<3;j++){
   auto k=minmax(welded[g.v[j]],welded[g.v[(j+1)%3]]);auto m=em.emplace(k,uniqueEdges);
   if(m.second)uniqueEdges++;
   g.edges[j]=m.first->second;
  }
 }
  for(int i=0;i<M;i++){
  int base=vert[faces[i].v[0]].bone;
  comp[i]=base==2?(i<63?100:i<132?101:102):base;
 }
 const int sub=atoi(argv[3]),lo=atoi(argv[4]),hi=atoi(argv[5]),threads=atoi(argv[6]);
 assert(lo>=0&&hi<=8&&lo<hi&&sub>=1&&threads>=1&&threads<=6);
 atomic<int> cursor{lo*B};
 auto job=[&](){
  Sweep *s=new Sweep;
  for(;;){
   int i=cursor++;if(i>=hi*B)break;
   int clip=i/B,k=i%B;
   for(int x=0;x<sub;x++){
    double dt=2*M_PI/(B*sub);
    double yaw=dt*(k*sub+x+.5-sub*.5);
    for(int frame=150*clip;frame<(clip==7?1350:150*(clip+1));frame++)
     s->pose(frame,yaw,dt*.5+.00002,masks[clip][4*(frame-clip*150)/(clip==7?300:150)][k]);
   }
   int n=0;for(int h=0;h<4;h++)for(auto c:masks[clip][h][k])n+=__builtin_popcount(c);n/=4;
   fprintf(stderr,"%d %d %d\n",clip,k,n);
  }
  delete s;
 };
 thread pool[6];for(int i=0;i<threads;i++)pool[i]=thread(job);for(int i=0;i<threads;i++)pool[i].join();
 f=fopen(argv[2],"wb");assert(f&&fwrite(masks,sizeof masks,1,f)==1);fclose(f);
}
