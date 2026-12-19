Add-Type -AssemblyName System.Windows.Forms
if (!('WeatherCover' -as [type])) {
Add-Type -ReferencedAssemblies System.Windows.Forms,System.Drawing.Common,System.Drawing.Primitives,System.ComponentModel.Primitives,System.Windows.Forms.Primitives -TypeDefinition @'
using System.Windows.Forms;
public class WeatherCover : Form {
 protected override bool ShowWithoutActivation { get {return true;} }
 protected override CreateParams CreateParams {get {var p=base.CreateParams;p.ExStyle|=0x08000000;return p;}}
}
'@
}
Invoke-WidgetScript "RainmeterAPI.Bang('!Log WSbounds-'+[screenX,screenY,innerWidth,innerHeight,devicePixelRatio].join(','))"
Start-Sleep -Milliseconds 450
$bounds = (Get-Content $log -Tail 8 | Select-String 'WSbounds-' | Select-Object -Last 1).Line
if ($bounds -notmatch 'WSbounds-(-?\d+),(-?\d+),(\d+),(\d+),([\d.]+)') { throw 'Enable Rainmeter logging' }
if ([double]$Matches[5] -ne 1) { throw 'Use 100% scaling for the cover benchmark' }
$x=[int]$Matches[1]-12
$y=[int]$Matches[2]-12
$w=[int]$Matches[3]+24
$h=[int]$Matches[4]+24
$f=[WeatherCover]::new()
$f.FormBorderStyle='None'
$f.ShowInTaskbar=$false
$f.StartPosition='Manual'
$f.TopMost=$true
$f.SetBounds($x,$y,$w,$h)
$f.BackColor=[Drawing.Color]::FromArgb(17,32,53)
function Wait-Cover([int]$ms){$t=[Diagnostics.StopWatch]::StartNew();while($t.ElapsedMilliseconds -lt $ms){[Windows.Forms.Application]::DoEvents();Start-Sleep -Milliseconds 20}}

# Instrument the final draw without synchronous WebGL reads.
Invoke-WidgetScript "(()=>{const g=document.getElementById('scene').getContext('webgl2');let screen=false;const bind=g.bindFramebuffer,draw=g.drawArrays;const t=window.__wsDraws={n:0,at:0,restore:()=>{g.bindFramebuffer=bind;g.drawArrays=draw}};g.bindFramebuffer=function(a,b){screen=!b;return bind.call(this,a,b)};g.drawArrays=function(a,b,c){const r=draw.call(this,a,b,c);if(screen){t.n++;if(!t.at)t.at=Date.now();if(t.times&&t.times.length<6)t.times.push(performance.now())}return r}})()"
