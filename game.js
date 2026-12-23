"use strict";

const byId = (id) => document.getElementById(id);
const canvas = byId("court");
const scene = createScene(canvas);
const pauseButton = byId("pause-button");
const menuButton = byId("menu-button");
const soundButton = byId("sound-button");
const matchCall = byId("match-call");
const spinBadge = byId("spin-badge");
const spinBar = byId("spin-bar");
const spinButtons = [...spinBar.querySelectorAll("button")];
const spinHint = byId("spin-hint").textContent;
const overlays = {
  menu: byId("menu-overlay"),
  paused: byId("pause-overlay"),
  finished: byId("end-overlay"),
};
const { halfWidth, halfLength, net } = TABLE;
const STEP = 1 / 180;
const GRAVITY = 9.81;
const DRAG = .27;
const SPIN_DECAY = .52;
const MAGNUS_TOP = .67;
const MAGNUS_SIDE = .76;
const SWIPE_WINDOW = 120;
const SWIPE_GRACE = .18;
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const interpolate = (a, b, t) => a + (b - a) * t;
const difficulties = {
  easy: { reaction: .23, speed: 1.75, aim: .18, error: .27, power: .28, reach: .24, spin: .53 },
  medium: { reaction: .13, speed: 2.65, aim: .33, error: .16, power: .52, reach: .24, spin: 1 },
  hard: { reaction: .07, speed: 3.55, aim: .5, error: .08, power: .68, reach: .25, spin: 1.31 },
};
const aiSpinPatterns = [[1.48, 0], [-1.51, 0], [0, -1.59], [1.27, 1.52], [-1.37, -1.15], [0, 1.64]];
const spinPresets = { lift: { top: 2.02, side: 0 }, chop: { top: -2.02, side: 0 },
  left: { top: 0, side: -1.90 }, right: { top: 0, side: 1.90 } };
const makeRacket = (x, z) => ({ x, y: .25, z, tilt: 0, swing: 0 });
const player = makeRacket(.27, -1.52);
const opponent = makeRacket(0, 1.52);
const score = { player: 0, ai: 0 };
const trail = [];
const rings = [];
let state = "menu";
let phase = "serve";
let phaseTime = 0;
let clock = 0;
let difficulty = difficulties.medium;
let server = "player";
let shot;
let ball;
let trailTime = 0;
let pointer = null;
let aim = null;
let stroke = null;
let spinPreset = "auto";
let serveHintUntil = 0;
let aiSpinTurn = 0;
let spinTime = 0;
let reaction = 0;
let aiTarget = { x: 0, y: .26 };
let audio;
let audioOutput;
let muted = false;

const notes = {
  bounce: [[605, 0, .048, .17, "sine", 285]],
  hit: [[295, 0, .069, .19, "triangle", 123]],
  tape: [[1060, 0, .075, .10, "triangle", 360]],
  point: [[392, 0, .12, .10, "sine", 392], [523, .10, .16, .12, "triangle", 523]],
  victory: [[523, 0, .13, .10, "triangle", 523], [659, .12, .14, .10, "triangle", 659], [784, .25, .25, .12, "triangle", 784]],
};

function unlockAudio() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio || muted) return;
  if (!audio) {
    audio = new Audio();
    audioOutput = audio.createGain();
    audioOutput.connect(audio.destination);
  }
  if (audio.state !== "running") audio.resume().catch(() => {});
}

function sound(name) {
  if (muted || audio?.state !== "running") return;
  for (const [frequency, delay, length, volume, shape, end] of notes[name]) {
    const t = audio.currentTime + delay;
    const oscillator = audio.createOscillator();
    const envelope = audio.createGain();
    oscillator.type = shape;
    oscillator.frequency.setValueAtTime(frequency, t);
    oscillator.frequency.exponentialRampToValueAtTime(end, t + length);
    envelope.gain.setValueAtTime(.0001, t);
    envelope.gain.exponentialRampToValueAtTime(volume, t + .006);
    envelope.gain.exponentialRampToValueAtTime(.0001, t + length);
    oscillator.connect(envelope).connect(audioOutput);
    oscillator.start(t);
    oscillator.stop(t + length);
  }
}

