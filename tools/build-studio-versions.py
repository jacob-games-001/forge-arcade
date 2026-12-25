"""Run with python3 tools/build-studio-versions.py from the site root.
Append each published Studio commit and its description, oldest first.
Only editor files from the named commits go into offline distributions.
"""
import json, re, subprocess, io, zipfile
from pathlib import Path
from collections import Counter

history = [
    ('451b859','First level editor with playtesting and game export'),
    ('d60fd15','Level editor with Forge Engine 0.6.4'),
    ('ddf4352','First 3D Modeler, mesh editing, OBJ and keyframes'),
    ('45d4902','75 searchable 4K textures'),
    ('d4873c0','Starter gallery and combining projects'),
    ('ded3949','Blank scenes and freehand solid shapes'),
    ('a58f5c8','Transform handles, snapping and grounding'),
    ('e5769ad','Lighting controls, shadows and mirrored floors'),
    ('1bc0098','Sharper texture maps and rotation'),
    ('41b9f3d','Texture proportions and per-unit tiling'),
    ('b6a417f','Bevels, glass, reflections and texture relief'),
    ('38e9950','Sculpting brushes, symmetry and sphere workflow'),
    ('d431c69','Skin tones and fabrics in a 100-material library'),
    ('1bbc99e','Photographic skin detail'),
    ('1c4b821','Rigging, hand poses, hair and expressions'),
    ('89f662e','Grabbing, carrying and releasing objects'),
    ('8e648f5','Detailed humans, physics, curves, cameras, GLB and FBX'),
    ('0f80539','Safer autosave, protected editor shortcuts and more reliable saved games'),
    ('4c823a9','Release candidate · Forge Render, sculpt masks, humanoid rigging, WebM export and World builder'),
]
url='https://jacob-games-001.github.io/forge-arcade/'
out=Path('studio-downloads')
out.mkdir(exist_ok=True)
files='LICENSE docs/API.md engine/forge.js studio.html studio.js studio-runtime.js gamemaker.js play-level.html modeler.html modeler.css modeler.js anatomy.js exchange.js Studio-take.forge Pick-up-and-release.forge'.split()

def git(*args):
    return subprocess.check_output(['git',*args])

