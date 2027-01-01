import { useEffect, useRef } from "react";

/**
 * A rope woven from many strands. They snap one after another until a single red thread
 * carries the whole promise, then the rope is woven again.
 */

const STRANDS = 30;
const CUTS = { from: 2.4, to: 8 }; // seconds into the loop
const WEAVE = { from: 12, to: 13.6 };
const LOOP = 16;

/** whole: everything holds. fraying: strands are snapping. thread: only the red one is left. */
export type Moment = "whole" | "fraying" | "thread";

interface Strand { phase: number; cut: number; at: number; gap: number; fall: number; curl: number; colour: string; width: number; broke: boolean }
interface Dust { x: number; y: number; vx: number; vy: number; life: number }

/** The same rope every time, so the opening always looks the way it was designed. */
function seeded(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

function weave(): Strand[] {
  const random = seeded(77);
  const order = Array.from({ length: STRANDS - 1 }, (_, i) => i).sort(() => random() - 0.5);
  return Array.from({ length: STRANDS }, (_, i) => {
    const red = i === STRANDS - 1;
    const place = red ? 0 : order[i]! / (STRANDS - 2);
    return {
      phase: (i / STRANDS) * Math.PI * 2 + random() * 0.3,
      cut: red ? Infinity : CUTS.from + (CUTS.to - CUTS.from) * place ** 0.75,
      at: 0.5 + (random() - 0.5) * 0.26,
      gap: 0.03 + random() * 0.14,
      fall: (random() > 0.42 ? 1 : -0.75) * (0.14 + random() * 0.28),
      curl: 0.5 + random(),
      colour: red ? "#ff5a5f" : `hsl(${26 + random() * 14} ${30 + random() * 30}% ${58 + random() * 28}%)`,
      width: red ? 2.4 : 1.1 + random() * 1.1,
      broke: false,
    };
  });
}

/** Springs open a little too far and settles. */
const spring = (t: number) => 1 - Math.exp(-4.2 * t) * Math.cos(9 * t);
const ease = (t: number) => t * t * (3 - 2 * t);
const clamp = (value: number) => Math.min(Math.max(value, 0), 1);

interface Props {
  /** Starts hanging by one thread, and is woven whole once it comes into view. */
  mend?: boolean;
  onMoment?: (moment: Moment) => void;
}

export function Rope({ mend = false, onMoment }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const report = useRef(onMoment);
  report.current = onMoment;

  useEffect(() => {
    const area = box.current!;
    const screen = canvas.current!;
    const pen = screen.getContext("2d")!;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const strands = weave();
    const dust: Dust[] = [];
    const mouse = { x: 0, y: 0, force: 0, over: false };
    let width = 0;
    let height = 0;
    let time = 0;
    let started = mend ? -1 : 0; // when a mending rope first came into view
    let previous = 0;
    let frame = 0;
    let moment: Moment | undefined;

    function size() {
      const scale = Math.min(devicePixelRatio || 1, 2);
      width = area.clientWidth;
      height = area.clientHeight;
      screen.width = Math.round(width * scale);
      screen.height = Math.round(height * scale);
      pen.setTransform(scale, 0, 0, scale, 0, 0);
      pen.lineCap = pen.lineJoin = "round";
      if (calm) draw();
    }

    /** Where the loop stands, in seconds. */
    function now() {
      if (mend) return calm ? LOOP : started < 0 ? CUTS.to + 2 : Math.min(WEAVE.from - 0.8 + time - started, LOOP);
      return calm ? CUTS.to + 2 : time % LOOP;
    }

    function draw() {
      const at = now();
      const woven = clamp((at - WEAVE.from) / (WEAVE.to - WEAVE.from));
      const small = width < 700;
      const middle = height / 2;
      const open = strands.map((strand) => (at < strand.cut ? 0 : spring(Math.min(at - strand.cut, 4)) * (1 - ease(woven))));
      const held = open.reduce((sum, value) => sum + 1 - clamp(value), 0) / STRANDS;
      // Fewer strands make a thinner rope.
      const thick = (small ? 15 : 25) * (0.16 + 0.84 * Math.sqrt(held));
      const strain = 1 - held;

      const next: Moment = at < CUTS.from || woven === 1 ? "whole" : at < CUTS.to || woven > 0 ? "fraying" : "thread";
      if (next !== moment) report.current?.((moment = next));

      pen.clearRect(0, 0, width, height);
      const back = strands.map(() => new Path2D());
      const front = strands.map(() => new Path2D());
      const red = new Path2D();
      strands.forEach((strand, i) => {
        const gone = open[i]!;
        const last = i === STRANDS - 1;
        if (gone > 0 && !strand.broke) {
          strand.broke = true;
          if (!calm) for (let n = 0; n < 9; n++) dust.push({ x: strand.at * width, y: middle, vx: (Math.random() - 0.5) * 5, vy: (Math.random() - 0.6) * 4, life: 1 });
        } else if (!gone) strand.broke = false;

        for (const side of gone ? [-1, 1] : [0]) {
          const tip = side < 0 ? (strand.at - strand.gap * gone) * width : side > 0 ? (strand.at + strand.gap * gone) * width : width + 20;
          const from = side > 0 ? width + 20 : -20;
          const reach = Math.abs(tip - from);
          const count = Math.ceil(reach / 9);
          let layer: Path2D | undefined;
          let px = 0;
          let py = 0;
          for (let n = 0; n <= count; n++) {
            const part = n / count;
            let x = from + (tip - from) * part;
            const turn = strand.phase + x * (small ? 0.021 : 0.0145) + time * 0.35;
            const loose = gone * part ** 5;
            let y = middle + Math.sin(turn) * thick * (1 + loose);
            // Free ends fall, curl and sway.
            y += loose * (strand.fall * height + Math.sin(time * 1.1 + strand.phase * 3) * 9);
            y += gone * part ** 9 * Math.sin(part * 26 * strand.curl + strand.phase) * 16;
            x -= side * loose * -14 * Math.sin(time * 0.8 + strand.phase);
            // The rope sags, and the last thread hums under the load.
            y += Math.sin((x / width) * Math.PI) * (6 + strain * 15);
            if (last && !calm) y += Math.sin(x * 0.045 + time * 34) * Math.sin((x / width) * Math.PI) * strain ** 6 * 1.6;
            // The mouse parts the strands.
            const near = Math.exp(-(((x - mouse.x) / (small ? 60 : 110)) ** 2)) * mouse.force;
            y += near * (Math.sin(turn) * 46 + (y - mouse.y) * 0.12);
            if (last) red[n ? "lineTo" : "moveTo"](x, y);
            const wanted = Math.cos(turn) < 0 ? back[i]! : front[i]!;
            if (layer !== wanted) {
              layer = wanted;
              if (n) {
                layer.moveTo(px, py);
                layer.lineTo(x, y);
              } else layer.moveTo(x, y);
            } else layer.lineTo(x, y);
            px = x;
            py = y;
          }
        }
      });
      pen.strokeStyle = strands[STRANDS - 1]!.colour;
      pen.globalAlpha = 0.03 + strain * 0.12;
      for (const glow of [22, 13, 6]) {
        pen.lineWidth = glow;
        pen.stroke(red);
      }
      for (const [layer, shade] of [[back, 0.34], [front, 0.95]] as const) {
        strands.forEach((strand, i) => {
          // Alone, the red thread is lit all the way along.
          const alpha = i === STRANDS - 1 ? Math.max(shade, strain ** 2) : shade;
          pen.strokeStyle = strand.colour;
          pen.globalAlpha = alpha * (1 - 0.45 * clamp(open[i]!));
          pen.lineWidth = strand.width * (small ? 0.85 : 1.15);
          pen.stroke(layer[i]!);
        });
      }
      pen.fillStyle = "#f3dcc0";
      for (const bit of dust) {
        pen.globalAlpha = clamp(bit.life) * 0.8;
        pen.fillRect(bit.x, bit.y, 1.6, 1.6);
      }
      pen.globalAlpha = 1;
    }

    function loop(stamp: number) {
      const passed = Math.min(previous ? (stamp - previous) / 1000 : 0.016, 0.05);
      previous = stamp;
      time += passed;
      mouse.force += ((mouse.over ? 1 : 0) - mouse.force) * (1 - Math.exp(-passed * 7));
      for (const bit of dust) {
        bit.x += bit.vx * passed * 60;
        bit.y += bit.vy * passed * 60;
        bit.vy += 0.05 * passed * 60;
        bit.life -= passed * 0.7;
      }
      while (dust.length && dust[0]!.life <= 0) dust.shift();
      draw();
      frame = requestAnimationFrame(loop);
    }

    const move = (event: PointerEvent) => {
      const edge = area.getBoundingClientRect();
      mouse.over = event.pointerType === "mouse" && event.clientY > edge.top && event.clientY < edge.bottom;
      if (!mouse.over) return;
      mouse.x = event.clientX - edge.left;
      mouse.y = event.clientY - edge.top;
    };
    const resize = new ResizeObserver(size);
    resize.observe(area);
    const watch = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame);
      if (calm || !entry!.isIntersecting) return;
      if (started < 0 && entry!.intersectionRatio > 0.5) started = time;
      previous = 0;
      frame = requestAnimationFrame(loop);
    }, { threshold: [0, 0.6] });
    watch.observe(area);
    addEventListener("pointermove", move, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      watch.disconnect();
      removeEventListener("pointermove", move);
    };
  }, [mend]);

  return <div className="rope" ref={box} aria-hidden="true"><canvas ref={canvas} /></div>;
}
