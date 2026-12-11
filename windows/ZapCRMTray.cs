using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace ZapCRMTray
{
    internal static class Program
    {
        private const string MutexName = "Global\\ZapCRM_IA_Desktop_Instance";
        private const string RunRegKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
        private const string AppRegName = "ZapCRM_IA";
        private const string PanelUrl = "http://localhost:3001";
        private const string HealthUrl = "http://localhost:3001/api/health";

        [STAThread]
        private static void Main(string[] args)
        {
            bool silent = false;
            foreach (string a in args)
            {
                if (string.Equals(a, "--silent", StringComparison.OrdinalIgnoreCase))
                    silent = true;
            }

            bool createdNew;
            using (Mutex mutex = new Mutex(true, MutexName, out createdNew))
            {
                if (!createdNew)
                {
                    if (!silent)
                    {
                        OpenBrowser();
                    }
                    return;
                }

                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new TrayAppContext(silent));
            }
        }

        internal static void OpenBrowser()
        {
            try
            {
                Process.Start(new ProcessStartInfo
                {
                    FileName = PanelUrl,
                    UseShellExecute = true
                });
            }
            catch { }
        }

        internal static bool IsAutoStartEnabled()
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(RunRegKey, false))
                {
                    return key != null && key.GetValue(AppRegName) != null;
                }
            }
            catch
            {
                return false;
            }
        }

        internal static void SetAutoStart(bool enable)
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(RunRegKey, true))
                {
                    if (key == null) return;
                    if (enable)
                    {
                        string exePath = Application.ExecutablePath;
                        key.SetValue(AppRegName, "\"" + exePath + "\" --silent");
                    }
                    else
                    {
                        key.DeleteValue(AppRegName, false);
                    }
                }
            }
            catch { }
        }

        internal class TrayAppContext : ApplicationContext
        {
            private readonly NotifyIcon _trayIcon;
            private readonly ToolStripMenuItem _statusItem;
            private readonly ToolStripMenuItem _autoStartItem;
            private readonly string _appDir;
            private readonly string _dataDir;
            private readonly string _logPath;
            private readonly object _procLock = new object();
            private Process _nodeProc;
            private volatile bool _shuttingDown;

            public TrayAppContext(bool silent)
            {
                _appDir = AppDomain.CurrentDomain.BaseDirectory;
                _dataDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "ZapCRM-IA",
                    "data"
                );
                Directory.CreateDirectory(_dataDir);
                _logPath = Path.Combine(_dataDir, "server.log");

                Icon icon = LoadIcon();

                ContextMenuStrip menu = new ContextMenuStrip();

                ToolStripMenuItem openItem = new ToolStripMenuItem("Abrir Painel (ZapCRM IA)");
                openItem.Font = new Font(openItem.Font, FontStyle.Bold);
                openItem.Click += (s, e) => OpenBrowser();

                _statusItem = new ToolStripMenuItem("Status: Iniciando...");
                _statusItem.Enabled = false;

                ToolStripMenuItem restartItem = new ToolStripMenuItem("Reiniciar Servidor");
                restartItem.Click += (s, e) => RestartNode();

                _autoStartItem = new ToolStripMenuItem("Iniciar com o Windows");
                _autoStartItem.CheckOnClick = true;
                _autoStartItem.Checked = IsAutoStartEnabled();
                _autoStartItem.Click += (s, e) => SetAutoStart(_autoStartItem.Checked);

                ToolStripMenuItem dataFolderItem = new ToolStripMenuItem("Abrir Pasta de Dados");
                dataFolderItem.Click += (s, e) =>
                {
                    try { Process.Start("explorer.exe", _dataDir); } catch { }
                };

                ToolStripMenuItem logItem = new ToolStripMenuItem("Ver Log do Servidor");
                logItem.Click += (s, e) =>
                {
                    try
                    {
                        if (!File.Exists(_logPath)) File.WriteAllText(_logPath, "");
                        Process.Start(new ProcessStartInfo { FileName = _logPath, UseShellExecute = true });
                    }
                    catch { }
                };

                ToolStripMenuItem exitItem = new ToolStripMenuItem("Sair (Parar Chatbot)");
                exitItem.Click += (s, e) => ExitApp();

                menu.Items.Add(openItem);
                menu.Items.Add(_statusItem);
                menu.Items.Add(new ToolStripSeparator());
                menu.Items.Add(restartItem);
                menu.Items.Add(_autoStartItem);
                menu.Items.Add(dataFolderItem);
                menu.Items.Add(logItem);
                menu.Items.Add(new ToolStripSeparator());
                menu.Items.Add(exitItem);

                _trayIcon = new NotifyIcon
                {
                    Icon = icon,
                    Text = "ZapCRM IA — Chatbot WhatsApp + CRM",
                    ContextMenuStrip = menu,
                    Visible = true
                };
                _trayIcon.DoubleClick += (s, e) => OpenBrowser();

                SystemEvents.SessionEnding += (s, e) => StopNode();
                Application.ApplicationExit += (s, e) => StopNode();

                StartNode();

                ThreadPool.QueueUserWorkItem(_ =>
                {
                    bool ready = WaitForServerReady(15000);
                    UpdateStatus(ready ? "Status: Online (porta 3001)" : "Status: Erro ao iniciar (veja o log)");

                    if (ready)
                    {
                        if (silent)
                        {
                            _trayIcon.ShowBalloonTip(
                                3500,
                                "ZapCRM IA rodando em segundo plano",
                                "Clique duas vezes no ícone perto do relógio para abrir o painel.",
                                ToolTipIcon.Info
                            );
                        }
                        else
                        {
                            OpenBrowser();
                        }
                    }
                    else
                    {
                        _trayIcon.ShowBalloonTip(
                            5000,
                            "ZapCRM IA — Atenção",
                            "O servidor demorou para responder. Clique com o botão direito para ver o log.",
                            ToolTipIcon.Warning
                        );
                    }
                });
            }

            private Icon LoadIcon()
            {
                try
                {
                    string icoPath = Path.Combine(_appDir, "zapcrm.ico");
                    if (File.Exists(icoPath)) return new Icon(icoPath);
                }
                catch { }
                try
                {
                    return Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                }
                catch
                {
                    return SystemIcons.Application;
                }
            }

            private void UpdateStatus(string text)
            {
                try
                {
                    if (_trayIcon.ContextMenuStrip != null && _trayIcon.ContextMenuStrip.InvokeRequired)
                    {
                        _trayIcon.ContextMenuStrip.BeginInvoke((Action)(() => _statusItem.Text = text));
                    }
                    else
                    {
                        _statusItem.Text = text;
                    }
                }
                catch { }
            }

            private void AppendLog(string line)
            {
                try
                {
                    File.AppendAllText(_logPath, "[" + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "] " + line + Environment.NewLine);
                }
                catch { }
            }

            private void StartNode()
            {
                lock (_procLock)
                {
                    if (_shuttingDown) return;
                    StopNodeUnlocked();

                    string nodeExe = Path.Combine(_appDir, "runtime", "node.exe");
                    if (!File.Exists(nodeExe))
                    {
                        nodeExe = "node.exe";
                    }

                    string entryJs = Path.Combine(_appDir, "server", "dist", "index.js");
                    if (!File.Exists(entryJs))
                    {
                        AppendLog("ERRO: server/dist/index.js não encontrado em " + entryJs);
                        return;
                    }

                    // Trim log if larger than 2 MB
                    try
                    {
                        FileInfo fi = new FileInfo(_logPath);
                        if (fi.Exists && fi.Length > 2 * 1024 * 1024)
                            File.WriteAllText(_logPath, "");
                    }
                    catch { }

                    ProcessStartInfo psi = new ProcessStartInfo
                    {
                        FileName = nodeExe,
                        Arguments = "\"" + entryJs + "\"",
                        WorkingDirectory = _appDir,
                        UseShellExecute = false,
                        CreateNoWindow = true,
                        RedirectStandardOutput = true,
                        RedirectStandardError = true
                    };
                    psi.EnvironmentVariables["NODE_ENV"] = "production";
                    psi.EnvironmentVariables["PORT"] = "3001";
                    psi.EnvironmentVariables["DATA_DIR"] = _dataDir;

                    Process proc = new Process
                    {
                        StartInfo = psi,
                        EnableRaisingEvents = true
                    };

                    proc.OutputDataReceived += (s, e) => { if (e.Data != null) AppendLog(e.Data); };
                    proc.ErrorDataReceived += (s, e) => { if (e.Data != null) AppendLog("[ERR] " + e.Data); };
                    proc.Exited += (s, e) =>
                    {
                        if (_shuttingDown) return;
                        AppendLog("Servidor encerrou inesperadamente. Reiniciando em 3 segundos...");
                        UpdateStatus("Status: Reiniciando...");
                        Thread.Sleep(3000);
                        if (!_shuttingDown)
                        {
                            StartNode();
                            if (WaitForServerReady(10000))
                                UpdateStatus("Status: Online (porta 3001)");
                        }
                    };

                    AppendLog("Iniciando ZapCRM IA...");
                    proc.Start();
                    proc.BeginOutputReadLine();
                    proc.BeginErrorReadLine();
                    _nodeProc = proc;
                }
            }

            private void RestartNode()
            {
                UpdateStatus("Status: Reiniciando...");
                ThreadPool.QueueUserWorkItem(_ =>
                {
                    StartNode();
                    bool ok = WaitForServerReady(12000);
                    UpdateStatus(ok ? "Status: Online (porta 3001)" : "Status: Erro ao reiniciar");
                });
            }

            private void StopNode()
            {
                lock (_procLock)
                {
                    StopNodeUnlocked();
                }
            }

            private void StopNodeUnlocked()
            {
                if (_nodeProc == null) return;
                try
                {
                    if (!_nodeProc.HasExited)
                    {
                        _nodeProc.Kill();
                        _nodeProc.WaitForExit(3000);
                    }
                }
                catch { }
                try { _nodeProc.Dispose(); } catch { }
                _nodeProc = null;
            }

            private bool WaitForServerReady(int timeoutMs)
            {
                Stopwatch sw = Stopwatch.StartNew();
                while (sw.ElapsedMilliseconds < timeoutMs && !_shuttingDown)
                {
                    try
                    {
                        HttpWebRequest req = (HttpWebRequest)WebRequest.Create(HealthUrl);
                        req.Timeout = 1000;
                        using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                        {
                            if ((int)resp.StatusCode == 200) return true;
                        }
                    }
                    catch { }
                    Thread.Sleep(350);
                }
                return false;
            }

            private void ExitApp()
            {
                _shuttingDown = true;
                StopNode();
                _trayIcon.Visible = false;
                _trayIcon.Dispose();
                Application.Exit();
            }
        }
    }
}
