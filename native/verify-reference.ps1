# Compare the opening formation and approach against the real saved simulation.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$root = Join-Path $PSScriptRoot '../artifacts/reference'
$states = Get-Content "$root/first-sector.saves.json" -Raw | ConvertFrom-Json
$expected = @{}
foreach ($state in $states) {
    if ($state.ticks -notin 1,200) { continue }
    foreach ($unit in $state.units) { $expected["$($state.ticks)/$($unit.id)"] = $unit }
}
if ($expected.Count -ne 15) { throw 'Unexpected fixture. Regenerate using scripts/reference/capture.mjs.' }
foreach ($point in (Get-Content "$root/first-sector.approach.json" -Raw | ConvertFrom-Json)) {
    $expected["$($point.tick)/$($point.id)"] = $point
}
$recordCount = $expected.Count
$exe = "$PSScriptRoot/out/arm64/LastLine.exe"
& $exe --replay $root
$output = & $exe --simulate "$PSScriptRoot/first-sector.json"
foreach ($line in $output) {
    if ($line -notmatch '^(checkpoint|approach) ') { Write-Output $line; continue }
    $tag, $tick, $id, $x, $y, $morale, $lane = $line.Split(' ')
    $key = "$tick/$id"
    $unit = $expected[$key]
    if (!$unit) { throw "Unexpected unit $key" }
    $fields = if ($tag -eq "approach") { @{x=$unit.x; y=$unit.y} }
        else { @{x=$unit.pos.x; y=$unit.pos.y; morale=$unit.morale} }
    $actual = @{x=$x; y=$y; morale=$morale; lane=$lane}
    if ($unit.team -eq 'enemy') { $fields.lane = $unit.laneX }
    foreach ($field in $fields.Keys) {
        if ([Math]::Abs([double]$actual[$field] - [double]$fields[$field]) -gt 1e-9) {
            throw "Tick $tick unit $id $field expected $($fields[$field]) got $($actual[$field])"
        }
    }
    $expected.Remove($key)
}
if ($expected.Count) { throw "Missing checkpoints $($expected.Keys -join ', ')" }
Write-Output "Verified $recordCount unit records through tick 1105."

# Compare combat milestones in order. A matching final score alone can hide
# different decisions, missed shots and a different time to clear the wave.
$events = [Collections.Generic.List[string]]::new()
$grenades = 0
$previousScore = 0
foreach ($line in [IO.File]::ReadLines((Resolve-Path "$root/first-sector.jsonl"))) {
    $row = $line | ConvertFrom-Json
    foreach ($event in $row.events) {
        if ($event.type -eq 'grenadeThrown') {
            $grenades++
            $events.Add("grenade tick=$($row.tick) count=$grenades")
        }
        if ($event.type -eq 'shot') {
            $rng = [long]$row.rng -band 4294967295L
            $events.Add("shot tick=$($row.tick) rng=$rng")
        }
    }
    if ($row.score -ne $previousScore) {
        $events.Add("score tick=$($row.tick) score=$($row.score)")
        $previousScore = $row.score
    }
}
$events.Add("Native first defense tick=$($row.tick) points=$($row.points) integrity=$($row.integrity) score=$($row.score) cleared=$($row.wave)")
$actualEvents = @($output | Where-Object { $_ -notmatch '^(checkpoint|approach) ' })
for ($i=0; $i -lt [Math]::Max($actualEvents.Length,$events.Count); $i++) {
    if ($actualEvents[$i] -ne $events[$i]) {
        throw "Combat event $i expected '$($events[$i])' got '$($actualEvents[$i])'"
    }
}
Write-Output "Matched $($events.Count) combat milestones."

# Second wave: verify all sampled formation/movement records through tick 9213
# and every combat milestone through the exact wave-clear tick.
$wave2 = @(& $exe --simulate-two "$PSScriptRoot/first-sector.json")
$approach2 = @{}
foreach ($point in (Get-Content "$root/first-sector-wave2.approach.json" -Raw | ConvertFrom-Json)) {
    $approach2["$($point.tick)/$($point.id)"] = $point
}
$seen2 = @{}
foreach ($line in $wave2) {
    if ($line -notmatch '^wave2 (\d+) (\d+) (friendly|enemy) ([\d.-]+) ([\d.-]+) ([\d.-]+)$') { continue }
    $tick = [int]$Matches[1]
    $key = "$tick/$($Matches[2])"
    if (!$approach2.ContainsKey($key)) { continue }
    $expectedPoint = $approach2[$key]
    $actualX = [double]$Matches[4]
    $actualY = [double]$Matches[5]
    if ([Math]::Abs($actualX - [double]$expectedPoint.x) -gt 1e-9 -or
        [Math]::Abs($actualY - [double]$expectedPoint.y) -gt 1e-9) {
        throw "Wave-two tick $tick unit $($Matches[2]) expected $($expectedPoint.x),$($expectedPoint.y) got $actualX,$actualY"
    }
    $seen2[$key] = $true
}
foreach ($key in $approach2.Keys) {
    if (!$seen2.ContainsKey($key)) { throw "Missing wave-two checkpoint $key" }
}
Write-Output "Verified $($approach2.Count) wave-two formation records through tick 9213."

$expected2 = [Collections.Generic.List[string]]::new()
$grenades2 = 0
$previousScore2 = 0
$finalRow = $null
foreach ($line in [IO.File]::ReadLines((Resolve-Path "$root/first-sector-wave2.jsonl"))) {
    $row = $line | ConvertFrom-Json
    $finalRow = $row
    $shots = @($row.events | Where-Object { $_.type -eq 'shot' })
    if ($shots.Count) {
        $rng = [long]$row.rng -band 4294967295L
        $expected2.Add("shot tick=$($row.tick) rng=$rng")
        foreach ($event in $shots) {
            $hit = if ($event.hit) { 'true' } else { 'false' }
            $expected2.Add("fire tick=$($row.tick) $($event.shooterTeam) $($event.shooterId) $hit")
        }
    }
    if ($row.score -ne $previousScore2) {
        $expected2.Add("score tick=$($row.tick) score=$($row.score)")
        $previousScore2 = $row.score
    }
    foreach ($event in $row.events) {
        if ($event.type -eq 'grenadeThrown') {
            $grenades2++
            $expected2.Add("grenade tick=$($row.tick) count=$grenades2")
        }
    }
}
$expected2.Add("Native two-wave tick=$($finalRow.tick) points=$($finalRow.points) integrity=$($finalRow.integrity) score=$($finalRow.score) cleared=$($finalRow.wave)")
$actual2 = @($wave2 | Where-Object { $_ -notmatch '^(checkpoint|approach|wave2) ' })
for ($i = 0; $i -lt [Math]::Max($actual2.Length, $expected2.Count); $i++) {
    if ($actual2[$i] -ne $expected2[$i]) {
        throw "Wave-two combat event $i expected '$($expected2[$i])' got '$($actual2[$i])'"
    }
}
Write-Output "Matched $($expected2.Count) wave-two combat milestones through tick $($finalRow.tick)."



