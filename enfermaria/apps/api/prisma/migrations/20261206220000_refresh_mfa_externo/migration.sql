-- A2/A1 — a sessão SSO cujo 2.º fator foi confirmado pelo fornecedor de identidade (OIDC amr/acr,
-- SAML AuthnContext) guarda-o no refresh token: a conta não tem TOTP local, e sem isto a
-- renovação recusava-a (MFA obrigatório para todos os perfis) ao fim do primeiro access token.
ALTER TABLE "refresh_tokens" ADD COLUMN "mfaExterno" BOOLEAN NOT NULL DEFAULT false;
