-- Pedido para a cozinha (PAF-NFC-e SC, Requisito XV; Teste 19): a tela /cozinha mostra os itens com a marca
-- "Vai para a cozinha" (cadastro de produtos do erp-estoque) lançados nas mesas e comandas até a cozinha marcar "Pronto".
-- Rodar no bmerp_000000.

ALTER TABLE cad_produtos
  ADD COLUMN cozinha TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Vai para a cozinha: lançado em mesa/comanda, aparece na tela /cozinha do erp-pdv';

ALTER TABLE pdv_contas_itens
  ADD COLUMN preparado_em DATETIME NULL COMMENT 'Cozinha marcou pronto (tela /cozinha); NULL = pedido pendente' AFTER lancado_em,
  ADD KEY ix_pdv_contas_itens_cozinha (preparado_em, lancado_em);

-- Reversão:
-- ALTER TABLE pdv_contas_itens DROP KEY ix_pdv_contas_itens_cozinha, DROP COLUMN preparado_em;
-- ALTER TABLE cad_produtos DROP COLUMN cozinha;
