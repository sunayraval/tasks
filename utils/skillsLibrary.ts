import { KiteSkillDefinition } from "@/types/skills";

export const DEFAULT_INSTALLED_SKILL_IDS = [
  "linear_algebra",
  "calc_bc",
  "bio_premed",
  "college_autopilot",
];

export const KITE_SKILLS_LIBRARY: KiteSkillDefinition[] = [
  {
    id: "linear_algebra",
    name: "Linear Algebra Lab",
    category: "flo_math",
    badge: "Math",
    description:
      "Step-by-step Fill-the-Matrix problems (RREF, AB, A-λI, inverses) plus 2×2 transform & span labs.",
    triggers: [
      "linear algebra",
      "matrix",
      "matrices",
      "rref",
      "gaussian",
      "eigenvalue",
      "eigenvector",
      "determinant",
      "subspace",
      "span",
      "nullspace",
      "orthogonal",
      "linalg",
      "math 241",
    ],
    blockTypes: ["matrix_fill", "linear_transform", "span_subspace", "row_reduction"],
    defaultInstalled: true,
    promptMarkdown: `### Installed Skill: Linear Algebra Lab
- Whenever teaching or quizzing row reduction, matrix multiplication, inverses, or $A - \\lambda I$, embed an interactive **Fill-the-Matrix** block right inside your lesson or chat using:
<BLOCK type="matrix_fill" mode="question">
{"title":"Step-by-Step Row Operation","prompt":"Eliminate the entry below the pivot using $R_2 \\\\leftarrow R_2 - 2R_1$","augmented":true,"steps":[{"label":"Step 1: $R_2 \\\\leftarrow R_2 - 2R_1$","instruction":"Fill in the updated second row","solution":[[1,2,5],[0,-3,-6]],"blanks":[[false,false,false],[true,true,true]],"hint":"Subtract 2 times each entry of Row 1 from Row 2."}]}
</BLOCK>
- Keep numbers small and integer-friendly so students can compute mentally.`,
  },
  {
    id: "calc_bc",
    name: "AP Calculus BC",
    category: "flo_math",
    badge: "Math",
    description:
      "Interactive Slope Field plotter & solution-curve tracer, Euler's method tables, and differential equation matching.",
    triggers: [
      "calc",
      "calculus",
      "slope field",
      "differential equation",
      "dy/dx",
      "euler",
      "riemann",
      "taylor",
      "maclaurin",
      "series",
      "polar",
      "parametric",
      "integral",
      "derivative",
    ],
    blockTypes: ["slope_field", "step_table"],
    defaultInstalled: true,
    promptMarkdown: `### Installed Skill: AP Calculus BC
- Whenever teaching differential equations, slope fields, or equilibrium solutions, embed an interactive **Slope Field** block directly inside your lesson or chat:
  - For exploration (\`mode="info"\`), let the student click anywhere to trace live solution curves:
<BLOCK type="slope_field" mode="info">
{"title":"Slope Field: dy/dx = x - y","equation":"x - y","equationDisplay":"dy/dx = x - y","prompt":"Click anywhere on the field to plot the solution curve through that initial condition.","initialPoints":[[0,1]]}
</BLOCK>
  - For active practice (\`mode="question"\`), omit the equation from the title and include 4 \`options\` so the student matches the field to the right differential equation!
- For Euler's Method or Taylor Polynomial step-by-step practice, emit a \`<BLOCK type="step_table" mode="question">\` table where the student fills in each step's $y$-value or derivative.`,
  },
  {
    id: "bio_premed",
    name: "Biology & Pre-Med",
    category: "flo_science",
    badge: "Science",
    description:
      "Auto-places multiple labeled Wikimedia Commons textbook diagrams inline + interactive pathway & comparison tables.",
    triggers: [
      "bio",
      "biology",
      "anatomy",
      "physiology",
      "cell",
      "meiosis",
      "mitosis",
      "dna",
      "rna",
      "krebs",
      "photosynthesis",
      "genetics",
      "neuron",
      "enzyme",
      "metabolism",
    ],
    blockTypes: ["commons_diagram", "step_table"],
    defaultInstalled: true,
    promptMarkdown: `### Installed Skill: Biology & Pre-Med
- Always embed 2–3 inline \`{{IMAGE: specific Wikimedia Commons diagram query | 1-line caption}}\` figures directly after the paragraphs explaining each stage or anatomical structure.
- For multi-stage pathways (e.g. Glycolysis, Krebs Cycle, Meiosis stages), include a \`<BLOCK type="step_table" mode="question">\` fill-in-the-blank summary table testing inputs, outputs, and cellular location.`,
  },
  {
    id: "chem_physics",
    name: "Chemistry & Physics",
    category: "flo_science",
    badge: "STEM",
    description:
      "Interactive ICE tables, stoichiometry steppers, kinematics/circuit fill-in tables, and labeled diagrams.",
    triggers: [
      "chem",
      "chemistry",
      "stoichiometry",
      "equilibrium",
      "ice table",
      "ph",
      "organic",
      "physics",
      "kinematics",
      "force",
      "circuit",
      "thermodynamics",
      "electrostatics",
    ],
    blockTypes: ["step_table", "commons_diagram"],
    defaultInstalled: false,
    promptMarkdown: `### Installed Skill: Chemistry & Physics
- For equilibrium ICE tables, stoichiometry conversions, or kinematics knowns/unknowns, emit an interactive \`<BLOCK type="step_table" mode="question">\` where the student fills in the Change / Equilibrium rows or final values step by step.
- Pair physical mechanisms (orbital shapes, circuits, free-body concepts) with inline \`{{IMAGE: ... | ...}}\` diagrams.`,
  },
  {
    id: "cs_algorithms",
    name: "CS & Algorithms",
    category: "flo_cs",
    badge: "CS",
    description:
      "Interactive variable trace tables for loops, recursion, DP tables, and Big-O complexity drills.",
    triggers: [
      "cs",
      "algorithm",
      "data structure",
      "recursion",
      "dynamic programming",
      "dp",
      "big o",
      "sorting",
      "graph",
      "bfs",
      "dfs",
      "python",
      "java",
      "c++",
    ],
    blockTypes: ["step_table"],
    defaultInstalled: false,
    promptMarkdown: `### Installed Skill: CS & Algorithms
- Whenever teaching loops, recursion, pointers, or dynamic programming, embed a \`<BLOCK type="step_table" mode="question">\` **Variable Trace Table** so the student fills in variable states at each iteration before seeing the final output.`,
  },
  {
    id: "college_autopilot",
    name: "College Exam Autopilot",
    category: "productivity",
    badge: "Workflow",
    description:
      "Connects Canvas grades, locked classes, Flo Mistake Vault, and My Journey into unified exam prep plans.",
    triggers: [
      "exam",
      "midterm",
      "final",
      "semester",
      "syllabus",
      "grade",
      "gpa",
      "mistake vault",
      "review",
      "study plan",
    ],
    blockTypes: [],
    defaultInstalled: true,
    promptMarkdown: `### Installed Skill: College Exam Autopilot
- Cross-reference Canvas course grades, locked recurring classes, upcoming exams, and due **my flo** Mistake Vault items when planning study time.
- Weight study blocks toward courses with lower Canvas grades or imminent exams, and offer 1-click scheduling into **my day**.`,
  },
];

export function resolveInstalledSkillsForPrompt(
  queryText: string,
  installedIds?: string[] | null
): {
  matchedSkills: KiteSkillDefinition[];
  promptBlock: string;
} {
  const activeIds =
    Array.isArray(installedIds) && installedIds.length > 0
      ? installedIds
      : DEFAULT_INSTALLED_SKILL_IDS;

  const lower = (queryText || "").toLowerCase();
  const installed = KITE_SKILLS_LIBRARY.filter((s) => activeIds.includes(s.id));

  const matched = installed.filter((skill) =>
    skill.triggers.some((t) => lower.includes(t.toLowerCase()))
  );

  if (matched.length === 0) {
    return { matchedSkills: [], promptBlock: "" };
  }

  return {
    matchedSkills: matched,
    promptBlock: `\n\nACTIVE INSTALLED SKILLS LIBRARY PACKS:\n${matched
      .map((s) => s.promptMarkdown)
      .join("\n\n")}`,
  };
}
