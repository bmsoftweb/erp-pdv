# Histórico de versões

Mais recente primeiro. PATCH a cada envio ao GitHub; MAJOR/MINOR só quando pedido.

## 0.1.45 — 2026-12-14

- Entrada (login e link do Master): o banco do login é procurado sempre a partir do banco padrão. A sessão antiga do navegador ("Manter Conectado" de um banco que não existe mais, como o bmerp_000000) não derruba mais a entrada com "Banco de dados indisponível".
- Banco padrão do ERP passa a ser o bmerp_000001.

## 0.1.44 — 2026-12-10

- Login: "Manter Conectado" (sessão de 30 dias, até Sair), o último usuário já preenchido e a senha lembrada cifrada pelo servidor (o campo mostra só pontinhos; senha trocada pede de novo). Campos que o navegador reconhece para salvar a senha.
- Saiu o "Lembrar neste dispositivo" (guardava a senha só em base64).

## 0.1.43 — 2026-12-09

- Banco do ERP pelo login (`server/banco.ts`, cópia do Master): quem está no `bmsoft.login_banco` (a demonstração vai para o `bmerp_999999`) usa o banco dele na sessão, no caixa e na API; os outros continuam no `bmerp_000000`.
- Checks de mesas/comandas e de estoque rodam na empresa 9991 do `bmerp_999999` (a demonstração saiu do `bmerp_000000`).
- Baixa da venda: a escolha do local da baixa não pega localização do tipo `terceiros` (material em poder de terceiros, do erp-producao), que continua no custo médio.

## 0.1.42 — 2026-12-03

- Garçom: sem o aviso "AGUARDE A EMISSÃO DO DOCUMENTO FISCAL" nas telas (decisão do cliente; continua no caixa, na pesagem e na pré-conta impressa).
- Mapa do salão: a mesa fica ocupada também quando tem comanda aberta com ela (e livre quando não sobra nenhuma); embaixo do número, as comandas da mesa (no caixa, o total). Tocar na mesa ocupada só por comanda abre a comanda; com mais de uma, avisa quais são.

## 0.1.41 — 2026-12-03

- Cozinha: no pedido de comanda, a mesa aparece grande em cima e a comanda menor embaixo (a mesa é o destino da entrega).
- Leitor pela câmera: botão "Trocar câmera" para o celular com mais de uma câmera (a padrão pode ficar fora de foco de perto); a escolhida fica lembrada no aparelho. Pede foco contínuo onde a câmera aceita.

## 0.1.40 — 2026-12-03

- Garçom: sem o "MENU FISCAL INACESSÍVEL NESTA TELA" (não é a tela do caixa); o "AGUARDE A EMISSÃO DO DOCUMENTO FISCAL" continua (Requisito XIII, § 3º).
- Garçom: botões do rodapé da tela de mesas só com ícones, numa linha (o nome fica na dica).
- Garçom: sem valores na tela, só quantidades (lista de abertas, mapa, itens da conta e lançamento); a pré-conta impressa continua com os valores.
- Mapa do salão: as comandas abertas aparecem abaixo das mesas, separadas por uma linha, no mesmo formato; no garçom mostram a mesa da comanda.

## 0.1.39 — 2026-12-03

- Garçom (celular): tudo em tela cheia; mesas, lançamento, transferência e confirmações ocupam a tela abaixo do cabeçalho.
- Garçom: botão de câmera para ler o QR code ou código de barras da comanda/mesa (Chrome do Android, em HTTPS); a leitura já abre o lançamento. O "Abrir como" (mesa ou comanda) fica lembrado no aparelho.
- Comanda com a mesa do cliente: ao lançar, o garçom informa a mesa (obrigatória no garçom, opcional no caixa), que vem preenchida nos próximos pedidos. A conta mostra "Comanda 55 · Mesa 3" e a cozinha mostra a mesa embaixo da comanda. Requer o extras/2026-12-03_pdv_contas_mesa.sql (coluna pdv_contas.mesa).

## 0.1.38 — 2026-12-03

- Leitura do item: o "Buscando…" aparece dentro do campo do EAN; o bloco que aparecia embaixo empurrava o cupom e fazia a tela piscar.
- Confirmações com o título da situação (Cancelamento de Cupom, Cancelamento de Item, Fechamento do Caixa, Inutilização de Número etc.), centralizado logo acima da mensagem na área do meio.

