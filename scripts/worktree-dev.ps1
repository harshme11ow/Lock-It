param(
    [ValidateSet('Setup', 'Web', 'Desktop', 'E2E', 'Config')]
    [string]$Action = 'Web'
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$current = (Get-Location).ProviderPath
if ($current -ne $root) { throw "Run this script from its worktree root: $root" }

$lanes = @{
    'workstream/ai-accountability' = @{ Name = 'ai'; Dev = 1431; E2E = 4181 }
    'workstream/harshypi-sync'     = @{ Name = 'sync'; Dev = 1432; E2E = 4182 }
    'workstream/analytics-ux'     = @{ Name = 'analytics'; Dev = 1433; E2E = 4183 }
    'integration/multi-agent'    = @{ Name = 'integration'; Dev = 1434; E2E = 4184 }
}
$branch = git branch --show-current
if (!$branch -or !$lanes.ContainsKey($branch)) { throw 'Use a registered Lock It workstream branch.' }
$lane = $lanes[$branch]
$id = 'com.lockit.accountability.dev.' + $lane.Name
Write-Output "$branch · Web $($lane.Dev) · Playwright $($lane.E2E) · Windows $id"

if ($Action -in @('Desktop', 'Config')) {
    $local = Join-Path $root '.lock-it-tools'
    $null = New-Item -ItemType Directory -Force -Path $local
    $config = Join-Path $local 'worktree-tauri.json'
    @{
        identifier = $id
        productName = "Lock It Dev $($lane.Name)"
        build = @{
            devUrl = "http://127.0.0.1:$($lane.Dev)"
            beforeDevCommand = "npm run dev -- --port $($lane.Dev)"
        }
        app = @{ windows = @(@{
            label = 'main'; title = "Lock It Dev · $($lane.Name)"
            width = 1200; height = 820; minWidth = 420; minHeight = 560
        }) }
    } | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $config -Encoding utf8
    if ($Action -eq 'Config') { Get-Content -LiteralPath $config; return }
}

# The marker disables real backend clients during interactive development.
# Browser fixtures use the normal client with mocked desktop commands.
$priorMarker = $env:VITE_LOCK_IT_WORKTREE
$priorPort = $env:LOCK_IT_E2E_PORT
try {
    switch ($Action) {
        'Setup' { npm.cmd ci }
        'Web' {
            $env:VITE_LOCK_IT_WORKTREE = '1'
            npm.cmd run dev -- --port $lane.Dev
        }
        'Desktop' {
            $env:VITE_LOCK_IT_WORKTREE = '1'
            npm.cmd run tauri dev -- --config $config
        }
        'E2E' {
            if ((Test-Path Env:VITE_SUPABASE_URL) -or (Test-Path Env:VITE_SUPABASE_PUBLISHABLE_KEY)) {
                throw 'Clear Supabase build credentials before running browser fixtures.'
            }
            $localEnvironment = Get-ChildItem -LiteralPath $root -Force -File -Filter '.env*' | Where-Object Name -ne '.env.example'
            if ($localEnvironment) { throw 'Use a worktree without local service environment files for browser fixtures.' }
            $env:VITE_LOCK_IT_WORKTREE = $null
            $env:LOCK_IT_E2E_PORT = [string]$lane.E2E
            npm.cmd run test:e2e -- --workers=2
        }
    }
} finally {
    $env:VITE_LOCK_IT_WORKTREE = $priorMarker
    $env:LOCK_IT_E2E_PORT = $priorPort
}
