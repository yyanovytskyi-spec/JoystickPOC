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
  inputSource: "",
  normalizedAxes: [],
};

const AXIS_DEADZONE = 0.08;
const KEYBOARD_SCHEMES = [
  {
    down: "KeyS",
    id: "Keyboard Joystick 1 (W/A/S/D)",
    index: "K1",
    left: "KeyA",
    right: "KeyD",
    up: "KeyW",
  },
  {
    down: "ArrowDown",
    id: "Keyboard Joystick 2 (Arrow keys)",
    index: "K2",
    left: "ArrowLeft",
    right: "ArrowRight",
    up: "ArrowUp",
  },
];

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
    inputSource: "Gamepad API",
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

function isEditableElement(element) {
  return ["INPUT", "SELECT", "TEXTAREA"].includes(element?.tagName);
}

function createKeyboardSnapshot(scheme, pressedKeys) {
  const x = Number(pressedKeys.has(scheme.right)) - Number(pressedKeys.has(scheme.left));
  const y = Number(pressedKeys.has(scheme.down)) - Number(pressedKeys.has(scheme.up));
  const active = x !== 0 || y !== 0;

  if (!active) {
    return EMPTY_GAMEPAD;
  }

  return {
    axes: [x, y],
    buttons: [],
    connected: true,
    id: scheme.id,
    index: scheme.index,
    inputSource: "Keyboard",
    normalizedAxes: [x, y],
  };
}

function useKeyboardGamepads() {
  const [pressedKeys, setPressedKeys] = useState(() => new Set());

  useEffect(() => {
    const handledCodes = new Set(
      KEYBOARD_SCHEMES.flatMap((scheme) => [
        scheme.up,
        scheme.down,
        scheme.left,
        scheme.right,
      ]),
    );

    function handleKeyDown(event) {
      if (!handledCodes.has(event.code) || isEditableElement(event.target)) {
        return;
      }

      event.preventDefault();
      setPressedKeys((currentKeys) => {
        const nextKeys = new Set(currentKeys);
        nextKeys.add(event.code);
        return nextKeys;
      });
    }

    function handleKeyUp(event) {
      if (!handledCodes.has(event.code) || isEditableElement(event.target)) {
        return;
      }

      event.preventDefault();
      setPressedKeys((currentKeys) => {
        const nextKeys = new Set(currentKeys);
        nextKeys.delete(event.code);
        return nextKeys;
      });
    }

    function handleBlur() {
      setPressedKeys(new Set());
    }

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleBlur);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleBlur);
    };
  }, []);

  return KEYBOARD_SCHEMES.map((scheme) => createKeyboardSnapshot(scheme, pressedKeys));
}

function mergeAxes(primaryAxes, overrideAxes) {
  const nextAxes = [...primaryAxes];

  nextAxes[0] = overrideAxes[0] ?? nextAxes[0] ?? 0;
  nextAxes[1] = overrideAxes[1] ?? nextAxes[1] ?? 0;

  return nextAxes;
}

function mergeGamepadWithKeyboard(gamepad, keyboardGamepad) {
  if (!keyboardGamepad.connected) {
    return gamepad;
  }

  if (!gamepad.connected) {
    return keyboardGamepad;
  }

  return {
    ...gamepad,
    axes: mergeAxes(gamepad.axes, keyboardGamepad.axes),
    id: `${gamepad.id} + ${keyboardGamepad.id}`,
    inputSource: "Gamepad API + Keyboard",
    normalizedAxes: mergeAxes(gamepad.normalizedAxes, keyboardGamepad.normalizedAxes),
  };
}

function getHidGroupKey(device) {
  return `${device.vendorId}:${device.productId}:${device.productName || "Unnamed HID device"}`;
}

function createHidSnapshot(device, reportCount = 0, lastReport = null) {
  return {
    collections: device.collections?.length ?? 0,
    devices: [device],
    interfaceCount: 1,
    key: getHidGroupKey(device),
    opened: device.opened,
    productId: device.productId,
    productName: device.productName || "Unnamed HID device",
    reportCount,
    vendorId: device.vendorId,
    lastReport,
  };
}

