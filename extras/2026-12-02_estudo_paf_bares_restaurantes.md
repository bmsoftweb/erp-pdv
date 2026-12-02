# PAF-NFC-e SC: bares, restaurantes e similares (estudo)

Fontes: Ato DIAT 54/2026, Anexo II (Especificação de Requisitos v3), **Bloco II, Requisitos XIII, XIV e XV**, Requisito VI (incisos V e VI), Arquivo V; e Ato DIAT 56/2026 (Roteiro de Análise Funcional), **Testes 13 a 19** e o Teste 8. Os PDFs estão em `D:\projetos\erp-pdv\extras`.

## 1. Quando isso é obrigatório

- O Bloco II só vale para o PAF que se declara **"PAF para Bar, Restaurante e Similar"** (situação especial do laudo, item XII do roteiro). O PAF de varejo atual não precisa dele.
- No Teste 8, o OTH confere que "Mesas Abertas" e "Transferências entre Mesas" aparecem **só** no PAF de restaurante. Por isso, esses dois itens do Menu Fiscal ficam escondidos nas filiais que não são restaurante (com uma flag na filial, como já existe o `paf_uf`).
- O roteiro manda fazer os testes do Bloco II **antes** dos testes do Requisito VI (Menu Fiscal).

## 2. O que a lei pede, item a item

### Requisito XIII: mesas e contas de cliente (Testes 13 a 16)

| Inciso | Exigência | Situação no PDV hoje |
|---|---|---|
| I | Abrir a mesa ("Mesa Aberta") com **numeração própria** ao registrar o 1º item | Não existe |
| II | Guardar no **banco** cada item (quantidade, preço unitário, mesa) até emitir o DF-e. **Sem lançamento contábil nem financeiro** antes do DF-e. Reservar estoque é opcional | Hoje a venda fica só na memória do navegador até fechar |
| III | Transferir itens entre mesas, com o texto **"Transf. da Mesa xxx"** ao lado do item | Não existe |
| IV | Item de mesa aberta **não pode ser excluído**; sai só por transferência ou depois do DF-e, inclusive quando o cliente discorda do item (Teste 15: o OTH reprova se houver opção de cancelar item antes do DF-e) | — |
| V | Item contestado e não consumido: emitir o DF-e e **cancelá-lo em seguida** | O cancelamento de NFC-e já existe |
| VI | Emitir o DF-e com **todos** os itens da mesa | A emissão existe; falta partir da mesa |
| VII | `obsFisco` com `xCampo="MESA"` e o número da mesa no `xTexto` (ex.: `0000000001`) | Hoje sai só o `obsFisco` "PAF" (`server/notas.ts:359`) |
| VIII | Arquivo V no Menu Fiscal | Não existe |
| § 1º | A mesa fica "aberta" até o DF-e sair ou até todos os itens serem transferidos | — |
| § 3º | **"AGUARDE A EMISSÃO DO DOCUMENTO FISCAL"** em toda tela que mostra itens da mesa (celular do garçom, tela do cliente, conferência), menos na tela de emissão | — |

### Requisito VI, V e VI: Menu Fiscal (Testes 13 e 14)

- **Mesas Abertas:** tela com as contas não encerradas (data e hora de abertura, número ou senha) e um botão que gera o Arquivo V assinado.
- **Transferências entre Mesas:** tela com as transferências feitas para mesas que continuam abertas (mesa de origem, produto, quantidade, preço unitário) e o mesmo Arquivo V assinado.
- Sem dados, gerar o XML "SEM INFORMACOES" com `nroArquivo="0"`, como os outros arquivos já fazem.

### Arquivo V (leiaute)

Texto ASCII de largura fixa, dentro do XML do Requisito XII (o mesmo `xmlAssinado` do `server/menuFiscal.ts`, `nroArquivo="V"`):

