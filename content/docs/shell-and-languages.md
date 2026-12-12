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

用 Bash 统计 `a file.txt` 的行数，怎样传入完整的文件名？要是找不到文件，脚本又该怎样报告失败？


--

请在单独的练习目录里用 `bash` 运行示例，避免 `sh`、Zsh 和 Fish 的语法差异影响结果。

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

输入命令名时，Shell 可能找到别名、函数、内建命令，或是 `PATH` 中的可执行文件。

名字里带 `/`，就直接按路径找。比如 `./program` 从当前目录找，`/usr/bin/env` 从根目录找。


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

- `"$name"` 展开变量，双引号保留空格，避免分词和路径名展开。
- `'$name'` 使用单引号，只输出字面上的 `$name`。

要转发多个参数，可以用 `"$@"` **保留每个参数的边界**。


--

怎样知道函数究竟收到了几个参数？下一页来数一数。文件名是数据，别交给 `eval` 当命令解释。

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

试着把 `"$@"` 换成 `"$*"`。调用函数时仍然传了两个参数，所以 `$#` 还是 `2`。

但在默认分隔符下，`"$*"` 把两个值拼成了**一个字符串**，第二条 `printf` 只会打印 `<a file.txt b.txt>`。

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

把脚本保存为 `count.sh`。如果首个参数缺失或为空，`${1:-notes.txt}` 会选用默认文件名 `notes.txt`。

`-f` 检查路径是否指向普通文件。检查失败时，`>&2` 把提示写入标准错误，`exit 1` 向调用者报告失败。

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

为什么紧接着就要读 `$?`？再执行一条命令，刚才的退出状态就会被覆盖。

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

`for` 依次把两个名字交给函数。第二次调用时，`$1` 收到的是完整的 `Bob Lee`。

Bash 还支持 `while` 和 `until`，没有内建的 C 风格 `do ... while`。

这里的函数在当前 Shell 中运行。若用 `( ... )` 创建子 Shell，里面的变量修改就不会传回父 Shell。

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

写入前确认目标文件。`>` 会清空原内容，`>>` 则在末尾追加。

----
## 管道传递数据，状态需要单独检查


--

```bash
printf 'red\nblue\nred\n' | sort | uniq -c
```


--

管道把上一条命令的标准输出交给下一条命令作标准输入。这里 `sort` 先把两行 `red` 排到一起。

为什么 `uniq -c` 能数出两个 `red`？因为它**只合并相邻的相同行**。去掉 `sort`，三行计数就都变成 `1`。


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

如果每条命令都成功，开不开 `pipefail`，结果都是 `0`。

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

把依赖记在项目配置或锁定文件中。使用 `python -m pip` 时，运行 pip 的就是当前 Python 解释器。

在 Windows PowerShell 中也可以直接运行 `.\.venv\Scripts\python.exe -m pip --version`。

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

双引号让每个路径都作为一个完整参数传入。`--` 结束选项解析，连 `-` 开头的文件名也能正确处理。

执行复制前，别忘了核对源文件、目标位置和是否允许覆盖。


--

更多示例见 [Bash 手册](https://www.gnu.org/software/bash/manual/bash.html) 和 [Python venv](https://docs.python.org/3/library/venv.html)。
