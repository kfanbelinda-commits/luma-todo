# Luma Todo

![Luma Todo](./assets/cover.jpg)

一个轻量的桌面待办与月历工具，支持 Windows 和 macOS。

![界面预览](./assets/Lumatodo.png)


## Windows 下载

**[下载最新版 Luma Todo](https://github.com/kfanbelinda-commits/luma-todo/releases/latest)**

下载最新 Windows 安装包 `Luma-Todo-Setup-*.exe`，也可以下载同名 ZIP 并解压后运行安装程序。



> Windows 首次安装可能出现 SmartScreen 提示，因为当前安装包暂未使用代码签名证书。

在 Mac 上可以使用 `npm run dist:mac` 构建安装包，详见 [开发说明](./DEVELOPMENT.md)。

## 功能

- 桌面待办、月历与 Life Log
- 顶部显示公历日期与星期，月历中显示完整农历日期
- 点击月历日期可查看当天日程，以及当天和之前仍未完成的待办；右侧待办列表保持不变
- 日期详情以轻量浮层显示，支持点击空白区域、再次点击日期、Esc 或 × 关闭
- 分类管理与任务拖拽
- 中文日期、时间识别
- 今日任务与逾期顺延
- Windows 支持 Google Tasks 双向同步与 Google Calendar 日程同步
- Apple / iCloud Calendar 双向日程同步
- 有日期的 Todo 可镜像到 Apple Calendar
- 深色 / 浅色模式
- 0%–100% 窗口背景透明度、Pin 窗口置顶、登录时启动，Windows 支持桌面层常驻
- 本地保存、每日备份、手动导出
- Windows 自动检查并安装新版本，macOS 使用新版安装包更新

## Windows 的 Google 同步

连接 Google 账号后：

- 普通任务、日期任务 → Google Tasks
- 日程任务 → Google Calendar
- Google Calendar 原有日程 → Luma 中只读显示
- 分类信息可随 Google 同步到其他设备

iPhone 可以使用 **Google Tasks** 查看全部待办，也可以使用 **Google Calendar** 查看有日期的任务和日程。

## Apple 日历同步

在 macOS 14 或更新版本上，可在「账户与同步 → Apple 提醒事项」中授权并选择一个专用 iCloud 列表。Luma 与这个列表双向同步待办的标题、日期、时间和完成状态。首次启用会同步尚未关联 Google 的 Luma 待办。无日期的待办也会同步，Apple 提醒事项中的重复事项会跳过。

Mac 与 iPhone 需要使用同一 Apple 账户并启用 iCloud 提醒事项。在 iPhone 日历打开「已排程的提醒事项」即可查看和完成有日期的待办。启用原生同步时，关联的旧待办镜像会保留，便于在确认迁移结果后整理。

日程与所选 iCloud 日历双向同步。使用传统镜像的待办以标题前的 `□` 或 `✓` 表示状态，已关联的镜像可以同步标题、日期、时间与该完成标记。

换机时请保留原 Luma 本地数据。有日期的待办镜像用于日历显示和已关联事项同步，完整的待办、分类和日记应随 Luma 数据迁移。

## 数据与隐私

Luma Todo 的任务和备份保存在本机。

Google 登录令牌与 Apple/iCloud 登录凭据均使用本地安全存储保存。项目不收集遥测数据，个人任务、日历数据和登录信息不会上传到 GitHub。

## 使用说明

详细的新建、编辑、拖动、分类和同步操作，请查看《Luma Todo 产品使用说明书》。
