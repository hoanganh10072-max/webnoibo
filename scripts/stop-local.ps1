$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
$state=Join-Path $root '.runtime\local-processes.json'
if(Test-Path -LiteralPath $state){
  foreach($record in (Get-Content -LiteralPath $state -Raw|ConvertFrom-Json)){
    $process=Get-CimInstance Win32_Process -Filter ("ProcessId="+[int]$record.pid) -ErrorAction SilentlyContinue
    $expected=Join-Path $PSScriptRoot ('run-'+$record.name+'.mjs')
    if($process -and $record.script -eq $expected -and $process.CommandLine.Contains($expected)){Stop-Process -Id $record.pid}
  }
}
Write-Output 'Stopped recorded KUN GLOBAL local app processes. Database volume retained.'
