"""Findings per view, merged across window sizes. summary.py <out dir>"""
import glob, json, sys
from collections import Counter
total = Counter(); n = 0; missed = []
for f in sorted(glob.glob(sys.argv[1] + "/*.json")):
    d = json.load(open(f)); missed += d["unvisited"]
    for v in d["views"]:
        n += 1; seen = {}
        for size, items in v["sizes"].items():
            for x in items: seen.setdefault((x["k"], x["what"]), []).append((size, x.get("d"))); total[x["k"]] += 1
        for (k, what), at in seen.items():
            print(f"{v['place']} | {v['view'][:46]} | {k} | {what[:46]} | " + " ".join(f"{s}({d})" for s, d in at[:4]) + (f" +{len(at)-4}" if len(at) > 4 else ""))
print(n, "views;", dict(total), ";", len(missed), "triggers not reached")
if len(sys.argv) > 2: print("\n".join(missed))
