-- 遊戲憑證：閒置時間、下注間隔、重送保護（同一轉重送不會重複下注）
ALTER TABLE game_sessions ADD COLUMN last_at INTEGER;
ALTER TABLE game_sessions ADD COLUMN last_play_ms INTEGER;
ALTER TABLE game_sessions ADD COLUMN last_rid TEXT;
ALTER TABLE game_sessions ADD COLUMN last_resp TEXT;
