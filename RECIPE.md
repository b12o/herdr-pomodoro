# Pomodoro Panel

A Pomodoro timer that lives in the same side panel as Files and Changes, opened from a matching tab-bar button. It has configurable focus, short-break and long-break lengths, a configurable long-break cadence, completed-lap history, and a running dot in the tab bar.

![Pomodoro Panel](preview.png)

## What you see

The **tab bar** keeps Files and Changes and adds a third button, **Pomodoro**, with a tomato glyph. While the countdown is running, a 6 px accent dot sits between the glyph and the label, matching the dot in the panel header.

The **panel** is the right-hand column of the Herdr layout. It starts hidden at 368 px; the Pomodoro button shows it, and the panel's width and visibility are remembered per space by the tab bar. It uses the same frame as Files and Changes: `background`, a 1 px `border`, 10 px corner radius, and a 42 px header.

The **timer card** sits on `surface`:

- A mode pill: **Focus** in `accent`, **Short break** in `ansi4`, **Long break** in `ansi6`, on a `raised` background.
- The remaining time in the terminal font (`settings().font_family`), 46 px, weight 600: `mm:ss`, or `h:mm:ss` past an hour. It rounds up, so a fresh 25-minute timer reads `25:00`.
- A 6 px progress track in `raised`, filled in the mode color for elapsed time.
- A subtitle: `Round x of N` during focus, `Back to focus when this ends` during a break.
- Three buttons: a primary **Start** / **Resume** / **Pause** (`solid` with `solid_foreground`), **Reset**, and **Skip**.

The **LENGTHS card** is another `surface` card:

- **Focus** — 5-minute steps, 5–180 minutes.
- **Short break** — 1-minute steps, 1–60 minutes.
- **Long break** — 1-minute steps, 1–120 minutes.
- **Long break every** — 1-minute steps, 1–12 focus laps.
- A **Reset** link in the card header restores 25 / 5 / 15 and 4 laps.

The **Laps** section lists completed focus sessions newest first. Each row has a check in `done`, a dim `#n`, the completion time (24-hour `HH:MM`, or `Mon D HH:MM` for earlier days), and the session length in minutes. The header shows the total count. **Clear** appears once there is history. The empty state reads “No laps yet — finish a focus session to record one.”

Colors are theme names throughout, so the panel follows graphite, ink, moss, paper and custom themes.

## How it behaves

- **Start** records an absolute end time and shows the remaining time from the wall clock. The mod registers a one-second timer only while running; paused and idle copies draw nothing.
- **Pause** stores the remaining time. **Resume** continues from it. **Reset** restores the current phase's full span. **Skip** advances without recording a lap: focus → short break, break → focus.
- **Completing focus** records a lap with the span of that phase, increments the round, plays `assets/bell-chime.mp3`, posts a toast, and starts a break immediately. Every N completed focus laps the break is the long one; otherwise it is short.
- **Completing a break** switches back to focus **paused**, full length, plays the same bell chime, and posts a toast.
- The round text is `(round % longEvery) + 1` of `longEvery`. **Clear** resets `round` to 0 along with the lap list, so the cycle starts again at `Round 1`.
- **Changing a length** while its phase has not started (and is paused) updates that phase's span. A running or mid-phase paused timer keeps its span. Changing another mode's length only affects future phases. Changing the long-break interval affects the next completed focus.
- State is persisted in `localStorage` under `pomodoro.state`: durations, mode, `longEvery`, `round`, laps, running flag, end time, remaining and span. A running session resumes after a reload or restart; a session that ran out while the window was closed completes on the first tick.
- A boolean shared value, `pomodoro.running`, drives the tab-bar dot. It is written only on init, start/pause, and phase changes, never every tick.
- At most 200 laps are stored. All stored laps are rendered; the list scrolls with the panel.
- All timer values are per installation. Installing the package does not ship a timer history.

## Built from

