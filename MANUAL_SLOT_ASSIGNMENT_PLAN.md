# Manual Slot Assignment Plan

## Goal

Add the ability to explicitly assign a physical joystick to a logical slot:

- `slot-1`
- `slot-2`

instead of relying only on connected order such as:

- first connected gamepad -> `slot-1`
- second connected gamepad -> `slot-2`

This plan is intended to build on top of the current multi-tab ownership POC.

## Why This Is A Good Idea

Manual assignment is usually better than pure index-based routing when:

- devices reconnect in a different order
- multiple controllers have similar names
- identical controllers are used
- the browser changes `gamepad.index`
- users need predictable ownership and recovery

## Recommended Product Strategy

Use a hybrid approach:

1. keep auto-assignment as the default fallback
2. allow manual override per slot
3. support “assign by button press” as the preferred UX

This gives a good balance between:

- simple default behavior
- explicit recovery when hardware order changes

## Assignment Modes

Each slot should have one of these modes:

1. `auto`
2. `manual`
3. optional `waiting-for-input`

### Auto

The app uses the current fallback logic:

- prefer known `gamepad.id`
- then `lastKnownIndex`
- then connected order by slot

### Manual

The app routes a specific physical joystick to the slot based on stored assignment metadata.

### Waiting For Input

The app is in assignment mode and waits for the user to press a button or move an axis on the desired controller.

## Data Model

For each slot, store:

- `mode`: `auto` or `manual`
- `preferredGamepadId`
- `preferredGamepadLabel`
- `lastKnownIndex`
- `assignedAt`

Optional:

- `assignmentSource`: `auto`, `manual-select`, or `button-press`

## Recommended UX

### Option A. Assign By Button Press

This is the best UX.

Flow:

1. user clicks `Assign controller to slot-1`
2. UI shows `Press any button on the desired controller`
3. app listens for the first gamepad that changes:
   - button pressed
   - axis moved above a threshold
4. that controller becomes assigned to the slot

Benefits:

- avoids confusing raw `gamepad.id` strings
- works even when two controllers have nearly identical names
- easier for non-technical users

### Option B. Manual Dropdown Selection

Fallback or secondary UX.

Show a list of currently connected gamepads with labels like:

- `Gamepad 0 - Xbox Wireless Controller`
- `Gamepad 1 - DualSense Wireless Controller`

Benefits:

- useful for debugging
- good backup when button-press assignment is inconvenient

### Option C. Clear Assignment

Add a control:

- `Return slot to auto`

This removes manual binding and lets the slot use normal fallback routing again.

## Routing Rules

When slot ownership is already acquired by a tab:

1. if slot mode is `manual`:
   - try to find matching `preferredGamepadId`
   - if not found, try `lastKnownIndex`
   - if still not found, show `waiting for assigned controller`
   - do not silently jump to a different joystick unless the user switches back to `auto`

2. if slot mode is `auto`:
   - use the current stable fallback logic already implemented

This is important: manual mode should be strict, otherwise it stops being trustworthy.

## Multi-Tab Ownership Interaction

Assignment must remain scoped to the slot owner tab logic:

- only the tab that owns `slot-1` can assign or change its controller
- only the tab that owns `slot-2` can assign or change its controller

Other tabs may display the current assigned controller as read-only state if needed.

## Implementation Plan

### Step 1. Add Slot Assignment State

Introduce per-slot assignment state in React:

- mode
- preferredGamepadId
- preferredGamepadLabel
- lastKnownIndex

Expected result:

- the app can distinguish auto routing from explicit manual routing

Current POC status:

- implemented
- per-slot assignment state exists in React for `slot-1` and `slot-2`
- fields include `mode`, `preferredGamepadId`, `preferredGamepadLabel`, `lastKnownIndex`, `assignedAt`, and `assignmentSource`
- current state is initialized in memory only and exposed in debug UI

### Step 2. Add Assignment UI

