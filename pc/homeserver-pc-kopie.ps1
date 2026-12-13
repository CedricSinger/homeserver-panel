<#
  Homeserver: Kopie des restic-Backups vom NAS auf diesen PC

  - Liest nur vom NAS und löscht nie etwas, weder auf dem NAS noch in der Kopie.
  - Die Kopie bleibt verschlüsselt. Öffnen lässt sie sich nur mit dem
    restic-Passwort aus Vaultwarden.
  - Meldet das Ergebnis ans Homeserver-Panel.

  Einmal einrichten (PowerShell, im Ordner dieser Datei):
    powershell -NoProfile -ExecutionPolicy Bypass -File .\homeserver-pc-kopie.ps1 -Install -Target "F:\Homeserver-Backup" `
        -Source "\\192.168.1.20\freigabe\backups\restic" -PanelUrl "https://panel.example.com" -Token "<PC_REPORT_TOKEN>"

  Danach läuft es automatisch täglich um 12:30 (wird nachgeholt, wenn der PC aus war)
  und 15 Minuten nach der Anmeldung.

  Von Hand starten:   Start-ScheduledTask -TaskName "Homeserver-Kopie"
  Protokoll:          %LOCALAPPDATA%\Homeserver-Kopie\kopie.log
  Entfernen:          powershell -ExecutionPolicy Bypass -File .\homeserver-pc-kopie.ps1 -Uninstall
#>
param(
    [switch]$Install,
    [switch]$Uninstall,
    [string]$Target,
    [string]$Token = "",
    [string]$Source,
    [string]$PanelUrl
)

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$AppDir     = Join-Path $env:LOCALAPPDATA "Homeserver-Kopie"
$ConfigFile = Join-Path $AppDir "config.json"
$LogFile    = Join-Path $AppDir "kopie.log"
$RoboLog    = Join-Path $AppDir "robocopy.log"
$TaskName   = "Homeserver-Kopie"

New-Item -ItemType Directory -Force -Path $AppDir | Out-Null

function Write-Log([string]$Message) {
    $line = "[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $Message
    Write-Host $line
    Add-Content -Path $LogFile -Value $line -Encoding UTF8
}

# --- Entfernen --------------------------------------------------------------
if ($Uninstall) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
    Write-Host "Aufgabe '$TaskName' entfernt. Die Kopie selbst bleibt liegen."
    exit 0
}

# --- Einrichten ---------------------------------------------------------------
if ($Install) {
    if (-not $Target)   { throw "Bitte -Target angeben, z. B. -Target 'F:\Homeserver-Backup'" }
    if (-not $Source)   { throw "Bitte -Source angeben, z. B. -Source '\\192.168.1.20\freigabe\backups\restic'" }
    if (-not $PanelUrl) { $PanelUrl = "" }
    $cfg = [ordered]@{ Target = $Target; Source = $Source; PanelUrl = $PanelUrl.TrimEnd('/'); Token = $Token }
    $cfg | ConvertTo-Json | Set-Content -Path $ConfigFile -Encoding UTF8

    # Skript an festen Ort kopieren, damit es unabhängig vom Download-Ordner läuft
    $scriptCopy = Join-Path $AppDir "homeserver-pc-kopie.ps1"
    if ($PSCommandPath -ne $scriptCopy) { Copy-Item -Path $PSCommandPath -Destination $scriptCopy -Force }

    $user      = "$env:USERDOMAIN\$env:USERNAME"
    $action    = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$scriptCopy`""
    $daily     = New-ScheduledTaskTrigger -Daily -At "12:30"
    $logon     = New-ScheduledTaskTrigger -AtLogOn -User $user
    $logon.Delay = "PT15M"
    $settings  = New-ScheduledTaskSettingsSet -StartWhenAvailable -RunOnlyIfNetworkAvailable `
                   -ExecutionTimeLimit (New-TimeSpan -Hours 8) -MultipleInstances IgnoreNew `
                   -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
    $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
    Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger @($daily, $logon) `
        -Settings $settings -Principal $principal -Force | Out-Null

    Write-Host "Eingerichtet. Ziel: $Target"
    Write-Host "Ersten Lauf jetzt starten:  Start-ScheduledTask -TaskName `"$TaskName`""
    Write-Host "Protokoll ansehen:          Get-Content `"$LogFile`" -Tail 20"
    exit 0
}

# --- Kopie --------------------------------------------------------------------
if (-not (Test-Path $ConfigFile)) { throw "Noch nicht eingerichtet. Bitte zuerst mit -Install aufrufen." }
$cfg   = Get-Content -Path $ConfigFile -Raw | ConvertFrom-Json
$src   = $cfg.Source.TrimEnd('\')
$dst   = Join-Path $cfg.Target "restic"
$start = Get-Date

# Protokoll klein halten
if ((Test-Path $LogFile) -and (Get-Item $LogFile).Length -gt 1MB) {
    $keep = Get-Content -Path $LogFile -Tail 2000
    Set-Content -Path $LogFile -Value $keep -Encoding UTF8
}
if ((Test-Path $RoboLog) -and (Get-Item $RoboLog).Length -gt 5MB) { Remove-Item $RoboLog -Force }

function Send-Report([string]$State, [string]$Message, [hashtable]$Extra = @{}) {
    if (-not $cfg.Token -or -not $cfg.PanelUrl) { return }
    $body = @{
        state      = $State
        message    = $Message
        computer   = $env:COMPUTERNAME
        finished   = (Get-Date).ToString("o")
        duration_s = [int]((Get-Date) - $start).TotalSeconds
    }
    foreach ($k in $Extra.Keys) { $body[$k] = $Extra[$k] }
    $json = $body | ConvertTo-Json
    try {
        Invoke-RestMethod -Method Post -Uri "$($cfg.PanelUrl)/api/backups/pc-report" `
            -Headers @{ "X-Report-Token" = $cfg.Token } -ContentType "application/json; charset=utf-8" `
            -Body ([System.Text.Encoding]::UTF8.GetBytes($json)) -TimeoutSec 20 | Out-Null
    } catch {
        Write-Log "Hinweis: Status konnte nicht ans Panel gemeldet werden: $($_.Exception.Message)"
    }
}

# Liefert alle Quelldateien, die in der Kopie fehlen oder eine andere Größe haben
function Get-Missing($Files) {
    $missing = New-Object System.Collections.Generic.List[object]
    foreach ($f in $Files) {
        $rel = $f.FullName.Substring($src.Length).TrimStart('\')
        $t   = Join-Path $dst $rel
        if (-not (Test-Path -LiteralPath $t)) { $missing.Add($f); continue }
        if ((Get-Item -LiteralPath $t).Length -ne $f.Length) { $missing.Add($f) }
    }
    return ,$missing
}

try {
    Write-Log "=== Kopie startet: $src -> $dst ==="

    if (-not (Test-Path -LiteralPath $src)) { throw "NAS-Freigabe nicht erreichbar: $src (läuft das NAS, ist die Anmeldung gespeichert?)" }
    if (-not (Test-Path -LiteralPath (Join-Path $src "config"))) { throw "Unter $src liegt kein restic-Repository" }

    # Läuft auf dem Pi gerade ein Backup? Dann später nachholen.
    $lock = Get-ChildItem -LiteralPath (Join-Path $src "locks") -File -ErrorAction SilentlyContinue |
            Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($lock -and ((Get-Date) - $lock.LastWriteTime) -lt (New-TimeSpan -Hours 3)) {
        Write-Log "Auf dem Pi läuft gerade ein Backup. Die Kopie wird beim nächsten Lauf nachgeholt."
        Send-Report "skipped" "Backup auf dem Pi lief gerade"
        exit 0
    }

    $qualifier = Split-Path -Path $cfg.Target -Qualifier
    if (-not (Test-Path -LiteralPath "$qualifier\")) { throw "Laufwerk $qualifier ist nicht verfügbar (angeschlossen?)" }
    New-Item -ItemType Directory -Force -Path $dst | Out-Null
    $files    = @(Get-ChildItem -LiteralPath $src -Recurse -File | Where-Object { $_.FullName -notlike "$src\locks\*" })
    $srcBytes = ($files | Measure-Object -Property Length -Sum).Sum
    $todo     = Get-Missing $files
    $todoBytes = ($todo | Measure-Object -Property Length -Sum).Sum
    if (-not $todoBytes) { $todoBytes = 0 }
    Write-Log ("Repository: {0} Dateien, {1:N1} GB. Neu zu kopieren: {2} Dateien, {3:N1} GB" -f $files.Count, ($srcBytes / 1GB), $todo.Count, ($todoBytes / 1GB))

    $driveName = (Get-Item -LiteralPath $dst).PSDrive.Name
    $free = (Get-PSDrive -Name $driveName).Free
    if ($free -lt ($todoBytes + 2GB)) {
        throw ("Zu wenig Platz auf {0}: frei {1:N1} GB, benötigt {2:N1} GB" -f $driveName, ($free / 1GB), (($todoBytes + 2GB) / 1GB))
    }

    if ($todo.Count -gt 0) {
        # Nur neue/geänderte Dateien kopieren, nie etwas löschen (kein /MIR, kein /PURGE)
        $roboArgs = @($src, $dst, "/E", "/XD", (Join-Path $src "locks"), "/FFT", "/R:3", "/W:10", "/MT:8",
                      "/NP", "/NDL", "/NFL", "/NJH", "/UNILOG+:$RoboLog")
        & robocopy @roboArgs | Out-Null
        $rc = $LASTEXITCODE
        if ($rc -ge 8) { throw "robocopy meldet Fehler (Code $rc), siehe $RoboLog" }
    }

    # Prüfen, ob wirklich alles angekommen ist
    $still = Get-Missing $files
    if ($still.Count -gt 0) { throw "$($still.Count) Dateien fehlen nach dem Kopieren in der Kopie" }

    $dstBytes = (Get-ChildItem -LiteralPath $dst -Recurse -File | Measure-Object -Property Length -Sum).Sum
    $free     = (Get-PSDrive -Name $driveName).Free
    $msg      = "Kopie aktuell ({0} Dateien)" -f $files.Count
    Write-Log ("Fertig: {0:N1} GB neu, Kopie insgesamt {1:N1} GB, frei auf {2}: {3:N1} GB" -f ($todoBytes / 1GB), ($dstBytes / 1GB), $driveName, ($free / 1GB))
    Send-Report "ok" $msg @{ copied_bytes = [int64]$todoBytes; repo_bytes = [int64]$srcBytes; target_bytes = [int64]$dstBytes; free_bytes = [int64]$free; files = $files.Count }
    exit 0
}
catch {
    Write-Log "FEHLER: $($_.Exception.Message)"
    Send-Report "error" $_.Exception.Message
    exit 1
}
