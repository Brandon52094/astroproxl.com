/** The three drawn things on the sign-in page: the sparkles, the light across the name, and the turning Moon. */
type Spark = { x: number; y: number; nx: number; ny: number; born: number; life: number; size: number; drift: number; peak: number; c: number[] };
const TINTS = [[94, 234, 212], [74, 222, 128], [56, 189, 248], [129, 140, 248], [192, 132, 252]];
const WHITE = [240, 250, 255], TAU = Math.PI * 2, Q = 2;
const between = (a: number, b: number) => a + Math.random() * (b - a);

const draw = (x: CanvasRenderingContext2D, sparks: Spark[], now: number, lift: number) =>
  sparks.filter((p) => {
    const t = (now - p.born) / p.life;
    if (t >= 1) return false;
    if (t < 0) return true;
    const a = p.peak * Math.sin(Math.PI * t) * (0.75 + 0.25 * Math.sin(now / 90 + p.born)), d = p.drift * t;
    const X = p.x + p.nx * d, Y = p.y + p.ny * d - t * lift, c = p.c.join();
    x.fillStyle = `rgba(${c},${a * 0.22})`; x.beginPath(); x.arc(X, Y, p.size * 3, 0, TAU); x.fill();
    x.fillStyle = `rgba(${c},${a})`; x.beginPath(); x.arc(X, Y, p.size, 0, TAU); x.fill();
    return true;
  });
const fit = (cv: HTMLCanvasElement, w: number, h: number) => {
  if (cv.width === w * Q && cv.height === h * Q) return;
  cv.width = w * Q; cv.height = h * Q; cv.style.width = w + "px"; cv.style.height = h + "px";
};
const wipe = (x: CanvasRenderingContext2D, w: number, h: number) => {
  x.setTransform(Q, 0, 0, Q, 0, 0); x.globalCompositeOperation = "source-over"; x.clearRect(0, 0, w, h); x.globalCompositeOperation = "lighter";
};

/** Northern Lights cross the name once; sparkles come off the edges of the letters. Returns a stop function. */
export function sweep(mark: HTMLElement, wait: number): () => void {
  const cv = mark.querySelector<HTMLCanvasElement>("canvas"), aur = mark.querySelector<HTMLElement>(".si-aur"), x = cv?.getContext("2d");
  const w = mark.offsetWidth, h = mark.offsetHeight, W = w + 130, H = h + 80;
  const m = document.createElement("canvas"); m.width = W; m.height = H;
  const y = m.getContext("2d", { willReadFrequently: true });
  if (!cv || !aur || !x || !y || !w) return () => {};
  fit(cv, W, H);
  const cs = getComputedStyle(mark);
  y.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; y.textBaseline = "alphabetic";
  if ("letterSpacing" in y) y.letterSpacing = cs.letterSpacing;
  const t = y.measureText("AstroPro");
  y.fillText("AstroPro", 50, 40 + (h + t.fontBoundingBoxAscent - t.fontBoundingBoxDescent) / 2);
  const d = y.getImageData(0, 0, W, H).data, on = (a: number, b: number) => (d[(b * W + a) * 4 + 3] > 120 ? 1 : 0), edge: number[][] = [];
  for (let b = 1; b < H - 1; b++) for (let a = 1; a < W - 1; a++) if (on(a, b)) {
    const nx = on(a - 1, b) - on(a + 1, b), ny = on(a, b - 1) - on(a, b + 1);
    if (nx || ny) { const l = Math.hypot(nx, ny); edge.push([a, b, nx / l, ny / l]); }
  }
  mark.classList.add("play");
  const T0 = performance.now() + wait, D = 4000, ease = (u: number) => u - 0.09 * Math.sin(TAU * u);
  let sp: Spark[] = [], acc = 0, last = performance.now(), raf = 0;
  const done = () => { cancelAnimationFrame(raf); mark.classList.remove("play", "xl"); wipe(x, W, H); };
  const frame = (now: number) => {
    const dt = Math.min(64, now - last), u = (now - T0) / D, e0 = ease(Math.max(0, Math.min(1, u))), at = w * (2.4 * e0 - 0.65), f = 50 + at;
    last = now;
    aur.style.backgroundPosition = `${100 * (1 - e0)}% 0`;
    if (at > w * 1.02) mark.classList.add("xl");
    if (edge.length && at > -20 && at < w + 20) for (acc += dt * 0.1; acc >= 1; acc--) for (let k = 0; k < 30; k++) {
      const e = edge[(Math.random() * edge.length) | 0];
      if (Math.abs(e[0] - f) >= 34) continue;
      sp.push({ x: e[0], y: e[1], nx: e[2], ny: e[3], born: now, life: between(900, 2300), size: between(0.5, 1.25), drift: between(4.5, 13.5), peak: between(0.4, 0.95),
        c: Math.random() < 0.35 ? WHITE : TINTS[Math.min(4, Math.max(0, (((e[0] - 50) / w) * 3 + Math.random() * 2.4) | 0))] });
      break;
    }
    wipe(x, W, H); sp = draw(x, sp, now, 3);
    if (u < 1 || sp.length) raf = requestAnimationFrame(frame); else done();
  };
  raf = requestAnimationFrame(frame);
  return done;
}

