"""يجمع أوصاف الثمار في fruits.json بالترتيب نفسه: python fruit_meta.py <مجلد fruits> <خرج> [أنواع...]"""
import json
import sys

KINDS = ["apple", "greenApple", "orange", "pomegranate", "mango", "pear", "lemon", "banana", "grapes", "watermelon", "melon", "pumpkin", "pineapple"]
W, out = sys.argv[1:3]
json.dump({k: json.load(open(f"{W}/{k}.json", encoding="utf-8")) for k in sys.argv[3:] or KINDS}, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
