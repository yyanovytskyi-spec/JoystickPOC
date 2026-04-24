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
const PEER_STALE_AFTER_MS = 15000;
const HEARTBEAT_INTERVAL_MS = 5000;
const ASSIGNMENT_AXIS_THRESHOLD = 0.5;
const ASSIGNMENT_BUTTON_THRESHOLD = 0.5;
const TAB_CHANNEL_NAME = "joystick-tab-coordination";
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
const SLOT_OPTIONS = ["1", "2"];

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

function createTabId() {
  if (typeof crypto?.randomUUID === "function") {
    return crypto.randomUUID();
  }

  return `tab-${Math.random().toString(36).slice(2, 10)}`;
}

function useTabId() {
  const [tabId] = useState(() => createTabId());
  return tabId;
}

function getInitialSlot() {
  const url = new URL(window.location.href);
  const slot = url.searchParams.get("slot");
  return SLOT_OPTIONS.includes(slot) ? slot : "1";
}

function useTabSlot() {
  const [slot, setSlot] = useState(() => getInitialSlot());

  function updateSlot(nextSlot) {
    if (!SLOT_OPTIONS.includes(nextSlot)) {
      return;
    }

    const url = new URL(window.location.href);
    url.searchParams.set("slot", nextSlot);
    window.history.replaceState({}, "", url);
    setSlot(nextSlot);
  }

  return { setSlot: updateSlot, slot };
}

function createEmptyManualAssignment() {
  return {
    assignedAt: null,
    assignmentSource: "auto",
    lastKnownIndex: null,
    mode: "auto",
    preferredGamepadId: "",
    preferredGamepadLabel: "",
  };
}

function useManualSlotAssignments() {
  const [assignments, setAssignments] = useState(() => ({
    "1": createEmptyManualAssignment(),
    "2": createEmptyManualAssignment(),
  }));

  function startAssignment(slot) {
    setAssignments((currentAssignments) => ({
      ...currentAssignments,
      [slot]: {
        ...currentAssignments[slot],
        assignmentSource: "manual-select",
        mode: "waiting-for-input",
      },
    }));
  }

  function returnToAuto(slot) {
    setAssignments((currentAssignments) => ({
      ...currentAssignments,
      [slot]: createEmptyManualAssignment(),
    }));
  }

  function completeAssignment(slot, gamepad, source = "button-press") {
    setAssignments((currentAssignments) => ({
      ...currentAssignments,
      [slot]: {
        assignedAt: Date.now(),
        assignmentSource: source,
        lastKnownIndex: gamepad.index,
        mode: "manual",
        preferredGamepadId: gamepad.id,
        preferredGamepadLabel: formatGamepadLabel(gamepad),
      },
    }));
  }

  function refreshAssignment(slot, gamepad) {
    setAssignments((currentAssignments) => {
      const currentAssignment = currentAssignments[slot];

      if (
        currentAssignment.mode !== "manual" ||
        currentAssignment.preferredGamepadId !== gamepad.id
      ) {
        return currentAssignments;
      }

      return {
        ...currentAssignments,
        [slot]: {
          ...currentAssignment,
          lastKnownIndex: gamepad.index,
          preferredGamepadLabel: formatGamepadLabel(gamepad),
        },
      };
    });
  }

  return {
    assignments,
    completeAssignment,
    refreshAssignment,
    returnToAuto,
    startAssignment,
  };
}

function detectAssignmentCandidate(gamepads) {
  return (
    gamepads.find(
      (gamepad) =>
        gamepad.buttons.some((button) => button.value > ASSIGNMENT_BUTTON_THRESHOLD) ||
        gamepad.axes.some((axis) => Math.abs(axis) > ASSIGNMENT_AXIS_THRESHOLD),
    ) ?? null
  );
}

function createPeerSnapshot(message) {
  return {
    lastSeenAt: message.timestamp,
    owned: Boolean(message.owned),
    slot: message.slot,
    tabId: message.tabId,
  };
}

