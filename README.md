# Homeserver-Panel

Ein schlankes Web-Panel für einen kleinen Homeserver (z. B. Raspberry Pi) mit Docker Compose. Es bündelt Dienste, Backups, Pi-hole, Systemzustand und ein Terminal an einer Stelle. Am Handy lässt es sich als App installieren (PWA), am PC läuft es als normale Webseite.

*A lightweight self-hosted dashboard for a Docker Compose home server: services and updates, restic backups, Pi-hole (v6) block lists and per-device filtering, system status, web terminal, ntfy alerts. Installable as a PWA. The UI is in German.*

| Übersicht (Desktop) | Pi-hole | Handy |
|---|---|---|
| ![Übersicht](docs/desktop-uebersicht.png) | ![Pi-hole](docs/desktop-pihole.png) | ![Handy](docs/mobil-uebersicht.png) |

## Funktionen

- **Übersicht:** Ampel für alles, Kacheln für Dienste, Backup, NAS, Pi-hole und Tailscale, Auslastung des Servers, Hinweise und Schnellzugriff
- **Dienste:** alle Container des Compose-Projekts mit Status, Logs und Neustart, Dienste „bei Bedarf“ mit An/Aus-Knopf. Nächtliche Prüfung auf neue Images, Updates per Knopfdruck. Vor Updates von Nextcloud/MariaDB wird automatisch ein Datenbank-Dump gezogen.
- **Backups:** Status des restic-Backups, Verlauf der letzten 14 Tage, Snapshots, Backup jetzt starten, Protokoll, Anleitung zum Wiederherstellen und optional der Status einer Kopie auf einem Windows-PC
- **Pi-hole (v6):** Statistik, Geräte aus dem Tailnet und dem Heimnetz (z. B. Fire TV) mit Gruppenzuordnung, Gruppen mit eigener Auswahl an Blocklisten und eigenen erlaubten/blockierten Domains, abonnierte Listen mit Änderungen seit dem letzten Update, empfohlene Listen mit einem Klick, zuletzt blockierte Domains mit „Erlauben“, Filter kurz pausieren
- **System:** Temperatur, Stromversorgung, Betriebssystem-Updates (apt full-upgrade, mit Liste der ausstehenden Pakete und Hinweis, wenn ein Neustart nötig ist), NAS-Speicher, Tailscale-Geräte, Neustart/Herunterfahren
- **Aktualisieren per Knopf:** neue Commits auf GitHub sehen und mit einem Klick alles übernehmen: Panel, Host-Helper, Backup-Skript und Timer
- **Terminal** im Browser (xterm.js über SSH): am PC Kopieren/Einfügen wie im VS-Code-Terminal (Strg+C/V, Strg+Umschalt+C/V, Rechtsklick), am Handy Zusatztasten für Strg, Esc, Tab, Pfeile, Kopieren und Einfügen
- **Benachrichtigungen** per [ntfy](https://ntfy.sh) bei neuen Problemen und deren Behebung

## Wie es funktioniert

```
Browser ──HTTPS──▶ Reverse Proxy (z. B. Caddy) ──▶ Panel-Container (FastAPI)
                                                     ├── Docker-Socket       → Container, Logs, Updates
                                                     ├── Pi-hole v6 REST-API → Listen, Gruppen, Statistik
                                                     ├── /var/lib/homeserver → Backup-Status (nur lesend)
                                                     └── SSH zum Host        → homeserver-helper (feste Befehle), Terminal
```

- Für Aktionen auf dem Host ruft das Panel ausschließlich `/usr/local/sbin/homeserver-helper` mit festen Befehlen über `sudo` auf. Die sudo-Regel erlaubt nur diesen Helper ohne Passwort.
- Das Backup (`backup/backup.sh`) läuft unabhängig vom Panel als systemd-Timer und schreibt eine Statusdatei, die das Panel anzeigt.

## Sicherheit

Das Panel kann Container steuern und per SSH Befehle auf dem Host ausführen. **Es ist so mächtig wie dein eigener Zugang.** Deshalb:

- Betreib es **nur im eigenen Netz bzw. über ein VPN** (z. B. Tailscale), nie offen im Internet.
- Es gibt einen Login mit einem Passwort (`PANEL_PASSWORD`), einer Sperre nach Fehlversuchen und einer Sitzung, die 30 Tage gilt (HttpOnly, SameSite=strict).
- `panel/data/` enthält den privaten SSH-Schlüssel des Panels: nicht ins Git-Repo, nicht teilen.

## Voraussetzungen

- Linux-Host mit Docker und Docker Compose (getestet mit Raspberry Pi OS / Debian 13 auf einem Raspberry Pi 4)
- ein Reverse Proxy mit HTTPS (die PWA und der Service Worker brauchen HTTPS)
- `jq`, `sqlite3`, `rsync`, `restic` auf dem Host (für Helper und Backup)
- optional: Pi-hole v6 im selben Compose-Projekt, Tailscale, eine per CIFS/NFS eingebundene Netzwerkfreigabe für die Backups

Das Backup-Skript ist auf einen Stack mit **Nextcloud (MariaDB)** und **Vaultwarden** zugeschnitten. Für andere Dienste musst du die Schritte 4 bis 6 in `backup/backup.sh` anpassen. Weitere SQLite-Datenbanken (auch im WAL-Modus) sichert das Skript konsistent, wenn du sie in `/etc/homeserver/backup.conf` unter `SQLITE_DBS` einträgst. Was nicht ins Backup soll, gehört nach `EXTRA_EXCLUDES` (siehe `backup/backup.conf.example`).

## Installation

Im Folgenden ist `~/docker` der Ordner mit deiner `docker-compose.yml`. Pass Pfade und Namen an dein System an.

**1. Panel in den Compose-Ordner kopieren**
```bash
sudo git clone https://github.com/CedricSinger/homeserver-panel.git /opt/homeserver-panel
cp -r /opt/homeserver-panel/panel ~/docker/
echo "panel/data/" >> ~/docker/.gitignore
```

**2. Helper und sudo-Regel installieren**
```bash
cd /opt/homeserver-panel
sudo apt install -y git jq sqlite3 rsync restic
sudo install -o root -g root -m 0755 host/homeserver-helper /usr/local/sbin/homeserver-helper
sed "s/DEINBENUTZER/$USER/" host/homeserver-helper.sudoers.example | sudo tee /etc/sudoers.d/homeserver-helper >/dev/null
sudo chmod 0440 /etc/sudoers.d/homeserver-helper && sudo visudo -cf /etc/sudoers.d/homeserver-helper
sudo homeserver-helper status
```
Liegt deine Netzwerkfreigabe nicht unter `/mnt/nas`, leg `/etc/homeserver/helper.conf` mit `NAS_MOUNT="/dein/pfad"` an. Der Klon unter `/opt/homeserver-panel` gehört bewusst root: Aus ihm installiert der Helper beim Aktualisieren Dateien als root (anderer Ort: `REPO_DIR="/pfad"` in derselben Datei).

**3. Backup einrichten** (optional, aber empfohlen)
```bash
sudo mkdir -p /etc/homeserver /root/.config/restic
sudo cp backup/backup.conf.example /etc/homeserver/backup.conf   # danach anpassen
sudo install -o root -g root -m 0755 backup/backup.sh /usr/local/sbin/homeserver-backup
sudo cp backup/homeserver-backup.service backup/homeserver-backup.timer /etc/systemd/system/
sudo sh -c 'umask 077; openssl rand -base64 32 > /root/.config/restic/password'
sudo cat /root/.config/restic/password     # in einem Passwortmanager sichern!
sudo systemctl daemon-reload && sudo systemctl start homeserver-backup
```
Ohne das restic-Passwort lassen sich die Backups nicht wiederherstellen. Läuft der erste Lauf durch (`journalctl -u homeserver-backup`), schaltest du den Timer ein: `sudo systemctl enable --now homeserver-backup.timer`.

**4. Einstellungen in `~/docker/.env`**

Siehe `.env.example`. Mindestens:
```bash
echo "PANEL_PASSWORD=$(openssl rand -base64 18)" >> ~/docker/.env
echo "PANEL_SECRET=$(openssl rand -hex 32)" >> ~/docker/.env
echo "HOMESERVER_DIR=$HOME/docker" >> ~/docker/.env
echo "HOST_USER=$USER" >> ~/docker/.env
```

**5. Dienst in `docker-compose.yml` eintragen**

Den Block aus `docker-compose.example.yml` unter `services:` einfügen. Wichtig: Der Compose-Ordner muss im Container **unter demselben Pfad** eingebunden sein wie auf dem Host, sonst stimmen relative Pfade bei Updates nicht.

**6. Reverse Proxy**, z. B. Caddy:
```
panel.example.com {
    reverse_proxy panel:8000
}
```

**7. Starten und SSH-Zugang erlauben**
```bash
cd ~/docker && sudo docker compose up -d --build panel
cat ~/docker/panel/data/ssh/id_ed25519.pub >> ~/.ssh/authorized_keys
```

Dann `https://panel.example.com` öffnen und mit `PANEL_PASSWORD` anmelden. Am Handy: Browser-Menü → „App installieren“ / „Zum Startbildschirm hinzufügen“.

## Einstellungen (`panel/data/config.json`)

Wird beim ersten Start angelegt und regelmäßig neu eingelesen:

```json
{
  "links": [
    {"name": "Nextcloud", "url": "https://cloud.example.com"},
    {"name": "Pi-hole", "url": "https://pihole.example.com/admin/"}
  ],
  "service_names": {"nextcloud": "Nextcloud", "pihole": "Pi-hole"},
  "nas_name": "NAS",
  "nas_note": "",
  "offsite_backup": false,
  "alerts": {"disk_percent": 90, "temp_c": 75, "backup_max_age_h": 36, "pc_copy_max_age_h": 72},
  "update_check_hour": 4
}
```

### Dienste bei Bedarf

Dienste, die nur ab und zu laufen sollen, bekommen in der `docker-compose.yml` ein Label:

```yaml
    labels:
      homeserver.on-demand: "true"
```

Sie haben dann unter Dienste einen Knopf zum Ein- und Ausschalten (`docker start`/`docker stop`). Solange sie aus sind, gibt es keinen Alarm und keine ntfy-Nachricht. Mit `restart: unless-stopped` bleiben sie auch nach einem Neustart des Pi aus. Ändert sich ihre Definition im Konfig-Repo, startet „Alles aktualisieren“ sie wie jeden anderen Dienst neu.

## Pi-hole nur für bestimmte Geräte

Pi-hole filtert nur Geräte, die es als DNS nutzen. Mit Tailscale lässt sich das elegant auf die eigenen Geräte beschränken: In der Admin-Konsole unter DNS die Tailscale-IP des Servers als **globalen Nameserver** eintragen und „Override DNS servers“ einschalten. Alle anderen Geräte im Haus nutzen weiter den Router.

### Geräte im Heimnetz (z. B. Fire TV)

Geräte ohne Tailscale tragen den Pi direkt als DNS-Server ein. Am Fire TV: Einstellungen → Netzwerk → WLAN vergessen, neu verbinden und unter „Erweitert“ eine feste IP, den Router als Gateway und die LAN-IP des Pi als DNS 1 eintragen. Danach im Panel unter Pi-hole → „Gerät hinzufügen“ diese IP eintragen; Geräte, die Pi-hole schon gesehen hat, werden dort vorgeschlagen.

Damit das klappt, muss Pi-hole Anfragen aus dem Heimnetz annehmen: Port 53 im Compose-File nicht nur an die Tailscale-IP binden, und in Pi-hole unter Einstellungen → DNS „Permit all origins“ wählen (bei Docker im Bridge-Modus ohnehin nötig, im Compose-File `FTLCONF_dns_listeningMode: all`). Die LAN-IP des Pi zeigt das Panel an, wenn der aktuelle `homeserver-helper` installiert ist.

### Gruppen

Jedes Gerät gehört zu einer Pi-hole-Gruppe. Pro Gruppe lässt sich festlegen, welche abonnierten Blocklisten gelten, und es lassen sich eigene Domains blockieren oder erlauben (wahlweise inklusive Subdomains). Geräte, die nicht eingetragen sind, landen in der Gruppe „Standard“ (in Pi-hole `Default`). Neue Gruppen können die Einstellungen einer bestehenden Gruppe übernehmen. Für Geräte ganz ohne Filter legt das Panel bei Bedarf die Gruppe `ungefiltert` an. Ein „Erlauben“ unter „Zuletzt blockiert“ gilt für alle Gruppen.

## Kopie auf einen Windows-PC

`pc/homeserver-pc-kopie.ps1` kopiert das restic-Repository von der Netzwerkfreigabe auf einen Windows-PC. Es liest nur und löscht nie etwas, die Kopie bleibt verschlüsselt. Empfohlen ist ein Benutzer auf dem NAS, der nur lesen darf.

```powershell
cmdkey /add:NAS-IP /user:nur-lesen-benutzer /pass
powershell -NoProfile -ExecutionPolicy Bypass -File .\homeserver-pc-kopie.ps1 -Install `
  -Target "F:\Homeserver-Backup" -Source "\\NAS-IP\freigabe\backups\restic" `
  -PanelUrl "https://panel.example.com" -Token "<PC_REPORT_TOKEN>"
Start-ScheduledTask -TaskName "Homeserver-Kopie"
```

Damit das Panel den Status anzeigt, muss `PC_REPORT_TOKEN` in `.env` gesetzt sein.

## Aktualisieren

Gedacht ist: Code am PC bearbeiten, nach GitHub pushen, auf dem Pi per Knopf übernehmen.

**Im Panel** unter System → „Code-Stand (GitHub)“ siehst du neue Commits und mit welchem Stand das Panel läuft. **Alles aktualisieren**

1. holt über den Helper (als root) den Stand von GitHub in `/opt/homeserver-panel`,
2. installiert geänderte Host-Dateien: Helper, und falls eingerichtet Backup-Skript, Backup-Dienst und -Timer (danach `systemctl daemon-reload`),
3. holt das Konfig-Repo, falls der Compose-Ordner eins ist (siehe unten), und wendet die Änderungen an,
4. kopiert `panel/` in den Compose-Ordner (`panel/data` bleibt unberührt), baut das Image und startet das Panel neu, sofern sich etwas geändert hat. Die Seite lädt danach von selbst neu.

Als root wird dabei nur installiert, was auf GitHub steht: Der Helper holt in einen Klon, der root gehört, und verweigert einen Klon, der jemand anderem gehört. Nicht angefasst werden `backup.conf`, `.env` und die sudo-Regel. Backup-Dienst und -Timer werden nur ersetzt, wenn der Dienst schon auf `/usr/local/sbin/homeserver-backup` zeigt; eine eigene Einrichtung bleibt, wie sie ist.

### Eigenes Konfig-Repo

Deine `docker-compose.yml`, das Caddyfile usw. können in einem eigenen (gern privaten) Repo liegen, das auf dem Pi direkt der Compose-Ordner ist (z. B. `~/docker`). Das Panel erkennt das und zeigt es unter „Code-Stand“ mit an. **Alles aktualisieren** spult es dann als dein Benutzer vor (`git merge --ff-only`, nie ein Merge mit lokalen Änderungen) und wendet nur an, was sich geändert hat:

- geänderte Dienst-Definition (auch über die `.env`) oder neuer Dienst → `docker compose up -d` für genau diese Dienste,
- geänderte Datei im Build-Ordner eines Dienstes (z. B. `caddy/Dockerfile`) → neu bauen und neu erstellen,
- geänderte eingebundene Datei (z. B. `caddy/Caddyfile`) → Dienst neu starten,
- geänderter panel-Block → das Panel wird neu erstellt,
- entfernte Dienste laufen weiter, das Protokoll nennt den Befehl zum Aufräumen.

`panel/` gehört **nicht** in das Konfig-Repo, der Code kommt aus diesem Repo. In der `.gitignore` des Konfig-Repos also `panel/` eintragen (deckt auch `panel/data` ab).

**Zugriff auf ein privates Repo:** Der Pi braucht einen Deploy-Key mit reinem Lesezugriff. Einmal auf dem Pi:

```bash
ssh-keygen -t ed25519 -N "" -f ~/.ssh/konfig_deploy -C "pi deploy key"
cat ~/.ssh/konfig_deploy.pub     # auf GitHub: Repo → Settings → Deploy keys → Add (ohne Schreibzugriff)
cat >> ~/.ssh/config <<'EOF'
Host github-konfig
  HostName github.com
  User git
  IdentityFile ~/.ssh/konfig_deploy
  IdentitiesOnly yes
EOF
cd ~/docker && git remote set-url origin git@github-konfig:BENUTZER/REPO.git
git fetch                        # einmal von Hand, bestätigt den GitHub-Hostschlüssel
```

Mit einem Deploy-Key kann der Pi nur lesen. Pushen geht dann von dort nicht mehr, Änderungen machst du am PC.

**panel/ war schon im Konfig-Repo?** Am PC im Konfig-Repo `git rm -r --cached panel`, `panel/` in die `.gitignore`, committen und pushen. Ein normales Vorspulen scheitert auf dem Pi dann einmalig, weil die Kopie dort von Git noch als geändert gilt. Das Panel zeigt dafür diese Befehle an (die Dateien in `panel/` bleiben erhalten, lokale Änderungen an anderen verfolgten Dateien werden durch den GitHub-Stand ersetzt, also vorher `git diff` ansehen):

```bash
cd ~/docker
git fetch
git reset -q @{u}
git checkout -- .
git status --short
```

**Von Hand:**
```bash
sudo homeserver-helper update                                 # holen + Host-Dateien installieren
cp -r /opt/homeserver-panel/panel/{app,static,Dockerfile,requirements.txt} ~/docker/panel/
git -c safe.directory='*' -C /opt/homeserver-panel rev-parse HEAD > ~/docker/panel/app/VERSION
cd ~/docker && sudo docker compose up -d --build panel        # nicht im Terminal des Panels ausführen
```

**Umstieg von einem Klon in deinem Home-Ordner** (ältere Installationen):
```bash
sudo git clone https://github.com/CedricSinger/homeserver-panel.git /opt/homeserver-panel
sudo install -o root -g root -m 0755 /opt/homeserver-panel/host/homeserver-helper /usr/local/sbin/homeserver-helper
```
Danach geht alles Weitere über den Knopf; der alte Klon kann weg.

## Fehlersuche

- Nach dem Neuerstellen des Containers fehlen plötzlich Einstellungen („Permission denied for user pi“, keine Container, „no configuration file provided“): Die Variablen standen vermutlich nur in der Shell, nicht in `~/docker/.env`. `cd ~/docker && docker compose config > /dev/null` listet alle fehlenden Variablen; nachtragen und `docker compose up -d panel`.
- `sudo docker logs panel` zeigt Startmeldungen und den öffentlichen SSH-Schlüssel.
- „Host nicht per SSH erreichbar“: Ist der Schlüssel in `~/.ssh/authorized_keys`? Stimmt `HOST_USER`? Blockiert eine Firewall Verbindungen aus Docker-Netzen?
- „Pi-hole-Schnittstelle nicht erreichbar“: Stimmt `PIHOLE_PASSWORD`, und heißt der Dienst `pihole`? Sonst `PIHOLE_URL` setzen. Die API-Dokumentation steht auf deinem Pi-hole unter `/api/docs`.

## Lizenz

MIT, siehe [LICENSE](LICENSE).