| Registro | Conteúdo | Reaproveita |
|---|---|---|
| S1, S2, S3 | Estabelecimento, desenvolvedora e PAF | Igual ao `cabecalho()`: basta aceitar a letra `'S'` |
| S4 | Uma linha por mesa aberta: data e hora de abertura, número (13 X), total com descontos e acréscimos (14 N) | Novo |
| S5 | Um por item da mesa aberta, **inclusive os marcados para cancelamento**: código (14), descrição (100), quantidade, unidade, valor unitário, casas decimais | Novo (os mesmos campos do D5) |
| S6 | Uma por transferência para mesa ainda aberta: data e hora da transferência, **mesa de origem**, item, quantidade, valor | Novo |

Ordem: S4, S5 e S6 por data e hora de abertura, depois pelo número da mesa (o S6 também por data e hora da alteração).

### Requisito XIV: self-service a quilo com pós-pagamento (Testes 17 e 18)

Só vale se a casa pesa a comida na balança e o cliente paga na saída.

1. O peso, o preço por kg e o valor da balança são **capturados automaticamente** (sem digitar) e gravados numa "Conta de Cliente" ligada a um **identificador único** (comanda ou cartão com código).
2. Bebida, café e sobremesa entram depois na mesma conta.
3. No fechamento, a conta é lida pelo identificador e vira DF-e.
4. Tudo o que vale para "Mesas Abertas" vale aqui também.
5. **Controle da composição** do que é vendido a peso e, **todo fim de dia**, duas NF-e modelo 55:
   - **CFOP 5.926**: insumos usados, pelo valor de aquisição;
   - **CFOP 1.926**: produtos resultantes, pelo valor unitário das vendas a consumidor.

   O Teste 18 confere três coisas: o PAF gera NF-e 55 com vários insumos, deixa escolher o CFOP e lista os produtos preparados no dia com o valor unitário dos DF-e.

   Exemplo numérico: no dia saíram 12,500 kg de "Refeição a quilo" a R$ 69,90/kg, ou seja, R$ 873,75 em NFC-e. A ficha técnica dá R$ 310,00 de insumos pelo custo. Então sai uma NF-e 5.926 de R$ 310,00 (os insumos item a item) e uma NF-e 1.926 de 12,500 kg × R$ 69,90 = R$ 873,75. **CST, crédito e débito dessas notas são com o contador**: a lei só fixa o CFOP e a base de valor.

### Requisito XV: pedido para a cozinha (Teste 19, **opcional**)

- Se o PAF mandar pedido para a impressora ou monitor (KDS) da produção, o pedido leva **só** o número da mesa, a identificação do garçom e os produtos. **É proibido mandar o valor.**
- Pode ser só na tela (FAQ 3: "paperless").

### Requisito XVI: celular do garçom é MRE?

- **Não**, se for nosso (mesmo desenvolvedor, mesmo banco e usado dentro do estabelecimento): § 1º, ele é extensão do PAF. Assim, uma página `/garcom` no próprio erp-pdv fica livre de MRE, contador CRE e Arquivo II.
- **Sim**, se o pedido vier de fora: cardápio por QR Code em que o cliente pede sozinho, iFood ou app de terceiro. Aí entra o MRE completo. Fica fora deste escopo.

## 3. O que precisamos implementar

### 3.1 Banco (script em `extras/`, você roda)

- `pdv_contas`: a mesa ou conta aberta.
  - `id`, `empresa_id`, `numero` (número da mesa ou comanda, único entre as abertas da filial), `tipo` (M = mesa, C = conta de cliente/comanda).
  - `aberta_em`, `situacao` (aberta / fechada / transferida), `mov_nfce_id_app` (o DF-e que a fechou), `garcom_id`, `criado_em`, `atualizado_em`.
- `pdv_contas_itens`: `id`, `conta_id`, `produto_id`, `quantidade` DECIMAL(15,4), `valor_unitario`, `desconto`/`acrescimo`, `garcom_id`, `lancado_em`, `origem_conta_id` (para o "Transf. da Mesa xxx"), `marcado_cancelar_em`, `motivo`, e os dados da balança (peso e preço/kg) quando vier de pesagem.
- `pdv_contas_transferencias`: o log de onde sai o S6. Cada linha guarda item, conta de origem, conta de destino, quantidade, valor unitário, `transferido_em` e usuário. Nada é apagado.
- `sys_empresas.paf_restaurante` (toggle): liga as funções de mesa e os dois itens do Menu Fiscal.

