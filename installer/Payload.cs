using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;

sealed class Payload
{
    readonly string skin, plugins;
    public Payload(string skin, string plugins)
    {
        this.skin = Path.GetFullPath(skin);
        this.plugins = Path.GetFullPath(plugins);
    }

    public void CheckTarget()
    {
        if (Directory.Exists(skin) && (File.GetAttributes(skin) & FileAttributes.ReparsePoint) != 0)
            throw new IOException(Ui.T("The WeatherScene folder is a link. Run npm run build in your development copy.", "Папка WeatherScene является ссылкой. Для рабочей копии проекта используйте npm run build."));
    }

    public void Apply()
    {
        CheckTarget();
        var undo = new Stack<Action>();
        var backups = new List<string>();
        try
        {
            foreach (string folder in new[] { "extensions", "cache" })
                Directory.CreateDirectory(Path.Combine(skin, "@Resources", folder));

            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip"))
            using (var zip = new ZipArchive(stream, ZipArchiveMode.Read))
            foreach (var entry in zip.Entries.OrderBy(e => e.Name == "WeatherScene.ini"))
            {
                string name = entry.FullName.Replace('/', '\\');
                string root = name.StartsWith("Skin\\") ? skin : plugins;
                string path = Path.GetFullPath(Path.Combine(root, name.Substring(name.IndexOf('\\') + 1)));
                if (!path.StartsWith(root + "\\", StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException(name);
                bool exists = File.Exists(path);
                if (exists && entry.Name == "settings.inc") continue;
                Directory.CreateDirectory(Path.GetDirectoryName(path));
                string temp = path + "." + Guid.NewGuid().ToString("N");
                try
                {
                    entry.ExtractToFile(temp);
                    // Existing settings were skipped above, including their original encoding.
                    if (entry.Name == "settings.inc" && Ui.Russian)
                        File.WriteAllText(temp, File.ReadAllText(temp).Replace("Language=en", "Language=ru"),
                            System.Text.Encoding.Unicode);
                    if (exists)
                    {
                        if (File.ReadAllBytes(path).SequenceEqual(File.ReadAllBytes(temp))) continue;
                        if (entry.Name == "WebView2.dll" &&
                            FileVersionInfo.GetVersionInfo(path).FileMajorPart > 0 &&
                            VersionOf(path) >= VersionOf(temp)) continue;
                        string backup = temp + ".bak";
                        File.Replace(temp, path, backup);
                        backups.Add(backup);
                        undo.Push(() => File.Replace(backup, path, null));
                    }
                    else
                    {
                        File.Move(temp, path);
                        undo.Push(() => File.Delete(path));
                    }
                }
                finally { File.Delete(temp); }
            }
        }
        catch (Exception error)
        {
            var failures = new List<Exception> { error };
            foreach (var restore in undo)
                try { restore(); } catch (Exception problem) { failures.Add(problem); }
            if (failures.Count > 1)
                throw new AggregateException(Ui.T("Some files could not be restored. Check the .bak backups.", "Не все файлы удалось восстановить. Проверьте копии .bak."), failures);
            throw;
        }
        foreach (string backup in backups)
            try { File.Delete(backup); } catch (IOException) {} catch (UnauthorizedAccessException) {}
    }

    static Version VersionOf(string path)
    {
        var v = FileVersionInfo.GetVersionInfo(path);
        return new Version(v.FileMajorPart, v.FileMinorPart, v.FileBuildPart, v.FilePrivatePart);
    }
}
