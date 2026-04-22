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

function createHidSnapshot(device, reportCount = 0, lastReport = null) {
  return {
    collections: device.collections?.length ?? 0,
    opened: device.opened,
    productId: device.productId,
    productName: device.productName || "Unnamed HID device",
    reportCount,
    vendorId: device.vendorId,
    lastReport,
  };
}

function formatHexId(value) {
  return `0x${value.toString(16).padStart(4, "0")}`;
}

function useHidDevices() {
  const [devices, setDevices] = useState([]);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!browserSupport.webhid) {
      return undefined;
    }

    let isMounted = true;

    async function loadPermittedDevices() {
      const permittedDevices = await navigator.hid.getDevices();

      if (isMounted) {
        setDevices(permittedDevices.map((device) => createHidSnapshot(device)));
      }
    }

    function handleConnect(event) {
      setDevices((currentDevices) => {
        const otherDevices = currentDevices.filter(
          (device) =>
            device.vendorId !== event.device.vendorId ||
            device.productId !== event.device.productId,
        );

        return [...otherDevices, createHidSnapshot(event.device)];
      });
    }

    function handleDisconnect(event) {
      setDevices((currentDevices) =>
        currentDevices.map((device) =>
          device.vendorId === event.device.vendorId &&
          device.productId === event.device.productId
            ? { ...device, opened: false }
            : device,
        ),
      );
    }

    navigator.hid.addEventListener("connect", handleConnect);
    navigator.hid.addEventListener("disconnect", handleDisconnect);
    loadPermittedDevices().catch((loadError) => {
      if (isMounted) {
        setError(loadError.message);
      }
    });

    return () => {
      isMounted = false;
      navigator.hid.removeEventListener("connect", handleConnect);
      navigator.hid.removeEventListener("disconnect", handleDisconnect);
    };
  }, []);

  async function requestDevices() {
    if (!browserSupport.webhid) {
      return;
    }

    setError("");

    try {
      const selectedDevices = await navigator.hid.requestDevice({ filters: [] });
      const nextDevices = [];

      for (const device of selectedDevices) {
        if (!device.opened) {
          await device.open();
        }

        device.addEventListener("inputreport", (event) => {
          const lastReport = {
            byteLength: event.data.byteLength,
            reportId: event.reportId,
          };

          setDevices((currentDevices) =>
            currentDevices.map((currentDevice) =>
              currentDevice.vendorId === device.vendorId &&
              currentDevice.productId === device.productId
                ? {
                    ...currentDevice,
                    lastReport,
                    opened: device.opened,
                    reportCount: currentDevice.reportCount + 1,
                  }
                : currentDevice,
            ),
          );
        });

        nextDevices.push(createHidSnapshot(device));
      }

      setDevices((currentDevices) => {
        const mergedDevices = [...currentDevices];

        for (const selectedDevice of nextDevices) {
          const existingIndex = mergedDevices.findIndex(
            (device) =>
              device.vendorId === selectedDevice.vendorId &&
              device.productId === selectedDevice.productId,
          );

          if (existingIndex >= 0) {
            mergedDevices[existingIndex] = selectedDevice;
          } else {
            mergedDevices.push(selectedDevice);
          }
        }

        return mergedDevices;
      });
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  return { devices, error, requestDevices };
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

function HidDiagnostics({ devices, error, onConnect }) {
  return (
    <section className="diagnostics" aria-label="HID diagnostics">
      <div>
        <h2>WebHID diagnostics</h2>
        <p>
          {devices.length
            ? `${devices.length} HID device${devices.length === 1 ? "" : "s"} selected`
            : "No HID device selected yet."}
        </p>
      </div>

      <button type="button" disabled={!browserSupport.webhid} onClick={onConnect}>
        Connect HID device
      </button>

      {error ? <p className="diagnostic-error">{error}</p> : null}

      {devices.length ? (
        <div className="hid-device-list">
          {devices.map((device) => (
            <article
              className="hid-device"
              key={`${device.vendorId}-${device.productId}-${device.productName}`}
            >
              <strong>{device.productName}</strong>
              <dl className="hid-metrics">
                <div>
                  <dt>Vendor</dt>
                  <dd>{formatHexId(device.vendorId)}</dd>
                </div>
                <div>
                  <dt>Product</dt>
                  <dd>{formatHexId(device.productId)}</dd>
                </div>
                <div>
                  <dt>Opened</dt>
                  <dd>{device.opened ? "yes" : "no"}</dd>
                </div>
                <div>
                  <dt>Reports</dt>
                  <dd>{device.reportCount}</dd>
                </div>
                <div>
                  <dt>Collections</dt>
                  <dd>{device.collections}</dd>
                </div>
                <div>
                  <dt>Last report</dt>
                  <dd>
                    {device.lastReport
                      ? `id ${device.lastReport.reportId}, ${device.lastReport.byteLength} bytes`
                      : "-"}
                  </dd>
                </div>
              </dl>
            </article>
          ))}
        </div>
      ) : null}
    </section>
  );
}

export default function App() {
  const gamepads = useGamepads();
  const hid = useHidDevices();
  const firstGamepad = gamepads[0] ?? EMPTY_GAMEPAD;
  const secondGamepad = gamepads[1] ?? EMPTY_GAMEPAD;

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

      <HidDiagnostics
        devices={hid.devices}
        error={hid.error}
        onConnect={hid.requestDevices}
      />
    </main>
  );
}
