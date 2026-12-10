"use client";

import React from "react";
import type {
  MatrixFillBlockConfig,
  SlopeFieldBlockConfig,
  StepTableBlockConfig,
  UniversalBlockPayload,
} from "@/types/skills";
import { MatrixFillBlock } from "./MatrixFillBlock";
import { SlopeFieldBlock } from "./SlopeFieldBlock";
import { StepTableBlock } from "./StepTableBlock";

export const UniversalBlockRenderer: React.FC<{
  block: UniversalBlockPayload;
}> = ({ block }) => {
  if (block.type === "matrix_fill") {
    return (
      <MatrixFillBlock
        config={block.config as MatrixFillBlockConfig}
        mode={block.mode}
      />
    );
  }
  if (block.type === "slope_field") {
    return (
      <SlopeFieldBlock
        config={block.config as SlopeFieldBlockConfig}
        mode={block.mode}
      />
    );
  }
  if (block.type === "step_table") {
    return (
      <StepTableBlock
        config={block.config as StepTableBlockConfig}
        mode={block.mode}
      />
    );
  }
  return null;
};

/**
 * Parses `<BLOCK type="..." mode="info|question">{...}</BLOCK>` tags cleanly
 * out of any Markdown string (used by both Flo StudyMarkdown and Chat!).
 */
export function parseUniversalBlock(
  typeAttr: string,
  modeAttr: string | undefined,
  rawJson: string
): UniversalBlockPayload | null {
  const type = (typeAttr || "").trim().toLowerCase();
  if (type !== "matrix_fill" && type !== "slope_field" && type !== "step_table") {
    return null;
  }
  const mode: "info" | "question" =
    (modeAttr || "").trim().toLowerCase() === "info" ? "info" : "question";

  const cleaned = rawJson
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```$/i, "")
    .trim();
  const first = cleaned.indexOf("{");
  const last = cleaned.lastIndexOf("}");
  if (first === -1 || last === -1 || last <= first) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(first, last + 1));
    if (!parsed || typeof parsed !== "object") return null;
    return {
      type,
      mode,
      config: parsed,
    };
  } catch {
    return null;
  }
}
