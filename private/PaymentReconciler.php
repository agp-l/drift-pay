<?php
declare(strict_types=1);

use SimpleStore\Checkout\FioStatementClient;
use SimpleStore\Checkout\FioTransferMatcher;

final class PaymentReconciler
{
    public function __construct(private FileStore $store, private array $config, private FioStatementClient $bank) {}

    public function poll(string $since, string $today): void
    {
        $account = $this->config['fio_account'];
        try {
            $statement = $this->bank->fetch($this->config['fio_token'], $since, $today);
            FioTransferMatcher::account($statement['info'], $account);
        } catch (RuntimeException $error) {
            $this->store->transaction(static function (array &$state) { $state['failed'] = true; });
            // These two Simple Store classes only expose redacted transport/account diagnostics.
            error_log('Mini auto / Fio: '.$error->getMessage());
            return;
        }
        $this->store->transaction(function (array &$state) use ($statement,$account,$today,$since) {
            $pending = [];
            $used = [];
            foreach ($state['rows'] as $ticket=>$row) {
                if ($row['account_display'] !== $account) continue;
                if ($row['movement'] !== null) $used[$row['movement']] = true;
                elseif ($row['requested'] && $row['created_day'] >= $since) $pending[$row['vs']] = $ticket;
            }
            foreach ($statement['transactions'] as $entry) {
                if (!is_array($entry)) continue;
                $movement = FioTransferMatcher::credit($entry);
                if (!$movement) continue;
                $date = $entry['column0']['value'] ?? null;
                if (is_int($date)) {
                    $date = (new DateTimeImmutable('@'.intdiv($date,1000)))
                        ->setTimezone(new DateTimeZone('Europe/Prague'))->format('Y-m-d');
                }
                if (!is_string($date) || !preg_match('/^\d{4}-\d{2}-\d{2}/', $date)) continue;
                $date = substr($date,0,10);
                if ($date > $today || $date < $since) continue;
                $ticket = $pending[$movement['vs']] ?? null;
                if ($ticket === null || isset($used[$movement['id']])) continue;
                $row = $state['rows'][$ticket];
                if ($row['created_day'] > $date) continue;
                // The original quote fixes the tariff, including tickets created before this change.
                $quotedHalers = (int)$row['amount']*100;
                $paid = $movement['halers'];
                $quotedSeconds = (int)$row['minutes'] * 60;
                $maximum = Donations::MAX_MINUTES * 60;
                // Cap before multiplying to keep even oversized transfers in integer range.
                $billable = min($paid, $quotedHalers * Donations::MAX_MINUTES);
                $seconds = intdiv($billable * $quotedSeconds, $quotedHalers);
                $state['rows'][$ticket]['ride_seconds'] = max(1, min($maximum, $seconds));
                $state['rows'][$ticket]['paid_halers'] = $paid;
                $state['rows'][$ticket]['movement'] = $movement['id'];
                $used[$movement['id']] = true;
                unset($pending[$movement['vs']]);
            }
            $state['failed'] = false;
        });
    }
}
