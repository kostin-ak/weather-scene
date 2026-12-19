#Requires -Version 5.1
param([switch]$Install)
$ErrorActionPreference='Stop'
$root = Split-Path -Parent $PSScriptRoot
$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
$vs = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (!$vs) { throw 'Install Visual Studio C++ x64 build tools with a Windows SDK.' }
$envScript = Join-Path $vs 'Common7\Tools\VsDevCmd.bat'
$out = Join-Path $root 'build\native'
$null = New-Item -ItemType Directory -Force -Path $out
Push-Location $out
try {
  & $env:ComSpec /d /c "call `"$envScript`" -no_logo -arch=x64 && cl /nologo /O2 /MT /EHsc /W3 /LD ..\..\native\visibility.cpp /link /OUT:WeatherVisibility.dll user32.lib gdi32.lib dwmapi.lib"
  if ($LASTEXITCODE) { throw 'Native build failed' }
} finally { Pop-Location }
if (!$Install) { return }
$plugins = Join-Path $env:APPDATA 'Rainmeter\Plugins'
$null = New-Item -ItemType Directory -Force -Path $plugins
$dll = Join-Path $out 'WeatherVisibility.dll'
$dest = Join-Path $plugins 'WeatherVisibility.dll'
if (!(Test-Path -LiteralPath $dest) -or ![Collections.StructuralComparisons]::StructuralEqualityComparer.Equals([IO.File]::ReadAllBytes($dest), [IO.File]::ReadAllBytes($dll))) {
  Copy-Item -LiteralPath $dll -Destination $dest -Force
}

# Keep the switch in the ignored, per-installation settings.
$settings = Join-Path $root 'skin\@Resources\config\settings.inc'
if (!(Test-Path -LiteralPath $settings)) { Copy-Item -LiteralPath "$settings.example" -Destination $settings }
. "$PSScriptRoot/visibility-settings.ps1"
Enable-WeatherVisibility -Path $settings
Write-Host 'Enabled WeatherVisibility for skin/. Refresh WeatherScene to load it.'