function useTabCoordination(tabId, slot, lockState) {
  const [peers, setPeers] = useState([]);

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") {
      return undefined;
    }

    const channel = new BroadcastChannel(TAB_CHANNEL_NAME);

    function upsertPeer(message) {
      setPeers((currentPeers) => {
        const nextPeer = createPeerSnapshot(message);
        const otherPeers = currentPeers.filter((peer) => peer.tabId !== message.tabId);
        return [...otherPeers, nextPeer].sort((left, right) =>
          left.tabId.localeCompare(right.tabId),
        );
      });
    }

    function removePeer(message) {
      setPeers((currentPeers) =>
        currentPeers.filter((peer) => peer.tabId !== message.tabId),
      );
    }

    function broadcast(type) {
      channel.postMessage({
        owned: lockState.owned,
        slot,
        tabId,
        timestamp: Date.now(),
        type,
      });
    }

    function handleMessage(event) {
      const message = event.data;

      if (!message || message.tabId === tabId) {
        return;
      }

      if (message.type === "hello") {
        upsertPeer(message);
        broadcast("presence");
        return;
      }

      if (
        message.type === "presence" ||
        message.type === "slot-intent" ||
        message.type === "slot-claimed" ||
        message.type === "heartbeat"
      ) {
        upsertPeer(message);
        return;
      }

      if (message.type === "goodbye" || message.type === "slot-released") {
        removePeer(message);
      }
    }

    function handleBeforeUnload() {
      broadcast("goodbye");
    }

    channel.addEventListener("message", handleMessage);
    window.addEventListener("beforeunload", handleBeforeUnload);

    broadcast("hello");
    broadcast("slot-intent");

    if (lockState.owned) {
      broadcast("slot-claimed");
    }

    const heartbeatId = window.setInterval(() => {
      if (lockState.owned) {
        broadcast("heartbeat");
      }

      setPeers((currentPeers) =>
        currentPeers.filter(
          (peer) => Date.now() - peer.lastSeenAt <= PEER_STALE_AFTER_MS,
        ),
      );
    }, HEARTBEAT_INTERVAL_MS);

    return () => {
      if (lockState.owned) {
        broadcast("slot-released");
      }

      broadcast("goodbye");
      channel.removeEventListener("message", handleMessage);
      channel.close();
      window.clearInterval(heartbeatId);
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [lockState.owned, slot, tabId]);

  return peers;
}

