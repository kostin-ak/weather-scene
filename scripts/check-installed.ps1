# Integration test for a disposable Windows runner only. Never run on a developer profile.
param([switch]$PublishedUpdate)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or
    (Test-Path "$env:APPDATA\Rainmeter") -or (Get-Process Rainmeter -ErrorAction SilentlyContinue)) {
    throw 'Requires a fresh GitHub-hosted Windows runner'
}
$assembly = [Reflection.Assembly]::LoadFile((Resolve-Path build/WeatherScene-Setup.exe).Path)
$install = $assembly.GetType('Program').GetMethod('Install', [Reflection.BindingFlags]'NonPublic, Static')
$report = [Action[string,int]]{ param($message,$percent) Write-Host "$percent% $message" }
foreach ($pass in 1,2) {
    if ($pass -eq 1) { $install.Invoke($null, @($report)) }
    elseif ($PublishedUpdate) {
        $old = Get-Process Rainmeter
        $rain = $old.Path
        $helper = Join-Path (Split-Path (Split-Path $settings)) 'WeatherUpdate.exe'
        $oldVersion = [Reflection.AssemblyName]::GetAssemblyName($helper).Version
        # Use the actual WebView, automatic release discovery and button handler.
        $click = "window.__wsOpenSettings?.();document.querySelector('.sp-updates.has-update [data-act=install]')?.click()"
        for ($attempt=0; $attempt -lt 18; $attempt++) {
            if ($old.WaitForExit(5000)) { break }
            & $rain !CommandMeasure MeasureWebView "Execute $click" WeatherScene
        }
        if (!$old.HasExited) {
            Get-Process Rainmeter,WeatherUpdate,WeatherScene-Setup -ErrorAction SilentlyContinue | Format-Table Name,Id
            throw 'Update did not restart Rainmeter'
        }
        for ($i=0; $i -lt 30; $i++) {
            Start-Sleep -Seconds 1
            if (Get-Process Rainmeter -ErrorAction SilentlyContinue) { break }
        }
        $newVersion = [Reflection.AssemblyName]::GetAssemblyName($helper).Version
        if ($newVersion -le $oldVersion) { throw 'Expected a newer helper' }
        Write-Host "Verified upgrade from $oldVersion to $newVersion"
    }
    else {
        $setup = Start-Process -FilePath $assembly.Location -ArgumentList '--update' -PassThru -WindowStyle Hidden
        if (!$setup.WaitForExit(90000) -or $setup.ExitCode) { throw 'One-click setup failed' }
    }
    for ($i=0; $i -lt 60; $i++) {
        Start-Sleep -Seconds 1
        $modules = (Get-Process Rainmeter).Modules.ModuleName
        if ($modules -contains 'WeatherVisibility.dll' -and $modules -contains 'WebView2.dll') { break }
    }
    if ($i -eq 60) { throw "Rainmeter did not load both plugins on pass $pass" }
    $settings = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Rainmeter\Skins\WeatherScene\@Resources\config\settings.inc'
    if ($pass -eq 1) {
        Add-Content -LiteralPath $settings -Value '; CI marker' -Encoding Unicode
        $saved = (Get-FileHash -LiteralPath $settings).Hash
    } elseif ($saved -ne (Get-FileHash -LiteralPath $settings).Hash) { throw 'Update changed settings' }
    Write-Host "Rainmeter loaded both plugins on pass $pass"
}
