"use client";

import "@xyflow/react/dist/base.css";
import {
  MarkerType,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge as FlowEdge,
} from "@xyflow/react";
import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { fold, type Folding } from "../../graph/fold.ts";
import { neighboursOf } from "../../graph/neighbours.ts";
import {
  anchorKey,
  buildView,
  highlight,
  type Highlight,
  type Selection,
} from "../../graph/view.ts";
import type { Edge, FileNode } from "../../parser/types.ts";
import { categoriesOf, colourOf, type Category } from "./categories.ts";
import { layoutView, type Rect } from "./layout.ts";
import { edgeTypes } from "./edges.tsx";
import { DetailPane, type RepositoryFacts, type Tab } from "./detail-pane.tsx";
import {
  MapActionsContext,
  MapHoverContext,
  innerTarget,
  nodeTypes,
  type MapActions,
  type MapHover,
  type MapNode,
} from "./nodes.tsx";

type Props = { repository: RepositoryFacts; files: FileNode[]; edges: Edge[] };

// The shell: rail, map, detail pane. Settled here; later phases fill the
// columns, they don't move them. Selection and hover live here because the map
// and the pane both read and set them.
export function MapExplorer({ repository, files, edges }: Props) {
  const categories = useMemo(() => categoriesOf(files), [files]);
  const folding = useMemo(() => fold(files), [files]);
  const neighbours = useMemo(() => neighboursOf(files, edges), [files, edges]);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [hovered, setHovered] = useState<Selection | null>(null);
  // Held above the pane's content so it outlives every change of selection.
  const [tab, setTab] = useState<Tab>("structure");
  return (
    <div className="grid h-full min-h-0 grid-cols-[180px_minmax(0,1fr)_280px] text-xs">
      <CategoryRail total={files.length} categories={categories} />
      <main className="relative min-h-0 min-w-0">
        <ReactFlowProvider>
          <MapCanvas
            files={files}
            edges={edges}
            folding={folding}
            selection={selection}
            setSelection={setSelection}
            hovered={hovered}
            setHovered={setHovered}
          />
        </ReactFlowProvider>
      </main>
      <DetailPane
        repository={repository}
        files={files}
        folding={folding}
        neighbours={neighbours}
        selection={selection}
        select={setSelection}
        hovered={hovered}
        hover={setHovered}
        tab={tab}
        setTab={setTab}
      />
    </div>
  );
}

