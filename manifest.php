<?php
declare(strict_types=1);

header('Content-Type: application/manifest+json; charset=utf-8');
$station = filter_input(INPUT_GET, 'auto', FILTER_VALIDATE_INT, [
    'options' => ['min_range' => 1, 'max_range' => 9999],
]);
$start = $station ? './?auto='.$station : './';
echo json_encode([
    'id' => $start,
    'start_url' => $start,
    'scope' => './',
    'name' => 'Pojďte závodit!',
    'short_name' => 'Mini auto',
    'lang' => 'cs',
    'display' => 'standalone',
    'display_override' => ['fullscreen', 'standalone'],
    'background_color' => '#fafbf8',
    'theme_color' => '#2fd35a',
    'icons' => [
        ['src'=>'terminal-icons/terminal-192.png', 'sizes'=>'192x192', 'type'=>'image/png', 'purpose'=>'any maskable'],
        ['src'=>'terminal-icons/terminal-512.png', 'sizes'=>'512x512', 'type'=>'image/png', 'purpose'=>'any maskable'],
    ],
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
