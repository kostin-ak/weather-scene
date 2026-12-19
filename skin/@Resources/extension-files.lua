-- Collect FileView names in one bounded string for the WebView2 bridge.
function Update()
    local names = {}
    for i = 1, 16 do
        local measure = SKIN:GetMeasure('MeasureExtensionFile' .. i)
        local name = measure and measure:GetStringValue()
        if name and #name <= 85 and name:match('^[A-Za-z0-9][A-Za-z0-9._%-]*%.[Jj][Ss][Oo][Nn]$') then
            names[#names + 1] = name
        end
    end
    return table.concat(names, '\n')
end

-- FileView can finish the first scan before WebView2 has started.
local requested = false
function RequestIndex()
    requested = true
end
function NotifyIndex()
    if requested then
        requested = false
        SKIN:Bang('!CommandMeasure', 'MeasureWebView', 'Execute window.__wsExtensionFilesIndexed && window.__wsExtensionFilesIndexed()')
    end
end
