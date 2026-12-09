import React, { useEffect, useRef } from "react";
import "@/styles/themes/rooms.css";
import "@/styles/themes/aurora-room.css";
import { useTheme } from "@/context/ThemeContext";
import { auroraState, overrideDate } from "./auroraSky";
import { FRAGMENT_SHADER, roomSky, VERTEX_SHADER, type RoomSky } from "./auroraRoomSky";
import { reducedMotion, roomPointer } from "./roomPointer";

/**
 * Aurora's room — law: SKY. The sky is over everything.
 *
 * The app bar has always had tonight's aurora in it. This puts the same sky
 * BEHIND the whole app: a fragment shader draws folded curtains of rays on a
 * canvas under the (transparent) app shell, and aurora-room.css turns the big
 * panes into ice so the light comes through them. Brightness, the number of
 * curtains and how fast they fold are tonight's Kp and the hour, from the same
 * auroraSky.ts the bar reads — so the two never disagree.
 *
 * Cost, by construction:
 *  - drawn at half CSS resolution (never more than MAX_PIXELS) and upscaled —
 *    it is soft light, and behind frosted glass besides;
 *  - at most FPS frames a second, and none at all while the tab is hidden or
 *    the reader is open ([data-reader-bar]): a book is not the theme's to light;
 *  - under prefers-reduced-motion, one still frame per minute of sky;
 *  - no WebGL, or a lost context: the canvas hides and the theme's own static
 *    sky (the body background in index.css) is simply what was always there.
 *
 * The light may not cost the text: see ROOM_PEAK / GLASS in auroraRoomSky.ts
 * and src/test/auroraRoom.test.ts.
 */
const SCALE = 0.5;
const MAX_PIXELS = 420_000;
const FPS = 30;

function readOverrides(): { at: Date | null; kp?: number } {
  const q = new URLSearchParams(window.location.search);
  const kp = Number(q.get("auroraKp"));
  return { at: overrideDate(q.get("auroraSky")), kp: kp >= 1 && kp <= 9 ? kp : undefined };
}

const UNIFORMS = ["uRes", "uT", "uTop", "uBot", "uAlpha", "uAct", "uCrown", "uHem", "uStars", "uLean"] as const;
type Uniforms = Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;

function build(gl: WebGLRenderingContext): Uniforms | null {
  const compile = (type: number, src: string) => {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    return gl.getShaderParameter(sh, gl.COMPILE_STATUS) ? sh : null;
  };
  const vs = compile(gl.VERTEX_SHADER, VERTEX_SHADER);
  const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  const prog = gl.createProgram();
  if (!vs || !fs || !prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  // One triangle that covers the viewport.
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "p");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  return Object.fromEntries(UNIFORMS.map((u) => [u, gl.getUniformLocation(prog, u)])) as Uniforms;
}

const AuroraRoom: React.FC = () => {
  const hemisphere = useTheme().season.hemisphere;
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const still = reducedMotion();
    const o = readOverrides();
    const skyNow = (): RoomSky => roomSky(auroraState(o.at ?? new Date(), hemisphere, o.kp));
    let sky = skyNow();
    let gl: WebGLRenderingContext | null = null;
    let u: Uniforms | null = null;
    let frame = 0;
    let last = 0;
    let lean = 0;
    // The sky's own clock: it only advances while it is being drawn, so the
    // curtains pick up where they were instead of jumping after a pause.
    let t = (Date.now() / 1000) % 600;

    const init = () => {
      gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
      u = gl ? build(gl) : null;
      canvas.dataset.live = u ? "true" : "false";
      return !!u;
    };
    const size = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const s = Math.min(SCALE, Math.sqrt(MAX_PIXELS / Math.max(1, w * h)));
      canvas.width = Math.max(2, Math.round(w * s));
      canvas.height = Math.max(2, Math.round(h * s));
    };
    const draw = () => {
      if (!gl || !u) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(u.uRes, canvas.width, canvas.height);
      gl.uniform1f(u.uT, t);
      gl.uniform3f(u.uTop, sky.top[0] / 255, sky.top[1] / 255, sky.top[2] / 255);
      gl.uniform3f(u.uBot, sky.bottom[0] / 255, sky.bottom[1] / 255, sky.bottom[2] / 255);
      gl.uniform1f(u.uAlpha, sky.alpha);
      gl.uniform1f(u.uAct, sky.activity);
      gl.uniform1f(u.uCrown, sky.crown);
      gl.uniform1f(u.uHem, sky.hem);
      gl.uniform1f(u.uStars, sky.stars);
      gl.uniform1f(u.uLean, lean);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      const dt = now - last;
      if (dt < 1000 / FPS - 1) return;
      last = now;
      t += Math.min(dt, 100) / 1000;
      draw();
    };
    const wanted = () =>
      !still && !!u && document.visibilityState === "visible" && !document.querySelector("[data-reader-bar]");
    const sync = () => {
      const run = wanted();
      canvas.dataset.running = String(run);
      if (run && !frame) { last = performance.now(); frame = requestAnimationFrame(loop); }
      if (!run && frame) { cancelAnimationFrame(frame); frame = 0; }
    };

    const onLost = (e: Event) => { e.preventDefault(); u = null; canvas.dataset.live = "false"; sync(); };
    const onRestored = () => { if (init()) { size(); draw(); sync(); } };
    const onResize = () => { size(); draw(); };
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);
    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", sync);

    size();
    if (init()) draw();
    sync();
    // Once a second: has the reader opened or closed? Once a minute: the sky.
    let ticks = 0;
    const watch = window.setInterval(() => {
      sync();
      if (++ticks % 60 === 0 && !o.at && document.visibilityState === "visible") {
        sky = skyNow();
        if (!frame) draw();
      }
    }, 1000);
    // The curtains lean, a little and slowly, toward the reader's hand.
    const stopPointer = roomPointer((p) => { lean = (p.x / Math.max(1, window.innerWidth) - 0.5) * 2; }, { ease: 0.04, followFocus: false });

    return () => {
      cancelAnimationFrame(frame);
      window.clearInterval(watch);
      stopPointer();
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", sync);
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, [hemisphere]);

  return (
    <div className="cc-room au-room" aria-hidden="true">
      <canvas ref={canvasRef} />
    </div>
  );
};

export default AuroraRoom;
