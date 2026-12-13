"use client";

import { BaseEdge, type EdgeProps } from "@xyflow/react";

/**
 * A line between two rows of the same panel. Both ends sit on the panel's right
 * edge, so the line bows out to the right, further the further apart the rows are.
 */
export function InnerEdge({ id, sourceX, sourceY, targetX, targetY, style, markerEnd }: EdgeProps) {
  const reach = 14 + Math.abs(targetY - sourceY) * 0.35;
  const path = `M ${sourceX} ${sourceY} C ${sourceX + reach} ${sourceY}, ${targetX + reach} ${targetY}, ${targetX} ${targetY}`;
  return <BaseEdge id={id} path={path} style={style} markerEnd={markerEnd} />;
}

export const edgeTypes = { inner: InnerEdge };
