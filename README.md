# DSH 全局桌宠

DeepSeek Harness 的独立桌宠插件，基于 [PC2005-cloud/dsh-pet v0.4.3](https://github.com/PC2005-cloud/dsh-pet/tree/v0.4.3)。桌宠置顶显示，切换应用或最小化 DSH 后仍可见。

- 拖动时切换到悬空动画。松手原地落位，角色轮廓接近左右边缘时旋转 45° 吸附，收起部分身体。
- 单击播放回应动画和台词，双击切换台词。右键可打开设置和对话记录。
- 工作气泡显示当前步骤和近期进度，可展开工作详情。设置支持动作倍率、工作气泡开关和字体大小。

## 安装

已在 Linux/X11 的 DSH 0.2.1-rc.2 验证。需要桌面图形会话；上游 [Electron 安装说明](https://github.com/PC2005-cloud/dsh-pet/blob/v0.4.3/INSTALL.md) 包含其他平台的准备步骤。桌面边界遵循系统为普通窗口划定的可用区域。

同一 profile 应只启用一个桌宠插件。若该 profile 装过原版，请先用 DSH 的插件页移除原版。配置和对话数据沿用 `$DSH_HOME/dsh-pet`，已有自定义角色的 `display` 可设为 `desktop`。

从打包产物安装并重开对应的 DSH 进程。

```bash
dsh plugin --profile web add /path/to/dsh-pet-desktop-only-0.1.0.tgz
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

将此独立仓库公开到 GitHub 后，添加 `dsh-plugin` Topic，并在 [DeepSeek Harness Community Registry 提交页](https://plugin.dshdesk.com/publish) 填入仓库地址。DSH 的「发现」页支持添加[社区插件索引](https://plugin.dshdesk.com/data/plugin-index.json)。[DSH 官方插件安装规范](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.md)

## 上游与授权

原项目及作者见 [PC2005-cloud/dsh-pet](https://github.com/PC2005-cloud/dsh-pet)。代码使用 [MIT](LICENSE)，角色及其他素材见 [素材署名与许可](ASSET-LICENSE.md)。配置和 API 文档参考 [CONFIG.md](CONFIG.md) 和 [API.md](API.md)。
