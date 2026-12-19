$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/visibility-settings.ps1"
$path = [IO.Path]::GetTempFileName()
try {
    $name = -join [char[]](1044,1077,1084,1086)
    $formats = @(
        [Text.Encoding]::GetEncoding(1251)
        [Text.UTF8Encoding]::new($false)
        [Text.UTF8Encoding]::new($true)
        [Text.Encoding]::Unicode
        [Text.Encoding]::BigEndianUnicode
    )
    foreach ($format in $formats) {
        foreach ($nl in "`n", "`r`n") {
            foreach ($old in '', "VisibilityMeasure=Calc$nl", "VisibilityMeasure=Plugin$nl") {
                $header = "[Variables]$nl"
                $tail = "LocationName=$name$nl[Other]${nl}VisibilityMeasure=Calc$nl"
                [IO.File]::WriteAllText($path, "$header$old$tail", $format)
                $want = $format.GetPreamble() + $format.GetBytes("${header}VisibilityMeasure=Plugin$nl$tail")
                Enable-WeatherVisibility $path
                Enable-WeatherVisibility $path
                if (![Collections.StructuralComparisons]::StructuralEqualityComparer.Equals(
                        [byte[]]$want, [IO.File]::ReadAllBytes($path))) {
                    throw "Unexpected bytes in $($format.WebName)"
                }
            }
        }
    }
    Write-Host 'OK: 30 settings cases, two installs each'
} finally {
    Remove-Item -LiteralPath $path
}
