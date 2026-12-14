<?php
declare(strict_types=1);

namespace SimpleStore\Checkout;

use InvalidArgumentException;

/** Domestic bank details encoded in a Czech QR Platba. */
final class BankTransferPayment
{
    /** Derive Czech IBAN check digits from the domestic prefix, account and bank code. */
    public static function ibanForCzechAccount(string $account): string
    {
        $account = str_replace(' ', '', trim($account));
        if (preg_match('/^(?:([0-9]{1,6})-)?([0-9]{1,10})\/([0-9]{4})$/D', $account, $parts) !== 1) {
            throw new InvalidArgumentException('Zadej číslo účtu ve formátu předčíslí-číslo/kód banky.');
        }
        $bban = $parts[3] . str_pad($parts[1] ?? '', 6, '0', STR_PAD_LEFT) .
            str_pad($parts[2], 10, '0', STR_PAD_LEFT);
        $modulo = 0;
        foreach (str_split($bban . '123500') as $digit) {
            $modulo = ($modulo * 10 + (int) $digit) % 97;
        }
        return 'CZ' . str_pad((string) (98 - $modulo), 2, '0', STR_PAD_LEFT) . $bban;
    }

    /** Build QR Platba from the account saved on the order or invoice, never today's settings. */
    public static function qrPayloadForAccount(string $account, int $amount, string $variableSymbol): string
    {
        if ($amount < 1 || $amount > 9999999 ||
            preg_match('/^[0-9]{1,10}$/D', $variableSymbol) !== 1) {
            throw new InvalidArgumentException('Neplatná částka nebo variabilní symbol.');
        }
        return 'SPD*1.0*ACC:' . self::ibanForCzechAccount($account) .
            '*AM:' . number_format($amount, 2, '.', '') . '*CC:CZK*X-VS:' . $variableSymbol;
    }
}
