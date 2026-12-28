import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";
import type { KnowledgeGraphNode } from "@/api/modules/knowledgeBases";
import type { LayoutPoint } from "./knowledgeGraphLayout";
import { centerOn, fitView, IDENTITY_VIEW, zoomAt } from "./knowledgeGraphView";
import { useAnimatedLayout, useAnimatedView } from "./useGraphMotion";

/** A press that moves less than this (screen px) is a click, not a drag. */
const DRAG_SLOP = 4;
export const BUTTON_ZOOM = 1.4;
const FOCUS_SCALE = 1.6;
const PAN_STEP = 60;

interface Gesture {
  kind: "pan" | "node";
  id: string | null;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  moved: boolean;
  pointerId: number;
}

export interface GraphLocateRequest {
  id: string;
  seq: number;
}

interface UseKnowledgeGraphCanvasInteractionsParams {
  layout: Map<string, LayoutPoint>;
  layoutKey: string;
  width: number;
  height: number;
  visibleNodes: KnowledgeGraphNode[];
  hiddenTypes: ReadonlySet<string>;
  locate: GraphLocateRequest | null;
  onSelect: (id: string | null) => void;
}

export function useKnowledgeGraphCanvasInteractions({
  layout,
  layoutKey,
  width,
  height,
  visibleNodes,
  hiddenTypes,
  locate,
  onSelect,
}: UseKnowledgeGraphCanvasInteractionsParams) {
  const svgRef = useRef<SVGSVGElement>(null);
  const { view, viewRef, setView, animateTo } = useAnimatedView();
  const origin = useMemo(
    () => ({ x: width / 2, y: height / 2 }),
    [width, height],
  );
  const frame = useAnimatedLayout(layout, origin);
  const [dragged, setDragged] = useState<Map<string, LayoutPoint>>(new Map());
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [grabbing, setGrabbing] = useState(false);
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);

  useEffect(() => setDragged(new Map()), [layoutKey]);

  const positions = useMemo(() => {
    if (dragged.size === 0) return frame.positions;
    const merged = new Map(frame.positions);
    dragged.forEach((point, id) => {
      if (merged.has(id)) merged.set(id, point);
    });
    return merged;
  }, [frame.positions, dragged]);

  const locateNode = useEffectEvent((id: string) => {
    const point = positions.get(id);
    if (!point) return;
    animateTo(
      centerOn(
        point,
        Math.max(viewRef.current.scale, FOCUS_SCALE),
        width,
        height,
      ),
    );
  });

  useEffect(() => {
    if (locate) locateNode(locate.id);
  }, [locate]);

  const toCanvas = (clientX: number, clientY: number): LayoutPoint => {
    const svg = svgRef.current;
    const matrix = svg?.getScreenCTM?.();
    if (svg && matrix && typeof DOMPoint === "function") {
      const point = new DOMPoint(clientX, clientY).matrixTransform(
        matrix.inverse(),
      );
      return { x: point.x, y: point.y };
    }
    const box = svg?.getBoundingClientRect();
    if (!box || box.width === 0 || box.height === 0) {
      return { x: width / 2, y: height / 2 };
    }
    return {
      x: ((clientX - box.left) / box.width) * width,
      y: ((clientY - box.top) / box.height) * height,
    };
  };
  const mapClientToCanvas = useEffectEvent(toCanvas);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (event: globalThis.WheelEvent) => {
      event.preventDefault();
      const speed = event.ctrlKey ? 0.01 : 0.0015;
      const delta = event.deltaMode === 1 ? event.deltaY * 33 : event.deltaY;
      const factor = Math.exp(-delta * speed);
      const at = mapClientToCanvas(event.clientX, event.clientY);
      setView((current) => zoomAt(current, factor, at));
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [setView]);

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    const node = (event.target as Element).closest("[data-node-id]");
    gesture.current = {
      kind: node ? "node" : "pan",
      id: node?.getAttribute("data-node-id") ?? null,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      moved: false,
      pointerId: event.pointerId,
    };
  };

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const current = gesture.current;
    if (!current) return;
    if (
      !current.moved &&
      Math.hypot(
        event.clientX - current.startX,
        event.clientY - current.startY,
      ) < DRAG_SLOP
    ) {
      return;
    }
    if (!current.moved) {
      current.moved = true;
      setGrabbing(true);
      event.currentTarget.setPointerCapture?.(current.pointerId);
    }
    const from = toCanvas(current.lastX, current.lastY);
    const to = toCanvas(event.clientX, event.clientY);
    current.lastX = event.clientX;
    current.lastY = event.clientY;
    const moveX = to.x - from.x;
    const moveY = to.y - from.y;
    if (current.kind === "pan") {
      setView((value) => ({
        ...value,
        x: value.x + moveX,
        y: value.y + moveY,
      }));
      return;
    }
    const id = current.id;
    const point = id ? positions.get(id) : undefined;
    if (!id || !point) return;
    const scale = viewRef.current.scale;
    setDragged((value) =>
      new Map(value).set(id, {
        x: point.x + moveX / scale,
        y: point.y + moveY / scale,
      }),
    );
  };

  const onPointerUp = () => {
    const current = gesture.current;
    gesture.current = null;
    setGrabbing(false);
    suppressClick.current = Boolean(current?.moved);
  };

  const onClick = (event: MouseEvent<SVGSVGElement>) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    const node = (event.target as Element).closest("[data-node-id]");
    onSelect(node?.getAttribute("data-node-id") ?? null);
  };

  const onDoubleClick = (event: MouseEvent<SVGSVGElement>) => {
    const node = (event.target as Element).closest("[data-node-id]");
    const id = node?.getAttribute("data-node-id");
    const point = id ? positions.get(id) : undefined;
    if (point) {
      animateTo(
        centerOn(
          point,
          Math.max(viewRef.current.scale, FOCUS_SCALE),
          width,
          height,
        ),
      );
      return;
    }
    animateTo(
      zoomAt(
        viewRef.current,
        BUTTON_ZOOM,
        toCanvas(event.clientX, event.clientY),
      ),
    );
  };

  const zoomBy = (factor: number) =>
    animateTo(zoomAt(viewRef.current, factor, { x: width / 2, y: height / 2 }));

  const fit = () => {
    const shown = visibleNodes
      .map((node) => positions.get(node.id))
      .filter((point): point is LayoutPoint => Boolean(point));
    animateTo(
      dragged.size === 0 && hiddenTypes.size === 0
        ? IDENTITY_VIEW
        : fitView(shown, width, height),
    );
  };

  const resetLayout = () => {
    setDragged(new Map());
    animateTo(IDENTITY_VIEW);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const pan = (x: number, y: number) =>
      animateTo({
        ...viewRef.current,
        x: viewRef.current.x + x,
        y: viewRef.current.y + y,
      });
    const actions: Record<string, () => void> = {
      "+": () => zoomBy(BUTTON_ZOOM),
      "=": () => zoomBy(BUTTON_ZOOM),
      "-": () => zoomBy(1 / BUTTON_ZOOM),
      "0": fit,
      ArrowLeft: () => pan(PAN_STEP, 0),
      ArrowRight: () => pan(-PAN_STEP, 0),
      ArrowUp: () => pan(0, PAN_STEP),
      ArrowDown: () => pan(0, -PAN_STEP),
    };
    const action = actions[event.key];
    if (!action || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    action();
  };

  return {
    svgRef,
    view,
    frame,
    positions,
    dragged,
    hoveredId,
    setHoveredId,
    grabbing,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onClick,
    onDoubleClick,
    zoomBy,
    fit,
    resetLayout,
    onKeyDown,
  };
}
