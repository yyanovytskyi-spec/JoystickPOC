# Multi-Tab Joystick Ownership Plan

## Goal

Allow the future app to run in two browser tabs so that:

- `Joystick 1` controls the first tab
- `Joystick 2` controls the second tab

The solution should be implemented at the application level on top of the browser Gamepad API, because multiple tabs of the same origin can usually access the same `navigator.getGamepads()` data.

## Recommended Architecture

Use three layers together:

1. `Gamepad API` for reading physical joystick state
2. `BroadcastChannel` for same-origin tab-to-tab communication
3. `Web Locks API` for exclusive ownership of a logical joystick slot

## Core Idea

Each tab does **not** own a physical browser device automatically.
Instead, each tab owns a **logical slot**:

- `slot-1`
- `slot-2`

Then the app maps:

- `slot-1 -> first connected joystick`
- `slot-2 -> second connected joystick`

For the first implementation, the mapping can be based on sorted `gamepad.index`.
Later, if needed, it can be upgraded to a more stable mapping with `gamepad.id`.

## Implementation Plan

### Step 1. Introduce Tab Identity

Generate a unique `tabId` when the app starts.

Requirements:

- create one random ID per tab session
- keep it only in memory
- expose it in debug UI

Expected result:

- every open tab can identify itself uniquely

Current POC status:

- implemented
- `tabId` is generated once per opened tab session
- displayed in debug UI

### Step 2. Introduce Logical Slot Mode

Add a concept of tab role:

- `slot-1`
- `slot-2`
- optional `unassigned`

Recommended sources for slot selection:

1. URL query parameter, for example `?slot=1` and `?slot=2`
2. fallback UI buttons such as `Take Joystick 1` and `Take Joystick 2`

Expected result:

- each tab knows which joystick slot it wants to own

Current POC status:

- implemented
- URL query parameter `?slot=1|2` is supported
- fallback UI switcher is available inside the app

### Step 3. Add BroadcastChannel Coordination

Create one shared channel, for example:

- `new BroadcastChannel("joystick-tab-coordination")`

Broadcast events such as:

- `hello`
- `slot-claimed`
- `slot-released`
- `heartbeat`

Payload should include:

- `tabId`
- `slot`
- timestamp

Expected result:

- tabs can see each other
- tabs can show ownership state in UI

Current POC status:

- implemented partially
- `BroadcastChannel("joystick-tab-coordination")` is active
- tabs exchange `hello`, `presence`, `slot-intent`, and `goodbye`
- peer tabs are visible in debug UI together with their requested slot
- heartbeat is intentionally postponed to Step 7

### Step 4. Add Web Locks for Exclusive Ownership

Use `navigator.locks.request()` to guarantee that only one tab owns a slot at a time.

Lock names:

- `joystick-slot-1`
- `joystick-slot-2`

Behavior:

- tab requests the lock for its selected slot
- if lock is granted, tab becomes the owner
- if lock is not available, tab shows that the slot is already taken

Expected result:

- no two tabs can own the same logical joystick slot

Current POC status:

- implemented
- `navigator.locks.request(lockName, { ifAvailable: true })` is used
- `slot-1` and `slot-2` now have real exclusive ownership
- UI shows whether the current tab owns the slot or whether it is already taken

### Step 5. Filter Gamepads by Slot

Update the existing Gamepad layer so the tab only uses the joystick assigned to its slot.

For the first version:

- sort connected gamepads by `gamepad.index`
- `slot-1` reads the first connected gamepad
- `slot-2` reads the second connected gamepad

Expected result:

- first tab ignores joystick 2
- second tab ignores joystick 1

Current POC status:

- implemented
- `slot-1` reads only the first connected physical gamepad
- `slot-2` reads only the second connected physical gamepad
- physical gamepad routing is applied only when the slot lock is owned by the tab
- keyboard fallback remains available in both panels as an independent input layer

### Step 6. Add Ownership UI

Add explicit status in the interface:

- current `tabId`
- current slot
- slot ownership state
- whether another tab already owns the selected slot
- which physical joystick is currently mapped to the slot

Recommended labels:

- `This tab owns Joystick 1`
- `Joystick 2 is owned by another tab`
- `Waiting for Joystick 2`

Expected result:

- user can understand what each tab is doing

Current POC status:

- implemented
- main joystick panels now show explicit ownership states
- labels include owned, taken, pending, inactive, and waiting
- each panel shows whether this tab can control that joystick and which device is mapped

### Step 7. Add Heartbeat and Release Logic

While a tab owns a slot, it should periodically broadcast heartbeat messages.

Also release ownership on:

- `beforeunload`
- manual release button

If another tab stops receiving heartbeat for a timeout window, it may retry ownership acquisition.

Expected result:

- ownership recovers when a tab is closed or crashes

Current POC status:

- implemented partially
- owner tabs now send periodic `heartbeat` messages over `BroadcastChannel`
- stale peers are cleaned up after a timeout window
- manual `Release slot` and `Retry slot` actions are available in UI
- `slot-released` is broadcast when a held slot is released
- lock recovery on stale heartbeat is not yet automatic; retry is manual in the current POC

### Step 8. Add Reconnect and Reassignment Handling

If a joystick disconnects and reconnects:

- keep slot ownership in the tab
- remap the slot to the correct physical joystick again
- if no suitable joystick exists, show `waiting` state

For the first version, reassignment can still be based on sorted connected order.

Expected result:

- reconnect does not break multi-tab behavior completely

Current POC status:

- implemented partially
- slot ownership survives disconnect because it is tied to the tab lock, not to the current `Gamepad`
- routing card now remembers the last mapped device while the slot is waiting
- when a different device becomes mapped after reconnect, the UI shows reassignment details
- reassignment is still based on connected order, not yet on stable `gamepad.id` recovery rules

### Step 9. Add Optional Stable Mapping Upgrade

If sorted order by `index` is not reliable enough for the real hardware setup, introduce stable mapping metadata:

- `slot-1 -> { gamepad.id, lastKnownIndex }`
- `slot-2 -> { gamepad.id, lastKnownIndex }`

Then recover by `id` first and `index` second.

Expected result:

- better resilience to reconnects and device reorder

Current POC status:

- implemented
- slot routing now prefers previously seen `gamepad.id`
- if `gamepad.id` is unavailable in the current connected set, routing falls back to `lastKnownIndex`
- only after those checks does the app fall back to connected order by slot

### Step 10. Test Matrix

Test at least these scenarios:

1. one tab open, one joystick connected
2. two tabs open, two joysticks connected
3. second tab tries to take an already owned slot
4. one tab closes while holding a slot
5. joystick disconnects and reconnects
6. both joysticks already connected before opening tabs
7. tabs opened in reverse order

## Recommended Order Of Real Implementation

Implement in this order:

1. `tabId`
2. slot selection
3. `BroadcastChannel`
4. `Web Locks`
5. slot-based gamepad filtering
6. ownership UI
7. heartbeat and unload cleanup
8. reconnect handling

## Notes

- For the first production-like version, prefer explicit slot ownership over automatic guessing.
- Do not rely only on browser focus for deciding which tab gets which joystick.
- Keep keyboard control independent from tab ownership unless the product requires keyboard ownership rules too.

## Current Recommendation

The best first implementation for this project is:

- explicit tab slot selection
- exclusive ownership via `Web Locks API`
- state sharing via `BroadcastChannel`
- joystick selection by sorted `gamepad.index`

This is the smallest reliable solution that fits the current React POC and can later be extended without rewriting the architecture.
