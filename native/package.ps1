param([switch]$SkipBuild)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if (!$SkipBuild) { & "$PSScriptRoot/smoke.ps1" -Release }
$folder = Join-Path $PSScriptRoot "out/arm64"
$archive = Join-Path $PSScriptRoot "../artifacts/LastLine-win-arm64.zip"
$files = @(
    'LastLine.exe','SDL3.dll','SDL3_ttf.dll','SDL3_mixer.dll','ogg-0.dll',
    'vertex.dxil','part.dxil','caster.dxil','fragment.dxil','particle.dxil','plume.dxil',
    'first-sector.json','second-sector.json','medic-call.wav','battlecries.ogg',
    'LICENSE-SDL3.txt','LICENSE-SDL3_ttf.txt','LICENSE-SDL3_mixer.txt','LICENSE.ogg-vorbis.txt','SOURCES.md'
)
$files += Get-Content "$PSScriptRoot/radio-files.txt" | ForEach-Object { Split-Path $_ -Leaf }
$paths = foreach ($file in $files) { (Resolve-Path -LiteralPath (Join-Path $folder $file)).Path }
$paths += "$PSScriptRoot/README.md","$PSScriptRoot/../LICENSE","$PSScriptRoot/../ASSETS.md"
Compress-Archive -LiteralPath $paths -DestinationPath $archive -Force
$check = Join-Path ([IO.Path]::GetTempPath()) ("lastline-package-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $check | Out-Null
try {
    Expand-Archive -LiteralPath $archive -DestinationPath $check
    $start = [Diagnostics.ProcessStartInfo]::new((Join-Path $check 'LastLine.exe'))
    $start.WorkingDirectory = $check
    $start.UseShellExecute = $false
    $start.Environment["PATH"] = "$env:SystemRoot\System32;$env:SystemRoot"
    $start.Environment["LASTLINE_SAVE"] = Join-Path $check "save.json"
    $start.Environment["LASTLINE_SEED"] = "11"
    $start.Environment["LASTLINE_FIELD_TEST"] = "1"
    $process = [Diagnostics.Process]::Start($start)
    if (!$process.WaitForExit(30000)) {
        $process.Kill()
        throw "Packaged field test timed out"
    }
    if ($process.ExitCode -ne 0 -or !(Test-Path -LiteralPath $start.Environment["LASTLINE_SAVE"])) {
        throw "Packaged field test failed"
    }
    # The second process must resume from disk even with no usable audio driver.
    $start.Environment["LASTLINE_RESUME_TEST"] = "1"
    $start.Environment["SDL_AUDIO_DRIVER"] = "lastline-unavailable"
    $resume = [Diagnostics.Process]::Start($start)
    if (!$resume.WaitForExit(15000)) {
        $resume.Kill()
        throw "Packaged resume timed out"
    }
    if ($resume.ExitCode -ne 0) { throw "Packaged resume failed" }
    Get-FileHash -LiteralPath $archive
} finally {
    if ([IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($check)) -eq [IO.Path]::TrimEndingDirectorySeparator([IO.Path]::GetTempPath()) -and
        [IO.Path]::GetFileName($check) -match '^lastline-package-[0-9a-f-]{36}$') {
        Remove-Item -LiteralPath $check -Recurse -Force
    }
}
