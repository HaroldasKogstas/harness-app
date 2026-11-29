using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class ExplorerWindow
{
    [StructLayout(LayoutKind.Sequential)]
    struct Rect { public int Left, Top, Right, Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    struct Point { public int X, Y; }

    [StructLayout(LayoutKind.Sequential)]
    struct Placement { public int Length, Flags, ShowCmd; public Point MinPosition, MaxPosition; public Rect Normal; }

    [StructLayout(LayoutKind.Sequential)]
    struct MonitorInfo { public int Size; public Rect Monitor, Work; public int Flags; }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct StartupInfo { public int Size; public string Reserved, Desktop, Title; public int X, Y, Width, Height, Columns, Rows, Fill, Flags; public short Show, Reserved2; public IntPtr Reserved3, Input, Output, Error; }

    [StructLayout(LayoutKind.Sequential)]
    struct ProcessInfo { public IntPtr Process, Thread; public int Pid, Tid; }

    delegate bool EnumProc(IntPtr hwnd, IntPtr data);

    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int pid);
    [DllImport("user32.dll")] static extern bool GetWindowPlacement(IntPtr hwnd, ref Placement placement);
    [DllImport("user32.dll")] static extern bool SetWindowPlacement(IntPtr hwnd, ref Placement placement);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int width, int height, uint flags);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out Rect rect);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(Point point, uint flags);
    [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc proc, IntPtr data);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd, StringBuilder name, int size);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int size);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CreateProcess(string application, StringBuilder line, IntPtr processAttributes, IntPtr threadAttributes, bool inherit, int flags, IntPtr environment, string folder, ref StartupInfo start, out ProcessInfo info);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);

    const int ShowNormal = 1;
    const int ShowNoActivate = 4;
    const int ShowMinNoActivate = 7;
    const int ShowRestore = 9;
    const uint NoZOrder = 0x4;
    const uint NoActivate = 0x10;
    const int FindMs = 6000;
    const int ShellListMs = 500;
    const int OldWindowMs = 2500;
    const int NewWindowMs = 3500;

    [STAThread]
    static int Main(string[] args)
    {
        if (args.Length != 3)
        {
            Console.Error.WriteLine("Use: explorer-window <folder> <explorer arguments> <front|back>");
            return 2;
        }
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        bool front = args[2] == "front";
        if (front) AllowSetForegroundWindow(-1);
        var clock = Stopwatch.StartNew();
        var output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
        output.NewLine = "\n";
        string folder = Plain(args[0]);
        string leaf = Path.GetFileName(folder);
        var titlesBefore = new Dictionary<IntPtr, string>();
        foreach (IntPtr hwnd in Cabinets()) titlesBefore[hwnd] = TitleOf(hwnd);
        var shownBefore = new HashSet<IntPtr>();
        foreach (var item in ShellWindows()) if (string.Equals(item.Value, folder, StringComparison.OrdinalIgnoreCase)) shownBefore.Add(item.Key);
        string explorer = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe");
        var start = new StartupInfo { Size = Marshal.SizeOf(typeof(StartupInfo)), Flags = 1, Show = ShowMinNoActivate };
        ProcessInfo info;
        if (!CreateProcess(explorer, new StringBuilder("\"" + explorer + "\" " + args[1]), IntPtr.Zero, IntPtr.Zero, false, 0, IntPtr.Zero, null, ref start, out info))
        {
            output.WriteLine("{\"found\":false,\"error\":" + Marshal.GetLastWin32Error().ToString(CultureInfo.InvariantCulture) + "}");
            output.Flush();
            return 1;
        }
        CloseHandle(info.Process);
        CloseHandle(info.Thread);
        string how;
        IntPtr found = Find(folder, leaf, titlesBefore, shownBefore, out how);
        if (found == IntPtr.Zero)
        {
            output.WriteLine("{\"found\":false}");
            output.Flush();
            return 0;
        }
        var placement = new Placement { Length = Marshal.SizeOf(typeof(Placement)) };
        GetWindowPlacement(found, ref placement);
        output.WriteLine(string.Format(CultureInfo.InvariantCulture, "{{\"found\":true,\"how\":\"{0}\",\"width\":{1},\"height\":{2},\"dpi\":{3},\"minimized\":{4},\"ms\":{5}}}", how, placement.Normal.Right - placement.Normal.Left, placement.Normal.Bottom - placement.Normal.Top, GetDpiForWindow(found), IsIconic(found) ? "true" : "false", clock.ElapsedMilliseconds));
        output.Flush();
        string line = Console.In.ReadLine();
        if (line == null) return 0;
        string[] parts = line.Trim().Split(' ');
        if (parts.Length != 4) return 2;
        int x = int.Parse(parts[0], CultureInfo.InvariantCulture);
        int y = int.Parse(parts[1], CultureInfo.InvariantCulture);
        int width = int.Parse(parts[2], CultureInfo.InvariantCulture);
        int height = int.Parse(parts[3], CultureInfo.InvariantCulture);
        Place(found, x, y, width, height, front);
        if (front)
        {
            for (int attempt = 0; attempt < 3 && GetForegroundWindow() != found; attempt++)
            {
                SetForegroundWindow(found);
                Thread.Sleep(50);
            }
        }
        GetWindowPlacement(found, ref placement);
        output.WriteLine(string.Format(CultureInfo.InvariantCulture, "{{\"done\":true,\"front\":{0},\"minimized\":{1},\"x\":{2},\"y\":{3},\"width\":{4},\"height\":{5}}}", GetForegroundWindow() == found ? "true" : "false", IsIconic(found) ? "true" : "false", placement.Normal.Left, placement.Normal.Top, placement.Normal.Right - placement.Normal.Left, placement.Normal.Bottom - placement.Normal.Top));
        output.Flush();
        return 0;
    }

    static string Plain(string folder)
    {
        string trimmed = folder.Replace('/', '\\');
        while (trimmed.Length > 3 && trimmed.EndsWith("\\")) trimmed = trimmed.Substring(0, trimmed.Length - 1);
        return trimmed;
    }

    static void Place(IntPtr hwnd, int x, int y, int width, int height, bool front)
    {
        bool minimized = IsIconic(hwnd);
        if (minimized || IsZoomed(hwnd))
        {
            var primary = new MonitorInfo { Size = Marshal.SizeOf(typeof(MonitorInfo)) };
            GetMonitorInfo(MonitorFromPoint(new Point(), 1), ref primary);
            int dx = primary.Work.Left - primary.Monitor.Left;
            int dy = primary.Work.Top - primary.Monitor.Top;
            var placement = new Placement { Length = Marshal.SizeOf(typeof(Placement)) };
            GetWindowPlacement(hwnd, ref placement);
            placement.Flags = 0;
            placement.ShowCmd = front ? (minimized ? ShowRestore : ShowNormal) : (minimized ? ShowMinNoActivate : ShowNoActivate);
            placement.Normal = new Rect { Left = x - dx, Top = y - dy, Right = x - dx + width, Bottom = y - dy + height };
            SetWindowPlacement(hwnd, ref placement);
            if (IsIconic(hwnd)) return;
        }
        else
        {
            SetWindowPos(hwnd, IntPtr.Zero, x, y, width, height, NoZOrder | NoActivate);
        }
        for (int attempt = 0; attempt < 3; attempt++)
        {
            Thread.Sleep(80);
            Rect rect;
            GetWindowRect(hwnd, out rect);
            if (Math.Abs(rect.Left - x) <= 2 && Math.Abs(rect.Top - y) <= 2 && Math.Abs(rect.Right - rect.Left - width) <= 2 && Math.Abs(rect.Bottom - rect.Top - height) <= 2) return;
            SetWindowPos(hwnd, IntPtr.Zero, x, y, width, height, NoZOrder | NoActivate);
        }
    }

    static List<IntPtr> Cabinets()
    {
        var found = new List<IntPtr>();
        EnumWindows((hwnd, data) =>
        {
            var name = new StringBuilder(64);
            GetClassName(hwnd, name, name.Capacity);
            if (name.ToString() == "CabinetWClass") found.Add(hwnd);
            return true;
        }, IntPtr.Zero);
        return found;
    }

    static string TitleOf(IntPtr hwnd)
    {
        var text = new StringBuilder(512);
        GetWindowText(hwnd, text, text.Capacity);
        return text.ToString();
    }

    static bool Titled(string title, string leaf)
    {
        return leaf.Length > 0 && (title == leaf || title.StartsWith(leaf + " - ", StringComparison.Ordinal));
    }

    static List<KeyValuePair<IntPtr, string>> ShellWindows()
    {
        var found = new List<KeyValuePair<IntPtr, string>>();
        try
        {
            dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("Shell.Application"));
            dynamic windows = shell.Windows();
            int count = windows.Count;
            for (int index = 0; index < count; index++)
            {
                try
                {
                    dynamic window = windows.Item(index);
                    if (window == null) continue;
                    IntPtr hwnd = new IntPtr((long)window.HWND);
                    string path = window.Document.Folder.Self.Path;
                    found.Add(new KeyValuePair<IntPtr, string>(hwnd, Plain(path)));
                }
                catch (Exception)
                {
                }
            }
        }
        catch (Exception)
        {
        }
        return found;
    }

    static IntPtr Find(string folder, string leaf, Dictionary<IntPtr, string> titlesBefore, HashSet<IntPtr> shownBefore, out string how)
    {
        var clock = Stopwatch.StartNew();
        long listedAt = -ShellListMs;
        IntPtr old = IntPtr.Zero;
        while (clock.ElapsedMilliseconds < FindMs)
        {
            foreach (IntPtr hwnd in Cabinets())
            {
                string before;
                bool known = titlesBefore.TryGetValue(hwnd, out before);
                if (Titled(TitleOf(hwnd), leaf) && (!known || !Titled(before, leaf)))
                {
                    how = known ? "title-tab" : "title";
                    return hwnd;
                }
            }
            if (clock.ElapsedMilliseconds - listedAt >= ShellListMs)
            {
                listedAt = clock.ElapsedMilliseconds;
                foreach (var item in ShellWindows())
                {
                    if (!string.Equals(item.Value, folder, StringComparison.OrdinalIgnoreCase) || !IsWindow(item.Key)) continue;
                    if (!shownBefore.Contains(item.Key))
                    {
                        how = "path";
                        return item.Key;
                    }
                    old = item.Key;
                }
            }
            if (old != IntPtr.Zero && clock.ElapsedMilliseconds >= OldWindowMs)
            {
                how = "open-before";
                return old;
            }
            if (clock.ElapsedMilliseconds >= NewWindowMs)
            {
                foreach (IntPtr hwnd in Cabinets())
                {
                    if (!titlesBefore.ContainsKey(hwnd) && IsWindow(hwnd))
                    {
                        how = "new";
                        return hwnd;
                    }
                }
            }
            Thread.Sleep(50);
        }
        how = "";
        return IntPtr.Zero;
    }
}
