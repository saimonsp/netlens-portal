-- Controle de aviso de vencimento da assinatura ao provedor (Cron).
-- Evita repetir o aviso em menos de 20h para o mesmo tenant.

ALTER TABLE tenants ADD COLUMN assinatura_aviso_em TEXT;
