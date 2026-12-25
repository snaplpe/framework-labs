# The beach: a wide bay of pale sand, a lagoon with a reef, headlands, jungle behind, and a steep green island on the horizon.      python3 tools/lab/places/beach.py
import sys, os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import numpy as np, cv2, land as L
rng=np.random.default_rng(11); S=L.smooth; SEA=-1.6; s=np.array([0.5736,-0.8192]); R=420.0; C=s*(40+R); P=102.4; T=np.array([-s[1],s[0]])
e=lambda x: np.exp(-x*x)
def bed(d,t):                                                 # the same as in kit/sea.ts
    a=t*2*np.pi/P; z=np.where(d<0,1.6*(1-np.exp(0.0688*np.minimum(d,0))),-3.6*(1-np.exp(-np.maximum(d,0)/34))); z=z+0.50*e((d-42)/9)*(1+0.55*np.sin(a+0.7)+0.25*np.sin(2*a+2)); return z+0.13*e((d+1)/8)*np.sin(5*a+0.6*np.sin(2*a))+0.07*e((d-9)/9)*np.sin(3*a+1)
def shore(X,Z): ux,uz=X-C[0],Z-C[1]; return R-np.hypot(ux,uz),R*np.arctan2(ux*T[0]+uz*T[1],-(ux*s[0]+uz*s[1]))
smax=lambda a,b,k: 0.5*(a+b+np.sqrt((a-b)**2+k*k)); TIP=(np.array([ 283*T[0]+150*s[0],283*T[1]+150*s[1]]),np.array([-283*T[0]+150*s[0],-283*T[1]+150*s[1]]))
def lay(n,cell,x0,X,Z,level):
    """level: 0 the ground round the house, 1 out to a kilometre, 2 all of it"""
    d,t=shore(X,Z); w=L.fbm(n,cell,1/90,4,seed=3,x0=x0,z0=x0)*34; D=smax(d,X*s[0]+Z*s[1]-150+w,14); q=S(318,240,abs(t))*S(330,250,d); D=d*q+D*(1-q)
    h=bed(np.minimum(D,90),t); out=np.maximum(0,D-90); h=h-0.026*np.minimum(out,220)-0.5*L.fbm(n,cell,1/36,3,seed=5,x0=x0,z0=x0)*S(60,140,D); ox,oy=X*s[0]+Z*s[1],X*T[0]+Z*T[1]; reef=e((ox-395-26*np.sin(oy*0.0085+0.6)-9*np.sin(oy*0.031))/17)*S(40,110,D); h=h+reef*np.maximum(0,-1.0-h)*0.92; h=h-0.35*np.clip(ox-420,0,90)*S(40,110,D)
    inl=np.maximum(0,-D-20); dune=0.95*e((D+27)/6.5)*(0.6+0.8*L.fbm(n,cell,1/13,3,seed=7,x0=x0,z0=x0)); h=h+np.where(D<0,dune+0.35*S(26,60,-D)*(1+1.5*L.fbm(n,cell,1/30,4,seed=8,x0=x0,z0=x0)),0); hd=[np.hypot(X-p[0],Z-p[1]) for p in TIP]; hill=S(95,560,-D)*(78+58*L.fbm(n,cell,1/420,5,seed=9,x0=x0,z0=x0)+46*L.fbm(n,cell,1/300,4,seed=13,x0=x0,z0=x0,kind=1))
    head=sum(26*e(q/115) for q in hd)*S(4,34,-D)*(0.75+0.5*L.fbm(n,cell,1/40,4,seed=10,x0=x0,z0=x0,kind=1)); h=h+hill+head+S(30,120,-D)*1.6*L.fbm(n,cell,1/55,4,seed=12,x0=x0,z0=x0); y=SEA+h
    f=S(0,9,L.pad_distance(X,Z)); return y*f,D,t
