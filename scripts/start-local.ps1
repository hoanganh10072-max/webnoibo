param([switch]$Build)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
Push-Location $root
try{
  docker compose --env-file .env -p kun-global -f ops/compose.dev.yaml up -d
  if($LASTEXITCODE -ne 0){throw 'Database start failed'}
  if($Build){& (Join-Path $PSScriptRoot 'stop-local.ps1');npm.cmd run build;if($LASTEXITCODE -ne 0){throw 'Build failed'}}
  $standalone=Join-Path $root 'web-frontend\.next\standalone\web-frontend'
  if(-not (Test-Path -LiteralPath (Join-Path $standalone 'server.js'))){throw 'Run npm run build first'}
  Copy-Item -LiteralPath (Join-Path $root 'web-frontend\.next\static') -Destination (Join-Path $standalone '.next') -Recurse -Force
  $public=Join-Path $root 'web-frontend\public'
  if(Test-Path -LiteralPath $public){Copy-Item -LiteralPath $public -Destination $standalone -Recurse -Force}
  $runtime=Join-Path $root '.runtime'
  New-Item -ItemType Directory -Path $runtime -Force | Out-Null
  $node=(Get-Command node).Source
  $records=@()
  foreach($service in @(@{name='api';port=4000},@{name='web';port=3000})){
    $existing=Get-NetTCPConnection -LocalPort $service.port -State Listen -ErrorAction SilentlyContinue
    if($existing){throw "Port $($service.port) already in use; stop the existing local server first"}
    $script=Join-Path $PSScriptRoot ('run-'+$service.name+'.mjs')
    $process=Start-Process -FilePath $node -ArgumentList @(('"'+$script+'"')) -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput (Join-Path $runtime ($service.name+'.log')) -RedirectStandardError (Join-Path $runtime ($service.name+'.error.log')) -PassThru
    $records+=@{name=$service.name;pid=$process.Id;script=$script}
  }
  $records|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $runtime 'local-processes.json') -Encoding utf8
  $ready=$false
  for($attempt=0;$attempt -lt 30;$attempt++){
    try{
      $api=Invoke-RestMethod 'http://127.0.0.1:4000/api/health' -TimeoutSec 2
      $web=Invoke-WebRequest 'http://127.0.0.1:3000/login' -UseBasicParsing -TimeoutSec 2
      if($api.service -eq 'kun-global-api' -and $web.StatusCode -eq 200){$ready=$true;break}
    }catch{}
    Start-Sleep -Milliseconds 300
  }
  if(-not $ready){throw 'App did not become ready. Inspect .runtime logs and run stop-local.ps1 before retrying.'}
  Write-Output 'Started KUN GLOBAL at http://localhost:3000; logs are in .runtime.'
}finally{Pop-Location}
