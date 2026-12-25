# What grows in the places, one function each.      python3 tools/lab/places/plants.py [name ...]
import sys, os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import numpy as np, cv2, tree as T
from tree import unit
def leafrow(sheet,L,high,pick=None):                          # the single leaves, in a row, for trees close by
    out=[]
    for i,(c,n) in enumerate(L):
        k=high/c.shape[0]; a=cv2.resize(c,(int(c.shape[1]*k),high),interpolation=cv2.INTER_AREA); b=cv2.resize(n,(a.shape[1],high),interpolation=cv2.INTER_AREA); out.append(dict(rect=sheet.put(a,b,a[...,3]*0.8),aspect=a.shape[1]/a.shape[0]))
    return out
def broadleaf(name,seed,L,bark,height,wide,fork,base,twigargs,crown=None,points=15000,sheet_px=1250,step=0.24,thick=0.022,gap=0.17,size=(0.42,0.66),lift=0.05,wander=0.12,keep=0.6,lean=0.0,sides=None,kill=0.62,reach=2.7,droop=0.0,out=0.55,rise=0.35,variants=1,thru=0.8,tip=0.0065,flare=0.75,lump=0.22,lowest=0.0,k=0.16,skirt=0.30):
    rng=np.random.default_rng(seed); sh=T.Sheet(2048); tw=[T.twig(sh,L,rng,sheet_px,thru=thru,**{**twigargs,**({} if v%2==0 else twigargs.get('alt',{}))}) if 'alt' not in twigargs else T.twig(sh,L,rng,sheet_px,thru=thru,**{q:w for q,w in twigargs.items() if q!='alt'}) for v in range(4)]; row=leafrow(sh,L[:9],min(232,2048-sh.y-sh.h-2)); T.save_sheet(sh,name); info=dict(leaves=[dict(rect=[round(q/2048,5) for q in r['rect']],aspect=round(r['aspect'],4)) for r in row])
    for v in range(variants):
        rng=np.random.default_rng(seed*31+v*7+1); H=height*(1+0.10*(rng.random()-0.5)*(v>0)); W=wide*(1+0.14*(rng.random()-0.5)*(v>0)); f1=rng.uniform(0,6.28,9); c0=fork+(H-fork)*0.46
        def inside(P):
            x,y,z=P[:,0]-lean*(P[:,1]/H)**1.5*H,P[:,1],P[:,2]; a=np.arctan2(z,x); r=np.hypot(x,z)/W; h=(y-fork*(1-skirt))/(H-fork*(1-skirt)); g=(crown or (lambda q: np.sqrt(np.clip(1-((q-0.42)/0.58)**2,0,1))*np.where(q<0.42,0.55+0.45*np.sqrt(np.clip(q/0.42,0,1)),1)))(h); l=1+lump*(np.sin(2*a+f1[0]+3*h)*0.5+np.sin(3*a+f1[1]-5*h)*0.45+np.sin(5*a+f1[2]+7*h)*0.35+0.4*np.sin(9*h+f1[3]+a)); return (h>0)&(h<1)&(r<g*l)&(r>g*l*0.12*(h<0.7))
        P=np.column_stack([rng.uniform(-W*1.4,W*1.4,points),rng.uniform(0,H,points),rng.uniform(-W*1.4,W*1.4,points)]); n=max(3,int(fork/step)+1); y=np.linspace(0,fork,n); wob=np.cumsum(rng.normal(0,0.035,(n,2)),0)*np.linspace(0,1,n)[:,None]; trunk=[np.array([wob[i,0]+lean*(y[i]/H)**1.5*H,y[i],wob[i,1]]) for i in range(n)]
        s=T.colonize(rng,inside,P,trunk,step=step,reach=reach,kill=kill,lift=lift,keep=keep,wander=wander); r,kids=T.thicken(s,tip=tip,base=base); tws=T.twigs_on(s,r,kids,rng,thick,gap,size,4,droop=droop,out=out,rise=rise,least_y=lowest); sky,grid=T.light(tws,k=k); f=T.sky_at(grid,k); sd=sides or (lambda R: 16 if R>0.2 else 10 if R>0.08 else 6 if R>0.03 else 4)
        m0=T.tubes(s,r,kids,0.011,sd,bark=bark['size'],flare=flare,height=H,shade=f,seed=seed); m1=T.tubes(s,r,kids,0.034,lambda R:max(3,sd(R)//2),bark=bark['size'],thin=1.8,flare=flare,height=H,shade=f,seed=seed); m2=T.tubes(s,r,kids,0.085,lambda R:5 if R>0.15 else 3,bark=bark['size'],thin=3.2,flare=flare,height=H,shade=f,seed=seed)
        T.write(name+('' if v==0 else str(v+1)),sh,tw,tws,sky,[m0,m1,m2],H,bark['name'],extra=dict(sheet=name,**info))
def oak(): L=T.sprites('LeafSet016',sat=0.90,gain=0.72,tint=(0.88,0.98,0.70)); broadleaf('oak',3,L,T.bark('bark_oak','Bark001',1.3,(0.80,0.76,0.70)),11.5,5.9,2.3,0.42,dict(length=0.56,n=11,leaf=(0.080,0.130),angle=0.85,spread=0.30),variants=2,gap=0.125,thick=0.030,size=(0.50,0.80),points=22000,kill=0.55)
ALL=dict(oak=oak)
if __name__=='__main__':
    for n in sys.argv[1:] or list(ALL): ALL[n]()
