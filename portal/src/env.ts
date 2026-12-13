export interface Env {
  DB: D1Database;
  PHOTOS: R2Bucket;
  ASSETS: Fetcher;
  PROVIDER_NAME?: string;
  /** ASN do provedor. "0" ou ausente = não configurado ("não medido"). */
  PROVIDER_ASN?: string;
  /** Somente dígitos, com DDI/DDD. Ex.: 5511999999999. */
  WHATSAPP_NUMBER?: string;
  /** "1" apenas em .dev.vars local. Em produção quem protege é o Access. */
  DEV_MODE?: string;
}
