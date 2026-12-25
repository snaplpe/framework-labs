# Wild flowers, seen from above (and spikes from the side), painted petal by petal; daisies are scans (ambientCG, CC0).      python3 tools/lab/places/flowers.py
#   public/places/plants/blooms_c.webp (colour, alpha; 8 x 4 squares), blooms_n.webp (which way the petals face), blooms.json (name -> square)
import sys, os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import numpy as np, cv2, json
from PIL import Image
OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../../public/places/plants'); Q=256; S=3; N=Q*S; yy,xx=np.mgrid[0:N,0:N]; X=(xx+0.5)/N*2-1; Y=1-(yy+0.5)/N*2; ss=lambda a,b,v: (lambda t:t*t*(3-2*t))(np.clip((v-a)/(b-a),0,1))
rng=np.random.default_rng(3)
def nz(f,seed): g=np.random.default_rng(int(abs(seed)*10)+1).normal(0,1,(f,f)).astype(np.float32); return cv2.resize(g,(N,N),interpolation=cv2.INTER_CUBIC)
class Bloom:
    def __init__(s): s.c=np.zeros((N,N,3)); s.a=np.zeros((N,N)); s.n=np.zeros((N,N,3)); s.n[...,2]=1
    def over(s,c,a,n): a=a[...,None]; s.c=s.c*(1-a)+c*a; s.a=np.maximum(s.a*(1-a[...,0])+a[...,0],0); s.n=s.n*(1-a)+n*a
    def petal(s,ang,r0,r1,w,c0,c1,vein=0.12,notch=0.0,tip=0.6,cup=0.5,edge=None,seed=0,wav=0.0):
        """one petal from r0 to r1 along ang, w wide; c0 at its foot, c1 at its end; notch: how deep its end is cut in"""
        c,q=np.cos(ang),np.sin(ang); u=(X*c+Y*q-r0)/(r1-r0); v=(-X*q+Y*c)/w; v=v+wav*np.sin(u*9+seed); prof=np.clip(np.sin(np.pi*np.clip(u,0,1)**tip),0,1)**0.62; end=1-notch*np.exp(-(v/0.22)**2); m=ss(0,0.05,u)*ss(1.0,0.955,u/end); d=np.abs(v)/np.maximum(prof,1e-3); a=m*ss(1.0,0.93,d)*(u>0)*(u<1.02); sh=1+vein*np.sin(v*26+3*np.sin(u*5+seed))*ss(0,0.5,u)*0.5+vein*0.8*nz(18,seed+int(ang*100))*0.4; t=np.clip(u,0,1)[...,None]; col=(np.array(c0)*(1-t)+np.array(c1)*t)*sh[...,None]
        if edge is not None: e=(ss(0.70,1.0,d)*a)[...,None]; col=col*(1-e)+np.array(edge)*e
        col=col*(0.72+0.28*ss(1.0,0.6,d))[...,None]; nn=np.stack([-q*v*cup*1.1+c*(u-0.5)*0.35,c*v*cup*1.1+q*(u-0.5)*0.35,np.ones_like(u)],-1); nn/=np.linalg.norm(nn,axis=-1,keepdims=True); s.over(np.clip(col,0,1),a,nn)
    def disc(s,r,c0,c1,dots=0,seed=1):
        R=np.hypot(X,Y)/r; a=ss(1.0,0.9,R); col=np.array(c0)*(1-np.clip(R,0,1)[...,None])+np.array(c1)*np.clip(R,0,1)[...,None]
        if dots:
            k=np.arange(dots); rr=r*0.94*np.sqrt((k+0.5)/dots); th=k*2.39996; hh=np.zeros((N,N))
            for x0,y0 in zip(rr*np.cos(th),rr*np.sin(th)): hh=np.maximum(hh,np.exp(-((X-x0)**2+(Y-y0)**2)/(0.55*r/np.sqrt(dots))**2))
            col=col*(0.45+0.75*hh)[...,None]
        z=np.sqrt(np.clip(1-R**2*0.7,0.05,1)); nn=np.stack([X/r*0.8,Y/r*0.8,z],-1); nn/=np.linalg.norm(nn,axis=-1,keepdims=True); s.over(np.clip(col,0,1),a,nn)
    def out(s):
        f=lambda v: cv2.resize(v.astype(np.float32),(Q,Q),interpolation=cv2.INTER_AREA); a=f(s.a); c=f(s.c*s.a[...,None])/np.maximum(a,1e-3)[...,None]; import tree as T; c=T.fill(c.astype(np.float32),a>0.6); return np.dstack([np.clip(c,0,1)**(1/2.2),a]),f(s.n)
def ring(b,n,r0,r1,w,c0,c1,jit=0.06,turn=0,**k):
    for i in range(n): b.petal(turn+(i+rng.normal(0,jit))*2*np.pi/n,r0,r1*(1+rng.normal(0,0.035)),w,c0,c1,seed=i+int(turn*10),**k)
