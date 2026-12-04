param(
  [Parameter(Mandatory=$true)][string]$ConfigJson
)

$cfg = $ConfigJson | ConvertFrom-Json

$cmdLine = ""
if ($cfg.commandLine) {
  $cmdLine = $cfg.commandLine
} elseif ($cfg.browserPath) {
  $escapedArgs = $cfg.args | ForEach-Object {
    if ($_ -match '[\s"]') {
      '"' + ($_ -replace '"', '\"') + '"'
    } else {
      $_
    }
  }
  $cmdLine = "`"$($cfg.browserPath)`" " + ($escapedArgs -join ' ')
} elseif ($cfg.command) {
  $escapedArgs = $cfg.args | ForEach-Object {
    if ($_ -match '[\s"]') {
      '"' + ($_ -replace '"', '\"') + '"'
    } else {
      $_
    }
  }
  $inner = "`"$($cfg.command)`" " + ($escapedArgs -join ' ')
  $envPrefix = ""
  if ($cfg.env) {
    $cfg.env.psobject.properties | ForEach-Object {
      $envPrefix += "set $($_.Name)=$($_.Value)&& "
    }
  }
  if ($cfg.stdoutFile) {
    $cmdLine = "cmd.exe /c `"$envPrefix$inner > `"$($cfg.stdoutFile)`" 2>&1`""
  } else {
    $cmdLine = if ($envPrefix) { "cmd.exe /c `"$envPrefix$inner`"" } else { $inner }
  }
}

$argsMap = @{ CommandLine = $cmdLine }
if ($cfg.cwd) {
  $argsMap.CurrentDirectory = $cfg.cwd
}
if ($cfg.hidden) {
  $escapedArgs = $cfg.args | ForEach-Object {
    if ($_ -match '[\s"]') {
      '"' + ($_ -replace '"', '\"') + '"'
    } else {
      $_
    }
  }
  $environment = @{}
  if ($cfg.env) {
    $cfg.env.psobject.properties | ForEach-Object {
      $name = $_.Name
      $environment[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
      [Environment]::SetEnvironmentVariable($name, [string]$_.Value, 'Process')
    }
  }
  try {
    $stderrFile = $cfg.stderrFile
    if (-not $stderrFile) { $stderrFile = "$($cfg.stdoutFile).stderr" }
    $process = Start-Process `
      -FilePath $cfg.command `
      -ArgumentList ($escapedArgs -join ' ') `
      -WorkingDirectory $cfg.cwd `
      -WindowStyle Hidden `
      -RedirectStandardOutput $cfg.stdoutFile `
      -RedirectStandardError $stderrFile `
      -PassThru `
      -ErrorAction Stop
    if (-not $process -or -not $process.Id) {
      throw "Start-Process did not return a child process ID."
    }
    Write-Output $process.Id
  } catch {
    [Console]::Error.WriteLine($_.ToString())
    exit 1
  } finally {
    foreach ($name in $environment.Keys) {
      [Environment]::SetEnvironmentVariable($name, $environment[$name], 'Process')
    }
  }
  exit 0
} else {
  $result = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments $argsMap
}
if ($result.ReturnValue -ne 0) {
  Write-Error "Win32_Process.Create failed with code: $($result.ReturnValue)"
  exit $result.ReturnValue
}
Write-Output $result.ProcessId