N=1024; cn=256/N; Xn,Zn=np.meshgrid((np.arange(N)+0.5-N/2)*cn,(np.arange(N)+0.5-N/2)*cn); hn,Dn,tn=lay(N,cn,-128+cn/2,Xn,Zn,0); q=S(1,7,L.pad_distance(Xn,Zn)); hn+=q*(0.05*L.fbm(N,cn,1/4.5,3,seed=21)+0.018*L.fbm(N,cn,1/1.3,3,seed=22))*S(-3,-9,Dn)
M=1024; cm=2.0; Xm,Zm=np.meshgrid((np.arange(M)+0.5-M/2)*cm,(np.arange(M)+0.5-M/2)*cm); hm,Dm,tm=lay(M,cm,-1023,Xm,Zm,1)
F=4097; cf=8.0; Xf,Zf=np.meshgrid((np.arange(F)-(F-1)/2)*cf,(np.arange(F)-(F-1)/2)*cf); hf,Df,tf=lay(F,cf,-16384,Xf,Zf,2)
# ---------- islands: a steep old volcano far out, an islet with palms nearer
def isle(cx,cz,rad,top,seed,n1=513):
    c=rad*2.5/n1; a=(np.arange(n1)-(n1-1)/2)*c; X,Z=np.meshgrid(a,a); r=np.hypot(X,Z)/rad; an=np.arctan2(Z,X); edge=1+0.22*np.sin(2*an+seed)+0.14*np.sin(3*an+seed*2)+0.35*L.fbm(n1,c,1/(rad*0.5),4,seed=seed); u=np.clip(1-r/edge,0,1); h=top*0.35*u**0.8+20*L.fbm(n1,c,1/300,4,seed=seed+1)*(u>0); out=(u<=0); U=top/55000*S(0,0.35,u)*(0.55+0.9*np.exp(-((r-0.26)/0.12)**2)+0.7*L.fbm(n1,c,1/(rad*0.35),4,seed=seed+2)); h,_=L.rivers(np.where(out,0,np.maximum(h,1)),np.maximum(U,0),1.15e-5*np.ones_like(h),c,900,70,m=0.47,kd=0.004,steep=2.6,out=out.astype(np.uint8)); h=np.where(out,-60,h); return h*(top/max(1,h.max())),c,cx,cz
def drop(H,isl):
    h,c,cx,cz=isl; n1=h.shape[0]; half=(n1-1)/2*c; i0,i1=int((cx-half+16384)/cf)+1,int((cx+half+16384)/cf); j0,j1=int((cz-half+16384)/cf)+1,int((cz+half+16384)/cf); mx,my=np.meshgrid(((np.arange(i0,i1)*cf-16384-cx)/c+(n1-1)/2).astype(np.float32),((np.arange(j0,j1)*cf-16384-cz)/c+(n1-1)/2).astype(np.float32)); v=cv2.remap(h.astype(np.float32),mx,my,cv2.INTER_CUBIC,borderValue=-60); H[j0:j1,i0:i1]=np.maximum(H[j0:j1,i0:i1],SEA+v)
