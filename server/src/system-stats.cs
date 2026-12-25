using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Management;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32;

[assembly: AssemblyTitle("Harness system monitor")]
[assembly: AssemblyDescription("Reads the CPU, memory, GPU, network, and disk numbers of this PC.")]
[assembly: AssemblyProduct("Harness")]
[assembly: AssemblyCompany("Harness")]
[assembly: AssemblyVersion("1.0.0.0")]

static class SystemStats
{
    static int Main(string[] args)
    {
        int interval = 1000;
        bool once = false;
        for (int index = 0; index < args.Length; index++)
        {
            if (args[index] == "--once") once = true;
            else if (args[index] == "--interval" && index + 1 < args.Length) interval = Math.Max(250, int.Parse(args[++index], CultureInfo.InvariantCulture));
        }
        try
        {
            Process.GetCurrentProcess().PriorityClass = ProcessPriorityClass.BelowNormal;
        }
        catch (Exception)
        {
        }
        if (!once) new Thread(WatchInput) { IsBackground = true }.Start();
        var output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
        output.NewLine = "\n";
        var sampler = new Sampler(interval);
        var clock = Stopwatch.StartNew();
        long next = 0;
        if (once)
        {
            sampler.Sample();
            Thread.Sleep(interval);
        }
        while (true)
        {
            output.WriteLine(sampler.Sample());
            output.Flush();
            if (once) return 0;
            next += interval;
            long wait = next - clock.ElapsedMilliseconds;
            if (wait < 0)
            {
                next = clock.ElapsedMilliseconds;
                wait = 0;
            }
            Thread.Sleep((int)wait);
        }
    }

    static void WatchInput()
    {
        try
        {
            var input = Console.OpenStandardInput();
            var buffer = new byte[64];
            while (input.Read(buffer, 0, buffer.Length) > 0)
            {
            }
        }
        catch (Exception)
        {
        }
        Environment.Exit(0);
    }
}

static class Json
{
    public static string Num(double value, int digits)
    {
        if (double.IsNaN(value) || double.IsInfinity(value)) return null;
        return Math.Round(value, digits).ToString(CultureInfo.InvariantCulture);
    }

    public static string Int(long value)
    {
        return value.ToString(CultureInfo.InvariantCulture);
    }

    public static string Str(string value)
    {
        if (value == null) return null;
        var text = new StringBuilder("\"");
        foreach (char each in value)
        {
            if (each == '"') text.Append("\\\"");
            else if (each == '\\') text.Append("\\\\");
            else if (each < 0x20) text.Append("\\u").Append(((int)each).ToString("x4", CultureInfo.InvariantCulture));
            else text.Append(each);
        }
        return text.Append('"').ToString();
    }

    public static string Bool(bool value)
    {
        return value ? "true" : "false";
    }

    public static string Field(string name, string value)
    {
        return value == null ? null : "\"" + name + "\":" + value;
    }

    public static string Obj(params string[] fields)
    {
        var kept = new List<string>();
        foreach (var field in fields) if (field != null) kept.Add(field);
        return "{" + string.Join(",", kept) + "}";
    }

    public static string Arr(IEnumerable<string> items)
    {
        return "[" + string.Join(",", items) + "]";
    }
}

sealed class Pdh
{
    [DllImport("pdh.dll", CharSet = CharSet.Unicode)]
    static extern uint PdhOpenQueryW(string source, IntPtr user, out IntPtr query);

    [DllImport("pdh.dll", CharSet = CharSet.Unicode)]
    static extern uint PdhAddEnglishCounterW(IntPtr query, string path, IntPtr user, out IntPtr counter);

    [DllImport("pdh.dll")]
    static extern uint PdhCollectQueryData(IntPtr query);

    [DllImport("pdh.dll", CharSet = CharSet.Unicode)]
    static extern uint PdhGetFormattedCounterArrayW(IntPtr counter, uint format, ref uint size, out uint count, IntPtr items);

    const uint FormatDouble = 0x200;
    const uint MoreData = 0x800007D2;

    readonly IntPtr query;
    public bool Collected;

    public Pdh()
    {
        if (PdhOpenQueryW(null, IntPtr.Zero, out query) != 0) query = IntPtr.Zero;
    }

    public IntPtr Add(string path)
    {
        IntPtr counter;
        if (query == IntPtr.Zero || PdhAddEnglishCounterW(query, path, IntPtr.Zero, out counter) != 0) return IntPtr.Zero;
        return counter;
    }

    public void Collect()
    {
        Collected = query != IntPtr.Zero && PdhCollectQueryData(query) == 0;
    }

    public List<KeyValuePair<string, double>> Values(IntPtr counter)
    {
        var values = new List<KeyValuePair<string, double>>();
        if (counter == IntPtr.Zero || !Collected) return values;
        uint size = 0;
        uint count;
        uint status = PdhGetFormattedCounterArrayW(counter, FormatDouble, ref size, out count, IntPtr.Zero);
        if (status != MoreData || size == 0) return values;
        IntPtr items = Marshal.AllocHGlobal((int)size);
        try
        {
            if (PdhGetFormattedCounterArrayW(counter, FormatDouble, ref size, out count, items) != 0) return values;
            int stride = IntPtr.Size == 8 ? 24 : 16;
            int valueAt = IntPtr.Size == 8 ? 16 : 8;
            for (int index = 0; index < count; index++)
            {
                IntPtr item = new IntPtr(items.ToInt64() + index * stride);
                uint itemStatus = (uint)Marshal.ReadInt32(item, IntPtr.Size);
                if (itemStatus != 0 && itemStatus != 1) continue;
                string name = Marshal.PtrToStringUni(Marshal.ReadIntPtr(item, 0)) ?? "";
                values.Add(new KeyValuePair<string, double>(name, BitConverter.Int64BitsToDouble(Marshal.ReadInt64(item, valueAt))));
            }
        }
        finally
        {
            Marshal.FreeHGlobal(items);
        }
        return values;
    }

