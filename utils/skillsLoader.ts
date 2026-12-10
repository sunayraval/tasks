import fs from "fs";
import path from "path";

export interface LoadedSkill {
  id: string;
  fileName: string;
  content: string;
}

const skillCache = new Map<string, string>();

function readSkillFile(fileName: string): string {
  if (skillCache.has(fileName)) {
    return skillCache.get(fileName) || "";
  }
  try {
    const fullPath = path.join(process.cwd(), "skills", fileName);
    const raw = fs.readFileSync(fullPath, "utf8").trim();
    skillCache.set(fileName, raw);
    return raw;
  } catch {
    return "";
  }
}

/**
 * Zero-latency server-side skill router:
 * Matches the user's prompt to 0–2 focused playbooks in `skills/*.md`
 * and appends any user-authored `personalSkillsMd` rules.
 */
export function resolveActiveSkills(
  userMessage: string,
  opts: {
    isDayPlanIntent: boolean;
    isBriefIntent: boolean;
    personalSkillsMd?: string | null;
  }
): {
  activeSkillIds: string[];
  promptBlock: string;
} {
  const lower = (userMessage || "").toLowerCase();
  const picked: LoadedSkill[] = [];

  const add = (id: string, fileName: string) => {
    if (picked.some((s) => s.id === id)) return;
    const content = readSkillFile(fileName);
    if (content) {
      picked.push({ id, fileName, content });
    }
  };

  if (opts.isBriefIntent) {
    add("daily-brief", "daily-brief.md");
  }

  if (
    /\b(exam|midterm|final|finals|cram|study\s+plan|prep\s+(?:me\s+)?for)\b/i.test(
      lower
    )
  ) {
    add("exam-crunch", "exam-crunch.md");
  }

  if (
    /\b(sunday\s+reset|weekly\s+reset|plan\s+(?:my|the)\s+week|week\s+ahead|audit\s+my\s+week)\b/i.test(
      lower
    )
  ) {
    add("sunday-reset", "sunday-reset.md");
  }

  if (
    /\b(syllabus|course\s+schedule|office\s+hours|grading\s+breakdown|semester\s+schedule)\b/i.test(
      lower
    )
  ) {
    add("syllabus-intake", "syllabus-intake.md");
  }

  if (opts.isDayPlanIntent && picked.length < 2) {
    add("day-planner", "day-planner.md");
  }

  const sections: string[] = [];
  if (picked.length > 0) {
    sections.push(
      `ACTIVE KITE SKILL PLAYBOOK${picked.length > 1 ? "S" : ""} (Follow closely):\n${picked
        .map((s) => s.content)
        .join("\n\n---\n\n")}`
    );
  }

  const personal = (opts.personalSkillsMd || "").trim();
  if (personal) {
    sections.push(
      `USER PERSONAL AGENT RULES (Always respect these custom preferences):\n${personal.slice(
        0,
        2400
      )}`
    );
  }

  return {
    activeSkillIds: picked.map((s) => s.id),
    promptBlock: sections.length > 0 ? `\n\n${sections.join("\n\n")}` : "",
  };
}