az=lambda deg,r: ((s*np.cos(np.radians(deg))+T*np.sin(np.radians(deg)))*r)
b=az(17,11800); big=isle(b[0],b[1],3300,1010,4); drop(hf,big); b=az(33,14300); drop(hf,isle(b[0],b[1],1500,330,9)); b=az(-26,2350); drop(hf,isle(b[0],b[1],150,9,6,257))
hf+=np.where(hf>SEA+6,L.fbm(F,cf,1/75,4,seed=61,x0=-16384,z0=-16384,kind=1)*np.clip((hf-SEA)/40,0,1)*16,0)
# ---------- colours
G=L.grounds(); sand=np.array([0.66,0.545,0.375],np.float32)
gyf,gxf=np.gradient(hf,cf); sl=np.hypot(gxf,gyf); n1=L.fbm(F,cf,1/160,4,seed=71,x0=-16384,z0=-16384); n2=L.fbm(F,cf,1/28,3,seed=72,x0=-16384,z0=-16384); jung=np.array([0.036,0.072,0.018])*(1+0.5*n2)[...,None]*np.stack([1+0.35*n1,1+0.12*n1,1-0.1*n1],-1); rock=np.array([0.085,0.072,0.058])*(1+0.5*n2)[...,None]; up=hf-SEA
kr=S(1.05,1.7,sl+0.35*n1)[...,None]; col=jung*(1-kr)+rock*kr; beach=(S(3.2,1.6,up)*S(0.35,0.15,sl))[...,None]; col=col*(1-beach)+sand*beach; col=np.where((up<0)[...,None],sand*np.array([0.35,0.8,0.85]),col).astype(np.float32); hf=np.where(up>2.6,hf+7*S(2.6,9,up)*(1-kr[...,0])*(0.8+0.5*n2),hf)
def shares(n,cell,x0,hh,D,t):
    gy,gx=np.gradient(hh,cell); sl=np.hypot(gx,gy); a=L.fbm(n,cell,1/9,4,seed=81,x0=x0,z0=x0); b=L.fbm(n,cell,1/2.3,3,seed=82,x0=x0,z0=x0); rock=S(0.42,0.62,sl+0.10*a)*(D<8)+S(0.50,0.62,L.fbm(n,cell,1/26,4,seed=83,x0=x0,z0=x0)+0.55*S(80,170,D))*S(30,80,D)*0.9; rock=np.clip(rock,0,1); rip=S(1.0,4.0,D)*(1-rock); wrack=np.clip(e((D+10.5+1.4*a+0.6*np.sin(t*0.5))/0.45)*(0.25+1.1*b)+0.7*e((D+6.2+1.1*a)/0.25)*(0.1+b),0,1)*(1-rock)*0.8; jung=np.maximum(S(66,84,-D+11*a+4*b),S(4.6,6.6,hh-SEA+0.9*a)*S(-3,-10,D))*(1-rock); return np.stack([rip,wrack,jung,rock],-1)
s0=shares(N,cn,-128+cn/2,hn,Dn,tn); s1=shares(M,cm,-1023,hm,Dm,tm)
Tn=2048; ct=1.0; Xt,Zt=np.meshgrid((np.arange(Tn)+0.5-Tn/2)*ct,(np.arange(Tn)+0.5-Tn/2)*ct); Dt=cv2.resize(Dm.astype(np.float32),(Tn,Tn),interpolation=cv2.INTER_LINEAR); ju=S(66,84,-Dt+11*L.fbm(Tn,ct,1/9,4,seed=81,x0=-1023.5,z0=-1023.5)); v=1+0.10*L.fbm(Tn,ct,1/23,4,seed=91,x0=-1023.5,z0=-1023.5)+0.06*L.fbm(Tn,ct,1/5,3,seed=92,x0=-1023.5,z0=-1023.5); under=S(0,3,Dt)
tint=np.clip(np.repeat(v[...,None],3,-1),0,2)
# ---------- what grows and lies about
def put(P,lo,hi): P=np.asarray(P,float).reshape(-1,2); return np.column_stack([P,rng.uniform(0,6.2832,len(P)),rng.uniform(lo,hi,len(P))])
dn=lambda Q: shore(Q[:,0],Q[:,1])[0]; pad=lambda Q: L.pad_distance(Q[:,0],Q[:,1])
near=np.array([[25.5,-10.5,2.4,1.0],[28.5,-13.5,0.4,0.86],[-23.5,-15.5,1.1,1.05],[-27,-12,3.9,0.92],[-31.5,-18.5,5.1,1.1],[-4.5,-19.5,0.9,0.84],[36,3,5.6,1.08],[40,8,2.9,0.9],[-38,-5,4.4,1.0],[-42,1,2.2,1.1],[45,-9,1.2,0.95]])
Q=rng.uniform(-128,128,(3600,2)); D=dn(Q); Q=Q[(D<-50)&(D>-140)&(np.hypot(Q[:,0]+4,Q[:,1])>44)]; keep=[]
for q in Q:
    if all(np.hypot(*(q-k))>5.5 for k in keep) and all(np.hypot(*(q-k[:2]))>5 for k in near) and rng.random()<0.55: keep.append(q)
