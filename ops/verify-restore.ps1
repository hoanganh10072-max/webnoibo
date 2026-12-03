param([Parameter(Mandatory=$true)][string]$BackupDirectory,[string]$Container='kun-global-postgres-1',[string]$DbUser='kun',[string]$SourceDatabase='kun_global')
$ErrorActionPreference='Stop'
$backupRoot=[IO.Path]::GetFullPath($BackupDirectory)
$manifest=Get-Content -LiteralPath (Join-Path $backupRoot 'manifest.json') -Raw | ConvertFrom-Json
foreach($file in $manifest.files){$target=[IO.Path]::GetFullPath((Join-Path $backupRoot $file.name));if(-not $target.StartsWith($backupRoot+[IO.Path]::DirectorySeparatorChar)){throw 'Unsafe manifest path'};if((Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -ne $file.sha256){throw 'Backup checksum failed'}}
$testDatabase='kun_restore_'+[guid]::NewGuid().ToString('N')
if($testDatabase -notmatch '^kun_restore_[a-f0-9]{32}$'){throw 'Invalid verification database name'}
docker exec $Container createdb -U $DbUser $testDatabase
if($LASTEXITCODE -ne 0){throw 'createdb failed'}
docker cp (Join-Path $backupRoot 'database.dump') "${Container}:/tmp/kun-restore-test.dump"
docker exec $Container pg_restore -U $DbUser -d $testDatabase --no-owner --no-privileges --exit-on-error /tmp/kun-restore-test.dump
if($LASTEXITCODE -ne 0){throw 'pg_restore failed; verification database retained for diagnosis'}
$sql="SELECT json_build_object('customers',(SELECT count(*) FROM customers),'cases',(SELECT count(*) FROM cases),'services',(SELECT count(*) FROM case_services),'tasks',(SELECT count(*) FROM tasks),'attachments',(SELECT count(*) FROM attachments),'payments',(SELECT count(*) FROM payments),'sum_payments',(SELECT coalesce(sum(amount),0) FROM payments),'audit',(SELECT count(*) FROM audit_logs))::text;"
$expected=docker exec $Container psql -U $DbUser -d $SourceDatabase -At -c $sql
$actual=docker exec $Container psql -U $DbUser -d $testDatabase -At -c $sql
if($expected -ne $actual){throw 'Restored totals differ. Ensure no writes occur between backup and verification.'}
$documentKeys=docker exec $Container psql -U $DbUser -d $testDatabase -At -c 'SELECT storage_key FROM attachments ORDER BY id;'
$restoredFiles=Join-Path (Split-Path $PSScriptRoot -Parent) ('.runtime\restore-files\'+$testDatabase)
if($documentKeys){
  New-Item -ItemType Directory -Path $restoredFiles -Force | Out-Null
  Expand-Archive -LiteralPath (Join-Path $backupRoot 'documents.zip') -DestinationPath $restoredFiles
  foreach($documentKey in $documentKeys){
    if($documentKey -notmatch '^[a-f0-9-]{36}$'){throw 'Invalid stored document key'}
    $original=Join-Path (Split-Path $PSScriptRoot -Parent) ('web-backend\storage\documents\'+$documentKey)
    $restored=Join-Path $restoredFiles $documentKey
    if((Get-FileHash -LiteralPath $original -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $restored -Algorithm SHA256).Hash){throw 'Restored document differs'}
  }
}
$report=@{result='PASS';verifiedAt=(Get-Date).ToUniversalTime().ToString('o');source=$SourceDatabase;restoredDatabase=$testDatabase;counts=($actual|ConvertFrom-Json);checksums='PASS';restoredDocumentHashes='PASS'}
$report | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $backupRoot 'restore-report.json') -Encoding utf8
docker exec $Container dropdb -U $DbUser $testDatabase
if($LASTEXITCODE -ne 0){throw 'Could not remove disposable verification database'}
Write-Output 'Backup/restore PASS: table counts, payment totals, audit trail and SHA256 checksums matched.'
