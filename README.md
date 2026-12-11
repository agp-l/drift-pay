# Mini auto

Samostatná stránka pro dobrovolné dary. Konkrétní tablet otevře adresu s parametrem `?auto=1`, `?auto=2` atd.

## Nastavení banky

V serverovém prostředí projektu nastavte `FIO_IBAN` (český IBAN korunového účtu Fio) a tajnou hodnotu `FIO_TOKEN` (samostatný 64znakový token pouze pro čtení). Bez nastavení web příjem darů vypíná. Token nesmí být v klientském JavaScriptu ani v repozitáři.

Délky odměn, částku za minutu a zprávu pro příjemce určuje objekt `settings` v `server/worker.mjs`. Texty pro dárce jsou v `public/app.js`. Vytvořený dar si uchová přidělený variabilní symbol, účet, částku, zprávu a délku časomíry.

## Provoz

Vlastní databáze D1 s vazbou `DB`. Schéma je v `drizzle/`. Kódy české QR Platby vznikají lokálně. Po potvrzení odeslání daru lze sdílený bankovní výpis prověřit nejvýše jednou za minutu pro všechna stanoviště dohromady. Ověření používá pravidla FioStatementClient a FioTransferMatcher z projektu agp-l/simple-store, přenesená do JavaScriptu pro Workers. Nepřistupuje k databázi e-shopu. Bankovní výpis ani token se neposílají prohlížeči.

Pro ruční dohledání použijte ve Fio zobrazený variabilní symbol. Stejné číslo je také v poznámce DAR MINI AUTO. Po sedmi dnech od vytvoření řešte neověřené starší dary ručně.

Sestavení: `node scripts/build.mjs`. Výstupem je Worker v `dist/server/index.js` včetně obrázku, písem a QR kodéru.
