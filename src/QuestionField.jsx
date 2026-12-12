import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { getPreference, savePreference } from "./library";

// Design seed 7319. A question holds its shape, yields to a visitor, and reforms.
// A local particle system: no global pointer replacement or animation dependency.
const SEED = 7319;

export default function QuestionField({ language }) {
  const canvasRef = useRef(null);
  const stageRef = useRef(null);
  const [paused, setPaused] = useState(() => {
    const preference = getPreference("dgq:motion", "sessionStorage");
    return preference
      ? preference === "paused"
      : window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    const context = canvas.getContext("2d");
    if (!context) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const fine = window.matchMedia("(pointer: fine)");
    const pointer = { x: -1000, y: -1000, active: false };
    let particles = [];
    let width = 0;
    let height = 0;
    let frame = 0;
    let visible = true;
    let last = 0;
    let elapsed = 0;
    let pulse = null;
    let scale = 1;
    let randomState = SEED;
    const random = () => {
      randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
      return randomState / 4294967296;
    };

    const draw = (time) => {
      frame = 0;
      const animate = !paused;
      const delta = Math.min((time - last) / 16.667 || 1, 2);
      last = time;
      if (animate) elapsed += delta * 0.008;
      context.clearRect(0, 0, width, height);
      // A travelling wave emanates from the tap. Integrate the return as a
      // damped spring, keeping motion consistent across refresh rates.
      const wave = pulse && (time - pulse.start) * 0.68;
      if (wave > width + height) pulse = null;
      const radius = Math.max(70, 105 * scale);
      const damping = Math.pow(0.79, delta);
      context.fillStyle = "#f4f4f1";
      for (const point of particles) {
        const { homeX, homeY, phase, airy } = point;
        const drift = animate ? Math.sin(elapsed + phase) : 0;
        let x = homeX + drift * (airy ? 8 : 1.5) * scale;
        let y =
          homeY +
          (animate
            ? Math.cos(elapsed * 0.7 + phase) * (airy ? 9 : 1.5) * scale
            : 0);
        let light = 0;
        if (animate && pointer.active) {
          const dx = x - pointer.x;
          const dy = y - pointer.y;
          const distance = Math.sqrt(dx * dx + dy * dy) || 1;
          if (distance < radius) {
            const push =
              ((1 - distance / radius) ** 2 * radius * 0.74) / distance;
            x += (dx - dy * 0.4) * push;
            y += (dy + dx * 0.4) * push;
            light = 0.28 * (1 - distance / radius);
          }
        }
        if (pulse) {
          const dx = homeX - pulse.x;
          const dy = homeY - pulse.y;
          const distance = Math.sqrt(dx * dx + dy * dy) || 1;
          const energy = Math.max(0, 1 - Math.abs(wave - distance) / 55);
          const push = (energy * 34 * scale) / distance;
          x += dx * push;
          y += dy * push;
          light += energy * 0.5;
        }
        point.vx = (point.vx + (x - point.x) * 0.052 * delta) * damping;
        point.vy = (point.vy + (y - point.y) * 0.052 * delta) * damping;
        point.x += point.vx * delta;
        point.y += point.vy * delta;
        context.globalAlpha = Math.min(
          1,
          point.alpha * (1 + drift * 0.19) + light,
        );
        context.beginPath();
        context.arc(point.x, point.y, point.size, 0, Math.PI * 2);
        context.fill();
      }
      if (visible && !document.hidden && animate)
        frame = requestAnimationFrame(draw);
    };
    const schedule = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      last = performance.now();
      // A paused canvas still needs a fresh frame when resizing clears its
      // backing buffer, including while visibility observers are settling.
      if (paused) draw(last);
      else if (visible && !document.hidden) frame = requestAnimationFrame(draw);
    };
    const resize = () => {
      const bounds = stage.getBoundingClientRect();
      width = bounds.width;
      height = bounds.height;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      randomState = SEED;
      particles = [];
      // Rasterise one drawn glyph into a reproducible point field. Keep its
      // proportions independent of webfont loading and of device pixel ratio.
      const mask = document.createElement("canvas");
      mask.width = 400;
      mask.height = 440;
      const ink = mask.getContext("2d", { willReadFrequently: true });
      ink.strokeStyle = "white";
      ink.lineWidth = 53;
      ink.lineCap = "butt";
      ink.beginPath();
      ink.moveTo(103, 142);
      ink.bezierCurveTo(103, 39, 291, 29, 291, 140);
      ink.bezierCurveTo(291, 208, 199, 207, 199, 279);
      ink.lineTo(199, 296);
      ink.stroke();
      ink.fillStyle = "white";
      ink.fillRect(173, 347, 53, 53);
      const pixels = ink.getImageData(0, 0, 400, 440).data;
      scale = Math.min(width / 395, height / 475);
      // A fine core and a sparse outer cloud give the glyph a soft edge,
      // including when the visitor prefers a completely static rendering.
      const step = width < 240 ? 7 : 4;
      for (let y = 0; y < 440; y += step) {
        for (let x = 0; x < 400; x += step) {
          if (pixels[(y * 400 + x) * 4 + 3] < 128) continue;
          const airy = random() < 0.18;
          const spread = airy ? 14 + random() ** 2 * 83 : 1.6;
          const homeX =
            width / 2 + (x - 196 + (random() - 0.5) * spread * 2) * scale;
          const homeY =
            height / 2 + (y - 220 + (random() - 0.5) * spread * 2) * scale;
          const light = 0.78 + 0.22 * Math.cos((x + y) / 51);
          particles.push({
            homeX,
            homeY,
            x: homeX,
            y: homeY,
            vx: 0,
            vy: 0,
            phase: random() * Math.PI * 2,
            airy,
            alpha: airy
              ? 0.1 + random() * 0.42
              : (0.38 + random() * 0.62) * light,
            size: (0.56 + random() * 0.84) * Math.max(scale, 0.86),
          });
        }
      }
      schedule();
    };
    const position = (event) => {
      const bounds = stage.getBoundingClientRect();
      return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    };
    const move = (event) => {
      if (!paused && fine.matches && event.pointerType !== "touch")
        Object.assign(pointer, position(event), { active: true });
    };
    const ripple = (event) => {
      if (!paused) pulse = { ...position(event), start: performance.now() };
    };
    const leave = () => {
      pointer.active = false;
    };
    const resizeObserver = new ResizeObserver(resize);
    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      schedule();
    });
    resizeObserver.observe(stage);
    intersection.observe(stage);
    stage.addEventListener("pointermove", move, { passive: true });
    stage.addEventListener("pointerleave", leave);
    canvas.addEventListener("click", ripple);
    document.addEventListener("visibilitychange", schedule);
    const preferenceChanged = () => {
      if (!getPreference("dgq:motion", "sessionStorage"))
        setPaused(motion.matches);
    };
    motion.addEventListener("change", preferenceChanged);
    resize();
    return () => {
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      intersection.disconnect();
      stage.removeEventListener("pointermove", move);
      stage.removeEventListener("pointerleave", leave);
      canvas.removeEventListener("click", ripple);
      document.removeEventListener("visibilitychange", schedule);
      motion.removeEventListener("change", preferenceChanged);
    };
  }, [paused]);

  return (
    <div className="question-field" ref={stageRef}>
      <canvas ref={canvasRef} aria-hidden="true" />
      <button
        className="motion-control"
        onClick={() => {
          savePreference(
            "dgq:motion",
            paused ? "enabled" : "paused",
            "sessionStorage",
          );
          setPaused(!paused);
        }}
        aria-label={
          language === "nl"
            ? paused
              ? "Animatie hervatten"
              : "Animatie pauzeren"
            : paused
              ? "Resume animation"
              : "Pause animation"
        }
        aria-pressed={paused}
      >
        {paused ? <Play size={13} /> : <Pause size={13} />}
      </button>
    </div>
  );
}
