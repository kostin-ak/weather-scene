function Enable-WeatherVisibility([string]$Path) {
    # Only the ASCII switch changes. A one-to-one byte mapping preserves both
    # ANSI and UTF-8 without guessing the code page of user-entered text.
    $bytes = [IO.File]::ReadAllBytes($Path)
    $encoding = [Text.Encoding]::GetEncoding(28591)
    $offset = 0
    if ($bytes[0] -eq 255 -and $bytes[1] -eq 254) {
        $encoding = [Text.UnicodeEncoding]::new($false, $true, $true)
        $offset = 2
    } elseif ($bytes[0] -eq 254 -and $bytes[1] -eq 255) {
        $encoding = [Text.UnicodeEncoding]::new($true, $true, $true)
        $offset = 2
    } elseif ($bytes[0] -eq 239 -and $bytes[1] -eq 187 -and $bytes[2] -eq 191) {
        $offset = 3
    }
    $text = $encoding.GetString($bytes, $offset, $bytes.Length - $offset)
    $section = [regex]::Match($text, '(?im)^\[Variables\][ \t]*(\r?\n|$)')
    if (!$section.Success) { throw 'Missing [Variables] in settings.inc' }
    $start = $section.Index + $section.Length
    $body = $text.Substring($start)
    $next = [regex]::Match($body, '(?m)^\[')
    if ($next.Success) { $body = $body.Substring(0, $next.Index) }
    $key = [regex]'(?im)^VisibilityMeasure[ \t]*=[^\r\n]*'
    if ($key.IsMatch($body)) {
        $replacement = $key.Replace($body, 'VisibilityMeasure=Plugin')
    } else {
        $newline = $section.Groups[1].Value
        if (!$newline) { $replacement = "`r`nVisibilityMeasure=Plugin" }
        else { $replacement = "VisibilityMeasure=Plugin$newline$body" }
    }
    if ($body -ceq $replacement) { return }
    $newText = $text.Remove($start, $body.Length).Insert($start, $replacement)
    [byte[]]$prefix = @()
    if ($offset) { $prefix = $bytes[0..($offset - 1)] }
    [IO.File]::WriteAllBytes($Path, $prefix + $encoding.GetBytes($newText))
}