function CategoryRail({ total, categories }: { total: number; categories: Category[] }) {
  return (
    <nav className="flex min-h-0 flex-col gap-2 overflow-y-auto border-r border-border p-2" aria-label="File categories">
      <div className="text-[10px] text-text-muted">Categories · {total} files</div>
      <ul className="flex flex-col">
        {categories.map((category) => (
          <li key={category.name} className="flex h-5 items-center gap-1.5">
            <span className="size-2 shrink-0 rounded-[1px]" style={{ background: category.colour }} />
            <span className="min-w-0 flex-1 truncate font-mono">{category.name}</span>
            <span className="font-mono text-text-muted">{category.count}</span>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Pixels kept between a refitted panel and the canvas edge. */
const FIT_MARGIN = 24;

/** A refit waiting for the layout that follows an open or close. */
type PendingRefit = { groupId: string; before: Rect };

type CanvasProps = {
  files: FileNode[];
  edges: Edge[];
  folding: Folding;
  selection: Selection | null;
  setSelection: Dispatch<SetStateAction<Selection | null>>;
  hovered: Selection | null;
  setHovered: (target: Selection | null) => void;
};

function MapCanvas({ files, edges, folding, selection, setSelection, hovered, setHovered }: CanvasProps) {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const [pendingRefit, setPendingRefit] = useState<PendingRefit | null>(null);

  const view = useMemo(() => buildView(files, edges, folding, open), [files, edges, folding, open]);
  const layout = useMemo(() => layoutView(view), [view]);
  const lit: Highlight | null = useMemo(
    () => (selection ? highlight(view, edges, folding, selection) : null),
    [view, edges, folding, selection],
  );

  const flow = useReactFlow<MapNode, FlowEdge>();
  const container = useRef<HTMLDivElement>(null);

  // Runs after the render that carries the new layout, so it fits against the
  // state after the change, never the one before it.
  useEffect(() => {
    if (!pendingRefit) return;
    const after = layout.rects.get(pendingRefit.groupId);
    const element = container.current;
    if (!after || !element) return;
    const viewport = refit(flow.getViewport(), pendingRefit.before, after, element.clientWidth, element.clientHeight);
    void flow.setViewport(viewport, { duration: 150 });
    setPendingRefit(null);
  }, [pendingRefit, layout, flow]);

  const actions = useMemo<MapActions>(
    () => ({
      open(groupId) {
        // The box under the pointer is replaced, so it never sees the pointer leave.
        setHovered(null);
        const before = layout.rects.get(groupId);
        if (before) setPendingRefit({ groupId, before });
        setOpen((current) => new Set(current).add(groupId));
        setSelection({ kind: "group", id: groupId });
      },
      close(groupId) {
        setHovered(null);
        const before = layout.rects.get(groupId);
        if (before) setPendingRefit({ groupId, before });
        setOpen((current) => {
          const next = new Set(current);
          next.delete(groupId);
          return next;
        });
        // A selection inside the folder it just folded away has nothing left to point at.
        setSelection((current) => {
          if (!current) return null;
          const groupOfSelection = current.kind === "group" ? current.id : folding.groupOf.get(current.path);
          return groupOfSelection === groupId ? null : current;
        });
      },
      selectFile(path) {
        setSelection({ kind: "file", path });
      },
    }),
    [layout, folding, setSelection, setHovered],
  );

  // Whatever is hovered, here or in the pane, lights the box or row that stands for it.
  const hover = useMemo<MapHover>(() => {
    let anchor: string | null = null;
    if (hovered?.kind === "file") {
      const found = view.anchorOf.get(hovered.path);
      anchor = found ? anchorKey(found) : null;
    } else if (hovered?.kind === "group") {
      anchor = anchorKey({ group: hovered.id, handle: "node" });
    }
    return { anchor, hover: setHovered };
  }, [hovered, view, setHovered]);

  const nodes = useMemo<MapNode[]>(
    () =>
      view.groups.map((group): MapNode => {
        const rect = layout.rects.get(group.id) ?? { x: 0, y: 0, width: 0, height: 0 };
        const base = {
          id: group.id,
          position: { x: rect.x, y: rect.y },
          width: rect.width,
          height: rect.height,
          draggable: false,
          selectable: false,
          connectable: false,
          // React Flow turns pointer events off on a node that can't be dragged
          // or selected through it. Clicks here are handled by the node's own
          // buttons, so they have to reach them.
          style: { pointerEvents: "all" as const },
        };
        // A file chosen from the pane may sit inside a folded box; the box stands for it.
        const selected =
          (selection?.kind === "group" && selection.id === group.id) ||
          (selection?.kind === "file" && !group.open && folding.groupOf.get(selection.path) === group.id);
        if (!group.open) {
          const dimmed = lit !== null && !lit.anchors.has(anchorKey({ group: group.id, handle: "node" }));
          return { ...base, type: "folder", data: { group, selected, dimmed } };
        }
        const litHandles = lit
          ? new Set(
              [...lit.anchors]
                .map((key) => key.split("\u0000"))
                .filter(([owner]) => owner === group.id)
                .map(([, handle]) => handle),
            )
          : null;
        return {
          ...base,
          type: "panel",
          data: {
            group,
            selected,
            headerDimmed: litHandles !== null && litHandles.size === 0,
            lit: litHandles,
            selectedPath: selection?.kind === "file" ? selection.path : null,
            colourOf,
          },
        };
      }),
    [view, layout, lit, selection, folding],
  );

  const flowEdges = useMemo<FlowEdge[]>(
    () =>
      view.edges.map((edge) => {
        const direction = lit?.edges.get(edge.id);
        // "inside" runs between two selected files: kept at full strength, but it has no direction to colour.
        const colour = direction === "in" ? "var(--incoming)" : direction === "out" ? "var(--outgoing)" : "var(--edge)";
        const dimmed = lit !== null && direction === undefined;
        const directed = direction === "in" || direction === "out";
        return {
          id: edge.id,
          source: edge.source.group,
          sourceHandle: edge.source.handle,
          target: edge.target.group,
          targetHandle: edge.inner ? innerTarget(edge.target.handle) : edge.target.handle,
          type: edge.inner ? "inner" : "default",
          selectable: false,
          focusable: false,
          style: { stroke: colour, strokeWidth: directed ? 1.75 : 1.25, opacity: dimmed ? 0.12 : 1 },
          markerEnd: { type: MarkerType.ArrowClosed, color: colour, width: 12, height: 12 },
          // Always beneath the boxes: a line never covers a file name, the panel hides it.
          zIndex: 0,
        };
      }),
    [view, lit],
  );

  return (
    <div ref={container} className="absolute inset-0">
      <MapActionsContext value={actions}>
        <MapHoverContext value={hover}>
        <ReactFlow<MapNode, FlowEdge>
          nodes={nodes}
          edges={flowEdges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          zoomOnDoubleClick={false}
          onPaneClick={() => setSelection(null)}
          fitView
          fitViewOptions={{ padding: 0.06, maxZoom: 1.5 }}
          minZoom={0.1}
          maxZoom={2}
          style={{ background: "transparent" }}
        />
        </MapHoverContext>
      </MapActionsContext>
    </div>
  );
}

/**
 * The viewport after a box changes shape. The box stays where it was on screen,
 * the view zooms out if the new shape doesn't fit, and pans only as far as it
 * must to show all of it. It never zooms in.
 */
function refit(
  current: { x: number; y: number; zoom: number },
  before: Rect,
  after: Rect,
  width: number,
  height: number,
): { x: number; y: number; zoom: number } {
  const fitZoom = Math.min((width - 2 * FIT_MARGIN) / after.width, (height - 2 * FIT_MARGIN) / after.height);
  // A canvas too small to hold the margins has no zoom that fits; leave the view alone.
  if (!(fitZoom > 0)) return current;
  const zoom = Math.min(current.zoom, fitZoom);

  // Keep the box's top-left corner on the screen point it had before.
  const screenX = before.x * current.zoom + current.x;
  const screenY = before.y * current.zoom + current.y;
  let x = screenX - after.x * zoom;
  let y = screenY - after.y * zoom;

  // The zoom already fits the box, so pulling the far edge in can't push the near edge out.
  const nudge = (offset: number, start: number, size: number, viewSize: number) => {
    const far = (start + size) * zoom + offset;
    if (far > viewSize - FIT_MARGIN) offset -= far - (viewSize - FIT_MARGIN);
    const near = start * zoom + offset;
    if (near < FIT_MARGIN) offset += FIT_MARGIN - near;
    return offset;
  };
  x = nudge(x, after.x, after.width, width);
  y = nudge(y, after.y, after.height, height);
  return { x, y, zoom };
}
