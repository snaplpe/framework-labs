# Which grounds, things and plants no place uses: python3 tools/lab/places/prune.py [delete]
import json, glob, os, re, sys
P=os.path.dirname(os.path.abspath(__file__))+'/../../../public/places'; src=' '.join(open(f).read() for f in glob.glob(os.path.dirname(os.path.abspath(__file__))+'/../../../src/components/lab/places/**/*.ts',recursive=True)); words=set(re.findall(r"['\"`/]([a-z][a-z0-9_]*)(?=['\"`$_.])",src)); layers=set(l for f in glob.glob(P+'/*/place.json') for l in json.load(open(f))['layers']); gone=0
def drop(f):
    global gone; gone+=os.path.getsize(f)
    if 'delete' in sys.argv: os.remove(f)
G=json.load(open(P+'/ground/ground.json')); names=lambda d: sorted(set(re.sub(r'(_[cn])?\.webp$','',os.path.basename(f)) for f in glob.glob(f'{P}/{d}/*.webp')))
un=[n for n in names('ground') if n not in layers and n not in words]; print('grounds not used:',un)
for n in un:
    for f in glob.glob(f'{P}/ground/{n}_[cn].webp')+glob.glob(f'{P}/ground/max/{n}_[cn].webp'): drop(f)
for d in ('props','plants'):
    al=sorted(set(os.path.basename(f)[:-5] for f in glob.glob(f'{P}/{d}/*.json'))); un=[n for n in al if n not in words and not n.startswith('columns')]; print(d,'not used:',un)
    for n in un:
        for f in glob.glob(f'{P}/{d}/{n}.*')+glob.glob(f'{P}/{d}/{n}_*.webp')+glob.glob(f'{P}/{d}/max/{n}_*.webp'): drop(f)
print(round(gone/1e6,1),'MB')
