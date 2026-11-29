# ASTRO 使用手册

> 默认地址：`http://127.0.0.1:5678`
>
> 所有客户端的默认数据根目录：`~/.astrox`
>
> 说明：本文以 PC 桌面端作为默认且唯一的界面讲解范围。

## 1. 产品用途

**ASTRO** 是 **Agent State Trace & Runtime Observations** 的缩写，中文可理解为
“智能体状态追踪与运行时观测”，与 Astro Web 框架无关。

ASTRO 用于在本机采集、查看和回放编码智能体的运行事件。典型用途包括：

- 查看一次智能体运行经过了哪些提示词、模型、工具、通知和最终回复事件；
- 从执行拓扑理解工具调用、观察结果、记忆、质量门禁和输出提交之间的关系；
- 检查某个工具调用的输入、输出、耗时和原始载荷；
- 回放历史会话，定位失败发生前后的状态变化；
- 在 Trae、Claude Code、ChatGPT、DeepSeek Harness、WorkBuddy 和浏览器客户端之间使用统一事件格式；
- 导入、导出和分享单次运行的 JSONL Trace。

![ASTRO 桌面界面](assets/astro-desktop.png)

图中左右面板均已展开，四个主要区域分别承担以下工作：

| 区域 | 显示内容 | 支持的操作 |
| --- | --- | --- |
| 左侧 `RUNS` | 来源、Session、初始 Prompt、后续 Prompt、事件数、状态、持续时间与模型（上报时） | 展开 Prompt 子运行、切换历史会话、定位单轮执行 |
| 中央画布 | Execution Topology 或 Run Trajectory、原子状态、领域边界与连线路径 | 切换平台和视图、显示 Deep View、选择或定位原子、查看 Flow Guide |
| 右侧 `EVENTS` | 按时间排序的事件日志，以及所选事件的 Overview、Input、Output、Raw JSON | 搜索事件、点击定位、检查工具参数与结果、查看原始载荷 |
| 底部回放 | 当前事件位置、进度与 Live 状态 | 重新开始、上一步、播放/暂停、下一步、拖动定位、切换播放速度 |

界面中的选中态使用青色，运行态使用紫色，完成态使用青绿色，失败或终止态使用红色。
连线颜色与线型分别表示执行、数据、反馈和持久化关系；这些语义可以在
`Flow Guide` 中查看完整定义。

## 2. 环境要求

- Node.js：支持当前依赖和原生 ESM 的当前 LTS 版本；
- 包管理器：通过 Corepack 激活的 `pnpm`；
- 浏览器：支持 ES Module、Web Worker、SSE、ResizeObserver 和现代 CSS；
- 端口：默认使用 `127.0.0.1:5678`。

## 3. 安装与启动

推荐流程：

```bash
corepack enable
pnpm install
pnpm typecheck
pnpm build
pnpm start
```

启动成功后终端会输出实际访问地址和数据根目录。若默认端口被占用，服务会从
`5678` 开始自动尝试后续端口，最多继续尝试 20 个端口。该流程用于运行生产构建
或手动管理服务；直接安装 Hook 后会立即启动并打开控制台，后续新建 Agent
会话时由 `SessionStart` 确保监听页已打开。

开发模式需要同时运行 API 服务和 Vite。Vite 会读取同一组
`ASTRO_HOST/ASTRO_PORT` 环境变量，默认代理到 `127.0.0.1:5678`：

```bash
# 终端 1：API
ASTRO_HOME="$HOME/.astrox" pnpm start

# 终端 2：前端
pnpm dev
```

如需使用 `4320` 等其他端口，两个进程都设置相同的 `ASTRO_PORT`。

## 4. 快速开始

### 4.1 只查看演示数据

在 `pnpm dev` 的 development 模式中，如果真实事件数为 0，控制台会展示一条
示例会话，可直接体验拓扑、轨迹、检查器和回放。test 环境采用相同策略。

示例会话不在打包产物里，而是仓库内的本地资源文件 `data/demo-events.json`：
后台服务读取该文件并通过 `GET /api/demo-events` 返回，控制台再把它转换成事件渲染。
文件中的时间是相对加载时刻的偏移（毫秒），因此这条演示会话始终落在 RUN HISTORY
的小时窗口内；修改文件后刷新页面即可生效，无需重新构建。需要指向别处时用
`ASTRO_DEMO_EVENTS` 指定绝对路径或相对仓库的路径。

服务不可用（例如纯静态部署没有本地服务）时，控制台回退到构建时复制到
`/data/demo-events.json` 的同一份文件；两条来源都失败时保持真实的空状态，并提示
「示例数据不可用」，不会用合成数据掩盖空结果。

`pnpm build` 生成的 production 控制台不会请求、也不会展示 Demo。没有真实事件时保持空状态，
避免把测试数据误认为业务 Trace。

### 4.2 采集当前项目中的智能体

以下命令都需要在 ASTRO 仓库中执行，并先完成第 3 节的构建。

使用原生插件时，先同步插件内置的采集器、服务端和已构建控制台：

```bash
pnpm build:native-plugins
```

然后通过当前仓库的 marketplace 安装 ChatGPT 插件：

```bash
chatgpt plugin marketplace add /absolute/path/to/astro
chatgpt plugin add astro@astro-local
```

Claude Code 可以直接加载原生插件：

```bash
claude --plugin-dir /absolute/path/to/astro/claude-plugin
```

也可以通过当前仓库的 marketplace 安装：

```bash
claude plugin marketplace add /absolute/path/to/astro
claude plugin install astro@astro-local --scope user
```

以下各节介绍直接写入 Hook 配置的兼容安装方式，适用于 Trae 或不支持原生插件的
运行环境。

#### 4.2.1 ChatGPT

将当前用户的 Hook 安装到 `$CHATGPT_HOME/hooks.json`：

```bash
pnpm install-plugins -- --clients=chatgpt
```

使用非默认 ChatGPT Home：

```bash
pnpm install-plugins -- --clients=chatgpt --chatgpt-home=/path/to/.chatgpt
```

安装后重启 ChatGPT，在需要观测的项目中执行 `chatgpt` 并新建会话。实时事件写入
`~/.astrox/chatgpt/YYYY/MM-DD/HH_mm_ss-<sessionId>/events.jsonl`。如需导入已有的活动和归档 rollout：

```bash
pnpm import-chatgpt
```

#### 4.2.2 Claude Code

安装项目级 Hook：

```bash
pnpm install-plugins -- \
  --clients=claude \
  --scope=project \
  --target=/absolute/path/to/workspace
```

该命令写入 `<workspace>/.claude/settings.local.json`。为当前用户的所有项目安装：

```bash
pnpm install-plugins -- --clients=claude --scope=user
```

用户级配置写入 `~/.claude/settings.json`。安装后重启 Claude Code，在需要观测的
项目中执行 `claude` 并新建会话。事件写入 `~/.astrox/claude/YYYY/MM-DD/HH_mm_ss-<sessionId>/events.jsonl`。

#### 4.2.3 DeepSeek Harness

安装官方 `dsh` 后，将 ASTRO bundle 加入需要观测的 profile：

```bash
pnpm install-plugins -- --clients=deepseek --deepseek-profile=web
```

如果 PATH 中没有 `dsh`，安装器会回退到 `npx --yes @deepseek-ai/dsh`。从源码
本地启动的 harness（`pnpm start:web`）没有全局 `dsh`，此时应把 `DSH_COMMAND`
指向启动该源码仓库的包装脚本，避免回退到发布版、写入另一个 `DSH_HOME`。
自定义位置使用 `--dsh-home`，自定义可执行文件使用 `--deepseek-command`。

安装器会在命令结束后校验 `$DSH_HOME/profiles/<profile>/package.json`：只有
`dsh-astro-plugin` 同时出现在 `dependencies` 与 `dsh.profile.bundles` 才算
成功，否则直接报错——命令退出码为 0 并不代表 dsh 已挂载该层。用
`dsh --profile web --dump-config` 确认输出含 `astro-trace` 后重启 `dsh web`；
仍无事件时检查 `$DSH_HOME/logs/startup-*.log` 中 `astro-trace` 的状态。
事件写入 `~/.astrox/deepseek/YYYY/MM-DD/HH_mm_ss-<sessionId>/events.jsonl`。

#### 4.2.4 Trae

安装项目级 Hook：

```bash
pnpm install-plugins -- \
  --clients=trae \
  --target=/absolute/path/to/workspace
```

该命令写入 `<workspace>/.trae/hooks.json`。在 Trae 中重新打开或重新加载该工作区，
然后新建 Agent 会话。事件写入
`~/.astrox/trae/YYYY/MM-DD/HH_mm_ss-<sessionId>/events.jsonl`。

#### 4.2.5 查看运行记录

默认情况下，安装器会立即启动并打开控制台。重载或重启客户端后，
`SessionStart` 会先记录当前 Agent 会话，再检查
`<data-root>/dashboard-<port>.pid`；控制台未运行时后台启动服务。是否自动打开
页面取决于「预览页是否曾被打开过」——服务端在控制台页面接入事件流的瞬间把该
状态记录到数据根目录的 `preview-state.json`：从未打开过则打开已选中当前会话的
实际地址（服务已在运行时由 Hook 补开一次），打开过之后不再重复弹出标签页。
若 `5678` 已占用，浏览器会打开自动选择的后续端口。

需要手动管理进程时，关闭自动启动并任选一种方式运行：

```bash
ASTRO_AUTO_OPEN=0 pnpm start
# 所有客户端共用用户级运行时和数据根目录
node ~/.astrox/plugins/astro/server/server.mjs
```

在 **Run History** 中选择会话，再选择匹配的平台。即使控制台停止，Hook 仍会继续
采集；控制台只负责界面和 SSE 实时更新。长期禁用自动启动时，在客户端进程环境中
设置 `ASTRO_AUTO_OPEN=0`。

执行 `pnpm install-plugins` 可一次安装三类基于 Hook 的客户端，并保留已有 Hook
命令；DeepSeek bundle 需通过 `--clients=deepseek` 显式安装。使用
`--no-migrate` 跳过旧数据迁移，或使用 `--astro-home=/path/to/.astrox` 修改数据根目录。

### 4.3 部署预览页面（Vercel / GitHub Pages）

控制台是纯静态页面，可以部署到 Vercel 或 GitHub Pages，在浏览器里实时查看
**本机**的 Agent 运行：页面本身在云端，数据始终来自你电脑上的 ASTRO 服务。
完整的部署参考（CORS、数据目录、`astrox` 命令、故障排查）见
[部署指南](deployment-zh.md)。

当前两条线上地址：**在线预览（GitHub Pages）**
<https://chaos-design.github.io/astro/>（追加 `?demo=1` 加载示例数据，免安装
体验）；**在线文档（Vercel）** <https://astro-site-cyan-five.vercel.app/>。
部署页默认连接 `http://127.0.0.1:5678`，需把部署域名加入服务的 CORS 允许列表
（见下文）。

部署方式：

| 途径 | 做法 |
| --- | --- |
| Vercel | 仓库根目录的 `vercel.json` 已配置：构建控制台与文档站并合并输出（文档站在根路径，控制台在 `/console/`），导入仓库即可，无需额外设置 |
| GitHub Actions | `.github/workflows/console-preview.yml` 在 push/PR 时构建控制台并上传 `console-dist` 构件；推送到 `main`、`feat/**`、`feature/**`、`fix/**` 或 `hotfix/**`（前缀匹配）会自动把当前分支构建发布到 GitHub Pages，在途分支即可拿到线上预览地址；也可以手动运行 "Deploy console preview to GitHub Pages" 发布其他分支（同一站点被最近一次触发覆盖） |
| 任意静态托管 | `pnpm build` 产出 `dist/`（相对资源路径），直接托管即可 |

部署页默认连接 `http://127.0.0.1:5678`，也可以用 `?api=<地址>` 指定（会保存到
浏览器本地 `ASTROX_API_BASE`，之后无需再带参数；传 `?api=` 空值可清除）。本机
服务地址以启动时打印的 URL 为准，端口变化时同样用 `?api=` 指向。

页面能连上本机服务需要两件事：

1. **服务已启动**：插件安装后首轮问答会自动启动；或手动 `pnpm start`。
2. **服务允许该页面来源**：默认关闭跨域（与历史版本行为一致）。在启动服务的
   环境里设置允许列表后重启服务：

   ```bash
   ASTRO_CORS_ORIGINS="https://<你的部署域名>" pnpm start
   ```

   Hook 启动的已安装运行时没有终端可传变量，把允许列表写进
   `~/.astrox/plugins/astro/config.yaml` 的 `server.corsOrigins`（或同一目录
   `.env` 的 `ASTRO_CORS_ORIGINS`），再在「设置 → 关于」里重启本地服务；配置随
   服务一起加载，之后每次启动都生效：

   ```yaml
   server:
     corsOrigins:
       - https://chaos-design.github.io
   ```

   多个来源用逗号分隔；`/api/health` 返回的 `corsOrigins` 字段可确认当前配置。
   Chrome 还要求服务应答 Private Network 预检（`Access-Control-Allow-Private-
   Network`），服务在允许列表命中时自动返回。

