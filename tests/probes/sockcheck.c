/* Checks non-blocking, blocking, and overlapped socket recv semantics (UDP and TCP),
 * that reading data FD_READ announced does not announce it again, and benchmarks
 * repeated non-blocking recvfrom() WSAEWOULDBLOCK polls.
 * Run with: wine sockcheck.exe */
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <stdio.h>
#include <string.h>

static int check( const char *label, int ok )
{
    printf( "%-46s %s\n", label, ok ? "ok" : "FAILED" );
    return ok ? 0 : 1;
}

int main( void )
{
    WSADATA wsa;
    SOCKET s_recv, s_send, listener, client, accepted;
    struct sockaddr_in addr = {0}, from = {0};
    int addrlen = sizeof(addr), fromlen = sizeof(from);
    u_long nb = 1;
    char buf[64];
    int ret, i, errors = 0, lost = 0, extra_wakes = 0;
    WSAEVENT ev;
    WSANETWORKEVENTS ne;
    WSAOVERLAPPED ov = {0};
    WSABUF wbuf;
    DWORD got = 0, flags = 0;
    LARGE_INTEGER freq, start, end;

    if (WSAStartup( MAKEWORD(2, 2), &wsa ) != 0)
    {
        fprintf( stderr, "WSAStartup failed\n" );
        return 1;
    }

    /* 1. Non-blocking UDP: WSAEWOULDBLOCK, MSG_PEEK, recvfrom, WSAEventSelect */
    s_recv = socket( AF_INET, SOCK_DGRAM, IPPROTO_UDP );
    s_send = socket( AF_INET, SOCK_DGRAM, IPPROTO_UDP );
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = htonl( INADDR_LOOPBACK );
    addr.sin_port = 0;
    bind( s_recv, (struct sockaddr *)&addr, sizeof(addr) );
    getsockname( s_recv, (struct sockaddr *)&addr, &addrlen );
    ioctlsocket( s_recv, FIONBIO, &nb );

    ret = recvfrom( s_recv, buf, sizeof(buf), 0, (struct sockaddr *)&from, &fromlen );
    errors += check( "UDP nonblocking empty -> WSAEWOULDBLOCK",
                     ret == SOCKET_ERROR && WSAGetLastError() == WSAEWOULDBLOCK );

    sendto( s_send, "hello-tm", 8, 0, (struct sockaddr *)&addr, sizeof(addr) );
    Sleep( 10 );

    memset( buf, 0, sizeof(buf) );
    fromlen = sizeof(from);
    ret = recvfrom( s_recv, buf, sizeof(buf), MSG_PEEK, (struct sockaddr *)&from, &fromlen );
    errors += check( "UDP nonblocking MSG_PEEK", ret == 8 && memcmp( buf, "hello-tm", 8 ) == 0 );

    memset( buf, 0, sizeof(buf) );
    fromlen = sizeof(from);
    ret = recvfrom( s_recv, buf, sizeof(buf), 0, (struct sockaddr *)&from, &fromlen );
    errors += check( "UDP nonblocking recvfrom", ret == 8 && memcmp( buf, "hello-tm", 8 ) == 0 );

    ret = recvfrom( s_recv, buf, sizeof(buf), 0, (struct sockaddr *)&from, &fromlen );
    errors += check( "UDP nonblocking drained -> WSAEWOULDBLOCK",
                     ret == SOCKET_ERROR && WSAGetLastError() == WSAEWOULDBLOCK );

    /* WSAEventSelect FD_READ re-arming after direct recv */
    ev = WSACreateEvent();
    WSAEventSelect( s_recv, ev, FD_READ );
    sendto( s_send, "ping", 4, 0, (struct sockaddr *)&addr, sizeof(addr) );
    errors += check( "WSAEventSelect FD_READ signaled",
                     WaitForSingleObject( ev, 1000 ) == WAIT_OBJECT_0 );
    WSAEnumNetworkEvents( s_recv, ev, &ne );
    errors += check( "WSAEnumNetworkEvents has FD_READ", (ne.lNetworkEvents & FD_READ) != 0 );
    ret = recvfrom( s_recv, buf, sizeof(buf), 0, NULL, NULL );
    errors += check( "UDP recv after FD_READ", ret == 4 && memcmp( buf, "ping", 4 ) == 0 );
    sendto( s_send, "ping2", 5, 0, (struct sockaddr *)&addr, sizeof(addr) );
    errors += check( "WSAEventSelect FD_READ re-armed",
                     WaitForSingleObject( ev, 1000 ) == WAIT_OBJECT_0 );
    recvfrom( s_recv, buf, sizeof(buf), 0, NULL, NULL );

    /* Reading data that FD_READ announced must not announce it again: an event-driven
     * receiver would wake a second time for every packet and find nothing to read. */
    WSAEnumNetworkEvents( s_recv, ev, &ne );
    while (recvfrom( s_recv, buf, sizeof(buf), 0, NULL, NULL ) > 0) {}
    for (i = 0; i < 50; i++)
    {
        sendto( s_send, "x", 1, 0, (struct sockaddr *)&addr, sizeof(addr) );
        if (WaitForSingleObject( ev, 1000 ) != WAIT_OBJECT_0) lost++;
        WSAEnumNetworkEvents( s_recv, ev, &ne );
        while (recvfrom( s_recv, buf, sizeof(buf), 0, NULL, NULL ) > 0) {}
        if (WaitForSingleObject( ev, 15 ) == WAIT_OBJECT_0)
        {
            extra_wakes++;
            WSAEnumNetworkEvents( s_recv, ev, &ne );
            while (recvfrom( s_recv, buf, sizeof(buf), 0, NULL, NULL ) > 0) {}
        }
    }
    printf( "  50 packets: %d lost FD_READ, %d FD_READ after draining\n", lost, extra_wakes );
    errors += check( "WSAEventSelect no FD_READ after draining", !lost && !extra_wakes );
    WSAEventSelect( s_recv, NULL, 0 );
    WSACloseEvent( ev );

    /* 2. Overlapped WSARecv on non-blocking socket */
    ov.hEvent = CreateEventW( NULL, TRUE, FALSE, NULL );
    wbuf.buf = buf;
    wbuf.len = sizeof(buf);
    flags = 0;
    ret = WSARecv( s_recv, &wbuf, 1, &got, &flags, &ov, NULL );
    errors += check( "Overlapped WSARecv pending",
                     ret == SOCKET_ERROR && WSAGetLastError() == WSA_IO_PENDING );
    sendto( s_send, "async!", 6, 0, (struct sockaddr *)&addr, sizeof(addr) );
    errors += check( "Overlapped WSARecv completed",
                     WaitForSingleObject( ov.hEvent, 1000 ) == WAIT_OBJECT_0 &&
                     WSAGetOverlappedResult( s_recv, &ov, &got, FALSE, &flags ) &&
                     got == 6 && memcmp( buf, "async!", 6 ) == 0 );
    CloseHandle( ov.hEvent );

    /* 3. Non-blocking TCP: recv + graceful close */
    listener = socket( AF_INET, SOCK_STREAM, IPPROTO_TCP );
    memset( &addr, 0, sizeof(addr) );
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = htonl( INADDR_LOOPBACK );
    bind( listener, (struct sockaddr *)&addr, sizeof(addr) );
    addrlen = sizeof(addr);
    getsockname( listener, (struct sockaddr *)&addr, &addrlen );
    listen( listener, 1 );
    client = socket( AF_INET, SOCK_STREAM, IPPROTO_TCP );
    connect( client, (struct sockaddr *)&addr, sizeof(addr) );
    accepted = accept( listener, NULL, NULL );
    ioctlsocket( accepted, FIONBIO, &nb );

    ret = recv( accepted, buf, sizeof(buf), 0 );
    errors += check( "TCP nonblocking empty -> WSAEWOULDBLOCK",
                     ret == SOCKET_ERROR && WSAGetLastError() == WSAEWOULDBLOCK );
    send( client, "tcpdata", 7, 0 );
    Sleep( 10 );
    ret = recv( accepted, buf, sizeof(buf), 0 );
    errors += check( "TCP nonblocking recv", ret == 7 && memcmp( buf, "tcpdata", 7 ) == 0 );
    closesocket( client );
    Sleep( 10 );
    ret = recv( accepted, buf, sizeof(buf), 0 );
    errors += check( "TCP nonblocking EOF -> 0", ret == 0 );
    closesocket( accepted );
    closesocket( listener );

    /* 4. Benchmark: 5000 non-blocking empty UDP recvfrom polls. The checks above leave the
     * CPU idle for most of a second, and right after that a call costs about twice as much,
     * so poll for 300 ms first and time only the steady state. */
    QueryPerformanceFrequency( &freq );
    QueryPerformanceCounter( &start );
    do
    {
        recvfrom( s_recv, buf, sizeof(buf), 0, NULL, NULL );
        QueryPerformanceCounter( &end );
    } while (end.QuadPart - start.QuadPart < freq.QuadPart * 3 / 10);
    QueryPerformanceCounter( &start );
    for (i = 0; i < 5000; i++)
    {
        fromlen = sizeof(from);
        recvfrom( s_recv, buf, sizeof(buf), 0, (struct sockaddr *)&from, &fromlen );
    }
    QueryPerformanceCounter( &end );
    fprintf( stderr, "non-blocking empty recvfrom: %.1f us\n",
             (end.QuadPart - start.QuadPart) * 1e6 / freq.QuadPart / 5000 );

    closesocket( s_recv );
    closesocket( s_send );
    WSACleanup();
    return errors ? 1 : 0;
}
