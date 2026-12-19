param([string]$OutFile = "$env:TEMP\weather-scene.csv", [int]$Seconds = 10,
  [switch]$CoverSuite,
  [switch]$CompositionSuite,
  [switch]$IsolateLayers,
  [switch]$ProfileBlizzard,
  [switch]$EffectsSuite,
  [switch]$CompareDrips,
  [switch]$CompareNature,
  [switch]$WindSuite,
  [string[]]$Scenes = @('clear-noon-summer','frost-clear-night','heavy-rain-windy','blizzard','fog-valley'))
if (($CompareNature -and $CompareDrips) -or ($WindSuite -and ($CompareDrips -or $CompareNature))) { throw 'Choose only one effect' }
if ($CoverSuite) {
  if ($IsolateLayers) { throw 'Choose one suite' }
  if (!$PSBoundParameters.ContainsKey('Scenes')) { $Scenes = @('blizzard') }
  $CompositionSuite = $true
}
if ($CompositionSuite -or $IsolateLayers) {
  $EffectsSuite = $true
  if ($IsolateLayers -and !$PSBoundParameters.ContainsKey('Scenes')) { $Scenes = @('blizzard') }
  $CompositionSuite = $true
}
if ($ProfileBlizzard) {
  if ($CompareDrips -or $CompareNature -or $WindSuite) { throw 'Choose only one effect' }
  $Scenes = @('blizzard')
  $null = Get-Command nvidia-smi
}
if ($EffectsSuite) {
  if ($ProfileBlizzard -or $CompareDrips -or $CompareNature -or $WindSuite) { throw 'Choose only one effect' }
  if (!$IsolateLayers -and !$CoverSuite -and !$PSBoundParameters.ContainsKey('Scenes')) { $Scenes = @('blizzard','heavy-rain-windy','fog-valley','wmo-48') }
  $null = Get-Command nvidia-smi
}
if ($WindSuite) { $Scenes = @('spring-orchard','autumn-leaves','heavy-rain-windy','blizzard') }
if ($CompareNature) { $Scenes = @('spring-orchard','autumn-leaves','after-rain','migrating-birds') }
if ($CompareDrips) { $Scenes = @('wet-snow-zero','wet-snow-zero') }
foreach ($id in $Scenes) {
  if ($id -cnotmatch '^[a-z0-9-]+$') { throw 'Invalid scene ID' }
}
$ErrorActionPreference = 'Stop'
# Command-line bang invocations can briefly appear as a second process.
$rm = Get-Process Rainmeter | Where-Object Path | Sort-Object StartTime | Select-Object -First 1
if (!$rm) { throw 'Rainmeter unavailable' }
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
$monitor = $null
$systemCpu = $null
if ($CompositionSuite) {
  # One process for the entire run. Board power includes other applications.
  $systemCpu = [Diagnostics.PerformanceCounter]::new('Processor','% Processor Time','_Total')
  $monitor = [Diagnostics.Process]::new()
  $monitor.StartInfo.FileName = (Get-Command nvidia-smi.exe).Source
  $monitor.StartInfo.Arguments = '--query-gpu=timestamp,clocks.gr,power.draw,utilization.gpu --format=csv,noheader,nounits -i 0 -lms 500'
  $monitor.StartInfo.UseShellExecute = $false
  $monitor.StartInfo.CreateNoWindow = $true
  $monitor.StartInfo.RedirectStandardOutput = $true
}
try {
  if ($monitor) {
    $null = $monitor.Start()
    $line = $monitor.StandardOutput.ReadLineAsync()
  }
  Invoke-WidgetScript "window.__wsBenchLit=!!document.querySelector('.lit');if(!window.__wsBenchLit)document.querySelector('.w-house').click()"
  if ($CoverSuite) { . "$PSScriptRoot/cover.ps1" }
  $i=0
  foreach ($scene in $Scenes) {
    Invoke-WidgetScript "window.dispatchEvent(new CustomEvent('weatherpreview',{detail:'$scene'}))"
    Start-Sleep -Milliseconds 2100
    $modes = if ($ProfileBlizzard -or $EffectsSuite) { @(1) } elseif ($WindSuite) { @(1,1) } else { @(($i%2),(1-($i%2))) }
    if ($IsolateLayers) { $modes = @('full','scene','hidden','ui','full') }
    if ($CoverSuite) { $modes = @('visible','partial','covered','resumed') }
    foreach ($mode in $modes) {
      if ($CoverSuite) {
        $wake = 0
        switch ($mode) {
          'partial' {
            $f.Width = [int]($w / 2)
            $f.Show()
            $f.TopMost = $false
            $f.TopMost = $true
            if (!$f.TopMost) { throw 'Cannot cover the widget' }
          }
          'covered' { $f.Width = $w }
          'resumed' {
            Invoke-WidgetScript "void(window.__wsDraws.at=0)"
            Wait-Cover 180
            $wake = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            $f.Hide()
          }
        }
        Wait-Cover 1600
      }
      $on = if ($IsolateLayers -or $CoverSuite) { 1 } else { $mode }
      if ($IsolateLayers) {
        $ui = if ($mode -in 'scene','hidden') { 'hidden' } else { 'visible' }
        $canvas = if ($mode -in 'ui','hidden') { 'hidden' } else { 'visible' }
        Invoke-WidgetScript "document.getElementById('ui').style.visibility='$ui';document.getElementById('scene').style.visibility='$canvas'"
      }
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
      if ($systemCpu) { $null = $systemCpu.NextValue() }
      if ($CoverSuite) { Invoke-WidgetScript "void(window.__wsDraws.n=0)" }
      $start = [datetime]::Now
      $clock = [Diagnostics.Stopwatch]::StartNew()
      $cpu = Get-WidgetCpu
      $gpu = Get-WidgetGpu
      if ($CompositionSuite) {
        if ($CoverSuite) { Wait-Cover ($Seconds*1000) } else { Start-Sleep -Seconds $Seconds }
      } elseif ($ProfileBlizzard -or $EffectsSuite) {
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
      $end = [datetime]::Now
      if ($CoverSuite) {
        Invoke-WidgetScript "RainmeterAPI.Bang('!Log WSdraws-'+window.__wsDraws.n+','+window.__wsDraws.at)"
      }
      if ($systemCpu) { $load = $systemCpu.NextValue() }
      if ($CompositionSuite) {
        $samples = @(
          do {
            if (!$line.Wait(3500) -or !$line.Result) { throw 'No NVIDIA telemetry' }
            $fields = $line.Result -split ',\s*'
            $line = $monitor.StandardOutput.ReadLineAsync()
            $stamp = [datetime]::ParseExact($fields[0],'yyyy/MM/dd HH:mm:ss.fff',[cultureinfo]::InvariantCulture)
            if ($stamp -ge $start -and $stamp -lt $end) {
              [pscustomobject]@{
                Scene=$scene; Mode=$mode; Offset=[math]::Round(($stamp-$start).TotalSeconds,3)
                MHz=[int]$fields[1]; BoardW=[double]$fields[2]; BoardGPU=[int]$fields[3]
              }
            }
          } while ($stamp -lt $end)
        )
        if (!$samples.Count) { throw 'No telemetry in interval' }
        $samples | Export-Csv -LiteralPath "$OutFile.samples.csv" -Append -NoTypeInformation
      }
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
      if ($CoverSuite) {
        $drawing = ($tail | Select-String 'WSdraws-' | Select-Object -Last 1).Line
        if ($drawing -notmatch 'WSdraws-(\d+),(\d+)') { throw 'Frame counter unavailable' }
        $result | Add-Member -NotePropertyName Frames -NotePropertyValue ([int]$Matches[1])
        $latency = [long]$Matches[2] - $wake
        if ($wake -and $latency -ge 0) { $result | Add-Member -NotePropertyName WakeMs -NotePropertyValue $latency }
        else { $result | Add-Member -NotePropertyName WakeMs -NotePropertyValue '' }
      }
      if ($CompareNature) {
        $result.Light=1
        $result | Add-Member -NotePropertyName Nature -NotePropertyValue $on
      } elseif ($CompareDrips) {
        $result.Light=1
        $result | Add-Member -NotePropertyName Drips -NotePropertyValue $on
      }
      if ($CompositionSuite) {
        $result | Add-Member -NotePropertyName SystemCPU -NotePropertyValue ([math]::Round($load,2))
        $result | Add-Member -NotePropertyName Mode -NotePropertyValue $mode
        foreach ($field in 'MHz','BoardW','BoardGPU') {
          $mean = ($samples | Measure-Object -Property $field -Average).Average
          $result | Add-Member -NotePropertyName $field -NotePropertyValue ([math]::Round($mean,2))
        }
      } elseif ($ProfileBlizzard -or $EffectsSuite) {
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
  if ($CoverSuite -and $f) {
    $f.Dispose()
    Invoke-WidgetScript "window.__wsDraws?.restore();delete window.__wsDraws"
  }
  if ($systemCpu) { $systemCpu.Dispose() }
  if ($monitor -and $line) {
    if (!$monitor.HasExited) { $monitor.Kill() }
    $monitor.Dispose()
  }
  if ($IsolateLayers) {
    Invoke-WidgetScript "document.getElementById('ui').style.removeProperty('visibility');document.getElementById('scene').style.removeProperty('visibility')"
  }
  Invoke-WidgetScript "document.querySelector('.light-map').style.removeProperty('display');if(!window.__wsBenchLit&&document.querySelector('.lit'))document.querySelector('.w-house').click();delete window.__wsBenchLit;document.querySelector('.nature-motion').hidden=false;document.querySelector('.nature-still').style.removeProperty('display');document.querySelector('.thaw').hidden=false;window.dispatchEvent(new CustomEvent('weatherpreview',{detail:''}))"
  foreach ($counter in $counters) { $counter.Dispose() }
}
