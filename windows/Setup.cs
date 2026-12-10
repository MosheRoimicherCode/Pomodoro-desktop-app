using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Windows.Forms;
using Microsoft.Win32;

internal static class Setup
{
    private static readonly string programs = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs");
    private static readonly string installation = Path.Combine(programs, "Meandro");
    private static readonly string menuDirectory = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
    private static readonly string menuLink = Path.Combine(menuDirectory, "Meandro.lnk");
    private const string uninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\Meandro";

    [STAThread]
    private static int Main(string[] args)
    {
        try
        {
            if (args.Length == 2 && args[0] == "--extract") { Extract(Path.GetFullPath(args[1])); return 0; }
            if (args.Length == 1 && args[0] == "--remove-files") { RemoveFiles(); return 0; }
            if (args.Length == 1 && args[0] == "--uninstall") { Uninstall(); return 0; }
            if (args.Length != 0) return 2;
            if (MessageBox.Show("Instalar o Meandro para sua conta do Windows?", "Meandro", MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return 0;
            Extract(installation);
            var source = Assembly.GetExecutingAssembly().Location;
            var uninstaller = Path.Combine(installation, "Desinstalar.exe");
            if (!String.Equals(source, uninstaller, StringComparison.OrdinalIgnoreCase)) File.Copy(source, uninstaller, true);
            var app = Path.Combine(installation, "Meandro.exe");
            CreateShortcut(app);
            using (var entry = Registry.CurrentUser.CreateSubKey(uninstallKey))
            {
                entry.SetValue("DisplayName", "Meandro");
                entry.SetValue("DisplayVersion", "0.1.0");
                entry.SetValue("DisplayIcon", app);
                entry.SetValue("InstallLocation", installation);
                entry.SetValue("UninstallString", "\"" + uninstaller + "\" --uninstall");
                entry.SetValue("NoModify", 1, RegistryValueKind.DWord);
                entry.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            }
            if (MessageBox.Show("Meandro instalado. Abrir agora?", "Meandro", MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes) Start(app, null);
            return 0;
        }
        catch (Exception error)
        {
            MessageBox.Show("Não foi possível concluir a operação.\n\nFeche o Meandro se ele estiver aberto e tente novamente.\n\n" + error.Message, "Meandro", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    private static void Extract(string destination)
    {
        Directory.CreateDirectory(destination);
        var root = Path.GetFullPath(destination).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        using (var payload = Assembly.GetExecutingAssembly().GetManifestResourceStream("Meandro.Payload"))
        using (var archive = new ZipArchive(payload, ZipArchiveMode.Read))
        {
            foreach (var entry in archive.Entries)
            {
                var target = Path.GetFullPath(Path.Combine(root, entry.FullName));
                if (!target.StartsWith(root, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("Caminho inválido no instalador.");
                if (String.IsNullOrEmpty(entry.Name)) { Directory.CreateDirectory(target); continue; }
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                entry.ExtractToFile(target, true);
            }
        }
    }

    private static void CreateShortcut(string app)
    {
        Directory.CreateDirectory(menuDirectory);
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        dynamic shortcut = shell.CreateShortcut(menuLink);
        shortcut.TargetPath = app;
        shortcut.WorkingDirectory = installation;
        shortcut.Description = "Meandro – espaço de estudo";
        shortcut.Save();
    }

    private static void Start(string file, string args)
    {
        using (var process = Process.Start(new ProcessStartInfo(file, args ?? "") { UseShellExecute = true })) { }
    }

    private static void Uninstall()
    {
        if (MessageBox.Show("Remover o aplicativo? Seu histórico de estudo será preservado.", "Meandro", MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return;
        var temp = Path.Combine(Path.GetTempPath(), "Meandro-remover-" + Guid.NewGuid().ToString("N") + ".exe");
        File.Copy(Assembly.GetExecutingAssembly().Location, temp);
        Start(temp, "--remove-files");
    }

    private static void RemoveFiles()
    {
        System.Threading.Thread.Sleep(700);
        using (var payload = Assembly.GetExecutingAssembly().GetManifestResourceStream("Meandro.Payload"))
        using (var archive = new ZipArchive(payload, ZipArchiveMode.Read))
        {
            var root = Path.GetFullPath(installation) + Path.DirectorySeparatorChar;
            foreach (var entry in archive.Entries)
            {
                if (String.IsNullOrEmpty(entry.Name)) continue;
                var target = Path.GetFullPath(Path.Combine(root, entry.FullName));
                if (target.StartsWith(root, StringComparison.OrdinalIgnoreCase)) File.Delete(target);
            }
        }
        File.Delete(Path.Combine(installation, "Desinstalar.exe"));
        File.Delete(menuLink);
        Registry.CurrentUser.DeleteSubKeyTree(uninstallKey, false);
        MessageBox.Show("Meandro removido. Seu histórico foi preservado.", "Meandro", MessageBoxButtons.OK, MessageBoxIcon.Information);
    }
}
