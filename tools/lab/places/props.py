# Scanned things that lie or stand about in the places: rocks, stumps, driftwood, wild flowers (Poly Haven, CC0). Each comes in several degrees of fineness.
#   python3 tools/lab/places/props.py [name ...]      writes public/places/props/<name>.json, .bin.gz, <name>_c.webp (colour; alpha: cut-out, or how open it is), <name>_n.webp (normal x, y; roughness), and finer pictures in max/
import sys, os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import json, gzip, glob, numpy as np, cv2, meshoptimizer as mo
from PIL import Image
A='/home/claude/assets/ph'; OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../../public/places/props'); os.makedirs(OUT+'/max',exist_ok=True)
unit=lambda v: v/np.maximum(np.linalg.norm(v,axis=-1,keepdims=True),1e-9)
import ctypes as ct; from meshoptimizer.simplifier import lib as _lib; _f=_lib.meshopt_simplifyWithAttributes; _p=ct.POINTER; _f.restype=ct.c_size_t; _f.argtypes=[_p(ct.c_uint),_p(ct.c_uint),ct.c_size_t,_p(ct.c_float),ct.c_size_t,ct.c_size_t,_p(ct.c_float),ct.c_size_t,_p(ct.c_float),ct.c_size_t,_p(ct.c_ubyte),ct.c_size_t,ct.c_float,ct.c_uint,_p(ct.c_float)]
def _simp(dst,ix,P,at,w,n,err): ix=np.ascontiguousarray(ix,np.uint32); q=lambda a,t: a.ctypes.data_as(_p(t)); return _f(q(dst,ct.c_uint),q(ix,ct.c_uint),len(ix),q(P,ct.c_float),len(P),12,q(at,ct.c_float),at.shape[1]*4,q(w,ct.c_float),len(w),None,n,err,0,None)
def gltf(name,res='1k'):
    """the meshes of a model: list of dict(pos, nor, uv, idx, mat), and its pictures by material"""
    f=(glob.glob(f'{A}/*/{name}/{res}/*.gltf') or glob.glob(f'{A}/*/{name}/1k/*.gltf'))[0]; d=os.path.dirname(f); j=json.load(open(f)); bufs=[open(f"{d}/{b['uri']}",'rb').read() for b in j['buffers']]; T={5126:'<f4',5123:'<u2',5125:'<u4',5121:'u1'}; N={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}
    def acc(i): a=j['accessors'][i]; v=j['bufferViews'][a['bufferView']]; n=N[a['type']]; dt=np.dtype(T[a['componentType']]); o=v.get('byteOffset',0)+a.get('byteOffset',0); st=v.get('byteStride',0); 
    def acc(i):
        a=j['accessors'][i]; v=j['bufferViews'][a['bufferView']]; n=N[a['type']]; dt=np.dtype(T[a['componentType']]); o=v.get('byteOffset',0)+a.get('byteOffset',0); st=v.get('byteStride',0) or n*dt.itemsize; b=np.frombuffer(bufs[v['buffer']],'u1',count=st*(a['count']-1)+n*dt.itemsize,offset=o)
        if st!=n*dt.itemsize: b=np.lib.stride_tricks.as_strided(b,(a['count'],n*dt.itemsize),(st,1)).copy()
        return np.frombuffer(b.tobytes(),dt).reshape(a['count'],n)
    def mat(n):
        if 'matrix' in n: return np.array(n['matrix'],float).reshape(4,4).T
        M=np.eye(4); x,y,z,w=n.get('rotation',[0,0,0,1]); M[:3,:3]=np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])*np.array(n.get('scale',[1,1,1])); M[:3,3]=n.get('translation',[0,0,0]); return M
    out=[]
    def walk(i,M):
        n=j['nodes'][i]; M=M@mat(n)
        if 'mesh' in n:
            for p in j['meshes'][n['mesh']]['primitives']:
                a=p['attributes']; P=acc(a['POSITION']).astype(float)@M[:3,:3].T+M[:3,3]; Q=np.linalg.inv(M[:3,:3]).T; out.append(dict(pos=P,nor=unit(acc(a['NORMAL']).astype(float)@Q.T),uv=acc(a['TEXCOORD_0']).astype(float),idx=acc(p['indices']).astype(np.uint32).ravel(),mat=p.get('material',0),name=n.get('name','')))
        for c in n.get('children',[]): walk(c,M)
    for i in j['scenes'][j.get('scene',0)]['nodes']: walk(i,np.eye(4))
    pics=[]
    for m in j['materials']:
        g=lambda t: f"{d}/{j['images'][j['textures'][t['index']]['source']]['uri']}" if t else None; b=m.get('pbrMetallicRoughness',{}); pics.append(dict(c=g(b.get('baseColorTexture')),n=g(m.get('normalTexture')),a=g(b.get('metallicRoughnessTexture')),mode=m.get('alphaMode','OPAQUE')))
    return out,pics
