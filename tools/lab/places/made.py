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
FIN['fieldstone']=S('granite_broken',0xa39d90,1.1,0.25); FIN['fieldstone2']=S('sandstone_broken',0xb0a288,1.1,0.25)
FIN['star']=S('leather',0xe0632a,1.1,0.4)
ALL=dict(parasol=parasol,lounger=lounger,towel=towel,surfboard=surfboard,boat=boat,jetty=jetty,starfish=starfish,drywall=drywall(5),drywall2=drywall(6),railfence=railfence,fieldgate=fieldgate,oldbench=oldbench)
if __name__=='__main__':
    for n in sys.argv[1:] or list(ALL): put(n,ALL[n])
