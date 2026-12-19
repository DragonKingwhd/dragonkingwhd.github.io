---
layout: post
title: "从固定底座到双足人形：理解 System 0 与正在演进的 S2/S1/S0 边界"
date: 2026-12-19 13:25:00 +0800
categories: [具身智能, 人形机器人]
tags: [System 0, VLA, 人形机器人, SuperSONIC, π1, 全身控制]
author: Dragonking
excerpt: "对比固定底座桌面臂（SO-101）与浮动底座双足人形的力学差异，梳理 Figure AI（Helix 02/2.5）、NVIDIA GEAR（SuperSONIC）与 Physical Intelligence（π₁）在 System 0、System 1 与 System 2 架构边界演进上的最新路线。"
---

> **写在前面**：这篇博客完全基于我个人有限的视野、近期读到的文章。如果某些控制或架构细节理解得不够到位，还请各位业内大佬和读者手下留情，非常欢迎在评论区指出和交流！

---

## 一、固定底座 vs 浮动底座：为什么单电机 PID 不足以让双足人形站稳？

要理解为什么人形机器人需要在 VLA 和底层电机之间专门引入 **System 0**，最直观的方式是将桌面机械臂与双足人形机器人的力学约束放在一起对比：

* **桌面机械臂（如 SO-101，固定底座 / Fixed-Base）**：底座通过夹具固定在桌面上，桌面与紧固件承担了所有反作用力和抗倾覆力矩。每个舵机（如 STS3215）只需各自运行独立的位置 PID 闭环（给定 30° 即转到 30°），关节之间无需协同处理整体重心平衡。
* **人形机器人（浮动底座 / Floating-Base）**：仅靠双脚支撑在地面上。躯干本身没有直接与大地刚性连接的驱动器，且足底与地面之间属于**单边接触约束**——地面只能提供向上的支撑力与有限摩擦力，无法拉住足底抵抗倾覆。

对于双足人形机器人而言，**即使只是站着不动，本质上也是一个需要主动闭环控制的问题**。

以一个典型场景为例：当人形机器人右手前伸去拿一个 3 kg 的盒子时，质心瞬间前移且外部负载突变。如果仅依赖各个关节电机的独立 PID，机器人会直接向前倾倒。在毫秒级到数十毫秒级的控制周期内，系统必须实时联动脚踝、膝盖、髋部、腰部与双臂协同发力，才能在执行操作的同时维持动态平衡。

---

## 二、什么是 System 0？从传统手写控制器到神经运动先验

借用丹尼尔·卡尼曼《思考，快与慢》中的概念，具身智能架构常被划分为 **System 2（慢思考）** 与 **System 1（快直觉）**。而在双足人形机器人中，上层视觉-语言-动作策略与底层电机驱动器（FOC / 电流环）之间，又多出了一层负责全身平衡与接触协调的 **System 0**——类似于生物体的**脊髓反射与小脑运动控制**，不处理复杂语义，只专注确保身体不摔、各关节力量协调。

这一层与传统腿足机器人中的 MPC + WBC（全身控制）在功能上有承接关系，但 2025–2026 年的核心变化在于：**System 0 正在从手写 C++ 控制代码，演进为数据驱动的神经运动先验（Neural Motion Prior）**。目前最具代表性的两条工程路线如下：

### 1. Figure AI（Helix 02 / Helix 2.5）：1 kHz 神经全身先验
* 在 **System 2（~7–9 Hz，VLM 语义推理）** 与 **System 1（~200 Hz，视触觉-动作策略）** 之下，部署了运行在 **~1 kHz** 的 **System 0**。
* 该层基于超过 **1,000 小时人类动作数据 + Sim-to-Real 强化学习** 训练而成，直接替代了此前 **109,504 行手写 C++ 控制代码**。
* 原本割裂的“站立、行走、操作”状态机被统一为连续的神经执行底座，使机器人在 30 个未见过的真实家庭环境中能够零样本完成床铺整理、叠毛巾等全身移动操作任务。

