"use strict";

const byId = (id) => document.getElementById(id);
const canvas = byId("court");
const ctx = canvas.getContext("2d");
const pauseButton = byId("pause-button");
const menuButton = byId("menu-button");
const soundButton = byId("sound-button");
const overlays = {
  menu: byId("menu-overlay"),
  paused: byId("pause-overlay"),
  finished: byId("end-overlay"),
};
const WIDTH = 360;
const WALL = 13;
const RADIUS = 5.5;
const PADDLE_DEPTH = 12;
const SERVE_SPEED = 292;
const MAX_SPEED = 790;
const STEP = 1 / 120;
const difficulties = {
  easy: { width: 66, speed: 155, reaction: .24, error: 41, tracking: .48 },
  medium: { width: 72, speed: 250, reaction: .14, error: 28, tracking: .75 },
  hard: { width: 78, speed: 340, reaction: .09, error: 14, tracking: .93 },
};

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const players = Array.from({ length: 2 }, () => ({
  x: WIDTH / 2, width: 84, velocity: 0, target: WIDTH / 2, pointer: null, score: 0,
}));
const ball = { x: WIDTH / 2, y: 0, vx: 0, vy: 0, speed: SERVE_SPEED };
const keys = new Set();
const controls = [["arrowleft", "arrowright", "a", "d"], ["j", "l"]];
const trail = [];
const sparks = [];
let tableHeight = 560;
let tablePaint;
let state = "menu";
let mode = "solo";
let difficulty = difficulties.medium;
let serveTime = 0;
let serveDirection = 1;
let reactionTime = 0;
let aiClock = 0;
let pointMessage = "";
let audio;
let muted = false;

function resize() {
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const dpr = window.devicePixelRatio || 1;
  const oldHeight = tableHeight;
  tableHeight = clamp(WIDTH * height / width, 330, 960);
  ball.y *= tableHeight / oldHeight;
  trail.forEach((point) => { point.y *= tableHeight / oldHeight; });
  sparks.forEach((spark) => { spark.y *= tableHeight / oldHeight; });
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  ctx.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / tableHeight, 0, 0);
  tablePaint = ctx.createLinearGradient(0, 0, WIDTH, tableHeight);
  tablePaint.addColorStop(0, "#103447");
  tablePaint.addColorStop(.48, "#15576a");
  tablePaint.addColorStop(1, "#113b50");
  draw();
}

function unlockAudio() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (muted || !Audio) return;
  if (!audio) audio = new Audio();
  if (audio.state === "suspended") audio.resume().catch(() => {});
}

const sounds = {
  paddle: [[460, 0, .07, .1, "triangle"]],
  wall: [[235, 0, .055, .07, "sine"]],
  point: [[330, 0, .1, .08, "triangle"], [493.88, .09, .17, .1, "triangle"]],
  victory: [[392, .25, .14, .1, "triangle"], [523.25, .38, .14, .1, "triangle"], [659.25, .51, .28, .11, "triangle"]],
};

function sound(name) {
  if (muted || !audio || audio.state !== "running") return;
  for (const [frequency, delay, duration, volume, shape] of sounds[name]) {
    const time = audio.currentTime + delay;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = shape;
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(.0001, time);
    gain.gain.exponentialRampToValueAtTime(volume, time + .008);
    gain.gain.exponentialRampToValueAtTime(.0001, time + duration);
    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.start(time);
    oscillator.stop(time + duration);
  }
}

