"""nudge the front row until its outline sits on the measurements of the sheet"""
from paths import HERE, RIDGE, WORK, native
import bpy, kit,re; from project import FRONT
PX,FLOOR=693.,1388.
import numpy as np
s=open(HERE/'kit.py').read()
for k in('rook','flux','vale','flint'):
    L=kit.LAY[k]; F=FRONT[k]; X=lambda r:(r[:,0]-F['cx'])/PX; Y=lambda r:(FLOOR-r[:,1])/PX+.005
    kit.dress(k)
    for it in range(5):
        kit.G.clear(); kit.LM.clear(); kit.vest(k)
        for i,(u,w) in enumerate(list(L['cells'])):
            m,r=kit.LM[f'pouch{i}'],F[f'pouch{i}']; a,b=m[:,0],X(r); L['cells'][i]=(round(u+(b.mean()-a.mean())*.85,4),round(w*(np.ptp(b[:2])/np.ptp(a[:2])),4))
        for n in('side','radio'):
            u,w,t,b_=L[n]; m,r=kit.LM[n],F[n]; L[n]=(round(u+(X(r).mean()-m[:,0].mean())*.7,4),round(np.clip(w*(np.ptp(X(r)[:2])/np.ptp(m[:2,0]))**.6,.045,.085),4),round(t+(Y(r)[:2].mean()-m[:2,1].mean())*.8,4),round(b_+(Y(r)[2:].mean()-m[2:,1].mean())*.8,4))
        top=np.mean([Y(F[f'pouch{i}'])[:2].mean()-kit.LM[f'pouch{i}'][:2,1].mean() for i in range(len(L['cells']))]); bot=np.mean([Y(F[f'pouch{i}'])[2:].mean()-kit.LM[f'pouch{i}'][2:,1].mean() for i in range(len(L['cells']))]); L['top']=round(L['top']+top*.8,4); L['bot']=round(L['bot']+bot*.8,4)
    print(k,L['cells'],L['top'],L['bot'],L['side'],L['radio'],'resid',[round(float(np.abs(kit.LM[f'pouch{i}'][:,0]-X(F[f'pouch{i}'])).max()*100),2) for i in range(len(L['cells']))])
    i=s.index(f" {k}=dict(cells="); j=s.index("\n",i); ln=s[i:j]; ln=re.sub(r"cells=\[.*?\]",'cells='+repr(L['cells']),ln); ln=re.sub(r"top=[-.\d]+,bot=[-.\d]+",f"top={L['top']},bot={L['bot']}",ln)
    for n in('side','radio'): ln=re.sub(n+r"=\(.*?\)",f"{n}={tuple(float(x) for x in L[n])!r}",ln)
    s=s[:i]+re.sub(r'np\.float64\((.*?)\)',r'\1',ln)+s[j:]
open(HERE/'kit.py','w').write(s)
