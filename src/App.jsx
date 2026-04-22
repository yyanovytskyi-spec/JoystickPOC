import { useEffect, useState } from "react";

const browserSupport = {
  gamepad: "getGamepads" in navigator,
  webhid: "hid" in navigator,
};

const EMPTY_GAMEPAD = {
  axes: [],
  buttons: [],
  connected: false,
  id: "",
  index: null,
  normalizedAxes: [],
};

const AXIS_DEADZONE = 0.08;

function formatAxis(value) {
  return Number(value).toFixed(3);
}

function clamp(value, min = -1, max = 1) {
  return Math.min(Math.max(value, min), max);
}

function normalizeAxis(value, deadzone = AXIS_DEADZONE) {
  const clampedValue = clamp(value);
  const magnitude = Math.abs(clampedValue);

  if (magnitude < deadzone) {
    return 0;
  }

  const normalizedMagnitude = (magnitude - deadzone) / (1 - deadzone);
  return Number((Math.sign(clampedValue) * normalizedMagnitude).toFixed(4));
}

function createGamepadSnapshot(gamepad) {
  if (!gamepad) {
    return EMPTY_GAMEPAD;
  }

  const rawAxes = gamepad.axes.map((axis) => Number(clamp(axis).toFixed(4)));

  return {
    axes: rawAxes,
    buttons: gamepad.buttons.map((button) => ({
      pressed: button.pressed,
      touched: button.touched,
      value: Number(button.value.toFixed(4)),
    })),
    connected: gamepad.connected,
    id: gamepad.id,
    index: gamepad.index,
    normalizedAxes: rawAxes.map((axis) => normalizeAxis(axis)),
  };
}

function getConnectedGamepads() {
  if (!browserSupport.gamepad) {
    return [];
  }

  return navigator
    .getGamepads()
    .filter((gamepad) => gamepad?.connected)
    .sort((left, right) => left.index - right.index);
}

function createGamepadSnapshots() {
  return getConnectedGamepads().map(createGamepadSnapshot);
}

function useGamepads() {
  const [gamepads, setGamepads] = useState(() => createGamepadSnapshots());

  useEffect(() => {
    if (!browserSupport.gamepad) {
      return undefined;
    }

    let frameId = null;

    function updateGamepad() {
      setGamepads(createGamepadSnapshots());
      frameId = requestAnimationFrame(updateGamepad);
    }

    function handleConnectionChange() {
      setGamepads(createGamepadSnapshots());
    }

    window.addEventListener("gamepadconnected", handleConnectionChange);
    window.addEventListener("gamepaddisconnected", handleConnectionChange);
    frameId = requestAnimationFrame(updateGamepad);

    return () => {
      window.removeEventListener("gamepadconnected", handleConnectionChange);
      window.removeEventListener("gamepaddisconnected", handleConnectionChange);

      if (frameId) {
        cancelAnimationFrame(frameId);
      }
    };
  }, []);

  return gamepads;
}

function ApiStatus({ detail, label, supported }) {
  return (
    <div className="status-tile">
      <span className="status-label">{label}</span>
      <strong>{supported ? "Supported" : "Unavailable"}</strong>
      {detail ? <small>{detail}</small> : null}
    </div>
  );
}

function JoystickPanel({ gamepad = EMPTY_GAMEPAD, number, variant = "primary" }) {
  const x = gamepad.normalizedAxes[0] ?? 0;
  const y = gamepad.normalizedAxes[1] ?? 0;
  const pressedButtons = gamepad.buttons
    .map((button, index) => (button.pressed ? index : null))
    .filter((index) => index !== null);
  const dotStyle = {
    transform: `translate(calc(-50% + ${x * 42}%), calc(-50% + ${y * 42}%))`,
  };

  return (
    <article className={`panel ${gamepad.connected ? "is-connected" : ""}`}>
      <div className="panel-header">
        <div>
          <h2>Joystick {number}</h2>
          <p>{gamepad.connected ? gamepad.id : "Waiting for device"}</p>
        </div>
        <span className="device-index">
          {gamepad.connected ? `#${gamepad.index}` : `#${number}`}
        </span>
      </div>

      <div className="stick-stage" aria-label={`Joystick ${number} movement area`}>
        <div className="stick-origin" />
        <div
          className={`stick-dot ${variant === "secondary" ? "alt" : ""}`}
          style={dotStyle}
        />
      </div>

      <dl className="metrics">
        <div>
          <dt>Raw axes</dt>
          <dd>
            {gamepad.connected && gamepad.axes.length
              ? gamepad.axes.map(formatAxis).join(", ")
              : "-"}
          </dd>
        </div>
        <div>
          <dt>Normalized axes</dt>
          <dd>
            {gamepad.connected && gamepad.normalizedAxes.length
              ? gamepad.normalizedAxes.map(formatAxis).join(", ")
              : "-"}
          </dd>
        </div>
        <div>
          <dt>Buttons</dt>
          <dd>
            {gamepad.connected
              ? `${pressedButtons.length}/${gamepad.buttons.length} pressed`
              : "-"}
          </dd>
        </div>
        <div>
          <dt>Deadzone</dt>
          <dd>{gamepad.connected ? AXIS_DEADZONE.toFixed(2) : "-"}</dd>
        </div>
      </dl>

      {gamepad.connected ? (
        <div className="button-list" aria-label={`Joystick ${number} pressed buttons`}>
          {pressedButtons.length ? (
            pressedButtons.map((buttonIndex) => (
              <span key={buttonIndex}>B{buttonIndex}</span>
            ))
          ) : (
            <span>No buttons pressed</span>
          )}
        </div>
      ) : null}
    </article>
  );
}

export default function App() {
  const gamepads = useGamepads();
  const firstGamepad = gamepads[0] ?? EMPTY_GAMEPAD;
  const secondGamepad = gamepads[1] ?? EMPTY_GAMEPAD;

  function handleConnectHid() {
    // WebHID request flow is intentionally added after Gamepad API validation.
  }

  return (
    <main className="app-shell">
      <header className="hero">
        <div>
          <p className="eyebrow">Browser joystick POC</p>
          <h1>Gamepad and WebHID playground</h1>
        </div>

        <div className="status-grid" aria-label="Browser API support">
          <ApiStatus
            detail={`${gamepads.length} connected`}
            label="Gamepad API"
            supported={browserSupport.gamepad}
          />
          <ApiStatus label="WebHID API" supported={browserSupport.webhid} />
        </div>
      </header>

      <section className="workspace" aria-label="Joystick visualization workspace">
        <JoystickPanel gamepad={firstGamepad} number={1} />
        <JoystickPanel gamepad={secondGamepad} number={2} variant="secondary" />
      </section>

      <section className="diagnostics" aria-label="HID diagnostics">
        <div>
          <h2>WebHID diagnostics</h2>
          <p>No HID device selected yet.</p>
        </div>
        <button type="button" disabled={!browserSupport.webhid} onClick={handleConnectHid}>
          Connect HID device
        </button>
      </section>
    </main>
  );
}
