using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;

[assembly: AssemblyTitle("Harness Recycle Bin helper")]
[assembly: AssemblyDescription("Moves files to the Recycle Bin and puts them back.")]
[assembly: AssemblyProduct("Harness")]
[assembly: AssemblyCompany("Harness")]
[assembly: AssemblyVersion("1.0.0.0")]

[ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IShellItem
{
    void BindToHandler(IntPtr pbc, [In] ref Guid bhid, [In] ref Guid riid, out IntPtr ppv);
    void GetParent(out IShellItem ppsi);
    void GetDisplayName(uint sigdnName, out IntPtr ppszName);
    void GetAttributes(uint sfgaoMask, out uint psfgaoAttribs);
    void Compare(IShellItem psi, uint hint, out int piOrder);
}

[ComImport, Guid("04b0f1a7-9490-44bc-96e1-4296a31252e2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IFileOperationProgressSink
{
    [PreserveSig] int StartOperations();
    [PreserveSig] int FinishOperations(int hrResult);
    [PreserveSig] int PreRenameItem(uint dwFlags, IShellItem psiItem, [MarshalAs(UnmanagedType.LPWStr)] string pszNewName);
    [PreserveSig] int PostRenameItem(uint dwFlags, IShellItem psiItem, [MarshalAs(UnmanagedType.LPWStr)] string pszNewName, int hrRename, IShellItem psiNewlyCreated);
    [PreserveSig] int PreMoveItem(uint dwFlags, IShellItem psiItem, IShellItem psiDestinationFolder, [MarshalAs(UnmanagedType.LPWStr)] string pszNewName);
    [PreserveSig] int PostMoveItem(uint dwFlags, IShellItem psiItem, IShellItem psiDestinationFolder, [MarshalAs(UnmanagedType.LPWStr)] string pszNewName, int hrMove, IShellItem psiNewlyCreated);
    [PreserveSig] int PreCopyItem(uint dwFlags, IShellItem psiItem, IShellItem psiDestinationFolder, [MarshalAs(UnmanagedType.LPWStr)] string pszNewName);
    [PreserveSig] int PostCopyItem(uint dwFlags, IShellItem psiItem, IShellItem psiDestinationFolder, [MarshalAs(UnmanagedType.LPWStr)] string pszNewName, int hrCopy, IShellItem psiNewlyCreated);
    [PreserveSig] int PreDeleteItem(uint dwFlags, IShellItem psiItem);
    [PreserveSig] int PostDeleteItem(uint dwFlags, IShellItem psiItem, int hrDelete, IShellItem psiNewlyCreated);
    [PreserveSig] int PreNewItem(uint dwFlags, IShellItem psiDestinationFolder, [MarshalAs(UnmanagedType.LPWStr)] string pszNewName);
    [PreserveSig] int PostNewItem(uint dwFlags, IShellItem psiDestinationFolder, [MarshalAs(UnmanagedType.LPWStr)] string pszNewName, [MarshalAs(UnmanagedType.LPWStr)] string pszTemplateName, uint dwFileAttributes, int hrNew, IShellItem psiNewItem);
    [PreserveSig] int UpdateProgress(uint iWorkTotal, uint iWorkSoFar);
    [PreserveSig] int ResetTimer();
    [PreserveSig] int PauseTimer();
    [PreserveSig] int ResumeTimer();
}

[ComImport, Guid("947aab5f-0a5c-4c13-b4d6-4bf7836fc9f8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IFileOperation
{
    uint Advise(IFileOperationProgressSink pfops);
    void Unadvise(uint dwCookie);
    void SetOperationFlags(uint dwOperationFlags);
    void SetProgressMessage([MarshalAs(UnmanagedType.LPWStr)] string pszMessage);
    void SetProgressDialog([MarshalAs(UnmanagedType.IUnknown)] object popd);
    void SetProperties([MarshalAs(UnmanagedType.IUnknown)] object pproparray);
    void SetOwnerWindow(IntPtr hwndOwner);
    void ApplyPropertiesToItem(IShellItem psiItem);
    void ApplyPropertiesToItems([MarshalAs(UnmanagedType.IUnknown)] object punkItems);
    void RenameItem(IShellItem psiItem, [MarshalAs(UnmanagedType.LPWStr)] string pszNewName, IFileOperationProgressSink pfopsItem);
    void RenameItems([MarshalAs(UnmanagedType.IUnknown)] object pUnkItems, [MarshalAs(UnmanagedType.LPWStr)] string pszNewName);
    void MoveItem(IShellItem psiItem, IShellItem psiDestinationFolder, [MarshalAs(UnmanagedType.LPWStr)] string pszNewName, IFileOperationProgressSink pfopsItem);
    void MoveItems([MarshalAs(UnmanagedType.IUnknown)] object punkItems, IShellItem psiDestinationFolder);
    void CopyItem(IShellItem psiItem, IShellItem psiDestinationFolder, [MarshalAs(UnmanagedType.LPWStr)] string pszCopyName, IFileOperationProgressSink pfopsItem);
    void CopyItems([MarshalAs(UnmanagedType.IUnknown)] object punkItems, IShellItem psiDestinationFolder);
    void DeleteItem(IShellItem psiItem, IFileOperationProgressSink pfopsItem);
    void DeleteItems([MarshalAs(UnmanagedType.IUnknown)] object punkItems);
    void NewItem(IShellItem psiDestinationFolder, uint dwFileAttributes, [MarshalAs(UnmanagedType.LPWStr)] string pszName, [MarshalAs(UnmanagedType.LPWStr)] string pszTemplateName, IFileOperationProgressSink pfopsItem);
    [PreserveSig] int PerformOperations();
    [return: MarshalAs(UnmanagedType.Bool)] bool GetAnyOperationsAborted();
}

class Item
{
    public string Path;
    public IShellItem Shell;
    public string Result;
    public string Error;
}

class Sink : IFileOperationProgressSink
{
    readonly Item item;

    public Sink(Item item)
    {
        this.item = item;
    }

    public int PreDeleteItem(uint dwFlags, IShellItem psiItem)
    {
        if ((dwFlags & RecycleBin.TsfDeleteRecycleIfPossible) != 0) return 0;
        item.Result = "stopped";
        return RecycleBin.Stop;
    }

    public int PostDeleteItem(uint dwFlags, IShellItem psiItem, int hrDelete, IShellItem psiNewlyCreated)
    {
        if (item.Result == "stopped") return 0;
        if (hrDelete < 0) RecycleBin.Fail(item, hrDelete);
        else item.Result = psiNewlyCreated != null ? "recycled" : "gone";
        return 0;
    }

    public int StartOperations() { return 0; }
    public int FinishOperations(int hrResult) { return 0; }
    public int PreRenameItem(uint dwFlags, IShellItem psiItem, string pszNewName) { return 0; }
    public int PostRenameItem(uint dwFlags, IShellItem psiItem, string pszNewName, int hrRename, IShellItem psiNewlyCreated) { return 0; }
    public int PreMoveItem(uint dwFlags, IShellItem psiItem, IShellItem psiDestinationFolder, string pszNewName) { return 0; }
    public int PostMoveItem(uint dwFlags, IShellItem psiItem, IShellItem psiDestinationFolder, string pszNewName, int hrMove, IShellItem psiNewlyCreated) { return 0; }
    public int PreCopyItem(uint dwFlags, IShellItem psiItem, IShellItem psiDestinationFolder, string pszNewName) { return 0; }
    public int PostCopyItem(uint dwFlags, IShellItem psiItem, IShellItem psiDestinationFolder, string pszNewName, int hrCopy, IShellItem psiNewlyCreated) { return 0; }
    public int PreNewItem(uint dwFlags, IShellItem psiDestinationFolder, string pszNewName) { return 0; }
    public int PostNewItem(uint dwFlags, IShellItem psiDestinationFolder, string pszNewName, string pszTemplateName, uint dwFileAttributes, int hrNew, IShellItem psiNewItem) { return 0; }
    public int UpdateProgress(uint iWorkTotal, uint iWorkSoFar) { return 0; }
    public int ResetTimer() { return 0; }
    public int PauseTimer() { return 0; }
    public int ResumeTimer() { return 0; }
}

static class RecycleBin
{
    public const uint TsfDeleteRecycleIfPossible = 0x80;
    public const int Stop = unchecked((int)0x80004004);
    const uint FofNoUi = 0x614;
    const uint FofxRecycleOnDelete = 0x80000;
    const int FileNotFound = unchecked((int)0x80070002);
    const int PathNotFound = unchecked((int)0x80070003);
    static readonly Guid FileOperation = new Guid("3ad05575-8857-4850-9277-11b85bdb8e09");

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    static extern int SHCreateItemFromParsingName(string pszPath, IntPtr pbc, [In] ref Guid riid, [MarshalAs(UnmanagedType.Interface)] out IShellItem ppv);

    [STAThread]
    static int Main()
    {
        try
        {
            var items = new List<Item>();
            using (var input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false)))
            {
                string line;
                while ((line = input.ReadLine()) != null)
                {
                    if (line.Length > 0) items.Add(new Item { Path = line });
                }
            }
            var queued = items.FindAll(Prepare);
            if (items.Exists(item => item.Result == "failed")) queued.ForEach(item => item.Result = "skipped");
            else if (queued.Count > 0) Move(queued);
            using (var output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)))
            {
                foreach (var item in items) output.Write(Json(item) + "\n");
            }
            return 0;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error.Message);
            return 1;
        }
    }

    static bool Prepare(Item item)
    {
        if (!IsFullPath(item.Path))
        {
            item.Result = "failed";
            item.Error = "Not a full path";
            return false;
        }
        Guid shellItem = typeof(IShellItem).GUID;
        int hr = SHCreateItemFromParsingName(item.Path, IntPtr.Zero, ref shellItem, out item.Shell);
        if (hr == FileNotFound || hr == PathNotFound) item.Result = "missing";
        else if (hr < 0) Fail(item, hr);
        return hr >= 0;
    }

    static bool IsFullPath(string path)
    {
        if (path.StartsWith(@"\\")) return true;
        if (path.Length < 3 || path[1] != ':' || path[2] != '\\') return false;
        char drive = char.ToUpperInvariant(path[0]);
        return drive >= 'A' && drive <= 'Z';
    }

    static void Move(List<Item> items)
    {
        foreach (var item in items) item.Result = null;
        var operation = (IFileOperation)Activator.CreateInstance(Type.GetTypeFromCLSID(FileOperation));
        operation.SetOperationFlags(FofNoUi | FofxRecycleOnDelete);
        foreach (var item in items) operation.DeleteItem(item.Shell, new Sink(item));
        int hr = operation.PerformOperations();
        if (items.Count > 1 && items.Exists(Unfinished))
        {
            foreach (var item in items.FindAll(Unfinished)) Move(new List<Item> { item });
            return;
        }
        foreach (var item in items)
        {
            if (item.Result == null) Fail(item, hr);
        }
    }

    static bool Unfinished(Item item)
    {
        return item.Result == null || item.Result == "stopped";
    }

    public static void Fail(Item item, int hr)
    {
        item.Result = "failed";
        item.Error = "0x" + hr.ToString("X8") + ": " + new Win32Exception(hr).Message;
    }

    static string Json(Item item)
    {
        var line = new StringBuilder("{\"path\":");
        Quote(line, item.Path);
        line.Append(",\"result\":");
        Quote(line, item.Result);
        if (item.Error != null)
        {
            line.Append(",\"error\":");
            Quote(line, item.Error);
        }
        return line.Append('}').ToString();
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