/** Sparkles off the border of one code box, for a moment. */
export function burst(row: HTMLElement, k: number, n: number) {
  const cv = row.querySelector("canvas"), cell = row.querySelectorAll<HTMLElement>("i")[k], x = cv?.getContext("2d");
  if (!cv || !cell || !x) return;
  const W = row.offsetWidth + 48, H = row.offsetHeight + 48, now0 = performance.now(), R = 11;
  fit(cv, W, H);
  const L = 24 + cell.offsetLeft, T = 24 + cell.offsetTop, r = L + cell.offsetWidth, b = T + cell.offsetHeight, sw = cell.offsetWidth - 2 * R, sh = cell.offsetHeight - 2 * R, arc = (Math.PI * R) / 2;
  const rim = (): number[] => {
    const g = [sw, arc, sh, arc, sw, arc, sh, arc];
    let d = Math.random() * 2 * (sw + sh + 2 * arc), i = 0;
    while (i < 7 && d > g[i]) d -= g[i++];
    const c = (X: number, Y: number, a0: number) => { const a = a0 + d / R; return [X + Math.cos(a) * R, Y + Math.sin(a) * R, Math.cos(a), Math.sin(a)]; };
    switch (i) {
      case 0: return [L + R + d, T, 0, -1];
      case 1: return c(r - R, T + R, -Math.PI / 2);
      case 2: return [r, T + R + d, 1, 0];
      case 3: return c(r - R, b - R, 0);
      case 4: return [r - R - d, b, 0, 1];
      case 5: return c(L + R, b - R, Math.PI / 2);
      case 6: return [L, b - R - d, -1, 0];
      default: return c(L + R, T + R, Math.PI);
    }
  };
  const live = (sparks.get(cv) ?? []);
  for (let z = 0; z < n; z++) {
    const [X, Y, nx, ny] = rim();
    live.push({ x: X, y: Y, nx, ny, born: now0 + Math.random() * 260, life: between(700, 1600), size: between(0.5, 1.25), drift: between(3.6, 9), peak: between(0.4, 0.95),
      c: Math.random() < 0.35 ? WHITE : TINTS[Math.min(4, Math.floor(k * 0.8 + Math.random() * 1.4))] });
  }
  const running = sparks.has(cv);
  sparks.set(cv, live);
  if (running) return;
  const frame = (now: number) => {
    const left = draw((wipe(x, cv.width / Q, cv.height / Q), x), sparks.get(cv) ?? [], now, 1.5);
    if (left.length && cv.isConnected) { sparks.set(cv, left); requestAnimationFrame(frame); } else sparks.delete(cv);
  };
  requestAnimationFrame(frame);
}
const sparks = new Map<HTMLCanvasElement, Spark[]>();

/** The Moon as a turning ball. The light comes from where the Sun really is tonight, so the phase stays true. */
export function moonGlobe(cv: HTMLCanvasElement, sunToMoon: number, still: boolean): () => void {
  let raf = 0, gone = false;
  const img = new Image();
  img.onload = () => {
    const c = document.createElement("canvas"), cx = c.getContext("2d", { willReadFrequently: true }), x = cv.getContext("2d");
    if (gone || !cx || !x) return;
    const TW = (c.width = img.width), TH = (c.height = img.height);
    cx.drawImage(img, 0, 0);
    const s = cx.getImageData(0, 0, TW, TH).data;
    for (let n = 0; n < s.length; n += 4) {
      const g = s[n] * 0.2126 + s[n + 1] * 0.7152 + s[n + 2] * 0.0722;
      for (let k = 0; k < 3; k++) s[n + k] = ((g + (s[n + k] - g) * 0.38 - 127.5) * 1.38 + 127.5) * 0.9;
    }
    const D = cv.width, im = x.createImageData(D, D), o = im.data, R = D / 2 - 1, a = (sunToMoon * Math.PI) / 180, lx = Math.sin(a), lz = -Math.cos(a), ct = Math.cos(-0.12), st = Math.sin(-0.12), P: number[] = [];
    for (let j = 0; j < D; j++) for (let i = 0; i < D; i++) {
      const X = (i + 0.5 - D / 2) / R, Y = (j + 0.5 - D / 2) / R, r = Math.hypot(X, Y);
      if (r > 1.012) continue;
      const z = Math.sqrt(Math.max(0, 1 - r * r)), qx = X * ct + Y * st, qy = -X * st + Y * ct, d = X * lx * 0.985 - Y * 0.12 + z * lz, k = Math.max(0, Math.min(1, (d + 0.06) / 0.42));
      P.push((j * D + i) * 4, (Math.atan2(qx, z) / TAU + 0.5) * TW, Math.min(TH - 1, ((Math.asin(Math.max(-1, Math.min(1, qy))) / Math.PI + 0.5) * TH) | 0) * TW, 0.05 + k * k * (3 - 2 * k) * (0.74 + 0.3 * z), 255 * Math.max(0, Math.min(1, (1 - r) * R + 0.6)));
    }
    const paint = (sec: number) => {
      const off = ((1 - ((sec / 36) % 1)) % 1) * TW; // one turn every 36 seconds
      for (let n = 0; n < P.length; n += 5) {
        const u = (P[n + 1] + off) % TW, a0 = u | 0, f = u - a0, i = (P[n + 2] + a0) * 4, j = (P[n + 2] + ((a0 + 1) % TW)) * 4, q = P[n], g = P[n + 3];
        o[q] = (s[i] + (s[j] - s[i]) * f) * g * 0.99 + 8;
        o[q + 1] = (s[i + 1] + (s[j + 1] - s[i + 1]) * f) * g + 10;
        o[q + 2] = (s[i + 2] + (s[j + 2] - s[i + 2]) * f) * g * 1.03 + 17;
        o[q + 3] = P[n + 4];
      }
      x.putImageData(im, 0, 0);
    };
    let t0 = 0, last = 0;
    const go = (t: number) => { t0 ||= t; if (t - last > 33) { last = t; paint((t - t0) / 1e3); } raf = requestAnimationFrame(go); };
    if (still) paint(0); else raf = requestAnimationFrame(go);
  };
  img.src = "/reading/tex-Moon.webp";
  return () => { gone = true; cancelAnimationFrame(raf); };
}
