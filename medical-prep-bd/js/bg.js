/* Background: hollow "OMR bubbles" drift upward. Now and then one fills with ink and fades. Pauses when the tab is hidden. */
export function initBg() {
  const c = document.getElementById("bg");
  if (!c) return;
  const ctx = c.getContext("2d");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let W = 0, H = 0, dpr = 1, dots = [], raf = 0, last = 0, nextFill = 0, color = "15,27,45";

  const readColor = () => {
    const v = getComputedStyle(document.documentElement).getPropertyValue("--ink").trim();
    const m = /^#?([0-9a-f]{6})$/i.exec(v);
    if (m) { const n = parseInt(m[1], 16); color = `${n >> 16},${(n >> 8) & 255},${n & 255}`; }
  };
  const make = (anywhere) => ({
    x: Math.random() * W, y: anywhere ? Math.random() * H : H + 40,
    r: 10 + Math.random() * 26, vy: 5 + Math.random() * 14, vx: (Math.random() - 0.5) * 5,
    ph: Math.random() * 6.28, fill: 0,
  });
  const resize = () => {
    dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    c.width = W * dpr; c.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = W < 700 ? 16 : 34;
    dots = Array.from({ length: n }, () => make(true));
    readColor();
    draw(0);
  };
  function draw(dt) {
    ctx.clearRect(0, 0, W, H);
    for (const d of dots) {
      d.y -= d.vy * dt; d.x += (d.vx + Math.sin(d.ph) * 4) * dt; d.ph += dt * 0.6;
      if (d.y < -50) Object.assign(d, make(false));
      d.fill = Math.max(0, d.fill - dt * 0.35);
      ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, 6.2832);
      if (d.fill > 0) { ctx.fillStyle = `rgba(${color},${0.12 * d.fill})`; ctx.fill(); }
      ctx.strokeStyle = `rgba(${color},0.1)`; ctx.lineWidth = 1.6; ctx.stroke();
    }
  }
  function loop(t) {
    const dt = Math.min(0.05, (t - last) / 1000 || 0); last = t;
    if (t > nextFill) { dots[(Math.random() * dots.length) | 0].fill = 1; nextFill = t + 700 + Math.random() * 1600; }
    draw(dt);
    raf = requestAnimationFrame(loop);
  }
  addEventListener("resize", resize);
  document.addEventListener("themechange", () => { readColor(); if (reduce) draw(0); });
  document.addEventListener("visibilitychange", () => {
    cancelAnimationFrame(raf);
    if (!document.hidden && !reduce) { last = performance.now(); raf = requestAnimationFrame(loop); }
  });
  resize();
  if (!reduce) raf = requestAnimationFrame(loop);
}
