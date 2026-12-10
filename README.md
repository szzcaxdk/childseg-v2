# ChildSeg · 儿童话语分词

面向儿童自然对话的中文分词研究工具。默认模型 v2 使用固定儿童留出评价：
边界 F1 **0.955**，整句完全正确率 **74.7%**。

当前主入口是浏览器工作台：

- 不需要安装 Python，也不需要 API Key；
- v2 模型在浏览器本地运行，默认不上传输入文本；
- 支持对话、单句、人工修订、强制复核和 JSON/CSV 导出；
- 可填写自己的 ECNU、OpenRouter、OpenAI 或兼容接口；
- API Key 不进入仓库、导出或 `localStorage`；
- 运行依赖完整语料中没有的冻结模型副本，体积约 16.7 KB。

公开仓库只保留网站运行所需代码、测试和部署说明；完整研究数据与实验记录不发布。
部署方法见 [GitHub Pages 部署说明](项目开发/docs/GitHub公开网站部署.md)。

## 本地运行

```powershell
cd 项目开发
python -m http.server 8766 --directory site
```

浏览器打开 `http://127.0.0.1:8766/`。

## 测试

```powershell
cd 项目开发
$env:PYTHONPATH = "src"
python -m unittest discover -s tests
node --test tests/static_v2.test.mjs
```

## 数据边界

公开仓库只包含程序、技术文档和冻结模型，不包含真实儿童语料、身份信息、
实验输出或密钥。外部模型由使用者自行提供和授权；自动分词必须人工复核，
不构成临床诊断、筛查或治疗建议。
