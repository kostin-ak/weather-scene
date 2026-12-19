using System;
using System.IO;
using System.Linq;
using System.Text;

public static class SmokeTest
{
    static void Require(bool ok, string reason)
    {
        if (!ok) throw new InvalidDataException(reason);
    }

    static string ReadUnicode(string path)
    {
        byte[] data = File.ReadAllBytes(path);
        Require(data.Length > 2 && data[0] == 255 && data[1] == 254, "Expected UTF-16LE BOM: " + path);
        return new UnicodeEncoding(false, true, true).GetString(data, 2, data.Length - 2);
    }

    public static void Run()
    {
        string root = Path.Combine(Path.GetTempPath(), "WeatherScene-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        try
        {
            string skin = Path.Combine(root, "Тест установки", "WeatherScene");
            string plugins = Path.Combine(root, "Plugins");
            string ini = Path.Combine(skin, "WeatherScene.ini");
            string resources = Path.Combine(skin, "@Resources");
            string settings = Path.Combine(resources, "config", "settings.inc");
            string extension = Path.Combine(resources, "extensions", "тест.json");
            string cache = Path.Combine(resources, "cache", "forecast.json");
            string index = Path.Combine(resources, "dist", "index.html");
            string assets = Path.Combine(resources, "dist", "assets");
            string web = Path.Combine(plugins, "WebView2.dll");
            string visibility = Path.Combine(plugins, "WeatherVisibility.dll");
            Action apply = () => new Payload(skin, plugins).Apply();

            apply();
            string config = ReadUnicode(ini);
            Require(config.Contains("UpdateHelper=1") && File.Exists(Path.Combine(resources, "WeatherUpdate.exe")),
                "Update helper missing or disabled");
            Require(config.Contains("[Rainmeter]") && config.Split('\n').Any(line =>
                line.Trim() == "VisibilityMeasure=Plugin"), "Visibility plugin disabled");
            Require(ReadUnicode(settings).Contains("[Variables]"), "Invalid settings template");
            Require(Directory.GetFiles(assets, "*.js").Length > 0 &&
                Directory.GetFiles(assets, "*.css").Length > 0, "Missing scene assets");
            byte[] original = File.ReadAllBytes(index);
            Require(original.Length > 0, "Empty scene");
            foreach (string dll in new[] { web, visibility })
            {
                using (var reader = new BinaryReader(File.OpenRead(dll)))
                    Require(reader.ReadUInt16() == 0x5A4D, "Invalid plugin: " + dll);
            }

            // The installer must create both empty directories on its own.
            File.WriteAllText(extension, "{\"name\":\"Снег\"}");
            File.WriteAllText(cache, "{\"temperature\":-5}");
            byte[] custom = File.ReadAllBytes(extension);
            byte[] forecast = File.ReadAllBytes(cache);
            foreach (Encoding enc in new Encoding[] { Encoding.Unicode, new UTF8Encoding(true),
                new UTF8Encoding(false), Encoding.GetEncoding(1251) })
            {
                File.WriteAllText(settings, "[Variables]\r\nLocationName=Тестовый город\r\nOwmApiKey=placeholder\r\n", enc);
                byte[] expected = File.ReadAllBytes(settings);
                File.WriteAllText(index, "previous release");
                apply();
                Require(original.SequenceEqual(File.ReadAllBytes(index)), "Scene not upgraded");
                Require(expected.SequenceEqual(File.ReadAllBytes(settings)), "Settings changed: " + enc.WebName);
                Require(custom.SequenceEqual(File.ReadAllBytes(extension)), "Extension changed");
                Require(forecast.SequenceEqual(File.ReadAllBytes(cache)), "Cache changed");
            }

            // Give every managed file a unique old value. Whichever files were
            // replaced before reaching the locked INI must be restored intact.
            foreach (string file in new[] { index, web, visibility, ini })
                File.WriteAllText(file, "old " + Path.GetFileName(file));
            var before = Directory.GetFiles(root, "*", SearchOption.AllDirectories)
                .ToDictionary(path => path, File.ReadAllBytes);
            bool failed = false;
            using (File.Open(ini, FileMode.Open, FileAccess.ReadWrite, FileShare.None))
            {
                try { apply(); }
                catch (Exception) { failed = true; }
            }
            Require(failed, "Installation succeeded despite a locked INI");
            foreach (var item in before)
                Require(item.Value.SequenceEqual(File.ReadAllBytes(item.Key)), "Rollback failed: " + item.Key);
            Require(before.Count == Directory.GetFiles(root, "*", SearchOption.AllDirectories).Length,
                "Rollback left extra files");
            apply();
            Require(config == ReadUnicode(ini), "Retry after rollback failed");
        }
        finally
        {
            Directory.Delete(root, true);
        }
    }
}