function clearControls() {
  keys.clear();
  for (const paddle of players) {
    const pointer = paddle.pointer;
    paddle.pointer = null;
    if (pointer !== null && canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
    paddle.target = paddle.x;
    paddle.velocity = 0;
  }
}

function showState(next) {
  state = next;
  for (const [name, overlay] of Object.entries(overlays)) overlay.hidden = name !== next;
  menuButton.disabled = next === "menu";
  pauseButton.disabled = next !== "playing" && next !== "paused";
  pauseButton.classList.toggle("is-paused", next === "paused");
  const pauseLabel = next === "paused" ? "Reprendre la partie" : "Mettre en pause";
  pauseButton.setAttribute("aria-label", pauseLabel);
  pauseButton.title = pauseLabel;
  if (next !== "playing") clearControls();
  if (tablePaint) draw();
}

function updateScore() {
  byId("score-one").textContent = players[0].score;
  byId("score-two").textContent = players[1].score;
  byId("opponent-name").textContent = mode === "solo" ? "IA" : "JOUEUR 2";
  byId("duo-help").hidden = mode !== "duo";
}

function resetPaddles() {
  clearControls();
  for (const paddle of players) {
    paddle.x = paddle.target = WIDTH / 2;
    paddle.score = 0;
  }
}

function prepareServe(direction, message) {
  ball.x = WIDTH / 2;
  ball.y = tableHeight / 2;
  ball.vx = ball.vy = 0;
  ball.speed = SERVE_SPEED;
  trail.length = 0;
  serveDirection = direction;
  serveTime = 1.05;
  pointMessage = message;
  reactionTime = 0;
}

function start(nextMode) {
  mode = nextMode;
  difficulty = difficulties[document.querySelector('input[name="difficulty"]:checked').value];
  resetPaddles();
  players[1].width = mode === "solo" ? difficulty.width : players[0].width;
  sparks.length = 0;
  aiClock = 0;
  updateScore();
  prepareServe(Math.random() < .5 ? -1 : 1, "SERVICE");
  showState("playing");
}

function menu() {
  resetPaddles();
  mode = "solo";
  players[1].width = players[0].width;
  updateScore();
  sparks.length = 0;
  prepareServe(1, "");
  showState("menu");
}

byId("solo-button").addEventListener("click", () => start("solo"));
byId("duo-button").addEventListener("click", () => start("duo"));
byId("replay-button").addEventListener("click", () => start(mode));
for (const id of ["menu-button", "pause-menu-button", "end-menu-button"]) byId(id).addEventListener("click", menu);
pauseButton.addEventListener("click", () => showState(state === "paused" ? "playing" : "paused"));
byId("resume-button").addEventListener("click", () => showState("playing"));
soundButton.addEventListener("click", () => {
  muted = !muted;
  const label = muted ? "Activer le son" : "Couper le son";
  soundButton.setAttribute("aria-label", label);
  soundButton.setAttribute("aria-pressed", String(muted));
  soundButton.title = label;
  if (muted && audio) audio.suspend().catch(() => {});
  if (!muted) unlockAudio();
});
document.addEventListener("pointerdown", unlockAudio);
document.addEventListener("pointerup", unlockAudio);
document.addEventListener("keydown", unlockAudio);
window.addEventListener("blur", () => {
  if (state === "playing") showState("paused");
});

function movePointer(event, paddle, bounds) {
  paddle.target = (event.clientX - bounds.left) * WIDTH / bounds.width;
}

canvas.addEventListener("pointerdown", (event) => {
  if (state !== "playing" || event.button !== 0) return;
  const bounds = canvas.getBoundingClientRect();
  const index = mode === "duo" && event.clientY < bounds.top + bounds.height / 2 ? 1 : 0;
  const paddle = players[index];
  if (paddle.pointer !== null) return;
  paddle.pointer = event.pointerId;
  canvas.setPointerCapture(event.pointerId);
  movePointer(event, paddle, bounds);
});

canvas.addEventListener("pointermove", (event) => {
  const paddle = players.find((player) => player.pointer === event.pointerId);
  if (paddle) movePointer(event, paddle, canvas.getBoundingClientRect());
});

function releasePointer(event) {
  const paddle = players.find((player) => player.pointer === event.pointerId);
  if (paddle) paddle.pointer = null;
}

for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
  canvas.addEventListener(type, releasePointer);
}

document.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();
  if (state === "playing" && (controls[0].includes(key) || (mode === "duo" && controls[1].includes(key)))) {
    event.preventDefault();
    keys.add(key);
  }
});
document.addEventListener("keyup", (event) => keys.delete(event.key.toLowerCase()));

const paddleY = (index) => index === 0 ? tableHeight - 30 : 30;

function movePaddle(paddle, x, dt) {
  const bound = WALL + paddle.width / 2;
  const before = paddle.x;
  paddle.x = clamp(x, bound, WIDTH - bound);
  paddle.velocity = (paddle.x - before) / dt;
}

