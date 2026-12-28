import { Button, Tooltip, cn as cx } from "@octop/ui";
import { Minus, Plus, RotateCcw, Scan } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { KnowledgeGraphNode } from "@/api/modules/knowledgeBases";
import type { LayoutPoint } from "./knowledgeGraphLayout";
import type { GraphView } from "./knowledgeGraphView";

export const GRAPH_KEYFRAMES = `
  @keyframes graphFadeIn { from { opacity: 0; } }
  @keyframes graphPopIn { from { opacity: 0; transform: scale(0.6); } }
  @keyframes graphCardIn { from { opacity: 0; margin-top: 4px; } }
  @keyframes graphSlideIn { from { opacity: 0; transform: translateY(6px); } }
  @keyframes graphHalo {
    0% { opacity: 0.9; transform: scale(0.85); }
    100% { opacity: 0; transform: scale(1.5); }
  }
  @keyframes graphFloat { 50% { transform: translateY(-4px); } }
  @keyframes graphEdgeFlow {
    to { stroke-dashoffset: calc(var(--graph-dash, 10px) * -1); }
  }
  @keyframes graphShimmer {
    from { transform: translateX(-100%); }
    to { transform: translateX(100%); }
  }
`;

export function GraphHoverCard({
  node,
  point,
  radius,
  view,
  width,
  height,
  typeClass,
  typeLabel,
}: {
  node: KnowledgeGraphNode;
  point: LayoutPoint;
  radius: number;
  view: GraphView;
  width: number;
  height: number;
  typeClass: (type: string) => string;
  typeLabel: (type: string) => string;
}) {
  const { t } = useTranslation();
  const x = point.x * view.scale + view.x;
  const top = (point.y - radius) * view.scale + view.y;
  const below = top < 72;
  const y = below ? (point.y + radius) * view.scale + view.y : top;
  return (
    <div
      className={cx(
        "pointer-events-none absolute z-[2] max-w-[260px] -translate-x-1/2 -translate-y-[calc(100%+8px)] rounded-[var(--fn-radius-md)] border border-[var(--fn-border-secondary)] bg-[var(--fn-bg-primary)] px-2.5 py-1.5 shadow-[0_6px_20px_rgba(0,0,0,0.12)] animate-[graphCardIn_0.16s_ease-out] motion-reduce:animate-none",
        below && "translate-y-2",
      )}
      style={{
        left: `${Math.min(Math.max(x / width, 0.08), 0.92) * 100}%`,
        top: `${(y / height) * 100}%`,
      }}
      role="tooltip"
    >
      <div className="text-[13px] leading-[1.4] font-semibold wrap-break-word text-(--fn-text-primary)">
        {node.name}
      </div>
      <div className="mt-0.5 flex items-center gap-1 text-xs whitespace-nowrap text-(--fn-text-secondary)">
        <span
          className={cx(
            "inline-block size-2 shrink-0 rounded-full",
            typeClass(node.type),
          )}
        />
        {typeLabel(node.type)}
        <span className="text-(--fn-text-tertiary)">·</span>
        {t("knowledgeBases.graphHoverStats", {
          mentions: node.mentions,
          degree: node.degree,
        })}
      </div>
    </div>
  );
}

export function GraphCanvasToolbar({
  label,
  scale,
  hasDragged,
  onZoomIn,
  onZoomOut,
  onFit,
  onResetLayout,
}: {
  label: string;
  scale: number;
  hasDragged: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  onResetLayout: () => void;
}) {
  const { t } = useTranslation();

  return (
    <div
      className="absolute right-3 bottom-3 flex flex-col items-center gap-0.5 rounded-(--fn-radius-md) border border-(--fn-border-secondary) bg-(--fn-bg-primary) p-1 shadow-[0_2px_8px_rgba(0,0,0,0.06)]"
      role="toolbar"
      aria-label={label}
    >
      <Tooltip title={t("knowledgeBases.graphZoomIn")} placement="left">
        <Button
          type="text"
          size="small"
          icon={<Plus size={15} />}
          aria-label={t("knowledgeBases.graphZoomIn")}
          onClick={onZoomIn}
        />
      </Tooltip>
      <Tooltip title={t("knowledgeBases.graphZoomOut")} placement="left">
        <Button
          type="text"
          size="small"
          icon={<Minus size={15} />}
          aria-label={t("knowledgeBases.graphZoomOut")}
          onClick={onZoomOut}
        />
      </Tooltip>
      <Tooltip title={t("knowledgeBases.graphFitView")} placement="left">
        <Button
          type="text"
          size="small"
          icon={<Scan size={15} />}
          aria-label={t("knowledgeBases.graphFitView")}
          onClick={onFit}
        />
      </Tooltip>
      {hasDragged ? (
        <Tooltip title={t("knowledgeBases.graphResetLayout")} placement="left">
          <Button
            type="text"
            size="small"
            className="animate-[graphPopIn_0.2s_ease-out] motion-reduce:animate-none"
            icon={<RotateCcw size={15} />}
            aria-label={t("knowledgeBases.graphResetLayout")}
            onClick={onResetLayout}
          />
        </Tooltip>
      ) : null}
      <span
        className="min-w-8.5 border-t border-(--fn-border-secondary) pt-0.5 text-center text-[11px] tabular-nums text-(--fn-text-tertiary)"
        aria-live="polite"
      >
        {Math.round(scale * 100)}%
      </span>
    </div>
  );
}