# Third wave: verify every sampled formation record and every combat milestone
# through the exact wave-clear tick, including building entry and fallen timber.
$wave3 = @(& $exe --simulate-three "$PSScriptRoot/first-sector.json")
$approach3 = @{}
foreach ($point in (Get-Content "$root/first-sector-wave3.approach.json" -Raw | ConvertFrom-Json)) {
    $approach3["$($point.tick)/$($point.id)"] = $point
}
$seen3 = @{}
foreach ($line in $wave3) {
    if ($line -notmatch '^wave3 (\d+) (\d+) (friendly|enemy) ([\d.-]+) ([\d.-]+) ([\d.-]+)$') { continue }
    $tick = [int]$Matches[1]
    $key = "$tick/$($Matches[2])"
    if (!$approach3.ContainsKey($key)) { continue }
    $expectedPoint = $approach3[$key]
    $actualX = [double]$Matches[4]
    $actualY = [double]$Matches[5]
    if ([Math]::Abs($actualX - [double]$expectedPoint.x) -gt 1e-9 -or
        [Math]::Abs($actualY - [double]$expectedPoint.y) -gt 1e-9) {
        throw "Wave-three tick $tick unit $($Matches[2]) expected $($expectedPoint.x),$($expectedPoint.y) got $actualX,$actualY"
    }
    $seen3[$key] = $true
}
foreach ($key in $approach3.Keys) {
    if (!$seen3.ContainsKey($key)) { throw "Missing wave-three checkpoint $key" }
}
Write-Output "Verified $($approach3.Count) wave-three formation records through tick 13592."

$expected3 = [Collections.Generic.List[string]]::new()
$grenades3 = 0
$previousScore3 = 0
$finalRow3 = $null
foreach ($line in [IO.File]::ReadLines((Resolve-Path "$root/first-sector-wave3.jsonl"))) {
    $row = $line | ConvertFrom-Json
    $finalRow3 = $row
    $shots = @($row.events | Where-Object { $_.type -eq 'shot' })
    if ($shots.Count) {
        $rng = [long]$row.rng -band 4294967295L
        $expected3.Add("shot tick=$($row.tick) rng=$rng")
        foreach ($event in $shots) {
            $hit = if ($event.hit) { 'true' } else { 'false' }
            $expected3.Add("fire tick=$($row.tick) $($event.shooterTeam) $($event.shooterId) $hit")
        }
    }
    if ($row.score -ne $previousScore3) {
        $expected3.Add("score tick=$($row.tick) score=$($row.score)")
        $previousScore3 = $row.score
    }
    foreach ($event in $row.events) {
        if ($event.type -eq 'grenadeThrown') {
            $grenades3++
            $expected3.Add("grenade tick=$($row.tick) count=$grenades3")
        }
    }
}
$expected3.Add("Native three-wave tick=$($finalRow3.tick) points=$($finalRow3.points) integrity=$($finalRow3.integrity) score=$($finalRow3.score) cleared=$($finalRow3.wave)")
$actual3 = @($wave3 | Where-Object { $_ -notmatch '^(checkpoint|approach|wave2|wave3) ' })
for ($i = 0; $i -lt [Math]::Max($actual3.Length, $expected3.Count); $i++) {
    if ($actual3[$i] -ne $expected3[$i]) {
        throw "Wave-three combat event $i expected '$($expected3[$i])' got '$($actual3[$i])'"
    }
}
Write-Output "Matched $($expected3.Count) wave-three combat milestones through tick $($finalRow3.tick)."

# Fourth wave: infiltration pairs, assault infantry, breakthrough timing and the
# exact wave-clear state. No friendly survivors remain, so this wave is movement
# and morale/breakthrough parity rather than a firefight.
$wave4 = @(& $exe --simulate-four "$PSScriptRoot/first-sector.json")
$approach4 = @{}
foreach ($point in (Get-Content "$root/first-sector-wave4.approach.json" -Raw | ConvertFrom-Json)) {
    $approach4["$($point.tick)/$($point.id)"] = $point
}
$seen4 = @{}
foreach ($line in $wave4) {
    if ($line -notmatch '^wave4 (\d+) (\d+) (friendly|enemy) ([\d.-]+) ([\d.-]+) ([\d.-]+)$') { continue }
    $tick = [int]$Matches[1]
    $key = "$tick/$($Matches[2])"
    if (!$approach4.ContainsKey($key)) { continue }
    $expectedPoint = $approach4[$key]
    $actualX = [double]$Matches[4]
    $actualY = [double]$Matches[5]
    if ([Math]::Abs($actualX - [double]$expectedPoint.x) -gt 1e-9 -or
        [Math]::Abs($actualY - [double]$expectedPoint.y) -gt 1e-9) {
        throw "Wave-four tick $tick unit $($Matches[2]) expected $($expectedPoint.x),$($expectedPoint.y) got $actualX,$actualY"
    }
    $seen4[$key] = $true
}
foreach ($key in $approach4.Keys) {
    if (!$seen4.ContainsKey($key)) { throw "Missing wave-four checkpoint $key" }
}
Write-Output "Verified $($approach4.Count) wave-four formation records through tick 15581."

$expected4 = [Collections.Generic.List[string]]::new()
$grenades4 = 0
$previousScore4 = 0
$finalRow4 = $null
foreach ($line in [IO.File]::ReadLines((Resolve-Path "$root/first-sector-wave4.jsonl"))) {
    $row = $line | ConvertFrom-Json
    $finalRow4 = $row
    $shots = @($row.events | Where-Object { $_.type -eq 'shot' })
    if ($shots.Count) {
        $rng = [long]$row.rng -band 4294967295L
        $expected4.Add("shot tick=$($row.tick) rng=$rng")
        foreach ($event in $shots) {
            $hit = if ($event.hit) { 'true' } else { 'false' }
            $expected4.Add("fire tick=$($row.tick) $($event.shooterTeam) $($event.shooterId) $hit")
        }
    }
    if ($row.score -ne $previousScore4) {
        $expected4.Add("score tick=$($row.tick) score=$($row.score)")
        $previousScore4 = $row.score
    }
    foreach ($event in $row.events) {
        if ($event.type -eq 'grenadeThrown') {
            $grenades4++
            $expected4.Add("grenade tick=$($row.tick) count=$grenades4")
        }
    }
}
$expected4.Add("Native four-wave tick=$($finalRow4.tick) points=$($finalRow4.points) integrity=$($finalRow4.integrity) score=$($finalRow4.score) cleared=$($finalRow4.wave)")
$actual4 = @($wave4 | Where-Object { $_ -notmatch '^(checkpoint|approach|wave2|wave3|wave4) ' })
for ($i = 0; $i -lt [Math]::Max($actual4.Length, $expected4.Count); $i++) {
    if ($actual4[$i] -ne $expected4[$i]) {
        throw "Wave-four combat event $i expected '$($expected4[$i])' got '$($actual4[$i])'"
    }
}
Write-Output "Matched $($expected4.Count) wave-four simulation milestones through tick $($finalRow4.tick)."

