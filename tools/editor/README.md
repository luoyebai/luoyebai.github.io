# 后台所见即所得编辑器

此目录维护 Tiptap 3 / ProseMirror 的纯 JavaScript 编辑器。后台只加载已提交的 `theme/admin/rich-editor.bundle.js` 与 CSS；运行 `python tools/admin.py` 不需要 Node、npm 或外网。

开发时在本目录执行 `npm ci`、`npm test`、`npm run build`。构建生成一个本地 IIFE，并生成 `THIRD_PARTY_LICENSES.txt`；依赖版本由 package-lock.json 固定。离线重建需要事先准备 npm 缓存；日常离线编辑直接使用仓库中的成品。

`window.BlogRichEditor.create(container, options)` 返回同步实例：`load(markdown,{kind})`、`insertMarkdown(text,bookmark?)` 为 Promise；`getMarkdown()`、`bookmark()`、`command(name)`、`focus()`、`destroy()` 同步，`ready` 表示能否编辑。`onChange(markdown)` 在内容事务后同步触发。图片入口使用 `onImage(bookmark)`；图片粘贴/拖入使用 `onUpload(files,bookmark)`。书签会跟随编辑事务映射，跨文档失效。特殊块使用 `renderBlock(container,raw,kind)` 与 `clearBlock(container)`，继续保留隔离预览边界。

Markdown 仍是唯一存储格式。加载通过 Python `/api/editor/parse` 提供块模型和原始区间；完全未改时返回原始正文，未改块复用原文，改变的普通块由 `src/markdown.js` 序列化。复杂语法在特殊块中保留原文，块内源码输入即时写入编辑器事务，因此保存和切页不依赖额外的“应用”操作。撤销、图片书签与每次文档加载隔离。

普通节点支持标题、段落、引用、列表、待办、代码、图片、表格、行内公式和双栏。课件分步为 `stepBreak`，普通分隔线使用 `***`，避免被当作课件分页。未知 HTML、图库与可运行代码等走保留原文的特殊块。

拖选相邻表格单元格后可以合并，点入合并区域可拆分。拆分后所有原文保留在左上角。点入单元格，将「拖动行」或「拖动列」拖至目标位置。也可聚焦手柄后按方向键。常规表格仍用 Markdown 管道表。需要保存跨度、多段内容或特殊表头时使用 `::: gridtable` 容器，每一行是 JSON 单元格数组，每个单元格按顺序保存列跨度、行跨度、表头标记、对齐方式及 Markdown 段落数组。前后台共用的解析器会校验跨度和行列数。

`src/block-controls.js` 在可编辑区域外绘制手柄和多选高亮。每次切换文档都会清除选区与异步剪贴板操作。选区记录正文或栏内的起点和块索引，拖动的插入位置以移动前的文档为准。列表与表格作为整体移动。拖动左侧空白可以连续框选，按 Shift 连选或 Ctrl / ⌘ 多选，再拖动六点可成组移入、移出双栏或在左右栏之间移动。

`src/block-ops.js` 将每次批量修改放进一个独立的撤销步骤。移动保留原始来源，副本清除来源标记。剪贴板同时提供 HTML 与 Markdown，同一标签页通过随机标识恢复最近复制的节点。外部 HTML 经过过滤后再由编辑器解析。

`src/insert-tools.js` 负责工具栏图标、浮动菜单、光标位置和插入。左侧「＋」使用块之间的位置，取消不会修改文档。`focus('start')` 将光标放到正文开头。

代码块使用与 `tools/highlight.py` 一致的浏览器高亮规则，保留代码原文与语言，支持 Tab 缩进。修改 Python 高亮规则时，应同步 `src/code-block.js` 并运行高亮对照测试。代码、图片和块控件样式由 `src/code-block.css`、`src/image-node.css`、`src/block-controls.css` 随构建复制到后台目录。

图片支持拖入本地文件、外部网页图片，以及在正文中拖动排序。选中或悬停时提供上移、下移和说明入口。拖动图片两侧即可按容器宽度的 20% 到 100% 缩放，方向键微调，双击手柄还原。自定义宽度追加在单图 Markdown 后，例如 `![示例](/assets/demo.webp){width=60%}`。

### 可视化插入与再编辑

所见即所得与源码模式共用 `theme/admin/composer.js`。用「插入」选择工具，在现有块内打开相应工具可修改。富文本也可以双击行内公式，或点特殊块的「可视编辑」。取消后不修改正文。

- 公式使用本地 KaTeX 预览。行内公式使用 `$…$`，独立公式使用 `$$…$$`。
- 双栏容器从 `::: columns 1:1` 起，到独占一行的 `:::` 结束。用独占一行的 `|||` 区分左右栏。比例支持 `1:1`、`2:1` 与 `1:2`，窄屏按先左后右顺序阅读。
- 「交互实验」生成自包含的 `js run` 示例，读者点击运行后才能操作。预览使用 `plot-builder.js` 的数学表达式解析器，不执行从正文读取的脚本。保留 `// blog-plot:v1` 的配置行以便下次编辑。手改过生成脚本时，重新生成前需明确确认。
- 「图片与图组」支持本地裁剪、设置输出尺寸、图注、标题及批量重排。修改像素时会另存为静态 PNG，原图保留。远程图片可调整文字与排版。
- 输入 `/lab` 或在「创作」中选择「嵌入实验室」，可在隔离预览中试用并插入已有实验。围栏开头写 ```` ```lab arm ````，下一行关闭围栏。可选场景统一来自 `tools/catalog.py` 的 `EMBED_SCENES`，保存场景标识，参数由读者自行调节。
- 输入 `/template` 可查找模板、从正文取材或自定义内容。也可以选中多个块后点击「存为模板」。模板保存在当前浏览器和工作区，每次插入都生成独立副本。

### 暂存和版本

停止输入半秒后自动暂存到本机浏览器。连续输入时也会每五秒暂存一次。按 Ctrl / ⌘ + S 才会写入磁盘。暂存失败时可重试或下载 JSON 备份，在恢复中心导入后查看并载入。恢复中心的「版本历史」提供按行并排对比和原始差异，确认恢复后会留存恢复前的已保存版本。

在仓库根目录运行 `node --test tools/test-admin-composer.js` 和 `python tools/test-editor-model.py`，检查表达式、图片与双栏格式及光标位置。

第三方依赖及许可证详见 `THIRD_PARTY_LICENSES.txt`，由构建脚本从实际进入浏览器 bundle 的依赖收集。
