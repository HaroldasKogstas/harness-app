export type Spot = { x: number; y: number };

export type Room = { width: number; height: number };

export const handleLength = 62;

const joints = 30;
const thongLength = 350;
const link = thongLength / (joints - 2);
const stepMs = 2;
const longestMs = 50;
const rounds = 5;
const gravity = 2600;
const drag = 0.5;
const calm = 3.5;
const calmSpeed = 900;
const taper = 9;
const restTilt = 0.6;
const wristPull = 620;
const wristDrag = 20;
const firmPull = 12_000;
const firmJoints = 9;
const stiffness = 0.35;
const wall = 4;
const grip = 0.25;

const turnCrack = 8000;
const swipeCrack = 14_500;
const lashCrack = 5000;
const crackGapMs = 420;
const latePeakMs = 30;
const turnMs = 260;
const strokeSpeed = 1500;
const backSpeed = 900;
const stillSpeed = 14;
const stillMs = 400;

const lashMs = 460;
const lashFromMs = 120;
const lashLateMs = 330;
const lashPath: ReadonlyArray<readonly [ms: number, x: number, y: number]> = [
  [0, 0, 0],
  [90, -90, -60],
  [200, 250, 70],
  [330, 60, 20],
  [lashMs, 0, 0],
];

function lashPlace(ms: number): Spot {
  const at = lashPath.findIndex(([end]) => ms <= end);
  const to = lashPath[at];
  const from = lashPath[at - 1];
  if (to === undefined || from === undefined) return { x: 0, y: 0 };
  const part = (ms - from[0]) / (to[0] - from[0]);
  const eased = part * part * (3 - 2 * part);
  return { x: from[1] + (to[1] - from[1]) * eased, y: from[2] + (to[2] - from[2]) * eased };
}

export type Whip = {
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly still: boolean;
  step(hand: Spot, ms: number, room: Room): Spot | null;
  lash(side: 1 | -1): void;
  carry(hand: Spot): void;
};

