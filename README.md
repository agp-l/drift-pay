# Mini auto

Samostatný automat pro dobrovolné dary s českou QR Platbou, ověřením ve Fio a odpočtem. Běží na běžném PHP hostingu se souborovým úložištěm. Veškeré soubory včetně písem a QR kodéru jsou připravené k nahrání přes FTP.

## Instalace na hosting nebo XAMPP

1. Stáhněte ZIP větve main z GitHubu, rozbalte ho a nahrajte **obsah složky drift-pay-main** do adresáře webu nebo jeho podsložky. Přeneste i skrytý soubor `private/.htaccess`.
2. Zkopírujte `private/config.example.php` do `private/config.php` a vyplňte vlastní Fio token pouze pro čtení. Přijímací účet je předvyplněný.
3. Použijte PHP 8.0 nebo novější s cURL. PHP musí mít právo vytvořit adresář `private/data` nebo do něj zapisovat, pokud jej vytvoříte přes FTP. V konfiguraci lze pomocí `data_dir` určit i cestu mimo veřejný adresář webu. Na Apache je složka `private` chráněná pomocí `.htaccess`.
4. První tablet otevře web přes HTTPS s `?auto=1`, druhý s `?auto=2`. V XAMPP lze použít i localhost. Odpověď `ready: true` z `api.php?action=config` ověřuje konfiguraci a dostupnost evidence. Spojení s Fio se kontroluje po stisku „Platbu jsem odeslal“.

## Evidence a zálohování

PHP ukládá dary, variabilní symboly, použité pohyby, konec časomíry a čas další kontroly do `private/data/donations.php`. Uvnitř je JSON s ochranným PHP záhlavím. Soubor se vytvoří automaticky. Všechny tablety přistupují ke stejné instalaci na jednom serveru. Souborový systém musí podporovat `flock` a atomické přejmenování. Během čekání na banku zůstává evidence dostupná i ostatním tabletům.

Při aktualizaci zachovejte `private/config.php` a celý adresář s daty. K záloze evidence stačí zkopírovat `donations.php`; uložené verze souboru se nahrazují vždy jako celek. Podrobnosti ostatních pohybů z výpisu se do evidence neukládají.

Pokud jste již provozovali předchozí MySQL verzi a chcete zachovat dary, po dobu přechodu zastavte přístup tabletů. Zachovejte původní konfiguraci s přístupem k databázi, nahrajte nové soubory a před otevřením provozu spusťte `php private/import-mysql.php`. Import je určen pro prázdnou cílovou evidenci. Po ověření lze údaje k MySQL z konfigurace odstranit. Při nové instalaci tento krok přeskočte.

## Dary a časomíra

Výši darů určuje `rate` a výběr délky odpočtu `minutes` v konfiguraci. Výchozí sazba je 10 Kč za minutu. Částka, účet, zpráva a variabilní symbol se uloží při vytvoření daru. QR kód obsahuje zprávu DAR MINI AUTO s desetimístným označením, které je současně variabilním symbolem. Obsluha jej může použít pro dohledání ve Fio.

Kontrolu vyvolávají čekající tablety. Všechna stanoviště používají společný výpis nejvýše jednou za minutu. Po ověření účtu, měny a VS určí délku jízdy první spárovaná kladná platba. Čas se počítá z přijaté částky podle sazby platné při vystavení QR kódu. Výsledek se zaokrouhlí dolů na celé sekundy (alespoň jedna sekunda) a omezí na 15 minut. Například při 10 Kč/min odpovídá 25 Kč času 2:30 a 200 Kč času 15:00. Po potvrzení platby čeká zaplacený čas na stisk „Spustit jízdu“. Teprve tehdy server uloží konec jízdy. Po obnovení stránky se zachová čekající start i rozběhnutý odpočet. Starší neověřené dary po sedmi dnech dohledá obsluha ručně. Pokud spojení s bankou selže, diagnostika pro správce je v PHP error logu.

Bankovní klient, kontrola pohybů a tvorba českých platebních údajů pocházejí z projektu agp-l/simple-store. Mini auto má vlastní konfiguraci a souborovou evidenci. Přechod z dřívější ukázky na ChatGPT Sites zahajuje samostatnou evidenci na hostingu.

## Hotovost a osobní kredit

Po načtení konfigurace aplikace automaticky vytvoří v datovém adresáři soubor `cash-pin.php`. Osmimístný PIN obsluhy přečtěte přes FTP. Vlastní PIN lze nastavit jako řetězec pod klíčem `cash_pin` v `private/config.php`. Na výběru délky jízdy klikněte na název **Turbo Racing C66**, vyberte zaplacenou délku, zadejte PIN a stiskněte **Zaplatit hotově**. Záznam se označí jako hotovostní a nabídne ruční start.

Každá platba má osobní odkaz s variabilním symbolem a soukromým klíčem za znakem #. Tlačítko **Osobní odkaz** nabídne kopírování i samostatný QR kód pro načtení telefonem. Před předáním tabletu dalšímu zákazníkovi si odkaz uložte a vraťte se na začátek. Při běžící jízdě nejprve stiskněte **Uložit zbývající čas**. Obnovení odkazu načte stejnou platbu a uložený počet sekund. Během aktivní jízdy čas plyne i po zavření prohlížeče.
