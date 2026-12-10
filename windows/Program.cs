using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        bool first;
        var isolated = Environment.GetEnvironmentVariable("MEANDRO_DATA_DIRECTORY");
        var instanceName = "Local\\Meandro.Desktop" + (String.IsNullOrEmpty(isolated) ? "" : "." + isolated.GetHashCode().ToString("x8"));
        using (var instance = new Mutex(true, instanceName, out first))
        {
            if (!first) return;
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new MeandroWindow());
        }
    }
}

internal sealed class MeandroWindow : Form
{
    private const int HotkeyId = 301;
    private const int AlternateHotkeyId = 302;
    private readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 92000000 };
    private readonly WebView2 web = new WebView2 { Dock = DockStyle.Fill };
    private readonly string dataDirectory = Environment.GetEnvironmentVariable("MEANDRO_DATA_DIRECTORY") ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Meandro");
    private readonly NotifyIcon tray;
    private StateStore state;
    private Exception openingError;
    private Rectangle fullBounds;
    private Rectangle miniBounds;
    private bool mini;
    private readonly System.Windows.Forms.Timer hoverTimer = new System.Windows.Forms.Timer { Interval = 60 };
    private Region inkRegion;
    private bool masked;

    private void RefreshMiniHover()
    {
        bool next = mini && !fullScreen && inkRegion != null && !Bounds.Contains(Cursor.Position);
        if (next != masked) UpdateWindowShape();
    }

    private void SetInkMask(string encoded, int width, int height)
    {
        Region next = null;
        if (mini && !fullScreen && encoded != null && width > 0 && height > 0 && width <= 1024 && height <= 1024)
        {
            byte[] bits = Convert.FromBase64String(encoded);
            if (bits.Length != (width * height + 7) / 8) return;
            using (var path = new GraphicsPath(FillMode.Winding))
            {
                for (int y = 0; y < height; y++)
                {
                    int start = -1;
                    for (int x = 0; x <= width; x++)
                    {
                        int bit = y * width + x;
                        bool visible = x < width && (bits[bit >> 3] & (1 << (bit & 7))) != 0;
                        if (visible && start < 0) start = x;
                        if (!visible && start >= 0)
                        {
                            path.AddRectangle(new RectangleF(start * Width / (float)width, y * Height / (float)height,
                                (x-start) * Width / (float)width, Height / (float)height));
                            start = -1;
                        }
                    }
                }
                next = new Region(path);
            }
        }
        if (inkRegion != null) inkRegion.Dispose();
        inkRegion = next;
        if (masked || next != null) UpdateWindowShape();
    }
    private bool fullScreen;
    private Rectangle beforeFullScreen;
    private FormWindowState previousState;

    private void ToggleFullScreen()
    {
        if (fullScreen)
        {
            fullScreen = false;
            TopMost = mini;
            Bounds = beforeFullScreen;
            WindowState = previousState;
        }
        else
        {
            var screen = Screen.FromControl(this);
            previousState = WindowState;
            beforeFullScreen = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            fullScreen = true;
            WindowState = FormWindowState.Normal;
            TopMost = true;
            Bounds = screen.Bounds;
        }
        UpdateWindowShape();
    }
    private bool exiting;
    private int registeredHotkey;
    private string shortcut;

    [DllImport("user32.dll", SetLastError = true)] private static extern bool RegisterHotKey(IntPtr window, int id, uint modifiers, uint key);
    [DllImport("user32.dll")] private static extern bool UnregisterHotKey(IntPtr window, int id);
    [DllImport("kernel32.dll")] private static extern bool QueryUnbiasedInterruptTime(out ulong time);
    [DllImport("kernel32.dll")] private static extern ulong GetTickCount64();
    [DllImport("user32.dll")] private static extern bool ReleaseCapture();
    [DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr hWnd, uint message, IntPtr wParam, IntPtr lParam);

    public MeandroWindow()
    {
        Text = "Meandro";
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(1030, 720);
        MinimumSize = new Size(420, 380);
        BackColor = Color.FromArgb(245, 240, 223);
        web.DefaultBackgroundColor = BackColor;
        Controls.Add(web);
        var iconPath = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "meandro.ico");
        if (File.Exists(iconPath)) Icon = new Icon(iconPath);
        tray = new NotifyIcon { Icon = Icon ?? SystemIcons.Application, Text = "Meandro" };
        tray.Click += (_, __) => Reveal();
        hoverTimer.Tick += (_, __) => RefreshMiniHover();
        Shown += Initialize;
    }

    private async void Initialize(object sender, EventArgs args)
    {
        try
        {
            Directory.CreateDirectory(dataDirectory);
            try { state = new StateStore(Path.Combine(dataDirectory, "meandro.sqlite3")); }
            catch (Exception error) { openingError = error; }
            var positionFile = Path.Combine(dataDirectory, "windows.json");
            if (File.Exists(positionFile))
            {
                try
                {
                    var saved = json.Deserialize<int[]>(File.ReadAllText(positionFile));
                    if (saved.Length == 8)
                    {
                        fullBounds = new Rectangle(saved[0], saved[1], saved[2], saved[3]);
                        miniBounds = new Rectangle(saved[4], saved[5], saved[6], saved[7]);
                        if (!fullBounds.IsEmpty) Bounds = SafeBounds(fullBounds);
                    }
                }
                catch (IOException) { }
                catch (ArgumentException) { }
            }
            var root = AppDomain.CurrentDomain.BaseDirectory;
            var webRoot = Path.Combine(root, "web");
            if (!File.Exists(Path.Combine(webRoot, "index.html"))) throw new FileNotFoundException("Os arquivos da interface não acompanham o executável.");
            var environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(dataDirectory, "WebView2"));
            await web.EnsureCoreWebView2Async(environment);
            web.CoreWebView2.SetVirtualHostNameToFolderMapping("meandro.local", webRoot, CoreWebView2HostResourceAccessKind.DenyCors);
            web.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
            web.CoreWebView2.Settings.AreDevToolsEnabled = false;
            web.CoreWebView2.Settings.AreBrowserAcceleratorKeysEnabled = false;
            web.CoreWebView2.Settings.AreHostObjectsAllowed = false;
            web.CoreWebView2.NavigationStarting += (_, e) => { if (!Trusted(e.Uri)) e.Cancel = true; };
            web.CoreWebView2.NewWindowRequested += (_, e) => { e.Handled = true; };
            web.CoreWebView2.WebMessageReceived += Receive;
            await web.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(File.ReadAllText(Path.Combine(root, "bridge.js")));
            web.Source = new Uri("https://meandro.local/index.html");
            try { SetShortcut("Ctrl+Space"); } catch (InvalidOperationException) { }
        }
        catch (Exception error)
        {
            MessageBox.Show(this, "Não foi possível abrir o Meandro.\n\n" + error.Message, "Meandro", MessageBoxButtons.OK, MessageBoxIcon.Error);
            exiting = true;
            Close();
        }
    }

    private static bool Trusted(string url)
    {
        Uri uri;
        return Uri.TryCreate(url, UriKind.Absolute, out uri) && uri.Scheme == "https" && uri.Host == "meandro.local" && uri.IsDefaultPort;
    }

    private void Receive(object sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!Trusted(e.Source)) return;
        Dictionary<string, object> message;
        try { message = json.Deserialize<Dictionary<string, object>>(e.WebMessageAsJson); }
        catch (ArgumentException) { return; }
        object id;
        if (message == null || !message.TryGetValue("id", out id)) return;
        try
        {
            object rawArgs;
            message.TryGetValue("args", out rawArgs);
            var args = rawArgs as Dictionary<string, object> ?? new Dictionary<string, object>();
            var value = Dispatch((string)message["command"], args);
            Post(new { id, ok = true, value });
        }
        catch (Exception error) { Post(new { id, ok = false, error = error.Message }); }
    }

    private void Post(object contents)
    {
        if (!IsDisposed && web.CoreWebView2 != null) web.CoreWebView2.PostWebMessageAsJson(json.Serialize(contents));
    }

    private void Emit(string name, object payload = null) { Post(new { @event = name, payload }); }

    private static string Arg(Dictionary<string, object> args, string key)
    {
        object value;
        return args.TryGetValue(key, out value) ? value as string : null;
    }

    private object Dispatch(string command, Dictionary<string, object> args)
    {
        switch (command)
        {
            case "load_state": return RequireState().Load();
            case "save_state": RequireState().Save(Arg(args, "data")); break;
            case "clock_sample":
                ulong unbiased;
                if (!QueryUnbiasedInterruptTime(out unbiased)) throw new InvalidOperationException("Relógio do sistema indisponível.");
                return new { active_ms = unbiased / 10000, wall_ms = GetTickCount64() };
            case "pick_folder":
                using (var dialog = new FolderBrowserDialog { Description = "Escolha uma pasta de estudo", ShowNewFolderButton = false })
                    return dialog.ShowDialog(this) == DialogResult.OK ? dialog.SelectedPath : null;
            case "open_folder":
                var folder = Arg(args, "path");
                if (String.IsNullOrWhiteSpace(folder) || !Path.IsPathRooted(folder) || !Directory.Exists(folder)) throw new InvalidOperationException("A pasta não está disponível.");
                OpenExternal(folder);
                break;
            case "open_spotify": OpenSpotify(Arg(args, "playlist")); break;
            case "window_fullscreen": ToggleFullScreen(); return fullScreen;
            case "mini_ink": SetInkMask(Arg(args,"bits"), Convert.ToInt32(args["width"]), Convert.ToInt32(args["height"])); break;
            case "set_mini": if (fullScreen) ToggleFullScreen(); SetMini(args.ContainsKey("mini") && Object.Equals(args["mini"], true)); break;
            case "window_minimize": WindowState = FormWindowState.Minimized; break;
            case "window_maximize":
                if (fullScreen) ToggleFullScreen();
                if (mini) break;
                MaximizedBounds = Screen.FromControl(this).WorkingArea;
                WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized;
                return WindowState == FormWindowState.Maximized;
            case "window_close": BeginInvoke(new Action(Close)); break;
            case "window_resize":
                if (!fullScreen && WindowState == FormWindowState.Normal)
                {
                    ReleaseCapture();
                    SendMessage(Handle, 0xA1, new IntPtr(17), IntPtr.Zero);
                }
                break;
            case "start_drag": if (fullScreen) break; ReleaseCapture(); SendMessage(Handle, 0xA1, new IntPtr(2), IntPtr.Zero); break;
            case "set_shortcut": SetShortcut(Arg(args, "shortcut")); break;
            case "notify_phase":
                tray.Visible = true;
                tray.ShowBalloonTip(2500, "Meandro", Arg(args, "body") ?? "Bloco concluído", ToolTipIcon.None);
                break;
            case "open_data_directory": OpenExternal(dataDirectory); break;
            case "finish_exit":
                exiting = true;
                BeginInvoke((Action)Close);
                break;
            default: throw new InvalidOperationException("Ação não suportada.");
        }
        return null;
    }

    private StateStore RequireState()
    {
        if (state == null) throw new InvalidOperationException(openingError == null ? "Banco indisponível." : openingError.Message);
        return state;
    }

    private static void OpenExternal(string target)
    {
        using (var launched = Process.Start(new ProcessStartInfo(target) { UseShellExecute = true })) { }
    }

    private static void OpenSpotify(string playlist)
    {
        string webUrl = "https://open.spotify.com/";
        string nativeUrl = "spotify:";
        if (!String.IsNullOrWhiteSpace(playlist))
        {
            var match = System.Text.RegularExpressions.Regex.Match(playlist.Trim(), @"\Ahttps://open\.spotify\.com/playlist/([A-Za-z0-9]{1,80})/?(?:[?][^#]*)?\z");
            if (!match.Success) throw new ArgumentException("Use um link de playlist do Spotify.");
            webUrl += "playlist/" + match.Groups[1].Value;
            nativeUrl += "playlist:" + match.Groups[1].Value;
        }
        try { OpenExternal(nativeUrl); }
        catch (System.ComponentModel.Win32Exception) { OpenExternal(webUrl); }
    }

    private void SetShortcut(string value)
    {
        if (String.IsNullOrWhiteSpace(value)) throw new ArgumentException("Digite um atalho válido.");
        if (String.Equals(shortcut, value, StringComparison.OrdinalIgnoreCase)) return;
        uint modifiers = 0;
        Keys key = Keys.None;
        foreach (string part in value.Split('+'))
        {
            switch (part.Trim().ToLowerInvariant())
            {
                case "ctrl": case "control": modifiers |= 2; break;
                case "alt": modifiers |= 1; break;
                case "shift": modifiers |= 4; break;
                case "win": case "super": modifiers |= 8; break;
                case "space": case "espaço": case "spacebar": key = Keys.Space; break;
                default:
                    Keys current;
                    var name = part.Trim();
                    if (name.Length == 1 && Char.IsDigit(name[0])) name = "D" + name;
                    if (key != Keys.None || !Enum.TryParse<Keys>(name, true, out current) || (int)current < 0x20 || (int)current > 0x87) throw new ArgumentException("Digite um atalho como Ctrl+Espaço.");
                    key = current;
                    break;
            }
        }
        if (modifiers == 0 || key == Keys.None) throw new ArgumentException("O atalho precisa de um modificador e uma tecla.");
        var next = registeredHotkey == HotkeyId ? AlternateHotkeyId : HotkeyId;
        if (!RegisterHotKey(Handle, next, modifiers | 0x4000, (uint)key))
        {
            var error = Marshal.GetLastWin32Error();
            if (error == 1409) throw new InvalidOperationException("Esse atalho já está em uso. Escolha outra combinação.");
            if (error == 5) throw new InvalidOperationException("O Windows não permitiu registrar atalhos nesta sessão. Use a Caixa de Distrações no menu.");
            throw new InvalidOperationException("Não foi possível registrar o atalho global. Experimente outra combinação.");
        }
        if (registeredHotkey != 0) UnregisterHotKey(Handle, registeredHotkey);
        registeredHotkey = next;
        shortcut = value;
    }

    private Rectangle SafeBounds(Rectangle bounds)
    {
        var area = Screen.FromRectangle(bounds).WorkingArea;
        var width = Math.Min(area.Width, Math.Max(MinimumSize.Width, bounds.Width));
        var height = Math.Min(area.Height, Math.Max(MinimumSize.Height, bounds.Height));
        return new Rectangle(Math.Min(area.Right - width, Math.Max(area.Left, bounds.Left)), Math.Min(area.Bottom - height, Math.Max(area.Top, bounds.Top)), width, height);
    }

    protected override CreateParams CreateParams
    {
        get
        {
            var parameters = base.CreateParams;
            // Keep the normal Windows taskbar minimize and restore behavior.
            parameters.Style |= 0x00080000 | 0x00020000; // WS_SYSMENU | WS_MINIMIZEBOX
            return parameters;
        }
    }

    protected override void OnSizeChanged(EventArgs e)
    {
        base.OnSizeChanged(e);
        UpdateWindowShape();
    }

    private void UpdateWindowShape()
    {
        if (WindowState == FormWindowState.Minimized) return;
        var previous = Region;
        masked = mini && !fullScreen && inkRegion != null && !Bounds.Contains(Cursor.Position);
        if (masked)
        {
            Region = inkRegion.Clone();
            if (previous != null) previous.Dispose();
            return;
        }
        if (fullScreen || !mini || Width <= 0 || Height <= 0)
        {
            if (previous != null)
            {
                Region = null;
                previous.Dispose();
            }
            return;
        }

        int corner = Math.Min(Width, Math.Min(Height, Math.Max(2, 32 * DeviceDpi / 96)));
        using (var outline = new GraphicsPath())
        {
            outline.AddArc(0, 0, corner, corner, 180, 90);
            outline.AddArc(Width - corner, 0, corner, corner, 270, 90);
            outline.AddArc(Width - corner, Height - corner, corner, corner, 0, 90);
            outline.AddArc(0, Height - corner, corner, corner, 90, 90);
            outline.CloseFigure();
            Region = new Region(outline);
        }
        if (previous != null) previous.Dispose();
    }

    private void SetMini(bool next)
    {
        if (mini == next) return;
        if (WindowState != FormWindowState.Normal) WindowState = FormWindowState.Normal;
        if (mini) miniBounds = Bounds; else fullBounds = Bounds;
        mini = next;
        hoverTimer.Enabled = next;
        if (inkRegion != null) { inkRegion.Dispose(); inkRegion = null; }
        TopMost = next;
        MinimumSize = next ? new Size(232, 120) : new Size(420, 380);
        var screen = Screen.FromRectangle(fullBounds).WorkingArea;
        if (next) Bounds = SafeBounds(miniBounds.IsEmpty ? new Rectangle(screen.Right - 288, screen.Bottom - 188, 264, 164) : miniBounds);
        else Bounds = SafeBounds(fullBounds);
        UpdateWindowShape();
    }

    private void Reveal()
    {
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Show();
        Activate();
        web.Focus();
    }

    protected override void WndProc(ref Message message)
    {
        if (message.Msg == 0x312 && message.WParam.ToInt32() == registeredHotkey && registeredHotkey != 0)
        {
            Reveal();
            Emit("capture-shortcut");
        }
        if (message.Msg == 0x218 && message.WParam.ToInt32() == 4) Emit("power-suspend");
        base.WndProc(ref message);
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!exiting && e.CloseReason == CloseReason.UserClosing && web.CoreWebView2 != null)
        {
            e.Cancel = true;
            Reveal();
            Emit("checkout-request");
        }
        base.OnFormClosing(e);
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        if (!fullScreen && WindowState == FormWindowState.Normal)
        {
            if (mini) miniBounds = Bounds; else fullBounds = Bounds;
        }
        if(e.CloseReason != CloseReason.WindowsShutDown)
        {
            try { File.WriteAllText(Path.Combine(dataDirectory, "windows.json"), json.Serialize(new[] { fullBounds.X, fullBounds.Y, fullBounds.Width, fullBounds.Height, miniBounds.X, miniBounds.Y, miniBounds.Width, miniBounds.Height })); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
        if (registeredHotkey != 0) UnregisterHotKey(Handle, registeredHotkey);
        tray.Dispose();
        if (state != null) state.Dispose();
        base.OnFormClosed(e);
    }
}
