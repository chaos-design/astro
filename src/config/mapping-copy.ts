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
  ModelPrompt: {
    category: "模型输入",
    meaning:
      "模型请求发出前读取到的完整 prompt 状态快照（版本）；只在变更点产生新版本，不承载结果内容。",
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

/**
 * Every sentence the mapping page shows, gathered in one place. The view
 * model and the view read these strings; neither invents its own wording.
 */
export const mappingViewCopy = Object.freeze({
  modes: [
    { id: "table", label: "当前规则", hint: "生效落点、内置落点与规则来源" },
    { id: "builtin", label: "内置规则", hint: "只读的内置事件表与采集段" },
    { id: "graph", label: "关系图", hint: "事件 → 原子连线：每条线是一次路由" },
  ] as const,
  tableHeads: ["事件（含义）", "内置落点", "当前落点", "规则来源"] as const,
  builtinHeads: ["事件（含义）", "内置落点"] as const,
  graphCaption:
    "左栏规范事件 → 右栏原子：每条连线是一次路由，灰色为内置、紫色为本地/远程规则覆盖。原子卡片下方的「下游 …」列出它在画布拓扑里接着流向的原子，补全事件→原子→原子的完整关联。",
  /** One sentence per 采集段 tag class, so a reader decodes what `failed`,
   * `改名 3`, `条件 · …` or `丢弃` actually do. `key` is the tag prefix the
   * chip is grouped under; the view resolves a concrete chip to its class
   * (`status` chips are the closed status values themselves). */
  captureTagDefs: [
    {
      key: "status",
      label: "status（failed / terminated / waiting / aborted / cancelled / canceled / interrupted）",
      meaning: "把 payload.status 写进白名单里的某个值，例如 failed = 标记这条事件为失败终态，控制台据此显示异常。",
    },
    {
      key: "改名",
      label: "改名 N",
      meaning: "把 N 个 payload 字段从宿主原名改名为统一载荷字段名（如 toolCallId → toolUseId），让不同来源的字段对齐。",
    },
    {
      key: "条件",
      label: "条件 · 字段 谓词",
      meaning: "命中条件：只对满足该 payload 字段谓词（= / ∈ / 存在 / >）的事件生效，其余事件按原名称透传。",
    },
    {
      key: "丢弃",
      label: "丢弃",
      meaning: "采集段命中后不写 trace，直接丢掉这条事件。",
    },
  ] as const,
  help: "规则只改画布落点，不改运行状态、异常分类或 N LIVE。远程规则默认关闭。",
  noLocalRules: "还没有本地规则。内置规则已在生效；新增一条即可覆盖某个事件的落点。",
  captureEmpty:
    "这个来源没有采集段改写。宿主事件按原名称进入规范事件，规则表仍可调整落点。",
  /** Shown in the editor column when no event / atom is selected and there is
   * no local rule yet: one clear "nothing to show" card with the two ways in. */
  editorEmpty:
    "还没有选中事件。在左栏点一个事件（或点「新增规则」），这里会显示它的节点配置、规则定义和落点。",
  relationsTitle: "原子关系（上下游）",
  relationsHint:
    "配置规则决定事件落在哪个原子；这一栏展示每个被规则使用原子的上下级关系：它从哪些原子接过来（上游）、再流向哪些原子（下游）、有哪些事件路由到它。数据与「关系图」共用同一张画布拓扑，不重复维护。",
  /** One line per layer card saying WHY it is here and how it relates to the
   * table on the left — the reader stops asking "what is this for". */
  layerAssoc: {
    builtin: "左表「内置落点」列每一项的来源。程序自带，只读；它永远在，只是会被下面两层盖住。",
    local: "你保存的规则写在这里。左表「当前落点」被它覆盖时，「规则来源」列显示 本地文件 徽标。",
    remote: "团队共享规则（默认关）。启用后优先级最高：它盖住本地，本地盖住内置。",
  } as const,
  layerTitles: {
    builtin: "内置规则",
    local: "本地文件",
    remote: "远程规则",
  } as const,
  layerNotes: {
    builtin: "随程序自带、只读。本地与远程规则只覆盖落点，不会修改这一层。",
    local: "你写的规则保存在本地文件，保存后立即覆盖对应事件的落点。",
    remote: "服务端拉取的只读规则，与本地规则一同参与落点覆盖。",
  } as const,
  remoteMissing:
    "远程规则默认关闭。在 config.yaml 配置 mapping.remote 与 remoteOrigins 后重启服务即可启用。",
  guideTitle: "使用指南",
  guideSteps: [
    {
      title: "看懂当前落点",
      body: "左栏「当前规则」逐行列出每个规范事件的 内置落点 与 当前落点；被本地/远程规则覆盖的行徽标变彩色。点任意一行，中栏「查看规则」立刻显示该事件的节点配置、规则定义和画布落点。",
    },
    {
      title: "改一条规则",
      body: "中栏点「新增规则」，按 1 触发事件 → 2 目标原子 → 3 作用范围 填写；「表单」和「JSON 源码」两个 tab 编辑的是同一份本地文档。改完点「保存到本地文件」即生效，无需重启。",
    },
    {
      title: "用搜索快速定位",
      body: "⌘/Ctrl+K 打开搜索，输入事件、原子或来源名；回车后列表只高亮并滚动到那一行（不会过滤掉其它事件），方便对照内置与当前落点。",
    },
    {
      title: "看关系全貌",
      body: "左栏切到「关系图」：左侧事件、右侧原子，连线展示事件→原子的路由；紫色线是被本地/远程规则覆盖的落点，灰色是内置默认。",
    },
    {
      title: "看原子上下游",
      body: "右栏「原子关系」按你实际配置的落点（内置落点 ∪ 规则目标）逐卡展示上游 / 下游原子，数据与「关系图」共用同一张画布拓扑。规则只改画布落点，不改运行状态、异常分类或 N LIVE。",
    },
  ] as const,
});

export function mappingNoMatchText(query: string) {
  return `没有匹配“${query}”的事件或原子。`;
}
