# مشهد Unreal

استوديو تصوير لا يدخل منه شيء في اللعبة. خلفية اللعبة هي الصورة `Reference/03-background-empty.jpeg`، لأن المحاولات الثلاث لم تبلغها، والتفصيل في آخر [`DECISIONS.md`](DECISIONS.md).

![الصورة المرجعية إلى اليسار، والمحاولة الثالثة إلى اليمين](shots/gate5/reference-vs-unreal.jpg)

## المكان

المشروع في `D:\UnrealProjects\FruitBasket`، وحجمه 3 جيجابايت، وإصداره Unreal Engine 5.9. وتقريره الكامل في `Deliver\REPORT.md` داخله.

| المجلد | ما فيه |
|---|---|
| `Scripts` | البرامج التي تصنع المشهد وتصوّره |
| `SourceData` | الأصول الأصلية والمجسمات الناتجة من البرامج |
| `Content` | المشهد داخل Unreal |
| `Deliver\compare` | المحاولات الثلاث، كل واحدة بجوار الصورة 03 وفوقها |
| `Deliver\final` | صور المحاولة الثالثة: المنظر، وست طبقات مقصوصة، والعمق، وقناع الريح، والإضاءة المحيطة |
| `Deliver\ASSETS.md` | سجل الأصول ورخصها، وكلها CC0 |

## فتحه

1. افتح `FruitBasket.uproject`. يبدأ المحرر على مستوى فارغ.
2. افتح `Content/Studio/Maps/Orchard`، واختر الكاميرا `StudioCamera`.

السماء في المحرر سوداء والضوء مسطح، وهذا ليس عطلاً: برنامج التصوير يضيف السماء والضباب والألوان بعد أن ينتهي المحرك.

## إعادة التصوير

إن لم يتغير المشهد فالخطوة الثالثة وحدها تكفي.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "D:\UnrealProjects\FruitBasket\Scripts\rebuild_geometry.ps1"
powershell -NoProfile -ExecutionPolicy Bypass -File "D:\UnrealProjects\FruitBasket\Scripts\build_scene.ps1"
powershell -NoProfile -ExecutionPolicy Bypass -File "D:\UnrealProjects\FruitBasket\Scripts\render.ps1" -What game
```

| الخطوة | عملها | المدة على هذا الجهاز |
|---|---|---|
| 1 | تصنع المجسمات من جديد | 5 دقائق |
| 2 | تدخلها في Unreal وتبني المستوى من أوله، فيُمحى أي تعديل يدوي فيه | دقيقتان |
| 3 | تصوّر منظر اللعبة إلى `Deliver\render\game_view.png` | دقيقتان |

جُرّبت الثلاث بعد ترتيب المشروع ونجحت، والمستوى المعاد بناؤه يعطي الصورة المسلَّمة نفسها. أما `-What plates`، وهو يعيد ما في `Deliver\final`، فلم يُجرَّب من مكانه الجديد.

المسارات داخل البرامج مطلقة، فإن نُقل المشروع لزم تعديلها.
