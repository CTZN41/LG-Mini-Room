# All eight rugs were drawn in one projection (long edge sloping ~0.3, short edge ~0.6). Measure that projection on the
# rectangular rugs, then turn every whole picture into the room's 2:1 floor projection with the same map, so round
# shapes keep their outline. The edge is redrawn one pixel wide in each rug's own outline colour.
import glob,os,json,collections
import numpy as np
from PIL import Image
SRC='C:/Users/aicam/Desktop/러그';import sys
OUT=sys.argv[1] if len(sys.argv)>1 else os.path.join(os.environ['TEMP'],'rugwork')
def native(path):
    im=Image.open(path).convert('RGBA');w,h=im.size;b=13;n=Image.new('RGBA',(w//b,h//b));src=im.load();dst=n.load()
    for y in range(h//b):
        for x in range(w//b):dst[x,y]=src[x*b+b//2,y*b+b//2]
    return n
def extremes(im):
    a=np.array(im)[:,:,3]>0;ys,xs=np.nonzero(a);pick=lambda sel:np.array([xs[sel].mean(),ys[sel].mean()])
    return pick(xs==xs.min()),pick(ys==ys.min()),pick(xs==xs.max()),pick(ys==ys.max())
paths={os.path.basename(p).split(' ')[0]:p for p in glob.glob(SRC+'/*.png')}
nats={n:native(p) for n,p in paths.items()}
# Directions of the drawing's floor axes, from the rectangular rugs: x = back corner -> right corner, y = back -> left.
ex=[];ey=[]
for n in ['rug_02_cream_shag','rug_04_mint_stripe','rug_06_lavender_checker','rug_07_fringe_kilim']:
    L,T,R,B=extremes(nats[n]);a=R-T;b=B-L;c=L-T;d=B-R
    ex.append((a+b)/2/np.linalg.norm((a+b)/2));ey.append((c+d)/2/np.linalg.norm((c+d)/2))
ex=np.mean(ex,0);ex/=np.linalg.norm(ex);ey=np.mean(ey,0);ey/=np.linalg.norm(ey)
S=2.25*32/28                                     # drawing pixels per floor unit: the stripe rug comes out 28 long, like the shop's 줄무늬 면 러그
A=np.column_stack([ex*S,ey*S])                    # floor (x,y) -> drawing pixels (linear part)
print('바닥 x축 방향',ex.round(3),'y축 방향',ey.round(3),'기울기',round(ex[1]/ex[0],2),round(ey[1]/-ey[0],2))
info={}
for n in sorted(nats):
    nat=nats[n];arr=np.array(nat);op=arr[:,:,3]>0;h,w=op.shape;src=nat.load()
    # outline colour: the most common colour on the drawing's own edge
    edge=collections.Counter()
    for y in range(h):
        for x in range(w):
            if op[y,x] and any(not(0<=x+dx<w and 0<=y+dy<h) or not op[y+dy,x+dx] for dx,dy in((1,0),(-1,0),(0,1),(0,-1))):edge[src[x,y]]+=1
    ink=edge.most_common(1)[0][0]
    Ainv=np.linalg.inv(A);ys,xs=np.nonzero(op);pts=np.stack([xs+.5,ys+.5])
    fl=Ainv@pts;x0,y0=fl[0].min(),fl[1].min();x1,y1=fl[0].max(),fl[1].max()
    fw,fd=int(np.ceil(x1-x0)),int(np.ceil(y1-y0))
    W,H=2*(fw+fd)+2,fw+fd+2;ax=2*fd+1;ay=1
    out=Image.new('RGBA',(W,H),(0,0,0,0));dst=out.load()
    for py in range(H):
        for px in range(W):
            s=(px+.5-ax)/2;t=py+.5-ay;x=(s+t)/2+x0;y=(t-s)/2+y0
            q=A@np.array([x,y]);ix,iy=int(q[0]),int(q[1])
            if 0<=ix<w and 0<=iy<h and op[iy,ix]:dst[px,py]=src[ix,iy]
    o=np.array(out)
    # Tidy the edge: drop single pixels sticking out, fill single-pixel nicks.
    for _ in range(2):
        m=o[:,:,3]>0;pm=np.pad(m,1);cnt=pm[:-2,1:-1].astype(int)+pm[2:,1:-1]+pm[1:-1,:-2]+pm[1:-1,2:]
        o[m&(cnt<=1)]=0
        hole=(~m)&(cnt>=3)
        if hole.any():
            pc=np.pad(o,((1,1),(1,1),(0,0)))
            for yy,xx in zip(*np.nonzero(hole)):
                for dy,dx in((0,1),(0,-1),(1,0),(-1,0)):
                    c=pc[yy+1+dy,xx+1+dx]
                    if c[3]:o[yy,xx]=c;break
    m=o[:,:,3]>0;rim=m.copy()
    rim[1:-1,1:-1]=m[1:-1,1:-1]&~(m[:-2,1:-1]&m[2:,1:-1]&m[1:-1,:-2]&m[1:-1,2:])
    o[rim]=ink;out=Image.fromarray(o)
    out.save(f'{OUT}/{n}.png')
    info[n]={'w':fw,'d':fd,'size':[W,H],'anchor':[ax,ay]}
    print(n,'→ 바닥',fw,'x',fd,'그림',W,'x',H)
json.dump(info,open(f'{OUT}/_measure.json','w'),ensure_ascii=False,indent=1)
