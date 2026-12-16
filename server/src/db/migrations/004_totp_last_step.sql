-- 2단계 인증 사용 기록(마지막으로 쓴 30초 구간)을 users로 옮긴다.
-- users는 JSON 백업에 들어가지 않으므로 백업을 불러와도 인증 상태가 바뀌지 않는다.
ALTER TABLE users ADD COLUMN totp_last_step INTEGER NOT NULL DEFAULT -1;
UPDATE users SET totp_last_step = coalesce((SELECT cast(value AS INTEGER) FROM settings WHERE key = 'totp.last_step'), -1);
DELETE FROM settings WHERE key = 'totp.last_step';