def weld(m):                                                  # one vertex where place, direction and picture agree
    k=np.column_stack([np.round(m['pos']/1e-5).astype(np.int64),np.round(m['nor']*60).astype(np.int64),np.round(m['uv']*8192).astype(np.int64)]); _,first,inv=np.unique(k,axis=0,return_index=True,return_inverse=True); return dict(m,pos=m['pos'][first],nor=m['nor'][first],uv=m['uv'][first],idx=inv.ravel()[m['idx']].astype(np.uint32))
def fewer(m,tris,err=0.05,loose=False):
    n=len(m['idx'])//3
    if n<=tris: return m
    P=np.ascontiguousarray(m['pos'],np.float32); at=np.ascontiguousarray(np.column_stack([m['nor']*1.0,m['uv']*4.0]),np.float32); w=np.array([0.25,0.25,0.25,1.0,1.0],np.float32)*0.5; ext=float((P.max(0)-P.min(0)).max()); dst=np.zeros(len(m['idx']),np.uint32)
    k=_simp(dst,m['idx'],P,at,w,int(tris)*3,err)
    if k>tris*3*1.35: k=mo.simplify(dst,m['idx'].astype(np.uint32),P,target_index_count=int(tris)*3,target_error=max(err,0.2))
    if loose and k>tris*3*1.5: k=mo.simplify_sloppy(dst,m['idx'].astype(np.uint32),P,target_index_count=int(tris)*3,target_error=1.0)
    ix=dst[:k]; used,inv=np.unique(ix,return_inverse=True); return dict(m,pos=m['pos'][used],nor=m['nor'][used],uv=m['uv'][used],idx=inv.astype(np.uint32).ravel())
def join(L): 
    o=0; I=[]; 
    for m in L: I.append(m['idx']+o); o+=len(m['pos'])
    return dict(pos=np.vstack([m['pos'] for m in L]),nor=np.vstack([m['nor'] for m in L]),uv=np.vstack([m['uv'] for m in L]),idx=np.concatenate(I),mat=L[0]['mat'],name=L[0]['name'])
