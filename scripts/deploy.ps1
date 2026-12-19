#Requires -Version 5.1
<#
.SYNOPSIS
  Запасной путь развёртывания без junction.

.DESCRIPTION
  Копирует дерево skin/ в папку скинов Rainmeter и собирает vite прямо туда.

  Нужен только если Rainmeter не перечисляет скины через junction (проверяется
  в Phase 0). Основной путь — link-skin.ps1, который не копирует ничего и
  поэтому даёт мгновенную итерацию.

  Отличие от junction: собранный dist оказывается КОПИЕЙ, то есть правки
  в DevTools не влияют на репозиторий, а после каждой сборки нужно перезапускать
  этот скрипт.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1
#>
[CmdletBinding()]
param(
    [string]$SkinName = 'WeatherScene'
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $repoRoot

$iniPath = Join-Path $env:APPDATA 'Rainmeter\Rainmeter.ini'
if (-not (Test-Path -LiteralPath $iniPath)) {
    throw "Не найден $iniPath"
}

$line = Get-Content -LiteralPath $iniPath |
    Where-Object { $_ -match '^\s*SkinPath\s*=' } |
    Select-Object -First 1
if (-not $line) { throw 'В Rainmeter.ini нет ключа SkinPath' }

$skinPath = ($line -replace '^\s*SkinPath\s*=', '').Trim().Trim('"')
$dest = Join-Path $skinPath $SkinName

Write-Host "Копирую skin\ -> $dest" -ForegroundColor Cyan

if (Test-Path -LiteralPath $dest) {
    $item = Get-Item -LiteralPath $dest -Force
    if ($item.LinkType) {
        # Если раньше стоял junction, убираем его: копировать в него означало бы
        # писать прямо в репозиторий, и смысл развёртывания теряется.
        Write-Host 'Найден junction, удаляю ссылку (содержимое не трогается)' -ForegroundColor Yellow
        $item.Delete()
    } else {
        Remove-Item -LiteralPath $dest -Recurse -Force
    }
}

# dist не копируем — его соберём сразу в целевую папку.
New-Item -ItemType Directory -Path $dest -Force | Out-Null
Copy-Item -Path (Join-Path $repoRoot 'skin\*') -Destination $dest -Recurse -Force -Exclude 'dist'

Write-Host 'Собираю vite в целевую папку...' -ForegroundColor Cyan
$outDir = Join-Path $dest '@Resources\dist'
npm run build:only -- --outDir "$outDir" --emptyOutDir
if ($LASTEXITCODE -ne 0) { throw 'Сборка vite завершилась с ошибкой' }

node scripts/ensure-bom.mjs | Out-Null
# -File обязателен: без него -Recurse -Include возвращает и каталоги,
# а ReadAllBytes на каталоге падает с Access denied.
Get-ChildItem -LiteralPath $dest -Recurse -File |
    Where-Object { $_.Name -ne 'settings.inc' -and $_.Extension -in '.ini', '.inc' } |
    ForEach-Object {
        $bytes = [System.IO.File]::ReadAllBytes($_.FullName)
        $hasBom = $bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF
        $nonAscii = @($bytes | Where-Object { $_ -gt 127 }).Count
        if (-not $hasBom -and $nonAscii -gt 0) {
            [System.IO.File]::WriteAllBytes($_.FullName, ([byte[]](0xEF, 0xBB, 0xBF)) + $bytes)
            Write-Host "  + BOM: $($_.Name)"
        }
    }

Write-Host ''
Write-Host "Готово: $dest" -ForegroundColor Green
Write-Host 'Обновите скин в Rainmeter (!RefreshApp).'
