# 用 GitHub REST API 复现本地 commit（git 传输被墙，API 走系统代理可通）
$ErrorActionPreference = 'Stop'
$repo = 'E:\AI\DSH\codexwp'
Push-Location $repo
$owner = 'sigmababy523'; $name = 'codex-wallpaper-engine'

$line = (Get-Content "$env:USERPROFILE\.git-credentials" | Select-Object -First 1)
$sec = ($line -split '@')[0] -replace '^https://',''
$b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($sec))
$H = @{ Authorization = "Basic $b64"; 'User-Agent' = 'cwpe'; Accept = 'application/vnd.github+json' }
$api = "https://api.github.com/repos/$owner/$name"

function Api($method, $path, $body) {
  $args2 = @{ Uri = "$api$path"; Method = $method; Headers = $H; TimeoutSec = 40; UseBasicParsing = $true }
  if ($body) { $args2.Body = ([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json $body -Depth 8 -Compress))); $args2.ContentType = 'application/json' }
  (Invoke-WebRequest @args2).Content | ConvertFrom-Json
}

$head = git rev-parse HEAD; $parent = git rev-parse 'HEAD^'; $tree = git rev-parse 'HEAD^{tree}'
$log = git cat-file -p $head
$authorLine = ($log | Select-String '^author ').Line -replace '^author ',''
$committerLine = ($log | Select-String '^committer ').Line -replace '^committer ',''
$msg = ((git log -1 --pretty=%B $head) -join "`n").TrimEnd()
Write-Host "local head=$head parent=$parent tree=$tree"
Write-Host "author=$authorLine"

function WhoIs([string]$s) {
  # 形如 "Name <mail> 1700000000 +0800"
  if ($s -match '^(.*) <(.*)> (\d+) ([+-]\d{4})$') {
    $off = $Matches[4]; $sign = if ($off[0] -eq '-') { -1 } else { 1 }
    $ts = [TimeSpan]::FromMinutes($sign * ([int]$off.Substring(1, 2) * 60 + [int]$off.Substring(3, 2)))
    $d = [DateTimeOffset]::FromUnixTimeSeconds([int64]$Matches[3]).ToOffset($ts)
    return @{ name = $Matches[1]; email = $Matches[2]; date = $d.ToString('yyyy-MM-ddTHH:mm:sszzz') }
  }
  throw "解不出身份: $s"
}
$who = WhoIs $authorLine; $whoC = WhoIs $committerLine

# 1) 远端 main 当前 sha 校验：允许远端已含等价提交（上一次走 API 建 commit，sha 必然与本地不同）
$ref = Api 'Get' '/git/ref/heads/main' $null
Write-Host "remote main=$($ref.object.sha)"
$baseSha = $ref.object.sha
$remoteCommit = Api 'Get' "/git/commits/$baseSha" $null
if ($baseSha -ne $parent) {
  Write-Host "远端 main 不是本地 parent（$parent），改用远端 sha 作 parent，tree 一致性照旧校验"
}

# 2) 变更文件 -> blob（文件名从提交本身算，别写死：加文件/删文件都不用手改）
$changed = @(git diff --name-only "$parent" "$head")
$existsNow = @(git ls-tree -r --name-only HEAD)
$files = @($changed | Where-Object { $existsNow -contains $_ })
$tmp = Join-Path $env:TEMP 'cwpe-blob.bin'
$entries = @()
foreach ($f in $files) {
  # 取提交里的内容（不是工作区文件：autocrlf 会改字节）
  & cmd /c "git cat-file blob HEAD:$f > `"$tmp`""
  $bytes = [IO.File]::ReadAllBytes($tmp)
  $sha = (git rev-parse "HEAD:$f").Trim()
  $blob = Api 'Post' '/git/blobs' @{ content = [Convert]::ToBase64String($bytes); encoding = 'base64' }
  if ($blob.sha -ne $sha) { throw "blob sha 不一致: $f local=$sha remote=$($blob.sha)" }
  Write-Host "blob $f = $($blob.sha) ($($bytes.Length)B)"
  $entries += @{ path = $f; mode = '100644'; type = 'blob'; sha = $blob.sha }
}
Remove-Item $tmp -Force -ErrorAction SilentlyContinue

# 3) tree（base 用远端 main 的 tree：本地 parent 与远端可能只是 sha 不同、内容相同）
$baseTree = $remoteCommit.tree.sha
$newTree = Api 'Post' '/git/trees' @{ base_tree = $baseTree; tree = $entries }
Write-Host "tree local=$tree remote=$($newTree.sha)"
if ($newTree.sha -ne $tree) { throw "tree 不一致，停止" }

# 4) commit
$c = Api 'Post' '/git/commits' @{
  message = $msg.TrimEnd()
  tree = $newTree.sha
  parents = @($baseSha)
  author = @{ name = $who.name; email = $who.email; date = $who.date }
  committer = @{ name = $whoC.name; email = $whoC.email; date = $whoC.date }
}
Write-Host "commit local=$head remote=$($c.sha)"
if ($c.sha -ne $head) { Write-Host "!! commit sha 不同（时间/身份细节），仍继续更新 ref" }

# 5) 更新 ref
$upd = Api 'Patch' '/git/refs/heads/main' @{ sha = $c.sha; force = $false }
Write-Host "ref main -> $($upd.object.sha)"
Pop-Location