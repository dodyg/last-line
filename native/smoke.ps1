param([switch]$Release)
$ErrorActionPreference = 'Stop'
& "$PSScriptRoot/build.ps1" -Test -Release:$Release
$folder = Join-Path $PSScriptRoot 'out/arm64'
foreach ($file in Get-ChildItem $folder -Include *.dll,*.exe -Recurse) {
    $stream = [IO.File]::OpenRead($file.FullName)
    try {
        $reader = [IO.BinaryReader]::new($stream)
        $stream.Position = 0x3c
        $stream.Position = $reader.ReadInt32() + 4
        if ($reader.ReadUInt16() -ne 0xaa64) { throw "Expected ARM64 image $file" }
    } finally { $stream.Dispose() }
}
& (Join-Path $folder LastLine.exe) --cross-check "$folder/first-sector.json" "$folder/second-sector.json"
if ($LASTEXITCODE -ne 0) { throw "Sector crossing failed at check $LASTEXITCODE" }
& (Join-Path $folder LastLine.exe) --terrain-check "$folder/first-sector.json" "$folder/second-sector.json"
if ($LASTEXITCODE -ne 0) { throw "Seeded terrain check failed at check $LASTEXITCODE" }
$campaignSave = Join-Path ([IO.Path]::GetTempPath()) ("lastline-campaign-" + [guid]::NewGuid() + ".json")
try {
    & (Join-Path $folder LastLine.exe) --campaign-check "$folder/first-sector.json" $campaignSave
    if ($LASTEXITCODE -ne 0) { throw "Campaign replay check failed at check $LASTEXITCODE" }
} finally {
    Remove-Item -LiteralPath $campaignSave,"$campaignSave.bak","$campaignSave.tmp" -Force -ErrorAction SilentlyContinue
}
$importDir = Join-Path ([IO.Path]::GetTempPath()) ("lastline-import-" + [guid]::NewGuid())
try {
    New-Item -ItemType Directory -Force -Path $importDir | Out-Null
    $imported = & (Join-Path $folder LastLine.exe) --import-check "$folder/first-sector.json" $importDir
    if ($LASTEXITCODE -ne 0 -or $imported -notcontains "Verified reference save import, resume and storage bundle import") {
        throw "Import check failed"
    }
} finally {
    Remove-Item -LiteralPath $importDir -Recurse -Force -ErrorAction SilentlyContinue
}
$probe = [IO.Path]::GetTempFileName()
try {
    $start = [Diagnostics.ProcessStartInfo]::new((Join-Path $folder 'LastLine.exe'))
    $start.UseShellExecute = $false
    $start.Environment['LASTLINE_PROBE_FILE'] = $probe
    $start.Environment['LASTLINE_SMOKE'] = '1'
    $process = [Diagnostics.Process]::Start($start)
    if (!$process.WaitForExit(15000)) {
        $process.Kill()
        throw 'Native smoke test timed out'
    }
    if ($process.ExitCode -ne 0) { throw "Native test exited $($process.ExitCode)" }
    if ((Get-Content -Raw $probe) -ne 'seed=2026') { throw 'File round trip failed' }
    $start.Environment.Remove("LASTLINE_SMOKE") | Out-Null
    $start.Environment.Remove("LASTLINE_PROBE_FILE") | Out-Null
    $start.Environment["LASTLINE_FIELD_TEST"] = "1"
    $start.Environment["LASTLINE_SEED"] = "11"
    $saveDir = Join-Path ([IO.Path]::GetTempPath()) ("lastline-field-" + [guid]::NewGuid())
    New-Item -ItemType Directory -Force -Path $saveDir | Out-Null
    $save = Join-Path $saveDir "save.json"
    $start.Environment["LASTLINE_SAVE"] = $save
    $start.WorkingDirectory = (Resolve-Path "$PSScriptRoot/../artifacts").Path
    $field = [Diagnostics.Process]::Start($start)
    if (!$field.WaitForExit(15000)) {
        $field.Kill()
        throw "Deployment test timed out"
    }
    if ($field.ExitCode -ne 0) { throw "Deployment failed with exit code $($field.ExitCode)" }
    $start.Environment["LASTLINE_ITALY_TEST"] = "1"
    $start.Environment["LASTLINE_SEED"] = "245855"
    $artifacts = $start.WorkingDirectory
    foreach ($size in '1600x900','800x600','1920x810') {
        $start.Environment["LASTLINE_SAVE"] = Join-Path $saveDir "italy-$size.json"
        $start.Environment["LASTLINE_TEST_SIZE"] = $size
        $start.WorkingDirectory = if ($size -eq '1600x900') { $artifacts } else {
            (New-Item -Path "$artifacts/$size" -ItemType Directory -Force).FullName
        }
        $before = [DateTime]::UtcNow
        $italy = [Diagnostics.Process]::Start($start)
        if (!$italy.WaitForExit(15000)) {
            $italy.Kill()
            throw "Italy interface test timed out at $size"
        }
        if ($italy.ExitCode -ne 0) { throw "Italy interface failed at $size with exit code $($italy.ExitCode)" }
        foreach ($stage in 'chooser','briefing','deployment') {
            $file = Get-Item -LiteralPath (Join-Path $start.WorkingDirectory "italy-$stage.png")
            if ($file.LastWriteTimeUtc -lt $before) { throw "Stale capture $file" }
            $png = [IO.File]::ReadAllBytes($file.FullName)
            $w = [Net.IPAddress]::NetworkToHostOrder([BitConverter]::ToInt32($png,16))
            $h = [Net.IPAddress]::NetworkToHostOrder([BitConverter]::ToInt32($png,20))
            if ("${w}x${h}" -ne $size) { throw "$file was ${w}x${h}, expected $size" }
        }
    }
    $start.WorkingDirectory = $artifacts
    Push-Location $start.WorkingDirectory
    try {
        & $start.FileName --unit-preview (Join-Path $PSScriptRoot first-sector.json)
        if ($LASTEXITCODE -ne 0) { throw "3D unit preview failed" }
        & $start.FileName --combat-preview (Join-Path $PSScriptRoot first-sector.json)
        if ($LASTEXITCODE -ne 0) { throw "Combat preview failed at check $LASTEXITCODE" }
        & $start.FileName --weather-preview (Join-Path $PSScriptRoot first-sector.json)
        if ($LASTEXITCODE -ne 0) { throw "Weather preview failed" }
        & $start.FileName --building-preview (Join-Path $PSScriptRoot first-sector.json)
        if ($LASTEXITCODE -ne 0) { throw "Building preview failed at check $LASTEXITCODE" }
        $combat = 'units.png','headlights.png','wrecks.png','gunfire.png','explosion.png','smoke.png','damage.png',
            'building-damaged.png','building-critical.png','building-ruin.png','field-works.png'
        if ((Get-FileHash -LiteralPath $combat | Sort-Object Hash -Unique).Count -ne $combat.Count) {
            throw "Combat preview frames are missing or identical"
        }
        $images = 'day.png','dusk.png','night.png','dawn.png','fog.png','rain.png','lightning.png','snow.png'
        $distinct = Get-FileHash -LiteralPath $images | Sort-Object Hash -Unique
        if ($distinct.Count -ne $images.Count) { throw "Weather preview frames are identical" }
    } finally {
        Pop-Location
    }
    $saved = Get-Content $save -Raw | ConvertFrom-Json
    if ($saved.version -ne 1 -or !$saved.battle.active -or $saved.defense.points -ne 14 -or $saved.sector.initial.units.Count -ne 6) {
        throw "Combat recruitment did not round trip"
    }
    $check = Join-Path ([IO.Path]::GetTempPath()) ("lastline-check-" + [guid]::NewGuid() + ".json")
    try {
        $checked = & (Join-Path $folder LastLine.exe) --save-check (Join-Path $PSScriptRoot first-sector.json) $check
        if ($LASTEXITCODE -ne 0 -or $checked -notcontains "Persistence round trip verified") {
            throw "Persistence check failed"
        }
    } finally {
        Remove-Item -LiteralPath $saveDir,$check,"$check.bak","$check.tmp" -Recurse -Force -ErrorAction SilentlyContinue
    }
    $profileDir = Join-Path ([IO.Path]::GetTempPath()) ("lastline-profile-" + [guid]::NewGuid())
    try {
        New-Item -ItemType Directory -Force -Path $profileDir | Out-Null
        $profiled = & (Join-Path $folder LastLine.exe) --profile-check (Join-Path $profileDir "save.json")
        if ($LASTEXITCODE -ne 0 -or $profiled -notcontains "Profile persistence round trip verified") {
            throw "Profile check failed"
        }
    } finally {
        Remove-Item -LiteralPath $profileDir -Recurse -Force -ErrorAction SilentlyContinue
    }
} finally {
    Remove-Item -LiteralPath $probe
}

