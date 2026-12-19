using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using Microsoft.Win32;

public static class Prerequisites
{
    const string RainUrl = "https://github.com/rainmeter/rainmeter/releases/download/v5.0.0.5385/Rainmeter-5.0.exe";
    const string RainDigest = "2282294f775ee9c3f26ff9f4dc0ff155e795011c0b52569d6e1fa50ba52bd1ec";
    const string EdgeUrl = "https://go.microsoft.com/fwlink/p/?LinkId=2124703";
    const string RuntimeKey = @"SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";

    static string ReadValue(RegistryHive hive, RegistryView view, string path, string name)
    {
        using (RegistryKey root = RegistryKey.OpenBaseKey(hive, view))
        using (RegistryKey key = root.OpenSubKey(path))
            return key == null ? null : key.GetValue(name) as string;
    }

    static string FromFolder(string folder)
    {
        if (String.IsNullOrWhiteSpace(folder) || !Path.IsPathRooted(folder)) return null;
        string exe = Path.Combine(folder, "Rainmeter.exe");
        return File.Exists(exe) ? Path.GetFullPath(exe) : null;
    }

    public static string FindRainmeter()
    {
        int session;
        using (Process self = Process.GetCurrentProcess()) session = self.SessionId;
        string running = null;
        foreach (Process p in Process.GetProcessesByName("Rainmeter"))
        using (p)
        {
            try
            {
                if (running == null && p.SessionId == session)
                    running = p.MainModule.FileName;
            }
            catch (InvalidOperationException) { } // Process exited during enumeration.
            catch (Win32Exception) { } // Access to another account may be denied.
        }
        if (File.Exists(running)) return running;
        // Rainmeter's NSIS installer writes the installation path from a 32-bit process.
        return FromFolder(ReadValue(RegistryHive.LocalMachine, RegistryView.Registry32, @"SOFTWARE\Rainmeter", ""))
            ?? FromFolder(ReadValue(RegistryHive.LocalMachine, RegistryView.Registry64, @"SOFTWARE\Rainmeter", ""))
            ?? FromFolder(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Rainmeter"))
            ?? FromFolder(ReadValue(RegistryHive.CurrentUser, RegistryView.Registry32, @"SOFTWARE\Rainmeter", "PortableInstallPath"))
            ?? FromFolder(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Rainmeter"));
    }

    static bool HasRuntime()
    {
        foreach (RegistryHive hive in new[] { RegistryHive.CurrentUser, RegistryHive.LocalMachine })
        {
            Version version;
            if (Version.TryParse(ReadValue(hive, RegistryView.Registry32, RuntimeKey, "pv"), out version)
                && version > new Version(0, 0, 0, 0)) return true;
        }
        return false;
    }

    static void CheckRainmeter(string path)
    {
        if (path == null) throw new InvalidOperationException(Ui.T("Rainmeter was not found. Install Rainmeter 5 x64 and try again.", "Rainmeter не найден. Установите Rainmeter 5 x64 и повторите попытку."));
        using (BinaryReader reader = new BinaryReader(File.OpenRead(path)))
        {
            reader.BaseStream.Position = 0x3c;
            reader.BaseStream.Position = reader.ReadUInt32();
            if (reader.ReadUInt32() != 0x4550 || reader.ReadUInt16() != 0x8664)
                throw new InvalidOperationException(Ui.T("The plugins require Rainmeter x64. Install the x64 version and try again.", "Для плагинов требуется Rainmeter x64. Установите версию x64 и повторите попытку."));
        }
    }

    public static string Ensure(Action<string, int> report)
    {
        report(Ui.T("Checking Rainmeter…", "Проверяем Rainmeter…"), 5);
        string path = FindRainmeter();
        if (path == null)
        {
            report(Ui.T("Downloading Rainmeter 5 x64…", "Загружаем Rainmeter 5 x64…"), 10);
            Install(RainUrl, "Rainmeter-5.0.exe", "/S /PORTABLE=0 /AUTOSTARTUP=1 /RESTART=0",
                VerifyRainmeter, () => report(Ui.T("Installing Rainmeter. Approve the Windows prompt to continue.", "Устанавливаем Rainmeter. Подтвердите запрос Windows."), 18));
            path = FindRainmeter();
        }
        CheckRainmeter(path);
        report(Ui.T("Checking Microsoft Edge WebView2 Runtime…", "Проверяем Microsoft Edge WebView2 Runtime…"), 25);
        if (!HasRuntime())
        {
            report(Ui.T("Downloading WebView2 from Microsoft…", "Загружаем WebView2 с сайта Microsoft…"), 30);
            Install(EdgeUrl, "MicrosoftEdgeWebview2Setup.exe", "/silent /install",
                VerifyMicrosoft, () => report(Ui.T("Installing WebView2. This may take a few minutes.", "Устанавливаем WebView2. Это может занять несколько минут."), 36));
            if (!HasRuntime())
                throw new InvalidOperationException(Ui.T("WebView2 Runtime was not found. Install it from Microsoft and try again.", "WebView2 Runtime не найден. Установите его с сайта Microsoft и повторите попытку."));
        }
        report(Ui.T("Components ready.", "Компоненты готовы."), 45);
        return path;
    }

    static void Install(string url, string name, string arguments, Action<string> verify, Action installing)
    {
        string dir = Path.Combine(Path.GetTempPath(), "WeatherScene-" + Guid.NewGuid().ToString("N"));
        string path = Path.Combine(dir, name);
        Directory.CreateDirectory(dir);
        try
        {
            if (ServicePointManager.SecurityProtocol != 0)
                ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
            using (WebClient client = new WebClient())
                client.DownloadFile(url, path);
            // Keep the verified file locked against replacement through process creation.
            using (FileStream file = File.OpenRead(path))
            {
                verify(path);
                installing();
                var start = new ProcessStartInfo(path, arguments) { WorkingDirectory = dir, UseShellExecute = false };
                if (url == RainUrl)
                {
                    start.UseShellExecute = true;
                    start.Verb = "runas";
                }
                using (Process process = Process.Start(start))
                {
                    process.WaitForExit();
                    if (process.ExitCode != 0)
                        throw new InvalidOperationException(name + Ui.T(" exited with code ", " завершился с кодом ") + process.ExitCode + Ui.T(". Please try again.", ". Повторите установку."));
                }
            }
        }
        catch (WebException ex)
        {
            throw new InvalidOperationException(Ui.T("Could not download ", "Не удалось загрузить ") + name + Ui.T(". Check your internet connection and try again.", ". Проверьте подключение к интернету и повторите попытку."), ex);
        }
        finally
        {
            try { File.Delete(path); Directory.Delete(dir); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }

    static void VerifyRainmeter(string path)
    {
        using (SHA256 hash = SHA256.Create())
        using (FileStream file = File.OpenRead(path))
            if (!String.Equals(BitConverter.ToString(hash.ComputeHash(file)).Replace("-", ""),
                RainDigest, StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException(Ui.T("The Rainmeter checksum did not match. Setup has stopped.", "Контрольная сумма Rainmeter не совпала. Установка остановлена."));
    }

    // WINTRUST_ACTION_GENERIC_VERIFY_V2 validates the Authenticode signature over the file.
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct TrustFile
    {
        public uint Size;
        public string Path;
        public IntPtr File, Subject;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct TrustData
    {
        public uint Size;
        public IntPtr Policy, Client;
        public uint UI, Revocation, Choice;
        public IntPtr File;
        public uint Action;
        public IntPtr State, Url;
        public uint Flags, Context;
        public IntPtr Settings;
    }

    [DllImport("wintrust.dll", ExactSpelling = true)]
    static extern int WinVerifyTrust(IntPtr window, ref Guid action, ref TrustData data);

    static void VerifyMicrosoft(string path)
    {
        Guid action = new Guid("00AAC56B-CD44-11d0-8CC2-00C04FC295EE");
        var file = new TrustFile { Size = (uint)Marshal.SizeOf(typeof(TrustFile)), Path = path };
        var data = new TrustData {
            Size = (uint)Marshal.SizeOf(typeof(TrustData)),
            UI = 2, Choice = 1, Revocation = 1, // No UI, file, whole chain.
            File = Marshal.AllocHGlobal((int)file.Size)
        };
        try
        {
            Marshal.StructureToPtr(file, data.File, false);
            if (WinVerifyTrust(new IntPtr(-1), ref action, ref data) != 0)
                throw new InvalidDataException(Ui.T("Windows could not verify the WebView2 installer signature.", "Windows не подтвердила подпись установщика WebView2."));
            using (var signer = new X509Certificate2(X509Certificate.CreateFromSignedFile(path)))
                if (signer.GetNameInfo(X509NameType.SimpleName, false) != "Microsoft Corporation")
                    throw new InvalidDataException(Ui.T("The WebView2 installer was signed by a different publisher.", "Установщик WebView2 подписан другим издателем."));
        }
        finally
        {
            Marshal.DestroyStructure(data.File, typeof(TrustFile));
            Marshal.FreeHGlobal(data.File);
        }
    }
}
