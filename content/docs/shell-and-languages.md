---
title: 编程语言的使用
slug: shell-and-languages
tags: [Shell, C++, Python, 视觉组教程]
summary: 用带空格的文件名测试 Bash 参数，亲手比较管道成功与失败时的状态码，再决定何时把脚本交给 Python 或 C++。
featured: false
draft: false
archived: false
order: 4
collection: windows-to-linux
origin: "https://github.com/luoyebai/doc_html/blob/HEAD/视觉组教程/从Windows到Linux/编程语言的使用/main.md"
---

# 路径中有空格，脚本还能跑吗？


--

- 怎样让 Bash 把 `a file.txt` 当作**一个文件名**来统计行数？
- 文件不存在时，脚本该怎样报告失败？


--

在单独的练习目录里用 `bash` 运行示例。`sh`、Zsh 和 Fish 的语法与 Bash 有差别。

--

![文件名里一个空格，忘了引号就分家。](assets/docs/memes/bot-split.webp "机器人一剪刀把线剪成两段")

----
## Shell 如何找到命令


--

```bash
type cd
type printf
command -v python3
printf '%s\n' "$PATH"
```


--

- 输入命令名，Shell 可能找到别名、函数、内建命令或 `PATH` 中的可执行文件。
- 路径里有 `/` 时直接指定文件。`./program` 从当前目录找，`/usr/bin/env` 从根目录找。


--

<!--fig:shell-loop-->

----
## 引号决定参数边界


--

```bash
name='a file.txt'
printf '%s\n' "$name"   # 一个参数
printf '%s\n' '$name'   # 原样输出 $name
```


--

- `"$name"` 展开变量，保留空格，避免分词和路径名展开。
- `'$name'` 原样输出 `$name`，不读取变量的值。
- `"$@"` 逐个转发参数，**保留每个参数的边界**。


--

下一步用函数数一数参数。文件名是数据，别用 `eval` 把它当命令再解释一遍。

----
## 一次传入两个文件名

--

```bash
show_args() {
    printf '收到 %d 个参数\n' "$#"
    printf '<%s>\n' "$@"
}
show_args 'a file.txt' 'b.txt'
```

--

```text
收到 2 个参数
<a file.txt>
<b.txt>
```

--

把函数里的 `"$@"` 换成 `"$*"`，比较两行输出。
- `$#` 仍是 `2`，因为调用函数时传了两个参数。
- 默认分隔符下，`"$*"` 把两个值拼成一个字符串。
- 第二条 `printf` 只打印一组尖括号，得到 `<a file.txt b.txt>`。

----
## 变量、分支与退出码


--

```bash
#!/usr/bin/env bash
file=${1:-notes.txt}
if [[ -f "$file" ]]; then
    wc -l -- "$file"
else
    printf 'missing file: %s\n' "$file" >&2
    exit 1
fi
```


--

把脚本保存为 `count.sh`。
- `${1:-notes.txt}` 在首个参数缺失或为空时选用 `notes.txt`。
- `-f` 检查路径是否指向普通文件。
- 检查失败时，`>&2` 把提示写入标准错误，`exit 1` 报告失败。

----
## 验证成功和失败两条路径

--

把脚本放进空的练习目录，再创建测试文件。`>` 会覆盖同名文件。

--

```bash
printf 'first\nsecond\n' > 'a file.txt'
bash count.sh 'a file.txt'
printf '状态码 %d\n' "$?"
bash count.sh missing.txt
printf '状态码 %d\n' "$?"
```

--

- 第一轮读到两行，显示行数 `2` 和状态码 `0`。
- 第二轮找不到 `missing.txt`，显示文件名和状态码 `1`。
- **立刻读取 `$?`**，后续命令会覆盖它。

--

删掉 `second` 后的 `\n` 再运行。`wc -l` 只数换行符，所以结果变成 `1`。

----
## 循环与函数


--

