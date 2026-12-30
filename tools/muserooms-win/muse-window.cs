// Windows PowerShell Add-Type bridge for window operations absent from UI Automation.
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public sealed class MuseWindow {
    [StructLayout(LayoutKind.Sequential)]
    public struct Rect {
        public int Left, Top, Right, Bottom;
        public override string ToString() {
            return String.Format("{0},{1} {2}x{3}", Left, Top, Right - Left, Bottom - Top);
        }
    }

    [StructLayout(LayoutKind.Sequential)]
    struct Placement {
        public int Size, Flags, Show, MinX, MinY, MaxX, MaxY;
        public Rect Normal;
    }

    delegate bool Callback(IntPtr hwnd, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumWindows(Callback callback, IntPtr data);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr hwnd, out int pid);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out Rect rect);
    [DllImport("user32.dll")] static extern bool GetWindowPlacement(IntPtr hwnd, ref Placement placement);
    [DllImport("user32.dll")] static extern bool SetWindowPlacement(IntPtr hwnd, ref Placement placement);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr hwnd, int index);
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr hwnd, int command);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int w, int h, int flags);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();

    public readonly IntPtr Handle;
    public readonly int Pid;
    readonly bool topmost;
    Placement original;
    bool changed;

    MuseWindow(IntPtr handle, int pid) {
        Handle = handle;
        Pid = pid;
        topmost = (GetWindowLong(handle, -20) & 8) != 0; // WS_EX_TOPMOST
        original.Size = Marshal.SizeOf(typeof(Placement));
        if (!GetWindowPlacement(handle, ref original)) original.Size = 0;
    }

    public static List<MuseWindow> Visible(int[] ids) {
        SetThreadDpiAwarenessContext(new IntPtr(-4)); // Per-monitor v2, physical pixels
        var windows = new List<MuseWindow>();
        EnumWindows(delegate(IntPtr handle, IntPtr unused) {
            int pid;
            GetWindowThreadProcessId(handle, out pid);
            if (Array.IndexOf(ids, pid) >= 0 && IsWindowVisible(handle))
                windows.Add(new MuseWindow(handle, pid));
            return true;
        }, IntPtr.Zero);
        return windows;
    }

    public Rect Bounds() {
        Rect rect;
        GetWindowRect(Handle, out rect);
        return rect;
    }

    bool Owned() {
        int pid;
        GetWindowThreadProcessId(Handle, out pid);
        return pid == Pid && original.Size != 0;
    }

    public void Focus() {
        if (Owned()) SetForegroundWindow(Handle);
    }

    public void Maximize() {
        if (!Owned()) return;
        changed = true;
        ShowWindowAsync(Handle, 3); // SW_MAXIMIZE
    }

    public bool Pin(int left, int top, int width, int height) {
        if (!Owned()) return false;
        changed = true;
        return SetWindowPos(Handle, new IntPtr(-1), left, top, width, height, 0x4000); // HWND_TOPMOST, ASYNCWINDOWPOS
    }

    public void Restore() {
        if (!changed || !Owned()) return;
        SetWindowPos(Handle, new IntPtr(topmost ? -1 : -2), 0, 0, 0, 0, 0x4013);
        SetWindowPlacement(Handle, ref original);
    }
}