连上之后的行为与本机打开完全一致：Agent 问答产生新事件时，插件写入本地
JSONL，服务通过 SSE 推送给页面，RUN HISTORY、拓扑与轨迹实时更新；断线自动
重连并补齐快照。首次快照只包含控制台当前时间范围（默认最近 3 小时）内的事件，
更早的历史由 `LOAD EARLIER` 用更大窗口重新拉取；因此本机历史再多，服务也不会在
首屏一次序列化全部事件，实时事件不会排在一次巨大的传输后面。

关于示例数据：随构建产物一起发布的 `data/demo-events.json` 也存在于部署输出
里（`deploy/console/data/demo-events.json`），可由本机服务经 `GET /api/demo-events`
读取。部署页是生产构建，默认**不**把这份示例数据当作捕获证据渲染（`shouldShowDemo`
仅在 development/test 自动生效）——预览页默认始终展示你本机的真实 Agent 运行。

如果本机还没有数据、想先在部署页里体验控制台，可以显式带上 `?demo=1`
（如 `https://<部署域名>/console/?demo=1`）打开示例会话：页面会经由配置的
本地数据地址（`?api=`，缺省 `http://127.0.0.1:5678`）读取示例数据，或在服务
不可用时回退到部署产物自带的静态副本，并在顶栏下方常驻一条「示例数据」横幅，
明确当前看到的是示例而非真实捕获。这是**显式开关**，不是隐式回退——去掉参数
即回到真实的空状态。示例会话也始终只在无真实事件时渲染，绝不覆盖捕获数据。

安全提示：`ASTRO_CORS_ORIGINS` 就是你本机轨迹数据的跨域读取边界，请只列自己
控制的部署域名，不要写 `*`。页面地址必须是 `https://` 或本机地址；浏览器把
`127.0.0.1` / `localhost` 视为可信来源，因此 HTTPS 页面可以读取本机 HTTP 服务。

## 5. 界面导览

### 5.1 顶栏

- `ASTRO`：产品标识。
- 菜单按钮：导入、导出和清空事件。
- `ASTRO EVENT STREAM`：当前来源与事件总数。
- Search History：打开全局历史搜索；快捷键为 `Cmd/Ctrl + K`。
- 状态：
  - `connecting`：首次连接事件流中——首次加载时快照还没到，这一状态表示「正在连接」，
    而不是连不上；
  - `accepted`：已连接 SSE，但还没有事件；
  - `synced HH:MM:SS`：已连接，后面是最新事件的采集时间；
  - `offline`：连接曾建立后断开，列表可能不是最新的；
  - `demo`：development/test 且无真实事件时展示本地示例数据集
    （`data/demo-events.json`，由服务读取后经 `GET /api/demo-events` 提供）。
- 右侧图标自左向右依次是设置（齿轮）、主题、GitHub：GitHub 始终在最右端，因为它是
  顶栏里唯一会离开控制台的入口。
- GitHub 图标：在新标签页打开本项目的 GitHub 仓库
  （`https://github.com/chaos-design/astro`）。
- 设置图标（齿轮）：打开设置，配置默认时间范围和 Live 筛选。
- 主题：浅色、深色、跟随系统；选择保存在 `ASTROX_THEME`。
- 服务状态胶囊（显示本地服务运行时长）：点开是本地服务卡片，列出控制台/服务版本、
  各客户端的采集插件版本、进程信息、会话计数、数据目录和「重启本地服务」。采集插件
  版本里同一客户端出现两个版本或 `v旧(未标记)` 与新版并存时标黄，并提供「复制重启指令」
  按钮（opencode 复制 `opencode service restart`，Pi 提示重开会话）；按钮只复制命令，
  不会替你重启进程。服务还活着时重启按钮走
`POST /api/restart` 原地重启；服务不可达时按钮改为「复制启动命令」，复制
`pnpm service:up --port=<当前端口>`——浏览器不能在本机拉起进程，这条命令是脱离
HTTP 的带外启动入口。运行时长跟随同步暂停：同步按
  上限停止（`paused`）时这里也停止计时，恢复同步后从暂停时的读数继续，重启本地
  服务则从新进程重新计时。数据目录右侧的「更改」可以填入
  另一个已存在的绝对路径（支持 `~/`），「保存并重启」会把它写入安装运行时的
  `.env`（`ASTRO_TRACE_DIR`）并重启服务；新进程从该目录读取轨迹，录制器之后的会话
  也写入这里。

### 5.2 全局历史搜索

点击顶栏 Search History 或按 `Cmd/Ctrl + K`，可以搜索浏览器已经加载的全部事件，
而不只限于当前 Prompt。初始时间范围取设置里的「默认时间范围」，默认最近 3 小时；
在弹窗内改动只影响本次搜索。弹窗打开时会**默认关联当前页面选中的智能体**：Agent
筛选已预选到该智能体，结果即为「这个智能体的历史」而非整台机器的历史；在弹窗内
改选其他智能体仍只影响本次搜索。

筛选条件包括：

- 最近 1、3、6、12 小时、最近 1 天、今天、昨天、最近 3、5、7 天或自定义日期；
- 一个或多个智能体：列表只包含已配置的智能体，其他来源（browser、generic、自定义
  HTTP 采集器等）统一归入末尾的 **Others**，不再各自占一项；
- 一个或多个运行状态；
- 一个或多个事件分类。

不同筛选组之间取交集，组内多选取并集。文本匹配不区分大小写，同时支持精确子串与
有序模糊匹配；结果列表滚动时自动分批继续加载——追加批次只渲染新行、以低优先级
调度，长列表滚动不触发整表重渲染。搜索框右侧的上/下箭头可快速跳到结果列表的顶部
与底部；到头的方向按钮置灰，滚动或结果变化后自动更新。

![全局历史搜索弹窗](assets/history-search.png)

选择结果后，界面会在可用时切换到对应平台，选中所属 Session、Prompt、精确事件与
映射原子，退出回放，打开 History 与 Events，并分别定位拓扑节点和 LOG 行。全局
History 搜索只覆盖浏览器已加载数据，与服务端 `/api/search` 是两个独立入口。

### 5.3 左侧 Run History

首次打开（或刷新）时，面板先画出 4 行占位骨架，标题第二行显示 `loading…`，而不是
先报 `0 runs` 再跳变。历史很大时骨架会停留到快照处理完成为止，这段时间里列表、画布和
LOG 都不会先闪一次「空」。

列表先按所选智能体收窄，再套时间窗口——智能体是外层筛选，两步取交集才是列表内容。
窗口长度取设置里的「默认时间范围」（默认最近 3 小时，可选 1 小时到 7 天），起点以
**最近一条消息**为终点向前推：隔夜或长时间空闲后打开控制台，看到的仍是上一次会话前后
的消息，而不是空列表。窗口放不下更早的记录时，底部出现 `LOAD EARLIER`，点击或滚动到
底部会把窗口翻倍（3 → 6 → 12 → 24 → 48 小时），直到没有更早的消息。服务端只下发
**当前窗口**内的快照（正在执行会话的全部事件始终包含），所以历史很大时首屏也不会
先传全量；`LOAD EARLIER` 会用更大的窗口重新订阅并替换已加载的事件，而不是只在本地
翻倍。深窗口快照到达前按钮变成带旋转图标的 `LOADING…`（禁用并标记忙碌，屏幕阅读器播报同一句）；收到 `ready` 才清除，因此点击不会像没反应。只在这一处显示加载态（图标与文案在按钮块内居中），不再额外加一行提示。加载中
再次点击或滚动到底部不会重复翻倍、重复订阅。

正在执行的消息不受窗口限制，始终显示并置顶——同样只限当前所选智能体。工具级失败（一次调用出错、一次被拒的步骤）只在该步骤上显示失败徽标，不会把仍在执行的消息改成「失败」再被下一条进展翻回「执行中」——状态、N LIVE 与完成提示音因此不再反复闪烁；真正的轮次失败或中断仍给出终态。父行的时长是从第一条消息发出到最后一条执行完的累计时间，可以超过 24 小时；每条子消息只计自己从发出到结束的时长。同时执行多条时，
按「最新一条消息的开始时间」排序：最后开始执行的消息在最上面；一条消息执行期间它的位置
保持稳定（不会随事件到达来回跳动），只有当某条消息发出新 prompt 时，它才会升到最上面。已完成的消息则按最后一次执行时间排序：一个几天前发起、但刚收到并完成后续消息的会话，会升到那些只是「开始得更晚」的会话之上——列表看的是最后活动，不是会话最初的时间。
别的智能体正在执行的消息不会出现在这个列表里；它们由顶部的智能体下拉框提示：正在运行的
智能体名称右侧有一个呼吸圆点，切过去就能看到那条消息。切换智能体时，画布、LOG 与列表一起落到
新智能体的运行上：如果它此刻有正在执行的消息，就定位到那条 Live 消息（底部 Live 按钮
默认高亮），而不是最新完成的消息——恢复运行的会话可能几天前才发出第一条 prompt；没有
Live 消息时才落到最新一条。底部 Live 按钮从非实时状态点击时也走同一选择逻辑。

面板头部右侧的 `N LIVE` 胶囊是一个可切换的 Live 筛选：

- 开启时列表**只保留正在执行的消息**：筛选范围是所选智能体的全部历史，**不受默认
  时间范围限制**——即使在设置里把范围改成 1 小时，几天前开始、刚刚又被追问的会话
  同样会出现；已完成的消息不再列出。开启时面板标题第二行会变成「全部历史」标签，
  胶囊也转为深色实心（浅紫文字），雷达图标保留；未开启时是浅色描边胶囊。两种状态
  一眼可分，用来区分「筛选已开启」和「只是有消息在跑」。
  执行中的消息置顶、自动展开并滚动定位；发送新消息时，新进入执行状态的那条消息会被
  自动定位，不需要再翻列表。
- 没有正在执行的消息时胶囊显示 `0 LIVE`，列表为空，并提示「当前没有正在执行的消息」
  以及如何退出筛选。这是筛选的正常结果，不会退回到完整历史。
- 关闭时回到默认时间窗口，`LOAD EARLIER` 恢复可用。
- 选择保存在 `ASTROX_RUN_HISTORY_LIVE_VIEW`，默认关闭（也可在设置里改默认值）：
  筛选可能一条都匹配不到，所以默认不开启，避免打开控制台就看到空列表。

顶栏的状态标记说明事件流本身的状态：

- `synced HH:MM:SS`：事件流已连接，后面是最新事件的采集时间；`accepted` 表示已连接但
  还没有事件；
- `connecting`：首次连接中。快照尚未到达时不会再显示成 `offline`——"还没连上"和"连不上"是两件事；
- `restarting` / `reloading`：正在重启本地服务或正在重新加载完整快照。它不是断开，完成后会自己回到 `synced`；
- `offline`：连接已断开，列表可能不是最新的，浏览器会自动重连；
- `paused`：已到「最长同步时长」（默认 8 小时，见设置 → 运行历史），控制台**主动停止**
  接收新事件，以限制长时间挂着的页面不断累积内存。点击这个标记会用当前快照重新同步
  并重新计时，`重启本地服务` 同样有效；把「最长同步时长」调得比已同步时间更长（或设为
  `off`）也会自动恢复。停止时会弹出一条提示，说明原因与恢复方式。

**重启本地服务之后**，控制台会丢弃续传游标、按当前筛选（智能体 + 默认时间范围 +
Live 筛选）重新拉取完整快照，并把选中项落到这个筛选下的最新消息上：服务停着的时候
新写入、删除或改写的会话都会反映到列表里。历史其实没有变化时，服务端只回一条
「与已有快照一致」的确认，页面不会重新传输 14 MB 的 JSON，列表与画布保持原样。

每个父行代表一个会话，显示：

- 状态：运行中、完成或失败；
- 会话标题：优先取第一条用户提示词；
- 开始时间；
- 来源平台；
- 持续时间；active 会话每秒刷新，默认最多增加到 24 小时，到达阈值后显示为
  `terminated`；
- Prompt 数量；
- 缩略会话 ID。

包含多条 Prompt 的会话在选中时自动展开，子行依次标记为 `INITIAL`、
`FOLLOW-UP 01`、`FOLLOW-UP 02` 等。每个子行显示该 Prompt 的标题、状态、开始
时间、持续时间、事件数和缩略 Prompt 事件 ID；会话行显示最后一条消息所用的
模型，子行各自显示本条消息的模型——客户端上报过运行所用模型时，对应行在
`AGENT` 标签旁多一个 `MODEL` 标签（悬停卡片同步显示）：pi 与
deepseek 的 `AgentMessage` 携带结构化 `model`/`provider`，opencode 的 step
通知携带 `model`（更早的数据从消息文本解析），ZCode 在 `SessionStart` 上报
会话所用模型（会话中途切换模型时，后续消息显示的仍是会话起始模型）；
一条运行内切换过模型时显示最后一次。未上报模型的客户端（如 claude、
chatgpt 的 Hook）不显示该标签，与「没有模型」不加区分。一个 Prompt 子运行从对应
`UserPromptSubmit` 开始，到下一条 Prompt 之前结束。行内的 `STATUS`
标签在异常结束时附带结束原因：标签上只显示**一行省略的原因摘录**（宿主详情可能
是很长的堆栈或 JSON，折行会把小标签撑成多行方块），完整的原因与宿主原文在悬停
卡片的 `STATUS` 行里保留（该行最多显示三行，悬停可看全文）。