## 0.1.37 — 2026-12-03

- Tela de venda: os botões da coluna Funções mostram o código (digitado no EAN) antes do nome: 99-Finalizar Cupom, 33-Cancelar Cupom, 22-Cancelar Item, 55-Consulta Preço, 44-Caixa Livre, 12-Mesas, 66-Mais. As teclas F continuam valendo (ajuda, 00).

## 0.1.36 — 2026-12-03

- Tela de venda: o botão Caixa Livre (F4) da coluna Funções ganhou ícone (monitor em pausa), como os outros.

## 0.1.35 — 2026-12-03

- Botões: letra no mínimo de 14 px (o tamanho das funções da tela de venda) em todo o PDV, inclusive nos diálogos; os maiores continuam como estavam.
- Notas emitidas: o cabeçalho da lista gruda na borda de cima ao rolar, sem as linhas aparecerem por cima dele.

## 0.1.34 — 2026-12-03

- Tela de venda: a confirmação também ocupa a área do meio inteira, com a mensagem no meio (na vertical) entre duas linhas de 1px na largura toda.
- Com um diálogo aberto, o topo, a coluna do EAN/cupom e a de funções ficam um pouco mais escuras (antes as funções só ficavam desbotadas).

## 0.1.33 — 2026-12-03

- Tela de venda: os diálogos (finalizar, pesquisa de produto, abertura e fechamento do caixa, PIX, TEF, mesas, editar item, Menu Fiscal etc.) abrem como uma aba na área do meio, no lugar do último item e da vitrine, sem moldura nem sombra; o cupom fica à vista. A confirmação é um cartão no meio dessa área.
- Com um diálogo aberto, o topo, o EAN e o cupom e as funções ficam trancados (inert), como o fundo escuro fazia antes. Nas outras telas (notas, cozinha, garçom) os diálogos continuam cobrindo a tela toda.

## 0.1.32 — 2026-12-03

- Tela de venda: o cupom fiscal foi para baixo da leitura do EAN, numa coluna mais estreita; o último item e o teclado numérico (ou a vitrine) ficam no lugar onde ele estava.
- O cupom da tela é a cópia do DANFE NFC-e da impressora: Courier em 64 colunas, emitente do erp-nfe (nfe_empresas, guardado no navegador para funcionar sem conexão), aviso de homologação, itens, totais e rodapé do operador. Sem lixeira: o item sai pela função Cancelar Item (F6).

## 0.1.31 — 2026-12-03

- Tela de venda: as funções saíram do rodapé para uma coluna "Funções" à direita (Finalizar, Cancelar cupom e item, Consulta preço e Caixa livre em cima; Mesas, Mais e Menu fiscal embaixo). O teclado numérico e o cupom ganham a altura da tela toda.
- "Mais" abre a lista na própria coluna, no lugar das funções; o X ao lado do título (ou o Esc) volta.

## 0.1.30 — 2026-12-03

- Teclado virtual: ao trocar entre só números e alfanumérico (no botão ou pelo campo), a borda direita fica onde o operador deixou e o teclado cresce ou encolhe pela esquerda; as teclas numéricas não saem do lugar.

## 0.1.29 — 2026-12-03

- Teclado virtual flutuante, por cima de tudo (diálogos inclusive): arrasta pela barra de cima, com o mouse ou o dedo, e não sai da tela; a posição fica gravada no navegador. A tela não encolhe mais para caber o teclado.
- Barra de cima do teclado, alta para o toque: "Só números" / "Alfanumérico" (escolha gravada no navegador; sem ela, segue o campo), Recolher e fechar (X).

## 0.1.28 — 2026-12-03

Depende do PDV - Admin com a coluna `pdv_caixas.painel_venda` (`erp-pdv-admin/extras/2026-12-03_pdv_caixas_painel.sql`); sem ela, a vitrine continua como antes.

- Fechamento do caixa impresso (40 colunas): vendas por forma de pagamento, dinheiro na gaveta (troco inicial, vendas em dinheiro, suprimentos, sangrias, esperado, contado e diferença), movimentos, observação e assinatura. Sai sozinho ao fechar; "Imprimir de novo" na tela do resultado.
- Tela de venda por caixa (cadastro no PDV - Admin): vitrine de imagens ou teclado numérico grande à esquerda (dígitos, apagar, limpar, Qtd = F3 e Enter).
- Mesas: Mapa do salão e Atualizar no rodapé, à esquerda, com ícones maiores; o Enter da janela não aciona esses botões.
- Pré-conta das mesas impressa pela mesma rotina do fechamento (agente ou navegador).