def buttercup(): b=Bloom(); ring(b,5,0.02,0.92,0.46,(0.72,0.56,0.02),(0.98,0.80,0.03),notch=0.05,tip=1.5,cup=0.9,vein=0.06); b.disc(0.20,(0.45,0.48,0.05),(0.80,0.62,0.03),60); return b
def poppy():
    b=Bloom(); 
    for turn,k in ((0.0,1),(np.pi/2,1)): 
        for i in range(2): b.petal(turn+i*np.pi,-0.05,0.97,0.80,(0.10,0.005,0.01),(0.80,0.045,0.012),vein=0.16,tip=2.1,cup=1.0,seed=i+int(turn*9),wav=0.03)
    b.disc(0.30,(0.015,0.012,0.02),(0.02,0.012,0.02),70); b.disc(0.13,(0.20,0.24,0.10),(0.10,0.13,0.05),0); A=np.arctan2(Y,X); b.a*=ss(0.985,0.93,np.hypot(X,Y)*(1+0.035*np.sin(A*4+0.6)+0.02*np.sin(A*11)+0.012*np.sin(A*23))); return b
def cornflower():
    b=Bloom(); 
    for i in range(11): a=i*2*np.pi/11+rng.normal(0,0.08); [b.petal(a+j*0.16,0.10,0.95-0.06*abs(j),0.075,(0.10,0.05,0.42),(0.08,0.17,0.86),tip=1.9,cup=0.4,vein=0.1,seed=i*7+j) for j in (-1.2,1.2,0)]
    ring(b,14,0.03,0.36,0.05,(0.16,0.02,0.24),(0.24,0.06,0.48),jit=0.2); b.disc(0.12,(0.09,0.02,0.16),(0.14,0.03,0.25),20); return b
def clover():
    b=Bloom(); 
    for n,r0,r1 in ((26,0.30,0.92),(22,0.20,0.74),(16,0.08,0.54),(9,0.0,0.32)): ring(b,n,r0,r1,0.085,(0.62,0.36,0.50),(0.60,0.10,0.34),jit=0.25,turn=rng.random(),tip=1.4,cup=0.6,vein=0.05)
    return b
def yarrow():
    b=Bloom(); 
    for i in range(46): r=0.82*np.sqrt((i+0.5)/46); a=i*2.39996; ox,oy=r*np.cos(a),r*np.sin(a); q=np.hypot(X-ox,Y-oy)/0.135; m=ss(1.0,0.85,q*(1+0.16*np.cos(5*np.arctan2(Y-oy,X-ox)))); col=np.where((q<0.34)[...,None],np.array([0.62,0.55,0.25]),np.array([0.80,0.79,0.74]))*(0.75+0.25*ss(1,0.3,q))[...,None]; nn=np.stack([(X-ox)*2.5,(Y-oy)*2.5,np.ones_like(X)],-1); nn/=np.linalg.norm(nn,axis=-1,keepdims=True); b.over(col,m,nn)
    return b
def violet(): b=Bloom(); [b.petal(a,0.0,l,w,(0.22,0.10,0.46),(0.30,0.10,0.66),tip=1.3,cup=0.6,vein=0.14,seed=i) for i,(a,l,w) in enumerate(((2.0,0.86,0.30),(1.15,0.86,0.30),(3.35,0.80,0.28),(-0.2,0.80,0.28),(-1.57,0.92,0.38)))]; b.disc(0.10,(0.90,0.80,0.45),(0.75,0.45,0.10)); return b
def pink(): b=Bloom(); ring(b,5,0.04,0.95,0.40,(0.62,0.12,0.30),(0.72,0.20,0.40),notch=0.12,tip=1.9,cup=0.6,vein=0.16); b.disc(0.10,(0.80,0.75,0.60),(0.60,0.30,0.35),12); return b
def marigold(): b=Bloom(); ring(b,16,0.10,0.96,0.115,(0.85,0.42,0.01),(0.95,0.60,0.02),tip=1.2,cup=0.5); ring(b,14,0.08,0.72,0.10,(0.80,0.38,0.01),(0.93,0.56,0.02),turn=0.2,tip=1.2,cup=0.5); b.disc(0.24,(0.42,0.20,0.01),(0.70,0.36,0.02),70); return b
def aster(): b=Bloom(); ring(b,21,0.12,0.95,0.070,(0.34,0.20,0.60),(0.45,0.30,0.74),tip=1.0,cup=0.4); b.disc(0.24,(0.78,0.55,0.05),(0.68,0.40,0.03),80); return b
def spike(col0,col1,n=64,wide=0.30,tip=0.05):                 # a tall head seen from the side: lupin, heather
    b=Bloom()
    for i in range(n):
        t=(i+0.5)/n; y=-0.95+1.85*t; w=wide*(1-t)**0.55+tip; a=i*2.39996; x=w*np.cos(a); z=np.sin(a)
        if z<-0.35: continue
        r=0.112*(1-0.60*t); q=np.hypot((X-x)/1.15,(Y-y)*1.2)/r; m=ss(1.0,0.8,q); g=np.array(col0)*(1-t)+np.array(col1)*t; g=g*(0.62+0.38*(z*0.5+0.5)); col=g*(0.65+0.45*ss(1.0,0.1,np.hypot(X-x+0.02,Y-y-0.03)/r))[...,None]; nn=np.stack([(X-x)/r*0.6+np.cos(a)*0.5,(Y-y)/r*0.6,np.ones_like(X)*0.8],-1); nn/=np.linalg.norm(nn,axis=-1,keepdims=True); b.over(col,m,nn)
    return b
