# يبني الثمار من المسح المحفوظ في work\props\fruits إلى <الاسم>_pack.glb و<الاسم>.json. يُشغَّل من جذر المشروع.
#   tools\blender\fruits_all.ps1                         الثمار كلها
#   tools\blender\fruits_all.ps1 -Kinds lemon,pear       خامات ثمار بعينها، ثم الملف كله
#   tools\blender\fruits_all.ps1 -NoSkin                 التجميع والضغط فقط
# المسح نفسه خطوة تُجرى مرة لكل مصدر: fruit_scan.py للثمار المستديرة، وfruit_dump.py ثم fruit_pear.py وfruit_banana.py للكمثرى والموز.
param(
  [string[]]$Kinds = @(), [string]$Out = 'fr', [switch]$NoSkin,
  [string]$Python = 'D:\UnrealProjects\FruitBasket_Tools\venv\Scripts\python.exe',
  [string]$Blender = 'D:\UnrealProjects\StreetCrossing_Tools\blender\Blender Foundation\Blender 4.5\blender.exe'
)
$env:PYTHONIOENCODING = 'utf-8'
$t = "$PSScriptRoot"; $w = Join-Path (Get-Location) 'work\props\fruits'
$all = 'apple', 'greenApple', 'orange', 'pomegranate', 'mango', 'pear', 'lemon', 'banana', 'grapes', 'watermelon', 'melon', 'pumpkin', 'pineapple'
if (-not $NoSkin) { foreach ($k in $(if ($Kinds) { $Kinds } else { $all })) { & $Python -W ignore "$t\fruit_skin.py" $w $k } }
$free = (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1MB
if ($free -lt 4) { throw ('الذاكرة الحرة {0:n1} غيغابايت، والمطلوب 4' -f $free) }
& $Blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python "$t\fruit_build.py" -- $t $w "$w\$Out.glb" @all | Select-String -CaseSensitive 'Error|Traceback|line [0-9]|^TOTAL'
if ($LASTEXITCODE) { throw "fruit_build.py: Blender $LASTEXITCODE" }
& $Python "$t\fruit_meta.py" $w "$w\$Out.json" @all
node tools\pack.mjs "$w\$Out.glb" "$w\${Out}_pack.glb" --color 1024 --normal 512 --q 80 --nq 72