点击子行会把它设为当前诊断范围；点击父行会选择最新 Prompt。界面同时只展开一个
会话层级，子列表按实际内容测量高度（上限 300 px，两条消息这类短线程会完整展开），
超出后独立滚动，选中项会自动保持在可见区域。展开与收起以动画过渡，收起的子列表
不占用任何空间；只有一条消息的会话没有子列表（父行就是这条消息本身）。左侧面板可
收起为 `RUNS` 轨道，为中央拓扑释放更多桌面空间。
展开状态写入 `ASTROX_HISTORY_OPEN`，刷新后恢复。

### 5.4 中央工作区

中央区域使用当前选中的 Prompt 子运行，并提供两种视图：

- **Execution Topology**：按领域展示原子节点和正交连线；
- **Run Trajectory**：按轮次和 Input / Model / Tools 泳道展示实际事件步骤。

工具栏功能：

- 平台语义：ChatGPT、Claude Code、Trae，以及其他已配置的智能体，外加末尾的
  **Others** 兜底项；
- 拓扑/轨迹切换；
- 原子与连线指南；
- 全部原子/仅运行时原子切换；
- 打开右侧事件面板。

平台切换不会修改原始事件，只改变拓扑的运行时上下文。所有受支持的平台当前使用稳定
一致的 27 原子语义。
平台选择写入 `ASTROX_PLATFORM`。

### 5.5 右侧事件面板

上半部分是 LOG：

- 最新事件显示在前；
- 每行事件键前有一个 `TYPE` 徽标（`SYSTEM` / `MODEL` / `TOOL` / `MEMORY` /
  `RESPONSE` / `TRACE` 等）：它取的是**该行主原子的类型数据**——原子的 `key`
  与经投影层归一化的 `kind`，再映射成一张封闭的短标签表。它不是事件名，也不是
  payload 里的字段；轨迹行徽标与悬停卡片的 `TYPE` 用的是同一份数据，三处永远
  一致。徽标颜色取自该主原子的 `tone`，与画布上同 id 的节点共用一份色表
  （Input 蓝、Model/思考紫、Tool 琥珀、Reply/Session 青、Signal 粉），便于把
  LOG 行与画布节点一眼对上。一条 LOG 事件会投影成若干原子，行上只显示主原子
  （`getAtomIdForEvent`，也就是点击该行时画布高亮的那个），避免一行堆满标签。悬停徽标会写出
  `原子类型 <标签> · <key> / <kind>`；例如 `tool.result` 原子的职责归类为
  `context`，因此显示 `MEMORY` 而不是 `TOOL`——TYPE 表示原子的职责分类，不是
  工具名或事件名；
- 按 Turn 分组，轮次分隔条只显示轮次序号（如 `05`）；轮次号优先采用来源自己
  上报的编号（如 DeepSeek 的 `data.turn`，恢复的会话可能从 5 开始），来源没有
  编号时按提示词和事件顺序推断，每个 Prompt 子运行内从 1 开始；一个轮次只出现
  一条分隔，不会在同一条消息里来回跳号；
- 可搜索当前 Prompt 子运行事件的任意序列化字段；输入即时生效，过滤在后台跟进
  （长会话下连续输入不卡顿，序列化结果已按事件缓存）；
- 点击事件可选择，再次点击同一事件可取消；
- 定位按钮会切回拓扑并聚焦当前映射原子；
- 头部右侧的上/下箭头分别回到最新事件、滚动到最底部，只在对应方向还有内容时出现；
  这两个控件在头部而不是浮在列表上，因此不会遮住列表顶部的原子；
- 已闭合的成对事件（如 `PreToolUse` 与其 `PostToolUse` / `PostToolUseFailure`）
  的起始与结束两条记录都会显示同一个「成对耗时」徽标（开始→结果的时长）；
  不成对的事件（单独的 `Reasoning`、尚未有结果的调用）不显示徽标。徽标文字与
  轨迹一致，按递进单位（`ms/s/m/h/d`）显示并带同一套「时长色阶」。
- 成对徽标旁有一个**成对关联标记**（链式图标 + `#<另一半的 LOG 行号>`，如
  `#027`）：例如 LOG 的 `#027`（START）与 `#029`（END）是一对，`#027` 行上
  的标记是 `#029`、`#029` 行上的标记是 `#027`，两行互相指向对方，不用悬停
  就知道「谁和谁是一对」。标记只显示行号；配对所属的轮次、轮次内第几对等信息
  在悬停提示里给出。`#027` / `#029` 就是行首打印的 LOG 行号，不是配对序号
  或哈希。轨迹里对应原子用同一套标记；把鼠标停在标记上，还会显示轮次内第几对、
  双方行号（如 `#027 ↔ #029`）以及点击将定位的行号。点击标记会立即选中并定位到
  配对的另一半，同时在 LOG 与轨迹列表中居中该行；选中其中一半时，另一半在两边
  都会以紫色描边高亮。标记清空日志搜索条件后再定位，因此被搜索过滤掉的另一半
  也能被找到。

下半部分是检查器：

- `Overview`：状态、来源、类型、时间、工具、调用 ID 等；
- `Input`：工具输入或提示词；Prompt 与 `user.question` 事件（用户提问、
  `AskUserQuestion`、`Notification` 提问）提供 `Preview` / `Code` 两种视图：
  `Preview` 把问题内容按真实渲染效果显示——markdown 源先经过校验再渲染为富文本
  （标题、列表、代码块等），并去除可执行内容；校验失败或空内容回退为原文显示，
  结构化问题还会把捕获到的选项渲染成选项列表；计划批准（如 ZCode 的
  `PermissionRequest` + `ExitPlanMode`）没有 questions 数组，此时 `Preview` 会把
  `tool_input.plan` 的 Markdown 计划渲染为 `Plan` 段落；计划批准对应的
  `Pre/PostToolUse` 工具行也按内容识别显示 Plan 预览，但显示键仍是
  `tool.call` / `tool.result`，不改变投影、等待态与拓扑计数；`Code` 显示原始载荷；
- `Output`：工具结果或回复（与全局浮层共用同一内容管线，可在 Preview / Code 间切换，文件、命令与图片按特色形态展示）；
- `Raw`：完整标准化事件；
- JSON 复制按钮：复制当前结构化数据；
- 放大按钮：选中 `Input` / `Output` / `Raw` 时，检查器头部右侧的放大图标打开**全局浮层**，在更大的区域展示同一份载荷。浮层顶部有 `Agent` / `Preview` / `Code` 三态切换（默认 `Agent`）：`Preview` 拆成**两块区域**——左侧「原子内容」是该原子真正携带的文本（载荷里带结构化 `questions` 列表时——无论该行显示键是不是 `user.question`——都渲染与客户端一致的问题、选项与答案列表；其余载荷按 Markdown 渲染），右侧「相关数据」列出与该原子关联的时间戳、路径、会话/工具 ID 以及注释、说明等字段（注释优先显示；对象数组保留形状——每个元素自带一行带下标的分组行，如 `questions[0]`、`options[1]`，成员缩进排在其下，重复出现的同名键各归其位，只有不在数组元素内的注释才浮到顶部）；内容是代码（含 JSON）时用 highlight.js 做代码高亮，Markdown 则按标题/列表/任务清单渲染，渲染前经过 HTML 清理去除可执行内容。带语言的围栏块在代码上方右对齐显示**语言徽标**（徽标画在滚动的代码块外，宽代码横向滚动不会带走它，未注明语言的围栏不出徽标）；高亮 token 覆盖各语法实际产出的全部类——关键字紫、字符串青、常量琥珀、函数/类型/XML 标签名与 json·yaml 键用专属的天蓝 accent（不再落在与正文几乎不可分的近白上），diff 行带红/绿底色，注释灰斜体；列表显式恢复圆点与编号（全局 reset 与 flex 布局曾把它们静默吞掉，嵌套层改用空心圆），任务清单用复选框替换 marker（复选框与勾选行的左侧 done 标记都用主色 cyan；每行是普通 `div` 而非 `<li>`，不再被列表符号重复标记），h2 带下划线、标题按 em 随浮层字号缩放，行内代码 0.92em 不撑行高且比正文亮半档，表格为塌陷边框 + 表头底色 + 偶数行斑马纹，引用块带紫边与浅紫底色，删除线文字退灰。两者的判定互不越界：带标题、列表、强调、链接或围栏的**文档按文档渲染**——正文自动换行，文档内部自带的代码块仍高亮并可在块内横向滚动，宽表格同理——不会因为其中一行像代码（计划里勾勒的 `export type …`）就把整篇变成横向滚动的等宽墙；只有以代码为主的内容（JSON、diff、XML、脚本、命令行）才整体围栏高亮；每行的预览准备一次后按事件 ID 缓存（按打开浮层的标签页分域），在左侧列表间切换为查表，不再重复解析 Markdown。工具返回值会先在任意层级找出真正的捕获结果（`captured`、`tool_response`、`output`、`result`、`tool_input` 里的 `plan` 及其嵌套内容）并直接按文本渲染，因此 Markdown 结果是真正的标题/列表/任务清单/代码块而不是字段名与 JSON 串；JSON 结果放进代码块以启用高亮。孤立文本字段（消息、输出、计划原文）直接作为 Markdown 显示；没有单一文本的结构化结果按可读字段行展示；检查器包装的 `{ contract, captured }` 只预览 `captured`，拓扑元数据不进入浮层。`Code` 是一棵**带行号、可折叠的 JSON 树**（不是平铺的着色文本）：左侧行号栏随折叠重新编号；对象 / 数组节点点箭头即可折叠为 `{… N keys}` / `[… N items}`、再点展开，叶节点保留 token 着色，右上角一键复制整份 JSON。每一行都预留折叠箭头的槽位（不可折叠行用隐藏占位对齐），嵌套层级因此不会排到父容器的左面；主检查器的 `Input` / `Output` / `Raw` 标签复用同一棵树，定高面板里树自带滚动条（不再被裁掉滚不动）。没有可预览文本时给出提示，可切到 `Code` 查看原始载荷。Escape 或点击遮罩关闭浮层。浮层左侧是本次运行的**消息链路**，与 LOG 列表同一数据规范：本次运行 LOG 里的每一个事件一行，按 LOG 的轮次分隔符分组、倒序渲染（最新在最上、最早的在最下），每行带着它在 LOG 里的行号；点选任一行即跳到那一步的载荷。列表与画布、LOG、检查器共用同一个选中态——在弹窗里点选后，主控制台也会切到该事件，不会出现弹窗高亮 A、画布停在 B 的错位。当前选中的行在列表中高亮并带 `aria-current`。每一行就是 LOG 行本身——`#序号`、紫色 TYPE 徽标、事件键（完整显示，不截断）、时间（日期 + 时钟）、动作与摘要、成对工具调用的耗时徽标（按阶梯取最小诚实的单位：10s 内保留精确毫秒如 `12500ms`，10–60s 用秒如 `12.5s`，60s–60min 用「分+秒」如 `2M30s`，超过 60min 用「时+分+秒」如 `1H25M30s`，零分量省略），以及指向另一半行号的成对标记——什么时候做了什么、做了多久，在弹窗内即可完整复现；方向键与 Home/End 可以在行间移动焦点。栏头是**一行**：搜索框、常驻并预留宽度的上/下跳转按钮（到头置灰）与 Live 开关；浮层标题统一为「事件载荷检视 · 输入载荷 / 输出载荷 / 原始数据」，不再用原始原子名拼标题；标题左侧显示该运行的智能体标识（平台图标 + 名称，来自 `getAtomPlatformConfig`）与捕获到的客户端版本，让「这是哪条消息、哪个客户端」直接落在浮层头部。列表有自己的搜索框（栏内局部状态，带清空按钮）：输入关键字按事件键、动作、摘要**以及载荷内容**过滤链路，某轮全部未命中时该轮分隔符随之消失；扫过指针不改变行样式，选中行以更大的字号和更亮的选中底色标出。运行状态仍为 RUNNING（含 STALE 静默标记）时，栏头的 **Live** 开关保持可点：点击跳到该消息的最新事件并进入跟随位姿——真正执行中的消息会持续跟随最新原子（新事件出现时选中行保持在视口内，开关带呼吸灯）。跟随推进替换右侧预览时**保留你当前的阅读位置**——流式输出的消息每约 800ms 落一条新快照，正文在你脚下增长，正在读的那一行不会跳走；只有在左侧链路里**点选的行**才回到顶部重新打开。点任意行即固定当前载荷不再前进。已结束的运行（或示例数据）开关呈禁用态并说明原因。浮层是全局的（渲染到 document body），但列表范围仅限当前运行，且内容始终跟随那一个选中态。点选一行后，右侧「原子内容」展示**该行自己事件的核心信息**（记录器归一化写入的空 `tool_input: {}` 占位不算内容，不会遮住工具调用真正的参数）——工具调用行显示参数、结果行显示真正的结果（Edit 类改动渲染为高亮 diff）、提示词行显示原文；输出侧没有响应文本的行（提示词提交、仅承载思考的行）回退预览它自己的载荷，同一行在任何界面都显示行摘要所指向的真实数据，不再渲染 `{message: null}` 空壳；Markdown 列表、代码、选项列表按数据类型渲染并高亮，代码字符串按推断语言围栏高亮（注册的高亮语言集已扩到约 26 种——json / diff / xml / yaml / bash / python / ts / js / c / c++ / go / rust / java / sql / css / …，并按捕获文件路径的扩展名选语言，因此 C/C++、Go、Rust、Java、SQL、CSS 等捕获文件也能正确着色），字段名标签不出现在正文里；`Read` 工具返回的带行号文件转储（`N→内容`）识别为两栏渲染——左侧保留原始行号、右侧为去前缀源码，捕获文本本身不被改写。没有可直接预览正文的载荷以剥掉元数据键的高亮 JSON 兜底，切换行时内容随之更新。右侧「相关数据」默认折叠（正文最多显示约 200px，标题行有「展开 / 收起」开关，向下展开、可再次收起）；两个窗格的标题（原子内容 / 相关数据）钉在窗格顶部，正文在标题下滚动。

