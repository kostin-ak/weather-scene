using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.IO;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;

public sealed class SetupForm : Form
{
    enum Stage { Ready, Running, Done, Failed }
    readonly bool update;
    readonly string version;
    readonly Action<Action<string, int>> install;
    readonly Image preview;
    readonly Button action;
    readonly Button cancel;
    readonly Button language;
    readonly float scale;
    Stage stage;
    bool fromWidget;
    public bool Completed { get { return stage == Stage.Done; } }

    public void StartUpdate()
    {
        fromWidget = true;
        Shown += StartOrClose;
    }
    string message = "";
    int percent;

    static readonly Color Ink = Color.FromArgb(242, 247, 255);
    static readonly Color Muted = Color.FromArgb(181, 203, 226);
    static readonly Color Blue = Color.FromArgb(145, 220, 255);
    static readonly Color Panel = Color.FromArgb(14, 29, 49);

    public SetupForm(bool update, string version, Action<Action<string, int>> install)
    {
        this.update = update;
        this.version = version;
        this.install = install;
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        ShowIcon = false;
        DoubleBuffered = true;
        AutoScaleMode = AutoScaleMode.None;
        BackColor = Panel;
        using (Stream source = Assembly.GetExecutingAssembly().GetManifestResourceStream("preview.png"))
        using (Image img = Image.FromStream(source))
            preview = new Bitmap(img);
        Rectangle work = Screen.FromPoint(Cursor.Position).WorkingArea;
        using (Graphics g = CreateGraphics())
            scale = Math.Min(g.DpiX / 96f, Math.Min((work.Width - 30) / 834f, (work.Height - 84) / 548f));
        ClientSize = new Size(Px(834), Px(548));
        action = MakeButton("", 600, 459, 198, true);
        action.Click += StartOrClose;
        AcceptButton = action;
        cancel = MakeButton("", 456, 459, 126, false);
        cancel.Click += delegate { Close(); };
        CancelButton = cancel;
        language = MakeButton("", 687, 20, 111, false);
        language.ForeColor = Blue;
        language.Click += delegate { Ui.Russian = !Ui.Russian; Translate(); };
        Translate();
    }

    void Translate()
    {
        Text = (update ? Ui.T("Update", "Обновление") : Ui.T("Install", "Установка")) + " Weather Scene";
        action.Text = update ? Ui.T("Update", "Обновить") : Ui.T("Install", "Установить");
        cancel.Text = Ui.T("Cancel", "Отмена");
        language.Text = Ui.T("Русский", "English");
        language.AccessibleName = Ui.T("Switch to Russian", "Переключить на английский");
        Invalidate();
    }

    int Px(float value) { return (int)Math.Round(value * scale); }

    Button MakeButton(string text, int x, int y, int width, bool primary)
    {
        Button b = new Button();
        b.Text = text;
        b.Bounds = new Rectangle(Px(x), Px(y), Px(width), Px(48));
        b.Font = new Font("Segoe UI", 16 * scale, primary ? FontStyle.Bold : FontStyle.Regular, GraphicsUnit.Pixel);
        b.FlatStyle = FlatStyle.Flat;
        b.FlatAppearance.BorderSize = 0;
        b.BackColor = primary ? Blue : Panel;
        b.ForeColor = primary ? Panel : Muted;
        b.FlatAppearance.MouseOverBackColor = primary ? Color.FromArgb(183, 233, 255) : Color.FromArgb(27, 48, 71);
        b.Cursor = Cursors.Hand;
        using (GraphicsPath path = Round(b.Width, b.Height, Px(10)))
            b.Region = new Region(path);
        Controls.Add(b);
        return b;
    }

    static GraphicsPath Round(int width, int height, int radius)
    {
        int d = radius * 2;
        GraphicsPath p = new GraphicsPath();
        p.AddArc(0, 0, d, d, 180, 90);
        p.AddArc(width - d, 0, d, d, 270, 90);
        p.AddArc(width - d, height - d, d, d, 0, 90);
        p.AddArc(0, height - d, d, d, 90, 90);
        p.CloseFigure();
        return p;
    }

