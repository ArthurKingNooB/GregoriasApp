import {Firestore} from "@google-cloud/firestore";
import {ExternalAccountClient,GoogleAuth} from "google-auth-library";
import {getVercelOidcToken} from "@vercel/oidc";

export function firestoreConfig(value) {
  if (!value) return null;
  const {projectId,audience,active}=JSON.parse(value);
  if (!/^[a-z][a-z\d-]{4,28}[a-z\d]$/.test(projectId || "") ||
    !/^https:\/\/iam\.googleapis\.com\/projects\/\d+\/locations\/global\/workloadIdentityPools\/[a-z\d-]+\/providers\/[a-z\d-]+$/.test(audience || "")) {
    throw new Error("Configuración de Firestore inválida");
  }
  return {projectId,audience,active:active===true};
}

export function connectFirestore({projectId,audience}) {
  const authClient=ExternalAccountClient.fromJSON({
    type:"external_account",
    audience:audience.replace(/^https:/,""),
    subject_token_type:"urn:ietf:params:oauth:token-type:jwt",
    token_url:"https://sts.googleapis.com/v1/token",
    scopes:["https://www.googleapis.com/auth/datastore"],
    subject_token_supplier:{getSubjectToken:()=>getVercelOidcToken({audience})},
  });
  const auth=new GoogleAuth({projectId,authClient});
  return new Firestore({projectId,auth,preferRest:true});
}
