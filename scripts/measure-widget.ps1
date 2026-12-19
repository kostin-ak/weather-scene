param([string]$OutFile = "$env:TEMP\weather-scene.csv", [int]$Seconds = 10,
  [switch]$ProfileBlizzard,
  [switch]$EffectsSuite,
  [switch]$CompareDrips,
  [switch]$CompareNature,
  [switch]$WindSuite,
  [string[]]$Scenes = @('clear-noon-summer','frost-clear-night','heavy-rain-windy','blizzard','fog-valley'))
if (($CompareNature -and $CompareDrips) -or ($WindSuite -and ($CompareDrips -or $CompareNature))) { throw 'Choose only one effect' }
if ($ProfileBlizzard) {
  if ($CompareDrips -or $CompareNature -or $WindSuite) { throw 'Choose only one effect' }
  $Scenes = @('blizzard')
  $null = Get-Command nvidia-smi
}
if ($EffectsSuite) {
  if ($ProfileBlizzard -or $CompareDrips -or $CompareNature -or $WindSuite) { throw 'Choose only one effect' }
  if (!$PSBoundParameters.ContainsKey('Scenes')) { $Scenes = @('blizzard','heavy-rain-windy','fog-valley','wmo-48') }
  $null = Get-Command nvidia-smi
}
if ($WindSuite) { $Scenes = @('spring-orchard','autumn-leaves','heavy-rain-windy','blizzard') }
if ($CompareNature) { $Scenes = @('spring-orchard','autumn-leaves','after-rain','migrating-birds') }
if ($CompareDrips) { $Scenes = @('wet-snow-zero','wet-snow-zero') }
foreach ($id in $Scenes) {
  if ($id -cnotmatch '^[a-z0-9-]+$') { throw 'Invalid scene ID' }
}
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
  foreach ($scene in $Scenes) {
    Invoke-WidgetScript "window.dispatchEvent(new CustomEvent('weatherpreview',{detail:'$scene'}))"
    Start-Sleep -Milliseconds 2100
    $modes = if ($ProfileBlizzard -or $EffectsSuite) { @(1) } elseif ($WindSuite) { @(1,1) } else { @(($i%2),(1-($i%2))) }
    foreach ($on in $modes) {
      $display = if ($on) { 'block' } else { 'none' }
      $selector = if ($CompareDrips) { '.thaw' } else { '.light-map' }
      if ($CompareNature) {
        $selector = '.nature-still'
        Invoke-WidgetScript "document.querySelector('.nature-motion').hidden=!$on;document.querySelector('.nature-still').style.display='$display'"
      } elseif ($CompareDrips) {
        Invoke-WidgetScript "document.querySelector('.thaw').hidden=!$on"
      } else {
        Invoke-WidgetScript "document.querySelector('.light-map').style.display='$display'"
      }
      Start-Sleep -Milliseconds 900
      $clock = [Diagnostics.Stopwatch]::StartNew()
      $cpu = Get-WidgetCpu
      $gpu = Get-WidgetGpu
      if ($ProfileBlizzard -or $EffectsSuite) {
        $clocks = [Collections.Generic.List[int]]::new()
        $lastGpu = $gpu
        $lastCpu = $cpu
        $lastTime = 0
        while ($clock.Elapsed.TotalSeconds -lt $Seconds) {
          $mhz = [int](nvidia-smi --query-gpu=clocks.gr --format=csv,noheader,nounits -i 0)
          $clocks.Add($mhz)
          Start-Sleep -Milliseconds 450
          $currentGpu = Get-WidgetGpu
          $currentCpu = Get-WidgetCpu
          $now = $clock.Elapsed.TotalSeconds
          [pscustomobject]@{
            Scene=$scene; MHz=$mhz
            GPU3D=[math]::Round(($currentGpu-$lastGpu)*100/($now-$lastTime),3)
            CPU=[math]::Round(($currentCpu-$lastCpu)*100/($now-$lastTime)/[Environment]::ProcessorCount,3)
            Seconds=[math]::Round($now-$lastTime,4)
          } | Export-Csv -LiteralPath "$OutFile.samples.csv" -Append -NoTypeInformation
          $lastTime=$now
          $lastGpu=$currentGpu
          $lastCpu=$currentCpu
        }
      } else {
        Start-Sleep -Seconds $Seconds
      }
      $cpu = (Get-WidgetCpu) - $cpu
      $gpu = (Get-WidgetGpu) - $gpu
      $elapsed = $clock.Elapsed.TotalSeconds
      Invoke-WidgetScript "window.__wsProbe();RainmeterAPI.Bang('!Log '+(getComputedStyle(document.querySelector('$selector')).display)+'-map-'+document.querySelector('.w-root').dataset.theme)"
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
      if ($CompareNature) {
        $result.Light=1
        $result | Add-Member -NotePropertyName Nature -NotePropertyValue $on
      } elseif ($CompareDrips) {
        $result.Light=1
        $result | Add-Member -NotePropertyName Drips -NotePropertyValue $on
      }
      if ($ProfileBlizzard -or $EffectsSuite) {
        $result | Add-Member -NotePropertyName MeanMHz -NotePropertyValue ([math]::Round(($clocks | Measure-Object -Average).Average))
      }
      $theme = if ($CompareNature -or $WindSuite -or $ProfileBlizzard -or $EffectsSuite) { '(plain|newyear)' } else { 'newyear' }
      if (!($tail -match "$display-map-$theme")) { throw 'Select the New Year theme and enable Rainmeter logging before running this test.' }
      $result | Export-Csv -LiteralPath $OutFile -Append -NoTypeInformation
      Write-Host ($result | ConvertTo-Json -Compress)
    }
    $i++
  }
} finally {
  Invoke-WidgetScript "document.querySelector('.light-map').style.removeProperty('display');if(!window.__wsBenchLit&&document.querySelector('.lit'))document.querySelector('.w-house').click();delete window.__wsBenchLit;document.querySelector('.nature-motion').hidden=false;document.querySelector('.nature-still').style.removeProperty('display');document.querySelector('.thaw').hidden=false;window.dispatchEvent(new CustomEvent('weatherpreview',{detail:''}))"
  foreach ($counter in $counters) { $counter.Dispose() }
}
