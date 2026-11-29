param([string]$ProcessId)
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class WindowsOf {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  delegate bool EnumProc(IntPtr window, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc proc, IntPtr data);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Rect rect);
  public static List<string> Of(uint processId) {
    var found = new List<string>();
    EnumWindows((window, data) => {
      uint owner;
      GetWindowThreadProcessId(window, out owner);
      Rect rect;
      if (owner == processId && IsWindowVisible(window) && GetWindowRect(window, out rect) && rect.Right > rect.Left) found.Add(rect.Left + "," + rect.Top + "," + rect.Right + "," + rect.Bottom);
      return true;
    }, IntPtr.Zero);
    return found;
  }
}
'@
[WindowsOf]::Of([uint32]$ProcessId) -join ';'
