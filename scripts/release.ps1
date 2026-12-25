[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$Version,
  [switch]$DryRun,
  [switch]$LocalOnly
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$repo = 'Zaltana86/Codex-Desktop-Usage-Monitor-Windows'
$tag = "v$Version"
$files = @('VERSION','package.json','package-lock.json','assets/usage-constants.js','scripts/usage-client.mjs','description.md','CHANGELOG.md')

function Invoke-ReleaseGit {
  $result = & git @args
  if ($LASTEXITCODE -ne 0) { throw "Git command failed: $($args[0])" }
  return $result
}

Push-Location -LiteralPath $root
try {
  if ((Invoke-ReleaseGit branch --show-current) -cne 'main') { throw '请在 main 分支发版。' }
  $head = Invoke-ReleaseGit rev-parse HEAD
  $destinations = @(Invoke-ReleaseGit remote get-url --push --all origin)
  if ($destinations.Count -ne 1 -or $destinations[0] -notin @("https://github.com/$repo.git", "https://github.com/$repo", "git@github.com:$repo.git")) {
    throw 'origin 推送地址与发布仓库不一致。'
  }
  $dirty = @(Invoke-ReleaseGit status --porcelain=v1 --untracked-files=all | Where-Object { $_ -notmatch '^ M description\.md$' })
  if ($dirty.Count) { throw '请先提交功能改动，只保留未暂存的 description.md。' }
  node ./scripts/release-version.mjs preview $tag
  if ($LASTEXITCODE) { throw '发布内容校验失败。' }
  if (Invoke-ReleaseGit tag --list $tag) { throw "$tag 已存在，不能覆盖。" }
  $refs = @(Invoke-ReleaseGit ls-remote $destinations[0] refs/heads/main "refs/tags/$tag")
  if ($refs.Count -ne 1 -or $refs[0] -notmatch '^([0-9a-f]{40})\s+refs/heads/main$') { throw '远端标签已存在或 main 无法核实。' }
  Invoke-ReleaseGit merge-base --is-ancestor $Matches[1] $head
  if ($DryRun) { Write-Host "检查通过，未修改文件、提交或发布 $tag。"; return }

  node ./scripts/release-version.mjs prepare $tag
  if ($LASTEXITCODE) { throw '同步版本失败。' }
  node ./scripts/release-version.mjs check $tag
  if ($LASTEXITCODE) { throw '同步后版本不一致。' }
  $snapshot = @{}
  foreach ($file in $files) { $snapshot[$file] = (Get-FileHash -LiteralPath $file).Hash }
  & (Join-Path $root 'tests\run-tests.ps1')
  if ($LASTEXITCODE) { throw '验证失败，保留本地改动，不提交或推送。' }
  if ((Invoke-ReleaseGit rev-parse HEAD) -ne $head -or (Invoke-ReleaseGit branch --show-current) -cne 'main') { throw '分支或 HEAD 已改变。' }
  if ((Invoke-ReleaseGit diff --cached --name-only) -or
      (Invoke-ReleaseGit diff --name-only | Where-Object { $_ -notin $files }) -or
      (Invoke-ReleaseGit ls-files --others --exclude-standard)) { throw '测试期间出现其他改动，已停止发版。' }
  foreach ($file in $files) {
    if ((Get-FileHash -LiteralPath $file).Hash -ne $snapshot[$file]) { throw "测试期间文件已修改 $file" }
  }
  Invoke-ReleaseGit add -- @files
  Invoke-ReleaseGit diff --cached --check
  $tree = Invoke-ReleaseGit write-tree
  Invoke-ReleaseGit commit -m "release: Codex Token Monitor $tag"
  $commit = Invoke-ReleaseGit rev-parse HEAD
  if ((Invoke-ReleaseGit rev-parse 'HEAD^{tree}') -ne $tree -or (Invoke-ReleaseGit rev-parse 'HEAD^') -ne $head) { throw '发布提交与验证内容不一致。' }
  Invoke-ReleaseGit tag -a $tag $commit -m "Codex Token Monitor $tag"
  if ((Invoke-ReleaseGit rev-parse --verify "refs/tags/$tag^{commit}") -ne $commit) { throw '标签目标错误。' }
  if ($LocalOnly) { Write-Host "本地已创建 $tag，尚未推送。"; return }

  Invoke-ReleaseGit push --atomic origin "${commit}:refs/heads/main" "refs/tags/$tag"
  $pushed = @(Invoke-ReleaseGit ls-remote origin refs/heads/main "refs/tags/$tag^{}")
  if ($pushed.Count -ne 2 -or ($pushed | Where-Object { $_ -notmatch "^$commit\s" })) { throw '请核对远端提交与标签。' }
  Write-Host "已推送 $tag，构建及发布进度见 https://github.com/$repo/actions/workflows/release.yml"
} finally {
  Pop-Location
}