### 2. NVIDIA GEAR Lab（SONIC → SuperSONIC，2026.12）：50 Hz + 交互意图 + 重令牌化
2026 年 12 月开源发布的 **SuperSONIC** 展示了另一种清晰的工程范式：
* **频率不局限于 1 kHz**：SuperSONIC 的 System 0 运行在 **50 Hz**（下方对接电机底层 PD / FOC 环）。这说明 **System 0 的本质并非某个固定频率，而是将浮动底座的全身平衡与多关节协调封装为一个稳定的物理执行基座**。
* **引入“交互意图（Intent Token）”**：前代 SONIC 虽然能实时跟踪多样化的人类动作，但在上楼梯、拉沉重的门等强接触场景仍容易失败，原因在于缺少**交互意图**（即便精准复现抬脚动作，仍可能绊在第一级台阶上）。SuperSONIC 在动作 Token 之外增加了指定空间目标与夹爪指令的**意图 Token**，并在 Isaac Lab 的 **524,288 个并行环境、256 块 GPU** 上通过 PPO 针对 7 类任务联合训练出统一的 System 0。
* **重令牌化（Retokenization）**：针对“升级全身控制器版本后，历史遥操数据失效”这一工程痛点，SuperSONIC 在更换新版 System 0 时将其冻结，通过离线优化历史轨迹的运动 Token，使其在新控制器下尽可能精确地复现原始电机指令，实现“收集一次，随时重令牌化”。

---

## 三、S2、S1、S0 的边界，正在发生双向融合

如果仍然用“三个完全隔离的软件模块”来理解当下的前沿架构，已经滞后于实际进展。截至 **2026 年 12 月**，具身智能的架构演化呈现出明显的**双向融合**趋势：

### 1. 上层融合（S2 ↔ S1）：Physical Intelligence 的 π₁
早期解耦派双系统通常由独立的通用 VLM 充当 System 2，再外接独立的本地小策略作为 System 1。
而 Physical Intelligence 于 2026 年 12 月发布的 **π₁（Action-Native 多模态模型）** 将这两层在预训练阶段直接合为一体：
* 不同于在现成 VLM 上做下游微调的常规做法（消融实验表明直接套用 Qwen3-VL 效果显著更弱），π₁ 从**纯文本 8B LLM 起步并从头训练定制视觉编码器（RoboViT）**，在预训练初期就将机器人动作与文本、图像、视频作为同级一等模态联合训练。
* 模型采用 **Mixture of Transformers** 结构（8B 理解骨干 + Flow Matching 动作与未来视频联合生成专家 + Value 专家）。
* S2 与 S1 在权重和表征层面高度共享，但在推理时按**多层次异步频率**运行——任务层负责规划与记忆，运动层高频流式输出动作，将“物理任务时域（50% 进度标准）”从 π₀.₅ 的 8 秒、π₀.₇ 的 39 秒提升至 **6 分 53 秒**。

### 2. 下层贯通（S1 ↔ S0）：SuperSONIC 的统一动作空间与闭环后训练
在 SuperSONIC 中，同一个冻结的 System 0 上方可以无缝切换两种完全不同的 System 1（均预测未来 1.6 秒的全身运动与意图 Token）：
* **GR00T 2 Lightning**：世界-动作模型，通过 Flow Matching 联合预测未来视觉观测与全身动作，动作精度突出；
* **Qwen3.5-9B**：视觉语言模型，直接以自回归方式生成运动与意图 Token——这意味着 **VLM 本身已经可以直接输出全身动作 Token**；同时系统也验证了用计算机使用智能体 **Astra** 充当 System 2，通过机器人摄像头画面在控制界面中自主规划，在不到 8 分钟内完成 6 个未知数量物体的分类整理。
* 此外，在保持 System 0 冻结的前提下，通过在闭环仿真中分别用 **GRPO**（Qwen）与 **Flow-GRPO**（GR00T 2）对 System 1 进行强化学习后训练，真机下楼梯成功率从 **88% 提升至 98%**；整套感知与控制闭环全部运行在机载 **Jetson Thor** 上，仅依赖 RGB 视觉，无需显式深度图。

随着这类端到端神经架构的演进，**System 0、System 1 与 System 2 之间的软件界限正变得越来越模糊，最终甚至很难清晰区分“思考”在哪里结束、“运动”在哪里开始。**

---

## 四、2026 年底主流架构对照

