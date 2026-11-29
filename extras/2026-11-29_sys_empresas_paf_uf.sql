-- PAF-NFC-e por empresa (filial): cada estado tem os seus requisitos, então guarda a UF do PAF que a filial segue.
-- NULL = não usa PAF (pdv, vendas, estoque e nfe ficam sem as regras do PAF). Hoje o sistema atende só o de SC
-- (Ato DIAT 54/2026). Um grupo pode ter filial no PR sem PAF e filial em SC com PAF.
-- Rodar no bmerp_000000. Reversão no fim do arquivo.

ALTER TABLE sys_empresas
  ADD COLUMN paf_uf CHAR(2) NULL DEFAULT NULL COMMENT 'UF do PAF-NFC-e que a filial segue (NULL = não usa PAF)' AFTER uf;

-- Mantém o PAF nas filiais que já emitem como emitente de SC (a UF do emitente fica no nfe_empresas, pelo CNPJ)
UPDATE sys_empresas se
  JOIN nfe_empresas e ON e.cnpj = se.cnpj COLLATE utf8mb4_unicode_ci
   SET se.paf_uf = 'SC'
 WHERE UPPER(e.uf) = 'SC';

-- ===== Reversão =====
-- ALTER TABLE sys_empresas DROP COLUMN paf_uf;