### 3.2 Servidor (`server/`)

- `server/contas.ts`, com as rotas:
  - abrir ou lançar item (abre a mesa no 1º item);
  - listar as abertas e os itens de uma conta;
  - transferir item (inteiro ou parte da quantidade) e transferir a mesa inteira;
  - marcar e desmarcar item contestado.
  - **Não terá rota de exclusão de item.**
- Fechar a conta = montar a `Venda` a partir dos itens e chamar o mesmo fluxo de emissão. Em `montarDocumento` entra um `mesa?: string`, que acrescenta `{ campo: 'MESA', texto: <número com 10 dígitos> }` ao `obsFisco`. Se a emissão der certo, a conta vira "fechada" e guarda o `id_app` do DF-e.
- Item contestado (IV e V), conforme o estudo: no fechamento, os itens marcados saem numa **NFC-e separada, que o PDV cancela logo depois** de autorizada. A principal leva o resto. Assim nenhum item some sem DF-e, que é o que o Teste 15 confere. **Vale confirmar essa leitura com o OTH.**
- Estoque e financeiro: **nada muda**. Hoje a baixa (`baixarEstoque`) e os pagamentos só acontecem depois do DF-e, então o E2 não se altera com mesa aberta (Teste 15). Não usar reserva, para não complicar.
- `menuFiscal.ts`:
  - `cabecalho()` passa a aceitar `'S'`;
  - nova função `arquivoV()` (S4, S5, S6);
  - rotas `GET /menu-fiscal/mesas` e `GET /menu-fiscal/transferencias` para as telas, e `POST /menu-fiscal/mesas-abertas` que gera o XML assinado. Todas recusam quando a filial não é restaurante.

### 3.3 Telas

- **Caixa:** botão "Mesas" com a lista das abertas. Ao abrir uma, aparecem os itens com "Transf. da Mesa xxx" e as ações Lançar, Transferir, Contestar e Fechar. O Fechar puxa os itens para a tela de venda atual, com pagamento, consumidor e emissão, que já existem.
- **Garçom** (`/garcom`, celular): escolhe a mesa, lança itens e confere. Mostra o aviso fixo **"AGUARDE A EMISSÃO DO DOCUMENTO FISCAL"** e não tem botão de excluir.
- **Tela do cliente** (`TelaCliente`): se mostrar itens de mesa antes da emissão, também mostra o aviso. A tela de emissão é a única dispensada.
- **Pré-conta** (conferência impressa): deixou de ser obrigatória. Se continuar existindo, leva o aviso e nenhum dado de documento fiscal.
- **Menu Fiscal:** os itens "Mesas Abertas" e "Transferências entre Mesas", com lista na tela e botão de gerar arquivo, só nas filiais de restaurante.
- **Dividir a conta** (rachar): é só transferir itens para uma conta nova e fechar cada uma. É o próprio mecanismo da lei, então não precisa de regra nova. Vários pagamentos numa nota só já funcionam.

### 3.4 Opcionais, conforme o cliente

| Item | Quando | Custo |
|---|---|---|
| Pedido para a cozinha (XV) | Cliente quer impressora ou KDS na produção | Baixo: o agente BMsoft Impressão já imprime ESC/POS em rede (9100). É um ticket sem preço com mesa, garçom e itens. Precisa saber quem é o garçom (`pdv_contas_itens.garcom_id`: usuário do ERP ou cadastro de garçons) |
| MRE (XVI) | Pedido pelo cliente (QR Code, delivery) | Alto: contador CRE, situações Recebida/Atendida/Denegada e Arquivo II. Fora do escopo |

### 3.5 Self-service a quilo (Requisito XIV): **no escopo** (decidido em 02/12/2026)

Ele usa a mesma base das mesas: a "Conta de Cliente" é uma `pdv_contas` com `tipo = 'C'`, e o identificador único é o código da comanda ou cartão (o `numero`). Mesas Abertas, Arquivo V, `obsFisco` "MESA", aviso na tela e a proibição de excluir item valem igual (inciso V).

