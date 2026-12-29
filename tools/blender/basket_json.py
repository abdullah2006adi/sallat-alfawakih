"""يكتب basket.json: مقطع الجدار الداخلي والحافة والرسغان واتجاها الساعدين.

python basket_json.py <rig.json من basket_build> <basket.json>
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import basket_wicker as W  # noqa: E402

rig = json.load(open(sys.argv[1]))
inner = [{"y": 0, "a": round(W.AR - W.RT, 4), "b": round(W.BR - W.RT, 4)}]
for ins, y in W.INNER[1:]:
    inner.append({"y": round(float(y), 4), "a": round(W.AI_ - ins, 4), "b": round(W.BI_ - ins, 4)})
inner[-1]["y"] = round((W.FLOOR_Y + W.FLOOR_MID) / 2, 4)
out = {
    "restTiltDeg": rig["tilt"],
    "inner": inner,
    "rim": {"a": round(W.AR, 4), "b": round(W.BR, 4), "r": W.RT},
    "wrist": rig["wrist"],
    "arm": rig["arm"],
}
json.dump(out, open(sys.argv[2], "w"), separators=(",", ":"))
print(json.dumps(out))
