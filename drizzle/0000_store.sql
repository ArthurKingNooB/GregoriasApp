CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  details TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('set', 'mix')),
  price INTEGER NOT NULL CHECK (price >= 0),
  status TEXT NOT NULL CHECK (status IN ('draft', 'published', 'archived')),
  demo INTEGER NOT NULL DEFAULT 0,
  featured INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS inventory (
  product_id TEXT NOT NULL REFERENCES products(id),
  variant TEXT NOT NULL,
  available INTEGER NOT NULL CHECK (available >= 0),
  enabled INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (product_id, variant)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS store_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  config TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  receipt TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('demo', 'live')),
  payment TEXT NOT NULL CHECK (payment IN ('pending', 'paid', 'canceled', 'review', 'refunded')),
  fulfillment TEXT NOT NULL DEFAULT 'new' CHECK (fulfillment IN ('new', 'prepared', 'sent', 'delivered')),
  total INTEGER NOT NULL CHECK (total > 0),
  customer TEXT NOT NULL,
  delivery TEXT NOT NULL,
  items TEXT NOT NULL,
  provider_id TEXT UNIQUE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS order_inventory (
  order_id TEXT NOT NULL REFERENCES orders(id),
  product_id TEXT NOT NULL,
  variant TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (order_id, product_id, variant),
  FOREIGN KEY (product_id, variant) REFERENCES inventory(product_id, variant)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS orders_status ON orders(mode, payment, expires_at);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS reserve_inventory AFTER INSERT ON order_inventory
BEGIN
  UPDATE inventory
  SET available = CASE WHEN enabled = 1 THEN available - NEW.quantity ELSE -1 END
  WHERE product_id = NEW.product_id AND variant = NEW.variant;
  UPDATE products SET version = version + 1 WHERE id = NEW.product_id;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS release_inventory AFTER UPDATE OF payment ON orders
WHEN OLD.payment = 'pending' AND NEW.payment = 'canceled'
BEGIN
  UPDATE inventory
  SET available = available + (
    SELECT quantity FROM order_inventory AS line
    WHERE line.order_id = NEW.id AND line.product_id = inventory.product_id
      AND line.variant = inventory.variant
  )
  WHERE EXISTS (
    SELECT 1 FROM order_inventory AS line
    WHERE line.order_id = NEW.id AND line.product_id = inventory.product_id
      AND line.variant = inventory.variant
  );
  UPDATE products SET version = version + 1 WHERE id IN (SELECT product_id FROM order_inventory WHERE order_id = NEW.id);
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS protect_order_prices BEFORE INSERT ON orders
WHEN EXISTS (
  SELECT 1 FROM json_each(NEW.items) AS line
  LEFT JOIN products AS p ON p.id = json_extract(line.value,'$.id')
  WHERE p.id IS NULL OR p.status != 'published' OR p.price != json_extract(line.value,'$.price')
     OR (NEW.mode = 'live' AND p.demo = 1)
)
BEGIN
  SELECT RAISE(ABORT,'catalog_changed');
END;
