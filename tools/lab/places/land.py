# Python's side of land.c, and how land is written down for the page:
#   <name>.bin.gz   heights: 16 bits each, the difference to the cell on the left (first column: to the one above), low bytes first, then high bytes; { n, size, lo, hi } goes into place.json
import ctypes, os, subprocess, numpy as np, gzip
HERE=os.path.dirname(os.path.abspath(__file__)); SO='/tmp/land.so'; SRC=os.path.join(HERE,'land.c')
if not os.path.exists(SO) or os.path.getmtime(SO)<os.path.getmtime(SRC): subprocess.run(['gcc','-O3','-march=native','-ffast-math','-shared','-fPIC','-fopenmp','-o',SO,SRC,'-lm'],check=True)
L=ctypes.CDLL(SO); fp=ctypes.POINTER(ctypes.c_float); bp=ctypes.POINTER(ctypes.c_ubyte); F=ctypes.c_float; D=ctypes.c_double; I=ctypes.c_int
P=lambda a: None if a is None else a.ctypes.data_as(fp); B=lambda a: None if a is None else a.ctypes.data_as(bp); f32=lambda a: np.ascontiguousarray(a,np.float32)
def fbm(n,cell,freq,octaves=6,gain=0.5,lac=2.03,seed=1,kind=0,x0=None,z0=None,wx=None,wz=None,m=None):
    m=m or n; x0=-n*cell/2 if x0 is None else x0; z0=-m*cell/2 if z0 is None else z0; o=np.empty((m,n),np.float32); wx=None if wx is None else f32(wx); wz=None if wz is None else f32(wz); L.fbm(P(o),n,m,D(x0),D(z0),D(cell),F(freq),octaves,F(gain),F(lac),seed,kind,P(wx),P(wz)); return o
def cells(n,cell,freq,seed=1,jit=1.0,x0=None,z0=None,wx=None,wz=None):
    x0=-n*cell/2 if x0 is None else x0; z0=-n*cell/2 if z0 is None else z0; a,b,c=(np.empty((n,n),np.float32) for _ in range(3)); wx=None if wx is None else f32(wx); wz=None if wz is None else f32(wz); L.cells(P(a),P(b),P(c),n,n,D(x0),D(z0),D(cell),F(freq),seed,F(jit),P(wx),P(wz)); return a,b,c
def rivers(h,U,K,cell,dt,steps,m=0.45,kd=0.0,steep=0.0,out=None):
    h=f32(h).copy(); U=f32(np.broadcast_to(U,h.shape)); K=f32(np.broadcast_to(K,h.shape)); A=np.empty_like(h); out=None if out is None else np.ascontiguousarray(out,np.uint8); L.rivers(P(h),P(U),P(K),h.shape[1],h.shape[0],F(cell),F(dt),steps,F(m),F(kd),F(steep),B(out),P(A)); return h,A
def flow(h,cell): h=f32(h); A=np.empty_like(h); L.flow(P(h),h.shape[1],h.shape[0],F(cell),P(A)); return A
def slide(h,cell,talus,it=20): h=f32(h).copy(); t=None if np.isscalar(talus) else f32(talus); L.slide(P(h),h.shape[1],h.shape[0],F(cell),F(talus if t is None else 0),P(t),it); return h
def rain(h,cell,drops,seed=1,inertia=0.05,cap=4,dep=0.3,ero=0.3,evap=0.012,life=60,rad=3,hard=None):
    h=f32(h).copy(); w=np.zeros_like(h); hard=None if hard is None else f32(hard); L.rain(P(h),h.shape[1],h.shape[0],F(cell),int(drops),seed,F(inertia),F(cap),F(dep),F(ero),F(evap),life,rad,P(hard),P(w)); return h,w
def open_sky(h,cell,reach,dirs=16): h=f32(h); o=np.empty_like(h); L.open_sky(P(h),h.shape[1],h.shape[0],F(cell),F(reach),dirs,P(o)); return o
def seen(h,cell,eyes,lift=0.0): h=f32(h); e=f32(eyes); o=np.empty(h.shape,np.uint8); L.seen(P(h),h.shape[1],h.shape[0],F(cell),P(e),len(e),F(lift),B(o)); return o
def mesh(h,cell,err,r0,keep=None,centre=None,most=4000000):
    h=f32(h); n=h.shape[0]; T=np.empty((most,3),np.int32); L.mesh.restype=ctypes.c_long; c=centre or ((n-1)/2,(n-1)/2); k=L.mesh(P(h),n,F(cell),F(c[0]),F(c[1]),F(r0),F(err),B(None if keep is None else np.ascontiguousarray(keep,np.uint8)),T.ctypes.data_as(ctypes.POINTER(ctypes.c_int)),ctypes.c_long(most)); assert k<=most,k; return T[:k]
