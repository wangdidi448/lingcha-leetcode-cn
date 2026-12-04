# 把本目录安装为 VS Code 扩展（无需打包 vsix，Windows / macOS / Linux 通用）
$ErrorActionPreference = "Stop"
$src = $PSScriptRoot
$pkg = Get-Content (Join-Path $src "package.json") -Raw | ConvertFrom-Json
$dst = Join-Path $HOME ".vscode/extensions/$($pkg.publisher).$($pkg.name)-$($pkg.version)"
if (Test-Path $dst) { Remove-Item -LiteralPath $dst -Recurse -Force }
New-Item -ItemType Directory -Force -Path $dst | Out-Null
Copy-Item -Path (Join-Path $src "*") -Destination $dst -Recurse -Force
Get-ChildItem -LiteralPath $dst -Filter *.vsix | Remove-Item -Force
Write-Output "已安装到 $dst"
Write-Output "请在 VS Code 中执行：Ctrl+Shift+P → Developer: Reload Window"
