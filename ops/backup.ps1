param([string]$Container='kun-global-postgres-1',[string]$DbUser='kun',[string]$Database='kun_global')
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
$destination=Join-Path $root ('backups\'+(Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $destination -Force | Out-Null
docker exec $Container pg_dump -U $DbUser -d $Database -Fc -f /tmp/kun-backup.dump
if($LASTEXITCODE -ne 0){throw 'pg_dump failed'}
docker cp "${Container}:/tmp/kun-backup.dump" (Join-Path $destination 'database.dump')
if($LASTEXITCODE -ne 0){throw 'docker cp failed'}
$documents=Join-Path $root 'web-backend\storage\documents'
if(Test-Path -LiteralPath $documents){Compress-Archive -Path (Join-Path $documents '*') -DestinationPath (Join-Path $destination 'documents.zip')}
$manifest=@{createdAt=(Get-Date).ToUniversalTime().ToString('o');database=$Database;files=@(Get-ChildItem -LiteralPath $destination -File | ForEach-Object {@{name=$_.Name;sha256=(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash}})}
$manifest | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $destination 'manifest.json') -Encoding utf8
Write-Output "Backup created: $destination"
