param(
  [ValidateSet("smoke", "mock_30m", "mock_45m", "mock_50m", "real_cloud_small", "full_suite")]
  [string]$Mode = "full_suite"
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
New-Item -ItemType Directory -Force -Path "load-tests\results" | Out-Null

function Invoke-IsolatedLoadRun {
  param(
    [string]$ProfileName,
    [bool]$UseMockLlm,
    [int]$QuestionsPerSession = 4,
    [int]$ClusterWorkers = 1,
    [int]$UserPoolSize = 2500
  )

  Write-Host "`n============================================================"
  Write-Host " Running Profile: $ProfileName (MockLLM=$UseMockLlm, Workers=$ClusterWorkers)"
  Write-Host "============================================================"

  $pyProc = $null
  $pyStandbyProc = $null
  $nodeProc = $null
  $samplerProc = $null
  $prefix = "load-tests/results/telemetry_$ProfileName"
  $k6Prefix = "load-tests/results/k6_$ProfileName"

  try {
    $pythonTargetUrl = "http://127.0.0.1:8060"
    $pythonStandbyUrl = "http://127.0.0.1:8061"

    if ($UseMockLlm) {
      $pythonTargetUrl = "http://127.0.0.1:8062"
      $pythonStandbyUrl = "http://127.0.0.1:8063"
      $env:PYTHON_AI_WORKERS = "1"
      $env:CLOUD_LLM_CONCURRENCY = "250"
      $env:SKILLNOX_MOCK_LLM = "1"
      $env:SKILLNOX_MOCK_MIN_MS = "180"
      $env:SKILLNOX_MOCK_MAX_MS = "420"

      $env:PYTHON_AI_PORT = "8062"
      $pyProc = Start-Process -FilePath "python" -ArgumentList "services/api_service.py" -WorkingDirectory "$Root\python-ai" -PassThru -WindowStyle Hidden
      $env:PYTHON_AI_PORT = "8063"
      $pyStandbyProc = Start-Process -FilePath "python" -ArgumentList "services/api_service.py" -WorkingDirectory "$Root\python-ai" -PassThru -WindowStyle Hidden

      foreach ($port in @(8062, 8063)) {
        for ($i = 0; $i -lt 30; $i++) {
          Start-Sleep -Seconds 1
          try {
            $h = Invoke-RestMethod -Uri "http://127.0.0.1:$port/health" -TimeoutSec 2
            if ($h.status -eq "healthy") { break }
          } catch {}
        }
      }
      Write-Host "[Init] Isolated Mock FastAPI pair ready on :8062 (PID $($pyProc.Id)) & :8063 (PID $($pyStandbyProc.Id))"
    } else {
      Remove-Item Env:\SKILLNOX_MOCK_LLM -ErrorAction SilentlyContinue
    }

    # Start isolated Node test server/cluster on :5071 (never touches live :5070 cluster; instance 99 skips background job scanner)
    $env:NODE_ENV = "production"
    $env:NODE_APP_INSTANCE = "99"
    $env:PORT = "5071"
    $env:CLUSTER_WORKERS = "$ClusterWorkers"
    $env:DB_POOL_MAX = if ($ClusterWorkers -gt 1) { "28" } else { "36" }
    $env:EVAL_QUEUE_CONCURRENCY = if ($UseMockLlm) { if ($ClusterWorkers -gt 1) { "16" } else { "32" } } else { "8" }
    $env:AUTH_BCRYPT_WORKERS = "2"
    $env:PYTHON_AI_SERVICE_URL = $pythonTargetUrl
    $env:PYTHON_AI_STANDBY_URL = $pythonStandbyUrl
    $env:LOADTEST_RELAX_IP_RATELIMIT = "1"
    $env:REDIS_KEY_PREFIX = "skillnoxai_lt:"

    if ($ClusterWorkers -gt 1) {
      $nodeProc = Start-Process -FilePath "node" -ArgumentList "--env-file=.env", "load-tests/isolated-cluster.cjs" -WorkingDirectory $Root -PassThru -WindowStyle Hidden
    } else {
      $nodeProc = Start-Process -FilePath "node" -ArgumentList "--env-file=.env", "dist/index.cjs" -WorkingDirectory $Root -PassThru -WindowStyle Hidden
    }

    for ($i = 0; $i -lt 25; $i++) {
      Start-Sleep -Seconds 1
      try {
        $nh = Invoke-RestMethod -Uri "http://127.0.0.1:5071/api/health" -TimeoutSec 2
        if ($nh.status -eq "healthy") { break }
      } catch {}
    }
    Write-Host "[Init] Isolated Node server ($ClusterWorkers workers) ready on :5071 (PID $($nodeProc.Id))"

    # Start background telemetry sampler
    $env:LOADTEST_NODE_URL = "http://127.0.0.1:5071"
    $env:LOADTEST_PYTHON_URL = $pythonTargetUrl
    $env:LOADTEST_PYTHON_STANDBY_URL = if ($pythonStandbyUrl -ne $pythonTargetUrl) { $pythonStandbyUrl } else { "" }
    $samplerProc = Start-Process -FilePath "cmd.exe" -ArgumentList "/c", "npx tsx --env-file=.env load-tests/telemetry-sampler.ts $prefix" -WorkingDirectory $Root -PassThru -WindowStyle Hidden

    # Run k6
    k6 run `
      --env BASE_URL="http://127.0.0.1:5071" `
      --env PROFILE="$ProfileName" `
      --env QUESTIONS_PER_SESSION="$QuestionsPerSession" `
      --env USER_POOL_SIZE="$UserPoolSize" `
      --env SUMMARY_PREFIX="$k6Prefix" `
      load-tests/k6-interview-full-flow.js

  } finally {
    # Signal sampler to write summary JSON cleanly
    Set-Content -Path "$prefix.stop" -Value "stop" -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 5
    if ($samplerProc -and !$samplerProc.HasExited) { Stop-Process -Id $samplerProc.Id -Force -ErrorAction SilentlyContinue }
    if ($nodeProc -and !$nodeProc.HasExited) {
      cmd /c "taskkill /PID $($nodeProc.Id) /T /F >nul 2>&1"
    }
    if ($pyProc -and !$pyProc.HasExited) { Stop-Process -Id $pyProc.Id -Force -ErrorAction SilentlyContinue }
    if ($pyStandbyProc -and !$pyStandbyProc.HasExited) { Stop-Process -Id $pyStandbyProc.Id -Force -ErrorAction SilentlyContinue }
    Remove-Item Env:\SKILLNOX_MOCK_LLM -ErrorAction SilentlyContinue
    Remove-Item Env:\LOADTEST_RELAX_IP_RATELIMIT -ErrorAction SilentlyContinue
    Remove-Item Env:\CLUSTER_WORKERS -ErrorAction SilentlyContinue
  }
}

$seedCount = if ($Mode -eq "mock_45m" -or $Mode -eq "mock_50m" -or $Mode -eq "full_suite") { 5000 } else { 2500 }
Write-Host "[1/4] Seeding $seedCount isolated @loadtest.skillnox.local accounts..."
npx tsx --env-file=.env load-tests/seed-and-cleanup.ts seed $seedCount

try {
  if ($Mode -eq "smoke") {
    Invoke-IsolatedLoadRun -ProfileName "smoke" -UseMockLlm $true -QuestionsPerSession 3 -ClusterWorkers 4 -UserPoolSize $seedCount
  } elseif ($Mode -eq "mock_30m") {
    Invoke-IsolatedLoadRun -ProfileName "mock_30m" -UseMockLlm $true -QuestionsPerSession 4 -ClusterWorkers 4 -UserPoolSize $seedCount
  } elseif ($Mode -eq "mock_45m") {
    Invoke-IsolatedLoadRun -ProfileName "mock_45m" -UseMockLlm $true -QuestionsPerSession 4 -ClusterWorkers 4 -UserPoolSize $seedCount
  } elseif ($Mode -eq "mock_50m") {
    Invoke-IsolatedLoadRun -ProfileName "mock_50m" -UseMockLlm $true -QuestionsPerSession 4 -ClusterWorkers 4 -UserPoolSize $seedCount
  } elseif ($Mode -eq "real_cloud_small") {
    Invoke-IsolatedLoadRun -ProfileName "real_cloud_small" -UseMockLlm $false -QuestionsPerSession 3 -ClusterWorkers 1 -UserPoolSize $seedCount
  } else {
    Invoke-IsolatedLoadRun -ProfileName "real_cloud_small" -UseMockLlm $false -QuestionsPerSession 3 -ClusterWorkers 1 -UserPoolSize $seedCount
    Invoke-IsolatedLoadRun -ProfileName "mock_50m" -UseMockLlm $true -QuestionsPerSession 4 -ClusterWorkers 4 -UserPoolSize $seedCount
  }
} finally {
  Write-Host "`n[4/4] Cleaning up synthetic @loadtest.skillnox.local database rows & Redis keys..."
  npx tsx --env-file=.env load-tests/seed-and-cleanup.ts cleanup
  docker exec skillnoxai-redis redis-cli EVAL "local k=redis.call('keys','skillnoxai_lt:*'); for i=1,#k,100 do redis.call('del',unpack(k,i,math.min(i+99,#k))) end; return #k" 0 | Out-Null
}

Write-Host "`nAll load-test profiles and database cleanup completed!"
