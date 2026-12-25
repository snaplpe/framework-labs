# The hill: a rounded top among farmland, a track winding up to it, hedges, woods, and hills behind hills.      python3 tools/lab/places/hill.py
import sys, os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import numpy as np, cv2, land as L
rng=np.random.default_rng(5); S=L.smooth
TRACK=L.curve([(-10.6,5.2),(-10.0,9.5),(-6.5,16),(1.5,24),(9,34),(11,47),(4,62),(-14,78),(-36,96),(-52,122),(-50,156),(-30,190),(0,214),(40,250),(70,310),(66,380),(30,450),(-40,520),(-130,590),(-260,640),(-420,700),(-700,760),(-1100,800)],1.0)
def warp(n,cell,f,a,seed): return L.fbm(n,cell,f,3,seed=seed)*a, L.fbm(n,cell,f,3,seed=seed+9)*a
# ---------- the country round about, 16.4 km across, a height every 4 m (worked out every 16 m first, so that brooks can cut into it)
n1=1025; c1=16.0; X,Z=np.meshgrid((np.arange(n1)-(n1-1)/2)*c1,(np.arange(n1)-(n1-1)/2)*c1); R=np.hypot(X,Z); wx,wz=warp(n1,c1,1/3000,500,3)
low=L.fbm(n1,c1,1/2300,5,0.45,seed=2,x0=-8192,z0=-8192,wx=wx,wz=wz); big=L.fbm(n1,c1,1/5200,4,0.5,seed=8,x0=-8192,z0=-8192)
h=-46+low*(10+70*S(500,3800,R))+S(3800,8200,R)*(120+190*big+90*low)+S(1500,5200,R)*40*big; h+=26*S(1400,3000,R)*np.maximum(0,low)
h,A=L.rivers(h,0.0,2.2e-5,c1,900,14,m=0.45,kd=0.0016); h=cv2.GaussianBlur(h,(0,0),1.3)
def hill(X,Z,wx=0,wz=0): d=np.hypot((X+wx)*0.80+(Z+wz)*0.18,(Z+wz)*0.98-(X+wx)*0.12); return np.exp(-(d/235)**2.0)
def upto(h,n,cell,size):
    a=(np.arange(n)*cell-size/2+((h.shape[0]-1)*c1)/2)/c1; mx,my=np.meshgrid(a.astype(np.float32),a.astype(np.float32)); return cv2.remap(h,mx,my,cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE)
def ground(X,Z,cell,n,size,fine):
    x0=float(X[0,0]); b=upto(h,n,cell,-2*x0) if True else 0; wx,wz=L.fbm(n,cell,1/170,3,seed=21,x0=x0,z0=x0)*46,L.fbm(n,cell,1/170,3,seed=33,x0=x0,z0=x0)*46; k=hill(X,Z,wx,wz); t=b*(1-k)+(-1.2)*k; r=np.hypot(X,Z); t+=L.fbm(n,cell,1/75,4,seed=41,x0=x0,z0=x0)*1.5*S(20,90,r)*(1-0.6*S(400,1200,r))
    if fine: t+=L.fbm(n,cell,1/13,3,seed=43,x0=x0,z0=x0)*0.16*S(2,16,L.pad_distance(X,Z))+L.fbm(n,cell,1/3.1,3,seed=44,x0=x0,z0=x0)*0.045*S(1,8,L.pad_distance(X,Z))
    f=S(0,16,L.pad_distance(X,Z)); return t*f, b
