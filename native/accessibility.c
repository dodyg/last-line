#define COBJMACROS
#include <windows.h>
#include <oleauto.h>
#include <uiautomationcore.h>
#include <uiautomationcoreapi.h>
#include <SDL3/SDL.h>

// Explicit requests only. Never announce every frame of the countdown.
void announce(SDL_Window *window, const char *text)
{
    if (!*text || !UiaClientsAreListening()) return;
    HWND hwnd = SDL_GetPointerProperty(SDL_GetWindowProperties(window),SDL_PROP_WINDOW_WIN32_HWND_POINTER,NULL);
    IRawElementProviderSimple *provider = NULL;
    if (!hwnd || FAILED(UiaHostProviderFromHwnd(hwnd,&provider)) || !provider) return;
    int n = MultiByteToWideChar(CP_UTF8,0,text,-1,NULL,0);
    BSTR message = n ? SysAllocStringLen(NULL,n-1) : NULL;
    BSTR activity = SysAllocString(L"LastLine.Focus");
    if (message && activity && MultiByteToWideChar(CP_UTF8,0,text,-1,message,n))
        UiaRaiseNotificationEvent(provider,NotificationKind_Other,NotificationProcessing_MostRecent,message,activity);
    SysFreeString(message);
    SysFreeString(activity);
    IRawElementProviderSimple_Release(provider);
}