Add UI controls near each slot:

- `Assign controller`
- `Return to auto`
- optional dropdown for connected controllers

Expected result:

- user can explicitly change slot routing

Current POC status:

- implemented partially
- `Assign controller` and `Return to auto` controls exist for the active slot
- `Assign controller` currently moves the slot into `waiting-for-input`
- actual controller capture by button press is still pending for Step 3

### Step 3. Add Button-Press Detection Mode

When assignment mode starts:

- watch all connected gamepads
- detect the first meaningful input event

Recommended thresholds:

- button value > `0.5`
- axis absolute value > `0.5`

Expected result:

- user can assign a controller by interacting with it

Current POC status:

- implemented
- when a slot enters `waiting-for-input`, the app watches connected gamepads
- the first gamepad with button value above `0.5` or axis movement above `0.5` becomes assigned
- successful capture switches the slot into `manual` mode

### Step 4. Persist Manual Assignment In Memory

Once selected, store:

- `preferredGamepadId`
- `preferredGamepadLabel`
- `lastKnownIndex`
- mode = `manual`

Expected result:

- the slot now prefers the explicitly assigned controller

Current POC status:

- implemented
- successful assignment stores `preferredGamepadId`, `preferredGamepadLabel`, `lastKnownIndex`, `assignedAt`, and `assignmentSource`
- manual assignment metadata remains in React state for the lifetime of the page
- when the same assigned controller is seen again, `lastKnownIndex` and label are refreshed in memory

### Step 5. Update Routing Logic

Update the current slot routing logic:

- if mode is `manual`, route only the assigned device
- if assigned device is absent, show waiting state
- if mode is `auto`, use current fallback routing

Expected result:

- manual assignment truly controls the slot behavior

Current POC status:

- implemented
- when slot mode is `manual`, routing now prefers only the assigned controller
- lookup order in manual mode is:
  1. `preferredGamepadId`
  2. `lastKnownIndex`
- if neither match is present, the slot waits for the assigned controller instead of silently switching to another one

### Step 6. Add Reconnect Recovery

If the assigned controller disconnects:

- keep the slot in `manual`
- show `waiting for assigned controller`

If it reconnects:

- remap by `preferredGamepadId`
- fallback to `lastKnownIndex` only if needed

Expected result:

- manual mapping survives unplug/replug much better

### Step 7. Add Status UI

Show slot assignment state clearly:

- `Auto routing`
- `Assigned manually`
- `Waiting for assigned controller`
- assigned controller label

Expected result:

- user can understand the current slot-controller relationship at a glance

Current POC status:

- implemented
- manual assignment card now shows a clear status badge for `auto`, `manual`, and `waiting-for-input`
- the card also displays a human-readable summary, assignment metadata, and recovery notes

### Step 8. Add Optional Persistence

Decide whether assignment should survive page reload.

Options:

1. in-memory only
2. `sessionStorage`
3. `localStorage`

Recommended order:

- start with in-memory only
- upgrade to `sessionStorage` if reload persistence is needed

Expected result:

- predictable behavior across refreshes if desired

## Recommended First Version

For the first implementation, I recommend:

1. add per-slot assignment state
2. add `Assign controller`
3. implement assignment by button press
4. add `Return to auto`
5. make manual mode strict

Skip persistent storage until the in-browser behavior feels correct.

## Test Matrix

Test these scenarios:

1. assign controller A to `slot-1`
2. assign controller B to `slot-2`
3. disconnect controller A
4. reconnect controller A
5. reconnect controllers in reverse order
6. switch `slot-1` back to auto
7. open two tabs and ensure only the owner tab can change assignment
8. try assignment when two identical controllers are connected

## Recommendation

This feature is worth doing.

For a real product, explicit slot assignment is more reliable and more understandable than pure index-based routing.

The strongest UX is:

- auto routing by default
- manual override available
- assignment by pressing a button on the desired controller
