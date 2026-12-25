# A winter valley in the high mountains: a terrace above the valley, woods full of snow, and on the other side a wall of rock and ice.      python3 tools/lab/places/alps.py
import sys, os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import numpy as np, cv2, land as L
rng=np.random.default_rng(8); S=L.smooth; s=(0.5736,-0.8192); T=(0.8192,0.5736); FAST='fast' in sys.argv
fb=lambda n,c,f,o,sd,k=0,**q: L.fbm(n,c,f,o,seed=sd,kind=k,x0=q.pop('x0',None),z0=q.pop('x0b',None) or q.pop('z0',None),**q)
# ---------- the great shapes, 20 km across: ridges that rise, and water and ice that cut into them
n1=1025; c1=20.0; a=((np.arange(n1)-(n1-1)/2)*c1).astype(np.float32); X,Z=np.meshgrid(a,a); q=X*s[0]+Z*s[1]; t=X*T[0]+Z*T[1]; x0=-(n1-1)/2*c1; N=lambda f,o,sd,k=0: L.fbm(n1,c1,f,o,seed=sd,kind=k,x0=x0,z0=x0)
wind=N(1/5200,3,2)*1500; axis=1150+0.10*t+380*np.sin(t/3100)+wind*0.22; w=q-axis                  # how far beyond the river in the valley
# across the valley: wooded foothills first, then the great wall with its summits; behind the house a long wooded slope up to a crest
peak=lambda tt,ww,r: np.exp(-((t-tt)/r)**2-((w-ww)/(r*1.15))**2)
out=(np.abs(w)<150); foot=S(150,1700,w)*(1-0.45*S(2300,3600,w))*(0.55+0.55*N(1/2300,4,3)+0.30*N(1/900,3,4)); wall=S(2300,6300,w)**1.25*(0.72+0.40*N(1/3300,4,8))+0.55*peak(-650,6000,1250)+0.38*peak(1750,5700,1050)+0.34*peak(-3100,5600,1300)+0.30*peak(4100,5900,1500); back=S(1350,5200,-w)*(0.45+0.6*N(1/2800,4,5,1))
edge=(np.maximum(abs(X),abs(Z))>10150)&(np.abs(w)<900); out=out|edge
# first a rough heap of ridges, then the rivers go to work on it: their valleys join up and leave sharp crests between them
wx,wz=N(1/2400,3,61)*620,N(1/2400,3,62)*620; rid=L.fbm(n1,c1,1/3600,7,0.52,seed=63,kind=1,x0=x0,z0=x0,wx=wx,wz=wz); rid2=L.fbm(n1,c1,1/1300,6,0.55,seed=64,kind=1,x0=x0,z0=x0,wx=wx*0.5,wz=wz*0.5); base=np.clip(0.60+0.62*rid+0.26*rid2,0.03,None)
h=np.where(out,0,(foot*430+wall*1750+back*900)*base+3).astype(np.float32); U=((0.22*np.clip(foot,0,1)+0.75*wall+0.45*back)*0.0032*(0.6+0.8*np.clip(rid+0.3,0,1))).astype(np.float32); K=(2.3e-5*(1+0.55*N(1/420,3,7))).astype(np.float32)
h,A=L.rivers(h,U,K,c1,1800,34,m=0.45,kd=0.010,steep=2.1,out=out.astype(np.uint8)); far=(w>0); top=np.percentile(h[far],99.97); h*=2230/top; print('top',h.max(),'behind',h[~far].max())
# valley floor: filled with gravel, flat
h=np.where(h<26,h*0.35+0.0,h-17)
# ---------- finer: every 5 m
F=4097 if not FAST else 2049; cf=20480/(F-1); af=((np.arange(F)-(F-1)/2)*cf).astype(np.float32); Xf,Zf=np.meshgrid(af,af); qf=Xf*s[0]+Zf*s[1]; tf=Xf*T[0]+Zf*T[1]; M_=((af-x0)/c1).astype(np.float32); mx,my=np.meshgrid(M_,M_); hf=cv2.remap(h.astype(np.float32),mx,my,cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE); wallf=cv2.remap((wall*far).astype(np.float32),mx,my,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE); xf=-10240.0; NF=lambda f,o,sd,k=0,**k2: L.fbm(F,cf,f,o,seed=sd,kind=k,x0=xf,z0=xf,**k2)
def slope(H,b=0): g=cv2.GaussianBlur(H,(0,0),b/cf) if b else H; gy,gx=np.gradient(g,cf); return np.hypot(gx,gy)
rough=S(0.42,1.05,slope(hf,15)); hf+=rough*(NF(1/300,5,11,1)*70+NF(1/75,4,12,1)*20+NF(1/900,3,13)*30)
# the beds of the rock: steep steps with ledges between them
bed=(hf+0.16*Xf-0.07*Zf+34*NF(1/700,3,14))/38; hf+=rough*S(500,900,hf)*(38*0.55/6.2832)*np.sin(6.2832*bed)*(0.6+0.8*NF(1/240,3,15)); bed=(bed*38/11.5); hf+=rough*S(500,900,hf)*(11.5*0.45/6.2832)*np.sin(6.2832*bed); del bed
hf=L.slide(hf,cf,2.1,4)
if not FAST: hf,wear=L.rain(hf,cf,2600000,seed=3,inertia=0.08,cap=5,dep=0.25,ero=0.35,life=70,rad=2); del wear
# ice lies in the high bowls and fills them smooth
ice=cv2.GaussianBlur(hf,(0,0),105/cf); lies=S(560,980,ice)*S(1.05,0.55,slope(ice)); hf+=lies*np.maximum(ice+7-hf,0)*0.92; ice=cv2.GaussianBlur(hf,(0,0),32/cf); hf+=S(420,800,ice)*S(1.15,0.7,slope(ice))*np.maximum(ice+2-hf,0)*0.8; del ice,lies,rough
FLOOR=-268.0
def terrace(n,cell,x0,X,Z,q,t):
    """the near side: a shelf of meadow with the house on it, woods above and below"""
    f=lambda fr,o,sd,k=0: L.fbm(n,cell,fr,o,seed=sd,kind=k,x0=x0,z0=x0); q=q+f(1/420,4,21)*85*S(60,300,np.hypot(X,Z))+0.10*np.abs(t)*S(150,700,np.abs(t)); y=np.where(q>0,-0.028*q-0.34*np.maximum(0,q-95)*S(95,260,q),0.045*np.minimum(np.maximum(0,-q-20),900)+760*(1-np.exp(-0.15*np.maximum(0,-q-110)/760)));  y=y+f(1/150,4,22)*9*S(70,260,np.hypot(X,Z))+f(1/38,3,23)*1.5*S(26,90,np.hypot(X,Z))+(f(1/95,3,24)*7.0+6.5*np.exp(-((X-104)**2+(Z+30)**2)/46**2)+5.0*np.exp(-((X+88)**2+(Z+66)**2)/38**2)-2.5*np.exp(-((X-18)**2+(Z+92)**2)/30**2))*S(36,100,np.hypot(X,Z)); return y,q
