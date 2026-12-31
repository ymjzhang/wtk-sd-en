// Auto-label inference for role badges, from public actions only.
//
// The tracker consumes the same public hostile/helpful observations the
// bot suspicion model uses (see observe in src/ai.js): directed attacks,
// damage, heals, saves, Negations, card giving, and kills whose role is
// revealed on death. It never reads a hidden role. The only role facts
// in its inputs are the Monarch, who is public from setup, labels the
// human can already see, and roles revealed by elimination.
//
// Score sign mirrors suspicion: positive reads Rebel, negative reads
// Minister. A label needs a clear signal, so weak or mixed behavior
// stays Unknown. Turncoat needs strong evidence of a turn: defending
// the Monarch early, or killing the last Rebel, then attacking the
// Monarch side.

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const AUTO_LABEL_THRESHOLD = 2;

export function createAutoLabelTracker() {
  return {
    seats: new Map(),
    monarchAttackers: new Set(),
  };
}

function seatState(tracker, seat) {
  if (!tracker.seats.has(seat)) {
    tracker.seats.set(seat, {
      score: 0,
      defendedMonarchEarly: false,
      killedLastRebel: false,
      turncoat: false,
      reason: "",
    });
  }
  return tracker.seats.get(seat);
}

// event: { actorSeat, targetSeat, kind: "hostile"|"helpful", weight,
//          kill?, deadRole? }
// context: { monarchSeat, humanSeat, targetLabel, aliveCount,
//            deaths, rebelsRemaining }
// targetLabel is the label visible to the human (manual or auto).
// rebelsRemaining counts Rebels not yet revealed dead, from the mode
// total, so it uses public information only.
export function recordPublicAction(tracker, event, context = {}) {
  if (!tracker || !event) return null;
  const { actorSeat, targetSeat, kind } = event;
  if (actorSeat == null || targetSeat == null) return null;
  if (actorSeat === targetSeat) return null;
  if (actorSeat === context.monarchSeat) return null;
  if (actorSeat === context.humanSeat) return null;
  const weight = typeof event.weight === "number" ? event.weight : 1;
  const state = seatState(tracker, actorSeat);
  const targetIsMonarch = targetSeat === context.monarchSeat;
  const targetLabel = context.targetLabel || "Unknown";
  const deaths = context.deaths || 0;

  if (event.kill) {
    const rebelSide = event.deadRole === "Rebel" ||
      event.deadRole === "Turncoat";
    state.score = clamp(state.score + (rebelSide ? -4.4 : 5.6), -7, 7);
    state.reason = "Eliminated a revealed " + event.deadRole + ".";
    if (event.deadRole === "Rebel" && context.rebelsRemaining === 0) {
      state.killedLastRebel = true;
    }
    return autoLabelFor(tracker, actorSeat);
  }

  // Strong Turncoat evidence: an early Monarch defender, or the player
  // who killed the last Rebel, turns on the Monarch or the last
  // Minister. Checked before this action can count as defense.
  const turnedOnMonarchSide = kind === "hostile" &&
    (targetIsMonarch ||
      (targetLabel === "Minister" &&
        (context.rebelsRemaining === 0 ||
          (context.aliveCount != null && context.aliveCount <= 3))));
  if (turnedOnMonarchSide &&
      (state.defendedMonarchEarly || state.killedLastRebel)) {
    state.turncoat = true;
    state.reason = state.killedLastRebel
      ? "Killed the last Rebel, then turned on the Monarch side."
      : "Defended the Monarch early, then turned on the Monarch side.";
    return autoLabelFor(tracker, actorSeat);
  }

  let delta = 0;
  let reason = "";
  if (targetIsMonarch) {
    if (kind === "hostile") {
      delta = 4.4;
      reason = "Attacked the Monarch.";
      tracker.monarchAttackers.add(actorSeat);
    } else {
      delta = -4.2;
      reason = "Helped the Monarch.";
      if (deaths === 0) state.defendedMonarchEarly = true;
    }
  } else if (targetLabel === "Rebel" ||
      tracker.monarchAttackers.has(targetSeat)) {
    if (kind === "hostile") {
      delta = -2.6;
      reason = tracker.monarchAttackers.has(targetSeat)
        ? "Attacked a player who attacked the Monarch."
        : "Attacked a Rebel-labeled player.";
      if (deaths === 0) state.defendedMonarchEarly = true;
    } else {
      delta = 2.6;
      reason = "Helped a Rebel-labeled player.";
    }
  } else if (targetLabel === "Minister") {
    if (kind === "hostile") {
      delta = 2.6;
      reason = "Attacked a Minister-labeled player.";
    } else {
      delta = -1.8;
      reason = "Helped a Minister-labeled player.";
    }
  } else if (targetLabel === "Turncoat") {
    delta = kind === "hostile" ? -0.6 : 0.6;
    reason = kind === "hostile"
      ? "Attacked a Turncoat-labeled player."
      : "Helped a Turncoat-labeled player.";
  } else {
    delta = kind === "hostile" ? 0.6 : -0.45;
    reason = kind === "hostile"
      ? "Attacked an unlabeled player."
      : "Helped an unlabeled player.";
  }
  state.score = clamp(state.score + delta * weight, -7, 7);
  // Keep the strongest explanation: a weak action does not overwrite
  // the reason behind a clear label.
  if (Math.abs(delta * weight) >= 1.4 ||
      Math.abs(state.score) < AUTO_LABEL_THRESHOLD) {
    state.reason = reason;
  }
  return autoLabelFor(tracker, actorSeat);
}

export function autoLabelFor(tracker, seat) {
  const state = tracker && tracker.seats.get(seat);
  if (!state) return { role: "Unknown", reason: "" };
  if (state.turncoat) return { role: "Turncoat", reason: state.reason };
  if (state.score >= AUTO_LABEL_THRESHOLD) {
    return { role: "Rebel", reason: state.reason };
  }
  if (state.score <= -AUTO_LABEL_THRESHOLD) {
    return { role: "Minister", reason: state.reason };
  }
  return { role: "Unknown", reason: state.reason };
}

// Writes auto labels into the speculation map for every seat the human
// has not labeled manually. Manual labels always win. A seat whose
// evidence fades back to Unknown loses its auto label.
export function applyAutoLabels(tracker, speculation, manualSeats, seats) {
  const changed = [];
  for (const seat of seats) {
    if (manualSeats && manualSeats.has(seat)) continue;
    const { role } = autoLabelFor(tracker, seat);
    const current = speculation.get(seat) || "Unknown";
    if (role === current) continue;
    if (role === "Unknown") speculation.delete(seat);
    else speculation.set(seat, role);
    changed.push(seat);
  }
  return changed;
}