function moveHuman(index, dt) {
  const paddle = players[index];
  const [left, right, altLeft, altRight] = controls[index];
  const direction = Number(keys.has(right) || keys.has(altRight)) - Number(keys.has(left) || keys.has(altLeft));
  if (paddle.pointer === null && direction) {
    movePaddle(paddle, paddle.x + direction * 405 * dt, dt);
    paddle.target = paddle.x;
  } else {
    movePaddle(paddle, paddle.x + (paddle.target - paddle.x) * (1 - Math.exp(-43 * dt)), dt);
  }
}

function predictX() {
  const wall = WALL + RADIUS;
  const span = WIDTH - 2 * wall;
  const time = Math.max(0, (paddleY(1) + PADDLE_DEPTH / 2 + RADIUS - ball.y) / ball.vy);
  const projected = ball.x - wall + ball.vx * time;
  const folded = ((projected % (span * 2)) + span * 2) % (span * 2);
  return wall + (folded > span ? span * 2 - folded : folded);
}

function moveAi(dt) {
  const paddle = players[1];
  reactionTime -= dt;
  if (reactionTime <= 0) {
    const aim = ball.vy < 0 ? WIDTH / 2 + (predictX() - WIDTH / 2) * difficulty.tracking : WIDTH / 2;
    paddle.target = aim + (ball.vy < 0 ? Math.sin(aiClock * 1.9) * difficulty.error : 0);
    reactionTime = difficulty.reaction;
  }
  const distance = difficulty.speed * dt;
  movePaddle(paddle, paddle.x + clamp(paddle.target - paddle.x, -distance, distance), dt);
}

function burst(x, y, color, amount) {
  for (let i = 0; i < amount; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 28 + Math.random() * 118;
    sparks.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: .18 + Math.random() * .25, color });
  }
}

function hitPaddle(index, contactX, surface) {
  const paddle = players[index];
  const offset = clamp((contactX - paddle.x) / (paddle.width / 2), -1, 1);
  const spin = clamp(paddle.velocity / 690, -1, 1) * .21;
  const angle = clamp(offset * 1.02 + spin, -1.17, 1.17);
  ball.speed = Math.min(MAX_SPEED, ball.speed * 1.075 + 3);
  ball.y = surface;
  ball.vx = Math.sin(angle) * ball.speed;
  ball.vy = Math.cos(angle) * ball.speed * (index === 0 ? -1 : 1);
  burst(contactX, surface, index === 0 ? "#ff9c90" : "#b6edff", 13);
  sound("paddle");
}

function awardPoint(index) {
  players[index].score += 1;
  updateScore();
  sound("point");
  const name = index === 0 ? "Joueur 1" : mode === "solo" ? "L’IA" : "Joueur 2";
  if (players[index].score >= 11 && players[index].score - players[1 - index].score >= 2) {
    byId("winner").textContent = name + " gagne !";
    byId("final-score").textContent = players[0].score + " – " + players[1].score;
    sound("victory");
    showState("finished");
  } else {
    prepareServe(index === 0 ? -1 : 1, "POINT · " + name.toUpperCase());
  }
}

function update(dt) {
  aiClock += dt;
  moveHuman(0, dt);
  if (mode === "duo") moveHuman(1, dt);
  else moveAi(dt);

  for (let i = sparks.length - 1; i >= 0; i -= 1) {
    const spark = sparks[i];
    spark.x += spark.vx * dt;
    spark.y += spark.vy * dt;
    spark.life -= dt;
    if (spark.life <= 0) sparks.splice(i, 1);
  }

  if (serveTime > 0) {
    serveTime -= dt;
    if (serveTime <= 0) {
      const angle = (Math.random() < .5 ? -1 : 1) * (.18 + Math.random() * .42);
      ball.vx = Math.sin(angle) * ball.speed;
      ball.vy = Math.cos(angle) * ball.speed * serveDirection;
    }
    return;
  }

  const left = WALL + RADIUS;
  const right = WIDTH - left;
  const oldX = ball.x;
  const oldY = ball.y;
  const newX = oldX + ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.x = newX;
  if (newX < left || newX > right) {
    ball.x = newX < left ? 2 * left - newX : 2 * right - newX;
    ball.vx *= -1;
    sound("wall");
  }

  const downward = ball.vy > 0;
  const index = downward ? 0 : 1;
  const surface = paddleY(index) + (downward ? -1 : 1) * (PADDLE_DEPTH / 2 + RADIUS);
  if (downward ? oldY <= surface && ball.y >= surface : oldY >= surface && ball.y <= surface) {
    const fraction = (surface - oldY) / (ball.y - oldY);
    const projected = oldX + (newX - oldX) * fraction;
    const contactX = projected < left ? 2 * left - projected : projected > right ? 2 * right - projected : projected;
    if (Math.abs(contactX - players[index].x) <= players[index].width / 2 + RADIUS) {
      ball.x = contactX;
      hitPaddle(index, contactX, surface);
    }
  }

  if (ball.y < -RADIUS || ball.y > tableHeight + RADIUS) {
    awardPoint(ball.y < 0 ? 0 : 1);
  } else {
    trail.push({ x: oldX, y: oldY });
    if (trail.length > 9) trail.shift();
  }
}

