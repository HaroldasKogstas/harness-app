using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.IO.Pipes;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;
using Microsoft.Win32.SafeHandles;

[assembly: AssemblyTitle("Harness Admin helper")]
[assembly: AssemblyDescription("Runs the commands that you approve with administrator rights.")]
[assembly: AssemblyProduct("Harness")]
[assembly: AssemblyCompany("Harness")]
[assembly: AssemblyVersion("1.0.0.0")]

static class AdminHelper
{
    const int NotAllowed = 3;
    const int Version = 2;
    const int LostMs = 60000;
    const int HandoverMs = 600000;
    const int KeptResults = 20;
    const int StreamLimit = 100 * 1024;
    const int DrainMs = 1500;
    const string CommandVariable = "HARNESS_ADMIN_COMMAND";

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct ShellInfo
    {
        public int Size;
        public uint Mask;
        public IntPtr Window;
        public string Verb;
        public string File;
        public string Parameters;
        public string Directory;
        public int Show;
        public IntPtr Instance;
        public IntPtr IdList;
        public string Class;
        public IntPtr ClassKey;
        public uint HotKey;
        public IntPtr Icon;
        public IntPtr Process;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct StartupInfo
    {
        public int Size;
        public string Reserved;
        public string Desktop;
        public string Title;
        public int X;
        public int Y;
        public int Width;
        public int Height;
        public int WidthChars;
        public int HeightChars;
        public int Fill;
        public int Flags;
        public short Show;
        public short ReservedSize;
        public IntPtr ReservedData;
        public IntPtr Input;
        public IntPtr Output;
        public IntPtr Error;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct ProcessInfo
    {
        public IntPtr Process;
        public IntPtr Thread;
        public uint ProcessId;
        public uint ThreadId;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct SecurityAttributes
    {
        public int Size;
        public IntPtr Descriptor;
        public int Inherit;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct JobLimits
    {
        public long ProcessTime;
        public long JobTime;
        public uint Flags;
        public UIntPtr MinimumSet;
        public UIntPtr MaximumSet;
        public uint ActiveProcesses;
        public UIntPtr Affinity;
        public uint Priority;
        public uint Scheduling;
        public ulong Io1;
        public ulong Io2;
        public ulong Io3;
        public ulong Io4;
        public ulong Io5;
        public ulong Io6;
        public UIntPtr ProcessMemory;
        public UIntPtr JobMemory;
        public UIntPtr PeakProcess;
        public UIntPtr PeakJob;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct JobCounts
    {
        public long UserTime;
        public long KernelTime;
        public long PeriodUser;
        public long PeriodKernel;
        public uint PageFaults;
        public uint TotalProcesses;
        public uint ActiveProcesses;
        public uint TerminatedProcesses;
    }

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

    [StructLayout(LayoutKind.Sequential)]
    struct Rect
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    delegate bool WindowCallback(IntPtr window, IntPtr data);

    [DllImport("shell32.dll", SetLastError = true, CharSet = CharSet.Unicode, EntryPoint = "ShellExecuteExW")]
    static extern bool ShellExecuteEx(ref ShellInfo info);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode, EntryPoint = "CreateProcessW")]
    static extern bool CreateProcess(string application, StringBuilder command, IntPtr processAttributes, IntPtr threadAttributes, bool inherit, uint flags, IntPtr environment, string folder, ref StartupInfo startup, out ProcessInfo process);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool CreatePipe(out IntPtr read, out IntPtr write, ref SecurityAttributes attributes, uint size);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool SetHandleInformation(IntPtr handle, uint mask, uint flags);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode, EntryPoint = "CreateFileW")]
    static extern IntPtr CreateFile(string name, uint access, uint share, ref SecurityAttributes attributes, uint creation, uint flags, IntPtr template);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool PeekNamedPipe(IntPtr pipe, IntPtr buffer, uint size, IntPtr read, out uint available, IntPtr left);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool ReadFile(IntPtr file, byte[] buffer, uint size, out uint read, IntPtr overlapped);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern uint ResumeThread(IntPtr thread);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern uint WaitForSingleObject(IntPtr handle, uint ms);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool GetExitCodeProcess(IntPtr process, out uint code);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool TerminateProcess(IntPtr process, uint code);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool CloseHandle(IntPtr handle);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode, EntryPoint = "CreateJobObjectW")]
    static extern IntPtr CreateJobObject(IntPtr attributes, string name);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool SetInformationJobObject(IntPtr job, int kind, ref JobLimits limits, uint size);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool QueryInformationJobObject(IntPtr job, int kind, out JobCounts counts, uint size, IntPtr read);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool TerminateJobObject(IntPtr job, uint code);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern IntPtr OpenProcess(uint access, bool inherit, uint processId);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool GetProcessTimes(IntPtr process, out long creation, out long exit, out long kernel, out long user);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool GetNamedPipeServerProcessId(SafePipeHandle pipe, out uint processId);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint processId);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode, EntryPoint = "Process32FirstW")]
    static extern bool Process32First(IntPtr snapshot, ref ProcessEntry entry);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode, EntryPoint = "Process32NextW")]
    static extern bool Process32Next(IntPtr snapshot, ref ProcessEntry entry);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode, EntryPoint = "QueryFullProcessImageNameW")]
    static extern bool QueryFullProcessImageName(IntPtr process, uint flags, StringBuilder name, ref uint size);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode, EntryPoint = "GetFinalPathNameByHandleW")]
    static extern uint GetFinalPathNameByHandle(IntPtr file, StringBuilder path, uint size, uint flags);

    [DllImport("ntdll.dll")]
    static extern int NtQueryInformationProcess(IntPtr process, int kind, IntPtr info, uint size, out uint needed);

    [DllImport("shell32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern IntPtr CommandLineToArgvW(string line, out int count);

    [DllImport("kernel32.dll")]
    static extern IntPtr LocalFree(IntPtr memory);

    [DllImport("kernel32.dll")]
    static extern uint GetOEMCP();

    [DllImport("user32.dll")]
    static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    static extern bool SetForegroundWindow(IntPtr window);

    [DllImport("user32.dll")]
    static extern bool EnumWindows(WindowCallback callback, IntPtr data);

    [DllImport("user32.dll")]
    static extern bool IsWindow(IntPtr window);

    [DllImport("user32.dll")]
    static extern bool IsWindowVisible(IntPtr window);

    [DllImport("user32.dll")]
    static extern bool IsWindowEnabled(IntPtr window);

    [DllImport("user32.dll")]
    static extern bool IsIconic(IntPtr window);

    [DllImport("user32.dll")]
    static extern bool GetWindowRect(IntPtr window, out Rect rect);

    [DllImport("user32.dll")]
    static extern IntPtr GetWindow(IntPtr window, uint kind);

    [DllImport("user32.dll")]
    static extern IntPtr GetParent(IntPtr window);

    [DllImport("user32.dll")]
    static extern int GetDlgCtrlID(IntPtr window);

    [DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
    static extern int GetWindowLong(IntPtr window, int index);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "GetClassNameW")]
    static extern int GetClassName(IntPtr window, StringBuilder text, int size);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "GetWindowTextW")]
    static extern int GetWindowText(IntPtr window, StringBuilder text, int size);

    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);

    [DllImport("user32.dll", SetLastError = true, EntryPoint = "PostMessageW")]
    static extern bool PostMessage(IntPtr window, uint message, IntPtr first, IntPtr second);

    [DllImport("dwmapi.dll")]
    static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out int value, int size);

    static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
    static readonly object WriteLock = new object();
    static readonly object SpawnLock = new object();
    static readonly object HostLock = new object();
    static readonly Dictionary<string, Running> Commands = new Dictionary<string, Running>();
    static readonly List<Dictionary<string, object>> Results = new List<Dictionary<string, object>>();
    static readonly Dictionary<string, string> Listed = new Dictionary<string, string>();
    static Stream pipe;
    static byte[] key;
    static Host host;
    static long leavesAt;

    sealed class Host
    {
        public IntPtr Process;
        public uint Id;
        public long Start;
    }

    sealed class Running
    {
        public IntPtr Job;
        public Dictionary<string, object> Call;
        public volatile bool Stop;
    }

    [STAThread]
    static int Main(string[] args)
    {
        if (args.Length != 4 || !new[] { "ask", "ask-out", "serve", "serve-out" }.Contains(args[0]))
        {
            Console.Error.WriteLine("Use: admin-helper ask|serve <pipe> <process ID of the Session host> <key file>");
            return 2;
        }
        if (args[0] == "serve") return Serve(args[1], uint.Parse(args[2]), args[3]);
        return args[0] == "serve-out" ? Outside("serve", args, false) : Ask(args);
    }

    static string Quoted(string text)
    {
        return "\"" + text + "\"";
    }

    static string Self()
    {
        return System.Reflection.Assembly.GetExecutingAssembly().Location;
    }

    static int Ask(string[] args)
    {
        if (Environment.GetEnvironmentVariable("HARNESS_DATA_DIR") != null)
        {
            Console.Error.WriteLine("A test instance never asks Windows for administrator rights.");
            return NotAllowed;
        }
        if (args[0] == "ask") return Outside("ask-out", args, true);
        var info = new ShellInfo();
        info.Size = Marshal.SizeOf(typeof(ShellInfo));
        info.Mask = 0x100 | 0x400;
        info.Window = GetForegroundWindow();
        info.Verb = "runas";
        info.File = Self();
        info.Parameters = "serve " + Quoted(args[1]) + " " + args[2] + " " + Quoted(args[3]);
        info.Directory = Environment.SystemDirectory;
        info.Show = 0;
        return ShellExecuteEx(ref info) ? 0 : Marshal.GetLastWin32Error();
    }

    static int Outside(string mode, string[] args, bool wait)
    {
        string line = Quoted(Self()) + " " + mode + " " + Quoted(args[1]) + " " + args[2] + " " + Quoted(args[3]);
        const uint breakaway = 0x01000000;
        foreach (uint flags in new[] { breakaway, 0u })
        {
            var startup = new StartupInfo();
            startup.Size = Marshal.SizeOf(typeof(StartupInfo));
            ProcessInfo process;
            if (!CreateProcess(null, new StringBuilder(line), IntPtr.Zero, IntPtr.Zero, false, flags, IntPtr.Zero, null, ref startup, out process)) continue;
            uint code = 0;
            if (wait)
            {
                WaitForSingleObject(process.Process, 0xFFFFFFFF);
                GetExitCodeProcess(process.Process, out code);
            }
            CloseHandle(process.Thread);
            CloseHandle(process.Process);
            return (int)code;
        }
        return Marshal.GetLastWin32Error();
    }

    static int Serve(string pipeName, uint hostId, string keyFile)
    {
        IntPtr process = OpenProcess(0x00100000 | 0x1000, false, hostId);
        if (process == IntPtr.Zero) return 4;
        key = ReadKey(keyFile);
        if (key == null) return 5;
        Follow(new Host { Process = process, Id = hostId, Start = StartOf(process) });
        DateTime lost = DateTime.UtcNow;
        while ((DateTime.UtcNow - lost).TotalMilliseconds < LostLimit() && File.Exists(keyFile))
        {
            using (NamedPipeClientStream client = Connect(pipeName))
            {
                Host next = client == null ? null : HostOf(client);
                if (next == null)
                {
                    Thread.Sleep(400);
                    continue;
                }
                var reader = new StreamReader(client, new UTF8Encoding(false));
                int version;
                if (Proved(client, reader, out version))
                {
                    Follow(next);
                    lock (WriteLock)
                    {
                        pipe = client;
                        if (version >= 2) foreach (Dictionary<string, object> record in Runs().Concat(Results).Concat(new[] { new Dictionary<string, object> { { "back", true } } }).ToArray()) Answer(record);
                    }
                    try
                    {
                        for (string line = reader.ReadLine(); line != null; line = reader.ReadLine()) Handle(line);
                    }
                    catch (IOException) { }
                    catch (ObjectDisposedException) { }
                    lock (WriteLock) pipe = null;
                    lost = DateTime.UtcNow;
                }
                else
                {
                    if (next != host) CloseHandle(next.Process);
                    Thread.Sleep(400);
                }
            }
        }
        End(6);
        return 6;
    }

    static void Follow(Host next)
    {
        lock (HostLock)
        {
            leavesAt = 0;
            if (next == host) return;
            host = next;
        }
        var watch = new Thread(delegate()
        {
            WaitForSingleObject(next.Process, 0xFFFFFFFF);
            lock (HostLock) if (host != next || leavesAt != 0) return;
            End(0);
        });
        watch.IsBackground = true;
        watch.Start();
    }

    static bool Leaves(out long at)
    {
        lock (HostLock) at = leavesAt;
        return at != 0;
    }

    static int LostLimit()
    {
        long at;
        bool leaves = Leaves(out at);
        int ms, limit = leaves ? HandoverMs : LostMs;
        string named = Environment.GetEnvironmentVariable(leaves ? "HARNESS_TEST_ADMIN_HANDOVER_MS" : "HARNESS_TEST_ADMIN_LOST_MS");
        return Environment.GetEnvironmentVariable("HARNESS_DATA_DIR") != null && int.TryParse(named, out ms) ? Math.Min(ms, limit) : limit;
    }

    static void End(int code)
    {
        lock (Commands)
        {
            foreach (Running running in Commands.Values) TerminateJobObject(running.Job, 1);
            Environment.Exit(code);
        }
    }

    static byte[] ReadKey(string file)
    {
        try
        {
            object text;
            var record = Json.Deserialize<Dictionary<string, object>>(File.ReadAllText(file));
            if (!record.TryGetValue("key", out text) || !Regex.IsMatch((string)text, "^[0-9a-f]{64}$")) return null;
            return Bytes((string)text);
        }
        catch (Exception)
        {
            return null;
        }
    }

    static byte[] Bytes(string hex)
    {
        var bytes = new byte[hex.Length / 2];
        for (int i = 0; i < bytes.Length; i++) bytes[i] = Convert.ToByte(hex.Substring(i * 2, 2), 16);
        return bytes;
    }

    static string Hex(byte[] bytes)
    {
        return BitConverter.ToString(bytes).Replace("-", "").ToLowerInvariant();
    }

    static NamedPipeClientStream Connect(string name)
    {
        var client = new NamedPipeClientStream(".", name, PipeDirection.InOut, PipeOptions.Asynchronous, TokenImpersonationLevel.Anonymous);
        try
        {
            client.Connect(50);
            return client;
        }
        catch (Exception)
        {
            client.Dispose();
            return null;
        }
    }

    static long StartOf(IntPtr process)
    {
        long creation, exit, kernel, user;
        return GetProcessTimes(process, out creation, out exit, out kernel, out user) ? creation : 0;
    }

    static Host HostOf(NamedPipeClientStream client)
    {
        uint server;
        if (!GetNamedPipeServerProcessId(client.SafePipeHandle, out server)) return null;
        IntPtr process = OpenProcess(0x1000, false, server);
        if (process == IntPtr.Zero) return null;
        try
        {
            uint parent = ParentOf(server);
            if (parent == host.Id) return StartOf(process) >= host.Start ? host : null;
            long leaves;
            return Leaves(out leaves) && parent != 0 ? NextHost(process, parent, leaves) : null;
        }
        finally
        {
            CloseHandle(process);
        }
    }

    static Host NextHost(IntPtr process, uint parent, long leaves)
    {
        IntPtr candidate = OpenProcess(0x00100000 | 0x1000, false, parent);
        if (candidate == IntPtr.Zero) return null;
        long start = StartOf(candidate);
        if (start >= leaves && StartOf(process) >= start && RunsPart(candidate, "host") && RunsPart(process, "server")) return new Host { Process = candidate, Id = parent, Start = start };
        CloseHandle(candidate);
        return null;
    }

    static bool RunsPart(IntPtr process, string part)
    {
        Match own = Regex.Match(FinalPath(Self()) ?? "", "^(.+)\\\\builds\\\\[0-9]+\\\\server\\\\[^\\\\]+$", RegexOptions.IgnoreCase);
        string[] line = ArgumentsOf(process);
        if (!own.Success || line.Length != 2) return false;
        string folder = "^" + Regex.Escape(own.Groups[1].Value);
        return Regex.IsMatch(FinalPath(ProgramFileOf(process)) ?? "", folder + "\\\\runtime\\\\node-[^\\\\]+\\\\node\\.exe$", RegexOptions.IgnoreCase)
            && Regex.IsMatch(FinalPath(line[1]) ?? "", folder + "\\\\builds\\\\[0-9]+\\\\" + part + "\\\\main\\.js$", RegexOptions.IgnoreCase);
    }

    static string ProgramFileOf(IntPtr process)
    {
        var name = new StringBuilder(1024);
        uint size = (uint)name.Capacity;
        return QueryFullProcessImageName(process, 0, name, ref size) ? name.ToString() : "";
    }

    static string FinalPath(string file)
    {
        if (!Regex.IsMatch(file, "^[a-z]:\\\\", RegexOptions.IgnoreCase)) return null;
        var attributes = new SecurityAttributes { Size = Marshal.SizeOf(typeof(SecurityAttributes)) };
        IntPtr handle = CreateFile(file, 0, 7, ref attributes, 3, 0, IntPtr.Zero);
        if (handle == new IntPtr(-1)) return null;
        try
        {
            var path = new StringBuilder(1024);
            uint length = GetFinalPathNameByHandle(handle, path, (uint)path.Capacity, 0);
            return length == 0 || length >= path.Capacity ? null : path.ToString().Replace("\\\\?\\", "");
        }
        finally
        {
            CloseHandle(handle);
        }
    }

    static string[] ArgumentsOf(IntPtr process)
    {
        const uint size = 70000;
        IntPtr info = Marshal.AllocHGlobal((int)size);
        try
        {
            uint needed;
            if (NtQueryInformationProcess(process, 60, info, size, out needed) != 0) return new string[0];
            string line = Marshal.PtrToStringUni(Marshal.ReadIntPtr(info, IntPtr.Size), (ushort)Marshal.ReadInt16(info) / 2);
            int count;
            IntPtr list = CommandLineToArgvW(line, out count);
            if (list == IntPtr.Zero) return new string[0];
            var parts = new string[count];
            for (int i = 0; i < count; i++) parts[i] = Marshal.PtrToStringUni(Marshal.ReadIntPtr(list, i * IntPtr.Size));
            LocalFree(list);
            return parts;
        }
        finally
        {
            Marshal.FreeHGlobal(info);
        }
    }

    static uint ParentOf(uint processId)
    {
        IntPtr snapshot = CreateToolhelp32Snapshot(0x2, 0);
        if (snapshot == new IntPtr(-1)) return 0;
        try
        {
            var entry = new ProcessEntry();
            entry.Size = (uint)Marshal.SizeOf(typeof(ProcessEntry));
            for (bool more = Process32First(snapshot, ref entry); more; more = Process32Next(snapshot, ref entry))
            {
                if (entry.ProcessId == processId) return entry.ParentProcessId;
            }
            return 0;
        }
        finally
        {
            CloseHandle(snapshot);
        }
    }

    static string Proof(byte[] key, string side, string first, string second)
    {
        using (var hash = new HMACSHA256(key)) return Hex(hash.ComputeHash(Encoding.UTF8.GetBytes(side + ":" + first + ":" + second)));
    }

    static bool SameText(string a, string b)
    {
        if (a == null || a.Length != b.Length) return false;
        int differs = 0;
        for (int i = 0; i < a.Length; i++) differs |= a[i] ^ b[i];
        return differs == 0;
    }

    static bool Proved(Stream client, StreamReader reader, out int version)
    {
        version = 1;
        try
        {
            var random = new byte[32];
            using (var source = RandomNumberGenerator.Create()) source.GetBytes(random);
            string own = Hex(random);
            WriteLine(client, new Dictionary<string, object> { { "op", "hello" }, { "nonce", own } });
            string line = reader.ReadLine();
            if (line == null) return false;
            var answer = Json.Deserialize<Dictionary<string, object>>(line);
            string other = Text(answer, "nonce");
            if (other.Length != 64 || !SameText(Text(answer, "proof"), Proof(key, "server", own, other))) return false;
            if (answer.ContainsKey("version")) version = int.Parse(Text(answer, "version"));
            WriteLine(client, new Dictionary<string, object> { { "op", "proof" }, { "proof", Proof(key, "helper", other, own) }, { "pid", System.Diagnostics.Process.GetCurrentProcess().Id }, { "admin", IsAdmin() }, { "version", Version } });
            return true;
        }
        catch (Exception)
        {
            return false;
        }
    }

    static Dictionary<string, object>[] Runs()
    {
        lock (Commands) return Commands.Values.Where(running => running.Call.ContainsKey("tag")).Select(running => new Dictionary<string, object> { { "runs", true }, { "id", running.Call["id"] }, { "session", running.Call["session"] }, { "tag", running.Call["tag"] } }).ToArray();
    }

    static void Keep(Dictionary<string, object> call, Dictionary<string, object> result)
    {
        if (!call.ContainsKey("tag")) return;
        result["session"] = call["session"];
        result["tag"] = call["tag"];
        Results.Add(result);
        if (Results.Count > KeptResults) Results.RemoveAt(0);
    }

    static bool IsAdmin()
    {
        using (WindowsIdentity identity = WindowsIdentity.GetCurrent()) return new WindowsPrincipal(identity).IsInRole(WindowsBuiltInRole.Administrator);
    }

    static string Text(Dictionary<string, object> record, string name)
    {
        object value;
        return record.TryGetValue(name, out value) && value != null ? value.ToString() : "";
    }

    static void WriteLine(Stream stream, Dictionary<string, object> record)
    {
        byte[] bytes = new UTF8Encoding(false).GetBytes(Json.Serialize(record) + "\n");
        stream.Write(bytes, 0, bytes.Length);
        stream.Flush();
    }

    static void Answer(Dictionary<string, object> record)
    {
        lock (WriteLock)
        {
            if (pipe == null) return;
            try
            {
                WriteLine(pipe, record);
            }
            catch (IOException) { }
            catch (ObjectDisposedException) { }
        }
    }

    static void Handle(string line)
    {
        Dictionary<string, object> request = Json.Deserialize<Dictionary<string, object>>(line);
        string op = Text(request, "op");
        if (op == "end") End(0);
        if (op == "got")
        {
            string got = Text(request, "id");
            lock (WriteLock) Results.RemoveAll(delegate(Dictionary<string, object> result) { return Text(result, "id") == got; });
            return;
        }
        if (op == "handover")
        {
            string next = Text(request, "key");
            bool good = Regex.IsMatch(next, "^[0-9a-f]{64}$");
            if (good)
            {
                key = Bytes(next);
                lock (HostLock) leavesAt = DateTime.UtcNow.ToFileTimeUtc();
            }
            Answer(new Dictionary<string, object> { { "id", request["id"] }, { "ok", good } });
            return;
        }
        if (op == "stop")
        {
            lock (Commands)
            {
                Running running;
                if (Commands.TryGetValue(Text(request, "session"), out running)) running.Stop = true;
            }
            return;
        }
        var worker = new Thread(delegate()
        {
            Dictionary<string, object> result;
            try
            {
                if (op == "run") result = Run(request, Text(request, "session"), Text(request, "shell"), Text(request, "command"), Text(request, "cwd"), int.Parse(Text(request, "seconds")));
                else if (op == "prompts") result = Limited(delegate { return Prompts(); });
                else if (op == "press") result = Limited(delegate { return Press(Text(request, "prompt"), Text(request, "button")); });
                else result = Failed("The helper does not know " + op + ".");
            }
            catch (Exception error)
            {
                result = Failed(error.Message);
            }
            result["id"] = request["id"];
            lock (WriteLock)
            {
                if (op == "run") Keep(request, result);
                Answer(result);
            }
        });
        worker.IsBackground = true;
        worker.SetApartmentState(ApartmentState.MTA);
        worker.Start();
    }

    static Dictionary<string, object> Failed(string error)
    {
        return new Dictionary<string, object> { { "error", error } };
    }

    static Dictionary<string, object> Limited(Func<Dictionary<string, object>> call)
    {
        Dictionary<string, object> result = null;
        var worker = new Thread(delegate()
        {
            try
            {
                result = call();
            }
            catch (Exception error)
            {
                result = Failed(error.Message);
            }
        });
        worker.IsBackground = true;
        worker.SetApartmentState(ApartmentState.MTA);
        worker.Start();
        return worker.Join(20000) && result != null ? result : Failed("A window on the screen did not answer in 20 seconds.");
    }

    static string CommandLine(string shell, string command)
    {
        string system = Environment.SystemDirectory;
        if (shell == "cmd") return Quoted(Path.Combine(system, "cmd.exe")) + " /d /v:on /s /c \"chcp 65001>nul & " + Quoted(Path.Combine(system, "cmd.exe")) + " /d /s /c \"!" + CommandVariable + "!\"\"";
        string script = command + "\n$global:harnessOk = $?\n";
        return Quoted(Path.Combine(system, "WindowsPowerShell\\v1.0\\powershell.exe")) + " -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command \"$ProgressPreference = 'SilentlyContinue'; [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); $OutputEncoding = [Console]::OutputEncoding; $global:LASTEXITCODE = 0; Invoke-Expression ([Text.Encoding]::Unicode.GetString([Convert]::FromBase64String('" + Convert.ToBase64String(Encoding.Unicode.GetBytes(script)) + "'))) | Out-Default; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; if (-not $harnessOk) { exit 1 }; exit 0\"";
    }

    static string OneLine(string command)
    {
        var lines = new List<string>();
        foreach (string line in command.Split('\n')) if (line.Trim() != "") lines.Add(line.Trim());
        return string.Join(" & ", lines.ToArray());
    }

    static bool LimitJob(IntPtr job, uint flags)
    {
        var limits = new JobLimits { Flags = flags };
        return SetInformationJobObject(job, 9, ref limits, (uint)Marshal.SizeOf(typeof(JobLimits)));
    }

    static uint LeftIn(IntPtr job)
    {
        JobCounts counts;
        return QueryInformationJobObject(job, 1, out counts, (uint)Marshal.SizeOf(typeof(JobCounts)), IntPtr.Zero) ? counts.ActiveProcesses : 0;
    }

    static Dictionary<string, object> Run(Dictionary<string, object> call, string session, string shell, string command, string folder, int seconds)
    {
        if (!Directory.Exists(folder)) return Failed("The folder " + folder + " does not exist for the administrator. A network drive or a subst drive of the user is not there.");
        var running = new Running { Job = CreateJobObject(IntPtr.Zero, null), Call = call };
        if (running.Job == IntPtr.Zero || !LimitJob(running.Job, 0x2000)) return Failed("Windows made no Job object: " + new Win32Exception().Message);
        lock (Commands)
        {
            if (Commands.ContainsKey(session))
            {
                CloseHandle(running.Job);
                return Failed("A command of this Session still runs.");
            }
            Commands[session] = running;
        }
        IntPtr output = IntPtr.Zero, error = IntPtr.Zero;
        var process = new ProcessInfo();
        try
        {
            DateTime start = DateTime.UtcNow;
            string problem = Start(running.Job, CommandLine(shell, command), shell == "cmd" ? OneLine(command) : null, folder, out process, out output, out error);
            if (problem != null) return Failed(problem);
            var first = new Kept();
            var second = new Kept();
            var buffer = new byte[65536];
            bool timedOut = false, ended = false;
            DateTime endedAt = DateTime.MaxValue;
            while (true)
            {
                bool any = Drain(ref output, buffer, first) | Drain(ref error, buffer, second);
                if (!ended && WaitForSingleObject(process.Process, any ? 0u : 15u) == 0)
                {
                    ended = true;
                    endedAt = DateTime.UtcNow;
                }
                if (ended && output == IntPtr.Zero && error == IntPtr.Zero) break;
                if (ended && !any && (DateTime.UtcNow - endedAt).TotalMilliseconds > DrainMs) break;
                if (ended && !any) Thread.Sleep(15);
                if (ended) continue;
                if (!timedOut && (DateTime.UtcNow - start).TotalSeconds >= seconds) timedOut = true;
                if (timedOut || running.Stop) TerminateJobObject(running.Job, 1);
            }
            uint code;
            GetExitCodeProcess(process.Process, out code);
            uint left = LeftIn(running.Job);
            for (int i = 0; i < 50 && left > 0; i++)
            {
                Thread.Sleep(10);
                left = LeftIn(running.Job);
            }
            return new Dictionary<string, object>
            {
                { "code", unchecked((int)code) },
                { "out", first.Text() },
                { "err", second.Text() },
                { "timedOut", timedOut },
                { "stopped", running.Stop && !timedOut },
                { "left", left },
                { "ms", (int)((ended ? endedAt : DateTime.UtcNow) - start).TotalMilliseconds },
            };
        }
        finally
        {
            lock (Commands) Commands.Remove(session);
            LimitJob(running.Job, 0);
            CloseHandle(running.Job);
            foreach (IntPtr handle in new[] { output, error, process.Process, process.Thread }) if (handle != IntPtr.Zero) CloseHandle(handle);
        }
    }

    static string Start(IntPtr job, string line, string variable, string folder, out ProcessInfo process, out IntPtr output, out IntPtr error)
    {
        process = new ProcessInfo();
        output = IntPtr.Zero;
        error = IntPtr.Zero;
        lock (SpawnLock)
        {
            var attributes = new SecurityAttributes { Size = Marshal.SizeOf(typeof(SecurityAttributes)), Inherit = 1 };
            IntPtr outputEnd, errorEnd;
            if (!CreatePipe(out output, out outputEnd, ref attributes, 0)) return new Win32Exception().Message;
            if (!CreatePipe(out error, out errorEnd, ref attributes, 0))
            {
                CloseHandle(outputEnd);
                return new Win32Exception().Message;
            }
            SetHandleInformation(output, 1, 0);
            SetHandleInformation(error, 1, 0);
            IntPtr input = CreateFile("NUL", 0x80000000, 3, ref attributes, 3, 0, IntPtr.Zero);
            var startup = new StartupInfo { Size = Marshal.SizeOf(typeof(StartupInfo)), Flags = 0x100, Input = input, Output = outputEnd, Error = errorEnd };
            const uint suspended = 0x4, noWindow = 0x08000000;
            Environment.SetEnvironmentVariable(CommandVariable, variable);
            bool made = CreateProcess(null, new StringBuilder(line), IntPtr.Zero, IntPtr.Zero, true, suspended | noWindow, IntPtr.Zero, folder, ref startup, out process);
            string problem = made ? null : new Win32Exception().Message;
            Environment.SetEnvironmentVariable(CommandVariable, null);
            CloseHandle(outputEnd);
            CloseHandle(errorEnd);
            CloseHandle(input);
            if (!made) return "The shell did not start: " + problem;
        }
        if (!AssignProcessToJobObject(job, process.Process))
        {
            string problem = new Win32Exception().Message;
            TerminateProcess(process.Process, 1);
            return "Windows did not put the command into its Job object: " + problem;
        }
        ResumeThread(process.Thread);
        return null;
    }

    static bool Drain(ref IntPtr stream, byte[] buffer, Kept kept)
    {
        if (stream == IntPtr.Zero) return false;
        uint available, read;
        if (PeekNamedPipe(stream, IntPtr.Zero, 0, IntPtr.Zero, out available, IntPtr.Zero))
        {
            if (available == 0) return false;
            if (ReadFile(stream, buffer, Math.Min(available, (uint)buffer.Length), out read, IntPtr.Zero))
            {
                kept.Add(buffer, (int)read);
                return true;
            }
        }
        CloseHandle(stream);
        stream = IntPtr.Zero;
        return false;
    }

    sealed class Kept
    {
        const int Half = StreamLimit / 2;
        readonly MemoryStream head = new MemoryStream();
        readonly byte[] ring = new byte[Half];
        long total;

        public void Add(byte[] bytes, int count)
        {
            int first = (int)Math.Min(count, Math.Max(0, Half - total));
            head.Write(bytes, 0, first);
            for (int i = first; i < count; i++) ring[(total + i - Half) % Half] = bytes[i];
            total += count;
        }

        public string Text()
        {
            byte[] start = head.ToArray();
            if (total <= Half) return Decode(start);
            long rest = total - Half;
            var tail = new byte[Math.Min(rest, Half)];
            for (int i = 0; i < tail.Length; i++) tail[i] = ring[(rest - tail.Length + i) % Half];
            if (rest <= Half)
            {
                var whole = new byte[start.Length + tail.Length];
                start.CopyTo(whole, 0);
                tail.CopyTo(whole, start.Length);
                return Decode(whole);
            }
            int end = start.Length;
            int from = 0;
            while (end > 0 && end > start.Length - 4 && (start[end - 1] & 0xC0) == 0x80) end--;
            if (end > 0 && start[end - 1] >= 0xC0) end--;
            else end = start.Length;
            while (from < tail.Length && from < 4 && (tail[from] & 0xC0) == 0x80) from++;
            return Decode(Part(start, 0, end)) + "\n[... " + ((rest - Half) / 1024 + 1) + " KB cut out here ...]\n" + Decode(Part(tail, from, tail.Length));
        }

        static byte[] Part(byte[] bytes, int from, int to)
        {
            var part = new byte[to - from];
            Array.Copy(bytes, from, part, 0, part.Length);
            return part;
        }

        static string Decode(byte[] bytes)
        {
            string text;
            try
            {
                text = new UTF8Encoding(false, true).GetString(bytes);
            }
            catch (DecoderFallbackException)
            {
                text = Encoding.GetEncoding((int)GetOEMCP()).GetString(bytes);
            }
            return text.Replace("\0", "").Replace("\uFEFF", "");
        }
    }

    sealed class Prompt
    {
        public string Program = "";
        public string Title = "";
        public string Body = "";
        public string Held;
        public readonly List<string> Names = new List<string>();
        public readonly List<AutomationElement> Buttons = new List<AutomationElement>();
    }

    static readonly Regex SignIn = new Regex("^(consent|logonui|credentialuibroker|lockapp|smartscreen|securityhealthhost)$", RegexOptions.IgnoreCase);
    static readonly Regex Money = new Regex("\\b(pay(ment|pal)?|pay now|purchase|buy|check ?out|place order|order now|credit card|debit card|card number|cvv|cvc|subscribe|subscription|billing)\\b", RegexOptions.IgnoreCase);
    static readonly Regex Installer = new Regex("setup|install|uninst|^unins|msiexec", RegexOptions.IgnoreCase);

    static string ClassOf(IntPtr window)
    {
        var text = new StringBuilder(256);
        GetClassName(window, text, text.Capacity);
        return text.ToString();
    }

    static string TitleOf(IntPtr window)
    {
        var text = new StringBuilder(512);
        GetWindowText(window, text, text.Capacity);
        return text.ToString();
    }

    static uint OwnerProcess(IntPtr window)
    {
        uint processId;
        GetWindowThreadProcessId(window, out processId);
        return processId;
    }

    static string ProgramOf(uint processId)
    {
        try
        {
            using (var process = System.Diagnostics.Process.GetProcessById((int)processId)) return process.ProcessName;
        }
        catch (Exception)
        {
            return "";
        }
    }

    static bool IsDialog(IntPtr window, string program)
    {
        Rect rect;
        int cloaked;
        if (!IsWindowVisible(window) || IsIconic(window) || !GetWindowRect(window, out rect) || rect.Right - rect.Left < 40 || rect.Bottom - rect.Top < 40) return false;
        if (DwmGetWindowAttribute(window, 14, out cloaked, 4) == 0 && cloaked != 0) return false;
        if (ClassOf(window) == "#32770" || SignIn.IsMatch(program) || Installer.IsMatch(program)) return true;
        int style = GetWindowLong(window, -16);
        if ((GetWindowLong(window, -20) & 0x1) != 0) return true;
        IntPtr owner = GetWindow(window, 4);
        if (owner != IntPtr.Zero && !IsWindowEnabled(owner)) return true;
        return (style & 0x00C00000) == 0x00C00000 && (style & (0x00040000 | 0x00010000)) == 0;
    }

    static Prompt Look(IntPtr window)
    {
        uint processId = OwnerProcess(window);
        if (processId == System.Diagnostics.Process.GetCurrentProcess().Id) return null;
        string program = ProgramOf(processId);
        if (string.Equals(program, "harness", StringComparison.OrdinalIgnoreCase) || !IsDialog(window, program)) return null;
        var prompt = new Prompt { Program = program, Title = TitleOf(window) };
        if (SignIn.IsMatch(program))
        {
            prompt.Held = "it is a security question of Windows";
            return prompt;
        }
        var texts = new List<string>();
        int seen = 0;
        try
        {
            Walk(AutomationElement.FromHandle(window), prompt, texts, ref seen, 0);
        }
        catch (ElementNotAvailableException)
        {
            return null;
        }
        prompt.Body = string.Join("\n", texts.ToArray());
        if (prompt.Body.Length > 2000) prompt.Body = prompt.Body.Substring(0, 2000) + " ...";
        if (prompt.Held == null && Money.IsMatch(prompt.Title + "\n" + prompt.Body + "\n" + string.Join("\n", prompt.Names.ToArray()))) prompt.Held = "it can be a payment";
        return prompt.Held == null && prompt.Names.Count == 0 ? null : prompt;
    }

    static void Walk(AutomationElement parent, Prompt prompt, List<string> texts, ref int seen, int depth)
    {
        for (AutomationElement child = TreeWalker.ControlViewWalker.GetFirstChild(parent); child != null; child = TreeWalker.ControlViewWalker.GetNextSibling(child))
        {
            if (++seen > 500) return;
            AutomationElement.AutomationElementInformation facts = child.Current;
            ControlType type = facts.ControlType;
            if (type == ControlType.TitleBar || type == ControlType.ScrollBar || type == ControlType.MenuBar) continue;
            string name = (facts.Name ?? "").Trim();
            if (facts.IsPassword) prompt.Held = "it asks for a password";
            if (type == ControlType.Button)
            {
                if (name != "" && facts.IsEnabled && !facts.IsOffscreen)
                {
                    prompt.Names.Add(name);
                    prompt.Buttons.Add(child);
                }
                continue;
            }
            if (type == ControlType.Text && name != "" && !texts.Contains(name)) texts.Add(name);
            if (depth < 12) Walk(child, prompt, texts, ref seen, depth + 1);
        }
    }

    static string IdOf(IntPtr window)
    {
        return "w" + window.ToInt64().ToString("x") + "-" + OwnerProcess(window);
    }

    static string FaceOf(Prompt prompt)
    {
        return prompt.Title + "\n" + string.Join("\n", prompt.Names.ToArray());
    }

    static Dictionary<string, object> Prompts()
    {
        var windows = new List<IntPtr>();
        EnumWindows(delegate(IntPtr window, IntPtr data)
        {
            windows.Add(window);
            return true;
        }, IntPtr.Zero);
        var rows = new List<object>();
        lock (Listed)
        {
            Listed.Clear();
            foreach (IntPtr window in windows)
            {
                Prompt prompt = Look(window);
                if (prompt == null) continue;
                string id = IdOf(window);
                if (prompt.Held == null) Listed[id] = FaceOf(prompt);
                rows.Add(new Dictionary<string, object>
                {
                    { "id", prompt.Held == null ? id : null },
                    { "program", prompt.Program },
                    { "title", prompt.Title },
                    { "text", prompt.Held == null ? prompt.Body : "" },
                    { "buttons", prompt.Held == null ? prompt.Names : new List<string>() },
                    { "held", prompt.Held },
                });
                if (rows.Count == 20) break;
            }
        }
        return new Dictionary<string, object> { { "prompts", rows } };
    }

    static Dictionary<string, object> Press(string id, string button)
    {
        string face;
        lock (Listed) if (!Listed.TryGetValue(id, out face)) return Failed("No window has the ID " + id + ". Call screen_prompts, and use an ID of its answer.");
        var window = new IntPtr(Convert.ToInt64(id.Substring(1, id.IndexOf('-') - 1), 16));
        if (!IsWindow(window) || IdOf(window) != id) return Failed("The window closed.");
        Prompt prompt = Look(window);
        if (prompt == null) return Failed("The window closed.");
        if (prompt.Held != null) return Failed("The window is not for you to press: " + prompt.Held + ".");
        if (FaceOf(prompt) != face) return Failed("The window changed. Call screen_prompts again and read it first.");
        int index = prompt.Names.FindIndex(delegate(string name) { return string.Equals(name, button.Trim(), StringComparison.OrdinalIgnoreCase); });
        if (index < 0) return Failed("The window has no button \"" + button + "\". Its buttons: " + string.Join(", ", prompt.Names.ToArray()) + ".");
        IntPtr front = GetForegroundWindow();
        Click(prompt.Buttons[index]);
        bool closed = false;
        for (int i = 0; i < 20 && !closed; i++)
        {
            Thread.Sleep(50);
            closed = !IsWindow(window) || !IsWindowVisible(window);
        }
        if (front != IntPtr.Zero && front != window && GetForegroundWindow() == window) SetForegroundWindow(front);
        return new Dictionary<string, object> { { "pressed", prompt.Names[index] }, { "closed", closed }, { "title", prompt.Title }, { "program", prompt.Program } };
    }

    static void Click(AutomationElement button)
    {
        var window = new IntPtr(button.Current.NativeWindowHandle);
        IntPtr parent = window == IntPtr.Zero ? IntPtr.Zero : GetParent(window);
        string kind = parent == IntPtr.Zero ? "" : ClassOf(window);
        if (kind == "Button" || kind == "TNewButton" || kind == "TButton") PostMessage(parent, 0x0111, new IntPtr(GetDlgCtrlID(window) & 0xFFFF), window);
        else if (kind.StartsWith("WindowsForms", StringComparison.Ordinal)) PostMessage(window, 0x00F5, IntPtr.Zero, IntPtr.Zero);
        else ((InvokePattern)button.GetCurrentPattern(InvokePattern.Pattern)).Invoke();
    }
}
