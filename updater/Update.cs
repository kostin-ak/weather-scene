using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

static class Update
{
    const string Api = "https://api.github.com/repos/kostin-ak/weather-scene/releases/latest";
    const string Releases = "https://github.com/kostin-ak/weather-scene/releases/download/v";
    const string Setup = "WeatherScene-Setup.exe";
    const string Helper = "WeatherUpdate.exe";
    const int MaxBytes = 128 * 1024 * 1024;
    static readonly Assembly Self = Assembly.GetExecutingAssembly();
    static bool russian;
    static string T(string en, string ru) { return russian ? ru : en; }

    public sealed class Release
    {
        public string tag_name { get; set; }
        public bool? draft { get; set; }
        public bool? prerelease { get; set; }
        public Asset[] assets { get; set; }
    }

    public sealed class Asset
    {
        public string name { get; set; }
        public string digest { get; set; }
        public long size { get; set; }
    }

    static Version Target(string text, Version current)
    {
        Version next;
        if (!Regex.IsMatch(text, @"\A(0|[1-9][0-9]{0,4})(\.(0|[1-9][0-9]{0,4})){2}\z")
            || !Version.TryParse(text + ".0", out next) || next <= current
            || next.Major >= 65535 || next.Minor >= 65535 || next.Build >= 65535)
            throw new InvalidDataException(T("Expected a newer Weather Scene version in the format 1.2.3.", "Ожидается более новая версия Weather Scene в формате 1.2.3."));
        return next;
    }

    static Asset Validate(string json, Version target)
    {
        var release = new JavaScriptSerializer().Deserialize<Release>(json);
        if (release == null || release.draft != false || release.prerelease != false
            || release.tag_name != "v" + target.ToString(3) || release.assets == null)
            throw new InvalidDataException(T("The latest release on GitHub has changed. Check for updates again.", "Версия на GitHub изменилась. Проверьте обновления ещё раз."));
        Asset found = null;
        foreach (var file in release.assets)
        {
            if (file == null || file.name != Setup) continue;
            if (found != null || file.size <= 0 || file.size > MaxBytes
                || !Regex.IsMatch(file.digest ?? "", @"\Asha256:[0-9a-fA-F]{64}\z"))
                throw new InvalidDataException(T("Could not verify the installer details on GitHub.", "Не удалось проверить данные установщика на GitHub."));
            found = file;
        }
        if (found == null) throw new InvalidDataException(T("The GitHub release has no installer yet.", "В релизе GitHub пока нет установщика."));
        return found;
    }

