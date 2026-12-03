// BMsoft - Agente PDV: agente do PDV que fica perto do relógio do Windows e imprime direto na impressora, sem a
// janela de impressão do navegador. O PDV (no navegador) manda o DANFE em PDF ou o comprovante TEF em texto para
// http://127.0.0.1:17890/imprimir. Também lê a balança na porta COM (GET /peso), no lugar do Web Serial do navegador.
// Compilar com compilar.cmd (C# 5 do .NET Framework 4 que já vem no Windows).
//
// Ao abrir fora da pasta do agente (o arquivo baixado), ele se copia para %LOCALAPPDATA%\BMsoft\AgentePDV, liga
// com o Windows e abre a cópia. Cada site que pede para imprimir precisa ser liberado uma vez (pergunta na tela).
// Até a 1.2.0 ele se chamava BMsoft Impressão (BMImpressao.exe em %LOCALAPPDATA%\BMsoft\Impressao): a instalação
// encerra o antigo e traz a configuração dele (MigrarAntigo).

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Drawing.Printing;
using System.Drawing.Text;
using System.IO;
using System.IO.Ports;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;
using Windows.Data.Pdf;
using Windows.Foundation;
using Point = System.Drawing.Point;
using Size = System.Drawing.Size;
using TamanhoPdf = Windows.Foundation.Size;
using Windows.Storage.Streams;

static class Agente
{
    const string VERSAO = "1.2.0";
    const int PORTA = 17890;
    const string CHAVE_RUN = @"Software\Microsoft\Windows\CurrentVersion\Run";
    const string NOME_RUN = "BMsoftAgentePDV";

