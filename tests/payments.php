<?php
declare(strict_types=1);

use SimpleStore\Checkout\FioStatementClient;

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require_once __DIR__.'/../private/FileStore.php';
require_once __DIR__.'/../private/Donations.php';
foreach (glob(__DIR__.'/../private/fio/*.php') as $file) require_once $file;

function verify(bool $condition, string $message): void
{
    if (!$condition) throw new RuntimeException($message);
}

$directory = sys_get_temp_dir().'/ride-test-'.bin2hex(random_bytes(6));
$store = new FileStore($directory);
$config = require __DIR__.'/../private/config.example.php';
$config['fio_token'] = str_repeat('T', 64);
$config['cash_pin'] = 'test';
$calls = 0;
$response = [429, ''];
$client = new FioStatementClient(static function () use (&$calls, &$response) {
    $calls++;
    return $response;
});
$service = new Donations($store, $config, $client);
$input = ['ticket'=>'00000000-0000-0000-0000-000000000001', 'cars'=>2, 'station'=>1];
try {
    verify($service->settings()['capacity'] === 2, 'Default capacity');
    $service->setPrice(['price'=>50, 'capacity'=>4, 'pin'=>'test']);
    try {
        $service->setPrice(['price'=>99, 'capacity'=>13, 'pin'=>'test']);
        throw new RuntimeException('Invalid capacity accepted');
    } catch (InvalidArgumentException $expected) {}
    verify($service->settings()['capacity'] === 4 && $service->settings()['price'] === 50, 'Atomic settings update');
    foreach ([3,4] as $count) {
        $request = ['ticket'=>sprintf('00000000-0000-0000-0000-%012d', 10+$count),
            'station'=>1, 'cars'=>$count, 'slots'=>range(1,$count)];
        $groupQuote = $service->handle('create',$request);
        verify($groupQuote['amount'] === 50*$count && $groupQuote['slots'] === $request['slots'], 'Group amount and slots');
        verify($service->handle('resume',$request)['slots'] === $request['slots'], 'Restored group');
    }
    try {
        $service->handle('create', $input + ['slots'=>['first'=>1, 'second'=>2]]);
        throw new RuntimeException('Slot map accepted instead of a list');
    } catch (InvalidArgumentException $expected) {}
    $quote = $service->handle('create', $input);
    verify($quote['amount'] === 100 && $calls === 0, 'Two-car quote');
    $service->setPrice(['price'=>75, 'pin'=>'test']);
    verify($service->settings()['capacity'] === 4, 'Price-only update preserves capacity');
    $pending = $service->handle('check', $input);
    verify($pending['requested'] && !$pending['readyToStart'] && $pending['issue'] !== '', 'Bank unavailable');
    $pending = $service->handle('resume', $input);
    verify($pending['vs'] === $quote['vs'] && $pending['issue'] !== '', 'Pending receipt after reload');
    $service->handle('check', $input);
    verify($calls === 1, 'Shared bank cooldown');

    $entry = [];
    foreach ([0=>(new DateTimeImmutable('today', new DateTimeZone('Europe/Prague')))->format('Y-m-d'), 1=>50, 5=>$quote['vs'], 14=>'CZK', 22=>123] as $i=>$value) {
        $entry['column'.$i] = ['value'=>$value];
    }
    $info = ['accountId'=>'2202313207','bankId'=>'2010','currency'=>'CZK','iban'=>'CZ3820100000002202313207'];
    $response = [200, json_encode(['accountStatement'=>['info'=>$info,'transactionList'=>['transaction'=>[$entry, $entry]]]], JSON_THROW_ON_ERROR)];
    $store->transaction(static function (array &$state) { $state['next_check'] = 0; });
    $paid = $service->handle('check', $input);
    verify($paid['readyToStart'] && $paid['rideSeconds'] === 300 && $paid['end'] === null, 'Delayed partial payment at original tariff');
    $second = ['ticket'=>'00000000-0000-0000-0000-000000000002', 'station'=>1, 'cars'=>1];
    $service->handle('create', $second);
    foreach (['start', 'finish'] as $action) {
        try {
            $service->handle($action, $second);
            throw new RuntimeException("Unpaid ride accepted ".$action);
        } catch (InvalidArgumentException $expected) {}
    }
    try {
        $service->handle('cash', $second + ['pin'=>'incorrect']);
        throw new RuntimeException('Invalid operator PIN accepted');
    } catch (DomainException $expected) {}
    verify(!$service->handle('resume', $second)['readyToStart'], 'Rejected cash leaves ticket unpaid');
    $group = ['tickets'=>[$input['ticket'], $second['ticket']]];
    try {
        $service->startRace($group);
        throw new RuntimeException('An unpaid rider was allowed to start');
    } catch (InvalidArgumentException $expected) {}
    verify($service->handle('resume', $input)['readyToStart'], 'No partial start');
    $cash = $service->handle('cash', $second + ['pin'=>'test']);
    $retried = $service->handle('cash', $second + ['pin'=>'test']);
    verify($retried['vs'] === $cash['vs'] && $retried['end'] === null && $retried['readyToStart'], 'Cash retry before start');
    $race = $service->startRace($group);
    $firstRide = $service->handle('resume', $input);
    $secondRide = $service->handle('resume', $second);
    verify($firstRide['end'] - 300000 === $secondRide['end'] - 600000, 'Same start, distinct durations');
    verify($race['ends'] === $service->startRace($group)['ends'], 'Safe group retry');
    $start = $service->handle('start', $input);
    $again = $service->handle('start', $input);
    verify($start['end'] === $again['end'] && $calls === 2, 'Duplicate start');
    $finished = $service->handle('finish', $input);
    verify($finished['end'] <= $finished['now'], 'Early finish');
    echo "Payment lifecycle OK\n";
} finally {
    foreach (glob($directory.'/*') as $file) unlink($file);
    if (is_dir($directory)) rmdir($directory);
}
