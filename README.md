# Luma Todo

仓库地址：[https://github.com/kfanbelinda-commits/luma-todo](https://github.com/kfanbelinda-commits/luma-todo)

![Luma Todo](./assets/cover.jpg)

一个轻量的桌面待办、月历与生活记录工具，同时提供 **macOS（Apple 芯片）** 与 **Windows** 两个版本。当前版本为 **v1.9.5**。

![界面预览](./assets/Lumatodo.png)

## 下载与安装

请按操作系统下载对应版本，当前均为 **v1.9.5**。

### macOS 版（Apple 芯片 / arm64 · v1.9.5）

**[下载 macOS v1.9.5（ZIP）](https://github.com/kfanbelinda-commits/luma-todo/releases/download/v1.9.5/Luma-Todo-1.9.5-mac-arm64.zip)** · [查看该版本发布页](https://github.com/kfanbelinda-commits/luma-todo/releases/tag/v1.9.5)

- 解压后将 `Luma Todo.app` 拖入「应用程序」文件夹。
- 因当前为个人测试版暂未做苹果公证，首次打开若提示「已损坏」或「无法验证开发者」，在终端运行以下命令后即可正常启动：
  ```bash
  xattr -cr "/Applications/Luma Todo.app"
  ```
- 顶部菜单栏左键点击 Luma 图标可直接弹出窗口，右键可隐藏或退出。

### Windows 版（x64 · v1.9.5）

**[下载 Windows v1.9.5 安装程序（EXE）](https://github.com/kfanbelinda-commits/luma-todo/releases/download/v1.9.5/Luma-Todo-Setup-1.9.5.exe)** · [下载 ZIP](https://github.com/kfanbelinda-commits/luma-todo/releases/download/v1.9.5/Luma-Todo-Setup-1.9.5.zip) · [查看该版本发布页](https://github.com/kfanbelinda-commits/luma-todo/releases/tag/v1.9.5)

- 下载 EXE 后运行安装；若下载 ZIP，请先解压再运行其中的安装程序。
- Windows 首次安装可能出现 SmartScreen 提示，因为当前安装包暂未使用代码签名证书。

如需从源码自行构建，请参阅 [开发说明](./DEVELOPMENT.md)。

## 核心功能

- **桌面待办与向左展开月历**：收起态专注待办，点击顶部日期向左展开月历/周视图，待办主视图右边缘与宽度保持固定，并自动记住上次展开的尺寸
- **24 色全色系分类 + 自定义取色器**：支持按色相区分的 24 个独立分类色与系统自定义取色盘，分类标题自动染色并与待办拉开视觉层级
- **完整农历与节假日**：月历显示农历、中国法定节假日/调休标记，支持跨天日程拖拽与边沿拉伸调整
- **LifeLog 生活记录（可随时开关）**：支持心情、天气、随笔与最多 9 张照片纯本地保存，可在设置中随时隐藏或开启
- **双平台同步体系**：
  - **macOS**：待办通过原生 EventKit 双向同步 **Apple 提醒事项**；日程（含备注）通过 CalDAV 与 **iCloud 多日历** 同步，主日历可读写，并自动拉取航班、携程、个人等伴随日历。待办与日程分两条轨道，互不混写。详见 [Mac 同步逻辑](./docs/Mac同步逻辑.md)
  - **Windows**：支持 **Google Tasks / Google Calendar** 双向同步，以及 **iCloud 日历** 的日程同步
- **自动检查更新**：Windows 与 macOS 均支持检测 GitHub Releases 新版本并一键重启安装
- **外观与窗口控制**：4 套深浅主题（Paper / Warm / Graphite / Dusk）、0%–100% 透明度、置顶、开机自启，以及本地每日自动备份与 JSON 导出

## 同步说明

Mac 版的完整同步流程（触发时机、增删改如何映射、冲突与删除保护、备份与凭据存放）见 [Mac 同步逻辑](./docs/Mac同步逻辑.md)。

### macOS：Apple 提醒事项 + iCloud 多日历（两条轨道，互不混写）
- **我的待办 ↔ Apple 提醒事项**：在「设置 → Apple 提醒事项」中授权并选定专用 iCloud 列表（建议新建 `Luma Todo`），新建、修改日期时间、勾选完成与删除都会自动与 iPhone 双向同步（重复提醒会自动跳过）。
- **日历日程 ↔ iCloud 日历**：在「设置 → iCloud 日历」填入 Apple ID 邮箱和 **App 专用密码**，选定主日历：
  - Luma 中新建的日程默认写入该主日历并与 iPhone 双向同步，日程备注也会一并同步；
  - 同一 iCloud 账号下的其他日程日历（如 `飞行计划`、`携程`、`个人` 等）会自动一并拉取，支持复杂时区（`TZID`）与跨夜时长（`DURATION`），编辑后按原日历回写；
  - 启动 Luma 后会自动读取已保存的钥匙串连接并后台同步。

### Windows：Google 与 iCloud 同步
- **Google 同步**：普通与日期任务同步至 Google Tasks，日程同步至 Google Calendar，Google 原有外部日历以只读方式展示，分类元数据随云端同步。
- **iCloud 日历同步**：支持选定 iCloud 日历双向同步日程。

## 数据与隐私

Luma Todo 的任务、LifeLog 与每日备份均保存在本机。Life Log 与照片只在本地保存，不随提醒事项或 iCloud 日历同步。

Google 登录令牌与 Apple/iCloud 凭据均通过系统安全存储加密保存。项目不收集任何遥测数据，个人任务、日历与生活记录不会上传到 GitHub。

## 使用说明

详细的新建、编辑、拖动、分类和同步操作，请查看《Luma Todo 产品使用说明书》。Mac 同步逻辑的代码级说明见 [Mac 同步逻辑](./docs/Mac同步逻辑.md)。
