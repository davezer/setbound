-- Pokémon pilot. Additive only: no existing product/card/collection row is changed.
CREATE TABLE IF NOT EXISTS tcg_products (
  product_id INTEGER PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  source_key TEXT NOT NULL,
  external_set_id TEXT NOT NULL,
  language TEXT NOT NULL,
  series TEXT NOT NULL,
  official_count INTEGER NOT NULL CHECK(official_count > 0),
  source_total INTEGER NOT NULL CHECK(source_total > 0),
  fetched_at TEXT NOT NULL,
  UNIQUE(source_key, external_set_id, language)
);

CREATE TABLE IF NOT EXISTS tcg_cards (
  card_id INTEGER PRIMARY KEY REFERENCES cards(id) ON DELETE CASCADE,
  source_card_id TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL CHECK(category IN ('Pokémon','Trainer','Energy')),
  rarity TEXT,
  types_json TEXT NOT NULL DEFAULT '[]',
  variants_json TEXT NOT NULL DEFAULT '[]'
);

INSERT OR IGNORE INTO sports (name,slug,sort_order) VALUES ('Pokémon','pokemon',16);
INSERT OR IGNORE INTO manufacturers (name,slug) VALUES ('The Pokémon Company','pokemon-company');
