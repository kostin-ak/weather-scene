#Requires -Version 7.0
# Run with WeatherScene fully visible, Rainmeter logging on, Windows scaling 100%.
param([ValidateRange(0,100)][int]$WakeTrials=0)
$ErrorActionPreference = 'Stop'
$rm = Get-Process Rainmeter | Where-Object Path | Sort-Object StartTime | Select-Object -First 1
$log = "$env:APPDATA\Rainmeter\Rainmeter.log"
function Invoke-WidgetScript([string]$js) {
    & $rm.Path '!CommandMeasure' 'MeasureWebView' "Execute $js" 'WeatherScene'
}
function Test-Drawing([string]$label, [bool]$expected) {
    Wait-Cover 1300
    Invoke-WidgetScript "void(window.__wsDraws.n=0)"
    Wait-Cover 550
    Invoke-WidgetScript "RainmeterAPI.Bang('!Log WS-$label-'+window.__wsDraws.n)"
    Wait-Cover 400
    $entry = (Get-Content $log -Tail 8 | Select-String "WS-$label-" | Select-Object -Last 1).Line
    if ($entry -notmatch "WS-$label-(\d+)") { throw 'No draw count' }
    Write-Host "$label $($Matches[1])"
    if (([int]$Matches[1] -gt 0) -ne $expected) { throw "Unexpected frame count for $label" }
}
. "$PSScriptRoot/cover.ps1"
$right = [WeatherCover]::new()
try {
    Test-Drawing visible $true
    $half = [int]($w / 2)
    $f.Width = $half
    $right.StartPosition='Manual'
    $right.FormBorderStyle='None'
    $right.ShowInTaskbar=$false
    $right.BackColor=$f.BackColor
    $right.SetBounds($x+$half,$y,$w-$half,$h)
    foreach ($window in $f,$right) {
        $window.Show()
        $window.TopMost=$false
        $window.TopMost=$true
    }
    Test-Drawing both $false
    $right.Left++
    Test-Drawing slit $true
    $right.Left--
    Test-Drawing closed $false
    $right.Opacity=0.5
    Test-Drawing translucent $true
    $right.Hide()
    $f.Hide()
    Test-Drawing uncovered $true
    $f.Width=$w
    for ($i=0;$i -lt $WakeTrials;$i++) {
        $f.Show()
        $f.TopMost=$false
        $f.TopMost=$true
        Wait-Cover 1400
        Invoke-WidgetScript "window.__wsDraws.at=0;window.__wsDraws.times=[];"
        Wait-Cover 180
        $start = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        $f.Hide()
        Wait-Cover 480
        Invoke-WidgetScript "RainmeterAPI.Bang('!Log WSrun$i-'+window.__wsDraws.at+','+window.__wsDraws.times.map(Math.round).join(','))"
        Wait-Cover 220
        $entry = (Get-Content $log -Tail 8 | Select-String "WSrun$i-" | Select-Object -Last 1).Line
        if ($entry -notmatch "WSrun$i-(\d+),([\d,]+)") { throw 'No wake sample' }
        $delay = [long]$Matches[1] - $start
        $times = [long[]]($Matches[2] -split ',')
        if ($times.Count -ne 6 -or $delay -lt 0) { throw 'Invalid wake trace' }
        [pscustomobject]@{
            WakeMs=$delay; Gap1=$times[1]-$times[0]; Gap2=$times[2]-$times[1]
            Gap3=$times[3]-$times[2]; Gap4=$times[4]-$times[3]; Gap5=$times[5]-$times[4]
        }
    }
} finally {
    $right.Dispose()
    $f.Dispose()
    Invoke-WidgetScript "window.__wsDraws?.restore();delete window.__wsDraws"
}
