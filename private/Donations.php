<?php
declare(strict_types=1);

use SimpleStore\Checkout\BankTransferPayment;
use SimpleStore\Checkout\FioStatementClient;
use SimpleStore\Checkout\FioTransferMatcher;

final class Donations
{
    public function __construct(private PDO $db, private array $config, private FioStatementClient $bank) {}

    private function query(string $sql, array $params = []): PDOStatement
    {
        $statement = $this->db->prepare($sql);
        $statement->execute($params);
        return $statement;
    }

    private function find(string $ticket): ?array
    {
        return $this->query('SELECT * FROM mini_auto_donations WHERE ticket=?', [$ticket])->fetch() ?: null;
    }

    public function configured(): bool
    {
        return FioStatementClient::validToken($this->config['fio_token']) &&
            FioTransferMatcher::canonicalAccount($this->config['fio_account']) !== '' &&
            function_exists('curl_init');
    }

    public function settings(): array
    {
        // Also check that the SQL import was completed.
        $this->query('SELECT ticket FROM mini_auto_donations LIMIT 0');
        $installed = $this->query('SELECT id FROM mini_auto_bank_poll WHERE id=1')->fetchColumn();
        return ['ready' => $this->configured() && (bool)$installed,
            'rate' => $this->config['rate'], 'options' => $this->config['minutes']];
    }

    public function handle(string $action, array $input): array
    {
        $id = $input['ticket'] ?? '';
        if (!is_string($id) || !preg_match('/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/D', $id)) {
            throw new InvalidArgumentException();
        }
        $ticket = hash('sha256', $id);
        $row = $this->find($ticket);
        $today = new DateTimeImmutable('today', new DateTimeZone('Europe/Prague'));
        if (!$row && $action === 'create') {
            if (!$this->configured()) throw new RuntimeException();
            $station = $input['station'] ?? null;
            $minutes = $input['minutes'] ?? null;
            if (!is_int($station) || $station < 1 || $station > 9999 ||
                !in_array($minutes, $this->config['minutes'], true)) throw new InvalidArgumentException();
            for ($attempt = 0; !$row && $attempt < 5; $attempt++) {
                $vs = (string)random_int(1,9) . str_pad((string)random_int(0,999999999),9,'0',STR_PAD_LEFT);
                $this->query('INSERT INTO mini_auto_donations
                    (ticket,vs,station,minutes,amount,account_display,note,created_day)
                    VALUES (?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE ticket=ticket',
                    [$ticket,$vs,$station,$minutes,$minutes*$this->config['rate'],
                     $this->config['fio_account'],'DAR MINI AUTO '.$vs,$today->format('Y-m-d')]);
                $row = $this->find($ticket);
            }
            if (!$row) throw new RuntimeException();
        }
        if (!$row) throw new OutOfBoundsException();

        $issue = '';
        if ($row['movement'] === null) {
            $since = $today->modify('-7 days')->format('Y-m-d');
            if (!$this->configured() || $row['account_display'] !== $this->config['fio_account']) {
                $issue = 'Automatické ověření není dostupné. Ukažte označení daru obsluze.';
            } elseif ($row['created_day'] < $since) {
                $issue = 'Starší dar dohledá obsluha podle označení níže.';
            } elseif ($action === 'check') {
                $this->query('UPDATE mini_auto_donations SET requested=1 WHERE ticket=?', [$ticket]);
                $this->poll($since, $today->format('Y-m-d'));
                if ($this->query('SELECT failed FROM mini_auto_bank_poll WHERE id=1')->fetchColumn()) {
                    $issue = 'Výpis se nepodařilo ověřit. Zkusíme to znovu za minutu.';
                }
                $row = $this->find($ticket);
            }
        }
        if ($row['movement'] !== null && $row['ends_at'] === null) {
            $this->query('UPDATE mini_auto_donations SET ends_at=UNIX_TIMESTAMP()+minutes*60
                WHERE ticket=? AND ends_at IS NULL', [$ticket]);
            $row = $this->find($ticket);
        }
        $amount = (int)$row['amount'];
        $payload = !$issue && !$row['requested'] && $row['movement'] === null
            ? BankTransferPayment::qrPayloadForAccount($row['account_display'],$amount,$row['vs']).'*MSG:'.$row['note']
            : null;
        return ['vs'=>$row['vs'], 'note'=>$row['note'], 'amount'=>$amount, 'minutes'=>(int)$row['minutes'],
            'requested'=>(bool)$row['requested'], 'issue'=>$issue, 'payload'=>$payload,
            'end'=>$row['ends_at'] === null ? null : ((int)$row['ends_at'])*1000, 'now'=>time()*1000];
    }

    private function poll(string $since, string $today): void
    {
        // A single atomic reservation covers all tablets. The Fio client times out after 40 s.
        $reserved = $this->query('UPDATE mini_auto_bank_poll SET next_check=UNIX_TIMESTAMP()+60
            WHERE id=1 AND next_check<=UNIX_TIMESTAMP()');
        if (!$reserved->rowCount()) return;
        $account = $this->config['fio_account'];
        $oldest = $this->query('SELECT MIN(created_day) FROM mini_auto_donations
            WHERE account_display=? AND requested=1 AND movement IS NULL AND created_day>=?', [$account,$since])->fetchColumn();
        if (!$oldest) return;
        try {
            $statement = $this->bank->fetch($this->config['fio_token'], $oldest, $today);
            FioTransferMatcher::account($statement['info'], $account);
        } catch (RuntimeException $error) {
            $this->query('UPDATE mini_auto_bank_poll SET failed=1 WHERE id=1');
            // These two Simple Store classes only expose redacted transport/account diagnostics.
            error_log('Mini auto / Fio: '.$error->getMessage());
            return;
        }
        $this->db->beginTransaction();
        try {
            foreach ($statement['transactions'] as $entry) {
                if (!is_array($entry)) continue;
                $movement = FioTransferMatcher::movement($entry);
                if (!$movement) continue;
                $date = $entry['column0']['value'] ?? null;
                if (is_int($date)) {
                    $date = (new DateTimeImmutable('@'.intdiv($date,1000)))
                        ->setTimezone(new DateTimeZone('Europe/Prague'))->format('Y-m-d');
                }
                if (!is_string($date) || !preg_match('/^\d{4}-\d{2}-\d{2}/', $date)) continue;
                $date = substr($date,0,10);
                if ($date > $today || $date < $since) continue;
                $this->query('UPDATE IGNORE mini_auto_donations SET movement=?
                    WHERE vs=? AND amount=? AND account_display=? AND requested=1
                    AND movement IS NULL AND created_day BETWEEN ? AND ?',
                    [$movement['id'],$movement['vs'],$movement['amount'],$account,$since,$date]);
            }
            $this->query('UPDATE mini_auto_bank_poll SET failed=0 WHERE id=1');
            $this->db->commit();
        } catch (Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
    }
}
