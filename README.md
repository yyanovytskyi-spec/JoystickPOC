# Joystick Browser API POC

React/Vite POC for testing one and two joysticks connected to the same laptop using browser APIs.

## Run

```sh
npm install
npm run dev
```

Open http://127.0.0.1:5173.

## What To Test

1. Connect one joystick and press any button or move a stick.
2. Confirm it appears in the `Joystick 1` panel.
3. Move the stick and confirm `Raw axes`, `Normalized axes`, and the red dot update.
4. Press buttons and confirm the pressed count changes.
5. Connect a second joystick.
6. Confirm it appears in the `Joystick 2` panel and moves independently.
7. Use `W/A/S/D` to control the first joystick panel without hardware.
8. Use arrow keys to control the second joystick panel without hardware.
9. Click `Connect HID device`, select the same physical device if available, and check whether HID input reports increase while moving controls.

## Decision Criteria

Use Gamepad API as the main implementation if both joysticks appear as separate Gamepad entries, axes/buttons update reliably, and normalized axes return to `0` near center.

Investigate WebHID parsing only if a joystick is visible through WebHID but not Gamepad API, Gamepad API misses required axes/buttons, two devices collapse into one Gamepad entry, or vendor-specific controls are needed.

## Current Recommendation

Gamepad API should remain the primary path for this POC. WebHID is useful as diagnostics and as a fallback for specific hardware that does not map cleanly to the browser Gamepad model.