    async void StartOrClose(object sender, EventArgs e)
    {
        if (stage != Stage.Ready)
        {
            if (stage != Stage.Running) Close();
            return;
        }
        stage = Stage.Running;
        action.Visible = cancel.Visible = language.Visible = false;
        message = Ui.T("Preparing files…", "Подготовка файлов…");
        Invalidate();
        try
        {
            await Task.Run(() => install((text, value) =>
                BeginInvoke((MethodInvoker)delegate {
                    if (stage != Stage.Running) return;
                    message = text;
                    percent = Math.Min(100, Math.Max(0, value));
                    Invalidate();
                })));
            stage = Stage.Done;
            if (fromWidget) { Close(); return; }
        }
        catch (Exception ex)
        {
            stage = Stage.Failed;
            message = ex.Message;
        }
        action.Text = stage == Stage.Done ? Ui.T("Done", "Готово") : Ui.T("Close", "Закрыть");
        action.Visible = true;
        action.Focus();
        Invalidate();
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        base.OnFormClosing(e);
        if (stage == Stage.Running && e.CloseReason == CloseReason.UserClosing) e.Cancel = true;
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing && preview != null) preview.Dispose();
        base.Dispose(disposing);
    }

    static void LabelAt(Graphics g, string s, float x, float y, float size, Color color,
        bool bold = false, float width = 428, float height = 60)
    {
        using (Font font = new Font("Segoe UI", size, bold ? FontStyle.Bold : FontStyle.Regular, GraphicsUnit.Pixel))
        using (Brush brush = new SolidBrush(color))
        using (StringFormat fmt = new StringFormat { Trimming = StringTrimming.EllipsisCharacter, FormatFlags = StringFormatFlags.LineLimit })
            g.DrawString(s, font, brush, new RectangleF(x, y, width, height), fmt);
    }

    static void Item(Graphics g, int y, string title, string note)
    {
        using (Brush b = new SolidBrush(Color.FromArgb(30, 63, 88)))
        using (Pen p = new Pen(Blue, 2) { StartCap = LineCap.Round, EndCap = LineCap.Round })
        {
            g.FillEllipse(b, 375, y + 5, 28, 28);
            g.DrawLines(p, new Point[] { new Point(383, y + 19), new Point(387, y + 23), new Point(395, y + 15) });
        }
        LabelAt(g, title, 414, y - 3, 17, Ink, true, 382);
        LabelAt(g, note, 414, y + 20, 15, Muted, false, 382);
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        Graphics g = e.Graphics;
        g.ScaleTransform(scale, scale);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
        g.InterpolationMode = InterpolationMode.HighQualityBicubic;
        using (Brush bg = new LinearGradientBrush(new Rectangle(0, 0, 334, 548),
            Color.FromArgb(48, 83, 121), Color.FromArgb(18, 41, 69), 74f))
            g.FillRectangle(bg, 0, 0, 334, 548);
        GraphicsState state = g.Save();
        g.TranslateTransform(21, 36);
        using (GraphicsPath clip = Round(292, 476, 13))
        {
            g.SetClip(clip);
            g.DrawImage(preview, 0, 0, 292, 476);
        }
        g.Restore(state);
        LabelAt(g, (update ? Ui.T("UPDATE", "ОБНОВЛЕНИЕ") : Ui.T("SETUP", "УСТАНОВКА")) + "   /   " + version, 372, 37, 14, Blue, true);
        LabelAt(g, "Weather Scene", 370, 61, 37, Ink, true);
        using (Pen line = new Pen(Color.FromArgb(42, 65, 90)))
            g.DrawLine(line, 375, 133, 798, 133);
        if (stage == Stage.Ready)
        {
            Item(g, 161, Ui.T("Weather widget", "Погодный виджет"), Ui.T("An animated landscape for Rainmeter", "Анимированный пейзаж для Rainmeter"));
            Item(g, 221, "WebView2", Ui.T("Displays the scene and weather forecast", "Плагин для отображения сцены и прогноза"));
            Item(g, 281, Ui.T("Power saving", "Энергосбережение"), Ui.T("Animation pauses while the widget is hidden", "Анимация на паузе, пока виджет скрыт"));
            LabelAt(g, update ? Ui.T("Your settings and extensions will be preserved.", "Ваши настройки и расширения сохранятся.") :
                Ui.T("Choose a city in the widget settings after setup.", "Город можно выбрать в настройках виджета."), 372, 352, 16, Ink, true);
            LabelAt(g, Ui.T("Rainmeter may restart. Windows may ask for permission to install required components.", "Может потребоваться перезапуск Rainmeter или разрешение Windows на установку компонентов."),
                372, 383, 15, Muted);
        }
        else if (stage == Stage.Running)
        {
            LabelAt(g, update ? Ui.T("Updating the widget", "Обновляем виджет") : Ui.T("Installing the widget", "Устанавливаем виджет"), 372, 194, 23, Ink, true);
            LabelAt(g, message, 372, 242, 17, Muted, false, 425, 122);
            using (Pen rail = new Pen(Color.FromArgb(39, 62, 88), 7))
            using (Pen bar = new Pen(Blue, 7))
            {
                g.DrawLine(rail, 375, 387, 795, 387);
                g.DrawLine(bar, 375, 387, 375 + 4.2f * percent, 387);
            }
            LabelAt(g, percent + "%", 372, 401, 15, Blue, true);
        }
        else if (stage == Stage.Done)
        {
            LabelAt(g, update ? Ui.T("Widget updated", "Виджет обновлён") : Ui.T("Widget installed", "Виджет установлен"), 372, 190, 26, Blue, true);
            LabelAt(g, update ? Ui.T("Your settings and extensions have been preserved.", "Ваши настройки и расширения сохранены.") :
                Ui.T("Click the sliders in the upper right corner of the widget to choose a city.", "Нажмите на значок с ползунками в правом верхнем углу виджета, чтобы выбрать город."), 372, 248, 18, Ink, false, 425, 100);
            LabelAt(g, Ui.T("Click the mountains to explore weather and holiday scenes.", "Кнопка с горами открывает галерею погоды и праздников."), 372, 347, 16, Muted);
        }
        else
        {
            LabelAt(g, update ? Ui.T("Could not update the widget", "Не удалось обновить виджет") : Ui.T("Could not install the widget", "Не удалось установить виджет"), 372, 165, 22, Color.FromArgb(255, 183, 148), true);
            LabelAt(g, message, 372, 214, 16, Ink, false, 425, 212);
        }
    }
}
