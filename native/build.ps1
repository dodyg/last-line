param([ValidateSet('arm64','x64')]$Arch='arm64', [switch]$Release, [switch]$Test)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Push-Location $PSScriptRoot
try {
    $packages = @(
        @('SDL', '3.4.22', '8E2ABF2C6A0D91593B1CC9AF6DA5368F916DA7FC8DEFAE1BB1921247BA30954B'),
        @('SDL_ttf','3.2.2','67805C5BABFC49CA0C56882DC9B8CABBCDD1E6F9EDDE10DDAC91DDB38F3AFB8C'),
        @('SDL_mixer','3.2.6','D8CBB2326E21EF06659BF4966B5D5B10630680FFB2FE50CA87A92A4E1412FDB6')
    )
    $out = "out/$Arch"
    New-Item -Type Directory -Force $out, vendor/lib, ../artifacts | Out-Null
    foreach ($package in $packages) {
        $repo, $version, $hash = $package
        $name = $repo.Replace('SDL','SDL3')
        $file = "$name-devel-$version-VC.zip"
        $zip = "../artifacts/$file"
        if (!(Test-Path $zip)) {
            Invoke-WebRequest "https://github.com/libsdl-org/$repo/releases/download/release-$version/$file" -OutFile $zip
        }
        if ((Get-FileHash $zip).Hash -ne $hash) { throw "Invalid digest for $file" }
        $root = "vendor/$name-$version"
        if (!(Test-Path "$root/lib/$Arch/$name.lib")) { Expand-Archive $zip vendor -Force }
        Copy-Item "$root/lib/$Arch/$name.lib" vendor/lib -Force
        Copy-Item "$root/lib/$Arch/$name.dll" $out -Force
        Copy-Item "$root/LICENSE.txt" "$out/LICENSE-$name.txt" -Force
    }
    $optional = "vendor/SDL3_mixer-3.2.6/lib/$Arch/optional"
    Copy-Item "$optional/*ogg-0.dll","$optional/LICENSE.ogg-vorbis.txt" $out -Force
    Copy-Item first-sector.json,second-sector.json $out -Force
    $voices = '../src/assets/ww2/voices'
    Copy-Item "$voices/medic-call.wav","$voices/battlecries.ogg","$voices/SOURCES.md" $out -Force
    foreach ($file in (Get-Content "$PSScriptRoot/radio-files.txt")) {
        Copy-Item "$voices/$file" $out -Force
    }
    $sdk = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits/10/bin'
    $dxc = Get-ChildItem "$sdk/*/$Arch/dxc.exe" | Sort-Object FullName -Descending | Select-Object -First 1
    if (!$dxc) { throw "Windows SDK dxc.exe missing for $Arch" }
    & $dxc.FullName -T vs_6_0 -E vertex -Fo "$out/vertex.dxil" scene.hlsl
    & $dxc.FullName -T vs_6_0 -E part -Fo "$out/part.dxil" scene.hlsl
    & $dxc.FullName -T ps_6_0 -E fragment -Fo "$out/fragment.dxil" scene.hlsl
    & $dxc.FullName -T ps_6_0 -E caster -Fo "$out/caster.dxil" scene.hlsl
    & $dxc.FullName -T vs_6_0 -E particle -Fo "$out/particle.dxil" scene.hlsl
    & $dxc.FullName -T ps_6_0 -E plume -Fo "$out/plume.dxil" scene.hlsl
    $target = if ($Arch -eq 'arm64') {'aarch64'} else {'x86_64'}
    $mode = if ($Release) {'--release'} else {'--dev'}
    if ($Test) { blood test --engine vm; blood check; blood lint }
    blood build --target "$target-pc-windows-msvc" $mode -o "$out/LastLine.exe"
} finally {
    Pop-Location
}

