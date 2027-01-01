import { useEffect, useRef } from "react";

/** The boxes that light up. Empty space around them stays dark. */
const BOXES = ".check, .link, .stage, .stage-wrap, .graph-wrap, .letter, .moments li, .contract, .term, .chart-wrap, .upcoming li, .vendors label, tbody tr";

/** A warm light inside the box under the mouse. It stops at that box's edges. */
export function Light() {
  const light = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const style = light.current!.style;
    let x = -1;
    let y = -1;
    let frame = 0;

    // Runs only while a box is lit, so the light keeps its shape as the box scrolls or opens.
    function draw() {
      frame = 0;
      const box = document.elementFromPoint(x, y)?.closest(BOXES);
      if (!box) {
        style.opacity = "0";
        return;
      }
      let { left, top, right, bottom } = box.getBoundingClientRect();
      for (let outer = box.parentElement; outer && outer !== document.body; outer = outer.parentElement) {
        if (getComputedStyle(outer).overflow === "visible") continue;
        const edge = outer.getBoundingClientRect();
        left = Math.max(left, edge.left);
        top = Math.max(top, edge.top);
        right = Math.min(right, edge.right);
        bottom = Math.min(bottom, edge.bottom);
      }
      style.translate = `${left}px ${top}px`;
      style.width = `${right - left}px`;
      style.height = `${bottom - top}px`;
      style.borderRadius = getComputedStyle(box).borderRadius;
      style.setProperty("--x", `${x - left}px`);
      style.setProperty("--y", `${y - top}px`);
      style.opacity = "1";
      frame = requestAnimationFrame(draw);
    }

    const wake = () => { frame ||= requestAnimationFrame(draw); };
    const move = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      x = event.clientX;
      y = event.clientY;
      wake();
    };
    const leave = () => { x = y = -1; };
    const root = document.documentElement;
    addEventListener("pointermove", move, { passive: true });
    addEventListener("scroll", wake, { passive: true, capture: true });
    root.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener("pointermove", move);
      removeEventListener("scroll", wake, { capture: true });
      root.removeEventListener("pointerleave", leave);
    };
  }, []);

  return <div className="light" ref={light} aria-hidden="true" />;
}
