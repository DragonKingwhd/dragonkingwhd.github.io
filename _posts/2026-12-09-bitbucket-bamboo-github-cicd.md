---
layout: post
title: "Bitbucket、Bamboo 与 GitHub：CI/CD 自动构建到底在干什么，以及个人博客怎么选"
date: 2026-12-09 21:30:00 +0800
categories: [工程实践, CI/CD]
tags: [GitHub, Bitbucket, Bamboo, 自动构建, Jekyll, 博客架构]
author: "Dragonking"
excerpt: "很多人把 Bitbucket 和 Bamboo 混为一谈，也搞不清为什么有些项目要写一堆 .yml 流水线，而 GitHub Pages 却什么都不写就能自动发布。本文从概念、平台差异到个人博客 + 网页 Admin 的真实场景，一次讲清楚 CI/CD 的边界和选型。"
---

## 一个常见的困惑：为什么我的博客没写 `.yml` 也能自动上线？

折腾个人博客或团队代码托管时，经常会听到几个绕来绕去的名字：**GitHub**、**Bitbucket**、**Bamboo**、**CI/CD**、**`.yml` 流水线**。

刚接触这套体系的人很容易产生三个疑问：
1. 公司里用 Bitbucket 配 Bamboo，是不是代表 Bitbucket 必须靠 Bamboo 才能自动构建？
2. 同样是 Git 托管平台，Bitbucket 和 GitHub 到底差在哪，迁移成本高不高？
3. 为什么别人部署项目要写几十行 `.github/workflows/deploy.yml`，而我把 Jekyll 博客推上 GitHub Pages，**一行流水线配置都没写**，甚至在网页 Admin 里点一下“发布”，几十秒后网站就自己更新了？

这篇文章把这几个问题串起来讲透，最后落回到一个最实用的结论：**什么时候用平台默认托管就够了，什么时候才需要自己动手设计自动构建。**

---

## 一、Bitbucket 与 Bamboo 的关系：不是绑定，而是两代产品

很多人以为 Bitbucket 和 Bamboo 是“代码仓库 + 构建工具”的固定搭档，其实这主要是历史印象——它们确实都属于 **Atlassian** 家族（也就是做 Jira 和 Confluence 的那家公司），但定位完全不同：

- **Bitbucket Cloud 自带云端构建：Bitbucket Pipelines**  
  如果你现在使用的是云端版 Bitbucket（`bitbucket.org`），它原生内置了 **Bitbucket Pipelines**。你只需要在仓库根目录放一个 `bitbucket-pipelines.yml`，每次推代码就会在 Atlassian 托管的云端容器里自动跑构建，**完全不需要 Bamboo**。
- **Bamboo 是传统的自建（Self-hosted）CI/CD 服务器**  
  Bamboo 诞生于云原生流水线流行之前，属于需要你自己准备服务器、安装软件、配置构建代理（Build Agent）并长期维护的重型 CI 服务器。它常见于内网部署的 Bitbucket Server / Data Center 环境。
- **官方大方向：向云端 Pipelines 迁移**  
  Atlassian 自己也在持续引导团队从传统自建的 Bamboo 迁移到云端 Bitbucket Pipelines（Server 产品线已经停止支持，重心全面转向 Cloud）。

一句话总结：**Bitbucket Cloud ≠ 必须配 Bamboo。** 现代云端托管平台（GitHub、GitLab、Bitbucket Cloud）都已经把 CI/CD 做成了自带的云端服务，除非受限于内网合规或特殊硬件环境，否则个人和中小团队根本不需要自己养一台 Bamboo 服务器。

---

## 二、Bitbucket vs GitHub：工作流相似，生态与成本差很远

从纯粹的 Git 操作来看，Bitbucket 和 GitHub 几乎一模一样：都是建仓库、提 Pull Request（PR）、做代码评审、配置分支保护、用 `.yml` 触发自动构建。但真正决定“选谁”的，是下面四个核心差异：

| 对比维度 | GitHub | Bitbucket Cloud |
| :--- | :--- | :--- |
| **免费构建额度** | 公开仓库**不限分钟数**；私有仓库每月 **2,000 分钟**免费（GitHub Actions） | 免费版每月仅 **50 分钟**构建额度（Bitbucket Pipelines） |
| **静态网站托管** | 原生自带 **GitHub Pages**，推代码即上线；Vercel / Cloudflare Pages 一键接入 | 无原生 Pages 托管，通常需配合外部服务（如 Cloudflare Pages） |
| **生态与插件市场** | **GitHub Marketplace** 极其庞大，几乎任何任务都有现成 Action 可复用 | 插件与集成以 Atlassian 全家桶（Jira / Trello / Confluence）为主 |
| **社区与协作习惯** | 全球开源默认标准，第三方工具（如网页 CMS、OAuth 登录）优先支持 | 更多用于企业私有项目和 Jira 深度绑定的团队 |