# Fifth wave: diversion squads, sapper and field-officer roles, Rally checkpoints,
# the night speed transition and the exact defeat state after ten breakthroughs.
$wave5 = @(& $exe --simulate-five "$PSScriptRoot/first-sector.json")
$approach5 = @{}
foreach ($point in (Get-Content "$root/first-sector-wave5.approach.json" -Raw | ConvertFrom-Json)) {
    $approach5["$($point.tick)/$($point.id)"] = $point
}
$seen5 = @{}
foreach ($line in $wave5) {
    if ($line -notmatch '^wave5 (\d+) (\d+) (friendly|enemy) ([\d.-]+) ([\d.-]+) ([\d.-]+)$') { continue }
    $tick = [int]$Matches[1]
    $key = "$tick/$($Matches[2])"
    if (!$approach5.ContainsKey($key)) { continue }
    $expectedPoint = $approach5[$key]
    $actualX = [double]$Matches[4]
    $actualY = [double]$Matches[5]
    if ([Math]::Abs($actualX - [double]$expectedPoint.x) -gt 1e-9 -or
        [Math]::Abs($actualY - [double]$expectedPoint.y) -gt 1e-9) {
        throw "Wave-five tick $tick unit $($Matches[2]) expected $($expectedPoint.x),$($expectedPoint.y) got $actualX,$actualY"
    }
    $seen5[$key] = $true
}
foreach ($key in $approach5.Keys) {
    if (!$seen5.ContainsKey($key)) { throw "Missing wave-five checkpoint $key" }
}
Write-Output "Verified $($approach5.Count) wave-five formation records through tick 17999."

$expected5 = [Collections.Generic.List[string]]::new()
$grenades5 = 0
$previousScore5 = 0
$finalRow5 = $null
foreach ($line in [IO.File]::ReadLines((Resolve-Path "$root/first-sector-wave5.jsonl"))) {
    $row = $line | ConvertFrom-Json
    $finalRow5 = $row
    $shots = @($row.events | Where-Object { $_.type -eq 'shot' })
    if ($shots.Count) {
        $rng = [long]$row.rng -band 4294967295L
        $expected5.Add("shot tick=$($row.tick) rng=$rng")
        foreach ($event in $shots) {
            $hit = if ($event.hit) { 'true' } else { 'false' }
            $expected5.Add("fire tick=$($row.tick) $($event.shooterTeam) $($event.shooterId) $hit")
        }
    }
    if ($row.score -ne $previousScore5) {
        $expected5.Add("score tick=$($row.tick) score=$($row.score)")
        $previousScore5 = $row.score
    }
    foreach ($event in $row.events) {
        if ($event.type -eq 'grenadeThrown') {
            $grenades5++
            $expected5.Add("grenade tick=$($row.tick) count=$grenades5")
        }
    }
}
$expected5.Add("Native five-wave tick=$($finalRow5.tick) points=$($finalRow5.points) integrity=$($finalRow5.integrity) score=$($finalRow5.score) cleared=$($finalRow5.wave)")
$actual5 = @($wave5 | Where-Object { $_ -notmatch '^(checkpoint|approach|wave2|wave3|wave4|wave5) ' })
for ($i = 0; $i -lt [Math]::Max($actual5.Length, $expected5.Count); $i++) {
    if ($actual5[$i] -ne $expected5[$i]) {
        throw "Wave-five simulation event $i expected '$($expected5[$i])' got '$($actual5[$i])'"
    }
}
Write-Output "Matched $($expected5.Count) wave-five simulation milestones through tick $($finalRow5.tick)."

# Sixth wave: night-plan combined arms with a troop transport, gun truck and
# anti-tank infantry. The line starts this fixture with integrity 100 so wave
# five clears; verify the exact transport unload, night movement and clear.
$wave6 = @(& $exe --simulate-six "$PSScriptRoot/first-sector.json")
$approach6 = @{}
foreach ($point in (Get-Content "$root/first-sector-wave6.approach.json" -Raw | ConvertFrom-Json)) {
    $approach6["$($point.tick)/$($point.id)"] = $point
}
$seen6 = @{}
foreach ($line in $wave6) {
    if ($line -notmatch '^wave6 (\d+) (\d+) (friendly|enemy) ([\d.-]+) ([\d.-]+) ([\d.-]+)$') { continue }
    $tick = [int]$Matches[1]
    $key = "$tick/$($Matches[2])"
    if (!$approach6.ContainsKey($key)) { continue }
    $expectedPoint = $approach6[$key]
    $actualX = [double]$Matches[4]
    $actualY = [double]$Matches[5]
    if ([Math]::Abs($actualX - [double]$expectedPoint.x) -gt 1e-9 -or
        [Math]::Abs($actualY - [double]$expectedPoint.y) -gt 1e-9) {
        throw "Wave-six tick $tick unit $($Matches[2]) expected $($expectedPoint.x),$($expectedPoint.y) got $actualX,$actualY"
    }
    $seen6[$key] = $true
}
foreach ($key in $approach6.Keys) {
    if (!$seen6.ContainsKey($key)) { throw "Missing wave-six checkpoint $key" }
}
Write-Output "Verified $($approach6.Count) wave-six formation records through tick 19670."

