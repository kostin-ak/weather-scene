#Requires -Version 5.1
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$' -or ($env:GITHUB_REF_TYPE -eq 'tag' -and $env:GITHUB_REF_NAME -ne "v$version")) {
    throw 'Release tag must match v<package.json version>'
}
npm.cmd run build
if ($LASTEXITCODE) { throw 'Web build failed' }
& "$PSScriptRoot\visibility.ps1"
Add-Type -AssemblyName System.IO.Compression.FileSystem
$deps = New-Item -ItemType Directory -Force build/deps
$archive = Join-Path $deps 'WebView2_v1.0.0_x64_x86_dll.zip'
function Get-Digest($file) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($sha.ComputeHash([IO.File]::ReadAllBytes($file))).Replace('-','') }
    finally { $sha.Dispose() }
}
if (!(Test-Path $archive)) {
    $ProgressPreference = 'SilentlyContinue'
    Invoke-WebRequest -UseBasicParsing 'https://github.com/NSTechBytes/WebView2/releases/download/v1.0.0/WebView2_v1.0.0_x64_x86_dll.zip' -OutFile $archive
}
if ((Get-Digest $archive) -ne 'F1B207EB61CFD3487CAB39BE3B176310AF464104EB9F385357617B4FBF23E80C') {
    throw "WebView2 hash mismatch. Remove $archive and retry."
}
# Never stage local settings, cache or user extensions.
$work = (New-Item -ItemType Directory "build/pack-$([Guid]::NewGuid())").FullName
$stage = "$work\payload"
$res = "$stage\Skin\@Resources"
$null = New-Item -ItemType Directory -Force -Path "$stage\Plugins","$res\config","$res\dist\assets"
$zip = [IO.Compression.ZipFile]::OpenRead($archive)
try {
    [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry('x64\WebView2.dll'), "$stage\Plugins\WebView2.dll")
} finally { $zip.Dispose() }
Copy-Item build/native/WeatherVisibility.dll "$stage\Plugins"
Copy-Item LICENSE,installer/WebView2-LICENSE.txt "$stage\Skin"
Copy-Item skin/@Resources/extension-files.lua $res
Copy-Item skin/@Resources/dist/index.html "$res\dist"
Copy-Item skin/@Resources/dist/assets/*.js,skin/@Resources/dist/assets/*.css "$res\dist\assets"
$ini = Get-Content skin/WeatherScene.ini -Raw -Encoding UTF8
$settings = Get-Content skin/@Resources/config/settings.inc.example -Encoding UTF8 -Raw
if (!$ini.Contains("Version=$version") -or !$ini.Contains('VisibilityMeasure=Calc')) { throw 'Check skin version and visibility defaults' }
if ($settings -cnotmatch '(?m)^Language=en\r?$' -or $ini -cnotmatch '(?m)^Language=en\r?$' -or !$ini.Contains('Language=#Language#')) {
    throw 'Expected English defaults and a language setting for WebView2'
}
$ini.Replace('VisibilityMeasure=Calc','VisibilityMeasure=Plugin').Replace('UpdateHelper=0','UpdateHelper=1') | Set-Content "$stage\Skin\WeatherScene.ini" -Encoding Unicode -NoNewline
$settings | Set-Content "$res\config\settings.inc" -Encoding Unicode -NoNewline
@"
using System.Reflection;
[assembly: AssemblyVersion("$version.0")]
[assembly: AssemblyProduct("Weather Scene")]
[assembly: AssemblyTitle("Weather Scene Setup")]
[assembly: AssemblyCompany("kostin-ak")]
"@ | Set-Content "$work\version.cs" -Encoding ASCII
$helper = "$res\WeatherUpdate.exe"
& "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 /reference:System.Web.Extensions.dll "/out:$helper" "$work\version.cs" updater\Update.cs
if ($LASTEXITCODE) { throw 'Update helper build failed' }
if ((Start-Process -FilePath $helper -ArgumentList '--self-test' -WindowStyle Hidden -Wait -PassThru).ExitCode) { throw 'Update helper tests failed' }
[IO.Compression.ZipFile]::CreateFromDirectory($stage, "$work\payload.zip")
$exe = Join-Path $PWD 'build\WeatherScene-Setup.exe'
& "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll "/resource:$work\payload.zip,payload.zip" /resource:docs\previews\night.png,preview.png "/out:$exe" "$work\version.cs" installer\*.cs
if ($LASTEXITCODE) { throw 'Installer build failed' }
if ((Start-Process -FilePath $exe -ArgumentList '--self-test' -WindowStyle Hidden -Wait -PassThru).ExitCode) { throw 'Installer self-test failed' }
"$(Get-Digest $exe)  WeatherScene-Setup.exe" | Set-Content "$exe.sha256" -Encoding ascii
if ((Split-Path $work -Parent) -eq (Resolve-Path build).Path -and (Split-Path $work -Leaf) -match '^pack-[a-f0-9-]{36}$') {
    Remove-Item -LiteralPath $work -Recurse -Force
}
Write-Host "Installer v$version verified: $exe"
