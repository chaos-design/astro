# 原子化映射规则

**原子化规则**（eyebrow `ATOM MAPPING`）把一次捕获的两段规则链——宿主事件 → 规范事件 → 画布原子——变成可见、可自定义、可文件加载的能力。它是全局页面，不依赖打开的会话。

## 入口：独立配置页

控制台画布工具栏的「原子化规则」按钮（网格图标）会在**新标签页**打开 `<控制台地址>/mapping/`（本地 `http://127.0.0.1:5678/mapping/`、GitHub Pages `/astro/mapping/`）。这是专用页面：不加载 trace 流与画布，页头含用法指引与服务地址 / CORS 提示，加载时显示 loading 态。

它渲染与主控制台同一个 `MappingRulesView`，共用 `shared/mapping-rules.cjs` 这一份引擎；规则文档、保存与试算只有一套。独立页不占用根路径 `/`，根页面仍是主控制台。旧版本曾把规则编辑器塞进控制台第四视图的侧栏，已废弃——请从上述按钮进入独立页。

## 三层规则

| 层 | 来源 | 可写 | 默认 |
| --- | --- | --- | --- |
| L0 内置 | `shared/mapping-rules.cjs` 导出的内置表 | 只读 | 恒在 |
| L1 本地文件 | `<ASTRO_HOME>/mapping-rules.json` | 控制台单一写者（服务 `POST /api/mapping-rules`） | 空（无文件 = 纯内置） |
| L2 远程文件 | `mapping.remote` URL，服务侧拉取 | 只读、不写回 | 关闭（未配置 / 未过 allowlist / 拉取失败） |

每条生效规则都带层徽章（内置 / 本地文件 / 远程 URL），来源面板显示路径或 URL、`mtime` / `fetchedAt`、`sha256`、规则数量与诊断信息。

## 规则文档 v1

```json
{
  "version": 1,
  "rules": [
    {
      "id": "oc-stop-failed",
      "kind": "capture",
      "source": "opencode",
      "when": { "event": "Stop", "match": { "payload.status": { eq: "failed" } } },
      "then": { "status": "failed" }
    }
  ]
}
```

封闭性与白名单（校验失败则整份拒绝，不部分应用）：

- `event` / `then.eventName` ∈ `docs/event-protocol-zh.md` §4 的 18 个规范事件名；
- `then.atom` ∈ 原子表 id；
- `match` 为封闭谓词词表 `eq` / `in` / `exists` / `gt`，无表达式、无脚本；**仅采集段（`kind: capture`）支持**：投影段只覆盖 atom 落点（静态表，画布按事件名路由），`when.match` 非空的投影规则会被验证器拒绝，否则画布与映射页预览会对同一事件给出不同结果；
- `then.status` 只写入 `status` 字段，不改变终态 / 失败语义；`then.rename` 只做字段改名，`then.drop` 只丢弃整条。

解析确定性：`specificity` 降序 → 层降序（远程 > 本地 > 内置）→ 规则 id 字典升序，取首条命中。无时钟依赖，结果可重放。`specificity = match 非平凡项数 + 是否有 event + 是否有 source`。

## 两个作用点

- **投影段（读时，恒开）**：生效表叠加到 `getAtomIdForEvent`，只改变画布原子落点。运行状态、异常分类、waiting 判定、N LIVE、同步超时的单一真相源全部不读规则。
- **采集段（写时，opt-in，默认关闭）**：规则引擎已具备 `interpretCapture` / `builtinCaptureRules` 解释器；接入 hook 是独立的可选变更，本版本未启用，host 事件仍按适配器原映射透传。

## 配置

`config.yaml`：

```yaml
mapping:
  rulesFile: null          # 默认 <ASTRO_HOME>/mapping-rules.json
  applyOnCapture: false    # 采集段应用，默认关闭
  remote: null             # URL（支持 ${ENV} 引用）
  remoteOrigins: []        # allowlist；空 = 不允许任何远程
```

环境变量覆盖（沿用 `ASTRO_CORS_ORIGINS` 约定）：`ASTRO_MAPPING_RULES`（本地规则文件路径）、`ASTRO_MAPPING_RULES_URL`（远程 URL）、`ASTRO_MAPPING_REMOTE_ORIGINS`（逗号分隔的 origin allowlist）。

## 远程加载安全

- 只服务侧拉取，浏览器不直接 `fetch` 远程文件——没有 CORS 面，也没有 SSRF 面。
- origin allowlist 显式枚举；未列 origin、回环地址、私有 IP、`*.local` 一律拒绝，原因写入来源面板。
- 仅 HTTPS、512 KiB 体积上限、10 秒超时；未配置 / 拉取失败 / 校验失败时 L2 不参与，页面显示具体状态而非静默应用。

## 服务路由

| 路由 | 语义 |
| --- | --- |
| `GET /api/mapping-rules` | 三层来源摘要 + 本地/远程规则 + 内置投影表 |
| `POST /api/mapping-rules` | 写 L1（单一写者，非法文档返回 400 + diagnostics） |
| `POST /api/mapping-rules/preview` | dry-run 试算，不写文件 |
| `GET /api/mapping-rules/remote` | 远程层来源与缓存文档（未配置返回 404 + 原因） |

## 不变式

规则永不改变运行状态：`exception-events.ts`、`trace-event-kind.ts`、RUN HISTORY live / N LIVE、同步超时策略都不从规则读取。内置规则以 `defaultEventAtomMap` 的逐位差分门禁锁定，无规则文件时所有来源的采集与投影行为与未引入规则前一致。