$expected6 = [Collections.Generic.List[string]]::new()
$grenades6 = 0
$previousScore6 = 0
$finalRow6 = $null
foreach ($line in [IO.File]::ReadLines((Resolve-Path "$root/first-sector-wave6.jsonl"))) {
    $row = $line | ConvertFrom-Json
    $finalRow6 = $row
    $shots = @($row.events | Where-Object { $_.type -eq 'shot' })
    if ($shots.Count) {
        $rng = [long]$row.rng -band 4294967295L
        $expected6.Add("shot tick=$($row.tick) rng=$rng")
        foreach ($event in $shots) {
            $hit = if ($event.hit) { 'true' } else { 'false' }
            $expected6.Add("fire tick=$($row.tick) $($event.shooterTeam) $($event.shooterId) $hit")
        }
    }
    if ($row.score -ne $previousScore6) {
        $expected6.Add("score tick=$($row.tick) score=$($row.score)")
        $previousScore6 = $row.score
    }
    foreach ($event in $row.events) {
        if ($event.type -eq 'grenadeThrown') {
            $grenades6++
            $expected6.Add("grenade tick=$($row.tick) count=$grenades6")
        }
    }
}
$expected6.Add("Native six-wave tick=$($finalRow6.tick) points=$($finalRow6.points) integrity=$($finalRow6.integrity) score=$($finalRow6.score) cleared=$($finalRow6.wave)")
$actual6 = @($wave6 | Where-Object { $_ -notmatch '^(checkpoint|approach|wave2|wave3|wave4|wave5|wave6) ' })
for ($i = 0; $i -lt [Math]::Max($actual6.Length, $expected6.Count); $i++) {
    if ($actual6[$i] -ne $expected6[$i]) {
        throw "Wave-six simulation event $i expected '$($expected6[$i])' got '$($actual6[$i])'"
    }
}
Write-Output "Matched $($expected6.Count) wave-six simulation milestones through tick $($finalRow6.tick)."

# Seventh wave: the Armor wave, six rifles and an armored vehicle under the
# siege plan. Same boosted fixture start as wave six so the line reaches it.
$wave7 = @(& $exe --simulate-seven "$PSScriptRoot/first-sector.json")
$approach7 = @{}
foreach ($point in (Get-Content "$root/first-sector-wave7.approach.json" -Raw | ConvertFrom-Json)) {
    $approach7["$($point.tick)/$($point.id)"] = $point
}
$seen7 = @{}
foreach ($line in $wave7) {
    if ($line -notmatch '^wave7 (\d+) (\d+) (friendly|enemy) ([\d.-]+) ([\d.-]+) ([\d.-]+)$') { continue }
    $tick = [int]$Matches[1]
    $key = "$tick/$($Matches[2])"
    if (!$approach7.ContainsKey($key)) { continue }
    $expectedPoint = $approach7[$key]
    $actualX = [double]$Matches[4]
    $actualY = [double]$Matches[5]
    if ([Math]::Abs($actualX - [double]$expectedPoint.x) -gt 1e-9 -or
        [Math]::Abs($actualY - [double]$expectedPoint.y) -gt 1e-9) {
        throw "Wave-seven tick $tick unit $($Matches[2]) expected $($expectedPoint.x),$($expectedPoint.y) got $actualX,$actualY"
    }
    $seen7[$key] = $true
}
foreach ($key in $approach7.Keys) {
    if (!$seen7.ContainsKey($key)) { throw "Missing wave-seven checkpoint $key" }
}
Write-Output "Verified $($approach7.Count) wave-seven formation records through tick 22608."

$expected7 = [Collections.Generic.List[string]]::new()
$grenades7 = 0
$previousScore7 = 0
$finalRow7 = $null
foreach ($line in [IO.File]::ReadLines((Resolve-Path "$root/first-sector-wave7.jsonl"))) {
    $row = $line | ConvertFrom-Json
    $finalRow7 = $row
    $shots = @($row.events | Where-Object { $_.type -eq 'shot' })
    if ($shots.Count) {
        $rng = [long]$row.rng -band 4294967295L
        $expected7.Add("shot tick=$($row.tick) rng=$rng")
        foreach ($event in $shots) {
            $hit = if ($event.hit) { 'true' } else { 'false' }
            $expected7.Add("fire tick=$($row.tick) $($event.shooterTeam) $($event.shooterId) $hit")
        }
    }
    if ($row.score -ne $previousScore7) {
        $expected7.Add("score tick=$($row.tick) score=$($row.score)")
        $previousScore7 = $row.score
    }
    foreach ($event in $row.events) {
        if ($event.type -eq 'grenadeThrown') {
            $grenades7++
            $expected7.Add("grenade tick=$($row.tick) count=$grenades7")
        }
    }
}
$expected7.Add("Native seven-wave tick=$($finalRow7.tick) points=$($finalRow7.points) integrity=$($finalRow7.integrity) score=$($finalRow7.score) cleared=$($finalRow7.wave)")
$actual7 = @($wave7 | Where-Object { $_ -notmatch '^(checkpoint|approach|wave2|wave3|wave4|wave5|wave6|wave7) ' })
for ($i = 0; $i -lt [Math]::Max($actual7.Length, $expected7.Count); $i++) {
    if ($actual7[$i] -ne $expected7[$i]) {
        throw "Wave-seven simulation event $i expected '$($expected7[$i])' got '$($actual7[$i])'"
    }
}
Write-Output "Matched $($expected7.Count) wave-seven simulation milestones through tick $($finalRow7.tick)."


# Eighth wave: Spearhead, a combined-plan wave with a sapper team, mortar
# team, sharpshooter, assault troops and an armored vehicle. Same boosted
# fixture start as waves six and seven so the line reaches it.
$wave8 = @(& $exe --simulate-eight "$PSScriptRoot/first-sector.json")
$approach8 = @{}
foreach ($point in (Get-Content "$root/first-sector-wave8.approach.json" -Raw | ConvertFrom-Json)) {
    $approach8["$($point.tick)/$($point.id)"] = $point
}
$seen8 = @{}
foreach ($line in $wave8) {
    if ($line -notmatch '^wave8 (\d+) (\d+) (friendly|enemy) ([\d.-]+) ([\d.-]+) ([\d.-]+)$') { continue }
    $tick = [int]$Matches[1]
    $key = "$tick/$($Matches[2])"
    if (!$approach8.ContainsKey($key)) { continue }
    $expectedPoint = $approach8[$key]
    $actualX = [double]$Matches[4]
    $actualY = [double]$Matches[5]
    if ([Math]::Abs($actualX - [double]$expectedPoint.x) -gt 1e-9 -or
        [Math]::Abs($actualY - [double]$expectedPoint.y) -gt 1e-9) {
        throw "Wave-eight tick $tick unit $($Matches[2]) expected $($expectedPoint.x),$($expectedPoint.y) got $actualX,$actualY"
    }
    $seen8[$key] = $true
}
foreach ($key in $approach8.Keys) {
    if (!$seen8.ContainsKey($key)) { throw "Missing wave-eight checkpoint $key" }
}
Write-Output "Verified $($approach8.Count) wave-eight formation records through tick 25543."

