<?php
declare(strict_types=1);

/** One local filesystem shared by all PHP requests serving this installation. */
final class FileStore
{
    private const PREFIX = "<?php exit; ?>\n";
    public function __construct(private string $dir) {}

    /** Called under the store lock. The owner can read this PHP file through FTP. */
    public function operatorPin(): string
    {
        $path = $this->dir.'/cash-pin.php';
        if (!is_file($path)) {
            $pin = (string)random_int(10000000, 99999999);
            $tmp = $this->dir.'/pin-'.bin2hex(random_bytes(12)).'.php';
            $data = "<?php return '".$pin."';\n";
            try {
                if (file_put_contents($tmp, $data) !== strlen($data) || !rename($tmp, $path)) {
                    throw new RuntimeException('PIN nelze uložit.');
                }
            } finally {
                if (is_file($tmp)) unlink($tmp);
            }
        }
        return require $path;
    }

    public function transaction(callable $work)
    {
        if (!is_dir($this->dir) && !@mkdir($this->dir, 0700, true) && !is_dir($this->dir)) {
            throw new RuntimeException('Adresář evidence není zapisovatelný.');
        }
        // Keep a stable lock inode while the data file itself is replaced atomically.
        $lock = fopen($this->dir.'/store.lock', 'c');
        if (!$lock) throw new RuntimeException('Zámek evidence není dostupný.');
        $tmp = null;
        try {
            if (!flock($lock, LOCK_EX)) throw new RuntimeException('Zámek evidence selhal.');
            $path = $this->dir.'/donations.php';
            clearstatcache(true, $path);
            $fresh = !file_exists($path);
            $state = ['version'=>1, 'rows'=>[], 'next_check'=>0, 'failed'=>false];
            if (!$fresh) {
                $raw = file_get_contents($path);
                if (!is_string($raw) || !str_starts_with($raw, self::PREFIX)) throw new RuntimeException('Poškozená evidence.');
                $state = json_decode(substr($raw, strlen(self::PREFIX)), true, 512, JSON_THROW_ON_ERROR);
                if (($state['version'] ?? null) !== 1 || !is_array($state['rows'] ?? null) ||
                    !is_int($state['next_check'] ?? null) || !is_bool($state['failed'] ?? null)) {
                    throw new RuntimeException('Neplatný formát evidence.');
                }
            }
            $before = $state;
            $result = $work($state);
            if ($fresh || $before !== $state) {
                $data = self::PREFIX.json_encode($state, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE)."\n";
                $tmp = $this->dir.'/write-'.bin2hex(random_bytes(12)).'.php';
                if (file_put_contents($tmp, $data) !== strlen($data) || !rename($tmp, $path)) {
                    throw new RuntimeException('Zápis evidence se nezdařil.');
                }
                $tmp = null;
            }
            return $result;
        } finally {
            if ($tmp !== null && file_exists($tmp)) unlink($tmp);
            fclose($lock);
        }
    }
}
