import { createServer } from "node:http";
import { Readable } from "node:stream";
import { DatabaseSync } from "node:sqlite";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomBytes } from "node:crypto";

const MOCK_EMAIL = "admin@gregorias.local";
const COOKIE_NAME = "gregorias_preview";

function database(sql) {
  return {
    prepare(query) {
      const stmt = sql.prepare(query);
      function bound(args) {
        return {
          first:async () => stmt.get(...args) || null,
          all:async () => ({results:stmt.all(...args)}),
          run:async () => ({meta:{changes:Number(stmt.run(...args).changes)}}),
          execute:() => ({results:stmt.all(...args)}),
        };
      }
      return {...bound([]),bind:(...args)=>bound(args)};
    },
    async batch(statements) {
      sql.exec("BEGIN IMMEDIATE");
      try {
        const result = statements.map((statement)=>statement.execute());
        sql.exec("COMMIT");
        return result;
      } catch (error) {
        sql.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

export async function localEnvironment(directory, overrides={}) {
  await mkdir(join(directory,"media"),{recursive:true});
  const sql = new DatabaseSync(join(directory,"gregorias.sqlite"));
  sql.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000");
  const migrations = new URL("../drizzle/",import.meta.url);
  for (const file of (await readdir(migrations)).filter((f)=>f.endsWith(".sql")).sort()) {
    sql.exec(await readFile(new URL(file,migrations),"utf8"));
  }
  const bucket = {
    async put(key,bytes,options) {
      await writeFile(join(directory,"media",key),bytes);
      await writeFile(join(directory,"media",key + ".type"),options.httpMetadata.contentType);
    },
    async get(key) {
      try {
        const contentType = await readFile(join(directory,"media",key + ".type"),"utf8");
        return {body:await readFile(join(directory,"media",key)),httpMetadata:{contentType}};
      } catch (error) {
        if (error.code === "ENOENT") return null;
        throw error;
      }
    },
  };
  return {
    env:{DB:database(sql),MEDIA:bucket,GREGORIAS_ADMIN_EMAIL:MOCK_EMAIL,...overrides},
    close:()=>sql.close(),
  };
}

export function localServer(worker,env) {
  const session = randomBytes(24).toString("hex");
  return createServer(async (incoming,outgoing) => {
    try {
      const host = incoming.headers.host || "";
      if (!/^127\.0\.0\.1(?::\d+)?$/.test(host)) {
        outgoing.writeHead(403).end("Abrí la dirección 127.0.0.1 de la terminal.");
        return;
      }
      const origin = "http://" + host;
      const url = new URL(incoming.url || "/",origin);
      if (url.origin !== origin) {
        outgoing.writeHead(403).end();
        return;
      }
      if (["/signin-with-chatgpt","/signout-with-chatgpt"].includes(url.pathname)) {
        if (incoming.method !== "GET" || incoming.headers["sec-fetch-site"] === "cross-site") {
          outgoing.writeHead(403).end();
          return;
        }
        const enter = url.pathname === "/signin-with-chatgpt";
        const dest = url.searchParams.get("return_to") === "/admin" ? "/admin" : "/";
        outgoing.writeHead(303,{
          "set-cookie":COOKIE_NAME + "=" + (enter ? session : "") + "; Path=/; HttpOnly; SameSite=Strict" + (enter ? "" : "; Max-Age=0"),
          "location":dest,
          "cache-control":"no-store",
        }).end();
        return;
      }
      const headers = new Headers();
      for (const [key,value] of Object.entries(incoming.headers)) {
        if (!key.startsWith("oai-authenticated-user-") && value !== undefined) headers.set(key,Array.isArray(value) ? value.join(", ") : value);
      }
      if ((incoming.headers.cookie || "").split(/;\s*/).includes(COOKIE_NAME + "=" + session)) {
        headers.set("oai-authenticated-user-id","gregorias-local-admin");
        headers.set("oai-authenticated-user-email",MOCK_EMAIL);
      }
      const payload = ["GET","HEAD"].includes(incoming.method) ? undefined : Readable.toWeb(incoming);
      const request = new Request(url,{method:incoming.method,headers,body:payload,...(payload ? {duplex:"half"} : {})});
      const response = await worker.fetch(request,env);
      outgoing.writeHead(response.status,Object.fromEntries(response.headers));
      if (!response.body || incoming.method === "HEAD") outgoing.end();
      else Readable.fromWeb(response.body).pipe(outgoing);
    } catch {
      if (!outgoing.headersSent) outgoing.writeHead(500);
      outgoing.end("No se pudo cargar la tienda.");
    }
  });
}
