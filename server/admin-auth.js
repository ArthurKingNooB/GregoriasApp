const COOKIE = "__Host-gregorias_admin";
const DURATION = 8 * 60 * 60;
const SECRET = /^[A-Za-z0-9_-]{43}$/;
const TOKEN = /^(\d{10})\.([a-f0-9]{32})\.([A-Za-z0-9_-]{43})$/;
const utf8 = new TextEncoder();
const challenge = utf8.encode("gregorias:login:v1");

function importKey(secret) {
  return crypto.subtle.importKey("raw",utf8.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);
}

function cookie(token, maxAge) {
  return COOKIE + "=" + token + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" + maxAge;
}

function answer(data, status = 200, setCookie) {
  const headers = {"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
  if (setCookie) headers["Set-Cookie"] = setCookie;
  return Response.json(data,{status,headers});
}

function sessionMessage(expires,nonce) {
  return utf8.encode("gregorias:session:v1:" + expires + "." + nonce);
}

export function adminAuth(secret) {
  const configured = typeof secret==="string" && SECRET.test(secret);
  const key = configured ? importKey(secret) : null;
  return {
    configured,
    async authorized(req) {
      if (!key) return false;
      const prefix = COOKIE + "=";
      const token = (req.headers.get("cookie") || "").split(/;\s*/).find((value)=>value.startsWith(prefix))?.slice(prefix.length);
      const match = TOKEN.exec(token || "");
      if (!match) return false;
      const [,expires,nonce,signature] = match;
      const now = Math.floor(Date.now()/1000);
      if (Number(expires)<=now || Number(expires)>now+DURATION) return false;
      const mac = Buffer.from(signature,"base64url");
      return crypto.subtle.verify("HMAC",await key,mac,sessionMessage(expires,nonce));
    },
    async respond(action,input) {
      if (action==="logout") return answer({ok:true},200,cookie("",0));
      if (!key) return answer({error:"Configurá la clave de administración antes de ingresar al panel."},503);
      const value = input?.key;
      if (typeof value!=="string" || !SECRET.test(value)) return answer({error:"La clave es incorrecta."},401);
      const candidate = await crypto.subtle.sign("HMAC",await importKey(value),challenge);
      if (!await crypto.subtle.verify("HMAC",await key,candidate,challenge)) return answer({error:"La clave es incorrecta."},401);
      const expires = Math.floor(Date.now()/1000) + DURATION;
      const nonce = crypto.randomUUID().replaceAll("-","");
      const mac = await crypto.subtle.sign("HMAC",await key,sessionMessage(expires,nonce));
      const session = [expires,nonce,Buffer.from(mac).toString("base64url")].join(".");
      return answer({ok:true},200,cookie(session,DURATION));
    },
  };
}