def put(name,variants,cut=False,extra=None):
    """variants: list of lists of meshes, finest first"""
    q=lambda v,a,c: np.clip(np.round((v-a)/np.maximum(c-a,1e-9)*65535),0,65535).astype('<u2'); b=b''; info=dict(name=name,cut=cut,variants=[])
    for L in variants:
        P=L[0]['pos']; v=dict(size=[round(float(x),4) for x in P.max(0)-P.min(0)],lods=[])
        for m in L:
            lo,hi=m['pos'].min(0),m['pos'].max(0); u0,u1=m['uv'].min(0),m['uv'].max(0); n=len(m['pos']); big=n>65535; ix=m['idx']; ix2=np.zeros_like(ix); mo.optimize_vertex_cache(ix2,ix,len(ix),n)
            b+=np.column_stack([q(m['pos'],lo,hi),q(m['uv'],u0,u1),np.zeros(n,'<u2')]).astype('<u2').tobytes()+np.column_stack([np.round(m['nor']*127).astype('i1'),np.zeros(n,'i1')]).astype('i1').tobytes()+ix2.astype('<u4').tobytes(); v['lods'].append(dict(verts=n,tris=len(ix)//3,lo=[round(float(x),4) for x in lo],hi=[round(float(x),4) for x in hi],uv=[round(float(x),5) for x in (*u0,*u1)]))
        info['variants'].append(v)
    if extra: info.update(extra)
    open(f'{OUT}/{name}.bin.gz','wb').write(gzip.compress(b,9,mtime=0)); json.dump(info,open(f'{OUT}/{name}.json','w'),separators=(',',':')); print(name,[[l['tris'] for l in v['lods']] for v in info['variants']],[v['size'] for v in info['variants']],os.path.getsize(f'{OUT}/{name}.bin.gz')//1024,'kB',flush=True)
def pictures(name,p,size=1024,cut=False,sat=1.0,gain=1.0,tint=(1,1,1),ao=0.7,q=86):
    rd=lambda f: cv2.imread(f,cv2.IMREAD_COLOR)[...,::-1].astype(np.float32)/255 if f else None; C=rd(p['c']); N=rd(p['n']); M=rd(p['a']) if p['a'] else None; H=C.shape[0]; M=np.dstack([np.ones((H,H)),np.full((H,H),0.85),np.zeros((H,H))]).astype(np.float32) if M is None else M; M=cv2.resize(M,(H,H)); N=cv2.resize(N,(H,H)); al=1-ao*(1-M[...,0])
    if cut:                                                   # the scans come on black: what is not black is the plant
        l=C.max(-1); on=(l>0.035).astype(np.uint8); on=cv2.morphologyEx(on,cv2.MORPH_CLOSE,np.ones((3,3),np.uint8)); a=cv2.GaussianBlur(on.astype(np.float32),(0,0),0.8); al=np.clip((a-0.45)/0.45,0,1); import tree as TT; C=TT.fill(C,cv2.erode((al>0.9).astype(np.uint8),np.ones((3,3)))>0)
    lin=C**2.2; g=lin.mean(-1,keepdims=True); lin=np.clip((g+(lin-g)*sat)*gain*np.array(tint,np.float32),0,1); C=lin**(1/2.2)
    for s,sub in ((size,'max/'),(size//2,'')):
        z=lambda v: v if s==H else cv2.resize(v,(s,s),interpolation=cv2.INTER_AREA); Image.fromarray((np.clip(np.dstack([z(C),z(al)]),0,1)*255+0.5).astype(np.uint8)).save(f'{OUT}/{sub}{name}_c.webp',quality=q,alpha_quality=80,exact=True,method=4); Image.fromarray((np.clip(np.dstack([z(N[...,0]),z(N[...,1]),z(M[...,1])]),0,1)*255+0.5).astype(np.uint8)).save(f'{OUT}/{sub}{name}_n.webp',quality=q,method=4)
def centred(m,sink=0.0,scale=1.0):
    lo,hi=m['pos'].min(0),m['pos'].max(0); return dict(m,pos=(m['pos']-np.array([(lo[0]+hi[0])/2,lo[1]+sink*(hi[1]-lo[1]),(lo[2]+hi[2])/2]))*scale)
def scan(name,src,tris=(6000,1200,220),pick=None,sink=0.0,scale=1.0,size=1024,res='1k',cut=False,least=0,whole=False,keep=None,**look):
    M,P=gltf(src,res); by={}
    for m in M: by.setdefault(m['name'],[]).append(m)
    names=list(by) if pick is None else [list(by)[i] for i in pick]; V=[]
    if whole: names=[None]
    for n in names:
        L=[weld(m) for m in (M if n is None else by[n]) if m['mat']==0]
        if not L: continue
        m=centred(join(L) if len(L)>1 else L[0],sink,scale); 
        if keep is not None: m=keep(m)
        if len(m['idx'])//3<least: continue
        V.append([fewer(m,t,loose=not cut) for t in tris])
    put(name,V,cut); pictures(name,P[0],size,cut,**look)
def above(y):                                                 # leave away what lies under the ground
    def f(m): k=m['pos'][m['idx'].reshape(-1,3)][...,1].max(1)>y; ix=m['idx'].reshape(-1,3)[k].ravel(); used,inv=np.unique(ix,return_inverse=True); return dict(m,pos=m['pos'][used],nor=m['nor'][used],uv=m['uv'][used],idx=inv.astype(np.uint32).ravel())
    return f
def shells():
    f=lambda k: cv2.imread(f'/home/claude/assets/leaf/ShellSet001_2K-JPG_{k}.jpg',cv2.IMREAD_COLOR); O=f('Opacity')[...,0]; k,lab,st,ce=cv2.connectedComponentsWithStats((O>128).astype(np.uint8),8); V=[]; H=O.shape[0]
    for i in range(1,k):
        x,y,w,h,a=st[i]
        if a<8000: continue
        size=0.085; L=[]
        for n in (9,5,3):
            u,v=np.meshgrid(np.linspace(0,1,n),np.linspace(0,1,n)); r=np.hypot((u-0.5)*2,(v-0.55)*2); s=size/max(w,h); P=np.stack([(u-0.5)*w*s,0.30*size*np.clip(1-r**2.2,0,1)**0.75-0.004,(v-0.5)*h*s],-1); gu=np.gradient(P,axis=1); gv=np.gradient(P,axis=0); N=unit(np.cross(gv,gu)); N*=np.sign(N[...,1:2]+1e-9); uv=np.stack([(x+u*w)/H,(y+v*h)/H],-1); q=np.arange(n*(n-1)).reshape(n-1,n)[:,:-1].ravel(); L.append(dict(pos=P.reshape(-1,3),nor=N.reshape(-1,3),uv=uv.reshape(-1,2),idx=np.column_stack([q,q+n,q+1,q+1,q+n,q+n+1]).ravel().astype(np.uint32)))
        V.append(L)
    put('shells',V,True); C=f('Color')[...,::-1].astype(np.float32)/255; N=f('NormalGL')[...,::-1].astype(np.float32)/255; al=cv2.GaussianBlur((O>128).astype(np.float32),(0,0),1.0); 
    for s,sub in ((1024,'max/'),(512,'')): z=lambda v: cv2.resize(v,(s,s),interpolation=cv2.INTER_AREA); Image.fromarray((np.clip(np.dstack([z(C)*0.92,z(al)]),0,1)*255).astype(np.uint8)).save(f'{OUT}/{sub}shells_c.webp',quality=86,exact=True); Image.fromarray((np.dstack([z(N[...,0]),z(N[...,1]),np.full((s,s),0.45,np.float32)])*255).astype(np.uint8)).save(f'{OUT}/{sub}shells_n.webp',quality=86)
ALL=dict(
    shells=shells,
    mossrocks=lambda: scan('mossrocks','rock_moss_set_01',(5000,900,160),sink=0.14),
    greyrocks=lambda: scan('greyrocks','rock_moss_set_02',(4500,800,140),sink=0.14),
    boulder=lambda: scan('boulder','boulder_01',(7000,1200,180),sink=0.12,res='2k',size=2048),
    seacrag=lambda: scan('seacrag','coast_rocks_05',(14000,2600,400),sink=0.10,res='2k',size=2048),
    ledge=lambda: scan('ledge','coast_land_rocks_03',(22000,4000,500),sink=0.16,res='2k',size=2048),
    driftlog=lambda: scan('driftlog','dead_tree_trunk_02',(9000,1600,220),sink=0.16,sat=0.5,gain=1.45,tint=(1.0,0.98,0.95)),
    driftwood=lambda: scan('driftwood','dry_branches_medium_01',(3500,700,120),sink=0.12,sat=0.45,gain=1.35),
    # the desert
    redrock1=lambda: scan('redrock1','namaqualand_boulder_04',(9000,1600,220),sink=0.10,res='2k',size=2048),
    redrock2=lambda: scan('redrock2','namaqualand_boulder_06',(9000,1600,220),sink=0.10,res='2k',size=2048),
    redrock3=lambda: scan('redrock3','namaqualand_boulder_02',(11000,2000,300),sink=0.08,res='2k',size=2048,whole=True),
    redrock4=lambda: scan('redrock4','namaqualand_boulder_03',(9000,1600,220),sink=0.08,res='2k',size=2048),
    redcliff1=lambda: scan('redcliff1','namaqualand_cliff_01',(18000,3200,450),sink=0.05,res='2k',size=2048,whole=True),
    redcliff2=lambda: scan('redcliff2','namaqualand_cliff_02',(18000,3200,450),sink=0.05,res='2k',size=2048,whole=True),
    redstones=lambda: scan('redstones','namaqualand_stones_01',(1600,300,70),sink=0.12),
    redrubble=lambda: scan('redrubble','namaqualand_rocks_01',(3500,600,110),sink=0.12),
    drybush=lambda: scan('drybush','wild_rooibos_bush',(9000,2600,700),sink=0.02,cut=True),
    darkbush=lambda: scan('darkbush','searsia_burchellii',(12000,3400,900),sink=0.02,cut=True),
    # the woods
    stump1=lambda: scan('stump1','tree_stump_01',(9000,1600,240),sink=0.06,res='2k',size=2048,whole=True),
    stump2=lambda: scan('stump2','tree_stump_02',(8000,1500,220),sink=0.06,res='2k',size=2048,whole=True),
    fallentree=lambda: scan('fallentree','dead_tree_trunk',(10000,1800,260),sink=0.14,res='2k',size=2048,whole=True),
    roots=lambda: scan('roots','root_cluster_01',(12000,2200,320),sink=0.08,res='2k',size=2048,whole=True),
    ferns=lambda: scan('ferns','fern_02',(4200,1300,380),sink=0.02,cut=True),
    # lava
    lavarock1=lambda: scan('lavarock1','rock_07',(8000,1400,200),sink=0.12,res='2k',size=2048,sat=0.35,gain=0.62),
    lavarock2=lambda: scan('lavarock2','rock_09',(8000,1400,200),sink=0.10,res='2k',size=2048,sat=0.30,gain=0.62),
)
if __name__=='__main__':
    for n in sys.argv[1:] or list(ALL): ALL[n]()
