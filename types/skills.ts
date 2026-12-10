export type SkillCategory =
  | "flo_math"
  | "flo_science"
  | "flo_cs"
  | "productivity"
  | "custom";

export type UniversalBlockType =
  | "matrix_fill"
  | "slope_field"
  | "step_table"
  | "linear_transform"
  | "span_subspace"
  | "row_reduction"
  | "commons_diagram";

export interface KiteSkillDefinition {
  id: string;
  name: string;
  category: SkillCategory;
  badge: string;
  description: string;
  /** Keywords or course codes that auto-activate this skill when installed */
  triggers: string[];
  /** Universal interactive block types unlocked by this skill */
  blockTypes: UniversalBlockType[];
  /** Concise prompt playbook injected into Flo / Chat / Journey when active */
  promptMarkdown: string;
  /** Whether installed by default for new/existing users */
  defaultInstalled?: boolean;
}

export interface MatrixFillStep {
  label: string;
  instruction: string;
  /** Target solution matrix; numbers are expected answers */
  solution: number[][];
  /** Mask: true = user must fill this cell; false = pre-filled given value */
  blanks: boolean[][];
  hint?: string;
}

export interface MatrixFillBlockConfig {
  title: string;
  prompt?: string;
  augmented?: boolean;
  steps: MatrixFillStep[];
}

export interface SlopeFieldBlockConfig {
  title: string;
  /** Safe JS-like math expression in x and y, e.g. "x - y", "y * (1 - y/2)", "-x / y" */
  equation: string;
  /** Display label for the equation (hidden in match-question mode!) */
  equationDisplay?: string;
  prompt?: string;
  /** Optional initial curves to plot on load */
  initialPoints?: Array<[number, number]>;
  /** For question mode: multiple choice options matching the slope field */
  options?: Array<{
    label: string;
    text: string;
    isCorrect: boolean;
    explanation?: string;
  }>;
}

export interface StepTableBlockConfig {
  title: string;
  prompt?: string;
  headers: string[];
  /** Rows where `blank: true` cells become interactive inputs */
  rows: Array<
    Array<{
      value: string;
      blank?: boolean;
    }>
  >;
  hint?: string;
}

export interface UniversalBlockPayload {
  type: "matrix_fill" | "slope_field" | "step_table";
  mode: "info" | "question";
  config: MatrixFillBlockConfig | SlopeFieldBlockConfig | StepTableBlockConfig;
}