## 0.1.27 — 2026-12-03

Script em `extras/` (com reversão): `2026-12-03_pdv_caixa_movimentos.sql` (rodar antes de usar esta versão: sem a tabela o caixa não abre).

- Abertura do caixa gravada com o troco inicial (`pdv_caixa_movimentos`); com o caixa já aberto, recarregar a página não pede o troco de novo.
- Mais → Caixa: o que entrou no turno em cada forma de pagamento (sem as canceladas, dinheiro sem o troco), suprimento, sangria e o dinheiro que deve estar na gaveta (troco inicial + dinheiro + suprimentos − sangrias).
- Fechamento do caixa com o dinheiro contado: mostra se confere, sobra ou falta, grava contado e esperado e volta para a abertura.
- Venda com troco: o troco fica numa tela grande até o operador teclar ou tocar, e só então vai para o caixa livre.

## 0.1.26 — 2026-12-02

- Agente de impressão renomeado para **BMsoft - Agente PDV** (1.2.0): `AgentePDV.exe`, instalado em `%LOCALAPPDATA%\BMsoft\AgentePDV`. Ao instalar, encerra o antigo BMImpressao.exe, traz a configuração dele (impressora, gaveta, sites liberados), tira do início do Windows e apaga a pasta antiga.
- Balança pelo agente: no menu do ícone, Balança com a porta COM, velocidade, formato e "Ler peso agora". O PDV lê o peso pelo agente (`GET /peso`) e, sem agente ou sem balança nele, pelo Web Serial do navegador como antes. Peso continua capturado, nunca digitado (Teste 17 do PAF).

## 0.1.25 — 2026-12-02

- Finalização da venda em modal com abas (Cliente e ajustes / Pagamento / Valor recebido; Enter avança, Esc volta), tamanho fixo e em duas colunas: à direita o resumo e os pagamentos lançados (botão Remover), sem rolar a tela.
- Formas de pagamento em cards com ícone, todas à vista (setas ← ↑ → ↓); tudo grande para monitor touch. Intermediador do pagamento já escolhido quando há um só.
- Campo do intermediador com lista própria logo abaixo do campo (setas, Enter, Esc), no lugar do `datalist` que o navegador desenhava fora do lugar no modal.
- Sim/não do PDV: botão grande de marcar no lugar da chavinha; "Cliente digita" e "Estrangeiro" ao lado do CPF/CNPJ.
- Produto com preço de venda zerado não entra no cupom.
- Mesas ocupadas com luzinha vermelha neon no mapa do salão.
- Vitrine busca as imagens online quando o cache do navegador não grava.
- Monitor do PDV - Admin: sinal de vida do caixa (`pdv_caixas.ultimo_sinal`, no máximo a cada 30 s) e caixa da venda em `mov_nfce.caixa_id`.

## 0.1.24 — 2026-12-02

PAF-NFC-e SC, Bloco II (bares e restaurantes), conforme `extras/2026-12-02_estudo_paf_bares_restaurantes.md`. Scripts em `extras/` (com reversão): `2026-12-01_pdv_caixas_serie.sql`, `2026-12-02_pdv_contas.sql`, `2026-12-02_pdv_contas_cozinha.sql`, `2026-12-02_pdv_mesas.sql`.

