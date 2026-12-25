# Trees, grown and not modelled: a crown is filled with points that want light, and branches grow towards them (Runions, Lane and Prusinkiewicz 2007, "Modeling Trees with a Space
# Colonization Algorithm"); firs grow whorl by whorl. Leaves are scans (ambientCG, CC0), put together into twigs, and the twigs onto the branches.
#   public/places/plants/<name>.json, .bin.gz (branches, twigs), <name>_c.webp (colour, alpha), <name>_n.webp (normal x, y; how much light shines through)
import sys, os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import json, gzip, numpy as np, cv2
from scipy.spatial import cKDTree
from PIL import Image
A='/home/claude/assets'; OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../../public/places/plants'); os.makedirs(OUT+'/max',exist_ok=True)
unit=lambda v: v/np.maximum(np.linalg.norm(v,axis=-1,keepdims=True),1e-9)

# ---------- leaves and twigs ----------
def sprites(name,want=None,sat=1.0,gain=1.0,tint=(1,1,1),least=1200,turn=0,keep=None):
    """every leaf of a scanned sheet, cut out and stood upright (stalk down): list of (rgba float, normal float). turn: quarter turns to the left that stand it up (sheets whose leaves lie: 1 when the stalk is left); keep: a test on its (height, width)"""
    f=lambda k: cv2.imread(f'{A}/leaf/{name}_2K-JPG_{k}.jpg',cv2.IMREAD_COLOR); C=f('Color')[...,::-1].astype(np.float32)/255; O=f('Opacity')[...,0].astype(np.float32)/255; N=f('NormalGL')[...,::-1].astype(np.float32)/127.5-1
    m=(O>0.5).astype(np.uint8); m=cv2.morphologyEx(m,cv2.MORPH_OPEN,np.ones((3,3),np.uint8)); k,lab,st,ce=cv2.connectedComponentsWithStats(m,8); out=[]
    g=C.mean(-1,keepdims=True); C=np.clip((g+(C-g)*sat)*gain*np.array(tint,np.float32),0,1)
    for i in range(1,k):
        x,y,w,h,a=st[i]
        if a<least: continue
        p=4; x0,y0,x1,y1=max(0,x-p),max(0,y-p),min(m.shape[1],x+w+p),min(m.shape[0],y+h+p); on=(lab[y0:y1,x0:x1]==i).astype(np.float32); al=np.clip((cv2.GaussianBlur(O[y0:y1,x0:x1]*cv2.dilate(on,np.ones((3,3))),(0,0),1.2)-0.55)/0.40,0,1); c=C[y0:y1,x0:x1].copy(); n=N[y0:y1,x0:x1].copy()
        c=fill(c,cv2.erode((al>0.9).astype(np.uint8),np.ones((3,3)))>0); c=np.dstack([c,al])
        for _ in range(turn%4): c=np.rot90(c).copy(); n=np.rot90(n).copy(); n=np.dstack([-n[...,1],n[...,0],n[...,2]])
        if keep is None or keep(c.shape[0],c.shape[1]): out.append((c,n))
    return [out[i] for i in want] if want is not None else out
def fill(c,on):                                               # carry the colour of a leaf out over its edge, or the background shows as a rim
    on=on.astype(np.float32); acc=c*on[...,None]; w=on.copy(); a2,w2=acc.copy(),w.copy()
    for s in (1.5,4,12,40): b=cv2.GaussianBlur(acc,(0,0),s); v=cv2.GaussianBlur(w,(0,0),s); miss=(w2<0.5)&(v>1e-3); a2[miss]=(b/np.maximum(v,1e-6)[...,None])[miss]; w2[miss]=1
    return np.where(on[...,None]>0.5,c,np.where(w2[...,None]>0.5,a2,c[on>0.5].mean(0) if on.any() else c))