yt,qq=terrace(F,cf,xf,Xf,Zf,qf,tf); k=S(820,1150,qq+0*tf)*1.0; HF=np.where(qf>0,yt*(1-k)+(hf+FLOOR)*k,yt+0.85*hf*S(-180,-900,qf)).astype(np.float32); HF=np.maximum(HF,FLOOR-2)
def lay(n,cell,x0):
    ax=(x0+np.arange(n)*cell).astype(np.float32); X,Z=np.meshgrid(ax,ax); q=X*s[0]+Z*s[1]; t=X*T[0]+Z*T[1]; y,q2=terrace(n,cell,x0,X,Z,q,t); k=S(820,1150,q2); m=((ax-xf)/cf).astype(np.float32); mx,my=np.meshgrid(m,m); y=np.where(k>0,y*(1-k)+(cv2.remap(HF,mx,my,cv2.INTER_CUBIC))*k,y); kb=S(-150,-260,q2); y=y*(1-kb)+cv2.remap(HF,mx,my,cv2.INTER_CUBIC)*kb; f=S(0,20,L.pad_distance(X,Z)); return np.maximum(y,FLOOR-2)*f,X,Z,q2
Nn=1024; cn=0.25; hn,Xn,Zn,qn=lay(Nn,cn,-128+cn/2); pn=L.pad_distance(Xn,Zn); drift=0.26*L.fbm(Nn,cn,1/15,4,seed=31)+0.09*L.fbm(Nn,cn,1/5.0,3,seed=33)+0.03*L.fbm(Nn,cn,1/1.9,3,seed=32); hn+=drift*S(1.0,12,pn); PATH=L.curve([(-10.6,4.6),(-10.2,8.0),(-7.5,13),(0,19),(12,23),(26,24),(44,20),(62,9),(80,-10),(96,-36)],1.0); dn=L.along(PATH,Nn,cn); hn-=(0.13*np.exp(-(dn/0.75)**4)-0.09*np.exp(-((dn-1.2)/0.35)**2))*S(-0.5,2,pn)
Mm=1024; cm=2.0; hm,Xm,Zm,qm=lay(Mm,cm,-1023.0)
# ---------- snow, rock and wood
def country(n,cell,x0,X,Z,hh,q2):
    f=lambda fr,o,sd,k=0: L.fbm(n,cell,fr,o,seed=sd,kind=k,x0=x0,z0=x0); gy,gx=np.gradient(hh,cell); sl=np.hypot(gx,gy); r=np.hypot(X,Z); line=470+150*f(1/1300,3,41)+80*f(1/260,3,42); w=S(line+110,line-90,hh)*S(1.15,0.80,sl)*S(-0.28,0.05,f(1/330,4,43)+0.35*f(1/90,3,44)+0.25*S(0.15,0.5,sl)+0.08); meadow=np.exp(-((np.hypot((X+0)*0.9,Z)/(105+45*f(1/120,3,45)))**4)); w=w*(1-meadow)*S(FLOOR+4,FLOOR+26,hh); view=S(26,60,np.abs(X*T[0]+Z*T[1]))+S(40,-10,X*s[0]+Z*s[1]); w=w*np.where((q2>0)&(q2<330),np.clip(S(30,75,np.abs(X*T[0]+Z*T[1])-0.16*q2),0,1),1); return w,sl
