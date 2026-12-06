/* Checks SetPriorityClass and SetThreadPriority with many threads running, and measures
 * the cost of repeating SetPriorityClass with the same class (which Trackmania does during play).
 * Run with: wine priocheck.exe */
#include <windows.h>
#include <stdio.h>

#define NUM_WORKERS 64

static HANDLE stop_event;

static DWORD WINAPI worker( void *arg )
{
    WaitForSingleObject( stop_event, INFINITE );
    return 0;
}

static int check_class( DWORD cls, const char *label )
{
    DWORD got;
    if (!SetPriorityClass( GetCurrentProcess(), cls ))
    {
        printf( "%-40s FAILED (err %lu)\n", label, GetLastError() );
        return 1;
    }
    got = GetPriorityClass( GetCurrentProcess() );
    printf( "%-40s %s (0x%lx)\n", label, got == cls ? "ok" : "MISMATCH", got );
    return got != cls;
}

static int check_thread_prio( int prio, const char *label )
{
    int got;
    if (!SetThreadPriority( GetCurrentThread(), prio ))
    {
        printf( "%-40s FAILED (err %lu)\n", label, GetLastError() );
        return 1;
    }
    got = GetThreadPriority( GetCurrentThread() );
    printf( "%-40s %s (%d)\n", label, got == prio ? "ok" : "MISMATCH", got );
    return got != prio;
}

int main( void )
{
    HANDLE workers[NUM_WORKERS];
    LARGE_INTEGER freq, start, end;
    int i, errors = 0;

    stop_event = CreateEventW( NULL, TRUE, FALSE, NULL );
    for (i = 0; i < NUM_WORKERS; i++)
        workers[i] = CreateThread( NULL, 0, worker, NULL, 0, NULL );
    Sleep( 50 );

    errors += check_class( ABOVE_NORMAL_PRIORITY_CLASS, "SetPriorityClass ABOVE_NORMAL" );
    errors += check_class( BELOW_NORMAL_PRIORITY_CLASS, "SetPriorityClass BELOW_NORMAL" );
    errors += check_class( NORMAL_PRIORITY_CLASS, "SetPriorityClass NORMAL" );

    errors += check_thread_prio( THREAD_PRIORITY_ABOVE_NORMAL, "SetThreadPriority ABOVE_NORMAL" );
    errors += check_thread_prio( THREAD_PRIORITY_NORMAL, "SetThreadPriority NORMAL" );

    QueryPerformanceFrequency( &freq );
    QueryPerformanceCounter( &start );
    for (i = 0; i < 1000; i++)
        SetPriorityClass( GetCurrentProcess(), NORMAL_PRIORITY_CLASS );
    QueryPerformanceCounter( &end );
    fprintf( stderr, "no-op SetPriorityClass (%d threads): %.1f us\n",
             NUM_WORKERS, (end.QuadPart - start.QuadPart) * 1e6 / freq.QuadPart / 1000 );

    SetEvent( stop_event );
    WaitForMultipleObjects( NUM_WORKERS, workers, TRUE, 5000 );
    for (i = 0; i < NUM_WORKERS; i++) CloseHandle( workers[i] );
    CloseHandle( stop_event );
    return errors ? 1 : 0;
}
