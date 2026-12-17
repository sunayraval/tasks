// Widgets for Gemini — Interactive Studio & Localized Block Renderer (v4.0)
// Renders full due-date countdowns, live Canvas sync & due assignments, full task &
// subtask property controls, sub-journeys, ProWrite, Flo flashcards, and everyday widgets.

(() => {
  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v == null || v === false) continue;
        if (k === "className") {
          node.className = String(v);
        } else if (k === "style" && typeof v === "object") {
          Object.assign(node.style, v);
        } else if (k.startsWith("on") && typeof v === "function") {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else if (v === true) {
          node.setAttribute(k, "");
        } else {
          node.setAttribute(k, String(v));
        }
      }
    }
    for (const child of children) {
      if (child == null || child === false) continue;
      if (Array.isArray(child)) {
        for (const nested of child) {
          if (nested == null || nested === false) continue;
          node.appendChild(
            nested instanceof Node
              ? nested
              : document.createTextNode(String(nested))
          );
        }
      } else {
        node.appendChild(
          child instanceof Node ? child : document.createTextNode(String(child))
        );
      }
    }
    return node;
  }

  function playChime() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      [523.25, 659.25, 783.99].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.001, ctx.currentTime + i * 0.16);
        gain.gain.exponentialRampToValueAtTime(
          0.14,
          ctx.currentTime + i * 0.16 + 0.04
        );
        gain.gain.exponentialRampToValueAtTime(
          0.0001,
          ctx.currentTime + i * 0.16 + 0.65
        );
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.16);
        osc.stop(ctx.currentTime + i * 0.16 + 0.7);
      });
    } catch {
      // ignore audio restrictions
    }
  }

  function fmtClock(sec) {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    return h > 0
      ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`
      : `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  const MONTHS_SHORT = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  function diffDaysYmd(targetYmd, todayYmd) {
    if (!targetYmd || !todayYmd) return null;
    const t = new Date(`${targetYmd.slice(0, 10)}T00:00:00`);
    const b = new Date(`${todayYmd.slice(0, 10)}T00:00:00`);
    if (Number.isNaN(t.getTime()) || Number.isNaN(b.getTime())) return null;
    return Math.round((t.getTime() - b.getTime()) / 86400000);
  }

  function formatShortCal(ymd) {
    if (!ymd || ymd.length < 10) return ymd || "";
    const d = new Date(`${ymd.slice(0, 10)}T00:00:00`);
    if (Number.isNaN(d.getTime())) return ymd;
    return `${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}`;
  }

  function formatDueBadge(dueYmd, todayYmd, isDone = false) {
    if (!dueYmd) return null;
    const clean = String(dueYmd).slice(0, 10);
    const shortCal = formatShortCal(clean);
    const diff = diffDaysYmd(clean, todayYmd);
    if (isDone) {
      return el("span", { className: "badge badge-muted" }, `Due ${shortCal}`);
    }
    if (diff === null) {
      return el("span", { className: "badge badge-muted" }, `Due ${clean}`);
    }
    if (diff < 0) {
      const daysOver = Math.abs(diff);
      return el(
        "span",
        {
          className: "badge badge-urgent",
          title: `Due ${clean} (${daysOver} day${daysOver === 1 ? "" : "s"} overdue)`,
        },
        `${daysOver}d overdue · ${shortCal}`
      );
    }
    if (diff === 0) {
      return el(
        "span",
        { className: "badge badge-due-today", title: `Due today (${clean})` },
        `Due Today · ${shortCal}`
      );
    }
    if (diff === 1) {
      return el(
        "span",
        { className: "badge badge-high", title: `Due tomorrow (${clean})` },
        `Due Tomorrow · ${shortCal}`
      );
    }
    if (diff <= 6) {
      const d = new Date(`${clean}T00:00:00`);
      const wd = WEEKDAYS_SHORT[d.getDay()] || "";
      return el(
        "span",
        { className: "badge badge-accent", title: `Due ${clean}` },
        `Due ${wd} · in ${diff}d`
      );
    }
    return el(
      "span",
      { className: "badge badge-muted", title: `Due ${clean}` },
      `Due ${shortCal} · ${diff}d`
    );
  }

  function formatEstMins(mins) {
    const n = Number(mins || 0);
    if (!n || n <= 0) return null;
    if (n < 60) return `~${n}m`;
    const h = Math.floor(n / 60);
    const rem = n % 60;
    return rem > 0 ? `~${h}h ${rem}m` : `~${h}h`;
  }

  function formatRelativeSync(isoStr) {
    if (!isoStr) return "Never synced";
    const ms = new Date(isoStr).getTime();
    if (Number.isNaN(ms)) return "Synced";
    const mins = Math.max(0, Math.round((Date.now() - ms) / 60000));
    if (mins < 1) return "Synced just now";
    if (mins < 60) return `Synced ${mins}m ago`;
    const hrs = Math.round(mins / 60);
    if (hrs < 24) return `Synced ${hrs}h ago`;
    return `Synced ${Math.round(hrs / 24)}d ago`;
  }

  // --- STANDALONE EVERYDAY INTERACTIVE WIDGETS ---
  const STANDALONE_WIDGETS = new Set([
    "timer",
    "stopwatch",
    "checklist",
    "counter",
    "unit",
    "quiz",
    "breathe",
    "decision",
  ]);

  function renderStandaloneWidget(container, block, qs) {
    if (block === "timer") {
      const label = qs.get("label") || qs.get("title") || "Countdown Timer";
      const mins = Number(qs.get("minutes") || qs.get("mins") || 0);
      const secs = Number(qs.get("seconds") || qs.get("secs") || 0);
      let total = Math.max(5, Math.round(mins * 60 + secs) || 300);
      let rem = total;
      let running = false;
      let finished = false;
      let timerId = null;

      const clock = el("div", { className: "big-clock" }, fmtClock(rem));
      const badge = el("span", { className: "badge" }, "Ready");
      const fill = el("div", {
        className: "progress-fill",
        style: { width: "0%" },
      });
      const startBtn = el(
        "button",
        { type: "button", className: "btn-primary btn-sm" },
        "Start"
      );

      const syncUi = () => {
        clock.textContent = fmtClock(rem);
        const pct =
          total > 0 ? Math.min(100, Math.round(((total - rem) / total) * 100)) : 0;
        fill.style.width = `${pct}%`;
        startBtn.textContent = running ? "Pause" : finished ? "Restart" : "Start";
        badge.textContent = finished ? "Done!" : running ? "Running" : "Paused";
        badge.className = finished || running ? "badge badge-accent" : "badge";
      };
      const stop = () => {
        running = false;
        if (timerId) {
          clearInterval(timerId);
          timerId = null;
        }
      };
      startBtn.addEventListener("click", () => {
        if (running) {
          stop();
          syncUi();
          return;
        }
        if (finished || rem <= 0) {
          rem = total;
          finished = false;
        }
        running = true;
        syncUi();
        timerId = setInterval(() => {
          rem -= 1;
          if (rem <= 0) {
            rem = 0;
            finished = true;
            stop();
            playChime();
          }
          syncUi();
        }, 1000);
      });
      const addSec = (delta) => {
        total = Math.max(10, total + delta);
        rem = Math.max(0, rem + delta);
        finished = false;
        syncUi();
      };

      container.appendChild(
        el(
          "div",
          { className: "card" },
          el(
            "div",
            { className: "card-head" },
            el("span", { className: "card-title" }, `⏱ ${label}`),
            badge
          ),
          el(
            "div",
            { className: "toolbar-row" },
            clock,
            el(
              "div",
              { className: "btn-cluster" },
              startBtn,
              el(
                "button",
                {
                  type: "button",
                  className: "btn-ghost btn-xs",
                  onClick: () => addSec(60),
                },
                "+1m"
              ),
              el(
                "button",
                {
                  type: "button",
                  className: "btn-ghost btn-xs",
                  onClick: () => addSec(300),
                },
                "+5m"
              ),
              el(
                "button",
                {
                  type: "button",
                  className: "btn-ghost btn-xs",
                  onClick: () => {
                    stop();
                    rem = total;
                    finished = false;
                    syncUi();
                  },
                },
                "Reset"
              )
            )
          ),
          el("div", { className: "progress-track" }, fill)
        )
      );
      return true;
    }

    if (block === "stopwatch") {
      const label = qs.get("label") || qs.get("title") || "Stopwatch";
      let elapsed = 0;
      let running = false;
      let lastTs = 0;
      let timerId = null;
      const laps = [];
      const fmtMs = (ms) => {
        const cs = Math.floor(ms / 10);
        const c = cs % 100;
        const totS = Math.floor(cs / 100);
        const m = Math.floor(totS / 60);
        const s = totS % 60;
        return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(c).padStart(2, "0")}`;
      };
      const clock = el("div", { className: "big-clock" }, "00:00.00");
      const btn = el(
        "button",
        { type: "button", className: "btn-primary btn-sm" },
        "Start"
      );
      const lapList = el("div", { className: "row-list" });
      const renderLaps = () => {
        lapList.replaceChildren();
        laps.slice(0, 6).forEach((val, idx) => {
          lapList.appendChild(
            el(
              "div",
              { className: "list-row" },
              el("span", { className: "badge badge-muted" }, `Lap ${laps.length - idx}`),
              el("span", { className: "mono-time" }, fmtMs(val))
            )
          );
        });
      };
      btn.addEventListener("click", () => {
        if (running) {
          running = false;
          if (timerId) clearInterval(timerId);
          btn.textContent = "Resume";
        } else {
          running = true;
          lastTs = performance.now();
          btn.textContent = "Pause";
          timerId = setInterval(() => {
            const now = performance.now();
            elapsed += now - lastTs;
            lastTs = now;
            clock.textContent = fmtMs(elapsed);
          }, 45);
        }
      });
      container.appendChild(
        el(
          "div",
          { className: "card" },
          el("div", { className: "card-head" }, el("span", { className: "card-title" }, `⏱ ${label}`)),
          el(
            "div",
            { className: "toolbar-row" },
            clock,
            el(
              "div",
              { className: "btn-cluster" },
              btn,
              el(
                "button",
                {
                  type: "button",
                  className: "btn-ghost btn-xs",
                  onClick: () => {
                    if (elapsed > 0) {
                      laps.unshift(elapsed);
                      renderLaps();
                    }
                  },
                },
                "Lap"
              ),
              el(
                "button",
                {
                  type: "button",
                  className: "btn-ghost btn-xs",
                  onClick: () => {
                    running = false;
                    if (timerId) clearInterval(timerId);
                    elapsed = 0;
                    laps.length = 0;
                    clock.textContent = "00:00.00";
                    btn.textContent = "Start";
                    renderLaps();
                  },
                },
                "Reset"
              )
            )
          ),
          lapList
        )
      );
      return true;
    }

    if (block === "checklist") {
      const title = qs.get("title") || qs.get("label") || "Interactive Checklist";
      const items = (qs.get("items") || "")
        .split(/[;,\n]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((text) => ({ text, done: false }));
      const badge = el("span", { className: "badge" }, "");
      const fill = el("div", { className: "progress-fill", style: { width: "0%" } });
      const list = el("div", { className: "row-list" });
      const input = el("input", {
        type: "text",
        className: "input-flex",
        placeholder: "Add item…",
      });
      const paint = () => {
        const doneCount = items.filter((i) => i.done).length;
        const pct = items.length > 0 ? Math.round((doneCount / items.length) * 100) : 0;
        badge.textContent = `${doneCount}/${items.length} done`;
        fill.style.width = `${pct}%`;
        list.replaceChildren();
        items.forEach((it) => {
          list.appendChild(
            el(
              "div",
              { className: it.done ? "list-row row-done" : "list-row" },
              el("button", {
                type: "button",
                className: it.done ? "check-circle checked" : "check-circle",
                onClick: () => {
                  it.done = !it.done;
                  paint();
                },
              }),
              el("span", { className: "row-title" }, it.text)
            )
          );
        });
      };
      paint();
      container.appendChild(
        el(
          "div",
          { className: "card" },
          el("div", { className: "card-head" }, el("span", { className: "card-title" }, title), badge),
          el("div", { className: "progress-track" }, fill),
          list,
          el(
            "form",
            {
              className: "inline-form",
              onSubmit: (ev) => {
                ev.preventDefault();
                const v = input.value.trim();
                if (v) {
                  items.push({ text: v, done: false });
                  input.value = "";
                  paint();
                }
              },
            },
            input,
            el("button", { type: "submit", className: "btn-ghost btn-xs" }, "+ Add")
          )
        )
      );
      return true;
    }

    if (block === "counter") {
      const label = qs.get("label") || qs.get("title") || "Counter";
      const target = Number(qs.get("target") || 0);
      const step = Math.max(1, Number(qs.get("step") || 1));
      let val = Number(qs.get("value") || 0);
      const clock = el("div", { className: "big-clock" }, String(val));
      const fill = el("div", { className: "progress-fill", style: { width: "0%" } });
      const badge = el(
        "span",
        { className: "badge" },
        target > 0 ? `Target: ${target}` : `Step: ${step}`
      );
      const paint = () => {
        clock.textContent = String(val);
        if (target > 0) {
          const pct = Math.min(100, Math.max(0, Math.round((val / target) * 100)));
          fill.style.width = `${pct}%`;
          badge.textContent = `${val}/${target} (${pct}%)`;
        }
      };
      paint();
      container.appendChild(
        el(
          "div",
          { className: "card" },
          el("div", { className: "card-head" }, el("span", { className: "card-title" }, label), badge),
          el(
            "div",
            { className: "toolbar-row" },
            clock,
            el(
              "div",
              { className: "btn-cluster" },
              el(
                "button",
                {
                  type: "button",
                  className: "btn-ghost btn-sm",
                  onClick: () => {
                    val = Math.max(0, val - step);
                    paint();
                  },
                },
                `-${step}`
              ),
              el(
                "button",
                {
                  type: "button",
                  className: "btn-primary btn-sm",
                  onClick: () => {
                    val += step;
                    paint();
                  },
                },
                `+${step}`
              ),
              el(
                "button",
                {
                  type: "button",
                  className: "btn-ghost btn-xs",
                  onClick: () => {
                    val = 0;
                    paint();
                  },
                },
                "Reset"
              )
            )
          ),
          target > 0 ? el("div", { className: "progress-track" }, fill) : null
        )
      );
      return true;
    }

    if (block === "unit") {
      const units = {
        cups: { label: "Cups", group: "cooking", toBase: (x) => x * 236.588, fromBase: (x) => x / 236.588 },
        ml: { label: "mL", group: "cooking", toBase: (x) => x, fromBase: (x) => x },
        tbsp: { label: "Tbsp", group: "cooking", toBase: (x) => x * 14.7868, fromBase: (x) => x / 14.7868 },
        tsp: { label: "Tsp", group: "cooking", toBase: (x) => x * 4.92892, fromBase: (x) => x / 4.92892 },
        floz: { label: "fl oz", group: "cooking", toBase: (x) => x * 29.5735, fromBase: (x) => x / 29.5735 },
        f: { label: "°F", group: "temp", toBase: (x) => ((x - 32) * 5) / 9, fromBase: (x) => (x * 9) / 5 + 32 },
        c: { label: "°C", group: "temp", toBase: (x) => x, fromBase: (x) => x },
        lb: { label: "lb", group: "weight", toBase: (x) => x * 453.592, fromBase: (x) => x / 453.592 },
        kg: { label: "kg", group: "weight", toBase: (x) => x * 1000, fromBase: (x) => x / 1000 },
        g: { label: "g", group: "weight", toBase: (x) => x, fromBase: (x) => x },
        oz: { label: "oz", group: "weight", toBase: (x) => x * 28.3495, fromBase: (x) => x / 28.3495 },
        mi: { label: "mi", group: "length", toBase: (x) => x * 1609.34, fromBase: (x) => x / 1609.34 },
        km: { label: "km", group: "length", toBase: (x) => x * 1000, fromBase: (x) => x / 1000 },
        ft: { label: "ft", group: "length", toBase: (x) => x * 0.3048, fromBase: (x) => x / 0.3048 },
        m: { label: "m", group: "length", toBase: (x) => x, fromBase: (x) => x },
      };
      let fromKey = (qs.get("from") || "cups").toLowerCase();
      if (!units[fromKey]) fromKey = "cups";
      const grp = units[fromKey].group;
      const sameGrp = Object.keys(units).filter((k) => units[k].group === grp);
      let toKey = (qs.get("to") || sameGrp.find((k) => k !== fromKey) || "ml").toLowerCase();
      if (!units[toKey] || units[toKey].group !== grp) toKey = sameGrp[1] || sameGrp[0];

      const numIn = el("input", {
        type: "number",
        step: "any",
        className: "input-compact",
        value: qs.get("value") || "1",
        style: { width: "92px" },
      });
      const selFrom = el(
        "select",
        { className: "input-compact" },
        ...sameGrp.map((k) => el("option", { value: k, selected: k === fromKey }, units[k].label))
      );
      const selTo = el(
        "select",
        { className: "input-compact" },
        ...sameGrp.map((k) => el("option", { value: k, selected: k === toKey }, units[k].label))
      );
      const out = el("span", { className: "whatif-result text-accent" }, "");
      const calc = () => {
        const v = Number(numIn.value);
        const u1 = units[selFrom.value];
        const u2 = units[selTo.value];
        if (Number.isNaN(v) || !u1 || !u2) {
          out.textContent = "—";
          return;
        }
        out.textContent = `${Number(u2.fromBase(u1.toBase(v)).toFixed(2))} ${u2.label}`;
      };
      numIn.addEventListener("input", calc);
      selFrom.addEventListener("change", calc);
      selTo.addEventListener("change", calc);
      calc();
      container.appendChild(
        el(
          "div",
          { className: "card" },
          el("div", { className: "card-head" }, el("span", { className: "card-title" }, `⚖ Live Converter · ${grp}`)),
          el("div", { className: "inline-form" }, numIn, selFrom, el("span", { className: "mono-time" }, "→"), selTo, out)
        )
      );
      return true;
    }

    if (block === "quiz") {
      const q = qs.get("q") || qs.get("question") || "Quick Check";
      const opts = (qs.get("options") || "Option A;Option B;Option C")
        .split(";")
        .map((s) => s.trim())
        .filter(Boolean);
      const ans = (qs.get("answer") || opts[0] || "").trim();
      const exp = qs.get("exp") || qs.get("explanation") || "";
      let picked = null;
      const list = el("div", { className: "row-list" });
      const feedback = el("div", { className: "timeline-notes" }, "");
      const paint = () => {
        list.replaceChildren();
        opts.forEach((opt) => {
          const isPicked = picked === opt;
          const isRight = opt.toLowerCase() === ans.toLowerCase();
          let cls = "";
          if (picked) {
            if (isRight) cls = " quiz-opt-ok";
            else if (isPicked) cls = " quiz-opt-err";
          }
          list.appendChild(
            el(
              "button",
              {
                type: "button",
                className: `quiz-opt${cls}`,
                onClick: () => {
                  picked = opt;
                  feedback.textContent = isRight
                    ? `✓ Correct! ${exp}`
                    : `✗ Answer: ${ans}${exp ? ` — ${exp}` : ""}`;
                  feedback.className = isRight
                    ? "whatif-result text-ok"
                    : "whatif-result text-err";
                  paint();
                },
              },
              opt
            )
          );
        });
      };
      paint();
      container.appendChild(
        el(
          "div",
          { className: "card" },
          el("div", { className: "card-head" }, el("span", { className: "card-title" }, "⚡ Quick Quiz")),
          el("div", { className: "flashcard-q" }, q),
          list,
          feedback
        )
      );
      return true;
    }

    if (block === "breathe") {
      const secs = Math.min(8, Math.max(3, Number(qs.get("seconds") || 4)));
      const phases = ["Inhale", "Hold", "Exhale", "Hold"];
      let active = false;
      let pIdx = 0;
      let rem = secs;
      let timerId = null;
      const orb = el("div", { className: "breathe-orb" }, "Ready");
      const btn = el("button", { type: "button", className: "btn-primary btn-sm" }, "Start Breathing");
      const paint = () => {
        const ph = phases[pIdx];
        orb.textContent = active ? `${ph} · ${rem}s` : "Ready";
        orb.className =
          active && (ph === "Inhale" || (ph === "Hold" && pIdx === 1))
            ? "breathe-orb breathe-expand"
            : "breathe-orb";
      };
      btn.addEventListener("click", () => {
        if (active) {
          active = false;
          if (timerId) clearInterval(timerId);
          btn.textContent = "Start Breathing";
          paint();
          return;
        }
        active = true;
        pIdx = 0;
        rem = secs;
        btn.textContent = "Stop";
        paint();
        timerId = setInterval(() => {
          rem -= 1;
          if (rem <= 0) {
            pIdx = (pIdx + 1) % phases.length;
            rem = secs;
          }
          paint();
        }, 1000);
      });
      container.appendChild(
        el(
          "div",
          { className: "card breathe-card" },
          el("div", { className: "card-head" }, el("span", { className: "card-title" }, `Box Breathing (${secs}-${secs}-${secs}-${secs})`), btn),
          el("div", { className: "breathe-stage" }, orb)
        )
      );
      return true;
    }

    if (block === "decision") {
      const title = qs.get("title") || "Decision Scorer";
      const optA = qs.get("a") || "Option A";
      const optB = qs.get("b") || "Option B";
      const criteria = ["Impact", "Effort (easier = higher)", "Long-term Value"];
      const scoresA = [7, 6, 8];
      const scoresB = [6, 8, 7];
      const verdict = el("div", { className: "whatif-result text-accent" }, "");
      const rows = el("div", { className: "row-list" });
      const update = () => {
        const sumA = scoresA.reduce((a, b) => a + b, 0);
        const sumB = scoresB.reduce((a, b) => a + b, 0);
        verdict.textContent =
          sumA === sumB
            ? `Tie (${sumA} – ${sumB})`
            : sumA > sumB
              ? `${optA} leads (${sumA} vs ${sumB})`
              : `${optB} leads (${sumB} vs ${sumA})`;
      };
      criteria.forEach((crit, i) => {
        const lblA = el("span", { className: "mono-time" }, String(scoresA[i]));
        const lblB = el("span", { className: "mono-time" }, String(scoresB[i]));
        rows.appendChild(
          el(
            "div",
            { className: "whatif-box" },
            el("div", { className: "whatif-header" }, crit),
            el(
              "div",
              { className: "slider-row" },
              el("span", { className: "slider-label" }, optA),
              el("input", {
                type: "range",
                min: 1,
                max: 10,
                value: scoresA[i],
                onInput: (ev) => {
                  scoresA[i] = Number(ev.target.value);
                  lblA.textContent = String(scoresA[i]);
                  update();
                },
              }),
              lblA
            ),
            el(
              "div",
              { className: "slider-row" },
              el("span", { className: "slider-label" }, optB),
              el("input", {
                type: "range",
                min: 1,
                max: 10,
                value: scoresB[i],
                onInput: (ev) => {
                  scoresB[i] = Number(ev.target.value);
                  lblB.textContent = String(scoresB[i]);
                  update();
                },
              }),
              lblB
            )
          )
        );
      });
      update();
      container.appendChild(
        el(
          "div",
          { className: "card" },
          el("div", { className: "card-head" }, el("span", { className: "card-title" }, `⚖ ${title}`), verdict),
          rows
        )
      );
      return true;
    }

    return false;
  }

  // --- KITE STUDIO & LOCALIZED KITE BLOCKS ---
  const state = {
    activeTab: "overview",
    snapshot: null,
    busyLabel: null,
    toast: null,
    taskFilter: "open",
    taskSearch: "",
    expandedTaskIds: new Set(),
    expandedDocIds: new Set(),
    expandedMilestoneIds: new Set(),
    whatIfCourseIdx: 0,
    whatIfTarget: 90,
    whatIfWeight: 20,
    mistakeIdx: 0,
    mistakeFlipped: false,
    flightDraftMins: 45,
    flightDraftObj: "Deep Work Sprint",
    canSendMessage: true,
    canCallTools: true,
  };

  const qs = new URLSearchParams(window.location.search);
  const tabParam = qs.get("tab");
  const rawBlock = (qs.get("block") || "").toLowerCase();
  const blockParam = rawBlock === "due" ? "tasks" : rawBlock;
  const filterParam = (
    rawBlock === "due" ? "due_soon" : qs.get("filter") || ""
  ).toLowerCase();
  const courseParam = (qs.get("course") || "").toLowerCase();
  const frameId = qs.get("frameId") || "";

  const BLOCK_TO_TAB = {
    flight: "overview",
    stats: "overview",
    overview: "overview",
    my_day: "my_day",
    tasks: "tasks",
    canvas: "academics",
    grades: "academics",
    exams: "academics",
    academics: "academics",
    flashcards: "flo",
    flo: "flo",
    prowrite: "prowrite",
    journey: "prowrite",
  };

  function isValidTab(t) {
    return (
      t === "overview" ||
      t === "my_day" ||
      t === "tasks" ||
      t === "academics" ||
      t === "flo" ||
      t === "prowrite"
    );
  }

  const bridge = {
    async callServerTool({ name, arguments: args }) {
      const resp = await chrome.runtime.sendMessage({
        type: "KITE_MCP_CALL",
        toolName: name,
        args,
      });
      return resp?.ok
        ? resp.result
        : {
            isError: true,
            content: [
              { type: "text", text: resp?.error || "Kite MCP call failed" },
            ],
          };
    },
    async sendMessage({ content }) {
      const text = content?.[0]?.text || "";
      if (text) {
        window.parent.postMessage({ type: "KITE_GEMINI_PROMPT", text }, "*");
      }
    },
  };

  let toastTimer = null;
  function showToast(text, ok = true) {
    state.toast = { text, ok };
    renderStatus();
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      state.toast = null;
      renderStatus();
    }, 2600);
  }

  function extractStructured(sc) {
    if (!sc || typeof sc !== "object") return null;
    if (sc.workspace && typeof sc.workspace === "object") {
      return {
        view: isValidTab(sc.view) ? sc.view : undefined,
        workspace: sc.workspace,
      };
    }
    return null;
  }

  async function callTool(name, args, busyText = "Syncing…") {
    if (!state.canCallTools) {
      showToast("Interactive tool calls unavailable", false);
      return;
    }
    state.busyLabel = busyText;
    renderStatus();
    try {
      const res = await bridge.callServerTool({ name, arguments: args });
      let parsed = extractStructured(res?.structuredContent);
      if (!parsed && Array.isArray(res?.content)) {
        const txt = res.content.find(
          (c) => c.type === "text" && typeof c.text === "string"
        );
        if (txt) {
          try {
            parsed = extractStructured(JSON.parse(txt.text));
          } catch {
            // plain text payload
          }
        }
      }
      if (res?.isError) {
        const msg =
          res?.content?.[0]?.text ||
          "Action blocked (enable MCP Write Tools in Kite Settings)";
        showToast(msg.slice(0, 100), false);
      } else if (parsed?.workspace) {
        state.snapshot = parsed.workspace;
        renderAll();
        showToast("Synced with Kite", true);
      } else {
        const refresh = await bridge.callServerTool({
          name: "open_kite_studio",
          arguments: { tab: state.activeTab },
        });
        const snap = extractStructured(refresh?.structuredContent);
        if (snap?.workspace) {
          state.snapshot = snap.workspace;
          renderAll();
        }
        showToast("Updated Kite", true);
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message.slice(0, 85) : "MCP tool call failed",
        false
      );
    } finally {
      state.busyLabel = null;
      renderStatus();
    }
  }

  async function sendChatPrompt(prompt) {
    if (!state.canSendMessage) return;
    try {
      await bridge.sendMessage({
        role: "user",
        content: [{ type: "text", text: prompt }],
      });
      showToast("Sent to chat", true);
    } catch {
      showToast("Could not message conversation", false);
    }
  }

  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll('[role="tab"]').forEach((btn) => {
      const sel = btn.dataset.tab === tab;
      btn.setAttribute("aria-selected", sel ? "true" : "false");
      if (sel) btn.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
    document.querySelectorAll('[role="tabpanel"]').forEach((panel) => {
      if (panel.dataset.panel === tab) panel.removeAttribute("hidden");
      else panel.setAttribute("hidden", "");
    });
    renderActivePanel();
  }

  function fmtMMSS(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  function calcFlight(flight) {
    if (!flight || flight.phase === "landed" || flight.totalSeconds <= 0) {
      return { active: false, remSec: 0, pct: 0 };
    }
    const remMs = flight.isPaused
      ? Math.max(0, flight.pausedRemainingMs)
      : Math.max(0, flight.deadlineMs - Date.now());
    const remSec = Math.ceil(remMs / 1000);
    if (remSec <= 0 && !flight.isPaused) {
      return { active: false, remSec: 0, pct: 100 };
    }
    const elapsed = Math.max(0, flight.totalSeconds - remSec);
    const pct = Math.min(
      100,
      Math.max(2, Math.round((elapsed / flight.totalSeconds) * 100))
    );
    return { active: true, remSec, pct };
  }

  function renderStatus() {
    const slot = document.getElementById("status-slot");
    if (!slot) return;
    slot.replaceChildren();
    if (state.busyLabel) {
      slot.appendChild(
        el(
          "span",
          { className: "pill pill-accent" },
          el("span", { className: "dot dot-pulse" }),
          state.busyLabel
        )
      );
      return;
    }
    if (state.toast) {
      slot.appendChild(
        el(
          "span",
          { className: state.toast.ok ? "pill pill-ok" : "pill pill-err" },
          state.toast.text
        )
      );
      return;
    }
    const snap = state.snapshot;
    if (snap) {
      slot.appendChild(
        el(
          "span",
          { className: "pill" },
          el("span", {
            className: snap.allowWrites ? "dot dot-ok" : "dot dot-warn",
          }),
          snap.allowWrites ? "Full Handshake" : "Read-Only"
        )
      );
    }
  }

  function renderFlightBar() {
    const slot = document.getElementById("flight-slot");
    if (!slot) return;
    slot.replaceChildren();
    const snap = state.snapshot;
    if (!snap) return;
    const fl = snap.activeFlight;
    const m = calcFlight(fl);
    if (fl && m.active) {
      slot.appendChild(
        el(
          "div",
          { className: "flight-bar flight-active" },
          el(
            "div",
            { className: "flight-top" },
            el(
              "div",
              { className: "flight-clock-group" },
              el(
                "span",
                { className: "flight-clock", id: "live-flight-clock" },
                fmtMMSS(m.remSec)
              ),
              el(
                "span",
                { className: "flight-obj" },
                fl.isPaused ? `PAUSED · ${fl.objective}` : fl.objective
              )
            ),
            el(
              "div",
              { className: "flight-actions" },
              el(
                "button",
                {
                  type: "button",
                  className: "btn-ghost btn-xs",
                  onClick: () =>
                    callTool(
                      "control_focus_flight",
                      { action: fl.isPaused ? "resume" : "pause" },
                      fl.isPaused ? "Resuming flight…" : "Pausing flight…"
                    ),
                },
                fl.isPaused ? "Resume" : "Pause"
              ),
              el(
                "button",
                {
                  type: "button",
                  className: "btn-ghost btn-xs",
                  onClick: () =>
                    callTool(
                      "control_focus_flight",
                      { action: "extend", extraMinutes: 15 },
                      "Extending +15m…"
                    ),
                },
                "+15m"
              ),
              el(
                "button",
                {
                  type: "button",
                  className: "btn-ghost btn-xs btn-danger-text",
                  onClick: () =>
                    callTool(
                      "control_focus_flight",
                      { action: "land" },
                      "Landing flight…"
                    ),
                },
                "Land"
              )
            )
          ),
          el(
            "div",
            { className: "flight-route" },
            el("span", { className: "airport-code" }, fl.originCode || "JFK"),
            el(
              "div",
              { className: "route-track" },
              el("div", {
                className: "route-fill",
                id: "live-flight-fill",
                style: { width: `${m.pct}%` },
              }),
              el("div", { className: "route-dashes" }),
              el(
                "div",
                {
                  className: "plane-marker",
                  id: "live-flight-plane",
                  style: { left: `${m.pct}%` },
                },
                "✈"
              )
            ),
            el("span", { className: "airport-code" }, fl.destCode || "LHR"),
            el(
              "span",
              { className: "flight-pct", id: "live-flight-pct" },
              `${m.pct}%`
            )
          )
        )
      );
    } else if (snap.allowWrites) {
      const objIn = el("input", {
        type: "text",
        className: "input-compact",
        value: state.flightDraftObj,
        placeholder: "Focus objective…",
        onInput: (ev) => {
          state.flightDraftObj = ev.target.value;
        },
      });
      const pills = el(
        "div",
        { className: "dur-pills" },
        ...[25, 45, 60, 90].map((mins) =>
          el(
            "button",
            {
              type: "button",
              className:
                state.flightDraftMins === mins
                  ? "dur-pill dur-pill-active"
                  : "dur-pill",
              onClick: () => {
                state.flightDraftMins = mins;
                renderFlightBar();
              },
            },
            `${mins}m`
          )
        )
      );
      slot.appendChild(
        el(
          "div",
          { className: "flight-bar flight-idle" },
          el("span", { className: "flight-idle-label" }, "✈ Focus Flight"),
          pills,
          objIn,
          el(
            "button",
            {
              type: "button",
              className: "btn-primary btn-xs",
              onClick: () =>
                callTool(
                  "start_focus_flight",
                  {
                    durationMinutes: state.flightDraftMins,
                    objective: state.flightDraftObj.trim() || "Deep Focus",
                  },
                  "Launching Focus Flight…"
                ),
            },
            "Take Off"
          )
        )
      );
    }
  }

  function tickFlightClock() {
    const snap = state.snapshot;
    if (!snap?.activeFlight) return;
    const m = calcFlight(snap.activeFlight);
    if (!m.active) {
      renderFlightBar();
      return;
    }
    const c = document.getElementById("live-flight-clock");
    const f = document.getElementById("live-flight-fill");
    const p = document.getElementById("live-flight-plane");
    const pct = document.getElementById("live-flight-pct");
    if (c) c.textContent = fmtMMSS(m.remSec);
    if (f) f.style.width = `${m.pct}%`;
    if (p) p.style.left = `${m.pct}%`;
    if (pct) pct.textContent = `${m.pct}%`;
  }

  function priorityBadgeClass(prio) {
    const p = (prio || "").toLowerCase();
    return p === "urgent"
      ? "badge badge-urgent"
      : p === "high"
        ? "badge badge-high"
        : p === "low"
          ? "badge badge-muted"
          : "badge";
  }

  // 1. OVERVIEW PANEL
  function renderOverview(container, snap) {
    const st = snap.stats;
    const dueSub =
      st.overdueCount > 0
        ? `${st.overdueCount} overdue · ${st.dueTodayCount || 0} due today`
        : (st.dueTodayCount || 0) > 0
          ? `${st.dueTodayCount} due today · ${st.urgentCount} high/urgent`
          : `${st.urgentCount} high/urgent`;

    container.appendChild(
      el(
        "div",
        { className: "bento-metrics" },
        el(
          "button",
          {
            type: "button",
            className: "metric-card",
            onClick: () => switchTab("tasks"),
          },
          el("span", { className: "metric-label" }, "Open Tasks"),
          el("span", { className: "metric-value" }, st.openCount),
          el(
            "span",
            {
              className:
                st.overdueCount > 0 || (st.dueTodayCount || 0) > 0
                  ? "metric-sub text-warn"
                  : "metric-sub",
            },
            dueSub
          )
        ),
        el(
          "button",
          {
            type: "button",
            className: "metric-card",
            onClick: () => switchTab("my_day"),
          },
          el("span", { className: "metric-label" }, "My Day"),
          el(
            "span",
            { className: "metric-value" },
            snap.myDay.blocks.length > 0 ? `${st.myDayDonePct}%` : "Empty"
          ),
          el(
            "span",
            { className: "metric-sub" },
            `${snap.myDay.blocks.filter((b) => b.completed).length}/${snap.myDay.blocks.length} blocks done`
          )
        ),
        el(
          "button",
          {
            type: "button",
            className: "metric-card",
            onClick: () => switchTab("academics"),
          },
          el("span", { className: "metric-label" }, "Canvas Avg"),
          el(
            "span",
            { className: "metric-value" },
            st.gpaAvgPct !== null ? `${st.gpaAvgPct.toFixed(1)}%` : "—"
          ),
          el(
            "span",
            { className: "metric-sub" },
            snap.academics.exams[0]
              ? `Next: ${snap.academics.exams[0].title}`
              : `${snap.academics.courses.length} courses synced`
          )
        ),
        el(
          "button",
          {
            type: "button",
            className: "metric-card",
            onClick: () => switchTab("flo"),
          },
          el("span", { className: "metric-label" }, "Study & Vault"),
          el("span", { className: "metric-value" }, `${snap.flo.progressPct}%`),
          el(
            "span",
            {
              className:
                st.dueMistakesCount > 0
                  ? "metric-sub text-accent"
                  : "metric-sub",
            },
            `${st.dueMistakesCount} mistakes due`
          )
        )
      )
    );

    const openTop = snap.tasks
      .filter(
        (t) =>
          t.status.toLowerCase() !== "done" &&
          t.status.toLowerCase() !== "completed"
      )
      .slice(0, 6);

    const schedCard = el(
      "div",
      { className: "card" },
      el(
        "div",
        { className: "card-head" },
        el("span", { className: "card-title" }, "Today's Schedule"),
        snap.allowWrites
          ? el(
              "button",
              {
                type: "button",
                className: "btn-ghost btn-xs",
                onClick: () =>
                  callTool("auto_plan_my_day", {}, "Auto-planning My Day…"),
              },
              "✨ Auto-Plan"
            )
          : null
      ),
      snap.myDay.blocks.length === 0
        ? el(
            "div",
            { className: "empty-hint" },
            "No blocks scheduled today. Click Auto-Plan to time-block your due & urgent tasks around classes."
          )
        : el(
            "div",
            { className: "row-list" },
            ...snap.myDay.blocks.slice(0, 6).map((b) =>
              el(
                "div",
                { className: b.completed ? "list-row row-done" : "list-row" },
                el("button", {
                  type: "button",
                  className: b.completed
                    ? "check-circle checked"
                    : "check-circle",
                  onClick: () =>
                    callTool(
                      "schedule_my_day",
                      { action: "complete_block", blockId: b.id, title: b.title },
                      `Completing "${b.title}"…`
                    ),
                }),
                el(
                  "span",
                  { className: "mono-time" },
                  `${b.startTime}–${b.endTime}`
                ),
                el("span", { className: "row-title" }, b.title),
                b.dueDate
                  ? formatDueBadge(b.dueDate, snap.today, b.completed)
                  : null
              )
            )
          )
    );

    const prioCard = el(
      "div",
      { className: "card" },
      el(
        "div",
        { className: "card-head" },
        el("span", { className: "card-title" }, "Priority & Due Queue"),
        el(
          "button",
          {
            type: "button",
            className: "btn-ghost btn-xs",
            onClick: () => switchTab("tasks"),
          },
          "View All →"
        )
      ),
      openTop.length === 0
        ? el("div", { className: "empty-hint" }, "Inbox zero — all tasks complete!")
        : el(
            "div",
            { className: "row-list" },
            ...openTop.map((t) => {
              const est = formatEstMins(t.estimated_minutes);
              return el(
                "div",
                { className: "list-row" },
                el("button", {
                  type: "button",
                  className: "check-circle",
                  onClick: () =>
                    callTool(
                      "complete_task",
                      { taskId: t.id },
                      `Completing "${t.title}"…`
                    ),
                }),
                el("span", { className: "row-title" }, t.title),
                el(
                  "span",
                  { className: "row-meta-cluster" },
                  t.course
                    ? el("span", { className: "badge badge-accent" }, t.course)
                    : null,
                  est ? el("span", { className: "mono-time" }, est) : null,
                  t.due_date
                    ? formatDueBadge(t.due_date, snap.today, false)
                    : el("span", { className: "badge badge-muted" }, "No date"),
                  el("span", { className: priorityBadgeClass(t.priority) }, t.priority)
                )
              );
            })
          )
    );

    container.appendChild(el("div", { className: "split-grid" }, schedCard, prioCard));

    if (state.canSendMessage) {
      container.appendChild(
        el(
          "div",
          { className: "prompt-chips" },
          ...[
            {
              label: "Ask AI: Sync Canvas & Triage Due Dates",
              prompt:
                "Sync my Canvas LMS via Kite MCP, check all upcoming due dates across Canvas and Kite tasks, and tell me what to tackle first.",
            },
            {
              label: "Ask AI: Optimize My Afternoon",
              prompt:
                "Review my Kite My Day schedule, open tasks, due dates, and skills.md rules, and optimize the rest of my day.",
            },
            {
              label: "Ask AI: Update My Journey",
              prompt:
                "Inspect my active Kite Journey, milestones, and sub-journeys, and suggest next checkpoints.",
            },
          ].map((item) =>
            el(
              "button",
              {
                type: "button",
                className: "chip-btn",
                onClick: () => sendChatPrompt(item.prompt),
              },
              item.label
            )
          )
        )
      );
    }
  }

  // 2. MY DAY PANEL
  function renderMyDay(container, snap) {
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();

    if (snap.allowWrites) {
      container.appendChild(
        el(
          "div",
          { className: "toolbar-row" },
          el(
            "button",
            {
              type: "button",
              className: "btn-primary btn-sm",
              onClick: () =>
                callTool(
                  "auto_plan_my_day",
                  {},
                  "Building smart My Day schedule…"
                ),
            },
            "✨ Smart Auto-Plan Day"
          ),
          el(
            "div",
            { className: "btn-cluster" },
            el(
              "button",
              {
                type: "button",
                className: "btn-ghost btn-xs",
                onClick: () =>
                  callTool(
                    "schedule_my_day",
                    { action: "shift_blocks", shiftMinutes: -15 },
                    "Shifting -15m…"
                  ),
              },
              "-15m"
            ),
            el(
              "button",
              {
                type: "button",
                className: "btn-ghost btn-xs",
                onClick: () =>
                  callTool(
                    "schedule_my_day",
                    { action: "shift_blocks", shiftMinutes: 15 },
                    "Shifting +15m…"
                  ),
              },
              "+15m"
            ),
            el(
              "button",
              {
                type: "button",
                className: "btn-ghost btn-xs",
                onClick: () =>
                  callTool(
                    "schedule_my_day",
                    { action: "shift_blocks", shiftMinutes: 30 },
                    "Shifting +30m…"
                  ),
              },
              "+30m"
            )
          )
        )
      );

      const startIn = el("input", {
        type: "time",
        className: "input-compact",
        value: "15:00",
      });
      const endIn = el("input", {
        type: "time",
        className: "input-compact",
        value: "16:00",
      });
      const titleIn = el("input", {
        type: "text",
        className: "input-flex",
        placeholder: "Add focus block (e.g. Calc BC Practice)…",
      });
      container.appendChild(
        el(
          "form",
          {
            className: "inline-form",
            onSubmit: (ev) => {
              ev.preventDefault();
              const v = titleIn.value.trim();
              if (v) {
                callTool(
                  "schedule_my_day",
                  {
                    action: "add_block",
                    title: v,
                    startTime: startIn.value || "15:00",
                    endTime: endIn.value || "16:00",
                  },
                  `Scheduling "${v}"…`
                );
                titleIn.value = "";
              }
            },
          },
          startIn,
          endIn,
          titleIn,
          el("button", { type: "submit", className: "btn-ghost btn-sm" }, "+ Add")
        )
      );
    }

    if (snap.myDay.blocks.length === 0) {
      container.appendChild(
        el(
          "div",
          { className: "card empty-hint" },
          "Your My Day timeline is empty. Use Smart Auto-Plan above to schedule due & urgent tasks around your locked recurring classes."
        )
      );
      return;
    }

    const timeline = el("div", { className: "timeline" });
    for (const b of snap.myDay.blocks) {
      const [sh, sm] = (b.startTime || "09:00").split(":").map(Number);
      const [eh, em] = (b.endTime || "10:00").split(":").map(Number);
      const sMin = (sh || 0) * 60 + (sm || 0);
      const eMin = (eh || 0) * 60 + (em || 0);
      const isNow = !b.completed && nowMin >= sMin && nowMin < eMin;

      timeline.appendChild(
        el(
          "div",
          {
            className: `timeline-item${b.completed ? " row-done" : ""}${isNow ? " timeline-now" : ""}`,
          },
          el("button", {
            type: "button",
            className: b.completed ? "check-circle checked" : "check-circle",
            onClick: () =>
              callTool(
                "schedule_my_day",
                { action: "complete_block", blockId: b.id, title: b.title },
                `Updating "${b.title}"…`
              ),
          }),
          el(
            "div",
            { className: "timeline-body" },
            el(
              "div",
              { className: "timeline-top" },
              el(
                "span",
                { className: "mono-time" },
                `${b.startTime} – ${b.endTime}`
              ),
              isNow
                ? el("span", { className: "badge badge-accent" }, "NOW")
                : null,
              b.course
                ? el("span", { className: "badge badge-accent" }, b.course)
                : null,
              b.dueDate
                ? formatDueBadge(b.dueDate, snap.today, b.completed)
                : null,
              snap.allowWrites && !b.completed
                ? el(
                    "button",
                    {
                      type: "button",
                      className: "btn-link-xs",
                      onClick: () =>
                        callTool(
                          "start_focus_flight",
                          {
                            durationMinutes:
                              b.durationMinutes || Math.max(15, eMin - sMin),
                            objective: b.title,
                          },
                          `Starting flight: ${b.title}…`
                        ),
                    },
                    "✈ Fly"
                  )
                : null
            ),
            el("div", { className: "timeline-title" }, b.title),
            b.notes ? el("div", { className: "timeline-notes" }, b.notes) : null
          )
        )
      );
    }
    container.appendChild(timeline);
  }

  // 3. TASKS PANEL (Full due countdowns + subtask due dates + inline property editor)
  function renderTasks(container, snap) {
    const searchIn = el("input", {
      type: "search",
      className: "input-compact",
      placeholder: "Filter tasks…",
      value: state.taskSearch,
      onInput: (ev) => {
        state.taskSearch = ev.target.value;
        renderActivePanel();
      },
    });

    const filters = [
      { id: "open", label: `Open (${snap.stats.openCount})` },
      {
        id: "due_soon",
        label: `Due Soon (${snap.stats.dueSoonCount ?? snap.stats.overdueCount})`,
      },
      { id: "urgent", label: `High/Urgent (${snap.stats.urgentCount})` },
      { id: "canvas", label: "Canvas" },
      { id: "done", label: `Done (${snap.stats.completedCount})` },
    ];

    container.appendChild(
      el(
        "div",
        { className: "toolbar-row" },
        el(
          "div",
          { className: "btn-cluster" },
          ...filters.map((f) =>
            el(
              "button",
              {
                type: "button",
                className:
                  state.taskFilter === f.id
                    ? "chip-filter active"
                    : "chip-filter",
                onClick: () => {
                  state.taskFilter = f.id;
                  renderActivePanel();
                },
              },
              f.label
            )
          )
        ),
        searchIn,
        snap.allowWrites && snap.stats.overdueCount > 0
          ? el(
              "button",
              {
                type: "button",
                className: "btn-ghost btn-xs text-warn",
                onClick: () =>
                  callTool(
                    "batch_tasks",
                    { action: "reschedule_overdue_to_today" },
                    "Moving overdue tasks to today…"
                  ),
              },
              `Move ${snap.stats.overdueCount} Overdue → Today`
            )
          : null
      )
    );

    if (snap.allowWrites) {
      const titleIn = el("input", {
        type: "text",
        className: "input-flex",
        placeholder: "New task title…",
      });
      const prioSel = el(
        "select",
        { className: "input-compact" },
        ...["Medium", "High", "Urgent", "Low"].map((p) =>
          el("option", { value: p }, p)
        )
      );
      const dueIn = el("input", {
        type: "date",
        className: "input-compact",
        value: snap.today,
      });
      const estIn = el("input", {
        type: "number",
        className: "input-compact",
        value: "30",
        min: "5",
        step: "5",
        style: { width: "68px" },
        title: "Estimated minutes",
      });
      container.appendChild(
        el(
          "form",
          {
            className: "inline-form",
            onSubmit: (ev) => {
              ev.preventDefault();
              const v = titleIn.value.trim();
              if (v) {
                callTool(
                  "create_task",
                  {
                    title: v,
                    priority: prioSel.value,
                    dueDate: dueIn.value || undefined,
                    estimatedMinutes: Number(estIn.value) || 30,
                  },
                  `Creating "${v}"…`
                );
                titleIn.value = "";
              }
            },
          },
          titleIn,
          prioSel,
          dueIn,
          estIn,
          el("button", { type: "submit", className: "btn-primary btn-sm" }, "+ Task")
        )
      );
    }

    const q = state.taskSearch.trim().toLowerCase();
    const filtered = snap.tasks.filter((t) => {
      const isDone =
        t.status.toLowerCase() === "done" ||
        t.status.toLowerCase() === "completed";
      if (state.taskFilter === "open" && isDone) return false;
      if (state.taskFilter === "done" && !isDone) return false;
      if (state.taskFilter === "due_soon") {
        if (isDone || !t.due_date) return false;
        const diff = diffDaysYmd(t.due_date, snap.today);
        if (diff === null || diff > 3) return false;
      }
      if (
        state.taskFilter === "urgent" &&
        (isDone || (t.priority !== "Urgent" && t.priority !== "High"))
      ) {
        return false;
      }
      if (state.taskFilter === "canvas" && !t.course && !t.is_canvas) {
        return false;
      }
      if (
        q &&
        !t.title.toLowerCase().includes(q) &&
        !(t.course || "").toLowerCase().includes(q) &&
        !(t.notes || "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    const listCard = el("div", { className: "card row-list" });
    if (filtered.length === 0) {
      listCard.appendChild(
        el("div", { className: "empty-hint" }, "No matching tasks.")
      );
    } else {
      const sectionOptions =
        snap.schema?.sections?.length > 0
          ? snap.schema.sections
          : [
              { id: "today", label: "Today" },
              { id: "soon", label: "Soon" },
              { id: "this_week", label: "This Week" },
              { id: "upcoming", label: "Upcoming" },
            ];

      for (const t of filtered.slice(0, 50)) {
        const isDone =
          t.status.toLowerCase() === "done" ||
          t.status.toLowerCase() === "completed";
        const isExpanded = state.expandedTaskIds.has(t.id);
        const subs = t.subtasks || [];
        const est = formatEstMins(t.estimated_minutes);
        const wrap = el("div", { className: "task-item-wrap" });

        wrap.appendChild(
          el(
            "div",
            { className: isDone ? "list-row row-done" : "list-row" },
            el("button", {
              type: "button",
              className: isDone ? "check-circle checked" : "check-circle",
              onClick: () =>
                isDone
                  ? callTool(
                      "update_task",
                      { taskId: t.id, status: "To Do" },
                      `Reopening "${t.title}"…`
                    )
                  : callTool(
                      "complete_task",
                      { taskId: t.id },
                      `Completing "${t.title}"…`
                    ),
            }),
            el(
              "button",
              {
                type: "button",
                className: "row-title-btn",
                title: "Click to view/edit properties & subtasks",
                onClick: () => {
                  if (isExpanded) state.expandedTaskIds.delete(t.id);
                  else state.expandedTaskIds.add(t.id);
                  renderActivePanel();
                },
              },
              t.title
            ),
            el(
              "span",
              { className: "row-meta-cluster" },
              subs.length > 0
                ? el(
                    "span",
                    { className: "badge badge-muted" },
                    `${subs.filter((s) => s.completed).length}/${subs.length}`
                  )
                : null,
              t.course
                ? el("span", { className: "badge badge-accent" }, t.course)
                : null,
              t.section
                ? el(
                    "span",
                    { className: "badge badge-muted" },
                    String(t.section).toUpperCase()
                  )
                : null,
              est ? el("span", { className: "mono-time" }, est) : null,
              t.due_date
                ? formatDueBadge(t.due_date, snap.today, isDone)
                : el("span", { className: "badge badge-muted" }, "No due date"),
              el("span", { className: priorityBadgeClass(t.priority) }, t.priority)
            )
          )
        );

        if (isExpanded) {
          const drawer = el("div", { className: "subtask-drawer" });
          if (t.content) {
            drawer.appendChild(el("p", { className: "task-notes" }, t.content));
          }
          if (t.notes && t.notes !== t.content) {
            drawer.appendChild(el("p", { className: "task-notes" }, t.notes));
          }
          if (Array.isArray(t.tags) && t.tags.length > 0) {
            drawer.appendChild(
              el(
                "div",
                { className: "btn-cluster" },
                ...t.tags.map((tg) =>
                  el("span", { className: "badge badge-accent" }, `#${tg}`)
                )
              )
            );
          }

          // Inline Task Property Editor
          if (snap.allowWrites) {
            const editDue = el("input", {
              type: "date",
              className: "input-compact input-xs",
              value: t.due_date || "",
            });
            const editPrio = el(
              "select",
              { className: "input-compact input-xs" },
              ...["Urgent", "High", "Medium", "Low"].map((p) =>
                el("option", { value: p, selected: t.priority === p }, p)
              )
            );
            const editSec = el(
              "select",
              { className: "input-compact input-xs" },
              ...sectionOptions.map((sec) =>
                el(
                  "option",
                  { value: sec.id, selected: t.section === sec.id },
                  sec.label
                )
              )
            );
            const editEst = el("input", {
              type: "number",
              className: "input-compact input-xs",
              min: "5",
              step: "5",
              value: String(t.estimated_minutes || 30),
            });
            const editNotes = el("input", {
              type: "text",
              className: "input-flex input-xs",
              value: t.notes || "",
              placeholder: "Notes / description…",
            });

            drawer.appendChild(
              el(
                "div",
                { className: "prop-grid" },
                el(
                  "label",
                  { className: "prop-field" },
                  el("span", { className: "prop-label" }, "Due Date"),
                  editDue
                ),
                el(
                  "label",
                  { className: "prop-field" },
                  el("span", { className: "prop-label" }, "Priority"),
                  editPrio
                ),
                el(
                  "label",
                  { className: "prop-field" },
                  el("span", { className: "prop-label" }, "Section"),
                  editSec
                ),
                el(
                  "label",
                  { className: "prop-field" },
                  el("span", { className: "prop-label" }, "Est. Mins"),
                  editEst
                )
              )
            );
            drawer.appendChild(
              el(
                "div",
                { className: "inline-form" },
                editNotes,
                el(
                  "button",
                  {
                    type: "button",
                    className: "btn-primary btn-xs",
                    onClick: () =>
                      callTool(
                        "update_task",
                        {
                          taskId: t.id,
                          dueDate: editDue.value || "",
                          priority: editPrio.value,
                          section: editSec.value,
                          estimatedMinutes: Number(editEst.value) || 30,
                          notes: editNotes.value,
                        },
                        `Saving "${t.title}"…`
                      ),
                  },
                  "Save Properties"
                ),
                el(
                  "button",
                  {
                    type: "button",
                    className: "btn-ghost btn-xs btn-danger-text",
                    onClick: () =>
                      callTool(
                        "delete_task",
                        { taskId: t.id },
                        `Deleting "${t.title}"…`
                      ),
                  },
                  "Delete"
                )
              )
            );
          }

          // Subtasks with due dates
          for (const s of subs) {
            drawer.appendChild(
              el(
                "div",
                { className: s.completed ? "sub-row row-done" : "sub-row" },
                el("button", {
                  type: "button",
                  className: s.completed
                    ? "check-circle check-sm checked"
                    : "check-circle check-sm",
                  onClick: () =>
                    callTool(
                      "manage_subtasks",
                      {
                        taskId: t.id,
                        action: "toggle",
                        subtaskId: s.id,
                        subtaskTitle: s.title,
                      },
                      "Updating subtask…"
                    ),
                }),
                el("span", { className: "row-title" }, s.title),
                s.due_date
                  ? formatDueBadge(s.due_date, snap.today, s.completed)
                  : null,
                snap.allowWrites
                  ? el(
                      "button",
                      {
                        type: "button",
                        className: "btn-ghost btn-xs btn-danger-text",
                        onClick: () =>
                          callTool(
                            "manage_subtasks",
                            {
                              taskId: t.id,
                              action: "delete",
                              subtaskId: s.id,
                              subtaskTitle: s.title,
                            },
                            "Removing subtask…"
                          ),
                      },
                      "×"
                    )
                  : null
              )
            );
          }

          if (snap.allowWrites) {
            const subIn = el("input", {
              type: "text",
              className: "input-flex input-xs",
              placeholder: "Add subtask…",
            });
            const subDueIn = el("input", {
              type: "date",
              className: "input-compact input-xs",
              title: "Optional subtask due date",
            });
            drawer.appendChild(
              el(
                "form",
                {
                  className: "inline-form",
                  onSubmit: (ev) => {
                    ev.preventDefault();
                    const sv = subIn.value.trim();
                    if (sv) {
                      callTool(
                        "manage_subtasks",
                        {
                          taskId: t.id,
                          action: "add",
                          subtaskTitle: sv,
                          dueDate: subDueIn.value || undefined,
                        },
                        "Adding subtask…"
                      );
                    }
                  },
                },
                subIn,
                subDueIn,
                el(
                  "button",
                  { type: "submit", className: "btn-ghost btn-xs" },
                  "+ Subtask"
                )
              )
            );
          }

          wrap.appendChild(drawer);
        }
        listCard.appendChild(wrap);
      }
    }
    container.appendChild(listCard);
  }

  // 4. ACADEMICS / CANVAS PANEL (Grades + Live Canvas Sync + Canvas Assignments Due + Exams)
  function buildCanvasAssignmentsCard(snap) {
    const items = (snap.academics.canvasAssignments || []).filter((a) =>
      courseParam
        ? (a.courseCode || "").toLowerCase().includes(courseParam) ||
          (a.title || "").toLowerCase().includes(courseParam)
        : true
    );
    const unsubmittedNotInTasks = items.filter((a) => !a.isSubmitted && !a.inTasks);

    const headRight = el(
      "div",
      { className: "btn-cluster" },
      el(
        "span",
        { className: "mono-time" },
        formatRelativeSync(snap.academics.lastSyncedAt)
      ),
      snap.allowWrites && snap.academics.canvasConfigured
        ? el(
            "button",
            {
              type: "button",
              className: "btn-ghost btn-xs",
              onClick: () =>
                callTool(
                  "sync_canvas",
                  { includeOverdue: true },
                  "Syncing live Canvas LMS…"
                ),
            },
            "↻ Sync Canvas"
          )
        : !snap.allowWrites && snap.academics.canvasConfigured
          ? el(
              "button",
              {
                type: "button",
                className: "btn-ghost btn-xs",
                onClick: () =>
                  callTool(
                    "check_canvas",
                    { refreshLive: true, includeOverdue: true },
                    "Checking live Canvas LMS…"
                  ),
              },
              "↻ Check Live"
            )
          : null,
      snap.allowWrites && unsubmittedNotInTasks.length > 0
        ? el(
            "button",
            {
              type: "button",
              className: "btn-primary btn-xs",
              onClick: () =>
                callTool(
                  "sync_canvas",
                  {
                    importUnsubmitted: true,
                    courseMatch: courseParam || undefined,
                  },
                  "Importing due Canvas assignments…"
                ),
            },
            `+ Import ${unsubmittedNotInTasks.length} Due`
          )
        : null
    );

    const card = el(
      "div",
      { className: "card" },
      el(
        "div",
        { className: "card-head" },
        el("span", { className: "card-title" }, "Canvas Assignments & Due Dates"),
        headRight
      )
    );

    if (items.length === 0) {
      card.appendChild(
        el(
          "div",
          { className: "empty-hint" },
          snap.academics.canvasConfigured
            ? "No upcoming Canvas assignments cached yet — click ↻ Sync Canvas to pull live due dates from Canvas."
            : "Configure Canvas URL & Token in Kite Settings → Sync & Alerts to sync live assignments."
        )
      );
      return card;
    }

    const list = el("div", { className: "row-list" });
    for (const a of items.slice(0, 18)) {
      list.appendChild(
        el(
          "div",
          { className: a.isSubmitted ? "list-row row-done" : "list-row" },
          el("span", { className: "row-title" }, a.title),
          el(
            "span",
            { className: "row-meta-cluster" },
            el("span", { className: "badge badge-accent" }, a.courseCode),
            a.pointsPossible != null
              ? el("span", { className: "mono-time" }, `${a.pointsPossible} pts`)
              : null,
            a.isMissing && !a.isSubmitted
              ? el("span", { className: "badge badge-urgent" }, "MISSING")
              : null,
            a.dueDate
              ? formatDueBadge(a.dueDate, snap.today, a.isSubmitted)
              : el("span", { className: "badge badge-muted" }, "No due date"),
            a.isSubmitted
              ? el("span", { className: "badge badge-ok" }, "Submitted")
              : a.inTasks
                ? el("span", { className: "badge badge-muted" }, "In Tasks")
                : snap.allowWrites
                  ? el(
                      "button",
                      {
                        type: "button",
                        className: "btn-ghost btn-xs",
                        onClick: () =>
                          callTool(
                            "sync_canvas",
                            { importAssignmentIds: [a.canvasAssignmentId] },
                            `Importing "${a.title}"…`
                          ),
                      },
                      "+ To Tasks"
                    )
                  : null
          )
        )
      );
    }
    card.appendChild(list);
    return card;
  }

  function renderAcademics(container, snap) {
    const graded = snap.academics.courses.filter((c) => c.currentScore !== null);
    const gradesCard = el(
      "div",
      { className: "card" },
      el(
        "div",
        { className: "card-head" },
        el("span", { className: "card-title" }, "Live Canvas Grades"),
        el(
          "div",
          { className: "btn-cluster" },
          el(
            "span",
            { className: "mono-time" },
            formatRelativeSync(snap.academics.lastSyncedAt)
          ),
          snap.academics.canvasConfigured
            ? el(
                "button",
                {
                  type: "button",
                  className: "btn-ghost btn-xs",
                  onClick: () =>
                    callTool(
                      snap.allowWrites ? "sync_canvas" : "check_canvas",
                      snap.allowWrites ? {} : { refreshLive: true },
                      "Syncing Canvas grades…"
                    ),
                },
                "↻ Sync Canvas"
              )
            : null
        )
      )
    );

    if (graded.length === 0) {
      gradesCard.appendChild(
        el("div", { className: "empty-hint" }, "No graded Canvas courses synced yet.")
      );
    } else {
      const grid = el("div", { className: "grades-grid" });
      graded.forEach((c, idx) => {
        const score = Number(c.currentScore || 0);
        grid.appendChild(
          el(
            "button",
            {
              type: "button",
              className:
                state.whatIfCourseIdx === idx
                  ? "grade-tile grade-tile-sel"
                  : "grade-tile",
              onClick: () => {
                state.whatIfCourseIdx = idx;
                renderActivePanel();
              },
            },
            el(
              "div",
              { className: "grade-tile-top" },
              el("span", { className: "grade-code" }, c.courseCode || c.name || "Course"),
              c.currentGrade ? el("span", { className: "badge" }, c.currentGrade) : null
            ),
            el("div", { className: "grade-pct" }, `${score.toFixed(1)}%`),
            el(
              "div",
              { className: "progress-track" },
              el("div", {
                className: "progress-fill",
                style: { width: `${Math.min(100, Math.max(0, score))}%` },
              })
            )
          )
        );
      });
      gradesCard.appendChild(grid);

      const sel = graded[Math.min(state.whatIfCourseIdx, graded.length - 1)];
      const curScore = Number(sel.currentScore || 0);
      const w0 = state.whatIfWeight / 100;
      const req0 = (state.whatIfTarget - curScore * (1 - w0)) / Math.max(0.01, w0);
      const verdict = el(
        "div",
        {
          className:
            req0 > 100
              ? "whatif-result text-err"
              : req0 <= 0
                ? "whatif-result text-ok"
                : "whatif-result text-accent",
        },
        req0 <= 0
          ? `Guaranteed! Even 0% keeps you ≥ ${state.whatIfTarget}%`
          : `Need ${req0.toFixed(1)}% on the ${sel.courseCode} Final${req0 > 100 ? " (requires extra credit)" : ""}`
      );
      const tLbl = el("span", { className: "mono-time" }, `${state.whatIfTarget}%`);
      const wLbl = el("span", { className: "mono-time" }, `${state.whatIfWeight}%`);
      const recalc = () => {
        const w = state.whatIfWeight / 100;
        const req = (state.whatIfTarget - curScore * (1 - w)) / Math.max(0.01, w);
        tLbl.textContent = `${state.whatIfTarget}%`;
        wLbl.textContent = `${state.whatIfWeight}%`;
        verdict.className =
          req > 100
            ? "whatif-result text-err"
            : req <= 0
              ? "whatif-result text-ok"
              : "whatif-result text-accent";
        verdict.textContent =
          req <= 0
            ? `Guaranteed! Even 0% keeps you ≥ ${state.whatIfTarget}%`
            : `Need ${req.toFixed(1)}% on the ${sel.courseCode} Final${req > 100 ? " (requires extra credit)" : ""}`;
      };

      gradesCard.appendChild(
        el(
          "div",
          { className: "whatif-box" },
          el(
            "div",
            { className: "whatif-header" },
            `What-If Final Exam Calculator · ${sel.courseCode} (${curScore.toFixed(1)}% current)`
          ),
          el(
            "div",
            { className: "slider-row" },
            el("span", { className: "slider-label" }, "Target Course Grade"),
            el("input", {
              type: "range",
              min: 70,
              max: 100,
              step: 1,
              value: state.whatIfTarget,
              onInput: (ev) => {
                state.whatIfTarget = Number(ev.target.value);
                recalc();
              },
            }),
            tLbl
          ),
          el(
            "div",
            { className: "slider-row" },
            el("span", { className: "slider-label" }, "Final Exam Weight"),
            el("input", {
              type: "range",
              min: 5,
              max: 50,
              step: 1,
              value: state.whatIfWeight,
              onInput: (ev) => {
                state.whatIfWeight = Number(ev.target.value);
                recalc();
              },
            }),
            wLbl
          ),
          verdict
        )
      );
    }
    container.appendChild(gradesCard);

    // Card 2: Canvas Assignments & Due Dates
    container.appendChild(buildCanvasAssignmentsCard(snap));

    // Card 3: Upcoming Tracked Exams
    const examsCard = el(
      "div",
      { className: "card" },
      el("div", { className: "card-head" }, el("span", { className: "card-title" }, "Upcoming Exams"))
    );
    if (snap.academics.exams.length === 0) {
      examsCard.appendChild(
        el("div", { className: "empty-hint" }, "No upcoming exams tracked.")
      );
    } else {
      const list = el("div", { className: "row-list" });
      for (const ex of snap.academics.exams) {
        const diff = diffDaysYmd(ex.examDateYmd, snap.today) ?? 0;
        list.appendChild(
          el(
            "div",
            { className: "list-row" },
            el("span", { className: "row-title" }, ex.title),
            ex.courseCode ? el("span", { className: "badge" }, ex.courseCode) : null,
            el(
              "span",
              { className: diff <= 3 ? "badge badge-urgent" : "badge badge-accent" },
              diff === 0
                ? "TODAY"
                : diff === 1
                  ? `Tomorrow · ${formatShortCal(ex.examDateYmd)}`
                  : `in ${diff}d · ${formatShortCal(ex.examDateYmd)}`
            )
          )
        );
      }
      examsCard.appendChild(list);
    }
    if (snap.allowWrites) {
      const exIn = el("input", {
        type: "text",
        className: "input-flex",
        placeholder: "Track exam (e.g. Calc BC Midterm)…",
      });
      const dtIn = el("input", {
        type: "date",
        className: "input-compact",
        value: snap.today,
      });
      examsCard.appendChild(
        el(
          "form",
          {
            className: "inline-form",
            onSubmit: (ev) => {
              ev.preventDefault();
              const v = exIn.value.trim();
              if (v) {
                callTool(
                  "manage_exams_and_classes",
                  {
                    action: "add_exam",
                    title: v,
                    examDateYmd: dtIn.value || snap.today,
                  },
                  `Tracking "${v}"…`
                );
                exIn.value = "";
              }
            },
          },
          exIn,
          dtIn,
          el("button", { type: "submit", className: "btn-ghost btn-sm" }, "+ Exam")
        )
      );
    }
    container.appendChild(examsCard);
  }

  // 5. STUDY (FLO) PANEL
  function renderFlo(container, snap) {
    const examOrDue = snap.flo.examDate || snap.flo.dueDate || null;
    const floCard = el(
      "div",
      { className: "card" },
      el(
        "div",
        { className: "card-head" },
        el("span", { className: "card-title" }, snap.flo.title || "my flo Study Studio"),
        el(
          "div",
          { className: "btn-cluster" },
          examOrDue ? formatDueBadge(examOrDue, snap.today, false) : null,
          el("span", { className: "badge badge-accent" }, `${snap.flo.progressPct}% Mastered`)
        )
      ),
      el(
        "div",
        { className: "progress-track" },
        el("div", {
          className: "progress-fill",
          style: { width: `${snap.flo.progressPct}%` },
        })
      )
    );
    if (snap.flo.modules.length > 0) {
      const chips = el("div", { className: "module-chips" });
      for (const mod of snap.flo.modules.slice(0, 6)) {
        const done = mod.subtopics.filter((s) => s.state === "mastered").length;
        chips.appendChild(
          el("span", { className: "badge" }, `${mod.title} (${done}/${mod.subtopics.length})`)
        );
      }
      floCard.appendChild(chips);
    }
    container.appendChild(floCard);

    const dueList = snap.flo.mistakes.filter(
      (m) => !m.nextReviewYmd || m.nextReviewYmd <= snap.today
    );
    const pool = dueList.length > 0 ? dueList : snap.flo.mistakes;
    const vaultCard = el(
      "div",
      { className: "card" },
      el(
        "div",
        { className: "card-head" },
        el("span", { className: "card-title" }, "Mistake Vault · Spaced Repetition"),
        el(
          "span",
          { className: dueList.length > 0 ? "badge badge-due-today" : "badge" },
          `${dueList.length} due today`
        )
      )
    );

    if (pool.length === 0) {
      vaultCard.appendChild(
        el("div", { className: "empty-hint" }, "Mistake Vault is clear — zero missed items pending!")
      );
    } else {
      const idx = ((state.mistakeIdx % pool.length) + pool.length) % pool.length;
      const item = pool[idx];
      const dueBadge = item.nextReviewYmd
        ? formatDueBadge(item.nextReviewYmd, snap.today, false)
        : el("span", { className: "badge badge-due-today" }, "Due Today");

      vaultCard.appendChild(
        el(
          "button",
          {
            type: "button",
            className: "flashcard",
            onClick: () => {
              state.mistakeFlipped = !state.mistakeFlipped;
              renderActivePanel();
            },
          },
          el(
            "div",
            { className: "toolbar-row" },
            el(
              "span",
              { className: "flashcard-meta" },
              `${item.topic}${item.subtopic ? ` · ${item.subtopic}` : ""} (${idx + 1}/${pool.length}) — Click to flip`
            ),
            dueBadge
          ),
          el(
            "div",
            { className: "flashcard-q" },
            state.mistakeFlipped ? `Answer: ${item.correctAnswer}` : item.question
          ),
          state.mistakeFlipped && item.explanation
            ? el("div", { className: "flashcard-exp" }, item.explanation)
            : null
        )
      );

      vaultCard.appendChild(
        el(
          "div",
          { className: "toolbar-row" },
          el(
            "div",
            { className: "btn-cluster" },
            el(
              "button",
              {
                type: "button",
                className: "btn-ghost btn-xs",
                onClick: () => {
                  state.mistakeIdx = idx - 1;
                  state.mistakeFlipped = false;
                  renderActivePanel();
                },
              },
              "← Prev"
            ),
            el(
              "button",
              {
                type: "button",
                className: "btn-ghost btn-xs",
                onClick: () => {
                  state.mistakeIdx = idx + 1;
                  state.mistakeFlipped = false;
                  renderActivePanel();
                },
              },
              "Next →"
            )
          ),
          snap.allowWrites
            ? el(
                "div",
                { className: "btn-cluster" },
                el(
                  "button",
                  {
                    type: "button",
                    className: "btn-ghost btn-xs btn-danger-text",
                    onClick: () => {
                      state.mistakeFlipped = false;
                      callTool(
                        "review_mistake_vault",
                        { mistakeId: item.id, rating: "again" },
                        "Resetting interval to 1d…"
                      );
                    },
                  },
                  "Again (1d)"
                ),
                el(
                  "button",
                  {
                    type: "button",
                    className: "btn-primary btn-xs",
                    onClick: () => {
                      state.mistakeFlipped = false;
                      callTool(
                        "review_mistake_vault",
                        { mistakeId: item.id, rating: "good" },
                        "Advancing spaced repetition…"
                      );
                    },
                  },
                  `Got It (${Math.min(30, Math.max(3, (item.intervalDays || 1) * 2))}d) ✓`
                )
              )
            : null
        )
      );
    }
    container.appendChild(vaultCard);

    if (snap.allowWrites && snap.flo.title) {
      const noteIn = el("input", {
        type: "text",
        className: "input-flex",
        placeholder: `Append bullet note to "${snap.flo.title}" notesheet…`,
      });
      container.appendChild(
        el(
          "form",
          {
            className: "inline-form",
            onSubmit: (ev) => {
              ev.preventDefault();
              const v = noteIn.value.trim();
              if (v) {
                callTool(
                  "append_study_notes",
                  { markdown: v.startsWith("-") ? v : `- ${v}` },
                  "Saving to my flo notesheet…"
                );
                noteIn.value = "";
              }
            },
          },
          noteIn,
          el("button", { type: "submit", className: "btn-ghost btn-sm" }, "+ Note")
        )
      );
    }
  }

  // 6. JOURNEY (WITH SUB-JOURNEYS & DESCRIPTIONS) + PROWRITE PANEL
  function renderJourneyAndProWrite(container, snap) {
    const j = snap.journey;
    const jCard = el(
      "div",
      { className: "card" },
      el(
        "div",
        { className: "card-head" },
        el("span", { className: "card-title" }, j?.title || "my journey Roadmap"),
        j ? el("span", { className: "badge badge-accent" }, `${j.progressPct}%`) : null
      )
    );

    if (!j) {
      jCard.appendChild(
        el("div", { className: "empty-hint" }, "No active Journey configured.")
      );
    } else {
      if (j.vision) {
        jCard.appendChild(el("p", { className: "journey-vision" }, j.vision));
      }
      if (Array.isArray(j.allJourneys) && j.allJourneys.length > 1 && snap.allowWrites) {
        jCard.appendChild(
          el(
            "div",
            { className: "btn-cluster" },
            ...j.allJourneys.map((item) =>
              el(
                "button",
                {
                  type: "button",
                  className: item.active ? "chip-filter active" : "chip-filter",
                  onClick: () =>
                    !item.active &&
                    callTool(
                      "manage_journey",
                      { action: "switch_active_journey", journeyId: item.id },
                      `Switching to "${item.title}"…`
                    ),
                },
                item.title
              )
            )
          )
        );
      }

      jCard.appendChild(
        el(
          "div",
          { className: "progress-track" },
          el("div", {
            className: "progress-fill",
            style: { width: `${j.progressPct}%` },
          })
        )
      );

      const mList = el("div", { className: "row-list" });
      for (const m of j.milestones.slice(0, 10)) {
        const isDone = m.status === "completed";
        const isExp = state.expandedMilestoneIds.has(m.id);
        const subJourneys = m.subMilestones || [];
        const cps = m.checkpoints || [];
        const wrap = el("div", { className: "task-item-wrap" });

        wrap.appendChild(
          el(
            "div",
            { className: isDone ? "list-row row-done" : "list-row" },
            el("button", {
              type: "button",
              className: isDone ? "check-circle checked" : "check-circle",
              onClick: () =>
                callTool(
                  "manage_journey",
                  {
                    action: "complete_milestone",
                    milestoneId: m.id,
                    milestoneTitle: m.title,
                  },
                  `Updating "${m.title}"…`
                ),
            }),
            el(
              "button",
              {
                type: "button",
                className: "row-title-btn",
                onClick: () => {
                  if (isExp) state.expandedMilestoneIds.delete(m.id);
                  else state.expandedMilestoneIds.add(m.id);
                  renderActivePanel();
                },
              },
              m.title
            ),
            el(
              "span",
              { className: "row-meta-cluster" },
              subJourneys.length > 0
                ? el(
                    "span",
                    { className: "badge badge-accent" },
                    `${subJourneys.filter((s) => s.status === "completed").length}/${subJourneys.length} sub`
                  )
                : null,
              cps.length > 0
                ? el(
                    "span",
                    { className: "badge badge-muted" },
                    `${cps.filter((c) => c.completed).length}/${cps.length}`
                  )
                : null,
              el("span", { className: "badge badge-muted" }, m.timeframe || "Target")
            )
          )
        );

        if (isExp) {
          const drawer = el("div", { className: "subtask-drawer" });
          if (m.description) {
            drawer.appendChild(el("p", { className: "task-notes" }, m.description));
          }

          // Render Sub-Journeys (subMilestones)
          for (const sm of subJourneys) {
            const smDone = sm.status === "completed";
            const smBox = el(
              "div",
              { className: "subjourney-box" },
              el(
                "div",
                { className: smDone ? "sub-row row-done" : "sub-row" },
                el("button", {
                  type: "button",
                  className: smDone
                    ? "check-circle check-sm checked"
                    : "check-circle check-sm",
                  onClick: () =>
                    callTool(
                      "manage_journey",
                      {
                        action: "update_subjourney",
                        milestoneId: m.id,
                        subId: sm.id,
                        subTitle: sm.title,
                        status: smDone ? "in_progress" : "completed",
                      },
                      `Updating sub-journey "${sm.title}"…`
                    ),
                }),
                el(
                  "span",
                  { className: "row-title", style: { fontWeight: "600" } },
                  sm.title
                ),
                sm.timeframe
                  ? el("span", { className: "badge badge-muted" }, sm.timeframe)
                  : null
              ),
              sm.description
                ? el("p", { className: "task-notes" }, sm.description)
                : null
            );
            for (const scp of sm.checkpoints || []) {
              smBox.appendChild(
                el(
                  "div",
                  { className: scp.completed ? "sub-row row-done" : "sub-row" },
                  el("button", {
                    type: "button",
                    className: scp.completed
                      ? "check-circle check-sm checked"
                      : "check-circle check-sm",
                    onClick: () =>
                      callTool(
                        "manage_journey",
                        {
                          action: "toggle_checkpoint",
                          milestoneId: m.id,
                          subId: sm.id,
                          checkpointTitle: scp.title,
                        },
                        "Toggling checkpoint…"
                      ),
                  }),
                  el("span", null, scp.title)
                )
              );
            }
            drawer.appendChild(smBox);
          }

          // Milestone Checkpoints
          for (const cp of cps) {
            drawer.appendChild(
              el(
                "div",
                { className: cp.completed ? "sub-row row-done" : "sub-row" },
                el("button", {
                  type: "button",
                  className: cp.completed
                    ? "check-circle check-sm checked"
                    : "check-circle check-sm",
                  onClick: () =>
                    callTool(
                      "manage_journey",
                      {
                        action: "toggle_checkpoint",
                        milestoneId: m.id,
                        checkpointTitle: cp.title,
                      },
                      "Toggling checkpoint…"
                    ),
                }),
                el("span", null, cp.title)
              )
            );
          }

          if (snap.allowWrites) {
            const subIn = el("input", {
              type: "text",
              className: "input-flex input-xs",
              placeholder: "Add sub-journey or checkpoint…",
            });
            const modeSel = el(
              "select",
              { className: "input-compact input-xs" },
              el("option", { value: "subjourney" }, "Sub-Journey"),
              el("option", { value: "checkpoint" }, "Checkpoint")
            );
            drawer.appendChild(
              el(
                "form",
                {
                  className: "inline-form",
                  onSubmit: (ev) => {
                    ev.preventDefault();
                    const v = subIn.value.trim();
                    if (!v) return;
                    if (modeSel.value === "subjourney") {
                      callTool(
                        "manage_journey",
                        {
                          action: "add_subjourney",
                          milestoneId: m.id,
                          subTitle: v,
                        },
                        `Adding sub-journey "${v}"…`
                      );
                    } else {
                      callTool(
                        "manage_journey",
                        {
                          action: "add_checkpoint",
                          milestoneId: m.id,
                          checkpointTitle: v,
                        },
                        `Adding checkpoint "${v}"…`
                      );
                    }
                  },
                },
                subIn,
                modeSel,
                el("button", { type: "submit", className: "btn-ghost btn-xs" }, "+ Add")
              )
            );
          }

          wrap.appendChild(drawer);
        }
        mList.appendChild(wrap);
      }
      jCard.appendChild(mList);
    }
    container.appendChild(jCard);

    // ProWrite Card
    const pwCard = el(
      "div",
      { className: "card" },
      el(
        "div",
        { className: "card-head" },
        el("span", { className: "card-title" }, "ProWrite Writing Studio"),
        el(
          "span",
          { className: "badge" },
          snap.prowrite.hasBragSheet ? "Brag Sheet Active" : "No Brag Sheet"
        )
      )
    );
    if (snap.prowrite.documents.length === 0) {
      pwCard.appendChild(
        el("div", { className: "empty-hint" }, "No saved ProWrite essays yet.")
      );
    } else {
      const list = el("div", { className: "row-list" });
      for (const doc of snap.prowrite.documents) {
        const isExp = state.expandedDocIds.has(doc.id);
        const pct = doc.targetWordCount
          ? Math.min(100, Math.round((doc.wordCount / doc.targetWordCount) * 100))
          : null;
        const wrap = el("div", { className: "task-item-wrap" });
        wrap.appendChild(
          el(
            "div",
            { className: "list-row" },
            el(
              "button",
              {
                type: "button",
                className: "row-title-btn",
                onClick: () => {
                  if (isExp) state.expandedDocIds.delete(doc.id);
                  else state.expandedDocIds.add(doc.id);
                  renderActivePanel();
                },
              },
              doc.title
            ),
            el("span", { className: "badge badge-accent" }, doc.stage),
            el(
              "span",
              { className: "badge badge-muted" },
              doc.targetWordCount
                ? `${doc.wordCount}/${doc.targetWordCount}w (${pct}%)`
                : `${doc.wordCount}w`
            )
          )
        );
        if (isExp && doc.previewText) {
          wrap.appendChild(
            el("div", { className: "subtask-drawer essay-preview" }, doc.previewText)
          );
        }
        list.appendChild(wrap);
      }
      pwCard.appendChild(list);
    }
    if (snap.allowWrites) {
      const bragIn = el("input", {
        type: "text",
        className: "input-flex",
        placeholder: "Add experience or detail to Personal Brag Sheet…",
      });
      pwCard.appendChild(
        el(
          "form",
          {
            className: "inline-form",
            onSubmit: (ev) => {
              ev.preventDefault();
              const v = bragIn.value.trim();
              if (v) {
                callTool(
                  "save_prowrite_update",
                  { action: "append_brag_sheet", bragSheetEntry: v },
                  "Saving to Personal Brag Sheet…"
                );
                bragIn.value = "";
              }
            },
          },
          bragIn,
          el("button", { type: "submit", className: "btn-ghost btn-sm" }, "+ Brag Sheet")
        )
      );
    }
    container.appendChild(pwCard);
  }

  // Localized single-block router
  function renderLocalizedBlock(container, snap, block) {
    if (block === "flight") return;
    if (block === "stats") {
      const st = snap.stats;
      container.appendChild(
        el(
          "div",
          { className: "bento-metrics" },
          el(
            "div",
            { className: "metric-card" },
            el("span", { className: "metric-label" }, "Open Tasks"),
            el("span", { className: "metric-value" }, st.openCount),
            el(
              "span",
              {
                className:
                  st.overdueCount > 0 || (st.dueTodayCount || 0) > 0
                    ? "metric-sub text-warn"
                    : "metric-sub",
              },
              st.overdueCount > 0
                ? `${st.overdueCount} overdue · ${st.dueTodayCount || 0} today`
                : `${st.dueTodayCount || 0} due today`
            )
          ),
          el(
            "div",
            { className: "metric-card" },
            el("span", { className: "metric-label" }, "My Day"),
            el(
              "span",
              { className: "metric-value" },
              snap.myDay.blocks.length > 0 ? `${st.myDayDonePct}%` : "Empty"
            ),
            el(
              "span",
              { className: "metric-sub" },
              `${snap.myDay.blocks.filter((b) => b.completed).length}/${snap.myDay.blocks.length} blocks`
            )
          ),
          el(
            "div",
            { className: "metric-card" },
            el("span", { className: "metric-label" }, "Canvas Avg"),
            el(
              "span",
              { className: "metric-value" },
              st.gpaAvgPct !== null ? `${st.gpaAvgPct.toFixed(1)}%` : "—"
            ),
            el(
              "span",
              { className: "metric-sub" },
              `${snap.academics.courses.length} courses`
            )
          ),
          el(
            "div",
            { className: "metric-card" },
            el("span", { className: "metric-label" }, "Study Vault"),
            el("span", { className: "metric-value" }, `${snap.flo.progressPct}%`),
            el(
              "span",
              {
                className:
                  st.dueMistakesCount > 0
                    ? "metric-sub text-accent"
                    : "metric-sub",
              },
              `${st.dueMistakesCount} due`
            )
          )
        )
      );
      return;
    }

    if (block === "canvas") {
      container.appendChild(buildCanvasAssignmentsCard(snap));
      return;
    }

    if (block === "grades" || block === "exams") {
      const tmp = el("div", null);
      renderAcademics(tmp, snap);
      const cards = Array.from(tmp.children);
      if (block === "grades" && cards[0]) {
        container.appendChild(cards[0]);
      } else if (block === "exams" && cards[2]) {
        container.appendChild(cards[2]);
      } else {
        cards.forEach((c) => container.appendChild(c));
      }
      return;
    }

    if (block === "journey" || block === "prowrite") {
      const tmp = el("div", null);
      renderJourneyAndProWrite(tmp, snap);
      const cards = Array.from(tmp.children);
      if (block === "journey" && cards[0]) container.appendChild(cards[0]);
      else if (block === "prowrite" && cards[1]) container.appendChild(cards[1]);
      else cards.forEach((c) => container.appendChild(c));
      return;
    }

    if (block === "flashcards") {
      const tmp = el("div", null);
      renderFlo(tmp, snap);
      const cards = Array.from(tmp.children);
      if (cards.length >= 2) {
        cards.slice(1).forEach((c) => container.appendChild(c));
      } else {
        cards.forEach((c) => container.appendChild(c));
      }
      return;
    }

    switch (BLOCK_TO_TAB[block] || "overview") {
      case "my_day":
        renderMyDay(container, snap);
        break;
      case "tasks":
        renderTasks(container, snap);
        break;
      case "academics":
        renderAcademics(container, snap);
        break;
      case "flo":
        renderFlo(container, snap);
        break;
      case "prowrite":
        renderJourneyAndProWrite(container, snap);
        break;
      default:
        renderOverview(container, snap);
        break;
    }
  }

  function renderActivePanel() {
    const panel = document.querySelector(
      `[role="tabpanel"][data-panel="${state.activeTab}"] > .panel-inner`
    );
    if (!panel) return;
    panel.replaceChildren();
    const snap = state.snapshot;
    if (!snap) {
      panel.appendChild(
        el(
          "div",
          { className: "skeleton-box" },
          el("div", { className: "skeleton-line" }),
          el("div", { className: "skeleton-line short" })
        )
      );
      return;
    }

    if (blockParam) {
      if (courseParam && snap.academics.courses.length > 0) {
        const idx = snap.academics.courses
          .filter((c) => c.currentScore !== null)
          .findIndex(
            (c) =>
              (c.courseCode || "").toLowerCase().includes(courseParam) ||
              (c.name || "").toLowerCase().includes(courseParam)
          );
        if (idx >= 0) state.whatIfCourseIdx = idx;
      }
      renderLocalizedBlock(panel, snap, blockParam);
      return;
    }

    switch (state.activeTab) {
      case "overview":
        renderOverview(panel, snap);
        break;
      case "my_day":
        renderMyDay(panel, snap);
        break;
      case "tasks":
        renderTasks(panel, snap);
        break;
      case "academics":
        renderAcademics(panel, snap);
        break;
      case "flo":
        renderFlo(panel, snap);
        break;
      case "prowrite":
        renderJourneyAndProWrite(panel, snap);
        break;
    }
  }

  function renderAll() {
    renderStatus();
    renderFlightBar();
    renderActivePanel();
  }

  document.querySelectorAll('[role="tab"]').forEach((btn) => {
    btn.addEventListener("click", () => {
      const t = btn.dataset.tab;
      if (isValidTab(t)) switchTab(t);
    });
  });

  document.getElementById("refresh-btn")?.addEventListener("click", () => {
    callTool(
      "open_kite_studio",
      { tab: state.activeTab },
      "Refreshing Kite…"
    );
  });

  setInterval(tickFlightClock, 1000);

  if (
    filterParam === "open" ||
    filterParam === "due_soon" ||
    filterParam === "urgent" ||
    filterParam === "canvas" ||
    filterParam === "done"
  ) {
    state.taskFilter = filterParam;
  }

  if (blockParam) {
    document.body.classList.add("localized-mode");
    if (blockParam === "flight") document.body.classList.add("block-flight");
    switchTab(BLOCK_TO_TAB[blockParam] || "overview");
  } else if (isValidTab(tabParam)) {
    switchTab(tabParam);
  }

  const shell = document.querySelector(".shell");
  if (shell && typeof ResizeObserver !== "undefined" && frameId) {
    new ResizeObserver(() => {
      window.parent.postMessage(
        {
          type: "KITE_STUDIO_RESIZE",
          frameId,
          height: shell.scrollHeight,
        },
        "*"
      );
    }).observe(shell);
  }

  if (blockParam && STANDALONE_WIDGETS.has(blockParam)) {
    const panel = document.querySelector(
      `[role="tabpanel"][data-panel="${state.activeTab}"] > .panel-inner`
    );
    if (panel) {
      panel.replaceChildren();
      renderStandaloneWidget(panel, blockParam, qs);
    }
  } else if (blockParam === "canvas") {
    // For the dedicated Canvas block, immediately pull/check live Canvas assignments if stale!
    callTool("check_canvas", {}, "Checking Canvas LMS…");
  } else {
    callTool("open_kite_studio", { tab: state.activeTab }, "Loading Kite…");
  }
})();
