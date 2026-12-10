param(
    [Parameter(Mandatory)][string]$BundleDirectory,
    [Parameter(Mandatory)][string]$Destination
)
$ErrorActionPreference = 'Stop'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$bundle = (Resolve-Path -LiteralPath $BundleDirectory).Path
if (!(Test-Path -LiteralPath (Join-Path $bundle 'Meandro.exe') -PathType Leaf)) { throw 'Compile o Meandro antes de empacotar.' }
$payload = Join-Path ([IO.Path]::GetTempPath()) ("Meandro-payload-" + [guid]::NewGuid().ToString('N') + ".zip")
try {
    Compress-Archive -Path (Join-Path $bundle '*') -DestinationPath $payload
    $target = [IO.Path]::GetFullPath($Destination)
    & $compiler /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 "/out:$target" "/resource:$payload,Meandro.Payload" /reference:System.Windows.Forms.dll /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll /reference:Microsoft.CSharp.dll (Join-Path $PSScriptRoot 'Setup.cs')
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao compilar o instalador.' }
    Write-Output $target
} finally {
    if (Test-Path -LiteralPath $payload) { Remove-Item -LiteralPath $payload }
}
