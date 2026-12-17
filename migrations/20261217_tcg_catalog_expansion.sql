-- Additive: preserve English Pokémon's existing tcg_cards and collection IDs.
-- Additional games and languages need flexible card categories and scoped IDs.
CREATE TABLE IF NOT EXISTS tcg_catalog_cards (
  card_id INTEGER PRIMARY KEY REFERENCES cards(id) ON DELETE CASCADE,
  source_card_id TEXT NOT NULL,
  category TEXT NOT NULL,
  rarity TEXT,
  types_json TEXT NOT NULL DEFAULT '[]',
  variants_json TEXT NOT NULL DEFAULT '[]',
  image_base TEXT,
  print_label TEXT
);
INSERT OR IGNORE INTO sports(name,slug,sort_order) VALUES
 ('One Piece','one-piece',17),
 ('Disney Lorcana','lorcana',18),
 ('Magic: The Gathering','magic-the-gathering',19);
INSERT OR IGNORE INTO manufacturers(name,slug) VALUES
 ('Bandai','bandai'),
 ('Ravensburger','ravensburger'),
 ('Wizards of the Coast','wizards-of-the-coast');

-- Fast exact matching for large catalogs, without indexing sports variations.
CREATE INDEX IF NOT EXISTS idx_cards_tcg_printing ON cards(product_id,variation) WHERE variation GLOB 'tcg-catalog:*';
