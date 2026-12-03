ALTER TABLE cases ADD COLUMN total_price bigint CHECK (total_price >= 0);
