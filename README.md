# 落叶白博客的发布源

本分支只为已确认发布的文章准备静态站点。写作后台和未发布的草稿都保存在私有站点。当前网站从 `gh-pages` 分支提供服务。

1. 在写作台点「发布」后，编辑过的 Markdown、引用的图片和 `studio/index.json` 一起提交。文章源码从这一步开始公开。
2. GitHub Actions 检查文档、站内链接、搜索索引、资源与站点地图，构建整站。失败会保留原站。
3. 通过检查后，生成 `studio-ready/<源码提交>`。写作台核对源码、目标版本和请求编号，确认线上版本没变才快进 `gh-pages`，随后核对正式网址的正文和首页。

本地核对使用 Python 3.13 与 Pillow。依次运行 `python tools/studio_candidate.py validate`、`python tools/proofread.py`、`python tools/build.py --clean`、`python tools/check-site.py` 和 `python tools/probe-404.py public`。修改文章时需同步更新索引。不要在此分支保存草稿或访问凭据。
