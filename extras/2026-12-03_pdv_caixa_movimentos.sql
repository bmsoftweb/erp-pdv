-- Movimento do caixa (turno): abertura com o troco inicial, suprimentos, sangrias e fechamento com o dinheiro contado.
-- O turno de um caixa vai da última abertura (A) até o fechamento (F) seguinte; com a abertura sem fechamento, o caixa
-- está aberto. As vendas do turno são as de mov_nfce.caixa_id criadas depois da abertura. Dinheiro esperado na gaveta =
-- troco inicial + dinheiro das vendas (já sem o troco) + suprimentos − sangrias. Rodar no bmerp_000000. Reversão no fim.

CREATE TABLE pdv_caixa_movimentos (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  empresa_id BIGINT UNSIGNED NOT NULL,
  caixa_id BIGINT UNSIGNED NOT NULL COMMENT 'pdv_caixas.id',
  usuario_id BIGINT UNSIGNED NULL COMMENT 'Operador que lançou',
  tipo CHAR(1) NOT NULL COMMENT 'A abertura (troco inicial), U suprimento, S sangria, F fechamento (dinheiro contado)',
  valor DECIMAL(15,2) NOT NULL,
  esperado DECIMAL(15,2) NULL COMMENT 'No fechamento: dinheiro que devia estar na gaveta (a diferença é valor - esperado)',
  motivo VARCHAR(100) NOT NULL DEFAULT '',
  criado_em DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY ix_pdv_caixa_movimentos_caixa (empresa_id, caixa_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Abertura, suprimento, sangria e fechamento do caixa do PDV';

-- ===== Reversão =====
-- DROP TABLE pdv_caixa_movimentos;