Dq=cv2.resize(Dm.astype(np.float32),(1024,1024)); far=L.strew(rng,(S(38,62,-Dq)*S(190,80,-Dq)*0.8+0.10*S(60,150,-Dq))*(np.maximum(abs(Xm),abs(Zm))>120),2048,1500,6.5); shrub=L.strew(rng,((S(58,70,-Dn)*S(112,80,-Dn)*0.75+0.05*S(22,30,-Dn))*(np.hypot(Xn+4,Zn)>34)),256,420,1.7); up1=hm-SEA; jun=L.strew(rng,(np.maximum(S(84,120,-Dq)*S(620,520,-Dq),S(5.0,8.5,up1)*S(-3,-12,Dq)*S(620,520,-Dq))*(np.maximum(abs(Xm),abs(Zm))>40)),2048,14000,6.5)
things=dict(palm=np.vstack([near,put(keep,0.78,1.2)]),farpalm=put(far,0.8,1.25),shrub=put(shrub,0.7,1.5),jungle=put(jun,0.8,1.5)); Q=rng.uniform(-70,70,(4000,2)); D=dn(Q); Q=Q[(D<-3)&(D>-18)&(abs(Q@T)<75)]; things['shell']=put(Q[:260],0.7,1.4); things['wood']=np.array([[33.5,-15.5,0.6,1.0],[-9,-33,2.5,0.8],[52,1,1.2,1.2]])
isl=az(-26,2350); a=rng.uniform(0,6.28,70); r=np.sqrt(rng.random(70))*95; things['islepalm']=put(np.column_stack([isl[0]+r*np.cos(a),isl[1]+r*np.sin(a)]),0.8,1.3)
d=f'{L.PUB}/beach'; os.makedirs(d,exist_ok=True); ix=L.put_things(f'{d}/things.bin.gz',things)
g=np.stack([S(60,76,-Dn[::2,::2]+6*L.fbm(512,0.5,1/7,3,seed=111)+3*L.fbm(512,0.5,1/2,2,seed=112))*(L.pad_distance(Xn,Zn)[::2,::2]>1.5)*0.85,np.clip(0.30+0.35*L.fbm(512,0.5,1/11,3,seed=113),0.12,1),np.full((512,512),0.18)],-1); L.save(f'{d}/grass.webp',g,90)
eyes=[(x,y,z) for x in (-34,0,34) for z in (-30,0,30) for y in (1.5,14)]; H2=np.where(hf>SEA-1.5,hf,SEA-1.5).astype(np.float32); fi=L.put_far(d,H2,cf,0.0011,60,eyes,col,lift=4,q=82,cut=1000); 
sh=cv2.resize(np.maximum(hf[:-1,:-1],SEA),(1024,1024),interpolation=cv2.INTER_AREA); info=L.put_place('beach',(hn,256),(hm,2048),s0,s1,tint,['drysand','ripples','shells','leaves','searock'],fi,sh,32768,extra=dict(things=ix),colours=[sand,sand*0.96,[0.47,0.39,0.28],[0.085,0.092,0.034],[0.17,0.145,0.115]],relief=[1.15,1,1,1.2,1.2]); print(fi,{k:len(v) for k,v in things.items()})
cv2.imwrite('/home/claude/shots/a_beach.jpg',(np.hstack([cv2.resize(np.dstack([L.shade(hn,cn)]*3),(700,700)),cv2.resize(np.dstack([L.shade(hm,cm,z=1.5)]*3),(700,700)),cv2.resize(np.dstack([L.shade(hf[::4,::4],32)]*3),(700,700))])*255).astype(np.uint8))
