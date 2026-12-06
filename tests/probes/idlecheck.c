/* Checks WaitForInputIdle and MsgWaitForMultipleObjectsEx timing in a GUI subsystem process,
 * where Wine creates process->idle_event (unlike CUI console probes).
 * Run with: wine idlecheck.exe */
#include <windows.h>
#include <stdio.h>
#include <string.h>

static int run_child( void )
{
    WNDCLASSW cls = {.lpfnWndProc = DefWindowProcW, .lpszClassName = L"idlecheck"};
    LARGE_INTEGER freq, start, end;
    HWND hwnd;
    MSG msg;
    int i;

    RegisterClassW( &cls );
    hwnd = CreateWindowW( L"idlecheck", L"", 0, 0, 0, 0, 0, HWND_MESSAGE, NULL, NULL, NULL );
    while (PeekMessageW( &msg, NULL, 0, 0, PM_REMOVE )) DispatchMessageW( &msg );

    /* First wait signals idle_event for the parent's WaitForInputIdle. */
    MsgWaitForMultipleObjectsEx( 0, NULL, 0, QS_ALLINPUT, 0 );

    QueryPerformanceFrequency( &freq );
    QueryPerformanceCounter( &start );
    for (i = 0; i < 20000; i++)
        MsgWaitForMultipleObjectsEx( 0, NULL, 0, 0x1cff, 0 );
    QueryPerformanceCounter( &end );
    fprintf( stderr, "one GUI look takes %.0f ns\n",
             (end.QuadPart - start.QuadPart) * 1e9 / freq.QuadPart / 20000 );

    DestroyWindow( hwnd );
    return 0;
}

int WINAPI WinMain( HINSTANCE inst, HINSTANCE prev, LPSTR cmdline, int show )
{
    wchar_t exe[MAX_PATH], cmd[MAX_PATH + 16];
    STARTUPINFOW si = {.cb = sizeof(si)};
    PROCESS_INFORMATION pi = {0};
    DWORD wait_ret, exit_code = 1;

    if (strstr( cmdline, "--child" )) return run_child();

    GetModuleFileNameW( NULL, exe, MAX_PATH );
    swprintf( cmd, MAX_PATH + 16, L"\"%ls\" --child", exe );
    if (!CreateProcessW( NULL, cmd, NULL, NULL, TRUE, 0, NULL, NULL, &si, &pi ))
    {
        fprintf( stderr, "CreateProcess failed: %lu\n", GetLastError() );
        return 1;
    }

    wait_ret = WaitForInputIdle( pi.hProcess, 5000 );
    printf( "WaitForInputIdle: %s\n", wait_ret == 0 ? "ok" : "FAILED" );
    WaitForSingleObject( pi.hProcess, 15000 );
    GetExitCodeProcess( pi.hProcess, &exit_code );
    CloseHandle( pi.hThread );
    CloseHandle( pi.hProcess );
    return (wait_ret == 0 && exit_code == 0) ? 0 : 1;
}
