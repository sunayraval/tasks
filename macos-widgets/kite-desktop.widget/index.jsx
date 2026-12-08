import { React, styled } from "uebersicht";
import { KITE_URL, KITE_TOKEN } from "./config.js";

const API_BASE = KITE_URL.replace(/\/+$/, "") + "/api/widget/summary";

export const refreshFrequency = 15000;

export const command = `curl -sS --max-time 8 "${API_BASE}?token=${KITE_TOKEN}"`;

export const className = `
  top: 28px;
  right: 24px;
  width: 340px;
  z-index: 10;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", sans-serif;
  color: #f4f4f5;
  -webkit-font-smoothing: antialiased;
`;

const Shell = styled("div")`
  background: rgba(11, 13, 18, 0.84);
  backdrop-filter: blur(28px) saturate(160%);
  -webkit-backdrop-filter: blur(28px) saturate(160%);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 20px;
  padding: 14px 15px;
  box-shadow: 0 24px 60px -16px rgba(0, 0, 0, 0.72),
    inset 0 1px 0 0 rgba(255, 255, 255, 0.08);
  display: flex;
  flex-direction: column;
  gap: 11px;
`;

const CollapsedPill = styled("div")`
  background: rgba(11, 13, 18, 0.88);
  backdrop-filter: blur(24px);
  -webkit-backdrop-filter: blur(24px);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 999px;
  padding: 8px 13px;
  box-shadow: 0 16px 36px -10px rgba(0, 0, 0, 0.65);
  display: inline-flex;
  align-items: center;
  gap: 10px;
  float: right;
  font-size: 12px;
`;

const Section = styled("div")`
  border-top: 1px solid rgba(255, 255, 255, 0.07);
  padding-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 7px;
`;

const SectionLabel = styled("div")`
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: rgba(255, 255, 255, 0.42);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
`;

