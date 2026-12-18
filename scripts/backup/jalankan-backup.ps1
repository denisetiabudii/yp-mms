# Menjalankan satu putaran backup untuk jadwal otomatis (Task Scheduler Windows). Gratis, tanpa layanan luar.
# Hasil: log di <folder backup>\log, dan berkas PERINGATAN-BACKUP.txt bila gagal atau ditahan di karantina (dihapus saat berhasil).
param([switch]$TanpaBalon)

$ErrorActionPreference = "Continue"
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $repo

# Folder backup sama dengan alat: BACKUP_DIR dari lingkungan atau .env.backup, bawaan <profil>\yp-mms-backup.
$dir = $env:BACKUP_DIR
if (-not $dir -and (Test-Path ".env.backup")) {
  $line = Select-String -Path ".env.backup" -Pattern '^\s*BACKUP_DIR\s*=\s*(.+?)\s*$' | Select-Object -First 1
  if ($line) { $dir = $line.Matches[0].Groups[1].Value.Trim('"', "'") }
}
if (-not $dir) { $dir = Join-Path $env:USERPROFILE "yp-mms-backup" }
New-Item -ItemType Directory -Force -Path (Join-Path $dir "log") | Out-Null
$log = Join-Path $dir ("log\backup-" + (Get-Date -Format "yyyyMMdd-HHmmss") + ".log")
$warn = Join-Path $dir "PERINGATAN-BACKUP.txt"

function Tulis($t) { ("[{0}] {1}" -f (Get-Date -Format "HH:mm:ss"), $t) | Tee-Object -FilePath $log -Append }

function Beri-Peringatan($pesan) {
  Set-Content -Path $warn -Value ("{0}`r`n{1}`r`nLog: {2}" -f (Get-Date -Format "yyyy-MM-dd HH:mm"), $pesan, $log)
  Tulis "PERINGATAN: $pesan"
  if (-not $TanpaBalon) {
    try {
      Add-Type -AssemblyName System.Windows.Forms
      $n = New-Object System.Windows.Forms.NotifyIcon
      $n.Icon = [System.Drawing.SystemIcons]::Warning
      $n.Visible = $true
      $n.ShowBalloonTip(15000, "Backup YP-MMS bermasalah", $pesan, [System.Windows.Forms.ToolTipIcon]::Warning)
      Start-Sleep -Seconds 16
      $n.Dispose()
    } catch { }
  }
}

Tulis "Mulai backup ($repo)"

# Docker dipakai untuk alat database dan latihan pulih. Bila belum menyala, coba nyalakan dan tunggu sampai 4 menit.
docker info *> $null
if ($LASTEXITCODE -ne 0) {
  $app = Join-Path $env:LOCALAPPDATA "Programs\DockerDesktop\Docker Desktop.exe"
  if (Test-Path $app) { Tulis "Docker belum menyala; menyalakan Docker Desktop"; Start-Process $app }
  for ($i = 0; $i -lt 48; $i++) { Start-Sleep -Seconds 5; docker info *> $null; if ($LASTEXITCODE -eq 0) { break } }
}
if ($LASTEXITCODE -ne 0) { Beri-Peringatan "Docker tidak menyala, backup tidak dijalankan."; exit 1 }

node scripts/backup/cli.mjs backup 2>&1 | Tee-Object -FilePath $log -Append
$kode = $LASTEXITCODE

switch ($kode) {
  0 { if (Test-Path $warn) { Remove-Item $warn -Force }; Tulis "Selesai: salinan masuk arsip sehat."; exit 0 }
  2 { Beri-Peringatan "Salinan ditahan di karantina (ada temuan). Arsip sehat tidak disentuh. Periksa log lalu putuskan."; exit 2 }
  default { Beri-Peringatan "Backup gagal (kode $kode). Periksa log."; exit 1 }
}
