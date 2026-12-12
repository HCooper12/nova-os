# Keeping Nova running when the MacBook is shut

12 Dec 2026. His yes to "write up options for keeping Nova running when your
MacBook is shut", after the Grok Bot ad ("Most AI agents die when you close
your laptop"). Grok Bot and Claude Duet avoid that by giving each agent its
own cloud computer. This study asks what the same fix looks like for Nova.

## The problem, measured

- Nova's server runs on his MacBook Pro (M1 Pro, 16 GB) under launchd.
- `pmset -g custom`: on **battery the Mac sleeps after 1 minute idle**; on
  the **charger it never sleeps** (`sleep 0`, his earlier setting). Closing
  the lid sleeps the Mac either way, because macOS keeps a shut MacBook awake
  only with an external display attached.
- Server log, 12 Nov to 12 Dec (`~/Library/Logs/nova-os-server.log`): while
  the server is up it logs about once a second (median gap 1 s). Silent
  stretches longer than 30 minutes add up to **237 hours of the 720 (about a
  third)**. Stretches longer than an hour add up to 139 hours. Most fall
  between midnight and 6 a.m. his time. The longest was 8.3 hours, from 23:09
  on 19 Nov.
- Cross-check: two of those silent stretches (11 Dec afternoon, and 00:58 to
  07:50 on 12 Dec) match the power log. The Mac was asleep, waking for a few
  seconds at a time (100 brief wakes between midnight and 8 a.m. on 12 Dec).
- Caveats: an awake but idle server also logs nothing, so some of the 237
  hours may be quiet rather than asleep. Only two stretches were checked,
  because the power log only goes back to the 11 Dec restart.

### What stops while the Mac sleeps

Everything that needs the server:
- Voice turns (the iPhone records and the Mac transcribes), Ask Nova, Coach.
- Scheduled work: the vault guard's 5-minute check, alerts, background plan
  and project jobs, warming the morning brief.

His phone shows the last cached data. Writes made in the app wait in its
outbox, and HealthKit catches up once the Mac wakes. So nothing is lost, but
nothing new happens.

## Options

### A. Change how the MacBook sleeps (free)

- **A1. On the charger, lid open, overnight.** The charger setting already
  says never sleep, so Nova stays up all night. The screen turns itself off.
  Cost: nothing. Catch: it's a habit, and most dark hours are overnight,
  which is exactly when this applies.
- **A2. `sudo pmset -a disablesleep 1`.** The Mac never sleeps, even shut and
  on battery. Rejected: shut in a bag it runs hot and drains the battery.
- **A3. Scheduled wakes** (`pmset repeat`). These give minutes, not hours.
  Useful for one job at a set time, not for keeping Nova reachable.

### B. An always-on Mac at home runs Nova; the MacBook becomes a client

- **Cost:** a new base Mac mini (M6, 16 GB, 256 GB) is listed at A$1,449 by
  one Australian retailer (Macfixit). Apple's own price is not confirmed. A
  second-hand Apple-silicon mini would cost less (not priced). Power use is a
  few watts.
- **What moves:**
  - the server, `server/data`, and the vault guard;
  - Tailscale and the app's server address, plus the Shortcuts that use a
    direct tailnet IP and the native shell's allowed domain;
  - the local model and speech (fine on 16 GB);
  - the Claude Code login, the `~/.nova-browser` sign-ins and the Mail rule
    for rewards emails;
  - the vault, which reaches the mini through iCloud and needs Keep
    Downloaded, the same trap the vault guard watches for.
- **What does not move:** the Mac portal and Clicky's Mac hand control the
  Mac they run on. They would need pointing at the MacBook over the tailnet,
  or they would control the mini instead.
- **Rule:** only one Mac runs the server. The MacBook keeps Obsidian and
  syncs as it does now.
- **Work:** one or two sessions of mine, plus about an hour of his at the
  mini for the sign-ins only he can do (Apple ID, Tailscale, Claude,
  Instagram).

### C. A cloud server (rejected)

The vault lives in iCloud on a Mac, and Linux has no iCloud Drive. Health,
Calendar, Reminders, Mail, local speech and the local model all need macOS.
This would mean a large rewrite and his data on someone else's computer,
for roughly US$10 to 40 a month.

### D. A small cloud relay for while the Mac sleeps (rejected)

The app already queues its writes, and HealthKit catches up on wake. A relay
would add a public door for very little.

## Recommendation

1. **Now:** A1, starting tonight. It's free.
2. **Measure exactly:** have the server write one "awake" line every 5
   minutes, so the next count separates asleep from quiet. This is a small
   change (append-only, pruned at 60 days).
3. **In two weeks:** count again. If Nova still goes dark when he reaches for
   it, B. Not C or D.
