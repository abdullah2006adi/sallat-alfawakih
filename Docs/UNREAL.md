# مشهد Unreal

استوديو تصوير لا يدخل منه شيء في اللعبة. خلفية اللعبة هي الصورة `Reference/03-background-empty.jpeg`، والسبب في البند 49 من [`DECISIONS.md`](DECISIONS.md).

![الصورة المرجعية إلى اليسار، والمحاولة الثالثة إلى اليمين](shots/gate5/reference-vs-unreal.jpg)

## المكان

المشروع في `D:\UnrealProjects\FruitBasket`، وإصداره Unreal Engine 5.9. افتح `FruitBasket.uproject`، ثم المستوى `/Game/Studio/Maps/Orchard`.

| المجلد | ما فيه |
|---|---|
| `Scripts` | البرامج التي تصنع المشهد وتصوّره |
| `SourceData` | الأصول الأصلية والمجسمات الناتجة من البرامج |
| `Content` | المشهد داخل Unreal |
| `Deliver\compare` | المحاولات الثلاث، كل واحدة بجوار الصورة 03 وفوقها |
| `Deliver\final` | صور المحاولة الثالثة: اللقطة، وست طبقات بحوافها، والعمق، وقناع الريح، وصورة الإضاءة المحيطة |
| `Deliver\ASSETS.md` | سجل الأصول ورخصها، وكلها CC0 |

## إعادة التصوير

من PowerShell، بالترتيب، وتكفي الخطوة الأخيرة إن لم يتغير المشهد:

```powershell
cd D:\UnrealProjects\FruitBasket\Scripts
.\rebuild_geometry.ps1
.\build_scene.ps1
.\render.ps1 -What game
```

- الأولى تصنع المجسمات من جديد، والثانية تدخلها في Unreal وتبني المستوى، والثالثة تصوّر لقطة اللعبة إلى `Deliver\render\game_view.png`.
- `-What plates` يصوّر الطبقات والعمق إلى `Deliver\final`.
- الضوء والألوان في `Scripts\cfg\params.json`.