    static void Verify(Stream file, Asset asset)
    {
        using (var sha = SHA256.Create())
        {
            if (file.Length != asset.size || !String.Equals(asset.digest,
                "sha256:" + BitConverter.ToString(sha.ComputeHash(file)).Replace("-", ""),
                StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException(T("The installer size or checksum did not match. Update canceled.", "Размер или контрольная сумма установщика не совпали. Обновление отменено."));
        }
    }

    static void Download(string url, Stream output, long limit)
    {
        var request = (HttpWebRequest)WebRequest.Create(url);
        request.UserAgent = "WeatherScene/" + Self.GetName().Version.ToString(3);
        request.Timeout = request.ReadWriteTimeout = 30000;
        using (var response = (HttpWebResponse)request.GetResponse())
        using (var input = response.GetResponseStream())
        {
            if (response.StatusCode != HttpStatusCode.OK || response.ResponseUri.Scheme != "https"
                || response.ContentLength > limit)
                throw new InvalidDataException(T("GitHub returned an unexpected response.", "GitHub вернул неожиданный ответ."));
            var buffer = new byte[65536];
            int n;
            while ((n = input.Read(buffer, 0, buffer.Length)) > 0)
            {
                if (output.Length + n > limit) throw new InvalidDataException(T("The file is larger than expected.", "Файл больше ожидаемого размера."));
                output.Write(buffer, 0, n);
            }
        }
    }

    static Process Start(string path, string args)
    {
        return Process.Start(new ProcessStartInfo(path, args)
        {
            WorkingDirectory = Path.GetDirectoryName(path),
            UseShellExecute = false
        });
    }

    static void VerifyVersion(string path, Version target)
    {
        if (AssemblyName.GetAssemblyName(path).Version != target)
            throw new InvalidDataException(T("The installer version does not match the release.", "Версия установщика не совпадает с версией релиза."));
    }

    static void Install(string folder, Version target)
    {
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        Asset asset;
        using (var json = new MemoryStream())
        {
            Download(Api, json, 1024 * 1024);
            asset = Validate(Encoding.UTF8.GetString(json.ToArray()), target);
        }
        string path = Path.Combine(folder, Setup);
        try
        {
            using (var output = new FileStream(path, FileMode.CreateNew, FileAccess.Write))
                Download(Releases + target.ToString(3) + "/" + Setup, output, asset.size);
            using (var file = File.OpenRead(path))
            {
                Verify(file, asset);
                VerifyVersion(path, target);
                using (var setup = Start(path, T("--update", "--update ru")))
                    setup.WaitForExit();
            }
        }
        finally { File.Delete(path); }
    }

    static string Folder(Guid id)
    {
        return Path.Combine(Path.GetTempPath(), "WeatherScene-" + id.ToString("N"));
    }

    // Only the copy in TEMP waits for setup. Rainmeter may exit and replace the
    // installed helper without either file being held open by the other process.
    static void Launch(Version target)
    {
        var id = Guid.NewGuid();
        string folder = Folder(id);
        string copy = Path.Combine(folder, Helper);
        Directory.CreateDirectory(folder);
        try
        {
            File.Copy(Self.Location, copy);
            Start(copy, target.ToString(3) + " " + id.ToString("N") + " \"" + Self.Location + "\"" + T("", " ru")).Dispose();
        }
        catch { Cleanup(id); throw; }
    }

    static void Cleanup(Guid id)
    {
        string folder = Folder(id);
        for (int i = 0; i < 50 && Directory.Exists(folder); i++)
        {
            if ((File.GetAttributes(folder) & FileAttributes.ReparsePoint) != 0) return;
            try
            {
                File.Delete(Path.Combine(folder, Helper));
                Directory.Delete(folder);
                return;
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            Thread.Sleep(100);
        }
    }

    [STAThread]
    static int Main(string[] args)
    {
        bool test = args.Length == 1 && args[0] == "--self-test";
        string cleanup = null;
        try
        {
            if (test) { SelfTest(); return 0; }
            Guid id;
            if (args.Length == 2 && args[0] == "--cleanup" && Guid.TryParseExact(args[1], "N", out id))
            {
                Cleanup(id);
                return 0;
            }
            russian = (args.Length == 2 || args.Length == 4) && args[args.Length - 1] == "ru";
            if (russian) Array.Resize(ref args, args.Length - 1);
            var target = Target(args.Length == 0 ? "" : args[0], Self.GetName().Version);
            if (args.Length == 1) Launch(target);
            else if (args.Length == 3 && Guid.TryParseExact(args[1], "N", out id)
                && String.Equals(Self.Location, Path.Combine(Folder(id), Helper), StringComparison.OrdinalIgnoreCase)
                && Path.IsPathRooted(args[2])
                && String.Equals(Path.GetFileName(args[2]), Helper, StringComparison.OrdinalIgnoreCase))
            {
                cleanup = args[2];
                bool first;
                using (var mutex = new Mutex(true, @"Local\WeatherScene.Update", out first))
                    if (first) Install(Folder(id), target);
            }
            else throw new InvalidDataException(T("Invalid update arguments.", "Некорректные параметры обновления."));
            return 0;
        }
        catch (Exception e)
        {
            if (test) Console.Error.WriteLine(e);
            else MessageBox.Show(e.Message, T("Weather Scene Update", "Обновление Weather Scene"), MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
        finally
        {
            // Start cleanup after any error dialog closes so that the copy
            // can exit promptly and Windows can release the executable.
            if (File.Exists(cleanup))
            {
                try { Start(cleanup, "--cleanup " + args[1]).Dispose(); }
                catch (System.ComponentModel.Win32Exception) { }
            }
        }
    }

    static void Reject(Action check)
    {
        try { check(); }
        catch (InvalidDataException) { return; }
        throw new Exception("Updater accepted invalid input.");
    }

    static void SelfTest()
    {
        var current = new Version(0, 2, 9, 0);
        var target = Target("0.3.0", current);
        foreach (string bad in new[] { "", "0.2.8", "0.2.9", "v0.3.0", "00.3.0", "0.3", "0.3.0.0", "0.3.0-rc", "0.3.0\n", "0.3.0/.." })
            Reject(() => Target(bad, current));
        string digest = "sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        string json = new JavaScriptSerializer().Serialize(new {
            tag_name = "v0.3.0", draft = false, prerelease = false,
            assets = new[] { new { name = Setup, size = 3, digest = digest } }
        });
        var asset = Validate(json, target);
        Reject(() => Validate(json.Replace("0.3.0", "0.3.1"), target));
        Reject(() => Validate(json.Replace("false", "true"), target));
        Reject(() => Validate(json.Replace(Setup, "other.exe"), target));
        Reject(() => Validate(json.Replace(digest, "sha256:bad"), target));
        Verify(new MemoryStream(Encoding.ASCII.GetBytes("abc")), asset);
        Reject(() => Verify(new MemoryStream(Encoding.ASCII.GetBytes("abd")), asset));
        Reject(() => Verify(new MemoryStream(new byte[2]), asset));
        VerifyVersion(Self.Location, Self.GetName().Version);
        Reject(() => VerifyVersion(Self.Location, new Version(1, 2)));
    }
}
