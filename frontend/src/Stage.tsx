import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

/** Contracts as cards, joined by hanging threads that sway, can be pulled, and snap. */

export interface StageNode {
  id: string;
  side: "vendor" | "customer";
  tone?: "down" | "hit";
  label: string;
  body: ReactNode;
}

export interface StageLink {
  id: string;
  vendor: string;
  customer: string;
  state: "holds" | "strained" | "suggested" | "plain";
  broken?: boolean;
  /** Not part of what is being shown, so it is drawn faintly. */
  quiet?: boolean;
}

interface Props {
  nodes: StageNode[];
  links: StageLink[];
  onPick?: (id: string) => void;
  /** Cards can be dragged and picked. Off for the example on the home page. */
  live?: boolean;
}

interface Point { x: number; y: number; px: number; py: number }
interface Rope { points: Point[]; cut: boolean; rest: [number, number]; offset: number }
interface Spark { x: number; y: number; vx: number; vy: number; life: number }
interface Card { x: number; y: number; w: number; h: number; dx: number; dy: number; phase: number }

const COUNT = 22;
const MID = COUNT / 2;
const COLOURS = { holds: "#45d6a8", strained: "#ffb25e", suggested: "#ffb25e", plain: "#7f95a6" };
const BROKEN = "#ff6168";
/** Space kept free between a thread and the edge of the stage. */
const EDGE = 44;

