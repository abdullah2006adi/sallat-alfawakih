# يبني السلة واليدين من مجسم Tripo إلى work\props\basket\basket_pack.glb. يُشغَّل من جذر المشروع.
#   tools\blender\basket_all.ps1                          كل الخطوات
#   tools\blender\basket_all.ps1 -From wicker             من خطوة معينة: split, hands, low, wicker, finish, build
#   tools\blender\basket_all.ps1 -From build -Light keep  بلا حساب جديد للضوء
# الناتج يُنسخ بعد مراجعته إلى src\assets\models\basket.glb ومعه basket.json.
param(
  [ValidateSet('split', 'hands', 'low', 'wicker', 'finish', 'build')][string]$From = 'split',
  [ValidateSet('', 'keep')][string]$Light = '',
  [string]$Python = 'D:\UnrealProjects\FruitBasket_Tools\venv\Scripts\python.exe',
  [string]$Blender = 'D:\UnrealProjects\StreetCrossing_Tools\blender\Blender Foundation\Blender 4.5\blender.exe'
)
$env:PYTHONIOENCODING = 'utf-8'
$t = "$PSScriptRoot"; $w = Join-Path (Get-Location) 'work\props\basket'; $order = 'split', 'hands', 'low', 'wicker', 'finish', 'build'
$todo = $order[$order.IndexOf($From)..5]
function Invoke-Blender([string]$script, [string[]]$rest) {
  $free = (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1MB
  if ($free -lt 4) { throw ('الذاكرة الحرة {0:n1} غيغابايت، والمطلوب 4' -f $free) }
  & $Blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python "$t\$script" -- $t @rest | Select-String -CaseSensitive 'Error|Traceback|line [0-9]|^TRIS'
  if ($LASTEXITCODE) { throw "${script}: Blender $LASTEXITCODE" }
}
foreach ($s in $todo) {
  "== $s"
  switch ($s) {
    'split'  { & $Python "$t\basket_split.py" 'Assets\Source\tripo\basket.glb' $w }
    'hands'  { & $Python "$t\basket_hands.py" $w }
    'low'    { Invoke-Blender 'basket_low.py' @($w) }
    'wicker' { & $Python "$t\basket_wicker.py" $w }
    'finish' { & $Python "$t\basket_finish.py" $w }
    'build'  {
      $a = @($w, "$w\basket_raw.glb", "$w\rig.json"); if ($Light) { $a += $Light }
      Invoke-Blender 'basket_build.py' $a
      & $Python "$t\basket_json.py" "$w\rig.json" "$w\basket.json" | Out-Null
      node tools\pack.mjs "$w\basket_raw.glb" "$w\basket_pack.glb" --color 2048 --normal 2048 --q 82 --nq 76
    }
  }
}
