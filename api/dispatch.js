import worker, {sampleCatalog} from "../worker/index.js";
import {adminAuth} from "../server/admin-auth.js";
import {openStorage} from "../server/turso.js";

function response(data, status = 200) {
  return Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
}

function originalRequest(request) {
  const url = new URL(request.url);
  if (url.pathname !== "/api/dispatch") return request;
  const route = url.searchParams.get("__route");
  if (!/^\/(?:api|media)\/[a-z0-9/-]+$/.test(route || "") || route==="/api/dispatch") return null;
  url.pathname = route.replace(/\/+$/,"");
  url.searchParams.delete("__route");
  return new Request(url,request);
}

export function createHandler(config, connect = openStorage) {
  const AUTH = adminAuth(config.GREGORIAS_ADMIN_KEY,config.GREGORIAS_ADMIN_PASSWORD);
  const tursoAuthToken = config.TURSO_AUTH_TOKEN || config.TURSO_DATABASE_TURSO_AUTH_TOKEN;
  let storage;
  return {
    async fetch(incoming) {
      const req = originalRequest(incoming);
      if (!req) return response({error:"No encontramos esta página."},404);
      const path = new URL(req.url).pathname;
      if (!config.TURSO_DATABASE_URL || !tursoAuthToken) {
        if (req.method==="GET" && path==="/api/shop") return response(sampleCatalog(config.GREGORIAS_WHATSAPP));
        return response({error:"Conectá Turso en Vercel para guardar publicaciones, fotos y stock.",setup:"storage"},503);
      }
      try {
        storage ||= connect({...config,TURSO_AUTH_TOKEN:tursoAuthToken}).catch((error)=>{storage=undefined;throw error;});
        const persistence = await storage;
        return await worker.fetch(req,{
          ...persistence,AUTH,
          GREGORIAS_WHATSAPP:config.GREGORIAS_WHATSAPP,
          LIVE_CHECKOUT:config.LIVE_CHECKOUT,
          STORE_ORIGIN:config.STORE_ORIGIN,
          MERCADO_PAGO_ACCESS_TOKEN:config.MERCADO_PAGO_ACCESS_TOKEN,
          MERCADO_PAGO_WEBHOOK_SECRET:config.MERCADO_PAGO_WEBHOOK_SECRET,
        });
      } catch (error) {
        console.error("No se pudo iniciar la base de datos de Gregorias",error?.code || error?.name || "Error");
        return response({error:"La base de datos de la tienda no está disponible. Probá de nuevo en un momento."},503);
      }
    },
  };
}

export default createHandler(process.env);
