import { useEffect, useMemo, useState } from "react";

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
};

function formatAxis(value) {
  return Number(value).toFixed(3);
}

function createGamepadSnapshot(gamepad) {
  if (!gamepad) {
    return EMPTY_GAMEPAD;
  }

  return {
    axes: gamepad.axes.map((axis) => Number(axis.toFixed(4))),
    buttons: gamepad.buttons.map((button) => ({
      pressed: button.pressed,
      touched: button.touched,
      value: Number(button.value.toFixed(4)),
    })),
    connected: gamepad.connected,
    id: gamepad.id,
    index: gamepad.index,
  };
}

function getFirstConnectedGamepad() {
  if (!browserSupport.gamepad) {
    return null;
  }

  return navigator.getGamepads().find(Boolean) ?? null;
}

function usePrimaryGamepad() {
  const [gamepad, setGamepad] = useState(() =>
    createGamepadSnapshot(getFirstConnectedGamepad()),
  );

  useEffect(() => {
    if (!browserSupport.gamepad) {
      return undefined;
    }

    let frameId = null;

    function updateGamepad() {
      setGamepad(createGamepadSnapshot(getFirstConnectedGamepad()));
      frameId = requestAnimationFrame(updateGamepad);
    }

    function handleConnectionChange() {
      setGamepad(createGamepadSnapshot(getFirstConnectedGamepad()));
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

  return gamepad;
}

function ApiStatus({ label, supported }) {
  return (
    <div className="status-tile">
      <span className="status-label">{label}</span>
      <strong>{supported ? "Supported" : "Unavailable"}</strong>
    </div>
  );
}

function JoystickPanel({ gamepad = EMPTY_GAMEPAD, number, variant = "primary" }) {
  const x = gamepad.axes[0] ?? 0;
  const y = gamepad.axes[1] ?? 0;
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
          <dt>Axes</dt>
          <dd>
            {gamepad.connected && gamepad.axes.length
              ? gamepad.axes.map(formatAxis).join(", ")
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
  const primaryGamepad = usePrimaryGamepad();
  const placeholderGamepad = useMemo(() => EMPTY_GAMEPAD, []);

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
          <ApiStatus label="Gamepad API" supported={browserSupport.gamepad} />
          <ApiStatus label="WebHID API" supported={browserSupport.webhid} />
        </div>
      </header>

      <section className="workspace" aria-label="Joystick visualization workspace">
        <JoystickPanel gamepad={primaryGamepad} number={1} />
        <JoystickPanel gamepad={placeholderGamepad} number={2} variant="secondary" />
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
