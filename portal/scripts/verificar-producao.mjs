#!/usr/bin/env node
/**
 * Pré-flight de produção: confere placeholders e vars obrigatórias do
 * wrangler.jsonc antes de publicar. Uso: npm run verificar:producao
 * (exit 1 se houver FAIL; WARN não bloqueia).
 */
import { readFileSync } from "node:fs";

const bruto = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
// Remove comentários de linha (valores atuais não contêm "//" fora de URL vazia).
const limpo = bruto
  .split("\n")
  .map((l) => l.replace(/\s*\/\/.*$/, ""))
  .join("\n")
  .replace(/,(\s*[}\]])/g, "$1");
const cfg = JSON.parse(limpo);
const vars = cfg.vars ?? {};
const falhas = [];
const avisos = [];

function falha(msg) { falhas.push(msg); }
function aviso(msg) { avisos.push(msg); }
function ok(msg) { console.log(`  OK    ${msg}`); }

const db = cfg.d1_databases?.[0];
if (!db || String(db.database_id).includes("placeholder")) {
  falha("D1: database_id ainda é placeholder — crie o banco e troque no wrangler.jsonc");
} else ok("D1 database_id configurado");

const bucket = cfg.r2_buckets?.[0];
if (!bucket?.bucket_name || String(bucket.bucket_name).includes("placeholder")) {
  falha("R2: bucket_name ausente/placeholder");
} else ok("R2 bucket configurado");

if (!vars.PROVIDER_ASN || vars.PROVIDER_ASN === "0") {
  aviso("PROVIDER_ASN=0 no Worker: configure o ASN real em Admin → Provedores → Configurar (vale por tenant)");
} else ok(`PROVIDER_ASN=${vars.PROVIDER_ASN} (fallback do Worker)`);

const whats = String(vars.WHATSAPP_NUMBER ?? "").replace(/\D/g, "");
if (whats.length < 10) {
  aviso("WHATSAPP_NUMBER vazio no Worker: configure o WhatsApp em Admin → Provedores → Configurar");
} else ok("WHATSAPP_NUMBER (fallback do Worker)");

if (!String(vars.PROVIDER_NAME ?? "").trim() || vars.PROVIDER_NAME === "Provedor Teste") {
  aviso("PROVIDER_NAME ainda é o padrão de teste");
} else ok(`PROVIDER_NAME=${vars.PROVIDER_NAME}`);

const googleId = String(vars.GOOGLE_CLIENT_ID ?? "").trim();
if (googleId) aviso("GOOGLE_CLIENT_SECRET deve ir via 'wrangler secret put' (não no jsonc)");
if (String(vars.EQUIPAMENTOS_SECRET ?? "").trim()) {
  aviso("EQUIPAMENTOS_SECRET no jsonc: prefira 'wrangler secret put EQUIPAMENTOS_SECRET'");
}
if (String(vars.RESEND_API_KEY ?? "").trim() || String(vars.WHATSAPP_API_TOKEN ?? "").trim()) {
  aviso("Chave de e-mail/WhatsApp no jsonc: prefira 'wrangler secret put'");
}
if (!String(vars.WEBHOOK_URL ?? "").trim() && !String(vars.ALERTA_EMAIL_TO ?? "").trim() && !String(vars.ALERTA_WHATSAPP_TO ?? "").trim()) {
  aviso("Nenhum alerta configurado (webhook/e-mail/WhatsApp vazios): novo chamado só aparece no painel");
}
if (String(vars.DEV_MODE ?? "") === "1") {
  falha("DEV_MODE=1 no wrangler.jsonc — nunca em produção (libera o painel sem login)");
} else ok("DEV_MODE desligado neste config");

for (const a of avisos) console.log(`  AVISO ${a}`);
if (falhas.length) {
  console.error("\nFALHAS (impedem produção):");
  for (const f of falhas) console.error(`  - ${f}`);
  process.exit(1);
}
console.log("\nPré-flight OK (aviso acima não bloqueia).");
