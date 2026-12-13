<?php
declare(strict_types=1);

use SimpleStore\Checkout\BankTransferPayment;
use SimpleStore\Checkout\FioStatementClient;
use SimpleStore\Checkout\FioTransferMatcher;

final class Donations
{
    public const OFFER_MINUTES = 10;
    public const MAX_MINUTES = 15;

    public function __construct(private FileStore $store, private array $config, private FioStatementClient $bank) {}

    public function configured(): bool
    {
        return FioStatementClient::validToken($this->config['fio_token']) &&
            FioTransferMatcher::canonicalAccount($this->config['fio_account']) !== '' &&
            function_exists('curl_init');
    }

    public function settings(): array
    {
        $price = $this->store->transaction(function (array $state) {
            if (empty($this->config['cash_pin'])) $this->store->operatorPin();
            return $this->unitPrice($state);
        });
        return ['ready' => $this->configured(),
            'price' => $price, 'rate' => $price / self::OFFER_MINUTES, 'options' => [self::OFFER_MINUTES]];
    }

    private function unitPrice(array $state): int
    {
        return $state['unit_price'] ?? $this->config['rate'] * self::OFFER_MINUTES;
    }

    public function setPrice(array $input): array
    {
        $this->authorizeOperator($input['pin'] ?? null);
        $price = $input['price'] ?? null;
        if (!is_int($price) || $price < 1 || $price > 4999999) throw new InvalidArgumentException();
        $this->store->transaction(static function (array &$state) use ($price) {
            $state['unit_price'] = $price;
        });
        return ['price' => $price];
    }

    private function authorizeOperator($pin): void
    {
        $allowed = $this->store->transaction(function (array &$state) use ($pin) {
            $now = time();
            $attempts = $state['cash_attempts'] ?? ['since'=>0,'count'=>0];
            if ($now - $attempts['since'] >= 300) $attempts = ['since'=>$now,'count'=>0];
            if ($attempts['count'] >= 5) return false;
            $expected = (string)($this->config['cash_pin'] ?? '');
            if ($expected === '') $expected = $this->store->operatorPin();
            if (is_string($pin) && hash_equals($expected, $pin)) {
                unset($state['cash_attempts']);
                return true;
            }
            $attempts['count']++;
            $state['cash_attempts'] = $attempts;
            return false;
        });
        if (!$allowed) throw new DomainException();
    }

