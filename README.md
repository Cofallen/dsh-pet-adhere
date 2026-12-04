# DSH 全局桌宠

DeepSeek Harness 的独立桌宠插件，基于 [PC2005-cloud/dsh-pet v0.4.3](https://github.com/PC2005-cloud/dsh-pet/tree/v0.4.3)。桌宠置顶显示，切换应用或最小化 DSH 后仍可见。

## 改进重点

- **桌面吸附**。拖动时切换到悬空动画，松手原地落位。角色轮廓距屏幕左右可用边缘 20 像素以内时，旋转 45° 吸附，收起部分身体。吸附时，表情包气泡的尖头会转向角色。
- **DSH 工作过程提示**。桌面气泡实时显示「第 N 步 · 具体动作」及最近几步。「详情」可查看这轮工作进展和回复，有对应会话时可以直接打开 DSH。

单击播放回应动画和台词，双击切换台词。右键可打开设置和对话记录，设置支持动作倍率、工作气泡开关和文字放大。

## 额度

插件待机、睡觉、播放本地动画和显示 DSH 工作步骤时均不发起模型请求。只有主动发起桌宠对话或选择「碎碎念」才调用模型，费用取决于所选服务商。余额在手动查询时读取，待办提醒和第三方投喂通过气泡显示。

旧配置中的 `whisperEnabled`、`eventsRefreshSec`、`voiceWhisperEnabled` 和 `voiceTodoEnabled` 可保留，升级后这些字段不会恢复后台请求。

## 安装

已在 Linux/X11 的 DSH 0.2.1-rc.2 验证。需要桌面图形会话；上游 [Electron 安装说明](https://github.com/PC2005-cloud/dsh-pet/blob/v0.4.3/INSTALL.md) 包含其他平台的准备步骤。桌面边界遵循系统为普通窗口划定的可用区域。

同一 profile 应只启用一个桌宠插件。若该 profile 装过原版，请先用 DSH 的插件页移除原版。配置和对话数据沿用 `$DSH_HOME/dsh-pet`，已有自定义角色的 `display` 可设为 `desktop`。

安装到 `web` profile 后，插件代码在 `$DSH_HOME/profiles/web/node_modules/dsh-pet-desktop-only`。DSH 默认使用 `~/.dsh`，用户配置在 `$DSH_HOME/dsh-pet/main-config.jsonc`。

从打包产物安装并重开对应的 DSH 进程。

```bash
dsh plugin --profile web add /path/to/dsh-pet-desktop-only-0.1.2.tgz
```

## 构建与提交

需要 Node.js 22.12 或较新版本，以及 pnpm 10.34 或较新版本。

```bash
pnpm install --frozen-lockfile
npm test
npm pack
```

`npm pack` 会运行完整的发布检查。根目录含 DSH bundle 声明和 `cordis.patch.yml`。仓库带有安装所需的构建产物，Git 安装可以使用固定提交，无需批准额外的构建脚本。

```bash
dsh plugin --profile web add 'github:OWNER/dsh-pet-desktop-only#COMMIT'
```

### 提交到社区插件目录

1. 在 GitHub 新建一个空白公开仓库，将本仓库的 `main` 和版本标签推送过去。收录规则要求仓库独立、公开且未归档，并在仓库首页的 **About → Topics** 加上 `dsh-plugin`。[社区目录收录规则](https://plugin.dshdesk.com/policy)
2. 在社区目录的提交页填入 `OWNER/dsh-pet-desktop-only`，点击「检查仓库」。预检会检查 Topic、根目录 `package.json` 的 `dsh.bundle` 和 YAML 挂载声明。[社区目录提交页](https://plugin.dshdesk.com/publish)
3. 填写 GitHub 用户名和插件简介，确认后点击「提交审核」。提交记录会公开为 GitHub Issue，可在其中跟进审核进度。[提交与审核流程](https://plugin.dshdesk.com/publish)

插件简介可使用以下文案。

> DeepSeek Harness 全局桌宠，支持左右边缘吸附。桌面气泡实时显示 DSH 当前步骤和近期进展，可展开详情并打开对应会话。基于 PC2005-cloud/dsh-pet。

DSH 的「发现」页可添加社区目录的索引。DSH 官方文档说明「发现」页读取用户自行添加的索引。[社区索引](https://plugin.dshdesk.com/data/plugin-index.json) · [DSH 官方索引文档](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/experimental/plugin-market-bundle/README.md#known-limitations-and-deferred-work)

## 上游与授权

原项目及作者见 [PC2005-cloud/dsh-pet](https://github.com/PC2005-cloud/dsh-pet)。代码使用 [MIT](LICENSE)，角色及其他素材见 [素材署名与许可](ASSET-LICENSE.md)。配置和 API 文档参考 [CONFIG.md](CONFIG.md) 和 [API.md](API.md)。
