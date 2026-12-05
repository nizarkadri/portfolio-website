---
title: "Quickies Notes: Auto-Hiding Sticky Notes for Windows"
description: An auto-hiding desktop sticky-notes app for Windows published on the Microsoft Store, built with a native Rust + SQLite core and a C# WPF shell — zero Electron, ~20–45 MB idle, and 0% CPU when hidden.
summary: Auto-hiding Windows sticky notes with a Rust SQLite core and C# WPF obsidian notch UI — live on the Microsoft Store.
imageUrl: /images/Projects/quickies-notes.webp
slug: quickies-notes
technologies: ['Rust', 'C#', 'WPF', 'SQLite', 'Win32', 'MSIX']
featured: true
order: 0
liveUrl: https://apps.microsoft.com/detail/9N26X8QJSGK6?hl=en-us&gl=CA&ocid=pdpshare
liveLabel: Download now
directLiveCta: true
year: '2026'
status: Live
impact: Live on Microsoft Store · ~20–45 MB idle, 0% CPU when hidden
highlights:
  - Hand-written Rust extern "C" FFI + SQLite core paired with a native C# WPF shell (no Electron or WebView)
  - Auto-hiding obsidian top-center trigger notch with pinned rail, group lists, hover previews, and instant quick capture
  - Packaged as a self-contained MSIX for the Microsoft Store with 318 automated tests (81 Rust + 237 C#)
---

## About the Project

Quickies is a lightweight desktop sticky-notes utility for Windows that stays completely out of the way until you need it. Move your cursor to the top-centre edge of any monitor and an obsidian notch glides open into a bookmark-bar-style strip holding your pinned notes, groups, recents, and a one-click quick-capture **+**.

Built natively from the ground up with a **Rust + SQLite core** and a **C# WPF** desktop shell — no Electron, no WebView, no accounts, and no cloud telemetry. All data stays 100% local on your machine.

## Key Features

* **Auto-hiding trigger notch:** A subtle top-centre obsidian lip on every monitor inside a wider 200×4 hit target; hovering for ~180 ms reveals the bar without stealing focus from your active app.
* **Pinned rail, Groups & Recents:** Pin notes or groups to the bar, open vertical group lists, hover any group row for a side peek of its notes, or browse every unpinned note in **All notes** sorted by date or A→Z.
* **Instant quick capture (`+`):** Save a standalone note, file it directly into a group, or append to an existing note; `Ctrl+Enter` or clicking outside commits immediately, while `Esc` discards.
* **Floating note windows & hover previews:** Click any note to open a flush-connected editor with 350 ms autosave and optional explicit titles, or hover a chip/row to preview the contents without opening it.
* **Multi-monitor & PerMonitorV2 DPI aware:** Places the trigger notch, bar, group lists, and editors cleanly across mixed-DPI and negative-coordinate multi-monitor setups, while suppressing reveal over fullscreen apps on that monitor.
* **Local-first settings & tray app:** Configure the on-disk **Notes location** (migrating `sticky.db` safely on next launch) and **Start with Windows** via WinRT `StartupTask` / per-user registry, with zero taskbar or Alt+Tab clutter.

## Architecture & Implementation

* **Rust Core (`sticky-core`):** Owns the SQLite schema, additive migrations, pin/recents ordering, quick-capture routing, and title normalization behind a hand-written 19-function `extern "C"` ABI with UTF-8 JSON DTOs.
* **C# WPF Shell (`StickyNotes.App`):** Implements the layered transparent obsidian notch UI, non-activating flyout windows (`WS_EX_NOACTIVATE` / `WS_EX_TOOLWINDOW`), Win32 z-order and DPI positioning, and deterministic bar/editor state machines.
* **Distribution:** Packaged as a self-contained `win-x64` MSIX bundle for the Microsoft Store (no .NET or Rust runtime required on the user's machine).

## Performance & Quality

* **Idle memory:** ~20–45 MB working set.
* **Idle CPU:** 0% when hidden (no background polling timers).
* **Automated tests:** 318 passing tests (81 Rust + 237 C# xUnit).
* **Privacy:** 100% offline local SQLite storage with zero telemetry.

## Technical Challenges & Solutions

* **Non-activating floating UX & z-order resilience:** Combined `AllowsTransparency` layered WPF windows with Win32 `SWP_NOACTIVATE`, `EVENT_SYSTEM_FOREGROUND`, `WM_WINDOWPOSCHANGED`, and `TaskbarCreated` hooks so the trigger notch stays reliably topmost and recovers after Explorer restarts with 0% idle CPU.
* **Predictable fade & hover dwell across nested surfaces:** Extracted pure state machines (`BarStateMachine`, `HoverDwellTracker`, `ExitPoseTracker`, `NoteEditSession`) decoupled from WPF windows so complex cursor-leave grace, re-entry cancellation, and multi-window hover peeks are unit-tested deterministically.

## Links

* **Microsoft Store:** [Quickies — An instant note taking app](https://apps.microsoft.com/detail/9N26X8QJSGK6?hl=en-us&gl=CA&ocid=pdpshare)
* **Support & Privacy Policy:** [github.com/nizarkadri/quickies-support](https://github.com/nizarkadri/quickies-support)