def grid(n,cell):
    a=(np.arange(n)-n/2+0.0)*cell; return np.meshgrid(a,a)
def smooth(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def pack16(q):
    q=q.astype(np.int32); d=q.copy(); d[:,1:]=q[:,1:]-q[:,:-1]; d[1:,0]=q[1:,0]-q[:-1,0]; d=(d&0xffff).astype(np.uint16); return gzip.compress((d&255).astype(np.uint8).tobytes()+(d>>8).astype(np.uint8).tobytes(),9,mtime=0)
def put_heights(path,h):
    lo,hi=float(h.min()),float(h.max()); hi=max(hi,lo+1e-3); q=np.round((h-lo)/(hi-lo)*65535); open(path,'wb').write(pack16(q)); return dict(n=int(h.shape[1]),lo=round(lo,5),hi=round(hi,5))
def normals(h,cell):
    gy,gx=np.gradient(h,cell); n=np.stack([-gx,np.ones_like(h),-gy],-1); return n/np.linalg.norm(n,axis=-1,keepdims=True)
def shade(h,cell,az=-50,el=35,z=1.0):
    n=normals(h*z,cell); a,e=np.radians(az),np.radians(el); return np.clip(n@np.array([np.sin(a)*np.cos(e),np.sin(e),-np.cos(a)*np.cos(e)]),0,1)

# ---------- a whole place, written down ----------
import json, cv2
from PIL import Image
PUB=os.path.join(HERE,'../../../public/places')
def grounds(): return json.load(open(f'{PUB}/ground/ground.json'))
def curve(pts,per=1.0):
    """a smooth line through the points, one point every `per` metres"""
    P=np.array(pts,float); Q=np.vstack([2*P[0]-P[1],P,2*P[-1]-P[-2]]); out=[]
    for i in range(1,len(Q)-2):
        n=max(2,int(np.linalg.norm(Q[i+1]-Q[i])/per)); t=np.linspace(0,1,n,endpoint=False)[:,None]; out.append(0.5*(2*Q[i]+(Q[i+1]-Q[i-1])*t+(2*Q[i-1]-5*Q[i]+4*Q[i+1]-Q[i+2])*t*t+(3*Q[i]-Q[i-1]-3*Q[i+1]+Q[i+2])*t**3))
    return np.vstack(out+[P[-1:]])
def along(line,n,cell,side=False):
    """how far every cell of a map is from a line, in metres (side: which side of it, by sign)"""
    s=4 if n<=2048 else 1; m=np.full((n,n),255,np.uint8); q=((np.asarray(line)/cell+n/2)*16).astype(np.int32); cv2.polylines(m,[q.reshape(-1,1,2)],False,0,1,cv2.LINE_8,4); d=cv2.distanceTransform(m,cv2.DIST_L2,5)*cell; return d.astype(np.float32)
def save(path,a,q=88,**k): Image.fromarray((np.clip(a,0,1)*255+0.5).astype(np.uint8)).save(path,quality=q,method=4,**k)
def slope_code(h,cell):
    n=normals(h,cell); e=lambda v: np.sign(v)*np.sqrt(np.abs(v))*0.5+0.5; return e(n[...,0]),e(n[...,2]),n[...,1]
def put_far(d,h,cell,err,r0,eyes,colour,lift=0.0,cut=1000,water=None,low=2048,q=84,reach=1200,extra_seen=None):
    n=h.shape[0]; size=(n-1)*cell; vis=seen(h,cell,[((x+size/2)/cell,(z+size/2)/cell,y) for x,y,z in eyes],lift); vis=cv2.dilate(vis,np.ones((5,5),np.uint8)); g=np.abs(np.arange(n)*cell-size/2); near=np.maximum(g[None],g[:,None]); keep=(vis>0)&(near>cut-60)
    if extra_seen is not None: keep|=extra_seen&(near>cut-60)
    T=mesh(h,cell,err,r0,keep); lo,hi=float(h.min()),float(h.max()); u,inv=np.unique(T.ravel(),return_inverse=True); x,y=u%n,u//n; V=np.stack([np.round(x/(n-1)*65535),np.round((h.ravel()[u]-lo)/(hi-lo)*65535),np.round(y/(n-1)*65535)],1).astype('<u2'); I=inv.reshape(-1,3).astype('<u4')[:,::1]
    P=np.stack([x*cell,h.ravel()[u],y*cell],1); a=np.cross(P[I[:,1]]-P[I[:,0]],P[I[:,2]]-P[I[:,0]])[:,1]; I[a<0]=I[a<0][:,[0,2,1]]; b=V.tobytes(); b+=b'\0'*(len(b)%4); open(f'{d}/far.bin.gz','wb').write(gzip.compress(b+I.tobytes(),9,mtime=0))
    H=h[:-1,:-1]; ex,ez,_=slope_code(H,cell); op=open_sky(H if H.shape[0]<=2048 else cv2.resize(H,(2048,2048),interpolation=cv2.INTER_AREA),cell*max(1,H.shape[0]/2048),reach,12); op=cv2.resize(op,H.shape[::-1],interpolation=cv2.INTER_LINEAR); B=0.4+0.6*op
    if water is not None: B=np.where(water[:-1,:-1],0.0,B)
    N=np.stack([ex,ez,B],-1); S=H.shape[0]; C=colour[:S,:S]
    for f,A,k in (('far_n',N,q+4),('far_c',C**(1/2.2),q)):
        a=A.astype(np.float32); a=cv2.resize(a,(4096,4096),interpolation=cv2.INTER_AREA if S>4096 else cv2.INTER_LINEAR) if S not in (4096,2048) else a; save(f'{d}/{f}.webp',a,k); save(f'{d}/{f}_low.webp',cv2.resize(a,(low,low),interpolation=cv2.INTER_AREA),k-2)
    return dict(size=size,verts=len(u),tris=len(I),lo=round(lo,4),hi=round(hi,4))
def put_place(name,near,mid,splat0,splat1,tint,layers,far=None,shadeh=None,shade_size=None,scale=None,extra=None,colours=None,relief=None):
    """near, mid: (heights, size); splat: (n, n, 3 or 4) shares of layers 1.. ; tint 1 = as scanned"""
    d=f'{PUB}/{name}'; os.makedirs(d,exist_ok=True); info=dict(near=dict(put_heights(f'{d}/near.bin.gz',near[0]),size=near[1]),mid=dict(put_heights(f'{d}/mid.bin.gz',mid[0]),size=mid[1]),layers=layers)
    if scale: info['scale']=scale
    if colours: G=grounds(); info['gain']=[[1,1,1] if c is None else [round(float(a/b),3) for a,b in zip(c,G[l]['mean'])] for l,c in zip(layers,colours)]      # what colour each layer is to be on average (None: as scanned)
    if relief: info['relief']=relief
    for f,s in (('near_s',splat0),('mid_s',splat1)): s=s if s.shape[-1]<4 else np.dstack([s[...,:3],1-s[...,3]]); save(f'{d}/{f}.webp',s,92,**({'exact':True} if s.shape[-1]==4 else {}))
    save(f'{d}/tint.webp',tint*0.5,90)
    if far: info['far']=far
    if shadeh is not None: info['shade']=dict(put_heights(f'{d}/shade.bin.gz',shadeh),size=shade_size)
    if extra: info.update(extra)
    json.dump(info,open(f'{d}/place.json','w'),separators=(',',':')); print(name,{f:os.path.getsize(f'{d}/{f}')//1024 for f in sorted(os.listdir(d))}); return info
def put_things(path,groups):
    """groups: {name: array of (x, z, turn, size, lean?)}: written as 16-bit numbers, x and z in 1/16 m within 2 km... kept simple: float32"""
    names=list(groups); b=b''; ix={}
    for k in names: a=np.asarray(groups[k],np.float32).reshape(-1,4); ix[k]=[len(b)//16,len(a)]; b+=a.tobytes()
    open(path,'wb').write(gzip.compress(b,9,mtime=0)); return ix
def strew(rng,density,size,most,gap):
    """points strewn at random where `density` (0..1, a square map of `size` metres) says so, none nearer to another than `gap` metres (gap: a number or a map)"""
    n=density.shape[0]; P=rng.uniform(-size/2,size/2,(most*6,2)); i=np.clip(((P/size+0.5)*n).astype(int),0,n-1); P=P[rng.random(len(P))<density[i[:,1],i[:,0]]]; out=[]; g={}; gmap=not np.isscalar(gap); cs=float(gap.max() if gmap else gap)
    for x,z in P:
        a=(int(x//cs),int(z//cs)); r=float(gap[min(n-1,int((z/size+0.5)*n)),min(n-1,int((x/size+0.5)*n))]) if gmap else gap
        if any((x-p)**2+(z-q)**2<r*r for u in (-1,0,1) for v in (-1,0,1) for p,q in g.get((a[0]+u,a[1]+v),())): continue
        g.setdefault(a,[]).append((x,z)); out.append((x,z))
        if len(out)>=most: break
    return np.array(out).reshape(-1,2)
def pad_distance(X,Z,hx=17,hz=11): return np.hypot(np.maximum(np.abs(X)-hx,0),np.maximum(np.abs(Z)-hz,0))