$expected8 = [Collections.Generic.List[string]]::new()
$grenades8 = 0
$previousScore8 = 0
$finalRow8 = $null
foreach ($line in [IO.File]::ReadLines((Resolve-Path "$root/first-sector-wave8.jsonl"))) {
    $row = $line | ConvertFrom-Json
    $finalRow8 = $row
    $shots = @($row.events | Where-Object { $_.type -eq 'shot' })
    if ($shots.Count) {
        $rng = [long]$row.rng -band 4294967295L
        $expected8.Add("shot tick=$($row.tick) rng=$rng")
        foreach ($event in $shots) {
            $hit = if ($event.hit) { 'true' } else { 'false' }
            $expected8.Add("fire tick=$($row.tick) $($event.shooterTeam) $($event.shooterId) $hit")
        }
    }
    if ($row.score -ne $previousScore8) {
        $expected8.Add("score tick=$($row.tick) score=$($row.score)")
        $previousScore8 = $row.score
    }
    foreach ($event in $row.events) {
        if ($event.type -eq 'grenadeThrown') {
            $grenades8++
            $expected8.Add("grenade tick=$($row.tick) count=$grenades8")
        }
    }
}
$expected8.Add("Native eight-wave tick=$($finalRow8.tick) points=$($finalRow8.points) integrity=$($finalRow8.integrity) score=$($finalRow8.score) cleared=$($finalRow8.wave)")
$actual8 = @($wave8 | Where-Object { $_ -notmatch '^(checkpoint|approach|wave2|wave3|wave4|wave5|wave6|wave7|wave8) ' })
for ($i = 0; $i -lt [Math]::Max($actual8.Length, $expected8.Count); $i++) {
    if ($actual8[$i] -ne $expected8[$i]) {
        throw "Wave-eight simulation event $i expected '$($expected8[$i])' got '$($actual8[$i])'"
    }
}
Write-Output "Matched $($expected8.Count) wave-eight simulation milestones through tick $($finalRow8.tick)."


# Ninth wave: Human Wave, a diversion-plan wave with a troop transport and
# six passengers, four assault troops, four riflemen and a flank infiltrator.
$wave9 = @(& $exe --simulate-nine "$PSScriptRoot/first-sector.json")
$approach9 = @{}
foreach ($point in (Get-Content "$root/first-sector-wave9.approach.json" -Raw | ConvertFrom-Json)) {
    $approach9["$($point.tick)/$($point.id)"] = $point
}
$seen9 = @{}
foreach ($line in $wave9) {
    if ($line -notmatch '^wave9 (\d+) (\d+) (friendly|enemy) ([\d.-]+) ([\d.-]+) ([\d.-]+)$') { continue }
    $tick = [int]$Matches[1]
    $key = "$tick/$($Matches[2])"
    if (!$approach9.ContainsKey($key)) { continue }
    $expectedPoint = $approach9[$key]
    $actualX = [double]$Matches[4]
    $actualY = [double]$Matches[5]
    if ([Math]::Abs($actualX - [double]$expectedPoint.x) -gt 1e-9 -or
        [Math]::Abs($actualY - [double]$expectedPoint.y) -gt 1e-9) {
        throw "Wave-nine tick $tick unit $($Matches[2]) expected $($expectedPoint.x),$($expectedPoint.y) got $actualX,$actualY"
    }
    $seen9[$key] = $true
}
foreach ($key in $approach9.Keys) {
    if (!$seen9.ContainsKey($key)) { throw "Missing wave-nine checkpoint $key" }
}
Write-Output "Verified $($approach9.Count) wave-nine formation records through tick 27882."

$expected9 = [Collections.Generic.List[string]]::new()
$grenades9 = 0
$previousScore9 = 0
$finalRow9 = $null
foreach ($line in [IO.File]::ReadLines((Resolve-Path "$root/first-sector-wave9.jsonl"))) {
    $row = $line | ConvertFrom-Json
    $finalRow9 = $row
    $shots = @($row.events | Where-Object { $_.type -eq 'shot' })
    if ($shots.Count) {
        $rng = [long]$row.rng -band 4294967295L
        $expected9.Add("shot tick=$($row.tick) rng=$rng")
        foreach ($event in $shots) {
            $hit = if ($event.hit) { 'true' } else { 'false' }
            $expected9.Add("fire tick=$($row.tick) $($event.shooterTeam) $($event.shooterId) $hit")
        }
    }
    if ($row.score -ne $previousScore9) {
        $expected9.Add("score tick=$($row.tick) score=$($row.score)")
        $previousScore9 = $row.score
    }
    foreach ($event in $row.events) {
        if ($event.type -eq 'grenadeThrown') {
            $grenades9++
            $expected9.Add("grenade tick=$($row.tick) count=$grenades9")
        }
    }
}
$expected9.Add("Native nine-wave tick=$($finalRow9.tick) points=$($finalRow9.points) integrity=$($finalRow9.integrity) score=$($finalRow9.score) cleared=$($finalRow9.wave)")
$actual9 = @($wave9 | Where-Object { $_ -notmatch '^(checkpoint|approach|wave2|wave3|wave4|wave5|wave6|wave7|wave8|wave9) ' })
for ($i = 0; $i -lt [Math]::Max($actual9.Length, $expected9.Count); $i++) {
    if ($actual9[$i] -ne $expected9[$i]) {
        throw "Wave-nine simulation event $i expected '$($expected9[$i])' got '$($actual9[$i])'"
    }
}
Write-Output "Matched $($expected9.Count) wave-nine simulation milestones through tick $($finalRow9.tick)."


# Tenth wave: Panzers Two-Step, a night-plan wave with two armored vehicles
# and eight riflemen.
$wave10 = @(& $exe --simulate-ten "$PSScriptRoot/first-sector.json")
$approach10 = @{}
foreach ($point in (Get-Content "$root/first-sector-wave10.approach.json" -Raw | ConvertFrom-Json)) {
    $approach10["$($point.tick)/$($point.id)"] = $point
}
$seen10 = @{}
foreach ($line in $wave10) {
    if ($line -notmatch '^wave10 (\d+) (\d+) (friendly|enemy) ([\d.-]+) ([\d.-]+) ([\d.-]+)$') { continue }
    $tick = [int]$Matches[1]
    $key = "$tick/$($Matches[2])"
    if (!$approach10.ContainsKey($key)) { continue }
    $expectedPoint = $approach10[$key]
    $actualX = [double]$Matches[4]
    $actualY = [double]$Matches[5]
    if ([Math]::Abs($actualX - [double]$expectedPoint.x) -gt 1e-9 -or
        [Math]::Abs($actualY - [double]$expectedPoint.y) -gt 1e-9) {
        throw "Wave-ten tick $tick unit $($Matches[2]) expected $($expectedPoint.x),$($expectedPoint.y) got $actualX,$actualY"
    }
    $seen10[$key] = $true
}
foreach ($key in $approach10.Keys) {
    if (!$seen10.ContainsKey($key)) { throw "Missing wave-ten checkpoint $key" }
}
Write-Output "Verified $($approach10.Count) wave-ten formation records through tick 30617."

