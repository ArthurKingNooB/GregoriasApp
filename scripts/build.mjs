import { mkdir, readdir, readFile, writeFile, copyFile } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const types = {
  ".html":"text/html; charset=utf-8", ".css":"text/css; charset=utf-8",
  ".js":"text/javascript; charset=utf-8", ".jpg":"image/jpeg",
  ".png":"image/png", ".woff2":"font/woff2", ".ico":"image/x-icon",
};

async function collect(dir, prefix = "") {
  const files = {};
  for (const file of await readdir(dir,{withFileTypes:true})) {
    const path = join(dir,file.name);
    const webPath = prefix + "/" + file.name;
    if (file.isDirectory()) Object.assign(files,await collect(path,webPath));
    else {
      const type = types[extname(file.name)];
      if (!type) continue;
      const text = /^(text\/|application\/javascript)/.test(type);
      files[webPath] = [type,text ? "text" : "base64",(await readFile(path)).toString(text ? "utf8" : "base64")];
    }
  }
  return files;
}

const files = await collect(join(root,"site"));
const output = join(root,"dist","server","index.js");
const worker = await readFile(join(root,"worker","index.js"),"utf8");
const manifest = ".openai/hosting.json";
await mkdir(dirname(output),{recursive:true});
await mkdir(join(root,"dist",".openai"),{recursive:true});
await mkdir(join(root,"dist","drizzle"),{recursive:true});
await mkdir(join(root,"dist","site"),{recursive:true});
await writeFile(output,"const SITE_ASSETS = " + JSON.stringify(files) + ";\n" + worker);
await copyFile(join(root,"worker","sql-store.js"),join(root,"dist","server","sql-store.js"));
await copyFile(join(root,"site","inventory.js"),join(root,"dist","site","inventory.js"));
await copyFile(join(root,manifest),join(root,"dist",manifest));
for (const migration of await readdir(join(root,"drizzle"))) {
  if (migration.endsWith(".sql")) await copyFile(join(root,"drizzle",migration),join(root,"dist","drizzle",migration));
}
console.log("Gregorias listo para desplegar. " + Object.keys(files).length + " archivos en dist/server/index.js.");
