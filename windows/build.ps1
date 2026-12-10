param(
    [string]$WebDirectory = (Join-Path $PSScriptRoot '..\dist'),
    [string]$OutputDirectory = (Join-Path $PSScriptRoot '..\build-windows')
)
$ErrorActionPreference = 'Stop'
$packageRoot = if ($env:NUGET_PACKAGES) { $env:NUGET_PACKAGES } else { Join-Path $env:USERPROFILE '.nuget\packages' }
$sdk = Join-Path $packageRoot 'microsoft.web.webview2\1.0.4191.47'
$managed = Join-Path $sdk 'lib\net462'
$loader = Join-Path $sdk 'runtimes\win-x64\native\WebView2Loader.dll'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
foreach ($required in @($compiler, $loader, (Join-Path $WebDirectory 'index.html'))) {
    if (!(Test-Path -LiteralPath $required -PathType Leaf)) { throw "Arquivo necessário ausente: $required" }
}
New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
$OutputDirectory = (Resolve-Path -LiteralPath $OutputDirectory).Path
$webTarget = Join-Path $OutputDirectory 'web'
New-Item -ItemType Directory -Force -Path $webTarget | Out-Null
Get-ChildItem -LiteralPath $WebDirectory -Force | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $webTarget -Recurse -Force }
$core = Join-Path $managed 'Microsoft.Web.WebView2.Core.dll'
$forms = Join-Path $managed 'Microsoft.Web.WebView2.WinForms.dll'
foreach ($file in @($core, $forms, $loader, (Join-Path $PSScriptRoot 'bridge.js'))) {
    Copy-Item -LiteralPath $file -Destination $OutputDirectory -Force
}
$executable = Join-Path $OutputDirectory 'Meandro.exe'
$icon = Join-Path $OutputDirectory 'meandro.ico'
$iconSource = Join-Path $PSScriptRoot 'meandro.ico'
$iconFlag = @()
if (Test-Path -LiteralPath $iconSource -PathType Leaf) {
    Copy-Item -LiteralPath $iconSource -Destination $icon -Force
    $iconFlag += "/win32icon:$icon"
}
& $compiler /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 "/out:$executable" /reference:System.Drawing.dll /reference:System.Windows.Forms.dll /reference:System.Web.Extensions.dll "/reference:$core" "/reference:$forms" @iconFlag (Join-Path $PSScriptRoot 'Program.cs') (Join-Path $PSScriptRoot 'StateStore.cs')
if ($LASTEXITCODE -ne 0) { throw 'Falha ao compilar o Meandro.' }
Write-Output $executable