def scale_sprigs(n=6,H=760,seed=3,old=(0.40,0.45,0.29),young=(0.60,0.63,0.41),berry=(0.42,0.47,0.55)):
    """sprays of juniper: cords of tiny scales that fork again and again. Made, not scanned."""
    rng=np.random.default_rng(seed); out=[]
    for k in range(n):
        W=int(H*1.2); c=np.zeros((H,W,3),np.float32); a=np.zeros((H,W),np.float32); z=np.zeros((H,W),np.float32); ber=[]
        def cord(x,y,an,ln,w,lv):
            m=int(ln/2.6); bend=rng.normal(0,0.010); nxt=rng.uniform(8,16); side=rng.choice([-1,1])
            for i in range(m):
                t=i/m; an+=bend+rng.normal(0,0.012); x+=np.sin(an)*2.6; y-=np.cos(an)*2.6; r=max(1.6,w*(1-0.45*t)); young_=np.clip(t*0.55+0.22*(lv>0)+0.18*(lv>1)+rng.normal(0,0.10),0,1); q=np.array(old)*(1-young_)+np.array(young)*young_; q=q*(0.86+0.28*((i//2)%2)); p=(int(x*8),int(y*8)); cv2.circle(c,p,int((r+0.6)*8),tuple(float(v) for v in q),-1,cv2.LINE_AA,3); cv2.circle(a,p,int((r+0.6)*8),1.0,-1,cv2.LINE_AA,3); cv2.circle(z,p,int(r*0.62*8),float(0.5+0.5*rng.random()*0.4+0.1*lv),-1,cv2.LINE_AA,3)
                nxt-=1
                if nxt<=0 and lv<3 and t<0.92: cord(x,y,an+side*rng.uniform(0.55,0.95),ln*(1-t*0.75)*rng.uniform(0.30,0.50)*(1.0 if lv==0 else 0.85),r*0.88,lv+1); side=-side; nxt=rng.uniform(4,9)*(1+0.3*lv)
                if rng.random()<0.0010*(lv>0): ber.append((x+rng.normal(0,6),y+rng.normal(0,6)))
        cord(W/2,H-4,rng.normal(0,0.05),H*0.84,6.0,0)
        for x,y in ber: r=rng.uniform(8,11); cv2.circle(c,(int(x),int(y)),int(r),tuple(float(v*0.9) for v in berry),-1,cv2.LINE_AA); cv2.circle(c,(int(x-2),int(y-2)),int(r*0.6),tuple(float(v*1.15) for v in berry),-1,cv2.LINE_AA); cv2.circle(a,(int(x),int(y)),int(r),1.0,-1,cv2.LINE_AA); cv2.circle(z,(int(x),int(y)),int(r*0.6),1.2,-1,cv2.LINE_AA)
        h=cv2.GaussianBlur(z,(0,0),1.6)*3.2; gy,gx=np.gradient(h); nn=np.dstack([-gx,gy,np.ones_like(gx)]); nn/=np.linalg.norm(nn,axis=-1,keepdims=True); al=np.clip(a,0,1); c=fill(c,al>0.9); ys,xs=np.where(al>0.4); x0,x1,y0=max(0,xs.min()-4),min(W,xs.max()+5),max(0,ys.min()-4); sl=(slice(y0,H),slice(x0,x1)); out.append((np.dstack([c,al])[sl].astype(np.float32).copy(),nn[sl].astype(np.float32).copy()))
    return out
class Sheet:
    """an atlas: things are pasted into it and remembered by their rectangle"""
    def __init__(s,size=2048): s.S=size; s.c=np.zeros((size,size,4),np.float32); s.n=np.zeros((size,size,3),np.float32); s.n[...,2]=1; s.t=np.zeros((size,size),np.float32); s.x=s.y=s.h=0; s.r=[]
    def room(s,w,h):
        if s.x+w>s.S: s.x=0; s.y+=s.h; s.h=0
        assert s.y+h<=s.S,('atlas full',s.y,h); r=(s.x,s.y,w,h); s.x+=w; s.h=max(s.h,h); s.r.append(r); return r
    def put(s,c,n,t):
        h,w=c.shape[:2]; r=s.room(w,h); x,y=r[:2]; s.c[y:y+h,x:x+w]=c; s.n[y:y+h,x:x+w]=n; s.t[y:y+h,x:x+w]=t; return r
def spin(im,ang,sc,size,at,interp=cv2.INTER_AREA):            # a sprite turned about the foot of its stalk (bottom middle) and set down at `at`
    h,w=im.shape[:2]; c,s=np.cos(ang)*sc,np.sin(ang)*sc; M=np.array([[c,-s,at[0]-c*w/2+s*h],[s,c,at[1]-s*w/2-c*h]],np.float32); return cv2.warpAffine(im,M,(size[0],size[1]),flags=cv2.INTER_LINEAR if sc>0.6 else cv2.INTER_AREA,borderMode=cv2.BORDER_CONSTANT,borderValue=0)
def small(im,k): return cv2.resize(im,(max(1,int(im.shape[1]*k)),max(1,int(im.shape[0]*k))),interpolation=cv2.INTER_AREA)
def twig(sheet,leaves,rng,px,length,n,leaf,angle,spread,stalk=(0.23,0.17,0.10),pairs=False,thru=0.8,width=None,curl=0.35,shoots=6,sangle=0.75,slen=0.62,bare=0.10,stem=0.0045,dark=0.62,pitch=0.38,along=None,ends=True,taper=0.0,wave=1.0):
    """A spray: a stem with side shoots, and leaves along all of them, the furthest laid first, into one picture. px: pixels per metre; leaf: (shortest, longest) in metres; n: leaves on the main stem.
    Returns its rectangle, its size, and every leaf by itself (for the finest trees)"""
    W=width or length*1.12; w,h=int(W*px),int((length*1.06+leaf[1]*1.05)*px); C=np.zeros((h,w,4),np.float32); N=np.zeros((h,w,3),np.float32); N[...,2]=1; Th=np.zeros((h,w),np.float32); L=[]; foot=np.array([w/2,h-1.0]); axes=[]
    def axis(p0,a,l,b,m,r): t=np.linspace(0,1,24); an=a+b*t; d=np.stack([np.sin(an),-np.cos(an)],1)*(l*px/23); axes.append((np.vstack([p0,p0+np.cumsum(d[:-1],0)]),a,b,m,r))
    axis(foot,rng.uniform(-0.05,0.05)*wave,length,rng.uniform(-0.16,0.16)*wave,n,stem)
    for k in range(shoots):
        t=bare+(0.86-bare)*(k+0.35+0.3*rng.random())/shoots; sd=1 if k%2 else -1; P,a0,b0=axes[0][:3]; i=t*23; j=int(i); p=P[j]+(P[min(23,j+1)]-P[j])*(i-j); l=length*slen*(1-0.62*t)*rng.uniform(0.85,1.15); axis(p,a0+b0*t+sd*(sangle+rng.normal(0,0.10))*(1-0.25*t),l,-sd*rng.uniform(0.05,0.45),max(2,int(n*l/length+0.5)),stem*0.62)
    lay=np.zeros((h,w),np.float32); [cv2.polylines(lay,[np.round(P*16).astype(np.int32)],False,1.0,max(1,int(r*px)),cv2.LINE_AA,4) for P,_,_,_,r in axes]; C[...,:3]=np.array(stalk,np.float32)*lay[...,None]; C[...,3]=lay; Th+=lay*0.05; order=[]
    for ax,(P,a0,b0,m,r) in enumerate(axes):
        for i in range(m):
            t=(bare if ax==0 else 0.12)+(0.95-(bare if ax==0 else 0.12))*(i+rng.uniform(0.2,0.8))/m
            for sd in ((-1,1) if pairs else ((1 if i%2 else -1),)): order.append((ax,t,sd,rng.random()))
        if ends: order.append((ax,1.0,0,rng.uniform(0.4,1)))
    order.sort(key=lambda o:o[3]); m=len(order)
    for q0,(ax,t,sd,_) in enumerate(order):
        P,a0,b0=axes[ax][:3]; j=min(22,int(t*23)); p=P[j]+(P[j+1]-P[j])*(t*23-j); i=int(rng.integers(len(leaves))); c,nm=leaves[i]; k0,k1=along(t) if along else (1,1); size=rng.uniform(*leaf)*k0; a=a0+b0*t+(sd*(angle+rng.normal(0,spread))*(k1 if along else 1-0.35*t) if sd else rng.normal(0,0.18)); fore=1-pitch*rng.random()**1.4; q=size*px/c.shape[0]
        k=min(1.0,q*1.5); src=small(c,k) if k<1 else c; sn=small(nm,k) if k<1 else nm; q=size*px/src.shape[0]; wide=cv2.resize(src,(max(2,int(src.shape[1]*fore)),src.shape[0]),interpolation=cv2.INTER_AREA); wn=cv2.resize(sn,(wide.shape[1],wide.shape[0]),interpolation=cv2.INTER_AREA)
        R=int(size*px*1.25)+3; X,Y=int(p[0])-R,int(p[1])-R; pp=(p[0]-X,p[1]-Y); pm=np.dstack([wide[...,:3]*wide[...,3:],wide[...,3]]); a1=spin(pm,a,q,(2*R,2*R),pp); nn=spin(wn*wide[...,3:],a,q,(2*R,2*R),pp); x0,y0,x1,y1=max(0,X),max(0,Y),min(w,X+2*R),min(h,Y+2*R)
        if x1<=x0 or y1<=y0: continue
        a1=a1[y0-Y:y1-Y,x0-X:x1-X]; nn=nn[y0-Y:y1-Y,x0-X:x1-X]; al=a1[...,3:]; ca,sa=np.cos(-a),np.sin(-a); lean=rng.normal(0,curl,2); nx=nn[...,0]*ca-nn[...,1]*sa+al[...,0]*lean[0]; ny=nn[...,0]*sa+nn[...,1]*ca+al[...,0]*lean[1]; br=rng.uniform(0.86,1.14)*(dark+(1-dark)*(q0/m)**0.7)
        V=(slice(y0,y1),slice(x0,x1)); sh=cv2.GaussianBlur(al[...,0],(0,0),max(1,0.010*px)); C[V][...,:3]*=1-0.42*(np.roll(sh,int(0.006*px),0)*(1-al[...,0]))[...,None]; C[V][...,:3]=C[V][...,:3]*(1-al)+a1[...,:3]*br; C[V][...,3:]=C[V][...,3:]*(1-al)+al; N[V]=N[V]*(1-al)+np.dstack([nx,ny,nn[...,2]]); Th[V]=Th[V]*(1-al[...,0])+al[...,0]*thru
        L.append((i,float((p[0]-w/2)/px),float((h-1-p[1])/px),float(a),float(size),float(fore),float(lean[0]),float(lean[1])))
    C[...,:3]=np.where(C[...,3:]>1e-3,C[...,:3]/np.maximum(C[...,3:],1e-3),0); C[...,:3]=fill(C[...,:3],C[...,3]>0.4); N=unit(N); return dict(rect=sheet.put(C,N,Th),size=[w/px,h/px],leaves=L)
def save_sheet(sheet,name,q=86,low=1024):
    a=np.clip(sheet.c[...,3],0,1); c=sheet.c[...,:3].copy(); n=sheet.n; B=np.dstack([n[...,0]*0.5+0.5,n[...,1]*0.5+0.5,sheet.t])
    for s,sub in ((sheet.S,'max/'),(low,'')):
        z=lambda v: v if s==sheet.S else cv2.resize(v,(s,s),interpolation=cv2.INTER_AREA); C=np.dstack([z(c),z(a)]); Image.fromarray((np.clip(C,0,1)*255+0.5).astype(np.uint8)).save(f'{OUT}/{sub}{name}_c.webp',quality=q,alpha_quality=88,exact=True,method=4); Image.fromarray((np.clip(z(B),0,1)*255+0.5).astype(np.uint8)).save(f'{OUT}/{sub}{name}_n.webp',quality=q,method=4)

# ---------- branches ----------
class Skel:
    def __init__(s): s.P=[]; s.up=[]
    def add(s,p,parent): s.P.append(np.asarray(p,float)); s.up.append(parent); return len(s.P)-1
def colonize(rng,inside,points,trunk,step=0.22,reach=2.6,kill=0.55,lift=0.05,keep=0.55,wander=0.10,most=16000,rounds=400):
    """inside: which of random points belong to the crown; trunk: list of points it starts from"""
    s=Skel(); last=-1
    for p in trunk: last=s.add(p,last)
    U=points[inside(points)]; alive=np.ones(len(U),bool); D=[unit(np.array(trunk[min(i+1,len(trunk)-1)])-np.array(trunk[max(0,i-1)])) for i in range(len(trunk))]; kids=[1]*len(trunk)
    for r in range(rounds):
        if not alive.any() or len(s.P)>most: break
        P=np.array(s.P); T=cKDTree(P); u=U[alive]; d,i=T.query(u,distance_upper_bound=reach); ok=np.isfinite(d); 
        if not ok.any(): break
        dirs=np.zeros_like(P); np.add.at(dirs,i[ok],unit(u[ok]-P[i[ok]])); act=np.unique(i[ok]); new=[]
        for q in act:
            v=dirs[q]; 
            if np.linalg.norm(v)<1e-6: continue
            v=unit(v); v=unit(v*(1-keep*0.5)+D[q]*keep*0.5+np.array([0,lift,0])+rng.normal(0,wander,3)); p=P[q]+v*step
            if kids[q]>=3: continue
            new.append((q,p,v))
        if not new: break
        for q,p,v in new: s.add(p,q); D.append(v); kids[q]+=1; kids.append(0)
        T2=cKDTree(np.array([n[1] for n in new])); d2,_=T2.query(U[alive],distance_upper_bound=kill); a=np.flatnonzero(alive); alive[a[np.isfinite(d2)]]=False
    return s
def thicken(s,tip=0.0065,e=2.1,base=None):
    n=len(s.P); r=np.zeros(n); up=np.array(s.up); kids=[[] for _ in range(n)]
    for i in range(n):
        if up[i]>=0: kids[up[i]].append(i)
    for i in range(n-1,-1,-1): r[i]=tip if not kids[i] else sum(r[k]**e for k in kids[i])**(1/e)+tip*0.012
    if base: k=base/r[0]; r=np.where(r>tip*2,tip+(r-tip)*(base-tip)/(r[0]-tip),r) if k else r
    return r,kids
def strands(s,r,kids):
    """the tree as single lines: each runs from a tip down to where it joins a thicker one"""
    out=[]; n=len(s.P); lead=[max(k,key=lambda j:r[j]) if k else -1 for k in kids]; starts=[0]+[j for i in range(n) for j in kids[i] if j!=lead[i]]
    for a in starts:
        q=[a]; 
        while lead[q[-1]]>=0: q.append(lead[q[-1]])
        out.append((([s.up[a]] if s.up[a]>=0 else [])+q,s.up[a]>=0))
    return out
def smooth_line(P,R,it=2):
    for _ in range(it):
        if len(P)<3: break
        Q=P.copy(); Q[1:-1]=0.25*P[:-2]+0.5*P[1:-1]+0.25*P[2:]; P=Q; S=R.copy(); S[1:-1]=0.25*R[:-2]+0.5*R[1:-1]+0.25*R[2:]; R=S
    return P,R
def tubes(s,r,kids,least,sides,bark=1.0,thin=1.0,flare=0.0,height=1.0,shade=None,lobes=5,seed=1):
    """a mesh: position, normal, uv (v along, in metres of bark), and what the wind and the light need: how far out on its branch, a number of its own, how much sky it sees"""
    V=[];N=[];T=[];X=[];F=[]; rng=np.random.default_rng(seed); P0=np.array(s.P); base=0
    for q,joined in strands(s,r,kids):
        R=r[q].copy(); 
        if joined: R[0]=min(R[0],R[1]*1.15)
        if R[1 if joined and len(q)>1 else 0]<least: continue
        P=P0[q]; keep=max(2,int(np.searchsorted(-R,-least*0.8))) if R[-1]<least*0.8 else len(q); keep=min(len(q),keep+1); P,R=smooth_line(P[:keep],R[:keep]); 
        if len(P)<2: continue
        if thin>1 and len(P)>4: ix=np.unique(np.concatenate([np.round(np.linspace(0,len(P)-1,max(3,int(len(P)/thin)))).astype(int)])); P,R=P[ix],R[ix]
        d=unit(np.gradient(P,axis=0)); m=sides(R[0]); a=np.array([1.0,0,0]) if abs(d[0][0])<0.8 else np.array([0,0,1.0]); u=unit(np.cross(d[0],a)); L=np.concatenate([[0],np.cumsum(np.linalg.norm(np.diff(P,axis=0),axis=1))]); reps=max(1,round(2*np.pi*R[0]/bark)); ph=rng.random(); far=np.clip(np.linalg.norm(P-np.array([0,P[0][1] if joined else 0,0]),axis=1)/height,0,1); lb=rng.random(3)*6.28
        for i in range(len(P)):
            u=unit(u-d[i]*np.dot(u,d[i])); w=np.cross(d[i],u); t=np.arange(m+1)/m*2*np.pi; k=np.ones(m+1); 
            if not joined and flare: k+=flare*np.exp(-P[i][1]/0.42)*(0.55+0.45*np.cos(lobes*t+lb[0])+0.25*np.cos(3*t+lb[1])); k+=0.05*np.cos(lobes*t+lb[2]+P[i][1]*0.9)*min(1,R[i]/0.12)
            nn=np.cos(t)[:,None]*u+np.sin(t)[:,None]*w; V.append(P[i]+nn*(R[i]*k)[:,None]); N.append(nn); T.append(np.stack([t/(2*np.pi)*reps,np.full(m+1,L[i]/bark)],1)); o=1.0 if shade is None else shade(P[i]); X.append(np.tile([min(1,(P[i][1]/height)),min(1,L[i]/2.5 if joined else 0),ph,o],(m+1,1)))
            if i: b=base+i*(m+1); j=np.arange(m); F.append(np.stack([b+j,b-m-1+j,b+j+1],1)); F.append(np.stack([b+j+1,b-m-1+j,b-m+j],1))
        base+=len(P)*(m+1)
    return np.vstack(V),np.vstack(N),np.vstack(T),np.vstack(X),np.vstack(F)
def twigs_on(s,r,kids,rng,thick,gap,size,kinds,out=0.55,rise=0.35,droop=0.0,tips=True,least_y=0.0,jit=0.35):
    """where twigs sit: position, which way they point (dir), which way their face looks (up), size, kind"""
    P=np.array(s.P); up=np.array(s.up); c=np.array([0,P[:,1].max()*0.62,0]); L=[]; 
    for i in range(1,len(P)):
        if r[i]>thick or P[i][1]<least_y: continue
        d=unit(P[i]-P[up[i]]); l=np.linalg.norm(P[i]-P[up[i]]); n=max(1,int(l/gap+rng.random())); tip=not kids[i]
        for k in range(n+(1 if tip and tips else 0)):
            t=rng.random(); p=P[up[i]]*(1-t)+P[i]*t if k<n else P[i]; o=unit(p-c); a=rng.uniform(0,2*np.pi); e1=unit(np.cross(d,[0.3,1,0.2])); e2=np.cross(d,e1); side=np.cos(a)*e1+np.sin(a)*e2; v=unit(d*(0.9 if k>=n else 0.45)+side*(0.15 if k>=n else 0.8)+o*out+np.array([0,rise-droop,0])+rng.normal(0,jit,3)*0.6); f=unit(np.array([0,1.0,0])+0.55*o+rng.normal(0,jit,3)); f=unit(f-v*np.dot(f,v)); L.append(np.concatenate([p,v,f,[rng.uniform(*size),rng.integers(kinds),rng.random()]]))
    return np.array(L)
def light(T,cell=0.45,k=0.20,dirs=26):
    """how much open sky each twig sees through the others (0..1)"""
    p=T[:,:3]+T[:,3:6]*T[:,9:10]*0.4; lo=p.min(0)-cell*2; n=np.ceil((p.max(0)+cell*2-lo)/cell).astype(int); g=np.zeros(n,np.float32); i=((p-lo)/cell).astype(int); np.add.at(g,(i[:,0],i[:,1],i[:,2]),(T[:,9]/0.5)**2); g=np.minimum(g,8); o=np.zeros(len(p)); w=0
    for q in range(dirs):
        y=(q+0.5)/dirs*1.12-0.12; a=q*2.399963; s=np.sqrt(max(0,1-y*y)); d=np.array([s*np.cos(a),y,s*np.sin(a)]); od=np.zeros(len(p))
        for t in np.arange(0.9,14,0.9): j=((p+d*t*cell-lo)/cell).astype(int); ok=((j>=0)&(j<n)).all(1); od[ok]+=g[j[ok,0],j[ok,1],j[ok,2]]*0.9
        ww=max(0.15,y+0.25); o+=ww*np.exp(-k*od); w+=ww
    grid=(g,lo,cell); return o/w,grid
def sky_at(grid,k=0.2):
    g,lo,cell=grid; n=np.array(g.shape); D=[np.array([np.sqrt(1-y*y)*np.cos(a),y,np.sqrt(1-y*y)*np.sin(a)]) for y,a in ((0.95,0.3),(0.6,1.0),(0.6,3.1),(0.6,5.2),(0.2,2.0),(0.2,4.1),(0.2,0.0))]
    def f(p):
        o=0
        for d in D:
            od=0
            for t in np.arange(1,12,1.0):
                j=((p+d*t*cell-lo)/cell).astype(int)
                if (j<0).any() or (j>=n).any(): break
                od+=g[tuple(j)]
            o+=np.exp(-k*od)
        return max(0.12,o/len(D))
    return f
def write(name,sheet,twigs,T,sky,meshes,height,bark,extra=None,crown=None,T2=None,sky2=None):
    """twigs: 10 bytes of place and turn each would do; kept as 16-bit numbers. meshes: finest first"""
    n1=len(T)
    if T2 is not None: extra={**(extra or {}),'sparse':[n1,len(T2)]}; T=np.vstack([T,T2]); sky=np.concatenate([sky,sky2])
    lo=T[:,:3].min(0); hi=T[:,:3].max(0); b=b''; q=lambda v,a,c: np.clip(np.round((v-a)/np.maximum(c-a,1e-6)*65535),0,65535).astype('<u2'); v=T[:,3:6]; f=T[:,6:9]
    sz=T[:,9]; s1=float(sz.max()); a=np.column_stack([q(T[:,:3],lo,hi),q(sz,0,s1),np.round((v*0.5+0.5)*65535).astype('<u2'),np.round((f*0.5+0.5)*65535).astype('<u2'),(T[:,10].astype(int)*256+np.round(T[:,11]*255).astype(int)).astype('<u2'),np.round(np.clip(sky,0,1)*65535).astype('<u2')]).astype('<u2'); order=np.random.default_rng(3).permutation(len(a)) if T2 is None else np.arange(len(a)); b+=a[order].tobytes(); info=dict(name=name,height=round(float(height),3),bark=bark,twigs=dict(n=len(a),lo=[round(float(x),4) for x in lo],hi=[round(float(x),4) for x in hi],size=round(s1,4)),kinds=[dict(rect=[round(float(q)/sheet.S,5) for q in t['rect']],size=[round(q,4) for q in t['size']],leaves=[] if T2 is not None and k>=int(T2[:,10].max())-1 else [[int(l[0])]+[round(x,3) for x in l[1:]] for l in t['leaves']]) for k,t in enumerate(twigs)],meshes=[])
    c=crown or [float((lo[1]+hi[1])/2),float(max(hi[0]-lo[0],hi[2]-lo[2])/2),float((hi[1]-lo[1])/2)]; info['crown']=[round(x,3) for x in c]
    for V,N,UV,X,F,*W in meshes:
        l,h=V.min(0),V.max(0); um=UV.max(0); m=dict(verts=len(V),tris=len(F),lo=[round(float(x),4) for x in l],hi=[round(float(x),4) for x in h],uv=[round(float(x),4) for x in um]); vb=np.column_stack([q(V,l,h),np.round(UV/np.maximum(um,1e-6)*65535).astype('<u2'),np.zeros(len(V),'<u2')]).astype('<u2').tobytes()+np.column_stack([np.round(N*127).astype('i1'),np.round(W[0]*127).astype('i1') if W else np.zeros(len(V),'i1')]).astype('i1').tobytes()+np.round(np.clip(X,0,1)*255).astype('u1').tobytes(); b+=vb+F.astype('<u4').tobytes(); info['meshes'].append(m)
    if extra: info.update(extra)
    open(f'{OUT}/{name}.bin.gz','wb').write(gzip.compress(b,9,mtime=0)); json.dump(info,open(f'{OUT}/{name}.json','w'),separators=(',',':')); print(name,'height',info['height'],'twigs',len(a),'meshes',[(m['verts'],m['tris']) for m in info['meshes']],{f:os.path.getsize(f'{OUT}/{f}')//1024 for f in (f'{name}.bin.gz',f'{name}.json')},flush=True)
def bark(name,src,size,tint=(1,1,1),gain=1.0,q=84):
    C=cv2.imread(f'{A}/bark/{src}_2K-JPG_Color.jpg')[...,::-1].astype(np.float32)/255*gain*np.array(tint); N=cv2.imread(f'{A}/bark/{src}_2K-JPG_NormalGL.jpg')[...,::-1]
    for s,sub in ((1024,'max/'),(512,'')): Image.fromarray((np.clip(cv2.resize(C.astype(np.float32),(s,s),interpolation=cv2.INTER_AREA),0,1)*255).astype(np.uint8)).save(f'{OUT}/{sub}{name}_c.webp',quality=q); Image.fromarray(cv2.resize(N,(s,s),interpolation=cv2.INTER_AREA)).save(f'{OUT}/{sub}{name}_n.webp',quality=q+2)
    return dict(name=name,size=size)
