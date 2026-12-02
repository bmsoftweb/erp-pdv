-- PAF-NFC-e SC (Ato DIAT 54/2026), Bloco II: mesas e contas de cliente (Requisito XIII) e self-service a quilo
-- (Requisito XIV). Estudo em extras/2026-12-02_estudo_paf_bares_restaurantes.md.
-- Os itens ficam aqui até o DF-e sair: sem baixa de estoque nem financeiro antes (XIII, II). Nada é apagado: item de
-- conta aberta só sai por transferência ou pelo DF-e (XIII, IV), e o log das transferências gera o S6 do Arquivo V.
-- Rodar no bmerp_000000. Reversão no fim do arquivo.

-- Filial que é bar/restaurante: liga as mesas, as comandas e os itens "Mesas Abertas" e "Transferências entre Mesas"
-- do Menu Fiscal (Teste 8: só aparecem no PAF de restaurante). Vale só com paf_uf preenchido.
ALTER TABLE sys_empresas
  ADD COLUMN paf_restaurante TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = bar/restaurante: mesas e comandas (PAF-NFC-e, Bloco II)' AFTER paf_uf;

-- Mesa ou conta de cliente (comanda, cartão do self-service). Registro S4 do Arquivo V.
CREATE TABLE pdv_contas (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  empresa_id BIGINT UNSIGNED NOT NULL COMMENT 'sys_empresas.id: filial',
  tipo CHAR(1) NOT NULL DEFAULT 'M' COMMENT 'M = mesa, C = conta de cliente (comanda, cartão do self-service)',
  numero VARCHAR(13) NOT NULL COMMENT 'Número da mesa ou da comanda (13 posições no Arquivo V); só dígitos e letras',
  situacao CHAR(1) NOT NULL DEFAULT 'A' COMMENT 'A = aberta, F = fechada (todos os itens no DF-e), T = todos os itens transferidos',
  -- O mesmo número volta a ser usado depois de fechado (mesa 5, cartão 0123): único só entre as abertas da filial,
  -- e um só para mesas e comandas (o Arquivo V e o obsFisco "MESA" levam só o número)
  numero_aberta VARCHAR(13) GENERATED ALWAYS AS (IF(situacao = 'A', numero, NULL)) STORED,
  aberta_em DATETIME NOT NULL COMMENT 'Registro do 1º item (XIII, I): data e hora de abertura do S4',
  fechada_em DATETIME NULL,
  usuario_id BIGINT UNSIGNED NULL COMMENT 'sys_usuarios.id de quem abriu',
  criado_em DATETIME NOT NULL,
  atualizado_em DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_pdv_contas_aberta (empresa_id, numero_aberta),
  KEY ix_pdv_contas_situacao (empresa_id, situacao, aberta_em),
  KEY ix_pdv_contas_numero (empresa_id, numero)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Itens da conta. Registro S5 do Arquivo V (inclusive os marcados para cancelamento).
-- Transferência: a linha muda de conta (transferencia_de_conta_id = origem, para o "Transf. da Mesa xxx"); se for
-- parte da quantidade, a linha de origem fica com o resto e nasce outra na conta de destino.
CREATE TABLE pdv_contas_itens (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  conta_id BIGINT UNSIGNED NOT NULL COMMENT 'pdv_contas.id onde o item está agora',
  produto_id INT UNSIGNED NOT NULL COMMENT 'cad_produtos.id',
  variante_id INT UNSIGNED NULL COMMENT 'cad_produtos_variantes.id',
  quantidade DECIMAL(15,4) NOT NULL COMMENT 'No self-service, o peso líquido lido da balança (kg)',
  valor_unitario DECIMAL(15,4) NOT NULL COMMENT 'Preço no lançamento; no self-service, o preço por kg',
  origem CHAR(1) NOT NULL DEFAULT 'L' COMMENT 'L = lançado (caixa, garçom), B = capturado da balança no posto de pesagem (XIV, I)',
  caixa_id BIGINT UNSIGNED NULL COMMENT 'pdv_caixas.id do caixa ou posto de pesagem do lançamento',
  usuario_id BIGINT UNSIGNED NULL COMMENT 'sys_usuarios.id de quem lançou (garçom)',
  lancado_em DATETIME NOT NULL,
  transferencia_de_conta_id BIGINT UNSIGNED NULL COMMENT 'pdv_contas.id da última mesa de origem (XIII, III)',
  -- Discordância do consumidor (XIII, IV e V): o item fica, vai numa NFC-e à parte e ela é cancelada logo depois
  cancelar_em DATETIME NULL COMMENT 'Marcado para cancelamento (contestado pelo consumidor)',
  cancelar_motivo VARCHAR(100) NOT NULL DEFAULT '',
  cancelar_usuario_id BIGINT UNSIGNED NULL,
  mov_nfce_id_app VARCHAR(25) NULL COMMENT 'mov_nfce.id_app do DF-e que levou o item (XIII, VI)',
  criado_em DATETIME NOT NULL,
  atualizado_em DATETIME NULL,
  PRIMARY KEY (id),
  KEY ix_pdv_contas_itens_conta (conta_id),
  KEY ix_pdv_contas_itens_nfce (mov_nfce_id_app),
  CONSTRAINT fk_pdv_contas_itens_conta FOREIGN KEY (conta_id) REFERENCES pdv_contas (id),
  CONSTRAINT fk_pdv_contas_itens_origem FOREIGN KEY (transferencia_de_conta_id) REFERENCES pdv_contas (id),
  CONSTRAINT ck_pdv_contas_itens_quantidade CHECK (quantidade > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Log das transferências (XIII, III): uma linha por item transferido, nunca apagada. Registro S6 do Arquivo V
-- (só as que foram para conta ainda aberta) e a tela "Transferências entre Mesas" do Menu Fiscal.
CREATE TABLE pdv_contas_transferencias (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  item_id BIGINT UNSIGNED NOT NULL COMMENT 'pdv_contas_itens.id que chegou à conta de destino',
  conta_origem_id BIGINT UNSIGNED NOT NULL,
  conta_destino_id BIGINT UNSIGNED NOT NULL,
  produto_id INT UNSIGNED NOT NULL,
  variante_id INT UNSIGNED NULL,
  quantidade DECIMAL(15,4) NOT NULL,
  valor_unitario DECIMAL(15,4) NOT NULL,
  transferido_em DATETIME NOT NULL,
  usuario_id BIGINT UNSIGNED NULL COMMENT 'sys_usuarios.id de quem transferiu',
  PRIMARY KEY (id),
  KEY ix_pdv_contas_transf_destino (conta_destino_id),
  KEY ix_pdv_contas_transf_origem (conta_origem_id),
  CONSTRAINT fk_pdv_contas_transf_item FOREIGN KEY (item_id) REFERENCES pdv_contas_itens (id),
  CONSTRAINT fk_pdv_contas_transf_origem FOREIGN KEY (conta_origem_id) REFERENCES pdv_contas (id),
  CONSTRAINT fk_pdv_contas_transf_destino FOREIGN KEY (conta_destino_id) REFERENCES pdv_contas (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- ===== Reversão =====
-- DROP TABLE pdv_contas_transferencias;
-- DROP TABLE pdv_contas_itens;
-- DROP TABLE pdv_contas;
-- ALTER TABLE sys_empresas DROP COLUMN paf_restaurante;
