// Rainmeter x64 measure. Only window geometry is examined, never pixels or titles.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <dwmapi.h>
#include <new>
#include <wtsapi32.h>
#include <commctrl.h>
#pragma comment(lib, "wtsapi32")
#pragma comment(lib, "comctl32")
#pragma comment(lib, "uuid")

using Get = void* (WINAPI*)(void*, int);
using Execute = void (WINAPI*)(void*, LPCWSTR);
constexpr UINT recheck = WM_APP + 27;
struct State {
    void* skin{};
    HWND target{}, receiver{};
    Execute execute{};
    bool ready{}, covered{}, pending{}, locked{}, screenOff{};
    HPOWERNOTIFY power{};
    HWINEVENTHOOK hooks[4]{};
    State* next{};
};
// Rainmeter calls these exports and out-of-context events on its UI thread.
static State* first;

struct Region {
    HRGN value = CreateRectRgn(0, 0, 0, 0);
    ~Region() { if (value) DeleteObject(value); }
};

static bool cloaked(HWND w) {
    DWORD flags = 0;
    return SUCCEEDED(DwmGetWindowAttribute(w, DWMWA_CLOAKED, &flags, sizeof flags)) && flags;
}

static bool covered(HWND target) {
    if (!IsWindow(target)) return false;
    if (!IsWindowVisible(target) || IsIconic(target) || cloaked(target)) return true;
    RECT box{};
    if (!GetWindowRect(target, &box) || IsRectEmpty(&box)) return false;
    if (!MonitorFromRect(&box, MONITOR_DEFAULTTONULL)) return true;
    Region left, mask;
    if (!left.value || !mask.value ||
        !SetRectRgn(left.value, box.left, box.top, box.right, box.bottom)) return false;

    // Walk towards the top of the stack. Bail out on a changing/cyclic stack.
    int budget = 512;
    for (HWND w = GetWindow(target, GW_HWNDPREV); w && --budget; w = GetWindow(w, GW_HWNDPREV)) {
        if (!IsWindowVisible(w) || IsIconic(w)) continue;
        RECT rect{}, overlap{};
        if (!GetWindowRect(w, &rect) || !IntersectRect(&overlap, &box, &rect)) continue;
        DWORD pid = 0;
        if (!GetWindowThreadProcessId(w, &pid) || pid == GetCurrentProcessId()) continue;
        auto style = GetWindowLongPtrW(w, GWL_EXSTYLE);
        if (style & (WS_EX_TRANSPARENT | WS_EX_LAYERED)) continue;
        if (cloaked(w)) continue;
        RECT frame{};
        if (FAILED(DwmGetWindowAttribute(w, DWMWA_EXTENDED_FRAME_BOUNDS, &frame, sizeof frame))) continue;
        if (!IntersectRect(&overlap, &box, &frame)) continue;
        if (GetWindowRgn(w, mask.value) == ERROR) {
            if (!SetRectRgn(mask.value, frame.left, frame.top, frame.right, frame.bottom)) continue;
        } else {
            if (OffsetRgn(mask.value, rect.left, rect.top) == ERROR) continue;
            Region clip;
            if (!clip.value || !SetRectRgn(clip.value, frame.left, frame.top, frame.right, frame.bottom) ||
                CombineRgn(mask.value, mask.value, clip.value, RGN_AND) == ERROR) continue;
        }
        int kind = CombineRgn(left.value, left.value, mask.value, RGN_DIFF);
        if (kind == ERROR) return false;
        if (kind == NULLREGION) return true;
    }
    return false;
}

static void CALLBACK changed(HWINEVENTHOOK hook, DWORD, HWND w, LONG object, LONG child, DWORD, DWORD) {
    if (!w || object != OBJID_WINDOW || child != CHILDID_SELF) return;
    if (IsWindow(w) && GetAncestor(w, GA_ROOT) != w) return;
    for (auto s = first; s; s = s->next) {
        if (!s->covered || s->pending) continue;
        for (auto h : s->hooks) if (h == hook) {
            s->pending = !!PostMessageW(s->receiver, recheck, 0, 0);
            return;
        }
    }
}

static void unwatch(State* s) {
    for (auto& h : s->hooks) if (h) { UnhookWinEvent(h); h = nullptr; }
}

