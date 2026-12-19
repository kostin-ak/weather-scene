#Requires -Version 5.1
<#
.SYNOPSIS
  Сборка виджета в skin/@Resources/dist.

.DESCRIPTION
  Обёртка над npm, которая гарантированно делает три вещи в правильном
  порядке: typecheck, vite build, простановка UTF-8 BOM. Последнее важно —
  Rainmeter читает .ini как ANSI без BOM и портит кириллицу, поэтому
  settings.inc и WeatherScene.ini обязаны быть с BOM.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\build.ps1
#>
[CmdletBinding()]
param(
    [switch]$SkipTests
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $repoRoot

Write-Host '=== weather-scene: сборка ===' -ForegroundColor Cyan

if (-not (Test-Path -LiteralPath 'node_modules')) {
    Write-Host 'node_modules отсутствует, ставлю зависимости...' -ForegroundColor Yellow
    npm install
    if ($LASTEXITCODE -ne 0) { throw 'npm install завершился с ошибкой' }
}

if (-not $SkipTests) {
    Write-Host ''
    Write-Host '--- unit-тесты ---' -ForegroundColor Cyan
    npm test
    if ($LASTEXITCODE -ne 0) { throw 'Тесты не прошли — сборка остановлена' }
}

Write-Host ''
Write-Host '--- typecheck + vite build ---' -ForegroundColor Cyan
npm run build:only
if ($LASTEXITCODE -ne 0) { throw 'Сборка vite завершилась с ошибкой' }

Write-Host ''
Write-Host '--- typecheck ---' -ForegroundColor Cyan
npm run typecheck
if ($LASTEXITCODE -ne 0) { throw 'Typecheck не прошёл' }

Write-Host ''
Write-Host '--- UTF-8 BOM для .ini/.inc/.ps1 ---' -ForegroundColor Cyan
node scripts/ensure-bom.mjs
if ($LASTEXITCODE -ne 0) { throw 'ensure-bom завершился с ошибкой' }

# Проверка, что пользовательские настройки на месте: без settings.inc
# @Include укажет на отсутствующий файл, и Rainmeter будет ругаться в лог.
$settings = 'skin\@Resources\config\settings.inc'
if (-not (Test-Path -LiteralPath $settings)) {
    Copy-Item -LiteralPath "$settings.example" -Destination $settings
    Write-Host ''
    Write-Host "Создан $settings из example." -ForegroundColor Yellow
}

$dist = 'skin\@Resources\dist\index.html'
if (-not (Test-Path -LiteralPath $dist)) {
    throw "Сборка не дала $dist"
}

Write-Host ''
Write-Host '=== Готово ===' -ForegroundColor Green
Write-Host "Скин: WeatherScene\WeatherScene.ini"
Write-Host 'Обновить в Rainmeter: правый клик по значку в трее -> Manage -> Refresh all,'
Write-Host 'или:  Rainmeter.exe !RefreshApp'
