# koishi-plugin-watermark-remover

一个用于 Koishi 的去水印插件，基于 Puppeteer 自动操作 `https://unwatermark.ai/`。

## 功能

- 命令：`wmremove [image:image]`
- 支持从参数或消息内容中读取图片
- 可选项：`Remove Text`、`Remove Logo`、`Enhance Quality`
- 处理完成后自动返回结果图片

## 安装

确保已安装并启用以下依赖：

- `koishi`
- `koishi-plugin-puppeteer`

在 Koishi 中安装本插件后启用即可。

## 配置

- `model`：模型选择（默认 `Auto V2.3`）
- `removeText`：是否移除文字
- `removeLogo`：是否移除 Logo
- `enhanceQuality`：是否增强画质
- `debug`：是否输出调试日志
- `timeout`：处理超时时间（毫秒）

## 使用

发送命令并附带图片：

```text
wmremove
```

或：

```text
wmremove [图片]
```

## 注意
unwatermark 每日有免费次数上限，请适当使用。

## 免责声明

本插件通过自动化方式调用第三方网站服务。使用者需自行承担以下责任：

- 遵守目标网站的服务条款、使用政策及法律法规
- 确认上传图片的版权、隐私和数据合规性
- 自行评估第三方服务稳定性、可用性和数据安全风险

作者与贡献者不对因使用本插件导致的服务中断、数据泄露、侵权纠纷或其他损失承担责任。

## License

MIT
