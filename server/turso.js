import {readFile} from "node:fs/promises";
import {createClient} from "@libsql/client/web";

const sqlFiles = [
  new URL("../drizzle/0000_store.sql",import.meta.url),
  new URL("../drizzle/0001_hosted_photos.sql",import.meta.url),
  new URL("../drizzle/0002_whatsapp_orders.sql",import.meta.url),
];
const CHUNK_SIZE = 384 * 1024;
const guardedTables = ["products","inventory","store_settings","orders","order_inventory","whatsapp_orders","hosted_photo_chunks"];
const cutoverSchema = [
  `CREATE TABLE IF NOT EXISTS shop_backend (
    id INTEGER PRIMARY KEY CHECK (id=1),
    status TEXT NOT NULL CHECK (status IN ('turso','copying','firestore')),
    lease TEXT NOT NULL DEFAULT '',
    expires_at INTEGER NOT NULL DEFAULT 0
  )`,
  "INSERT OR IGNORE INTO shop_backend (id,status) VALUES (1,'turso')",
  ...guardedTables.flatMap((table)=>["INSERT","UPDATE","DELETE"].map((event)=>
    `CREATE TRIGGER IF NOT EXISTS ${table}_backend_${event.toLowerCase()} BEFORE ${event} ON ${table}
     WHEN EXISTS (SELECT 1 FROM shop_backend WHERE status='firestore' OR (status='copying' AND expires_at>unixepoch()))
     BEGIN SELECT RAISE(ABORT,'storage_cutover'); END`
  )),
];

export function database(client) {
  return {
    prepare(sql) {
      function bind(args) {
        const statement = {sql,args};
        return {
          statement,
          async first() {
            return (await client.execute(statement)).rows[0] ?? null;
          },
          async all() {
            return {results:(await client.execute(statement)).rows};
          },
          async run() {
            return {meta:{changes:(await client.execute(statement)).rowsAffected}};
          },
        };
      }
      return {...bind([]),bind:(...args)=>bind(args)};
    },
    async batch(operations) {
      const statements = operations.map((op)=>op.statement);
      const readOnly = statements.every(({sql})=>/^\s*SELECT\b/i.test(sql));
      const results = await client.batch(statements,readOnly ? "read" : "write");
      return results.map((result)=>({results:result.rows,meta:{changes:result.rowsAffected}}));
    },
  };
}

function media(db) {
  return {
    async put(key, bytes, options) {
      const statements = [];
      for (let offset=0;offset<bytes.byteLength;offset+=CHUNK_SIZE) {
        const part = bytes.slice(offset,offset+CHUNK_SIZE);
        statements.push(db.prepare("INSERT INTO hosted_photo_chunks VALUES (?,?,?,?)")
          .bind(key,statements.length,options.httpMetadata.contentType,part.buffer));
      }
      await db.batch(statements);
    },
    async get(key) {
      const result = await db.prepare(
        "SELECT content_type,bytes FROM hosted_photo_chunks WHERE id=? ORDER BY position"
      ).bind(key).all();
      if (!result.results.length) return null;
      const body = new ReadableStream({
        start(controller) {
          for (const row of result.results) controller.enqueue(new Uint8Array(row.bytes));
          controller.close();
        },
      });
      return {body,httpMetadata:{contentType:result.results[0].content_type}};
    },
  };
}

export async function initialize(client) {
  const migrations = await Promise.all(sqlFiles.map((file)=>readFile(file,"utf8")));
  const statements = migrations.flatMap((sql)=>sql.split(/^\s*--> statement-breakpoint\s*$/m))
    .map((statement)=>statement.trim()).filter(Boolean);
  await client.batch([...statements,...cutoverSchema],"write");
}

export async function storageFromClient(client) {
  try {
    await initialize(client);
    const DB = database(client);
    return {DB,MEDIA:media(DB)};
  } catch (error) {
    client.close();
    throw error;
  }
}

export function openStorage({TURSO_DATABASE_URL,TURSO_AUTH_TOKEN}) {
  return storageFromClient(createClient({url:TURSO_DATABASE_URL,authToken:TURSO_AUTH_TOKEN}));
}
