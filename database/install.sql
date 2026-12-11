CREATE TABLE IF NOT EXISTS mini_auto_donations (
    ticket CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    vs CHAR(10) CHARACTER SET ascii NOT NULL UNIQUE,
    station INT UNSIGNED NOT NULL,
    minutes INT UNSIGNED NOT NULL,
    amount INT UNSIGNED NOT NULL,
    account_display VARCHAR(32) NOT NULL,
    note VARCHAR(60) NOT NULL,
    created_day DATE NOT NULL,
    requested TINYINT NOT NULL DEFAULT 0,
    movement VARCHAR(20) DEFAULT NULL,
    ends_at BIGINT UNSIGNED DEFAULT NULL,
    UNIQUE KEY bank_movement (account_display, movement),
    KEY pending (account_display, requested, movement, created_day)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS mini_auto_bank_poll (
    id TINYINT PRIMARY KEY, next_check BIGINT NOT NULL DEFAULT 0,
    failed TINYINT NOT NULL DEFAULT 0
) ENGINE=InnoDB;
INSERT IGNORE INTO mini_auto_bank_poll (id) VALUES (1);
