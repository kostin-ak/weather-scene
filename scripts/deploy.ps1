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

if ((Test-Path -LiteralPath $dest) -and (Get-Item -LiteralPath $dest -Force).LinkType) {
    throw 'Для ссылки на исходники используйте npm run build.'
}
$res = Join-Path $dest '@Resources'
$null = New-Item -ItemType Directory -Force -Path "$res\cache","$res\extensions","$res\config"
Copy-Item -LiteralPath 'skin\WeatherScene.ini','skin\_Spike.ini' -Destination $dest -Force
Copy-Item -LiteralPath 'skin\@Resources\extension-files.lua','skin\@Resources\spike' -Destination $res -Recurse -Force
$settings = Join-Path $res 'config\settings.inc'
if (!(Test-Path -LiteralPath $settings)) {
    Get-Content -LiteralPath 'skin\@Resources\config\settings.inc.example' -Raw -Encoding UTF8 |
        Set-Content -LiteralPath $settings -NoNewline -Encoding Unicode
}
Write-Host 'Собираю vite в целевую папку...' -ForegroundColor Cyan
$outDir = Join-Path $dest '@Resources\dist'
npm run build:only -- --outDir "$outDir" --emptyOutDir
if ($LASTEXITCODE -ne 0) { throw 'Сборка vite завершилась с ошибкой' }

Write-Host ''
Write-Host "Готово: $dest" -ForegroundColor Green
Write-Host 'Обновите скин в Rainmeter (!RefreshApp).'