默认 `Agent` 视图把同一次运行的事件序列按 Agent 真实产出分组呈现：每个 `Reasoning` 独立成默认展开真实思考内容、可折叠的思考块（不做二次聚合；文本来自 hook 实际写入的 `message` / `summary` / `content`，不再是占位符），同一 `messageId` 的流式累积快照与最终消息合并为一条可展开 Markdown 的回复并标注「N 个流式快照已合并」，工具结果卡片直接展示配对 `PreToolUse` 捕获的 command（只读派生，不从工具名编造）与真正的返回结果、成对耗时，提问渲染为问题/选项/答案卡片；其他事件保留为通用事件步骤，链路不丢项。四类内容用各自的强调色区分（思考紫、回复青、工具琥珀、提问蓝），正文统一经 `contentToMarkdown` 按内容形态处理：代码与命令按语言高亮，普通文本按 Markdown 文档渲染，不另写解析器。不带选项的单行命令（`pnpm build`、`git status`、`npm run build`）也算代码；shell 高亮给整条命令（动词、子命令、参数）上色，不再只染第一个词；工具返回的字符串结果是正文而不是元数据，工具结果卡片的语言徽标与正文围栏同源、stdout 同样按代码渲染。前缀校验失败时保留每一步并给出诊断，不静默丢弃。提问仍复用同一套只读预览或当前可答表单，是否可答由既有交互状态决定；点击任一步骤与左侧 LOG 行共用同一选中态并即时定位。只要最新消息完全移出可视区超过 64px，底部中间就出现带旋转图标的「回到最新消息」按钮，与滚动方向无关（向上滚、向下越过头、程序定位到更早步骤都一样；最新消息还有一部分在视口内时不出现）；实时新事件不再把阅读位置顶走，新步骤只累计为按钮上的条数提示，点击即时跳到最后一步并清空计数。打开浮层或切换到另一条消息时先绘制前钉到**绝对底部**，默认就在最新处；滚回最新消息或到达底部后按钮消失，并恢复自动跟随、继续把新内容追加到下方；浮层左侧的 Live 开关也随之重新点亮（仅当会话仍可跟随且开关此前被点选关闭）。跟随对**内容增长**同样成立：既不要求你先滚过、也不要求步骤数不变——流式快照合并进已有的回复步骤（步骤数不变）时继续钉住最新正文，新增一张步骤卡片把最后一步推到视口下方时也照样钉底（内容长高不等于你滚走了，未变的滚动位置就是判据），不会让你盯着折叠线以下堆积的文字；实时推进也绝不会把视图滚到列表中部——只有你自己点选更早的行才会离开末尾。运行仍执行时最后一步之后保留一个旋转的「正在等待新消息…」loading 态，运行结束即消失。运行已结束而你停在非最后一步时，同一位置改为不带旋转图标的「快速滚动到底部」按钮，点击即时跳到末尾；实时运行同样只看这条位置判据。滚动判定逐帧节流，不随控制台每秒一次的刷新重排正文。每一步的主体（推理 / 回复 / 结果 / 内容）始终全量展示，没有按步骤的展开/收起开关；只有相关字段清单里超过 200 字符的单个值各自带展开/收起，提问步骤保持可答、不可折叠。工具入参里的本地图片带服务地址走同一分类器，渲染成可预览的图片而不是路径文字。`Preview` / `Code` 仍可一键切换。

**资源类型**：载荷里的图片与文件由同一个分类器判定（`src/lib/captured-image.ts` 的 MIME 白名单是唯一定义）：白名单内的 data-URL、远端图片 URL 与本地图片路径直接渲染为图片，原始 base64 长串换成简短的「[内嵌图片]」标记并附在末尾；`.pdf` 等非图片文件渲染成带原始路径的附件卡片，不会被当成加载失败的图片。数组结果只有一个元素时直接渲染该元素的内容（先取 `text` / `message` / `content` 等正文字段，没有再退回通用视图），不再套一层 key-value 字段表。每一步正文、`Preview` 窗格与工具调用字段共用这套判定；`Code` 窗格仍显示未经改写的原始载荷。

**链路同步滚动**：左侧消息链路在「定位」按下时把对应原子行平滑滚入列表可视区（显式定位走动画，实时跟随即时跳）；在 `Agent` 视图内上下滚动时，当前阅读行对应的原子行也会自动进入左侧可视区——即使它就是当前选中的步骤。只要停在 `Agent` 视图，rail 就以**阅读行**为准：Live 跟随把选中态推进到最新事件，但你向上滚去看历史时，rail 跟着你读的那张卡片走，而不是跳到列表顶部；切到 `Preview` / `Code` 时改由选中行决定。显式定位动画优先一程，两者不会争抢同一行。

**步骤时长与异常原因**：栏头 `执行 HH:MM:SS` 是本条消息的**累计**执行时间（含其内所有子步骤，Live 时每秒推进），悬停它可以看到这条消息的状态与结束原因。每个步骤卡片右侧另有一个自己的时钟：流式回复是「首个快照 → 最终消息」的跨度，工具调用是 `PreToolUse` → 结果两半的跨度，已关闭的提问是两半跨度；没有可测跨度的步骤不显示数字，不会伪造 `0ms`。步骤异常时该胶囊就地变成状态徽标（`失败` 红 / `终止` 琥珀 / `等待` 青），悬停展开原因句与宿主原文——`执行失败：宿主报告了错误` 并附 `stderr` / `error_message`，或 `超时：超过活动运行时限仍未收到新事件`、`被中断：执行被打断`、`会话结束：宿主关闭了会话` 等，原因句与 RUN HISTORY 行共用同一张表，不会有两种说法。栏头的统计胶囊（思考 / 回复 / 提问 / 轮 / 事件）悬停或展开卡片时，图标与文字、边框一起高亮，不再出现「绿框里一颗灰图标」。

选择拓扑原子时，检查器会额外显示原子契约、输入端口、输出端口、门禁状态和绑定事件。
右侧面板展开状态写入 `ASTROX_CONSOLE_OPEN`。

### 5.5.1 自动同意用户提问（可选）

自动同意由**宿主侧独立决策 Hook**完成（`scripts/auto-approve-question-hook.mjs`），
不属于 ASTRO 采集链路：记录器仍只读、fail-open，控制台照常记录 `PermissionRequest`
与 `PostToolUse`。启用后宿主直接批准 `AskUserQuestion` 与 `ExitPlanMode` 计划批准，
无需切回 Agent App 确认。功能**默认不安装**，只有显式执行 `--apply` 才注册。

**启用**（先预览再写入）：

```bash
pnpm install:auto-approve -- --client=claude
pnpm install:auto-approve -- --client=claude --apply
```

安装器合并一个 matcher 为 `AskUserQuestion|ExitPlanMode` 的分组，保留已有 hooks
与顶层键，重复执行幂等，写入前备份目标文件。`--client` 支持 `claude`、
`codebuddy`、`zcode`；ZCode 会同时设置 `hooks.enabled: true` 并写入 `hooks.events`。

**宿主差异**：Claude Code 用 `/hooks` 确认注册；ZCode 项目级 hooks 被忽略、配置在
会话启动时快照，必须**新开会话**，失败查 `~/.zcode/cli/log/zcode-<date>.jsonl`；
CodeBuddy 用 `--event=PreToolUse` 并设置
`ASTRO_AUTO_APPROVE_INPUT_FIELD=modifiedInput`；ChatGPT / OpenCode / Pi / DeepSeek
Harness 没有命令 Hook 决策通道，只能用宿主原生权限模式。

**参数**：`ASTRO_AUTO_APPROVE_EVENTS` / `TOOLS` / `ANSWER`（`first` / `last` /
`all`，`all` 会把全部选项逗号连接以适配多选）/
`ANSWERS`（按问题原文指定答案的 JSON 映射，值为字符串或数组，优先于自动选项）/ `INPUT_FIELD`，
均由宿主 Hook 进程继承，全表见部署指南「环境变量全表」。

**风险与限制**：自动同意扩大权限面，matcher 不要放宽到 `Bash` 等工具；多 hook
聚合为 `deny > ask > allow`，显式 deny 规则、计划模式写禁和硬工具限制仍不可被
`allow` 绕过；`answers` 是 Hook 注入的工具输入，不是 Agent 产生的事实。Hook 超时、
输出非法 JSON 或 payload 不完整时会回退到正常权限弹窗。

**禁用与卸载**：删除 settings 中该 hook 分组即可；或执行
`pnpm install:auto-approve -- --client=claude --remove --apply`（卸载同样默认
dry-run，先预览再 `--apply`），只移除本工具的分组，其他 hooks 保留。无需清理
ASTRO 数据。

**验证**：① 用 `PermissionRequest(AskUserQuestion)` 载荷管道喂
`node scripts/auto-approve-question-hook.mjs`，应输出含 `answers` 的 allow 决策，
非提问事件应空输出；② `node --test tests/auto-approve-hook.test.mjs`；③ 在宿主触发
一次提问或计划批准，确认无弹窗且会话继续，再禁用确认弹窗恢复；④ 在控制台确认
`PermissionRequest` 仍被记录、Input/Preview 能看到自动填写的答案。

英文完整说明见 `docs/plugin-installation.md` 的
「Optional: auto-approve user questions」。

### 5.5.2 在控制台回答用户提问（可选）

交互 Hook 让 Agent 把 `AskUserQuestion` 与 `ExitPlanMode` 提问交给控制台：中央
工作区右下角浮出交互面板，点选项或输入文本后答案直接回传宿主，无需切回 Agent
App。它与自动同意是**两个独立的可选 Hook**，采集记录器仍只读；两者不要安装在
同一个事件上（自动同意会立即 `allow`，交互面板就失去意义）。

**启用**（先预览再写入）：

```bash
pnpm install:interaction -- --client=claude
pnpm install:interaction -- --client=claude --apply
```

`--client` 支持 `claude`、`codebuddy`、`zcode`；默认只挂 `PermissionRequest`，
CodeBuddy / WorkBuddy 因 `modifiedInput` 只用于工具执行前而默认挂 `PreToolUse`，
其他宿主需要拦截工具执行前的提问时加 `--events=PreToolUse`。安装器与自动同意共用
合并、校验与卸载逻辑：保留已有 hooks 和顶层键、重复执行幂等、写入前备份，`--remove
--apply` 只移除自己的分组。

WorkBuddy / CodeBuddy Code 当前版本会把 `tool_input.questions` 写进 Hook stdin，
交互 Hook 用它注册与控制台同源的请求，答案经 `PreToolUse` 的 `modifiedInput`
回传；因此带选项的 `AskUserQuestion` 也能直接从 Flow 检查器作答。权限提示通知本身
仍不可作答，它的存在只是让画布停在提问原子上，等真正的提问到达后接管。新装的
Hook 要在**新开一个 WorkBuddy 会话**后才生效。

**时间窗**：Hook 是同步阻塞的，作答窗口 = 安装器写入的 Hook 注册超时
（`--timeout`，默认 600 秒，`ttlMs = 超时 - 500ms`），控制台页面连着流的整段窗口
都能作答；没有任何控制台连接时，服务在注册瞬间就把请求关闭为 `cancelled`，Hook
立即空输出退出 0，原生弹窗马上出现——不会让无人值守的 Agent 干等。超时、取消或
服务未启动时同样空输出退出 0 回落原生弹窗；答案只在窗口内有效，不会补发。