$expected10 = [Collections.Generic.List[string]]::new()
$grenades10 = 0
$previousScore10 = 0
$finalRow10 = $null
foreach ($line in [IO.File]::ReadLines((Resolve-Path "$root/first-sector-wave10.jsonl"))) {
    $row = $line | ConvertFrom-Json
    $finalRow10 = $row
    $shots = @($row.events | Where-Object { $_.type -eq 'shot' })
    if ($shots.Count) {
        $rng = [long]$row.rng -band 4294967295L
        $expected10.Add("shot tick=$($row.tick) rng=$rng")
        foreach ($event in $shots) {
            $hit = if ($event.hit) { 'true' } else { 'false' }
            $expected10.Add("fire tick=$($row.tick) $($event.shooterTeam) $($event.shooterId) $hit")
        }
    }
    if ($row.score -ne $previousScore10) {
        $expected10.Add("score tick=$($row.tick) score=$($row.score)")
        $previousScore10 = $row.score
    }
    foreach ($event in $row.events) {
        if ($event.type -eq 'grenadeThrown') {
            $grenades10++
            $expected10.Add("grenade tick=$($row.tick) count=$grenades10")
        }
    }
}
$expected10.Add("Native ten-wave tick=$($finalRow10.tick) points=$($finalRow10.points) integrity=$($finalRow10.integrity) score=$($finalRow10.score) cleared=$($finalRow10.wave)")
$actual10 = @($wave10 | Where-Object { $_ -notmatch '^(checkpoint|approach|wave2|wave3|wave4|wave5|wave6|wave7|wave8|wave9|wave10) ' })
for ($i = 0; $i -lt [Math]::Max($actual10.Length, $expected10.Count); $i++) {
    if ($actual10[$i] -ne $expected10[$i]) {
        throw "Wave-ten simulation event $i expected '$($expected10[$i])' got '$($actual10[$i])'"
    }
}
Write-Output "Matched $($expected10.Count) wave-ten simulation milestones through tick $($finalRow10.tick)."


# Eleventh wave: Raiders, a night-plan raid with a sapper team and a mixed
# force of infantry, specialists and an armored vehicle.
$wave11 = @(& $exe --simulate-eleven "$PSScriptRoot/first-sector.json")
$approach11 = @{}
foreach ($point in (Get-Content "$root/first-sector-wave11.approach.json" -Raw | ConvertFrom-Json)) {
    $approach11["$($point.tick)/$($point.id)"] = $point
}
$seen11 = @{}
foreach ($line in $wave11) {
    if ($line -notmatch '^wave11 (\d+) (\d+) (friendly|enemy) ([\d.-]+) ([\d.-]+) ([\d.-]+)$') { continue }
    $tick = [int]$Matches[1]
    $key = "$tick/$($Matches[2])"
    if (!$approach11.ContainsKey($key)) { continue }
    $expectedPoint = $approach11[$key]
    $actualX = [double]$Matches[4]
    $actualY = [double]$Matches[5]
    if ([Math]::Abs($actualX - [double]$expectedPoint.x) -gt 1e-9 -or
        [Math]::Abs($actualY - [double]$expectedPoint.y) -gt 1e-9) {
        throw "Wave-eleven tick $tick unit $($Matches[2]) expected $($expectedPoint.x),$($expectedPoint.y) got $actualX,$actualY"
    }
    $seen11[$key] = $true
}
foreach ($key in $approach11.Keys) {
    if (!$seen11.ContainsKey($key)) { throw "Missing wave-eleven checkpoint $key" }
}
Write-Output "Verified $($approach11.Count) wave-eleven formation records through tick 33174."

$expected11 = [Collections.Generic.List[string]]::new()
$grenades11 = 0
$previousScore11 = 0
$finalRow11 = $null
foreach ($line in [IO.File]::ReadLines((Resolve-Path "$root/first-sector-wave11.jsonl"))) {
    $row = $line | ConvertFrom-Json
    $finalRow11 = $row
    $shots = @($row.events | Where-Object { $_.type -eq 'shot' })
    if ($shots.Count) {
        $rng = [long]$row.rng -band 4294967295L
        $expected11.Add("shot tick=$($row.tick) rng=$rng")
        foreach ($event in $shots) {
            $hit = if ($event.hit) { 'true' } else { 'false' }
            $expected11.Add("fire tick=$($row.tick) $($event.shooterTeam) $($event.shooterId) $hit")
        }
    }
    if ($row.score -ne $previousScore11) {
        $expected11.Add("score tick=$($row.tick) score=$($row.score)")
        $previousScore11 = $row.score
    }
    foreach ($event in $row.events) {
        if ($event.type -eq 'grenadeThrown') {
            $grenades11++
            $expected11.Add("grenade tick=$($row.tick) count=$grenades11")
        }
    }
}
$expected11.Add("Native eleven-wave tick=$($finalRow11.tick) points=$($finalRow11.points) integrity=$($finalRow11.integrity) score=$($finalRow11.score) cleared=$($finalRow11.wave)")
$actual11 = @($wave11 | Where-Object { $_ -notmatch '^(checkpoint|approach|wave2|wave3|wave4|wave5|wave6|wave7|wave8|wave9|wave10|wave11) ' })
for ($i = 0; $i -lt [Math]::Max($actual11.Length, $expected11.Count); $i++) {
    if ($actual11[$i] -ne $expected11[$i]) {
        throw "Wave-eleven simulation event $i expected '$($expected11[$i])' got '$($actual11[$i])'"
    }
}
Write-Output "Matched $($expected11.Count) wave-eleven simulation milestones through tick $($finalRow11.tick)."


# Twelfth wave: All Fronts, a diversion-plan wave with two armored vehicles,
# six assault troops, a troop transport and an observer. The fixture restores
# integrity before this wave so the line can reach its clearance.
$wave12 = @(& $exe --simulate-twelve "$PSScriptRoot/first-sector.json")
$approach12 = @{}
foreach ($point in (Get-Content "$root/first-sector-wave12.approach.json" -Raw | ConvertFrom-Json)) {
    $approach12["$($point.tick)/$($point.id)"] = $point
}
$seen12 = @{}
foreach ($line in $wave12) {
    if ($line -notmatch '^wave12 (\d+) (\d+) (friendly|enemy) ([\d.-]+) ([\d.-]+) ([\d.-]+)$') { continue }
    $tick = [int]$Matches[1]
    $key = "$tick/$($Matches[2])"
    if (!$approach12.ContainsKey($key)) { continue }
    $expectedPoint = $approach12[$key]
    $actualX = [double]$Matches[4]
    $actualY = [double]$Matches[5]
    if ([Math]::Abs($actualX - [double]$expectedPoint.x) -gt 1e-9 -or
        [Math]::Abs($actualY - [double]$expectedPoint.y) -gt 1e-9) {
        throw "Wave-twelve tick $tick unit $($Matches[2]) expected $($expectedPoint.x),$($expectedPoint.y) got $actualX,$actualY"
    }
    $seen12[$key] = $true
}
foreach ($key in $approach12.Keys) {
    if (!$seen12.ContainsKey($key)) { throw "Missing wave-twelve checkpoint $key" }
}
Write-Output "Verified $($approach12.Count) wave-twelve formation records through tick 36644."

