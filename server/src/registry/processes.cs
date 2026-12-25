using System;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;

[assembly: AssemblyTitle("Harness process helper")]
[assembly: AssemblyDescription("Finds the processes of the Sessions of the Harness.")]
[assembly: AssemblyProduct("Harness")]
[assembly: AssemblyCompany("Harness")]
[assembly: AssemblyVersion("1.0.0.0")]

static class Processes
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct ProcessEntry
    {
        public uint Size;
        public uint Usage;
        public uint ProcessId;
        public IntPtr DefaultHeapId;
        public uint ModuleId;
        public uint Threads;
        public uint ParentProcessId;
        public int PriorityClassBase;
        public uint Flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)]
        public string ExeFile;
    }

    const uint SnapProcess = 0x2;
    const uint QueryLimitedInformation = 0x1000;

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint processId);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode, EntryPoint = "Process32FirstW")]
    static extern bool Process32First(IntPtr snapshot, ref ProcessEntry entry);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode, EntryPoint = "Process32NextW")]
    static extern bool Process32Next(IntPtr snapshot, ref ProcessEntry entry);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern IntPtr OpenProcess(uint access, bool inherit, uint processId);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool GetProcessTimes(IntPtr process, out long creation, out long exit, out long kernel, out long user);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool CloseHandle(IntPtr handle);

    static int Main()
    {
        IntPtr snapshot = CreateToolhelp32Snapshot(SnapProcess, 0);
        if (snapshot == new IntPtr(-1))
        {
            Console.Error.WriteLine("CreateToolhelp32Snapshot failed with error " + Marshal.GetLastWin32Error());
            return 1;
        }
        try
        {
            using (var output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)))
            {
                var entry = new ProcessEntry();
                entry.Size = (uint)Marshal.SizeOf(typeof(ProcessEntry));
                for (bool more = Process32First(snapshot, ref entry); more; more = Process32Next(snapshot, ref entry))
                {
                    var line = new StringBuilder("{\"pid\":").Append(entry.ProcessId).Append(",\"parent\":").Append(entry.ParentProcessId).Append(",\"name\":");
                    Quote(line, entry.ExeFile);
                    string start = StartOf(entry.ProcessId);
                    line.Append(",\"start\":");
                    if (start == null) line.Append("null");
                    else Quote(line, start);
                    output.Write(line.Append("}\n").ToString());
                }
            }
            return 0;
        }
        finally
        {
            CloseHandle(snapshot);
        }
    }

    static string StartOf(uint processId)
    {
        IntPtr process = OpenProcess(QueryLimitedInformation, false, processId);
        if (process == IntPtr.Zero) return null;
        try
        {
            long creation, exit, kernel, user;
            return GetProcessTimes(process, out creation, out exit, out kernel, out user) ? creation.ToString(CultureInfo.InvariantCulture) : null;
        }
        finally
        {
            CloseHandle(process);
        }
    }

    static void Quote(StringBuilder line, string text)
    {
        line.Append('"');
        foreach (char c in text)
        {
            if (c == '"' || c == '\\') line.Append('\\').Append(c);
            else if (c < ' ') line.Append("\\u").Append(((int)c).ToString("x4"));
            else line.Append(c);
        }
        line.Append('"');
    }
}