**Posto de pesagem** (`/pesagem`): um computador ou tablet com Chrome ao lado da balança do buffet.
- Lê a balança pelo `lib/balanca.ts`, que já faz o ENQ/STX pelo Web Serial e já recusa peso instável ou negativo.
- Lê a comanda com leitor de código de barras ou digitando o número do cartão. O que o OTH exige é que **o peso nunca seja digitado** (Teste 17, "captura automática"). O caixa de hoje aceita peso digitado; o posto não pode aceitar.
- Com peso estável e a comanda lida, grava sozinho na conta, sem confirmação, o item "Refeição a quilo" (produto KG do cadastro do posto) com peso líquido, preço/kg e valor. Se a comanda não existir, abre na hora (inciso I: "aberta e gravada imediatamente após a captura"). O peso e o preço/kg ficam também em colunas próprias do item (`peso`, `preco_kg`), para provar a origem.
- A tara do prato é feita **na balança**: o INMETRO exige o peso líquido mostrado pelo instrumento, então o PAF não desconta tara por conta própria. A balança tem de ser aprovada pelo INMETRO, com verificação em dia (responsabilidade do cliente).
- Cadastro do posto: no `pdv_caixas`, como um "caixa" do tipo posto de pesagem com o produto da refeição, ou numa tabela pequena própria. A balança é configurada como já se faz hoje (`pdv_caixas.balanca*`).

**Bebidas e sobremesas** (inciso III): o garçom ou o caixa lança na mesma comanda pelo número, com a mesma tela de mesas.

**Fechamento** (inciso IV): no caixa, lê a comanda e a conta vem inteira para a venda. Ao emitir, a conta fecha. O cartão volta a ficar livre para outra conta: o `id` interno muda e o número se repete, por isso o número só é único entre as contas abertas.

**Composição e reclassificação do fim do dia** (incisos VI a VIII, Teste 18):
- **Produtos resultantes** = os produtos com `ippt = 'P'` (produção própria, campo que já existe no `cad_produtos`) vendidos no dia.
- **Listagem obrigatória** (Teste 18, passo 3): uma tela "Produção do dia" no PDV com produto, quantidade vendida e valor unitário dos DF-e. Se o preço mudou no dia, sai uma linha por preço, que fica fiel ao "valor indicado nos DF-e emitidos a cada saída". Só entram os DF-e autorizados e não cancelados.
- **Insumos:** vêm sugeridos pela ficha técnica (`cad_produtos_composicao` do erp-estoque) × quantidade vendida, pelo custo de aquisição (custo médio do estoque). A tela deixa **incluir, tirar e mudar** insumos, porque o buffet varia todo dia e o Teste 18 cobra "inclusão de insumos diversos".
- **As duas NF-e modelo 55**, destinatário a própria empresa:
  - **5.926**, saída dos insumos pelo custo: baixa os insumos do estoque;
  - **1.926**, entrada dos produtos resultantes pelo valor de venda: dá entrada do produto que as NFC-e do dia já baixaram, e o saldo do produto fecha em zero.
- **Onde emitir:** o erp-vendas já emite NF-e de entrada e de saída com naturezas de operação de CFOP livre (`lib/naturezasPadrao.ts`, tela Naturezas), e faz parte do mesmo PAF. Então:
  - Fase 1, mínimo que passa no Teste 18: cadastrar as naturezas "Reclassificação, insumos" (5.926, saída) e "Reclassificação, produtos" (1.926, entrada) e emitir pelo Faturar do erp-vendas, digitando os itens da listagem.
  - Fase 2, conforto: o botão "Gerar notas do dia" na tela Produção do dia monta as duas notas prontas. **A conferir no erp-vendas:** se aceita a própria empresa como destinatário e se a entrada 1.926 movimenta o estoque.
- **Tributação** (CST/CSOSN, crédito, base) das duas notas: **com o contador**. A lei só fixa o CFOP e a base de valor.
- **Desagregação** (inciso VIII, ex.: peça de carne desmontada em cortes): o mecanismo é o mesmo, com as notas 5.926/1.926, e por isso a mesma tela atende.