    public double Single(IntPtr counter)
    {
        var values = Values(counter);
        return values.Count == 0 ? double.NaN : values[0].Value;
    }
}

static class Native
{
    [StructLayout(LayoutKind.Sequential)]
    public struct PerformanceInformation
    {
        public uint Size;
        public UIntPtr CommitTotal;
        public UIntPtr CommitLimit;
        public UIntPtr CommitPeak;
        public UIntPtr PhysicalTotal;
        public UIntPtr PhysicalAvailable;
        public UIntPtr SystemCache;
        public UIntPtr KernelTotal;
        public UIntPtr KernelPaged;
        public UIntPtr KernelNonpaged;
        public UIntPtr PageSize;
        public uint HandleCount;
        public uint ProcessCount;
        public uint ThreadCount;
    }

    [DllImport("psapi.dll", EntryPoint = "GetPerformanceInfo")]
    public static extern bool GetPerformanceInfo(out PerformanceInformation info, uint size);

    [DllImport("kernel32.dll")]
    public static extern ulong GetTickCount64();

    [DllImport("kernel32.dll")]
    public static extern bool GetLogicalProcessorInformation(IntPtr buffer, ref uint length);

    [DllImport("ntdll.dll")]
    public static extern int NtQuerySystemInformation(int infoClass, IntPtr buffer, int length, out int returned);

    [DllImport("iphlpapi.dll")]
    public static extern int GetIfTable2(out IntPtr table);

    [DllImport("iphlpapi.dll")]
    public static extern void FreeMibTable(IntPtr table);

    [DllImport("iphlpapi.dll")]
    public static extern int GetIfEntry2(IntPtr row);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern IntPtr CreateFileW(string name, uint access, uint share, IntPtr security, uint creation, uint flags, IntPtr template);

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool DeviceIoControl(IntPtr device, uint code, byte[] input, int inputSize, byte[] output, int outputSize, out int returned, IntPtr overlapped);

    [DllImport("kernel32.dll")]
    public static extern bool CloseHandle(IntPtr handle);

    [StructLayout(LayoutKind.Sequential)]
    public struct OpenAdapter
    {
        public uint LuidLow;
        public int LuidHigh;
        public uint Adapter;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct QueryAdapter
    {
        public uint Adapter;
        public int Type;
        public IntPtr Data;
        public uint DataSize;
    }

    [DllImport("gdi32.dll")]
    public static extern int D3DKMTOpenAdapterFromLuid(ref OpenAdapter open);

    [DllImport("gdi32.dll")]
    public static extern int D3DKMTQueryAdapterInfo(ref QueryAdapter query);

    [StructLayout(LayoutKind.Sequential)]
    public struct ExtendedLimits
    {
        public long PerProcessUserTimeLimit;
        public long PerJobUserTimeLimit;
        public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize;
        public UIntPtr MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass;
        public uint SchedulingClass;
        public ulong ReadOperationCount;
        public ulong WriteOperationCount;
        public ulong OtherOperationCount;
        public ulong ReadTransferCount;
        public ulong WriteTransferCount;
        public ulong OtherTransferCount;
        public UIntPtr ProcessMemoryLimit;
        public UIntPtr JobMemoryLimit;
        public UIntPtr PeakProcessMemoryUsed;
        public UIntPtr PeakJobMemoryUsed;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr CreateJobObjectW(IntPtr attributes, string name);

    [DllImport("kernel32.dll")]
    public static extern bool SetInformationJobObject(IntPtr job, int infoClass, ref ExtendedLimits info, uint size);

    [DllImport("kernel32.dll")]
    public static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

