using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace BunnyTranslateLauncher
{
    internal static class Program
    {
        private const string FallbackAppDir = @"C:\Users\tryy\.gemini\antigravity\scratch\bunny-translate\src\vn_translator";

        [STAThread]
        private static void Main(string[] args)
        {
            string appDir = ResolveAppDirectory();
            if (appDir == null)
            {
                MessageBox.Show(
                    "Could not locate server.js for Bunny VN Translator.\nExpected inside src\\vn_translator\\.",
                    "Bunny Translate Launcher",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return;
            }

            string nodeExe = ResolveNodeExecutable();
            if (nodeExe == null)
            {
                MessageBox.Show(
                    "Node.js was not found on this PC.\nPlease install Node.js v24+ (https://nodejs.org).",
                    "Bunny Translate Launcher",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return;
            }

            int port = GetFreeTcpPort();
            string url = "http://127.0.0.1:" + port;
            var stderrBuffer = new StringBuilder();

            var nodeInfo = new ProcessStartInfo
            {
                FileName = nodeExe,
                Arguments = "\"" + Path.Combine(appDir, "server.js") + "\"",
                WorkingDirectory = appDir,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardError = true,
                RedirectStandardOutput = true
            };
            nodeInfo.EnvironmentVariables["PORT"] = port.ToString();

            using (var nodeProc = new Process { StartInfo = nodeInfo })
            {
                nodeProc.ErrorDataReceived += (s, e) =>
                {
                    if (!string.IsNullOrEmpty(e.Data)) stderrBuffer.AppendLine(e.Data);
                };

                if (!nodeProc.Start())
                {
                    MessageBox.Show("Failed to start Node.js backend.", "Bunny Translate", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    return;
                }
                nodeProc.BeginOutputReadLine();
                nodeProc.BeginErrorReadLine();

                if (!WaitForServerReady(port, nodeProc, 8000))
                {
                    TryKill(nodeProc);
                    MessageBox.Show(
                        "Bunny VN Translator server failed to start:\n" + stderrBuffer.ToString(),
                        "Bunny Translate Startup Error",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return;
                }

                string browserExe = ResolveAppBrowser();
                if (browserExe != null)
                {
                    string profileDir = Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                        "BunnyTranslate",
                        "VnStudioProfile"
                    );
                    Directory.CreateDirectory(profileDir);

                    var uiInfo = new ProcessStartInfo
                    {
                        FileName = browserExe,
                        Arguments = string.Format(
                            "--app=\"{0}\" --window-size=1340,860 --user-data-dir=\"{1}\" --no-first-run --disable-features=msEdgeSidebarV2",
                            url,
                            profileDir
                        ),
                        UseShellExecute = false
                    };

                    using (var uiProc = Process.Start(uiInfo))
                    {
                        if (uiProc != null)
                        {
                            uiProc.WaitForExit();
                        }
                    }
                    TryKill(nodeProc);
                }
                else
                {
                    // Fallback to default system browser if neither Edge nor Chrome exists
                    Process.Start(new ProcessStartInfo { FileName = url, UseShellExecute = true });
                    MessageBox.Show(
                        "Bunny VN Translator is running at:\n" + url + "\n\nClick OK when you want to shut down the background server.",
                        "Bunny VN Translator Running",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Information
                    );
                    TryKill(nodeProc);
                }
            }
        }

        private static string ResolveAppDirectory()
        {
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string[] candidates =
            {
                baseDir,
                Path.Combine(baseDir, "src", "vn_translator"),
                Path.GetFullPath(Path.Combine(baseDir, "..", "..")),
                FallbackAppDir
            };

            foreach (string dir in candidates)
            {
                if (File.Exists(Path.Combine(dir, "server.js")))
                {
                    return dir;
                }
            }
            return null;
        }

        private static string ResolveNodeExecutable()
        {
            string[] candidates =
            {
                @"C:\Program Files\nodejs\node.exe",
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Programs\nodejs\node.exe")
            };
            foreach (string c in candidates)
            {
                if (File.Exists(c)) return c;
            }

            string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
            foreach (string folder in pathEnv.Split(';'))
            {
                if (string.IsNullOrWhiteSpace(folder)) continue;
                string candidate = Path.Combine(folder.Trim(), "node.exe");
                if (File.Exists(candidate)) return candidate;
            }
            return null;
        }

        private static string ResolveAppBrowser()
        {
            string[] candidates =
            {
                @"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
                @"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
                @"C:\Program Files\Google\Chrome\Application\chrome.exe",
                @"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"
            };
            foreach (string c in candidates)
            {
                if (File.Exists(c)) return c;
            }
            return null;
        }

        private static int GetFreeTcpPort()
        {
            var listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Start();
            int port = ((IPEndPoint)listener.LocalEndpoint).Port;
            listener.Stop();
            return port;
        }

        private static bool WaitForServerReady(int port, Process nodeProc, int timeoutMs)
        {
            var sw = Stopwatch.StartNew();
            while (sw.ElapsedMilliseconds < timeoutMs)
            {
                if (nodeProc.HasExited) return false;
                try
                {
                    using (var client = new TcpClient())
                    {
                        var ar = client.BeginConnect(IPAddress.Loopback, port, null, null);
                        if (ar.AsyncWaitHandle.WaitOne(150) && client.Connected)
                        {
                            client.EndConnect(ar);
                            return true;
                        }
                    }
                }
                catch { }
                Thread.Sleep(80);
            }
            return false;
        }

        private static void TryKill(Process proc)
        {
            try
            {
                if (!proc.HasExited)
                {
                    proc.Kill();
                }
            }
            catch { }
        }
    }
}
