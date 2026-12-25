"""Ordered release ledger. Preserve retired tiers for prior owners and pricing history."""
import re

BASE = {'v1': 1499, 'astra': 2999}
FIXED = {'lite': 799, 'carlite14': 1399}
BUNDLES = {'pair135'+k:'Forge-Studio-Lite-'+k.title()+'-Astra-1.3.5-b1.zip' for k in ('car','studio','both')}
FIXED.update(dict.fromkeys(BUNDLES,3499))
FLOOR, STEP, LAUNCH = 499, 500, 2999

def catalog_prices(releases):
    if [e['tier'] for e in releases[:2]] != list(BASE):
        raise ValueError('Keep both original Studio licenses in order')
    editions, rows, files, versions = {}, [], set(), set()
    for i,e in enumerate(releases):
        key=e['tier']
        if not re.fullmatch('[a-z][a-z0-9]{1,39}',key) or key in editions or not e['builds']:
            raise ValueError('Missing builds or duplicate Studio license')
        if key in BUNDLES:
            if (e['label']!='Use Lite and Astra Together' or len(e['builds'])!=1
                    or e['builds'][0]['name']!=BUNDLES[key]):
                raise ValueError('Unexpected Lite and Astra bundle')
        elif not re.fullmatch(r'v[0-9][a-zA-Z0-9 .-]*',e['label']):
            raise ValueError('Invalid version label')
        if key=='lite':
            if any(b['version'] not in ('1.0 Lite','1.1 Lite','1.2 Lite') for b in e['builds']):
                raise ValueError('Unexpected Lite version')
        elif key=='carlite14':
            if any(b['version']!='1.4 Car Lite' for b in e['builds']):
                raise ValueError('Car Lite includes only the standalone car editor')
        elif key=='astra1x4':
            if any(not re.fullmatch(r'1\.4\.[0-9]+ Astra',b['version']) for b in e['builds']):
                raise ValueError('The 1.4 license only covers Astra 1.4 builds')
        elif i>=2 and key not in BUNDLES:
            version=e['builds'][0]['version']
            if not re.fullmatch(r'[1-9][0-9]*\.[0-9]+\.[0-9]+ Astra',version) or version.startswith(('1.0.','1.2.','1.4.')) or version in versions:
                raise ValueError('Add a rebuild to its existing license')
            versions.add(version)
            if any(b['version']!=version for b in e['builds']):
                raise ValueError('One version per new license')
        # The two existing offers start at their current prices. Each later paid
        # version counts once, even if it is subsequently retired.
        drops=sum(r["tier"] not in FIXED for r in releases[max(2,i+1):])
        price=FIXED[key] if key in FIXED else max(FLOOR,BASE.get(key,LAUNCH)-STEP*drops)
        editions[key]=dict(label=e['label'],cents=price,retired=bool(e.get('retired',False)))
        for b in e['builds']:
            if (b['name'] in files or not re.fullmatch(r'Forge-Studio-[a-zA-Z0-9.-]+-b[0-9]+\.zip',b['name'])
                    or len(b['summary'].split())!=12 or b['bytes']<=0 or b['build']<1):
                raise ValueError('Invalid or repeated paid build')
            files.add(b['name'])
        rows[0:0]=[dict(b,tier=key) for b in e['builds']]
    return editions,rows
