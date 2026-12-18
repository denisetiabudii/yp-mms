# Memasang, melihat, atau menghapus jadwal backup otomatis di Task Scheduler Windows (gratis).
#   pwsh scripts/backup/jadwal-windows.ps1 -Aksi pasang [-JamSekali 6]
#   pwsh scripts/backup/jadwal-windows.ps1 -Aksi status
#   pwsh scripts/backup/jadwal-windows.ps1 -Aksi hapus
# Tugas hanya berjalan saat Anda masuk ke Windows (tanpa menyimpan kata sandi). Bila komputer mati pada jamnya, tugas dijalankan begitu menyala.
param(
  [ValidateSet("pasang", "status", "hapus")][string]$Aksi = "status",
  [ValidateRange(1, 24)][int]$JamSekali = 6,
  [string]$NamaTugas = "YP-MMS-Backup",
  [switch]$Uji
)

$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$skrip = Join-Path $PSScriptRoot "jalankan-backup.ps1"

switch ($Aksi) {
  "pasang" {
    if (-not $Uji -and -not (Test-Path (Join-Path $repo ".env.backup"))) {
      Write-Host "Belum ada .env.backup. Isi dulu alamat database dan kata sandi enkripsi (lihat docs/PANDUAN_ALAT_BACKUP.md), lalu jalankan 'npm run backup' sekali dengan tangan." -ForegroundColor Yellow
      exit 1
    }
    $shell = (Get-Command pwsh -ErrorAction SilentlyContinue)?.Source
    if (-not $shell) { $shell = (Get-Command powershell).Source }
    $aksiTugas = New-ScheduledTaskAction -Execute $shell -Argument ('-NoProfile -ExecutionPolicy Bypass -File "{0}"' -f $skrip) -WorkingDirectory $repo
    $mulai = (Get-Date).Date.AddHours((Get-Date).Hour + 1)
    $pemicu = New-ScheduledTaskTrigger -Once -At $mulai -RepetitionInterval (New-TimeSpan -Hours $JamSekali)
    $setelan = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1) -MultipleInstances IgnoreNew
    $pelaku = New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
    Register-ScheduledTask -TaskName $NamaTugas -Action $aksiTugas -Trigger $pemicu -Settings $setelan -Principal $pelaku -Description "Backup database YP-MMS terenkripsi dengan uji pulih (gratis)" -Force | Out-Null
    Write-Host "Terpasang: '$NamaTugas', tiap $JamSekali jam, mulai $mulai." -ForegroundColor Green
  }
  "hapus" {
    if (Get-ScheduledTask -TaskName $NamaTugas -ErrorAction SilentlyContinue) {
      Unregister-ScheduledTask -TaskName $NamaTugas -Confirm:$false
      Write-Host "Jadwal '$NamaTugas' dihapus." -ForegroundColor Green
    } else { Write-Host "Tidak ada jadwal '$NamaTugas'." }
  }
  "status" {
    $t = Get-ScheduledTask -TaskName $NamaTugas -ErrorAction SilentlyContinue
    if (-not $t) { Write-Host "Belum ada jadwal '$NamaTugas'. Pasang dengan: -Aksi pasang"; exit 0 }
    $i = Get-ScheduledTaskInfo -TaskName $NamaTugas
    Write-Host ("Status: {0}; terakhir jalan: {1} (hasil {2}); berikutnya: {3}" -f $t.State, $i.LastRunTime, $i.LastTaskResult, $i.NextRunTime)
  }
}