### 如果想从 Bitbucket 迁到 GitHub，成本高吗？

要分两部分看：

1. **代码和提交历史：几乎零成本。**  
   Git 本身是分布式的，把本地仓库的 `remote` 指向新的 GitHub 地址，执行 `git push --mirror`（或推主分支和标签），几十秒就能把全部提交记录原封不动搬过去。
2. **真正的迁移成本在“周边设施”。**  
   包括：把 `bitbucket-pipelines.yml` 改写成 GitHub Actions 的 `.github/workflows/*.yml`、重新配置环境变量和密钥（Secrets）、重建分支保护规则，以及处理与 Jira 单号的联动。

如果你的项目只是静态博客或个人工具，没有复杂的企业流水线，迁移到 GitHub 几乎是“改个远程地址就完事”。

---

## 三、什么是自动构建（CI/CD）？`.yml` 流水线在干什么？

把“自动构建”拆开看，其实就是两个动作：

- **CI（Continuous Integration，持续集成）**：你每次把代码推上去，云端自动帮你做“体检”和“打包”——比如检查语法、安装依赖、把 Markdown 和模板编译成 HTML、跑一遍单元测试。
- **CD（Continuous Deployment，持续部署）**：体检和打包通过后，自动把生成的产物（比如 `_site/` 目录里的静态网页）推送到服务器或 CDN 上，让用户立刻看到最新版。

<svg viewBox="0 0 660 210" xmlns="http://www.w3.org/2000/svg" style="max-width: 100%; height: auto;">
  <defs>
    <marker id="arr-cicd" markerWidth="10" markerHeight="10" refX="9" refY="3" orient="auto">
      <path d="M0,0 L9,3 L0,6 z" fill="var(--primary-color)"/>
    </marker>
  </defs>
  <rect x="20" y="55" width="125" height="72" rx="8" fill="var(--bg-secondary)" stroke="var(--text-secondary)" stroke-width="2"/>
  <text x="82" y="84" fill="var(--text-primary)" text-anchor="middle" font-family="Inter, sans-serif" font-size="13">1. 代码变更</text>
  <text x="82" y="106" fill="var(--text-secondary)" text-anchor="middle" font-family="Inter, sans-serif" font-size="11">git push / Web Admin</text>

  <path d="M 148 91 L 185 91" stroke="var(--primary-color)" stroke-width="2" marker-end="url(#arr-cicd)"/>

  <rect x="190" y="55" width="140" height="72" rx="8" fill="var(--bg-secondary)" stroke="var(--primary-color)" stroke-width="2"/>
  <text x="260" y="84" fill="var(--text-primary)" text-anchor="middle" font-family="Inter, sans-serif" font-size="13">2. 触发 Runner</text>
  <text x="260" y="106" fill="var(--text-secondary)" text-anchor="middle" font-family="Inter, sans-serif" font-size="11">按 .yml 启动干净虚拟机</text>

  <path d="M 333 91 L 370 91" stroke="var(--primary-color)" stroke-width="2" marker-end="url(#arr-cicd)"/>

  <rect x="375" y="55" width="130" height="72" rx="8" fill="var(--bg-secondary)" stroke="var(--primary-color)" stroke-width="2"/>
  <text x="440" y="84" fill="var(--text-primary)" text-anchor="middle" font-family="Inter, sans-serif" font-size="13">3. CI 编译构建</text>
  <text x="440" y="106" fill="var(--text-secondary)" text-anchor="middle" font-family="Inter, sans-serif" font-size="11">装依赖 · jekyll build</text>

  <path d="M 508 91 L 545 91" stroke="var(--primary-color)" stroke-width="2" marker-end="url(#arr-cicd)"/>

  <rect x="550" y="55" width="95" height="72" rx="8" fill="var(--bg-secondary)" stroke="var(--text-secondary)" stroke-width="2"/>
  <text x="597" y="84" fill="var(--text-primary)" text-anchor="middle" font-family="Inter, sans-serif" font-size="13">4. CD 上线</text>
  <text x="597" y="106" fill="var(--text-secondary)" text-anchor="middle" font-family="Inter, sans-serif" font-size="11">发布到 Pages CDN</text>

  <text x="330" y="172" fill="var(--text-secondary)" text-anchor="middle" font-family="Inter, sans-serif" font-size="12">无论你在本地 push 还是在网页后台点发布，本质都是生成新 Commit 并走完这条链路</text>
</svg>

### `.yml` 流水线文件里到底写了什么？

