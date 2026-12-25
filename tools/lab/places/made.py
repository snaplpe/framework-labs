# Things made for the places with the lab's own model maker (tools/lab/kit/lib.py), in the lab's own surfaces: a boat, a jetty, a parasol, lanterns, a bridge.
#   python3 tools/lab/places/made.py [name ...]      writes public/places/props/<name>.json, .bin.gz (drawn by kit/props.ts)
import sys, os, re; HERE=os.path.dirname(os.path.abspath(__file__)); sys.path[:0]=[HERE,HERE+'/../kit']
import numpy as np, math, json, gzip
import lib as L; from lib import *
import props as PR, meshoptimizer as mo
BIG=set(re.findall(r"^  (\w+): \{[^}]*max: true",open(HERE+'/../../../src/components/lab/engine/textures.ts').read(),re.M))
SIZE={m[0]:(float(m[1]),float(m[2])) for m in re.findall(r"^  (\w+): \{ w: ([\d.]+), h: ([\d.]+)",open(HERE+'/../../../src/components/lab/engine/textures.ts').read(),re.M)}
hexc=lambda h: [round(((h>>s&255)/255)**2.2,4) for s in (16,8,0)]
S=lambda m,c=0xffffff,rough=1.0,gloss=0.4,metal=0.0,thru=0.0,gain=1.0: dict(map=m,big=m in BIG,tint=[round(v*gain,4) for v in hexc(c)],rough=rough,gloss=gloss,metal=metal,thru=thru)
FIN=dict(teak=S('cab_oak',0xd2a077,1.05),teak_grey=S('timber',0xb0a596,1.2,gain=0.95),deck=S('timber',0xa79a88,1.2),post=S('timber',0x8f8474,1.25,gain=0.8),wood=S('timber',0xe0b58a),bark=S('bark'),canvas=S('cloth_twill',0xf3ecdc,thru=0.35,gloss=0.1),coral=S('cloth_twill',0xe0583f,thru=0.35,gloss=0.1),aqua=S('cloth_twill',0x38a7ad,thru=0.35,gloss=0.1),cream=S('cloth_linen',0xefe6d2,gloss=0.1),stripe=S('cloth_cotton',0x2f7f9b,gloss=0.1),hull_white=S('satin',0xf2f0e8,0.9,0.7),hull_blue=S('satin',0x1f6f92,0.9,0.7),hull_red=S('satin',0xb23a2a,0.9,0.7),hull_in=S('timber',0xc9a57c,1.0,0.5),rope=S('hessian',0xcdb68c,1.0,0.1),steel=S('brushed',0xb9bdc0,1.1,1,0.9),brass=S('brushed',0xc79f58,0.9,1,1.0),iron=S('ironcast',0x55585c,1.0,0.6,0.5),board=S('satin',0xf4f1e6,0.55,1.0),board2=S('satin',0xf0a63a,0.55,1.0),stone=S('granite_broken',0x9d978c,1.1,0.3),slate=S('granite_broken',0x5a5c5e,1.1,0.3),lacquer=S('satin',0xb02a18,0.7,0.9),dark_wood=S('cab_oak',0x3a2a1f,1.0,0.6),white=S('satin',0xf4f3ef,0.9,0.6),char=S('powder',0x33363a,1.0,0.5),paper=S('paper',0xfff4dc,1.0,0.1,thru=0.6),bamboo=S('bamboo',0xffffff,1.0,0.5),plain_red=S('satin',0xc02a20,0.8,0.8),snow=dict(map=None,tint=[0.86,0.89,0.94],rough=0.9,gloss=0.1,metal=0,thru=0),glass=dict(map=None,tint=[0.03,0.04,0.045],rough=0.05,gloss=1.0,metal=0,thru=0),glow=dict(map=None,tint=[1.0,0.8,0.5],rough=0.6,gloss=0.1,metal=0,thru=1.0))
class Bag(dict):
    def add(s,fin,*m):
        for x in m:
            if x is not None and len(x.t): s.setdefault(fin,[]).append(x)
        return s