```bash
say_hello() {
    printf 'hello, %s\n' "$1"
}
for name in Alice 'Bob Lee'; do
    say_hello "$name"
done
```


--

- `for` 依次传入两个名字，`Bob Lee` 会完整传给 `$1`。
- Bash 还有 `while` 和 `until`，没有内建的 C 风格 `do ... while`。
- 函数在当前 Shell 运行。用 `( ... )` 创建子 Shell 后，变量修改不会传回父 Shell。

----
## 标准流与重定向


--

<!--fig:pipe-fd-->


--

| 描述符 | 名称 | 常见用途 |
|---|---|---|
| 0 | stdin | 输入数据 |
| 1 | stdout | 正常结果 |
| 2 | stderr | 诊断信息 |


--

**重定向从左到右生效**。
- `cmd > out.txt 2>&1` 先改 stdout，再让 stderr 跟随它，两者都写入文件。
- `cmd 2>&1 > out.txt` 先让 stderr 指向原 stdout，只有 stdout 改写到文件。
- `>` 清空原内容，`>>` 在文件末尾追加。执行前先确认目标。

----
## 管道传递数据，状态需要单独检查


--

```bash
printf 'red\nblue\nred\n' | sort | uniq -c
```


--

管道把上一个命令的标准输出交给下一个命令作标准输入。
- `sort` 把两行 `red` 排到一起，`uniq -c` 才能数出 `2`。
- 去掉 `sort`，三行计数都是 `1`。**`uniq` 只合并相邻的相同行**。


--

试用 `find . -type f -name '*.cpp'` 查找源码。单引号让 `find` 收到完整的匹配模式。

----
## 上游失败，为什么整条管道还成功？

--

`false` 返回 1，`true` 返回 0。把实验放在子 Shell 里，选项就不会影响当前终端。

--

```bash
(
    set +e
    set +o pipefail
    false | true
    printf '关闭时 %d\n' "$?"
    set -o pipefail
    false | true
    printf '开启时 %d\n' "$?"
)
```

--

- 关闭 `pipefail` 时，只看末条命令 `true`，结果为 **0**。
- 开启后，取最右侧失败命令的状态。本例中 `false` 返回 **1**。
- 若所有命令都成功，两种设置下的结果都是 `0`。

--

![上游挂了，最后的 true 还在开庆功宴。](assets/docs/memes/cat-confetti.webp "三花猫拉响礼花")

----
## 根据任务选语言


--

| 任务 | 常见选择 | 原因 |
|---|---|---|
| 串联已有命令 | Shell | 方便启动进程、重定向输入输出 |
| 整理数据、自动化 | Python | 有现成的数据结构和丰富的库 |
| 对接底层接口、处理受限资源 | C | 能直接控制内存和硬件接口 |
| 开发大型原生系统 | C++ | 便于管理资源、组织类型和抽象 |


--

选语言前先问清楚能装哪些依赖、允许多大延迟、怎样部署，以及谁来维护。

----
## Python 项目使用独立环境


--

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip --version
```


--

- 用项目配置或锁定文件记录依赖。
- 用 `python -m pip`，让当前 Python 解释器运行对应的 pip。
- Windows PowerShell 可直接运行 `.\.venv\Scripts\python.exe -m pip --version`。

接下来用 [温度换算练习](/docs/python-first/) 熟悉 Python 函数。

----
## 练习与答案


--

为什么 `cp $source $target` 在路径含空格时出错？


--

没加引号，**一个路径可能被拆成多个参数**，其中的通配符还可能被展开。


--

```bash
cp -- "$source" "$target"
```


--

- 双引号让每个路径都作为一个完整参数传入。
- `--` 结束选项解析，让 `-` 开头的文件名也能按路径处理。
- 复制前确认源文件、目标位置和是否允许覆盖。


--

更多示例见 [Bash 手册](https://www.gnu.org/software/bash/manual/bash.html) 和 [Python venv](https://docs.python.org/3/library/venv.html)。