function formatMMSS(totalSec) {
  const s = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

function format12h(hhmm) {
  if (!hhmm || hhmm.indexOf(":") === -1) return hhmm || "";
  const parts = hhmm.split(":");
  const h = Number(parts[0]);
  const mStr = parts[1];
  const ampm = h >= 12 ? "p" : "a";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mStr}${ampm}`;
}

const KiteDesktopSuite = ({ data }) => {
  const [collapsed, setCollapsed] = React.useState(false);
  const [nowMs, setNowMs] = React.useState(() => Date.now());
  const [optimisticDone, setOptimisticDone] = React.useState({});

  const flight = data && data.flight ? data.flight : null;
  const isFlightActive =
    flight && (flight.phase === "airborne" || flight.phase === "landed");
  const flightPhase = flight ? flight.phase : "";
  const flightPaused = flight ? Boolean(flight.isPaused) : false;
  const flightDeadlineMs = flight ? flight.deadlineMs : 0;

  // 1-second live countdown ticker when a Focus Flight is airborne
  React.useEffect(() => {
    if (!flight || flightPhase !== "airborne" || flightPaused) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [flightPhase, flightPaused, flightDeadlineMs]);

  const handleToggleTask = async (taskId, currentDone) => {
    setOptimisticDone((prev) =>
      Object.assign({}, prev, { [taskId]: !currentDone })
    );
    try {
      await fetch(API_BASE, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: KITE_TOKEN,
          action: "toggle_task",
          taskId,
        }),
      });
    } catch (e) {
      setOptimisticDone((prev) =>
        Object.assign({}, prev, { [taskId]: currentDone })
      );
    }
  };

  if (!data || data.error) {
    return (
      <Shell>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: "0.08em" }}>
            KITE
          </span>
          <span style={{ fontSize: 10, color: "#fca5a5" }}>Not connected</span>
        </div>
        <div style={{ fontSize: 11.5, color: "rgba(255,255,255,0.65)", lineHeight: 1.5 }}>
          {(data && data.error) ||
            "Generate a widget token in Kite → Settings → Canvas & Calendars, then run macos-widgets/install.sh."}
        </div>
      </Shell>
    );
  }

  let flightRemainingSec = 0;
  let flightPct = 0;
  if (isFlightActive) {
    if (flight.phase === "landed") {
      flightRemainingSec = 0;
      flightPct = 100;
    } else {
      const remMs = flight.isPaused
        ? flight.pausedRemainingMs || 0
        : Math.max(0, (flight.deadlineMs || 0) - nowMs);
      flightRemainingSec = Math.ceil(remMs / 1000);
      const totalMs = Math.max(1, (flight.totalSeconds || 1500) * 1000);
      flightPct = Math.min(
        100,
        Math.max(2, Math.round(((totalMs - remMs) / totalMs) * 100))
      );
    }
  }

  const tasks = data.tasks && data.tasks.items ? data.tasks.items : [];
  const tasksDone = data.tasks ? data.tasks.done || 0 : 0;
  const tasksTotal = data.tasks ? data.tasks.total || 0 : 0;
  const blocks = data.myDay && data.myDay.blocks ? data.myDay.blocks : [];
  const grades = data.grades || [];
  const journey = data.journey || null;
  const study = data.study || null;

  if (collapsed) {
    return (
      <CollapsedPill>
        <span
          style={{
            width: 7,
            height: 7,
            borderRadius: 999,
            background: isFlightActive ? "#38bdf8" : "#34d399",
          }}
        />
        <span style={{ fontWeight: 700, letterSpacing: "0.06em", fontSize: 11 }}>
          KITE
        </span>
        {isFlightActive ? (
          <span style={{ fontFamily: "ui-monospace, monospace", fontSize: 11.5 }}>
            ✈ {flight.originCode}→{flight.destCode}{" "}
            <strong>
              {flight.phase === "landed"
                ? "LANDED"
                : formatMMSS(flightRemainingSec)}
            </strong>
          </span>
        ) : (
          <span style={{ color: "rgba(255,255,255,0.65)", fontSize: 11.5 }}>
            {tasksDone}/{tasksTotal} today
          </span>
        )}
        <button
          onClick={() => setCollapsed(false)}
          style={{
            border: "none",
            background: "rgba(255,255,255,0.12)",
            color: "#fff",
            borderRadius: 999,
            width: 20,
            height: 20,
            cursor: "pointer",
            fontSize: 13,
            lineHeight: "18px",
            padding: 0,
          }}
          title="Expand Kite widget (+)"
        >
          +
        </button>
      </CollapsedPill>
    );
  }

  const t = flightPct / 100;
  const px = (1 - t) * (1 - t) * 16 + 2 * (1 - t) * t * 150 + t * t * 284;
  const py = (1 - t) * (1 - t) * 34 + 2 * (1 - t) * t * 4 + t * t * 34;

  return (
    <Shell>
      {/* Top Brand Header + Collapse (-) */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: 999,
              background: isFlightActive ? "#38bdf8" : "#34d399",
              boxShadow: isFlightActive
                ? "0 0 10px rgba(56,189,248,0.8)"
                : "0 0 8px rgba(52,211,153,0.7)",
            }}
          />
          <span
            style={{
              fontSize: 11.5,
              fontWeight: 700,
              letterSpacing: "0.14em",
              textTransform: "uppercase",
              color: "#fff",
            }}
          >
            kite
          </span>
          <span
            style={{
              fontSize: 10.5,
              fontFamily: "ui-monospace, monospace",
              color: "rgba(255,255,255,0.4)",
            }}
          >
            {data.todayYmd}
          </span>
        </div>

        <button
          onClick={() => setCollapsed(true)}
          style={{
            border: "1px solid rgba(255,255,255,0.12)",
            background: "rgba(255,255,255,0.05)",
            color: "rgba(255,255,255,0.75)",
            borderRadius: 8,
            width: 22,
            height: 22,
            cursor: "pointer",
            fontSize: 13,
            lineHeight: "18px",
            padding: 0,
          }}
          title="Reduce widget (-)"
        >
          −
        </button>
      </div>

      {/* 1. LIVE FOCUS FLIGHT HUD */}
      {isFlightActive && (
        <div
          style={{
            borderRadius: 14,
            border: "1px solid rgba(255,255,255,0.1)",
            background:
              "linear-gradient(180deg, rgba(255,255,255,0.045), rgba(255,255,255,0.015))",
            padding: "10px 12px",
            display: "flex",
            flexDirection: "column",
            gap: 6,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <span
              style={{
                fontFamily: "ui-monospace, monospace",
                fontSize: 12,
                fontWeight: 700,
                letterSpacing: "0.08em",
              }}
            >
              {flight.originCode}{" "}
              <span style={{ color: "rgba(255,255,255,0.35)" }}>→</span>{" "}
              {flight.destCode}
            </span>
            <span
              style={{
                fontFamily: "ui-monospace, monospace",
                fontSize: 14,
                fontWeight: 700,
                color: flight.phase === "landed" ? "#34d399" : "#fff",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {flight.phase === "landed"
                ? "LANDED"
                : flight.isPaused
                ? `HOLD ${formatMMSS(flightRemainingSec)}`
                : formatMMSS(flightRemainingSec)}
            </span>
          </div>

          <svg
            viewBox="0 0 300 44"
            style={{ width: "100%", height: 36, overflow: "visible" }}
          >
            <path
              d="M 16 34 Q 150 4 284 34"
              fill="none"
              stroke="rgba(255,255,255,0.14)"
              strokeWidth="1.5"
              strokeDasharray="3 3"
            />
            <circle cx="16" cy="34" r="3" fill="rgba(255,255,255,0.55)" />
            <circle cx="284" cy="34" r="3" fill="rgba(56,189,248,0.85)" />
            <g transform={`translate(${px}, ${py})`}>
              <circle r="5" fill="#38bdf8" opacity="0.25" />
              <circle r="2.8" fill="#ffffff" />
            </g>
          </svg>

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: 10.5,
              color: "rgba(255,255,255,0.55)",
            }}
          >
            <span
              style={{
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                maxWidth: 230,
              }}
            >
              {flight.objective || `${flight.originCity} to ${flight.destCity}`}
            </span>
            <span style={{ fontFamily: "ui-monospace, monospace" }}>
              {flightPct}%
            </span>
          </div>
        </div>
      )}

      {/* 2. MY DAY TIMELINE */}
      {blocks.length > 0 && (
        <Section>
          <SectionLabel>
            <span>My Day</span>
            <span>{blocks.length} blocks</span>
          </SectionLabel>
          <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            {blocks.slice(0, 4).map((b) => (
              <div
                key={b.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  padding: "5px 8px",
                  borderRadius: 10,
                  background: b.isCurrent
                    ? "rgba(56,189,248,0.12)"
                    : "rgba(255,255,255,0.025)",
                  border: b.isCurrent
                    ? "1px solid rgba(56,189,248,0.35)"
                    : "1px solid rgba(255,255,255,0.05)",
                  fontSize: 11.5,
                }}
              >
                <span
                  style={{
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    color: b.completed ? "rgba(255,255,255,0.4)" : "#f4f4e7",
                    textDecoration: b.completed ? "line-through" : "none",
                  }}
                >
                  {b.isCurrent ? "● " : ""}
                  {b.title}
                </span>
                <span
                  style={{
                    fontFamily: "ui-monospace, monospace",
                    fontSize: 10.5,
                    color: b.isCurrent ? "#7dd3fc" : "rgba(255,255,255,0.45)",
                    flexShrink: 0,
                  }}
                >
                  {format12h(b.startTime)}
                </span>
              </div>
            ))}
          </div>
        </Section>
      )}

      {/* 3. INTERACTIVE TODAY TASKS */}
      <Section>
        <SectionLabel>
          <span>Today&apos;s Tasks</span>
          <span>
            {tasksDone}/{tasksTotal}
          </span>
        </SectionLabel>
        {tasks.length === 0 ? (
          <div style={{ fontSize: 11.5, color: "rgba(255,255,255,0.45)" }}>
            All clear for today.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {tasks.slice(0, 5).map((taskItem) => {
              const isDone =
                optimisticDone[taskItem.id] !== undefined
                  ? optimisticDone[taskItem.id]
                  : taskItem.done;
              return (
                <button
                  key={taskItem.id}
                  onClick={() => handleToggleTask(taskItem.id, isDone)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    width: "100%",
                    textAlign: "left",
                    background: "transparent",
                    border: "none",
                    padding: "4px 2px",
                    cursor: "pointer",
                    color: isDone ? "rgba(255,255,255,0.38)" : "#e4e4e7",
                    fontSize: 12,
                  }}
                >
                  <span
                    style={{
                      width: 14,
                      height: 14,
                      borderRadius: 4,
                      border: isDone
                        ? "1px solid #34d399"
                        : "1px solid rgba(255,255,255,0.28)",
                      background: isDone
                        ? "rgba(52,211,153,0.2)"
                        : "rgba(0,0,0,0.3)",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 9,
                      color: "#34d399",
                      flexShrink: 0,
                    }}
                  >
                    {isDone ? "✓" : ""}
                  </span>
                  <span
                    style={{
                      flex: 1,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      textDecoration: isDone ? "line-through" : "none",
                    }}
                  >
                    {taskItem.title}
                  </span>
                  {taskItem.courseCode && (
                    <span
                      style={{
                        fontSize: 9.5,
                        fontFamily: "ui-monospace, monospace",
                        color: "rgba(255,255,255,0.38)",
                        flexShrink: 0,
                      }}
                    >
                      {taskItem.courseCode.slice(0, 10)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </Section>

      {/* 4. MY JOURNEY + MY FLO STUDY PROGRESS */}
      {(journey || study) && (
        <Section>
          {journey && (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <SectionLabel>
                <span>My Journey</span>
                <span>{journey.percentage}%</span>
              </SectionLabel>
              <div style={{ fontSize: 11.5, color: "#e4e4e7", fontWeight: 500 }}>
                {(journey.activeMilestone && journey.activeMilestone.title) ||
                  journey.title}
              </div>
              {journey.activeMilestone &&
                journey.activeMilestone.subTotal > 0 && (
                  <div
                    style={{
                      fontSize: 10.5,
                      color: "rgba(255,255,255,0.45)",
                      fontFamily: "ui-monospace, monospace",
                    }}
                  >
                    Sub-journey: {journey.activeMilestone.subDone}/
                    {journey.activeMilestone.subTotal} reached
                  </div>
                )}
              <div
                style={{
                  height: 2.5,
                  width: "100%",
                  background: "rgba(255,255,255,0.08)",
                  borderRadius: 999,
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    height: "100%",
                    width: `${journey.percentage}%`,
                    background: "linear-gradient(90deg, #34d399, #38bdf8)",
                  }}
                />
              </div>
            </div>
          )}

          {study && (
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                fontSize: 11,
                color: "rgba(255,255,255,0.6)",
                marginTop: journey ? 4 : 0,
              }}
            >
              <span
                style={{
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  maxWidth: 245,
                }}
              >
                flo · {study.activeSubtopic || study.title}
              </span>
              <span
                style={{
                  fontFamily: "ui-monospace, monospace",
                  color: "#7dd3fc",
                  fontWeight: 600,
                }}
              >
                {study.percentage}%
              </span>
            </div>
          )}
        </Section>
      )}

      {/* 5. LIVE CANVAS GRADES STRIP */}
      {grades.length > 0 && (
        <Section>
          <SectionLabel>
            <span>Canvas Grades</span>
            <span>{grades.length} courses</span>
          </SectionLabel>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
            {grades.slice(0, 6).map((g) => (
              <span
                key={g.courseCode}
                style={{
                  fontSize: 10.5,
                  fontFamily: "ui-monospace, monospace",
                  padding: "3px 7px",
                  borderRadius: 8,
                  background: "rgba(255,255,255,0.04)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  color: "#e4e4e7",
                }}
              >
                {g.courseCode.slice(0, 10)}{" "}
                <strong style={{ color: "#7dd3fc" }}>
                  {Number(g.score).toFixed(1)}%
                </strong>
              </span>
            ))}
          </div>
        </Section>
      )}
    </Shell>
  );
};

export const render = ({ output, error }) => {
  if (error) {
    return (
      <KiteDesktopSuite
        data={{ error: "Could not reach Kite server. Check KITE_URL in config.js." }}
      />
    );
  }
  let parsed = null;
  try {
    parsed = output ? JSON.parse(output) : null;
  } catch (e) {
    parsed = { error: "Waiting for Kite API response..." };
  }
  return <KiteDesktopSuite data={parsed} />;
};