<svg viewBox="0 0 700 396" xmlns="http://www.w3.org/2000/svg" style="max-width: 100%; height: auto; display: block; margin: 1.5rem auto;" font-family="'IBM Plex Sans SC', 'IBM Plex Sans', sans-serif">
  <defs>
    <marker id="arr-solid" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
      <path d="M0,0 L8,3 L0,6 z" fill="var(--text-secondary)"/>
    </marker>
    <marker id="arr-accent" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
      <path d="M0,0 L8,3 L0,6 z" fill="var(--primary-color)"/>
    </marker>
    <marker id="arr-accent-start" markerWidth="8" markerHeight="8" refX="1" refY="3" orient="auto">
      <path d="M8,0 L0,3 L8,6 z" fill="var(--primary-color)"/>
    </marker>
  </defs>

  <!-- Layer 1: System 2 -->
  <rect x="28" y="18" width="400" height="68" rx="8" fill="var(--bg-secondary)" stroke="var(--border-strong)" stroke-width="1.5"/>
  <text x="228" y="45" fill="var(--text-primary)" text-anchor="middle" font-size="14" font-weight="600">System 2 · 慢思考 / 长程规划 (~1–9 Hz)</text>
  <text x="228" y="67" fill="var(--text-secondary)" text-anchor="middle" font-size="11.5">Helix S2 VLM · Astra 智能体 · π₁ 任务层推理</text>

  <!-- Vertical dashed bidirectional connector S2 <-> S1 -->
  <line x1="228" y1="89" x2="228" y2="117" stroke="var(--primary-color)" stroke-width="1.6" stroke-dasharray="4,3" marker-start="url(#arr-accent-start)" marker-end="url(#arr-accent)"/>

  <!-- Layer 2: System 1 -->
  <rect x="28" y="120" width="400" height="68" rx="8" fill="var(--bg-secondary)" stroke="var(--border-strong)" stroke-width="1.5"/>
  <text x="228" y="147" fill="var(--text-primary)" text-anchor="middle" font-size="14" font-weight="600">System 1 · 视-触-本体感知与动作生成 (~4–200 Hz)</text>
  <text x="228" y="169" fill="var(--text-secondary)" text-anchor="middle" font-size="11.5">π₁ 生成专家 · Helix S1 · GR00T 2 / Qwen3.5-9B</text>

  <!-- Vertical dashed bidirectional connector S1 <-> S0 -->
  <line x1="228" y1="191" x2="228" y2="219" stroke="var(--primary-color)" stroke-width="1.6" stroke-dasharray="4,3" marker-start="url(#arr-accent-start)" marker-end="url(#arr-accent)"/>

  <!-- Layer 3: System 0 (highlighted) -->
  <rect x="28" y="222" width="400" height="72" rx="8" fill="var(--accent-soft)" stroke="var(--primary-color)" stroke-width="2"/>
  <text x="228" y="251" fill="var(--primary-color)" text-anchor="middle" font-size="14" font-weight="700">System 0 · 全身平衡、接触与交互意图 (50 Hz–1 kHz)</text>
  <text x="228" y="274" fill="var(--text-secondary)" text-anchor="middle" font-size="11.5">Figure Helix S0 (1 kHz) · NVIDIA SuperSONIC S0 (50 Hz)</text>

  <!-- Vertical solid connector S0 -> FOC -->
  <line x1="228" y1="294" x2="228" y2="318" stroke="var(--text-secondary)" stroke-width="1.6" marker-end="url(#arr-solid)"/>

  <!-- Layer 4: FOC -->
  <rect x="28" y="321" width="400" height="60" rx="8" fill="var(--bg-tertiary)" stroke="var(--border-strong)" stroke-width="1.5"/>
  <text x="228" y="346" fill="var(--text-primary)" text-anchor="middle" font-size="13.5" font-weight="600">底层电机驱动 · FOC / 电流环 / PD (10–20 kHz+)</text>
  <text x="228" y="366" fill="var(--text-secondary)" text-anchor="middle" font-size="11.5">单关节力矩精准执行</text>

  <!-- Right-side fusion trend 1: S2 <-> S1 -->
  <path d="M 436 52 L 450 52 L 450 154 L 436 154" fill="none" stroke="var(--primary-color)" stroke-width="1.5" stroke-dasharray="4,3"/>
  <line x1="450" y1="103" x2="464" y2="103" stroke="var(--primary-color)" stroke-width="1.5" stroke-dasharray="4,3"/>
  <rect x="464" y="75" width="212" height="56" rx="6" fill="var(--accent-soft)" stroke="var(--accent-border)" stroke-width="1.2"/>
  <text x="570" y="98" fill="var(--primary-color)" text-anchor="middle" font-size="11.5" font-weight="600">趋势 1：权重融合 &amp; 异步多频</text>
  <text x="570" y="117" fill="var(--text-secondary)" text-anchor="middle" font-size="10.8">π₁ / Qwen 直接输出动作 Token</text>

  <!-- Right-side fusion trend 2: S1 <-> S0 -->
  <path d="M 436 164 L 450 164 L 450 258 L 436 258" fill="none" stroke="var(--primary-color)" stroke-width="1.5" stroke-dasharray="4,3"/>
  <line x1="450" y1="211" x2="464" y2="211" stroke="var(--primary-color)" stroke-width="1.5" stroke-dasharray="4,3"/>
  <rect x="464" y="183" width="212" height="56" rx="6" fill="var(--accent-soft)" stroke="var(--accent-border)" stroke-width="1.2"/>
  <text x="570" y="206" fill="var(--primary-color)" text-anchor="middle" font-size="11.5" font-weight="600">趋势 2：统一动作空间 &amp; RL 后训练</text>
  <text x="570" y="225" fill="var(--text-secondary)" text-anchor="middle" font-size="10.8">共享 Motion + Intent Token</text>

  <!-- Right-side physical boundary note for FOC -->
  <rect x="464" y="330" width="212" height="42" rx="6" fill="var(--bg-secondary)" stroke="var(--border)" stroke-width="1"/>
  <text x="570" y="348" fill="var(--text-secondary)" text-anchor="middle" font-size="10.8">硬件物理执行边界</text>
  <text x="570" y="364" fill="var(--text-muted)" text-anchor="middle" font-size="10">高频电流环 / 电机伺服</text>
