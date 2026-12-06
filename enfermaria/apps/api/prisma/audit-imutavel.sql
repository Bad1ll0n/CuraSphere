-- Trilho de auditoria imutável (WORM) — aplicado por scripts/apply-audit-triggers.mjs.
--
-- O audit-grants.sql retira UPDATE/DELETE/TRUNCATE ao papel da app, mas isso só vale se a app
-- NÃO correr como superuser — e o docker-compose.prod.yml liga-a como POSTGRES_USER, que é
-- superuser e ignora grants. Encontrado pelo teste de integração (QA-20): um `DELETE FROM
-- audit_logs` passava. Este trigger vale para TODOS os papéis, superuser incluído (só um
-- `ALTER TABLE ... DISABLE TRIGGER`, ele próprio auditado pelo Postgres, o contorna).
--
-- A única excepção é a rotina de retenção autorizada (fim do prazo legal), que o declara
-- explicitamente na sua transacção:
--   SELECT set_config('curasphere.retencao_autorizada', 'sim', true);
-- A3: declarar não chega — qualquer sessão faz set_config, a da app incluída. Quem o declara
-- tem também de ser membro de `curasphere_retencao` (papel sem login, atribuído só a quem gere
-- a retenção; nunca ao papel da app). Os superusers contam como membros de tudo — por isso, em
-- produção, a app liga-se com um papel próprio sem superuser (DB_APP_USER, ver o script).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'curasphere_retencao') THEN
    CREATE ROLE curasphere_retencao NOLOGIN;
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION curasphere_fn_audit_imutavel() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('curasphere.retencao_autorizada', true) = 'sim'
     AND pg_has_role(current_user, 'curasphere_retencao', 'MEMBER') THEN
    RETURN COALESCE(OLD, NEW);
  END IF;
  RAISE EXCEPTION 'O trilho de auditoria (%) é append-only: % recusado.', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

DROP TRIGGER IF EXISTS curasphere_audit_imutavel ON audit_logs;
CREATE TRIGGER curasphere_audit_imutavel BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION curasphere_fn_audit_imutavel();
DROP TRIGGER IF EXISTS curasphere_audit_imutavel_truncate ON audit_logs;
CREATE TRIGGER curasphere_audit_imutavel_truncate BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION curasphere_fn_audit_imutavel();

DROP TRIGGER IF EXISTS curasphere_audit_imutavel ON audit_checkpoints;
CREATE TRIGGER curasphere_audit_imutavel BEFORE UPDATE OR DELETE ON audit_checkpoints
  FOR EACH ROW EXECUTE FUNCTION curasphere_fn_audit_imutavel();
DROP TRIGGER IF EXISTS curasphere_audit_imutavel_truncate ON audit_checkpoints;
CREATE TRIGGER curasphere_audit_imutavel_truncate BEFORE TRUNCATE ON audit_checkpoints
  FOR EACH STATEMENT EXECUTE FUNCTION curasphere_fn_audit_imutavel();

-- A3: o trilho de leituras (quem abriu que processo) é prova como o de escritas.
DROP TRIGGER IF EXISTS curasphere_audit_imutavel ON acessos_leitura;
CREATE TRIGGER curasphere_audit_imutavel BEFORE UPDATE OR DELETE ON acessos_leitura
  FOR EACH ROW EXECUTE FUNCTION curasphere_fn_audit_imutavel();
DROP TRIGGER IF EXISTS curasphere_audit_imutavel_truncate ON acessos_leitura;
CREATE TRIGGER curasphere_audit_imutavel_truncate BEFORE TRUNCATE ON acessos_leitura
  FOR EACH STATEMENT EXECUTE FUNCTION curasphere_fn_audit_imutavel();