Exemplo numérico de um dia:

| | Quantidade | Unitário | Total |
|---|---|---|---|
| NFC-e do dia, "Refeição a quilo" (KG) | 12,500 kg | R$ 69,90 | R$ 873,75 |
| NF-e 5.926: arroz 2,000 kg (custo R$ 6,00) | 2,000 | 6,00 | 12,00 |
| NF-e 5.926: carne bovina 4,000 kg (custo R$ 45,00) | 4,000 | 45,00 | 180,00 |
| NF-e 5.926: demais insumos | | | 118,00 |
| **NF-e 5.926, total** | | | **R$ 310,00** |
| **NF-e 1.926: Refeição a quilo** | 12,500 kg | R$ 69,90 | **R$ 873,75** |

O estoque fica assim:
- os insumos saem pela 5.926;
- a refeição entra 12,500 kg pela 1.926 e sai 12,500 kg pelas NFC-e, fechando o saldo em 0.

## 4. Pontos para decidir antes de codificar

1. ~~Escopo~~: decidido em 02/12/2026. A homologação inclui mesas e comandas (XIII), self-service a quilo (XIV) e as notas de reclassificação.
2. **Numeração da mesa:** usar o próprio número da mesa ou comanda (único enquanto aberta) como "numeração própria", ou um sequencial interno da conta? Sugestão: o número que o garçom usa (é o que aparece no "Transf. da Mesa xxx" e no `obsFisco`), com o `id` interno garantindo a unicidade no tempo. Confirmar com o OTH.
3. ~~Garçom~~: decidido em 02/12/2026. É o usuário do ERP que lançou o item (cada garçom com login).
4. **Taxa de serviço (10%) e couvert:** a especificação do PAF não trata disso. Como lançar na NFC-e (item de serviço ou `vOutro`) e qual a tributação são decisões do **contador**. Não inventar.
5. **Sem internet:** a decisão de 20/11 (sem venda offline) vale para as mesas: o lançamento vai direto para o servidor. Com a internet fora, os pedidos param até o link reserva entrar.

## 5. O que já está feito (02/12/2026)

| Parte | Onde | Teste do OTH |
|---|---|---|
| Mesas e comandas: lançar, transferir (item, parte ou conta inteira), contestar, fechar no caixa com `obsFisco` MESA; contestado em NFC-e à parte, cancelada logo depois | `server/contas.ts`, `components/Mesas.tsx` | 13 a 16 |
| Menu Fiscal: "Mesas Abertas" e "Transferências entre Mesas", Arquivo V (S4, S5, S6) assinado | `server/menuFiscal.ts`, `components/MenuFiscal.tsx` | 13 e 14 |
| Celular do garçom, sem fechamento | `/garcom` (`components/Garcom.tsx`) | 13 a 16 |
| Pré-conta impressa com o aviso e sem dado fiscal (sem o contestado) | botão "Pré-conta" na tela de mesas | — |
| Posto de pesagem: peso só da balança, comanda abre na 1ª pesagem | `/pesagem` (`components/Pesagem.tsx`) | 17 |
| Produção do dia (IPPT P, unitário dos DF-e) e insumos pela ficha técnica; gera as vendas 5.926 e 1.926 no erp-vendas | Mais → Produção do dia (`components/ProducaoDia.tsx`) | 18 |
| NF-e de entrada dá entrada no estoque; naturezas padrão "Reclassificação, insumos/produtos" | erp-vendas (`server/estoque.ts`, `lib/naturezasPadrao.ts`) | 18 |
| Pedido para a cozinha: tela com mesa, garçom e produtos, sem valor; produto marcado "Vai para a cozinha" no erp-estoque | `/cozinha` (`components/Cozinha.tsx`) | 19 |

Ainda em aberto: o ponto 2 (numeração da mesa, com o OTH), o ponto 4 (taxa de serviço e couvert, com o contador) e o CST/CSOSN das notas 5.926 e 1.926 (com o contador; hoje vêm do grupo tributário de cada produto).
