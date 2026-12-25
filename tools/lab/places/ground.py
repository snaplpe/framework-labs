# Scanned grounds for the places: fetches them (CC0, Poly Haven and ambientCG, from their mirrors on GitHub) and packs each into two pictures,
#   public/places/ground[/max]/<name>_c.webp  colour          <name>_n.webp  red, green: which way the surface leans (OpenGL); blue: how high it stands
# and ground.json: how many metres a picture covers, how rough it is, its mean colour.      python3 tools/lab/places/ground.py [name ...]
import json, os, re, subprocess, sys, numpy as np, cv2
from PIL import Image
HERE=os.path.dirname(os.path.abspath(__file__)); OUT=os.path.join(HERE,'../../../public/places/ground'); A='/home/claude/assets'
# name here: (name there, metres, roughness, what is done to its colour: (brightness, saturation, tint) )
G={
 'turf':('grass_ground',2.0,0.92,None), 'meadow':('Grass004',1.6,0.92,None), 'leafy':('leafy_grass',2.0,0.92,None), 'trail':('rocky_trail',2.6,0.9,None), 'track':('stony_dirt_path',2.0,0.92,None), 'gravel':('gravel_floor',1.6,0.9,None), 'mossrock':('mossy_rock',3.0,0.85,None), 'litter':('forest_floor',2.4,0.92,None),
 'drysand':('Ground080',1.8,0.93,None), 'sandy':('Ground054',2.0,0.93,None), 'ripples':('Ground055S',1.6,0.93,None), 'softsand':('Ground093C',2.2,0.94,None), 'wetsand':('damp_beach_sand',2.4,0.5,None), 'shells':('shell_floor_01',2.0,0.85,None), 'coral':('coral_gravel',2.0,0.88,None), 'searock':('seaside_rock',3.0,0.7,None),
 'snow':('Snow010A',2.6,0.75,None), 'snowlumps':('snow_02',3.0,0.75,None), 'crust':('Snow008A',3.2,0.75,None), 'thaw':('snow_03',2.2,0.85,None), 'greyrock':('Rock023',5.0,0.85,None), 'crag':('rock_face_03',5.0,0.88,None), 'scree':('gray_rocks',3.0,0.88,None),
 'redsand':('red_sand',2.4,0.93,None), 'dunes':('Ground098',2.6,0.93,None), 'redstones':('red_mud_stones',2.6,0.9,None), 'slickrock':('sandstone_cracks',4.0,0.88,None), 'redcracks':('cracked_red_ground',2.6,0.92,None), 'cliff':('cliff_side',6.0,0.88,None), 'laterite':('red_laterite_soil_stones',2.4,0.92,None),
 'leaves':('forest_leaves_02',2.2,0.9,None), 'leafbed':('leaves_forest_ground',2.2,0.88,None), 'pebbles':('ganges_river_pebbles',2.0,0.6,None), 'shore':('river_small_rocks',2.4,0.75,None), 'mud':('brown_mud_leaves_01',2.4,0.7,None), 'needles':('forest_ground_04',2.4,0.92,None),
 'moss':('Moss002',1.6,0.95,None), 'mossy':('Moss004',1.6,0.95,None), 'raked':('gravel_floor_02',1.2,0.9,None), 'slabs':('stone_pathway_02',2.4,0.8,None), 'earth':('brown_mud_dry',2.2,0.92,None),
 'blacksand':('coast_sand_05',2.2,0.8,None), 'cinders':('gravel_stones',1.8,0.85,None), 'basalt':('dark_rock',4.0,0.8,None), 'lavarock':('rock_wall_09',4.0,0.82,None), 'ash':('rock_ground',2.6,0.92,None), 'tundra':('Ground037',2.4,0.95,None),
}
def repo_of(there):                                           # (index.json: which scan is in which of the mirrors; a clone without its files costs next to nothing)
    r=json.load(open(f'{A}/index.json')).get(there); p=f'{A}/{r}'
    if not r: raise SystemExit('no scan '+there)
    if not os.path.isdir(p): os.makedirs(os.path.dirname(p),exist_ok=True); subprocess.run(['git','clone','-q','--filter=blob:none','--no-checkout','--depth','1',f'https://github.com/zuujis-cc0/{os.path.basename(p)}',p],check=True)
    return p
def fetch(there):
    p=repo_of(there); ph='/ph/' in p; pat=[f'/{there}/2k/{there}_{m}_2k.*' for m in ('diff*','nor_gl','disp')] if ph else [f'/{there}/2K-JPG/{there}_2K-JPG_{m}.jpg' for m in ('Color','NormalGL','Displacement')]
    d=f'{p}/{there}/'+('2k' if ph else '2K-JPG'); f=lambda k: next((os.path.join(d,x) for x in (os.listdir(d) if os.path.isdir(d) else []) if re.search(k,x)),None)
    for go in range(4):
        r=(f('_diff'),f('_nor_gl_'),f('_disp_')) if ph else (f('_Color'),f('_NormalGL'),f('_Displacement'))
        if all(r): return r
        subprocess.run(['/home/claude/assets/get.sh',p[len(A)+1:],*pat],check=True)
    raise SystemExit(f'{there}: could not fetch all of it')
def main(names):
    J=f'{OUT}/ground.json'; info=json.load(open(J)) if os.path.exists(J) else {}; os.makedirs(OUT+'/max',exist_ok=True)
    for n in names:
        there,size,rough,fix=G[n]; c,no,di=fetch(there); C=cv2.imread(c,cv2.IMREAD_COLOR)[...,::-1]; N=cv2.imread(no,cv2.IMREAD_COLOR)[...,::-1]; H=cv2.imread(di,cv2.IMREAD_UNCHANGED).astype(np.float32); H=H[...,0] if H.ndim==3 else H; S=2048
        C=cv2.resize(C,(S,S),interpolation=cv2.INTER_AREA); N=cv2.resize(N,(S,S),interpolation=cv2.INTER_AREA); H=cv2.resize(H,(S,S),interpolation=cv2.INTER_AREA); lo,hi=np.percentile(H[::4,::4],[1,99]); H=np.clip((H-lo)/(hi-lo+1e-6),0,1)
        if fix: k=C.astype(np.float32)/255; g=k.mean(-1,keepdims=True); k=np.clip((g+(k-g)*fix[1])*fix[0]*np.array(fix[2]),0,1); C=(k*255).astype(np.uint8)
        P=N.copy(); P[...,2]=(H*255).astype(np.uint8)
        for s,sub,q in ((2048,'/max',84),(1024,'',82)):
            a=C if s==S else cv2.resize(C,(s,s),interpolation=cv2.INTER_AREA); b=P if s==S else cv2.resize(P,(s,s),interpolation=cv2.INTER_AREA)
            Image.fromarray(a).save(f'{OUT}{sub}/{n}_c.webp',quality=q,method=4); Image.fromarray(b).save(f'{OUT}{sub}/{n}_n.webp',quality=q+2,method=4)
        lin=((C[::8,::8].astype(np.float32)/255)**2.2).mean((0,1)); info[n]=dict(size=size,rough=rough,mean=[round(float(v),4) for v in lin])
        print(n,there,info[n]['mean'],[os.path.getsize(f'{OUT}/max/{n}_{k}.webp')//1024 for k in 'cn'],[os.path.getsize(f'{OUT}/{n}_{k}.webp')//1024 for k in 'cn'],flush=True)
        now=json.load(open(J)) if os.path.exists(J) else {}; now[n]=info[n]; json.dump(now,open(J,'w'),separators=(',',':'),sort_keys=True)

if __name__=='__main__': main(sys.argv[1:] or list(G))