def rut(d): return np.exp(-((d-0.78)/0.36)**2)
N=1024; cn=256/N; Xn,Zn=np.meshgrid((np.arange(N)+0.5-N/2)*cn,(np.arange(N)+0.5-N/2)*cn); hn,_=ground(Xn,Zn,cn,N,256,True); dn=L.along(TRACK,N,cn); hn-=0.10*rut(dn)*S(0.5,5,L.pad_distance(Xn,Zn))
M=1024; cm=2.0; Xm,Zm=np.meshgrid((np.arange(M)+0.5-M/2)*cm,(np.arange(M)+0.5-M/2)*cm); hm,_=ground(Xm,Zm,cm,M,2048,False)
F=4097; cf=4.0; Xf,Zf=np.meshgrid((np.arange(F)-(F-1)/2)*cf,(np.arange(F)-(F-1)/2)*cf); hf,_=ground(Xf,Zf,cf,F,None,False); Rf=np.hypot(Xf,Zf); hf+=L.fbm(F,cf,1/90,4,seed=61,x0=-8192,z0=-8192)*2.2*S(900,2500,Rf)
# ---------- fields: cells with crooked edges, a crop in each, hedges between; woods where it is steep or nobody could be bothered
def country(n,cell,x0,X,Z,hh):
    r=np.hypot(X,Z); wx,wz=L.fbm(n,cell,1/420,3,seed=71,x0=x0,z0=x0)*95,L.fbm(n,cell,1/420,3,seed=72,x0=x0,z0=x0)*95; f1,f2,i=L.cells(n,cell,1/235,seed=5,jit=0.82,x0=x0,z0=x0,wx=wx,wz=wz); edge=(f2-f1)*235*0.62; far=S(0.30,0.62,1-L.shade.__defaults__[0]*0) if False else 1.0
    gy,gx=np.gradient(hh,cell); sl=np.hypot(gx,gy); w=L.fbm(n,cell,1/700,4,seed=81,x0=x0,z0=x0); wood=S(0.10,0.16,w+0.9*S(0.20,0.36,sl)+0.10*S(3500,8000,r)-0.10); field=S(230,330,r+40*L.fbm(n,cell,1/110,3,seed=82,x0=x0,z0=x0)); wood*=S(330,430,r); hedge=np.exp(-(edge/3.6)**2)*field*(L.fbm(n,cell,1/60,2,seed=83,x0=x0,z0=x0)>-0.42)
    return dict(edge=edge,id=i,wood=wood,field=field,hedge=np.maximum(hedge,0),sl=sl)
CROP=np.array([[0.105,0.165,0.040],[0.125,0.180,0.048],[0.150,0.190,0.060],[0.175,0.195,0.070],[0.115,0.150,0.045],[0.330,0.255,0.110],[0.300,0.240,0.115],[0.360,0.330,0.060],[0.135,0.185,0.050],[0.190,0.150,0.095],[0.095,0.150,0.036],[0.160,0.200,0.070]],np.float32); MEAD=np.array([0.138,0.172,0.052],np.float32); WOOD=np.array([0.040,0.066,0.018],np.float32)
def paint(n,cell,x0,c,rows=True):
    k=(c['id']*997).astype(int)%len(CROP); col=CROP[k]; X,Z=np.meshgrid(x0+np.arange(n)*cell,x0+np.arange(n)*cell); a=c['id']*37.0; u=X*np.cos(a)+Z*np.sin(a); st=0.5+0.5*np.sign(np.sin(u*2*np.pi/24)); col=col*(1+0.10*(st-0.5)*((k%3)==0))[...,None]; n1=L.fbm(n,cell,1/48,4,seed=91,x0=x0,z0=x0); n2=L.fbm(n,cell,1/240,3,seed=92,x0=x0,z0=x0)
    col=MEAD*(1-c['field'][...,None])+col*c['field'][...,None]; col=col*(1+0.22*n1+0.20*n2)[...,None]*np.stack([1+0.16*n2,np.ones_like(n2),1-0.1*n2],-1); cover=np.clip(np.maximum(c['wood'],c['hedge']),0,1)[...,None]; dark=WOOD*(1+0.5*L.fbm(n,cell,1/14,3,seed=93,x0=x0,z0=x0))[...,None]*(1+0.35*L.fbm(n,cell,1/180,2,seed=94,x0=x0,z0=x0))[...,None]; return (col*(1-cover)+dark*cover).astype(np.float32),cover[...,0]
