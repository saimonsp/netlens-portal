export interface Env {
  DB: D1Database;
  PHOTOS: R2Bucket;
  ASSETS: Fetcher;
  PROVIDER_NAME?: string;
  /** ASN(s) do provedor, separados por vírgula se houver mais de um. "0" ou ausente = não configurado ("não medido"). */
  PROVIDER_ASN?: string;
  /** Somente dígitos, com DDI/DDD. Ex.: 5511999999999. */
  WHATSAPP_NUMBER?: string;
  /** URL https que recebe POST JSON quando o cliente envia um chamado. Vazio = desligado. */
  WEBHOOK_URL?: string;
  /** Segredo global p/ assinar webhooks (o do tenant tem precedência). */
  WEBHOOK_SECRET?: string;
  /** Dias de retenção antes da exclusão automática. Ausente/inválido = 30. */
  RETENCAO_DIAS?: string;
  /** Segredo do coletor de equipamentos (header x-netlens-secret). Vazio = ingestão desligada. */
  EQUIPAMENTOS_SECRET?: string;
  /** Origem de um servidor de medição compatível (/__down, /__up). Vazio = este portal. */
  MEDICAO_URL?: string;
  /** E-mail via API Resend (opcional): chave, remetente e destinatário dos alertas. */
  RESEND_API_KEY?: string;
  RESEND_API_URL?: string;
  ALERTA_EMAIL_TO?: string;
  ALERTA_EMAIL_FROM?: string;
  /** Google OAuth (opcional): credenciais do provedor no Google Cloud Console. */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** "1" permite auto-cadastrar atendente no primeiro login Google; senão só e-mails já cadastrados. */
  GOOGLE_PERMITIR_CADASTRO?: string;
  /** Segredo do webhook de assinaturas (header x-assinatura-secret). Vazio = webhook desligado (503). */
  ASSINATURA_WEBHOOK_SECRET?: string;
  /** Token do webhook do Asaas (header asaas-access-token). Vazio = webhook do Asaas desligado (503). */
  ASAAS_WEBHOOK_TOKEN?: string;
  /** API key do Asaas (cobrança/assinatura). Vazio = integração desligada. */
  ASAAS_API_KEY?: string;
  /** Base da API do Asaas; vazio = https://api.asaas.com/v3 (sandbox: https://api-sandbox.asaas.com/v3). */
  ASAAS_API_URL?: string;
  /** Overrides dos endpoints Google (testes/IdP alternativo); vazios = Google real. */
  GOOGLE_AUTH_URL?: string;
  GOOGLE_TOKEN_URL?: string;
  GOOGLE_JWKS_URL?: string;
  /** WhatsApp Cloud API (opcional): token, phone id e número alertado (com DDI/DDD). */
  WHATSAPP_API_TOKEN?: string;
  WHATSAPP_PHONE_ID?: string;
  WHATSAPP_API_URL?: string;
  ALERTA_WHATSAPP_TO?: string;
  /** Limites (%) do diagnóstico: cabo/plano, wifi-lado/cabo, cômodo/lado. Vazios = 60/50/40. */
  LIMITE_CABO_PCT?: string;
  LIMITE_WIFI_LADO_PCT?: string;
  LIMITE_WIFI_COMODO_PCT?: string;
  /** "1" apenas em .dev.vars local. Em produção quem protege é o Access. */
  DEV_MODE?: string;
}