wf,slf=country(F,cf,xf,Xf,Zf,HF,qq); area=cv2.resize(L.flow(HF[::2,::2],cf*2),(F,F),interpolation=cv2.INTER_LINEAR); chute=S(9,11.2,np.log(np.maximum(area,1))); wf=wf*(1-0.85*chute*S(0.45,0.8,slf))
gyf,gxf=np.gradient(HF,cf); slf=np.hypot(gxf,gyf); n2=NF(1/34,3,51); n3=NF(1/150,3,52); bump=(HF-cv2.GaussianBlur(HF,(0,0),28/cf))/14; bump2=(HF-cv2.GaussianBlur(HF,(0,0),110/cf))/60; face=slope(HF,24); rk=S(0.94,1.42,0.55*slf+0.45*face+0.20*n2+0.18*n3+0.22*np.clip(bump,-1,1)+0.20*np.clip(bump2,-1,1)-0.55*chute-0.17*S(700,1700,HF))
n4=NF(1/22,3,53,1); band=0.5+0.5*np.sin((HF+0.16*Xf-0.07*Zf+30*n3)/9.0); rock=np.stack([0.175+0.05*n3+0.04*n2,0.160+0.045*n3+0.04*n2,0.148+0.035*n3+0.04*n2],-1)*((0.72+0.45*S(-0.6,0.6,n4))*(0.80+0.34*band))[...,None]; snow=np.array([0.86,0.885,0.925],np.float32)*(1+0.02*n3)[...,None]; dust=((0.30+0.16*S(900,1700,HF))*S(0.35,-0.4,n2+0.4*np.clip(bump,-1,1))*S(2.1,1.1,slf))[...,None]; col=snow*(1-rk[...,None])+(rock*(1-dust)+snow*dust)*rk[...,None]; fir=np.array([0.030,0.044,0.034])*(1+0.5*NF(1/9.0,2,54))[...,None]; ds=S(-0.1,0.5,NF(1/7.0,2,55))[...,None]*0.42; fir=fir*(1-ds)+snow*0.62*ds; col=(col*(1-wf[...,None])+fir*wf[...,None]).astype(np.float32); Hv=HF+np.where(np.maximum(abs(Xf),abs(Zf))>1000,wf*(7.0+7.0*NF(1/10.5,2,56)),0).astype(np.float32)
def shares(n,cell,x0,X,Z,hh,w,d):
    f=lambda fr,o,sd,k=0: L.fbm(n,cell,fr,o,seed=sd,kind=k,x0=x0,z0=x0); gy,gx=np.gradient(hh,cell); sl=np.hypot(gx,gy); rock=S(0.85,1.15,sl+0.25*f(1/9,3,61)); under=np.clip(w,0,1)*0.35*S(0.0,0.4,f(1/6,3,62)); lumps=S(0.05,0.5,f(1/13,3,63))*0.7*(1-under); path=np.exp(-(d/0.95)**4) if d is not None else 0*rock; return np.stack([lumps*(1-path)*(1-rock),path*(1-rock),rock,under*(1-path)*(1-rock)],-1)
