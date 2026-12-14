"use client";

import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { createContext, use } from "react";
import { MORE_HANDLE, NODE_HANDLE, anchorKey, rowHandle, type GroupView, type Selection } from "../../graph/view.ts";
import { PANEL_HEADER_HEIGHT, ROW_HEIGHT } from "./layout.ts";

export type MapActions = {
  open(groupId: string): void;
  close(groupId: string): void;
  selectFile(path: string): void;
};

export const MapActionsContext = createContext<MapActions | null>(null);

/**
 * What the pointer is over, shared by the map and the detail pane so each lights
 * what the other is pointing at. A context rather than node data, so a hover
 * re-renders the nodes that read it instead of rebuilding the whole graph.
 */
export type MapHover = {
  /** Anchor key of the box or row standing for what's hovered, wherever it was hovered. */
  anchor: string | null;
  hover(target: Selection | null): void;
};

export const MapHoverContext = createContext<MapHover>({ anchor: null, hover: () => {} });

function useMapActions(): MapActions {
  const actions = use(MapActionsContext);
  if (!actions) throw new Error("map nodes rendered outside MapActionsContext");
  return actions;
}

export type FolderNodeData = {
  group: GroupView;
  selected: boolean;
  dimmed: boolean;
};

export type PanelNodeData = {
  group: GroupView;
  selected: boolean;
  headerDimmed: boolean;
  /** Handles drawn at full strength; null when nothing is selected. */
  lit: ReadonlySet<string> | null;
  selectedPath: string | null;
  colourOf: (extension: string) => string;
};

export type FolderNode = Node<FolderNodeData, "folder">;
export type PanelNode = Node<PanelNodeData, "panel">;
export type MapNode = FolderNode | PanelNode;

// Handles are only where lines attach; nobody drags from them, so they're invisible.
const handleStyle = {
  width: 1,
  height: 1,
  minWidth: 0,
  minHeight: 0,
  border: 0,
  background: "transparent",
  pointerEvents: "none" as const,
};

/** Target handle on a row's right side, for lines from another row of the same panel. */
export const innerTarget = (handle: string) => `${handle}:inner`;

function Ends({ id, inner = false }: { id: string; inner?: boolean }) {
  return (
    <>
      <Handle type="target" position={Position.Left} id={id} isConnectable={false} style={handleStyle} />
      <Handle type="source" position={Position.Right} id={id} isConnectable={false} style={handleStyle} />
      {inner && (
        <Handle
          type="target"
          position={Position.Right}
          id={innerTarget(id)}
          isConnectable={false}
          style={handleStyle}
        />
      )}
    </>
  );
}

const DIM = "opacity-25";
const HOVERED = "outline outline-1 -outline-offset-1 outline-accent";

export function FolderNodeView({ data }: NodeProps<FolderNode>) {
  const { group, selected, dimmed } = data;
  const { open } = useMapActions();
  const { anchor, hover } = use(MapHoverContext);
  const hovered = anchor === anchorKey({ group: group.id, handle: NODE_HANDLE });
  return (
    <div className={`h-full w-full ${dimmed ? DIM : ""}`}>
      <button
        type="button"
        onClick={() => open(group.id)}
        onMouseEnter={() => hover({ kind: "group", id: group.id })}
        onMouseLeave={() => hover(null)}
        title={group.id}
        className={`flex h-full w-full cursor-pointer flex-col justify-center rounded-sm border bg-surface-raised px-2.5 text-left ${
          selected ? "border-accent" : "border-border"
        } ${hovered ? HOVERED : ""}`}
      >
        <span className="w-full truncate font-mono text-[11px] leading-tight">{group.label}</span>
        <span className="text-[10px] leading-tight text-text-muted">{group.fileCount} files</span>
      </button>
      <Ends id={NODE_HANDLE} />
    </div>
  );
}

export function PanelNodeView({ data }: NodeProps<PanelNode>) {
  const { group, selected, headerDimmed, lit, selectedPath, colourOf } = data;
  const { close, selectFile } = useMapActions();
  const { anchor, hover } = use(MapHoverContext);
  const isHovered = (handle: string) => anchor === anchorKey({ group: group.id, handle });
  return (
    <div
      className={`flex h-full w-full flex-col rounded-sm border bg-surface-raised ${selected ? "border-accent" : "border-border"}`}
    >
      <button
        type="button"
        onClick={() => close(group.id)}
        title={`${group.id} — click to fold`}
        style={{ height: PANEL_HEADER_HEIGHT }}
        className={`flex shrink-0 cursor-pointer items-center gap-2 border-b border-border px-2.5 text-left ${headerDimmed ? DIM : ""}`}
      >
        <span className="truncate font-mono text-[11px] font-semibold">{group.label}</span>
        <span className="shrink-0 text-[10px] text-text-muted">{group.fileCount} files</span>
        <span className="ml-auto shrink-0 font-mono text-[10px] text-text-muted">
          in {group.fanIn} out {group.fanOut}
        </span>
      </button>
      {group.rows.map((row) => {
        const handle = rowHandle(row.path);
        const isSelected = row.path === selectedPath;
        return (
          <div
            key={row.path}
            style={{ height: ROW_HEIGHT }}
            className={`relative shrink-0 ${lit && !lit.has(handle) ? DIM : ""}`}
          >
            <button
              type="button"
              onClick={() => selectFile(row.path)}
              onMouseEnter={() => hover({ kind: "file", path: row.path })}
              onMouseLeave={() => hover(null)}
              title={`${row.path} — imported by ${row.fanIn}, imports ${row.fanOut}`}
              className={`flex h-full w-full cursor-pointer items-center gap-1.5 px-2.5 text-left ${
                isSelected ? "bg-accent/15" : ""
              } ${isHovered(handle) ? HOVERED : ""}`}
            >
              <span className="size-2 shrink-0 rounded-[1px]" style={{ background: colourOf(row.extension) }} />
              <span className="min-w-0 flex-1 truncate font-mono text-[11px]">{row.label}</span>
              <span className="shrink-0 font-mono text-[10px] text-text-muted">
                {row.fanIn}·{row.fanOut}
              </span>
            </button>
            <Ends id={handle} inner />
          </div>
        );
      })}
      {group.hiddenRows > 0 && (
        <div
          style={{ height: ROW_HEIGHT }}
          className={`relative flex shrink-0 items-center px-2.5 text-[10px] text-text-muted ${
            lit && !lit.has(MORE_HANDLE) ? DIM : ""
          } ${isHovered(MORE_HANDLE) ? HOVERED : ""}`}
        >
          {group.hiddenRows} more
          <Ends id={MORE_HANDLE} inner />
        </div>
      )}
    </div>
  );
}

export const nodeTypes = { folder: FolderNodeView, panel: PanelNodeView };