static void check(State* s, bool sync = false) {
    if (!s->ready || !s->target || !s->receiver) return;
    bool hidden = s->locked || s->screenOff || covered(s->target);
    if (hidden != s->covered) {
        s->covered = hidden;
        if (hidden) {
            // No animation timer. Only subscribe while asleep. Update() provides
            // a fallback for missed events and virtual desktop changes.
            auto listen = [](DWORD a, DWORD b) {
                return SetWinEventHook(a, b, nullptr, changed, 0, 0, WINEVENT_OUTOFCONTEXT);
            };
            s->hooks[0] = listen(EVENT_OBJECT_DESTROY, EVENT_OBJECT_REORDER);
            s->hooks[1] = listen(EVENT_OBJECT_LOCATIONCHANGE, EVENT_OBJECT_LOCATIONCHANGE);
            s->hooks[2] = listen(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND);
            s->hooks[3] = listen(EVENT_SYSTEM_MINIMIZESTART, EVENT_SYSTEM_MINIMIZEEND);
        } else unwatch(s);
    } else if (!sync) return;
    s->execute(s->skin, hidden ?
        L"[!CommandMeasure MeasureWebView \"Execute window.__wsCover?.(true)\"]" :
        L"[!CommandMeasure MeasureWebView \"Execute window.__wsCover?.(false)\"]");
}

static LRESULT CALLBACK receive(HWND w, UINT m, WPARAM a, LPARAM b, UINT_PTR, DWORD_PTR data) {
    auto s = reinterpret_cast<State*>(data);
    if (m == recheck) {
        s->pending = false;
        if (s->covered) check(s);
        return 0;
    }
    if (m == WM_WTSSESSION_CHANGE && (a == WTS_SESSION_LOCK || a == WTS_SESSION_UNLOCK)) {
        s->locked = a == WTS_SESSION_LOCK;
        check(s);
    }
    if (m == WM_POWERBROADCAST && a == PBT_POWERSETTINGCHANGE && b) {
        auto setting = reinterpret_cast<POWERBROADCAST_SETTING*>(b);
        if (setting->PowerSetting == GUID_SESSION_DISPLAY_STATUS && setting->DataLength == sizeof(DWORD)) {
            s->screenOff = setting->Data[0] == 0;
            check(s);
        }
    }
    return DefSubclassProc(w, m, a, b);
}

#define EXPORT extern "C" __declspec(dllexport)
EXPORT void Initialize(void** data, void* rm) {
    *data = nullptr;
    auto lib = GetModuleHandleW(L"Rainmeter.dll");
    if (!lib) return;
    auto get = reinterpret_cast<Get>(GetProcAddress(lib, "RmGet"));
    auto execute = reinterpret_cast<Execute>(GetProcAddress(lib, "RmExecute"));
    if (!get || !execute) return;
    auto s = new(std::nothrow) State{};
    if (!s) return;
    s->skin = get(rm, 1); // RMG_SKIN
    s->target = static_cast<HWND>(get(rm, 4)); // RMG_SKINWINDOWHANDLE
    s->execute = execute;
    s->receiver = CreateWindowExW(0,L"STATIC",L"",0,0,0,0,0,HWND_MESSAGE,nullptr,nullptr,nullptr);
    if (!s->receiver || !s->skin || !SetWindowSubclass(s->receiver, receive, 1, reinterpret_cast<DWORD_PTR>(s))) {
        if (s->receiver) DestroyWindow(s->receiver);
        delete s;
        return;
    }
    WTSRegisterSessionNotification(s->receiver, NOTIFY_FOR_THIS_SESSION);
    s->power = RegisterPowerSettingNotification(s->receiver, &GUID_SESSION_DISPLAY_STATUS, DEVICE_NOTIFY_WINDOW_HANDLE);
    s->next = first;
    first = s;
    *data = s;
}
EXPORT void Reload(void*, void*, double* maxValue) { *maxValue = 1; }
EXPORT double Update(void* data) {
    auto s = static_cast<State*>(data);
    if (!s) return 0;
    check(s);
    return s->covered ? 1 : 0;
}
EXPORT void ExecuteBang(void* data, LPCWSTR) {
    if (!data) return;
    auto s = static_cast<State*>(data);
    s->ready = true;
    check(s, true);
}
EXPORT void Finalize(void* data) {
    auto s = static_cast<State*>(data);
    if (!s) return;
    auto p = &first;
    while (*p && *p != s) p = &(*p)->next;
    if (*p) *p = s->next;
    unwatch(s);
    if (s->power) UnregisterPowerSettingNotification(s->power);
    WTSUnRegisterSessionNotification(s->receiver);
    RemoveWindowSubclass(s->receiver, receive, 1);
    DestroyWindow(s->receiver);
    delete s;
}
