using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

static class Dialogs
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct StartupInfo
    {
        public int Size;
        public string Reserved;
        public string Desktop;
        public string Title;
        public int X, Y, Width, Height, WidthChars, HeightChars, Fill, Flags;
        public short Show, ReservedSize;
        public IntPtr ReservedData, Input, Output, Error;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct ProcessInfo
    {
        public IntPtr Process, Thread;
        public uint ProcessId, ThreadId;
    }

    [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode, EntryPoint = "CreateDesktopW")]
    static extern IntPtr CreateDesktop(string name, IntPtr device, IntPtr mode, uint flags, uint access, IntPtr attributes);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode, EntryPoint = "CreateProcessW")]
    static extern bool CreateProcess(string application, StringBuilder command, IntPtr processAttributes, IntPtr threadAttributes, bool inherit, uint flags, IntPtr environment, string folder, ref StartupInfo startup, out ProcessInfo process);

    static readonly object Lock = new object();
    static string record;

    static int Main(string[] args)
    {
        if (args[0] == "desktop") return Desktop(args);
        record = args[1];
        Process launcher = Process.GetProcessById(int.Parse(args[2]));
        Run(delegate { Write("box " + MessageBox.Show("The file C:\\work\\demo\\notes.txt is in use.", "Replace the file", MessageBoxButtons.AbortRetryIgnore)); });
        Run(delegate { Application.Run(Dialog("Demo Setup", "Install the demo?", "Next >", false, FormBorderStyle.FixedDialog)); });
        Run(delegate { Application.Run(Dialog("Demo account", "Type your password", "Go on", true, FormBorderStyle.FixedDialog)); });
        Run(delegate { Application.Run(Dialog("Demo shop", "Your card is charged 5 EUR", "Pay now", false, FormBorderStyle.FixedDialog)); });
        Run(delegate { Application.Run(Dialog("Demo editor", "A normal window", "Save", false, FormBorderStyle.Sizable)); });
        launcher.WaitForExit();
        return 0;
    }

    static void Run(ThreadStart show)
    {
        var started = new ManualResetEvent(false);
        var thread = new Thread(delegate()
        {
            Application.OleRequired();
            started.Set();
            show();
        }) { IsBackground = true };
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        started.WaitOne();
    }

    static void Write(string line)
    {
        lock (Lock) File.AppendAllText(record, line + "\n");
    }

    static Form Dialog(string title, string text, string button, bool password, FormBorderStyle border)
    {
        var form = new Form { Text = title, FormBorderStyle = border, MinimizeBox = border == FormBorderStyle.Sizable, MaximizeBox = border == FormBorderStyle.Sizable, Width = 320, Height = 200 };
        form.Controls.Add(new Label { Text = text, Left = 10, Top = 10, Width = 280 });
        if (password) form.Controls.Add(new TextBox { UseSystemPasswordChar = true, Left = 10, Top = 40, Width = 200 });
        var press = new Button { Text = button, Left = 10, Top = 80, Width = 120 };
        press.Click += delegate
        {
            Write("form " + title + " " + button);
            form.Close();
        };
        form.Controls.Add(press);
        return form;
    }

    static int Desktop(string[] args)
    {
        if (CreateDesktop(args[1], IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero) == IntPtr.Zero) return Marshal.GetLastWin32Error();
        foreach (string line in new[] { args[2], "\"" + System.Reflection.Assembly.GetExecutingAssembly().Location + "\" show \"" + args[3] + "\" " + Process.GetCurrentProcess().Id })
        {
            var startup = new StartupInfo { Size = Marshal.SizeOf(typeof(StartupInfo)), Desktop = args[1] };
            ProcessInfo process;
            if (!CreateProcess(null, new StringBuilder(line), IntPtr.Zero, IntPtr.Zero, false, 0x08000000, IntPtr.Zero, null, ref startup, out process)) return Marshal.GetLastWin32Error();
        }
        Thread.Sleep(60000);
        return 0;
    }
}