</svg>

| 路线代表 | System 2 / System 1 关系 | System 0 定位与频率 | 核心特点 |
| :--- | :--- | :--- | :--- |
| **Figure AI (Helix 02/2.5)** | 分层协作（~7–9 Hz VLM → ~200 Hz 视触觉策略） | **~1 kHz** 神经全身先验（替代 109,504 行 C++） | 端到端神经层级，陌生家庭零样本移动操作 |
| **NVIDIA GEAR (SuperSONIC)** | 外部 Agent（Astra）或 Qwen3.5-9B / GR00T 2 直接预测 1.6s Token | **~50 Hz** 神经全身控制器（Motion + Intent Token） | 全机载纯 RGB、重令牌化、524k 并行环境 PPO、开源 |
| **Physical Intelligence (π₁)** | **Action-Native 原生融合**（Mixture of Transformers 异步推理） | 面向多本体的通用大脑（双足人形仍需底层全身平衡托底） | 动作原生预训练，物理任务时域达 6 分 53 秒 |

---

## 五、小结

梳理上述进展后，关于 **System 0** 与 **层级边界模糊** 可以归纳为两点：

1. **正在消失的是“模型与代码之间的硬边界”**：过去“VLM 输出文本 + 独立操作策略 + 十万行手写 C++ WBC”的割裂拼接，正在被原生多模态预训练、统一潜在动作 Token 与神经全身控制先验取代。
2. **短期难以消失的是“物理动力学决定的时间尺度鸿沟”**：只要机器人以双足形态立于重力环境中，慢速语义规划（百毫秒级）与高频全身防倾覆控制（毫秒至数十毫秒级）之间就必然存在异步分工。模型架构可以不断融合，但 **System 0 所承担的全身平衡与接触稳定职能**，依然是人形机器人走向通用移动操作的基础设施。

尽管目前在精细桌面操作上，人形机器人仍明显落后于最先进的固定机械臂，但随着移动与操作在统一架构下逐步合流，这一差距正在迎来新的转折点。

---

## 参考资料

* **Figure AI (Helix / Helix 02 / Helix 2.5)**：[https://www.figure.ai/](https://www.figure.ai/)
* **NVIDIA GEAR Lab — SuperSONIC 项目主页**：[https://nvlabs.github.io/SuperSONIC/](https://nvlabs.github.io/SuperSONIC/)
* **SuperSONIC 架构与数据管线技术串**：[https://x.com/zhengyiluo/status/2133984765766492587](https://x.com/zhengyiluo/status/2133984765766492587)
* **Physical Intelligence — π₁**：[https://www.pi.website/](https://www.pi.website/)