- Mesas e comandas (filial com `paf_restaurante`): lançar, transferir (item, parte dele ou a conta inteira), contestar item e fechar no caixa; a NFC-e leva a mesa/comanda e os itens contestados saem em NFC-e à parte, cancelada logo depois. Aviso "AGUARDE A EMISSÃO DO DOCUMENTO FISCAL" nas telas com itens de mesa.
- Lançar na mesa/comanda: tela grande com cards dos produtos (foto, categorias da pesquisa por categoria e busca), pedido com vários produtos (− e +, peso nos pesados, total) lançado de uma vez.
- Cadastro de mesas do salão (Mais → Mesas do salão: número, nome, área, ativa; incluir várias por faixa). Com mesas cadastradas, só abre mesa do cadastro; mapa do salão com as livres e as ocupadas na tela de mesas.
- Pré-conta impressa (sem dado fiscal e sem os contestados), pelo agente ou pelo navegador.
- Celular do garçom (`/garcom`), sem fechamento; posto de pesagem do self-service (`/pesagem`), peso só da balança.
- Pedido para a cozinha (`/cozinha`): mesa, garçom e produtos, sem valor, com botão Pronto; só os produtos marcados "Vai para a cozinha" no erp-estoque.
- Produção do dia (Mais): produtos vendidos e insumos pela ficha técnica; gera no erp-vendas as vendas 5.926 (insumos) e 1.926 (produtos) para a NF-e.
- Menu Fiscal: "Mesas Abertas" e "Transferências entre Mesas"; Arquivo V com os registros S4, S5 e S6.
- Série da NFC-e por caixa (`pdv_caixas.serie_nfce`); sem ela, a menor série ativa que não seja de outro caixa.
- Diálogo de confirmação por cima das janelas (antes ficava escondido atrás delas).
- Tela de login com a ilustração de um frente de caixa.

## 0.1.23 — 2026-12-02

- Botão de tela cheia (só o ícone) logo à direita do "Sair", no cabeçalho do operador: faz o mesmo que o item 8 do menu Mais e troca o ícone ao entrar e sair (inclusive pelo Esc).

## 0.1.22 — 2026-12-02

- Menu Mais da tela do operador: item 8 "Tela cheia" (como o F11), que vira "Sair da tela cheia" quando ligado.

## 0.1.21 — 2026-12-02

- Tela do cliente com o caixa livre: os mesmos slides da tela do operador rodam na tela inteira, esticados até preencher tudo, com o selo "CAIXA LIVRE" no canto. Sem imagem do dia, continua a tela azul do CAIXA LIVRE.

## 0.1.20 — 2026-12-01

- Emitente da NFC-e pelo id da filial, não mais pelo CNPJ: a empresa 0 (testes, homologação) e a 1 (notas verdadeiras) usam o mesmo CNPJ e certificado, cada uma com o próprio emitente no erp-nfe (0.1.29, script `extras/2026-12-01_emitente_testes_empresa_0.sql` de lá).

## 0.1.19 — 2026-11-30

- Consumidor estrangeiro (Requisito IV, II, a): toggle "Estrangeiro" ao lado do CPF/CNPJ do consumidor; ligado, o campo aceita o documento estrangeiro (passaporte etc.: 5 a 20 letras, números, ponto, barra ou hífen) e a venda sai em NFC-e com `idEstrangeiro` no destinatário.
- O concentrador bancário (erp-bancos) passa a se chamar "BM-Bancos" nas mensagens do PIX no banco.

## 0.1.18 — 2026-11-30

- Versão do PDV no cabeçalho da tela do cupom ("PDV Cupom · BMsoft Sistemas · v0.1.18"), lida do `package.json` no build: o operador confere se o caixa já está com a versão nova (o PWA só troca de versão ao ser aberto de novo).

## 0.1.17 — 2026-11-30

- DANFE da NFC-e em ESC/POS nativo: com o agente no modo ESC/POS, o PDV pede ao erp-nfe (0.1.26) os comandos prontos e o cupom sai com as letras da própria impressora (fonte B no texto, fonte A em negrito nos destaques) e o QR-Code gerado por ela, bem mais rápido que a imagem. Em qualquer falha (agente antigo, erp-nfe sem o ESC/POS, NF-e em folha), imprime pelo PDF como antes.
- Agente BMsoft Impressão 1.1.0: informa o modo e a largura da bobina no `/status` e imprime comandos ESC/POS prontos (`application/octet-stream`), acrescentando o corte. Para atualizar: Sair no ícone do agente e abrir o `.exe` novo.

## 0.1.16 — 2026-11-30

- Agente de impressão BMsoft Impressão (`agente/`, compilado com `agente/compilar.cmd` em `public/agente/BMImpressao.exe`, baixado em Mais → "Baixar o agente de impressão"): fica perto do relógio, abre com o Windows e imprime o DANFE e os comprovantes TEF direto, sem a janela do navegador e sem o espaço em branco do driver. Cada site é liberado uma vez no próprio agente; sem ele, o PDV imprime pelo navegador como antes.
- Modo ESC/POS no agente: DANFE como imagem na largura da bobina (80 ou 58 mm), comprovante em texto com acentos, corte do papel, impressora de rede por IP (porta 9100) e gaveta de dinheiro, aberta pelo PDV na venda com dinheiro (desligada por padrão no agente).

