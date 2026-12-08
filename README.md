# TreasuryRadar — 美国财政部发债与回购监控桌面端

一款面向宏观与流动性研究的轻量级跨平台桌面仪表盘（支持 **Windows** 与 **macOS**），直连美国财政部官方公开接口（Fiscal Data & TreasuryDirect），免配置、本地缓存秒开，实时追踪美债发行节奏、财政部回购操作与 TGA 现金池变化。

## 核心功能

- **官方原版品种分类**：严格区分 `Bills`、`CMB`、`Notes`、`Bonds` 与 `TIPS/FRN`，不混淆长短债口径。
- **双日期自由切换**：支持「按结算日（Issue Date）」与「按拍卖日（Auction Date）」一键切换，精准对齐本周 / 上周 / 下周现金流冲击。
- **降噪回购电报弹窗**：内置分池统计与历史 P80 / 90 天常规上限基准，自动过滤常规噪音，仅在出现**超上限提额**、**10Y–30Y 长债吃满**或**百亿级现金管理回购**时触发强提醒。
- **TGA 现金池走势**：同步追踪财政部一般账户（TGA）最新余额与周度变动。
- **本地缓存与独立窗口**：首次拉取后自动缓存（Windows 位于 `%LOCALAPPDATA%\TreasuryRadar`，macOS 位于 `~/Library/Application Support/TreasuryRadar`），再次启动秒开并后台静默刷新。

## 界面预览

> 📸 截图占位区域（后续可在此插入主界面与回购提醒截图）
>
> `![TreasuryRadar 主界面](docs/screenshot-main.png)`

## 下载与安装

无需安装 Python 或任何运行环境，前往本仓库右侧的 **[Releases](../../releases)** 页面下载对应系统安装包：

### Windows

1. 下载最新版本的 **`TreasuryRadar-Setup-v*.exe`**。
2. 双击运行安装向导，可自由选择安装路径，并自动生成桌面与开始菜单快捷方式。

> **⚠️ Windows 首次运行提示（未签名软件）**
>
> 由于个人开源桌面程序未购买商业代码签名证书，Windows Defender SmartScreen 首次启动安装向导或主程序时可能会弹出“Windows 已保护你的电脑”提示：
>
> 请点击窗口中的 **「更多信息」→「仍要运行」** 即可正常安装与使用。

### macOS (Apple Silicon)

1. 下载最新版本的 **`TreasuryRadar-macOS-arm64.dmg`**。
2. 双击打开 DMG，将 **`TreasuryRadar.app`** 拖入 **`Applications`（应用程序）** 文件夹。

> **⚠️ macOS 首次运行提示（未签名软件）**
>
> 由于个人开源程序未购买 Apple Developer 公证签名，首次打开若提示“已损坏”或“无法验证开发者”，请在终端执行一次以下命令即可正常启动：
>
> ```bash
> xattr -cr /Applications/TreasuryRadar.app
> ```

### 源码运行（Windows / macOS 通用）

```bash
pip install -r requirements.txt
python main.py
```

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