def put(name,build,far=None,extra=None):
    """build() is called for Max and for the light version and gives a Bag of meshes by finish"""
    v=dict(lods=[]); skins=[]; b=b''; q=lambda v_,a,c: np.clip(np.round((v_-a)/np.maximum(c-a,1e-9)*65535),0,65535).astype('<u2'); order=[]
    for Q in (1,0):
        L.quality(Q); L.reseed(7); bag=build(); parts=[]
        for fin,ms in bag.items():
            if fin not in order: order.append(fin); skins.append(FIN[fin])
            m=merge(ms); w,h=SIZE.get(FIN[fin]['map'],(1,1)); d=PR.weld(dict(pos=m.p,nor=PR.unit(m.n),uv=m.uv/np.array([w,h]),idx=m.t.astype(np.uint32).ravel(),mat=0,name='')); lo,hi=d['pos'].min(0),d['pos'].max(0); u0,u1=d['uv'].min(0),d['uv'].max(0); n=len(d['pos']); ix=d['idx']; ix2=np.zeros_like(ix); mo.optimize_vertex_cache(ix2,ix,len(ix),n)
            b+=np.column_stack([q(d['pos'],lo,hi),q(d['uv'],u0,u1),np.zeros(n,'<u2')]).astype('<u2').tobytes()+np.column_stack([np.round(d['nor']*127).astype('i1'),np.zeros(n,'i1')]).astype('i1').tobytes()+ix2.astype('<u4').tobytes(); parts.append(dict(skin=order.index(fin),verts=n,tris=len(ix)//3,lo=[round(float(x),4) for x in lo],hi=[round(float(x),4) for x in hi],uv=[round(float(x),5) for x in (*u0,*u1)]))
        v['lods'].append(dict(verts=0,tris=sum(p['tris'] for p in parts),lo=[min(p['lo'][k] for p in parts) for k in range(3)],hi=[max(p['hi'][k] for p in parts) for k in range(3)],uv=[0,0,1,1],parts=parts))
    a=v['lods'][0]; v['size']=[round(h-l,3) for l,h in zip(a['lo'],a['hi'])]; info=dict(name=name,cut=False,skins=skins,variants=[v],**(extra or {}))
    open(f'{PR.OUT}/{name}.bin.gz','wb').write(gzip.compress(b,9,mtime=0)); json.dump(info,open(f'{PR.OUT}/{name}.json','w'),separators=(',',':')); print(name,[l['tris'] for l in v['lods']],v['size'],os.path.getsize(f'{PR.OUT}/{name}.bin.gz')//1024,'kB',flush=True)
two=lambda g: merge(g,Mesh(g.p-g.n*0.0012,-g.n,g.uv,g.t[:,::-1]))
up=lambda g: fix(g if g.n[:,1].mean()>0 else Mesh(g.p,-g.n,g.uv,g.t))

# ---------- the beach
def parasol():
    b=Bag(); n=8; R,y0,y1=1.35,2.02,2.46; tilt=lambda m: m.rot('z',-9,(0,1.25,0)); a=[2*math.pi*(i+0.5)/n for i in range(n)]
    b.add('white',cyl(0.021,1.45,n=26).move(0,0.55,0)); b.add('white',tilt(cyl(0.017,1.22,n=24).move(0,1.87,0))); b.add('steel',cyl(0.027,0.07,n=26).move(0,1.24,0)); b.add('steel',*[tilt(tube([(0.02*math.cos(q),y1-0.02,0.02*math.sin(q)),(R*0.99*math.cos(q),y0-0.004,R*0.99*math.sin(q))],0.0035,8)) for q in a],*[tilt(tube([(0.024*math.cos(q),1.86,0.024*math.sin(q)),(0.62*math.cos(q),y1-0.03-(y1-y0-0.02)*0.62/R,0.62*math.sin(q))],0.003,8)) for q in a])
    for i in range(n):
        q0,q1=a[i],a[(i+1)%n]+(2*math.pi if i==n-1 else 0); A=np.array((R*math.cos(q0),y0,R*math.sin(q0))); B=np.array((R*math.cos(q1),y0,R*math.sin(q1))); T=np.array((0,y1,0)); m,k=seg(14,4),seg(12,3); rows=[[T+(A+(B-A)*v-T)*u+np.array((0,1,0))*(0.10*math.sin(math.pi*u)-0.05*math.sin(math.pi*v)*u) for v in np.linspace(0,1,k+1)] for u in np.linspace(0.015,1,m+1)]; g=up(grid(rows)); e=np.array(rows[-1]); o=(A+B)/2*(1,0,1); o/=np.linalg.norm(o)
        vv=[e+o*(0.012*h*np.sin(np.linspace(0,1,k+1)*math.pi*4+i)[:,None])-np.array((0,1,0))*0.17*h*(0.72+0.28*np.abs(np.sin(np.linspace(0,1,k+1)*math.pi*3)))[:,None] for h in np.linspace(0,1,seg(4,1)+1)]; w=grid(vv); w=fix(w if (w.n*o).sum(1).mean()>0 else Mesh(w.p,-w.n,w.uv,w.t)); b.add('coral' if i%2 else 'canvas',tilt(g),tilt(w))
    b.add('white',tilt(ball(0.024,20).move(0,y1+0.03,0))); return b
def lounger():
    b=Bag(); W,D=0.62,1.98; h=0.30; r=lambda y,z,a: (lambda m: m.rot('x',a).move(0,y,z))
    for s in (-1,1): b.add('teak',box((0.045,0.075,1.98),0.006).move(s*(W/2-0.0225),h,0)); [b.add('teak',box((0.05,0.30,0.055),0.006).move(s*(W/2-0.024),0.15,z)) for z in (-0.80,0.78)]
    b.add('teak',*[box((W-0.09,0.022,0.062),0.004).move(0,h+0.030,z) for z in np.arange(-0.25,0.96,0.078)],box((W-0.05,0.05,0.04),0.005).move(0,h-0.06,-0.80),box((W-0.05,0.05,0.04),0.005).move(0,h-0.06,0.78))
    ang=38; back=[]; back+=[box((0.040,0.040,0.74),0.005).move(s*(W/2-0.070),0,-0.37) for s in (-1,1)]+[box((W-0.10,0.020,0.062),0.004).move(0,0.026,-0.05-0.078*i) for i in range(9)]; b.add('teak',merge(back).rot('x',ang).move(0,h+0.012,-0.27)); b.add('teak',*[box((0.028,0.036,0.42),0.004).rot('x',-52).move(s*(W/2-0.10),h+0.12,-0.62) for s in (-1,1)])
    seat=cushion((0.56,0.075,1.22),0.35,piping=0.005,crease=0.004,seed=2).move(0,h+0.080,0.35); bk=cushion((0.56,0.075,0.74),0.35,piping=0.005,crease=0.004,seed=3).move(0,0.075,-0.37).rot('x',ang).move(0,h+0.012,-0.27); b.add('cream',seat,bk); b.add('stripe',merge(lathe([(0,-0.26),(0.075,-0.255),(0.083,-0.24),(0.083,0.24),(0.075,0.255),(0,0.26)],30).rot('z',90)).move(0,0.165,-0.62).rot('x',ang).move(0,h+0.012,-0.27)); return b
def towel():
    b=Bag(); n,m=seg(60,18),seg(34,10); u,v=np.meshgrid(np.linspace(-0.92,0.92,n+1),np.linspace(-0.44,0.44,m+1)); P=np.stack([u,np.zeros_like(u),v],2); y=0.010+0.007*(1+noise(P*(1,0,1),2.2,3,3))+0.012*np.maximum(0,noise(P*(1.0,0,2.2),1.7,8,2)); P[...,1]=y; b.add('aqua',up(grid(P))); return b
def surfboard():
    b=Bag(); n=seg(60,18); t=np.linspace(0,1,n+1); LN=2.75; wid=lambda t: 0.285*np.clip(np.sin(np.pi*np.clip(t,0.0,1)**0.82),0,1)**0.62*(1-0.10*t); rock=lambda t: 0.10*(np.clip((t-0.55)/0.45,0,1))**2.4+0.035*(np.clip((0.25-t)/0.25,0,1))**2
    rings=[]; k=seg(26,12)
    for x in np.linspace(0.004,0.996,n+1): a=np.linspace(0,2*np.pi,k+1)[:-1]; w=max(0.004,wid(x)); th=0.036*min(1,(w/0.16))**0.6; c=np.sign(np.cos(a))*np.abs(np.cos(a))**0.75*w; s=np.sign(np.sin(a))*np.abs(np.sin(a))**1.1*th; rings.append(np.stack([c,np.full(k,x*LN),s-rock(x)*1.0],1))
    m=loft([r[::-1] for r in rings]); b.add('board',m); st=[]; 
    for x0 in (-0.011,0.011): st.append(tube([(x0,x*LN,0.0375-rock(x)) for x in np.linspace(0.06,0.95,seg(30,10))],0.0022,6))
    b.add('dark_wood',*st); ring=[(1.03*wid(x),x*LN,-rock(x)) for x in np.linspace(0.02,0.98,seg(50,14))]; b.add('board2',tube(ring+[(-p[0],p[1],p[2]) for p in ring[::-1]],0.011,8,closed=True)); f=plate(poly_round([(0,0),(0.17,-0.03),(0.20,0.10),(0.09,0.24)],0.03),0.008,bevel=0.002,axis='x'); b.add('char',f.rot('x',90).move(0,0.16,-0.04)); return b
def boat():
    """a clinker rowing boat, drawn up on the sand"""
    b=Bag(); LN,B2=3.9,0.72; n=seg(46,16); st=np.linspace(0,1,n+1); half=lambda t: B2*np.clip(np.sin(np.pi*np.clip(0.10+0.90*t,0,1)**0.95),0,1)**0.62; keel=lambda t: 0.05+0.28*np.clip((t-0.72)/0.28,0,1)**2.2+0.05*np.clip((0.12-t)/0.12,0,1); sheer=lambda t: 0.52+0.20*np.clip((t-0.45)/0.55,0,1)**2+0.05*np.clip((0.3-t)/0.3,0,1); K=6
    def edge(j,t,o=0.0):                                      # the lower edge of plank j, from keel to gunwale
        g=j/K; w=half(t); y=keel(t)+(sheer(t)-keel(t))*(g**1.55*0.94+0.06*g); x=w*(np.sin(g*np.pi*0.5)**0.72)*(0.93+0.07*g); return x+o,y
    z=(st-0.5)*LN
    for s in (-1,1):
        for j in range(K):
            r=[]
            for q,(g,off) in enumerate(((0,0.013),(0.5,0.007),(1.06,0.0))):
                e=[]; 
                for t,zz in zip(st,z): x0,y0=edge(j,t); x1,y1=edge(j+1,t); e.append((s*(x0+(x1-x0)*min(g,1.0)+off),y0+(y1-y0)*g,zz))
                r.append(e)
            r.insert(0,[(p[0]-s*0.013,p[1]+0.002,p[2]) for p in r[0]]); g=grid(np.array(r)); o=np.array([s,-0.4,0]); g=fix(g if (g.n*o).sum(1).mean()>0 else Mesh(g.p,-g.n,g.uv,g.t)); g=Mesh(g.p,g.n,g.uv[:,[0,1]],g.t); b.add('hull_red' if j<2 else 'hull_white' if j<K-1 else 'hull_blue',g); b.add('hull_in',Mesh(g.p-np.array([s*0.014,-0.004,0]),-g.n,g.uv,g.t[:,::-1]))
        b.add('teak',tube([(s*(edge(K,t)[0]+0.012),edge(K,t)[1]+0.008,zz) for t,zz in zip(st,z)],0.020,10))
    for t0 in np.linspace(0.10,0.92,seg(15,8)): zz=(t0-0.5)*LN; P=[(s2*(edge(j,t0)[0]-0.014),edge(j,t0)[1]+0.006,zz) for s2,js in ((-1,range(K,-1,-1)),(1,range(1,K+1))) for j in js]; b.add('teak',tube(P,0.010,6))
    tr=[(s2*edge(j,0.0)[0],edge(j,0.0)[1]) for s2,js in ((-1,range(K,-1,-1)),(1,range(0,K+1))) for j in js]; b.add('hull_blue',plate(tr,0.028,bevel=0.004,axis='z').move(0,0,z[0]-0.004)); ks=[(0,keel(t)-0.022,zz) for t,zz in zip(st,z)]+[(0,sheer(1.0)+0.06,z[-1]+0.05)]; b.add('teak',tube(ks,0.024,8))
    for t0,w in ((0.22,0.24),(0.50,0.22),(0.74,0.20)): x,y=edge(4,t0); b.add('teak',box((2*x-0.03,0.024,w),0.005).move(0,y+0.02,(t0-0.5)*LN))
    b.add('teak',*[box((0.10,0.014,LN*0.62),0.003).move(x,0.115,-0.10) for x in (-0.17,-0.055,0.06,0.175)])
    for s in (-1,1): oar=merge(cyl(0.021,2.35,n=18).move(0,0,0),box((0.125,0.52,0.014),0.006).move(0,-1.40,0),cyl(0.017,0.12,n=16).move(0,1.22,0)); b.add('wood',oar.rot('x',88).rot('y',5*s).move(s*0.20,0.52,0.12))
    b.add('iron',*[merge(tube(smooth([(s*(edge(K,0.52)[0]),0.58,0.04+q),(s*(edge(K,0.52)[0]),0.68,0.04+q*1.6)],0.01),0.006,8)) for s in (-1,1) for q in (-0.03,0.03)]); coil=[(0.17*math.cos(a)*(1-0.02*a/6.28),0.03+0.004*a,0.17*math.sin(a)) for a in np.linspace(0,6.28*4.5,seg(140,50))]; b.add('rope',tube(coil,0.011,8).move(0.02,0.16,1.32)); return b
def jetty():
    """24 m of planks on posts, running out along -z from its foot; its deck is at y = 0"""
    b=Bag(); r=np.random.default_rng(4); W=1.7; LN=24.0; pl=[]
    for i in range(int(LN/0.152)): z=-(i+0.5)*0.152; pl.append(box((W+r.normal(0,0.018),0.034,0.140),0.004,1).rot('y',r.normal(0,0.35)).rot('z',r.normal(0,0.18)).move(r.normal(0,0.010),-0.017+r.normal(0,0.0022),z).tex(1,0,(r.random()*3,r.random())))
    b.add('deck',*pl); b.add('post',*[box((0.085,0.16,LN),0.006,1).move(x,-0.114,-LN/2) for x in (-0.68,0.0,0.68)])
    for i,z in enumerate(np.arange(-1.2,-LN+0.1,-3.55)):
        deep=3.7; b.add('post',box((W+0.35,0.15,0.11),0.006,1).move(0,-0.268,z+0.13),*[cyl(0.092+0.01*r.random(),deep+0.62,r2=0.082,n=22,bevel=0.012).rot('z',r.normal(0,0.9)).move(s*(W/2+0.09),0.62-(deep+0.62)/2,z) for s in (-1,1)]); b.add('iron',*[cyl(0.012,0.05,n=10,along='z').move(s*(W/2+0.09),-0.268,z+0.20) for s in (-1,1)]); b.add('rope',*[tube([((W/2+0.09+0.098*math.cos(a))*s if False else s*(W/2+0.09)+0.098*math.cos(a),0.36+0.0055*a/6.28*3,z+0.098*math.sin(a)) for a in np.linspace(0,6.28*3,seg(50,20))],0.010,7) for s in (-1,1)])
    zs=list(np.arange(-1.2,-LN+0.1,-3.55))
    for s in (-1,1):
        for z0,z1 in zip(zs,zs[1:]): t=np.linspace(0,1,seg(20,7)); b.add('rope',tube([(s*(W/2+0.09),0.40-0.20*4*x*(1-x),z0+(z1-z0)*x) for x in t],0.0115,8))
    lad=merge(*[cyl(0.022,1.9,n=14).move(x,-0.55,0) for x in (-0.21,0.21)],*[cyl(0.017,0.42,n=12,along='x').move(0,0.05-0.28*k,0) for k in range(6)]); b.add('post',lad.move(0.45,0,-LN-0.05)); return b
def starfish():
    b=Bag(); n=seg(80,40); m=seg(12,6); a=np.linspace(0,2*np.pi,n+1); arm=0.34+0.66*np.clip(np.cos(2.5*((a+np.pi/5)%(2*np.pi/5)-np.pi/5)),0,1)**2.2; rows=[]
    for q in np.linspace(0,1,m+1): rr=0.075*arm*q; h=0.017*(1-q**2.2)**0.7*(0.55+0.45*(1-arm*q*0.8)); P=np.stack([rr*np.cos(a),h+0.0009*np.sin(a*45)*np.sin(q*22)*(1-q),rr*np.sin(a)],1); rows.append(P)
    b.add('star',up(grid(np.array(rows)))); return b
# ---------- the hill
def rock(r,size,seed,flat=1.0):                               # a quarried or gathered stone: a squarish lump with its corners gone
    n=26 if L.Q else 10; d=PR.unit(r.normal(0,1,(n,3))); p=np.sign(d)*np.abs(d)**0.62; p=p/np.abs(p).max(1,keepdims=True)*(1-0.22*r.random((n,1))); p=p/np.linalg.norm(p,axis=1,keepdims=True)**0.35; p*=np.array(size)/2*np.array([1,flat,1]); return hull(p,34 if L.Q else 50)
def drywall(seed):
    def f():
        b=Bag(); r=np.random.default_rng(seed); W=2.0; H=1.02
        for face in (-1,1):
            y=0.0
            while y<H-0.10:
                h=r.uniform(0.12,0.20)*(1.15-0.4*y/H); x=-W/2-r.uniform(0,0.12); t=0.27*(1-0.28*y/H)
                while x<W/2+0.02:
                    w=r.uniform(0.16,0.40); s=rock(r,(w*1.06,h*1.10,r.uniform(0.24,0.32)),0).rot('y',r.normal(0,5)).rot('x',r.normal(0,4)).move(x+w/2,y+h/2,face*(t-0.13+r.normal(0,0.012))); b.add('fieldstone' if r.random()<0.6 else 'fieldstone2',s.tex(1,0,tuple(r.random(2)*2))); x+=w*0.97
                y+=h*0.95
        b.add('slate',box((W-0.1,H-0.12,0.24),0.01,1).move(0,H/2-0.03,0)); x=-W/2
        while x<W/2: w=r.uniform(0.09,0.17); b.add('fieldstone' if r.random()<0.5 else 'fieldstone2',rock(r,(w,r.uniform(0.24,0.33),r.uniform(0.38,0.46)),0).rot('z',r.normal(0,7)).move(x+w/2,H+0.08,r.normal(0,0.015)).tex(1,0,tuple(r.random(2)*2))); x+=w*0.95
        return b
    return f
def railfence():                                              # one bay, 2.7 m, with the post at its near end
    b=Bag(); r=np.random.default_rng(3); b.add('post',box((0.13,1.42,0.11),0.010,2).move(0,0.56,0))
    for y,dz in ((0.36,0.075),(0.70,0.075),(1.04,0.075)):
        n=seg(14,3); x=np.linspace(-0.09,2.79,n+1); P=np.stack([x,y+0.012*np.sin(x*1.7+y*9)+r.normal(0,0.002,n+1),np.full(n+1,dz)+0.006*np.sin(x*2.3+y*5)],1); pr=[(-0.022,-0.052),(0.022,-0.046),(0.026,0.040),(0.0,0.056),(-0.024,0.044)]; b.add('post',sweep(pr,P,angle=50)); b.add('iron',*[cyl(0.006,0.012,n=8,along='z').move(q,y+0.01,dz+0.030) for q in (-0.02,0.03)])
    return b
def fieldgate():
    b=Bag(); W,H=3.1,1.18; b.add('post',*[box((0.19,1.72,0.19),0.012,3).move(s*(W/2+0.16),0.72,0) for s in (-1,1)]); g=[]
    g+=[box((0.075,H+0.10,0.075),0.006,2).move(-W/2+0.06,H/2+0.20,0),box((0.065,H,0.065),0.006,2).move(W/2-0.06,H/2+0.16,0)]; g+=[box((W-0.10,0.082,0.026),0.004,2).move(0,0.20+k*(H-0.08)/4,0.0) for k in range(5)]; g+=[box((0.075,1.62,0.022),0.004,2).rot('z',s*52).move(s*W/4-0.02,H/2+0.14,0.024) for s in (-1,1)]+[box((0.075,H,0.022),0.004,2).move(0,H/2+0.16,0.024)]; b.add('post',merge(g)); b.add('iron',*[box((0.46,0.045,0.007),0.002,1).move(-W/2+0.20,y,0.018) for y in (0.26,1.26)],tube(smooth([(W/2-0.02,1.02,0.03),(W/2+0.10,1.02,0.03),(W/2+0.10,1.02,-0.03)],0.02),0.008,8)); return b
def oldbench():
    b=Bag(); r=np.random.default_rng(8); W=1.75
    b.add('teak_grey',*[box((W,0.026,0.092),0.005,2).move(0,0.445,0.02+0.108*k).tex(1,0,(r.random(),r.random())) for k in range(4)],*[box((W,0.10,0.024),0.005,2).rot('x',-12).move(0,0.62+0.155*k,-0.085-0.033*k).tex(1,0,(r.random(),r.random())) for k in range(3)])
    for s in (-1,1): x=s*(W/2-0.16); b.add('teak_grey',box((0.062,0.445,0.062),0.006,2).move(x,0.215,0.33),box((0.062,0.98,0.062),0.006,2).rot('x',-9).move(x,0.48,-0.055),box((0.050,0.070,0.44),0.005,2).move(x,0.395,0.15),box((0.070,0.030,0.50),0.008,3).move(x,0.665,0.12),box((0.055,0.24,0.055),0.005,2).move(x,0.55,0.33))
    b.add('teak_grey',box((W-0.38,0.055,0.03),0.005,2).move(0,0.17,0.15)); return b
# ---------- the snow and the mountains
FIN.update(snow=dict(S('render',0xffffff,1.0,0.15),tint=[1.034,1.10,1.262]),carrot=S('satin',0xe2702a,1.1,0.4),scarf=S('cloth_wool',0xb02c26,gloss=0.1),felt=S('cloth_wool',0x26262b,gloss=0.1),split=S('timber',0xd9b98e,1.1,0.3),ends=S('endgrain',0xe0c39a,1.1,0.3),bark2=S('bark',0xffffff,1.0,0.2,gain=1.3),oldlog=S('timber',0x7a5233,1.15,0.35,gain=0.85),board3=S('timber',0x6a452b,1.15,0.35,gain=0.8),shingle=S('timber',0x8b8378,1.2,0.3,gain=0.8),shut=S('satin',0x3f6b46,1.0,0.5),ski=S('satin',0xc4281f,0.5,1.0),ski2=S('satin',0xf3f3f0,0.5,1.0),ash=S('cab_oak',0xe2bd86,0.9,0.7),blacksteel=S('powder',0x24262a,0.9,0.7,0.4),yellow=S('satin',0xf2c21c,0.8,0.7),
    pane=dict(map=None,tint=[0.035,0.045,0.05],rough=0.05,gloss=1.0,metal=0,thru=0,glow=[1.0,0.56,0.24]),lamp=dict(map=None,tint=[0.75,0.62,0.42],rough=0.5,gloss=0.3,metal=0,thru=0,glow=[1.9,1.05,0.42]),ice=dict(map=None,tint=[0.62,0.72,0.80],rough=0.08,gloss=1.0,metal=0,thru=0.5))
lump=lambda m,amp,f,seed,angle=80: shade(m.p+m.n*(amp*noise(m.p,f,seed,3))[:,None],m.t,angle)
def pillow(w,d,t,seed,n=40,q=6.0,wob=0.10):                 # snow that lies on something flat: full in the middle, rounded over at its edges
    k=seg(n,14); a=np.linspace(-1,1,k+1); a=np.sign(a)*np.abs(a)**0.62; U,V=np.meshgrid(a,a); f=np.clip(1-np.abs(U)**q,0,1)**0.36*np.clip(1-np.abs(V)**q,0,1)**0.36; e=np.stack([U*w/2,0*U,V*d/2],2); N=noise(e+(seed*3.1,0,0),1.1,seed,3); X=U*w/2*(1+0.035*N*(np.abs(U)>0.9)); Z=V*d/2*(1+0.035*N*(np.abs(V)>0.9)); return up(grid(np.stack([X,t*f*(1+wob*2.2*N),Z],2)))
def splitlog(r,rad_,ln,kind):                                # firewood: a round, a half or a quarter; what is bark, what is split wood and what are its ends
    n=14 if L.Q else 6; a1=[2*math.pi,math.pi,math.pi/2,math.pi/3][kind]; A=np.linspace(0,a1,n+1); wob=1+0.05*np.sin(A*3+r.random()*6); arc=np.stack([rad_*wob*np.cos(A),rad_*wob*np.sin(A)],1); z=np.array([-ln/2,ln/2]); out={}
    g=grid(np.array([[(x,y,zz) for x,y in arc] for zz in z])); c=np.array([0,0,0]); o=g.p*(1,1,0); g=fix(g if (g.n*o).sum()>0 else Mesh(g.p,-g.n,g.uv,g.t)); out['bark2']=[g]
    if kind:
        f=[]
        for P,Q_ in ((arc[-1],(0,0)),((0,0),arc[0])): v=grid(np.array([[(P[0]+(Q_[0]-P[0])*u,P[1]+(Q_[1]-P[1])*u,zz) for u in np.linspace(0,1,3)] for zz in z])); mid=arc[len(arc)//2]; f.append(fix(v if (v.n@np.array([mid[0],mid[1],0]))[0]<0 else Mesh(v.p,-v.n,v.uv,v.t)))
        out['split']=f
    e=[]
    for zz in z: q=np.array([[(0,0,zz)]*(n+1),[(x,y,zz) for x,y in arc]]); v=grid(q,q[...,:2]*1.0+r.random(2)); s_=np.sign(zz); v=Mesh(v.p,np.tile([0,0,s_],(len(v.p),1)).astype(np.float32),v.uv,v.t); e.append(fix(v))
    out['ends']=e; return out
def woodpile(snowy=True):
    b=Bag(); r=np.random.default_rng(12); W,H,D=2.3,1.15,0.36; y=0.10
    b.add('post',*[box((0.09,1.35,0.09),0.006,2).move(s*(W/2+0.07),0.62,0) for s in (-1,1)],*[box((W+0.3,0.08,0.08),0.006,2).move(0,0.05,z) for z in (-0.12,0.12)]); x=-W/2; row=0
    while y<H:
        x=-W/2+(0.04 if row%2 else 0); top=0
        while x<W/2-0.05:
            k=int(r.choice([0,1,2,2,2,3],p=[0.16,0.24,0.2,0.2,0.1,0.1])); q=r.uniform(0.055,0.085) if k==0 else r.uniform(0.075,0.125); w={0:2*q,1:2*q,2:q*1.25,3:q*1.1}[k]; parts=splitlog(r,q,D+r.normal(0,0.012),k); turn={0:r.uniform(0,360),1:r.choice([0,180])+r.normal(0,7),2:r.choice([45,225])+r.normal(0,9),3:r.choice([60,240])+r.normal(0,9)}[k]
            for f,ms in parts.items(): b.add(f,*[m.rot('z',turn).move(x+w/2,y+0.05+r.normal(0,0.004),r.normal(0,0.012)) for m in ms])
            x+=w*0.97; top=max(top,0.105)
        y+=0.098; row+=1
    b.add('snow',pillow(W+0.34,D+0.20,0.17,3).move(0,H+0.03,0)) if snowy else b.add('board3',*[box((0.142,0.022,D+0.34),0.003,1).rot('x',7).move(-W/2-0.14+0.15*i,H+0.10,0.02).tex(1,0,(i*0.31,i*0.13)) for i in range(int((W+0.34)/0.15))]); return b
def snowman():
    b=Bag(); r=np.random.default_rng(2); n=72 if L.Q else 26
    for i,(q,y) in enumerate(((0.43,0.37),(0.315,0.95),(0.222,1.40))): b.add('snow',lump(ball(q,n,(1,0.93,1)),0.085*q,2.1/q*0.42,5+i).move(0.01*i,y,0))
    b.add('snow',lump(lathe([(0.30,-0.05),(0.345,0.0),(0.30,0.05)],n),0.02,6,9).move(0,0.68,0)); b.add('carrot',lump(lathe([(0,-0.03),(0.022,-0.02),(0.021,0.0),(0.015,0.09),(0.006,0.17),(0,0.18)],18).rot('x',84),0.0022,60,3).move(0.018,1.395,0.205))
    coal=lambda q: rock(r,(q,q*0.9,q*0.7),0); b.add('char',*[coal(0.042).move(0.02+s*0.078,1.475,0.193) for s in (-1,1)],*[coal(0.026).move(0.02+0.105*math.sin(a),1.395-0.095*math.cos(a)*1.0-0.005,0.196+0.018*math.cos(a)) for a in np.linspace(-1.05,1.05,6)],*[coal(0.040).move(0.012,y,z) for y,z in ((1.10,0.283),(0.97,0.312),(0.84,0.298))])
    for s in (-1,1):
        A=np.array([(s*0.27,1.02,0.02),(s*0.46,1.13,0.06),(s*0.63,1.30,0.10),(s*0.74,1.36,0.16)]); b.add('bark2',tube(smooth([tuple(a) for a in A],0.05),0.013,9),*[tube([tuple(A[2]+(A[3]-A[2])*k),tuple(A[2]+(A[3]-A[2])*k+np.array(d))],0.007,6) for k,d in ((0.1,(s*0.03,0.13,0.03)),(0.6,(s*0.12,0.03,-0.02)),(0.9,(s*0.05,0.11,0.06)))])
    t=np.linspace(0,2*math.pi,seg(60,24)+1)[:-1]; b.add('scarf',tube([(0.012+(0.232+0.012*math.sin(3*a))*math.cos(a),1.195+0.018*math.sin(a+0.6)+0.01*math.sin(4*a),(0.225+0.012*math.cos(5*a))*math.sin(a)) for a in t],0.043,14,closed=True))
    for dx,ln,a in ((0.10,0.40,7),(0.155,0.31,-6)): u=np.linspace(0,1,seg(18,6)+1); w=np.linspace(-0.5,0.5,seg(8,3)+1); P=np.array([[(0.075*q,-ln*v,0.012*math.sin(v*7+dx*30)+0.004*math.cos(q*9)) for q in w] for v in u]); g=grid(P); g=g if g.n[:,2].mean()>0 else Mesh(g.p,-g.n,g.uv,g.t); b.add('scarf',two(fix(g)).rot('x',-9).rot('z',a).move(dx,1.19,0.272))
    b.add('felt',lathe([(0,0.0),(0.275,0.0),(0.285,0.008),(0.275,0.018),(0.158,0.022),(0.150,0.04),(0.152,0.20),(0.160,0.225),(0.150,0.236),(0,0.238)],40).rot('z',-8).rot('x',-5).move(0.03,1.565,-0.01)); b.add('scarf',lathe([(0.1585,0.03),(0.162,0.032),(0.162,0.066),(0.1585,0.068)],40).rot('z',-8).rot('x',-5).move(0.03,1.565,-0.01)); return b
def sled():
    b=Bag(); W=0.30
    for s in (-1,1):
        P=smooth([(s*W/2,0.018,-0.56),(s*W/2,0.018,0.34),(s*W/2,0.09,0.56),(s*W/2,0.27,0.60)],0.10,10); b.add('ash',sweep([(-0.013,-0.013),(0.013,-0.013),(0.013,0.013),(-0.013,0.013)],P,angle=40)); b.add('steel',sweep([(-0.012,-0.0155),(0.012,-0.0155),(0.012,-0.013),(-0.012,-0.013)],P,angle=40)); b.add('ash',*[box((0.022,0.215,0.030),0.004,2).move(s*W/2,0.135,z) for z in (-0.40,-0.04,0.28)])
    b.add('ash',*[box((W+0.05,0.030,0.026),0.004,2).move(0,0.236,z) for z in (-0.40,-0.04,0.28)],*[box((0.036,0.012,1.10),0.004,2).move(x,0.258,-0.06) for x in np.linspace(-0.142,0.142,6)],cyl(0.012,W+0.02,n=14,along='x').move(0,0.27,0.60)); b.add('steel',*[cyl(0.004,0.003,n=10).move(x,0.2655,z) for x in np.linspace(-0.142,0.142,6) for z in (-0.40,-0.04,0.28)])
    b.add('rope',tube(smooth([(-W/2+0.02,0.27,0.60),(-0.10,0.06,0.80),(0.04,0.018,0.92),(0.16,0.03,0.78),(W/2-0.02,0.27,0.60)],0.08,8),0.0055,8)); return b
def skis():
    b=Bag()
    for i,(x,lean) in enumerate(((-0.055,4),(0.075,-5))):
        n=seg(50,14); t=np.linspace(0,1,n+1); LN=1.72; tip=np.clip((t-0.86)/0.14,0,1); w=0.033+0.012*np.abs(2*t-1)**2; w=w*np.clip((1.0-t)/0.05,0,1)**0.5+0.004; y=t*LN; z=0.13*tip**2.1; R=[]
        for a,b0,c in zip(w,y,z): R.append([(-a,b0,c-0.006),(a,b0,c-0.006),(a,b0,c+0.006),(-a,b0,c+0.006)])
        m=[]; Q_=np.array(R)
        for k in range(4): g=grid(np.stack([Q_[:,k],Q_[:,(k+1)%4]],1)); o=(Q_[:,k]+Q_[:,(k+1)%4])/2-Q_.mean(1); g=g if (g.n.reshape(-1,3)@np.array(o[2])).mean()>0 else Mesh(g.p,-g.n,g.uv,g.t); m.append(fix(g))
        k=merge(m); f=lambda q: q.move(0,-0.30,0).rot('x',-8+i*2).rot('z',lean).rot('y',12*i).move(x,0,0.02*i); b.add('ski',f(k)); b.add('ski2',f(box((0.058,0.34,0.0015),0.0005,1).move(0,1.18,0.0068)),f(box((0.05,0.18,0.0015),0.0005,1).move(0,0.42,0.0068))); b.add('blacksteel',f(box((0.062,0.085,0.045),0.008,3).move(0,0.98,0.030)),f(box((0.066,0.10,0.055),0.010,3).move(0,0.66,0.034)),f(box((0.050,0.34,0.012),0.003,2).move(0,0.80,0.011)))
    for s in (-1,1): f=lambda q: q.move(0,-0.16,0).rot('z',s*11).rot('x',-12).move(s*0.24,0,0.06); b.add('steel',f(cyl(0.0085,1.16,r2=0.006,n=14).rot('x',180).move(0,0.60,0))); b.add('blacksteel',f(cyl(0.0155,0.135,r2=0.0175,n=16,bevel=0.004).move(0,1.20,0)),f(lathe([(0.008,0),(0.046,0.004),(0.048,0.008),(0.044,0.012),(0.008,0.010)],24).move(0,0.115,0)),f(tube(smooth([(0.012,1.26,0),(0.05,1.16,0.02),(0.02,1.09,0.02),(-0.012,1.24,0)],0.02,5),0.0035,6)))
    return b
def lantern():
    """a post with a storm lantern on its arm; the lantern shines when it gets dark"""
    b=Bag(); b.add('oldlog',box((0.105,2.35,0.105),0.010,3).move(0,0.92,0),box((0.62,0.075,0.070),0.008,2).move(0.20,1.96,0),box((0.050,0.42,0.050),0.006,2).rot('z',-45).move(0.155,1.80,0)); b.add('iron',tube(smooth([(0.42,1.93,0),(0.42,1.86,0),(0.445,1.84,0),(0.42,1.815,0),(0.40,1.835,0)],0.012,5),0.005,8))
    f=lambda q: q.move(0.42,1.46,0); b.add('blacksteel',f(tube(smooth([(-0.066,0.055,0),(-0.082,0.22,0),(-0.03,0.345,0),(0.03,0.345,0),(0.082,0.22,0),(0.066,0.055,0)],0.05,8),0.0045,8)),f(lathe([(0,0),(0.070,0),(0.076,0.008),(0.074,0.045),(0.050,0.062),(0.034,0.066),(0.034,0.075),(0,0.075)],36)),f(lathe([(0.030,0.215),(0.052,0.220),(0.056,0.232),(0.034,0.252),(0.030,0.275),(0.040,0.282),(0.020,0.300),(0,0.302)],36)),*[f(tube([(x,0.05,z),(x,0.235,z)],0.003,7)) for x,z in ((0.052,0),(-0.052,0),(0,0.052),(0,-0.052))]); b.add('lamp',f(lathe([(0.031,0.075),(0.050,0.110),(0.053,0.145),(0.046,0.185),(0.032,0.215)],32))); return b
def hut(snowy=True):
    """a small log house on a stone foot, its gable to the front"""
    def f():
        b=Bag(); r=np.random.default_rng(31); W,D=5.4,4.8; y0=0.62; h=0.205; rows=11; H=y0+rows*h; pitch=0.44; ov=0.75; top=H+pitch*W/2
        for s in (-1,1):
            for y in (0.10,0.38):
                for ax,LN,o in ((0,W,D/2),(1,D,W/2)):
                    x=-LN/2-0.05
                    while x<LN/2: w=r.uniform(0.34,0.62); k=rock(r,(w*1.05,0.34,0.36),0).move(x+w/2,y,0); k=k.move(0,0,s*o) if ax==0 else k.rot('y',90).move(s*o,0,0); b.add('fieldstone' if r.random()<0.6 else 'fieldstone2',k.tex(1,0,tuple(r.random(2)*2))); x+=w
        b.add('slate',box((W-0.1,y0,D-0.1),0.01,1).move(0,y0/2-0.05,0)); wins=[(-1.45,'z',1),(1.45,'z',1),(-0.9,'x',1),(0.9,'x',1),(0.0,'x',-1),(0.0,'z',-1)]; wy,ww,wh=y0+1.28,0.86,0.86
        def log(a0,a1,y,ax,o,cuts):
            segs=[(a0,a1)]
            for c0,c1 in cuts: segs=[q for (p0,p1) in segs for q in ((p0,min(p1,c0)),(max(p0,c1),p1)) if q[1]-q[0]>0.05]
            for p0,p1 in segs: m=box((p1-p0,h*0.985,0.17),0.028,3 if L.Q else 1).move((p0+p1)/2,y,0).tex(1,0,(r.random()*3,r.random())); m=m.move(0,0,o) if ax=='z' else m.rot('y',90).move(o,0,0); b.add('oldlog',m)
        for k in range(rows):
            y=y0+(k+0.5)*h
            for ax,LN,O in (('z',W,D/2),('x',D,W/2)):
                for s in (-1,1):
                    cuts=[(c-ww/2,c+ww/2) if ax=='z' else (-c-ww/2,-c+ww/2) for c,a,q in wins if a==ax and q==s and abs(y-wy)<wh/2+h*0.3]
                    if ax=='z' and s==1 and y<y0+2.05: cuts.append((-0.46,0.46))
                    log(-LN/2-0.22,LN/2+0.22,y+(0 if ax=='z' else h*0.0),ax,s*O,cuts)
        for s in (-1,1):                                      # boards in the gables
            x=-W/2+0.02
            while x<W/2-0.05: w=r.uniform(0.16,0.23); hh=pitch*(W/2-max(abs(x),abs(x+w))); (hh>0.05) and b.add('board3',box((w-0.008,hh,0.04),0.004,1).move(x+w/2,H+hh/2,s*(D/2+0.03)).tex(1,0,(r.random(),r.random()))); x+=w
        for c,a,q in wins:
            g=[box((ww+0.02,0.06,0.10),0.006,2).move(0,s*(wh/2),0) for s in (-1,1)]+[box((0.06,wh,0.10),0.006,2).move(s*(ww/2-0.02),0,0) for s in (-1,1)]+[box((0.035,wh-0.05,0.05),0.004,1),box((ww-0.05,0.035,0.05),0.004,1)]; pl=lambda m: (m.move(c,wy,D/2) if q>0 else m.rot('y',180).move(c,wy,-D/2)) if a=='z' else (m.rot('y',90*q).move(q*W/2,wy,c)); b.add('white',*[pl(m) for m in g]); b.add('pane',pl(box((ww-0.05,wh-0.05,0.012),0.001,1).move(0,0,-0.02)))
            for s in (-1,1): sh=[box((0.115,wh+0.06,0.03),0.004,1).move((i-1)*0.12,0,0) for i in range(3)]+[box((0.35,0.06,0.02),0.003,1).move(0,j*0.28,0.024) for j in (-1,1)]; b.add('shut',*[pl(m.move(s*(ww/2+0.21),0,0.12)) for m in sh])
            b.add('snow' if snowy else 'board3',pl(pillow(ww+0.1,0.16,0.07,int(c*7)%9,14).move(0,-wh/2+0.03,0.10)) if snowy else pl(box((ww+0.1,0.03,0.16),0.004,1).move(0,-wh/2-0.03,0.08)))
        b.add('board3',*[box((0.145,2.0,0.05),0.005,1).move((i-2.5)*0.15,y0+1.02,D/2+0.02).tex(1,0,(r.random(),r.random())) for i in range(6)],box((1.0,0.10,0.22),0.008,2).move(0,y0+2.08,D/2+0.02)); b.add('iron',box((0.7,0.05,0.012),0.003,1).move(-0.05,y0+0.45,D/2+0.05),box((0.7,0.05,0.012),0.003,1).move(-0.05,y0+1.6,D/2+0.05),cyl(0.02,0.05,n=12,along='z').move(0.33,y0+1.0,D/2+0.07)); b.add('fieldstone',*[box((1.3-0.0*i,0.19,0.34),0.03,3).move(0,0.095+0.19*i,D/2+0.86-0.32*i) for i in range(3)])
        ang=math.degrees(math.atan(pitch)); ln=(W/2+ov)/math.cos(math.radians(ang)); dl=D+2*ov
        for s in (-1,1):
            put_=lambda m: m.rot('z',-s*ang).move(0,top+0.06,0); b.add('oldlog',*[put_(box((0.12,0.15,dl-0.1),0.015,2).rot('y',0).move(s*(ln*f_),-0.10,0)) for f_ in (0.03,0.42,0.76)]); b.add('board3',*[put_(box((ln,0.03,0.24),0.004,1).move(s*ln/2,0.0,-dl/2+0.12+0.25*i)) for i in range(int(dl/0.25))],put_(box((ln,0.17,0.035),0.005,1).move(s*ln/2,-0.03,dl/2+0.01)),put_(box((ln,0.17,0.035),0.005,1).move(s*ln/2,-0.03,-dl/2-0.01)))
            nr=int(ln/0.27)
            for i in range(nr):                              # shingles, row upon row
                z=-dl/2; 
                while z<dl/2-0.02: w=min(r.uniform(0.10,0.20) if L.Q else 0.5,dl/2-z); b.add('shingle',put_(box((0.36,0.016,w-0.005),0.002,0).rot('z',s*2.4).move(s*(ln-0.15-0.27*i),0.030+r.normal(0,0.002),z+w/2)).tex(1,0,(r.random(),r.random()))) if (not snowy or i<2) else None; z+=w
            if snowy: b.add('snow',put_(pillow(ln+0.10,dl+0.16,0.46,5+s,44).move(s*(ln/2+0.02),0.02,0)))
            if snowy: b.add('ice',*[put_(Mesh(*[None]*4) if False else lathe([(0.0,-q),(0.006,-q*0.8),(0.014,-q*0.3),(0.022,0)],9).rot('z',s*ang).move(s*(ln-0.0),-0.02,z)) for z,q in zip(r.uniform(-dl/2+0.1,dl/2-0.1,26),r.gamma(3.0,0.075,26)+0.06)])
        for y in np.arange(H-0.2,top+0.95,0.24): b.add('fieldstone',*[rock(r,(0.36,0.27,0.36),0).move(1.35+sx*0.16,y,-0.9+sz*0.16) for sx in (-1,1) for sz in (-1,1)])
        b.add('slate',box((0.92,0.07,0.92),0.01,1).move(1.35,top+1.02,-0.9)); snowy and b.add('snow',pillow(0.98,0.98,0.26,8,20).move(1.35,top+1.05,-0.9)); return b
    return f
def signpost():
    b=Bag(); b.add('steel',cyl(0.030,2.75,n=24,bevel=0.004).move(0,1.0,0)); 
    for i,(y,a,w) in enumerate(((2.16,20,0.62),(1.96,-155,0.58),(1.76,28,0.50))): o=[(0,-0.075),(w,-0.075),(w+0.075,0),(w,0.075),(0,0.075)]; g=plate(o,0.006,bevel=0.0015,axis='z').move(0.02,0,0.034); b.add('yellow',g.move(0,y,0).rot('y',a)); b.add('char',*[box((q,0.020,0.0012),0.0002,1).move(0.10+q/2,y+dy,0.0382).rot('y',a) for q,dy in ((w*0.62,0.026),(w*0.45,-0.026))])
    b.add('steel',ball(0.034,20).move(0,2.38,0)); return b
# ---------- the desert
FIN.update(zinc=S('galv',0xb9b4aa,1.15,0.6,0.7),rust=S('ironcast',0x9a5a38,1.25,0.25,0.25),greywood=S('timber',0x9d9184,1.25,0.2,gain=0.75),straw=S('timber',0xcaa873,1.2,0.15,gain=0.9),bone=S('render',0xf0e4cc,0.9,0.35),water=dict(map=None,tint=[0.035,0.05,0.05],rough=0.04,gloss=1.0,metal=0,thru=0))
def windpump():
    """a farm wind pump: its tower, the head and the tail vane; the wheel is a thing of its own, for it turns"""
    b=Bag(); H=8.6; leg=lambda sx,sz,y: (sx*(1.05-0.90*y/H),y,sz*(1.05-0.90*y/H)); lv=[0.0,1.9,3.7,5.4,7.0,H]
    for sx in (-1,1):
        for sz in (-1,1): b.add('zinc',tube([leg(sx,sz,y) for y in (-0.3,H)],0.034,8))
    for y in lv[1:-1]:
        c=[leg(sx,sz,y) for sx,sz in ((-1,-1),(1,-1),(1,1),(-1,1))]; b.add('zinc',*[tube([c[k],c[(k+1)%4]],0.018,6) for k in range(4)])
    for y0,y1 in zip(lv,lv[1:]):
        for (ax,az),(bx,bz) in (((-1,-1),(1,-1)),((1,-1),(1,1)),((1,1),(-1,1)),((-1,1),(-1,-1))): b.add('rust',tube([leg(ax,az,y0+0.05),leg(bx,bz,y1)],0.007,5),tube([leg(bx,bz,y0+0.05),leg(ax,az,y1)],0.007,5))
    b.add('greywood',box((0.95,0.04,0.95),0.006,1).move(0,H-0.75,0)); b.add('zinc',*[cyl(0.012,0.34,n=8,along='x').move(leg(1,1,y)[0]-0.0,y,leg(1,1,y)[2]+0.03) for y in np.arange(0.5,H-0.9,0.33)]); b.add('rust',cyl(0.016,H-0.2,n=10).move(0,H/2-0.3,0),lathe([(0,-0.22),(0.15,-0.20),(0.17,-0.05),(0.17,0.16),(0.12,0.26),(0,0.28)],24).move(0,H+0.24,0),cyl(0.045,0.62,n=16,along='z').move(0,H+0.28,0.26))
    b.add('zinc',tube([(0,H+0.28,-0.15),(0,H+0.30,-2.1)],0.022,8),tube([(0,H+0.14,-0.15),(0,H+0.30,-1.5)],0.012,6),plate([(-0.02,-1.35),(0.34,-1.55),(0.42,-2.75),(-0.34,-2.75),(-0.26,-1.55)],0.004,bevel=0.0008,axis='x').rot('z',90).move(0,H+0.28,0) if False else merge(box((0.006,0.30,0.55),0.001,1).move(0,H+0.30,-1.75),box((0.006,0.62,0.72),0.001,1).move(0,H+0.30,-2.38))); b.add('plain_red',box((0.0075,0.13,0.70),0.001,1).move(0,H+0.30,-2.38)); return b
def pumpwheel():
    b=Bag(); R1,R0=1.28,0.42; n=18
    for k in range(n):
        a=2*math.pi*k/n; m=seg(7,3); P=np.array([[(( -0.5+q)*(0.13+0.19*u),R0+(R1-R0)*u,0.035*math.sin((q-0.5)*2.6)*(0.4+0.6*u)+(q-0.5)*0.16) for q in np.linspace(0,1,m+1)] for u in np.linspace(0,1,seg(5,2)+1)]); g=grid(P); b.add('zinc',two(fix(g)).rot('z',-math.degrees(a)))
    for r in (0.52,1.10): b.add('zinc',tube([(r*math.cos(a),r*math.sin(a),0.0) for a in np.linspace(0,2*math.pi,seg(60,24)+1)[:-1]],0.010,6,closed=True))
    b.add('rust',*[tube([(0.06*math.cos(a),0.06*math.sin(a),z),(1.10*math.cos(a),1.10*math.sin(a),0.0)],0.008,6) for a in np.linspace(0,2*math.pi,7)[:-1] for z in (-0.09,0.09)],cyl(0.075,0.26,n=20,along='z',bevel=0.01)); return b
def tank():
    b=Bag(); R,H=1.55,0.68; pr=[(R,0.0)]+[(R+0.012*math.sin(y*46),y) for y in np.linspace(0.03,H-0.05,seg(40,10))]+[(R+0.018,H-0.02),(R+0.018,H),(R-0.018,H),(R-0.018,H-0.03),(R-0.02,0.05),(0,0.05)]; b.add('zinc',lathe(pr,72)); b.add('water',lathe([(R-0.02,H-0.10),(0,H-0.10)][::-1],48) if False else up(grid(np.array([[(q*(R-0.02)*math.cos(a),H-0.11,q*(R-0.02)*math.sin(a)) for a in np.linspace(0,2*math.pi,49)] for q in (0.0,1.0)])))); b.add('rust',tube(smooth([(0,0.2,-2.1),(0,1.05,-2.1),(0,1.05,-1.35),(0,0.90,-1.35)],0.08,6),0.022,10)); return b
def wirefence():
    b=Bag(); r=np.random.default_rng(14); lean=r.normal(0,3,2); P=[(0.012*math.sin(y*4),y,0.018*math.sin(y*2.3)) for y in np.linspace(-0.3,1.28,seg(12,5))]; b.add('greywood',tube(P,0.052,seg(14,8)).rot('z',lean[0]).rot('x',lean[1])); 
    for y in (0.42,0.76,1.10):
        t=np.linspace(0,1,seg(24,8)); b.add('rust',tube([(3.4*x,y-0.10*4*x*(1-x)*(0.5+0.5*y),0.05) for x in t],0.0026,5)); b.add('rust',*[tube([(3.4*x-0.012,y-0.10*4*x*(1-x)*(0.5+0.5*y)-0.022,0.05-0.012),(3.4*x+0.012,y-0.10*4*x*(1-x)*(0.5+0.5*y)+0.022,0.05+0.012)],0.0016,4) for x in np.linspace(0.04,0.96,20 if L.Q else 6)])
    return b
def cartwheel():
    b=Bag(); R=0.58; pr=[(-0.028,-0.024),(0.028,-0.024),(0.028,0.024),(-0.028,0.024)]; a=np.linspace(0,2*math.pi,seg(72,24)+1)[:-1]
    ring=lambda q,w,h: lathe([(q-h,-w),(q+h,-w),(q+h,w),(q-h,w),(q-h,-w)],seg(72,24)).rot('x',90); b.add('greywood',ring(R,0.026,0.032)); b.add('rust',ring(R+0.036,0.028,0.004)); b.add('greywood',*[tube([(0.07*math.cos(q),0.07*math.sin(q),0),(R*math.cos(q),R*math.sin(q),0)],0.017,10) for q in np.linspace(0,2*math.pi,13)[:-1]],lathe([(0,-0.13),(0.05,-0.13),(0.075,-0.06),(0.085,0),(0.075,0.06),(0.05,0.13),(0,0.13)],28).rot('x',90)); b.add('rust',*[ring(0.066,0.012,0.012).move(0,0,z) for z in (-0.085,0.085)]); return b
def skull():
    """a cow's skull, bleached by the sun"""
    from skimage.measure import marching_cubes
    h=0.0055 if L.Q else 0.016; ax=lambda a,b_: np.arange(a,b_,h); X,Y,Z=np.meshgrid(ax(-0.17,0.17),ax(-0.10,0.14),ax(-0.30,0.27),indexing='ij'); el=lambda c,r,p=2.0: ((np.abs(X-c[0])/r[0])**p+(np.abs(Y-c[1])/r[1])**p+(np.abs(Z-c[2])/r[2])**p)**(1/p)-1; X0=np.abs(X); es=lambda c,r: (((X0-c[0])/r[0])**2+((Y-c[1])/r[1])**2+((Z-c[2])/r[2])**2)**0.5-1; sm=lambda a,b_,k: (lambda q: b_+(a-b_)*q-k*q*(1-q))(np.clip(0.5+0.5*(b_-a)/k,0,1))
    d=el((0,0.035,-0.16),(0.105,0.080,0.110)); d=sm(d,el((0,0.022,0.02),(0.070,0.058,0.20)),0.35); d=sm(d,el((0,0.0,0.20),(0.052,0.036,0.075)),0.3); d=sm(d,es((0.105,0.045,-0.10),(0.038,0.040,0.060)),0.3); d=np.maximum(d,-(es((0.098,0.050,-0.085),(0.034,0.036,0.040)))*0.9); d=np.maximum(d,-(es((0.022,0.034,0.225),(0.017,0.022,0.060)))*0.9); d=np.maximum(d,-(el((0,-0.075,0.05),(0.045,0.055,0.24)))*0.8); d=d+0.05*noise(np.stack([X,Y,Z],-1),26,3,2)
    v,f,_,_=marching_cubes(d.astype(np.float32),0,spacing=(h,h,h)); v=v+np.array([-0.17,-0.10,-0.30]); a,b1,c=v[f[:,0]],v[f[:,1]],v[f[:,2]]; f=f if np.einsum('ij,ij->i',a,np.cross(b1,c)).sum()>0 else f[:,::-1]; b=Bag(); b.add('bone',shade(v,f,70))
    for s in (-1,1): P=smooth([(s*0.09,0.075,-0.215),(s*0.19,0.090,-0.235),(s*0.29,0.135,-0.215),(s*0.335,0.225,-0.165),(s*0.330,0.300,-0.120)],0.09,8); n=len(P); b.add('greywood',merge(*[tube([P[i],P[i+1]],0.030*(1-0.88*(i/(n-1))**1.3)+0.002,12,round_end=True) for i in range(n-1)]))
    return b
def tumbleweed():
    b=Bag(); r=np.random.default_rng(23); n=150 if L.Q else 46; tw=[]
    for k in range(n):
        d=PR.unit(r.normal(0,1,3)); e=PR.unit(np.cross(d,r.normal(0,1,3))); R0,R1=r.uniform(0.02,0.16),r.uniform(0.40,0.50); t=np.linspace(0,1,seg(9,4)); w=r.uniform(0.9,1.9); P=[tuple((R0+(R1-R0)*q**0.7)*(d*math.cos(w*q)+e*math.sin(w*q))) for q in t]; tw.append(tube(P,0.0042,5 if L.Q else 3,cap=False))
        if L.Q:
            for j in range(2): i=int(r.integers(4,8)); p=np.array(P[i]); g=PR.unit(np.cross(p,r.normal(0,1,3)))*r.uniform(0.07,0.14); tw.append(tube([tuple(p),tuple(p*0.99+g*0.6),tuple(p*0.97+g)],0.0026,4,cap=False))
    b.add('straw',*tw); return b
# ---------- the lake
FIN.update(chairwood=S('timber',0xb98a5c,1.05,0.4,gain=0.9),canoe_red=S('satin',0xa8261c,0.65,0.9),canoe_in=S('cab_oak',0xd8ab72,0.85,0.7),reed=dict(map=None,tint=[0.23,0.20,0.075],rough=0.7,gloss=0.3,metal=0,thru=0.5),reed2=dict(map=None,tint=[0.34,0.25,0.11],rough=0.7,gloss=0.3,metal=0,thru=0.5),cattail=S('cloth_wool',0x6b3c1d,1.0,0.1),ashes=S('powder',0x8a8580,1.2,0.05),burnt=S('bark',0x3c3632,1.2,0.1),d_body=S('cloth_wool',0x9a9288,0.9,0.25),d_side=S('cloth_wool',0xc8c4bc,0.9,0.25),d_breast=S('cloth_wool',0x5a3420,0.9,0.3),d_head=dict(map=None,tint=[0.012,0.075,0.040],rough=0.35,gloss=1.0,metal=0.35,thru=0),d_white=S('satin',0xf2f2ee,1.0,0.3),d_bill=S('satin',0xd9b53a,0.7,0.6),d_black=S('satin',0x16161a,0.8,0.5),d_hen=S('hessian',0x9a7650,1.0,0.2),d_hen2=S('hessian',0xc09a6a,1.0,0.2))
def adirondack():
    """a deep chair of planks to sit in by the water"""
    b=Bag(); W=0.56; w=[]
    for s in (-1,1):
        w+=[plate([(-0.50,0.02),(0.36,0.31),(0.36,0.385),(0.26,0.40),(-0.50,0.115)],0.024,bevel=0.004,axis='x').move(s*(W/2+0.012),0,0) if False else sweep([(-0.012,-0.045),(0.012,-0.045),(0.012,0.045),(-0.012,0.045)],[(s*(W/2+0.012),0.05,-0.52),(s*(W/2+0.012),0.335,0.34)],angle=30)]
        w+=[box((0.026,0.56,0.095),0.004,2).move(s*(W/2+0.038),0.28,0.31),box((0.135,0.024,0.74),0.014,3).move(s*(W/2+0.055),0.575,0.02),box((0.026,0.42,0.060),0.004,2).rot('x',14).move(s*(W/2+0.030),0.375,-0.22)]
    for i in range(6): z=0.335-i*0.083; y=0.385-0.333*(0.34-z)*1.0; w.append(box((W+0.03,0.020,0.074),0.004,2).rot('x',-18.4).move(0,y+0.012,z).tex(1,0,(i*0.31,i*0.17)))
    n=7
    for i in range(n): x=(i-(n-1)/2)*0.079; h=0.86-0.10*abs(i-(n-1)/2)**1.6*0.35; pl=plate(poly_round([(-0.034,0),(0.034,0),(0.034,h),(-0.034,h)],0.022,5),0.018,bevel=0.003,axis='z'); w.append(pl.rot('z',-x*18).rot('x',-24).move(x*0.86,0.19,-0.115).tex(1,0,(i*0.23,i*0.41)))
    w+=[box((W+0.05,0.022,0.065),0.004,2).rot('x',-24).move(0,0.36,-0.205),box((W-0.05,0.022,0.055),0.004,2).rot('x',-24).move(0,0.79,-0.395)]; b.add('chairwood',*w); return b
def campfire():
    """a ring of stones, and what is left of last night's fire"""
    b=Bag(); r=np.random.default_rng(6); n=13; b.add('fieldstone',*[rock(r,(r.uniform(0.20,0.30),r.uniform(0.15,0.21),r.uniform(0.18,0.25)),0).rot('y',r.uniform(0,360)).move(0.55*math.cos(a),0.05,0.55*math.sin(a)).tex(1,0,tuple(r.random(2)*2)) for a in np.linspace(0,2*math.pi,n+1)[:-1]+r.normal(0,0.04,n)])
    k=seg(26,10); q=np.linspace(0,1,seg(8,4)+1); a=np.linspace(0,2*math.pi,k+1); b.add('ashes',up(grid(np.array([[(0.50*u*math.cos(t),0.055*(1-u**2)+0.012*math.sin(9*t+u*8)*u+0.012,0.50*u*math.sin(t)) for t in a] for u in q]))))
    for i in range(5): t=i*1.256+0.3; P=[(0.06*math.cos(t),0.30-0.0*i,0.06*math.sin(t)),(0.40*math.cos(t),0.065,0.40*math.sin(t))]; b.add('burnt',tube(P,0.038-0.004*(i%2),12))
    for s,ln,tt in ((1.45,1.35,0.3),(-1.45,1.2,-0.4)): b.add('bark2',cyl(0.165,ln,n=30,along='x',bevel=0.012).rot('y',90+tt*30).move(s,0.13,0.1)); b.add('ends',*[cyl(0.155,0.006,n=30,along='x').move(e*ln/2,0,0).rot('y',90+tt*30).move(s,0.13,0.1) for e in (-1,1)])
    return b
def canoe():
    b=Bag(); LN=4.7; n=seg(56,18); K=seg(16,8); st=np.linspace(0,1,n+1); half=lambda t: 0.44*np.clip(1-abs(2*t-1)**2.3,0,1)**0.85+0.004; sheer=lambda t: 0.34+0.23*abs(2*t-1)**3.2; keel=lambda t: 0.0+0.10*np.clip((abs(2*t-1)-0.90)/0.10,0,1)**1.6; out=[]
    for sg,off in ((1,0.0),(-1,-0.012)):
        R=[]
        for t in st: z=(t-0.5)*LN; w=max(0.003,half(t)+off); R.append([(w*np.sign(u)*abs(u)**0.62*(1.0+0.05*math.sin(math.pi*abs(u))),keel(t)-off+(sheer(t)-keel(t))*abs(u)**2.6,z) for u in np.linspace(-1,1,2*K+1)])
        g=grid(np.array(R)); o=g.p*(1,0,0)+np.array([0,-0.35,0]); g=fix(g if ((g.n*o).sum(1).mean()>0)==(sg>0) else Mesh(g.p,-g.n,g.uv,g.t)); b.add('canoe_red' if sg>0 else 'canoe_in',g)
    for s in (-1,1): b.add('ash',tube([(s*half(t),sheer(t)+0.004,(t-0.5)*LN) for t in st],0.014,10))
    b.add('ash',*[box((2*half(t)-0.01,0.022,w),0.005,2).move(0,sheer(t)-0.045,(t-0.5)*LN) for t,w in ((0.22,0.20),(0.50,0.06),(0.77,0.20))],*[tube([(s*half(t)*np.sign(1)*abs(u)**0.62*0.985,keel(t)+0.014+(sheer(t)-keel(t))*abs(u)**2.6,(t-0.5)*LN) for u in np.linspace(0,1,9)],0.006,6) for s in (-1,1) for t in np.linspace(0.08,0.92,seg(22,8))])
    f=lambda q: q.rot('x',86).rot('y',4).move(0.10,0.30,0.25); b.add('ash',f(cyl(0.015,1.15,n=14)),f(box((0.185,0.50,0.012),0.006,3).move(0,-0.78,0)),f(cyl(0.022,0.09,n=14,along='x',bevel=0.006).move(0,0.60,0))); return b
def reeds():
    b=Bag(); r=np.random.default_rng(17); n=110 if L.Q else 34; A,B_=[],[]
    for i in range(n):
        a=r.uniform(0,6.28); q=0.42*math.sqrt(r.random()); h=r.uniform(1.0,1.9); lean=r.uniform(0.05,0.42)*(1 if i%5 else 2.2); da=r.uniform(0,6.28); t=np.linspace(0,1,seg(7,3)+1); P=np.array([(q*math.cos(a)+lean*math.cos(da)*u**2.2,-0.45+(h+0.45)*(u-0.16*lean*u**3),q*math.sin(a)+lean*math.sin(da)*u**2.2) for u in t]); side=np.array([-math.sin(da),0,math.cos(da)]); w=0.0095*(1-t**3)[:,None]+0.0008; g=grid(np.stack([P-side*w,P,P+side*w],1)); (A if r.random()<0.55 else B_).append(two(g))
    b.add('reed',*A); b.add('reed2',*B_)
    for i in range(9 if L.Q else 4): a=r.uniform(0,6.28); q=0.38*math.sqrt(r.random()); h=r.uniform(1.35,1.95); x,z=q*math.cos(a),q*math.sin(a); dx,dz=r.normal(0,0.07,2); b.add('reed2',tube([(x,-0.4,z),(x+dx*0.4,h*0.6,z+dz*0.4),(x+dx,h,z+dz)],0.0042,6)); b.add('cattail',lathe([(0,-0.10),(0.010,-0.098),(0.0135,-0.08),(0.0135,0.075),(0.009,0.092),(0.0025,0.098),(0.0018,0.17),(0,0.172)],12).move(x+dx,h+0.05,z+dz))
    return b
def duck(hen=False):
    """a mallard, afloat: the water line is at y = 0, the beak looks to +z"""
    def f():
        b=Bag(); n=seg(34,14); t=np.linspace(0,1,seg(26,12)+1); BD,SD,BR=('d_hen','d_hen2','d_hen') if hen else ('d_body','d_side','d_breast')
        def body(t0,t1,fin,lo=-1.0,hi=1.0,off=0.0):
            R=[]
            for u in np.linspace(t0,t1,max(3,int(len(t)*(t1-t0)))): z=-0.215+0.36*u; w=0.082*math.sin(math.pi*min(1,u*0.93+0.05))**0.62*(1-0.25*(u<0.2)*(0.2-u)/0.2); hh=0.074*math.sin(math.pi*min(1,u*0.88+0.09))**0.55; y=0.028+0.050*max(0,(0.22-u)/0.22)**1.5+0.012*max(0,(u-0.75)/0.25); R.append([((w+off)*math.cos(a)*(1),y+(hh+off)*math.sin(a),z) for a in np.linspace(lo*math.pi/2 if False else 0,2*math.pi,n+1)[:-1]])
            return R
        full=body(0.0,1.0,None); m=loft([[(p[0],p[2],-p[1]) for p in r_] for r_ in full]).rot('x',90) if False else None
        P=np.array(full); g=grid(np.concatenate([P,P[:,:1]],1)); c=P.mean(1); o=g.p-np.array([0,0.03,0]); g=fix(g if (g.n*o*(1,1,0)).sum(1).mean()>0 else Mesh(g.p,-g.n,g.uv,g.t)); cz=g.p[g.t].mean(1); part=lambda k: Mesh(g.p,g.n,g.uv,g.t[k]); front=cz[:,2]>0.055; back_=(cz[:,1]>0.055)&~front; b.add(BR,part(front)); b.add(BD,part(back_)); b.add(SD,part(~front&~back_))
        neck=tube(smooth([(0,0.045,0.105),(0,0.10,0.135),(0,0.155,0.140)],0.03,8),0.027,seg(20,10)); head=ball(0.0385,seg(30,14),(0.88,0.95,1.18)).move(0,0.180,0.150); HD='d_hen2' if hen else 'd_head'; b.add(HD,head); lo_=[(0,0.10,0.135),(0,0.155,0.140)]
        b.add(HD if hen else 'd_head',tube([(0,0.118,0.137),(0,0.165,0.142)],0.0275,seg(20,10))); b.add(BR,tube([(0,0.04,0.10),(0,0.075,0.122),(0,0.108,0.134)],0.030,seg(20,10)))
        if not hen: b.add('d_white',tube([(0,0.106,0.1335),(0,0.119,0.137)],0.0295,seg(20,10)))
        b.add('d_bill',lump(ball(0.018,seg(20,10),(0.82,0.36,1.75)),0.0,1,1).move(0,0.172,0.214)); b.add('d_black',*[ball(0.0052,10).move(s*0.0305,0.190,0.168) for s in (-1,1)])
        tail=plate([(-0.030,0),(0.030,0),(0.012,-0.085),(-0.012,-0.085)],0.006,bevel=0.002,axis='y').rot('x',18).move(0,0.076,-0.195); b.add('d_hen2' if hen else 'd_white',tail)
        for s in (-1,1): w=lump(ball(0.05,seg(24,12),(0.28,0.62,2.35)),0.0,1,1).rot('y',-s*4).rot('x',-6).move(s*0.066,0.062,-0.055); b.add(BD,w)
        if not hen: b.add('d_black',*[tube(smooth([(0.006*s,0.090,-0.19),(0.008*s,0.112,-0.215),(0.006*s,0.124,-0.195)],0.012,6),0.0035,7) for s in (-1,1)])
        return b
    return f
# ---------- the garden
FIN.update(toro=S('granite_broken',0xb0ada2,1.1,0.25,gain=1.15),vermil=S('satin',0xc43c1f,0.75,0.8,gain=0.95),sumi=S('satin',0x1e1b19,0.6,0.9),bronze=S('brushed',0x6a5c46,1.1,0.8,0.8),plaster=S('render',0xf6f1e6,1.0,0.1),kawara=S('concrete',0x5c646d,0.85,0.7,gain=0.8),cedar=S('timber',0x6b4a30,1.1,0.4,gain=0.8),cedar_grey=S('timber',0x8f8273,1.15,0.3,gain=0.75),bark_roof=S('timber',0x6f5a48,1.25,0.15,gain=0.6),
    shoji=dict(map=None,tint=[0.74,0.71,0.63],rough=0.9,gloss=0.05,metal=0,thru=0.35,glow=[1.0,0.64,0.32]),chochin=dict(map=None,tint=[0.62,0.085,0.045],rough=0.8,gloss=0.1,metal=0,thru=0.5,glow=[1.25,0.26,0.10]))
hexa=lambda pr: lathe(pr,6,20)
def fire(b,y,r,h):                                           # where the light is: posts, a sill and a lintel round a core that shines
    b.add('toro',*[cyl(0.030,h,n=10).move(r*math.cos(a),y+h/2,r*math.sin(a)) for a in np.linspace(0,2*math.pi,7)[:-1]],*[box((r*0.95,h,0.030),0.004,1).rot('y',-math.degrees(a)+90).move(r*0.87*math.cos(a),y+h/2,r*0.87*math.sin(a)) for a in (math.pi/6+math.pi/3*k for k in (1,4))],*[tube([(r*0.98*math.cos(a),y+q,r*0.98*math.sin(a)) for a in np.linspace(0,2*math.pi,7)[:-1]],0.022,6,closed=True) for q in (0.02,h-0.02)]); b.add('lamp',lathe([(0,y+0.02),(r*0.52,y+0.03),(r*0.52,y+h-0.03),(0,y+h-0.02)],18))
def toro():
    """a stone lantern of the Kasuga kind"""
    b=Bag(); b.add('toro',hexa([(0,-0.05),(0.33,-0.05),(0.33,0.10),(0.28,0.14),(0.255,0.20),(0,0.20)]),lathe([(0.25,0.20),(0.225,0.255),(0.17,0.30),(0,0.30)],30),lathe([(0.128,0.29),(0.120,0.60),(0.152,0.625),(0.152,0.70),(0.120,0.725),(0.124,1.05),(0,1.05)],30),lathe([(0.12,1.03),(0.20,1.09),(0.255,1.14),(0,1.14)],30),hexa([(0,1.13),(0.285,1.13),(0.30,1.16),(0.30,1.235),(0.24,1.255),(0,1.255)])); fire(b,1.25,0.185,0.285)
    b.add('toro',hexa([(0,1.88),(0.075,1.87),(0.12,1.80),(0.20,1.725),(0.32,1.665),(0.425,1.635),(0.440,1.600),(0.430,1.560),(0.22,1.535),(0,1.535)]),lathe([(0,1.85),(0.080,1.86),(0.094,1.90),(0.050,1.935),(0.080,1.985),(0.078,2.04),(0.030,2.105),(0,2.13)],26))
    for k in range(6): a=math.pi/3*k; c,s=math.cos(a),math.sin(a); q=[(0.395,1.605),(0.435,1.640),(0.455,1.690),(0.430,1.725),(0.400,1.705),(0.415,1.680)]; b.add('toro',tube([(r*c,y,r*s) for r,y in smooth([(r,y,0) for r,y in q],0.01,3)] if False else [(r*c,y,r*s) for r,y in q],0.026,8))
    return b
def yukimi():
    """a low lantern with a wide roof, for the snow to lie on, by the water"""
    b=Bag()
    for k in range(3): a=2*math.pi/3*k+0.4; c,s=math.cos(a),math.sin(a); b.add('toro',tube([(r*c,y,r*s) for r,y in ((0.40,-0.10),(0.39,0.08),(0.33,0.24),(0.22,0.34),(0.12,0.38))],0.058,10))
    b.add('toro',hexa([(0,0.34),(0.33,0.36),(0.36,0.39),(0.36,0.445),(0.29,0.465),(0,0.465)])); fire(b,0.46,0.205,0.215); b.add('toro',hexa([(0,0.89),(0.07,0.885),(0.16,0.85),(0.34,0.80),(0.56,0.755),(0.66,0.735),(0.672,0.71),(0.65,0.680),(0.26,0.672),(0,0.672)]),lathe([(0,0.87),(0.060,0.88),(0.070,0.905),(0.045,0.93),(0.064,0.97),(0.022,1.02),(0,1.03)],24)); return b
def archbridge():
    b=Bag(); r=np.random.default_rng(3); LN,W,H=9.6,1.95,1.30; Y=lambda x: H*(1-(2*x/LN)**2); sl=lambda x: math.degrees(math.atan(-8*H*x/LN**2)); n=60
    b.add('deck',*[box((0.150,0.045,W-0.14),0.005,2 if L.Q else 1).rot('z',sl(x)).move(x,Y(x)+r.normal(0,0.002),0).tex(1,0,(r.random()*2,r.random())) for x in np.linspace(-LN/2+0.08,LN/2-0.08,n)])
    X=np.linspace(-LN/2-0.05,LN/2+0.05,seg(48,16)+1); pr=lambda a,h: [(-a,-h),(a,-h),(a,h),(-a,h)]
    for s in (-1,1):
        z=s*(W/2-0.05); b.add('vermil',sweep(pr(0.055,0.12),[(x,Y(x)-0.13,z) for x in X],angle=40),sweep(pr(0.045,0.032),[(x,Y(x)+0.44,z) for x in X],angle=40),sweep(pr(0.022,0.030),[(x,Y(x)+0.22,z) for x in X],angle=40),tube([(x,Y(x)+0.76,z) for x in np.linspace(-LN/2+0.05,LN/2-0.05,seg(48,16)+1)],0.050,16))
        for i,x in enumerate(np.linspace(-LN/2+0.05,LN/2-0.05,7)): big=i in (0,3,6); h=1.02 if big else 0.76; b.add('vermil',cyl(0.066 if big else 0.045,h+0.30,n=22,bevel=0.006).move(x,Y(x)+h/2-0.15,z)); big and b.add('bronze',lathe([(0.071,0),(0.071,0.13),(0.050,0.155),(0.048,0.175),(0.070,0.20),(0.078,0.235),(0.060,0.285),(0.022,0.325),(0,0.345)],24).move(x,Y(x)+h-0.02,z))
        b.add('vermil',*[box((0.05,0.20,0.05),0.004,1).move(x,Y(x)+0.33,z) for x in np.linspace(-LN/2+0.45,LN/2-0.45,22)])
    for x in (-2.6,0.0,2.6): b.add('vermil',box((0.14,0.16,W+0.25),0.010,2).move(x,Y(x)-0.33,0),*[cyl(0.082,Y(x)+1.9,n=20).move(x,Y(x)-0.35-(Y(x)+1.9)/2,s*(W/2-0.16)) for s in (-1,1)])
    return b
def wallbay():
    """three metres of garden wall: stones, white plaster between dark posts, and a coping of grey tiles"""
    b=Bag(); r=np.random.default_rng(9); W=3.0; x=-W/2
    while x<W/2-0.02: w=min(r.uniform(0.30,0.62),W/2-x); b.add('toro',*[box((w-0.012,0.40,0.40),0.028,3 if L.Q else 1).move(x+w/2,0.10,0).tex(1,0,tuple(r.random(2)*2))]); x+=w
    b.add('plaster',box((W,1.34,0.24),0.004,1).move(0,0.97,0)); b.add('cedar',box((0.15,1.45,0.30),0.008,2).move(-W/2,1.0,0),box((W+0.02,0.13,0.34),0.008,2).move(0,1.67,0),box((W+0.02,0.10,0.27),0.008,2).move(0,0.36,0),*[box((0.055,0.055,0.92),0.004,1).move(q,1.765,0) for q in np.arange(-W/2+0.15,W/2,0.30)])
    b.add('kawara',*[box((W+0.01,0.022,0.50),0.003,1).rot('x',s*25).move(0,1.885,s*0.235) for s in (-1,1)],cyl(0.078,W+0.01,n=20,along='x').move(0,2.02,0),box((W+0.01,0.07,0.15),0.004,1).move(0,1.975,0)); nt=15 if L.Q else 8
    for s in (-1,1): b.add('kawara',*[cyl(0.034,0.50,n=12 if L.Q else 6,along='z').rot('x',s*25).move(q,1.905,s*0.235) for q in np.linspace(-W/2+W/nt/2,W/2-W/nt/2,nt)],*[cyl(0.044,0.022,n=14 if L.Q else 6,along='z').rot('x',s*25).move(q,1.800,s*0.470) for q in np.linspace(-W/2+W/nt/2,W/2-W/nt/2,nt)])
    return b
def teahouse():
    b=Bag(); r=np.random.default_rng(15); W,D,F=4.9,3.9,0.52; H=2.55; EX,EZ=W/2+1.35,D/2+1.65; zc=0.35
    b.add('toro',*[rock(r,(0.36,0.24,0.36),0,0.8).move(x,0.02,z).tex(1,0,tuple(r.random(2)*2)) for x in np.linspace(-W/2,W/2,4) for z in (-D/2,0,D/2,D/2+1.0)],rock(r,(1.1,0.26,0.55),0,0.9).move(0.55,0.08,D/2+1.55)); post=lambda x,z,y0=0.1,y1=F+H: box((0.115,y1-y0,0.115),0.008,2).move(x,(y0+y1)/2,z)
    b.add('cedar',*[post(x,z) for x in (-W/2,-W/6,W/6,W/2) for z in (-D/2,D/2)],*[post(s*W/2,0) for s in (-1,1)],*[post(x,D/2+1.0,0.1,F+2.28) for x in (-W/2,-W/6,W/6,W/2)],*[box((W+0.4,0.15,0.11),0.008,2).move(0,F+q,s*D/2) for s in (-1,1) for q in (H-0.05,1.86,-0.06)],*[box((0.11,0.15,D+0.4),0.008,2).move(s*W/2,F+q,0) for s in (-1,1) for q in (H-0.05,1.86,-0.06)],box((W+0.6,0.14,0.11),0.008,2).move(0,F+2.22,D/2+1.0),box((W+0.3,0.13,0.10),0.008,2).move(0,F-0.10,D/2+1.0))
    b.add('cedar_grey',*[box((W+0.25,0.032,0.118),0.004,1).move(0,F,D/2+0.10+0.124*i).tex(1,0,(r.random(),r.random())) for i in range(8)]); b.add('board3',box((W,0.04,D),0.004,1).move(0,F-0.02,0))
    b.add('plaster',box((W-0.1,H-0.05,0.06),0.002,1).move(0,F+H/2,-D/2),box((0.06,H-0.05,D-0.1),0.002,1).move(W/2,F+H/2,0),box((0.06,H-0.05,D-0.1),0.002,1).move(-W/2,F+H/2,0),box((W-0.1,H-1.95,0.05),0.002,1).move(0,F+(H+1.93)/2,D/2))
    pw=(W-0.36)/4
    for i in range(4):                                       # sliding doors of paper
        x=-W/2+0.18+pw*(i+0.5); z=D/2+0.012*(1 if i in (1,2) else -1); b.add('shoji',box((pw-0.05,1.74,0.006),0.001,1).move(x,F+0.92,z-0.008)); b.add('cedar',*[box((0.034,1.80,0.030),0.003,1).move(x+s*(pw/2-0.02),F+0.92,z) for s in (-1,1)],*[box((pw-0.02,0.042,0.030),0.003,1).move(x,F+0.92+q,z) for q in (-0.88,0.88)],*[box((0.009,1.72,0.014),0.001,0).move(x+(k-1)*pw/4 if False else x+(k-1)*(pw-0.07)/4*1.0,F+0.92,z+0.004) for k in range(3)],*[box((pw-0.07,0.009,0.014),0.001,0).move(x,F+0.92-0.72+0.206*k,z+0.004) for k in range(8)],box((pw-0.06,0.26,0.016),0.002,1).move(x,F+0.19,z))
    for s in (-1,1):                                         # a round window in either side
        t=np.linspace(0,2*math.pi,seg(48,20)+1)[:-1]; b.add('cedar',tube([(s*(W/2+0.035),F+1.32+0.56*math.sin(a),0.56*math.cos(a)) for a in t],0.034,10,closed=True)); b.add('shoji',cyl(0.55,0.01,n=48,along='x').move(s*(W/2+0.036),F+1.32,0)); b.add('cedar',*[box((0.014,2*math.sqrt(max(0,0.3025-q*q)),0.014),0.001,0).move(s*(W/2+0.048),F+1.32,q) for q in (-0.33,-0.11,0.11,0.33)],*[box((0.014,0.014,2*math.sqrt(max(0,0.3025-q*q))),0.001,0).move(s*(W/2+0.048),F+1.32+q,0) for q in (-0.33,-0.11,0.11,0.33)])
    # the roof: hipped, a little hollow, its corners turned up, laid with bark
    nx,nz=seg(84,26),seg(72,22); u=np.linspace(-1,1,nx+1); v=np.linspace(-1,1,nz+1); U,V=np.meshgrid(u,v); dd=np.minimum((1-np.abs(U))*EX,(1-np.abs(V))*EZ); t=dd/EZ; up_=1.72*(0.62*t+0.38*t**1.9); step=0.018*(dd/0.115-np.floor(dd/0.115)); cor=0.26*(np.abs(U)*np.abs(V))**5; Yr=F+2.18+up_-step*(1 if L.Q else 0)+cor; P=np.stack([U*EX,Yr,V*EZ+zc],2); b.add('bark_roof',up(grid(P,np.stack([P[...,0],P[...,2]],2)))); q=[(u_*EX,F+2.18+0.26*(abs(u_)*abs(v_))**5-0.005,v_*EZ+zc) for u_,v_ in [(a,-1) for a in np.linspace(-1,1,25)]+[(1,a) for a in np.linspace(-1,1,25)][1:]+[(a,1) for a in np.linspace(1,-1,25)][1:]+[(-1,a) for a in np.linspace(1,-1,25)][1:-1]]; b.add('cedar',sweep([(-0.022,-0.075),(0.022,-0.075),(0.022,0.030),(-0.022,0.030)],q,closed=True,angle=30))
    Ps=P.copy(); Ps[...,1]=F+2.16+0.26*(np.abs(U)*np.abs(V))**5+np.minimum(dd*0.30,0.5); g=grid(Ps); g=g if g.n[:,1].mean()<0 else Mesh(g.p,-g.n,g.uv,g.t[:,::-1]); b.add('board3',g); b.add('cedar',*[box((0.055,0.07,1.45),0.004,1).rot('x',s*-17).move(x,F+2.30,s*(EZ-0.78)+zc) for s in (-1,1) for x in np.arange(-EX+0.35,EX-0.3,0.36)])
    rl=EX-EZ+0.32; b.add('kawara',box((2*rl,0.16,0.26),0.015,2).move(0,F+2.18+1.72+0.04,zc),cyl(0.085,2*rl+0.06,n=20,along='x').move(0,F+2.18+1.72+0.16,zc)); b.add('chochin',*[lathe([(0.0,0.0),(0.07,0.0),(0.13,0.05),(0.165,0.13),(0.172,0.21),(0.160,0.30),(0.120,0.38),(0.07,0.42),(0,0.42)],26).move(x,F+1.62,D/2+1.05) for x in (-W/3,W/3)]); b.add('sumi',*[cyl(0.075,0.035,n=20).move(x,F+1.62+q,D/2+1.05) for x in (-W/3,W/3) for q in (0.0,0.42)],*[cyl(0.004,0.16,n=6).move(x,F+2.12,D/2+1.05) for x in (-W/3,W/3)]); return b
def torii():
    b=Bag(); H=3.5
    for s in (-1,1): b.add('vermil',cyl(0.185,H,r2=0.155,n=36,bevel=0.01).rot('z',s*2.2).move(s*1.42,H/2,0)); b.add('sumi',cyl(0.205,0.42,r2=0.200,n=36,bevel=0.012).rot('z',s*2.2).move(s*1.483,0.18,0))
    xs=np.linspace(-2.45,2.45,seg(30,12)+1); cur=lambda x,y: y+0.20*abs(x/2.45)**2.4; b.add('vermil',box((3.75,0.25,0.12),0.010,2).move(0,2.70,0),box((0.20,0.52,0.11),0.008,2).move(0,3.08,0),sweep([(-0.10,-0.12),(0.10,-0.12),(0.12,0.10),(-0.12,0.10)],[(x*0.95,cur(x,3.47),0) for x in xs],angle=30)); b.add('sumi',sweep([(-0.17,-0.05),(0.17,-0.05),(0.20,0.06),(0.0,0.13),(-0.20,0.06)],[(x,cur(x,3.64),0) for x in xs],angle=30)); return b
def bamboofence():
    b=Bag(); W,H=1.8,1.45; r=np.random.default_rng(8); n=26; b.add('bamboo',*[cyl(0.031+r.normal(0,0.002),H-0.05+r.normal(0,0.008),n=14 if L.Q else 7).move(-W/2+W*(i+0.5)/n,H/2,0).tex(1,0,(r.random()*3,r.random())) for i in range(n)],*[cyl(0.027,W+0.04,n=14 if L.Q else 7,along='x').move(0,y,s*0.052) for y in (0.28,0.68,1.08,H-0.02) for s in (-1,1)],cyl(0.045,W+0.05,n=16,along='x').move(0,H+0.03,0)); b.add('cedar',cyl(0.055,H+0.35,n=16).move(-W/2,H/2-0.1,0)); b.add('sumi',*[tube([(x+0.022*math.cos(a),y+0.040*math.sin(a),0.052+0.028*math.cos(a*1.0)) for a in np.linspace(0,2*math.pi,9)[:-1]],0.0055,5,closed=True) for y in (0.28,0.68,1.08) for x in np.arange(-W/2+0.18,W/2,0.36)]); return b
def basin():
    """a stone basin to rinse one's hands, with a spout of bamboo"""
    b=Bag(); k=lathe([(0,-0.06),(0.33,-0.06),(0.40,0.02),(0.445,0.16),(0.45,0.32),(0.415,0.46),(0.375,0.525),(0.33,0.545),(0.262,0.545),(0.240,0.52),(0.225,0.44),(0.16,0.375),(0,0.36)],60 if L.Q else 24); k=lump(k,0.045,3.4,4,55); k=Mesh(k.p*(1.12,1,0.95),k.n,k.uv,k.t); b.add('toro',k); b.add('water',lathe([(0,0.482),(0.236,0.482)][::-1],36) if False else up(grid(np.array([[(c*0.236*math.cos(a),0.482,c*0.236*math.sin(a)) for a in np.linspace(0,2*math.pi,37)] for c in (0.0,1.0)]))))
    b.add('bamboo',cyl(0.042,1.12,n=20).move(-0.62,0.50,-0.05),cyl(0.030,0.60,n=18,along='x').rot('z',-13).move(-0.40,0.83,-0.05)); f=lambda q: q.rot('y',30).move(0.03,0.555,0.02); b.add('bamboo',f(cyl(0.040,0.075,n=20)),f(cyl(0.0075,0.52,n=10,along='x').move(0.28,0.01,0))); return b
def shishiframe():
    b=Bag(); r=np.random.default_rng(4); b.add('bamboo',*[cyl(0.026,0.62,n=16).move(0,0.25,s*0.085) for s in (-1,1)],cyl(0.012,0.26,n=10,along='z').move(0,0.42,0),cyl(0.036,0.98,n=18).move(0.44,0.42,0),cyl(0.026,0.40,n=16,along='x').rot('z',12).move(0.27,0.80,0)); b.add('toro',rock(r,(0.30,0.17,0.24),0).move(-0.40,0.045,0),rock(r,(0.22,0.14,0.22),0).move(0.25,0.02,0.18)); return b
def shishitube(): b=Bag(); b.add('bamboo',cyl(0.036,0.78,n=20,along='x').move(-0.05,0,0)); b.add('straw',cyl(0.030,0.006,n=16,along='x').move(-0.44,0,0)); return b
def step(seed):
    def f(): b=Bag(); r=np.random.default_rng(seed); b.add('toro',rock(r,(r.uniform(0.56,0.70),0.17,r.uniform(0.44,0.56)),0,1.0)); return b
    return f
def woodrake():
    b=Bag(); b.add('ash',cyl(0.015,1.75,n=14).rot('x',90).move(0,0.02,0.87),box((0.62,0.045,0.05),0.006,2).move(0,0.0,0),*[cyl(0.0085,0.11,r2=0.005,n=8).rot('x',180).move(x,-0.06,0) for x in np.linspace(-0.28,0.28,8)]); return b
# ---------- the land of fire
FIN.update(basalt=S('granite_broken',0x6d6a69,1.15,0.3,gain=0.62),tarred=S('timber',0x3b3735,1.15,0.35,gain=0.38),trim=S('satin',0xf3f1ea,1.0,0.4),slate2=S('timber',0x55514e,1.2,0.3,gain=0.42),walk=S('timber',0xb3a48f,1.2,0.2,gain=0.8))
def columns(seed):
    """a stretch of cliff, 9.6 m wide and 33 m high, that cooled into six-sided columns"""
    def f():
        b=Bag(); r=np.random.default_rng(seed); W,H=9.6,33.0; R=0.56; dx=R*1.72; dz=R*1.49; nx=int(W/dx)+1; ms=[]; big=noise(np.stack([np.linspace(0,3,nx*4+8),np.zeros(nx*4+8),np.zeros(nx*4+8)],1),1.3,seed,2)
        for k in range(4 if L.Q else 3):
            for i in range(-1,nx+1):
                x=-W/2+(i+0.5*(k%2))*dx; z=1.2-k*dz+1.1*big[(i+nx)%len(big)]; hh=[r.uniform(0.0,0.10)+0.05*max(0,big[(i*2)%len(big)]),r.uniform(0.02,0.42)**1.6 if r.random()<0.5 else 0.0,r.uniform(0.70,0.97),r.uniform(0.965,1.0)][k]*H if k<3 else H*r.uniform(0.975,1.005)
                if k==0: hh=H*(0.04+0.22*r.random()**2)
                if k==1: hh=H*(0.10+0.62*r.random()**1.5) if r.random()<0.45 else H*r.uniform(0.86,0.96)
                if k==2: hh=H*r.uniform(0.93,0.99)
                n=max(2,int(hh/3.2)) if L.Q else 1; ys=np.linspace(0,hh,n+1); pr=[(0,-1.5)]+[(R*0.985,-1.5)]; q0=R*0.985
                for j,y in enumerate(ys[1:]): q1=R*(0.965+0.045*r.random()); pr+=[(q0,y-0.05),(q0-0.045,y-0.02),(q1-0.045,y+0.005),(q1,y+0.03)] if (L.Q and j<n-1) else [(q0,y)]; q0=q1
                pr+=[(0,hh+r.uniform(-0.06,0.10))]; m=lathe(pr,6,20).rot('y',30+r.normal(0,2.5)).rot('z',r.normal(0,0.35)).rot('x',r.normal(0,0.35)).move(x+r.normal(0,0.02),0,z+r.normal(0,0.03)); ms.append(m.tex(0.55,0,(r.random()*3,0.4*(8*len(ms)+r.uniform(0.9,3.8)))))       # which column it is can be read from how far its surface has been moved: the joints across it are drawn by that
        b.add('basalt',*ms); return b
    return f
def basaltblock(seed):
    def f(): b=Bag(); r=np.random.default_rng(seed); b.add('basalt',*[lathe([(0,-h/2),(0.52,-h/2),(0.55,-h/2+0.05),(0.54,h/2-0.06),(0.50,h/2),(0,h/2+0.05)],6,20).rot('z',90+r.normal(0,8)).rot('y',r.uniform(-25,25)).move(x,0.42+y,z).tex(0.55,0,tuple(r.random(2)*3)) for h,x,y,z in ((r.uniform(1.4,2.2),0,0,0),(r.uniform(0.8,1.3),r.uniform(0.5,1.0),0,r.uniform(0.9,1.1)),(r.uniform(0.9,1.4),-0.2,0.78,0.45))]); return b
    return f
def church():
    """a small black church of tarred boards with white windows, as they stand on that coast"""
    b=Bag(); r=np.random.default_rng(27); W,D,F,H=5.3,8.6,0.45,2.9; pitch=1.12; top=F+H+pitch*W/2; b.add('fieldstone',box((W+0.24,F+0.5,D+0.24),0.03,2).move(0,F/2-0.25,0))
    def boards(w,y0,y1f,put_,cut=()):                      # upright boards with a lath over each joint
        x=-w/2
        while x<w/2-0.02:
            q=min(0.205,w/2-x); xm=x+q/2; y1=y1f(xm); segs=[(y0,y1)]
            for cx,cw,cy0,cy1 in cut: segs=[g for a,c in segs for g in ((a,min(c,cy0)),(max(a,cy1),c)) if g[1]-g[0]>0.02] if abs(xm-cx)<cw/2+q/2-0.03 else segs
            b.add('tarred',*[put_(box((q-0.006,c-a,0.028),0.003,1).move(xm,(a+c)/2,0)).tex(1,0,(r.random()*2,r.random())) for a,c in segs],*([put_(box((0.042,y1f(x)-y0,0.018),0.003,0 if not L.Q else 1).move(x,(y0+y1f(x))/2,0.022)) for _ in (0,)] if not any(abs(x-cx)<cw/2 for cx,cw,_,_ in cut) else [])); x+=q
    wins=[(z,0.86,F+0.95,F+2.35) for z in (-2.7,0.0,2.7)]; gable=lambda x: F+H+pitch*(W/2-abs(x))
    for s_ in (-1,1): boards(D,F,lambda x: F+H,(lambda m,s_=s_: m.rot('y',90*s_).move(s_*W/2,0,0)),[(z*(-s_),w,a,c) for z,w,a,c in wins])
    boards(W,F,gable,lambda m: m.rot('y',180).move(0,0,-D/2),[(0,0.0001,0,0)]); boards(W,F,gable,lambda m: m.move(0,0,D/2),[(0,1.25,F,F+2.25)])
    def window(put_,w=0.86,h=1.40): hw=w/2; b.add('pane',put_(box((w-0.05,h-0.04,0.010),0.001,1).move(0,0,-0.03))); b.add('trim',*[put_(m) for m in [box((0.10,h+0.16,0.07),0.006,2).move(q*(hw+0.02),0,0.012) for q in (-1,1)]+[box((w+0.24,0.11,0.09),0.006,2).move(0,q*(h/2+0.03),0.014) for q in (-1,1)]+[box((0.032,h,0.032),0.003,1)]+[box((w,0.032,0.032),0.003,1).move(0,q*h,0) for q in (-0.17,0.17)]+[plate([(-hw-0.16,0),(hw+0.16,0),(0,0.26)],0.05,bevel=0.004,axis='z').move(0,h/2+0.08,0.02)]])
    for s_ in (-1,1): [window(lambda m,z=z,s_=s_: m.rot('y',90*s_).move(s_*(W/2+0.012),F+1.65,z)) for z,*_ in wins]
    ang=math.degrees(math.atan(pitch)); ln=(W/2+0.22)/math.cos(math.radians(ang)); ov=0.26
    for s_ in (-1,1):
        put_=lambda m,s_=s_: m.rot('z',-s_*ang).move(0,top+0.05,0); b.add('slate2',put_(box((ln,0.04,D+2*ov),0.004,1).move(s_*ln/2,0,0))); nr=int(ln/0.21) if L.Q else 4; b.add('slate2',*[put_(box((0.26 if L.Q else ln/4,0.016,D+2*ov-0.02),0.002,1).rot('z',s_*2.6).move(s_*(ln-0.12-(ln/nr)*i),0.030,0).tex(1,0,(0,i*0.23))) for i in range(nr)]); b.add('trim',*[put_(box((ln+0.02,0.17,0.035),0.004,1).move(s_*ln/2,-0.03,q*(D/2+ov))) for q in (-1,1)])
    b.add('trim',*[box((0.13,H+0.1,0.13),0.008,2).move(sx*(W/2+0.01),F+H/2,sz*(D/2+0.01)) for sx in (-1,1) for sz in (-1,1)],box((0.12,2.30,0.10),0.006,2).move(-0.66,F+1.14,D/2+0.02),box((0.12,2.30,0.10),0.006,2).move(0.66,F+1.14,D/2+0.02),box((1.56,0.13,0.12),0.006,2).move(0,F+2.32,D/2+0.025),*[box((0.585,2.18,0.05),0.006,2).move(q*0.30,F+1.10,D/2-0.02) for q in (-1,1)],*[box((0.36,0.72,0.03),0.010,2).move(q*0.30,F+y,D/2+0.02) for q in (-1,1) for y in (0.52,1.52)]); b.add('brass',ball(0.034,16).move(0.09,F+1.05,D/2+0.045)); b.add('fieldstone',*[box((1.9-0.0*i,0.16,0.42),0.02,2).move(0,0.07+0.16*i,D/2+0.75-0.36*i) for i in range(3)])
    tw,ty,th=1.75,top-0.95,2.05; tz=D/2-1.15; b.add('tarred',*[box((tw,th,0.04),0.004,1).rot('y',a).move(tw/2*math.sin(math.radians(a)),ty+th/2,tz+tw/2*math.cos(math.radians(a))) for a in (0,90,180,270)]); b.add('trim',*[box((0.11,th+0.04,0.11),0.006,2).move(sx*tw/2,ty+th/2,tz+sz*tw/2) for sx in (-1,1) for sz in (-1,1)],box((tw+0.34,0.12,tw+0.34),0.02,2).move(0,ty+th+0.03,tz),*[plate([(-0.32,0),(0.32,0),(0.32,0.72),(0.22,0.92),(0,1.00),(-0.22,0.92),(-0.32,0.72)],0.05,bevel=0.004,axis='z').rot('y',a).move((tw/2+0.02)*math.sin(math.radians(a)),ty+0.68,tz+(tw/2+0.02)*math.cos(math.radians(a))) for a in (0,90,270)]); b.add('char',*[box((0.46,0.055,0.03),0.004,1).rot('x',28).rot('y',a).move((tw/2+0.055)*math.sin(math.radians(a)),ty+0.80+0.10*k,tz+(tw/2+0.055)*math.cos(math.radians(a))) for a in (0,90,270) for k in range(8)])
    ap=2.6; P=[(-tw/2-0.13,ty+th+0.08),(tw/2+0.13,ty+th+0.08)]; e=tw/2+0.15; v=np.array([(-e,0,-e),(e,0,-e),(e,0,e),(-e,0,e),(0,ap,0)],float)+np.array([0,ty+th+0.08,tz]); b.add('slate2',shade(v,np.array([(0,4,1),(1,4,2),(2,4,3),(3,4,0)]),10)); b.add('brass',ball(0.075,18).move(0,ty+th+0.08+ap+0.02,tz),box((0.042,0.78,0.030),0.004,1).move(0,ty+th+0.08+ap+0.44,tz),box((0.40,0.042,0.030),0.004,1).move(0,ty+th+0.08+ap+0.56,tz)); return b
def boardwalk():
    b=Bag(); r=np.random.default_rng(5); b.add('walk',*[box((0.138,0.036,1.30),0.004,1).move(-1.5+0.15*(i+0.5),0.20+r.normal(0,0.0015),r.normal(0,0.008)).tex(1,0,(r.random()*2,r.random())) for i in range(20)],*[box((3.0,0.12,0.06),0.005,1).move(0,0.12,z) for z in (-0.48,0.48)],*[box((0.10,0.55,0.10),0.006,1).move(x,-0.10,z) for x in (-1.2,1.2) for z in (-0.48,0.48)]); return b
def cairn():
    b=Bag(); r=np.random.default_rng(12); y=0.0; w=0.95
    while y<1.75: h=r.uniform(0.16,0.26)*(1.1-0.35*y/1.75); n=max(1,int(w/0.42)); b.add('basalt',*[rock(r,(w/n*r.uniform(1.0,1.2) if n>1 else w,h*1.15,w/n*r.uniform(1.0,1.2) if n>1 else w*0.85),0).move((i-(n-1)/2)*w/n+r.normal(0,0.02),y+h/2,(k-(n-1)/2)*w/n+r.normal(0,0.02)).tex(1,0,tuple(r.random(2)*2)) for i in range(n) for k in range(n)]); y+=h*0.92; w*=0.86
    return b
FIN['fieldstone']=S('granite_broken',0xa39d90,1.1,0.25); FIN['fieldstone2']=S('sandstone_broken',0xb0a288,1.1,0.25)
FIN['star']=S('leather',0xe0632a,1.1,0.4)
ALL=dict(parasol=parasol,lounger=lounger,towel=towel,surfboard=surfboard,boat=boat,jetty=jetty,starfish=starfish,drywall=drywall(5),drywall2=drywall(6),railfence=railfence,fieldgate=fieldgate,oldbench=oldbench,woodpile=woodpile,snowman=snowman,sled=sled,skis=skis,lantern=lantern,hut=hut(True),cabin=hut(False),signpost=signpost,windpump=windpump,pumpwheel=pumpwheel,tank=tank,wirefence=wirefence,cartwheel=cartwheel,skull=skull,tumbleweed=tumbleweed,adirondack=adirondack,campfire=campfire,canoe=canoe,reeds=reeds,duck=duck(False),duckhen=duck(True),logpile=lambda: woodpile(False),toro=toro,yukimi=yukimi,archbridge=archbridge,wallbay=wallbay,teahouse=teahouse,torii=torii,bamboofence=bamboofence,basin=basin,shishiframe=shishiframe,shishitube=shishitube,step1=step(41),step2=step(42),step3=step(43),woodrake=woodrake,columns1=columns(61),columns2=columns(62),columns3=columns(63),basaltblock1=basaltblock(5),basaltblock2=basaltblock(6),church=church,boardwalk=boardwalk,cairn=cairn)
if __name__=='__main__':
    for n in sys.argv[1:] or list(ALL): put(n,ALL[n])