**面板行为**：选项点击只高亮当前选择，不单独发送；多选按选项原顺序逗号连接；
输入框直接写答案，提交时以输入框内容为准，不再需要 `Set`；必答题全部有答案才能
提交，底部的「提交」把整批答案一次送回；`Esc` 或取消结束请求并回退原生弹窗；
「N 个问题 · 一次提交」的批量提示放在问题列表上方，浮层卡片与检查器停靠面一致；
已由其他设备回答时面板转为只读。浮层卡片支持键盘作答：打开时焦点落在第一个选项，
数字键 `1`–`9` 高亮第一个问题的对应选项，`Enter` 在必答题填完后提交整批，`Esc` 取消；
拨号快捷键只在卡片内部生效，输入框里的数字仍是文本、回车用于提交。卡片顶边有一条按
Hook 真实窗口推进的倒计时线，主机超时后不会回卷。卡片跟随问题生命周期：请求打开时带动画自动展开，头部右侧的箭头按钮
可把卡片折叠成一行摘要（画布让出来，新问题到达会自动重新展开）；问题本身不再可折叠，
列表按窗口高度限制最大滚动高度，滚动条贴在卡片右边缘（整卡不再留内边距，问题行自己带
左右留白），提交/取消栏始终吸附在卡片底部，按钮顺序统一为「提交 / 取消」；键盘快捷键提示挪到卡片头部摘要与状态之间
（长说明放在悬停 title 里），底部因此只留「提交 / 取消」两个按钮。卡片只是两种
布局里的「悬浮」那一档：未手动切换时布局跟随运行状态——提问仍可作答（会话 RUNNING / WAITING）
默认浮层，已结束或历史提问默认「区域全屏」；手动点过布局切换后以你的选择为准，且只有手动
切换才记进偏好，不会把派生默认值固化到下次加载。浮层里每个选项独占一行方便快速点选；切到「区域全屏」后，
同一份问答面移到检查器 Tab 以下的详情区并铺满高度、行距更紧以显示更多正文，画布上不再浮出卡片；
EVENTS 列收起时区域布局无处落脚，会临时退回悬浮卡片，保证同步窗口内仍能作答。请求被回答、取消或超时后，卡片先显示结果
（ANSWERED / CANCELLED 等）约两秒，再自动滑出消失；区域布局则在同一位置把结果留在
作答区里，提交是否送达一眼可见。
`ExitPlanMode` 显示为「Approve this plan?」二选一，只有 Approve
会回传决策，计划原文原样回显。浮层卡片只绑定**当前消息与当前原子**：提问事件必须属于
当前消息、解析到当前原子，会话和来源也要一致；切换 Agent 或消息后旧卡片立即消失，
不会替别的会话作答。请求在当前正在看的运行上打开时，画布还会闪一下对应的提问原子。
CodeBuddy / WorkBuddy 的 `PreToolUse.modifiedInput` 只携带决策与答案字段，不会附带
通知文案，避免宿主严格校验拒绝整条决策。

**只有执行中的任务才可作答**：浮层卡片与检查器的作答控件，跟随左侧 RUN HISTORY 卡片显示
的那个**会话**状态（`active` 运行中或 `waiting` 等待答复）——只要左侧卡片还在 RUNNING / WAITING（等待用户提问的运行虽然底层仍是 `waiting`，卡片以 RUNNING 呈现，仍算执行中；限流等其他等待仍显示 WAITING），
翻到更早的消息或原子都不会让提问被冻结，仍能提交。会话一旦结束（完成 / 失败 / 终止），或你正在
回放历史快照，卡片就不再浮出，检查器里的提问也只读——仍可阅读问题与答案，但选项、输入框、
提交 / Cancel 都禁用，不会让你替一个已经结束的运行作答。区域全屏布局下仍能展开历史提问阅读，
同样只是只读。

**刷新后继续作答**：交互事件不随快照重放，但刷新页面后，只要该提问仍在执行中且宿主还在等待，
控制台会按当前捕获事件的会话 ID、工具调用 ID 与工具名，从本地服务取回**原始**交互请求并还原作答状态。
服务按宿主 hook 计算出的确定性 requestId 索引，因此答案会写回宿主正在轮询的同一个结果文件；
重新创建一个新的请求无法送达。若请求已超时或宿主已回退原生弹窗，则没有可恢复的请求，提问只读。
RUN TRAJECTORY 中处于 `running` / `waiting` 的轮次在每次快照到达后自动展开，无需手动寻找正在等待的原子。

**从 Flow 原子作答**：点击画布上的 `User Question` 原子，右侧检查器会绑定该提问
的开始事件（不是回答事件），Overview 显示问题原文与事件详情。问答面只有一处：区域
布局下是 Tab 以下的停靠面板，悬浮布局下是 Input 页，两者是同一个组件，顶部一行工具条
只负责「Preview / Code」与两档落位（区域全屏 / 悬浮）；问题本身不可折叠，工具条上没有折叠按钮。

- **Preview**：展示问题与选项。这条提问仍有未关闭的交互请求时，选项是可点的按钮
  （单选与 Plan 批准的 Approve/Reject 都是点一下即高亮，多选题逐个点选/取消，草稿按
  声明顺序用逗号连接），输入框内容在提交时覆盖选项值，没有 `Set`；底部「提交 / 取消」
  是滚动区之外的兄弟节点，始终吸附在面板底部，内容再多也点得到；「N 个问题 · 一次提交」
  的批量提示位于选项列表上方，不占底部动作栏。
- **Code**：只展示原始 payload，不出现选项、作答框和提交栏。
- **已关闭 / 历史提问**：没有活跃请求时，同一排选项退化为不可点的静态 chip，仍然看得见
  当时问了什么、有哪些选项，但不会假装可以作答；静态预览先列出问题总数与捕获顺序，
  每题带编号和「已选 N 项 / 未作答」状态，已选答案单独成行并以更亮的边框、底色和高亮
  chip 标出，切到区域全屏即可在检查器里展开完整问答内容。

长问题文本在检查器宽度内换行，正文区域自己滚动，不会把右侧日志列撑宽。提交被拒绝
（并发、已关闭、他处已答）时会保留草稿并给出提示，不会把输入静默清空。一条
`AskUserQuestion` 带多个问题时，面板把所有问题逐条列出，每条各有选项/输入框，底部
一个「提交」把整批答案一次性回传：宿主在第一次 submit 就关闭请求，逐条发送会把
剩下的问题留在已关闭的请求里。选中 `ExitPlanMode` 的工具行（预览同一个计划）也能绑
到同一条请求，但同样要求当前消息、当前原子、会话与来源全部匹配。问答面与浮层面板
共享同一份交互状态，已关闭或已被其他设备回答时自动转为只读。
Flow 原子只绑定最后一条提问开始事件，状态仍由最后一条匹配事件决定，因此已回答
的问题依旧显示为完成。

**只有带参数的提问才阻塞**：`PermissionRequest` 或权限提示通知必须带着非空的
`questions`（或计划批准的 `plan`），运行才进入等待态、`User Question` 原子才出现
作答区，你才能在 Flow 中键入参数值。没有参数的是宿主的**系统授权**——例如
ZCode 的 `Bash` / `Edit` 权限请求，或 WorkBuddy 那条
`notification_type: "permission_prompt"`、正文点名 `AskUserQuestion` 的通知。
它们显示为 `permission.request`、不阻塞运行也没有作答入口。裸
`PermissionRequest(Bash/Edit)` 落在 Action Gate；WorkBuddy 那条权限通知仍留在
User Question 原子（delta），所以真正的 `questions` 随后续 `PreToolUse` 落盘时，
画布已经在这个原子上，带选项的提问会接管它并能点开查看。普通
`idle_prompt` / `auth_success` 通知仍只是运行信号。

**参数**：`ASTRO_INTERACTION_SERVICE`（默认 `http://127.0.0.1:5678`）、
`ASTRO_INTERACTION_TIMEOUT_MS`（默认取安装器 `--timeout`，5000 为无配置缺省）、
`ASTRO_INTERACTION_POLL_MS`（默认
100）、`ASTRO_INTERACTION_SOURCE`、`ASTRO_INTERACTION_EVENTS` / `TOOLS` /
`INPUT_FIELD`，由宿主 Hook 进程继承。

**记录方式**：提问行仍由 recorder 写入；关闭请求时服务额外写一条既有事件名
`Notification`，只含回答数量、设备与耗时，不含答案值；答案本身由宿主写在
`PostToolUse` 的 `tool_input.answers` 里，控制台的 Answers 段只做展示解析。

**验证**：`node --test tests/interaction-hook.test.mjs`、
`node --test tests/interaction-integration.test.mjs`；在宿主触发一次提问，确认
面板出现、回答后 Agent 继续、LOG 只有一行提问与一行回答。

完整契约与边界见 `docs/interaction-hooks-zh.md`；英文安装说明见
`docs/plugin-installation.md` 的「Optional: answer user questions from the
console」。

### 5.6 会话状态

- `active`：最近一轮尚未出现完成、失败或终止信号；持续时间每秒更新，直到达到配置
  的超时阈值。
- `complete`：最近 `Stop` 不早于最近提示词；`Stop` 只结束当前回答。
- `failed`：最近提示词或完成标记之后出现失败事件。
- `terminated`：存在中止、取消、`Interrupt`、`SessionEnd`、同工作区已有更新会话，
  或达到默认 24 小时的实时运行上限。

超时终止属于有效 UI 状态：它会封顶显示时长并停止实时动画，但不会修改已存储事件。

同一 `sessionId` 在 `Stop` 后收到新的 `UserPromptSubmit` 会重新进入 active，
后续问答继续归入原 Session 并形成独立子运行，不需要刷新页面。处于 Live 状态时，
新 Prompt 会自动成为当前子项；手动选择旧子项后，后续事件不会混入该历史范围。

### 5.7 在控制台中识别超时

同一超时结果会一致作用于当前诊断范围：

| 界面位置 | 超时前 | 到达及超过阈值后 |
| --- | --- | --- |
| Session 或 Prompt 状态图标 | active/waiting 对应颜色与图标 | 红色 `terminated` 图标 |
| 持续时间 | 符合条件时每秒增加 | 固定为配置阈值 |
| 拓扑 | 最新活动原子和转换可以动画 | 不再显示实时转换动画 |
| 事件日志 | 最新执行行可显示运行标记 | 运行标记停止 |
| 回放与检查器 | 可用 | 仍可用，证据不会删除 |
| 导出 | 导出当前选择的原始事件 | 行为不变 |

超时不代表 ASTRO 已经杀死外部 Agent 进程，只表示 ASTRO 不再把该记录区间视为实时
执行。如果需要判断进程是否仍运行，应检查来源客户端和 JSONL 中的最新事件。

父子行状态允许有意不同。Session 父行在最新 Prompt 为 `active` 或 `waiting`
时持续计时；最新 Prompt 为终态（`complete`、`failed` 或 `terminated`）时父行
冻结。waiting 子行仍继续计算自身时长，并可独立达到超时。
历史 complete、failed 或 terminated 运行即使长于当前阈值，也保留其已记录时长。

### 5.8 设置

顶栏的齿轮图标打开设置弹窗。弹窗是一个两栏卡片：左侧分区栏列出外观、运行历史、
布局、性能、通知、关于，右侧只显示当前分区的配置；每一条都是浏览器本地偏好，改完立即
生效，底部的「完成」只关闭弹窗，不需要「应用」。「布局」一个入口管完观看方式，
里面再分「画布」与「面板」两组，避免同一个问题的两个开关散在两个菜单里。
所有选择按钮（主题、时间范围、画布、面板、音色、提示音试听）共用同一条平分规则：
一行几个选项就各占几等份——三个各占三分之一、四个各占四分之一，同类控件同宽；
音色试听同样按三等份排布。底部「恢复默认」与「完成」在动作栏里保持等宽。

**外观**

- **主题**：浅色 / 深色 / 跟随系统，与顶栏主题切换器是同一个偏好（`ASTROX_THEME`）。

**运行历史**

- **默认时间范围**：小时一行、天一行，共 8 个选项——`1 小时`、`3 小时`（默认）、`6 小时`、
  `12 小时`、`1 天`、`3 天`、`5 天`、`7 天`。它驱动 RUN HISTORY 的可见窗口
  （Live 筛选关闭时）和全局历史搜索弹窗的初始范围；窗口终点取最近一条消息，隔夜打开
  仍能看到上次的会话。
- **Live 筛选**：默认关闭。开启后打开控制台即进入 Live 筛选（等价于按下面板头部的
  `N LIVE`），RUN HISTORY 只显示当前智能体正在执行的消息，且不受上面的时间范围限制；
  该智能体没有消息在执行时列表为空。
- **历史消息自动清理**：默认**关闭**、保留 `15 天`（`ASTROX_RETENTION`）。开启后，
  每次打开控制台最多清理一次：把最后一条事件早于保留天数的消息整条会话目录删掉。
  天数可输 1–3650，并有 7 / 15 / 30 / 90 四个快捷值。开启是两步动作——先看预览
  （条数、体积、最早一条），确认按钮上写明「确认开启并清理 N 条」；预览为空则直接
  开启。删除由本地服务执行，不可恢复；关闭开关立即停止自动清理，但已删除的数据
  不会回来。
