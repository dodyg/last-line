param([ValidateRange(1, 30)][int]$Repeats = 3)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
function Get-Percentile95([double[]]$Samples) {
    $sorted = $Samples | Sort-Object
    return $sorted[[Math]::Ceiling(0.95 * $Samples.Count) - 1]
}
$folder = Join-Path $PSScriptRoot '../artifacts/native-benchmark'
New-Item $folder -ItemType Directory -Force | Out-Null
foreach ($i in 1..$Repeats) {
    $result = & "$PSScriptRoot/out/arm64/LastLine.exe" --benchmark "$PSScriptRoot/first-sector.json"
    $data = $result[0] | ConvertFrom-Json
    if (!$data.tick_ms.Count -or !$data.frame_ms.Count) { throw 'No timing samples' }
    $result[0] | Set-Content "$folder/run-$i.json"
    [pscustomobject]@{
        Run = $i
        Ticks = $data.tick_ms.Count
        Frames = $data.frame_ms.Count
        FirstFrameMs = [Math]::Round($data.first_frame_ms, 2)
        TickP95Us = [Math]::Round(1000 * (Get-Percentile95 $data.tick_ms), 2)
        FrameP95Ms = [Math]::Round((Get-Percentile95 $data.frame_ms), 2)
        PeakMiB = [Math]::Round($data.peak_bytes / 1MB, 1)
    }
}
