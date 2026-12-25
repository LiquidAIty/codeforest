# Entity: Application Startup
# Relationship: Starts this portable installation against a locally chosen Git worktree.
[CmdletBinding()]
param([string]$Repository,[switch]$ConnectCoder,[switch]$NoOpen,[switch]$Check)
$ErrorActionPreference='Stop'
$node=(Get-Command node.exe -ErrorAction Stop).Source
$git=(Get-Command git.exe -ErrorAction Stop).Source
$version=[version]((& $node -p 'process.versions.node').Trim())
if($version -lt [version]'22.13.0'){throw 'Install Node.js 22.13 or later with node:sqlite.'}
& $node -e "require('node:sqlite')"
if($LASTEXITCODE){throw 'Node.js SQLite support is missing.'}
$native=Get-Command codebase-memory-mcp.exe -ErrorAction SilentlyContinue
if(-not $native){Write-Warning 'Install codebase-memory-mcp and enable its local graph UI for structural search. Git and authored Entity browsing still work.'}
if($Check){
  & $node --version
  & $git --version
  if($native){& $native.Source --version}
  & $node (Join-Path $PSScriptRoot 'app\server\check-install.mjs')
  if($LASTEXITCODE){throw 'CodeForest package verification failed.'}
  return
}
if(!$Repository){
  Add-Type -AssemblyName System.Windows.Forms
  $dialog=New-Object System.Windows.Forms.FolderBrowserDialog
  $dialog.Description='Choose a trusted local Git repository'
  $dialog.ShowNewFolderButton=$false
  try{
    if($dialog.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK){return}
    $Repository=$dialog.SelectedPath
  }finally{$dialog.Dispose()}
}
$path=(Resolve-Path -LiteralPath $Repository).Path
$selected=& $git -C $path rev-parse --show-toplevel
if($LASTEXITCODE -or !$selected){throw 'Select a folder inside an existing Git worktree.'}
$env:CODEFOREST_EXAMPLE=$selected
if($ConnectCoder){
  if(!(Get-Command codex -ErrorAction SilentlyContinue)){throw 'Install Codex CLI and sign in with your own account first.'}
  & $node (Join-Path $PSScriptRoot 'app\server\provider.mjs') register $selected (Split-Path -Leaf $selected) development
  if($LASTEXITCODE){throw 'Check the existing connection settings.'}
}
$url=& $node (Join-Path $PSScriptRoot 'app\server\launch.mjs') $selected
if($LASTEXITCODE -or !($url -match '^http://127\.0\.0\.1:5288/')){throw 'The workspace did not become ready.'}
Write-Output $url
if(!$NoOpen){Start-Process -FilePath $url}
