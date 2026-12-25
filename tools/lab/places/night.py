# The night sky: public/places/sky/night.webp (the Milky Way, all the way round, stored as square roots), stars.bin (the real stars down to magnitude 6, and faint ones made up to go with
# them, thickest along the Milky Way) and moon.webp.
#   python3 -I tools/lab/places/night.py <assets/sky>      the outlines and stars come from github.com/dieghernan/celestial_data (BSD), the moon from three.js's examples (NASA)
import json, sys, os, numpy as np, cv2
from PIL import Image
A=sys.argv[1]; OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../../public/places/sky'); W,H=2048,1024; rng=np.random.default_rng(7)
def fbm(w,h,oct,seed,base=4):
    r=np.random.default_rng(seed); out=np.zeros((h,w),np.float32); a=1.0; tot=0
    for o in range(oct):
        n=base*2**o; g=r.random((n//2+1,n)).astype(np.float32); g=np.concatenate([g,g[:,:1]],1); g=cv2.resize(g,(w,h),interpolation=cv2.INTER_CUBIC); out+=a*g; tot+=a; a*=0.55
    return out/tot
mw=json.load(open(f'{A}/celestial_data_x/data/mw.min.geojson')); glow=np.zeros((H,W),np.float32)
for k,f in enumerate(sorted(mw['features'],key=lambda f:str(f['properties'].get('id')))):
    m=np.zeros((H,W),np.uint8); g=f['geometry']; P=g['coordinates'] if g['type']=='MultiPolygon' else [g['coordinates']]
    for poly in P:
        rings=[]
        for ring in poly:
            a=np.array(ring)[:,:2]; x=a[:,0]; x=np.where(x>180,x-360,x); rings.append(np.stack([(x/360+0.5)*W,(0.5-a[:,1]/180)*H],1).astype(np.int32))
        cv2.fillPoly(m,rings,255)
    s=[26,17,11,7,5][min(k,4)]; b=cv2.copyMakeBorder(m.astype(np.float32)/255,0,0,200,200,cv2.BORDER_WRAP); b=cv2.GaussianBlur(b,(0,0),s)[:,200:-200]; glow+=b*[0.16,0.20,0.26,0.34,0.42][min(k,4)]
ra=(np.arange(W)/W-0.5)*2*np.pi; de=(0.5-(np.arange(H)+0.5)/H)*np.pi; ra,de=np.meshgrid(ra,de); d=np.stack([np.cos(de)*np.cos(ra),np.cos(de)*np.sin(ra),np.sin(de)],-1)
# along and across the galaxy: l runs round it from its middle, b is how far above or below its plane, both in degrees
G=np.array([[-0.0548755604,-0.8734370902,-0.4838350155],[0.4941094279,-0.4448296300,0.7469822445],[-0.8676661490,-0.1980763734,0.4559837762]]); g=d@G.T; b=np.degrees(np.arcsin(np.clip(g[...,2],-1,1))); l=np.degrees(np.arctan2(g[...,1],g[...,0]))
def noise3(p,f,seed):                                       # value noise in space, so that it has no seam and no poles
    r=np.random.default_rng(seed); L=r.random((64,64,64)).astype(np.float32); q=p*f+17.3; i=np.floor(q).astype(int); t=q-i; t=t*t*(3-2*t); i&=63; j=(i+1)&63; o=0
    for a in (0,1):
        for c in (0,1):
            for e in (0,1): o=o+L[(j if a else i)[...,0],(j if c else i)[...,1],(j if e else i)[...,2]]*(t[...,0] if a else 1-t[...,0])*(t[...,1] if c else 1-t[...,1])*(t[...,2] if e else 1-t[...,2])
    return o
def f3(p,f,oct,seed,ridge=False):
    s=0; a=1.0; tot=0
    for o in range(oct):
        n=noise3(p,f*2**o,seed+o); n=1-abs(2*n-1) if ridge else n; s=s+a*n; tot+=a; a*=0.58
    return s/tot
S1=g*np.array([1,1,1.0]); warp=np.stack([f3(S1,3,3,40+k) for k in range(3)],-1)-0.5; flat=(S1+0.16*warp)*np.array([1,1,3.2])
star=f3(flat,7,6,5); lumps=f3(S1+0.1*warp,14,5,21); veins=f3((S1+0.22*warp)*np.array([1,1,2.2]),6,6,60,True); fine=f3(S1+0.05*warp,40,4,77)
al=abs(l); wide=5.5+7.5*np.exp(-(al/28)**2); band=np.exp(-(abs(b+1.0+2.5*(star-0.5))/wide)**1.25)*(0.42+0.58*np.exp(-(al/62)**2)+0.12*np.exp(-((l-78)/12)**2)+0.16*np.exp(-((l+73)/14)**2)); bulge=np.exp(-((al/15)**2+((b+2)/8.5)**2)**0.8)
glow=np.clip(0.55*band+0.30*np.clip(glow,0,1),0,1.2); body=glow*(0.42+1.15*star**1.6*1.5)*(0.62+0.75*lumps)*(0.86+0.28*fine)+0.85*bulge*(0.55+0.8*star)
# dust: a rift down the middle that forks on its way from the bulge to the Swan, and smaller veins everywhere
side=1/(1+np.exp(-(l+28)/9)); mid=1.2+0.035*np.clip(l,0,90)+3.6*warp[...,0]; rift=np.exp(-(abs(b-mid)/(2.3+0.03*np.clip(al,0,60)+2.2*(lumps-0.5)))**1.7)*(0.45+0.55*side)*np.exp(-(np.clip(al-55,0,200)/38)**2)
fork=np.exp(-(abs(b-mid-4.5-0.05*np.clip(l,0,60))/2.2)**1.7)*side*np.exp(-(np.clip(al-40,0,200)/25)**2); dark=np.clip(np.maximum(rift,0.7*fork)*(2.6*np.clip(veins-0.36,0,1)+0.35*star)+1.7*np.clip(veins-0.60,0,1)*np.exp(-(b/11)**2),0,1); body*=1-0.90*np.clip(dark*1.15,0,1)
warm=np.array([1.0,0.79,0.58]); cool=np.array([0.74,0.82,1.0]); k=np.clip(0.22+0.8*bulge+0.55*dark,0,1)[...,None]; col=body[...,None]*(cool*(1-k)+warm*k)
neb=np.clip((lumps-0.60)*6,0,1)*np.clip((star-0.52)*5,0,1)*np.exp(-(b/5)**2); col+=neb[...,None]*np.array([0.60,0.15,0.24])*0.34
for (r0,d0,sz) in ((80.9,-69.8,4.2),(13.2,-72.8,2.1)):      # the clouds of Magellan
    c=np.radians([r0,d0]); q=np.clip(d@np.array([np.cos(c[1])*np.cos(c[0]),np.cos(c[1])*np.sin(c[0]),np.sin(c[1])]),-1,1); col+=(np.exp(-(np.degrees(np.arccos(q))/sz)**1.6)*(0.35+0.8*lumps))[...,None]*np.array([0.85,0.9,1.0])*0.36
col+=0.010*np.array([0.75,0.85,1.0])
dust=rng.random((H,W)).astype(np.float32); pts=(dust>0.985-0.05*np.clip(glow,0,1))*rng.random((H,W))**3*(0.10+0.5*np.clip(glow,0,1)); pts=cv2.GaussianBlur(pts.astype(np.float32),(0,0),0.55); col+=pts[...,None]*np.array([0.95,0.95,1.0])*0.55
col/=np.percentile(col,99.95); Image.fromarray((np.sqrt(np.clip(col,0,1))*255).astype(np.uint8)).save(f'{OUT}/night.webp',quality=88)
S=json.load(open(f'{A}/celestial_data_x/data/stars.6.min.geojson'))['features']; R=[(f['geometry']['coordinates'][0],f['geometry']['coordinates'][1],float(f['properties']['mag']),float(f['properties']['bv'] or 0.6)) for f in S]; real=len(R)
want=9000; g=np.clip(glow,0,1)
while len(R)<real+want:
    a=rng.uniform(-180,180); s=np.degrees(np.arcsin(rng.uniform(-1,1))); y=min(H-1,int((0.5-s/180)*H)); x=min(W-1,int((a/360+0.5)*W))
    if rng.random()<0.25+0.75*g[y,x]*(1-0.6*dark[y,x]): R.append((a,s,6.0+1.6*rng.random()**0.5,float(np.clip(rng.normal(0.6,0.45),-0.3,1.9))))
R=np.array(R); q=np.stack([np.round(((R[:,0]+180)%360-180)/180*32767),np.round(R[:,1]/90*32767),np.round(R[:,2]*1000),np.round(R[:,3]*1000)],1).astype('<i2'); q.tofile(f'{OUT}/stars.bin')
Image.open(f'{A}/three.js_x/examples/textures/planets/moon_1024.jpg').convert('L').crop((256,0,768,512)).save(f'{OUT}/moon.webp',quality=90)
print(real,len(R),{f:os.path.getsize(f'{OUT}/{f}')//1024 for f in os.listdir(OUT)})
