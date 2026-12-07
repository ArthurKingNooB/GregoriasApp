CREATE TABLE IF NOT EXISTS whatsapp_orders (
  id TEXT PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  confirmed_at INTEGER,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'canceled')),
  total INTEGER NOT NULL CHECK (total > 0),
  request_items TEXT NOT NULL,
  items TEXT NOT NULL,
  stock TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS whatsapp_orders_recent ON whatsapp_orders(created_at DESC);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS protect_whatsapp_quote BEFORE INSERT ON whatsapp_orders
BEGIN
  SELECT RAISE(ABORT, 'whatsapp_quote_changed') WHERE EXISTS (
    SELECT 1 FROM json_each(NEW.items) AS line
    LEFT JOIN products AS p ON p.id = json_extract(line.value,'$.id')
    WHERE p.id IS NULL OR p.status != 'published' OR p.price != json_extract(line.value,'$.price')
  ) OR EXISTS (
    SELECT 1 FROM json_each(NEW.stock) AS line
    LEFT JOIN inventory AS i ON i.product_id = json_extract(line.value,'$.id')
      AND i.variant = json_extract(line.value,'$.variant') AND i.enabled = 1
    WHERE COALESCE(i.available,0) < json_extract(line.value,'$.quantity')
  );
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS confirm_whatsapp_stock AFTER UPDATE OF status ON whatsapp_orders
WHEN OLD.status = 'pending' AND NEW.status = 'confirmed'
BEGIN
  SELECT RAISE(ABORT, 'whatsapp_stock_changed') WHERE EXISTS (
    SELECT 1 FROM json_each(NEW.stock) AS line
    LEFT JOIN products AS p ON p.id = json_extract(line.value,'$.id')
    LEFT JOIN inventory AS i ON i.product_id = p.id
      AND i.variant = json_extract(line.value,'$.variant') AND i.enabled = 1
    WHERE p.id IS NULL OR p.status != 'published'
       OR COALESCE(i.available,0) < json_extract(line.value,'$.quantity')
  );
  UPDATE inventory SET available = available - (
    SELECT json_extract(line.value,'$.quantity') FROM json_each(NEW.stock) AS line
    WHERE inventory.product_id = json_extract(line.value,'$.id')
      AND inventory.variant = json_extract(line.value,'$.variant')
  )
  WHERE (product_id,variant) IN (
    SELECT json_extract(value,'$.id'),json_extract(value,'$.variant') FROM json_each(NEW.stock)
  );
  UPDATE products SET version = version + 1
  WHERE id IN (SELECT json_extract(value,'$.id') FROM json_each(NEW.stock));
END;
