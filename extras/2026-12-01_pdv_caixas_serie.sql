-- Série da NFC-e por caixa (RICMS/SC, Anexo 11, art. 96, § 1º, III e IV): cada checkout pode ter a sua série, e o
-- mesmo checkout não pode usar outra (nem na contingência). A série tem de estar ativa no erp-nfe (tela Séries, modelo
-- 65); a numeração é por série. Vazio = o caixa usa a menor série ativa que não seja de outro caixa da filial.
-- Marcada no cadastro do caixa (BM-Master → Empresas → Configurações → Caixas (PDV)). Não trocar depois que o caixa
-- já emitiu NFC-e. Rodar no bmerp_000000. Reversão no fim do arquivo.

ALTER TABLE pdv_caixas
  ADD COLUMN serie_nfce SMALLINT UNSIGNED NULL COMMENT 'Série da NFC-e deste caixa (nfe_series, modelo 65); NULL = série livre da filial',
  ADD UNIQUE KEY uk_pdv_caixas_serie (empresa_id, serie_nfce);

-- ===== Reversão =====
-- ALTER TABLE pdv_caixas DROP INDEX uk_pdv_caixas_serie, DROP COLUMN serie_nfce;
