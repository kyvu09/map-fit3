param(
  [switch]$SkipSign
)

$ErrorActionPreference = "Stop"

$env:DEVECO_SDK_HOME = "C:\Program Files\Huawei\DevEco Studio\sdk"
$env:JAVA_HOME       = "C:\Program Files\Huawei\DevEco Studio\jbr"
$env:NODE_HOME       = "C:\Program Files\Huawei\DevEco Studio\tools\node"
$env:PATH            = "$env:NODE_HOME;$env:JAVA_HOME\bin;$env:PATH"

$srcCfgPath = Join-Path $PSScriptRoot "entry\src\main\config.json"
$srcCfg     = Get-Content $srcCfgPath -Raw -Encoding UTF8 | ConvertFrom-Json

$envMap = @{}
$envPath = Join-Path $PSScriptRoot ".env"
if (Test-Path $envPath) {
  foreach ($rawLine in Get-Content $envPath -Encoding UTF8) {
    $line = $rawLine.Trim()
    if ($line.Length -eq 0 -or $line.StartsWith("#")) { continue }
    $eq = $line.IndexOf("=")
    if ($eq -gt 0) {
      $envMap[$line.Substring(0, $eq).Trim()] = $line.Substring($eq + 1).Trim().Trim('"').Trim("'")
    }
  }
}

$bundleName = if ($envMap.ContainsKey("APP_BUNDLE_NAME")) { $envMap["APP_BUNDLE_NAME"] } else { $srcCfg.app.bundleName }
$vendorName = if ($envMap.ContainsKey("APP_VENDOR"))      { $envMap["APP_VENDOR"] }      else { $srcCfg.app.vendor }

# 1. Compile Release (.bc bytecode for JerryScript)
Write-Host "1. Biên dịch Release (.bc) bằng Hvigor..." -ForegroundColor Cyan
& "C:\Program Files\Huawei\DevEco Studio\tools\node\node.exe" `
  "C:\Program Files\Huawei\DevEco Studio\tools\hvigor\bin\hvigorw.js" `
  assembleHap -p buildMode=release --no-daemon
if ($LASTEXITCODE -ne 0) { throw "Hvigor assembleHap thất bại (exit=$LASTEXITCODE)!" }

# 2. Normalize config.json (force API 4..6) & create icon.bin (prevents Error 40)
$liteSource = Join-Path $PSScriptRoot "entry\build\default\intermediates\lite_source\default"
$cfgPath    = Join-Path $liteSource "config.json"
$builtCfg   = Get-Content $cfgPath -Raw -Encoding UTF8 | ConvertFrom-Json
$ability    = $builtCfg.module.abilities[0]

Write-Host "2. Chuẩn hóa config.json (API 4-6) & icon.bin cho Huawei Watch Fit 3..." -ForegroundColor Cyan
$cleanModule = [ordered]@{
  deviceType = @("liteWearable")
  distro     = [ordered]@{
    deliveryWithInstall = $true
    moduleName          = "entry"
    moduleType          = "entry"
  }
  abilities  = @(
    [ordered]@{
      name          = ".MainAbility"
      srcLanguage   = "js"
      srcPath       = "MainAbility"
      icon          = "`$media:icon"
      description   = "`$string:MainAbility_desc"
      label         = "`$string:MainAbility_label"
      type          = "page"
      iconId        = $ability.iconId
      descriptionId = $ability.descriptionId
      labelId       = $ability.labelId
    }
  )
  js         = $srcCfg.module.js
}
if ($srcCfg.module.reqPermissions) {
  $cleanModule["reqPermissions"] = $srcCfg.module.reqPermissions
}

$cleanConfig = [ordered]@{
  app = [ordered]@{
    bundleName = $bundleName
    vendor     = $vendorName
    version    = [ordered]@{
      code = $srcCfg.app.version.code
      name = $srcCfg.app.version.name
    }
    apiVersion = [ordered]@{
      compatible  = 4
      target      = 6
      releaseType = "Release"
    }
  }
  deviceConfig = [ordered]@{}
  module       = $cleanModule
}

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($cfgPath, ($cleanConfig | ConvertTo-Json -Depth 8), $utf8NoBom)

$mediaDir = Join-Path $liteSource "assets\entry\resources\base\media"
if (Test-Path (Join-Path $mediaDir "icon.png.bin"))       { Copy-Item (Join-Path $mediaDir "icon.png.bin")       (Join-Path $mediaDir "icon.bin")       -Force }
if (Test-Path (Join-Path $mediaDir "icon_small.png.bin")) { Copy-Item (Join-Path $mediaDir "icon_small.png.bin") (Join-Path $mediaDir "icon_small.bin") -Force }
Get-ChildItem -Path $liteSource -Recurse -Filter "*.map" | Remove-Item -Force