## 0.1.15 — 2026-11-30

- Foco no EAN ao abrir o caixa: a tela do cliente, que abre junto, devolve o foco do Windows para a janela do operador (o leitor de código de barras digita no EAN, não na tela do cliente).

## 0.1.14 — 2026-11-30

- Impressão direta: o DANFE (emissão, reimpressão e 2ª via de contingência) vai para a impressão sem abrir aba; com o Chrome/PWA do caixa aberto com `--kiosk-printing`, sai direto na impressora padrão do Windows.
- PDV instalado (PWA): ao abrir, volta ao monitor principal do Windows, ocupando a tela toda, quando o Chrome o reabre no monitor do cliente (precisa da permissão de gerenciamento de janelas).

## 0.1.13 — 2026-11-30

- Teclado virtual: botão X no canto para fechar sem ir ao menu "Mais"; o link do login acompanha.
- Tela do cliente: sem a permissão de gerenciamento de janelas (ou com um monitor só), abre do tamanho da tela inteira em vez de 1024×768.

## 0.1.12 — 2026-11-29

- Menu Fiscal, Arquivo III: valor unitário do DAV (D5/D6) com 4 casas, como no cadastro do preço.
- Menu Fiscal, Arquivo I: o estoque (E2) é o da abertura do último dia do período pedido (sem data final, hoje); dia sem nota usa a posição do fim do dia.
- Menu Fiscal, exportação de XML: período sem DF-e gera o arquivo assinado "SEM INFORMACOES" (Requisito VI, § 8º) em vez de erro.

## 0.1.11 — 2026-11-29

- PAF por filial (`sys_empresas.paf_uf`, script `extras/2026-11-29_sys_empresas_paf_uf.sql`): filial sem PAF não mostra Menu Fiscal, avisos "MENU FISCAL INACESSÍVEL" nem o botão do caixa livre (rotas do Menu Fiscal recusam), e a nota sai sem a versão e o obsFisco do PAF; intermediador do pagamento opcional.

## 0.1.10 — 2026-11-24

- E-mail da nota: sai pelo erp-nfe com a conta de e-mail da empresa gravada no BM-Master.

## 0.1.9 — 2026-11-23

- Marca BM na tela: mensagens e textos citam o "BM-Master" (no lugar de "ERP-Master"). Vale para o token do caixa, o aviso da balança e os erros de registro.

## 0.1.8 — 2026-11-23

- Custo médio nas saídas: as vendas gravam `custo_medio` e `estoque_valor` no movimento, mantendo o médio da filial (mesma conta do erp-compras).
- Nome "ERP-Master" no lugar de "BM-Master" em mensagens e comentários.

## 0.1.7 — 2026-11-23

- PAF-NFC-e (Ato DIAT 54/2026 e RICMS/SC Anexo 11), adequações da auditoria:
  - Venda: cupom conferido antes de cobrar (TEF/PIX); recusa serviço, produto inativo, grupo tributário sem CST do ICMS/IBS-CBS e cClassTrib; intermediador escolhido em todo pagamento (só tipo P); troco só de dinheiro e menor que ele; dinheiro gravado sem o troco; CPF com IE no cadastro sai em NF-e; código impresso = GTIN ou id.
  - Contingência: DANFE em duas vias (via do estabelecimento), aviso de fila parada com o prazo do art. 104 § 1º, reimpressão da nota gerada de novo, "Gerar de novo" da contingência recusada, aviso de NF-e de estorno (art. 106), números abandonados com opção de inutilizar (art. 108), registro da venda que falha reenviado.
  - Menu Fiscal: aviso "MENU FISCAL INACESSÍVEL NESTA TELA" em todas as telas e botão no caixa livre; Arquivo I com J1/N1 de todas as notas e J2/N2 da contingência, A2 sem troco e sem "Sem pagamento" e com as notas do erp-vendas e do erp-nfe, P2/E2 com inativos e sem CST inventado, estoque parcial por código, id ou nome, ordem por série; Arquivo III com D4 fechando e item cancelado do DAV; filtro de ambiente; data da última atualização pela `sys_paf`.
  - EConf só com pagamento eletrônico.
