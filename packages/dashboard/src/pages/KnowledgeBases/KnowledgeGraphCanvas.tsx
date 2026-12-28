import { useMemo, type CSSProperties } from "react";
import { cn as cx } from "@octop/ui";
import { useTranslation } from "react-i18next";
import type {
  KnowledgeGraphEdge,
  KnowledgeGraphNode,
} from "@/api/modules/knowledgeBases";
import { neighborIds, type LayoutPoint } from "./knowledgeGraphLayout";
import { entityType, placeLabels, type LabelBox } from "./knowledgeGraphView";
import {
  GRAPH_KEYFRAMES,
  GraphCanvasToolbar,
  GraphHoverCard,
} from "./KnowledgeGraphOverlay";
import {
  BUTTON_ZOOM,
  useKnowledgeGraphCanvasInteractions,
  type GraphLocateRequest,
} from "./useKnowledgeGraphCanvasInteractions";

export { GRAPH_KEYFRAMES } from "./KnowledgeGraphOverlay";
export type { GraphLocateRequest } from "./useKnowledgeGraphCanvasInteractions";

const LABEL_CHARS = 18;
const LABEL_SIZE = 12;
const EDGE_LABEL_SIZE = 11;

interface Props {
  nodes: KnowledgeGraphNode[];
  edges: KnowledgeGraphEdge[];
  /** Where each node belongs; changes are animated. */
  layout: Map<string, LayoutPoint>;
  /** Identity of the node/edge set: dragged nodes are kept until it changes. */
  layoutKey: string;
  width: number;
  height: number;
  label: string;
  selectedId: string | null;
  /** Entity highlighted from outside the canvas (e.g. a relation in the detail pane). */
  peekId: string | null;
  hiddenTypes: ReadonlySet<string>;
  /** Glide the camera to this entity whenever `seq` changes. */
  locate: GraphLocateRequest | null;
  typeClass: (type: string) => string;
  typeLabel: (type: string) => string;
  onSelect: (id: string | null) => void;
}

