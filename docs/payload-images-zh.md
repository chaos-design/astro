# 载荷内嵌图片：统一识别与性能

本文记录控制台对**载荷里捕获的图片**的处理方式：唯一入口、支持的形态、
各客户端（agent）真实 trace 的验证结果，以及性能优化的前后对比。

## 1. 问题

各客户端把图片存进事件载荷的方式不同：有的是 `data:image/…;base64,` 内联
URL，有的把正文存成裸字段（`base64` / `data` / `uri` …）、MIME 单独放在兄弟
字段。旧实现只认带前缀的 URL：裸字段漏掉后，整条记录被围栏成 JSON，屏幕
上出现十几万字符的 base64 文本墙（真实案例：ZCode 截图工具结果，单字段
178 936 字符）。

## 2. 唯一入口

全部识别收敛在 `src/lib/embedded-image.ts`，四个公开函数：

| 函数 | 作用 |
| --- | --- |
| `findDataImages(text)` | 从展示字符串里取出去重后的带前缀图片源 |
| `findRecordImages(scope)` | 从记录树里取图片源（前缀 URL + 裸 body 两种形态，一次遍历） |
| `replaceDataImages(text)` | 把原始 blob 换成 `[内嵌图片]` 短标签 |
| `markdownWithEmbeddedImages(display, scope)` | 改写展示串并追加 Markdown 图片行 |

约束（与 `docs/conventions-*.md` 一致）：

- **不改写持久化事件**——只处理展示串；Code 视图保留原始载荷。
- **不新增第二套渲染器**——Preview 内容窗格、Agent 步骤正文、相关字段
  （`RelatedValue`）都走这个入口。

## 3. 支持的形态

一次遍历 `findRecordImages` 同时收集两类：

1. **带前缀的内联 URL**：`data:image/<mime>;base64,<body>`，出现在任意字符串
   字段或嵌套 JSON 字符串里（如 WorkBuddy `image_url.url`）。
2. **裸 body 字段**：body 键为 `base64` / `data` / `b64_json` / `image` /
   `imageData` / `image_data` / `blob` / `content` / `uri` / `url` / `src`
   之一；MIME 键为 `mimeType` / `mime_type` / `mediaType` / `media_type` /
   `imageMimeType` / `image_mime_type` / `mime` / `type` 之一。

MIME 解析规则：

- 兄弟 MIME 字段值匹配 `image/*` 且在 `CAPTURED_IMAGE_MIME_TYPES` 白名单内
  （`captured-image.ts`），用它；
- 没有兄弟 MIME（或 `type` 只说 `"image"`）时，按 body 前导字节魔数推断：
  `/9j/`=jpeg、`iVBORw0KGgo`=png、`R0lGOD`=gif、`UklGR`=webp、`PHN2Z`=svg+xml；
- 两者都没有 → 不识别，按普通字段处理（不产生误报）。

结果统一归一化为安全 data URL；去重按源。

## 4. 性能设计

- **单次遍历**：`collect` 一遍走完 payload 树，同一趟里处理前缀 URL 与裸
  body，不再对整棵 payload 做 `JSON.stringify`（旧路径每个 Preview 行都会
  全量字符串化 300KB+ 的载荷再跑正则）。
- **常量时间门控**：裸 body 先查前导字节（魔数或兄弟 MIME），命中才跑全串
  base64 校验；非图片的长文本（模型推理正文等）在 `mimeFromBody` 就退出。
- **`consumed` 集合**：被父记录处理过的 body 不再作为独立字符串子节点二次
  扫描——18 万字符的 body 只扫一遍。
- **深度上限 24**：防异常深层嵌套。

## 5. 各 agent 真实 trace 验证

以 `~/.astrox/<agent>/` 全量 `events.jsonl`（393 个文件、约 16.5 万事件）
用**当前实现**扫描，识别命中情况：

| Agent | 事件数 | 图片事件 | 图片数 | >100KB 事件 | MIME 分布 |
| --- | ---: | ---: | ---: | ---: | --- |
| opencode | 71 465 | 162 | 166 | 119 | jpeg 98 · png 59 · svg 9 |
| workbuddy | 62 597 | 733 | 733 | 400 | png 582 · jpeg 151 |
| zcode | 30 100 | 441 | 449 | 412 | jpeg 382 · png 67 |
| pi | 2 806 | 0 | 0 | 0 | — |
| deepseek | 120 | 0 | 0 | 0 | — |
| generic | 4 | 0 | 0 | 0 | — |

各客户端的图片记录形态（已确认全部命中）：

| Agent | 形态 | 识别路径 |
| --- | --- | --- |
| opencode | `tool_response[].uri`（带前缀 data URL）+ 兄弟 `mime` | 前缀 URL；`uri`/`mime` 均在键表 |
| workbuddy | `tool_response[].image_url.url`（带前缀 data URL） | 前缀 URL（嵌套在 `image_url` 下） |
| zcode | `toolResponse`：`base64` + `mimeType`；`content[]`：`type:"image"` + `data` + `mimeType` | 裸 body + 兄弟 MIME；魔数兜底 |
| pi / deepseek / generic | 当前 trace 无图片载荷 | 形态键表已覆盖（pi 的 content 文本字段不误报） |

验证方法：`findRecordImages` 直接对真实 `payload` 运行（扫描脚本见
§7），命中 1 348 张图片事件、0 误报（非图片的 `content` 文本字段因魔数
门控不进入结果）。

## 6. 性能对比

基准事件：ZCode 图片事件，payload 约 364KB（单字段 178 936 字符 base64）。

| 路径 | 耗时/次 | 说明 |
| --- | ---: | --- |
| 旧：`JSON.stringify(payload)` + 前缀正则扫描 + 树遍历 | 2.47 ms | 每个 Preview 行一次全量字符串化 |
| 新：单次遍历 `findRecordImages` | 1.01 ms | **约 2.4× 更快**，且命中裸 body 形态 |

全量 trace 上 `findRecordImages` 对图片事件的性能（1 336 次调用）：
平均 0.72 ms，最大 15 ms（最大 payload 事件）；对无图片事件因魔数门控
几乎零开销。

## 7. 证据与复现

- 单元：`tests/embedded-image.test.ts`（各形态 + 魔数推断 + 去重 + 替换）。
- 契约：`tests/payload-view-contract.test.ts` 锁死"唯一入口"约束。
- 渲染验证：真实事件走 Preview 渲染，`<img>` naturalWidth 1600×900、
  `complete=true`，文本墙消失。
- 全 agent 扫描：本文 §5 的脚本可直接重跑（读 `~/.astrox/*/` 下
  `events.jsonl`，逐事件调用 `findRecordImages`）。
