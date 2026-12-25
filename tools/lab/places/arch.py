# A natural arch of sandstone, worn out of the rock by wind and frost.      python3 tools/lab/places/arch.py      writes public/places/props/arch.*
import sys, os; sys.path[:0]=[os.path.dirname(os.path.abspath(__file__)),os.path.dirname(os.path.abspath(__file__))+'/../kit']
import numpy as np, meshoptimizer as mo, props as PR, made as M, lib as LB
from skimage.measure import marching_cubes
def smin(a,b,k): h=np.clip(0.5+0.5*(b-a)/k,0,1); return b+(a-b)*h-k*h*(1-h)
def field(X,Y,Z):
    P=np.stack([X,Y,Z],-1); w=LB.noise(P,0.10,3,2)[...,None]*np.array([1.3,0.7,0.9])+LB.noise(P,0.10,9,2)[...,None]*np.array([0.5,-0.6,0.8]); x,y,z=np.moveaxis(P+w*0.9,-1,0)
    t=np.linspace(0,1,90); cx=-7.4+15.2*t; cy=13.4*np.sin(np.pi*np.clip(t,0,1))**0.62*(1-0.10*t)-1.2; cz=0.9*np.sin(t*5.0)*0.6; ra=2.9-2.0*np.sin(np.pi*t)**0.8+1.1*np.clip((t-0.72)/0.28,0,1)-0.15*np.sin(t*21); d=np.full(x.shape,1e9)
    for a,b,c,r in zip(cx,cy,cz,ra): d=np.minimum(d,np.sqrt((x-a)**2+(y-b)**2*0.92+((z-c)*1.12)**2)-r)
    foot=np.sqrt(((x+8.4)/1.35)**2+(np.maximum(y-0.5,0)*0.62)**2+(z/1.0)**2)-4.1; foot2=np.sqrt(((x-8.6)/1.25)**2+(np.maximum(y+0.2,0)*0.72)**2+((z+0.3)/1.0)**2)-3.5; base=np.sqrt((x/2.4)**2+(np.maximum(y+1.4,0)*2.1)**2+(z/1.15)**2)-6.0; d=smin(smin(d,foot,1.6),foot2,1.5); d=smin(d,base,1.2)
    bed=Y*1.0+0.10*X+0.5*LB.noise(P*(1,0.2,1),0.16,5,2); steps=0.16*np.sin(bed*5.2)+0.10*np.sin(bed*13.0+1.0)+0.22*np.clip(np.sin(bed*1.35+0.7),-0.2,1); return d-steps*0.75-0.42*LB.noise(P*(1,0.7,1),0.42,7,3)-0.13*LB.noise(P,1.7,8,2)
def build(h):
    x=np.arange(-18,18.01,h); y=np.arange(-2.2,16.6,h); z=np.arange(-9,9.01,h); X,Y,Z=np.meshgrid(x,y,z,indexing='ij'); v,f,n,_=marching_cubes(field(X,Y,Z).astype(np.float32),0,spacing=(h,h,h)); v=v+np.array([x[0],y[0],z[0]]); return v,f[:,::-1] if False else f
def lod(v,f,tris):
    P=np.ascontiguousarray(v,np.float32); ix=f.astype(np.uint32).ravel(); dst=np.zeros(len(ix),np.uint32); k=mo.simplify(dst,ix,P,target_index_count=tris*3,target_error=0.5); t=dst[:k].reshape(-1,3); u,i=np.unique(t,return_inverse=True); m=LB.fix_out(LB.shade(v[u],i.reshape(-1,3),50)) if False else LB.shade(v[u],i.reshape(-1,3),50); a,b,c=m.p[m.t[:,0]],m.p[m.t[:,1]],m.p[m.t[:,2]]; g=np.cross(b-a,c-a); 
    return m
M.FIN['archrock']=M.S('sandstone_broken',0xc98a5e,1.15,0.2,gain=1.0)
v,f=build(0.17)
# make sure that the faces look outwards
a,b,c=v[f[:,0]],v[f[:,1]],v[f[:,2]]; vol=np.einsum('ij,ij->i',a,np.cross(b,c)).sum(); f=f if vol>0 else f[:,::-1]; print('triangles',len(f),'outwards',vol>0)
def make(): b=M.Bag(); m=lod(v,f,60000 if LB.Q else 9000); m.uv=m.uv*0.5; b.add('archrock',m); return b
M.put('arch',make)
