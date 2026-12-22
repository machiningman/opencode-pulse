#Requires -Version 7.0
[CmdletBinding()]
param(
    [string]$Tag,
    [switch]$ValidateOnly
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$manifest = Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json
$version = $manifest.version
if ($version -isnot [string] -or $version -cnotmatch '\A(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\z') {
    throw 'package.json version must be a stable X.Y.Z version'
}
$releaseTag = "v$version"
if ($PSBoundParameters.ContainsKey('Tag') -and $Tag -cne $releaseTag) {
    throw "Tag '$Tag' does not match package.json version (expected '$releaseTag')"
}
if ($ValidateOnly) { return }

$release = Join-Path $root 'release'
$bundle = Join-Path $release 'OpenCode Pulse-win32-x64'
$executable = Join-Path $bundle 'OpenCode Pulse.exe'
if (!(Test-Path -LiteralPath $executable -PathType Leaf)) {
    throw "Packaged executable not found: $executable. Run npm run package first."
}

$zipName = "OpenCode-Pulse-$releaseTag-win-x64.zip"
$stage = Join-Path $release ".archive-$([guid]::NewGuid().ToString('N'))"
[IO.Directory]::CreateDirectory($stage) | Out-Null
try {
    $zip = Join-Path $stage $zipName
    $sums = Join-Path $stage 'SHA256SUMS.txt'
    [IO.Compression.ZipFile]::CreateFromDirectory($bundle, $zip, [IO.Compression.CompressionLevel]::Optimal, $true)
    $hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
    [IO.File]::WriteAllText($sums, "$hash  $zipName`n")

    [IO.File]::Move($zip, (Join-Path $release $zipName), $true)
    [IO.File]::Move($sums, (Join-Path $release 'SHA256SUMS.txt'), $true)
    Write-Output "Created release/$zipName and release/SHA256SUMS.txt"
} finally {
    Remove-Item -LiteralPath $stage -Recurse -Force
}
