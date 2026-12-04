# 把本目录安装为 VS Code 扩展（无需打包 vsix，Windows / macOS / Linux 通用）
$ErrorActionPreference = "Stop"
$src = $PSScriptRoot
$pkg = Get-Content (Join-Path $src "package.json") -Raw | ConvertFrom-Json
$dst = Join-Path $HOME ".vscode/extensions/$($pkg.publisher).$($pkg.name)-$($pkg.version)"
if (Test-Path $dst) { Remove-Item -LiteralPath $dst -Recurse -Force }
New-Item -ItemType Directory -Force -Path $dst | Out-Null
# 只复制插件运行需要的文件，跳过 git 仓库元数据、安装包和脚本
Get-ChildItem -LiteralPath $src -Force | Where-Object {
    $_.Name -notin @('.git', '.gitignore', '.vscode', 'install.ps1', 'build-vsix.ps1') -and $_.Extension -ne '.vsix'
} | Copy-Item -Destination $dst -Recurse -Force
Write-Output "已安装到 $dst"
Write-Output "请在 VS Code 中执行：Ctrl+Shift+P → Developer: Reload Window"
