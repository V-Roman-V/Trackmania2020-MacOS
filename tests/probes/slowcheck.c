/* Checks the slow-call log of Wine 0011: the waits of the main thread it has to name, the ones
 * it has to leave out, wineserver requests and calls that wait for the Mac's main thread, and
 * that GetCursorPos no longer waits for it (Wine 0013). Every line has to say ok. Also prints what a wineserver round trip costs. Run it twice, as
 * a child process gets its thresholds from the Unix environment Wine started with:
 *   TM2020_SLOWCALL_LOG="$PWD/slowcalls.tsv" wine slowcheck.exe
 *   TM2020_SLOWCALL_LOG="$PWD/slowcalls.tsv" TM2020_SLOWCALL_US=0 wine slowcheck.exe */
#include <windows.h>
#include <stdio.h>
#include <string.h>
#include <stdlib.h>

static SRWLOCK lock = SRWLOCK_INIT;
static HANDLE held;

static DWORD WINAPI hold_lock( void *arg )
{
    AcquireSRWLockExclusive( &lock );
    SetEvent( held );
    Sleep( 60 );
    ReleaseSRWLockExclusive( &lock );
    return 0;
}

static DWORD WINAPI sleep_a_while( void *arg )
{
    Sleep( 60 );
    return 0;
}

/* The lines the given thread added, as "kind name", with how long the longest took. */
static int count_lines( const char *text, DWORD thread, const char *kind, const char *name, unsigned long *longest )
{
    const char *line = text;
    int count = 0;

    if (longest) *longest = 0;
    while (*line)
    {
        const char *end = strchr( line, '\n' );
        char fields[6][128] = {{0}};
        int n = 0;
        const char *p = line;

        if (!end) end = line + strlen( line );
        while (p < end && n < 6)
        {
            const char *tab = memchr( p, '\t', end - p );
            size_t len;

            if (!tab) tab = end;
            len = tab - p < 127 ? tab - p : 127;
            memcpy( fields[n++], p, len );
            p = tab + 1;
        }
        if (n == 6 && strtoul( fields[2], NULL, 10 ) == thread && !strcmp( fields[3], kind ) &&
            (!name || strstr( fields[4], name )))
        {
            unsigned long took = strtoul( fields[5], NULL, 10 );
            count++;
            if (longest && took > *longest) *longest = took;
        }
        line = *end ? end + 1 : end;
    }
    return count;
}

static int check( int ok, const char *what )
{
    printf( "%-60s %s\n", what, ok ? "ok" : "FAILED" );
    return !ok;
}

static char *read_log( const char *path )
{
    HANDLE file = CreateFileA( path, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, NULL, OPEN_EXISTING, 0, NULL );
    DWORD size, done;
    char *text;

    if (file == INVALID_HANDLE_VALUE)
    {
        printf( "Could not read %s: %lu\n", path, GetLastError() );
        exit( 2 );
    }
    size = GetFileSize( file, NULL );
    text = calloc( 1, size + 1 );
    ReadFile( file, text, size, &done, NULL );
    CloseHandle( file );
    return text;
}

/* With TM2020_SLOWCALL_US=0, every request and every call that waits for the Mac's main thread
 * is logged. The first look at the keyboard layouts reads macOS's input sources there. The
 * cursor position, which came from there while the mouse stayed still, no longer does. */
static int check_everything( const char *path )
{
    HANDLE event = CreateEventW( NULL, TRUE, TRUE, NULL );
    DWORD me = GetCurrentThreadId();
    POINT point;
    char *text;
    int failed = 0, i;

    for (i = 0; i < 10; i++) WaitForSingleObject( event, 0 );
    GetKeyboardLayoutList( 0, NULL );
    for (i = 0; i < 3; i++)
    {
        GetCursorPos( &point );
        Sleep( 150 );
    }
    text = read_log( path );
    failed |= check( count_lines( text, me, "server", NULL, NULL ) >= 10, "every request is logged" );
    failed |= check( count_lines( text, me, "macos", "input_source", NULL ) >= 1,
                     "the keyboard layouts wait for the Mac's main thread" );
    failed |= check( !count_lines( text, me, "macos", "cursor", NULL ), "GetCursorPos doesn't wait for it" );
    free( text );
    return failed;
}

int main( int argc, char **argv )
{
    char unix_path[MAX_PATH], path[MAX_PATH + 2], threshold[16] = "", *text, *p;
    LARGE_INTEGER freq, start, end;
    HANDLE thread, event;
    DWORD me = GetCurrentThreadId(), other;
    unsigned long longest;
    int failed = 0, i;

    if (!GetEnvironmentVariableA( "TM2020_SLOWCALL_LOG", unix_path, sizeof(unix_path) ))
    {
        printf( "Set TM2020_SLOWCALL_LOG to a file first.\n" );
        return 2;
    }
    snprintf( path, sizeof(path), "Z:%s", unix_path );
    for (p = path; *p; p++) if (*p == '/') *p = '\\';
    GetEnvironmentVariableA( "TM2020_SLOWCALL_US", threshold, sizeof(threshold) );
    if (!strcmp( threshold, "0" )) return check_everything( path );

    Sleep( 60 );
    Sleep( 5 );
    event = CreateEventW( NULL, TRUE, FALSE, NULL );
    WaitForSingleObject( event, 60 );
    held = CreateEventW( NULL, TRUE, FALSE, NULL );
    thread = CreateThread( NULL, 0, hold_lock, NULL, 0, NULL );
    WaitForSingleObject( held, INFINITE );
    AcquireSRWLockExclusive( &lock );
    ReleaseSRWLockExclusive( &lock );
    WaitForSingleObject( thread, INFINITE );
    thread = CreateThread( NULL, 0, sleep_a_while, NULL, 0, &other );
    WaitForSingleObject( thread, INFINITE );

    /* A request the server answers at once. */
    SetEvent( event );
    QueryPerformanceFrequency( &freq );
    QueryPerformanceCounter( &start );
    for (i = 0; i < 20000; i++) WaitForSingleObject( event, 0 );
    QueryPerformanceCounter( &end );
    printf( "one wineserver round trip takes %.0f ns\n", (end.QuadPart - start.QuadPart) * 1e9 / freq.QuadPart / 20000 );

    text = read_log( path );

    failed |= check( count_lines( text, me, "main", NULL, NULL ) == 1, "the main thread is named once" );
    failed |= check( count_lines( text, me, "wait", "sleep", &longest ) == 1 && longest >= 55000,
                     "Sleep(60) on the main thread, and not Sleep(5)" );
    failed |= check( count_lines( text, me, "wait", "object-timeout", &longest ) == 1 && longest >= 55000,
                     "a wait for an event that times out after 60 ms" );
    failed |= check( count_lines( text, me, "wait", "lock", &longest ) == 1 && longest >= 30000,
                     "a lock another thread holds for 60 ms" );
    failed |= check( !count_lines( text, other, "wait", NULL, NULL ), "Sleep(60) on another thread is left out" );
    /* Starting up can take a request or two over 1 ms. */
    failed |= check( count_lines( text, me, "server", NULL, NULL ) < 10, "of 20000 requests, those under 1 ms are left out" );
    free( text );
    return failed;
}
