// A pomodoro timer for the side panel: focus, short break and long break
// lengths, a running countdown and the focus sessions already completed.
// Writes its state to localStorage, so a session survives a reload or restart.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, settings, playSound, notify, checking, shared, setShared } from "herdr";

const KEY = "pomodoro.state";
// The package's assets/ folder is copied to ~/.config/herdr-app/assets/ on install.
const CHIME = "assets/bell-chime.mp3";
const MODES = ["focus", "short", "long"];
const LABELS = { focus: "Focus", short: "Short break", long: "Long break" };
const LIMITS = { focus: [5, 180], short: [1, 60], long: [1, 120] };
const STEPS = { focus: 5, short: 1, long: 1 };
const DEFAULTS = { focus: 25, short: 5, long: 15 };
const LONG_EVERY_LIMITS = [1, 12];
const DEFAULT_LONG_EVERY = 4;
const MAX_LAPS = 200;

const clamp = (value, [low, high]) => Math.min(high, Math.max(low, Math.round(value)));

// 25:00, or 1:25:00 past an hour. Rounds up so a fresh timer shows its full length.
function clock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  return hours ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

function stamp(at) {
  const date = new Date(at), now = new Date();
  const time = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  if (date.toDateString() === now.toDateString()) return time;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[date.getMonth()]} ${date.getDate()} ${time}`;
}

export default class Pomodoro extends View {
  init(_props, cx) {
    this.load();
    this.publish();
    // The countdown is data: one tick a second, and only while it is running.
    // A check has no clock to advance, so it leaves the timer unregistered.
    if (!checking()) cx.timer.every(1000, (cx) => this.tick(cx));
  }

  // The tab bar draws a dot from this shared flag; set it only when it changes.
  publish() {
    if (checking()) return;
    const running = this.running === true;
    if (shared("pomodoro.running") !== running) setShared("pomodoro.running", running);
  }

  load() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY) ?? "null"); } catch { saved = null; }
    const data = saved && typeof saved === "object" ? saved : {};

    this.durations = {};
    for (const mode of MODES) {
      const value = data.durations?.[mode];
      this.durations[mode] = Number.isFinite(value) ? clamp(value, LIMITS[mode]) : DEFAULTS[mode];
    }

    this.mode = MODES.includes(data.mode) ? data.mode : "focus";
    this.longEvery = Number.isFinite(data.longEvery)
      ? clamp(data.longEvery, LONG_EVERY_LIMITS)
      : DEFAULT_LONG_EVERY;
    this.round = Number.isInteger(data.round) && data.round >= 0 ? data.round : 0;
    this.laps = Array.isArray(data.laps)
      ? data.laps.filter((lap) => lap && Number.isFinite(lap.at) && Number.isFinite(lap.minutes)).slice(0, MAX_LAPS)
      : [];

    this.running = false;
    this.endsAt = null;
    // The span of one phase: a length change after it starts must not move its bar.
    this.span = Number.isFinite(data.span) && data.span > 0 ? data.span : this.fullTime();
    this.remaining = this.span;

    const resumable = data.running === true && Number.isFinite(data.endsAt);
    if (resumable) {
      // A session that ran out while the window was closed ends on the first tick.
      this.running = true;
      this.endsAt = data.endsAt;
      this.remaining = Math.max(0, data.endsAt - Date.now());
    } else if (Number.isFinite(data.remaining) && data.remaining > 0) {
      this.remaining = Math.min(data.remaining, this.span);
    }
  }

  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({
        durations: this.durations,
        mode: this.mode,
        longEvery: this.longEvery,
        round: this.round,
        laps: this.laps.slice(0, MAX_LAPS),
        running: this.running,
        endsAt: this.endsAt,
        remaining: this.remaining,
        span: this.span,
      }));
    } catch { /* the timer keeps working without saved state */ }
    this.publish();
  }

  fullTime() {
    return this.durations[this.mode] * 60000;
  }

  tick(cx) {
    if (!this.running) return;
    const left = this.endsAt - Date.now();
    if (left > 0) {
      this.remaining = left;
      cx.notify();
      return;
    }
    this.remaining = 0;
    this.complete(cx);
  }

  complete(cx) {
    const finished = this.mode;
    playSound(CHIME);
    if (finished === "focus") {
      this.laps.unshift({ at: Date.now(), minutes: Math.round(this.span / 60000) });
      if (this.laps.length > MAX_LAPS) this.laps.length = MAX_LAPS;
      this.round += 1;
      const next = this.round % this.longEvery === 0 ? "long" : "short";
      this.mode = next;
      this.span = this.fullTime();
      this.remaining = this.span;
      // Breaks start by themselves; the next focus waits for the person.
      this.running = true;
      this.endsAt = Date.now() + this.remaining;
      notify({ title: "Focus complete", body: `${LABELS[next]} started — ${this.durations[next]} min`, level: "success", timeout: 5000 });
    } else {
      this.mode = "focus";
      this.span = this.fullTime();
      this.remaining = this.span;
      this.running = false;
      this.endsAt = null;
      notify({ title: "Break over", body: "Ready for the next focus session", level: "info", timeout: 5000 });
    }
    this.save();
    cx.notify();
  }

  toggle(cx) {
    if (this.running) {
      this.remaining = Math.max(0, this.endsAt - Date.now());
      this.running = false;
      this.endsAt = null;
    } else {
      if (this.remaining <= 0) { this.span = this.fullTime(); this.remaining = this.span; }
      this.running = true;
      this.endsAt = Date.now() + this.remaining;
    }
    this.save();
    cx.notify();
  }

  reset(cx) {
    this.running = false;
    this.endsAt = null;
    this.span = this.fullTime();
    this.remaining = this.span;
    this.save();
    cx.notify();
  }

  // Moves on without recording a lap: a skipped focus session doesn't count.
  skip(cx) {
    this.mode = this.mode === "focus" ? "short" : "focus";
    this.span = this.fullTime();
    this.remaining = this.span;
    this.endsAt = this.running ? Date.now() + this.remaining : null;
    this.save();
    cx.notify();
  }

  adjust(mode, delta, cx) {
    const previous = this.durations[mode];
    const next = clamp(previous + delta * STEPS[mode], LIMITS[mode]);
    if (next === previous) return;
    // A timer that hasn't started follows the new length; one running or paused keeps its span.
    const untouched = !this.running && this.mode === mode && this.remaining >= this.span;
    this.durations[mode] = next;
    if (untouched) {
      this.span = this.fullTime();
      this.remaining = this.span;
    }
    this.save();
    cx.notify();
  }

  adjustLongEvery(delta, cx) {
    const next = clamp(this.longEvery + delta, LONG_EVERY_LIMITS);
    if (next === this.longEvery) return;
    this.longEvery = next;
    this.save();
    cx.notify();
  }

  defaults(cx) {
    const untouched = !this.running && this.remaining >= this.span;
    this.durations = { ...DEFAULTS };
    this.longEvery = DEFAULT_LONG_EVERY;
    if (untouched) {
      this.span = this.fullTime();
      this.remaining = this.span;
    }
    this.save();
    cx.notify();
  }

  clear(cx) {
    this.laps = [];
    // The round is the cycle that leads to the next long break; clearing history starts it over.
    this.round = 0;
    this.save();
    cx.notify();
  }

  row(label, id, value, t, onDecrease, onIncrease) {
    return h_flex().h(30).justify_between().items_center()
      .child(div().text_size(12.5).text_color(t.muted).child(label))
      .child(h_flex().items_center().h(26).rounded(7).border_1().border_color(t.border).bg(t.background)
        .child(this.small(`minus-${id}`, "minus", t, onDecrease))
        .child(div().w(56).flex().items_center().justify_center().text_size(12).text_color(t.foreground).child(value))
        .child(this.small(`plus-${id}`, "plus", t, onIncrease)));
  }

  small(id, icon, t, action) {
    return div().id(id).size(24).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
      .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_event, cx) => action(cx))
      .child(svg(`mods/pomodoro/${icon}.svg`).size(10));
  }

  button(id, icon, label, t, primary, action) {
    const base = h_flex().id(id).h(32).px(primary ? 14 : 9).gap(6).rounded(8).flex_none().items_center().cursor_pointer()
      .text_color(primary ? t.solid_foreground : t.muted).bg(primary ? t.solid : t.chrome)
      .hover((s) => primary ? s.opacity(0.9) : s.bg(t.hover).text_color(t.foreground))
      .on_click((_event, cx) => action(cx))
      .child(svg(`mods/pomodoro/${icon}.svg`).size(primary ? 13 : 12));
    return label ? base.child(div().text_size(12.5).when(primary, (el) => el.font_semibold()).child(label)) : base;
  }

  render() {
    const t = theme();
    const total = this.span > 0 ? this.span : this.fullTime();
    const remaining = this.running ? Math.max(0, this.endsAt - Date.now()) : this.remaining;
    const progress = total > 0 ? Math.min(1, Math.max(0, (total - remaining) / total)) : 0;
    const accent = this.mode === "focus" ? t.accent : this.mode === "long" ? t.ansi6 : t.ansi4;
    const font = settings().font_family ?? "JetBrains Mono";
    const paused = !this.running && remaining < total;
    const subtitle = this.mode === "focus"
      ? `Round ${(this.round % this.longEvery) + 1} of ${this.longEvery}`
      : "Back to focus when this ends";

    return v_flex().id("pomodoro").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background)
      .border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().font_semibold().child("Pomodoro"))
        .child(div().flex_1())
        .when(this.running, (el) => el.child(div().size(6).rounded_full().bg(accent)))
        .child(div().text_size(11).text_color(t.dim).child(`${this.laps.length} ${this.laps.length === 1 ? "lap" : "laps"}`)))
      .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar().p(12).gap(10)
        .child(v_flex().items_center().gap(9).px(14).py(16).rounded(10).bg(t.surface).border_1().border_color(t.border)
          .child(h_flex().px(8).py(3).rounded_full().bg(t.raised)
            .child(div().text_size(10.5).font_semibold().text_color(accent).child(LABELS[this.mode])))
          .child(div().font_family(font).font_weight(600).text_size(46).text_color(t.foreground).child(clock(remaining)))
          .child(div().w_full().h(6).rounded_full().bg(t.raised)
            .child(div().h(6).rounded_full().bg(accent).w(`${Math.round(progress * 100)}%`)))
          .child(div().text_size(11).text_color(t.dim).child(subtitle))
          .child(h_flex().items_center().gap(6)
            .child(this.button("pomodoro-toggle", this.running ? "pause" : "play", this.running ? "Pause" : paused ? "Resume" : "Start", t, true, (cx) => this.toggle(cx)))
            .child(this.button("pomodoro-reset", "reset", "Reset", t, false, (cx) => this.reset(cx)))
            .child(this.button("pomodoro-skip", "skip", "Skip", t, false, (cx) => this.skip(cx)))))
        .child(v_flex().p(12).gap(4).rounded(10).bg(t.surface).border_1().border_color(t.border)
          .child(h_flex().h(22).justify_between().items_center()
            .child(div().text_size(10.5).font_semibold().text_color(t.dim).child("LENGTHS"))
            .child(div().id("pomodoro-defaults").px(6).h(20).flex().items_center().rounded(5).cursor_pointer()
              .text_size(10.5).text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click((_event, cx) => this.defaults(cx)).child("Reset")))
          .child(this.row("Focus", "focus", `${this.durations.focus} min`, t, (cx) => this.adjust("focus", -1, cx), (cx) => this.adjust("focus", 1, cx)))
          .child(this.row("Short break", "short", `${this.durations.short} min`, t, (cx) => this.adjust("short", -1, cx), (cx) => this.adjust("short", 1, cx)))
          .child(this.row("Long break", "long", `${this.durations.long} min`, t, (cx) => this.adjust("long", -1, cx), (cx) => this.adjust("long", 1, cx)))
          .child(this.row("Long break every", "long-every", `${this.longEvery} laps`, t, (cx) => this.adjustLongEvery(-1, cx), (cx) => this.adjustLongEvery(1, cx))))
        .child(v_flex().gap(2)
          .child(h_flex().h(24).px(8).justify_between().items_center()
            .child(h_flex().gap(6).items_center()
              .child(div().font_semibold().text_size(12.5).child("Laps"))
              .child(div().text_size(11).text_color(t.dim).child(String(this.laps.length))))
            .when(this.laps.length > 0, (el) => el.child(div().id("pomodoro-clear").px(6).h(20).flex().items_center().rounded(5).cursor_pointer()
              .text_size(10.5).text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click((_event, cx) => this.clear(cx)).child("Clear"))))
          .when(this.laps.length === 0, (el) => el.child(div().p(8).text_size(11.5).text_color(t.dim).child("No laps yet — finish a focus session to record one.")))
          .children(this.laps.map((lap, index) => h_flex().id(`pomodoro-lap-${lap.at}-${index}`).h(26).px(8).gap(8).rounded(6).items_center().hover((s) => s.bg(t.hover))
            .child(svg("mods/pomodoro/check.svg").size(12).flex_none().text_color(t.done))
            .child(div().text_size(11).text_color(t.dim).child(`#${this.laps.length - index}`))
            .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(stamp(lap.at)))
            .child(div().text_size(11).text_color(t.dim).child(`${lap.minutes} min`))))));
  }
}
