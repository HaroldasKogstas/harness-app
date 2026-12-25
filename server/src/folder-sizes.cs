using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;

[assembly: AssemblyTitle("Harness folder size helper")]
[assembly: AssemblyDescription("Measures folders for the Storage page of the Harness.")]
[assembly: AssemblyProduct("Harness")]
[assembly: AssemblyCompany("Harness")]
[assembly: AssemblyVersion("1.0.0.0")]

static class FolderSizes
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode, Pack = 4)]
    struct FindData
    {
        public uint Attributes;
        public long Created;
        public long Accessed;
        public long Written;
        public uint SizeHigh;
        public uint SizeLow;
        public uint Reserved0;
        public uint Reserved1;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)]
        public string Name;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 14)]
        public string ShortName;
    }

    const int FindExInfoBasic = 1;
    const int FindExSearchNameMatch = 0;
    const int FindFirstExLargeFetch = 2;
    const uint DirectoryAttribute = 0x10;
    const uint ReparsePointAttribute = 0x400;
    const uint IdlePriorityClass = 0x40;
    const uint BackgroundBegin = 0x00100000;

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr FindFirstFileExW(string name, int level, out FindData data, int search, IntPtr filter, int flags);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool FindNextFileW(IntPtr find, out FindData data);

    [DllImport("kernel32.dll")]
    static extern bool FindClose(IntPtr find);

    [DllImport("kernel32.dll")]
    static extern IntPtr GetCurrentProcess();

    [DllImport("kernel32.dll")]
    static extern bool SetPriorityClass(IntPtr process, uint priority);

    static readonly HashSet<string> skips = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    static readonly HashSet<string> folders = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

    static int Main(string[] args)
    {
        if (args.Length > 0 && args[0] == "--watch") return Watch();
        if (args.Length > 0 && args[0] == "--background")
        {
            SetPriorityClass(GetCurrentProcess(), BackgroundBegin);
            SetPriorityClass(GetCurrentProcess(), IdlePriorityClass);
        }
        var starts = new List<string>();
        var input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
        for (string line = input.ReadLine(); line != null; line = input.ReadLine())
        {
            int tab = line.IndexOf('\t');
            if (tab < 0) continue;
            string kind = line.Substring(0, tab);
            string dir = line.Substring(tab + 1);
            if (kind == "skip") skips.Add(dir);
            else if (kind == "folder") folders.Add(dir);
            else if (kind == "walk") starts.Add(dir);
        }
        using (var output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)))
        {
            foreach (string start in starts) Walk(start, output);
        }
        return 0;
    }

    static readonly object gate = new object();
    static HashSet<string> changed = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    static bool dropped;
    static int most = int.MaxValue;

    static int Watch()
    {
        var watchers = new List<FileSystemWatcher>();
        var input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
        var output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
        for (string line = input.ReadLine(); line != null; line = input.ReadLine())
        {
            int tab = line.IndexOf('\t');
            string kind = tab < 0 ? line : line.Substring(0, tab);
            string value = tab < 0 ? "" : line.Substring(tab + 1);
            if (kind == "skip") skips.Add(value);
            else if (kind == "most") most = int.Parse(value);
            else if (kind == "watch") Start(value, watchers);
            else if (kind == "take") Tell(output);
        }
        return 0;
    }

    static void Start(string folder, List<FileSystemWatcher> watchers)
    {
        if (!Directory.Exists(folder)) return;
        try
        {
            var watcher = new FileSystemWatcher(folder);
            watcher.IncludeSubdirectories = true;
            watcher.InternalBufferSize = 65536;
            watcher.NotifyFilter = NotifyFilters.FileName | NotifyFilters.DirectoryName | NotifyFilters.Size | NotifyFilters.LastWrite;
            FileSystemEventHandler note = (sender, change) => Note(folder, change.FullPath, false);
            watcher.Created += (sender, change) => Note(folder, change.FullPath, true);
            watcher.Changed += note;
            watcher.Deleted += note;
            watcher.Renamed += (sender, change) => { Note(folder, change.OldFullPath, false); Note(folder, change.FullPath, true); };
            watcher.Error += (sender, error) =>
            {
                lock (gate) dropped = true;
                if (!Directory.Exists(folder)) watcher.Dispose();
            };
            watcher.EnableRaisingEvents = true;
            watchers.Add(watcher);
        }
        catch (Exception)
        {
            lock (gate) dropped = true;
        }
    }

    static void Note(string folder, string path, bool made)
    {
        string parent = path.Substring(0, Math.Max(path.LastIndexOf('\\'), folder.Length));
        for (string at = path; at.Length > folder.Length; at = at.Substring(0, at.LastIndexOf('\\'))) if (skips.Contains(at)) return;
        lock (gate)
        {
            if (dropped) return;
            changed.Add(parent);
            if (made) changed.Add(path);
            if (changed.Count <= most) return;
            changed.Clear();
            dropped = true;
        }
    }

    static void Tell(StreamWriter output)
    {
        HashSet<string> told;
        bool lost;
        lock (gate)
        {
            told = changed;
            lost = dropped;
            changed = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            dropped = false;
        }
        if (!lost) foreach (string folder in told) if (Directory.Exists(folder)) output.Write(folder + "\n");
        output.Write(lost ? "=dropped\n" : "=done\n");
        output.Flush();
    }

    static void Walk(string start, StreamWriter output)
    {
        var totals = new Dictionary<string, long>();
        var stack = new Stack<KeyValuePair<string, string>>();
        stack.Push(new KeyValuePair<string, string>(start, null));
        var dirs = new List<string>();
        while (stack.Count > 0)
        {
            var next = stack.Pop();
            string dir = next.Key;
            dirs.Clear();
            long size;
            if (!Own(dir, dirs, out size)) continue;
            string into = next.Value == null ? (skips.Contains(dir) ? dir : null) : folders.Contains(dir) ? dir : next.Value;
            if (into == null) output.Write(size + "\t" + dir + "\n");
            else totals[into] = (into == dir ? 0 : totals[into]) + size;
            foreach (string child in dirs) stack.Push(new KeyValuePair<string, string>(child, into));
        }
        foreach (var total in totals) output.Write(total.Value + "\t" + total.Key + "\n");
    }

    static bool Own(string dir, List<string> dirs, out long size)
    {
        size = 0;
        FindData data;
        string pattern = (dir.StartsWith(@"\\") ? @"\\?\UNC\" + dir.Substring(2) : @"\\?\" + dir) + (dir.EndsWith(@"\") ? "*" : @"\*");
        IntPtr find = FindFirstFileExW(pattern, FindExInfoBasic, out data, FindExSearchNameMatch, IntPtr.Zero, FindFirstExLargeFetch);
        if (find == new IntPtr(-1)) return false;
        try
        {
            do
            {
                if ((data.Attributes & ReparsePointAttribute) != 0 || data.Name == "." || data.Name == "..") continue;
                if ((data.Attributes & DirectoryAttribute) != 0) dirs.Add(dir.EndsWith(@"\") ? dir + data.Name : dir + @"\" + data.Name);
                else size += ((long)data.SizeHigh << 32) | data.SizeLow;
            } while (FindNextFileW(find, out data));
        }
        finally
        {
            FindClose(find);
        }
        return true;
    }
}
