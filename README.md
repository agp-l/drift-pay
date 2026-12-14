# Mini auto

Samostatný automat pro platbu za jízdu s českou QR Platbou, ověřením ve Fio a odpočtem. Běží na běžném PHP hostingu se souborovým úložištěm. Veškeré soubory včetně písem a QR kodéru jsou připravené k nahrání přes FTP.

## Instalace na hosting nebo XAMPP

1. Stáhněte ZIP větve main z GitHubu, rozbalte ho a nahrajte **obsah složky drift-pay-main** kromě složky `archiv` do adresáře webu nebo jeho podsložky. Přeneste i skrytý soubor `private/.htaccess`.
2. Zkopírujte `private/config.example.php` do `private/config.php` a vyplňte vlastní Fio token pouze pro čtení. Přijímací účet je předvyplněný.
3. Použijte PHP 8.0 nebo novější s cURL. PHP musí mít právo vytvořit adresář `private/data` nebo do něj zapisovat, pokud jej vytvoříte přes FTP. V konfiguraci lze pomocí `data_dir` určit i cestu mimo veřejný adresář webu. Na Apache je složka `private` chráněná pomocí `.htaccess`.
4. První tablet otevře web přes HTTPS s `?auto=1`, druhý s `?auto=2`. V XAMPP lze použít i localhost. Odpověď `ready: true` z `api.php?action=config` ověřuje konfiguraci a dostupnost evidence. Spojení s Fio se kontroluje po stisku „QR platbu jsem odeslal“.

## Evidence a zálohování

PHP ukládá platby, variabilní symboly, použité pohyby, konec časomíry a čas další kontroly do `private/data/donations.php`. Uvnitř je JSON s ochranným PHP záhlavím. Soubor se vytvoří automaticky. Všechny tablety přistupují ke stejné instalaci na jednom serveru. Souborový systém musí podporovat `flock` a atomické přejmenování. Během čekání na banku zůstává evidence dostupná i ostatním tabletům.

Při aktualizaci zachovejte `private/config.php` a celý adresář s daty. K záloze evidence stačí zkopírovat `donations.php`; uložené verze souboru se nahrazují vždy jako celek. Podrobnosti ostatních pohybů z výpisu se do evidence neukládají.

Pokud jste již provozovali předchozí MySQL verzi a chcete zachovat dary, po dobu přechodu zastavte přístup tabletů. Zachovejte původní konfiguraci s přístupem k databázi, nahrajte nové soubory a před otevřením provozu spusťte `php private/import-mysql.php`. Import je určen pro prázdnou cílovou evidenci. Po ověření lze údaje k MySQL z konfigurace odstranit. Při nové instalaci tento krok přeskočte.

## Platba a časomíra

Tablet ihned zobrazí QR platbu za 10 minut. Cenu jedné minuty určuje `rate` v konfiguraci (výchozí hodnota 10 Kč). QR kód obsahuje zprávu DAR MINI AUTO s desetimístným označením, které je současně variabilním symbolem. Obsluha jej může použít pro dohledání ve Fio.

Kontrolu vyvolávají čekající tablety. Všechna stanoviště používají společný výpis nejvýše jednou za minutu. Po ověření účtu, měny a VS určí délku jízdy první spárovaná kladná platba. Čas se počítá z přijaté částky podle sazby platné při vystavení QR kódu. Výsledek se zaokrouhlí dolů na celé sekundy (alespoň jedna sekunda) a omezí na 15 minut. Například při 10 Kč/min odpovídá 25 Kč času 2:30 a 200 Kč času 15:00. Po potvrzení platby čeká zaplacený čas na stisk „Spustit jízdu“. Teprve tehdy server uloží konec jízdy. Po obnovení stránky se zachová čekající start i rozběhnutý odpočet. Starší neověřené dary po sedmi dnech dohledá obsluha ručně. Pokud spojení s bankou selže, diagnostika pro správce je v PHP error logu.

Bankovní klient, kontrola pohybů a tvorba českých platebních údajů pocházejí z projektu agp-l/simple-store. Mini auto má vlastní konfiguraci a souborovou evidenci. Přechod z dřívější ukázky na ChatGPT Sites zahajuje samostatnou evidenci na hostingu.

## Hotovost

Na obrazovce s QR platbou zákazník zvolí **Platba v hotovosti**. Obsluha převezme zobrazenou částku a potvrdí platbu svým PINem. PIN lze zadat jako `cash_pin` v konfiguraci. Automaticky vytvořený osmimístný PIN je v souboru `cash-pin.php` v datovém adresáři.

## Archiv

Původní zdrojové soubory včetně osobních odkazů a ukládání kreditu jsou v `archiv/verze-s-kreditem/`. Automatické nasazení tuto složku vynechává. Současný terminál drží na tabletu pouze identifikátor právě obsluhované platby. Starší osobní odkaz umožní dokončit již zaplacenou jízdu. Nové osobní odkazy se nevydávají. Po spuštění běží čas souvisle až do konce.

## Závod jednoho nebo dvou aut

Volba **2 auta** vystaví společný QR kód za dvojnásobnou cenu. Obě auta mají jeden společný start a odpočet na platebním tabletu. Čas se vypočítá z poměru přijaté a vystavené částky s maximem 15 minut. Rozbalením **Údaje pro ruční převod** zákazník zobrazí účet, částku a VS. Během odpočtu lze potvrdit **Ukončit jízdu** a připravit stanoviště pro dalšího zákazníka.

Pro změnu ceny na obrazovce QR klepněte na **Pojďte si zazávodit! → Cena a počet aut**, zadejte cenu za 10 minut pro jedno auto a PIN obsluhy. Cena se uloží do sdílené souborové evidence a použije se při vystavení každé nové platby.

## Kontrola změn

Na vývojovém počítači s PHP a cURL spusťte `php tests/payments.php`. Test používá dočasnou souborovou evidenci a simulovaný výpis Fio. Pokrývá také opožděnou platbu po změně ceny, opakovaný start a omezení četnosti dotazů mezi tablety.

V prohlížeči řídí průběh jízdy `js/ride-terminal.js`. Uchování rozpracované platby zajišťuje `js/ticket-session.js` a komunikaci s PHP `js/terminal-api.js`. Na serveru páruje výpisy `private/PaymentReconciler.php`. PHP i JavaScript se nasazují přímo bez sestavování.

## Platby a start více aut

Každá samostatná platba má vlastní QR, VS a zaplacenou délku jízdy. Jakmile zákazník odešle první platbu, může další platit u stejného terminálu. Po potvrzení plateb lze zvolit start jednotlivého auta nebo společný start všech připravených jízd. Server spustí celou skupinu v jedné transakci se shodným okamžikem startu. Každé auto si ponechá svou zaplacenou dobu. Ukončení samostatné jízdy se potvrzuje přímo u její časomíry.

Výchozí kapacita jsou dvě auta. Klepnutím na **Pojďte si zazávodit! → Cena a počet aut** otevřete nastavení chráněné PINem. Zvolte 1 až 12 aut a cenu jedné desetiminutové jízdy. Při obsazení všech aut otevře hlavní nadpis přímo nastavení. Sdílená konfigurace se na ostatních terminálech načte při obnovení stránky. Již zaplacené jízdy mohou doběhnout také po snížení počtu aut. Pod QR kódem je volba **Počet aut**. Výchozí volba je jedno auto. Společná platba rezervuje zvolený počet volných aut a částka odpovídá jejich počtu. Zbývající auta mohou mít vlastní samostatné zákazníky.  Jedna aplikace na jednom terminálu spravuje svůj vlastní park aut.
