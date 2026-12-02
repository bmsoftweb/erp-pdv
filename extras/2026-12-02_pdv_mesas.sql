-- Cadastro de mesas do salão (erp-pdv, Mais → Mesas do salão). Com mesa cadastrada na filial, só abre mesa por número
-- do cadastro (ativa); comandas continuam livres. Sem nenhuma mesa cadastrada, qualquer número abre, como antes.
-- O número segue a regra da conta (letras e dígitos, até 13; só dígitos fica sem zeros à esquerda). Rodar no bmerp_000000.

CREATE TABLE pdv_mesas (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  empresa_id INT UNSIGNED NOT NULL COMMENT 'sys_empresas.id (filial)',
  numero VARCHAR(13) NOT NULL COMMENT 'Número que o garçom usa; é o da conta (pdv_contas.numero)',
  nome VARCHAR(40) NULL COMMENT 'Opcional, ex.: Janela, Varanda 3',
  area VARCHAR(30) NULL COMMENT 'Área do salão para o mapa, ex.: Salão, Varanda',
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  criado_em DATETIME NOT NULL,
  atualizado_em DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_pdv_mesas_numero (empresa_id, numero)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Reversão:
-- DROP TABLE pdv_mesas;
