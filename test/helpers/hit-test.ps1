param([string]$Handle, [string]$Points)
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class HitTest { [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr window, uint message, IntPtr wParam, IntPtr lParam); [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context); }'
[void][HitTest]::SetThreadDpiAwarenessContext([IntPtr]::new(-4))
$window = [IntPtr]::new([Int64]$Handle)
$results = foreach ($point in $Points.Split(';')) {
  $x, $y = $point.Split(',') | ForEach-Object { [Int64]$_ }
  [Int64][HitTest]::SendMessage($window, 0x84, [IntPtr]::Zero, [IntPtr]((($y -band 0xFFFF) -shl 16) -bor ($x -band 0xFFFF)))
}
$results -join ','
