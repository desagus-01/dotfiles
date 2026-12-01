import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { Type } from "typebox";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

// The REST token is different from the MCP assistant key. Never put it in this tracked file.
const TOKEN_FILE = join(homedir(), ".config/super-productivity/pi-rest-token");
const BASE = "http://127.0.0.1:3876";
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

type Task = {
  id: string;
  title: string;
  projectId: string;
  parentId?: string | null;
  dueDay?: string | null;
  dueWithTime?: number | null;
  timeEstimate?: number;
};
type Change = {
  taskId: string;
  day?: string | null;
  startTime?: string | null;
  estimateMinutes?: number;
  projectId?: string;
};

async function token(): Promise<string> {
  let info;
  try {
    info = await stat(TOKEN_FILE);
  } catch {
    throw new Error(`Local REST token missing. Enable Settings → Misc → Local REST API, then save its Access Token to ${TOKEN_FILE} (mode 0600). This is NOT your MCP key.`);
  }
  if (!info.isFile() || info.uid !== process.getuid?.() || (info.mode & 0o077) !== 0) {
    throw new Error(`REST token file must belong to you and have no group/other permissions: ${TOKEN_FILE}`);
  }
  const value = (await readFile(TOKEN_FILE, "utf8")).trim();
  if (!value || /[\r\n]/.test(value)) throw new Error("REST token file is empty or malformed");
  return value;
}

async function request<T>(path: string, method = "GET", body?: object, signal?: AbortSignal): Promise<T> {
  const key = await token();
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    signal: AbortSignal.any([AbortSignal.timeout(8000), ...(signal ? [signal] : [])]),
  });
  if (!response.ok) throw new Error(`Super Productivity REST ${method} ${path} failed (HTTP ${response.status}); check that the desktop app and Local REST API are running and the token is valid`);
  const result = (await response.json()) as { ok: boolean; data: T };
  if (!result.ok) throw new Error(`Super Productivity rejected ${method} ${path}`);
  return result.data;
}

function validDay(day: string): boolean {
  if (!DATE.test(day)) return false;
  const date = new Date(`${day}T12:00:00`);
  return !Number.isNaN(date.getTime()) &&
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}` === day;
}

function timestamp(day: string, time: string): number {
  if (!validDay(day) || !TIME.test(time)) throw new Error("Use a real YYYY-MM-DD date and HH:MM (24-hour) local start time");
  const date = new Date(`${day}T${time}:00`);
  if (Number.isNaN(date.getTime()) || date.getHours() !== Number(time.slice(0, 2)) ||
      date.getMinutes() !== Number(time.slice(3)) ||
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}` !== day) {
    throw new Error("That local time does not exist on the chosen day (possibly a daylight-saving transition)");
  }
  return date.getTime();
}

function changedFields(task: Task, change: Change): Partial<Task> {
  const patch: Partial<Task> = {};
  if (change.day !== undefined) {
    if (change.day !== null && !validDay(change.day)) throw new Error(`Invalid day for ${change.taskId}`);
    patch.dueDay = change.day;
    if (change.day === null && change.startTime === undefined) patch.dueWithTime = null;
  }
  if (change.startTime !== undefined) {
    if (change.startTime === null) patch.dueWithTime = null;
    else {
      const day = change.day === undefined ? task.dueDay : change.day;
      if (!day) throw new Error(`Set a day as well as a start time for ${change.taskId}`);
      patch.dueWithTime = timestamp(day, change.startTime);
    }
  } else if (change.day && task.dueWithTime != null) {
    throw new Error(`Task ${change.taskId} already has a start time; specify startTime or null when moving its day`);
  }
  if (change.estimateMinutes !== undefined) {
    if (!Number.isInteger(change.estimateMinutes) || change.estimateMinutes < 0 || change.estimateMinutes > 10080) {
      throw new Error(`Estimate must be 0–10080 whole minutes for ${change.taskId}`);
    }
    patch.timeEstimate = change.estimateMinutes * 60_000;
  }
  if (change.projectId !== undefined) {
    if (!change.projectId || task.parentId) throw new Error(`Cannot move subtask or use empty project ID for ${change.taskId}`);
    patch.projectId = change.projectId;
  }
  if (!Object.keys(patch).length) throw new Error(`No changes specified for ${change.taskId}`);
  return Object.fromEntries(Object.entries(patch).filter(([key, value]) => task[key as keyof Task] !== value));
}

