-- Additive; original card/product/collection IDs and manual R2 images remain untouched.
ALTER TABLE tcg_products ADD COLUMN logo_url TEXT;
ALTER TABLE tcg_products ADD COLUMN artwork_enabled INTEGER NOT NULL DEFAULT 0 CHECK(artwork_enabled IN (0,1));
ALTER TABLE tcg_cards ADD COLUMN image_base TEXT;
