param([string]$OutFile = "$env:TEMP\weather-scene.csv", [int]$Seconds = 10)
$ErrorActionPreference = 'Stop'
$rm = Get-Process Rainmeter
$log = "$env:APPDATA\Rainmeter\Rainmeter.log"
function Invoke-WidgetScript([string]$js) {
  & $rm.Path '!CommandMeasure' 'MeasureWebView' "Execute $js" 'WeatherScene'
}
function Get-WidgetCpu {
  $total = 0.0
  foreach ($process in $processes) {
    $process.Refresh()
    if ($process.HasExited) { throw 'Process changed during benchmark' }
    $total += $process.TotalProcessorTime.TotalSeconds
  }
  return $total
}
$children = Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'"
$ids = @($rm.Id)
do {
  $new = @($children | Where-Object { $_.ParentProcessId -in $ids -and $_.ProcessId -notin $ids })
  foreach ($child in $new) { $ids += $child.ProcessId }
} while ($new.Count)
$processes = Get-Process -Id $ids
$engine = [Diagnostics.PerformanceCounterCategory]::new('GPU Engine')
$names = @($engine.GetInstanceNames() | Where-Object { $_ -match '^pid_(\d+)_.*_engtype_3D$' -and [int]$Matches[1] -in $ids })
if (!$names.Count) { throw '3D counters unavailable' }
$counters = foreach ($n in $names) { [Diagnostics.PerformanceCounter]::new('GPU Engine','Utilization Percentage',$n) }
Write-Host "CPU PIDs $ids / 3D counters $($names.Count)"
function Get-WidgetGpu {
  $ticks = 0L
  foreach ($counter in $counters) { $ticks += $counter.NextSample().RawValue }
  return $ticks/1e7
}
try {
  Invoke-WidgetScript "window.__wsBenchLit=!!document.querySelector('.lit');if(!window.__wsBenchLit)document.querySelector('.w-house').click()"
  $i=0
  foreach ($scene in 'clear-noon-summer','frost-clear-night','heavy-rain-windy','blizzard','fog-valley') {
    Invoke-WidgetScript "window.dispatchEvent(new CustomEvent('weatherpreview',{detail:'$scene'}))"
    Start-Sleep -Milliseconds 2100
    foreach ($on in @(($i%2),(1-($i%2)))) {
      $display = if ($on) { 'block' } else { 'none' }
      Invoke-WidgetScript "document.querySelector('.light-map').style.display='$display'"
      Start-Sleep -Milliseconds 900
      $clock = [Diagnostics.Stopwatch]::StartNew()
      $cpu = Get-WidgetCpu
      $gpu = Get-WidgetGpu
      Start-Sleep -Seconds $Seconds
      $cpu = (Get-WidgetCpu) - $cpu
      $gpu = (Get-WidgetGpu) - $gpu
      $elapsed = $clock.Elapsed.TotalSeconds
      Invoke-WidgetScript "window.__wsProbe();RainmeterAPI.Bang('!Log '+(getComputedStyle(document.querySelector('.light-map')).display)+'-map-'+document.querySelector('.w-root').dataset.theme)"
      Start-Sleep -Milliseconds 300
      $tail = Get-Content $log -Tail 8
      $probe = ($tail | Select-String 'probe ok' | Select-Object -Last 1).Line
      if ($probe -notmatch 'fps=(\d+) intervalMs=([\d.]+) q=L(\d+).*parts=(\d+).*code=(\d+)') { throw 'Probe unavailable' }
      $result = [pscustomobject]@{
        Scene=$scene; Light=$on; Seconds=[math]::Round($elapsed,2)
        CPU=[math]::Round($cpu*100/$elapsed/[Environment]::ProcessorCount,3)
        Core=[math]::Round($cpu*100/$elapsed,2); GPU3D=[math]::Round($gpu*100/$elapsed,3)
        FPS=$Matches[1]; FrameMs=$Matches[2]; Quality=$Matches[3]; Particles=$Matches[4]; WMO=$Matches[5]
      }
      if (!($tail -match "$display-map-newyear")) { throw 'Select the New Year theme and enable Rainmeter logging before running this test.' }
      $result | Export-Csv -LiteralPath $OutFile -Append -NoTypeInformation
      Write-Host ($result | ConvertTo-Json -Compress)
    }
    $i++
  }
} finally {
  Invoke-WidgetScript "document.querySelector('.light-map').style.removeProperty('display');if(!window.__wsBenchLit&&document.querySelector('.lit'))document.querySelector('.w-house').click();delete window.__wsBenchLit;window.dispatchEvent(new CustomEvent('weatherpreview',{detail:''}))"
  foreach ($counter in $counters) { $counter.Dispose() }
}