Cf=country(F,cf,-8192,Xf,Zf,hf); colf,cov=paint(F,cf,-8192,Cf); hf=hf+cov*8.0*S(1000,1200,np.maximum(abs(Xf),abs(Zf)))*(0.75+0.5*L.fbm(F,cf,1/11,2,seed=95,x0=-8192,z0=-8192)); df=L.along(TRACK,F,cf); colf=colf*(1-np.exp(-(df/3.0)**2)[...,None]*0.8)+np.array([0.30,0.24,0.16])*np.exp(-(df/3.0)**2)[...,None]*0.8
T=2048; ct=1.0; Xt,Zt=np.meshgrid((np.arange(T)+0.5-T/2)*ct,(np.arange(T)+0.5-T/2)*ct); ht=cv2.resize(hm,(T,T),interpolation=cv2.INTER_CUBIC); Ct=country(T,ct,-1023.5,Xt,Zt,ht); colt,covt=paint(T,ct,-1023.5,Ct); G=L.grounds(); mean=np.array(G['meadow']['mean']); tint=np.clip(colt/mean,0,2)
# ---------- what the ground is made of: grass (0), the track (1), earth and roots (2), rock (3), litter under trees (4)
def shares(n,cell,x0,hh,d,wood):
    gy,gx=np.gradient(hh,cell); sl=np.hypot(gx,gy); e=L.fbm(n,cell,1/1.7,3,seed=101,x0=x0,z0=x0); t=np.clip(rut(d+0.22*e)*1.35-0.12+0.25*e*rut(d),0,1)*(0.92 if cell<1 else 0.7); b=S(0.30,0.55,L.fbm(n,cell,1/7.5,4,seed=102,x0=x0,z0=x0))*0.55*(1-t); rock=S(0.42,0.60,sl)*(1-t); return np.stack([t,b*(1-rock),rock,np.clip(wood,0,1)*(1-t)*(1-rock)],-1)
