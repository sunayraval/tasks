import { NextResponse } from "next/server";
import type {
  CanvasAnnouncementItem,
  CanvasAssignmentGroup,
  CanvasCourseSummary,
  CanvasModuleSummary,
} from "@/types/taskit";

export const dynamic = "force-dynamic";

export interface CanvasSyncedAssignment {
  canvasAssignmentId: string;
  courseId: number;
  courseName: string;
  courseCode: string;
  title: string;
  description: string;
  dueDate: string | null;
  pointsPossible: number | null;
  score: number | null;
  submissionState: string;
  isSubmitted: boolean;
  isMissing: boolean;
  isQuizOrExam: boolean;
  isDiscussion: boolean;
  groupName: string | null;
  groupWeight: number | null;
  rubricSummary: string | null;
  estimatedMinutes: number;
  priority: "Urgent" | "High" | "Medium" | "Low";
  htmlUrl: string | null;
}

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeCanvasBaseUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  const withProto = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  try {
    const u = new URL(withProto);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return `${u.protocol}//${u.host}`;
  } catch {
    return null;
  }
}

async function canvasGet<T>(
  baseUrl: string,
  token: string,
  path: string
): Promise<T | null> {
  try {
    const res = await fetch(`${baseUrl}${path}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

interface RawCanvasCourse {
  id: number;
  name?: string;
  course_code?: string;
  workflow_state?: string;
  end_at?: string | null;
  access_restricted_by_date?: boolean;
  enrollments?: Array<{
    type?: string;
    computed_current_score?: number | null;
    computed_current_grade?: string | null;
  }>;
}

interface RawCanvasAssignmentGroup {
  id: number;
  name?: string;
  group_weight?: number;
}

interface RawCanvasModule {
  id: number;
  name?: string;
  items?: Array<{
    id: number;
    title?: string;
    type?: string;
    html_url?: string;
  }>;
}

interface RawCanvasAssignment {
  id: number;
  name?: string;
  description?: string | null;
  due_at?: string | null;
  points_possible?: number | null;
  assignment_group_id?: number;
  is_quiz_assignment?: boolean;
  submission_types?: string[];
  html_url?: string;
  rubric?: Array<{
    description?: string;
    points?: number;
  }>;
  submission?: {
    workflow_state?: string;
    score?: number | null;
    submitted_at?: string | null;
    missing?: boolean;
    excused?: boolean;
  };
}

interface RawCanvasAnnouncement {
  id: number;
  title?: string;
  message?: string;
  posted_at?: string;
  context_code?: string;
  html_url?: string;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      action?: string;
      baseUrl?: string;
      accessToken?: string;
      courseId?: number;
      includeOverdue?: boolean;
      clientDate?: string;
    };

    const baseUrl = normalizeCanvasBaseUrl(body.baseUrl || "");
    const token = String(body.accessToken || "").trim();
    const includeOverdue = Boolean(body.includeOverdue);

    if (!baseUrl) {
      return NextResponse.json(
        { error: "Enter a valid Canvas URL (e.g. https://school.instructure.com)." },
        { status: 400 }
      );
    }
    if (!token || token.length < 10) {
      return NextResponse.json(
        { error: "Enter your Canvas Personal Access Token." },
        { status: 400 }
      );
    }

    // Verify token & fetch active courses
    const coursesRes = await fetch(
      `${baseUrl}/api/v1/courses?enrollment_state=active&include[]=total_scores&per_page=30`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(12000),
      }
    );

    if (coursesRes.status === 401 || coursesRes.status === 403) {
      return NextResponse.json(
        { error: "Canvas rejected the access token (401/403). Generate a fresh token in Canvas → Account → Settings." },
        { status: 401 }
      );
    }
    if (!coursesRes.ok) {
      return NextResponse.json(
        { error: `Canvas API returned ${coursesRes.status}. Check your Canvas URL.` },
        { status: coursesRes.status }
      );
    }

    const nowMs = Date.now();
    const rawCourses = ((await coursesRes.json()) as RawCanvasCourse[]).filter(
      (c) => {
        if (!c || !c.id || !c.name || c.access_restricted_by_date) return false;
        if (c.workflow_state === "completed" || c.workflow_state === "deleted") {
          return false;
        }
        if (c.end_at) {
          const endMs = new Date(c.end_at).getTime();
          if (!isNaN(endMs) && endMs < nowMs - 7 * 86400_000) return false;
        }
        return true;
      }
    );

    const activeCourses = rawCourses.slice(0, 12);

    const courses: CanvasCourseSummary[] = [];
    const assignments: CanvasSyncedAssignment[] = [];

    const clientNow = body.clientDate ? new Date(body.clientDate) : new Date(nowMs);
    const baseDate = isNaN(clientNow.getTime()) ? new Date(nowMs) : clientNow;
    const startOfToday = new Date(baseDate);
    startOfToday.setHours(0, 0, 0, 0);
    const startOfTodayMs = startOfToday.getTime();

    // Default: strictly upcoming assignments (today through +45 days).
    // When includeOverdue is explicitly requested, allow up to 7 days back — NEVER months/semesters ago.
    const horizonPastMs = includeOverdue
      ? startOfTodayMs - 7 * 86400_000
      : startOfTodayMs;
    const horizonFutureMs = nowMs + 45 * 86400_000;

    // Fetch assignment groups, assignments + submissions, and modules per course in parallel
    await Promise.all(
      activeCourses.map(async (c) => {
        const studentEnrollment = (c.enrollments || []).find(
          (e) => e.type === "student" || e.computed_current_score != null
        );
        const courseCode = (c.course_code || c.name || `COURSE-${c.id}`).slice(0, 28);
        const courseName = (c.name || courseCode).trim();

        const [rawGroups, rawAssignments, rawModules] = await Promise.all([
          canvasGet<RawCanvasAssignmentGroup[]>(
            baseUrl,
            token,
            `/api/v1/courses/${c.id}/assignment_groups?per_page=30`
          ),
          canvasGet<RawCanvasAssignment[]>(
            baseUrl,
            token,
            `/api/v1/courses/${c.id}/assignments?include[]=submission&order_by=due_at&per_page=60`
          ),
          canvasGet<RawCanvasModule[]>(
            baseUrl,
            token,
            `/api/v1/courses/${c.id}/modules?include[]=items&per_page=20`
          ),
        ]);

        const assignmentGroups: CanvasAssignmentGroup[] = (rawGroups || []).map(
          (g) => ({
            id: g.id,
            name: String(g.name || "Assignments"),
            groupWeight: Number(g.group_weight || 0),
          })
        );
        const groupMap = new Map(assignmentGroups.map((g) => [g.id, g]));

        const modules: CanvasModuleSummary[] = (rawModules || [])
          .filter((m) => m && m.name)
          .slice(0, 14)
          .map((m) => ({
            id: m.id,
            name: String(m.name),
            items: (m.items || [])
              .filter((it) => it && it.title)
              .slice(0, 12)
              .map((it) => ({
                id: it.id,
                title: String(it.title),
                type: String(it.type || "Item"),
                htmlUrl: it.html_url,
              })),
          }));

        courses.push({
          id: c.id,
          name: courseName,
          courseCode,
          currentScore: studentEnrollment?.computed_current_score ?? null,
          currentGrade: studentEnrollment?.computed_current_grade ?? null,
          assignmentGroups,
          modules,
        });

        for (const a of rawAssignments || []) {
          if (!a || !a.name) continue;
          const dueMs = a.due_at ? new Date(a.due_at).getTime() : null;
          if (dueMs === null || isNaN(dueMs)) continue;

          // Strictly enforce time window — never pull ancient overdue/missing items from weeks/months ago
          if (dueMs < horizonPastMs || dueMs > horizonFutureMs) continue;

          const sub = a.submission;
          const workflowState = sub?.workflow_state || "unsubmitted";
          const isSubmitted =
            workflowState === "submitted" ||
            workflowState === "graded" ||
            workflowState === "pending_review" ||
            Boolean(sub?.submitted_at) ||
            Boolean(sub?.excused) ||
            sub?.score != null;
          const isMissing = Boolean(sub?.missing) && !isSubmitted;

          const lowerTitle = a.name.toLowerCase();
          const subTypes = a.submission_types || [];
          const isQuizOrExam =
            Boolean(a.is_quiz_assignment) ||
            subTypes.includes("online_quiz") ||
            /\b(exam|midterm|final|test|quiz)\b/i.test(lowerTitle);
          const isDiscussion =
            subTypes.includes("discussion_topic") ||
            /\b(discussion|reply|forum)\b/i.test(lowerTitle);
          const isLabOrProject = /\b(lab|project|paper|essay|report)\b/i.test(
            lowerTitle
          );

          const group = a.assignment_group_id
            ? groupMap.get(a.assignment_group_id)
            : undefined;
          const groupWeight = group?.groupWeight ?? null;

          const estimatedMinutes = isQuizOrExam
            ? 90
            : isLabOrProject
              ? 75
              : isDiscussion
                ? 20
                : 45;

          const daysUntilDue =
            dueMs !== null ? Math.ceil((dueMs - nowMs) / 86400_000) : 7;

          let priority: "Urgent" | "High" | "Medium" | "Low" = "Medium";
          if (isMissing || daysUntilDue <= 1 || (isQuizOrExam && daysUntilDue <= 4)) {
            priority = "Urgent";
          } else if (
            daysUntilDue <= 3 ||
            isQuizOrExam ||
            (groupWeight !== null && groupWeight >= 25)
          ) {
            priority = "High";
          } else if (isDiscussion && daysUntilDue > 4) {
            priority = "Low";
          }

          const rubricSummary =
            Array.isArray(a.rubric) && a.rubric.length > 0
              ? a.rubric
                  .slice(0, 6)
                  .map(
                    (r) =>
                      `${r.description || "Criterion"}${
                        r.points != null ? ` (${r.points} pts)` : ""
                      }`
                  )
                  .join("; ")
              : null;

          assignments.push({
            canvasAssignmentId: `${c.id}-${a.id}`,
            courseId: c.id,
            courseName,
            courseCode,
            title: a.name.trim(),
            description: a.description ? stripHtml(a.description).slice(0, 800) : "",
            dueDate: a.due_at ? a.due_at.slice(0, 10) : null,
            pointsPossible: a.points_possible ?? null,
            score: sub?.score ?? null,
            submissionState: workflowState,
            isSubmitted,
            isMissing,
            isQuizOrExam,
            isDiscussion,
            groupName: group?.name || null,
            groupWeight,
            rubricSummary,
            estimatedMinutes,
            priority,
            htmlUrl: a.html_url || null,
          });
        }
      })
    );

    // Fetch recent announcements across all active courses
    let announcements: CanvasAnnouncementItem[] = [];
    if (activeCourses.length > 0) {
      const contextParams = activeCourses
        .map((c) => `context_codes[]=course_${c.id}`)
        .join("&");
      const rawAnns = await canvasGet<RawCanvasAnnouncement[]>(
        baseUrl,
        token,
        `/api/v1/announcements?${contextParams}&per_page=10`
      );
      const codeById = new Map(courses.map((c) => [c.id, c.courseCode]));
      announcements = (rawAnns || [])
        .filter((a) => a && a.title)
        .slice(0, 8)
        .map((a) => {
          const cid = Number(
            String(a.context_code || "").replace("course_", "")
          );
          return {
            id: a.id,
            courseId: cid,
            courseCode: codeById.get(cid) || "Canvas",
            title: String(a.title),
            message: stripHtml(a.message || "").slice(0, 260),
            postedAt: a.posted_at || new Date().toISOString(),
            url: a.html_url,
          };
        });
    }

    courses.sort((a, b) => a.name.localeCompare(b.name));
    assignments.sort((a, b) =>
      (a.dueDate || "9999-99-99").localeCompare(b.dueDate || "9999-99-99")
    );

    return NextResponse.json({
      ok: true,
      courses,
      assignments,
      announcements,
      syncedAt: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to sync with Canvas REST API.",
      },
      { status: 500 }
    );
  }
}
