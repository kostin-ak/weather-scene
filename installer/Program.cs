using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

static class Program
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    static extern uint GetPrivateProfileString(string section, string key, string fallback,
        StringBuilder value, int size, string file);

    static Payload Locate(string exe, out bool update)
    {
        string folder = exe == null ? "" : Path.GetDirectoryName(exe);
        bool portable = exe != null && File.Exists(Path.Combine(folder, "Rainmeter.ini"));
        string profile = portable ? folder : Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Rainmeter");
        var path = new StringBuilder(32768);
        GetPrivateProfileString("Rainmeter", "SkinPath", "", path, path.Capacity, Path.Combine(profile, "Rainmeter.ini"));
        string skins = Environment.ExpandEnvironmentVariables(path.ToString().Trim());
        if (skins.Length == 0)
            skins = portable ? Path.Combine(folder, "Skins") : Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "Rainmeter", "Skins");
        if (!Path.IsPathRooted(skins)) skins = Path.Combine(folder, skins);
        string skin = Path.Combine(skins, "WeatherScene");
        update = File.Exists(Path.Combine(skin, "WeatherScene.ini"));
        return new Payload(skin, Path.Combine(profile, "Plugins"));
    }

    static void Command(string exe, string args)
    {
        using (var p = Process.Start(exe, args))
            if (!p.WaitForExit(15000) || p.ExitCode != 0)
                throw new IOException("Rainmeter не принял команду. Перезапустите Rainmeter и загрузите WeatherScene.ini.");
    }

    static void Install(Action<string, int> report)
    {
        string exe = Prerequisites.Ensure(report);
        bool update;
        var payload = Locate(exe, out update);
        payload.CheckTarget();
        int session = Process.GetCurrentProcess().SessionId;
        var running = Process.GetProcessesByName("Rainmeter").Where(p => p.SessionId == session).ToArray();
        if (running.Length > 1)
            throw new IOException("Запущено несколько копий Rainmeter. Оставьте одну и повторите установку.");
        bool restart = running.Length == 1 && update;
        if (restart)
        {
            report("Освобождаем плагины Rainmeter…", 55);
            Command(exe, "!Quit");
            if (!running[0].WaitForExit(15000))
                throw new IOException("Закройте Rainmeter и повторите установку.");
        }
        try
        {
            report("Устанавливаем виджет и плагины…", 70);
            payload.Apply();
        }
        catch
        {
            if (restart) Process.Start(exe).Dispose();
            throw;
        }
        report("Открываем Weather Scene…", 92);
        if (running.Length == 0 || restart)
        {
            using (var p = Process.Start(exe))
                if (p == null || !p.WaitForInputIdle(20000))
                    throw new IOException("Откройте Rainmeter и загрузите WeatherScene.ini вручную.");
        }
        else Command(exe, "!RefreshApp");
        Command(exe, "!ActivateConfig \"WeatherScene\" \"WeatherScene.ini\"");
        report("Готово", 100);
    }

    [STAThread]
    static int Main(string[] args)
    {
        bool test = args.Length == 1 && args[0] == "--self-test";
        try
        {
            if (test) { SmokeTest.Run(); return 0; }
            bool first;
            using (var mutex = new Mutex(true, @"Local\WeatherScene.Setup", out first))
            {
                if (!first) throw new IOException("Установщик уже открыт.");
                Application.EnableVisualStyles();
                bool update;
                Locate(Prerequisites.FindRainmeter(), out update);
                string version = Assembly.GetExecutingAssembly().GetName().Version.ToString(3);
                bool fromWidget = args.Length == 1 && args[0] == "--update";
                if (fromWidget && !update)
                    throw new IOException("Установленный виджет не найден. Запустите установщик вручную.");
                using (var form = new SetupForm(update, version, Install))
                {
                    if (fromWidget) form.StartUpdate();
                    Application.Run(form);
                    if (fromWidget && !form.Completed) return 1;
                }
            }
            return 0;
        }
        catch (Exception e)
        {
            if (test) Console.Error.WriteLine(e);
            else MessageBox.Show(e.Message, "Weather Scene", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}
