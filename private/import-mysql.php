<?php
declare(strict_types=1);

// Optional one-time import for installations already running the previous release.
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require __DIR__.'/FileStore.php';
try {
    $config = require __DIR__.'/config.php';
    $db = new PDO($config['dsn'], $config['db_user'], $config['db_password'], [
        PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC
    ]);
    $store = new FileStore($config['data_dir'] ?? __DIR__.'/data');
    $count = $store->transaction(static function (array &$state) use ($db) {
        if ($state['rows'] || $state['next_check']) throw new RuntimeException('Cílová evidence už obsahuje data.');
        $db->beginTransaction();
        $poll = $db->query('SELECT next_check,failed FROM mini_auto_bank_poll WHERE id=1')->fetch();
        if (!$poll) throw new RuntimeException('Chybí údaje kontroly Fio.');
        foreach ($db->query('SELECT * FROM mini_auto_donations') as $row) {
            $ticket = $row['ticket'];
            unset($row['ticket']);
            foreach (['minutes','station','amount'] as $field) $row[$field] = (int)$row[$field];
            $row['requested'] = (bool)$row['requested'];
            if ($row['ends_at'] !== null) $row['ends_at'] = (int)$row['ends_at'];
            $state['rows'][$ticket] = $row;
        }
        $db->commit();
        $state['next_check'] = (int)$poll['next_check'];
        $state['failed'] = (bool)$poll['failed'];
        return count($state['rows']);
    });
    echo "Převedené dary: $count\n";
} catch (Throwable $e) {
    fwrite(STDERR,"Import selhal. Ověřte původní konfiguraci MySQL, tabulky a prázdnou cílovou evidenci.\n");
    exit(1);
}