lupin=lambda: spike((0.24,0.12,0.62),(0.42,0.36,0.62),150,0.27,0.05); heather=lambda: spike((0.52,0.14,0.40),(0.60,0.24,0.46),120,0.17,0.05)
def cotton():                                                 # cotton grass: a tuft of white silk
    b=Bloom(); r=np.random.default_rng(5); acc=np.zeros((N,N),np.float32)
    for i in range(900): a=r.uniform(0,2*np.pi); l=r.uniform(0.35,0.92); x0,y0=r.normal(0,0.10,2); p=[(x0+l*k*np.cos(a)+0.10*k*k*np.sin(a*3),y0+l*k*np.sin(a)-0.22*k*k) for k in np.linspace(0,1,6)]; q=np.array([((x+1)/2*N*16,(1-y)/2*N*16) for x,y in p]).astype(np.int32); l1=np.zeros((N,N),np.uint8); cv2.polylines(l1,[q],False,int(r.uniform(90,200)),2,cv2.LINE_AA,4); acc=np.maximum(acc*0.995,0)+l1/255*0.16
    a=np.clip(acc,0,1); d=np.exp(-(np.hypot(X,Y*1.1)/0.55)**2); a=np.clip(a+d*0.7,0,1)*ss(1.0,0.8,np.hypot(X,Y)); col=np.repeat((0.74+0.16*np.clip(acc,0,1))[...,None],3,-1)*np.array([1,0.99,0.95]); nn=np.stack([X*0.8,Y*0.8,np.ones_like(X)],-1); nn/=np.linalg.norm(nn,axis=-1,keepdims=True); b.over(col,a,nn); return b
def daisies():
    f=lambda k: cv2.imread(f'/home/claude/assets/misc/FlowerSet001_2K-JPG_{k}.jpg',cv2.IMREAD_COLOR); C=f('Color')[...,::-1].astype(np.float32)/255; O=f('Opacity')[...,0]; M=f('NormalGL')[...,::-1].astype(np.float32)/127.5-1; k,lab,st,ce=cv2.connectedComponentsWithStats((O>128).astype(np.uint8),8); out=[]
    for i in np.argsort(-st[1:,4])[:3]+1: x,y,w,h,_=st[i]; s=max(w,h)//2+4; cx,cy=x+w//2,y+h//2; sl=(slice(cy-s,cy+s),slice(cx-s,cx+s)); a=cv2.GaussianBlur((lab[sl]==i).astype(np.float32),(0,0),1.2); a=np.clip((a-0.5)/0.4,0,1); r=lambda v: cv2.resize(v,(Q,Q),interpolation=cv2.INTER_AREA); import tree as T; out.append((np.dstack([T.fill(r(C[sl]),r(a)>0.7),r(a)]),r(M[sl])))
    return out
if __name__=='__main__':
    L=[(f'daisy{i}',*o) for i,o in enumerate(daisies())]+[(n,*f().out()) for n,f in dict(buttercup=buttercup,poppy=poppy,cornflower=cornflower,clover=clover,yarrow=yarrow,violet=violet,pink=pink,marigold=marigold,aster=aster,lupin=lupin,heather=heather,cotton=cotton).items()]; W,H=8,4; c=np.zeros((H*Q,W*Q,4),np.float32); n=np.zeros((H*Q,W*Q,3),np.float32); n[...,2]=1; at={}
    for i,(name,ci,ni) in enumerate(L): y,x=divmod(i,W); c[y*Q:(y+1)*Q,x*Q:(x+1)*Q]=ci; n[y*Q:(y+1)*Q,x*Q:(x+1)*Q]=ni; at[name]=[x/W,y/H,1/W,1/H]
    Image.fromarray((np.clip(c,0,1)*255+0.5).astype(np.uint8)).save(f'{OUT}/blooms_c.webp',quality=90,alpha_quality=90,exact=True); Image.fromarray((np.clip(n*0.5+0.5,0,1)*255+0.5).astype(np.uint8)).save(f'{OUT}/blooms_n.webp',quality=88); json.dump(at,open(f'{OUT}/blooms.json','w')); a=c[...,3:]; Image.fromarray((np.clip(c[...,:3]*a+np.array([0.25,0.33,0.16])*(1-a),0,1)*255).astype(np.uint8)).resize((1600,800)).save('/home/claude/shots/a_blooms.jpg'); print(list(at),os.path.getsize(f'{OUT}/blooms_c.webp')//1024,'kB')
