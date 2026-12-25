using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

[assembly: AssemblyTitle("Harness Explorer helper")]
[assembly: AssemblyDescription("Opens folders in Explorer and copies files for the Harness.")]
[assembly: AssemblyProduct("Harness")]
[assembly: AssemblyCompany("Harness")]
[assembly: AssemblyVersion("1.0.0.0")]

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
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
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
    const int ShownMs = 2000;
    const int SettleMs = 2000;
    const int SteadyMs = 600;
    const int MostFixes = 4;

    [STAThread]
    static int Main(string[] args)
    {
        if (args.Length == 2 && args[0] == "copy") return CopyToClipboard(args[1]);
        if (args.Length != 3)
        {
            Console.Error.WriteLine("Use: explorer-window <folder> <explorer arguments> <front|back>, or explorer-window copy <path>");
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
        var shown = Stopwatch.StartNew();
        while (!IsWindowVisible(found) && IsWindow(found) && shown.ElapsedMilliseconds < ShownMs) Thread.Sleep(20);
        Rect normal = NormalOf(found);
        output.WriteLine(string.Format(CultureInfo.InvariantCulture, "{{\"found\":true,\"how\":\"{0}\",\"width\":{1},\"height\":{2},\"dpi\":{3},\"visible\":{4},\"minimized\":{5},\"ms\":{6}}}", how, normal.Right - normal.Left, normal.Bottom - normal.Top, GetDpiForWindow(found), Flag(IsWindowVisible(found)), Flag(IsIconic(found)), clock.ElapsedMilliseconds));
        output.Flush();
        string line = Console.In.ReadLine();
        if (line == null) return 0;
        string[] parts = line.Trim().Split(' ');
        int x = 0, y = 0, width = 0, height = 0;
        if (parts.Length != 4 || !Whole(parts[0], out x) || !Whole(parts[1], out y) || !Whole(parts[2], out width) || !Whole(parts[3], out height))
        {
            Console.Error.WriteLine("The place line must hold four integers: x y width height.");
            return 3;
        }
        bool minimize = !front && (IsIconic(found) || !IsWindowVisible(found));
        int fixes = Settle(found, x, y, width, height, front, minimize);
        normal = NormalOf(found);
        output.WriteLine(string.Format(CultureInfo.InvariantCulture, "{{\"done\":true,\"ok\":{0},\"front\":{1},\"visible\":{2},\"minimized\":{3},\"fixes\":{4},\"ms\":{5},\"x\":{6},\"y\":{7},\"width\":{8},\"height\":{9}}}", Flag(Right(found, x, y, width, height, front, minimize)), Flag(IsWindowVisible(found) && !IsIconic(found) && GetForegroundWindow() == found), Flag(IsWindowVisible(found)), Flag(IsIconic(found)), fixes, clock.ElapsedMilliseconds, normal.Left, normal.Top, normal.Right - normal.Left, normal.Bottom - normal.Top));
        output.Flush();
        return 0;
    }

    static int CopyToClipboard(string file)
    {
        if (!File.Exists(file) && !Directory.Exists(file)) return 1;
        var data = new System.Windows.Forms.DataObject();
        data.SetFileDropList(new System.Collections.Specialized.StringCollection { file });
        data.SetData("Preferred DropEffect", new MemoryStream(BitConverter.GetBytes(1)));
        try
        {
            System.Windows.Forms.Clipboard.SetDataObject(data, true, 10, 100);
        }
        catch (ExternalException)
        {
            return 1;
        }
        return 0;
    }

    static string Flag(bool value)
    {
        return value ? "true" : "false";
    }

    static bool Whole(string text, out int value)
    {
        return int.TryParse(text, NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out value);
    }

    static Rect WorkOffset()
    {
        var primary = new MonitorInfo { Size = Marshal.SizeOf(typeof(MonitorInfo)) };
        GetMonitorInfo(MonitorFromPoint(new Point(), 1), ref primary);
        return new Rect { Left = primary.Work.Left - primary.Monitor.Left, Top = primary.Work.Top - primary.Monitor.Top };
    }

    static Rect NormalOf(IntPtr hwnd)
    {
        var placement = new Placement { Length = Marshal.SizeOf(typeof(Placement)) };
        GetWindowPlacement(hwnd, ref placement);
        Rect offset = WorkOffset();
        return new Rect { Left = placement.Normal.Left + offset.Left, Top = placement.Normal.Top + offset.Top, Right = placement.Normal.Right + offset.Left, Bottom = placement.Normal.Bottom + offset.Top };
    }

    static bool At(Rect rect, int x, int y, int width, int height)
    {
        return Math.Abs(rect.Left - x) <= 2 && Math.Abs(rect.Top - y) <= 2 && Math.Abs(rect.Right - rect.Left - width) <= 2 && Math.Abs(rect.Bottom - rect.Top - height) <= 2;
    }

    static bool Right(IntPtr hwnd, int x, int y, int width, int height, bool front, bool minimize)
    {
        if (!IsWindow(hwnd) || !IsWindowVisible(hwnd)) return false;
        Rect rect;
        GetWindowRect(hwnd, out rect);
        if (front) return !IsIconic(hwnd) && At(rect, x, y, width, height) && GetForegroundWindow() == hwnd;
        if (IsIconic(hwnd) != minimize || GetForegroundWindow() == hwnd) return false;
        return At(minimize ? NormalOf(hwnd) : rect, x, y, width, height);
    }

    static int Settle(IntPtr hwnd, int x, int y, int width, int height, bool front, bool minimize)
    {
        Place(hwnd, x, y, width, height, front);
        if (front) SetForegroundWindow(hwnd);
        int fixes = 0;
        var clock = Stopwatch.StartNew();
        var steady = Stopwatch.StartNew();
        while (IsWindow(hwnd) && clock.ElapsedMilliseconds < SettleMs && steady.ElapsedMilliseconds < SteadyMs)
        {
            Thread.Sleep(50);
            if (Right(hwnd, x, y, width, height, front, minimize)) continue;
            steady.Restart();
            if (fixes == MostFixes) continue;
            fixes++;
            Place(hwnd, x, y, width, height, front);
            if (front && GetForegroundWindow() != hwnd) SetForegroundWindow(hwnd);
        }
        return fixes;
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
        bool hidden = !IsWindowVisible(hwnd);
        if (minimized || hidden || IsZoomed(hwnd))
        {
            Rect offset = WorkOffset();
            var placement = new Placement { Length = Marshal.SizeOf(typeof(Placement)) };
            GetWindowPlacement(hwnd, ref placement);
            placement.Flags = 0;
            placement.ShowCmd = front ? (minimized ? ShowRestore : ShowNormal) : (minimized || hidden ? ShowMinNoActivate : ShowNoActivate);
            placement.Normal = new Rect { Left = x - offset.Left, Top = y - offset.Top, Right = x - offset.Left + width, Bottom = y - offset.Top + height };
            SetWindowPlacement(hwnd, ref placement);
        }
        else
        {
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
