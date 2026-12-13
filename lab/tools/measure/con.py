import json,re,numpy as np
from PIL import Image
meta=json.load(open('meas/meta.json'))
def lin(c):
    c=c/255.0; return np.where(c<=0.03928,c/12.92,((c+0.055)/1.055)**2.4)
def lum(a): 
    l=lin(a.astype(np.float64)); return .2126*l[...,0]+.7152*l[...,1]+.0722*l[...,2]
PAPER=np.array([242,239,230])
res={}
for m in meta:
    tag=m['tag']; v,w,i=tag.split('-')
    L_=lambda n: np.asarray(Image.open(f'meas/{tag}-{n}.png').convert('RGB'))
    A,B,C,Dm=L_('A'),L_('B'),L_('C'),L_('Dm')
    for r in m['rects']:
        x0,y0=max(0,int(r['x'])),max(0,int(r['y'])); x1,y1=min(A.shape[1],int(r['x']+r['w'])),min(A.shape[0],int(r['y']+r['h']))
        if x1<=x0 or y1<=y0: continue
        sl=(slice(y0,y1),slice(x0,x1))
        a,b,cc,dm=[X[sl].astype(int) for X in (A,B,C,Dm)]
        d=np.abs(cc-dm).sum(2)
        mask=d>60
        if mask.sum()<20: continue
        core=mask&(d>=0.85*d[mask].max())
        if core.sum()<20: core=mask
        if r['knock']:
            fgl=lum(a[core]); bgl=lum(PAPER[None,:])[0]
        else:
            fgl=lum(cc[core]); bgl=lum(b[core])
        hi=np.maximum(fgl,bgl); lo=np.minimum(fgl,bgl); ratio=(hi+.05)/(lo+.05)
        mask=core
        if mask.sum()<20: continue
        res.setdefault((v,w,r['role'],r['knock']),[]).append((int(i),float(np.percentile(ratio,5)),float(np.median(ratio)),r['fs']))
out=[]
print('variant width role  need  min-of-p5(10 frames)  median-of-medians  worst frame  verdict')
for k,vals in sorted(res.items()):
    v,w,role,knock=k
    need=4.5 if role!='title' else 3.0
    p5=[x[1] for x in vals]; med=[x[2] for x in vals]
    worst=min(vals,key=lambda x:x[1])
    name=role+('(HEELS cut-out)' if knock else '')
    print(v.upper(),w,name,need,round(min(p5),2),round(float(np.median(med)),2),'frame',worst[0],'PASS' if min(p5)>=need else 'FAIL')
