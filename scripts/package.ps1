#Requires -Version 5.1
<#
.SYNOPSIS
  Готовит каталог для упаковки .rmskin и печатает точные значения для Skin Packager.

.DESCRIPTION
  ВАЖНО: этот скрипт НЕ создаёт .rmskin, и создать его программно нельзя.
  Формат — модифицированный ZIP с метаданными целостности; Rainmeter
  отказывается ставить обычный ZIP, переименованный в .rmskin, и проверяет,
  что пакет создан именно Skin Packager и не изменялся. Обход этого —
  подделка подписи установщика, чем мы заниматься не будем.

  Что скрипт делает вместо этого:
    1. собирает приложение (тесты + vite + UTF-8 BOM);
    2. раскладывает готовый к упаковке каталог build\WeatherScene\ —
       ровно тот «root config folder», который нужно указать пакеражу;
    3. выбрасывает всё лишнее (диагностический _Spike, spike/, settings.inc
       пользователя, кэш);
    4. печатает значения полей Skin Packager, чтобы не угадывать их.

  Дальше — вручную: Manage -> «Create .rmskin package...».

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\package.ps1
#>
[CmdletBinding()]
param(
    [string]$Version = '0.1.0',
    [string]$Author = 'weather-scene',
    [switch]$SkipTests
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $repoRoot

$stageRoot = Join-Path $repoRoot 'build'
$stage = Join-Path $stageRoot 'WeatherScene'

Write-Host '=== weather-scene: подготовка к упаковке ===' -ForegroundColor Cyan

# --- 1. Сборка ------------------------------------------------------------
$buildArgs = @('-ExecutionPolicy', 'Bypass', '-File', (Join-Path $PSScriptRoot 'build.ps1'))
if ($SkipTests) { $buildArgs += '-SkipTests' }
& powershell @buildArgs
if ($LASTEXITCODE -ne 0) { throw 'build.ps1 завершился с ошибкой' }

$dist = 'skin\@Resources\dist\index.html'
if (-not (Test-Path -LiteralPath $dist)) { throw "Сборка не дала $dist" }

# --- 2. Чистый staging ---------------------------------------------------
if (Test-Path -LiteralPath $stageRoot) {
    Remove-Item -LiteralPath $stageRoot -Recurse -Force
}
New-Item -ItemType Directory -Path $stage -Force | Out-Null

# Копируем всё дерево skin\, затем удаляем то, что не должно попасть к
# пользователю. Чёрный список здесь уместнее белого: пропустить диагностический
# файл менее опасно, чем случайно выкинуть нужный ассет, а состав релиза
# проверяется ниже отдельной валидацией.
Copy-Item -Path (Join-Path $repoRoot 'skin\*') -Destination $stage -Recurse -Force

# Что выбрасываем и почему:
#   _Spike.ini          — диагностика плагина, пользователю не нужна и путает
#   @Resources\spike    — страница-зонд, та же причина
#   dist\*.map          — source maps раскрывают исходники в DevTools
#   config\settings.inc — пользовательские настройки; ниже положим из example
$exclude = @(
    '_Spike.ini'
    '@Resources\spike'
    '@Resources\extensions'
    '@Resources\config\settings.inc'
)
foreach ($rel in $exclude) {
    $target = Join-Path $stage $rel
    if (Test-Path -LiteralPath $target) {
        Remove-Item -LiteralPath $target -Recurse -Force
    }
}
Get-ChildItem -LiteralPath (Join-Path $stage '@Resources\dist') -Recurse -Filter '*.map' -Force -ErrorAction SilentlyContinue |
    Remove-Item -Force

New-Item -ItemType Directory -Path (Join-Path $stage '@Resources\extensions') -Force | Out-Null

# settings.inc в пакет кладём из example: у нового пользователя настройки
# должны появиться, а у существующего их сохранит опция «Variables files».
$inc = Join-Path $stage '@Resources\config\settings.inc'
$incExample = Join-Path $stage '@Resources\config\settings.inc.example'
if (Test-Path -LiteralPath $incExample) {
    Copy-Item -LiteralPath $incExample -Destination $inc -Force
}

# Каталог кэша обязан существовать: curl -o не создаёт директории, и без неё
# запрос к OWM упадёт с ошибкой записи.
$cacheDir = Join-Path $stage '@Resources\cache'
New-Item -ItemType Directory -Path $cacheDir -Force | Out-Null
if (-not (Test-Path -LiteralPath (Join-Path $cacheDir '.gitkeep'))) {
    Set-Content -LiteralPath (Join-Path $cacheDir '.gitkeep') -Value '' -NoNewline
}

# README для пользователя — попадает в корень конфига, виден в Manage.
if (Test-Path -LiteralPath (Join-Path $repoRoot 'README.md')) {
    Copy-Item -LiteralPath (Join-Path $repoRoot 'README.md') -Destination (Join-Path $stage 'README.md') -Force
}
if (Test-Path -LiteralPath (Join-Path $repoRoot 'LICENSE')) {
    Copy-Item -LiteralPath (Join-Path $repoRoot 'LICENSE') -Destination (Join-Path $stage 'LICENSE') -Force
}

# --- 3. BOM и валидация --------------------------------------------------
& node (Join-Path $PSScriptRoot 'ensure-bom.mjs') | Out-Null
# -File обязателен: Get-ChildItem -Recurse -Include *.ini без него возвращает
# и каталоги, а ReadAllBytes на каталоге падает с Access denied.
Get-ChildItem -LiteralPath $stage -Recurse -File |
    Where-Object { $_.Extension -eq '.ini' -or $_.Extension -eq '.inc' } |
    ForEach-Object {
        $bytes = [System.IO.File]::ReadAllBytes($_.FullName)
        $hasBom = $bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF
        $nonAscii = @($bytes | Where-Object { $_ -gt 127 }).Count
        if (-not $hasBom -and $nonAscii -gt 0) {
            [System.IO.File]::WriteAllBytes($_.FullName, ([byte[]](0xEF, 0xBB, 0xBF)) + $bytes)
            Write-Host "  + BOM: $($_.Name)"
        }
    }

# Финальная проверка: что в staging есть всё необходимое и ничего лишнего.
$required = @(
    'WeatherScene.ini',
    '@Resources\dist\index.html',
    '@Resources\config\settings.inc',
    '@Resources\cache\.gitkeep'
)
foreach ($rel in $required) {
    if (-not (Test-Path -LiteralPath (Join-Path $stage $rel))) {
        throw "В staging отсутствует обязательный файл: $rel"
    }
}
$forbidden = @('_Spike.ini', '@Resources\spike\index.html')
foreach ($rel in $forbidden) {
    if (Test-Path -LiteralPath (Join-Path $stage $rel)) {
        throw "В staging остался файл, который не должен попадать в релиз: $rel"
    }
}
$maps = Get-ChildItem -LiteralPath (Join-Path $stage '@Resources\dist') -Recurse -Filter '*.map' -ErrorAction SilentlyContinue
if ($maps) { throw "В staging остались source maps: $($maps.Count) файл(ов)" }

$size = (Get-ChildItem -LiteralPath $stage -Recurse -File | Measure-Object -Property Length -Sum).Sum
Write-Host ''
Write-Host ('Staging готов: {0}' -f $stage) -ForegroundColor Green
Write-Host ('Файлов: {0}, объём: {1:N0} КБ' -f (Get-ChildItem -LiteralPath $stage -Recurse -File).Count, ($size / 1KB))

# --- 4. Инструкции для Skin Packager -------------------------------------
Write-Host ''
Write-Host '=== Skin Packager: Manage -> «Create .rmskin package...» ===' -ForegroundColor Yellow
Write-Host ''
Write-Host 'Шаг 1. Information and Components'
Write-Host ('  Name:               Weather Scene')
Write-Host ('  Author:             {0}' -f $Author)
Write-Host ('  Version:            {0}' -f $Version)
Write-Host ('  Add skin...:        {0}' -f $stage)
Write-Host ''
Write-Host 'Шаг 2. Options'
Write-Host ('  Save package to:    {0}' -f $stageRoot)
Write-Host ('  After installation: Load skin -> WeatherScene\WeatherScene.ini')
Write-Host ('  Rainmeter version:  4.5')
Write-Host ('  Windows version:    Windows 10 (нужен WebView2 Runtime)')
Write-Host ''
Write-Host 'Шаг 3. Advanced'
Write-Host ('  Variables files:    WeatherScene\@Resources\config\settings.inc')
Write-Host ('  Merge skins:        НЕ включать (несовместимо с Variables files)')
Write-Host ('  Header image:       по желанию, .bmp ровно 400x60')
Write-Host ''
Write-Host 'Variables files обязательны: без них переустановка сотрёт город,'
Write-Host 'единицы и ключ OWM пользователя значениями из пакета.'
Write-Host ''
# Скобки обязательны: -f — оператор форматирования, а не параметр Write-Host.
# Без них PowerShell трактует его как -ForegroundColor и падает.
Write-Host ('Результат: WeatherScene_{0}.rmskin' -f $Version)