- `layouts/main-pomodoro.json` — a clone of Herdr's `main` layout (`cloned_from` 0.1.17). It keeps the sidebar, tab bar, status bar and pane cards, adds a `pomodoro` block as the third child of the `panel-body` stack, and points the tabs block at `tabs-pomodoro`. The panel is `hidden: true` at 368 px in the file; later width and visibility come from Herdr's click state.
- `mods/tabs-pomodoro/` — a clone of Herdr's shipped `tabs` mod (0.1.17). Two changes: `pomodoro` is appended to the enabled panel list, and a third `panelButton("pomodoro", …)` is drawn after Changes. The button shows/hides the panel with `layout.select` and `layout.show`/`layout.hide`. The dot is drawn when `shared("pomodoro.running") === true`. Its Windows window-control SVGs are the clone's own copies; it also uses the shipped `mods/files/file.svg`, `mods/changes/changes.svg` and `mods/pane/close.svg`.
- `mods/pomodoro/` — the view. It imports `View`, `div`, `svg`, `v_flex`, `h_flex`, `theme`, `settings`, `playSound`, `notify`, `checking`, `shared`, `setShared`. It runs no programs and makes no network requests. The countdown uses `cx.timer.every(1000, …)` while running; `checking()` skips registering it during `herdr-app check`. The digits use `settings().font_family`; all colors come from `theme()`.
- `assets/bell-chime.mp3` — the end-of-session chime, played with `playSound("assets/bell-chime.mp3")`. Herdr resolves relative sound paths against `~/.config/herdr-app`, so installs must copy `assets/` there.
- Icons in `mods/pomodoro/` are hand-written 24×24 SVGs using `currentColor`: `pomodoro`, `play`, `pause`, `reset`, `skip`, `minus`, `plus`, `check`.
- Built against Herdr 0.1.17.

## Watch out

- Both clones are snapshots. If Herdr updates the shipped `tabs` mod or `main` layout, the clones do not receive the changes. Re-clone and re-apply the small diffs (`pomodoro` in the enabled list, one `panelButton`, the dot, the layout stack child and tabs reference) when needed.
- `mods/tabs-pomodoro/` is a modified copy of Herdr's shipped tabs mod. Check Herdr's license and attribution requirements before redistributing it publicly.
- Folder names are global: `pomodoro`, `tabs-pomodoro` and the layout `main-pomodoro` must not already exist. If you rename them, update the layout's `content.mod` values and the `mods/tabs-pomodoro/…` asset paths inside the cloned tab bar.
- The tab-bar dot depends on the shared flag. The pomodoro copy writes it from `init()` and on every transition. A copy that has never started cannot publish; once shown in the stack it stays alive when the panel is hidden.
- The panel is usable at its 280 px minimum; the three buttons and the four setting rows were checked at that width.
- `preview.png` is a close-up of the tab bar and panel. It intentionally leaves terminals and the sidebar out. Replace it with a full-window screenshot if you prefer; that screenshot captures terminal text, so use a clean space.
- The chime is a separate install step: if `~/.config/herdr-app/assets/bell-chime.mp3` is missing, session endings are silent rather than falling back to the default `done` sound. Use an absolute path if you prefer to keep the MP3 elsewhere. Other agent notifications are unchanged.
- Generated `gpui-kit.d.ts` and `jsconfig.json` are not included; Herdr writes them per installation.
- There are no keyboard shortcuts and no menu entries. The panel is opened from the tab bar.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/pomodoro` and `herdr-app check ~/.config/herdr-app/mods/tabs-pomodoro` pass.
- The layout appears as `main-pomodoro`; its tab bar shows Files, Changes and Pomodoro.
- Clicking Pomodoro shows the panel; clicking it again hides it. The choice is remembered per space.
- Start counts down from the configured focus length; the tab-bar dot and the header dot appear. Pause stops the dot and shows Resume. Reset returns to the full length. Skip moves to the next phase.
- With a short focus length (for example 5 minutes), a completed focus adds a lap with its time and minutes, increments the round, plays the bell chime, posts a toast, and starts the short break. On the Nth lap the break is the long one. A completed break plays the same chime and returns to focus paused.
- Clear removes the laps and returns the round text to `Round 1 of N`.
- The four settings persist across a reload. Changing Focus while the timer is running does not jump the current display; Reset applies the new length.
- The long-break interval changes the next break type and the `of N` in the round text.
- The panel reads correctly at 280 px and at a wide width.
