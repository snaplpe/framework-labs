#!/usr/bin/env python3
"""Keeps the live progress page's data. p.py now "title" ["detail"] | log "text" | pct N | stage N state ["note"] | pic file "caption"   (several in one call: separate with --)"""
import json, sys, datetime, os, shutil
S='/home/claude/redo/state.json'; OUT='/mnt/user-data/outputs/lab/progress.js'; PICS='/mnt/user-data/outputs/lab/pictures/'
now=lambda: datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
if os.path.exists(S): d=json.load(open(S))
else: d={"started":now(),"now":"","detail":"","percent":0,"pictures":[],"log":[],"stages":[
 {"name":"1. Breaking: walls, glass, tiles, concrete and wood come apart in real pieces","state":"next","note":""},
 {"name":"2. Physics engine: shapes, weights, joints, crashes and collapses","state":"next","note":""},
 {"name":"3. Disasters: how each one behaves and looks","state":"next","note":"Fire stays as it is, because you said it was perfect."},
 {"name":"4. Models: furniture, fittings, windows, doors, cars and building parts, in Low and Max","state":"next","note":""},
 {"name":"5. Low / Max switch, lighting and speed","state":"next","note":""},
 {"name":"6. Final check for errors and glitches","state":"next","note":""}]}
args=sys.argv[1:]; cmds=[]; cur=[]
for a in args+['--']:
    if a=='--':
        if cur: cmds.append(cur)
        cur=[]
    else: cur.append(a)
pics=[]
for c in cmds:
    k=c[0]
    if k=='now': d['now']=c[1]; d['detail']=c[2] if len(c)>2 else ''
    elif k=='log': d['log'].insert(0,{"time":now(),"text":c[1]})
    elif k=='pct': d['percent']=int(c[1])
    elif k=='stage':
        s=d['stages'][int(c[1])-1]; s['state']=c[2]
        if len(c)>3: s['note']=c[3]
    elif k=='pic':
        name=os.path.basename(c[1]); 
        if os.path.abspath(c[1])!=PICS+name: shutil.copy(c[1],PICS+name)
        d['pictures']=[p for p in d['pictures'] if p['file']!=name]; d['pictures'].insert(0,{"file":name,"caption":c[2],"time":now(),"v":int(datetime.datetime.now().timestamp())}); pics.append(PICS+name)
d['updated']=now(); json.dump(d,open(S,'w'),indent=1)
open(OUT,'w').write('progress('+json.dumps(d)+');\n')
R="C:\\Users\\Drkevin226\\Desktop\\Framework Labs 3D Lab\\"
print(json.dumps([{"stagedPath":OUT,"devicePath":R+"progress.js"}]+[{"stagedPath":p,"devicePath":R+"pictures\\"+os.path.basename(p)} for p in pics]))
