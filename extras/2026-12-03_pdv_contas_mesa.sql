-- Mesa da comanda: no bar que controla por comanda, o garçom informa a mesa onde o cliente está, para quem leva o
-- pedido saber o destino. A tela /cozinha mostra "Comanda 55 · Mesa 7". Uma mesa por comanda: o garçom troca quando
-- o cliente muda de mesa. Na mesa (tipo M) fica NULL. Rodar no bmerp_000000.

ALTER TABLE pdv_contas
  ADD COLUMN mesa VARCHAR(13) NULL COMMENT 'Comanda: mesa onde o cliente está (entrega do pedido); NULL na mesa' AFTER numero;

-- Reversão:
-- ALTER TABLE pdv_contas DROP COLUMN mesa;