不管是 GitHub Actions 的 `.github/workflows/deploy.yml`，还是 Bitbucket Pipelines 的 `bitbucket-pipelines.yml`，本质上都是**一份给云端机器人看的步骤清单**。比如一个标准的 Jekyll 自定义部署流程长这样：

```yaml
name: Build and Deploy Jekyll

on:
  push:
    branches: [ main ] # 1. 什么时候触发：main 分支有新提交时

jobs:
  build:
    runs-on: ubuntu-latest # 2. 用什么机器：一台全新的 Ubuntu 虚拟机
    steps:
      - uses: actions/checkout@v4       # 3. 第一步：把仓库代码拉下来
      - uses: ruby/setup-ruby@v1        # 4. 第二步：装好 Ruby 和缓存依赖
        with:
          bundler-cache: true
      - run: bundle exec jekyll build   # 5. 第三步：编译生成 _site/ 静态网页
      - uses: actions/upload-pages-artifact@v3 # 6. 第四步：打包上传给 GitHub Pages
```

### 那为什么 GitHub Pages 默认不需要写 `.yml` 就能编译 Jekyll？

原因很简单：**GitHub 在后台替你内置了一条“隐式默认流水线”。**

GitHub Pages 最早就是围绕 Jekyll 设计的。当你在仓库设置里选择了 `Deploy from a branch`（从分支部署）时，GitHub 每次检测到 `main` 分支有更新，就会自动在后台拉起一条内部工作流（通常叫 `pages-build-deployment`），使用官方预装好的一套安全白名单插件和固定 Ruby 环境，帮你悄悄跑完 `jekyll build` 并把结果推到 CDN。

换句话说，**不是没有流水线，而是平台把流水线藏起来了**。代价是：你只能用它白名单里允许的插件和 Ruby 版本；一旦你想用第三方自定义插件，就必须自己写 `.yml` 接管构建权。

---

## 四、实战选型：什么时候用默认托管，什么时候自己设计流水线？

回到我们自己维护个人博客的真实场景。现在很多博客会搭配一个纯静态的网页后台（例如挂载在 `/admin/` 下的 Decap CMS / Sveltia CMS，通过 GitHub OAuth PKCE 登录）。

当你在浏览器里写完一篇日记、改好“最近状态”，点击 **Publish（发布）** 时，网页后台其实并没有连接什么数据库——它只是调用 GitHub API，替你往仓库的 `main` 分支提交了一个新的 Git Commit。

这个动作和你在终端里敲 `git push` 是完全等价的。Commit 一落地，GitHub Pages 的自动构建就会被瞬间唤醒，几十秒后新文章就出现在了线上。

在这个前提下，怎么判断自己需不需要折腾自定义 CI/CD？可以直接对照下面这张决策表：

| 场景需求 | 推荐方案 | 原因 |
| :--- | :--- | :--- |
| **个人 Jekyll 博客 + 网页 Admin 发布**<br>使用默认主题或官方白名单插件 | **GitHub Pages 默认分支托管**（零 `.yml`） | 零维护成本，网页 Admin 提交即触发构建，几十秒生效 |
| **需要自定义 Jekyll 插件**、指定 Ruby 版本，或混合前端打包（如 Vite / Tailwind） | **GitHub Actions 自定义 `.yml`** | 需要完整控制构建环境，把编译好的 `_site/` 交给 Pages 发布 |
| **希望每个 PR 都有独立预览链接**，或国内访问速度要求更高 | **Cloudflare Pages / Vercel 托管** | 连接 GitHub 仓库后同样免写 `.yml`，且自带分支预览和全球边缘节点 |
| **企业内网代码不出域**、需要连接专用硬件或私有构建集群 | **自建 Runner / 传统 CI（如 Bamboo、Jenkins）** | 满足安全隔离、内网部署或特殊算力环境要求 |

---

## 小结

把几个容易混淆的概念理顺后，其实非常清晰：

1. **Bitbucket Cloud 自带云端 Pipelines**，不需要和自建的 Bamboo 绑定；Bamboo 属于逐渐退居二线的传统自建服务器。
2. **GitHub 与 Bitbucket 的核心差距在生态与免费额度**，个人项目与静态站点选 GitHub（配合 GitHub Pages 或 Cloudflare Pages）几乎是省心最优解。
3. **`.yml` 流水线只是把“拉代码 → 装环境 → 编译 → 发布”写给云端机器看**；GitHub Pages 之所以默认不用写，是因为平台为你内置了一套标准的 Jekyll 隐式构建流程。
4. **能用平台默认托管就别过度设计**。对于“个人博客 + 网页 Admin”这套轻量架构，让 Git 提交直接驱动平台默认构建，就是最稳定、维护成本最低的工程实践。
