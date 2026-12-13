/** Versão do texto de consentimento aceito pelo cliente (Etapa 3). */
export const CONSENTIMENTO_VERSAO = "2026-12-etapa3";

/** Tamanho máximo aceito no servidor para cada foto, já reduzida no cliente. */
export const MAX_FOTO_BYTES = 1_048_576; // 1 MiB

/** Tamanho máximo do corpo (multipart) aceito no envio do cliente. */
export const MAX_CORPO_ENVIO_BYTES = 3_145_728; // 3 MiB

/** Retenção: chamados e fotos são excluídos após este nº de dias da criação. */
export const DIAS_RETENCAO = 30;