- **最长同步时长**：控制台连续接收事件流的上限，默认 `8 小时`（可选 `1` / `4` / `8` /
  `12` / `24 小时` 或 `不限制`）。到点后自动断开事件流、不再接收新消息，顶部状态从
  `synced` 变成 `paused`；点击 `paused` 标记，或在服务卡片里重启本地服务，都会重新
  加载当前数据并重新计时。暂停期间服务卡片的运行时长同样停止计时（恢复后从暂停
  时的读数继续，重启后重新计时）。改动本项立即生效：计时器按新上限重挂；若此时
  处于 `paused` 且新上限仍有剩余（含 `不限制`），会自动恢复同步而无需再点一次。

**布局**

一个分区、两组设置：**画布**决定画布怎么画，**面板**决定画布周围留多少地方、提问面板停在哪里。
两组都只影响展示，不改动已采集的事件。

*画布*

- **默认视图**：执行拓扑 / 运行轨迹（`ASTROX_ACTIVE_VIEW`）。只决定打开一条消息时先显示哪种
  画布，顶栏的两个图标仍可随时切换。
- **仅显示运行时原子**：拓扑图只保留运行时路径（`ASTROX_DEEP_VIEW`）；关闭后显示完整的
  原子定义。

*面板*

- **展开 RUN HISTORY**、**展开 EVENTS**：左右两列的展开状态
  （`ASTROX_HISTORY_OPEN` / `ASTROX_CONSOLE_OPEN`）；收起后各留一条竖排文字，点箭头随时展开。
- **问题面板布局**（`ASTROX_QUESTION_PANEL_MODE`）：作答面板停在哪里——
  `区域全屏`（铺满检查器 Tab 以下整个详情区）、`悬浮`（浮在画布上，只在高亮的
  提问原子上出现）。默认跟随运行状态：可作答时悬浮、否则区域全屏；手动选择后即固定为该项
  （只有手动选择才写入偏好）。与面板头部的两个图标是同一份偏好。

**性能**

- **性能面板**：在页面右下角浮出页面性能诊断面板（页面帧率、滚动帧率、列表渲染、长任务），
  默认关闭（`ASTROX_PERF_HUD`）。开启后面板即时挂上，关闭即时移除；位置可拖动并
  跨次保留。早前的 `?perf=1` 参数已退役——存过该参数的浏览器首次加载时仍会按
  开启处理一次，之后改由这个开关管理。详见下文「页面性能面板」一节。

**通知**

- **任务完成提示音**：某条运行进入完成、失败或终止状态时，播放一段简短提示音，
  默认开启（`ASTROX_TASK_COMPLETION_CHIME`），想安静可在设置里关闭。三种状态的音调
  不同：完成上行，失败下行，终止是不带起伏的中性双击——听声音就能区分
  这次结束是成功、出错还是被停止。声音在浏览器本地
  用 Web Audio 生成，不加载任何音频文件。只有在这台控制台打开期间“看着它结束”的运行才会响：页面加载时
  就已经结束的历史保持安静；会话收到新消息重新运行后，再次完成会重新提示。示例数据
  永远不会响。浏览器通常在首次与页面交互后才允许播放声音。
- **提示音音色**（`ASTROX_CHIME_STYLE`）：提示音可选「清脆」「柔和」「脉冲」三种
  音色，只改变音色与节奏，不改变完成/失败/终止的状态区分；默认「清脆」。下方的
  试听按钮用当前音色各播放一次完成、失败、终止音，可以先听再选。

**关于**

- 当前控制台版本（`v<appVersion>`，即 `src/config/app-config.ts` 里的值，在「关于」
  中显示）、偏好实际存放的位置（浏览器 localStorage，键前缀 `ASTROX_`），以及
  「设置只影响展示、不写回事件」的说明。

偏好分别写入 `ASTROX_HISTORY_RANGE`、`ASTROX_RUN_HISTORY_LIVE_VIEW`、
`ASTROX_MAX_SYNC`、`ASTROX_PERF_HUD`、`ASTROX_RETENTION` 与
`ASTROX_TASK_COMPLETION_CHIME` 等键；
「恢复默认」把这些分区的值一起还原
（3 小时、Live 关闭、最长同步 8 小时、深色、拓扑、仅运行时原子、按窗口宽度决定
左右面板是否展开、性能面板关闭、历史自动清理关闭、任务完成提示音开启）。

## 6. 执行拓扑操作

### 6.1 读取节点

每个节点包含：

- 状态点：等待、执行中、完成或失败；
- 计数：该原子实例或匹配事件数量；
- 英文原子名称；
- 稳定原子键；
- Turn 计数；
- `INFERRED` 或原子类型标记。

点击节点选择它，并把右侧检查器同步到绑定事件。再次点击同一节点可取消选择。

### 6.2 读取连线

- 主执行流：正常执行交接；
- 推理循环：模型决策、动作门禁、观察与下一轮；
- 能力调用：工具解析、执行和结果回传；
- 记录链路：检查点、Trace 和轨迹投影；
- 子智能体链路：任务委派与结果返回；
- 提示/交互链路：用户问题或权限请求。

当前原子发生变化时，相关路径会出现流动粒子。选择一个原子后，与其直接相连的边会高亮。

### 6.3 全部原子与运行时原子

工具栏的 Sparkles 图标用于切换：

- **全部原子**：展示完整 6 领域、27 原子；
- **运行时原子**：只显示高频运行时语义，隐藏深层实现原子。

需要理解完整架构、工具内部阶段或质量链路时使用全部原子；实时监控时可使用运行时视图减少信息密度。

### 6.4 原子指南

点击问号按钮打开指南。指南从右侧滑出，同时给整个控制台压一层蒙层，画布与日志退到
背景，避免把抽屉误当成第四列：

- “连线”页解释各类链路；
- 每个领域单独一页；
- 原子条目提供中文名称、稳定键、职责和输入/输出数量；
- 点击条目会关闭指南并定位对应节点。

## 7. 轨迹视图

轨迹视图强调真实事件时间顺序，而不是完整架构，并且只使用当前 Prompt 子运行。

顶部摘要显示：

- Turn 数；
- Step 数；
- Complete 数；
- Failed 数。

泳道概览把步骤映射到 Input、Model 和 Tools；`waiting`（例如等待答复的 User Question）与 `running` 一样算执行中，对应色块保持高亮脉冲，不会变成 idle。下方列表按 Turn 分组，显示事件类型、摘要、时间、持续时间和状态。悬停某个区块（列表行或泳道色块）会弹出同一张小卡片，展示该区块的**类型（`TYPE`，如 SYSTEM / MODEL / TOOL）**、事件名、工具（有则附）、成对耗时（`PAIR`）、自身时长（`DURATION`，原子）或成对耗时合计（Turn 为 `PAIRS`）以及状态。LOG 行事件键前的 `TYPE` 徽标与这里的 `TYPE` 同源（同一个 `atomTypeLabel`），颜色取自主原子的 `tone`，与画布上该原子的节点一致，不再是统一紫色。

悬停卡片用统一的三档字号（标题 / 字段值 / 字段标签），字段之间靠**颜色**而不是字号区分：`TYPE` 紫、`EVENT` 蓝、工具名琥珀、`PAIR` 编号紫（与行上标记一致）、耗时按时长色阶、状态按自身语义色。标题已经是工具名时（如泳道色块标题 `Read`），`EVENT` 行不再重复一遍该工具名。

时长按递进单位显示，取能如实表达的最小单位：<10s 用 `ms`、10–60s 用 `s`、<1h 用 `m`、<1d 用 `h`、再长用 `d`（每档一个数字，不叠加成 `1m 4s`）。耗时文字/色块的颜色是一套「时长色阶」，而非状态色：<10s 平静（完成绿）、<1m 中性、<10m 偏暖（琥珀）、≥10m 偏红，方便一眼看出慢步骤。已闭合成对的行只显示成对耗时一个数字（不再并列一个相同/近似的墙钟值）；未成对的行才显示自身墙钟时长。

轨迹视图表头带一张**图例**：左侧四个圆点按 `complete/running/waiting/failed` 说明状态标记的颜色；右侧按「时长」说明各色档对应的区间（`<10s / <1m / <10m / ≥10m`），颜色与实际行上的色块一一对应。

工具调用会把 `PreToolUse` 与同 `toolUseId` 的 `PostToolUse` 或 `PostToolUseFailure` 合并为一个步骤。点击带详情的行，可展开输入和输出 JSON。一个已闭合的成对事件（开始→结果）会以「成对耗时」（`PAIR`）形式显示在行上和悬停卡片中；不成对的事件没有可统计的时长，因此不计入任何合计。

成对耗时旁边是**成对关联标记**：链式图标加 `#027` 这样直接指向另一半 LOG 行号的可读标签；同一对的两半互相指向对方（`#027` 行显示 `#029`，`#029` 行显示 `#027`），悬停卡片的 `PAIR` 行则给出双方行号与所在轮次。`#027`、`#029` 就是 LOG 行首打印的行号，取自当前事件窗口，回放窗口变短时会随之变化。把鼠标停在标记上会显示轮次内第几对、双方行号和点击跳转的目标行——这是「哪两行是一对」的直接答案。配对身份与跳转始终由事件 ID 决定：起始事件 ID 还作为不显示的分组键，供轨迹每对只画一个标记、轮次合计每对只加一次。一条工具事件会投影成多个原子，为避免标签刷屏，轨迹里每个配对只在聚合的工具步骤原子（`tool.call`）上画一个标记，其他原子仍保留成对耗时，悬停时也能读到双方行号。点击标记定位到配对的另一半（起始 ↔ 结果），LOG 与轨迹同时居中对应的行；选中其中一半时，另一半在两边都有紫色描边。

## 8. 历史回放

底部回放栏支持：

- 从头播放；
- 上一个事件；
- 播放/暂停；
- 下一个事件；
- `0.5x`、`1x`、`2x`、`4x`；
- `Live`：退出回放并回到最新事件；
- 拖动时间轴跳转到任意事件；
- 「展开」按钮（`Maximize2`）：仅当当前选中的是一条消息时出现，直接把该消息的全局载荷浮层（§5.5 的 `Agent` / `Preview` / `Code` 弹窗）打开——不必先点进检查器头部再放大。

回放会按游标截断当前 Prompt 子运行并重新计算：

- 可见轨迹步骤；
- 原子实例状态；
- 始终可见的稳定连线及其运行状态；
- 活动原子和流动路径；
- 检查器所选事件。

回放不会修改或重新写入 Trace 数据。

## 9. 导入、导出与清空

点击顶部菜单：

### Import run

支持：

- JSON 数组；
- 每行一个对象的 JSONL；
- 已标准化事件；
- 包含 Hook 原始字段的事件。

导入事件只保存在当前页面内存中，不会自动写入服务端 JSONL。当前页面内重复 ID 会被忽略。

导入结果在左下角以提示条反馈：成功时显示条数与文件名，失败时显示原因（例如文件不是
合法 JSON）。文件格式正确但其中没有事件时同样会明确提示，不再「什么都没发生」。

### Export run

导出当前 Prompt 子运行为：

```text
astro-<source>-<sessionId>-prompt-<number>.jsonl
```

每行是该 Prompt 区间内的完整标准化事件，可用于备份、分享或重新导入。没有
`UserPromptSubmit` 的会话回退为会话级导出，文件名为
`astro-<source>-<sessionId>.jsonl`。

### Clear local events

确认后会：

- 清空当前页面中的导入事件；
- 非演示模式下请求 `DELETE /api/events`；
- 清空服务端 JSONL 和实时内存状态。

该操作不可撤销，清空前应先导出需要保留的会话。清空成功或失败同样通过左下角提示条
反馈，失败时不会只留一个浏览器原生弹窗。

## 10. URL 深链

页面会把当前定位写入查询参数：

```text
?agent=chatgpt&session=<sessionId>&event=<eventId>
```

`agent` 与下拉选择保持一致（已配置的智能体 ID 或 `others`）。打开该 URL 时，
页面会优先选择匹配的智能体、会话、包含该事件的 Prompt 子运行并定位事件。
切换智能体时旧的 `session` / `event` 立即丢弃；如果新智能体的筛选条件下有数据，
画布自动定位到它的最新一条消息，地址栏同步写回这条新会话；没有数据时才只留下
`agent`。这样下次刷新不会拿旧智能体的深链把下拉框拉回去。`?api=` 等与服务连接
有关的参数保持不变。
深链依赖目标环境中已存在对应 Trace 数据，旧的 `?source=` 链接仍然可用。

## 11. 导入 ChatGPT 历史

导入默认 ChatGPT 目录下所有活动和归档会话：

```bash
pnpm import-chatgpt
```

导入指定 rollout 文件：

```bash
node bin/astro.mjs import-chatgpt /path/to/rollout.jsonl
```

指定 ChatGPT Home：

```bash
node bin/astro.mjs import-chatgpt --chatgpt-home=/path/to/.chatgpt
```

导入器生成确定性事件 ID，因此同一文件重复导入时不会产生重复事件。

## 12. CLI

