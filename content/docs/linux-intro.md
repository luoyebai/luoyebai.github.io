---
title: 初识 Linux
slug: linux-intro
tags: [Linux, 命令行, 视觉组教程]
summary: 在 Windows 上选择 WSL 或虚拟机，进入 Bash 后创建第一份日志，读懂路径、文件权限和常见错误。
featured: false
draft: false
archived: false
order: 1
collection: windows-to-linux
origin: "https://github.com/luoyebai/doc_html/blob/HEAD/视觉组教程/从Windows到Linux/初识linux/main.md"
---

# 从 Windows 到 Linux


--

机器人跑了一晚，留下一份日志。怎样在**不改动原件**的前提下，复制一份并核对行数？


--

我们用 Ubuntu 24.04 LTS 的 Bash 来练习。换个发行版，管理软件包的命令可能会不同。

--

![看最后 10 行和数完整份日志，各用哪条命令？](assets/docs/brand/linux.png "Linux 吉祥物 Tux")

----
## Linux、发行版与桌面


--

**Linux 内核**管理进程、内存和设备，也提供访问文件系统的接口。

--

平时安装的 Ubuntu 是一个发行版。它把内核、用户空间工具、包管理器和默认配置打包在一起。

--

桌面环境提供图形界面。服务器即使不装桌面，也能通过终端操作。

--

终端负责接收输入和显示结果，**Shell 负责解释命令**。


--

试着在 Windows Terminal 里分别打开 PowerShell 和 Ubuntu 的 Bash。

窗口没换，解释命令的程序却换了。

----
## 为什么机器人项目常用 Linux


--

机器人即使不接显示器，也能运行驱动和 ROS 节点。开发者在终端里就能读日志、编译代码、跑测试。


--

选平台前，先查驱动和厂商 SDK 支持哪些发行版、处理器架构和内核版本。


--

换用 Linux 就能满足实时要求吗？

**实时性还取决于系统配置和软件设计**，性能和安全性也一样。

----
## 先选择练习方式


--

| 方式 | 适合 | 需要注意 |
|---|---|---|
| 虚拟机 | 练习安装系统、恢复快照 | USB、GPU 和网络表现可能不同 |
| WSL 2 | 在 Windows 中使用 Linux 工具 | 核对设备直通、网络与桌面依赖 |
| 原生安装 | 实际硬件与驱动联调 | 先备份，再处理磁盘分区 |


--

这次只读写普通文件，用虚拟机或 WSL 2 都能完成。已有 Linux 环境就从路径练习开始。

----
## 在 Windows 上进入 Ubuntu

