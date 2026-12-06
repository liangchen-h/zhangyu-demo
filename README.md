# 帐语 · 会说话的记账智能体

一句话记账，剩下的交给它：记完还能问、能改、能算。改和删必须你点确认才生效。

**在线演示（浏览器直接打开，不用安装）**：<https://liangchen-h.github.io/zhangyu-demo/>

> 演示版是纯前端实现，账本存在**你自己浏览器**里。
> 换个设备、换个浏览器打开都是空的；你写的数据别人看不到，别人写的你也看不到。
> 想要一份共同的账本，得用下面「方式二」跑后端。

---

## 目录

- [它是什么](#它是什么)
- [两种形态](#两种形态)
- [技术栈](#技术栈)
- [系统结构](#系统结构)
- [本地运行](#本地运行)
- [部署到 GitHub Pages](#部署到-github-pages)
- [打包安卓 App](#打包安卓-app)
- [测试](#测试)
- [目录说明](#目录说明)

---

## 它是什么

原来的记账软件只管记，不管想。你输入「午饭 35」，它存一条「午饭 35」，然后你还得自己去看这个月花了多少、哪块超了。

帐语把角色换了一层：**从录入器变成能对话的账本**。

| 你说 | 它做 |
| --- | --- |
| 昨天中午吃兰州拉面花了 32 块 | 落一笔餐饮 32，日期是昨天 |
| 这个月花了多少 | 回「一共 3 笔，支出 ¥84.00」+ 分类占比条 |
| 刚才那笔改成 35 | **出一张对比卡片，不动数据库**；点了确认才写 |
| 把记录都删了 | 直接拒绝，不给提案 |

三件事支撑上面这些：

1. **函数调用**：给模型六个工具（记账/查流水/算统计/看预算/改一笔/删一笔），由它决定该调哪个。
2. **改删必须确认**：这两个工具只生成待确认提案（`actionId`），后端不提供免确认的写删接口。
3. **定位与校验在后端**：模型说改哪笔不算数，后端按 id → 关键词 → 上一笔三级兜底定位，确认时还要比对五个字段有没有被别人改过。

---

## 两种形态

| | 安卓 App（产品） | 网页演示版 |
| --- | --- | --- |
| 后端 | 机内 Python + SQLite | 无，数据在 IndexedDB |
| 接口 | 66 个 HTTP 路由 | 66 个同名本地函数 |
| 断网 | 可用 | 可用（除 AI 对话） |
| 自动记账 | 读系统通知，付款即记 | 做不到（浏览器无权限） |
| 数据共享 | 单机私有 | 每个浏览器各存各的 |
| 用途 | 实际使用 | 演示、验收、跨设备点开就看 |

两版共用同一份 React 前端。切换只靠一个环境变量，见「部署到 GitHub Pages」。

---

## 技术栈

**后端**

- Python 3.12 + FastAPI 0.148（自带请求体校验，参数错直接 422）
- MySQL 8.4 / SQLite 双引擎，同一套 SQL 两边都能跑（`app/db_sqlite.py` 负责方言翻译）
- 数据库访问没有 ORM，手写 `%s` 占位符 + 游标上下文管理器
- 大模型：SiliconFlow 的 `deepseek-ai/DeepSeek-V4.1-Flash`，`requests` 直连 HTTP，不引 SDK

**前端**

- React 19 + Vite 8，原生 CSS 变量做主题，不引 UI 库
- 五页横向滑动（对话 / 概览 / 流水 / 分类 / 设置），`transform` 切页
- 图表手写 SVG，没有图表库
- 演示版用 IndexedDB 替代后端，五个对象仓库：`records` / `categories` / `kv` / `sessions` / `actions`

**移动端**

- Android 原生壳 + WebView 装前端，Chaquopy 把 Python 塞进 APK
- 通知监听（`NotificationListenerService`）抓微信支付宝付款通知
- 无障碍服务做兜底补记
- Release 已开 R8 混淆 + 资源压缩

---

## 系统结构

```
┌──────────────────────────────────────────────┐
│  前端（React 19）                             │
│  对话页 / 概览 / 流水 / 分类 / 设置            │
└───────────────┬──────────────────────────────┘
                │ HTTP（App / 本机）      或者直接调本地函数（演示版）
┌───────────────▼──────────────────────────────┐
│  接口层 app/api/        15 个路由模块          │
│  鉴权 · 参数校验 · 统一错误语义                │
└───────────────┬──────────────────────────────┘
┌───────────────▼──────────────────────────────┐
│  领域层 app/repos · app/services              │
│  记录/分类/预算存取 · 统计汇总 · 会话与提案     │
└───────────────┬──────────────────────────────┘
┌───────────────▼──────────────────────────────┐
│  数据层 MySQL 8.4 / SQLite                    │
│  12 张表：records budgets categories ...      │
│  agent_sessions / agent_actions（智能体专用）  │
└──────────────────────────────────────────────┘

        智能体 app/ai/
        ├── client.py  模型客户端（HTTP 直连）
        ├── agent.py   六工具 · 主循环 · 确认机制 · 定位
        └── judge.py   规则兜底解析
```

**智能体一次对话的完整链路**

```
用户一句话
   ↓
规则解析（app/services/parse.py）能认就直接记，不花钱
   ↓ 认不出
带 tools 的 POST 发给模型
   ↓ 模型返回 tool_calls
执行工具（查库 / 算统计 / 生成提案）
   ↓ 结果作为 tool 消息回喂
模型再决定：继续调工具，还是给最终回复
   ↓ 最多 6 轮
前端渲染：气泡 + 卡片（记录 / 统计 / 待确认）
   ↓ 用户点确认
后端单事务：抢状态 → 比旧值 → 写账 → 提交
```

---

## 本地运行

### 方式一：单端口（推荐，最省事）

```bash
# 1. 装依赖
pip install -r requirements.txt

# 2. 起服务（SERVE_WEB=1 时它同时托管前端页面）
#    Windows PowerShell：
$env:SERVE_WEB=1; uvicorn app.app:app --host 0.0.0.0 --port 8000
#    macOS / Linux：
SERVE_WEB=1 uvicorn app.app:app --host 0.0.0.0 --port 8000
```

浏览器打开 <http://localhost:8000>。

### 方式二：前后端分离（改前端时用）

```bash
# 终端 1：后端
uvicorn app.app:app --host 127.0.0.1 --port 8000

# 终端 2：前端
cd web
npm install
npm run dev          # http://localhost:5173
```

两套用的是同一个后端，数据和接口完全一致，只是端口不同。

### 数据库

默认连本机 MySQL 8（读 `.env` 里的 `DB_*`）。没有 MySQL 也能跑：

```bash
# Windows
$env:DB_ENGINE="sqlite"
# macOS / Linux
export DB_ENGINE=sqlite
```

会自动在项目目录建 `zhangyu.db`，12 张表自动创建，不需要手动建库。

### 配置项

复制 `.env.example` 成 `.env`，按需填：

| 键 | 说明 |
| --- | --- |
| `DB_HOST` `DB_PORT` `DB_USER` `DB_PASSWORD` `DB_NAME` | MySQL 连接 |
| `DB_ENGINE` | `mysql`（默认）或 `sqlite` |
| `SILICONFLOW_KEY` | AI 对话和语音识别的 key，不填则退回规则解析 |
| `SERVE_WEB` | `1` 时后端同时托管前端页面 |

不填任何 key 也能跑：记账走规则解析，查询走本地统计，只有需要理解模糊说法时才调模型。

---

## 部署到 GitHub Pages

演示版是一条纯静态流水线：**本地构建 → 推产物 → Pages 托管**。全程不需要服务器，不需要域名，免费且永久。

### 前置

- 一个 GitHub 账号
- 本地装好 Node 18+（构建用）
- 仓库必须是**公开**的 —— 私有仓库开 Pages 要付费

### 第 1 步：构建产物

```bash
cd web
npm install
VITE_LOCAL=1 npm run build
```

Windows PowerShell 写法：

```powershell
$env:VITE_LOCAL="1"; npm run build
```

`VITE_LOCAL=1` 做两件事：把 `api/index.js` 的引用换成 `api/index.local.js`（数据落 IndexedDB），并把 `base` 设成 `./`（子路径部署必须，否则资源全 404）。

产物在 `web/dist/`：`index.html` + `assets/app.js` + `assets/style.css` + 图标若干。

### 第 2 步：建仓库

在 GitHub 上新建一个**公开**仓库，比如 `zhangyu-demo`。不要勾选初始化 README。

### 第 3 步：推产物

```bash
cd web/dist
git init
git add -A
git commit -m "deploy"
git branch -M main
git remote add origin https://github.com/<你的用户名>/zhangyu-demo.git
git push -f origin main
```

只推 `dist` 里的文件，不要推整个前端工程。

### 第 4 步：开 Pages

网页操作：仓库 **Settings → Pages → Source 选 `Deploy from a branch` → Branch 选 `main` / `(root)` → Save**。

命令行也可以（需要 token，`repo` 权限）：

```bash
curl -X POST \
  -H "Authorization: token <你的token>" \
  -H "Accept: application/vnd.github+json" \
  https://api.github.com/repos/<用户名>/zhangyu-demo/pages \
  -d '{"source":{"branch":"main","path":"/"}}'
```

### 第 5 步：等一两分钟

地址是 `https://<你的用户名>.github.io/zhangyu-demo/`。

首次部署通常 1 分钟生效；如果 404，去 **Actions** 页看构建状态，或者确认仓库根目录有 `.nojekyll`（没有就 `touch .nojekyll` 再推一次，防止 Jekyll 吃掉 `_` 开头的文件）。

### 第 6 步（可选）：配 AI

演示版默认不填 key 也能用——带金额的句子走规则解析直接记账，「这个月花了多少」走本地统计。只有说法很模糊（比如「昨天那顿饭」）时才需要模型。

要开 AI：进 **设置 → AI服务key**，粘一个 SiliconFlow 的 key（[注册地址](https://cloud.siliconflow.cn/)），存浏览器 localStorage。key 只在你自己的浏览器里，不会上传到任何地方。

### 更新一版

改完代码重复第 1、3 步即可，Pages 会自动重新发布。

### 这套部署的优缺点

**优点**

- 零成本、永久在线，不依赖任何一台机器开着
- HTTPS 直接可访问，别人点开就用，不用装东西、不用开代理
- 改一版推一次，一两分钟生效
- 同一份 React 代码，换数据层就能跑，不用维护两套

**缺点**

- **账本存在浏览器里**，换设备、换浏览器、清缓存都会"丢"（其实是在另一个地方）
- **数据不共享**：你写的数据别人看不到，别人写的你也看不到
- 没有通知监听，做不到付款自动记账
- AI 要填自己的 key，没 key 时只能走规则解析

结论：**用来演示和验收足够；真要多人共用一份账，还是得有后端**。

---

## 打包安卓 App

```bash
python tools/build_apk.py
```

产物在 `out/zhangyu-<版本>.apk`。这个脚本会依次做：

1. 构建前端（走 `SERVE_WEB` 那套线上接口，不是 IndexedDB）
2. 把 `web/dist` 拷进 `android-py/app/src/main/assets/www`
3. 把 `app/` 下的 62 个 `.py` 同步到 `android-py/app/src/main/python`
4. 读 `.env` 里的 key，混淆后写进 `pyconfig.py`
5. 生成 `Gen.java`（key 的二次拼接）
6. 调 gradle 打 Release（R8 混淆 + 资源压缩）

依赖：JDK 17、Android SDK、Gradle 8.9。

---

## 测试

```bash
# 45 条人工用例（记账/模糊/查询/统计/多轮/安全六组）
python tools/checks/check_agent.py

# 接口契约
python tools/checks/check_all_api.py

# 并发确认只能成功一次
python tools/check_race.py

# 事务回滚（人为让写账失败）
python tools/check_tx.py

# 提案状态
python tools/check_pending.py

# 日期区间统计
python tools/check_range.py
```

跑完 `check_agent.py` 会打印清理结果，测试数据按本轮登记的 id 精确删除，不会动真实账目。

---

## 目录说明

```
app/                后端
  api/              15 个路由模块
  repos/            数据访问（records / categories / budgets / agent_store）
  services/         业务计算（统计 / 解析 / 账单）
  ai/               模型客户端 · 智能体 · 规则兜底
web/                前端
  src/
    components/     页面与组件
    api/            index.js（HTTP）· local.js（IndexedDB）· localagent.js（浏览器智能体）
    lib/            IndexedDB 封装 · 分类配色 · 格式化
    styles/         tokens / base / ui / motion / app / chat
android/            Android 资源与 Manifest（ic_launcher、seed 库）
android-py/         Chaquopy 工程（Java 壳 + Python 打包配置）
tools/              打包、文档生成、自检脚本
deploy/             服务器一键部署（systemd + SQLite）
sample/             账单样例
```

---

## 许可

课程项目，仅供学习参考。