wm,_=country(Mm,cm,-1023.0,Xm,Zm,hm,qm); wn=cv2.resize(wm[Mm//2-64:Mm//2+64,Mm//2-64:Mm//2+64],(Nn,Nn),interpolation=cv2.INTER_LINEAR); s0=shares(Nn,cn,-128+cn/2,Xn,Zn,hn,wn,dn); s1=shares(Mm,cm,-1023.0,Xm,Zm,hm,wm,None); Tn=2048; tint=np.repeat((1+0.035*L.fbm(Tn,1.0,1/19,4,seed=71))[...,None],3,-1)
# ---------- trees
put=lambda P,lo,hi: np.column_stack([np.asarray(P,float).reshape(-1,2),rng.uniform(0,6.2832,len(P)),rng.uniform(lo,hi,len(P))])
pad=lambda P: L.pad_distance(P[:,0],P[:,1]); at=lambda P,m,n,c: m[np.clip(((P[:,1]/(n*c)+0.5)*n).astype(int),0,n-1),np.clip(((P[:,0]/(n*c)+0.5)*n).astype(int),0,n-1)]
hero=np.array([[27.5,-20.5,0.3,0.95],[31.5,-17.0,1.2,0.72],[25.0,-26.5,2.2,0.60],[-30,-14,0.8,1.05],[-34,-19,2.4,0.85],[-27,-23,4.0,0.70],[-38,-9,5.0,0.95],[-43,-16,1.0,1.1],[37,-27,3.3,1.0],[42,-20,0.7,1.12],[45,-31,2.6,0.8],[-33,-31,1.9,0.95],[37,37,4.4,1.0],[45,33,3.7,0.85],[-3,41,1.7,0.95],[1.5,46,2.9,1.1],[13,38,0.9,0.78],[19,45,5.1,1.05],[-20,47,3.3,1.0],[-27,42,0.4,0.8],[-37,27,0.2,0.92],[-44,20,2.8,1.05]])
W1=L.strew(rng,wm*(np.hypot(Xm,Zm)<175),2048,1500,4.6); HUTS=((47,-47),(-49,-58),(96,-20)); free=lambda P,r: np.min([np.hypot(P[:,0]-a,P[:,1]-b) for a,b in HUTS],0)>r
W1=W1[(pad(W1)>26)&free(W1,8)&(at(W1,L.along(PATH,2048,1.0),2048,1.0)>5)]; near=W1[np.max(np.abs(W1),1)<140]; rest=L.strew(rng,wm*(np.hypot(Xm,Zm)>150),2048,15000,5.6); rest=rest[free(rest,9)]
a2=(np.arange(2048)+0.5-1024)*8; w8=cv2.resize(wf[:-1,:-1],(2560,2560),interpolation=cv2.INTER_AREA)[256:2304,256:2304]; rm2=np.maximum(abs(a2[None]),abs(a2[:,None])); W2=L.strew(rng,w8*(rm2>1000)*(rm2<3300)*(np.hypot(a2[None],a2[:,None])<3600),16384,16000,11)
small=L.strew(rng,(1-wm)*S(60,130,np.hypot(Xm,Zm))*0.05*S(1.0,0.6,np.hypot(*np.gradient(hm,cm)))*(hm>-120),2048,500,14); things=dict(spruce=np.vstack([hero,put(near,0.62,1.12)]),forest=np.vstack([put(rest,0.62,1.2),put(small,0.30,0.75)]),farwood=put(W2,0.85,1.45)); P=rng.uniform(-70,70,(300,2)); P=P[(pad(P)>7)&(at(P,dn,1024,0.25)>2.5)][:30]; things['stone']=np.column_stack([P,rng.uniform(0,6.28,len(P)),rng.gamma(2.2,0.16,len(P))+0.12])
k_=(F-1)//1024; HFs=HF[::k_,::k_].copy(); cols=cv2.resize(col[:-1,:-1],(1024,1024),interpolation=cv2.INTER_AREA); sh=cv2.resize(HF[:-1,:-1],(1024,1024),interpolation=cv2.INTER_AREA)
for k_ in 'Xf Zf qf tf yt k kb hf gy gx sl rough wear mx my qq wf slf area chute gyf gxf nx n2 n3 bump bump2 face n4 wallf rk rock band snow dust fir ds HF'.split(): globals().pop(k_,None)
import gc; gc.collect()
d=f'{L.PUB}/alps'; os.makedirs(d,exist_ok=True); ix=L.put_things(f'{d}/things.bin.gz',things); eyes=[(x,y,z) for x in (-34,0,34) for z in (-30,0,30) for y in (2,16)]; fi=L.put_far(d,Hv,cf,0.00085,60,eyes,col,lift=8,q=84,reach=1600)
info=L.put_place('alps',(hn,256),(hm,2048),s0,s1,tint,['snow','snowlumps','crust','greyrock','thaw'],fi,sh,20480,extra=dict(things=ix),colours=[[0.86,0.88,0.92],[0.85,0.875,0.92],[0.78,0.81,0.86],[0.17,0.16,0.155],[0.52,0.53,0.54]],relief=[1.2,1.0,1.0,1.3,1.0]); print(fi,{k:len(v) for k,v in things.items()})
Hs=L.shade(HFs,20.0,az=60,el=30)[:1024,:1024]; cv2.imwrite('/home/claude/shots/a_alps.jpg',np.hstack([cv2.resize((np.clip(cols*Hs[...,None]*1.3,0,1)**(1/2.2)*255)[...,::-1].astype(np.uint8),(1000,1000),interpolation=cv2.INTER_AREA),cv2.resize((np.dstack([L.shade(hm,cm)]*3)*255).astype(np.uint8),(1000,1000))]))