    public function handle(string $action, array $input): array
    {
        $id = $input['ticket'] ?? '';
        if (!is_string($id) || !preg_match('/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/D', $id)) {
            throw new InvalidArgumentException();
        }
        if ($action === 'cash') $this->authorizeOperator($input['pin'] ?? null);
        $ticket = hash('sha256', $id);
        $today = new DateTimeImmutable('today', new DateTimeZone('Europe/Prague'));
        $day = $today->format('Y-m-d');
        $since = $today->modify('-7 days')->format('Y-m-d');
        $account = $this->config['fio_account'];
        $issue = '';
        $from = $this->store->transaction(function (array &$state) use ($action,$input,$ticket,$day,$since,$account,&$issue) {
            if (!isset($state['rows'][$ticket])) {
                if (!in_array($action, ['create','cash'], true)) throw new OutOfBoundsException();
                if ($action !== 'cash' && !$this->configured()) throw new RuntimeException();
                $station = $input['station'] ?? null;
                $minutes = self::OFFER_MINUTES;
                $cars = $input['cars'] ?? 1;
                if (!in_array($cars, [1, 2], true)) throw new InvalidArgumentException();
                if (!is_int($station) || $station < 1 || $station > 9999) throw new InvalidArgumentException();
                $used = array_column($state['rows'], 'vs');
                do {
                    $vs = (string)random_int(1,9) . str_pad((string)random_int(0,999999999),9,'0',STR_PAD_LEFT);
                } while (in_array($vs, $used, true));
                $state['rows'][$ticket] = ['vs'=>$vs,'station'=>$station,'minutes'=>$minutes,
                    'cars'=>$cars,'amount'=>$this->unitPrice($state)*$cars,'account_display'=>$account,
                    'note'=>'DAR MINI AUTO '.$vs,'created_day'=>$day,'requested'=>false,
                    'movement'=>null,'ends_at'=>null];
            }
            $row = &$state['rows'][$ticket];
            if (isset($input['vs']) && $input['vs'] !== $row['vs']) throw new OutOfBoundsException();
            if ($action === 'cash' && ($row['method'] ?? '') !== 'cash') {
                if ($row['requested'] || $row['movement'] !== null) throw new InvalidArgumentException();
                $row['method'] = 'cash';
                $row['movement'] = 'cash:'.$row['vs'];
                $row['paid_halers'] = $row['amount']*100;
            }
            if ($row['movement'] !== null) return null;
            if (!$this->configured() || $row['account_display'] !== $account) {
                $issue = 'Automatické ověření není dostupné. Ukažte obsluze variabilní symbol.';
                return null;
            }
            if ($row['created_day'] < $since) {
                $issue = 'Starší platbu dohledá obsluha podle variabilního symbolu.';
                return null;
            }
            if ($action !== 'check') return null;
            $row['requested'] = true;
            if ($state['next_check'] > time()) return null;
            $state['next_check'] = time()+60;
            $oldest = $day;
            foreach ($state['rows'] as $candidate) {
                if ($candidate['requested'] && $candidate['movement'] === null &&
                    $candidate['account_display'] === $account && $candidate['created_day'] >= $since) {
                    $oldest = min($oldest, $candidate['created_day']);
                }
            }
            return $oldest;
        });
        // The slow bank request is outside the lock. Other tablets can keep using the file.
        if ($from !== null) $this->poll($from,$day);
        $row = $this->store->transaction(function (array &$state) use ($ticket,$action,$input,&$issue) {
            $row = &$state['rows'][$ticket];
            if ($action === 'start' && $row['movement'] === null) throw new InvalidArgumentException();
            if ($action === 'finish') {
                if ($row['ends_at'] === null) throw new InvalidArgumentException();
                $row['ends_at'] = min($row['ends_at'], time());
            }
            $revision = $row['revision'] ?? 0;
            $current = ($input['revision'] ?? 0) === $revision;
            if ($action === 'start' && $current && $row['ends_at'] === null) {
                $row['revision'] = $revision+1;
                $row['ends_at'] = time()+($row['remaining_seconds'] ?? $row['ride_seconds'] ?? min(self::MAX_MINUTES,(int)$row['minutes'])*60);
            }
            if ($row['movement'] === null && $action === 'check' && !$issue && $state['failed']) {
                $issue = 'Výpis se nepodařilo ověřit. Zkusíme to znovu za minutu.';
            }
            return $row;
        });
        $amount = (int)$row['amount'];
        $payload = !$issue && !$row['requested'] && $row['movement'] === null
            ? BankTransferPayment::qrPayloadForAccount($row['account_display'],$amount,$row['vs']).'*MSG:'.$row['note']
            : null;
        return ['vs'=>$row['vs'], 'account'=>$row['account_display'], 'cars'=>$row['cars'] ?? 1, 'note'=>$row['note'], 'amount'=>$amount, 'minutes'=>(int)$row['minutes'],
            'revision'=>$row['revision'] ?? 0,
            'rideSeconds'=>$row['remaining_seconds'] ?? $row['ride_seconds'] ?? min(self::MAX_MINUTES,(int)$row['minutes'])*60,
            'paidHalers'=>$row['paid_halers'] ?? null,
            'readyToStart'=>$row['movement'] !== null && $row['ends_at'] === null,
            'requested'=>(bool)$row['requested'], 'issue'=>$issue, 'payload'=>$payload,
            'end'=>$row['ends_at'] === null ? null : ((int)$row['ends_at'])*1000, 'now'=>time()*1000];
    }

    private function poll(string $since, string $today): void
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
                $rate = intdiv($quotedHalers, (int)$row['minutes']);
                $paid = $movement['halers'];
                $billable = min($paid, self::MAX_MINUTES*$rate);
                $seconds = max(1, intdiv($billable*60, $rate));
                $state['rows'][$ticket]['ride_seconds'] = min(self::MAX_MINUTES*60, $seconds);
                $state['rows'][$ticket]['paid_halers'] = $paid;
                $state['rows'][$ticket]['movement'] = $movement['id'];
                $used[$movement['id']] = true;
                unset($pending[$movement['vs']]);
            }
            $state['failed'] = false;
        });
    }
}
