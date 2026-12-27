param([switch]$HeadlessOnly)
$ErrorActionPreference = 'Stop'
$exe = Join-Path $PSScriptRoot 'out/arm64/LastLine.exe'
$first = Join-Path $PSScriptRoot 'first-sector.json'
$second = Join-Path $PSScriptRoot 'second-sector.json'
$headless = & $exe --gate-check $first $second 2>&1 | ForEach-Object { "$_" }
if ($LASTEXITCODE -ne 0) { throw "Headless gate failed at check $LASTEXITCODE" }
$report = ($headless | Select-String '^Gate:').Line
if (!$report) { throw 'Headless gate did not report its results' }
if ($HeadlessOnly) {
    Write-Output $report
    Write-Output 'Verified generated sector gate headlessly'
    return
}
$env:LASTLINE_GATE_TEST = '1'
try {
    $windowed = & $exe 2>&1 | ForEach-Object { "$_" }
} finally {
    Remove-Item Env:LASTLINE_GATE_TEST -ErrorAction SilentlyContinue
}
if ($LASTEXITCODE -ne 0) { throw "Windowed gate failed at check $LASTEXITCODE" }
$interactive = ($windowed | Select-String '^Gate:').Line
if (!$interactive) { throw 'Windowed gate did not report its results' }
if ($interactive -ne $report) {
    throw "Gate results differ`nheadless:  $report`nwindowed: $interactive"
}
Write-Output $report
Write-Output 'Verified generated sector gate through wave 15 and north exit in the window and headlessly'
