<p align="center"><img src="docs/images/hero.zh.png" alt="有序：需求、排期、项目和资料，一个地方管好" width="100%"></p>

<p align="center">
  <b>给用 AI 写代码的小团队：需求有先后，资料丢不了，进度不用问。</b><br>
  <a href="README.md">English</a> · 简体中文
</p>

<p align="center">
  <img src="https://img.shields.io/badge/License-MIT-2b59ff" alt="MIT">
  <img src="https://img.shields.io/badge/Node-%E2%89%A5%2022.18-1f9d61" alt="Node 22.18 以上">
  <img src="https://img.shields.io/badge/%E6%95%B0%E6%8D%AE%E5%BA%93-SQLite%EF%BC%8C%E4%B8%8D%E7%94%A8%E5%8F%A6%E8%A3%85-444" alt="SQLite，不用另装数据库">
  <img src="https://img.shields.io/badge/MCP-Claude%20Code%20%C2%B7%20Codex-8b5cf6" alt="支持 MCP">
</p>

<p align="center"><img src="docs/images/preview.zh.webp" alt="演示：提需求、排期、报进度、探索" width="88%"></p>

## 它解决什么

| 你可能正遇到 | 有序怎么做 |
|---|---|
| 客户、销售、领导都直接找研发，一件没做完，下一件又来了 | 所有要求从一个口进，评审后才排给人 |
| 谁都说自己最急 | 可以插队，但先看清会推迟哪几件、推到哪天，再由领导批准 |
| “做到哪了？”每天被问十遍 | 每个需求有进度条和一句大白话，由 AI 编程工具边做边更新 |
| 工期靠拍脑袋 | 参考以前类似的任务实际用了几天，并写明依据 |
| 半年前的源码和方案找不到了 | 登记在册，每天自动检查还在不在，丢了当天提醒 |
| 同一个报错，修了又修 | 做完自动起草经验，下次贴一句报错就能搜到 |
| 不该看的人也看到了 | 默认只有相关的人看得到，可以指定谁能看 |

## 看一眼

<table>
  <tr>
    <td width="50%"><img src="docs/images/queue.zh.png" alt="排期"><br><b>排期</b>：每人一列，正在做的、排队的、卡住的一目了然，拖动就能调整</td>
    <td width="50%"><img src="docs/images/request.zh.png" alt="需求"><br><b>需求</b>：提的人自己就能看到走到哪一步、预计哪天完成</td>
  </tr>
  <tr>
    <td><img src="docs/images/home.zh.png" alt="工作台"><br><b>工作台</b>：手上几件、各自的进度，轮到自己处理的事都在这里</td>
    <td><img src="docs/images/explore.zh.png" alt="探索"><br><b>探索</b>：正在试的新方向放在一处，成果和踩过的坑大家都看得到</td>
  </tr>
</table>

## 都有什么

- **需求与排期**：AI 把聊天记录整理成需求，拆任务、估工期、建议负责人；做完只等发版的单独一档
- **项目**：进度、任务、文档、源码位置放在一起，归档前按清单查一遍缺不缺
- **知识库**：文档带历史版本，经验越用越准，源码和交付包登记位置并每天检查
- **文档归档**：标书、合同、证照，按人控制谁能看，说一句话就能找到
- **聊天**：单聊、群聊，一句话直接变成需求
- **探索**：新方向的进展、成果和经验，图片和短视频直接看
- **软件版本**：读一份线上清单，客户报哪种叫法都能查到是不是最新
- **问 AI**：回答标明出处，只用提问的人有权限看的内容
- **客户端**：Windows 带反馈助手和局域网直传，另有安卓客户端和微信小程序外壳

## 三步跑起来

需要 Node 22.18 或更新版本，不用另装数据库。

```bash
npm ci
npm run build
npm start -- --lang zh
```

打开 `http://localhost:8600`，按提示建管理员，安装码在 `data/setup-code.txt`。

默认是英文，中文要加 `--lang zh`，或把环境变量 `PM_LANG` 设成 `zh`。

想先看看，用示例数据启动演示，打开 `http://localhost:8601`。账号写在 `scripts/demo.ts` 开头。

```bash
npm run demo -- --lang zh
```

用 Docker 部署：`npm run package` 会在 `release/` 里生成一个不含源码的发布包，在里面把 `docker-compose.yml` 的 `PM_LANG` 改成 `zh`，再运行 `docker compose up -d --build`。放到公网时，前面要加带 HTTPS 的反向代理，并把 `PM_TRUST_PROXY` 设成 `1`。

## 接上你的 AI 编程工具

在网页的“接入 AI 工具”里建一个令牌，再运行一条命令：

```bash
claude mcp add --transport http youxu http://localhost:8600/mcp --header "Authorization: Bearer 你的令牌"
```

之后它就能领任务、读需求和附件、报进度、传截图和短视频、查以前的办法，也能替你提需求和派工。

- **权限和你本人一样**，网页上做不到的，它也做不到
- **会影响别人的事先说明影响**，你同意了才执行
- **系统更新后自动换成新工具**，不用重连

系统里的 AI 默认用 DeepSeek，也支持 Claude、通义千问、本机 Ollama 和任何兼容 OpenAI 的接口。不配置也能用，只是没有 AI 按钮。

## 怎么组成的

```mermaid
flowchart LR
  W[网页和手机] --> S
  D[Windows 客户端] --> S
  A[安卓和小程序] --> S
  C[Claude Code 和 Codex] -- MCP --> S
  S[Node 单进程] --> DB[(SQLite)]
  S --> F[附件文件夹]
  S -. 可选 .-> L[大模型服务]
```

一个进程加一个 `data` 文件夹就是全部，搬家复制走就行。中文搜索在进程内完成，不用另装搜索服务。

| 环境变量 | 作用 | 默认 |
|---|---|---|
| `PM_PORT` / `PM_HOST` | 监听的端口和地址 | `8600` / `0.0.0.0` |
| `PM_DATA_DIR` | 数据放在哪 | `./data` |
| `PM_TRUST_PROXY` | 前面有反向代理时设成 `1` | `0` |
| `PM_LANG` | 界面、通知和 AI 用的语言，`zh` 中文，`en` 英文 | `en` |
| `PM_MANIFEST_CLEARSKY` / `PM_MANIFEST_NIMBUS` | “软件版本”读的两份清单，格式见 `tests/manifest.ts` | 空，不读 |

## 开发

```bash
npm run check                        # 类型检查
npm test                             # 接口和规则测试
npm run package && npm run smoke     # 打发布包，再把包跑起来验证
```

`server/` 后端，`web/src/` 网页，`shared/` 共用，`desktop/`、`mobile/`、`miniprogram/` 是各个客户端，里面的 `pm.example.com` 要换成你自己的域名。为什么这样设计，见[设计说明](docs/design.zh-CN.md)，每一版改了什么，见[更新记录](CHANGELOG.md)（英文）。

演示里的公司、人名、产品和版本号都是编的。

## 许可

[MIT](LICENSE)
