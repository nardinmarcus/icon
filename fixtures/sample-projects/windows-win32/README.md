# Windows Win32 ICO candidate

Compile `app.rc` with the official Windows resource compiler and link the resulting resource into the Win32 executable. `resource.h` fixes the application icon symbol as `IDI_APP_ICON` with numeric ID `101`; `app.rc` binds that symbol to the generated multi-image `app.ico`.

This governed Target Slice is dormant and default-disabled. It is not a Supported Target while separate official Windows toolchain acceptance in #125 is pending.

MSIX and WinUI asset families are intentionally absent from this Win32 candidate.