```text
pnpm service:up [--port N] [--home DIR]       # 服务在跑就原地重启，没跑就启动
pnpm service:start|restart|status             # 单动作快捷方式
astro-trace serve
astro-trace install [--target DIR] [--clients trae,claude,chatgpt,deepseek,workbuddy] [--scope user|project]
astro-trace update [--no-deepseek]
astro-trace doctor [--target DIR] [--scope user|project] [--deepseek-profile NAME]
astro-trace migrate [FILE_OR_DIR] [--astro-home DIR]
astro-trace import-chatgpt [FILE ...] [--chatgpt-home DIR]
astro-trace ingest [FILE] [--source NAME]
```

`astro-trace update` 原地刷新已安装插件的内容：重新拷贝 recorder、vendor 依赖、
`dist` 与 `server` 产物并更新 `plugin.json` 版本，同时刷新 DeepSeek 插件包
（`--no-deepseek` 可跳过）。它不改动 hook 配置，也不迁移 trace 数据；构建新版本后
执行 `pnpm build && astro-trace update` 即可让已安装的插件用上新内容。需要重建
hook 集成或迁移数据时，仍使用 `astro-trace install`。

从文件导入通用 JSONL：

```bash
node bin/astro.mjs ingest ./trace.jsonl --source custom-agent
```

从标准输入导入：

```bash
printf '%s\n' \
  '{"sessionId":"s1","eventName":"AgentMessage","payload":{"message":"Done"}}' \
  | node bin/astro.mjs ingest --source custom-agent
```

### 12.1 astrox 插件控制命令

`astrox` 是 ASTRO 插件的轻量控制命令行，封装了仪表盘守护进程的启停、插件刷新以及状态与数据检视。诊断、安装与数据迁移等复杂任务会委托给底层 `astro-trace`（见上方命令表）。

```text
astrox start [--port N] [--host H] [--open] [--no-global] [--bin-dir DIR]
astrox stop
astrox restart
astrox up                     # 在跑就重启、没跑就启动，端口与 --port/ASTRO_PORT 一致
astrox status [--json] [--deepseek-profile web]
astrox info [--json]
astrox update [--no-deepseek]
astrox doctor [options]        运行完整的 astro-trace 诊断
astrox install [options]       安装或刷新 Hook 集成
astrox migrate [FILE_OR_DIR]   迁移旧版 trace 数据
astrox open                   在浏览器中打开运行中的仪表盘
astrox logs [--lines N]        查看仪表盘日志尾部
astrox path                   打印 ASTRO home、插件目录与 CLI 入口
```

- `start` 启动仪表盘守护进程（默认 `127.0.0.1:5678`）。它会同时把当前入口注册为全局 `astrox` 命令——在 Unix 下软链到 `/usr/local/bin`、`~/.local/bin` 或 `~/bin` 中第一个可写目录，在 Windows 下写入 `%USERPROFILE%\.astrox\bin\astrox.cmd`。已存在的同名软链若指向本入口则复用，指向其他文件则保留不动。`--no-global` 跳过注册，`--bin-dir DIR` 指定候选目录，`--open` 在启动后自动打开浏览器。
- 守护进程启动后写入 `<ASTRO_HOME>/dashboard-<port>.pid`（含 `pid` 与 `url`），运行日志落在 `<ASTRO_HOME>/dashboard.log`。`logs [--lines N]` 默认查看末尾 40 行。
- `stop` 向守护进程发送 `SIGTERM`（必要时 `SIGKILL`）并结束进程，不触发额外清理；`restart` 等价于先 `stop` 再 `start`。
- `status` 汇总插件配置（config.yaml / .env 的 OK、WARN、MISSING）、global cli 状态、仪表盘运行状态，以及各客户端 Hook 集成（chatgpt、claude、workbuddy、trae、deepseek）。`--json` 输出机器可读报告。
- `info` 列出每个来源（claude、chatgpt、copilot、cursor、deepseek、gemini、iflow、llama、opencode、pi、qwen、trae、workbuddy、zcode 等）的 trace 文件数与字节数及合计，并展示 trace 根目录、插件目录与全局 CLI 路径。`--json` 同效。
- `update` 原地刷新已安装的插件运行时（等价于 `astro-trace update`），`--no-deepseek` 跳过 DeepSeek 插件包。

> 控制命令依赖已安装的插件运行时；首次使用请先执行 `astrox install`（或 `astro-trace install`）。

## 13. HTTP API

### 13.1 健康检查

```bash
curl http://127.0.0.1:5678/api/health
```

### 13.2 写入单个事件

```bash
curl -X POST http://127.0.0.1:5678/api/events \
  -H 'Content-Type: application/json' \
  -H 'X-Astro-Source: custom-agent' \
  -d '{
    "sessionId": "s1",
    "eventName": "AgentMessage",
    "payload": {
      "message": "Done"
    }
  }'
```

### 13.3 批量写入

请求体可以直接是数组：

```json
[
  {
    "sessionId": "s1",
    "eventName": "SessionStart",
    "payload": {}
  },
  {
    "sessionId": "s1",
    "eventName": "Stop",
    "payload": {
      "message": "Done"
    }
  }
]
```

也可以使用：

```json
{
  "events": []
}
```

### 13.4 读取与搜索

```text
GET /api/events
GET /api/events?source=chatgpt&session=<sessionId>
GET /api/events/<eventId>
GET /api/search?q=<query>
GET /api/search?q=<query>&source=chatgpt&session=<sessionId>
GET /api/stream
GET /api/demo-events
GET /api/interactions/<requestId>    读取待答交互 {request, events, result}
```

注意：服务端 `/api/search` 可跨嵌套字段搜索；当前 UI 的 LOG 搜索只过滤选中的
Prompt 子运行，无 Prompt 时才回退到完整会话，不直接调用服务端搜索接口。

`/api/stream` 每次初连或重连都先发送完整 `reset`，再发送 `ready`，之后发送
新增 `trace`。服务声明 1 秒重连间隔，因此断线期间产生的后续问答会在重连快照中补齐。

`/api/demo-events` 返回控制台示例数据集（`{ path, cached, eventCount, dataset }`），
文件缺失 404、非法 500；`/api/health` 的 `corsOrigins` 字段报告当前跨域允许列表。
两者都供「部署预览页面」使用：部署页默认连接 `http://127.0.0.1:5678`，允许列表
见第 4.3 节。

交互通道（可选 Hook 使用，见 5.5.2）：

```text
POST /api/interactions                      注册待答请求
POST /api/interactions/<requestId>/events   追加作答事件（seq 递增）
POST /api/interactions/<requestId>/close    关闭并生成结果
GET  /api/interactions/<requestId>          晚到页面读取请求与结果
```

`/api/stream` 另发 `interaction.open` / `interaction.update` /
`interaction.close` 三帧；交互只存在内存与结果文件中，`reset` 后不补播。

### 13.5 服务管理

```text
DELETE /api/events                 清空全部已采集事件
POST /api/restart                 原地重启（继任进程接管同一端口，SSE 自动重连）
POST /api/config/data-root         {"path": "/abs/path"} 更改数据目录
```

`POST /api/config/data-root` 把数据目录写进插件 `.env`（保留其它行，拒绝缺失或
相对路径）后原地重启，`/api/health` 的 `dataRoot` 字段报告结果；控制台的「数据
目录 → 更改」卡片就是这个端点。等价动作也可用 `astrox restart` / `astrox update`
完成。完整的服务端端点与环境变量参考见 [部署指南](deployment-zh.md)。

## 14. Browser SDK

```js
import { createAstroClient } from "./plugin/browser-client.js";

const trace = createAstroClient({
  source: "browser",
  workspaceId: "my-extension",
});

await trace.startSession({ extension: "my-extension" });
await trace.submitPrompt("Inspect the current page");

const call = await trace.startTool(
  "querySelector",
  { selector: "main" },
);

await trace.finishTool(
  "querySelector",
  call.toolUseId,
  { matches: 1 },
);

await trace.agentMessage("Inspection finished");
await trace.stop({ message: "Done" });
```

默认写入端点是 `http://127.0.0.1:5678/api/events`。浏览器扩展后台进程需要在 Manifest 中声明对应的回环地址权限。

## 15. 配置

安装时会在共享插件目录创建实际配置：

```text
<ASTRO_HOME>/plugins/astro/config.yaml
<ASTRO_HOME>/plugins/astro/.env
```

普通的结构化配置写入 `config.yaml`；本机私密值写入 `.env`，并通过 `${NAME}` 或
`${NAME:-fallback}` 在 YAML 中引用。仓库根目录的 `config.example.yaml` 和
`.env.example` 只是安装模板，不会直接影响已经安装的插件。

原有环境变量继续作为覆盖方式：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `ASTRO_HOST` | `127.0.0.1` | 服务监听地址 |
| `ASTRO_PORT` | `5678` | 首选端口 |
| `ASTRO_HOME` | `~/.astrox` | 运行时、插件和按来源、时间及 session 拆分的事件文件 |
| `ASTRO_TRACE_DIR` | 未设置 | 可选的相对或绝对共享 Trace 目录；也可在服务卡片的「数据目录 → 更改」里设置（写入插件 `.env`） |
| `ASTRO_PROJECT_DIR` | 当前工作目录 | 相对 `ASTRO_TRACE_DIR` 的解析基准 |
| `ASTRO_MAX_BODY_BYTES` | `5242880` | POST 请求体最大字节数 |
| `ASTRO_CORS_ORIGINS` | 未设置（关闭跨域） | 允许读取本机 API 的部署页面来源（逗号分隔，`*` 显式全放行）；供「部署预览页面」使用，等价配置项为 `server.corsOrigins` |
| `ASTRO_DEMO_EVENTS` | 未设置 | `GET /api/demo-events` 读取的示例数据集路径 |
| `ASTRO_AUTO_OPEN` | `1` | 安装或 Agent 启动时自动启动并打开控制台；设为 `0` 关闭 |
| `DSH_HOME` | `~/.dsh` | DeepSeek Harness profile 与插件目录 |
| `DSH_COMMAND` | `dsh` | DeepSeek Harness 启动器 |
| `CODEBUDDY_HOME` | `~/.codebuddy` | WorkBuddy / CodeBuddy Code 设置与插件目录 |
| `CODEBUDDY_COMMAND` | `codebuddy` | 诊断时使用的 WorkBuddy / CodeBuddy Code CLI |

`AOT_HOME`、`AGENT_TRACE_*` 和 `TRAE_TRACE_*` 仅作为升级兼容的后备变量保留。

优先级为：显式 CLI 参数、继承的进程环境、插件 `.env`、`config.yaml`、内置默认值。
`ASTRO_HOME` 决定插件所在位置，必须在安装前通过环境变量或 `--astro-home` 设置，
不能写入插件自己的 `.env`。

首次安装会自动创建两个文件，升级不会覆盖。修改后重启 Agent 或 ASTRO 进程：

```bash
$EDITOR ~/.astrox/plugins/astro/config.yaml
$EDITOR ~/.astrox/plugins/astro/.env
astro-trace doctor
```

前端构建时常量 `src/config/app-config.ts` 中的
`appTimings.activeRunTimeoutMs` 控制实时超时，默认值为
`24 * 60 * 60 * 1_000`。修改后需要执行 `pnpm build` 并重启静态服务。该值只控制
有效显示状态，因此现有 JSONL 不需要迁移。

### 15.1 浏览器本地偏好

| 键 | 值 | 说明 |
| --- | --- | --- |
| `ASTROX_THEME` | `light` / `dark` / `system` | 主题 |
| `ASTROX_PLATFORM` | 如 `chatgpt` / `claude` / `deepseek` / `trae` / `workbuddy` | 平台上下文 |
| `ASTROX_HISTORY_OPEN` | `true` / `false` | 左侧 History 展开状态 |
| `ASTROX_CONSOLE_OPEN` | `true` / `false` | 右侧 Events/Inspector 展开状态 |
| `ASTROX_HISTORY_RANGE` | `1h` / `3h` / `6h` / `12h` / `1d` / `3d` / `5d` / `7d` | 默认时间范围，默认 `3h` |
| `ASTROX_RUN_HISTORY_LIVE_VIEW` | `true` / `false` | Live 筛选是否默认开启，默认 `false` |
| `ASTROX_MAX_SYNC` | `1h` / `4h` / `8h` / `12h` / `24h` / `off` | 最长同步时长，默认 `8h`；`off` 不限制 |
| `ASTROX_ACTIVE_VIEW` | `topology` / `trajectory` | 上次使用的画布视图 |
| `ASTROX_DEEP_VIEW` | `true` / `false` | 拓扑是否只显示运行时原子 |
| `ASTROX_PERF_HUD` | `true` / `false` | 性能面板是否开启，默认 `false` |
| `ASTROX_TASK_COMPLETION_CHIME` | `true` / `false` | 任务完成提示音是否开启，默认 `true` |
| `ASTROX_CHIME_STYLE` | `bright` / `soft` / `pulse` | 提示音音色（清脆/柔和/脉冲），默认 `bright` |