# 3. Validate all compiled JS files with JerryScript parser
Write-Host "3. Kiểm tra cú pháp JerryScript (jerry.exe --parse-only)..." -ForegroundColor Cyan
$jerry = "C:\Program Files\Huawei\DevEco Studio\sdk\default\openharmony\js\build-tools\ace-loader\bin\jerry.exe"
$jsFiles = Get-ChildItem -Path (Join-Path $liteSource "assets\js\MainAbility") -Recurse -Filter "*.js"
foreach ($f in $jsFiles) {
  & $jerry --parse-only $f.FullName
  Write-Host ("   {0} -> exit={1}" -f $f.Name, $LASTEXITCODE)
  if ($LASTEXITCODE -ne 0) { throw "Lỗi JerryScript tại $($f.FullName)!" }
}

# 4. Pack unsigned .bin
$java     = "C:\Program Files\Huawei\DevEco Studio\jbr\bin\java.exe"
$hapToBin = "C:\Program Files\Huawei\DevEco Studio\sdk\default\openharmony\js\build-tools\binary-tools\haptobin_tool.jar"
$packTool = "C:\Program Files\Huawei\DevEco Studio\sdk\default\openharmony\toolchains\lib\app_packing_tool.jar"
$signTool = "C:\Program Files\Huawei\DevEco Studio\sdk\default\openharmony\toolchains\lib\hap-sign-tool.jar"

$unsignedBin = Join-Path $PSScriptRoot "entry\build\default\outputs\default\bin\entry-default-unsigned.bin"
$signedBin   = Join-Path $PSScriptRoot "entry\build\default\outputs\default\bin\entry-default-signed.bin"
$unsignedHap = Join-Path $PSScriptRoot "entry\build\default\outputs\default\entry-default-unsigned.hap"
$signedHap   = Join-Path $PSScriptRoot "entry\build\default\outputs\default\entry-default-signed.hap"
$outHap      = Join-Path $PSScriptRoot "Fit3Map-signed.hap"
New-Item -ItemType Directory -Path (Split-Path -Parent $unsignedBin) -Force | Out-Null

Write-Host "4. Đóng gói .bin cho Lite Wearable..." -ForegroundColor Cyan
& $java "-Dfile.encoding=UTF-8" -jar $hapToBin --project-path $liteSource --bin-path $unsignedBin
if ($LASTEXITCODE -ne 0) { throw "haptobin_tool thất bại (exit=$LASTEXITCODE)!" }

if ($SkipSign) {
  Write-Host "HOÀN TẤT KIỂM TRA BUILD (chế độ -SkipSign)! Đã tạo: $unsignedBin" -ForegroundColor Green
  exit 0
}

if (-not (Test-Path $envPath)) {
  throw "Thiếu file .env! Hãy sao chép .env.example thành .env và đặt .p12, .cer, .p7b vào thư mục signing\"
}

$p12   = Join-Path $PSScriptRoot $envMap["WATCH_KEYSTORE_FILE"]
$cer   = Join-Path $PSScriptRoot $envMap["WATCH_CERT_FILE"]
$p7b   = Join-Path $PSScriptRoot $envMap["WATCH_PROFILE_FILE"]
$alias = $envMap["WATCH_KEY_ALIAS"]
$spwd  = $envMap["WATCH_KEYSTORE_PASSWORD"]
$kpwd  = $envMap["WATCH_KEY_PASSWORD"]

foreach ($reqFile in @($p12, $cer, $p7b)) {
  if (-not (Test-Path $reqFile)) { throw "Không tìm thấy file chứng chỉ: $reqFile" }
}

Write-Host "5. Ký .bin -> đóng gói .hap -> ký .hap..." -ForegroundColor Cyan
& $java -jar $signTool sign-app -mode localSign -keyAlias $alias -keyPwd $kpwd -appCertFile $cer -profileFile $p7b -inForm bin -inFile $unsignedBin -signAlg SHA256withECDSA -keystoreFile $p12 -keystorePwd $spwd -outFile $signedBin -signCode 0
if ($LASTEXITCODE -ne 0) { throw "Ký .bin thất bại (exit=$LASTEXITCODE)!" }

& $java "-Dfile.encoding=UTF-8" -jar $packTool --mode hap --bin-path $signedBin --out-path $unsignedHap --force true
if ($LASTEXITCODE -ne 0) { throw "Đóng gói .hap thất bại (exit=$LASTEXITCODE)!" }

& $java -jar $signTool sign-app -mode localSign -keyAlias $alias -keyPwd $kpwd -appCertFile $cer -profileFile $p7b -inForm zip -inFile $unsignedHap -signAlg SHA256withECDSA -keystoreFile $p12 -keystorePwd $spwd -outFile $signedHap -signCode 0
if ($LASTEXITCODE -ne 0) { throw "Ký .hap thất bại (exit=$LASTEXITCODE)!" }

Copy-Item $signedHap $outHap -Force
Write-Host "HOÀN TẤT! File cài đặt lên đồng hồ tại: $outHap" -ForegroundColor Green
