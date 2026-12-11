# Mini auto

Samostatný automat pro dobrovolné dary s českou QR Platbou, ověřením ve Fio a odpočtem. Běží na běžném PHP hostingu s MySQL nebo MariaDB. Veškeré soubory včetně písem a QR kodéru jsou připravené k nahrání přes FTP.

## Instalace na hosting nebo XAMPP

1. Připravte databázi MySQL/MariaDB a v phpMyAdmin do ní importujte `database/install.sql`. Skript lze spustit opakovaně.
2. Stáhněte ZIP větve main z GitHubu, rozbalte ho a zkopírujte **obsah složky drift-pay-main** do adresáře webu nebo do jeho podsložky. V cílovém adresáři mají ležet vedle sebe `index.html`, `api.php` a složka `private`. Přeneste i skrytý soubor `private/.htaccess`.
3. Zkopírujte `private/config.example.php` do `private/config.php`. Vyplňte databázový server a název databáze v DSN, databázového uživatele, heslo a vlastní Fio token pouze pro čtení. Přijímací účet je předvyplněný. Lokální konfiguraci si při aktualizaci zachovejte.
4. Zapněte PHP 8.0 nebo novější s rozšířeními PDO MySQL a cURL. Hosting musí umožnit odchozí HTTPS na `fioapi.fio.cz`. Web na tabletech otevřete přes HTTPS, na XAMPP lze použít i localhost.
5. První tablet otevře `?auto=1`, druhý `?auto=2`. Při načtení `api.php?action=config` znamená `ready: true`, že aplikace vidí konfiguraci a databázi. Připojení k Fio se poprvé ověřuje až po stisku „Dar jsem odeslal“.

## Dary a časomíra

Výši darů určuje `rate` a výběr délky odpočtu `minutes` v konfiguraci. Výchozí sazba je 10 Kč za minutu. Částka, účet, zpráva a variabilní symbol se uloží při vytvoření daru. QR kód obsahuje zprávu DAR MINI AUTO s desetimístným označením, které je současně variabilním symbolem. Obsluha jej může použít pro dohledání ve Fio.

Kontrolu vyvolávají čekající tablety. Všechna stanoviště používají společný výpis nejvýše jednou za minutu. Po shodě účtu, měny, částky a VS se spustí odpočet podle času serveru. Po obnovení stránky se pokračuje ve stejné jízdě. Starší neověřené dary po sedmi dnech dohledá obsluha ručně. Pokud spojení s bankou selže, diagnostika pro správce je v PHP error logu.

Bankovní klient, kontrola pohybů a tvorba českých platebních údajů pocházejí z projektu agp-l/simple-store. Mini auto má vlastní konfiguraci a databázi. Přechod z dřívější ukázky na ChatGPT Sites zahajuje samostatnou evidenci na hostingu.
