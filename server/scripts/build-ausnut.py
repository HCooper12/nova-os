"""Build server/share/food/ausnut2023.json from FSANZ's published workbooks.

python3 server/scripts/build-ausnut.py <folder>   (standard library only)
The folder needs the AUSNUT 2023 "Food nutrient profiles", "Food details" and
"Food measures" .xlsx files. Source, licence and fields: share/food/README.md.
"""
import glob, json, os, re, sys, zipfile
import xml.etree.ElementTree as ET

NS={'m':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
def col(ref):
    n=0
    for ch in re.match(r'[A-Z]+',ref).group(0): n=n*26+ord(ch)-64
    return n-1
def sheets(path):
    z=zipfile.ZipFile(path)
    ss=[]
    if 'xl/sharedStrings.xml' in z.namelist():
        for si in ET.parse(z.open('xl/sharedStrings.xml')).getroot().findall('m:si',NS):
            ss.append(''.join(t.text or '' for t in si.iter('{%s}t'%NS['m'])))
    wb=ET.parse(z.open('xl/workbook.xml')).getroot()
    rel={r.get('Id'):r.get('Target') for r in ET.parse(z.open('xl/_rels/workbook.xml.rels')).getroot()}
    out={}
    for s in wb.find('m:sheets',NS):
        t=rel[s.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id')]
        t=t.lstrip('/'); t=t if t.startswith('xl/') else 'xl/'+t
        rows=[]
        for r in ET.parse(z.open(t)).getroot().iter('{%s}row'%NS['m']):
            row=[]
            for c in r.findall('m:c',NS):
                i=col(c.get('r')); 
                while len(row)<=i: row.append(None)
                v=c.find('m:v',NS)
                if c.get('t')=='s' and v is not None: val=ss[int(v.text)]
                elif c.get('t')=='inlineStr': val=''.join(x.text or '' for x in c.iter('{%s}t'%NS['m']))
                elif v is not None:
                    val=v.text
                    if c.get('t') is None or c.get('t')=='n':
                        try: val=float(val)
                        except: pass
                else: val=None
                row[i]=val
            rows.append(row)
        out[s.get('name')]=rows
    return out


folder=sys.argv[1]
def rows(match,sheet):
    path=[f for f in glob.glob(folder+'/*.xlsx') if re.search(match,os.path.basename(f),re.I)][0]
    return sheets(path)[sheet][3:]
d={'P':[r for r in rows('nutrient.profiles','Food nutrient profiles') if r and r[1]],
   'D':[r for r in rows('food.details','Food details') if r and len(r)>2],
   'M':[r for r in rows('food.measures','AUSNUT 2023') if r and r[1]]}
num=lambda x: round(float(x),2) if x not in (None,'') else None
D={r[2]:r for r in d['D'][1:] if len(r)>14}
def clean(s): return re.sub(r'\s+',' ',(s or '').replace('\xa0',' ')).strip()
M={}
for r in d['M']:
    k=r[1]; q,d1,d2,d3,d4,g=r[4],r[5],r[6],r[7],r[8],r[9]
    if clean(d1)=='density' or g in (None,0) : continue
    label=', '.join(x for x in map(clean,(d1,d2,d3,d4)) if x)
    if q and float(q)!=1: label=f'{q:g} {label}'
    M.setdefault(k,[])
    if [label,num(g)] not in M[k]: M[k].append([label,num(g)])
out=[]
for r in d['P']:
    k=r[1]; dd=D.get(k)
    f=dict(id=k,n=clean(r[3]),k=round(float(r[4])/4.184),p=num(r[7]),c=num(r[9]),f=num(r[8]),fb=num(r[15]),s=num(r[12]),na=round(float(r[25] or 0)),)
    if num(r[16]): f['a']=num(r[16])
    if dd:
        f['g']=clean(dd[14]); desc=clean(dd[5])
        if desc and desc.lower()!=f['n'].lower(): f['d']=desc[:260]
        if dd[10] not in (None,'') and abs(float(dd[10])-1)>0.004: f['sg']=num(dd[10])
    if k in M: f['m']=M[k][:14]
    out.append(f)
json.dump(out,open(os.path.join(os.path.dirname(__file__),'..','share','food','ausnut2023.json'),'w'),ensure_ascii=False,separators=(',',':'))

print(len(out),'foods written')
