import sys,io,json,re,numpy as np,pyarrow.parquet as pq,soundfile as sf,onnxruntime as ort
from multiprocessing import Pool
D=sys.argv[1]; SR=16000
def init():
    global S,F
    from transformers import WhisperFeatureExtractor
    F=WhisperFeatureExtractor(chunk_length=8)
    o=ort.SessionOptions(); o.intra_op_num_threads=1; o.inter_op_num_threads=1
    S=ort.InferenceSession(D+'/smart-turn-v3.2-cpu.onnx',o,providers=['CPUExecutionProvider'])
def prob(a):
    a=a[-8*SR:]
    if len(a)<8*SR: a=np.pad(a,(8*SR-len(a),0))
    f=F(a,sampling_rate=SR,return_tensors='np',padding='max_length',max_length=8*SR,truncation=True,do_normalize=True).input_features.astype(np.float32)
    return float(S.run(None,{'input_features':f})[0].reshape(-1)[0])
def row(r):
    a,sr=sf.read(io.BytesIO(r['audio']['bytes']),dtype='float32')
    if a.ndim>1:a=a.mean(1)
    if sr!=SR:
        n=int(len(a)*SR/sr); a=np.interp(np.arange(n)*sr/SR,np.arange(len(a)),a).astype(np.float32)
    out=[]
    for s in r['silence_spans']:
        d=s['end']-s['start']
        if d<0.3: continue
        t=' '.join(w['word'] for w in r['words'] if w['start']<s['start']+0.05)
        if not t: continue
        out.append(dict(id=r['id'],cohort=r['cohort'],label=s['label'],dur=round(d,3),text=t,p=prob(a[:int((s['start']+0.3)*SR)]),
          asked=(r['messages'] or [{'content':''}])[-1]['content'][-200:]))
    return out
if __name__=='__main__':
    rows=[]
    for i in (0,1): rows+=pq.read_table(f'{D}/validation-0000{i}-of-00002.parquet').to_pylist()
    with Pool(int(sys.argv[2]),init) as p: res=[x for l in p.imap_unordered(row,rows,8) for x in l]
    json.dump(res,open(D+'/pauses.json','w')); print(len(res))