function call(title = "", detail = "") {
  if (title) {
    spinTime = 0;
    spinBadge.hidden = true;
  }
  byId("call-title").textContent = title;
  byId("call-detail").textContent = detail;
  matchCall.hidden = state !== "playing" || !title;
}

function announceSpin(hitter) {
  const { top, side } = ball;
  const kind = spinKind(top, side);
  spinTime = kind ? 1.25 : 0;
  spinBadge.hidden = !kind;
  if (!kind) return;
  const vertical = kind === "lift" ? (top >= 1.95 ? "Gros lift" : "Lift") : kind === "chop" ? "Coupé" : "";
  const lateral = Math.abs(side) >= SPIN_THRESHOLD ? `Effet ${side < 0 ? "←" : "→"}` : "";
  spinBadge.dataset.spin = kind;
  spinBadge.dataset.direction = side > 0 ? "right" : "left";
  byId("spin-source").textContent = nameOf(hitter);
  byId("spin-label").textContent = [vertical, lateral].filter(Boolean).join(" + ");
}

function clearPointer() {
  const id = pointer?.id;
  pointer = stroke = null;
  if (id !== undefined && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
}

function draw() {
  const gesture = phase === "serve" && server === "player" && pointer ? stroke : recentStroke();
  scene.draw(player, opponent, ball, trail, rings, state === "playing" ? playerSpin(gesture || undefined) : null);
}

function showState(next) {
  state = next;
  for (const [name, overlay] of Object.entries(overlays)) overlay.hidden = name !== next;
  menuButton.disabled = next === "menu";
  pauseButton.disabled = next !== "playing" && next !== "paused";
  pauseButton.classList.toggle("is-paused", next === "paused");
  const label = next === "paused" ? "Reprendre la partie" : "Mettre en pause";
  pauseButton.setAttribute("aria-label", label);
  pauseButton.title = label;
  matchCall.hidden = next !== "playing" || !byId("call-title").textContent;
  spinBadge.hidden = next !== "playing" || spinTime <= 0;
  if (next !== "playing") clearPointer();
  draw();
}

const other = (side) => side === "player" ? "ai" : "player";
const sideOf = (z) => z < 0 ? "player" : "ai";
const directionOf = (side) => side === "player" ? 1 : -1;
const nameOf = (side) => side === "player" ? "Toi" : "IA";

function serverAt(total) {
  const round = total >= 20 ? total - 20 : Math.floor(total / 2);
  return round % 2 === 0 ? "player" : "ai";
}

function updateScore() {
  byId("score-one").textContent = score.player;
  byId("score-two").textContent = score.ai;
  byId("serve-status").textContent = state === "menu" ? "MANCHE UNIQUE" : `SERVICE · ${nameOf(server).toUpperCase()}`;
}

function resetCourt() {
  score.player = score.ai = 0;
  Object.assign(player, makeRacket(.27, -1.52));
  Object.assign(opponent, makeRacket(0, 1.52));
  aim = null;
  clearPointer();
  trail.length = rings.length = 0;
  ball = shot = null;
  spinTime = 0;
  serveHintUntil = 0;
}

function freshBall(x, y, z) {
  return { x, y, z, vx: 0, vy: 0, vz: 0, top: 0, side: 0, spinAngle: 0 };
}

function prepareServe(showHint = false) {
  phase = "serve";
  phaseTime = server === "ai" ? 1.25 : 0;
  const racket = server === "player" ? player : opponent;
  const x = clamp(racket.x, -.43, .43);
  ball = freshBall(x, .30, -directionOf(server) * 1.49);
  trail.length = 0;
  stroke = null;
  serveHintUntil = showHint ? clock + 4.5 : 0;
  call("Service !", showHint ? spinHint : server === "player" ? "Glisse puis relâche pour servir" : "L’IA est au service");
}

function start() {
  difficulty = difficulties[document.querySelector('input[name="difficulty"]:checked').value];
  resetCourt();
  server = "player";
  clock = 0;
  aiSpinTurn = 0;
  reaction = 0;
  aiTarget = { x: 0, y: .26 };
  showState("playing");
  updateScore();
  prepareServe(true);
}

function menu() {
  resetCourt();
  call();
  showState("menu");
  updateScore();
}

function shotVelocity(targetX, targetZ, duration, top, side) {
  const travel = -Math.expm1(-DRAG * duration) / DRAG;
  const fall = (duration - travel) / DRAG;
  const spinTravel = (travel + Math.expm1(-(DRAG + SPIN_DECAY) * duration) / (DRAG + SPIN_DECAY)) / SPIN_DECAY;
  const vz = (targetZ - ball.z) / travel;
  return {
    vx: (targetX - ball.x - side * Math.abs(vz) * MAGNUS_SIDE * spinTravel * .91) / travel,
    vy: (BALL_RADIUS - ball.y + GRAVITY * fall + top * Math.abs(vz) * MAGNUS_TOP * spinTravel) / travel,
    vz, top, side,
  };
}

function beginShot(hitter, serve) {
  phase = "rally";
  shot = { hitter, serve, bounces: 0, crossed: false, tape: false };
  trail.length = 0;
  trailTime = 0;
  reaction = 0;
  const racket = hitter === "player" ? player : opponent;
  racket.swing = 1;
  sound("hit");
  call();
  announceSpin(hitter);
}

function tableBounce(moving) {
  moving.vy *= -clamp(.86 + moving.top * .085, .64, .98);
  moving.vz *= clamp(.88 + moving.top * .128, .59, 1.12);
  moving.vx = moving.vx * .94 + moving.side * .26;
  moving.top *= .82;
  moving.side *= .78;
}

function serveLanding(velocity, direction) {
  const candidate = { ...ball, ...velocity };
  let crossed = false;
  let bounced = false;
  for (let i = 0; i < 230; i += 1) {
    const contact = advanceBall(candidate, STEP, crossed);
    if (contact === "net") {
      if (!bounced || candidate.y < net + BALL_RADIUS + .01) return null;
      crossed = true;
    } else if (contact === "table") {
      if (Math.abs(candidate.x) > halfWidth - .05 || Math.abs(candidate.z) > halfLength - .06) return null;
      if (crossed) return candidate;
      if (bounced || candidate.z * direction > -.07) return null;
      bounced = true;
      tableBounce(candidate);
    }
  }
  return null;
}

function serveVelocity(top, side, direction) {
  const firstX = clamp(ball.x * .48 - side * .12, -.38, .38);
  const chopped = top < -SPIN_THRESHOLD;
  const durations = chopped ? [.41, .45, .49, .53, .57, .61, .65, .68] : [.29, .32, .35, .38, .41, .44];
  const depths = chopped ? [.52, .43, .35, .28, .22, .17, .13, .09] : [.66, .55, .44, .33, .22];
  const targetDepth = .79 - Math.max(0, -top) * .18;
  let best = null;
  let bestError = Infinity;
  for (const duration of durations) {
    for (const depth of depths) {
      const velocity = shotVelocity(firstX, -direction * depth, duration, top, side);
      const landing = serveLanding(velocity, direction);
      if (!landing) continue;
      const error = Math.abs(landing.z * direction - targetDepth) + Math.abs(landing.x - side * .18) * .35 + Math.abs(duration - .35) * .5;
      if (error < bestError) {
        bestError = error;
        best = velocity;
      }
    }
  }
  return best;
}

function launchServe(transform = {}) {
  const { top = 0, side = 0 } = transform;
  const direction = directionOf(server);
  const velocity = serveVelocity(top, side, direction) || serveVelocity(top * .68, side * .68, direction)
    || shotVelocity(0, -direction * .44, .35, 0, 0);
  Object.assign(ball, velocity);
  beginShot(server, true);
  stroke = null;
}

function hitReturn(hitter, targetX, targetZ, duration, top, side) {
  const incomingTop = ball.top;
  const incomingSide = ball.side;
  const velocity = shotVelocity(targetX, targetZ, duration, top, side);
  velocity.vx += clamp(incomingSide * .12, -.24, .24);
  velocity.vy += clamp(incomingTop * .13, -.26, .26);
  velocity.vz += directionOf(hitter) * clamp(incomingTop * .14, -.28, .28);
  Object.assign(ball, velocity);
  beginShot(hitter, false);
}

function playerSpin({ top = 0, side = 0 } = {}) {
  const preset = spinPresets[spinPreset];
  if (!preset) return { top, side };
  return {
    top: clamp(preset.top + top * (preset.top ? .22 : .62), -2.55, 2.55),
    side: clamp(preset.side + side * (preset.side ? .22 : .62), -2.35, 2.35),
  };
}

function playerReturn() {
  const { power = .07, lateral = 0 } = stroke || {};
  const { top, side } = playerSpin(stroke || undefined);
  const long = Math.max(0, power - .88);
  const x = clamp(ball.x * .20, -.16, .16) + lateral * (.44 + Math.abs(lateral) * .16);
  const z = .53 + Math.min(power, .88) * .82 + long * 1.45;
  hitReturn("player", x, z, .78 - Math.min(power, 1.3) * .13 + Math.max(0, -top) * .016, top, side);
  player.tilt = lateral;
  stroke = null;
}

function nextAISpin() {
  const [top, side] = aiSpinPatterns[aiSpinTurn++ % aiSpinPatterns.length];
  return { top: top * difficulty.spin, side: side * difficulty.spin };
}

function aiReturn() {
  const targetX = clamp((Math.random() * 2 - 1) * difficulty.aim + ball.x * .22, -.65, .65);
  const reach = difficulty.power;
  const { top, side } = nextAISpin();
  hitReturn("ai", targetX, -(.72 + reach * .52), .79 - reach * .13, top, side);
}

function awardPoint(winner, reason) {
  score[winner] += 1;
  server = serverAt(score.player + score.ai);
  updateScore();
  phase = "between";
  phaseTime = 1.05;
  sound("point");
  if (score[winner] >= 11 && score[winner] - score[other(winner)] >= 2) {
    byId("winner").textContent = winner === "player" ? "Tu as gagné !" : "L’IA a gagné !";
    byId("final-score").textContent = `${score.player} – ${score.ai}`;
    if (winner === "player") sound("victory");
    showState("finished");
  } else {
    call(reason, winner === "player" ? "Point pour toi" : "Point pour l’IA");
  }
}

const received = () => shot.bounces === (shot.serve ? 2 : 1);

function surfaceContact() {
  const inside = Math.abs(ball.x) <= halfWidth && Math.abs(ball.z) <= halfLength;
  if (!inside) {
    awardPoint(received() ? shot.hitter : other(shot.hitter), received() ? "Point !" : "Dehors !");
    return;
  }
  rings.push({ x: ball.x, z: ball.z, life: .33 });
  sound("bounce");
  if (received()) {
    awardPoint(shot.hitter, "Double rebond !");
    return;
  }
  const servingBounce = shot.serve && shot.bounces === 0;
  if (sideOf(ball.z) !== (servingBounce ? shot.hitter : other(shot.hitter)) || (!servingBounce && !shot.crossed)) {
    awardPoint(other(shot.hitter), "Faute !");
    return;
  }
  shot.bounces += 1;
  if (shot.serve && shot.tape && received()) {
    phase = "between";
    phaseTime = 1.05;
    call("Balle à remettre", "Le service a touché le filet");
    return;
  }
  tableBounce(ball);
}

function netContact() {
  const reach = halfWidth + net + BALL_RADIUS;
  if (Math.abs(ball.x) > reach || ball.y - BALL_RADIUS >= net) return;
  sound("tape");
  if (ball.y < net - BALL_RADIUS * .32) {
    awardPoint(received() ? shot.hitter : other(shot.hitter), "Filet !");
    return;
  }
  shot.tape = true;
  ball.vz *= .55;
  ball.vx *= .8;
  ball.vy = Math.max(.20, ball.vy * .58 + .18);
}

function advanceBall(moving, dt, crossed) {
  const { x, y, z } = moving;
  const longitudinal = Math.abs(moving.vz);
  moving.vx += (-DRAG * moving.vx + moving.side * longitudinal * MAGNUS_SIDE) * dt;
  moving.vy += (-GRAVITY - DRAG * moving.vy - moving.top * longitudinal * MAGNUS_TOP) * dt;
  moving.vz -= DRAG * moving.vz * dt;
  moving.spinAngle += (moving.top * 7 + moving.side * 3) * dt;
  moving.top *= 1 - SPIN_DECAY * dt;
  moving.side *= 1 - SPIN_DECAY * dt;
  moving.x += moving.vx * dt;
  moving.y += moving.vy * dt;
  moving.z += moving.vz * dt;
  const tableAt = y >= BALL_RADIUS && moving.y < BALL_RADIUS ? (BALL_RADIUS - y) / (moving.y - y) : Infinity;
  const netAt = !crossed && sideOf(z) !== sideOf(moving.z) ? -z / (moving.z - z) : Infinity;
  if (netAt < tableAt) {
    moving.x = interpolate(x, moving.x, netAt);
    moving.y = interpolate(y, moving.y, netAt);
    moving.z = 0;
    return "net";
  }
  if (tableAt < Infinity) {
    moving.x = interpolate(x, moving.x, tableAt);
    moving.z = interpolate(z, moving.z, tableAt);
    moving.y = BALL_RADIUS;
    return "table";
  }
  return null;
}

function stepBall(dt) {
  const last = { x: ball.x, y: ball.y, z: ball.z, top: ball.top, side: ball.side };
  const contact = advanceBall(ball, dt, shot.crossed);
  if (contact === "net") {
    shot.crossed = true;
    netContact();
  } else if (contact === "table") {
    surfaceContact();
  }
  if (phase !== "rally") return;
  trailTime += dt;
  if (trailTime >= .014) {
    trailTime = 0;
    trail.push(last);
    if (trail.length > 7) trail.shift();
  }
}

function pointFrom(event) {
  const bounds = canvas.getBoundingClientRect();
  return { x: event.clientX - bounds.left, y: event.clientY - bounds.top,
    scale: Math.min(bounds.width, bounds.height * 1.1), t: event.timeStamp };
}

function recentStroke() {
  return stroke && clock - stroke.time <= SWIPE_GRACE ? stroke : null;
}

canvas.addEventListener("pointerdown", (event) => {
  if (state !== "playing" || event.button !== 0 || pointer) return;
  aim = pointFrom(event);
  pointer = { id: event.pointerId, origin: aim, samples: [{ ...aim, vx: 0, vy: 0 }] };
  stroke = { anchor: aim, time: clock, committed: false };
  canvas.setPointerCapture(event.pointerId);
});

function movePointer(event, point) {
  if (pointer?.id !== event.pointerId) {
    if (!pointer && event.pointerType === "mouse") aim = point;
    return;
  }
  aim = point;
  const { origin, samples } = pointer;
  const previous = samples.at(-1);
  const elapsed = Math.max(.016, (point.t - previous.t) / 1000);
  const dx = (point.x - previous.x) / point.scale;
  const dy = (previous.y - point.y) / point.scale;
  const cutoff = point.t - SWIPE_WINDOW;
  while (samples.length > 1 && samples[1].t <= cutoff) samples.shift();
  samples.push({ ...point, vx: Math.abs(dx) >= .003 ? dx / elapsed : 0, vy: Math.abs(dy) >= .003 ? dy / elapsed : 0 });
  const sample = samples[0];
  let speed = 0;
  let sideSpeed = 0;
  for (const entry of samples) {
    if (entry.t < cutoff) continue;
    if (Math.abs(entry.vy) > Math.abs(speed)) speed = entry.vy;
    if (Math.abs(entry.vx) > Math.abs(sideSpeed)) sideSpeed = entry.vx;
  }
  const axisSpin = (distance, velocity, limit) => clamp(
    (Math.abs(distance) >= .012 ? distance * 7.5 : 0) + clamp(velocity, -6, 6) * .32, -limit, limit,
  );
  const base = phase === "serve" ? origin : sample;
  const vertical = (base.y - point.y) / point.scale;
  const horizontal = (point.x - base.x) / point.scale;
  const power = clamp(.08 + Math.max(0, vertical) * 2.5 + Math.max(0, Math.min(6, speed)) * .07, .05, 1.42);
  stroke = {
    power, lateral: clamp(horizontal * 3.1 + sideSpeed * .075, -1.4, 1.4),
    top: axisSpin(vertical, speed, 2.55), side: axisSpin(horizontal, sideSpeed, 2.35),
    anchor: sample, time: clock,
    committed: Math.hypot(vertical, horizontal) >= .029 || Math.max(Math.abs(speed), Math.abs(sideSpeed)) >= 1.2,
  };
}

canvas.addEventListener("pointermove", (event) => {
  if (state === "playing") movePointer(event, pointFrom(event));
});
canvas.addEventListener("pointerup", (event) => {
  if (pointer?.id !== event.pointerId) return;
  const end = pointFrom(event);
  const last = pointer.samples.at(-1);
  if (Math.hypot(end.x - last.x, end.y - last.y) > 2) movePointer(event, end);
  const distance = Math.hypot(end.x - pointer.origin.x, end.y - pointer.origin.y) / end.scale;
  pointer = null;
  if (phase === "serve" && server === "player" && distance >= .055) launchServe(playerSpin(stroke || undefined));
  else if (stroke) stroke.committed = true;
});
for (const type of ["pointercancel", "lostpointercapture"]) {
  canvas.addEventListener(type, (event) => { if (pointer?.id === event.pointerId) clearPointer(); });
}

function movePlayer(dt) {
  const incoming = phase === "rally" && shot.hitter === "ai" && received() && ball.vz < 0;
  const hittingDepth = ball?.top < -.7 ? .43 : .76;
  const hittable = incoming && ball.z <= -hittingDepth && ball.z >= -1.94;
  const z = hittable ? clamp(ball.z, -1.88, -hittingDepth) : -1.52;
  player.z = interpolate(player.z, z, Math.min(1, dt * 27));
  const target = aim ? scene.unproject(aim.x, aim.y, z) : { x: .27, y: .25 };
  const x = clamp(target.x, -1.08, 1.08);
  const y = clamp(target.y, .075, .83);
  player.tilt = interpolate(player.tilt, clamp((x - player.x) * 2.4, -1.3, 1.3), dt * 13);
  player.x = interpolate(player.x, x, dt * 42);
  player.y = interpolate(player.y, y, dt * 42);
  const recent = recentStroke();
  if (!hittable || (!pointer && !recent)) return;
  const close = (px, py) => ((px - ball.x) / .23) ** 2 + ((py - ball.y) / .235) ** 2 < 1;
  if (pointer && recent && !recent.committed && clock - recent.time < .085) return;
  const anchor = recent && scene.unproject(recent.anchor.x, recent.anchor.y, z);
  if (close(player.x, player.y) || (anchor && close(anchor.x, anchor.y))) {
    if (!recent) stroke = null;
    player.z = ball.z;
    playerReturn();
  }
}

function moveOpponent(dt) {
  const incoming = phase === "rally" && shot.hitter === "player" && ball.vz > 0;
  reaction -= dt;
  if (reaction <= 0) {
    const ahead = incoming ? clamp((1.25 - ball.z) / ball.vz, 0, .30) : 0;
    const error = difficulty.error * Math.sin(clock * 3.9);
    aiTarget = incoming
      ? { x: clamp(ball.x + ball.vx * ahead + error, -.87, .87), y: clamp(ball.y, .14, .61) }
      : { x: 0, y: .26 };
    reaction = difficulty.reaction;
  }
  const distance = difficulty.speed * dt;
  opponent.x += clamp(aiTarget.x - opponent.x, -distance, distance);
  opponent.y += clamp(aiTarget.y - opponent.y, -distance * .85, distance * .85);
  const hittable = incoming && received() && ball.z >= (ball.top < -.7 ? .43 : 1.05) && ball.z <= 1.91;
  opponent.z = interpolate(opponent.z, hittable ? ball.z : 1.52, dt * 20);
  opponent.tilt = interpolate(opponent.tilt, (aiTarget.x - opponent.x) * 2, dt * 9);
  if (hittable && Math.abs(ball.x - opponent.x) <= difficulty.reach && Math.abs(ball.y - opponent.y) < .22) {
    opponent.z = ball.z;
    aiReturn();
  }
}

function update(dt) {
  clock += dt;
  if (serveHintUntil > 0 && clock >= serveHintUntil) {
    serveHintUntil = 0;
    if (phase === "serve" && server === "player") call("Service !", "Glisse puis relâche pour servir");
  }
  if (spinTime > 0 && (spinTime -= dt) <= 0) spinBadge.hidden = true;
  player.swing = Math.max(0, player.swing - dt * 3.6);
  opponent.swing = Math.max(0, opponent.swing - dt * 3.6);
  for (let i = rings.length - 1; i >= 0; i -= 1) {
    rings[i].life -= dt;
    if (rings[i].life <= 0) rings.splice(i, 1);
  }
  if (phase === "between") {
    if ((phaseTime -= dt) <= 0) prepareServe();
  } else if (phase === "serve") {
    if (server === "player") ball.x = clamp(player.x, -.43, .43);
    else if ((phaseTime -= dt) <= 0) launchServe(nextAISpin());
  } else {
    stepBall(dt);
  }
  if (state !== "playing") return;
  movePlayer(dt);
  moveOpponent(dt);
}

byId("solo-button").addEventListener("click", start);
byId("replay-button").addEventListener("click", start);
for (const id of ["menu-button", "pause-menu-button", "end-menu-button"]) byId(id).addEventListener("click", menu);
pauseButton.addEventListener("click", () => showState(state === "paused" ? "playing" : "paused"));
byId("resume-button").addEventListener("click", () => showState("playing"));
for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel"]) {
  spinBar.addEventListener(type, (event) => {
    event.stopPropagation();
    if (type === "pointerup") unlockAudio();
  });
}
spinButtons.forEach((button) => {
  button.addEventListener("click", () => {
    const next = button.dataset.preset;
    spinPreset = spinPreset === next ? "auto" : next;
    spinButtons.forEach((preset) => preset.setAttribute("aria-pressed", String(preset.dataset.preset === spinPreset)));
    draw();
  });
});
soundButton.addEventListener("click", () => {
  muted = !muted;
  const label = muted ? "Activer le son" : "Couper le son";
  soundButton.setAttribute("aria-label", label);
  soundButton.setAttribute("aria-pressed", String(muted));
  soundButton.title = label;
  if (audioOutput) audioOutput.gain.value = muted ? 0 : 1;
  if (!muted) unlockAudio();
});
document.addEventListener("pointerdown", unlockAudio);
document.addEventListener("pointerup", unlockAudio);
document.addEventListener("keydown", unlockAudio);
window.addEventListener("blur", () => { if (state === "playing") showState("paused"); });

let lastFrame;
let accumulator = 0;

function frame(time) {
  const elapsed = lastFrame === undefined ? 0 : Math.min(.05, (time - lastFrame) / 1000);
  lastFrame = time;
  if (state === "playing") {
    accumulator += elapsed;
    while (accumulator >= STEP && state === "playing") {
      update(STEP);
      accumulator -= STEP;
    }
    draw();
  } else {
    accumulator = 0;
  }
  requestAnimationFrame(frame);
}

function resize() {
  scene.resize();
  draw();
}

new ResizeObserver(resize).observe(canvas);
window.addEventListener("resize", resize);
menu();
resize();
requestAnimationFrame(frame);
