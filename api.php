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
    require __DIR__.'/private/Donations.php';
    $path = __DIR__.'/private/config.php';
    if (!is_file($path)) reply(503);
    $config = require $path;
    if (!is_int($config['rate']) || $config['rate'] < 1 || !is_array($config['minutes']) || !$config['minutes']) reply(503);
    foreach ($config['minutes'] as $m) {
        if (!is_int($m) || $m < 1 || $m*$config['rate'] > 9999999) reply(503);
    }
    $db = new PDO($config['dsn'], $config['db_user'], $config['db_password'], [
        PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES=>false,
    ]);
    $service = new Donations($db, $config, new FioStatementClient());
    $action = $_GET['action'] ?? '';
    if ($action === 'config' && $_SERVER['REQUEST_METHOD'] === 'GET') reply(200,$service->settings());
    if (!in_array($action, ['create','check','resume'],true)) reply(404);
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') reply(405);
    if (strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0])) !== 'application/json') reply(415);
    $input = json_decode(file_get_contents('php://input',false,null,0,2048),true);
    if (!is_array($input)) reply(400);
    reply(200,$service->handle($action,$input));
} catch (InvalidArgumentException $e) { reply(400); }
catch (OutOfBoundsException $e) { reply(404); }
catch (Throwable $e) { reply(503); }