$expected12 = [Collections.Generic.List[string]]::new()
$grenades12 = 0
$previousScore12 = 0
$finalRow12 = $null
foreach ($line in [IO.File]::ReadLines((Resolve-Path "$root/first-sector-wave12.jsonl"))) {
    $row = $line | ConvertFrom-Json
    $finalRow12 = $row
    $shots = @($row.events | Where-Object { $_.type -eq 'shot' })
    if ($shots.Count) {
        $rng = [long]$row.rng -band 4294967295L
        $expected12.Add("shot tick=$($row.tick) rng=$rng")
        foreach ($event in $shots) {
            $hit = if ($event.hit) { 'true' } else { 'false' }
            $expected12.Add("fire tick=$($row.tick) $($event.shooterTeam) $($event.shooterId) $hit")
        }
    }
    if ($row.score -ne $previousScore12) {
        $expected12.Add("score tick=$($row.tick) score=$($row.score)")
        $previousScore12 = $row.score
    }
    foreach ($event in $row.events) {
        if ($event.type -eq 'grenadeThrown') {
            $grenades12++
            $expected12.Add("grenade tick=$($row.tick) count=$grenades12")
        }
    }
}
$expected12.Add("Native twelve-wave tick=$($finalRow12.tick) points=$($finalRow12.points) integrity=$($finalRow12.integrity) score=$($finalRow12.score) cleared=$($finalRow12.wave)")
$actual12 = @($wave12 | Where-Object { $_ -notmatch '^(checkpoint|approach|wave2|wave3|wave4|wave5|wave6|wave7|wave8|wave9|wave10|wave11|wave12) ' })
for ($i = 0; $i -lt [Math]::Max($actual12.Length, $expected12.Count); $i++) {
    if ($actual12[$i] -ne $expected12[$i]) {
        throw "Wave-twelve simulation event $i expected '$($expected12[$i])' got '$($actual12[$i])'"
    }
}
Write-Output "Matched $($expected12.Count) wave-twelve simulation milestones through tick $($finalRow12.tick)."


# Thirteenth wave: Grinding Assault, a twenty-two-unit siege wave opening with
# a sapper team and mixing infantry, specialists and support roles.
$wave13 = @(& $exe --simulate-thirteen "$PSScriptRoot/first-sector.json")
$approach13 = @{}
foreach ($point in (Get-Content "$root/first-sector-wave13.approach.json" -Raw | ConvertFrom-Json)) {
    $approach13["$($point.tick)/$($point.id)"] = $point
}
$seen13 = @{}
foreach ($line in $wave13) {
    if ($line -notmatch '^wave13 (\d+) (\d+) (friendly|enemy) ([\d.-]+) ([\d.-]+) ([\d.-]+)$') { continue }
    $tick = [int]$Matches[1]
    $key = "$tick/$($Matches[2])"
    if (!$approach13.ContainsKey($key)) { continue }
    $expectedPoint = $approach13[$key]
    $actualX = [double]$Matches[4]
    $actualY = [double]$Matches[5]
    if ([Math]::Abs($actualX - [double]$expectedPoint.x) -gt 1e-9 -or
        [Math]::Abs($actualY - [double]$expectedPoint.y) -gt 1e-9) {
        throw "Wave-thirteen tick $tick unit $($Matches[2]) expected $($expectedPoint.x),$($expectedPoint.y) got $actualX,$actualY"
    }
    $seen13[$key] = $true
}
foreach ($key in $approach13.Keys) {
    if (!$seen13.ContainsKey($key)) { throw "Missing wave-thirteen checkpoint $key" }
}
Write-Output "Verified $($approach13.Count) wave-thirteen formation records through tick 40194."

$expected13 = [Collections.Generic.List[string]]::new()
$grenades13 = 0
$previousScore13 = 0
$finalRow13 = $null
foreach ($line in [IO.File]::ReadLines((Resolve-Path "$root/first-sector-wave13.jsonl"))) {
    $row = $line | ConvertFrom-Json
    $finalRow13 = $row
    $shots = @($row.events | Where-Object { $_.type -eq 'shot' })
    if ($shots.Count) {
        $rng = [long]$row.rng -band 4294967295L
        $expected13.Add("shot tick=$($row.tick) rng=$rng")
        foreach ($event in $shots) {
            $hit = if ($event.hit) { 'true' } else { 'false' }
            $expected13.Add("fire tick=$($row.tick) $($event.shooterTeam) $($event.shooterId) $hit")
        }
    }
    if ($row.score -ne $previousScore13) {
        $expected13.Add("score tick=$($row.tick) score=$($row.score)")
        $previousScore13 = $row.score
    }
    foreach ($event in $row.events) {
        if ($event.type -eq 'grenadeThrown') {
            $grenades13++
            $expected13.Add("grenade tick=$($row.tick) count=$grenades13")
        }
    }
}
$expected13.Add("Native thirteen-wave tick=$($finalRow13.tick) points=$($finalRow13.points) integrity=$($finalRow13.integrity) score=$($finalRow13.score) cleared=$($finalRow13.wave)")
$actual13 = @($wave13 | Where-Object { $_ -notmatch '^(checkpoint|approach|wave2|wave3|wave4|wave5|wave6|wave7|wave8|wave9|wave10|wave11|wave12|wave13) ' })
for ($i = 0; $i -lt [Math]::Max($actual13.Length, $expected13.Count); $i++) {
    if ($actual13[$i] -ne $expected13[$i]) {
        throw "Wave-thirteen simulation event $i expected '$($expected13[$i])' got '$($actual13[$i])'"
    }
}
Write-Output "Matched $($expected13.Count) wave-thirteen simulation milestones through tick $($finalRow13.tick)."


