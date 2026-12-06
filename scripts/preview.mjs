import { fileURLToPath } from "node:url";
await import("./build.mjs");
const {default:worker} = await import("../dist/server/index.js");
const {localEnvironment,localServer} = await import("./local-runtime.mjs");
const data = await localEnvironment(fileURLToPath(new URL("../.data/",import.meta.url)));
const port = Number(process.env.GREGORIAS_PORT || 4173);
const server = localServer(worker,data.env);
server.listen(port,"127.0.0.1",() => {
  console.log("Tienda  http://127.0.0.1:" + port);
  console.log("Panel   http://127.0.0.1:" + port + "/admin");
});
server.on("error", (error) => {
  console.error(error.code === "EADDRINUSE" ? "Ese puerto ya está en uso. Probá abrir la tienda que ya se está ejecutando." : error.message);
  data.close();
  process.exitCode = 1;
});
for (const signal of ["SIGINT","SIGTERM"]) process.on(signal,()=>server.close(()=>data.close()));