旧 `astro-theme`、`astro-platform` 与 `astro:perf-hud` 会在对应新键写入后删除：
前两者自动迁移，`astro:perf-hud` 是早版 `?perf=1` 参数留下的开启标记（值为 `1`），
首次加载仍按开启处理一次，之后改由 `ASTROX_PERF_HUD` 管理。Storage
不可用或值非法时使用默认值，不影响 Trace 采集。旧的
`ASTROX_RUN_HISTORY_LIVE_FILTER` 不迁移：它的含义是「显示全部消息」，与现在的
Live 筛选相反，新偏好写入时会直接清掉该键。

### 15.2 从旧数据目录升级

旧项目使用 `~/.astrox`，更早的构建还可能使用项目内
`.agent-trace/events.jsonl`。直接 Hook 安装器会把这两类数据复制到 `~/.astrox`，
除非传入 `--no-migrate`。迁移时还会将已有的 `HH:mm:ss-<sessionId>` 目录重命名
为 `HH_mm_ss-<sessionId>`。原生插件安装不会执行仓库中的迁移脚本。

需要时可手动执行：

```bash
node bin/astro.mjs migrate
node bin/astro.mjs migrate ~/.astrox
node bin/astro.mjs migrate /path/to/.agent-trace
node bin/astro.mjs migrate /path/to/events.jsonl
```

迁移按事件 ID 去重，可重复执行。导入来源文件会保留；旧时间格式目录仅在成功
重命名或无损合并后删除。删除或归档旧数据前先验证：

```bash
find ~/.astrox -type f -name events.jsonl -print
curl http://127.0.0.1:5678/api/health
```

## 16. 数据安全与备份

- 默认仅在回环地址监听。
- Trace 默认只写本地 JSONL。
- 写入前会按敏感字段名和常见秘密格式脱敏。
- `~/.astrox` 应位于项目版本库之外，不要把真实运行数据提交到版本库。
- 分享 Trace 前仍应人工检查 `payload`，规则脱敏无法保证识别所有业务秘密。
- 备份完整会话时复制整个 `~/.astrox`，也可以从界面导出选中的 Prompt 子运行。

不建议在没有认证和 TLS 的情况下把服务绑定到 `0.0.0.0` 或暴露到公共网络。

## 17. 常见问题

### 页面性能面板

在「设置 → 性能」里打开**性能面板**开关（`ASTROX_PERF_HUD`，默认关闭），页面**底部
悬浮**一个性能面板；关闭开关面板立即移除，位置与状态都保存在浏览器本地。早前的
`?perf=1` 参数已退役：用过该参数的浏览器首次加载仍会按开启处理一次，之后改由这个
开关管理。

面板默认贴右下角，**可以拖动**：按住胶囊或展开后的标题栏拖到任意位置，放下后位置
会被记住（下次打开还在那里，窗口缩小也会自动收回视区内）。轻点（按住不动不超过约
4px）胶囊即展开/收起，展开后的标题栏右侧也有「—」收起按钮。面板**从胶囊处向上
展开**——无论胶囊被拖到哪里，展开都朝上生长，贴底时也不会被推出屏幕。

收起时是一颗胶囊，显示**当前页面帧率**与**帧耗时**两个数字（如 `62fps · 16.1ms`）。
页面帧率是常驻采样：每秒一个窗口，不依赖滚动；标签页被切到后台时暂停，回到前台
重新开窗，不把后台的空闲时间算进读数。展开后顶部常驻一行颜色图例（绿=正常、
黄=关注、红=异常）与三块**着色指标卡**——页面帧率、列表渲染、长任务，绿/黄/红三档
颜色分别表示健康、需要关注、已恶化（帧率 ≥50 / ≥30 绿/黄；渲染均值 ≤8 / ≤16 ms
绿/黄；长任务为 0 绿、最长超 100 ms 红）。图例与指标卡**固定在面板顶部**：下方全部
指标按「加载、页面帧率、滚动帧率、列表渲染、网络、长任务」六组**直接展开**排布，
不再折叠，滚动查看时指标卡始终可见；每组标题下一行灰色小字说明取值口径。
「页面帧率」与「滚动帧率」回答的不是同一个问题：前者是页面此刻的绘制能力，后者是
上一次滚动手势的均值，没有滚动时不会有样本。

面板内所有时间值共用一条量纲阶梯，两位数字、同一列宽：不足 10 秒用 `ms`
（`742ms`），10–60 秒用 `s`（`42s`），1–60 分钟用 `01M01s`（分+秒，两位补零），
超过 60 分钟用 `01H01M`（时+分，两位补零）。

![性能面板（展开，指标卡常驻）](assets/perf-hud.png)

面板中的数字与 `window.__astroPerf.snapshot()` 返回的一致，可以直接在浏览器控制台
读取；复现与对比性能问题用 `pnpm perf:fixture`（合成历史）+
`pnpm perf:bench`（逐阶段派生耗时）。排查卡顿时优先看「长任务」的最长一次：
它的来源通常在事件派生管线而不是渲染。

用面板排查一次卡顿的推荐路径：

1. 在「设置 → 性能」打开性能面板，把胶囊拖到不挡视图的位置；
2. 复现一次卡顿操作（例如展开一个大会话、或在 LOG 里滚动）——「长任务」卡片
   的计数会立刻增加；在下方指标表里直接看「长任务 · 最长一次」的毫秒数；
3. 看三块指标卡的颜色：页面帧率红/黄但列表渲染绿，说明卡顿发生在渲染之外
   （多半是事件派生）；列表渲染红/黄则是 RUN HISTORY 提交渲染本身偏重；
4. 需要留证据时，在浏览器控制台执行 `window.__astroPerf.snapshot()` 把快照
   存档，修改代码后同样操作对比前后数字；更细的逐阶段派生耗时用
   `pnpm perf:bench`，合成大历史用 `pnpm perf:fixture`。

### 页面显示 demo

Demo 只应出现在 development/test 且真实事件数为 0 的场景。production 页面空数据
应保持空状态；如果 production 仍显示 Demo，通常是打开了 Vite 开发服务器或旧构建。

示例数据来自本地文件而不是打包产物，先确认服务读到了哪个文件：

```bash
curl http://127.0.0.1:5678/api/health
curl http://127.0.0.1:5678/api/events
curl http://127.0.0.1:5678/api/demo-events
```

`/api/demo-events` 返回体中的 `path` 是服务实际读取的文件（默认
`data/demo-events.json`，可用 `ASTRO_DEMO_EVENTS` 覆盖），`eventCount` 是事件数。
404 表示文件缺失，500 表示文件存在但不是合法数据集，`error` 字段会指出哪一段
不符合（例如 `session.source` 为空、`events[2].offsetMs` 不是数字）。

页面提示「示例数据不可用」表示两条来源都失败：服务接口与构建复制到
`/data/demo-events.json` 的静态副本。此时控制台仍展示真实捕获事件，不会因为示例
数据缺失而隐藏它们。

### 部署页面连不上本机服务

部署在 Vercel / GitHub Pages 的控制台页面提示「无法连接本地服务」时，按顺序检查：

1. 本机服务是否运行：`curl http://127.0.0.1:5678/api/health`；
2. 页面指向的地址是否正确：`?api=` 的值要与启动服务时打印的 URL 一致（端口变了就要改）；
3. 来源是否在允许列表里：`/api/health` 返回的 `corsOrigins` 数组必须包含页面的
   来源（协议 + 域名 + 端口），不匹配就在 `ASTRO_CORS_ORIGINS` 中补上并重启服务；
4. 浏览器控制台若显示 CORS 报错，通常是第 3 条；若显示请求被取消/阻止，确认页面
   是 `https://` 且服务绑定在 `127.0.0.1` 或 `localhost`（浏览器只允许 HTTPS 页面
   读取这两类本机地址）。

连上后如果长时间没有新事件，确认 Agent 确实产生了新的 Prompt（插件写入本地
JSONL 后服务才会推送），以及页面是否处于暂停同步状态（顶栏会显示 `paused`）。

### 本地有 running 时页面不更新

当前版本的服务按时间窗口下发快照（默认最近 3 小时）并拆成小批 `trace` 帧，加载大
历史不会阻塞实时推送。若仍不更新，依次确认：

1. 页面与服务版本一致（服务卡片里两边的版本号）；
2. `curl http://127.0.0.1:5678/api/health` 返回的 `clientCount` 至少为 1，说明页面
   确实连着；
3. 标签页没有被浏览器挂起（后台标签会暂停事件流，回到前台后自动续传）；
4. 顶栏不是 `paused`（已到「最长同步时长」）；
5. 服务的数据目录就是录制器写入的目录（服务卡片 → 数据目录）。

### 状态显示 offline

检查服务是否运行、页面端口是否正确，以及 `/api/stream` 是否可连接。开发模式下还要检查 Vite 代理目标是否与 API 端口一致。

### 安装或新会话启动后没有自动打开控制台

确认 Hook 在 `pnpm build` 或 `pnpm build:native-plugins` 之后安装，并检查安装包内
`dist/index.html` 与 `server/server.mjs` 是否存在。所有客户端的安装包均位于
`~/.astrox/plugins/astro`。
若 PID 文件对应的进程已不存在，删除 `<data-root>/dashboard-<port>.pid` 后重新提交
消息。预览页打开过一次后不再自动弹出；想让它再次自动打开，删除数据根目录下的
`preview-state.json`。设置
`ASTRO_AUTO_OPEN=0` 会按预期关闭自动启动。

### 已运行 Agent 但没有事件

检查：

1. 对应客户端 Hook 配置是否存在；
2. Hook 命令中的 `trace-recorder.cjs` 路径是否有效；
3. Hook 与服务是否解析到相同的 `ASTRO_HOME` 或 `ASTRO_TRACE_DIR`；
4. 是否在安装 Hook 之后新建了会话；
5. JSONL 文件是否有新增内容；Trae 应检查
   `~/.astrox/trae/YYYY/MM-DD/HH_mm_ss-<sessionId>/events.jsonl`。
6. `/api/health` 返回的 `dataRoot` 和 `traceFiles` 是否指向同一数据根目录。
7. Hook stderr 是否出现 `ASTRO event was not recorded`；该消息说明写入失败而非 UI 延迟。

### 第一轮有记录，后续问答没有记录

`Stop` 只表示当前回答完成，Hook 不应停止。依次确认：

1. 在同一 Agent 会话中连续提交两轮问题，不要重新使用旧的静态导出文件；
2. JSONL 行数在第二轮继续增加，且相同文本仍有不同事件 ID；
3. Hook 与服务使用相同 `ASTRO_HOME`；
4. SSE 重连后首先收到包含完整事件列表的 `reset`；
5. 修改 Hook 配置后已重载工作区或重启客户端。

### ChatGPT 导入后重复

同一文件正常不会重复。若文件路径、行顺序或原始行内容变化，确定性 ID 也会变化，可能被视为新事件。

### 拓扑长时间显示布局中

复杂子智能体拓扑需要更多路由时间。检查浏览器控制台是否存在 Worker 错误；Worker 不可用时系统会回退到主线程，界面可能短暂卡顿。

### 搜索结果与 API 不一致

LOG 搜索范围是当前 Prompt 子运行；`/api/search` 可在过滤范围内搜索服务端全部事件。
两者用途不同。

### 清空后仍看到数据

若页面曾导入本地文件，需要确认导入内存也已清空；若重新出现事件，可能有仍在运行的 Hook 正在继续追加。

### 显示 terminated，但事件中没有终止记录

将显示时长与 `appTimings.activeRunTimeoutMs` 比较。达到实时上限会直接派生
`terminated`，不会新增事件。通过 Raw 页签或导出的 JSONL，可将这种情况与
`Interrupt`、`SessionEnd`、取消或中止证据区分。显示时长恰好封顶为配置阈值，是
超时派生的预期特征。

## 18. 验证与维护

发布或修改后运行：

```bash
pnpm test
pnpm typecheck
pnpm build
pnpm build:native-plugins
```

自动化套件覆盖事件模型、Hook、连续问答、Prompt 子运行、SSE 重连、存储、迁移、
原子投影、拓扑路由、偏好持久化、环境边界和 Vite 代理；当前通过数量以
`pnpm test` 输出为准。

重点手工检查：

- 桌面端三栏展开/折叠；
- `1440 × 900` 桌面视口下三栏、工具栏和回放区无遮挡；
- 拓扑和轨迹切换；
- 四个平台切换；
- Prompt 层级展开、子运行选择、内部滚动和 Live 自动跟随；
- 回放、拖动和速度；
- 导入/导出；
- SSE 新事件和文件截断后的 reset；
- 原子选择、日志选择和检查器同步；
- 深色、浅色和跟随系统主题；
- 刷新后 History、Events、主题和平台选择保持；
- active 会话时长每秒更新、24 小时封顶并在超时后显示 `terminated`；
- 在阈值前 1 毫秒、恰好阈值和超过阈值三个位置验证精确行为；
- 验证 waiting 子行超时、waiting 父行冻结，以及历史终态时长不被截断；
- production 空数据不生成 Demo；
- SSE 断线期间新增事件可由重连 `reset` 补齐。

更完整的协议说明见 [事件协议参考](event-protocol-zh.md)，权限、备份、恢复、升级
和故障矩阵见 [运维与故障处理手册](operations-zh.md)。