    static readonly string Pasta = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"BMsoft\AgentePDV");
    static readonly string Instalado = Path.Combine(Pasta, "AgentePDV.exe");
    static readonly string ArqConfig = Path.Combine(Pasta, "config.txt");

    /** Vazio = impressora padrão do Windows */
    static string impressora = "";
    /** ESC/POS: comandos direto para a impressora (corte, gaveta, sem o tamanho de papel do driver); senão, o driver */
    static bool escpos = false;
    /** ESC/POS pela rede (IP:porta, normalmente 9100) em vez da impressora do Windows */
    static string rede = "";
    /** Pontos por linha na ESC/POS: 576 = bobina de 80 mm, 384 = 58 mm (203 dpi) */
    static int largura = 576;
    static bool corte = true;
    /** Abre a gaveta de dinheiro (ligada na impressora) quando o PDV pede, na venda com dinheiro */
    static bool gaveta = false;
    /** Porta COM da balança; vazio = sem balança no agente (o PDV lê pelo Web Serial do navegador) */
    static string balanca = "";
    /** Velocidade (bauds) e formato da balança (bits de dados, paridade N/E/O, bits de parada): o manual da balança diz */
    static int velocidade = 9600;
    static string formato = "8N1";
    static SerialPort serial;
    // ponytail: uma leitura de balança por vez (um operador, uma balança)
    static readonly object travaBalanca = new object();
    /** Sites liberados para imprimir (origem: https://endereco) */
    static readonly List<string> origens = new List<string>();

    static NotifyIcon icone;
    /** Janela invisível por cima de tudo: dona das perguntas e da fila da interface */
    static Form dono;
    // ponytail: uma impressão por vez (o caixa imprime um cupom de cada vez)
    static readonly object trava = new object();

    [STAThread]
    static void Main(string[] args)
    {
        bool sozinho;
        var mutex = new Mutex(true, "BMsoft.AgentePDV", out sozinho);
        if (!sozinho)
        {
            MessageBox.Show("O BMsoft - Agente PDV já está rodando (ícone perto do relógio).\n\nPara atualizar, clique com o botão direito no ícone, escolha Sair e abra este arquivo de novo.",
                "BMsoft - Agente PDV", MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }

        string atual = Assembly.GetExecutingAssembly().Location;
        if (!string.Equals(Path.GetFullPath(atual), Path.GetFullPath(Instalado), StringComparison.OrdinalIgnoreCase))
        {
            try
            {
                Directory.CreateDirectory(Pasta);
                MigrarAntigo();
                File.Copy(atual, Instalado, true);
                LigarComWindows(true);
            }
            catch (Exception e)
            {
                MessageBox.Show("Não foi possível instalar o BMsoft - Agente PDV:\n\n" + e.Message, "BMsoft - Agente PDV", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }
            mutex.ReleaseMutex();
            mutex.Close();
            Process.Start(Instalado, "--instalado");
            return;
        }

        LerConfig();
        Application.EnableVisualStyles();
        dono = new Form { ShowInTaskbar = false, FormBorderStyle = FormBorderStyle.None, TopMost = true, Opacity = 0, StartPosition = FormStartPosition.Manual, Location = new Point(-3000, -3000), Size = new Size(1, 1) };
        IntPtr criar = dono.Handle; // a fila da interface (Invoke) precisa da janela criada

        icone = new NotifyIcon { Icon = Icon.ExtractAssociatedIcon(Instalado), Text = "BMsoft - Agente PDV", Visible = true, ContextMenuStrip = new ContextMenuStrip() };
        icone.ContextMenuStrip.Opening += (s, e) => MontarMenu(icone.ContextMenuStrip);
        MontarMenu(icone.ContextMenuStrip);

        var ouvinte = new HttpListener();
        ouvinte.Prefixes.Add("http://127.0.0.1:" + PORTA + "/");
        ouvinte.Prefixes.Add("http://localhost:" + PORTA + "/");
        try
        {
            ouvinte.Start();
        }
        catch (Exception e)
        {
            MessageBox.Show("A porta " + PORTA + " está em uso por outro programa:\n\n" + e.Message, "BMsoft - Agente PDV", MessageBoxButtons.OK, MessageBoxIcon.Error);
            icone.Visible = false;
            return;
        }
        new Thread(() =>
        {
            while (true)
            {
                HttpListenerContext ctx;
                try { ctx = ouvinte.GetContext(); }
                catch { return; }
                ThreadPool.QueueUserWorkItem(_ => Atender(ctx));
            }
        }) { IsBackground = true }.Start();

        if (Array.IndexOf(args, "--instalado") >= 0)
            icone.ShowBalloonTip(8000, "BMsoft - Agente PDV instalado", "O PDV agora imprime direto na " + NomeImpressora() + ". Ele abre sozinho com o Windows.", ToolTipIcon.Info);

        Application.Run();
    }

    // ===================== Configuração =====================

    static void LerConfig()
    {
        if (!File.Exists(ArqConfig)) return;
        foreach (string linha in File.ReadAllLines(ArqConfig, Encoding.UTF8))
        {
            int i = linha.IndexOf('=');
            if (i < 0) continue;
            string chave = linha.Substring(0, i), valor = linha.Substring(i + 1);
            if (chave == "impressora") impressora = valor;
            if (chave == "modo") escpos = valor == "escpos";
            if (chave == "rede") rede = valor;
            if (chave == "largura") largura = valor == "384" ? 384 : 576;
            if (chave == "corte") corte = valor != "0";
            if (chave == "gaveta") gaveta = valor == "1";
            if (chave == "balanca") balanca = valor;
            if (chave == "velocidade") int.TryParse(valor, out velocidade);
            if (chave == "formato" && valor.Length == 3) formato = valor;
            if (chave == "origem" && valor != "") origens.Add(valor);
        }
    }

    static void GravarConfig()
    {
        var linhas = new List<string> {
            "impressora=" + impressora, "modo=" + (escpos ? "escpos" : "driver"), "rede=" + rede,
            "largura=" + largura, "corte=" + (corte ? "1" : "0"), "gaveta=" + (gaveta ? "1" : "0"),
            "balanca=" + balanca, "velocidade=" + velocidade, "formato=" + formato,
        };
        lock (origens) foreach (string o in origens) linhas.Add("origem=" + o);
        Directory.CreateDirectory(Pasta);
        File.WriteAllLines(ArqConfig, linhas, Encoding.UTF8);
    }

    /**
     * BMsoft Impressão (o agente até a 1.2.0, com outro nome): encerra (senão os dois brigam pela porta 17890), traz a
     * configuração com os sites liberados, tira do início do Windows e apaga a pasta dele.
     */
    static void MigrarAntigo()
    {
        string antiga = Path.Combine(Path.GetDirectoryName(Pasta), "Impressao");
        int eu = Process.GetCurrentProcess().Id;
        foreach (Process p in Process.GetProcessesByName("BMImpressao"))
            if (p.Id != eu)
                try { p.Kill(); p.WaitForExit(5000); }
                catch { /* já fechou */ }
        string cfg = Path.Combine(antiga, "config.txt");
        if (File.Exists(cfg) && !File.Exists(ArqConfig)) File.Copy(cfg, ArqConfig);
        using (var k = Registry.CurrentUser.OpenSubKey(CHAVE_RUN, true))
            if (k != null) k.DeleteValue("BMsoftImpressao", false);
        try { if (Directory.Exists(antiga)) Directory.Delete(antiga, true); }
        catch { /* fica a pasta, sem o agente ligado: não atrapalha */ }
    }

    static bool LigadoComWindows()
    {
        using (var k = Registry.CurrentUser.OpenSubKey(CHAVE_RUN))
            return k != null && k.GetValue(NOME_RUN) != null;
    }

    static void LigarComWindows(bool ligar)
    {
        using (var k = Registry.CurrentUser.CreateSubKey(CHAVE_RUN))
        {
            if (ligar) k.SetValue(NOME_RUN, "\"" + Instalado + "\"");
            else k.DeleteValue(NOME_RUN, false);
        }
    }

    static string NomeImpressora()
    {
        if (escpos && rede != "") return "rede " + rede;
        return impressora != "" ? impressora : new PrinterSettings().PrinterName;
    }

    static ToolStripMenuItem Opcao(string texto, bool marcada, Action acao)
    {
        var item = new ToolStripMenuItem(texto) { Checked = marcada };
        item.Click += (s, e) => { acao(); GravarConfig(); };
        return item;
    }

    // ===================== Menu do ícone =====================

    static void MontarMenu(ContextMenuStrip menu)
    {
        menu.Items.Clear();
        menu.Items.Add(new ToolStripMenuItem("BMsoft - Agente PDV " + VERSAO) { Enabled = false });
        menu.Items.Add(new ToolStripSeparator());

        bool naRede = escpos && rede != "";
        var lista = new ToolStripMenuItem("Impressora: " + NomeImpressora());
        lista.DropDownItems.Add(Opcao("Padrão do Windows (" + new PrinterSettings().PrinterName + ")", !naRede && impressora == "", () => { impressora = ""; rede = ""; }));
        lista.DropDownItems.Add(new ToolStripSeparator());
        foreach (string nome in PrinterSettings.InstalledPrinters)
        {
            string esta = nome;
            lista.DropDownItems.Add(Opcao(nome, !naRede && impressora == nome, () => { impressora = esta; rede = ""; }));
        }
        if (escpos)
        {
            lista.DropDownItems.Add(new ToolStripSeparator());
            var ip = new ToolStripMenuItem("Impressora de rede (IP)" + (naRede ? ": " + rede : "") + "…") { Checked = naRede };
            ip.Click += (s, e) =>
            {
                string v = Microsoft.VisualBasic.Interaction.InputBox("IP da impressora na rede (porta 9100 se não informar):\n\nEx.: 192.168.0.50 ou 192.168.0.50:9100\n\nEm branco volta para a impressora do Windows.", "BMsoft - Agente PDV", rede).Trim();
                rede = v;
                GravarConfig();
            };
            lista.DropDownItems.Add(ip);
        }
        menu.Items.Add(lista);

        var modo = new ToolStripMenuItem("Modo: " + (escpos ? "ESC/POS" : "driver do Windows"));
        modo.DropDownItems.Add(Opcao("Driver do Windows (qualquer impressora)", !escpos, () => escpos = false));
        modo.DropDownItems.Add(Opcao("ESC/POS (térmica: corta o papel e abre a gaveta)", escpos, () => escpos = true));
        if (escpos)
        {
            modo.DropDownItems.Add(new ToolStripSeparator());
            modo.DropDownItems.Add(Opcao("Bobina de 80 mm", largura == 576, () => largura = 576));
            modo.DropDownItems.Add(Opcao("Bobina de 58 mm", largura == 384, () => largura = 384));
            modo.DropDownItems.Add(new ToolStripSeparator());
            modo.DropDownItems.Add(Opcao("Cortar o papel", corte, () => corte = !corte));
        }
        menu.Items.Add(modo);

        menu.Items.Add(Opcao("Gaveta de dinheiro (abre na venda com dinheiro)", gaveta, () => gaveta = !gaveta));
        if (gaveta)
        {
            var abrir = new ToolStripMenuItem("Abrir a gaveta agora");
            abrir.Click += (s, e) => ThreadPool.QueueUserWorkItem(_ =>
            {
                try { AbrirGaveta(); }
                catch (Exception ex) { Avisar("Não foi possível abrir a gaveta: " + ex.Message, ToolTipIcon.Error); }
            });
            menu.Items.Add(abrir);
        }

        var bal = new ToolStripMenuItem("Balança: " + (balanca != "" ? balanca : "nenhuma"));
        bal.DropDownItems.Add(Opcao("Nenhuma (o PDV lê pelo navegador)", balanca == "", () => { balanca = ""; FecharBalanca(); }));
        bal.DropDownItems.Add(new ToolStripSeparator());
        foreach (string nome in SerialPort.GetPortNames())
        {
            string esta = nome;
            bal.DropDownItems.Add(Opcao(nome, balanca == nome, () => { balanca = esta; FecharBalanca(); }));
        }
        if (balanca != "")
        {
            bal.DropDownItems.Add(new ToolStripSeparator());
            var vel = new ToolStripMenuItem("Velocidade: " + velocidade);
            foreach (int v in new[] { 2400, 4800, 9600, 19200 })
            {
                int esta = v;
                vel.DropDownItems.Add(Opcao(v.ToString(), velocidade == v, () => { velocidade = esta; FecharBalanca(); }));
            }
            bal.DropDownItems.Add(vel);
            var fmt = new ToolStripMenuItem("Formato: " + formato);
            foreach (string v in new[] { "8N1", "7E1", "7O1", "8E1", "8O1" })
            {
                string esta = v;
                fmt.DropDownItems.Add(Opcao(v, formato == v, () => { formato = esta; FecharBalanca(); }));
            }
            bal.DropDownItems.Add(fmt);
            bal.DropDownItems.Add(new ToolStripSeparator());
            var ler = new ToolStripMenuItem("Ler peso agora");
            ler.Click += (s, e) => ThreadPool.QueueUserWorkItem(_ =>
            {
                try
                {
                    string r = Encoding.ASCII.GetString(LerBalanca()).Trim('\x02', '\x03', '\r', '\n', ' ');
                    Avisar("A balança respondeu: " + r + "\n(5 dígitos com 3 casas: 01250 = 1,250 kg; IIIII = instável)", ToolTipIcon.Info);
                }
                catch (Exception ex) { Avisar(ex.Message, ToolTipIcon.Error); }
            });
            bal.DropDownItems.Add(ler);
        }
        menu.Items.Add(bal);

        var teste = new ToolStripMenuItem("Imprimir teste");
        teste.Click += (s, e) => ThreadPool.QueueUserWorkItem(_ =>
        {
            try
            {
                ImprimirTexto("BMsoft - Agente PDV " + VERSAO + "\nTeste de impressão\n" + DateTime.Now.ToString("dd/MM/yyyy HH:mm:ss") + "\nImpressora: " + NomeImpressora() + "\n\n" + new string('-', 40) + "\n1234567890123456789012345678901234567890\nÁÉÍÓÚ ÇÃÕ àéíóú çãõ");
            }
            catch (Exception ex)
            {
                Avisar("Não foi possível imprimir o teste: " + ex.Message, ToolTipIcon.Error);
            }
        });
        menu.Items.Add(teste);

        var windows = new ToolStripMenuItem("Iniciar com o Windows") { Checked = LigadoComWindows() };
        windows.Click += (s, e) => LigarComWindows(!LigadoComWindows());
        menu.Items.Add(windows);

        int qtd;
        lock (origens) qtd = origens.Count;
        var esquecer = new ToolStripMenuItem("Esquecer os sites liberados (" + qtd + ")") { Enabled = qtd > 0 };
        esquecer.Click += (s, e) => { lock (origens) origens.Clear(); GravarConfig(); };
        menu.Items.Add(esquecer);

        menu.Items.Add(new ToolStripSeparator());
        var sair = new ToolStripMenuItem("Sair");
        sair.Click += (s, e) => { icone.Visible = false; Environment.Exit(0); };
        menu.Items.Add(sair);
    }

    static void Avisar(string texto, ToolTipIcon tipo)
    {
        dono.BeginInvoke(new Action(() => icone.ShowBalloonTip(8000, "BMsoft - Agente PDV", texto, tipo)));
    }

    // ===================== HTTP =====================

    static void Atender(HttpListenerContext ctx)
    {
        var req = ctx.Request;
        var resp = ctx.Response;
        try
        {
            string origem = req.Headers["Origin"];
            if (origem != null)
            {
                resp.AddHeader("Access-Control-Allow-Origin", origem);
                resp.AddHeader("Vary", "Origin");
            }
            // Site na internet chamando o computador local (Private Network Access do Chrome)
            resp.AddHeader("Access-Control-Allow-Private-Network", "true");

            if (req.HttpMethod == "OPTIONS")
            {
                resp.AddHeader("Access-Control-Allow-Methods", "GET, POST");
                resp.AddHeader("Access-Control-Allow-Headers", "Content-Type");
                Responder(resp, 204, null);
                return;
            }
            string caminho = req.Url.AbsolutePath.TrimEnd('/');
            if (req.HttpMethod == "GET" && caminho == "/status")
            {
                Responder(resp, 200, "{\"ok\":true,\"versao\":\"" + VERSAO + "\",\"impressora\":" + Json(NomeImpressora()) +
                    ",\"modo\":\"" + (escpos ? "escpos" : "driver") + "\",\"largura\":" + largura + ",\"balanca\":" + Json(balanca) + "}");
                return;
            }
            if (req.HttpMethod == "GET" && caminho == "/peso")
            {
                // 404: o PDV entende como "sem balança no agente" e lê pelo navegador (como no agente antigo, sem a rota)
                if (balanca == "") { Responder(resp, 404, "{\"error\":\"Sem balança no agente.\"}"); return; }
                if (!Liberado(origem)) { Responder(resp, 403, "{\"error\":\"Este site não foi liberado no BMsoft - Agente PDV deste computador.\"}"); return; }
                try
                {
                    byte[] lido = LerBalanca();
                    var sb = new StringBuilder("{\"bytes\":[");
                    for (int i = 0; i < lido.Length; i++) sb.Append(i > 0 ? "," : "").Append(lido[i]);
                    Responder(resp, 200, sb.Append("]}").ToString());
                }
                catch (Exception e)
                {
                    Responder(resp, 500, "{\"error\":" + Json(e.Message) + "}");
                }
                return;
            }
            if (req.HttpMethod != "POST" || (caminho != "/imprimir" && caminho != "/gaveta"))
            {
                Responder(resp, 404, "{\"error\":\"Rota não encontrada.\"}");
                return;
            }
            if (!Liberado(origem))
            {
                Responder(resp, 403, "{\"error\":\"Este site não foi liberado para imprimir neste computador.\"}");
                return;
            }
            if (caminho == "/gaveta")
            {
                // Desligada no agente (caixa sem gaveta): não manda nada para a impressora
                if (gaveta) AbrirGaveta();
                Responder(resp, 200, "{\"ok\":true,\"gaveta\":" + (gaveta ? "true" : "false") + "}");
                return;
            }

            byte[] corpo;
            using (var ms = new MemoryStream())
            {
                req.InputStream.CopyTo(ms);
                corpo = ms.ToArray();
            }
            string tipo = (req.ContentType ?? "").ToLowerInvariant();
            if (tipo.StartsWith("application/pdf"))
            {
                // Folha maior que bobina (DANFE A4 da NF-e): fica com a impressão do navegador
                if (!ImprimirPdf(corpo)) { Responder(resp, 415, "{\"error\":\"PDF não é de bobina.\"}"); return; }
            }
            else if (tipo.StartsWith("text/plain")) ImprimirTexto(Encoding.UTF8.GetString(corpo));
            else if (tipo.StartsWith("application/octet-stream") && escpos) ImprimirComandos(corpo);
            else { Responder(resp, 415, "{\"error\":\"Tipo não suportado: use application/pdf, text/plain ou (no modo ESC/POS) application/octet-stream.\"}"); return; }
            Responder(resp, 200, "{\"ok\":true}");
        }
        catch (Exception e)
        {
            Avisar("Não foi possível imprimir: " + e.Message, ToolTipIcon.Error);
            try { Responder(resp, 500, "{\"error\":" + Json(e.Message) + "}"); } catch { }
        }
    }

    static void Responder(HttpListenerResponse resp, int status, string json)
    {
        resp.StatusCode = status;
        if (json != null)
        {
            byte[] b = Encoding.UTF8.GetBytes(json);
            resp.ContentType = "application/json; charset=utf-8";
            resp.ContentLength64 = b.Length;
            resp.OutputStream.Write(b, 0, b.Length);
        }
        resp.Close();
    }

    static string Json(string s)
    {
        return "\"" + (s ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", "").Replace("\n", "\\n") + "\"";
    }

    static readonly object perguntando = new object();

    /** Sem Origin = programa deste computador (não é site): liberado. Site novo: pergunta uma vez na tela */
    static bool Liberado(string origem)
    {
        if (origem == null) return true;
        lock (perguntando)
        {
            lock (origens) if (origens.Contains(origem)) return true;
            bool sim = (bool)dono.Invoke(new Func<bool>(() => MessageBox.Show(dono,
                "O site abaixo quer usar a impressora e a balança deste computador:\n\n" + origem + "\n\nÉ o PDV da sua empresa? Libere só se reconhecer o endereço.",
                "BMsoft - Agente PDV", MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) == DialogResult.Yes));
            if (!sim) return false;
            lock (origens) origens.Add(origem);
            GravarConfig();
            return true;
        }
    }

    // ===================== Impressão =====================

    static PrintDocument NovoDocumento(string nome)
    {
        var pd = new PrintDocument { DocumentName = nome, OriginAtMargins = false };
        if (impressora != "") pd.PrinterSettings.PrinterName = impressora;
        if (!pd.PrinterSettings.IsValid) throw new Exception("impressora \"" + NomeImpressora() + "\" não encontrada.");
        pd.PrintController = new StandardPrintController(); // sem a janelinha "Imprimindo página…"
        // Teste sem papel: BMIMPRESSAO_ARQUIVO=c:\pasta\saida.pdf com a "Microsoft Print to PDF"
        string arquivo = Environment.GetEnvironmentVariable("BMIMPRESSAO_ARQUIVO");
        if (!string.IsNullOrEmpty(arquivo)) { pd.PrinterSettings.PrintToFile = true; pd.PrinterSettings.PrintFileName = arquivo; }
        return pd;
    }

    /** Folha do tamanho do conteúdo (milímetros → centésimos de polegada): a bobina não deixa branco em cima */
    static PaperSize Papel(double larguraMm, double alturaMm)
    {
        return new PaperSize("Cupom", (int)Math.Ceiling(larguraMm / 0.254), (int)Math.Ceiling(alturaMm / 0.254));
    }

    /** PDF de bobina (até 100 mm de largura): cada página vira imagem na largura imprimível da impressora */
    static bool ImprimirPdf(byte[] bytes)
    {
        lock (trava)
        {
            PdfDocument doc = AbrirPdf(bytes);
            // PdfPage.Size vem em DIPs (1/96 de polegada)
            TamanhoPdf primeira = doc.GetPage(0).Size;
            double larguraMm = primeira.Width / 96 * 25.4;
            if (larguraMm > 100) return false;
            if (escpos)
            {
                var cmd = new MemoryStream();
                cmd.Write(INICIAR, 0, INICIAR.Length);
                for (uint p = 0; p < doc.PageCount; p++)
                    using (Bitmap img = Renderizar(doc.GetPage(p), (uint)largura))
                        Raster(cmd, img);
                Finalizar(cmd);
                Enviar(cmd.ToArray(), "DANFE");
                return true;
            }

            var pd = NovoDocumento("DANFE");
            uint pagina = 0;
            pd.QueryPageSettings += (s, e) =>
            {
                TamanhoPdf t = doc.GetPage(pagina).Size;
                e.PageSettings.PaperSize = Papel(larguraMm, larguraMm * t.Height / t.Width + 3);
                e.PageSettings.Margins = new Margins(0, 0, 0, 0);
            };
            pd.PrintPage += (s, e) =>
            {
                Graphics g = e.Graphics;
                g.PageUnit = GraphicsUnit.Pixel; // pontos da impressora: a imagem sai 1:1, sem reamostrar
                // Na bobina ocupa a largura imprimível (72 mm na de 80); em folha comum, o tamanho real do cupom
                int larguraPx = (int)(Math.Min(e.PageSettings.PrintableArea.Width / 100f, larguraMm / 25.4) * g.DpiX);
                using (Bitmap img = Renderizar(doc.GetPage(pagina), (uint)larguraPx))
                {
                    PretoEBranco(img);
                    g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.NearestNeighbor;
                    g.DrawImage(img, 0, 0, larguraPx, img.Height * g.DpiY / g.DpiX);
                }
                pagina++;
                e.HasMorePages = pagina < doc.PageCount;
            };
            pd.Print();
            return true;
        }
    }

    /** Comandos ESC/POS prontos (DANFE NFC-e gerado no servidor): o agente só acrescenta o corte */
    static void ImprimirComandos(byte[] comandos)
    {
        lock (trava)
        {
            var cmd = new MemoryStream();
            cmd.Write(comandos, 0, comandos.Length);
            Finalizar(cmd);
            Enviar(cmd.ToArray(), "Cupom");
        }
    }

    /** Texto (comprovante TEF): fonte fixa do tamanho que cabe a linha mais comprida (no mínimo 40 colunas) */
    static void ImprimirTexto(string texto)
    {
        lock (trava)
        {
            string[] linhas = texto.Replace("\r", "").TrimEnd('\n').Split('\n');
            int colunas = 40;
            foreach (string l in linhas) colunas = Math.Max(colunas, l.Length);
            if (escpos)
            {
                var cmd = new MemoryStream();
                cmd.Write(INICIAR, 0, INICIAR.Length);
                // Página de código 860 (português) para os acentos; linha mais comprida que a fonte A: fonte B (menor)
                int colunasA = largura == 384 ? 32 : 48;
                Bytes(cmd, 0x1B, 0x74, 3, 0x1B, 0x4D, (byte)(colunas > colunasA ? 1 : 0));
                byte[] t = Encoding.GetEncoding(860).GetBytes(string.Join("\n", linhas) + "\n");
                cmd.Write(t, 0, t.Length);
                Finalizar(cmd);
                Enviar(cmd.ToArray(), "Comprovante");
                return;
            }

            var pd = NovoDocumento("Comprovante");
            float larguraPol = pd.DefaultPageSettings.PrintableArea.Width / 100f;
            if (larguraPol <= 0 || larguraPol > 4) larguraPol = 72 / 25.4f; // impressora sem bobina: 72 mm
            // Courier New: cada caractere tem 0,6 do tamanho da fonte
            float pontos = larguraPol * 72 / (0.6f * colunas);
            float alturaLinhaPol = pontos * 1.18f / 72;
            double alturaMm = (linhas.Length * alturaLinhaPol + 0.3) * 25.4;

            pd.QueryPageSettings += (s, e) =>
            {
                e.PageSettings.PaperSize = Papel(80, alturaMm);
                e.PageSettings.Margins = new Margins(0, 0, 0, 0);
            };
            pd.PrintPage += (s, e) =>
            {
                Graphics g = e.Graphics;
                g.PageUnit = GraphicsUnit.Inch;
                g.TextRenderingHint = TextRenderingHint.SingleBitPerPixelGridFit;
                using (var fonte = new Font("Courier New", pontos, FontStyle.Regular, GraphicsUnit.Point))
                {
                    var fmt = StringFormat.GenericTypographic;
                    for (int i = 0; i < linhas.Length; i++)
                        g.DrawString(linhas[i], fonte, Brushes.Black, 0, i * alturaLinhaPol, fmt);
                }
            };
            pd.Print();
        }
    }

    // ===================== ESC/POS =====================

    /** ESC @: reinicia a impressora (fonte, alinhamento e página de código no padrão) */
    static readonly byte[] INICIAR = { 0x1B, 0x40 };

    static void Bytes(Stream s, params byte[] b)
    {
        s.Write(b, 0, b.Length);
    }

    /** Imagem em faixas de 256 linhas pelo GS v 0 (raster), 1 bit por ponto: preto abaixo de 160 de luz */
    static void Raster(Stream s, Bitmap img)
    {
        int bytesLinha = (img.Width + 7) / 8;
        BitmapData d = img.LockBits(new Rectangle(0, 0, img.Width, img.Height), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        var px = new byte[d.Stride * d.Height];
        Marshal.Copy(d.Scan0, px, 0, px.Length);
        img.UnlockBits(d);
        for (int topo = 0; topo < img.Height; topo += 256)
        {
            int linhas = Math.Min(256, img.Height - topo);
            Bytes(s, 0x1D, 0x76, 0x30, 0, (byte)(bytesLinha % 256), (byte)(bytesLinha / 256), (byte)(linhas % 256), (byte)(linhas / 256));
            var faixa = new byte[bytesLinha * linhas];
            for (int y = 0; y < linhas; y++)
                for (int x = 0; x < img.Width; x++)
                {
                    int i = (topo + y) * d.Stride + x * 4;
                    int luz = px[i + 3] < 128 ? 255 : (px[i] * 114 + px[i + 1] * 587 + px[i + 2] * 299) / 1000;
                    if (luz < 160) faixa[y * bytesLinha + x / 8] |= (byte)(0x80 >> (x % 8));
                }
            s.Write(faixa, 0, faixa.Length);
        }
    }

    /** Avança o papel até a lâmina e corta (GS V 66: corte parcial, o cupom fica preso para o cliente puxar) */
    static void Finalizar(Stream s)
    {
        if (corte) Bytes(s, 0x1D, 0x56, 66, 0);
        else Bytes(s, 0x1B, 0x64, 6);
    }

    /** ESC p: pulso no pino 2 do conector da gaveta (o das gavetas comuns) */
    static void AbrirGaveta()
    {
        lock (trava) Enviar(new byte[] { 0x1B, 0x70, 0, 25, 250 }, "Gaveta");
    }

    /** Bytes crus para a impressora: pela rede (IP:porta, 9100 se não tiver) ou pelo spooler do Windows (RAW) */
    static void Enviar(byte[] dados, string nome)
    {
        if (rede != "")
        {
            string[] partes = rede.Split(':');
            int porta = partes.Length > 1 ? int.Parse(partes[1]) : 9100;
            using (var tcp = new System.Net.Sockets.TcpClient())
            {
                if (!tcp.ConnectAsync(partes[0], porta).Wait(3000)) throw new Exception("a impressora " + rede + " não respondeu.");
                tcp.GetStream().Write(dados, 0, dados.Length);
            }
            return;
        }
        string nomeImpressora = impressora != "" ? impressora : new PrinterSettings().PrinterName;
        IntPtr h;
        if (!OpenPrinter(nomeImpressora, out h, IntPtr.Zero)) throw new Exception("impressora \"" + nomeImpressora + "\" não encontrada.");
        try
        {
            if (StartDocPrinter(h, 1, new DOC_INFO_1 { pDocName = nome, pDataType = "RAW" }) == 0)
                throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
            StartPagePrinter(h);
            int escritos;
            bool ok = WritePrinter(h, dados, dados.Length, out escritos);
            EndPagePrinter(h);
            EndDocPrinter(h);
            if (!ok) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
        }
        finally
        {
            ClosePrinter(h);
        }
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    class DOC_INFO_1
    {
        public string pDocName;
        public string pOutputFile;
        public string pDataType;
    }

    [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool OpenPrinter(string nome, out IntPtr h, IntPtr padrao);
    [DllImport("winspool.drv", SetLastError = true)]
    static extern bool ClosePrinter(IntPtr h);
    [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern int StartDocPrinter(IntPtr h, int nivel, [In] DOC_INFO_1 doc);
    [DllImport("winspool.drv", SetLastError = true)]
    static extern bool EndDocPrinter(IntPtr h);
    [DllImport("winspool.drv", SetLastError = true)]
    static extern bool StartPagePrinter(IntPtr h);
    [DllImport("winspool.drv", SetLastError = true)]
    static extern bool EndPagePrinter(IntPtr h);
    [DllImport("winspool.drv", SetLastError = true)]
    static extern bool WritePrinter(IntPtr h, byte[] dados, int qtd, out int escritos);

    // ===================== Balança =====================

    /**
     * Uma leitura, protocolo ENQ → STX peso ETX (Toledo, Filizola, Elgin e compatíveis): devolve a resposta crua
     * (até o ETX ou o fim de linha) e o PDV interpreta e repete enquanto estiver instável, igual ao Web Serial.
     * Porta, velocidade e formato são os do menu do agente; a porta fica aberta entre as leituras (fecha ao mudar).
     */
    static byte[] LerBalanca()
    {
        string semResposta = "A balança não respondeu: confira o cabo, a porta (" + balanca + "), a velocidade e o formato no menu do BMsoft - Agente PDV.";
        lock (travaBalanca)
        {
            try
            {
                if (serial == null || !serial.IsOpen)
                {
                    int bits = formato[0] == '7' ? 7 : 8;
                    Parity paridade = formato[1] == 'E' ? Parity.Even : formato[1] == 'O' ? Parity.Odd : Parity.None;
                    StopBits parada = formato[2] == '2' ? StopBits.Two : StopBits.One;
                    serial = new SerialPort(balanca, velocidade, paridade, bits, parada) { ReadTimeout = 800, WriteTimeout = 800 };
                    serial.Open();
                }
                serial.DiscardInBuffer();
                serial.Write(new byte[] { 0x05 }, 0, 1);
                var lido = new List<byte>();
                try
                {
                    for (;;)
                    {
                        int b = serial.ReadByte();
                        lido.Add((byte)b);
                        if (b == 0x03) break;
                        if ((b == 0x0D || b == 0x0A) && lido.Exists(x => x >= 0x30)) break;
                    }
                }
                catch (TimeoutException) { }
                if (lido.Count == 0) throw new Exception(semResposta);
                return lido.ToArray();
            }
            catch (TimeoutException)
            {
                // Nem o ENQ saiu (porta sem nada ligado, controle de fluxo travado): fecha para reabrir na próxima
                FecharBalanca();
                throw new Exception(semResposta);
            }
            catch (UnauthorizedAccessException)
            {
                FecharBalanca();
                throw new Exception("A porta " + balanca + " da balança está em uso por outro programa.");
            }
            catch (IOException e)
            {
                // Cabo solto ou porta que sumiu (USB-serial desligado): fecha para reabrir na próxima
                FecharBalanca();
                throw new Exception("Não foi possível ler a balança na " + balanca + ": " + e.Message.Trim());
            }
        }
    }

    static void FecharBalanca()
    {
        lock (travaBalanca)
        {
            try { if (serial != null) serial.Close(); }
            catch { }
            serial = null;
        }
    }

    // ===================== PDF pelo Windows (Windows.Data.Pdf) =====================

    // Sem o SDK do Windows não há o "await" das operações do Windows: espera olhando o status
    static T Esperar<T>(IAsyncOperation<T> op)
    {
        while (op.Status == AsyncStatus.Started) Thread.Sleep(2);
        if (op.Status != AsyncStatus.Completed) throw new Exception("o Windows não leu o PDF (" + op.ErrorCode + ").");
        return op.GetResults();
    }

    static void Esperar(IAsyncAction op)
    {
        while (op.Status == AsyncStatus.Started) Thread.Sleep(2);
        if (op.Status != AsyncStatus.Completed) throw new Exception("o Windows não desenhou o PDF (" + op.ErrorCode + ").");
    }

    static PdfDocument AbrirPdf(byte[] bytes)
    {
        var ms = new InMemoryRandomAccessStream();
        var w = new DataWriter(ms);
        w.WriteBytes(bytes);
        Esperar(w.StoreAsync());
        w.DetachStream();
        ms.Seek(0);
        return Esperar(PdfDocument.LoadFromStreamAsync(ms));
    }

    static Bitmap Renderizar(PdfPage pagina, uint larguraPx)
    {
        var saida = new InMemoryRandomAccessStream();
        Esperar(pagina.RenderToStreamAsync(saida, new PdfPageRenderOptions { DestinationWidth = larguraPx }));
        var r = new DataReader(saida.GetInputStreamAt(0));
        uint n = Esperar(r.LoadAsync((uint)saida.Size));
        var png = new byte[n];
        r.ReadBytes(png);
        using (var img = Image.FromStream(new MemoryStream(png)))
            return new Bitmap(img);
    }

    /** Térmica só tem preto: sem os cinzas da suavização, letras e QR Code saem nítidos (não pontilhados) */
    static void PretoEBranco(Bitmap img)
    {
        var area = new Rectangle(0, 0, img.Width, img.Height);
        BitmapData d = img.LockBits(area, ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
        var px = new byte[d.Stride * d.Height];
        Marshal.Copy(d.Scan0, px, 0, px.Length);
        for (int i = 0; i < px.Length; i += 4)
        {
            // fundo transparente conta como branco
            int luz = px[i + 3] < 128 ? 255 : (px[i] * 114 + px[i + 1] * 587 + px[i + 2] * 299) / 1000;
            byte v = luz < 160 ? (byte)0 : (byte)255;
            px[i] = px[i + 1] = px[i + 2] = v;
            px[i + 3] = 255;
        }
        Marshal.Copy(px, 0, d.Scan0, px.Length);
        img.UnlockBits(d);
    }
}
