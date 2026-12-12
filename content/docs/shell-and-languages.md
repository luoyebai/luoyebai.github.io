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

这节课用 Bash 写一个行数统计脚本。文件名叫 `a file.txt`。先让程序完整收到这个名字，再看缺少文件时如何向调用者报告。


--

在单独的练习目录里运行示例。Bash 与 `sh`、Zsh、Fish 的语法有差别，下面的脚本请用 `bash` 运行。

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

命令可能是别名、函数、内建命令或 `PATH` 中的可执行文件。
包含 `/` 的路径直接指定文件；`./program` 表示当前目录下的程序，`/usr/bin/env` 是绝对路径。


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

双引号保留变量展开但抑制通常的分词和路径名展开；单引号保留字面文本。
`"$@"` 逐个转发参数，避免把多个参数拼成一个字符串再执行。


--

试着在函数里数一数收到的参数。文件名属于数据，不要交给 `eval` 重新解释。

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

把函数里的 `"$@"` 改成 `"$*"`。调用时仍有两个参数，默认分隔符下 `printf` 却只会收到一个合并后的字符串，打印成 `<a file.txt b.txt>`。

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

保存为 `count.sh`。`${1:-notes.txt}` 在第一个参数缺失或为空时使用默认文件名。`>&2` 把出错提示送到标准错误。

----
## 验证成功和失败两条路径

--

在空的练习目录里创建测试文件。`>` 会覆盖同名文件。

--

```bash
printf 'first\nsecond\n' > 'a file.txt'
bash count.sh 'a file.txt'
printf '状态码 %d\n' "$?"
bash count.sh missing.txt
printf '状态码 %d\n' "$?"
```

--

第一轮显示行数 `2` 和状态码 `0`。第二轮显示缺失的文件名和状态码 `1`。要立刻读取 `$?`，再执行其他命令就会覆盖它。

--

删掉 `second` 后面的 `\n` 再试一次。`wc -l` 统计换行符，结果会变成 `1`。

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

Bash 提供 `for`、`while`、`until`，没有内建的 C 风格 `do ... while` 语句。
函数在当前 Shell 中执行；括号 `( ... )` 创建子 Shell 环境，变量修改不会传回父 Shell。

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

`cmd > out.txt 2>&1` 把两种输出都送入文件；`cmd 2>&1 > out.txt` 先复制原 stdout，再单独改 stdout，结果不同。
`>` 截断文件，`>>` 追加；执行前确认目标文件。

----
## 管道传递数据，状态需要单独检查


--

```bash
printf 'red\nblue\nred\n' | sort | uniq -c
```


--

`sort` 把两行 `red` 排到一起，`uniq -c` 才会合并相邻的相同行。去掉 `sort` 后，三行的计数都会变成 `1`。管道连接的是前一个命令的标准输出和后一个命令的标准输入。


--

查找文件可用 `find . -type f -name '*.cpp'`。单引号让 `find` 收到完整的匹配模式。

----
## 上游失败，为什么整条管道还成功？

--

用子 Shell 隔离选项，避免改变当前终端。`false` 返回 1，`true` 返回 0。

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

关闭时取末条命令的状态，结果为 `0`。开启后只要有命令失败，就取最右侧失败命令的状态，这次是 `1`。如果全部成功，结果仍是 `0`。

--

![上游挂了，最后的 true 还在开庆功宴。](assets/docs/memes/cat-confetti.webp "三花猫拉响礼花")

----
## 根据任务选语言


--

| 任务 | 常见选择 | 原因 |
|---|---|---|
| 连接已有命令 | Shell | 进程与文件流操作直接 |
| 数据整理、自动化 | Python | 标准库、数据结构和生态 |
| 受限资源与底层接口 | C | 显式控制与成熟接口 |
| 大型原生系统 | C++ | 资源管理、类型与抽象工具 |


--

语言没有统一的高低排名。考虑依赖、延迟、团队维护与部署约束。

----
## Python 项目使用独立环境


--

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip --version
```


--

依赖记录在项目配置或锁定文件中；用 `python -m pip` 确保安装到对应解释器。
Windows PowerShell 可直接运行 `.\.venv\Scripts\python.exe -m pip --version`。接下来可以用 [温度换算练习](/docs/python-first/) 熟悉 Python 函数。

----
## 练习与答案


--

为什么 `cp $source $target` 在路径含空格时出错？


--

**答案**：未加引号的变量可能分裂为多个参数，并发生通配符展开。


--

```bash
cp -- "$source" "$target"
```


--

`--` 结束选项解析。双引号保留参数边界，`--` 让以 `-` 开头的文件名也能作为路径处理。复制前仍要确认源文件、目标位置和是否允许覆盖。


--

参考：[Bash 手册](https://www.gnu.org/software/bash/manual/bash.html)、[Python venv](https://docs.python.org/3/library/venv.html)。
