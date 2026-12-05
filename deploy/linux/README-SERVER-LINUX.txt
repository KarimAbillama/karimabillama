EDGE SCM - installing on your own Ubuntu server
===============================================

Everything runs on YOUR server: the program, the database, the drawings and
photos, and the backups. Nothing is sent to any outside cloud service.

1. WHAT YOU NEED
- Ubuntu Server 24.04 LTS on the office server (see the version 2 plan for
  the recommended hardware), with a fixed IP address on the office network.
- Optional but recommended: a web address (e.g. edge.yourcompany.ae) and a
  proper HTTPS certificate for it (PEM files, e.g. from Let's Encrypt).

2. INSTALL (about 15 minutes)
    tar xzf EDGE-SCM-Server-Ubuntu.tar.gz
    cd EDGE-SCM-Server
    sudo ./install.sh
  Then create the first administrator:
    sudo edge create-admin you@yourcompany.ae "Your Name"
  and open the address it shows from an office PC.

3. LOAD YOUR COMPANY'S DATA
  Fill the CSV templates in /opt/edge-scm/templates (see templates/example),
  then:   sudo edge import /opt/edge-scm/templates --dry-run
          sudo edge import /opt/edge-scm/templates
  New staff get temporary passwords in a file in that folder: hand them out
  privately, then delete the file.

4. ACCESS FROM SITES AND PHONES
  Before forwarding port 443 from the office firewall to this server:
  - set REQUIRE_2FA=true in /etc/edge-scm/edge.env (everyone then signs in
    with a password and a code from an authenticator app on their phone);
  - install a proper certificate for the web address;
  - set PUBLIC_URL to that address, so links in emails work;
  - sudo systemctl restart edge-scm
  Lost phone:  sudo edge reset-2fa person@yourcompany.ae

5. EMAIL ALERTS
  Fill SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM in
  /etc/edge-scm/edge.env (Microsoft 365: smtp.office365.com, port 587, a
  mailbox allowed to send by SMTP). Restart the service. Each person chooses
  instant emails, a morning summary, or none, on their account page.

6. BACKUPS (automatic, 01:30 every night)
  Database and stored drawings/photos go to /var/backups/edge-scm (30 days).
  Keep a second copy away from the server: mount a NAS folder and set
  BACKUP_COPY_TO, and take a weekly encrypted USB copy off site.
  Run one by hand:  sudo /usr/local/sbin/edge-scm-backup
  Restore (new server): install as in step 2, stop the service, then
    sudo -u postgres pg_restore --clean --no-owner --role=edge -d edge <file.dump>
    sudo rsync -a /var/backups/edge-scm/files/ /var/lib/edge-scm/files/
    sudo systemctl start edge-scm

7. UPDATING
  Back up by hand, unpack the new version, run sudo ./install.sh again.
  Settings and data are kept; the database is upgraded.

8. IF SOMETHING GOES WRONG
  Status: systemctl status edge-scm     Logs: journalctl -u edge-scm -n 100
  Database check: sudo edge check