# Fourteenth wave: Iron Rain, a siege-plan wave with three armored vehicles,
# two mortar teams, eight assault troops and an observer.
$wave14 = @(& $exe --simulate-fourteen "$PSScriptRoot/first-sector.json")
$approach14 = @{}
foreach ($point in (Get-Content "$root/first-sector-wave14.approach.json" -Raw | ConvertFrom-Json)) {
    $approach14["$($point.tick)/$($point.id)"] = $point
}
$seen14 = @{}
foreach ($line in $wave14) {
    if ($line -notmatch '^wave14 (\d+) (\d+) (friendly|enemy) ([\d.-]+) ([\d.-]+) ([\d.-]+)$') { continue }
    $tick = [int]$Matches[1]
    $key = "$tick/$($Matches[2])"
    if (!$approach14.ContainsKey($key)) { continue }
    $expectedPoint = $approach14[$key]
    $actualX = [double]$Matches[4]
    $actualY = [double]$Matches[5]
    if ([Math]::Abs($actualX - [double]$expectedPoint.x) -gt 1e-9 -or
        [Math]::Abs($actualY - [double]$expectedPoint.y) -gt 1e-9) {
        throw "Wave-fourteen tick $tick unit $($Matches[2]) expected $($expectedPoint.x),$($expectedPoint.y) got $actualX,$actualY"
    }
    $seen14[$key] = $true
}
foreach ($key in $approach14.Keys) {
    if (!$seen14.ContainsKey($key)) { throw "Missing wave-fourteen checkpoint $key" }
}
Write-Output "Verified $($approach14.Count) wave-fourteen formation records through tick 43390."

$expected14 = [Collections.Generic.List[string]]::new()
$grenades14 = 0
$previousScore14 = 0
$finalRow14 = $null
foreach ($line in [IO.File]::ReadLines((Resolve-Path "$root/first-sector-wave14.jsonl"))) {
    $row = $line | ConvertFrom-Json
    $finalRow14 = $row
    $shots = @($row.events | Where-Object { $_.type -eq 'shot' })
    if ($shots.Count) {
        $rng = [long]$row.rng -band 4294967295L
        $expected14.Add("shot tick=$($row.tick) rng=$rng")
        foreach ($event in $shots) {
            $hit = if ($event.hit) { 'true' } else { 'false' }
            $expected14.Add("fire tick=$($row.tick) $($event.shooterTeam) $($event.shooterId) $hit")
        }
    }
    if ($row.score -ne $previousScore14) {
        $expected14.Add("score tick=$($row.tick) score=$($row.score)")
        $previousScore14 = $row.score
    }
    foreach ($event in $row.events) {
        if ($event.type -eq 'grenadeThrown') {
            $grenades14++
            $expected14.Add("grenade tick=$($row.tick) count=$grenades14")
        }
    }
}
$expected14.Add("Native fourteen-wave tick=$($finalRow14.tick) points=$($finalRow14.points) integrity=$($finalRow14.integrity) score=$($finalRow14.score) cleared=$($finalRow14.wave)")
$actual14 = @($wave14 | Where-Object { $_ -notmatch '^(checkpoint|approach|wave2|wave3|wave4|wave5|wave6|wave7|wave8|wave9|wave10|wave11|wave12|wave13|wave14) ' })
for ($i = 0; $i -lt [Math]::Max($actual14.Length, $expected14.Count); $i++) {
    if ($actual14[$i] -ne $expected14[$i]) {
        throw "Wave-fourteen simulation event $i expected '$($expected14[$i])' got '$($actual14[$i])'"
    }
}
Write-Output "Matched $($expected14.Count) wave-fourteen simulation milestones through tick $($finalRow14.tick)."


# Fifteenth wave: The Last Push, the final official wave. Twenty-two units and
# six transport passengers under the final plan; the wave reaches the live
# enemy cap and ends with the sector advance state and integrity score bonus.
$wave15 = @(& $exe --simulate-fifteen "$PSScriptRoot/first-sector.json")
$approach15 = @{}
foreach ($point in (Get-Content "$root/first-sector-wave15.approach.json" -Raw | ConvertFrom-Json)) {
    $approach15["$($point.tick)/$($point.id)"] = $point
}
$seen15 = @{}
foreach ($line in $wave15) {
    if ($line -notmatch '^wave15 (\d+) (\d+) (friendly|enemy) ([\d.-]+) ([\d.-]+) ([\d.-]+)$') { continue }
    $tick = [int]$Matches[1]
    $key = "$tick/$($Matches[2])"
    if (!$approach15.ContainsKey($key)) { continue }
    $expectedPoint = $approach15[$key]
    $actualX = [double]$Matches[4]
    $actualY = [double]$Matches[5]
    if ([Math]::Abs($actualX - [double]$expectedPoint.x) -gt 1e-9 -or
        [Math]::Abs($actualY - [double]$expectedPoint.y) -gt 1e-9) {
        throw "Wave-fifteen tick $tick unit $($Matches[2]) expected $($expectedPoint.x),$($expectedPoint.y) got $actualX,$actualY"
    }
    $seen15[$key] = $true
}
foreach ($key in $approach15.Keys) {
    if (!$seen15.ContainsKey($key)) { throw "Missing wave-fifteen checkpoint $key" }
}
Write-Output "Verified $($approach15.Count) wave-fifteen formation records through tick 47840."

$expected15 = [Collections.Generic.List[string]]::new()
$grenades15 = 0
$previousScore15 = 0
$finalRow15 = $null
foreach ($line in [IO.File]::ReadLines((Resolve-Path "$root/first-sector-wave15.jsonl"))) {
    $row = $line | ConvertFrom-Json
    $finalRow15 = $row
    $shots = @($row.events | Where-Object { $_.type -eq 'shot' })
    if ($shots.Count) {
        $rng = [long]$row.rng -band 4294967295L
        $expected15.Add("shot tick=$($row.tick) rng=$rng")
        foreach ($event in $shots) {
            $hit = if ($event.hit) { 'true' } else { 'false' }
            $expected15.Add("fire tick=$($row.tick) $($event.shooterTeam) $($event.shooterId) $hit")
        }
    }
    if ($row.score -ne $previousScore15) {
        $expected15.Add("score tick=$($row.tick) score=$($row.score)")
        $previousScore15 = $row.score
    }
    foreach ($event in $row.events) {
        if ($event.type -eq 'grenadeThrown') {
            $grenades15++
            $expected15.Add("grenade tick=$($row.tick) count=$grenades15")
        }
    }
}
$expected15.Add("Native fifteen-wave tick=$($finalRow15.tick) points=$($finalRow15.points) integrity=$($finalRow15.integrity) score=$($finalRow15.score) cleared=15")
$actual15 = @($wave15 | Where-Object { $_ -notmatch '^(checkpoint|approach|wave2|wave3|wave4|wave5|wave6|wave7|wave8|wave9|wave10|wave11|wave12|wave13|wave14|wave15) ' })
for ($i = 0; $i -lt [Math]::Max($actual15.Length, $expected15.Count); $i++) {
    if ($actual15[$i] -ne $expected15[$i]) {
        throw "Wave-fifteen simulation event $i expected '$($expected15[$i])' got '$($actual15[$i])'"
    }
}
Write-Output "Matched $($expected15.Count) wave-fifteen simulation milestones through tick $($finalRow15.tick)."