function useSlotLock(slot, tabId) {
  const [claimRequested, setClaimRequested] = useState(true);
  const [lockState, setLockState] = useState(() => ({
    claimRequested: true,
    lockName: `joystick-slot-${slot}`,
    owned: false,
    ownerTabId: null,
    pending: "locks" in navigator,
    supported: "locks" in navigator,
  }));

  useEffect(() => {
    setClaimRequested(true);
  }, [slot]);

  useEffect(() => {
    if (!("locks" in navigator)) {
      setLockState({
        claimRequested,
        lockName: `joystick-slot-${slot}`,
        owned: false,
        ownerTabId: null,
        pending: false,
        supported: false,
      });
      return undefined;
    }

    if (!claimRequested) {
      setLockState({
        claimRequested,
        lockName: `joystick-slot-${slot}`,
        owned: false,
        ownerTabId: null,
        pending: false,
        supported: true,
      });
      return undefined;
    }

    let active = true;
    let releaseLock;
    const lockName = `joystick-slot-${slot}`;

    setLockState({
      claimRequested,
      lockName,
      owned: false,
      ownerTabId: null,
      pending: true,
      supported: true,
    });

    const releasePromise = new Promise((resolve) => {
      releaseLock = resolve;
    });

    navigator.locks
      .request(lockName, { ifAvailable: true }, async (lock) => {
        if (!active) {
          return;
        }

        if (!lock) {
          setLockState({
            claimRequested,
            lockName,
            owned: false,
            ownerTabId: null,
            pending: false,
            supported: true,
          });
          return;
        }

        setLockState({
          claimRequested,
          lockName,
          owned: true,
          ownerTabId: tabId,
          pending: false,
          supported: true,
        });

        await releasePromise;
      })
      .catch(() => {
        if (active) {
          setLockState({
            claimRequested,
            lockName,
            owned: false,
            ownerTabId: null,
            pending: false,
            supported: true,
          });
        }
      });

    return () => {
      active = false;
      releaseLock?.();
    };
  }, [claimRequested, slot, tabId]);

  function releaseOwnership() {
    setClaimRequested(false);
  }

  function retryOwnership() {
    setClaimRequested(true);
  }

  return { ...lockState, releaseOwnership, retryOwnership };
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

function getSlotIndex(slot) {
  return Number(slot) - 1;
}

function formatGamepadLabel(gamepad) {
  if (!gamepad.connected) {
    return "";
  }

  return `${gamepad.id} (#${gamepad.index})`;
}

function useSlotAssignment(gamepad, slot, slotLock) {
  const [assignment, setAssignment] = useState(() => ({
    currentLabel: "",
    preferredId: "",
    preferredIndex: null,
    previousLabel: "",
    recoveredLabel: "",
    status: "inactive",
  }));

  useEffect(() => {
    if (!slotLock.owned) {
      setAssignment((currentAssignment) => ({
        ...currentAssignment,
        status: "inactive",
      }));
      return;
    }

    if (!gamepad.connected) {
      setAssignment((currentAssignment) => ({
        ...currentAssignment,
        status: "waiting",
      }));
      return;
    }

    const nextLabel = formatGamepadLabel(gamepad);

    setAssignment((currentAssignment) => {
      if (!currentAssignment.currentLabel) {
        return {
          currentLabel: nextLabel,
          preferredId: gamepad.id,
          preferredIndex: gamepad.index,
          previousLabel: "",
          recoveredLabel: "",
          status: "mapped",
        };
      }

      if (currentAssignment.currentLabel !== nextLabel) {
        return {
          currentLabel: nextLabel,
          preferredId: gamepad.id,
          preferredIndex: gamepad.index,
          previousLabel: currentAssignment.currentLabel,
          recoveredLabel: "",
          status: "remapped",
        };
      }

      if (
        currentAssignment.status === "waiting" &&
        currentAssignment.currentLabel === nextLabel
      ) {
        return {
          ...currentAssignment,
          recoveredLabel: nextLabel,
          status: "recovered",
        };
      }

      return {
        ...currentAssignment,
        preferredId: gamepad.id,
        preferredIndex: gamepad.index,
        recoveredLabel: "",
        status: "mapped",
      };
    });
  }, [gamepad.connected, gamepad.id, gamepad.index, slot, slotLock.owned]);

  return assignment;
}

function resolveOwnedSlotGamepad(gamepads, slot, slotAssignment, slotLock) {
  if (!slotLock.owned) {
    return EMPTY_GAMEPAD;
  }

  if (slotAssignment.mode === "manual") {
    const manualById = gamepads.find(
      (gamepad) => gamepad.id === slotAssignment.preferredGamepadId,
    );

    if (manualById) {
      return manualById;
    }

    const manualByIndex = gamepads.find(
      (gamepad) => gamepad.index === slotAssignment.lastKnownIndex,
    );

    if (manualByIndex) {
      return manualByIndex;
    }

    return EMPTY_GAMEPAD;
  }

  const preferredById = gamepads.find(
    (gamepad) => gamepad.id === slotAssignment.preferredId,
  );

  if (preferredById) {
    return preferredById;
  }

  const preferredByIndex = gamepads.find(
    (gamepad) => gamepad.index === slotAssignment.preferredIndex,
  );

  if (preferredByIndex) {
    return preferredByIndex;
  }

  return gamepads[getSlotIndex(slot)] ?? EMPTY_GAMEPAD;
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

function TabDebugCard({ tabId }) {
  return (
    <section className="tab-debug-card" aria-label="Tab identity">
      <span className="status-label">Tab Session</span>
      <strong>{tabId}</strong>
      <small>This ID is generated once per opened tab and kept only in memory.</small>
    </section>
  );
}

function TabSlotCard({ onSlotChange, slot }) {
  return (
    <section className="slot-card" aria-label="Tab slot selection">
      <div>
        <span className="status-label">Logical Slot</span>
        <strong>{`slot-${slot}`}</strong>
        <small>
          This tab intends to own Joystick {slot}. URL sync is enabled through the
          `slot` query parameter.
        </small>
      </div>

      <div className="slot-switcher" role="group" aria-label="Choose joystick slot">
        {SLOT_OPTIONS.map((slotOption) => (
          <button
            aria-pressed={slot === slotOption}
            className={slot === slotOption ? "slot-button is-active" : "slot-button"}
            key={slotOption}
            onClick={() => onSlotChange(slotOption)}
            type="button"
          >
            {`Joystick ${slotOption}`}
          </button>
        ))}
      </div>
    </section>
  );
}

function ManualAssignmentStateCard({ assignment, onAssign, onReturnToAuto, slot }) {
  const modeLabel =
    assignment.mode === "waiting-for-input" ? "waiting-for-input" : assignment.mode;
  let badgeLabel = "Auto";
  let badgeClassName = "manual-mode-badge is-auto";
  let summary = `slot-${slot} is using automatic controller routing.`;

  if (assignment.mode === "waiting-for-input") {
    badgeLabel = "Listening";
    badgeClassName = "manual-mode-badge is-listening";
    summary = `slot-${slot} is waiting for a controller interaction.`;
  } else if (assignment.mode === "manual") {
    badgeLabel = "Manual";
    badgeClassName = "manual-mode-badge is-manual";
    summary = assignment.preferredGamepadLabel
      ? `slot-${slot} is manually assigned to ${assignment.preferredGamepadLabel}.`
      : `slot-${slot} is manually assigned.`;
  }

  if (assignment.status === "recovered" && assignment.recoveredLabel) {
    summary = `slot-${slot} recovered ${assignment.recoveredLabel}.`;
  }

  const detail =
    assignment.mode === "waiting-for-input"
      ? "Press any button or move a stick on the desired controller."
      : `Preferred gamepad ID: ${assignment.preferredGamepadId || "not set"}. Last known index: ${
          assignment.lastKnownIndex === null ? "not set" : assignment.lastKnownIndex
        }.`;
  const recoveryNote =
    assignment.status === "recovered" && assignment.recoveredLabel
      ? `Recovered controller: ${assignment.recoveredLabel}`
      : null;
  const metadata = assignment.assignedAt
    ? `Assigned via ${assignment.assignmentSource} at ${new Date(
        assignment.assignedAt,
      ).toLocaleTimeString()}.`
    : "No manual assignment captured yet.";

  return (
    <section className="manual-assignment-card" aria-label="Manual assignment state">
      <span className="status-label">Slot Assignment State</span>
      <strong>{`slot-${slot} uses ${modeLabel} mode`}</strong>
      <div className="manual-mode-summary">
        <span className={badgeClassName}>{badgeLabel}</span>
        <p>{summary}</p>
      </div>
      <small>{detail}</small>
      {recoveryNote ? <p className="assignment-metadata">{recoveryNote}</p> : null}
      <p className="assignment-metadata">{metadata}</p>
      <div className="assignment-actions">
        <button onClick={() => onAssign(slot)} type="button">
          Assign controller
        </button>
        <button
          className="secondary-action"
          disabled={assignment.mode === "auto"}
          onClick={() => onReturnToAuto(slot)}
          type="button"
        >
          Return to auto
        </button>
      </div>
    </section>
  );
}

function CoordinationCard({ peers }) {
  return (
    <section className="coordination-card" aria-label="Tab coordination">
      <div>
        <span className="status-label">BroadcastChannel</span>
        <strong>{peers.length ? `${peers.length} peer tab(s) visible` : "No peer tabs yet"}</strong>
        <small>
          Tabs on the same origin exchange `tabId` and requested `slot` over the
          coordination channel.
        </small>
      </div>

      {peers.length ? (
        <div className="peer-list">
          {peers.map((peer) => (
            <article className="peer-card" key={peer.tabId}>
              <span className="peer-slot">{`slot-${peer.slot}`}</span>
              <span className={peer.owned ? "peer-state is-owned" : "peer-state"}>
                {peer.owned ? "owns slot" : "intent only"}
              </span>
              <strong>{peer.tabId}</strong>
              <small>{`Seen ${new Date(peer.lastSeenAt).toLocaleTimeString()}`}</small>
            </article>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function SlotOwnershipCard({ lockState, slot }) {
  let title = "Ownership pending";
  let description = `Trying to claim slot-${slot} through the Web Locks API.`;

  if (!lockState.supported) {
    title = "Web Locks unavailable";
    description = "This browser does not support exclusive slot locking.";
  } else if (!lockState.claimRequested) {
    title = `slot-${slot} released`;
    description = `This tab is not currently trying to own ${lockState.lockName}.`;
  } else if (!lockState.pending && lockState.owned) {
    title = `This tab owns slot-${slot}`;
    description = `Lock ${lockState.lockName} is held by this tab.`;
  } else if (!lockState.pending && !lockState.owned) {
    title = `slot-${slot} is already taken`;
    description = `Another tab already holds lock ${lockState.lockName}.`;
  }

  return (
    <section className="ownership-card" aria-label="Slot ownership">
      <span className="status-label">Web Locks</span>
      <strong>{title}</strong>
      <small>{description}</small>
      <div className="ownership-actions">
        <button
          disabled={!lockState.supported || !lockState.claimRequested}
          onClick={lockState.releaseOwnership}
          type="button"
        >
          Release slot
        </button>
        <button
          className="secondary-action"
          disabled={!lockState.supported || lockState.claimRequested}
          onClick={lockState.retryOwnership}
          type="button"
        >
          Retry slot
        </button>
      </div>
    </section>
  );
}

function getPanelOwnership(slotNumber, activeSlot, gamepad, slotLock) {
  const isActiveSlot = activeSlot === String(slotNumber);

  if (!isActiveSlot) {
    return {
      badge: "Inactive Here",
      badgeClassName: "ownership-badge is-inactive",
      description: `This tab is currently assigned to Joystick ${activeSlot}.`,
      title: `Joystick ${slotNumber} is inactive in this tab`,
    };
  }

  if (slotLock.pending) {
    return {
      badge: "Pending",
      badgeClassName: "ownership-badge is-pending",
      description: `Trying to claim Joystick ${slotNumber} for this tab.`,
      title: `Claiming Joystick ${slotNumber}`,
    };
  }

  if (!slotLock.owned) {
    return {
      badge: "Taken",
      badgeClassName: "ownership-badge is-taken",
      description: `Joystick ${slotNumber} is owned by another tab.`,
      title: `Joystick ${slotNumber} is unavailable here`,
    };
  }

  if (!gamepad.connected) {
    return {
      badge: "Waiting",
      badgeClassName: "ownership-badge is-waiting",
      description: `This tab owns Joystick ${slotNumber}, waiting for physical input.`,
      title: `Waiting for Joystick ${slotNumber}`,
    };
  }

  return {
    badge: "Owned",
    badgeClassName: "ownership-badge is-owned",
    description: `This tab owns Joystick ${slotNumber}.`,
    title: `This tab owns Joystick ${slotNumber}`,
  };
}

function JoystickPanel({
  activeSlot,
  gamepad = EMPTY_GAMEPAD,
  number,
  slotLock,
  variant = "primary",
}) {
  const x = gamepad.normalizedAxes[0] ?? 0;
  const y = gamepad.normalizedAxes[1] ?? 0;
  const pressedButtons = gamepad.buttons
    .map((button, index) => (button.pressed ? index : null))
    .filter((index) => index !== null);
  const ownership = getPanelOwnership(number, activeSlot, gamepad, slotLock);
  const dotStyle = {
    transform: `translate(calc(-50% + ${x * 42}%), calc(-50% + ${y * 42}%))`,
  };

  return (
    <article className={`panel ${gamepad.connected ? "is-connected" : ""}`}>
      <div className="panel-header">
        <div>
          <h2>Joystick {number}</h2>
          <p>{ownership.title}</p>
        </div>
        <span className="device-index">
          {gamepad.connected ? `#${gamepad.index}` : `#${number}`}
        </span>
      </div>

      <div className="ownership-summary">
        <span className={ownership.badgeClassName}>{ownership.badge}</span>
        <p>{ownership.description}</p>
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

      <p className="device-name">{gamepad.connected ? gamepad.id : "No mapped device"}</p>

      <p className="keyboard-hint">
        {number === 1 ? "Keyboard: W/A/S/D" : "Keyboard: Arrow keys"}
      </p>
    </article>
  );
}

function SlotRoutingCard({ assignedGamepad, assignment, slot, slotLock }) {
  let title = `slot-${slot} is not active in this tab`;
  let description = "No physical joystick is routed here because this tab does not own the slot.";
  let detail = "";

  if (slotLock.owned && assignment.mode === "manual" && !assignedGamepad.connected) {
    title = `slot-${slot} is waiting for assigned controller`;
    description =
      assignment.preferredGamepadLabel || "The manually assigned controller is not connected.";
  } else if (slotLock.owned && assignedGamepad.connected) {
    title = `slot-${slot} is routed to gamepad index ${assignedGamepad.index}`;
    description = assignedGamepad.id;
  } else if (slotLock.owned) {
    title = `slot-${slot} is owned by this tab`;
    description = `Waiting for physical Joystick ${slot} to be connected.`;
  }

  if (assignment.status === "waiting" && assignment.currentLabel) {
    detail = `Last mapped device: ${assignment.currentLabel}`;
  } else if (assignment.status === "remapped" && assignment.previousLabel) {
    detail = `Reassigned from ${assignment.previousLabel} to ${assignment.currentLabel}`;
  } else if (assignment.status === "recovered" && assignment.recoveredLabel) {
    detail = `Recovered assigned controller ${assignment.recoveredLabel}`;
  } else if (assignment.mode === "manual" && assignment.preferredGamepadId) {
    detail = `Manual preference: ${assignment.preferredGamepadLabel}`;
  }

  return (
    <section className="routing-card" aria-label="Slot gamepad routing">
      <span className="status-label">Gamepad Routing</span>
      <strong>{title}</strong>
      <small>{description}</small>
      {detail ? <p className="routing-detail">{detail}</p> : null}
    </section>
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
  const tabId = useTabId();
  const tabSlot = useTabSlot();
  const manualAssignmentState = useManualSlotAssignments();
  const slotLock = useSlotLock(tabSlot.slot, tabId);
  const peerTabs = useTabCoordination(tabId, tabSlot.slot, slotLock);
  const gamepads = useGamepads();
  const keyboardGamepads = useKeyboardGamepads();
  const hid = useHidDevices();
  const activeManualAssignment = manualAssignmentState.assignments[tabSlot.slot];
  const baseSlotGamepad =
    slotLock.owned ? gamepads[getSlotIndex(tabSlot.slot)] ?? EMPTY_GAMEPAD : EMPTY_GAMEPAD;
  const slotAssignment = useSlotAssignment(baseSlotGamepad, tabSlot.slot, slotLock);
  const ownedSlotGamepad = resolveOwnedSlotGamepad(
    gamepads,
    tabSlot.slot,
    slotAssignment,
    slotLock,
  );
  const firstPhysicalGamepad =
    tabSlot.slot === "1" ? ownedSlotGamepad : EMPTY_GAMEPAD;
  const secondPhysicalGamepad =
    tabSlot.slot === "2" ? ownedSlotGamepad : EMPTY_GAMEPAD;
  const firstGamepad = mergeGamepadWithKeyboard(
    firstPhysicalGamepad,
    keyboardGamepads[0] ?? EMPTY_GAMEPAD,
  );
  const secondGamepad = mergeGamepadWithKeyboard(
    secondPhysicalGamepad,
    keyboardGamepads[1] ?? EMPTY_GAMEPAD,
  );

  useEffect(() => {
    if (
      activeManualAssignment.mode !== "waiting-for-input" ||
      !slotLock.owned
    ) {
      return;
    }

    const candidate = detectAssignmentCandidate(gamepads);

    if (candidate) {
      manualAssignmentState.completeAssignment(tabSlot.slot, candidate);
    }
  }, [
    activeManualAssignment.mode,
    gamepads,
    manualAssignmentState,
    slotLock.owned,
    tabSlot.slot,
  ]);

  useEffect(() => {
    if (
      activeManualAssignment.mode !== "manual" ||
      !ownedSlotGamepad.connected
    ) {
      return;
    }

    manualAssignmentState.refreshAssignment(tabSlot.slot, ownedSlotGamepad);
  }, [
    activeManualAssignment.mode,
    manualAssignmentState,
    ownedSlotGamepad,
    tabSlot.slot,
  ]);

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

      <TabDebugCard tabId={tabId} />
      <TabSlotCard onSlotChange={tabSlot.setSlot} slot={tabSlot.slot} />
      <ManualAssignmentStateCard
        assignment={activeManualAssignment}
        onAssign={manualAssignmentState.startAssignment}
        onReturnToAuto={manualAssignmentState.returnToAuto}
        slot={tabSlot.slot}
      />
      <CoordinationCard peers={peerTabs} />
      <SlotOwnershipCard lockState={slotLock} slot={tabSlot.slot} />
      <SlotRoutingCard
        assignedGamepad={ownedSlotGamepad}
        assignment={slotAssignment}
        slot={tabSlot.slot}
        slotLock={slotLock}
      />

      <section className="workspace" aria-label="Joystick visualization workspace">
        <JoystickPanel
          activeSlot={tabSlot.slot}
          gamepad={firstGamepad}
          number={1}
          slotLock={slotLock}
        />
        <JoystickPanel
          activeSlot={tabSlot.slot}
          gamepad={secondGamepad}
          number={2}
          slotLock={slotLock}
          variant="secondary"
        />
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
