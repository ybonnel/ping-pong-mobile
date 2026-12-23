"use strict";

const byId = (id) => document.getElementById(id);
const canvas = byId("court");
const scene = createScene(canvas);
const pauseButton = byId("pause-button");
const menuButton = byId("menu-button");
const soundButton = byId("sound-button");
const matchCall = byId("match-call");
const overlays = {
  menu: byId("menu-overlay"),
  paused: byId("pause-overlay"),
  finished: byId("end-overlay"),
};
const { halfWidth, halfLength, net } = TABLE;
const STEP = 1 / 180;
const GRAVITY = 9.81;
const DRAG = .27;
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const interpolate = (a, b, t) => a + (b - a) * t;
const difficulties = {
  easy: { reaction: .23, speed: 1.75, aim: .18, error: .27, power: .28, reach: .24 },
  medium: { reaction: .13, speed: 2.65, aim: .33, error: .16, power: .52, reach: .24 },
  hard: { reaction: .07, speed: 3.55, aim: .5, error: .08, power: .68, reach: .25 },
};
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
  byId("call-title").textContent = title;
  byId("call-detail").textContent = detail;
  matchCall.hidden = state !== "playing" || !title;
}

function clearPointer() {
  const id = pointer?.id;
  pointer = stroke = null;
  if (id !== undefined && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
}

function draw() {
  scene.draw(player, opponent, ball, trail, rings);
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
}

function freshBall(x, y, z) {
  return { x, y, z, vx: 0, vy: 0, vz: 0, top: 0, side: 0 };
}

function prepareServe() {
  phase = "serve";
  phaseTime = server === "ai" ? 1.25 : 0;
  const racket = server === "player" ? player : opponent;
  const x = clamp(racket.x, -.43, .43);
  ball = freshBall(x, .30, -directionOf(server) * 1.49);
  trail.length = 0;
  stroke = null;
  call("Service !", server === "player" ? "Glisse vers l’avant pour servir" : "L’IA est au service");
}

function start() {
  difficulty = difficulties[document.querySelector('input[name="difficulty"]:checked').value];
  resetCourt();
  server = "player";
  clock = 0;
  reaction = 0;
  aiTarget = { x: 0, y: .26 };
  showState("playing");
  updateScore();
  prepareServe();
}

function menu() {
  resetCourt();
  call();
  showState("menu");
  updateScore();
}

function aimShot(targetX, targetZ, duration, top, side) {
  // Integrate constant gravity and linear drag analytically, then approximate the spin force.
  const travel = -Math.expm1(-DRAG * duration) / DRAG;
  const fall = (duration - travel) / DRAG;
  const vz = (targetZ - ball.z) / travel;
  ball.vx = (targetX - ball.x - side * Math.abs(vz) * .36 * fall * .66) / travel;
  ball.vy = (BALL_RADIUS - ball.y + (GRAVITY + top * Math.abs(vz) * .30 * .83) * fall) / travel;
  ball.vz = vz;
  ball.top = top;
  ball.side = side;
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
}

function launchServe(lateral = 0) {
  const direction = directionOf(server);
  const firstX = clamp(ball.x + lateral * .23, -.48, .48);
  aimShot(firstX, -direction * .47, .33, .18, lateral * .5);
  beginShot(server, true);
  stroke = null;
  if (pointer) pointer.origin = pointer.last;
}

function playerReturn() {
  const { power, lateral, top } = stroke || { power: .07, lateral: 0, top: 0 };
  const long = Math.max(0, power - .88);
  const x = clamp(ball.x * .20, -.16, .16) + lateral * (.52 + Math.abs(lateral) * .19);
  const z = .47 + Math.min(power, .88) * .88 + long * 1.52;
  aimShot(x, z, .79 - Math.min(power, 1.3) * .15, top, lateral * 1.27);
  beginShot("player", false);
  player.tilt = lateral;
  stroke = null;
}

function aiReturn() {
  const targetX = clamp((Math.random() * 2 - 1) * difficulty.aim + ball.x * .22, -.65, .65);
  const reach = difficulty.power;
  aimShot(targetX, -(.72 + reach * .58), .78 - reach * .16, reach * 1.27, targetX * .65);
  beginShot("ai", false);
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
  ball.vy *= -.88;
  ball.vz *= clamp(.89 + ball.top * .055, .77, 1.03);
  ball.vx = ball.vx * .94 + ball.side * .075;
  ball.top *= .82;
  ball.side *= .8;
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

function stepBall(dt) {
  const last = { x: ball.x, y: ball.y, z: ball.z };
  const longitudinal = Math.abs(ball.vz);
  ball.vx += (-DRAG * ball.vx + ball.side * longitudinal * .36) * dt;
  ball.vy += (-GRAVITY - DRAG * ball.vy - ball.top * longitudinal * .30) * dt;
  ball.vz -= DRAG * ball.vz * dt;
  ball.top *= 1 - .45 * dt;
  ball.side *= 1 - .45 * dt;
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.z += ball.vz * dt;
  const tableAt = last.y >= BALL_RADIUS && ball.y < BALL_RADIUS ? (BALL_RADIUS - last.y) / (ball.y - last.y) : Infinity;
  const netAt = !shot.crossed && sideOf(last.z) !== sideOf(ball.z) ? -last.z / (ball.z - last.z) : Infinity;
  if (netAt < tableAt) {
    ball.x = interpolate(last.x, ball.x, netAt);
    ball.y = interpolate(last.y, ball.y, netAt);
    ball.z = 0;
    shot.crossed = true;
    netContact();
  } else if (tableAt < Infinity) {
    ball.x = interpolate(last.x, ball.x, tableAt);
    ball.z = interpolate(last.z, ball.z, tableAt);
    ball.y = BALL_RADIUS;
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

canvas.addEventListener("pointerdown", (event) => {
  if (state !== "playing" || event.button !== 0 || pointer) return;
  aim = pointFrom(event);
  pointer = { id: event.pointerId, origin: aim, last: aim, sample: aim };
  stroke = { power: .07, top: 0, lateral: 0, anchor: aim, time: clock };
  canvas.setPointerCapture(event.pointerId);
});

function movePointer(event, point) {
  if (pointer?.id !== event.pointerId) {
    if (!pointer && event.pointerType === "mouse") aim = point;
    return;
  }
  aim = point;
  pointer.last = point;
  const { origin, sample } = pointer;
  const up = (origin.y - point.y) / point.scale;
  const lateral = (point.x - origin.x) / point.scale;
  const elapsed = clamp((point.t - sample.t) / 1000, .032, .16);
  const speed = (sample.y - point.y) / (point.scale * elapsed);
  const sideSpeed = (point.x - sample.x) / (point.scale * elapsed);
  if (point.t - sample.t > 85) pointer.sample = point;
  if (phase === "serve" && server === "player" && up > .09 && up > Math.abs(lateral) * .55) {
    launchServe(clamp(lateral * 5.5, -1, 1));
    return;
  }
  if (phase !== "rally") return;
  const forward = Math.max(0, speed);
  const power = clamp(.08 + Math.max(0, up) * 2.4 + forward * .095, .05, 1.42);
  const spin = clamp(lateral * 2.2 + sideSpeed * .14, -1.4, 1.4);
  stroke = { power, top: clamp(Math.max(0, up) * 4 + forward * .24, 0, 2.7), lateral: spin, anchor: sample, time: clock };
}

canvas.addEventListener("pointermove", (event) => {
  if (state === "playing") movePointer(event, pointFrom(event));
});
canvas.addEventListener("pointerup", (event) => {
  if (pointer?.id !== event.pointerId) return;
  const end = pointFrom(event);
  if (Math.hypot(end.x - pointer.last.x, end.y - pointer.last.y) > 2) movePointer(event, end);
  pointer = null;
});
for (const type of ["pointercancel", "lostpointercapture"]) {
  canvas.addEventListener(type, (event) => { if (pointer?.id === event.pointerId) clearPointer(); });
}

function movePlayer(dt) {
  const incoming = phase === "rally" && shot.hitter === "ai" && received() && ball.vz < 0;
  const hittable = incoming && ball.z <= -.76 && ball.z >= -1.94;
  const z = hittable ? clamp(ball.z, -1.88, -.84) : -1.52;
  player.z = interpolate(player.z, z, Math.min(1, dt * 27));
  const target = aim ? scene.unproject(aim.x, aim.y, z) : { x: .27, y: .25 };
  const x = clamp(target.x, -1.08, 1.08);
  const y = clamp(target.y, .075, .83);
  player.tilt = interpolate(player.tilt, clamp((x - player.x) * 2.4, -1.3, 1.3), dt * 13);
  player.x = interpolate(player.x, x, dt * 42);
  player.y = interpolate(player.y, y, dt * 42);
  if (!hittable || (!pointer && (!stroke || clock - stroke.time > .22))) return;
  const close = (px, py) => ((px - ball.x) / .23) ** 2 + ((py - ball.y) / .235) ** 2 < 1;
  const recent = stroke && clock - stroke.time < .22 ? stroke : null;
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
  const hittable = incoming && received() && ball.z >= 1.05 && ball.z <= 1.91;
  opponent.z = interpolate(opponent.z, hittable ? ball.z : 1.52, dt * 20);
  opponent.tilt = interpolate(opponent.tilt, (aiTarget.x - opponent.x) * 2, dt * 9);
  if (hittable && Math.abs(ball.x - opponent.x) <= difficulty.reach && Math.abs(ball.y - opponent.y) < .22) {
    opponent.z = ball.z;
    aiReturn();
  }
}

function update(dt) {
  clock += dt;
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
    else if ((phaseTime -= dt) <= 0) launchServe(Math.random() * .86 - .43);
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
