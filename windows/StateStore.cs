using System;
using System.Runtime.InteropServices;
using System.Text;

internal sealed class StateStore : IDisposable
{
    private IntPtr database;
    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Cdecl)] private static extern int sqlite3_open16([MarshalAs(UnmanagedType.LPWStr)] string filename, out IntPtr database);
    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Cdecl)] private static extern int sqlite3_close(IntPtr database);
    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Cdecl)] private static extern int sqlite3_busy_timeout(IntPtr database, int ms);
    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Cdecl)] private static extern int sqlite3_prepare16_v2(IntPtr db, [MarshalAs(UnmanagedType.LPWStr)] string sql, int bytes, out IntPtr statement, IntPtr tail);
    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Cdecl)] private static extern int sqlite3_step(IntPtr statement);
    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Cdecl)] private static extern int sqlite3_finalize(IntPtr statement);
    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Cdecl)] private static extern int sqlite3_bind_text16(IntPtr statement, int parameter, [MarshalAs(UnmanagedType.LPWStr)] string data, int bytes, IntPtr release);
    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Cdecl)] private static extern IntPtr sqlite3_column_text16(IntPtr statement, int column);
    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Cdecl)] private static extern IntPtr sqlite3_errmsg16(IntPtr database);

    public StateStore(string filename)
    {
        try
        {
            Check(sqlite3_open16(filename, out database), 0);
            Check(sqlite3_busy_timeout(database, 750), 0);
            Execute("PRAGMA max_page_count=25600");
            Execute("CREATE TABLE IF NOT EXISTS app_state (id INTEGER PRIMARY KEY CHECK (id=1), body TEXT NOT NULL)");
        }
        catch { Dispose(); throw; }
    }

    private void Check(int result, int expected)
    {
        if (result != expected) throw new InvalidOperationException(database == IntPtr.Zero ? "SQLite indisponível." : Marshal.PtrToStringUni(sqlite3_errmsg16(database)));
    }

    private void Execute(string sql, string value = null)
    {
        IntPtr statement;
        Check(sqlite3_prepare16_v2(database, sql, -1, out statement, IntPtr.Zero), 0);
        try
        {
            if (value != null) Check(sqlite3_bind_text16(statement, 1, value, Encoding.Unicode.GetByteCount(value), new IntPtr(-1)), 0);
            int result = sqlite3_step(statement);
            if (result == 100) result = sqlite3_step(statement);
            Check(result, 101);
        }
        finally { sqlite3_finalize(statement); }
    }

    public string Load()
    {
        IntPtr statement;
        Check(sqlite3_prepare16_v2(database, "SELECT body FROM app_state WHERE id=1", -1, out statement, IntPtr.Zero), 0);
        try
        {
            int result = sqlite3_step(statement);
            if (result == 101) return null;
            Check(result, 100);
            return Marshal.PtrToStringUni(sqlite3_column_text16(statement, 0));
        }
        finally { sqlite3_finalize(statement); }
    }

    public void Save(string state)
    {
        if (state == null || state.Length > 45000000) throw new ArgumentException("Dados inválidos ou acima do limite local.");
        Execute("INSERT OR REPLACE INTO app_state (id, body) VALUES (1, ?)", state);
    }

    public void Dispose()
    {
        if (database != IntPtr.Zero) sqlite3_close(database);
        database = IntPtr.Zero;
    }
}