function mergeHidSnapshots(snapshots) {
  const groupedSnapshots = new Map();

  for (const snapshot of snapshots) {
    const existingSnapshot = groupedSnapshots.get(snapshot.key);

    if (!existingSnapshot) {
      groupedSnapshots.set(snapshot.key, snapshot);
      continue;
    }

    groupedSnapshots.set(snapshot.key, {
      ...existingSnapshot,
      collections: existingSnapshot.collections + snapshot.collections,
      devices: [...existingSnapshot.devices, ...snapshot.devices],
      interfaceCount: existingSnapshot.interfaceCount + snapshot.interfaceCount,
      lastReport: snapshot.lastReport ?? existingSnapshot.lastReport,
      opened: existingSnapshot.opened || snapshot.opened,
      reportCount: existingSnapshot.reportCount + snapshot.reportCount,
    });
  }

  return Array.from(groupedSnapshots.values());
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
        setDevices(mergeHidSnapshots(permittedDevices.map((device) => createHidSnapshot(device))));
      }
    }

    function handleConnect(event) {
      setDevices((currentDevices) => {
        const connectedDevice = createHidSnapshot(event.device);
        const otherDevices = currentDevices.filter(
          (device) => device.key !== connectedDevice.key,
        );

        const existingDevice = currentDevices.find(
          (device) => device.key === connectedDevice.key,
        );

        return mergeHidSnapshots([
          ...otherDevices,
          ...(existingDevice ? [existingDevice] : []),
          connectedDevice,
        ]);
      });
    }

    function handleDisconnect(event) {
      const disconnectedDeviceKey = getHidGroupKey(event.device);

      setDevices((currentDevices) =>
        currentDevices.map((device) =>
          device.key === disconnectedDeviceKey ? { ...device, opened: false } : device,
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
        const deviceKey = getHidGroupKey(device);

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
              currentDevice.key === deviceKey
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
        return mergeHidSnapshots([...currentDevices, ...nextDevices]);
      });
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function removeDevice(deviceKey) {
    const selectedDevice = devices.find((device) => device.key === deviceKey);

    if (!selectedDevice) {
      return;
    }

    setError("");

    try {
      for (const device of selectedDevice.devices) {
        if (device.opened) {
          await device.close();
        }

        if (typeof device.forget === "function") {
          await device.forget();
        }
      }
    } catch (removeError) {
      setError(removeError.message);
    } finally {
      setDevices((currentDevices) =>
        currentDevices.filter((device) => device.key !== deviceKey),
      );
    }
  }

  return { devices, error, removeDevice, requestDevices };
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
        <div>
          <dt>Input</dt>
          <dd>{gamepad.connected ? gamepad.inputSource : "-"}</dd>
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

      <p className="keyboard-hint">
        {number === 1 ? "Keyboard: W/A/S/D" : "Keyboard: Arrow keys"}
      </p>
    </article>
  );
}

function HidDiagnostics({ devices, error, onConnect, onRemove }) {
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
              key={device.key}
            >
              <div className="hid-device-header">
                <strong>{device.productName}</strong>
                <button
                  aria-label={`Remove ${device.productName}`}
                  className="remove-hid-device"
                  onClick={() => onRemove(device.key)}
                  type="button"
                >
                  ×
                </button>
              </div>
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
                  <dt>Interfaces</dt>
                  <dd>{device.interfaceCount}</dd>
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

function TestChecklist() {
  return (
    <section className="test-checklist" aria-label="API decision checklist">
      <div>
        <h2>API decision checklist</h2>
        <p>
          Use this checklist with the real joystick hardware to decide whether WebHID
          is needed beyond diagnostics.
        </p>
      </div>

      <div className="checklist-grid">
        <article>
          <h3>Gamepad API is enough if</h3>
          <ul>
            <li>One joystick appears in the first panel after moving or pressing it.</li>
            <li>Two joysticks appear in separate panels at the same time.</li>
            <li>Raw axes change smoothly while moving each stick.</li>
            <li>Normalized axes return to 0 near the center.</li>
            <li>Buttons are detected with stable pressed counts.</li>
          </ul>
        </article>

        <article>
          <h3>Investigate WebHID if</h3>
          <ul>
            <li>A joystick appears in WebHID but not in Gamepad API.</li>
            <li>Gamepad API exposes missing or incorrect axes.</li>
            <li>Two connected devices collapse into one Gamepad entry.</li>
            <li>Vendor-specific controls are needed.</li>
            <li>Raw HID reports change while the Gamepad panel stays idle.</li>
          </ul>
        </article>
      </div>
    </section>
  );
}

export default function App() {
  const gamepads = useGamepads();
  const keyboardGamepads = useKeyboardGamepads();
  const hid = useHidDevices();
  const firstGamepad = mergeGamepadWithKeyboard(
    gamepads[0] ?? EMPTY_GAMEPAD,
    keyboardGamepads[0] ?? EMPTY_GAMEPAD,
  );
  const secondGamepad = mergeGamepadWithKeyboard(
    gamepads[1] ?? EMPTY_GAMEPAD,
    keyboardGamepads[1] ?? EMPTY_GAMEPAD,
  );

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
        onRemove={hid.removeDevice}
      />

      <TestChecklist />
    </main>
  );
}
