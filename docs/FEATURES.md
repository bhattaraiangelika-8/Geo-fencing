# Herd Watch: feature walkthrough

Screenshots of every feature of the livestock geo-fencing system, taken with the **real field-test data** from cattle unit `C1`: 384 LoRa packets, one fence breach.

- **Screens:** the web app (React + Leaflet) talking to the Django backend.
- **Browser theme:** dark mode, which the app picks up from the system setting.
- **Base map:** satellite imagery unless a caption says otherwise.

## Contents

1. [How the real data gets here](#1-how-the-real-data-gets-here)
2. [Sign in](#2-sign-in)
3. [Live map](#3-live-map)
4. [Map tools: locate cattle, whole field, highlight, base map](#4-map-tools)
5. [Replay: the field test played back](#5-replay-the-field-test-played-back)
6. [Fences](#6-fences)
7. [Animals](#7-animals)
8. [Alerts](#8-alerts)
9. [Simulation](#9-simulation)
10. [What on screen comes from the device](#10-what-on-screen-comes-from-the-device)

---

## 1. How the real data gets here

```
Cattle unit (GPS + LoRa)  ──433 MHz──▶  Receiver (ESP32 + LCD)  ──WiFi──▶  Django /api/readings  ──▶  PostgreSQL
      "C1,27.724109,85.544282"            shows INSIDE/OUTSIDE,          stores time, position,        Reading,
                                          queues packets offline         distance, RSSI, SNR,          Alert tables
                                                                         opens/closes alerts
```

The field test in these screenshots came from the receiver's Serial log (`geo fence.txt`). It was loaded with:

```sh
python manage.py import_serial_log "geo fence.txt" --tag C1 --start "2026-11-21 14:00:00" --interval 1
```

- **Fence:** "Field test site", a 50 m circle at **27.724076, 85.544278**. I worked out this centre from the distances in the log, because the centre written in the firmware is about 21 km away. With it, the server's inside/outside verdict matches the receiver's `STATUS` line on all 384 packets.
- **Timestamps:** the log has no clock, so the times are a placeholder: 21 Nov 2026 from 14:00:00, one packet per second. The order of the packets and the gaps between them are real; the clock time is not.
- **"No signal":** the data is historical, so the live screens show C1 as "No signal" (no packet in the last 60 s). Replay shows it as it happened.

---

## 2. Sign in

![Sign-in screen](screenshots/01-sign-in.jpg)

Session sign-in with Django accounts. The dashed yellow polygon is the app's motif: fences are drawn as high-visibility survey tape.

---

## 3. Live map

![Live map with the real device data](screenshots/02-live-map-real-data.jpg)

The main screen.

- **Left rail:** links to each page.
- **Top-right chip:** station status. "Silent" here, because the last packet is from the field test.
- **Map:** the fence is drawn as survey tape with its name on the top edge, and everything outside it is dimmed.
- **C1:** shown as an ear tag at its last reported position.
- **Side panel:** the herd list and the latest alerts.

![Animal selected, showing its details](screenshots/03-live-map-animal-details.jpg)

Clicking an animal (on the map or in the list) opens its details:

- position (latitude, longitude);
- fence;
- distance from the fence centre;
- time of the last packet;
- satellites;
- RSSI.

The **Replay** and **Alerts** buttons open those pages filtered to this animal.

Ear-tag colours:

| Colour | Meaning |
|---|---|
| Green | inside the fence |
| Red, pulsing | outside the fence |
| Grey | no packet in the last 60 s |

The status is always written next to the tag too, so colour isn't the only signal.

---

## 4. Map tools

The four controls at the top-right of every map.

### Highlight field

| On (default) | Off |
|---|---|
| ![Highlight on](screenshots/02-live-map-real-data.jpg) | ![Highlight off](screenshots/04-highlight-field-off.jpg) |

**Highlight field** dims everything outside the fences, so the pasture stands out against the satellite image even where the terrain makes the fence line hard to see.

### Satellite / Map

![Street map base](screenshots/05-street-map.jpg)

Switch between satellite imagery (Esri World Imagery) and the street map (OpenStreetMap). The choice is remembered in the browser.

### Locate cattle and Whole field

| Zoomed out | After **Locate cattle** |
|---|---|
| ![Zoomed out](screenshots/06-zoomed-out.jpg) | ![After Locate cattle](screenshots/07-locate-cattle.jpg) |

- **Locate cattle** flies the map to the herd, or to the selected animal.
- **Whole field** zooms to fit every fence.

---

## 5. Replay: the field test played back

Replay loads stored readings by device and time window, and plays them back at 1×, 10× or 60×. Gaps longer than a minute are skipped.

### Start of the session

![Replay at the start of the session](screenshots/08-replay-session-start.jpg)

- **Map:** the dashed dark line with a white outline is C1's whole route. The white dot marks where it started, and the red ring marks where the breach alert fired.
- **Charts:**
  - **Distance from fence centre.** The dashed line is the 50 m fence. The red band is the time C1 was outside.
  - **Signal strength (RSSI).**
- **Summary card:**
  - session 6 min 23 s;
  - 384 readings;
  - 1 min 31 s outside (24%);
  - farthest point 56.4 m;
  - RSSI from −124 to −71 dBm;
  - 1 breach alert.

### The breach

![Replay at the breach, with a chart tooltip](screenshots/09-replay-breach-tooltip.jpg)

Clicking **Left the fence 02:04:03 PM** (or the red ring on the map) jumps to the breach.

- **Ear tag:** C1 turns red and the status card says **Outside**.
- **Chart tooltip:** hovering a chart shows the reading at that moment, for example 55.9 m outside, RSSI −121 dBm, SNR 0.5 dB.
- **Seeking:** clicking or dragging on a chart moves the playhead there.

![Close-up of the trail at the breach](screenshots/10-replay-breach-trail-closeup.png)

The played part of the trail is coloured green while inside and red once C1 crosses the fence.

### End of the session

![Replay at the end of the session](screenshots/11-replay-session-end.jpg)

![Close-up of the full trail](screenshots/12-replay-full-trail-closeup.png)

At the end of the session the full path is coloured. C1 walked from the middle of the field to its eastern edge, went about 6 m past the fence for 91 seconds, and came back. The RSSI chart shows the signal falling to around −120 dBm while it was outside, which is useful for judging LoRa range.

**CSV** exports the loaded readings: time, tag, lat, lon, inside, distance, RSSI, SNR.

---

## 6. Fences

![Fences page](screenshots/13-fences-list.jpg)

Every fence shows:

- its area;
- its perimeter;
- its shape;
- the animals assigned to it.

**Delete** is disabled while animals still use the fence, and hovering it says why. Clicking a fence's name flies the map to it.

### Edit a circle fence

![Editing the circle fence](screenshots/14-fence-edit-circle.jpg)

- **Moving and resizing:** drag the centre marker to move the circle and the edge marker to resize it, or type the radius in metres. Area and perimeter update as you go.
- **Changing shape:** a fence can be switched to a drawn boundary that keeps the same outline.
- **When it takes effect:** a new shape applies from the next packet. Stored readings keep the inside/outside they were given.

### Draw a boundary

![Drawing a new boundary](screenshots/15-fence-draw-boundary.jpg)

**Draw boundary**: click each corner, then click the first corner again to close the shape.

- Drag a corner to move it.
- Drag a midpoint to add a corner.
- Right-click a corner to remove it.

For a drawn boundary, distance is measured to the nearest edge. The shape here is an example and was not saved.

---

## 7. Animals

![Animals page](screenshots/16-animals.jpg)

The herd register.

- **Register:** add an animal with the tag its cattle unit sends over LoRa (e.g. `C1`). The tag must match exactly, or the server rejects that animal's packets.
- **Each row shows:** status, time of the last packet, and number of stored readings.
- **Actions:**
  - click the name to rename it;
  - use the dropdown to move it to another fence;
  - **Locate** opens it on the live map;
  - **Replay** opens its stored data;
  - **Delete** asks twice, because it also deletes the animal's readings.

---

## 8. Alerts

![Alerts page](screenshots/17-alerts.jpg)

Every fence breach, newest first. You can filter by animal and by state (still outside / returned).

- **Opening and closing:** an alert opens after 3 readings in a row outside the fence and closes after 3 back inside. This stops GPS jitter at the edge from causing false alarms.
- **Columns:** when the animal left, when it returned, how long it was out, and where it crossed.
- **Replay** opens the 10 minutes around the breach.

---

## 9. Simulation

![Simulation running](screenshots/18-simulation.jpg)

Three virtual cows for testing without hardware, around a 50 m test fence:

| Cow | Behaviour |
|---|---|
| Wanderer (`SIM-1`) | goes far out |
| Homebody (`SIM-2`) | stays inside |
| Edge grazer (`SIM-3`) | hovers near the edge |

- **Same logic as real data:** they go through the same fence and alert code as real packets.
- **Kept apart:** they are stored separately and never appear in the live map, replay or alerts.
- **Breach banner:** the red banner at the top-left lists every animal that is outside, each with a **Locate** button. The live map shows the same banner.

---

## 10. What on screen comes from the device

| On screen | Source | Taken as-is or derived |
|---|---|---|
| Positions, map trail | `Received Packet: lat,lon` | As-is |
| RSSI chart, RSSI values | `RSSI:` | As-is |
| SNR (tooltip, status card) | `SNR:` | As-is |
| Distance chart and values | lat/lon and the fence centre | **Recalculated** by the server. Within about 0.3 m of the logged `Distance from Centre` on average. |
| Inside/outside colours and shading | distance compared with the 50 m radius | **Recalculated.** Matches the logged `STATUS` on all 384 packets. |
| Time axis and clock times | not in the log | **Placeholder:** start time + 1 s per packet |
| Breach alert 14:04:03 to 14:05:34 | 3 readings in a row outside / inside | Derived by the server's alert rule |
| Time outside, session length | count of readings × 1 s | Derived; only correct if the transmitter sent one packet per second |