export default function KnowledgeGraphCanvas({
  nodes,
  edges,
  layout,
  layoutKey,
  width,
  height,
  label,
  selectedId,
  peekId,
  hiddenTypes,
  locate,
  typeClass,
  typeLabel,
  onSelect,
}: Props) {
  const { t } = useTranslation();

  const visibleNodes = useMemo(
    () => nodes.filter((node) => !hiddenTypes.has(entityType(node.type))),
    [nodes, hiddenTypes],
  );
  const visibleIds = useMemo(
    () => new Set(visibleNodes.map((node) => node.id)),
    [visibleNodes],
  );
  const visibleEdges = useMemo(
    () =>
      edges.filter(
        (edge) => visibleIds.has(edge.source) && visibleIds.has(edge.target),
      ),
    [edges, visibleIds],
  );
  const maxMentions = useMemo(
    () => Math.max(1, ...nodes.map((node) => node.mentions)),
    [nodes],
  );

  const {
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
  } = useKnowledgeGraphCanvasInteractions({
    layout,
    layoutKey,
    width,
    height,
    visibleNodes,
    hiddenTypes,
    locate,
    onSelect,
  });

  const visible = (id: string | null) =>
    id !== null && visibleIds.has(id) && positions.has(id) ? id : null;
  const focusId = visible(hoveredId) ?? visible(peekId) ?? visible(selectedId);
  const focusNeighbors = useMemo(
    () => (focusId ? neighborIds(focusId, visibleEdges) : new Set<string>()),
    [focusId, visibleEdges],
  );

  const radiusOf = (node: KnowledgeGraphNode) =>
    (6 + 10 * Math.sqrt(node.mentions / maxMentions)) / view.scale;
  const labelOf = (node: KnowledgeGraphNode) =>
    node.name.length > LABEL_CHARS
      ? `${node.name.slice(0, LABEL_CHARS - 1)}…`
      : node.name;

  const labelled = useMemo(() => {
    const rank = (node: KnowledgeGraphNode) =>
      node.id === focusId || node.id === selectedId
        ? 0
        : focusNeighbors.has(node.id)
          ? 1
          : 2;
    const candidates = visibleNodes
      .filter((node) => focusId === null || rank(node) < 2)
      .sort(
        (a, b) =>
          rank(a) - rank(b) || b.mentions - a.mentions || b.degree - a.degree,
      )
      .flatMap((node) => {
        const point = positions.get(node.id);
        if (!point) return [];
        return [
          {
            id: node.id,
            x: point.x,
            y: point.y + radiusOf(node) + 13 / view.scale,
            text: labelOf(node),
            force: rank(node) === 0,
          },
        ];
      });
    const placed: LabelBox[] = [];
    const nodeLabels = placeLabels(candidates, LABEL_SIZE / view.scale, placed);
    for (const node of visibleNodes) {
      const point = positions.get(node.id);
      if (!point || (node.id !== focusId && !focusNeighbors.has(node.id))) {
        continue;
      }
      const radius = radiusOf(node);
      placed.push({
        left: point.x - radius,
        right: point.x + radius,
        top: point.y - radius,
        bottom: point.y + radius,
      });
    }
    const edgeLabels = focusId
      ? placeLabels(
          visibleEdges.flatMap((edge) => {
            const from = positions.get(edge.source);
            const to = positions.get(edge.target);
            if (
              !from ||
              !to ||
              (edge.source !== focusId && edge.target !== focusId)
            ) {
              return [];
            }
            return [
              {
                id: `${edge.source}>${edge.target}`,
                x: (from.x + to.x) / 2,
                y: (from.y + to.y) / 2 - 4 / view.scale,
                text: edge.labels.join(" / "),
              },
            ];
          }),
          EDGE_LABEL_SIZE / view.scale,
          placed,
        )
      : new Set<string>();
    return { nodes: nodeLabels, edges: edgeLabels };
    // radiusOf and labelOf only read maxMentions and view.scale.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    visibleNodes,
    visibleEdges,
    positions,
    view.scale,
    focusId,
    focusNeighbors,
    selectedId,
    maxMentions,
  ]);

  const hovered = hoveredId
    ? visibleNodes.find((node) => node.id === hoveredId)
    : undefined;
  const hoverPoint = hovered ? positions.get(hovered.id) : undefined;

  return (
    <div
      className={cx(
        "absolute inset-0 size-full min-h-0 overflow-hidden bg-[radial-gradient(circle,var(--fn-border-secondary)_1px,transparent_1.2px)] bg-[length:22px_22px]",
        grabbing && "is-grabbing [&_svg]:cursor-grabbing",
      )}
      onKeyDown={onKeyDown}
    >
      <style>{GRAPH_KEYFRAMES}</style>
      <svg
        ref={svgRef}
        className="block size-full cursor-grab touch-none select-none outline-none animate-[graphFadeIn_0.3s_ease-out] focus-visible:shadow-[inset_0_0_0_2px_var(--fn-color-brand)] motion-reduce:animate-none"
        viewBox={`0 0 ${width} ${height}`}
        role="group"
        tabIndex={0}
        aria-label={label}
        aria-roledescription={t("knowledgeBases.graphCanvasRole")}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
      >
        <g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
          {visibleEdges.map((edge) => {
            const from = positions.get(edge.source);
            const to = positions.get(edge.target);
            if (!from || !to) return null;
            const active =
              focusId !== null &&
              (edge.source === focusId || edge.target === focusId);
            const arriving = Math.min(
              frame.appear.get(edge.source) ?? 1,
              frame.appear.get(edge.target) ?? 1,
            );
            return (
              <line
                key={`${edge.source}>${edge.target}`}
                className={cx(
                  "[stroke:var(--fn-border-primary)] transition-[opacity,stroke] duration-200",
                  active &&
                    "[stroke:var(--fn-color-brand)] animate-[graphEdgeFlow_1.2s_linear_infinite] motion-reduce:animate-none",
                  focusId && !active && "opacity-[0.18]",
                )}
                style={
                  {
                    opacity: arriving < 1 ? arriving : undefined,
                    "--graph-dash": `${10 / view.scale}px`,
                  } as CSSProperties
                }
                x1={from.x}
                y1={from.y}
                x2={to.x}
                y2={to.y}
                strokeWidth={Math.min(1 + edge.weight / 12, 4) / view.scale}
                strokeDasharray={
                  active ? `${6 / view.scale} ${4 / view.scale}` : undefined
                }
              />
            );
          })}
          {visibleNodes.map((node) => {
            const point = positions.get(node.id);
            if (!point) return null;
            const radius = radiusOf(node);
            const focused = node.id === focusId;
            const related = focusNeighbors.has(node.id);
            const selected = node.id === selectedId;
            const arriving = frame.appear.get(node.id);
            return (
              <g
                key={node.id}
                data-node-id={node.id}
                className={cx(
                  "group cursor-pointer outline-none transition-opacity duration-200 [.is-grabbing_&]:cursor-grabbing",
                  focusId && !focused && !related && "opacity-[0.18]",
                )}
                transform={`translate(${point.x} ${point.y})${
                  arriving !== undefined ? ` scale(${arriving})` : ""
                }`}
                style={
                  arriving !== undefined ? { opacity: arriving } : undefined
                }
                tabIndex={0}
                role="button"
                aria-label={node.name}
                aria-pressed={selected}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    event.stopPropagation();
                    onSelect(node.id);
                  }
                }}
                onPointerEnter={() => setHoveredId(node.id)}
                onPointerLeave={() =>
                  setHoveredId((current) =>
                    current === node.id ? null : current,
                  )
                }
                onFocus={() => setHoveredId(node.id)}
                onBlur={() =>
                  setHoveredId((current) =>
                    current === node.id ? null : current,
                  )
                }
              >
                {selected ? (
                  <circle
                    className="pointer-events-none origin-center fill-none stroke-(--fn-color-brand) transform-fill animate-[graphHalo_1.8s_ease-out_infinite] motion-reduce:animate-none motion-reduce:opacity-60"
                    r={radius + 7 / view.scale}
                    strokeWidth={2 / view.scale}
                  />
                ) : null}
                <circle
                  className={cx(
                    "origin-center [stroke:var(--fn-bg-primary)] [transform-box:fill-box] transition-transform duration-[180ms] ease-[cubic-bezier(0.34,1.56,0.64,1)] [.group:hover_&]:scale-[1.18] [.group:focus-visible_&]:scale-[1.18] [.group:focus-visible_&]:[stroke:var(--fn-color-brand)] motion-reduce:transition-none",
                    typeClass(node.type),
                    selected && "[stroke:var(--fn-color-brand)]",
                  )}
                  r={radius}
                  strokeWidth={(selected ? 3 : 1.5) / view.scale}
                />
                {labelled.nodes.has(node.id) ? (
                  <text
                    className={cx(
                      "pointer-events-none fill-[var(--fn-text-primary)] [paint-order:stroke] [stroke:var(--fn-bg-primary)] [stroke-width:3px] animate-[graphFadeIn_0.2s_ease-out] motion-reduce:animate-none",
                      (focused || selected) && "font-semibold",
                    )}
                    y={radius + 13 / view.scale}
                    fontSize={LABEL_SIZE / view.scale}
                    textAnchor="middle"
                  >
                    {labelOf(node)}
                  </text>
                ) : null}
              </g>
            );
          })}
          {focusId
            ? visibleEdges.map((edge) => {
                const from = positions.get(edge.source);
                const to = positions.get(edge.target);
                const key = `${edge.source}>${edge.target}`;
                if (!from || !to || !labelled.edges.has(key)) return null;
                return (
                  <text
                    key={key}
                    className="pointer-events-none fill-(--fn-text-secondary) [paint-order:stroke] stroke-(--fn-bg-primary) stroke-[3px]"
                    x={(from.x + to.x) / 2}
                    y={(from.y + to.y) / 2 - 4 / view.scale}
                    fontSize={EDGE_LABEL_SIZE / view.scale}
                    textAnchor="middle"
                  >
                    {edge.labels.join(" / ")}
                  </text>
                );
              })
            : null}
        </g>
      </svg>
      {hovered && hoverPoint && !grabbing ? (
        <GraphHoverCard
          key={hovered.id}
          node={hovered}
          point={hoverPoint}
          radius={radiusOf(hovered)}
          view={view}
          width={width}
          height={height}
          typeClass={typeClass}
          typeLabel={typeLabel}
        />
      ) : null}
      <GraphCanvasToolbar
        label={label}
        scale={view.scale}
        hasDragged={dragged.size > 0}
        onZoomIn={() => zoomBy(BUTTON_ZOOM)}
        onZoomOut={() => zoomBy(1 / BUTTON_ZOOM)}
        onFit={fit}
        onResetLayout={resetLayout}
      />
    </div>
  );
}
