# DHV 语音（安装器 + 朗读）

为 DeepSeek Harness 增加 DHV 语音能力：

- 每条回答的操作栏多一个喇叭按钮，点一下用 DHV 念出来；
- 本机还没装 DHV 时，点喇叭会弹出安装面板，可一键下载、校验、解压并启动 DHV 桌面端；装好后再点喇叭即可朗读。

## 要求

- Windows 10/11 x64
- DeepSeek Harness 0.2.1+（桌面版）
- 首次安装 DHV 需联网下载约 260MB（从 GitHub Release）；下载不了可在面板里「手动下载 Release」，解压后运行 `启动 DHV.vbs`。

## 安装

在 DSH 的插件管理里安装本插件；或在终端执行 `dsh plugin --profile web add dhv-read-aloud`，刷新页面。

## 使用

1. 在 DSH 回答下方点喇叭；
2. 若本机已有 DHV 在运行，直接朗读这条回答；
3. 若未安装：面板会显示「下载并安装 DHV」，点它后自动下载、SHA256 校验、解压到 `%LOCALAPPDATA%\DHV` 并启动；首次启动按 DHV 引导填 ASR/TTS Key、选 DSH 会话、起名字、训练唤醒词；
4. 若已安装但没运行：面板显示「启动 DHV」；
5. 装好/启动后，点喇叭或面板里的「朗读这句」即可。

## 工作原理

- Host 部分在 `127.0.0.1:7793` 提供本地接口：`/status`、`/install`、`/launch`、`/speak`；只监听本机回环。
- Client 部分注册在回答操作栏（`conversation.chat.assistant-actions`）。
- 朗读走 DHV 自带的 `http://127.0.0.1:7791/speak`；运行状态通过 `http://127.0.0.1:7791/health` 判断。
- 安装包从 `PolarisZMA/dhv` 的 Release 获取，默认安装到 `%LOCALAPPDATA%\DHV`（可用环境变量 `DHV_INSTALL_DIR` 改）。
- 安装命令：dsh plugin --profile web add dhv-read-aloud（profile 名按你的 DSH 实际 profile 替换）。

## 配置

可选环境变量：

- `DHV_INSTALL_DIR`：DHV 安装目录（默认 `%LOCALAPPDATA%\DHV`）
- `DHV_PLUGIN_PORT`：本插件本地接口端口（默认 7793）

## 隐私

- 朗读只把被点击的那条回答文字发送到本机 DHV（`127.0.0.1:7791`）。
- 安装只从 `github.com/PolarisZMA/dhv` 的 Release 下载，并做 SHA256 校验。
- 不收集、不上传任何使用数据。

## 许可

MIT
