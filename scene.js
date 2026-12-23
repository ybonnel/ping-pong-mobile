"use strict";

const TABLE = { halfWidth: 1.525 / 2, halfLength: 2.74 / 2, net: .1525 };
const BALL_RADIUS = .02;
const SPIN_THRESHOLD = .53;

function spinKind(top, side) {
  if (top >= SPIN_THRESHOLD) return "lift";
  if (top <= -SPIN_THRESHOLD) return "chop";
  if (Math.abs(side) >= SPIN_THRESHOLD) return "side";
  return "";
}

const spinTints = { lift: "255, 155, 86", chop: "117, 224, 255", side: "200, 155, 255" };
const spinTint = (kind, side) => kind === "side" && side > 0 ? "255, 208, 108" : spinTints[kind];

function createScene(canvas) {
  const ctx = canvas.getContext("2d");
  const backdrop = document.createElement("canvas");
  const base = backdrop.getContext("2d");
  const netLayer = document.createElement("canvas");
  const mesh = netLayer.getContext("2d");
  const { halfWidth: tw, halfLength: tl, net: nh } = TABLE;
  const eyeY = 1.44;
  const eyeZ = -2.62;
  const cos = Math.cos(.5);
  const sin = Math.sin(.5);
  let width = 0;
  let height = 0;
  let focal;
  let center;

  function project(x, y, z) {
    const vertical = y - eyeY;
    const forward = z - eyeZ;
    const depth = Math.max(.18, forward * cos - vertical * sin);
    const scale = focal / depth;
    return { x: width / 2 + x * scale, y: center - (vertical * cos + forward * sin) * scale, scale };
  }

  function unproject(x, y, z) {
    const slope = (center - y) / focal;
    const forward = z - eyeZ;
    const vertical = forward * (slope * cos - sin) / (cos + slope * sin);
    const depth = forward * cos - vertical * sin;
    return { x: (x - width / 2) * depth / focal, y: vertical + eyeY };
  }

  function trace(target, points) {
    target.beginPath();
    points.forEach(([x, y, z], i) => {
      const point = project(x, y, z);
      if (i) target.lineTo(point.x, point.y);
      else target.moveTo(point.x, point.y);
    });
  }

  function polygon(target, points, fill) {
    trace(target, points);
    target.closePath();
    target.fillStyle = fill;
    target.fill();
  }

  function line(target, from, to, color, weight) {
    trace(target, [from, to]);
    target.strokeStyle = color;
    target.lineWidth = weight;
    target.stroke();
  }

  const plane = (x1, x2, y, z1, z2) => [[x1, y, z1], [x2, y, z1], [x2, y, z2], [x1, y, z2]];

  function background() {
    const wall = base.createLinearGradient(0, 0, 0, height);
    wall.addColorStop(0, "#0a1422");
    wall.addColorStop(.47, "#263c51");
    wall.addColorStop(1, "#111c29");
    base.fillStyle = wall;
    base.fillRect(0, 0, width, height);
    const light = base.createRadialGradient(width / 2, height * .3, 0, width / 2, height * .3, Math.max(width, height) * .53);
    light.addColorStop(0, "#a4cefd51");
    light.addColorStop(1, "#80bdff00");
    base.fillStyle = light;
    base.fillRect(0, 0, width, height);

    polygon(base, plane(-18, 18, -.76, -2.48, 13), "#243341");
    for (let x = -8; x <= 8; x += .75) line(base, [x, -.757, -2.43], [x, -.757, 13], "#7293ad20", 1);
    for (let z = -1.6; z <= 13; z += 1.3) line(base, [-18, -.757, z], [18, -.757, z], "#7293ad17", 1);
    for (const x of [-1.9, 1.9]) line(base, [x, -.755, -2.2], [x, -.755, 5.5], "#9eb9ca45", 1.6);
    for (let i = -3; i <= 3; i += 1) {
      const x = i * 1.7;
      polygon(base, [[x - .76, -.69, 4.8], [x + .76, -.69, 4.8], [x + .76, -.17, 4.8], [x - .76, -.17, 4.8]], i % 2 ? "#263d56" : "#2b455d");
      line(base, [x - .76, -.17, 4.8], [x + .76, -.17, 4.8], "#88b1d270", 1.4);
      line(base, [x - .56, -.3, 4.8], [x + .56, -.3, 4.8], "#b3d2ea28", 2);
    }
    polygon(base, plane(-.92, .92, -.75, -1.54, 1.53), "#101b27c0");
  }

  function table() {
    for (const z of [.93, -.93]) {
      for (const x of [-.57, .57]) {
        polygon(base, [[x - .033, -.75, z], [x + .032, -.75, z], [x + .032, -.04, z], [x - .033, -.04, z]], "#8497a3");
        polygon(base, [[x + .032, -.75, z], [x + .055, -.75, z + .055], [x + .055, -.04, z + .055], [x + .032, -.04, z]], "#415565");
      }
      polygon(base, [[-.57, -.55, z], [.57, -.55, z], [.57, -.59, z], [-.57, -.59, z]], "#526779");
    }
    const front = project(0, 0, -tl);
    const back = project(0, 0, tl);
    const paint = base.createLinearGradient(0, back.y, 0, front.y);
    paint.addColorStop(0, "#30588c");
    paint.addColorStop(1, "#143968");
    polygon(base, [[-tw, 0, -tl], [tw, 0, -tl], [tw, -.085, -tl], [-tw, -.085, -tl]], "#0d2140");
    line(base, [-tw, -.073, -tl], [tw, -.073, -tl], "#5d83a9", 1.25);
    polygon(base, plane(-tw, tw, 0, -tl, tl), paint);
    const edge = .02;
    polygon(base, plane(-tw, -tw + edge, .001, -tl, tl), "#e6f2ff");
    polygon(base, plane(tw - edge, tw, .001, -tl, tl), "#e6f2ff");
    polygon(base, plane(-tw, tw, .001, -tl, -tl + edge), "#e6f2ff");
    polygon(base, plane(-tw, tw, .001, tl - edge, tl), "#e6f2ff");
    polygon(base, plane(-.003, .003, .002, -tl, tl), "#d7e9fc");
    line(base, [-tw, .002, -.008], [tw, .002, -.008], "#06162966", 3);
  }

  function net() {
    const reach = tw + .1525;
    polygon(mesh, [[-reach, .01, 0], [reach, .01, 0], [reach, nh, 0], [-reach, nh, 0]], "#14253e80");
    for (let x = -reach; x <= reach; x += .024) line(mesh, [x, .01, 0], [x, nh, 0], "#acc7dc52", .7);
    for (let y = .015; y < nh; y += .016) line(mesh, [-reach, y, 0], [reach, y, 0], "#b5c6d656", .8);
    polygon(mesh, [[-reach, nh - .017, 0], [reach, nh - .017, 0], [reach, nh, 0], [-reach, nh, 0]], "#f0f6fc");
    for (const x of [-reach, reach]) {
      polygon(mesh, [[x - .038, .001, -.06], [x + .038, .001, -.06], [x + .038, .001, .06], [x - .038, .001, .06]], "#8296aa");
      line(mesh, [x, -.018, 0], [x, nh + .012, 0], "#17273a", 4.2);
      line(mesh, [x + .007, .008, -.001], [x + .007, nh + .012, -.001], "#adc3d5", 1.3);
    }
  }

  function resize() {
    ({ width, height } = canvas.getBoundingClientRect());
    if (!width || !height) return;
    focal = Math.min(width * .97, height * 1.06);
    center = height * .49;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    for (const layer of [backdrop, netLayer]) {
      layer.width = canvas.width;
      layer.height = canvas.height;
    }
    for (const target of [ctx, base, mesh]) target.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    background();
    table();
    net();
  }

  function disc(point, radius, color) {
    ctx.beginPath();
    ctx.arc(point.x, point.y, Math.max(.5, radius), 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  function groundEllipse(x, z, radius, stretch) {
    const points = [];
    for (let i = 0; i < 24; i += 1) {
      const a = i * Math.PI / 12;
      points.push([x + Math.cos(a) * radius, .002, z + Math.sin(a) * radius * stretch]);
    }
    trace(ctx, points);
    ctx.closePath();
  }

  function drawShadow(ball) {
    if (Math.abs(ball.x) > tw || Math.abs(ball.z) > tl || ball.y < 0) return;
    groundEllipse(ball.x, ball.z, BALL_RADIUS + ball.y * .012, 1.15);
    ctx.fillStyle = `rgba(3, 12, 26, ${Math.max(.19, .78 - ball.y * .77)})`;
    ctx.fill();
  }

  function drawRing(ring) {
    groundEllipse(ring.x, ring.z, .022 + (.33 - ring.life) * .32, 1);
    ctx.strokeStyle = `rgba(160, 242, 255, ${ring.life * 2.25})`;
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }

  function drawBall(ball, strength) {
    const point = project(ball.x, ball.y, ball.z);
    const radius = BALL_RADIUS * point.scale;
    const tint = spinTint(spinKind(ball.top, ball.side), ball.side);
    if (strength < 1) {
      disc(point, radius * strength, `rgba(${tint || "255, 231, 175"}, ${strength * (tint ? .59 : .27)})`);
      return;
    }
    disc(point, radius * 1.16, "#523f27a0");
    disc(point, radius, "#ffce7c");
    disc({ x: point.x - radius * .21, y: point.y - radius * .25 }, radius * .49, "#fff6d7");
    if (tint) {
      ctx.beginPath();
      const slope = Math.sign(ball.side) * Math.min(.9, Math.abs(ball.side) * .48);
      ctx.ellipse(point.x, point.y, radius * .90, radius * (.24 + .58 * Math.abs(Math.cos(ball.spinAngle))), slope, 0, Math.PI * 2);
      ctx.strokeStyle = `rgb(${tint})`;
      ctx.lineWidth = Math.max(1.1, radius * .25);
      ctx.stroke();
    }
  }

  function racket(paddle, isPlayer) {
    const { x, y, z, tilt, swing } = paddle;
    const roll = tilt * .25 + swing * .35;
    const yaw = tilt * .37;
    const pitch = .18 + swing * .55;
    const plate = (u, v, thickness = 0) => {
      const h = u * Math.cos(roll) - v * Math.sin(roll);
      const k = u * Math.sin(roll) + v * Math.cos(roll);
      return [x + h * Math.cos(yaw), y + k * Math.cos(pitch), z + h * Math.sin(yaw) + k * Math.sin(pitch) + thickness];
    };
    const ellipse = (radius, thickness) => Array.from({ length: 32 }, (_, i) => {
      const angle = Math.PI * i / 16;
      return plate(radius * Math.cos(angle), radius * 1.07 * Math.sin(angle), thickness);
    });
    const handle = [[-.017, -.067], [.017, -.067], [.021, -.205], [-.021, -.205]];
    polygon(ctx, handle.map(([u, v]) => plate(u, v, .008)), "#4b342a");
    polygon(ctx, handle.map(([u, v]) => plate(u, v, -.008)), "#d29965");
    trace(ctx, [plate(.005, -.105, -.009), plate(.008, -.197, -.009)]);
    ctx.strokeStyle = "#ffe2a899";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    polygon(ctx, ellipse(.096, .009), "#a47251");
    polygon(ctx, ellipse(.093, -.01), "#e0a36e");
    const point = project(x, y, z);
    const face = ctx.createLinearGradient(point.x, point.y - point.scale * .09, point.x, point.y + point.scale * .09);
    face.addColorStop(0, isPlayer ? "#ff655e" : "#566575");
    face.addColorStop(.45, isPlayer ? "#cf3037" : "#252d37");
    face.addColorStop(1, isPlayer ? "#851828" : "#0c101b");
    polygon(ctx, ellipse(.087, -.011), face);
  }

  function spinArrow(point, radius, start, end, tint) {
    const direction = Math.sign(end - start);
    ctx.beginPath();
    ctx.arc(point.x, point.y, radius, start, end, direction < 0);
    ctx.lineCap = "round";
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#111c29";
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = `rgb(${tint})`;
    ctx.stroke();
    const x = point.x + Math.cos(end) * radius;
    const y = point.y + Math.sin(end) * radius;
    const tx = -Math.sin(end) * direction;
    const ty = Math.cos(end) * direction;
    ctx.beginPath();
    ctx.moveTo(x + tx * 4, y + ty * 4);
    ctx.lineTo(x - tx * 3 + ty * 3, y - ty * 3 - tx * 3);
    ctx.lineTo(x - tx * 3 - ty * 3, y - ty * 3 + tx * 3);
    ctx.closePath();
    ctx.fillStyle = `rgb(${tint})`;
    ctx.fill();
  }

  function spinCue(paddle, { top, side }) {
    const point = project(paddle.x, paddle.y, paddle.z);
    const radius = .116 * point.scale + 3;
    ctx.save();
    if (Math.abs(top) >= SPIN_THRESHOLD) {
      const sign = Math.sign(top);
      spinArrow(point, radius, sign * .78, sign * -.63, spinTint(spinKind(top, 0), 0));
    }
    if (Math.abs(side) >= SPIN_THRESHOLD) {
      const sign = Math.sign(side);
      spinArrow(point, radius, -Math.PI / 2 - sign * .67, -Math.PI / 2 + sign * .67, spinTint("side", side));
    }
    ctx.restore();
  }

  function draw(player, opponent, ball, trail, rings, armedSpin) {
    if (!width || !height) return;
    ctx.drawImage(backdrop, 0, 0, width, height);
    for (const near of [false, true]) {
      if (near) ctx.drawImage(netLayer, 0, 0, width, height);
      for (const ring of rings) if ((ring.z < 0) === near) drawRing(ring);
      if (ball && (ball.z < 0) === near) drawShadow(ball);
      if (!near) racket(opponent, false);
      trail.forEach((point, index) => {
        if ((point.z < 0) === near) drawBall(point, (index + 1) / (trail.length + 1));
      });
      if (ball && (ball.z < 0) === near && !ball.hidden) drawBall(ball, 1);
      if (near) {
        racket(player, true);
        if (armedSpin) spinCue(player, armedSpin);
      }
    }
  }

  return { resize, draw, project, unproject };
}