**首次安装 WSL**，先按 [微软的安装步骤](https://learn.microsoft.com/windows/wsl/install) 核对系统版本。

以管理员身份打开 PowerShell，运行 `wsl --install`，再按提示重启并创建 Linux 用户。

--

已经装过 WSL，就用 `wsl --list --verbose` 查看现有版本。
- 已有合适的 Ubuntu 版本，直接打开即可。
- 需要其他版本，先用 `wsl --list --online` 查名称，再把它填进 `wsl --install -d 发行版名称`。

--

在 Ubuntu 的 Bash 里依次查看系统、用户名和主目录。

```bash
cat /etc/os-release
whoami
printf '%s\n' "$HOME"
```

--

最后一行形如 `/home/你的用户名`。后续命令都在这个 Bash 窗口执行。

----
## 路径：知道自己在哪里


--
写入前先检查有没有同名文件。**`>` 会覆盖原内容**，`>>` 则在末尾追加。

```bash
pwd
mkdir -p "$HOME/linux-practice/notes"
cd "$HOME/linux-practice"
printf 'hello\n' > notes/hello.txt
ls -l notes
cat notes/hello.txt
```


--

最后一行显示 `hello`，说明刚写入的内容已经能读出来了。

--

```text
$HOME/
└── linux-practice/        ← 当前目录
    └── notes/
        └── hello.txt
```

绝对路径从根目录 `/` 开始。图中的 `notes/hello.txt` 是相对路径，从当前目录出发。

试着用 `cd notes` 进入子目录，执行 `cat ./hello.txt`。这里的 `.` 指当前目录，`cd ..` 则返回上层目录。

----
## 文件操作与检查


--

```bash
cp notes/hello.txt notes/hello-copy.txt
mv notes/hello-copy.txt notes/greeting.txt
find notes -type f -name '*.txt'
wc -l notes/hello.txt
```


--

`cp` 先复制文件，`mv` 再把副本改名为 `greeting.txt`。接下来核对两条命令的输出。
- `find` 应列出 `hello.txt` 和 `greeting.txt`，顺序不限。
- `wc -l` 应显示 `1`，因为原文件里只有一个换行符。

为什么给 `'*.txt'` 加引号？这样 Bash 会把完整的匹配规则交给 `find`，避免提前展开。


--

修改配置前先备份。遇到看不懂的删除命令，先查清作用。

----
## 用户与权限


--

```bash
id
ls -l notes/hello.txt
chmod u+rw notes/hello.txt
```


--

以 `-rw-r-----` 为例，开头的 `-` 表示普通文件。**剩下九位，每三位一组**。
- `rw-` 允许文件所有者读取和写入。
- `r--` 允许同组用户读取，不能写入。
- `---` 表示其他用户没有权限。

对目录来说，`x` 表示允许穿过这一级目录访问下级路径。


--

日常编译和写代码用普通账户就够了，无需设置 root 密码。确实需要管理员权限时才用 `sudo`。

----
## 软件包与更新


--

在 Ubuntu 或 Debian 中安装下一课要用的编译器和调试器。


--

```bash
sudo apt update
apt show build-essential
sudo apt install build-essential gdb
```


--

`apt update` 先刷新软件包索引。用 `apt show` 看过说明后，就能用 `apt install` 安装工具。

安装好了吗？运行 `cc --version` 和 `gdb --version`，确认两者都能显示版本号。

----
## 脚本就在那儿，为什么找不到？

--

| 报错 | 先检查 |
|---|---|
| `command not found` | 命令是否安装，`PATH` 是否包含它所在的目录 |
| `Permission denied` | 文件和目录的权限、挂载选项 |
| `No such file or directory` | 当前目录、路径拼写、脚本指定的解释器 |

--

`pwd` 显示你在 `/home/me/project/src`。脚本 `run.sh` 放在隔壁的 `scripts` 里。

敲 `bash ./run.sh`，Bash 在当前目录找，当然找不到。

![左边是 src，右边是 scripts](assets/docs/lessons/tux-path.webp "Tux 指着两个同级目录，定位标记在左边，脚本在右边")

--

在 `src` 里运行 **`bash ../scripts/run.sh`**。路径里的 `..` 指向上一级 `project`，再往下找 `scripts` 就对了。

----
## 练习与下一步


--

1. 建立 `linux-practice/logs`，写入两行日志。
2. 把日志复制到 `backup.txt`，用 `wc -l` 核对行数。


--

下面是一种写法。


--

```bash
mkdir -p "$HOME/linux-practice/logs"
cd "$HOME/linux-practice/logs"
printf 'first\nsecond\n' > sample.txt
cp sample.txt backup.txt
wc -l backup.txt
```


--

副本的两行末尾都有换行符，所以结果为 `2`。试试 `printf 'first\nsecond' | wc -l`，为什么只剩 `1`？

**`wc -l` 数的是换行符**。第二次输出的 `second` 后面少了一个换行符。

下一课学习 [在 Linux 下编写 C 程序](/docs/linux-c/)。


--

更多练习见 [Ubuntu 命令行教程](https://ubuntu.com/tutorials/command-line-for-beginners) 和 [GNU wc 手册](https://www.gnu.org/software/coreutils/manual/html_node/wc-invocation.html)。