function roundRect(x, y, width, height, radius, fill) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
  ctx.fillStyle = fill;
  ctx.fill();
}

function circle(x, y, radius, fill) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}

function drawTable() {
  const middle = tableHeight / 2;
  ctx.fillStyle = tablePaint;
  ctx.fillRect(0, 0, WIDTH, tableHeight);
  ctx.fillStyle = "#08263565";
  ctx.fillRect(0, 0, WALL, tableHeight);
  ctx.fillRect(WIDTH - WALL, 0, WALL, tableHeight);
  ctx.strokeStyle = "#e9f8f8c9";
  ctx.lineWidth = 1.4;
  ctx.strokeRect(WALL, WALL, WIDTH - 2 * WALL, tableHeight - 2 * WALL);
  ctx.fillStyle = "#ddf1f65c";
  ctx.fillRect(WIDTH / 2 - .65, WALL, 1.3, tableHeight - 2 * WALL);
  ctx.fillStyle = "#0a2738";
  ctx.fillRect(8, middle - 4, WIDTH - 16, 8);
  ctx.fillStyle = "#a7d5df60";
  for (let x = 12; x < WIDTH - 8; x += 5) ctx.fillRect(x, middle - 2.5, 1, 5);
  ctx.fillStyle = "#b9e8ef";
  ctx.fillRect(8, middle - 3.8, WIDTH - 16, 1.5);
  circle(8, middle, 3.8, "#c7eef4");
  circle(WIDTH - 8, middle, 3.8, "#c7eef4");
}

function drawPaddle(paddle, index) {
  const x = paddle.x - paddle.width / 2;
  const y = paddleY(index);
  const bottom = index === 0;
  roundRect(paddle.x - 7, bottom ? y + 4 : y - 16, 14, 12, 3, "#b58160");
  roundRect(x, y - 5, paddle.width, 16, 6, "#061a269c");
  roundRect(x, y - 6, paddle.width, 13, 6, bottom ? "#a94648" : "#695855");
  roundRect(x, y - 6, paddle.width, 10, 5, bottom ? "#ed5a60" : "#182331");
  roundRect(x + 5, y - 4.5, paddle.width - 10, 1.5, .75, bottom ? "#ffaaa2" : "#9bb3bc");
}

function draw() {
  drawTable();
  players.forEach(drawPaddle);
  for (const spark of sparks) {
    ctx.globalAlpha = Math.min(1, spark.life * 4);
    circle(spark.x, spark.y, 1.45, spark.color);
  }
  trail.forEach((point, i) => {
    const strength = (i + 1) / trail.length;
    ctx.globalAlpha = strength * .24;
    circle(point.x, point.y, RADIUS * (.35 + strength * .45), "#e3fbff");
  });
  ctx.globalAlpha = 1;
  if (state !== "menu") {
    circle(ball.x, ball.y, RADIUS + 3, "#edfaff25");
    circle(ball.x, ball.y, RADIUS, "#f8fff5");
  }
  if (state === "playing" && serveTime > 0) {
    ctx.font = "800 12px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const width = ctx.measureText(pointMessage).width + 28;
    roundRect((WIDTH - width) / 2, tableHeight / 2 - 40, width, 23, 11, "#0b2635");
    ctx.fillStyle = "#defa86";
    ctx.fillText(pointMessage, WIDTH / 2, tableHeight / 2 - 28);
  }
}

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

new ResizeObserver(resize).observe(canvas);
window.addEventListener("resize", resize);
menu();
resize();
requestAnimationFrame(frame);
