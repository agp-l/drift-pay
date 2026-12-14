<?php
declare(strict_types=1);

use SimpleStore\Checkout\BankTransferPayment;
use SimpleStore\Checkout\FioStatementClient;
use SimpleStore\Checkout\FioTransferMatcher;

require_once __DIR__.'/PaymentReconciler.php';

/** Issues ride tickets and applies payment and ride transitions under the store lock. */
final class Donations
{
    public const OFFER_MINUTES = 10;
    public const MAX_MINUTES = 15;

    private PaymentReconciler $reconciler;

    public function __construct(private FileStore $store, private array $config, FioStatementClient $bank)
    {
        $this->reconciler = new PaymentReconciler($store, $config, $bank);
    }

    public function configured(): bool
    {
        return FioStatementClient::validToken($this->config['fio_token']) &&
            FioTransferMatcher::canonicalAccount($this->config['fio_account']) !== '' &&
            function_exists('curl_init');
    }

    public function settings(): array
    {
        $settings = $this->store->transaction(function (array $state) {
            if (empty($this->config['cash_pin'])) $this->store->operatorPin();
            return ['price'=>$this->unitPrice($state), 'capacity'=>$state['capacity'] ?? 2];
        });
        return $settings + ['ready' => $this->configured(),
            'rate' => $settings['price'] / self::OFFER_MINUTES, 'options' => [self::OFFER_MINUTES]];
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
        $capacity = $input['capacity'] ?? null;
        if (array_key_exists('capacity', $input) && (!is_int($capacity) || $capacity < 1 || $capacity > 12)) {
            throw new InvalidArgumentException();
        }
        return $this->store->transaction(static function (array &$state) use ($price, $capacity) {
            $state['unit_price'] = $price;
            if ($capacity !== null) $state['capacity'] = $capacity;
            return ['price'=>$price, 'capacity'=>$state['capacity'] ?? 2];
        });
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

    private function newRide(array $state, array $input, string $day): array
    {
        $station = $input['station'] ?? null;
        $minutes = self::OFFER_MINUTES;
        $cars = $input['cars'] ?? 1;
        $capacity = $state['capacity'] ?? 2;
        if (!is_int($cars) || $cars < 1 || $cars > $capacity) throw new InvalidArgumentException();
        $slots = $input['slots'] ?? null;
        if ($cars * $this->unitPrice($state) > 9999999) throw new InvalidArgumentException();
        if ($slots !== null) {
            if (!is_array($slots) || count($slots) !== $cars) throw new InvalidArgumentException();
            if (array_keys($slots) !== range(0, $cars - 1)) throw new InvalidArgumentException();
            foreach ($slots as $slot) {
                if (!is_int($slot) || $slot < 1 || $slot > $capacity) throw new InvalidArgumentException();
            }
            if (count(array_unique($slots)) !== $cars) throw new InvalidArgumentException();
        } elseif ($cars > 2) throw new InvalidArgumentException();
        if (!is_int($station) || $station < 1 || $station > 9999) throw new InvalidArgumentException();
        $used = array_column($state['rows'], 'vs');
        do {
            $vs = (string)random_int(1,9) . str_pad((string)random_int(0,999999999),9,'0',STR_PAD_LEFT);
        } while (in_array($vs, $used, true));
        return ['vs'=>$vs,'station'=>$station,'minutes'=>$minutes,
            'cars'=>$cars,'slots'=>$slots,'amount'=>$this->unitPrice($state)*$cars,'account_display'=>$this->config['fio_account'],
            'note'=>'DAR MINI AUTO '.$vs,'created_day'=>$day,'requested'=>false,
            'movement'=>null,'ends_at'=>null];
    }

    private static function duration(array $row): int
    {
        return $row['remaining_seconds'] ?? $row['ride_seconds'] ?? min(self::MAX_MINUTES,(int)$row['minutes'])*60;
    }

    /** All confirmed riders start at the same instant, for their own paid duration. */
    public function startRace(array $input): array
    {
        $tickets = $input['tickets'] ?? null;
        if (!is_array($tickets) || count($tickets) < 2 || count($tickets) > 12) throw new InvalidArgumentException();
        $keys = array_map([self::class, 'ticketKey'], $tickets);
        if (count(array_unique($keys)) !== count($keys)) throw new InvalidArgumentException();
        sort($keys);
        $group = hash('sha256', implode('', $keys));
        return $this->store->transaction(static function (array &$state) use ($keys, $group) {
            $station = null;
            $now = time();
            foreach ($keys as $key) {
                $row = $state['rows'][$key] ?? null;
                if (!$row || $row['movement'] === null ||
                    ($row['ends_at'] !== null && ($row['start_group'] ?? null) !== $group) ||
                    ($station !== null && $row['station'] !== $station)) throw new InvalidArgumentException();
                $station = $row['station'];
            }
            $ends = [];
            foreach ($keys as $key) {
                $row = &$state['rows'][$key];
                if ($row['ends_at'] === null) {
                    $row['ends_at'] = $now + self::duration($row);
                    $row['start_group'] = $group;
                    $row['revision'] = ($row['revision'] ?? 0) + 1;
                }
                $ends[$row['vs']] = $row['ends_at'] * 1000;
                unset($row);
            }
            return ['now'=>$now*1000, 'ends'=>$ends];
        });
    }

    public function handle(string $action, array $input): array
    {
        $ticket = self::ticketKey($input['ticket'] ?? null);
        if ($action === 'cash') $this->authorizeOperator($input['pin'] ?? null);
        $today = new DateTimeImmutable('today', new DateTimeZone('Europe/Prague'));
        $day = $today->format('Y-m-d');
        $since = $today->modify('-7 days')->format('Y-m-d');
        $account = $this->config['fio_account'];
        $issue = '';
        $manualReview = false;
        $from = $this->store->transaction(function (array &$state) use ($action,$input,$ticket,$day,$since,$account,&$issue,&$manualReview) {
            if (!isset($state['rows'][$ticket])) {
                if (!in_array($action, ['create','cash'], true)) throw new OutOfBoundsException();
                if ($action !== 'cash' && !$this->configured()) throw new RuntimeException();
                $state['rows'][$ticket] = $this->newRide($state, $input, $day);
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
            if ($action === 'check') $row['requested'] = true;
            if (!$this->configured() || $row['account_display'] !== $account) {
                $manualReview = true;
                $issue = 'Automatické ověření není dostupné. Ukažte obsluze variabilní symbol.';
                return null;
            }
            if ($row['created_day'] < $since) {
                $manualReview = true;
                $issue = 'Starší platbu dohledá obsluha podle variabilního symbolu.';
                return null;
            }
            if ($action !== 'check') return null;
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
        if ($from !== null) $this->reconciler->poll($from, $day);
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
                $row['ends_at'] = time()+self::duration($row);
            }
            if ($row['movement'] === null && $row['requested'] && !$issue && $state['failed']) {
                $issue = 'Výpis se nepodařilo ověřit. Zkusíme to znovu za minutu.';
            }
            return $row;
        });
        return $this->receipt($row, $issue, $manualReview);
    }

    private static function ticketKey(mixed $id): string
    {
        if (!is_string($id) || !preg_match('/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/D', $id)) {
            throw new InvalidArgumentException();
        }
        return hash('sha256', $id);
    }

    /** Rebuild the public receipt from persisted state, also on retries and page reloads. */
    private function receipt(array $row, string $issue, bool $manualReview): array
    {
        $amount = (int)$row['amount'];
        $payload = !$issue && !$row['requested'] && $row['movement'] === null
            ? BankTransferPayment::qrPayloadForAccount($row['account_display'],$amount,$row['vs']).'*MSG:'.$row['note']
            : null;
        return [
            'vs'=>$row['vs'],
            'account'=>$row['account_display'],
            'cars'=>$row['cars'] ?? 1,
            'slots'=>$row['slots'] ?? null,
            'note'=>$row['note'],
            'amount'=>$amount,
            'minutes'=>(int)$row['minutes'],
            'revision'=>$row['revision'] ?? 0,
            'rideSeconds'=>self::duration($row),
            'paidHalers'=>$row['paid_halers'] ?? null,
            'readyToStart'=>$row['movement'] !== null && $row['ends_at'] === null,
            'requested'=>(bool)$row['requested'],
            'issue'=>$issue,
            'manualReview'=>$manualReview,
            'payload'=>$payload,
            'end'=>$row['ends_at'] === null ? null : ((int)$row['ends_at'])*1000,
            'now'=>time()*1000,
        ];
    }

}
