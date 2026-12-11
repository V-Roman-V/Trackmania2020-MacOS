/* Minimizes Ubisoft Connect's windows while the game runs, and brings them back afterwards.
 * Connect keeps redrawing behind the game, which costs more than a core here, and it stops
 * when its window is minimized. The game needs Connect running, so closing it is no option.
 * Connect can show a window again during play, so they are checked every few seconds, but only
 * while the game is in front. When you switch away from the game, Wine hands the front to the
 * desktop or to the app you switch to, so Connect stays as you leave it until you are back. */
#include <windows.h>
#include <tlhelp32.h>
#include <wchar.h>

#define POLL_MS 1000
#define POLL_GAME_MS 2000
#define MAX_WINDOWS 16
/* The game is started by a short step that also runs as Trackmania.exe and ends about when the
 * game itself starts. A Trackmania.exe that ends this soon may be followed by the game within
 * the next few seconds, so Connect only comes back if none follows. */
#define STEP_MS 30000
#define FOLLOW_MS 5000
#define FOLLOW_POLL_MS 250
/* Connect restarts itself after an update, so its going away is not the end. */
#define POLLS_WITHOUT_CONNECT 120

static DWORD find_process(const WCHAR *name)
{
    PROCESSENTRY32W entry = {.dwSize = sizeof(entry)};
    HANDLE snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    DWORD pid = 0;

    if (snapshot == INVALID_HANDLE_VALUE)
        return 0;
    if (Process32FirstW(snapshot, &entry))
    {
        do
        {
            if (!_wcsicmp(entry.szExeFile, name))
                pid = entry.th32ProcessID;
        }
        while (!pid && Process32NextW(snapshot, &entry));
    }
    CloseHandle(snapshot);
    return pid;
}

struct search
{
    DWORD connect;
    HWND windows[MAX_WINDOWS];
    int count;
};

static BOOL CALLBACK minimize_windows(HWND window, LPARAM param)
{
    struct search *search = (struct search *)param;
    WCHAR name[32];
    DWORD pid;

    GetWindowThreadProcessId(window, &pid);
    if (pid == search->connect && IsWindowVisible(window) && !IsIconic(window)
        && GetClassNameW(window, name, ARRAYSIZE(name)) && !wcscmp(name, L"Chrome_WidgetWin_1"))
    {
        int i, seen = 0;

        for (i = 0; i < search->count; i++)
        {
            if (search->windows[i] == window)
            {
                seen = 1;
                break;
            }
        }
        /* Only a window that can be brought back afterwards is minimized. */
        if (!seen && search->count >= MAX_WINDOWS)
            return TRUE;
        ShowWindow(window, SW_SHOWMINNOACTIVE);
        if (!seen)
            search->windows[search->count++] = window;
    }
    return TRUE;
}

static DWORD following_game(void)
{
    DWORD waited, game;

    for (waited = 0; waited <= FOLLOW_MS; waited += FOLLOW_POLL_MS)
    {
        if ((game = find_process(L"Trackmania.exe")))
            return game;
        Sleep(FOLLOW_POLL_MS);
    }
    return 0;
}

static void rest_during_game(DWORD game, HANDLE connect_process, DWORD connect)
{
    struct search search = {.connect = connect};
    int i;

    while (game)
    {
        HANDLE game_process = OpenProcess(SYNCHRONIZE, FALSE, game);
        HANDLE ends[2] = {game_process, connect_process};
        DWORD started = GetTickCount(), ended;

        if (!game_process)
            break;
        /* This doesn't activate anything, so it can't take focus from the game. */
        do
        {
            DWORD front = 0;

            GetWindowThreadProcessId(GetForegroundWindow(), &front);
            if (front == game)
                EnumWindows(minimize_windows, (LPARAM)&search);
        }
        while ((ended = WaitForMultipleObjects(ARRAYSIZE(ends), ends, FALSE, POLL_GAME_MS)) == WAIT_TIMEOUT);
        CloseHandle(game_process);
        game = ended == WAIT_OBJECT_0 && GetTickCount() - started < STEP_MS ? following_game() : 0;
    }
    for (i = 0; i < search.count; i++)
    {
        if (IsWindow(search.windows[i]) && IsIconic(search.windows[i]))
            ShowWindow(search.windows[i], SW_RESTORE);
    }
}

int main(void)
{
    int polls = 0;

    /* Starting Connect again while it runs starts this again too. One is enough. */
    CreateMutexW(NULL, FALSE, L"Local\\tm2020-connect-idle");
    if (GetLastError() == ERROR_ALREADY_EXISTS)
        return 0;
    while (polls < POLLS_WITHOUT_CONNECT)
    {
        DWORD connect = find_process(L"upc.exe"), game;
        HANDLE process = connect ? OpenProcess(SYNCHRONIZE, FALSE, connect) : NULL;

        if (!process)
        {
            polls++;
            Sleep(POLL_MS);
            continue;
        }
        polls = 0;
        while (WaitForSingleObject(process, POLL_MS) == WAIT_TIMEOUT)
        {
            if ((game = find_process(L"Trackmania.exe")))
                rest_during_game(game, process, connect);
        }
        CloseHandle(process);
    }
    return 0;
}
