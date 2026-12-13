"""Publish tracked application files to the FTP directory served by mapa.dobrodruzi.cz."""
import ftplib
import io
import os
import posixpath
import secrets
import ssl
import subprocess
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import urlopen

SITE = "https://mapa.dobrodruzi.cz"
ROOT_FILES = {"api.php", "app.js", "car.webp", "index.html", "qr.js", "style.css", "manifest.php", "sw.js"}


def public_file(name):
    with urlopen(f"{SITE}/{name}?v={secrets.token_hex(8)}", timeout=15) as result:
        return result.read(256)


def web_directory(ftp):
    root = ftp.pwd()
    configured = os.environ.get("FTP_DIR", "").strip()
    candidates = [configured] if configured else [
        ".", "mapa.dobrodruzi.cz", "mapa", "www/mapa.dobrodruzi.cz", "www/mapa",
        "web", "www", "public_html", "public_html/mapa", "subdom/mapa", "subdomains/mapa",
        "domains/mapa.dobrodruzi.cz/public_html",
    ]
    for directory in candidates:
        ftp.cwd(root)
        try:
            ftp.cwd(directory)
            # Only probe directories containing the existing Mini auto homepage.
            page = io.BytesIO()
            ftp.retrbinary("RETR index.html", page.write)
        except ftplib.error_perm:
            continue
        html = page.getvalue()
        if not (b'id="model-name"' in html and b'id="panel"' in html):
            continue
        marker = "deployment-check-" + secrets.token_hex(12) + ".txt"
        proof = secrets.token_hex(24).encode()
        ftp.storbinary("STOR " + marker, io.BytesIO(proof))
        try:
            try:
                if public_file(marker) == proof:
                    return ftp.pwd()
            except HTTPError as error:
                if error.code not in (403, 404):
                    raise
        finally:
            ftp.delete(marker)
    raise RuntimeError("Cílový adresář nenalezen. Nastavte WEBGLOBE_FTP_DIR na FTP cestu k webu mapa.dobrodruzi.cz.")


def main():
    host, user, password = (os.environ.get(k, "").strip() if k != "FTP_PASSWORD"
                            else os.environ.get(k, "") for k in ("FTP_HOST", "FTP_USER", "FTP_PASSWORD"))
    if not all((host, user, password)):
        raise RuntimeError("Chybí nastavení WEBGLOBE_FTP_HOST, WEBGLOBE_FTP_USER nebo WEBGLOBE_FTP_PASSWORD v GitHub Actions.")
    revision = os.environ["GITHUB_SHA"].encode()
    tracked = subprocess.check_output(["git", "ls-files", "-z"]).decode().split("\0")
    files = [p for p in tracked if p in ROOT_FILES or p.startswith(("fonts/", "terminal-icons/")) or (p.startswith("js/") and p.endswith(".js")) or
             (p.startswith("private/") and not p.startswith("private/data/") and
              p != "private/config.php" and (p.endswith(".php") or p == "private/.htaccess"))]
    protocol = os.environ.get("FTP_SECURITY", "ftps").lower()
    if protocol not in {"ftp", "ftps"}:
        raise ValueError("WEBGLOBE_FTP_SECURITY musí být ftp nebo ftps.")
    client = (ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=35)
              if protocol == "ftps" else ftplib.FTP(timeout=35))
    with client as ftp:
        ftp.connect(host)
        try:
            ftp.login(user, password)
        except ssl.SSLCertVerificationError:
            # Inspect the public certificate on a fresh handshake, without sending credentials.
            probe = subprocess.run(
                ["openssl", "s_client", "-starttls", "ftp", "-connect", host + ":21",
                 "-servername", host], input=b"", capture_output=True, timeout=15)
            names = subprocess.run(
                ["openssl", "x509", "-noout", "-ext", "subjectAltName"],
                input=probe.stdout, capture_output=True)
            if names.returncode == 0:
                print("FTPS certificate SAN:", names.stdout.decode("ascii", "replace").strip(), flush=True)
            raise
        if protocol == "ftps":
            ftp.prot_p()
        target = web_directory(ftp)
        for directory in sorted({str(Path(p).parent) for p in files} - {"."}):
            try:
                ftp.mkd(directory)
            except ftplib.error_perm:
                ftp.cwd(posixpath.join(target, directory))
                ftp.cwd(target)
        # Publish dependencies before their entry points on in-place FTP deployments.
        entry_points = {"private/Donations.php": 1, "api.php": 2, "app.js": 2, "index.html": 3}
        for name in sorted(files, key=lambda path: (entry_points.get(path, 0), path)):
            with open(name, "rb") as source:
                ftp.storbinary("STOR " + name, source)
        ftp.storbinary("STOR deployment-version.txt", io.BytesIO(revision + b"\n"))
    for _ in range(3):
        if public_file("deployment-version.txt").strip() == revision:
            print("Nasazený commit ověřen přes HTTPS:", revision.decode())
            return
        time.sleep(2)
    raise RuntimeError("Veřejná verze webu neodpovídá commitu.")


if __name__ == "__main__":
    main()
