# Windows desktop acceptance

The release installer keeps the application ID `com.lockit.accountability` and upgrades its current-user installation normally. The automated checks use `com.lockit.accountability.qa` for upgrades and `com.lockit.accountability.qa.fresh` for a new install. These identities isolate their installation folders, SQLite databases, autostart entries, and Windows notifications from personal data.

## Repeatable native checks

From Visual Studio Developer PowerShell with Node and Rust on PATH:

```powershell
npm.cmd run tauri build -- --bundles nsis --config tests/native/qa.conf.json
npm.cmd run tauri build -- --bundles nsis --config tests/native/fresh.conf.json
```

Install the package for the matching QA identity. For a fresh v0.2 check, use the Fresh package and run `node tests/native/installed-qa.mjs fresh`. For an upgrade check, build v0.1 at its repository revision with the same QA config. Install that QA package, run `node tests/native/installed-qa.mjs seed`, then install v0.2 over that QA edition and run `node tests/native/installed-qa.mjs upgrade`. The installer and tests must use the matching identity.

The harness attaches Playwright to the WebView2 embedded in the installed executable. It uses a temporary loopback endpoint and removes build tools from the application's PATH. The endpoint is enabled by the harness only. Browser regressions are separate and use the built Vite preview. [Playwright WebView2 documentation](https://playwright.dev/docs/webview2)

## Manual Windows checks

Use a test workspace or an isolated QA install. Record the version and the result of each check.

1. Open **Settings → Desktop diagnostics**. Check the Windows notification permission. If Windows has disabled notifications, check Lock It under **Windows Settings → System → Notifications**.
2. Select **Send test notification**. Confirm that Windows displays a toast. Click the actual toast and confirm Lock It displays **Check-Ins**. With reminders enabled and a task check-in due, verify the toast opens that specific check-in. Repeat while the window is hidden in the tray.
3. Enable **Keep Lock It in the tray when minimized or closed** and save. Use the Windows minimize button. The main window should leave the taskbar. Restore it from the notification-area icon. Repeat with the close button. Use **Quit Lock It** from the tray menu and verify the process exits.
4. Enable the global shortcut and save. Focus another application, press **Ctrl+Alt+Shift+L**, and verify Lock It opens directly to **New task**.
5. With launch-at-login enabled, sign out of Windows and back in at a convenient time. Check that Lock It opens once. Disable the setting and repeat if you need to validate the off path.
6. Lock a test day with a check-in due soon. Put Windows to sleep before it is due, and wake it after its grace period. Confirm a recovered check-in is available, the score ledger adds no deduction for that unavailable interval, and Windows receives at most the capped reminder batch. Repeat with the app hidden but Windows awake to verify the scheduler continues.
7. Quit completely before a scheduled check-in. Reopen after it is due and verify catch-up. Confirm a later, normally served check-in can still receive the configured deduction if unanswered.
8. With synthetic data, use a second timezone and a day spanning local midnight. Confirm a locked day's UTC deadlines and closing boundary stay stable while future unlocked reminders use the new zone.

When the machine sleeps, powers off, or the app exits, Lock It reconciles the gap on return. Notification activation while the process is running is the supported path. Windows may retain older Action Center items after the application has quit.
