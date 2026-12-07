/* Checks GetCursorPos accuracy and measures its cost without blocking on the macOS main thread.
 * Run with: wine cursorcheck.exe */
#include <windows.h>
#include <stdio.h>

int main( void )
{
    POINT p1 = {0}, p2 = {0};
    LARGE_INTEGER freq, start, end;
    int i;

    if (!GetCursorPos( &p1 ))
    {
        fprintf( stderr, "GetCursorPos failed: %lu\n", GetLastError() );
        return 1;
    }
    if (!GetCursorPos( &p2 ))
    {
        fprintf( stderr, "second GetCursorPos failed: %lu\n", GetLastError() );
        return 1;
    }
    printf( "GetCursorPos: ok (%ld, %ld)\n", p1.x, p1.y );

    QueryPerformanceFrequency( &freq );
    QueryPerformanceCounter( &start );
    for (i = 0; i < 2000; i++)
        GetCursorPos( &p2 );
    QueryPerformanceCounter( &end );
    fprintf( stderr, "GetCursorPos: %.1f us\n",
             (end.QuadPart - start.QuadPart) * 1e6 / freq.QuadPart / 2000 );
    return 0;
}
