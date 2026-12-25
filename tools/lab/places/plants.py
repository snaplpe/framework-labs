# What grows in the places, one function each.      python3 tools/lab/places/plants.py [name ...]
import sys, os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import numpy as np, cv2, tree as T
from tree import unit
def leafrow(sheet,L,high,pick=None):                          # the single leaves, in a row, for trees close by
    out=[]
    for i,(c,n) in enumerate(L):
        k=high/c.shape[0]; a=cv2.resize(c,(int(c.shape[1]*k),high),interpolation=cv2.INTER_AREA); b=cv2.resize(n,(a.shape[1],high),interpolation=cv2.INTER_AREA); out.append(dict(rect=sheet.put(a,b,a[...,3]*0.8),aspect=a.shape[1]/a.shape[0]))
    return out
def broadleaf(name,seed,L,bark,height,wide,fork,base,twigargs,crown=None,points=15000,sheet_px=1250,step=0.24,thick=0.022,gap=0.17,size=(0.42,0.66),lift=0.05,wander=0.12,keep=0.6,lean=0.0,sides=None,kill=0.62,reach=2.7,droop=0.0,out=0.55,rise=0.35,variants=1,thru=0.8,tip=0.0065,flare=0.75,lump=0.22,lowest=0.0,k=0.16,skirt=0.30,least=(0.011,0.034,0.085),pads=None,trunkway=None):
    rng=np.random.default_rng(seed); sh=T.Sheet(2048); tw=[T.twig(sh,L,rng,sheet_px,thru=thru,**{**twigargs,**({} if v%2==0 else twigargs.get('alt',{}))}) if 'alt' not in twigargs else T.twig(sh,L,rng,sheet_px,thru=thru,**{q:w for q,w in twigargs.items() if q!='alt'}) for v in range(4)]; row=leafrow(sh,L[:9],min(232,2048-sh.y-sh.h-2)); T.save_sheet(sh,name); info=dict(leaves=[dict(rect=[round(q/2048,5) for q in r['rect']],aspect=round(r['aspect'],4)) for r in row])
    for v in range(variants):
        rng=np.random.default_rng(seed*31+v*7+1); H=height*(1+0.10*(rng.random()-0.5)*(v>0)); W=wide*(1+0.14*(rng.random()-0.5)*(v>0)); f1=rng.uniform(0,6.28,9); c0=fork+(H-fork)*0.46
        def inside(P):
            x,y,z=P[:,0]-lean*(P[:,1]/H)**1.5*H,P[:,1],P[:,2]; a=np.arctan2(z,x); r=np.hypot(x,z)/W; h=(y-fork*(1-skirt))/(H-fork*(1-skirt)); g=(crown or (lambda q: np.sqrt(np.clip(1-((q-0.42)/0.58)**2,0,1))*np.where(q<0.42,0.55+0.45*np.sqrt(np.clip(q/0.42,0,1)),1)))(h); l=1+lump*(np.sin(2*a+f1[0]+3*h)*0.5+np.sin(3*a+f1[1]-5*h)*0.45+np.sin(5*a+f1[2]+7*h)*0.35+0.4*np.sin(9*h+f1[3]+a)); return (h>0)&(h<1)&(r<g*l)&(r>g*l*0.12*(h<0.7)) if pads is None else np.any([((P[:,0]-a[0])/a[3])**2+((P[:,1]-a[1])/a[4])**2+((P[:,2]-a[2])/a[3])**2<1 for a in pads],0)
        P=np.column_stack([rng.uniform(-W*1.4,W*1.4,points),rng.uniform(0,H,points),rng.uniform(-W*1.4,W*1.4,points)]); n=max(3,int(fork/step)+1); y=np.linspace(0,fork,n); wob=np.cumsum(rng.normal(0,0.035,(n,2)),0)*np.linspace(0,1,n)[:,None]; wob=wob if trunkway is None else np.array([trunkway(q/fork) for q in y]); trunk=[np.array([wob[i,0]+lean*(y[i]/H)**1.5*H,y[i],wob[i,1]]) for i in range(n)]
        s=T.colonize(rng,inside,P,trunk,step=step,reach=reach,kill=kill,lift=lift,keep=keep,wander=wander); r,kids=T.thicken(s,tip=tip,base=base); tws=T.twigs_on(s,r,kids,rng,thick,gap,size,4,droop=droop,out=out,rise=rise,least_y=lowest); sky,grid=T.light(tws,k=k); f=T.sky_at(grid,k); sd=sides or (lambda R: 16 if R>0.2 else 10 if R>0.08 else 6 if R>0.03 else 4)
        m0=T.tubes(s,r,kids,least[0],sd,bark=bark['size'],flare=flare,height=H,shade=f,seed=seed); m1=T.tubes(s,r,kids,least[1],lambda R:max(3,sd(R)//2),bark=bark['size'],thin=1.8,flare=flare,height=H,shade=f,seed=seed); m2=T.tubes(s,r,kids,least[2],lambda R:5 if R>0.15 else 3,bark=bark['size'],thin=3.2,flare=flare,height=H,shade=f,seed=seed)
        T.write(name+('' if v==0 else str(v+1)),sh,tw,tws,sky,[m0,m1,m2],H,bark['name'],extra=dict(sheet=name,**info))
def oak(): L=T.sprites('LeafSet016',sat=0.90,gain=0.72,tint=(0.88,0.98,0.70)); broadleaf('oak',3,L,T.bark('bark_oak','Bark001',1.3,(0.80,0.76,0.70)),11.5,5.9,2.3,0.42,dict(length=0.56,n=11,leaf=(0.080,0.130),angle=0.85,spread=0.30),variants=2,gap=0.125,thick=0.030,size=(0.50,0.80),points=22000,kill=0.55)
def ringed(name,size=0.55):                                   # the trunk of a palm: grey, with the scars of its old fronds one above the other, and cracks
    rng=np.random.default_rng(5); n=1024; y,x=np.mgrid[0:n,0:n]/n; fx=np.fft.fftfreq(n)[None,:]; fy=np.fft.fftfreq(n)[:,None]; nz=lambda sx,sy,sd: np.fft.ifft2(np.fft.fft2(np.random.default_rng(sd).normal(0,1,(n,n)))*np.exp(-2*np.pi**2*((fx*sx)**2+(fy*sy)**2))).real; f=lambda g:(g-g.mean())/g.std()
    wob=0.010*f(nz(90,14,1))+0.004*f(nz(20,8,2)); rings=9; t=((y+wob)*rings)%1.0; h=0.55*np.clip(t/0.82,0,1)**1.5-1.0*np.exp(-((t-0.93)/0.055)**2)+0.20*np.exp(-((t-0.80)/0.05)**2); cr=f(nz(1.6,38,3)); h-=0.55*np.clip(cr-0.9,0,2)+0.10*f(nz(3,9,4))*0.6; h+=0.05*f(nz(1.2,1.2,6)); tone=0.30+0.10*f(nz(60,30,7))*0.5+0.10*(h-h.mean())/h.std()*0.55; col=np.clip(tone,0.05,0.62)[...,None]*np.array([1.06,0.98,0.86]); lich=np.clip(f(nz(26,20,8))-0.9,0,1)[...,None]; col=col*(1-0.5*lich)+np.array([0.46,0.47,0.42])*0.5*lich
    gx=np.roll(h,-1,1)-np.roll(h,1,1); gy=np.roll(h,1,0)-np.roll(h,-1,0); N=unit(np.dstack([-gx*3.0,-gy*3.0,np.ones_like(h)])); C=np.clip(col,0,1)**(1/1.35)
    from PIL import Image
    for q,sub in ((1024,'max/'),(512,'')): Image.fromarray((cv2.resize(C.astype(np.float32),(q,q),interpolation=cv2.INTER_AREA)*255).astype(np.uint8)).save(f'{T.OUT}/{sub}{name}_c.webp',quality=86); Image.fromarray((cv2.resize(((N*0.5+0.5)*255).astype(np.uint8),(q,q),interpolation=cv2.INTER_AREA))).save(f'{T.OUT}/{sub}{name}_n.webp',quality=88)
    return dict(name=name,size=size)
def ball(c,r,n=9,squash=1.0):                                 # a round thing: position, normal, uv, light, faces
    a,b=np.meshgrid(np.linspace(0,2*np.pi,n+1),np.linspace(0,np.pi,n//2+2)); d=np.stack([np.cos(a)*np.sin(b),np.cos(b),np.sin(a)*np.sin(b)],-1).reshape(-1,3); m=n+1; F=[]
    for j in range(n//2+1):
        for i in range(n): q=j*m+i; F+=[[q,q+1,q+m],[q+1,q+m+1,q+m]]
    return np.asarray(c)+d*np.array([r,r*squash,r]),d,np.column_stack([a.ravel()/6.283*0.3,b.ravel()/3.14*0.3]),np.array(F)
def palm():
    """a coconut palm. A frond is five pieces in a row (each a picture with its leaflets, or, close by, the leaflets themselves); further off it is two."""
    L=[(cv2.resize(c,(int(c.shape[1]*1.45),c.shape[0])),cv2.resize(n,(int(c.shape[1]*1.45),c.shape[0]))) for c,n in T.sprites('Foliage001',sat=0.95,gain=1.20,tint=(1.0,1.0,0.66),keep=lambda h,w:h/w>12)[:5]]; D=T.sprites('Foliage005',turn=1,sat=0.9,gain=1.0,tint=(1.25,0.95,0.60)); print([(c.shape[:2]) for c,_ in L],[(c.shape[:2]) for c,_ in D]); seed=4; rng=np.random.default_rng(seed); sh=T.Sheet(2048); px=470; st=(0.42,0.40,0.16); one=dict(stalk=st,pairs=True,curl=0.18,shoots=0,ends=False,dark=0.72,pitch=0.25,thru=0.75,wave=0.12)
    seg=0.92; far=0.36*px; two=dict(one,curl=0.15); make={0:lambda:T.twig(sh,L,rng,px,seg,17,(0.60,0.76),0.98,0.05,width=1.42,bare=0.30,stem=0.024,along=lambda t:(0.45+0.75*t,1.0),**one),
                  1:lambda:T.twig(sh,L,rng,px,seg,25,(0.74,0.88),0.92,0.05,width=1.52,bare=0.0,stem=0.017,along=lambda t:(1.0,1-0.06*t),**one),
                  2:lambda:T.twig(sh,L,rng,px,seg,25,(0.66,0.82),0.80,0.05,width=1.36,bare=0.0,stem=0.012,along=lambda t:(1.0-0.16*t,1-0.10*t),**one),
                  3:lambda:T.twig(sh,L,rng,px,seg*0.95,27,(0.50,0.66),0.66,0.06,width=1.08,bare=0.0,stem=0.008,along=lambda t:(1.0-0.55*t,1-0.45*t),**one),
                  4:lambda:T.twig(sh,D+L[:1],rng,px*0.62,seg,14,(0.55,0.72),0.75,0.18,width=1.25,bare=0.0,stem=0.014,**{**one,'stalk':(0.34,0.25,0.13),'thru':0.3}),
                  # the same boughs in two halves, for the middle distance
                  5:lambda:T.twig(sh,L,rng,far,seg*2.4,46,(0.70,0.86),0.95,0.06,width=1.62,bare=0.12,stem=0.030,along=lambda t:(min(1,0.45+1.6*t),1-0.05*t),**two),
                  6:lambda:T.twig(sh,L,rng,far,seg*2.4,52,(0.62,0.80),0.80,0.06,width=1.44,bare=0.0,stem=0.018,along=lambda t:(1.0-0.55*t**1.6,1-0.40*t),**two)}
    made={k:make[k]() for k in (0,1,4,2,3,5,6)}; tw=[made[k] for k in range(7)]      # (in the order that fits the sheet)
    row=leafrow(sh,L,min(300,2048-sh.y-sh.h-2)); T.save_sheet(sh,'palm'); bark=ringed('bark_palm'); info=dict(leaves=[dict(rect=[round(q/2048,5) for q in r['rect']],aspect=round(r['aspect'],4)) for r in row],fold=[0.27,0.18],hang=0.42)
    for v,(H,lean,bend) in enumerate(((8.6,0.30,1.9),(10.8,0.16,1.6),(6.6,0.52,2.2))):
        rng=np.random.default_rng(90+v); n=44; u=np.linspace(0,1,n); a=lean*(1-u)**bend*1.5+0.05; dx=np.sin(a); dy=np.cos(a); y=np.concatenate([[0],np.cumsum((dy[1:]+dy[:-1])/2)]); k=H/y[-1]; X=np.concatenate([[0],np.cumsum((dx[1:]+dx[:-1])/2)])*k; Y=y*k; sw=0.10*np.sin(u*3.2+v)*u; P=np.column_stack([X,Y,sw]); rad=0.112+0.030*(1-u)+0.13*np.exp(-u*H/0.55)+0.035*np.exp(-((1-u)*H/0.35)**2); s=T.Skel(); last=-1
        for p in P: last=s.add(p,last)
        kids=[[i+1] if i+1<n else [] for i in range(n)]; top=P[-1]; up=unit(P[-1]-P[-3]); m=[T.tubes(s,rad,kids,0.02,lambda R,q=q:q,bark=bark['size'],thin=th,flare=0.16,height=H,lobes=9,seed=v) for q,th in ((18,1.0),(10,1.7),(6,3.6))]
        rows=[]; big=[]; nf=27; sky=[]; sky2=[]
        for i in range(nf):
            old=i/(nf-1); az=i*2.39996+rng.normal(0,0.12); el=np.radians(80-112*old**0.86+rng.normal(0,4)); size=(0.80+0.25*np.sin(min(1,old*1.6+0.22)*np.pi*0.62))*rng.uniform(0.93,1.05); h=np.array([np.cos(az),0,np.sin(az)]); d=h*np.cos(el)+np.array([0,1,0])*np.sin(el); d=unit(d+up*0.25*(1-old)); p=top+up*(0.10-0.28*old)+h*0.10; roll=rng.normal(0,0.22); q0=[]; droop=0.42+0.20*np.sin(min(1,old*1.2)*3.0)+rng.normal(0,0.04)
            for j in range(5):
                side=unit(np.cross(d,[0,1,0])+1e-6*h); f=unit(np.cross(side,d)); f=unit(f*np.cos(roll)+side*np.sin(roll)); kind=min(3,[0,1,1,2,3][j]); t=seg*size; pic=tw[kind]['size'][1]*size; rows.append(np.concatenate([p,d,f,[pic,kind,rng.random()]])); sky.append(np.clip(0.98-0.60*old**1.5+0.10*j/4,0.25,1)); q0.append((p.copy(),d.copy(),f.copy())); p=p+d*t*0.985; g=np.array([0,-1.0,0]); d=unit(d+g*droop*(0.55+0.18*j)*np.clip(1-abs(d[1])*0.55,0.3,1)); roll*=1.12
            for j,kind in ((0,5),(2,6)): p1,d1,f1=q0[j]; d2=unit(q0[min(4,j+2)][0]-p1) if j<2 else unit(p-p1); f1=unit(f1-d2*np.dot(f1,d2)); big.append(np.concatenate([p1,d2,f1,[tw[kind]['size'][1]*size*1.02,kind,rng.random()]])); sky2.append(sky[-3])
        for i in range(4):                                    # dead fronds, hanging down the trunk
            az=rng.uniform(0,6.28); h=np.array([np.cos(az),0,np.sin(az)]); p=top-up*0.35+h*0.12; d=unit(h*0.55+np.array([0,-0.75,0])); 
            for j in range(3): side=unit(np.cross(d,[0,1,0])+h*1e-3); f=unit(np.cross(side,d)); rows.append(np.concatenate([p,d,f,[tw[4]['size'][1]*rng.uniform(0.8,1),4,rng.random()]])); sky.append(0.4); p=p+d*seg*0.92; d=unit(d+np.array([0,-0.55,0])-h*0.10)
            big.append(np.concatenate([top-up*0.35+h*0.12,unit(h*0.4+np.array([0,-0.9,0])),h,[2.2,4,0.3]])); sky2.append(0.4)
        ribs=[]                                               # the stems of the fronds
        for q in range(nf): ribs.append(np.array([rows[5*q+j][:3] for j in range(5)]+[rows[5*q+4][:3]+rows[5*q+4][3:6]*seg*0.8]))
        nuts=[]; 
        for i in range(11): az=i*2.4+rng.normal(0,0.3); r=0.20+0.05*rng.random(); nuts.append((top+up*(-0.30-0.16*rng.random())+r*np.array([np.cos(az),0,np.sin(az)]),rng.uniform(0.095,0.125),rng.choice([0.35,0.6,0.85,1.0])))
        meshes=[]
        for (V,N,UV,X1,F),nn in zip(m,(12,7,0)):
            W=np.zeros(len(V)); sd={12:6,7:3,0:0}[nn]
            if sd:
                for q,R in enumerate(ribs):
                    k=len(R); tt=np.linspace(0,k-1,k*2-1 if sd==6 else k); C1=np.column_stack([np.interp(tt,np.arange(k),R[:,e]) for e in range(3)]); C1[1:-1]=0.25*C1[:-2]+0.5*C1[1:-1]+0.25*C1[2:]; dd=unit(np.gradient(C1,axis=0)); sde=unit(np.cross(dd,[0,1,0])+1e-6); upn=np.cross(sde,dd); an=np.arange(sd+1)/sd*2*np.pi; r1=0.030*(1-tt/(k-1))**1.2+0.0055; pv=(C1[:,None]+(np.cos(an)[None,:,None]*sde[:,None]+0.7*np.sin(an)[None,:,None]*upn[:,None])*r1[:,None,None]).reshape(-1,3); nv=unit((np.cos(an)[None,:,None]*sde[:,None]+np.sin(an)[None,:,None]*upn[:,None]).reshape(-1,3)); m2=sd+1; ix=np.array([[a*m2+b,(a+1)*m2+b,a*m2+b+1,(a+1)*m2+b,(a+1)*m2+b+1,a*m2+b+1] for a in range(len(tt)-1) for b in range(sd)]).reshape(-1,3)
                    F=np.vstack([F,ix+len(V)]); V=np.vstack([V,pv]); N=np.vstack([N,nv]); UV=np.vstack([UV,np.column_stack([np.tile(an/6.283*0.2,len(tt)),np.repeat(tt*0.4,m2)])]); X1=np.vstack([X1,np.column_stack([np.minimum(1,pv[:,1]/(H+2.4)),np.repeat(0.7*np.minimum(1,tt/(k-1)+0.1),m2),np.full(len(pv),rows[5*q+2][11]),np.full(len(pv),0.7)])]); W=np.concatenate([W,np.full(len(pv),0.72)])
            if nn:
                for c,r,w in nuts: v2,n2,uv2,f2=ball(c,r,nn,1.12); F=np.vstack([F,f2+len(V)]); V=np.vstack([V,v2]); N=np.vstack([N,n2]); UV=np.vstack([UV,uv2]); X1=np.vstack([X1,np.tile([min(1,c[1]/H),0.05,0.5,0.45],(len(v2),1))]); W=np.concatenate([W,np.full(len(v2),w)])
            meshes.append((V,N,UV,X1,F,W))
        TT=np.array(rows); T.write('palm'+('' if v==0 else str(v+1)),sh,tw,TT,np.array(sky),meshes,H+2.4,bark['name'],extra=dict(sheet='palm',**info),crown=[float(top[1]-0.2),float(np.hypot(top[0],top[2])+3.9),2.9],T2=np.array(big),sky2=np.array(sky2))
def bush():                                                   # low, broad, with thick shining leaves right down to the sand
    L=T.sprites('LeafSet022',sat=1.05,gain=0.95,tint=(0.95,1.0,0.72)); broadleaf('bush',8,L,T.bark('bark_bush','Bark003',0.6,(0.9,0.85,0.75)),1.45,1.15,0.10,0.045,dict(length=0.30,n=11,leaf=(0.075,0.115),angle=0.75,spread=0.35,bare=0.05),points=9000,sheet_px=1900,step=0.09,reach=0.9,kill=0.20,thick=0.011,gap=0.085,size=(0.24,0.36),variants=2,tip=0.0035,wander=0.2,lump=0.30,skirt=0.9,lowest=0.05,k=0.10,least=(0.004,0.008,0.014))
def jungle():                                                 # a big tree of the rain forest, seen from afar
    L=T.sprites('LeafSet022',sat=1.0,gain=0.62,tint=(0.85,1.0,0.65)); broadleaf('jungle',9,L,T.bark('bark_jungle','Bark007',1.2,(0.52,0.48,0.40)),15.0,6.6,4.5,0.40,dict(length=0.62,n=10,leaf=(0.12,0.17),angle=0.8,spread=0.35),points=16000,step=0.34,reach=3.6,kill=0.85,thick=0.034,gap=0.22,size=(0.75,1.15),variants=3,lump=0.36,sheet_px=1080)
# ---------- the hill
def hedge(): L=T.sprites('LeafSet024',sat=0.95,gain=0.80,tint=(0.92,1.0,0.72)); broadleaf('hedge',21,L,T.bark('bark_hedge','Bark002',0.7,(0.85,0.8,0.75)),2.5,1.45,0.12,0.05,dict(length=0.34,n=15,leaf=(0.045,0.070),angle=0.85,spread=0.35,bare=0.05),points=11000,sheet_px=1750,step=0.13,reach=1.2,kill=0.27,thick=0.013,gap=0.10,size=(0.30,0.46),variants=2,tip=0.0035,wander=0.2,lump=0.26,skirt=0.9,lowest=0.05,k=0.12,least=(0.005,0.010,0.018))
def beech(): L=T.sprites('LeafSet024',sat=0.95,gain=0.86,tint=(0.95,1.0,0.66)); broadleaf('beech',22,L,T.bark('bark_beech','Bark011',1.4,(0.72,0.72,0.70)),15.5,5.9,3.2,0.40,dict(length=0.58,n=14,leaf=(0.070,0.105),angle=0.85,spread=0.30),variants=2,gap=0.15,thick=0.030,size=(0.55,0.85),points=22000,kill=0.62,crown=lambda h: np.clip(np.sin(np.pi*np.clip(h,0,1)**0.72),0,1)**0.62)
def poplar(): L=T.sprites('LeafSet004',sat=0.85,gain=1.45,tint=(1.0,1.0,0.80)); broadleaf('poplar',23,L,T.bark('bark_poplar','Bark002',1.2,(0.8,0.78,0.72)),19.0,1.75,1.6,0.34,dict(length=0.50,n=12,leaf=(0.065,0.095),angle=0.7,spread=0.3),variants=2,gap=0.16,thick=0.026,size=(0.50,0.80),points=16000,kill=0.60,lift=0.55,crown=lambda h: np.clip(np.sin(np.pi*np.clip(h,0,1)**0.70),0,1)**0.7,lump=0.12)
# ---------- autumn by the lake
def maples():
    L=T.sprites('LeafSet028',turn=1,sat=1.05,gain=0.95)+T.sprites('LeafSet027',sat=1.0,gain=0.95); red=[l for l in L if (lambda c: c[0]>1.55*c[1])((l[0][...,:3]*l[0][...,3:]).sum((0,1)))]; gold=[l for l in L if (lambda c: c[0]<=1.75*c[1])((l[0][...,:3]*l[0][...,3:]).sum((0,1)))]+T.sprites('LeafSet021',sat=1.15,gain=1.1); print('red',len(red),'gold',len(gold)); B=T.bark('bark_maple','Bark002',1.3,(0.62,0.58,0.55)); tint=lambda S_,t: [(np.dstack([np.clip(c[...,:3]*np.array(t,np.float32),0,1),c[...,3]]),n) for c,n in S_]; tw=dict(length=0.54,n=11,leaf=(0.090,0.140),angle=0.9,spread=0.35)
    for name,S_,sd in (('maple_red',tint(red,(1.02,0.62,0.45)),31),('maple_orange',tint(red+gold[:6],(1.12,0.88,0.40)),32),('maple_gold',tint(gold,(1.12,0.98,0.45)),33)): broadleaf(name,sd,S_,B,11.5,4.9,2.4,0.34,tw,variants=2,gap=0.14,thick=0.028,size=(0.50,0.80),points=20000,kill=0.56,thru=1.0)
def birch(): L=T.sprites('LeafSet007',turn=1,sat=1.0,gain=1.0,tint=(1.0,0.92,0.45)); broadleaf('birch',34,L,T.bark('bark_birch','Bark009',0.9,(1.08,1.06,1.02)),13.5,2.9,3.4,0.17,dict(length=0.60,n=17,leaf=(0.045,0.070),angle=0.8,spread=0.4,stem=0.003),variants=3,gap=0.17,thick=0.018,size=(0.50,0.85),points=15000,kill=0.55,lift=0.35,droop=0.55,thru=1.0,flare=0.3,crown=lambda h: np.clip(np.sin(np.pi*np.clip(h,0,1)**0.8),0,1)**0.65,lump=0.3)
def needle_sheet(sh,px,kind,rng,col0,col1,length,width,nlen,stem,shoots,snow=0.0,dens=560,ang=0.95,hang=0.0):
    """a spray of a conifer: shoots set with needles; snow lies along the top of it"""
    w,h=int(width*px),int(length*px); C=np.zeros((h,w,3),np.float32); A=np.zeros((h,w),np.float32); Nm=np.zeros((h,w,3),np.float32); Nm[...,2]=1; Th=np.zeros((h,w),np.float32); foot=np.array([w/2,h-2.0]); ax=[]; bend=rng.normal(0,0.10)
    def axis(p0,a,l,b,r): t=np.linspace(0,1,20); an=a+b*t; d=np.stack([np.sin(an),-np.cos(an)],1)*(l*px/19); P=np.vstack([p0,p0+np.cumsum(d[:-1],0)]); ax.append((P,an,l,r)); return P
    P=axis(foot,0,length*0.94,bend,stem)
    for k in range(shoots):
        t=0.10+0.80*(k+0.5)/shoots; sd=1 if k%2 else -1; i=int(t*19); l=min(width*0.52,length*0.55)*(1-0.78*t)*rng.uniform(0.85,1.12)+0.03; a1=bend*t+sd*(0.92+rng.normal(0,0.07)); b1=-sd*rng.uniform(0.15,0.45); Q1=axis(P[i],a1,l,b1,stem*0.6)
        for m in range(int(l/0.055)): t2=0.18+0.72*(m+0.5)/max(1,int(l/0.055)); s2=1 if m%2 else -1; axis(Q1[int(t2*19)],a1+b1*t2+s2*rng.uniform(0.62,0.85),min(0.11,l*0.42)*(1-0.6*t2)*rng.uniform(0.8,1.2)+0.012,-s2*0.2,stem*0.35)
    for P,an,l,r in ax: cv2.polylines(A,[np.round(P*16).astype(np.int32)],False,1.0,max(1,int(r*px)),cv2.LINE_AA,4)
    C[:]=np.array([0.30,0.22,0.15]); segs=[]; col0=np.array(col0)**(1/2.2); col1=np.array(col1)**(1/2.2)
    for P,an,l,r in ax:
        for k in range(int(l*dens)):
            t=rng.random(); i=min(18,int(t*19)); p=P[i]+(P[i+1]-P[i])*(t*19-i); sd=rng.choice([-1,1]); a=an[i]+sd*(ang*rng.uniform(0.45,1.1)); q=nlen*rng.uniform(0.7,1.1)*px*(1-0.35*t); segs.append((p,p+np.array([np.sin(a),-np.cos(a)])*q,rng.random(),sd,a))
    rng.shuffle(segs)
    for k,(p,q,u,sd,a) in enumerate(segs):
        c=(np.array(col0)*(1-u)+np.array(col1)*u)*(0.55+0.45*k/len(segs)); th=max(1,int(round(0.0013*px))); p1,q1=tuple(np.round(p*16).astype(int)),tuple(np.round(q*16).astype(int)); cv2.line(C,p1,q1,[float(x) for x in c],th,cv2.LINE_AA,4); cv2.line(A,p1,q1,1.0,th,cv2.LINE_AA,4); cv2.line(Nm,p1,q1,[float(0.55*np.sin(a)),float(0.45*np.cos(a)),0.75],th,cv2.LINE_AA,4); cv2.line(Th,p1,q1,0.55,th,cv2.LINE_AA,4)
    if snow>0:
        s1=np.zeros((h,w),np.float32); 
        for P,an,l,r in ax:
            for i in range(0,20): 
                if rng.random()<snow*(1 if l>0.12 else 0.35): cv2.circle(s1,tuple(np.round(P[i]).astype(int)),int(px*(0.005+min(0.016,l*0.055)*rng.uniform(0.4,1.0))*(1.15-0.5*i/19)),1.0,-1,cv2.LINE_AA)
        s1=cv2.GaussianBlur(s1,(0,0),0.006*px); nzz=cv2.resize(rng.normal(0,1,(h//9+2,w//9+2)).astype(np.float32),(w,h),interpolation=cv2.INTER_CUBIC); m=np.clip((s1-0.34+0.07*nzz)/0.10,0,1); gx=cv2.Sobel(s1,cv2.CV_32F,1,0,ksize=5)*0.8; gy=cv2.Sobel(s1,cv2.CV_32F,0,1,ksize=5)*0.8; sn=T.unit(np.dstack([-gx,gy,np.ones_like(gx)])); C=C*(1-m[...,None])+np.array([0.80,0.85,0.92],np.float32)*(0.86+0.14*np.clip(s1,0,1))[...,None]*m[...,None]; A=np.maximum(A,m); Nm=Nm*(1-m[...,None])+sn*m[...,None]; Th=Th*(1-m)+0.35*m
    on=A>0.5; C=T.fill(C,on); return dict(rect=sh.put(np.dstack([C,np.clip(A,0,1)]),T.unit(Nm),Th),size=[width,length],leaves=[])
def conifer(name,seed,H,wide,twigs,bark,base=0.22,whorl=0.42,per=6,top_up=0.75,low_down=-0.42,gap=0.34,size=(0.62,0.98),bare=0.09,variants=3,power=0.85,tipup=0.30,sheet=None,hang=0.35,extra=None,k=0.12):
    for v in range(variants):
        rng=np.random.default_rng(seed*13+v*5); HH=H*(1+0.18*(v-1)*(variants>1)); W=wide*(1+0.10*(v-1)); s=T.Skel(); last=-1; n=int(HH/0.25)+1; wob=np.cumsum(rng.normal(0,0.012,(n,2)),0); R=[]; trunk=[]
        for i in range(n): u=i/(n-1); last=s.add([wob[i,0],u*HH,wob[i,1]],last); R.append(0.010+base*(1-u)**1.05); trunk.append(last)
        rows=[]; big=[]; y=bare*HH; q=0
        while y<HH*0.985:
            u=y/HH; m=per if u<0.9 else 4; a0=rng.uniform(0,6.28); i=int(u*(n-1))
            for b in range(m):
                l=(W*(1-u)**power+0.10)*rng.uniform(0.72,1.12); a=a0+b*2*np.pi/m+rng.normal(0,0.16); el=top_up*u**1.6+low_down*(1-u)+rng.normal(0,0.07); h=np.array([np.cos(a),0,np.sin(a)]); up=np.array([0,1.0,0]); p=np.array(s.P[trunk[i]])+np.array([0,rng.uniform(-0.1,0.1),0]); par=trunk[i]; ns=max(2,int(l/0.28)); st=l/ns; pts=[p.copy()]; ds=[]
                for j in range(ns): t=(j+1)/ns; e=el+tipup*t**2-0.10*np.sin(np.pi*t)*(1-u); d=h*np.cos(e)+up*np.sin(e); p=p+d*st; ds.append(d); par=s.add(p,par); R.append(max(0.0035,(0.006+0.010*l)*(1-t)**0.8)); pts.append(p.copy())
                pts=np.array(pts); c=0.0; L=ns*st; sidev=np.cross(up,h)
                big.append(np.concatenate([pts[0]+h*0.05,unit(pts[-1]-pts[0]),up,[L*1.06,1000,rng.random()]]))
                while c<L:
                    t=c/L; j=min(ns-1,int(t*ns)); pp=pts[j]+(pts[j+1]-pts[j])*(t*ns-j); d=ds[j]; sg=1 if rng.random()<0.5 else -1; reach=(1-0.55*t)
                    for sg in ((1,-1) if t<0.93 else (0,)): dirv=unit(d*(0.75+0.5*t)+sidev*sg*0.95*reach-up*hang*(1-u)*rng.uniform(0.3,1.0)+rng.normal(0,0.10,3)) if sg else d; f=unit(up+h*0.10+rng.normal(0,0.16,3)); f=unit(f-dirv*np.dot(f,dirv)); rows.append(np.concatenate([pp,dirv,f,[rng.uniform(*size)*(0.55+0.45*reach)*min(1,0.35+l/W),rng.integers(len(twigs)-1) if len(twigs)>1 else 0,rng.random()]]))
                    c+=gap*rng.uniform(0.7,1.2)
            y+=whorl*rng.uniform(0.75,1.2)*(1-0.35*u)
        rows.append(np.concatenate([np.array(s.P[trunk[-2]]),[0,1,0],[1,0,0],[0.6,0,0.5]])); rows=np.array(rows); r=np.array(R); kids=[[] for _ in s.P]; [kids[p].append(i) for i,p in enumerate(s.up) if p>=0]; sky,grid=T.light(rows,k=k); f=T.sky_at(grid,k); big=np.array(big); big[:,10]=len(twigs)-1; T.light
        cen=np.sqrt(big[:,0]**2+big[:,2]**2); sk2=np.clip(0.35+0.65*(big[:,1]/HH),0.3,1); m0=T.tubes(s,r,kids,0.006,lambda R_:12 if R_>0.08 else 5 if R_>0.015 else 3,bark=bark['size'],flare=0.35,height=HH,shade=f,seed=v); m1=T.tubes(s,r,kids,0.016,lambda R_:7 if R_>0.08 else 3,bark=bark['size'],thin=1.8,flare=0.35,height=HH,shade=f,seed=v); m2=T.tubes(s,r,kids,0.05,lambda R_:4,bark=bark['size'],thin=4,flare=0.35,height=HH,shade=f,seed=v)
        T.write(name+('' if v==0 else str(v+1)),sheet['sh'],twigs,rows,sky,[m0,m1,m2],HH,bark['name'],extra=dict(sheet=sheet['name'],leaves=[],fold=[0.10,0.10],**(extra or {})),crown=[HH*0.42,W,HH*0.55],T2=big,sky2=sk2)
def spruce(snow=0.0,name='spruce'):
    rng=np.random.default_rng(41); sh=T.Sheet(2048); px=1000; g0,g1=((0.022,0.050,0.024),(0.070,0.120,0.048)) if not snow else ((0.018,0.042,0.026),(0.050,0.088,0.045)); tw=[needle_sheet(sh,px,0,rng,g0,g1,0.80,0.66,0.021,0.006,20,snow=snow) for _ in range(3)]; tw.append(needle_sheet(sh,520,0,rng,g0,g1,2.0,1.60,0.034,0.012,34,snow=snow,dens=330)); T.save_sheet(sh,name); conifer(name,41,17.0,3.1,tw,T.bark('bark_spruce','Bark014',0.9,(0.75,0.68,0.62)),sheet=dict(sh=sh,name=name))
def spruce_snow(): spruce(0.80,'spruce_snow')
def pine():                                                   # a red pine of the north, flat crowned
    rng=np.random.default_rng(44); sh=T.Sheet(2048); L=[]
    for i in range(4):
        q=300; C=np.zeros((q,q,3),np.float32); A=np.zeros((q,q),np.float32); C[:]=(0.24,0.32,0.20)
        for j in range(210): a=rng.normal(0,0.78); l=rng.uniform(0.55,0.97)*q; p=(q/2,q-6); e=(q/2+l*np.sin(a),q-6-l*np.cos(a)); u=rng.random(); c=[float(x) for x in (np.array((0.030,0.062,0.026))*(1-u)+np.array((0.095,0.150,0.055))*u)**(1/2.2)]; cv2.line(C,(int(p[0]*16),int(p[1]*16)),(int(e[0]*16),int(e[1]*16)),c,2,cv2.LINE_AA,4); cv2.line(A,(int(p[0]*16),int(p[1]*16)),(int(e[0]*16),int(e[1]*16)),1.0,2,cv2.LINE_AA,4)
        yy,xx=np.mgrid[0:q,0:q]; N=T.unit(np.dstack([(xx-q/2)/q*1.2,(q/2-yy)/q*0.8,np.ones((q,q))])).astype(np.float32); L.append((np.dstack([T.fill(C,A>0.5),A]),N))
    return L
def garden_pine():
    L=pine(); pads=[(0.9,1.9,0.2,1.25,0.42),(-1.3,2.7,0.4,1.35,0.45),(0.5,3.5,-0.6,1.25,0.45),(-0.5,4.3,0.3,1.10,0.45),(1.5,2.9,-1.0,0.95,0.36),(0.2,5.0,0.0,0.75,0.42),(-1.9,1.9,-0.7,0.90,0.34)]; way=lambda u: np.array([0.55*np.sin(u*4.4)*u+0.10*u,0.30*np.sin(u*3.1+1)*u]); broadleaf('garden_pine',45,L,T.bark('bark_pine','Bark004',0.8,(0.80,0.70,0.62)),5.4,2.6,3.9,0.19,dict(length=0.34,n=9,leaf=(0.13,0.18),angle=0.75,spread=0.4,bare=0.3,shoots=4),pads=pads,trunkway=way,points=26000,step=0.13,reach=2.2,kill=0.22,thick=0.012,gap=0.10,size=(0.26,0.40),variants=1,tip=0.0045,thru=0.5,lift=0.10,rise=0.8,out=0.1,sheet_px=1500,least=(0.007,0.018,0.04))
def cherry():
    import flowers as FL; rng=np.random.default_rng(6); L=[]
    for i in range(6):
        b=FL.Bloom(); t=rng.uniform(0,6.28); g=rng.uniform(0.94,1.03); c0,c1=np.array((0.80,0.34,0.44))*g,np.array((0.93,0.77,0.81))*g
        for j in range(5): b.petal(t+(j+rng.normal(0,0.05))*2*np.pi/5,0.02,rng.uniform(0.84,0.97),0.36,c0,c1,notch=0.13,tip=1.75,cup=0.8,vein=0.05,seed=i*5+j)
        for j in range(13): a=rng.uniform(0,6.28); r=rng.uniform(0.18,0.36); q=np.hypot(FL.X-r*np.cos(a),FL.Y-r*np.sin(a))/0.030; b.over(np.array((0.86,0.62,0.20)),FL.ss(1,0.6,q),b.n)
        b.disc(0.07,(0.62,0.20,0.26),(0.70,0.25,0.32)); c,n=b.out(); c[...,:3]=c[...,:3]; L.append((c.astype(np.float32),n.astype(np.float32)))
    leaf=T.sprites('LeafSet015',sat=1.0,gain=1.0,tint=(1.0,0.72,0.55))[:2]; broadleaf('cherry',46,L*3+leaf[:1],T.bark('bark_cherry','Bark006',0.9,(0.55,0.46,0.44)),6.6,5.0,1.5,0.27,dict(length=0.42,n=17,leaf=(0.045,0.062),angle=0.9,spread=0.6,stem=0.0045,stalk=(0.16,0.10,0.09),dark=0.80,pitch=0.45,bare=0.04,shoots=7),variants=2,gap=0.090,thick=0.030,size=(0.36,0.58),points=24000,kill=0.42,step=0.18,reach=2.2,lift=0.02,wander=0.18,droop=0.15,thru=1.0,crown=lambda h: np.clip(np.sin(np.pi*np.clip(h,0,1)**0.95),0,1)**0.55*1.0,lump=0.34,skirt=0.05,sheet_px=1500)
def momiji():                                                 # a Japanese maple, low and layered
    L=T.sprites('LeafSet025',sat=0.2,gain=1.22,tint=(1.00,0.20,0.13)); L=[l for l in L if l[0].shape[0]>120]; broadleaf('momiji',47,L,T.bark('bark_momiji','Bark011',0.9,(0.62,0.60,0.56)),3.9,2.9,0.9,0.10,dict(length=0.40,n=11,leaf=(0.060,0.085),angle=0.9,spread=0.4),variants=2,gap=0.10,thick=0.016,size=(0.34,0.54),points=17000,kill=0.32,step=0.14,reach=1.7,lift=0.0,thru=1.1,rise=0.65,tip=0.004,crown=lambda h: np.clip(np.sin(np.pi*np.clip(h,0,1)**0.85),0,1)**0.6,least=(0.006,0.016,0.035),sheet_px=1450)
def bamboo():
    L=T.sprites('LeafSet013',sat=1.05,gain=1.15,tint=(0.90,1.0,0.55)); L=sorted(L,key=lambda l: float((l[0][...,:3].mean(-1)[l[0][...,3]>0.9]).std()))[:3]; rng=np.random.default_rng(48); sh=T.Sheet(2048); tw=[T.twig(sh,L,rng,1500,0.46,8,(0.11,0.17),0.55,0.25,width=0.44,stalk=(0.40,0.42,0.16),stem=0.0025,shoots=5,curl=0.2,thru=1.0,sangle=0.6) for _ in range(4)]; row=leafrow(sh,L[:6],min(260,2048-sh.y-sh.h-2)); T.save_sheet(sh,'bamboo'); info=dict(leaves=[dict(rect=[round(q/2048,5) for q in r['rect']],aspect=round(r['aspect'],4)) for r in row],hang=0.25)
    from PIL import Image
    for q,sub in ((1024,'max/'),(512,'')):
        for a,b in (('color','c'),('normal','n')): im=Image.open(f'{T.OUT}/../../textures/lab/bamboo_{a}.webp').convert('RGB').rotate(90,expand=True).resize((q,q),Image.LANCZOS); im=Image.fromarray(np.clip(np.asarray(im).astype(np.float32)*(np.array([0.62,0.86,0.40]) if b=='c' else 1),0,255).astype(np.uint8)); im.save(f'{T.OUT}/{sub}bark_bamboo_{b}.webp',quality=86)
    for v in range(2):
        rng=np.random.default_rng(480+v); s=T.Skel(); R=[]; rows=[]; H=9.5
        for c in range(9):
            a=rng.uniform(0,6.28); r=1.25*np.sqrt(rng.random()); p0=np.array([r*np.cos(a),0,r*np.sin(a)]); Hc=H*rng.uniform(0.72,1.0); la=rng.uniform(0,6.28); ln=rng.uniform(0.5,1.5); rad=rng.uniform(0.028,0.045); n=int(Hc/0.30)+1; last=-1; first=True
            for i in range(n):
                u=i/(n-1); p=p0+np.array([np.cos(la)*ln*u**3.2,Hc*(u-0.06*u**4),np.sin(la)*ln*u**3.2]); last=s.add(p,last); R.append(rad*(1-0.72*u)+0.002)
                if u>0.30:
                    for q in range(rng.integers(2,4)): b=rng.uniform(0,6.28); d=unit(np.array([np.cos(b),0.55-0.9*u,np.sin(b)])); f=unit(np.array([0,1.0,0])+rng.normal(0,0.25,3)); f=unit(f-d*np.dot(f,d)); rows.append(np.concatenate([p+d*0.05,d,f,[rng.uniform(0.42,0.70),rng.integers(4),rng.random()]]))
        rows=np.array(rows); r=np.array(R); kids=[[] for _ in s.P]; [kids[p].append(i) for i,p in enumerate(s.up) if p>=0]; sky,grid=T.light(rows,k=0.10); f=T.sky_at(grid,0.10); ms=[]
        for q,th in ((9,1.0),(5,2.0),(3,5.0)):                # every culm is a strand of its own
            parts=[]; st=[i for i,p in enumerate(s.up) if p<0]+[len(s.P)]
            for a,b in zip(st,st[1:]): t=T.Skel(); t.P=s.P[a:b]; t.up=[-1]+list(range(b-a-1)); parts.append(T.tubes(t,r[a:b],[[i+1] if i+1<b-a else [] for i in range(b-a)],0.001,lambda R_,q=q:q,bark=0.45,thin=th,height=H,shade=f,seed=a))
            o=0; Fs=[]; 
            for m in parts: Fs.append(m[4]+o); o+=len(m[0])
            ms.append((np.vstack([m[0] for m in parts]),np.vstack([m[1] for m in parts]),np.vstack([m[2] for m in parts]),np.vstack([m[3] for m in parts]),np.vstack(Fs)))
        T.write('bamboo'+('' if v==0 else '2'),sh,tw,rows,sky,ms,H,'bark_bamboo',extra=dict(sheet='bamboo',**info))
# ---------- the desert
def juniper(): L=T.scale_sprigs(6); broadleaf('juniper',51,L,T.bark('bark_juniper','Bark002',0.8,(1.05,0.85,0.70)),3.6,2.0,0.6,0.17,dict(length=0.30,n=14,leaf=(0.075,0.125),angle=0.62,spread=0.45,shoots=8),variants=3,gap=0.085,thick=0.014,size=(0.24,0.40),points=15000,kill=0.24,step=0.12,reach=1.5,wander=0.22,thru=0.25,lump=0.40,skirt=0.6,sheet_px=1700,least=(0.006,0.018,0.04))
def sage(): L=T.sprites('LeafSet002',sat=0.38,gain=1.10,tint=(1.0,1.0,0.86)); broadleaf('sage',52,L,T.bark('bark_sage','Bark002',0.4,(0.95,0.85,0.75)),0.82,0.62,0.05,0.020,dict(length=0.17,n=8,leaf=(0.035,0.055),angle=0.6,spread=0.35,shoots=5),variants=2,gap=0.045,thick=0.008,size=(0.12,0.21),points=9000,kill=0.105,step=0.05,reach=0.6,tip=0.0022,thru=0.4,lump=0.25,skirt=0.9,lowest=0.02,sheet_px=2300,least=(0.0028,0.006,0.010),k=0.08)
def azalea():                                                 # clipped round, and so full of flowers that the leaves hardly show
    import flowers as FL; rng=np.random.default_rng(9)
    for name,c0,c1,seed in (('azalea',(0.60,0.055,0.27),(0.86,0.22,0.47),53),('azalea_pale',(0.86,0.48,0.62),(0.95,0.84,0.88),54)):
        L=[]
        for i in range(5):
            b=FL.Bloom(); t=rng.uniform(0,6.28); g=rng.uniform(0.92,1.05); a0,a1=np.array(c0)*g,np.clip(np.array(c1)*g,0,0.98)
            for j in range(5): b.petal(t+(j+rng.normal(0,0.05))*2*np.pi/5,0.02,rng.uniform(0.86,0.98),0.34,a0,a1,notch=0.03,tip=1.35,cup=1.0,vein=0.10,seed=i*5+j)
            for j in range(9): a=t+rng.uniform(-0.5,0.5); r=rng.uniform(0.25,0.62); q=np.hypot(FL.X-r*np.cos(a),FL.Y-r*np.sin(a))/0.024; b.over(np.array(c0)*0.72,FL.ss(1,0.6,q),b.n)
            b.disc(0.05,np.array(c0)*0.8,np.array(c0)); c,n=b.out(); L.append((c.astype(np.float32),n.astype(np.float32)))
        leaf=T.sprites('LeafSet002',sat=1.0,gain=0.82,tint=(0.88,1.0,0.68))[:2]
        broadleaf(name,seed,L+L[:3]+leaf,T.bark('bark_azalea','Bark003',0.4,(0.8,0.75,0.7)),0.95,0.95,0.05,0.022,dict(length=0.17,n=15,leaf=(0.040,0.056),angle=0.8,spread=0.55,shoots=6),variants=2,gap=0.040,thick=0.008,size=(0.12,0.19),points=14000,kill=0.10,step=0.05,reach=0.6,tip=0.0022,lump=0.06,skirt=1.0,lowest=0.02,sheet_px=2300,least=(0.0028,0.006,0.010),k=0.10,crown=lambda h: np.sqrt(np.clip(1-h**2.4,0,1)))
ALL=dict(oak=oak,palm=palm,bush=bush,jungle=jungle,hedge=hedge,beech=beech,poplar=poplar,maples=maples,birch=birch,spruce=spruce,spruce_snow=spruce_snow,garden_pine=garden_pine,cherry=cherry,momiji=momiji,bamboo=bamboo,juniper=juniper,sage=sage,azalea=azalea)
if __name__=='__main__':
    import traceback
    for n in sys.argv[1:] or list(ALL):
        try: ALL[n]()
        except Exception: print('FAILED',n); traceback.print_exc()
