# Integration test for a disposable Windows runner only. Never run on a developer profile.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or
    (Test-Path "$env:APPDATA\Rainmeter") -or (Get-Process Rainmeter -ErrorAction SilentlyContinue)) {
    throw 'Requires a fresh GitHub-hosted Windows runner'
}
$assembly = [Reflection.Assembly]::LoadFile((Resolve-Path build/WeatherScene-Setup.exe).Path)
$install = $assembly.GetType('Program').GetMethod('Install', [Reflection.BindingFlags]'NonPublic, Static')
$report = [Action[string,int]]{ param($message,$percent) Write-Host "$percent% $message" }
foreach ($pass in 1,2) {
    $install.Invoke($null, @($report))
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