- Clube de descontos: associado com o CPF na venda leva o preço das listas do clube (script `extras/2026-11-22_clube_descontos.sql`).
- Scripts: `extras/2026-11-23_sys_paf_versao.sql` e `extras/2026-11-23_pagamentos_sem_troco.sql` (tira o troco dos pagamentos antigos; fazer backup antes).

## 0.1.6 — 2026-11-21

- Caixas cadastrados no BM-Master (`pdv_caixas`): o computador se registra com o token do caixa; teclado virtual, TEF SiTEF e balança configurados por caixa (scripts `extras/2026-11-20_pdv_caixas*.sql` e `extras/2026-11-21_pdv_caixas_*.sql`).
- TEF pelo SiTEF (CliSiTef) no lugar do SuperTEF; PIX cobrado no banco pelo BMBancos, com QR Code na tela e baixa automática (`BANCOS_URL`/`BANCOS_SECRET`).
- Vitrine de imagens no caixa e tela do cliente em segundo monitor (`pdv_imagens`, scripts `extras/2026-11-20_pdv_imagens.sql` e `extras/2026-11-21_pdv_imagens_tela.sql`).
- Pesquisa por categoria (código 77) com fotos dos produtos, para hortifrúti e padaria (script `extras/2026-11-21_categorias_pdv_pesquisa.sql`).
- Balança de checkout pela porta serial/USB (Web Serial, protocolo ENQ/STX): produto por kg pede o peso, tecla `*` lê de novo; quantidade sempre com 3 casas.
- Teclado virtual menor.
- RICMS/SC Anexo 11: código interno ou GTIN inválido vai como "SEM GTIN" (arts. 96 VIII e 99 § 1º); venda a partir de R$ 200.000,00 sai em NF-e (art. 96 § 7º); cancelamento da NFC-e só até 30 min da autorização, depois orienta a NF-e de estorno (art. 106); XML e DANFE ao cliente por e-mail ou download em Notas emitidas (art. 103 § 5º).

## 0.1.5 — 2026-11-20

- Publicação na Vercel: a API caía ao carregar o `package.json` (import de JSON sem `with { type: 'json' }`); variáveis de ambiente cadastradas no projeto.

## 0.1.4 — 2026-11-20

- Dados da empresa desenvolvedora e da arquitetura do PAF-NFC-e (Identificação do Menu Fiscal, registro U2 do Arquivo I e arqBD/arqSist do XML) passam a vir da tabela `sys_paf`, uma linha para todo o ERP (script `extras/2026-11-20_sys_paf.sql`); saem as variáveis `PAF_*` do `.env`.

## 0.1.3 — 2026-11-20

- Venda recusa item com substituição tributária sem CEST (o PAF-NFC-e exige o cadastro completo, Requisito VII).

## 0.1.2 — 2026-11-20

- Abertura de caixa só com o troco inicial: saiu o arquivo de configuração (.ini), que não aplicava nenhum valor (série, número e chave vêm do erp-nfe).
- Base local sem a tabela de atalhos do .ini (versão 2 da base, apaga a tabela antiga).

## 0.1.1 — 2026-11-20

Primeiro envio ao repositório bmsoftweb/erp-pdv.

- Migrado do Next.js (AI Studio) para Vite + React + Express, no banco `bmerp_000000` e com o mesmo login do erp-vendas; credenciais só no `.env`.
- PAF-NFC-e SC (Ato DIAT 54/2026):
  - NFC-e emitida só pelo erp-nfe (concentrador); série, número e chave vêm de lá.
  - Contingência offline (tpEmis 9) quando a SEFAZ não responde, com transmissão automática a cada minuto e quando a internet volta; cancelamento e EConf bloqueados até a autorização.
  - Menu Fiscal: identificação do PAF (arquitetura em nuvem com o nome do provedor), Registros do PAF assinados e exportação dos XML, incluindo os eventos de cancelamento.
  - Cancelamento e conciliação financeira (EConf) pela lista de notas emitidas.
- PWA instalável que abre sem internet; a venda só é concluída com conexão (o cupom continua aberto).
- Base local no IndexedDB (Dexie): produtos sincronizados ao abrir e quando a internet volta. Saíram o sql.js e o arquivo `.db` físico.
- Leitura do código de barras: procura o código exato antes de tratar como etiqueta de balança.
- Intermediadores de pagamento: última lista guardada para usar sem conexão.
