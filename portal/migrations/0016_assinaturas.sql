-- Fase E1: assinatura por tenant (gateway-agnostic: o provedor de
-- pagamento entra por webhook, ver application/assinatura.ts).
-- O tenant-semente (1) nasce 'ativa' (grandfather): quem já usa não é
-- bloqueado pela migração. Tenants novos nascem em 'trial' (14 dias).

ALTER TABLE tenants ADD COLUMN plano TEXT NOT NULL DEFAULT 'trial';
ALTER TABLE tenants ADD COLUMN assinatura_status TEXT NOT NULL DEFAULT 'trial'
  CHECK (assinatura_status IN ('trial', 'ativa', 'past_due', 'bloqueada', 'cancelada'));
ALTER TABLE tenants ADD COLUMN trial_termina_em TEXT;
ALTER TABLE tenants ADD COLUMN assinatura_expira_em TEXT;
ALTER TABLE tenants ADD COLUMN gateway_assinatura_id TEXT;

UPDATE tenants SET plano = 'basico', assinatura_status = 'ativa' WHERE id = 1;