def pack(paths):
    data=io.BytesIO()
    with zipfile.ZipFile(data,'w') as z:
        for name,blob in sorted(paths.items()):
            info=zipfile.ZipInfo(name,(2026,1,1,0,0,0))
            info.external_attr=0o100644<<16
            z.writestr(info,blob,compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
    with zipfile.ZipFile(data) as z:
        assert z.testzip() is None
    return data.getvalue()

def package(c,version,build,summary):
    names=git('ls-tree','-r','--name-only',c,'--',*files).decode().splitlines()
    blobs={n:git('show',c+':'+n) for n in names}
    assert {'LICENSE','studio.html','studio.js','engine/forge.js','gamemaker.js','studio-runtime.js','play-level.html'}<=blobs.keys()
    model='modeler.html' in blobs
    token=f'{version}-b{build}'
    # Isolate local saves even in browsers that share storage between file URLs.
    for n in ('modeler.js','studio.js'):
        if n not in blobs: continue
        s=blobs[n].decode()
        for key in ['forge-modeler-v1','forge-studio-autosave','forge-studio-saves','forge-layout']:
            s=s.replace("'"+key+"'", "'"+key+"-"+token+"'")
        if n=='studio.js':
            # file:// cannot fetch neighboring scripts for the Export game action.
            old="await Promise.all([fetch('engine/forge.js').then((r) => r.text()), fetch('studio-runtime.js').then((r) => r.text())])"
            assert old in s
            s=s.replace(old,json.dumps([blobs[f].decode() for f in ('engine/forge.js','studio-runtime.js')]))
            s=s.replace("window.open('create.html#submit'", "window.open('"+url+"create.html#submit'")
            s=s.replace("location.href.replace(/studio\\.html.*$/, 'play-level.html')",repr(url+'play-level.html'))
        blobs[n]=s.encode()
    for n in ['studio.html','play-level.html','modeler.html']:
        if n not in blobs:continue
        s=blobs[n].decode().replace('<link rel="manifest" href="manifest.webmanifest">','')
        s=s.replace('href="index.html"',f'href="{url}"')
        s=s.replace('</title>',f' · {version} build {build}</title>',1)
        if n!='play-level.html':
            s=s.replace('<link rel="stylesheet" href="versions.css">','')
            s=s.replace('<script src="studio-versions.js"></script><script src="versions.js"></script>','')
            s=s.replace('<a href="versions.html" id="studioDownloads">↓ Versions</a>','')
            badge=f'<a class="btn" style="color:#8fe0d4;font-size:12px" href="{url}versions.html" target="_blank" rel="noopener">↓ Versions</a>'
            s=s.replace('<button id="playBtn"',badge+'<button id="playBtn"',1) if n=='studio.html' else s.replace('</header>',badge+'</header>',1)
        for ref in re.findall(r'(?:src|href)="([^"]+)"',s):
            assert ref in blobs or ref.startswith(('https:','data:','#')), (n,ref)
        blobs[n]=s.encode()
    primary='modeler.html' if model else 'studio.html'
    other='<a href="studio.html">Level editor</a>' if model else ''
    blobs['index.html']=f'''<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Forge Studio {version}</title>
<style>body{{background:#111720;color:#edf2fc;font:16px/1.6 system-ui;margin:10vh auto;padding:22px;max-width:600px}}small{{color:#88dbca}}a{{display:inline-block;color:#9deade;padding:10px 15px;border:1px solid #465567;border-radius:9px;margin:8px 6px 8px 0;text-decoration:none}}a:first-of-type{{background:#98e1d2;color:#10232a;font-weight:bold}}a:hover{{border-color:#fff}}</style>
<small>FORGE STUDIO · BUILD {build}</small><h1>Version {version}</h1><p>{summary}</p>
<a href="{primary}">Open {'3D Modeler' if model else 'level editor'} →</a>{other}
<p>Keep this folder together. Open it in a browser with WebGL 2. Browser saves are separate for each build. Keep a backup before opening newer projects in earlier versions.</p>
<a href="{url}versions.html" target="_blank" rel="noopener">All versions online</a><a href="LICENSE">License</a></html>'''.encode()
    blobs['README.txt']=f'''Forge Studio {version} · build {build}
Extract this ZIP before opening index.html. Keep all files together.
The editor runs locally. Sharing, online submissions and downloading other builds require internet access.
Source snapshot {c}. Packaged for local use with isolated saves, offline game export and online navigation links.
See LICENSE for the included engine terms.
'''.encode()
    return {f'Forge-Studio-{token}/{name}':blob for name,blob in blobs.items()}

rows=[]
counts=Counter()
complete={}
for c,summary in history:
    version=re.search(rb"const VERSION = '([0-9.]+(?:-rc\.[0-9]+)?)'",git('show',c+':engine/forge.js')).group(1).decode()
    counts[version]+=1
    build=counts[version]
    paths=package(c,version,build,summary)
    name=f'Forge-Studio-{version}-b{build}.zip'
    data=pack(paths)
    (out/name).write_bytes(data)
    complete.update(paths)
    rows.append(dict(version=version,build=build,name=name,bytes=len(data),summary=summary))
bundle=pack(complete)
(out/'Forge-Studio-all.zip').write_bytes(bundle)
Path('studio-versions.js').write_text('// Generated by tools/build-studio-versions.py\nwindow.studioArchive = '+json.dumps(dict(allBytes=len(bundle),builds=rows[::-1]),indent=2)+';\n')
print(len(rows),'builds across',len(counts),'versions.',len(bundle),'bytes combined.')