export function createWhip(start: Spot): Whip {
  const x = new Float64Array(joints);
  const y = new Float64Array(joints);
  const vx = new Float64Array(joints);
  const vy = new Float64Array(joints);
  const nx = new Float64Array(joints);
  const ny = new Float64Array(joints);
  const free = Float64Array.from({ length: joints }, (_, at) => (at === 0 ? 0 : at === 1 ? 0.2 : 1 + (taper - 1) * ((at - 2) / (joints - 3)) ** 2));
  let hand = { ...start };
  let side: 1 | -1 = 1;
  let lashAt: number | null = null;
  let lashOwed = false;
  let time = 0;
  let movedAt = 0;
  let crackedAt = -Infinity;
  let ready = true;
  let peak: { speed: number; at: number; place: Spot } | null = null;
  let speed = 0;
  let turnedAt = -Infinity;
  let stroke: Spot = { x: 0, y: 0 };
  let pace: Spot = { x: 0, y: 0 };
  for (let at = 0; at < joints; at++) {
    x[at] = start.x + (at === 0 ? 0 : Math.sin(at / 2) * 9);
    y[at] = start.y + (at === 0 ? 0 : at * 3 - handleLength);
  }

  const lengthOf = (at: number): number => (at === 0 ? handleLength : link);

  function hold(from: number, to: number, length: number, share: number, least: boolean): void {
    const dx = (nx[to] as number) - (nx[from] as number);
    const dy = (ny[to] as number) - (ny[from] as number);
    const now = Math.hypot(dx, dy) || 1e-6;
    if (least && now >= length) return;
    const freeFrom = free[from] as number;
    const freeTo = free[to] as number;
    const move = ((now - length) / now / (freeFrom + freeTo)) * share;
    nx[from] = (nx[from] as number) + dx * move * freeFrom;
    ny[from] = (ny[from] as number) + dy * move * freeFrom;
    nx[to] = (nx[to] as number) - dx * move * freeTo;
    ny[to] = (ny[to] as number) - dy * move * freeTo;
  }

  function follow(handX: number, handY: number): void {
    pace = { x: pace.x + (handX - pace.x) * 0.15, y: pace.y + (handY - pace.y) * 0.15 };
    const fast = Math.hypot(pace.x, pace.y);
    const before = Math.hypot(stroke.x, stroke.y);
    const along = pace.x * stroke.x + pace.y * stroke.y;
    if (before >= strokeSpeed && fast >= backSpeed && along < -0.3 * fast * before) {
      turnedAt = time;
      stroke = pace;
    } else if (fast > before) stroke = pace;
    else stroke = { x: stroke.x * 0.99, y: stroke.y * 0.99 };
  }

  function crack(): Spot | null {
    const tip = { x: x[joints - 1] as number, y: y[joints - 1] as number };
    const least = lashOwed ? lashCrack : time - turnedAt < turnMs ? turnCrack : swipeCrack;
    const early = lashOwed && lashAt !== null && time - lashAt < lashFromMs;
    if (!ready && speed < turnCrack / 2) ready = true;
    if (early || time - crackedAt < crackGapMs) {
      peak = null;
      return null;
    }
    if (peak === null && speed >= least && (ready || lashOwed)) peak = { speed, at: time, place: tip };
    else if (peak !== null && speed > peak.speed) peak = { ...peak, speed, place: tip };
    const over = peak !== null && (speed < peak.speed * 0.92 || time - peak.at > latePeakMs);
    const late = lashOwed && lashAt !== null && time - lashAt > lashLateMs;
    if (!over && !late) return null;
    const place = peak?.place ?? tip;
    peak = null;
    ready = false;
    lashOwed = false;
    crackedAt = time;
    return place;
  }

  function tick(at: Spot, seconds: number, room: Room): Spot | null {
    time += seconds * 1000;
    const lashed = lashAt === null ? null : time - lashAt;
    const shift = lashed === null ? { x: 0, y: 0 } : lashPlace(lashed);
    if (lashed !== null && lashed >= lashMs) lashAt = null;
    nx[0] = at.x + shift.x * side;
    ny[0] = at.y + shift.y;
    const tilt = -Math.PI / 2 - side * restTilt;
    const pullX = (nx[0] as number) + Math.cos(tilt) * handleLength;
    const pullY = (ny[0] as number) + Math.sin(tilt) * handleLength;
    const handX = ((nx[0] as number) - (x[0] as number)) / seconds;
    const handY = ((ny[0] as number) - (y[0] as number)) / seconds;
    if (lashed === null) follow(handX, handY);
    vx[1] = (vx[1] as number) + ((pullX - (x[1] as number)) * wristPull - ((vx[1] as number) - handX) * wristDrag) * seconds;
    vy[1] = (vy[1] as number) + ((pullY - (y[1] as number)) * wristPull - ((vy[1] as number) - handY) * wristDrag) * seconds;
    const alongX = ((x[1] as number) - (x[0] as number)) / handleLength;
    const alongY = ((y[1] as number) - (y[0] as number)) / handleLength;
    for (let joint = 2; joint < firmJoints; joint++) {
      const pull = firmPull * 0.6 ** (joint - 2) * seconds;
      vx[joint] = (vx[joint] as number) + ((x[1] as number) + alongX * link * (joint - 1) - (x[joint] as number)) * pull;
      vy[joint] = (vy[joint] as number) + ((y[1] as number) + alongY * link * (joint - 1) - (y[joint] as number)) * pull;
    }
    for (let joint = 1; joint < joints; joint++) {
      const slow = Math.exp(-(drag + calm * Math.exp(-((Math.hypot(vx[joint] as number, vy[joint] as number) / calmSpeed) ** 2))) * seconds);
      vx[joint] = (vx[joint] as number) * slow;
      vy[joint] = ((vy[joint] as number) + gravity * seconds) * slow;
      nx[joint] = (x[joint] as number) + (vx[joint] as number) * seconds;
      ny[joint] = (y[joint] as number) + (vy[joint] as number) * seconds;
    }
    for (let round = 0; round < rounds; round++) {
      for (let joint = 0; joint < joints - 1; joint++) hold(joint, joint + 1, lengthOf(joint), 1, false);
      for (let joint = 1; joint < joints - 2; joint++) hold(joint, joint + 2, link * 1.7, stiffness * (1 - joint / joints), true);
    }
    for (let joint = 1; joint < joints; joint++) {
      const wide = nx[joint] as number;
      const high = ny[joint] as number;
      if (wide < wall || wide > room.width - wall) {
        nx[joint] = Math.min(room.width - wall, Math.max(wall, wide));
        ny[joint] = high - (high - (y[joint] as number)) * grip;
      }
      if (high < wall || high > room.height - wall) {
        ny[joint] = Math.min(room.height - wall, Math.max(wall, high));
        nx[joint] = (nx[joint] as number) - ((nx[joint] as number) - (x[joint] as number)) * grip;
      }
    }
    let fastest = 0;
    for (let joint = 0; joint < joints; joint++) {
      vx[joint] = ((nx[joint] as number) - (x[joint] as number)) / seconds;
      vy[joint] = ((ny[joint] as number) - (y[joint] as number)) / seconds;
      x[joint] = nx[joint] as number;
      y[joint] = ny[joint] as number;
      fastest = Math.max(fastest, Math.hypot(vx[joint] as number, vy[joint] as number));
    }
    if (fastest > stillSpeed) movedAt = time;
    speed += (Math.hypot(vx[joints - 1] as number, vy[joints - 1] as number) - speed) * 0.35;
    return crack();
  }

  return {
    x,
    y,
    get still() {
      return time - movedAt > stillMs;
    },
    step(next, ms, room) {
      const count = Math.max(1, Math.round(Math.min(ms, longestMs) / stepMs));
      const from = hand;
      let place: Spot | null = null;
      for (let at = 1; at <= count; at++) {
        const part = at / count;
        place = tick({ x: from.x + (next.x - from.x) * part, y: from.y + (next.y - from.y) * part }, Math.min(ms, longestMs) / count / 1000, room) ?? place;
      }
      hand = { ...next };
      return place;
    },
    lash(to) {
      side = to;
      lashAt = time;
      lashOwed = true;
    },
    carry(next) {
      for (let joint = 0; joint < joints; joint++) {
        x[joint] = (x[joint] as number) + next.x - hand.x;
        y[joint] = (y[joint] as number) + next.y - hand.y;
      }
      hand = { ...next };
    },
  };
}