    [DllImport("dxgi.dll")]
    public static extern int CreateDXGIFactory1(ref Guid riid, out IntPtr factory);
}

[ComImport, Guid("770aae78-f26f-4dba-a829-253c83d1b387"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDxgiFactory1
{
    void SetPrivateData();
    void SetPrivateDataInterface();
    void GetPrivateData();
    void GetParent();
    void EnumAdapters();
    void MakeWindowAssociation();
    void GetWindowAssociation();
    void CreateSwapChain();
    void CreateSoftwareAdapter();
    [PreserveSig]
    int EnumAdapters1(uint index, out IDxgiAdapter1 adapter);
}

[ComImport, Guid("29038f61-3839-4626-91fd-086879011a05"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDxgiAdapter1
{
    void SetPrivateData();
    void SetPrivateDataInterface();
    void GetPrivateData();
    void GetParent();
    void EnumOutputs();
    void GetDesc();
    void CheckInterfaceSupport();
    [PreserveSig]
    int GetDesc1(out AdapterDesc1 desc);
}

[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
struct AdapterDesc1
{
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
    public string Description;
    public uint VendorId;
    public uint DeviceId;
    public uint SubSysId;
    public uint Revision;
    public UIntPtr DedicatedVideoMemory;
    public UIntPtr DedicatedSystemMemory;
    public UIntPtr SharedSystemMemory;
    public uint LuidLow;
    public int LuidHigh;
    public uint Flags;
}

sealed class Adapter
{
    public string Luid;
    public string Name;
    public uint Vendor;
    public uint LuidLow;
    public int LuidHigh;
    public double Dedicated;
    public double Shared;
    public uint Kmt;
}

sealed class Nic
{
    public string Name;
    public string Description;
    public string Ipv4;
    public long Luid;
}

sealed class NicSeen
{
    public ulong FirstIn;
    public ulong FirstOut;
    public ulong LastIn;
    public ulong LastOut;
    public long LastAt;
}

sealed class DiskInfo
{
    public string Name;
    public string Kind;
    public string Bus;
}

sealed class ProcSeen
{
    public long Created;
    public long Cpu;
}

sealed class Group
{
    public string Name;
    public int Count;
    public double Value;
}

sealed class NvidiaSmi
{
    readonly Dictionary<string, string[]> rows = new Dictionary<string, string[]>();
    readonly object gate = new object();

    public NvidiaSmi(string path, IntPtr job)
    {
        var start = new ProcessStartInfo(path, "--query-gpu=name,temperature.gpu,fan.speed,power.draw,power.limit,clocks.gr,clocks.mem --format=csv,noheader,nounits -lms 2000")
        {
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true,
        };
        var process = new Process { StartInfo = start };
        process.OutputDataReceived += (sender, line) => Take(line.Data);
        process.ErrorDataReceived += (sender, line) => { };
        process.Start();
        if (job != IntPtr.Zero) Native.AssignProcessToJobObject(job, process.Handle);
        process.BeginOutputReadLine();
        process.BeginErrorReadLine();
    }

    void Take(string line)
    {
        if (line == null) return;
        var parts = line.Split(',');
        if (parts.Length < 7) return;
        for (int index = 0; index < parts.Length; index++) parts[index] = parts[index].Trim();
        lock (gate) rows[parts[0]] = parts;
    }

    public string[] Of(string name)
    {
        lock (gate)
        {
            string[] row;
            return rows.TryGetValue(name, out row) ? row : null;
        }
    }

    public static double Number(string text)
    {
        double value;
        return double.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out value) ? value : double.NaN;
    }
}

sealed class Sampler
{
    readonly int interval;
    readonly int logical = Environment.ProcessorCount;
    readonly Pdh fast = new Pdh();
    readonly Pdh gpuQuery = new Pdh();
    readonly Pdh slow = new Pdh();
    readonly IntPtr cpuEach;
    readonly IntPtr cpuPerformance;
    readonly IntPtr cpuFrequency;
    readonly IntPtr standbyCore;
    readonly IntPtr standbyNormal;
    readonly IntPtr standbyReserve;
    readonly IntPtr modifiedList;
    readonly IntPtr freeList;
    readonly IntPtr pageFile;
    readonly IntPtr diskIdle;
    readonly IntPtr diskRead;
    readonly IntPtr diskWrite;
    readonly IntPtr diskTime;
    readonly IntPtr gpuEngine;
    readonly IntPtr gpuDedicated;
    readonly IntPtr gpuShared;
    readonly IntPtr thermal;
    readonly string cpuName;
    readonly int cores;
    readonly List<Adapter> adapters = new List<Adapter>();
    readonly NvidiaSmi nvidia;
    readonly Dictionary<string, Nic> nics = new Dictionary<string, Nic>(StringComparer.OrdinalIgnoreCase);
    readonly Dictionary<string, NicSeen> nicSeen = new Dictionary<string, NicSeen>(StringComparer.OrdinalIgnoreCase);
    readonly Dictionary<int, DiskInfo> diskInfo = new Dictionary<int, DiskInfo>();
    readonly Dictionary<string, string> volumes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
    readonly Dictionary<long, ProcSeen> procSeen = new Dictionary<long, ProcSeen>();
    readonly Stopwatch clock = Stopwatch.StartNew();
    long procAt = -1;
    string topCpu;
    string topMemory;
    bool monitorRuns;
    string monitorName;
    double cpuTemp = double.NaN;
    string gpuPart;
    int tick;
    Native.PerformanceInformation perf;
    bool perfRead;
    IntPtr procBuffer = IntPtr.Zero;
    int procLength = 1 << 21;
    readonly IntPtr nicRow = Marshal.AllocHGlobal(1352);

    public Sampler(int interval)
    {
        this.interval = interval;
        cpuEach = fast.Add(@"\Processor Information(*)\% Processor Utility");
        cpuPerformance = fast.Add(@"\Processor Information(_Total)\% Processor Performance");
        cpuFrequency = fast.Add(@"\Processor Information(_Total)\Processor Frequency");
        standbyCore = fast.Add(@"\Memory\Standby Cache Core Bytes");
        standbyNormal = fast.Add(@"\Memory\Standby Cache Normal Priority Bytes");
        standbyReserve = fast.Add(@"\Memory\Standby Cache Reserve Bytes");
        modifiedList = fast.Add(@"\Memory\Modified Page List Bytes");
        freeList = fast.Add(@"\Memory\Free & Zero Page List Bytes");
        pageFile = fast.Add(@"\Paging File(_Total)\% Usage");
        diskIdle = fast.Add(@"\PhysicalDisk(*)\% Idle Time");
        diskRead = fast.Add(@"\PhysicalDisk(*)\Disk Read Bytes/sec");
        diskWrite = fast.Add(@"\PhysicalDisk(*)\Disk Write Bytes/sec");
        diskTime = fast.Add(@"\PhysicalDisk(*)\Avg. Disk sec/Transfer");
        gpuEngine = gpuQuery.Add(@"\GPU Engine(*)\Utilization Percentage");
        gpuDedicated = gpuQuery.Add(@"\GPU Adapter Memory(*)\Dedicated Usage");
        gpuShared = gpuQuery.Add(@"\GPU Adapter Memory(*)\Shared Usage");
        thermal = slow.Add(@"\Thermal Zone Information(*)\Temperature");
        cpuName = Read(ReadCpuName);
        cores = CountCores();
        Run(ReadAdapters);
        nvidia = Read(StartNvidia);
    }

    static T Read<T>(Func<T> read) where T : class
    {
        try
        {
            return read();
        }
        catch (Exception)
        {
            return null;
        }
    }

    static void Run(Action read)
    {
        try
        {
            read();
        }
        catch (Exception)
        {
        }
    }

    static string Part(Func<string> read)
    {
        try
        {
            return read();
        }
        catch (Exception)
        {
            return null;
        }
    }

    static string ReadCpuName()
    {
        using (var key = Registry.LocalMachine.OpenSubKey(@"HARDWARE\DESCRIPTION\System\CentralProcessor\0"))
        {
            var name = key == null ? null : key.GetValue("ProcessorNameString") as string;
            return name == null ? null : name.Trim();
        }
    }

    static int CountCores()
    {
        try
        {
            uint length = 0;
            Native.GetLogicalProcessorInformation(IntPtr.Zero, ref length);
            if (length == 0) return 0;
            IntPtr buffer = Marshal.AllocHGlobal((int)length);
            try
            {
                if (!Native.GetLogicalProcessorInformation(buffer, ref length)) return 0;
                int stride = IntPtr.Size == 8 ? 32 : 24;
                int count = 0;
                for (int offset = 0; offset + stride <= length; offset += stride) if (Marshal.ReadInt32(buffer, offset + IntPtr.Size) == 0) count++;
                return count;
            }
            finally
            {
                Marshal.FreeHGlobal(buffer);
            }
        }
        catch (Exception)
        {
            return 0;
        }
    }

    void ReadAdapters()
    {
        var id = typeof(IDxgiFactory1).GUID;
        IntPtr pointer;
        if (Native.CreateDXGIFactory1(ref id, out pointer) != 0) return;
        var factory = (IDxgiFactory1)Marshal.GetObjectForIUnknown(pointer);
        Marshal.Release(pointer);
        try
        {
            for (uint index = 0; index < 16; index++)
            {
                IDxgiAdapter1 adapter;
                if (factory.EnumAdapters1(index, out adapter) != 0) break;
                try
                {
                    AdapterDesc1 desc;
                    if (adapter.GetDesc1(out desc) != 0 || (desc.Flags & 2) != 0) continue;
                    var luid = string.Format(CultureInfo.InvariantCulture, "luid_0x{0:x8}_0x{1:x8}", desc.LuidHigh, desc.LuidLow);
                    if (adapters.Exists(each => each.Luid == luid)) continue;
                    var open = new Native.OpenAdapter { LuidLow = desc.LuidLow, LuidHigh = desc.LuidHigh };
                    uint kmt = Native.D3DKMTOpenAdapterFromLuid(ref open) == 0 ? open.Adapter : 0;
                    adapters.Add(new Adapter
                    {
                        Luid = luid,
                        Name = desc.Description.Trim(),
                        Vendor = desc.VendorId,
                        LuidLow = desc.LuidLow,
                        LuidHigh = desc.LuidHigh,
                        Dedicated = (double)desc.DedicatedVideoMemory.ToUInt64(),
                        Shared = (double)desc.SharedSystemMemory.ToUInt64(),
                        Kmt = kmt,
                    });
                }
                finally
                {
                    Marshal.ReleaseComObject(adapter);
                }
            }
        }
        finally
        {
            Marshal.ReleaseComObject(factory);
        }
        adapters.Sort((a, b) => b.Dedicated.CompareTo(a.Dedicated));
    }

    NvidiaSmi StartNvidia()
    {
        if (!adapters.Exists(each => each.Vendor == 0x10de)) return null;
        var path = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "nvidia-smi.exe");
        if (!File.Exists(path)) return null;
        IntPtr job = Native.CreateJobObjectW(IntPtr.Zero, null);
        if (job != IntPtr.Zero)
        {
            var limits = new Native.ExtendedLimits { LimitFlags = 0x2000 };
            if (!Native.SetInformationJobObject(job, 9, ref limits, (uint)Marshal.SizeOf(typeof(Native.ExtendedLimits)))) return null;
        }
        else return null;
        return new NvidiaSmi(path, job);
    }

    public string Sample()
    {
        long now = clock.ElapsedMilliseconds;
        fast.Collect();
        perfRead = Native.GetPerformanceInfo(out perf, (uint)Marshal.SizeOf(typeof(Native.PerformanceInformation)));
        if (gpuEngine != IntPtr.Zero && (tick % GpuEvery() == 0 || gpuPart == null))
        {
            gpuQuery.Collect();
            gpuPart = Part(Gpus);
        }
        if (now - procAt >= 5000 || procAt < 0) Run(() => Processes(now));
        if (tick % Math.Max(1, 5000 / interval) == 0) Run(ReadTemps);
        if (tick % Math.Max(1, 30000 / interval) == 0)
        {
            Run(ReadNics);
            Run(ReadVolumes);
        }
        tick++;
        long time = (long)(DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
        return Json.Obj(
            Json.Field("t", Json.Int(time)),
            Json.Field("interval", Json.Int(interval)),
            Json.Field("cpu", Part(Cpu)),
            Json.Field("memory", Part(Memory)),
            Json.Field("gpus", gpuPart),
            Json.Field("networks", Part(Networks)),
            Json.Field("disks", Part(Disks)));
    }

    int GpuEvery()
    {
        return Math.Max(1, 1000 / interval);
    }

    string Cpu()
    {
        var each = new List<KeyValuePair<string, double>>();
        double total = double.NaN;
        foreach (var item in fast.Values(cpuEach))
        {
            if (item.Key == "_Total") total = item.Value;
            else if (!item.Key.EndsWith("_Total", StringComparison.Ordinal)) each.Add(item);
        }
        each.Sort((a, b) => CoreOrder(a.Key).CompareTo(CoreOrder(b.Key)));
        var uses = new List<string>();
        foreach (var item in each) uses.Add(Json.Num(Math.Min(100, Math.Max(0, item.Value)), 1));
        double frequency = fast.Single(cpuFrequency);
        double performance = fast.Single(cpuPerformance);
        var info = perf;
        bool counts = perfRead;
        return Json.Obj(
            Json.Field("name", Json.Str(cpuName)),
            Json.Field("cores", cores > 0 ? Json.Int(cores) : null),
            Json.Field("logical", Json.Int(logical)),
            Json.Field("use", double.IsNaN(total) ? null : Json.Num(Math.Min(100, Math.Max(0, total)), 1)),
            Json.Field("each", uses.Count == 0 || uses.Contains(null) ? null : Json.Arr(uses)),
            Json.Field("ghz", Json.Num(frequency * performance / 100 / 1000, 2)),
            Json.Field("baseGhz", Json.Num(frequency / 1000, 2)),
            Json.Field("processes", counts ? Json.Int(info.ProcessCount) : null),
            Json.Field("threads", counts ? Json.Int(info.ThreadCount) : null),
            Json.Field("handles", counts ? Json.Int(info.HandleCount) : null),
            Json.Field("uptime", Json.Int((long)(Native.GetTickCount64() / 1000))),
            Json.Field("temp", Json.Num(cpuTemp, 1)),
            Json.Field("tempSource", double.IsNaN(cpuTemp) ? null : Json.Str(monitorName ?? "Thermal zone")),
            Json.Field("top", topCpu));
    }

    static long CoreOrder(string name)
    {
        var parts = name.Split(',');
        long group;
        long index;
        if (parts.Length != 2 || !long.TryParse(parts[0], out group) || !long.TryParse(parts[1], out index)) return long.MaxValue;
        return group * 4096 + index;
    }

    string Memory()
    {
        var info = perf;
        if (!perfRead) return null;
        double page = info.PageSize.ToUInt64();
        double total = info.PhysicalTotal.ToUInt64() * page;
        double available = info.PhysicalAvailable.ToUInt64() * page;
        double standby = fast.Single(standbyCore) + fast.Single(standbyNormal) + fast.Single(standbyReserve);
        double modified = fast.Single(modifiedList);
        double free = fast.Single(freeList);
        double limit = info.CommitLimit.ToUInt64() * page;
        return Json.Obj(
            Json.Field("total", Json.Num(total, 0)),
            Json.Field("available", Json.Num(available, 0)),
            Json.Field("used", Json.Num(total - available, 0)),
            Json.Field("committed", Json.Num(info.CommitTotal.ToUInt64() * page, 0)),
            Json.Field("commitLimit", Json.Num(limit, 0)),
            Json.Field("cached", Json.Num(standby + modified, 0)),
            Json.Field("standby", Json.Num(standby, 0)),
            Json.Field("modified", Json.Num(modified, 0)),
            Json.Field("free", Json.Num(free, 0)),
            Json.Field("paged", Json.Num(info.KernelPaged.ToUInt64() * page, 0)),
            Json.Field("nonPaged", Json.Num(info.KernelNonpaged.ToUInt64() * page, 0)),
            Json.Field("pageFileUse", Json.Num(fast.Single(pageFile), 1)),
            Json.Field("pageFileTotal", limit > total ? Json.Num(limit - total, 0) : null),
            Json.Field("top", topMemory));
    }

    static string LuidOf(string instance)
    {
        int at = instance.IndexOf("luid_", StringComparison.OrdinalIgnoreCase);
        if (at < 0 || instance.Length < at + 26) return null;
        return instance.Substring(at, 26).ToLowerInvariant();
    }

    static string EngineName(string type)
    {
        var name = new StringBuilder();
        for (int index = 0; index < type.Length; index++)
        {
            char each = type[index];
            if (index > 0 && char.IsUpper(each) && char.IsLower(type[index - 1])) name.Append(' ');
            name.Append(each == '_' ? ' ' : each);
        }
        return name.ToString();
    }

    string Gpus()
    {
        if (adapters.Count == 0) return null;
        var engines = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
        var types = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var item in gpuQuery.Values(gpuEngine))
        {
            string luid = LuidOf(item.Key);
            int engineAt = item.Key.IndexOf("_eng_", StringComparison.OrdinalIgnoreCase);
            int typeAt = item.Key.IndexOf("_engtype_", StringComparison.OrdinalIgnoreCase);
            if (luid == null || engineAt < 0 || typeAt < 0) continue;
            string engine = luid + item.Key.Substring(engineAt, typeAt - engineAt);
            double sum;
            engines.TryGetValue(engine, out sum);
            engines[engine] = sum + item.Value;
            types[engine] = item.Key.Substring(typeAt + 9);
        }
        var dedicated = new Dictionary<string, double>();
        foreach (var item in gpuQuery.Values(gpuDedicated)) if (LuidOf(item.Key) != null) dedicated[LuidOf(item.Key)] = item.Value;
        var shared = new Dictionary<string, double>();
        foreach (var item in gpuQuery.Values(gpuShared)) if (LuidOf(item.Key) != null) shared[LuidOf(item.Key)] = item.Value;
        var blocks = new List<string>();
        foreach (var adapter in adapters)
        {
            var byType = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
            double use = 0;
            bool any = false;
            foreach (var engine in engines)
            {
                if (!engine.Key.StartsWith(adapter.Luid, StringComparison.OrdinalIgnoreCase)) continue;
                any = true;
                double value = Math.Min(100, engine.Value);
                string type = EngineName(types[engine.Key]);
                double before;
                if (!byType.TryGetValue(type, out before) || value > before) byType[type] = value;
                use = Math.Max(use, value);
            }
            var typeList = new List<string>();
            var typeNames = new List<string>(byType.Keys);
            typeNames.Sort(StringComparer.OrdinalIgnoreCase);
            foreach (var type in typeNames) typeList.Add(Json.Obj(Json.Field("name", Json.Str(type)), Json.Field("use", Json.Num(byType[type], 1))));
            double dedicatedUse;
            double sharedUse;
            bool hasDedicated = dedicated.TryGetValue(adapter.Luid, out dedicatedUse);
            bool hasShared = shared.TryGetValue(adapter.Luid, out sharedUse);
            double temp = double.NaN;
            double fanRpm = double.NaN;
            ReadPerf(adapter, ref temp, ref fanRpm);
            string[] smi = nvidia == null || adapter.Vendor != 0x10de ? null : nvidia.Of(adapter.Name);
            if (smi != null && double.IsNaN(temp)) temp = NvidiaSmi.Number(smi[1]);
            blocks.Add(Json.Obj(
                Json.Field("id", Json.Str(adapter.Luid)),
                Json.Field("name", Json.Str(adapter.Name)),
                Json.Field("use", any ? Json.Num(use, 1) : null),
                Json.Field("engines", any ? Json.Arr(typeList) : null),
                Json.Field("dedicated", hasDedicated ? Json.Num(dedicatedUse, 0) : null),
                Json.Field("dedicatedTotal", adapter.Dedicated > 0 ? Json.Num(adapter.Dedicated, 0) : null),
                Json.Field("shared", hasShared ? Json.Num(sharedUse, 0) : null),
                Json.Field("sharedTotal", adapter.Shared > 0 ? Json.Num(adapter.Shared, 0) : null),
                Json.Field("temp", Json.Num(temp, 1)),
                Json.Field("fanRpm", Json.Num(fanRpm, 0)),
                Json.Field("fan", smi == null ? null : Json.Num(NvidiaSmi.Number(smi[2]), 0)),
                Json.Field("power", smi == null ? null : Json.Num(NvidiaSmi.Number(smi[3]), 1)),
                Json.Field("powerLimit", smi == null ? null : Json.Num(NvidiaSmi.Number(smi[4]), 0)),
                Json.Field("clock", smi == null ? null : Json.Num(NvidiaSmi.Number(smi[5]), 0)),
                Json.Field("memoryClock", smi == null ? null : Json.Num(NvidiaSmi.Number(smi[6]), 0))));
        }
        return Json.Arr(blocks);
    }

    static void ReadPerf(Adapter adapter, ref double temp, ref double fanRpm)
    {
        if (adapter.Kmt == 0) return;
        IntPtr data = Marshal.AllocHGlobal(64);
        try
        {
            for (int offset = 0; offset < 64; offset += 4) Marshal.WriteInt32(data, offset, 0);
            var query = new Native.QueryAdapter { Adapter = adapter.Kmt, Type = 62, Data = data, DataSize = 64 };
            if (Native.D3DKMTQueryAdapterInfo(ref query) != 0) return;
            uint fan = (uint)Marshal.ReadInt32(data, 48);
            uint deci = (uint)Marshal.ReadInt32(data, 56);
            if (deci > 0 && deci < 1500) temp = deci / 10.0;
            if (fan > 0 && fan < 20000) fanRpm = fan;
        }
        finally
        {
            Marshal.FreeHGlobal(data);
        }
    }

    void ReadNics()
    {
        var found = new Dictionary<string, Nic>(StringComparer.OrdinalIgnoreCase);
        foreach (var each in NetworkInterface.GetAllNetworkInterfaces())
        {
            if (each.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
            string ipv4 = null;
            try
            {
                foreach (var address in each.GetIPProperties().UnicastAddresses)
                {
                    if (address.Address.AddressFamily == AddressFamily.InterNetwork)
                    {
                        ipv4 = address.Address.ToString();
                        break;
                    }
                }
            }
            catch (Exception)
            {
            }
            found[each.Id] = new Nic { Name = each.Name, Description = each.Description, Ipv4 = ipv4 };
        }
        IntPtr table;
        if (Native.GetIfTable2(out table) != 0) return;
        try
        {
            int count = Marshal.ReadInt32(table, 0);
            for (int index = 0; index < count; index++)
            {
                long row = table.ToInt64() + 8 + (long)index * 1352;
                var bytes = new byte[16];
                Marshal.Copy(new IntPtr(row + 12), bytes, 0, 16);
                Nic nic;
                if ((Marshal.ReadByte(new IntPtr(row + 1152)) & 2) == 0 && found.TryGetValue(new Guid(bytes).ToString("B"), out nic)) nic.Luid = Marshal.ReadInt64(new IntPtr(row));
            }
        }
        finally
        {
            Native.FreeMibTable(table);
        }
        nics.Clear();
        foreach (var item in found) if (item.Value.Luid != 0) nics[item.Key] = item.Value;
    }

    string Networks()
    {
        if (nics.Count == 0) return null;
        var blocks = new List<string>();
        long now = clock.ElapsedMilliseconds;
        foreach (var entry in nics)
        {
            string id = entry.Key;
            Nic nic = entry.Value;
            long row = nicRow.ToInt64();
            for (int offset = 0; offset < 1352; offset += 8) Marshal.WriteInt64(nicRow, offset, 0);
            Marshal.WriteInt64(nicRow, 0, nic.Luid);
            if (Native.GetIfEntry2(nicRow) != 0) continue;
            byte flags = Marshal.ReadByte(new IntPtr(row + 1152));
            if (Marshal.ReadInt32(new IntPtr(row + 1156)) != 1) continue;
            ulong received = (ulong)Marshal.ReadInt64(new IntPtr(row + 1208));
            ulong sent = (ulong)Marshal.ReadInt64(new IntPtr(row + 1280));
            ulong speed = (ulong)Marshal.ReadInt64(new IntPtr(row + 1200));
            NicSeen seen;
            double receivedRate = double.NaN;
            double sentRate = double.NaN;
            if (!nicSeen.TryGetValue(id, out seen))
            {
                seen = new NicSeen { FirstIn = received, FirstOut = sent };
                nicSeen[id] = seen;
            }
            else if (now > seen.LastAt && received >= seen.LastIn && sent >= seen.LastOut)
            {
                double seconds = (now - seen.LastAt) / 1000.0;
                receivedRate = (received - seen.LastIn) / seconds;
                sentRate = (sent - seen.LastOut) / seconds;
            }
            if (received < seen.FirstIn || sent < seen.FirstOut)
            {
                seen.FirstIn = received;
                seen.FirstOut = sent;
            }
            seen.LastIn = received;
            seen.LastOut = sent;
            seen.LastAt = now;
            blocks.Add(Json.Obj(
                Json.Field("id", Json.Str(id)),
                Json.Field("name", Json.Str(nic.Name)),
                Json.Field("description", Json.Str(nic.Description)),
                Json.Field("hardware", Json.Bool((flags & 1) != 0)),
                Json.Field("received", Json.Num(receivedRate, 0)),
                Json.Field("sent", Json.Num(sentRate, 0)),
                Json.Field("receivedTotal", Json.Num(received - seen.FirstIn, 0)),
                Json.Field("sentTotal", Json.Num(sent - seen.FirstOut, 0)),
                Json.Field("speed", speed > 0 && speed < ulong.MaxValue ? Json.Num(speed, 0) : null),
                Json.Field("ipv4", Json.Str(nic.Ipv4))));
        }
        return Json.Arr(blocks);
    }

    void ReadVolumes()
    {
        var found = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var drive in DriveInfo.GetDrives())
        {
            try
            {
                if (drive.DriveType != DriveType.Fixed || !drive.IsReady) continue;
                string letter = drive.Name.Substring(0, 2).ToUpperInvariant();
                found[letter] = Json.Obj(
                    Json.Field("letter", Json.Str(letter)),
                    Json.Field("label", drive.VolumeLabel.Length == 0 ? null : Json.Str(drive.VolumeLabel)),
                    Json.Field("total", Json.Num(drive.TotalSize, 0)),
                    Json.Field("free", Json.Num(drive.TotalFreeSpace, 0)));
            }
            catch (Exception)
            {
            }
        }
        volumes.Clear();
        foreach (var item in found) volumes[item.Key] = item.Value;
    }

    static DiskInfo ReadDisk(int number)
    {
        var info = new DiskInfo();
        IntPtr device = Native.CreateFileW(@"\\.\PhysicalDrive" + number.ToString(CultureInfo.InvariantCulture), 0, 3, IntPtr.Zero, 3, 0, IntPtr.Zero);
        if (device == new IntPtr(-1)) return info;
        try
        {
            var output = new byte[1024];
            int returned;
            var query = new byte[12];
            if (Native.DeviceIoControl(device, 0x2D1400, query, query.Length, output, output.Length, out returned, IntPtr.Zero) && returned >= 36)
            {
                string vendor = Ascii(output, BitConverter.ToInt32(output, 12), returned);
                string product = Ascii(output, BitConverter.ToInt32(output, 16), returned);
                info.Name = (vendor.Length > 0 && !product.StartsWith(vendor, StringComparison.OrdinalIgnoreCase) && vendor != "NVMe" ? vendor + " " + product : product).Trim();
                if (info.Name.Length == 0) info.Name = null;
                int bus = BitConverter.ToInt32(output, 28);
                info.Bus = bus == 17 ? "NVMe" : bus == 11 ? "SATA" : bus == 7 ? "USB" : bus == 10 ? "SAS" : bus == 3 ? "ATA" : bus == 8 ? "RAID" : bus == 14 || bus == 15 ? "Virtual" : bus == 16 ? "Storage Spaces" : bus == 12 ? "SD" : null;
            }
            BitConverter.GetBytes(7).CopyTo(query, 0);
            Array.Clear(output, 0, output.Length);
            if (Native.DeviceIoControl(device, 0x2D1400, query, query.Length, output, output.Length, out returned, IntPtr.Zero) && returned >= 9) info.Kind = output[8] != 0 ? "hdd" : "ssd";
        }
        finally
        {
            Native.CloseHandle(device);
        }
        return info;
    }

    static string Ascii(byte[] bytes, int offset, int length)
    {
        if (offset <= 0 || offset >= length) return "";
        int end = offset;
        while (end < length && bytes[end] != 0) end++;
        return Encoding.ASCII.GetString(bytes, offset, end - offset).Trim();
    }

    string Disks()
    {
        var idle = fast.Values(diskIdle);
        if (idle.Count == 0) return null;
        var read = ToMap(fast.Values(diskRead));
        var write = ToMap(fast.Values(diskWrite));
        var time = ToMap(fast.Values(diskTime));
        var blocks = new List<KeyValuePair<int, string>>();
        foreach (var item in idle)
        {
            if (item.Key == "_Total") continue;
            var parts = item.Key.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
            int number;
            if (parts.Length == 0 || !int.TryParse(parts[0], NumberStyles.Integer, CultureInfo.InvariantCulture, out number)) continue;
            DiskInfo info;
            if (!diskInfo.TryGetValue(number, out info))
            {
                info = Read(() => ReadDisk(number)) ?? new DiskInfo();
                diskInfo[number] = info;
            }
            var letters = new List<string>();
            for (int index = 1; index < parts.Length; index++)
            {
                string volume;
                string letter = parts[index].ToUpperInvariant();
                letters.Add(volumes.TryGetValue(letter, out volume) ? volume : Json.Obj(Json.Field("letter", Json.Str(letter))));
            }
            double readRate;
            double writeRate;
            double seconds;
            blocks.Add(new KeyValuePair<int, string>(number, Json.Obj(
                Json.Field("id", Json.Str(number.ToString(CultureInfo.InvariantCulture))),
                Json.Field("name", Json.Str(info.Name)),
                Json.Field("kind", Json.Str(info.Kind)),
                Json.Field("bus", Json.Str(info.Bus)),
                Json.Field("active", Json.Num(Math.Min(100, Math.Max(0, 100 - item.Value)), 1)),
                Json.Field("read", read.TryGetValue(item.Key, out readRate) ? Json.Num(readRate, 0) : null),
                Json.Field("write", write.TryGetValue(item.Key, out writeRate) ? Json.Num(writeRate, 0) : null),
                Json.Field("response", time.TryGetValue(item.Key, out seconds) ? Json.Num(seconds * 1000, 2) : null),
                Json.Field("volumes", Json.Arr(letters)))));
        }
        blocks.Sort((a, b) => a.Key.CompareTo(b.Key));
        var list = new List<string>();
        foreach (var block in blocks) list.Add(block.Value);
        return Json.Arr(list);
    }

    static Dictionary<string, double> ToMap(List<KeyValuePair<string, double>> values)
    {
        var map = new Dictionary<string, double>();
        foreach (var item in values) map[item.Key] = item.Value;
        return map;
    }

    void Processes(long now)
    {
        if (IntPtr.Size != 8) return;
        while (true)
        {
            if (procBuffer == IntPtr.Zero) procBuffer = Marshal.AllocHGlobal(procLength);
            int returned;
            int status = Native.NtQuerySystemInformation(5, procBuffer, procLength, out returned);
            if (status == 0) break;
            Marshal.FreeHGlobal(procBuffer);
            procBuffer = IntPtr.Zero;
            if (status != unchecked((int)0xC0000004) || procLength > (1 << 28)) return;
            procLength = Math.Max(procLength * 2, returned + (1 << 18));
        }
        IntPtr buffer = procBuffer;
        double elapsed = procAt < 0 ? 0 : (now - procAt) * 10000.0 * logical;
        var cpu = new Dictionary<string, Group>(StringComparer.OrdinalIgnoreCase);
        var memory = new Dictionary<string, Group>(StringComparer.OrdinalIgnoreCase);
        var alive = new HashSet<long>();
        bool monitor = false;
        string monitorFound = null;
        long offset = 0;
        while (true)
        {
            IntPtr entry = new IntPtr(buffer.ToInt64() + offset);
            long pid = Marshal.ReadIntPtr(entry, 80).ToInt64();
            if (pid != 0)
            {
                int nameLength = (ushort)Marshal.ReadInt16(entry, 56);
                IntPtr nameText = Marshal.ReadIntPtr(entry, 64);
                string name = nameText == IntPtr.Zero || nameLength == 0 ? (pid == 4 ? "System" : "?") : Marshal.PtrToStringUni(nameText, nameLength / 2);
                long created = Marshal.ReadInt64(entry, 32);
                long time = Marshal.ReadInt64(entry, 40) + Marshal.ReadInt64(entry, 48);
                long privateSet = Marshal.ReadInt64(entry, 8);
                alive.Add(pid);
                ProcSeen seen;
                double use = 0;
                if (procSeen.TryGetValue(pid, out seen) && seen.Created == created && elapsed > 0) use = Math.Max(0, (time - seen.Cpu) / elapsed * 100);
                if (seen == null || seen.Created != created) procSeen[pid] = new ProcSeen { Created = created, Cpu = time };
                else seen.Cpu = time;
                Add(cpu, name, use);
                Add(memory, name, privateSet);
                if (name.StartsWith("LibreHardwareMonitor", StringComparison.OrdinalIgnoreCase))
                {
                    monitor = true;
                    monitorFound = "LibreHardwareMonitor";
                }
                else if (name.StartsWith("OpenHardwareMonitor", StringComparison.OrdinalIgnoreCase) && monitorFound == null)
                {
                    monitor = true;
                    monitorFound = "OpenHardwareMonitor";
                }
            }
            int next = Marshal.ReadInt32(entry, 0);
            if (next == 0) break;
            offset += next;
        }
        var gone = new List<long>();
        foreach (var pid in procSeen.Keys) if (!alive.Contains(pid)) gone.Add(pid);
        foreach (var pid in gone) procSeen.Remove(pid);
        if (elapsed > 0) topCpu = Top(cpu, 1);
        topMemory = Top(memory, 0);
        monitorRuns = monitor;
        monitorName = monitorFound;
        procAt = now;
    }

    static void Add(Dictionary<string, Group> groups, string name, double value)
    {
        Group group;
        if (!groups.TryGetValue(name, out group))
        {
            group = new Group { Name = name };
            groups[name] = group;
        }
        group.Count++;
        group.Value += value;
    }

    static string Top(Dictionary<string, Group> groups, int digits)
    {
        var list = new List<Group>(groups.Values);
        list.Sort((a, b) => b.Value.CompareTo(a.Value));
        var items = new List<string>();
        for (int index = 0; index < list.Count && index < 5; index++)
        {
            items.Add(Json.Obj(Json.Field("name", Json.Str(list[index].Name)), Json.Field("count", Json.Int(list[index].Count)), Json.Field("value", Json.Num(list[index].Value, digits))));
        }
        return Json.Arr(items);
    }

    void ReadTemps()
    {
        double found = double.NaN;
        if (monitorRuns) found = ReadMonitor(monitorName);
        if (double.IsNaN(found))
        {
            slow.Collect();
            foreach (var item in slow.Values(thermal))
            {
                double celsius = item.Value - 273.15;
                if (celsius > 5 && celsius < 120 && (double.IsNaN(found) || celsius > found)) found = celsius;
            }
            if (!double.IsNaN(found)) monitorName = null;
        }
        cpuTemp = found;
    }

    static double ReadMonitor(string name)
    {
        double package = double.NaN;
        double highest = double.NaN;
        try
        {
            using (var searcher = new ManagementObjectSearcher(@"root\" + name, "SELECT Name, Value, Parent FROM Sensor WHERE SensorType = 'Temperature'"))
            {
                foreach (ManagementBaseObject item in searcher.Get())
                {
                    using (item)
                    {
                        string parent = Convert.ToString(item["Parent"], CultureInfo.InvariantCulture) ?? "";
                        if (parent.IndexOf("cpu", StringComparison.OrdinalIgnoreCase) < 0) continue;
                        string sensor = Convert.ToString(item["Name"], CultureInfo.InvariantCulture) ?? "";
                        double value = Convert.ToDouble(item["Value"], CultureInfo.InvariantCulture);
                        if (sensor.IndexOf("Package", StringComparison.OrdinalIgnoreCase) >= 0 || sensor.IndexOf("Tctl", StringComparison.OrdinalIgnoreCase) >= 0) package = value;
                        if (double.IsNaN(highest) || value > highest) highest = value;
                    }
                }
            }
        }
        catch (Exception)
        {
            return double.NaN;
        }
        return double.IsNaN(package) ? highest : package;
    }
}
