# GitHub Pages 公开网站

## 当前网站

`site/` 是可交互的浏览器本地分词工作台，不再只是静态说明页：

- v2 词一元模型以 JavaScript 在浏览器中运行，文本默认不上传；
- 支持对话逐行输入和单句输入；
- 显示 v2 未登录词、同层参考可靠性和原始路径分值；
- 支持人工修订、复核、复制、JSON/CSV 导出和项目导入；
- 可选填写自己的 ECNU、OpenRouter、OpenAI 或兼容接口；
- API Key 默认仅保存在页面内存中，可选保存在当前标签页，不进入版本库或导出文件；
- 外部模型调用只在用户逐次确认后发生，失败时不生成伪结果；
- 支持 PWA 离线缓存，常用设备可把站点安装到桌面。

模型文件 `site/v2-model.json` 是冻结 Python 模型的逐字节副本。SHA-256 必须保持：

```text
4e583348cf2c4481ecb5cf9987305b58124a5a4a3b58ab7fad4dab53dc803a0d
```

## GitHub Pages 部署

GitHub 工作流位于仓库根目录：

```text
.github/workflows/pages.yml
```

它执行以下步骤：

1. 运行 `node --test tests/static_v2.test.mjs`，确认浏览器模型与 Python 回归样例一致；
2. 上传 `项目开发/site`；
3. 发布到 GitHub Pages。

在 GitHub 上：

1. 创建仓库并把代码推送到 `main`；
2. 打开 `Settings -> Pages`；
3. 在 `Build and deployment` 中选择 `GitHub Actions`；
4. 等待 `Deploy public segmentation site` 工作流完成；
5. 页面地址通常为 `https://用户名.github.io/仓库名/`。

站点全部使用相对路径，可以部署在仓库子路径下。

## 外部模型与 Key

GitHub Pages 没有服务器，因此浏览器会直接连接用户填写的模型 API：

- 服务允许浏览器跨域请求时，Key 不经过本项目服务器；
- 服务禁止跨域请求时，必须由用户填写自己的中转地址；
- 中转地址会收到 Key 和请求内容，用户必须信任该中转服务；
- 页面不会把 Key 写入 `localStorage`、导出文件、URL 或错误日志；
- 选择“当前标签页记住”时使用 `sessionStorage`，关闭标签页后由浏览器清除。

ECNU Responses API 当前未返回浏览器所需的跨域响应头，因此直接连接通常会被浏览器阻止。
这不影响无 Key 的 v2，也不代表 Key 无效；需要时应在服务端或用户自己的中转服务中调用。

## 公开数据边界

公开网站只包含：

- 程序代码；
- 允许公开的技术文档；
- 16.7 KB 的冻结 v2 模型；
- 人工编写的示例文本。

以下内容必须继续排除：

- `data/private/` 中的原始儿童资料和修订记录；
- 根目录 `金标准-v1.0`；
- 实验输出、外部模型原始响应和调用日志；
- 任何 API Key、密码或身份信息。

`项目开发/site` 不接受上传文件，也看不到用户本机保存的修订。导入项目只在当前浏览器中解析。

## 验证命令

```powershell
# Python 全量测试
$env:PYTHONPATH = "src"
python -m unittest discover -s tests

# 浏览器版 v2 测试
node --test tests/static_v2.test.mjs

# 本地查看最终静态网站
python -m http.server 8766 --directory site
```

公网工具仍属于研究辅助。页面明确提示自动结果必须人工复核，不构成临床诊断、
筛查或治疗建议；词性尚无独立冻结金标准，不报告词性准确率。
