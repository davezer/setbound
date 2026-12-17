-- Official set count is unknown for some promo collections (source reports 0).
-- Keep existing positive-count constraint and track whether the value is known.
ALTER TABLE tcg_products ADD COLUMN official_count_known INTEGER NOT NULL DEFAULT 1 CHECK(official_count_known IN (0,1));