function view(task: Task, patch: Partial<Task>, projectNames: Map<string, string>): string {
  const safe = (value: unknown) => String(value ?? "none").replace(/[\x00-\x1f\x7f]/g, " ").slice(0, 100);
  const parts = Object.entries(patch).map(([field, after]) => {
    const before = task[field as keyof Task];
    const display = (value: unknown) => field === "projectId" ? safe(projectNames.get(String(value)) ?? value) :
      field === "timeEstimate" && typeof value === "number" ? `${value / 60_000}m` :
      field === "dueWithTime" && typeof value === "number" ? new Date(value).toString() : safe(value);
    return `${field}: ${display(before)} → ${display(after)}`;
  });
  return `${safe(task.title)} [${task.id}]\n  ${parts.join("; ")}`;
}

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "sp_rest_status",
    label: "Super Productivity REST status",
    description: "Read-only connection check for the desktop Local REST API; requires its separate private token.",
    parameters: Type.Object({}),
    async execute(_id, _params, signal) {
      const status = await request<unknown>("/status", "GET", undefined, signal);
      return { content: [{ type: "text", text: JSON.stringify(status) }], details: {} };
    },
  });

  pi.registerTool({
    name: "sp_apply_schedule",
    label: "Apply Super Productivity schedule",
    description: "Preview and explicitly confirm edits to existing tasks' day, local start time, estimate (minutes) and project. Never changes logged time. Requires desktop Local REST API token. No writes without interactive confirmation.",
    executionMode: "sequential",
    parameters: Type.Object({
      changes: Type.Array(Type.Object({
        taskId: Type.String(),
        day: Type.Optional(Type.Union([Type.String(), Type.Null()])),
        startTime: Type.Optional(Type.Union([Type.String(), Type.Null()])),
        estimateMinutes: Type.Optional(Type.Number()),
        projectId: Type.Optional(Type.String()),
      }), { minItems: 1, maxItems: 10 }),
    }),
    async execute(_id, { changes }, signal, _update, ctx) {
      if (!ctx.hasUI) throw new Error("Schedule writes require an interactive Pi UI for approval");
      const ids = changes.map((c) => c.taskId);
      if (new Set(ids).size !== ids.length || ids.some((id) => !/^[A-Za-z0-9_-]+$/.test(id))) {
        throw new Error("Use unique, valid task IDs");
      }
      const projects = await request<Array<{ id: string; title: string }>>("/projects", "GET", undefined, signal);
      const projectNames = new Map(projects.map((p) => [p.id, p.title]));
      projectNames.set("INBOX_PROJECT", "Inbox");
      const pending: Array<{ task: Task; patch: Partial<Task> }> = [];
      for (const change of changes) {
        if (change.projectId && !projectNames.has(change.projectId)) throw new Error(`Unknown active project: ${change.projectId}`);
        const task = await request<Task>(`/tasks/${encodeURIComponent(change.taskId)}`, "GET", undefined, signal);
        const patch = changedFields(task, change);
        if (Object.keys(patch).length) pending.push({ task, patch });
      }
      if (!pending.length) return { content: [{ type: "text", text: "No changes needed." }], details: {} };
      const preview = pending.map(({ task, patch }) => view(task, patch, projectNames)).join("\n\n");
      const approved = await ctx.ui.confirm("Apply Super Productivity changes?", `${preview}\n\nApply ${pending.length} task update(s)? This cannot be automatically undone.`);
      if (!approved) return { content: [{ type: "text", text: "Cancelled: no changes made." }], details: {} };
      const applied: string[] = [];
      try {
        for (const { task, patch } of pending) {
          if (signal?.aborted) throw new Error("Cancelled");
          const latest = await request<Task>(`/tasks/${encodeURIComponent(task.id)}`, "GET", undefined, signal);
          if (["title", "projectId", "dueDay", "dueWithTime", "timeEstimate"].some(
            (key) => latest[key as keyof Task] !== task[key as keyof Task],
          )) {
            throw new Error(`Task ${task.id} changed since the preview; stop and review again`);
          }
          await request<Task>(`/tasks/${encodeURIComponent(task.id)}`, "PATCH", patch, signal);
          applied.push(task.id);
        }
      } catch (error) {
        throw new Error(`Applied ${applied.length}/${pending.length} task updates (${applied.join(", ") || "none"}); stopped: ${error instanceof Error ? error.message : "unknown error"}. Review remaining tasks before retrying.`);
      }
      return { content: [{ type: "text", text: `Updated ${applied.length} task(s): ${applied.join(", ")}` }], details: {} };
    },
  });

  pi.registerTool({
    name: "sp_control_timer",
    label: "Control Super Productivity timer",
    description: "Ask for explicit approval, then start one existing task's timer or stop the current timer. Never edits logged time directly.",
    executionMode: "sequential",
    parameters: Type.Object({ action: Type.Union([Type.Literal("start"), Type.Literal("stop")]), taskId: Type.Optional(Type.String()) }),
    async execute(_id, params, signal, _update, ctx) {
      if (!ctx.hasUI) throw new Error("Timer changes require an interactive Pi UI for approval");
      if (params.action === "start" && (!params.taskId || !/^[A-Za-z0-9_-]+$/.test(params.taskId))) throw new Error("Starting requires a valid taskId");
      const current = await request<Task | null>("/task-control/current", "GET", undefined, signal);
      const task = params.action === "start" ? await request<Task>(`/tasks/${encodeURIComponent(params.taskId!)}`, "GET", undefined, signal) : null;
      const summary = params.action === "start" ? `Start tracking ${task!.title} [${task!.id}]? This may stop another running task, including on a synced device.` : `Stop tracking the current task (${current?.title ?? "none"})?`;
      if (!(await ctx.ui.confirm("Change Super Productivity timer?", summary))) {
        return { content: [{ type: "text", text: "Cancelled: timer unchanged." }], details: {} };
      }
      if (signal?.aborted) throw new Error("Cancelled");
      const latest = await request<Task | null>("/task-control/current", "GET", undefined, signal);
      if (latest?.id !== current?.id) throw new Error("Current task changed since confirmation; review before retrying");
      if (params.action === "start") await request(`/tasks/${encodeURIComponent(task!.id)}/start`, "POST", undefined, signal);
      else if (current) await request("/task-control/stop", "POST", undefined, signal);
      return { content: [{ type: "text", text: params.action === "start" ? `Started ${task!.title}` : current ? "Stopped tracking" : "No task was running" }], details: {} };
    },
  });
}