wn=cv2.resize(Ct['wood'][T//2-128:T//2+128,T//2-128:T//2+128],(N,N),interpolation=cv2.INTER_LINEAR); s0=shares(N,cn,-128+cn/2,hn,dn,wn); s1=shares(M,cm,-1023,hm,L.along(TRACK,M,cm),cv2.resize(Ct['wood'],(M,M),interpolation=cv2.INTER_AREA))
# ---------- grass: short round the house, tall on the open hill, none on the track
Q=512; cq=0.5; Xq,Zq=np.meshgrid((np.arange(Q)+0.5-Q/2)*cq,(np.arange(Q)+0.5-Q/2)*cq); dq=L.along(TRACK,Q,cq); pq=L.pad_distance(Xq,Zq,13,8); nq=L.fbm(Q,cq,1/16,4,seed=111); mq=L.fbm(Q,cq,1/5,3,seed=112); dens=(1-np.clip(rut(dq)*1.3,0,1))*(1-0.55*S(0.32,0.55,L.fbm(Q,cq,1/7.5,4,seed=102))); tall=0.16+0.52*S(3,22,pq+9*nq)*(0.72+0.55*nq+0.25*mq)-0.12*np.exp(-(dq/2.2)**2); grass=np.stack([dens,np.clip(tall,0.10,1),np.clip(0.16+0.42*S(0.0,0.5,nq)*S(6,30,pq),0,1)],-1)
# ---------- trees, shrubs, stones: (x, z, turn, size)
def put(P,lo,hi): P=np.asarray(P,float).reshape(-1,2); return np.column_stack([P,rng.uniform(0,6.2832,len(P)),rng.uniform(lo,hi,len(P))])
near_free=lambda P,g: P[(L.pad_distance(P[:,0],P[:,1])>g)&(dn[np.clip(((P[:,1]/256+0.5)*N).astype(int),0,N-1),np.clip(((P[:,0]/256+0.5)*N).astype(int),0,N-1)]>1.8)]
oaks=np.array([[31,-24,0.6,1.12],[-44,-27,2.2,1.0],[-52,-38,4.1,0.86],[-37,-41,5.2,0.92],[58,-52,1.1,1.0],[72,-61,3.0,0.86],[49,33,2.0,0.95],[-58,22,3.6,0.9],[-71,30,0.4,1.0]])
hd=np.clip(Ct['hedge'],0,1)*(Ct['wood']<0.5); lone=np.clip(Ct['field']*0.0+0.012,0,1); H1=L.strew(rng,hd*0.55,2048,3000,5.5); W1=L.strew(rng,Ct['wood']*(np.hypot(Xt,Zt)>300),2048,3600,8.5); O1=L.strew(rng,(1-Ct['field'])*0.05*(np.hypot(Xt,Zt)>95),2048,60,26); HT=L.strew(rng,hd*0.12,2048,420,24)
wf=cv2.resize(np.maximum(Cf['wood'],0)[:-1,:-1],(1024,1024),interpolation=cv2.INTER_AREA); hfm=cv2.resize(Cf['hedge'][:-1,:-1],(2048,2048),interpolation=cv2.INTER_AREA); a=(np.arange(1024)+0.5-512)*16; rm=np.maximum(abs(a[None]),abs(a[:,None])); a2=(np.arange(2048)+0.5-1024)*8; rm2=np.maximum(abs(a2[None]),abs(a2[:,None])); W2=L.strew(rng,wf*((rm>1000)&(rm<3800)),16384,9000,15); H2=L.strew(rng,np.clip(hfm*1.6,0,1)*((rm2>1000)&(rm2<3400)),16384,5200,13)
things=dict(oak=oaks,wood=np.vstack([put(W1,0.62,1.05),put(O1,0.7,1.05),put(HT,0.55,0.9)]),hedge=put(H1,0.75,1.3),farwood=np.vstack([put(W2,0.9,1.5),put(H2,0.5,0.95)]))
P=near_free(rng.uniform(-60,60,(260,2)),2.5); things['stone']=np.column_stack([P[:46],rng.uniform(0,6.28,46),rng.gamma(2.0,0.16,46)+0.10]); P=near_free(rng.uniform(-75,75,(400,2)),7); things['bush']=np.column_stack([P[:34],rng.uniform(0,6.28,34),rng.uniform(0.7,1.25,34)])
d=f'{L.PUB}/hill'; os.makedirs(d,exist_ok=True); ix=L.put_things(f'{d}/things.bin.gz',things); L.save(f'{d}/grass.webp',grass,90)
eyes=[(x,y,z) for x in (-34,0,34) for z in (-30,0,30) for y in (2,14)]; far=L.put_far(d,hf,cf,0.0011,60,eyes,colf,lift=9,q=80); sh=cv2.resize(hf[:-1,:-1],(1024,1024),interpolation=cv2.INTER_AREA)
info=L.put_place('hill',(hn,256),(hm,2048),s0,s1,tint,['meadow','trail','earth','mossrock','litter'],far,sh,16384,extra=dict(things=ix),colours=[None,[0.30,0.245,0.175],[0.155,0.110,0.070],[0.20,0.19,0.15],[0.15,0.105,0.055]]); print(info['far'],{k:len(v) for k,v in things.items()})
v=[L.shade(hn,cn),L.shade(hm,cm),L.shade(hf[::4,::4],16,z=2)]; cv2.imwrite('/home/claude/shots/a_hill.jpg',(np.hstack([cv2.resize(np.dstack([q]*3),(800,800)) for q in v[:2]]+[cv2.resize(np.clip(colf[1024:3072,1024:3072,::-1],0,1)**(1/2.2),(800,800))])*255).astype(np.uint8))