export function Stage({ nodes, links, onPick, live = true }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(links);
  latest.current = links;
  const cards = useRef(new Map<string, Card>());
  const redraw = useRef<() => void>(() => undefined);

  // Place the cards: vendors on one side, customers on the other.
  const ids = nodes.map((node) => `${node.side}:${node.id}`).join();
  useLayoutEffect(() => {
    const stage = box.current!;
    function place() {
      const { width, height } = stage.getBoundingClientRect();
      const tall = width < 700;
      for (const side of ["vendor", "customer"] as const) {
        const group = nodes.filter((node) => node.side === side);
        group.forEach((node, index) => {
          const element = stage.querySelector<HTMLElement>(`[data-node="${node.id}"]`)!;
          const old = cards.current.get(node.id);
          const along = (index + 0.5) / group.length;
          const across = side === "vendor" ? 0 : 1;
          const w = element.offsetWidth;
          const h = element.offsetHeight;
          const pad = 14;
          cards.current.set(node.id, {
            w, h,
            x: tall ? along * width : pad + w / 2 + across * (width - w - pad * 2),
            y: tall ? pad + h / 2 + across * (height - h - pad * 2) : along * height,
            dx: old?.dx ?? 0,
            dy: old?.dy ?? 0,
            phase: old?.phase ?? Math.random() * 7,
          });
        });
      }
      redraw.current();
    }
    place();
    const watch = new ResizeObserver(place);
    watch.observe(stage);
    // Cards grow when they show an amount, so keep them inside the edges.
    stage.querySelectorAll("[data-node]").forEach((element) => watch.observe(element));
    return () => watch.disconnect();
  }, [ids]);

  useEffect(() => {
    const stage = box.current!;
    const screen = canvas.current!;
    const pen = screen.getContext("2d")!;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ropes = new Map<string, Rope>();
    const sparks: Spark[] = [];
    let frame = 0;
    let seen = true;
    let time = 0;
    let previous = 0;

    function ends(link: StageLink) {
      const from = cards.current.get(link.vendor);
      const to = cards.current.get(link.customer);
      if (!from || !to) return;
      const at = (card: Card) => ({
        x: card.x + card.dx + (calm ? 0 : Math.sin(time * 0.7 + card.phase) * 3),
        y: card.y + card.dy + (calm ? 0 : Math.cos(time * 0.9 + card.phase) * 4),
      });
      const a = at(from);
      const b = at(to);
      if (stage.clientWidth < 700) {
        a.y += from.h / 2;
        b.y -= to.h / 2;
      } else {
        a.x += from.w / 2;
        b.x -= to.w / 2;
      }
      return { a, b };
    }

    function burst(x: number, y: number) {
      for (let i = 0; i < 34; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 1 + Math.random() * 5;
        sparks.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 1.5, life: 1 });
      }
    }

    function step() {
      for (const id of ropes.keys()) if (!latest.current.some((link) => link.id === id)) ropes.delete(id);
      for (const link of latest.current) {
        const pins = ends(link);
        if (!pins) continue;
        const { a, b } = pins;
        let rope = ropes.get(link.id);
        if (!rope) {
          const points = Array.from({ length: COUNT }, (_, i) => {
            const t = i / (COUNT - 1);
            const x = a.x + (b.x - a.x) * t;
            const y = a.y + (b.y - a.y) * t;
            return { x, y, px: x, py: y };
          });
          rope = { points, cut: !!link.broken, rest: [0, 0], offset: Math.random() };
          ropes.set(link.id, rope);
        }
        const { points } = rope;
        if (link.broken && !rope.cut) {
          rope.cut = true;
          const left = points[MID - 1]!;
          const right = points[MID]!;
          if (!calm) burst((left.x + right.x) / 2, (left.y + right.y) / 2);
          // The two halves spring back towards their cards.
          for (let i = 1; i < COUNT - 1; i++) points[i]!.px += i < MID ? 9 : -9;
        } else if (!link.broken) rope.cut = false;
        const floor = stage.clientHeight - EDGE;
        const room = Math.max(floor - Math.max(a.y, b.y), 0);
        // With little room below, a thread is also lighter, so it does not stretch past the edge.
        const weight = rope.cut ? 0.16 : 0.16 * Math.min(1, 0.2 + room / 110);
        if (rope.cut) {
          // Each half pulls in until its loose end hangs inside the stage, clear of the cards.
          [a, b].forEach((pin, side) => {
            const hang = Math.min(Math.max(floor - pin.y, 45) * 1.05, stage.clientWidth * 0.3) / (MID - 1);
            if (rope.rest[side]! > hang) rope.rest[side]! += (hang - rope.rest[side]!) * (calm ? 1 : 0.04);
          });
        } else {
          // A thread sags as far as there is room under it. Its length follows from the sag.
          const span = Math.hypot(b.x - a.x, b.y - a.y) || 1;
          const sag = Math.min(span * 0.1, room * 0.6);
          const rest = (span * (1 + (8 / 3) * (sag / span) ** 2)) / (COUNT - 1);
          rope.rest = [rest, rest];
        }

        points.forEach((point, i) => {
          const wind = calm ? 0 : Math.sin(time * 1.3 + i * 0.4 + rope.offset * 6) * 0.025;
          const vx = (point.x - point.px) * 0.965;
          const vy = (point.y - point.py) * 0.965;
          point.px = point.x;
          point.py = point.y;
          // A loose end leans towards the middle, so a broken thread is not hidden by its card.
          const lean = rope.cut && stage.clientWidth >= 700 ? 0.1 + rope.offset * 0.14 : 0;
          point.x += vx + wind + (i < MID ? lean : -lean);
          point.y += vy + weight;
        });
        for (let pass = 0; pass < 14; pass++) {
          Object.assign(points[0]!, a);
          Object.assign(points[COUNT - 1]!, b);
          for (let i = 0; i < COUNT - 1; i++) {
            if (rope.cut && i === MID - 1) continue;
            const p = points[i]!;
            const q = points[i + 1]!;
            const gap = Math.hypot(q.x - p.x, q.y - p.y) || 0.01;
            const pull = ((gap - rope.rest[i < MID ? 0 : 1]) / gap) * 0.5;
            p.x += (q.x - p.x) * pull;
            p.y += (q.y - p.y) * pull;
            q.x -= (q.x - p.x) * pull;
            q.y -= (q.y - p.y) * pull;
          }
        }
        Object.assign(points[0]!, a);
        Object.assign(points[COUNT - 1]!, b);
      }
      for (const spark of sparks) {
        spark.x += spark.vx;
        spark.y += spark.vy;
        spark.vy += 0.14;
        spark.life -= 0.022;
      }
      while (sparks.length && sparks[0]!.life <= 0) sparks.shift();
    }

    function trace(points: Point[]) {
      pen.beginPath();
      pen.moveTo(points[0]!.x, points[0]!.y);
      for (let i = 1; i < points.length - 1; i++) {
        const p = points[i]!;
        const q = points[i + 1]!;
        pen.quadraticCurveTo(p.x, p.y, (p.x + q.x) / 2, (p.y + q.y) / 2);
      }
      const last = points[points.length - 1]!;
      pen.lineTo(last.x, last.y);
    }

    function draw() {
      const scale = Math.min(devicePixelRatio || 1, 2);
      const width = stage.clientWidth;
      const height = stage.clientHeight;
      if (screen.width !== Math.round(width * scale) || screen.height !== Math.round(height * scale)) {
        screen.width = Math.round(width * scale);
        screen.height = Math.round(height * scale);
      }
      pen.setTransform(scale, 0, 0, scale, 0, 0);
      pen.clearRect(0, 0, width, height);
      pen.lineCap = pen.lineJoin = "round";
      for (const link of latest.current) {
        const rope = ropes.get(link.id);
        if (!rope) continue;
        const colour = rope.cut ? BROKEN : link.quiet ? "#3b4f60" : COLOURS[link.state];
        const halves = rope.cut ? [rope.points.slice(0, MID), rope.points.slice(MID)] : [rope.points];
        pen.strokeStyle = colour;
        pen.setLineDash(link.state === "suggested" && !rope.cut ? [7, 9] : []);
        for (const half of halves) {
          trace(half);
          for (const [line, alpha] of [[13, 0.07], [6, 0.16], [2.4, 1]] as const) {
            pen.lineWidth = line;
            pen.globalAlpha = alpha;
            pen.stroke();
          }
        }
        // Light runs from the vendor to the customer while the service is up.
        if (!rope.cut && !link.quiet && link.state !== "suggested" && !calm) {
          for (const shift of [0, 0.5]) {
            const t = (time * 0.16 + rope.offset + shift) % 1;
            const place = t * (COUNT - 1);
            const p = rope.points[Math.floor(place)]!;
            const q = rope.points[Math.min(Math.floor(place) + 1, COUNT - 1)]!;
            const part = place % 1;
            const x = p.x + (q.x - p.x) * part;
            const y = p.y + (q.y - p.y) * part;
            const fade = Math.sin(t * Math.PI);
            const light = pen.createRadialGradient(x, y, 0, x, y, 13);
            light.addColorStop(0, "#ffffff");
            light.addColorStop(0.25, colour);
            light.addColorStop(1, "transparent");
            pen.globalAlpha = fade;
            pen.fillStyle = light;
            pen.fillRect(x - 13, y - 13, 26, 26);
          }
        }
      }
      pen.setLineDash([]);
      for (const spark of sparks) {
        pen.globalAlpha = Math.max(spark.life, 0);
        pen.fillStyle = spark.life > 0.6 ? "#fff1d6" : "#ffb25e";
        pen.beginPath();
        pen.arc(spark.x, spark.y, 0.8 + spark.life * 2, 0, 7);
        pen.fill();
      }
      pen.globalAlpha = 1;
      for (const element of stage.querySelectorAll<HTMLElement>("[data-node]")) {
        const card = cards.current.get(element.dataset.node!);
        if (!card) continue;
        const x = card.x + card.dx - card.w / 2 + (calm ? 0 : Math.sin(time * 0.7 + card.phase) * 3);
        const y = card.y + card.dy - card.h / 2 + (calm ? 0 : Math.cos(time * 0.9 + card.phase) * 4);
        element.style.transform = `translate(${x}px, ${y}px)`;
      }
    }

    // Fixed steps keep the motion the same on 60 Hz and 120 Hz screens.
    let owed = 0;
    function loop(now: number) {
      owed = Math.min(owed + (previous ? now - previous : 16), 50);
      previous = now;
      for (; owed >= 16; owed -= 16) {
        time += 0.016;
        step();
      }
      draw();
      frame = requestAnimationFrame(loop);
    }

    redraw.current = () => {
      if (!calm) return;
      for (let i = 0; i < 240; i++) step();
      draw();
    };
    if (calm) redraw.current();
    else frame = requestAnimationFrame(loop);
    // A stage that is scrolled out of view rests.
    const watch = new IntersectionObserver(([entry]) => {
      if (calm || entry!.isIntersecting === seen) return;
      seen = entry!.isIntersecting;
      previous = 0;
      if (seen) frame = requestAnimationFrame(loop);
      else cancelAnimationFrame(frame);
    });
    watch.observe(stage);
    return () => {
      watch.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => redraw.current(), [links]);

  function grab(event: React.PointerEvent<HTMLElement>, id: string) {
    const card = cards.current.get(id);
    if (!live || !card || event.button) return;
    const element = event.currentTarget;
    const start = { x: event.clientX - card.dx, y: event.clientY - card.dy };
    const began = { x: event.clientX, y: event.clientY };
    const { width, height } = box.current!.getBoundingClientRect();
    let moved = false;
    const move = (next: PointerEvent) => {
      moved ||= Math.hypot(next.clientX - began.x, next.clientY - began.y) > 5;
      if (!moved) return;
      const limit = (value: number, from: number, size: number, edge: number) =>
        Math.min(Math.max(value, size / 2 - from), edge - size / 2 - from);
      card.dx = limit(next.clientX - start.x, card.x, card.w, width);
      card.dy = limit(next.clientY - start.y, card.y, card.h, height);
      redraw.current();
    };
    const drop = () => {
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerup", drop);
      element.removeEventListener("pointercancel", drop);
      // A drag should not also count as a click.
      if (moved) element.addEventListener("click", (click) => click.stopPropagation(), { capture: true, once: true });
    };
    element.setPointerCapture(event.pointerId);
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerup", drop);
    element.addEventListener("pointercancel", drop);
  }

  return (
    <div className={live ? "stage live" : "stage"} ref={box} aria-hidden={live ? undefined : true}>
      <canvas ref={canvas} aria-hidden="true" />
      {nodes.map((node) => {
        const shared = {
          "data-node": node.id,
          className: `node ${node.side} ${node.tone ?? ""}`,
          children: node.body,
        };
        return live ? (
          <button key={node.id} {...shared} aria-label={node.label} onPointerDown={(event) => grab(event, node.id)} onClick={() => onPick?.(node.id)} />
        ) : (
          <div key={node.id} {...shared} />
        );
      })}
    </div>
  );
}
