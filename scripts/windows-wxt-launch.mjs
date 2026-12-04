const HELPER_CLOSE_TIMEOUT_MS = 1000

/** Start a PowerShell helper and return its child process ID. */
export function launchWindowsHelper(executable, args, spawnProcess) {
  return new Promise((resolve, reject) => {
    const helper = spawnProcess(executable, args, {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    })
    let output = ""
    let errorOutput = ""
    let fallbackStarted = false
    let finished = false
    let closeTimer
    const finish = (code) => {
      if (finished) return
      finished = true
      clearTimeout(closeTimer)
      const pidRecord = output.match(/^\s*(\d+)\r?\n\s*$/)
      const childPid = Number(pidRecord?.[1]) || null
      const detail =
        errorOutput.trim() ||
        (code === 0
          ? "PowerShell did not return a complete child process ID"
          : `PowerShell exit code ${code}`)
      helper.stdout.destroy()
      helper.stderr.destroy()
      if (code === 0 && childPid) {
        resolve(childPid)
        return
      }
      reject(new Error(`启动隐藏 WXT 进程失败: ${detail}`))
    }
    helper.stdout.setEncoding("utf8")
    helper.stdout.on("data", (chunk) => {
      output += chunk
    })
    helper.stderr.setEncoding("utf8")
    helper.stderr.on("data", (chunk) => {
      errorOutput += chunk
    })
    helper.on("error", (error) => {
      if (executable === "pwsh" && error.code === "ENOENT") {
        fallbackStarted = true
        helper.stdout.destroy()
        helper.stderr.destroy()
        launchWindowsHelper("powershell", args, spawnProcess).then(
          resolve,
          reject,
        )
      } else {
        helper.stdout.destroy()
        helper.stderr.destroy()
        reject(new Error(`启动隐藏 WXT helper 失败: ${error.message}`))
      }
    })
    helper.on("exit", (code) => {
      if (fallbackStarted || finished) return
      closeTimer = setTimeout(() => finish(code), HELPER_CLOSE_TIMEOUT_MS)
    })
    helper.on("close", (code) => {
      if (fallbackStarted) {
        helper.stdout.destroy()
        helper.stderr.destroy()
        return
      }
      finish(code)
    })
    helper.unref()
  })
}
