import { CANONICAL_EVENT_NAMES } from "../../shared/mapping-rules.ts";

/**
 * Human-readable meaning of every canonical event, transcribed from
 * `docs/event-protocol-zh.md` §4. The mapping page shows this beside the
 * event name and in search results: an event id alone does not say whether it
 * opens a turn, closes a tool pair or reports a failure.
 *
 * One table only. Tests assert the keys match the engine whitelist exactly,
 * so a new canonical event cannot ship without a note.
 */
export type CanonicalEventNote = {
  category: string;
  meaning: string;
};

export const canonicalEventNotes: Readonly<
  Record<string, CanonicalEventNote>
> = Object.freeze({
  SessionStart: {
    category: "会话",
    meaning: "会话运行时已创建或首次可观察；通常落在会话恢复 / 阶段起点。",
  },
  SessionEnd: {
    category: "会话",
    meaning: "会话明确结束；通常落在阶段完成原子。",
  },
  Interrupt: {
    category: "会话",
    meaning: "会话或轮次被中止、取消或打断。",
  },
  UserPromptSubmit: {
    category: "交互",
    meaning: "用户提交一轮输入；重复文案也必须保留，开启新的执行轮次。",
  },
  AgentMessage: {
    category: "消息",
    meaning: "智能体中间或最终可见消息。",
  },
  Reasoning: {
    category: "消息",
    meaning: "来源提供的推理摘要或推理更新。",
  },
  PreToolUse: {
    category: "工具",
    meaning: "工具调用开始；与后续 PostToolUse 成对构成一次工具执行。",
  },
  PostToolUse: {
    category: "工具",
    meaning: "工具调用成功返回；关闭对应的工具调用对。",
  },
  PostToolUseFailure: {
    category: "工具",
    meaning: "工具调用失败返回；仍属于可恢复的工具结果，不是运行中止。",
  },
  PermissionRequest: {
    category: "交互",
    meaning: "请求权限或确认；带 questions/plan 时才是阻塞提问。",
  },
  Elicitation: {
    category: "交互",
    meaning: "智能体等待结构化用户输入；打开一个提问原子。",
  },
  ElicitationResult: {
    category: "交互",
    meaning: "已收到请求的用户输入；关闭对应的提问原子。",
  },
  Notification: {
    category: "信号",
    meaning: "无法归入其它语义的运行时通知；可能只是检查点或提醒。",
  },
  SubagentStart: {
    category: "子智能体",
    meaning: "子智能体开始执行；建立与父运行的关联。",
  },
  SubagentStop: {
    category: "子智能体",
    meaning: "子智能体结束并返回。",
  },
  Stop: {
    category: "轮次",
    meaning: "当前回答或轮次完成，不代表整个会话订阅结束。",
  },
  StopFailure: {
    category: "轮次",
    meaning: "当前回答因运行时或 API 故障停止。",
  },
});

export function getCanonicalEventNote(eventName: string) {
  return canonicalEventNotes[eventName] ?? {
    category: "自定义",
    meaning: "规范事件白名单之外的宿主事件，按内置行为透传。",
  };
}

/** Guards the note table against drift from the engine whitelist. */
export function missingCanonicalEventNotes() {
  return CANONICAL_EVENT_NAMES.filter((name) => !canonicalEventNotes[name]);
}
