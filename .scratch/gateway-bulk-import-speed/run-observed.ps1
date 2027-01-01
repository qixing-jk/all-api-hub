param([string]$Worktree, [int]$Sites, [int]$Grouped, [switch]$Interactions, [string]$Grep='.', [int]$InputCount=1782)
$node = (Get-Command node).Source
$started = Get-Date
$env:AAH_RESOURCE_SCHEDULING='off'
$env:S0_N=[string]$InputCount; $env:S0_SITES=[string]$Sites; $env:S0_GROUP=[string]$Grouped; $env:S0_PREVIEW_ONLY='1'; $env:S0_EXERCISE='1'
$log = Join-Path $env:TEMP ('s0-' + [guid]::NewGuid().ToString('N') + '.log')
$err = $log + '.err'
$feature = '.scratch/gateway-bulk-import-speed'
$spec = if ($Interactions) { 'interaction-flow.spec.js' } else { 'preview-flow.spec.js' }
$dir = Join-Path $Worktree "$feature/artifacts/run-$($started.ToString('yyyyMMdd-HHmmss-fff'))"
$env:DEBUG='pw:browser'
$p = Start-Process -FilePath $node -ArgumentList @('node_modules/@playwright/test/cli.js','test','-c',"$feature/config.ts","$feature/$spec",'--reporter=line','--output',$dir,'--grep',$Grep) -WorkingDirectory $Worktree -PassThru -WindowStyle Hidden -RedirectStandardOutput $log -RedirectStandardError $err
$seen = @{}
while ($p -and -not $p.HasExited) {
  try {
    Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object { $_.CommandLine -match 'all-api-hub-e2e-' -and $_.CommandLine -match '--user-data-dir=' -and $_.CommandLine -match [regex]::Escape((Split-Path $Worktree -Leaf)) -and $_.CommandLine -notmatch '--type=' } | ForEach-Object {
      $id = [string]$_.ProcessId
      $profileMatch = [regex]::Match($_.CommandLine, '--user-data-dir=([^ ]+)')
      $seen[$id] = [pscustomobject]@{ pid=$_.ProcessId; createdAt=$_.CreationDate; profile=$profileMatch.Groups[1].Value; remoteDebuggingPipe=($_.CommandLine -match '--remote-debugging-pipe'); observedAt=(Get-Date).ToString('o') }
    }
  } catch {}
  Start-Sleep -Milliseconds 700
  $p.Refresh()
}
New-Item -ItemType Directory -Path $dir -Force | Out-Null
Get-Content $log | Set-Content "$dir/runner.log"
Get-Content $err | Set-Content "$dir/browser.log"
$launchIds = @(Select-String -Path $err -Pattern '<launched> pid=(\d+)' | ForEach-Object { [int]$_.Matches[0].Groups[1].Value })
$live = @(Get-Process -Name chrome -ErrorAction SilentlyContinue | Where-Object { $_.Id -in $launchIds } | Select-Object -ExpandProperty Id)
$ports = @(Get-NetTCPConnection -State Listen -ErrorAction Stop | Where-Object { $_.OwningProcess -in $launchIds } | Select-Object LocalPort,OwningProcess)
$record = [pscustomobject]@{ worktree=$Worktree; spec=$spec; processStart=$started.ToString('o'); runnerPid=$p.Id; browserProcesses=@($seen.Values | Where-Object { $_.pid -in $launchIds }); launched=$launchIds; live=$live; listeners=$ports; exitCode=$p.ExitCode; output=$dir }
$record | ConvertTo-Json -Depth 5 | Set-Content "$dir/processes.json"
Get-Content "$dir/runner.log" -Tail 24
Get-Content "$dir/processes.json"
Remove-Item $log,$err -ErrorAction SilentlyContinue
if ($live.Count -or $ports.Count -or !$launchIds.Count -or $record.browserProcesses.Count -ne $launchIds.Count) { exit 2 }
exit $p.ExitCode


