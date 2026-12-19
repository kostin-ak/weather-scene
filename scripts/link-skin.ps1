#Requires -Version 5.1
<#
.SYNOPSIS
  Создаёт junction из папки скинов Rainmeter в <repo>\skin.

.DESCRIPTION
  Rainmeter видит скин живьём, а репозиторий остаётся на своём месте.
  Junction целится именно в skin/, а не в корень репозитория: Rainmeter
  перечисляет все .ini под Skins\, и node_modules засорил бы список скинов.

  Путь к папке скинов читается из SkinPath в %APPDATA%\Rainmeter\Rainmeter.ini,
  поэтому скрипт работает и после переноса папки скинов из-под OneDrive.

.PARAMETER SkinName
  Имя папки скина. По умолчанию WeatherScene.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\link-skin.ps1
#>
[CmdletBinding()]
param(
    [string]$SkinName = 'WeatherScene'
)

$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$skinSrc  = Join-Path $repoRoot 'skin'

if (-not (Test-Path -LiteralPath $skinSrc)) {
    throw "Не найдена папка скина: $skinSrc"
}

$iniPath = Join-Path $env:APPDATA 'Rainmeter\Rainmeter.ini'
if (-not (Test-Path -LiteralPath $iniPath)) {
    throw "Не найден $iniPath. Похоже на portable-установку Rainmeter - задай путь вручную."
}

$line = Get-Content -LiteralPath $iniPath |
    Where-Object { $_ -match '^\s*SkinPath\s*=' } |
    Select-Object -First 1

if (-not $line) {
    throw "В $iniPath нет ключа SkinPath."
}

$skinPath = ($line -replace '^\s*SkinPath\s*=', '').Trim().Trim('"')

if ([string]::IsNullOrWhiteSpace($skinPath)) {
    throw 'SkinPath в Rainmeter.ini пустой.'
}
if (-not (Test-Path -LiteralPath $skinPath)) {
    throw "Папка скинов из SkinPath не существует: $skinPath"
}

$linkPath = Join-Path $skinPath $SkinName

if (Test-Path -LiteralPath $linkPath) {
    $item = Get-Item -LiteralPath $linkPath -Force
    if ($item.LinkType) {
        Write-Host "Удаляю существующую ссылку ($($item.LinkType)): $linkPath"
        # Delete() на reparse point удаляет только саму ссылку, содержимое не трогает.
        $item.Delete()
    } else {
        throw "По пути $linkPath уже есть обычная папка. Удали её вручную и повтори."
    }
}

New-Item -ItemType Junction -Path $linkPath -Target $skinSrc | Out-Null

Write-Host ''
Write-Host 'Junction создан:'
Write-Host "  $linkPath"
Write-Host "    -> $skinSrc"
Write-Host ''
Write-Host 'Теперь в Manage Rainmeter должен появиться конфиг:'
Write-Host "  $SkinName\WeatherScene.ini"
Write-Host "  $SkinName\_Spike.ini"
