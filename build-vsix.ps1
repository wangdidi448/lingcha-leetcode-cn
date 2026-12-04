# 打包为 VSIX 并安装到 VS Code（无需 npm/vsce）
$ErrorActionPreference = "Stop"
$src = $PSScriptRoot
$pkg = Get-Content (Join-Path $src "package.json") -Raw | ConvertFrom-Json
$version = $pkg.version
$vsix = Join-Path $src "$($pkg.publisher)-$($pkg.name)-$version.vsix"

$stage = Join-Path ([IO.Path]::GetTempPath()) "lingcha-vsix-$PID"
if (Test-Path $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
New-Item -ItemType Directory -Force -Path (Join-Path $stage "extension") | Out-Null
Copy-Item -Path (Join-Path $src "*") -Destination (Join-Path $stage "extension") -Recurse -Force
Get-ChildItem -Path (Join-Path $stage "extension" "*.vsix") | Remove-Item -Force
Remove-Item -LiteralPath (Join-Path $stage "extension" ".gitignore") -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path $stage "extension" "install.ps1") -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path $stage "extension" "build-vsix.ps1") -Force -ErrorAction SilentlyContinue

$manifest = @"
<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="$($pkg.name)" Version="$version" Publisher="$($pkg.publisher)" />
    <DisplayName>$($pkg.displayName)</DisplayName>
    <Description xml:space="preserve">$($pkg.description)</Description>
    <Tags>leetcode,leetcode-cn</Tags>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="^1.80.0" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace" />
    </Properties>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code" />
  </Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Code.Readme" Path="extension/README.md" Addressable="true" />
  </Assets>
</PackageManifest>
"@
[IO.File]::WriteAllText((Join-Path $stage "extension.vsixmanifest"), $manifest, (New-Object System.Text.UTF8Encoding $false))

$contentTypes = @"
<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="json" ContentType="application/json" />
  <Default Extension="js" ContentType="application/javascript" />
  <Default Extension="md" ContentType="text/markdown" />
  <Default Extension="svg" ContentType="image/svg+xml" />
  <Default Extension="ps1" ContentType="application/octet-stream" />
  <Default Extension="vsixmanifest" ContentType="text/xml" />
</Types>
"@
[IO.File]::WriteAllText((Join-Path $stage "[Content_Types].xml"), $contentTypes, (New-Object System.Text.UTF8Encoding $false))

if (Test-Path $vsix) { Remove-Item -LiteralPath $vsix -Force }
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($stage, $vsix, [IO.Compression.CompressionLevel]::Optimal, $false)
Remove-Item -LiteralPath $stage -Recurse -Force
Write-Output "已打包：$vsix ($([math]::Round((Get-Item $vsix).Length/1KB)) KB)"

# 先清掉手工复制过的目录（避免重复），再通过 VS Code CLI 安装
$manual = Join-Path $env:USERPROFILE ".vscode\extensions\$($pkg.publisher).$($pkg.name)-$version"
if (Test-Path $manual) { Remove-Item -LiteralPath $manual -Recurse -Force }
code --install-extension $vsix
