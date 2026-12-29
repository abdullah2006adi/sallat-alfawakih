# الجهاز والأدوات

فُحص في 28 ديسمبر 2026.

| البند | الموجود |
|---|---|
| النظام | Windows 11 Pro، 10.0.26300 |
| المعالج | Intel Core i7-14700KF، 20 نواة و28 مسار تنفيذ |
| الذاكرة | 32 جيجابايت |
| بطاقة الرسوم | NVIDIA RTX 4070 Ti، بذاكرة 12 جيجابايت |
| المساحة الفارغة | القرص C: نحو 400 جيجابايت، والقرص D: نحو 562 |
| Unreal Engine | 5.9.0، ومعه Unreal MCP وAll Toolsets وMovie Render Queue وPCG وFab وHDRI Backdrop |
| Node.js | 24.22.3، مع npm 11.19.1، في `C:\pinokio\bin\miniforge` |
| Git | 2.56.1، في `C:\pinokio\bin\miniforge\Library\bin` |
| FFmpeg | 8.1.2، في المجلد نفسه |
| Python | 3.12.10، وللمشروع بيئة مستقلة في `D:\UnrealProjects\FruitBasket_Tools\venv` |
| Blender | 4.5.10، في `D:\UnrealProjects\StreetCrossing_Tools\blender` (يُستعمل ولا يُعدَّل) |
| Chrome | 159، والإضافة متصلة |
| Firefox | 162.0.2، يُستعمل للفحص وحده بملف تعريف مؤقت |

الأدوات الثلاث الأولى ليست في مسار النظام، فتُضاف في كل أمر:

```powershell
$env:Path='C:\pinokio\bin\miniforge;C:\pinokio\bin\miniforge\Library\bin;'+$env:Path
```

## المواقع في Chrome

| الموقع | الحالة |
|---|---|
| Tripo | الدخول مفتوح، والخطة Pro، والرصيد عند البدء 585 نقطة، وتنتهي الخطة في 4 يناير 2027 |
| Sketchfab | الدخول مفتوح |
| Fab | الدخول مفتوح |
| Poly Haven وambientCG | لا يحتاجان إلى دخول |
| Mixamo وFreesound | الدخول غير مفتوح، وليسا ضروريين |

## حدود قائمة

- المنفذ 8000 يستعمله محرر Unreal مفتوح لمشروع آخر («قطع الشارع»). لا يُمس هذا المحرر ولا مشروعه، ويعمل مشروع هذه اللعبة من سطر الأوامر أو على منفذ آخر.
- مسار مستودع اللعبة طويل، لذلك وُضع مشروع Unreal وأدواته على القرص D.
