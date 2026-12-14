<?php
declare(strict_types=1);

use SimpleStore\Checkout\FioStatementClient;

ini_set('display_errors', '0');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function reply(int $status, array $data = []): void
{
    http_response_code($status);
    echo json_encode($data, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
    exit;
}

try {
    foreach (['BankTransferPayment','FioTransportError','FioStatementClient','FioTransferMatcher'] as $class) {
        require __DIR__.'/private/fio/'.$class.'.php';
    }
    require __DIR__.'/private/FileStore.php';
    require __DIR__.'/private/Donations.php';
    $path = __DIR__.'/private/config.php';
    if (!is_file($path)) reply(503);
    $config = require $path;
    if (!is_int($config['rate'] ?? null) || $config['rate'] < 1 ||
        $config['rate'] * Donations::OFFER_MINUTES > 9999999) reply(503);
    $store = new FileStore($config['data_dir'] ?? __DIR__.'/private/data');
    $service = new Donations($store, $config, new FioStatementClient());
    $action = $_GET['action'] ?? '';
    if ($action === 'config' && $_SERVER['REQUEST_METHOD'] === 'GET') reply(200,$service->settings());
    if (!in_array($action, ['create','check','resume','start','cash','finish','price','raceStart'],true)) reply(404);
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') reply(405);
    if (strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0])) !== 'application/json') reply(415);
    $body = file_get_contents('php://input', false, null, 0, 2049);
    if ($body === false) reply(400);
    if (strlen($body) > 2048) reply(413);
    $input = json_decode($body, true);
    if (!is_array($input)) reply(400);
    if ($action === 'raceStart') reply(200,$service->startRace($input));
    if ($action === 'price') reply(200,$service->setPrice($input));
    reply(200,$service->handle($action,$input));
} catch (InvalidArgumentException $e) { reply(400); }
catch (DomainException $e) { reply(403); }
catch (OutOfBoundsException $e) { reply(404); }
catch (Throwable $e) { reply(503); }
