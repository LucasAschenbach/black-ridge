from paths import HERE, RIDGE, WORK, native
import numpy as np, scipy.sparse as sp
from scipy.sparse.csgraph import connected_components
from glb import Glb
from body import K
D=RIDGE
def load(n):
    g=Glb(D+n+'.glb'); P,_=g.rest(True)
    for p in P: p['pos']=p['pos']*K/1e6
    return g,P
def comps(p):
    k=np.round(p['pos'],5); _,w=np.unique(k,axis=0,return_inverse=True); w=w.ravel(); t=w[p['tri']]; n=w.max()+1
    G=sp.coo_matrix((np.ones(len(t)*2),(np.r_[t[:,0],t[:,1]],np.r_[t[:,1],t[:,2]])),shape=(n,n)); c=connected_components(G,False)[1]; return c[w]
if __name__=='__main__':
    np.set_printoptions(precision=3,suppress=True)
    for n,m in (('swat-remastered','HeadGear.001'),('swat','night vis goggles'),('swat-remastered','Body.001'),('swat','helmet')):
        g,P=load(n); p=next(q for q in P if q['name']==m); c=comps(p); ct=c[p['tri'][:,0]]; print('==',n,m)
        for i in np.argsort(-np.bincount(ct))[:60]:
            f=ct==i;
            if f.sum()<60: break
            v=p['pos'][c==i]; print(i,f.sum(),v.min(0),v.max(0))
