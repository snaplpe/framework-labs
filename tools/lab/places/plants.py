# What grows in the places, one function each.      python3 tools/lab/places/plants.py [name ...]
import sys, os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import numpy as np, cv2, tree as T
from tree import unit
def leafrow(sheet,L,high,pick=None):                          # the single leaves, in a row, for trees close by
    out=[]
    for i,(c,n) in enumerate(L):
        k=high/c.shape[0]; a=cv2.resize(c,(int(c.shape[1]*k),high),interpolation=cv2.INTER_AREA); b=cv2.resize(n,(a.shape[1],high),interpolation=cv2.INTER_AREA); out.append(dict(rect=sheet.put(a,b,a[...,3]*0.8),aspect=a.shape[1]/a.shape[0]))
    return out
def broadleaf(name,seed,L,bark,height,wide,fork,base,twigargs,crown=None,points=15000,sheet_px=1250,step=0.24,thick=0.022,gap=0.17,size=(0.42,0.66),lift=0.05,wander=0.12,keep=0.6,lean=0.0,sides=None,kill=0.62,reach=2.7,droop=0.0,out=0.55,rise=0.35,variants=1,thru=0.8,tip=0.0065,flare=0.75,lump=0.22,lowest=0.0,k=0.16,skirt=0.30,least=(0.011,0.034,0.085)):
    rng=np.random.default_rng(seed); sh=T.Sheet(2048); tw=[T.twig(sh,L,rng,sheet_px,thru=thru,**{**twigargs,**({} if v%2==0 else twigargs.get('alt',{}))}) if 'alt' not in twigargs else T.twig(sh,L,rng,sheet_px,thru=thru,**{q:w for q,w in twigargs.items() if q!='alt'}) for v in range(4)]; row=leafrow(sh,L[:9],min(232,2048-sh.y-sh.h-2)); T.save_sheet(sh,name); info=dict(leaves=[dict(rect=[round(q/2048,5) for q in r['rect']],aspect=round(r['aspect'],4)) for r in row])
    for v in range(variants):
        rng=np.random.default_rng(seed*31+v*7+1); H=height*(1+0.10*(rng.random()-0.5)*(v>0)); W=wide*(1+0.14*(rng.random()-0.5)*(v>0)); f1=rng.uniform(0,6.28,9); c0=fork+(H-fork)*0.46
        def inside(P):
            x,y,z=P[:,0]-lean*(P[:,1]/H)**1.5*H,P[:,1],P[:,2]; a=np.arctan2(z,x); r=np.hypot(x,z)/W; h=(y-fork*(1-skirt))/(H-fork*(1-skirt)); g=(crown or (lambda q: np.sqrt(np.clip(1-((q-0.42)/0.58)**2,0,1))*np.where(q<0.42,0.55+0.45*np.sqrt(np.clip(q/0.42,0,1)),1)))(h); l=1+lump*(np.sin(2*a+f1[0]+3*h)*0.5+np.sin(3*a+f1[1]-5*h)*0.45+np.sin(5*a+f1[2]+7*h)*0.35+0.4*np.sin(9*h+f1[3]+a)); return (h>0)&(h<1)&(r<g*l)&(r>g*l*0.12*(h<0.7))
        P=np.column_stack([rng.uniform(-W*1.4,W*1.4,points),rng.uniform(0,H,points),rng.uniform(-W*1.4,W*1.4,points)]); n=max(3,int(fork/step)+1); y=np.linspace(0,fork,n); wob=np.cumsum(rng.normal(0,0.035,(n,2)),0)*np.linspace(0,1,n)[:,None]; trunk=[np.array([wob[i,0]+lean*(y[i]/H)**1.5*H,y[i],wob[i,1]]) for i in range(n)]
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
ALL=dict(oak=oak,palm=palm,bush=bush,jungle=jungle)
if __name__=='__main__':
    for n in sys.argv[1:] or list(ALL): ALL[n]()
