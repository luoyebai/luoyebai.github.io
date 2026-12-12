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

拿到一份机器人运行日志，怎样**保留原件**，再确认副本有多少行？


--

- 练习环境为 Ubuntu 24.04 LTS 和 Bash。
- 换用其他发行版时，注意包管理命令的差异。

--

![说好看最后十行，怎么整晚的日志都来了？](assets/docs/memes/cat-logs.webp "三花猫埋在纸堆里")

----
## Linux、发行版与桌面


--

- **Linux 内核**管理进程、内存和设备，提供文件系统接口。

--

- 发行版把内核、用户空间工具、包管理器和默认配置打包在一起。

--

- 桌面环境提供图形界面，服务器可以不装桌面。

--

- 终端负责输入和显示，**Shell 负责解释命令**。


--

在 Windows Terminal 分别打开 PowerShell 和 Ubuntu 的 Bash。

**窗口没换，解释命令的程序换了。**

----
## 为什么机器人项目常用 Linux


--

机器人即使不接显示器，也能运行驱动和 ROS 节点。


--

- 开发时，用终端读日志、编译代码、反复跑测试。
- 选平台时，先查驱动和厂商 SDK 支持哪些发行版、处理器架构与内核版本。


--

**换用 Linux 就能满足实时要求吗？**

实时性、性能和安全性还取决于系统配置与软件设计。

----
## 先选择练习方式


--

| 方式 | 适合 | 需要注意 |
|---|---|---|
| 虚拟机 | 练习安装系统、恢复快照 | USB、GPU 和网络表现可能不同 |
| WSL 2 | 在 Windows 中使用 Linux 工具 | 核对设备直通、网络与桌面依赖 |
| 原生安装 | 实际硬件与驱动联调 | 先备份，再处理磁盘分区 |


--

- 只读写普通文件，用**虚拟机或 WSL 2** 都行。
- 已有 Linux 环境？直接开始路径练习。

----
## 在 Windows 上进入 Ubuntu

**首次安装 WSL**，先按 [微软的安装步骤](https://learn.microsoft.com/windows/wsl/install) 核对系统版本。
- 以管理员身份打开 PowerShell，运行 `wsl --install`。
- 按提示重启，再创建 Linux 用户。

--

**已经装过 WSL**，先运行 `wsl --list --verbose`。
- 已有合适的 Ubuntu 版本，直接打开。
- 需要其他版本，用 `wsl --list --online` 查名称。
- 把查到的名称填进 `wsl --install -d 发行版名称`。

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
**先检查目录中有没有重要的同名文件**。`>` 会覆盖原内容，`>>` 在末尾追加。

```bash
pwd
mkdir -p "$HOME/linux-practice/notes"
cd "$HOME/linux-practice"
printf 'hello\n' > notes/hello.txt
ls -l notes
cat notes/hello.txt
```


--

最后一条命令会显示刚写入的 `hello`。

--

```text
$HOME/
└── linux-practice/        ← 当前目录
    └── notes/
        └── hello.txt
```

- 绝对路径从根目录 `/` 开始。
- 相对路径 `notes/hello.txt` 从当前目录出发。
- 用 `cd notes` 进入子目录，再用 `cat ./hello.txt` 读文件。
- `.` 指当前目录，`..` 指上层目录。用 `cd ..` 返回。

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

- `cp` 复制文件，`mv` 把副本改名为 `greeting.txt`。
- `find` 应列出 `hello.txt` 和 `greeting.txt`，顺序不限。
- 给 `'*.txt'` 加引号，让 `find` 匹配文件名，避免 Bash 提前展开。
- `wc -l` 显示原文件有 **1 个换行符**。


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

- 日常写代码、编译都用普通账户，无需设置 root 密码。
- **需要管理员权限时**才用 `sudo`。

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

- `apt update` 刷新可用软件包的索引。
- `apt show` 查看说明，`apt install` 安装工具。
- 安装后运行 `cc --version` 和 `gdb --version`，确认两者都能显示版本号。

----
## 看到报错，先查哪一项


--

| 现象 | 先检查 |
|---|---|
| `command not found` | 命令是否安装、`PATH` 是否正确 |
| `Permission denied` | 文件权限、目录权限、挂载选项 |
| `No such file or directory` | 当前目录、路径拼写、解释器是否存在 |
| 网络连接失败 | 服务是否监听、地址端口、路由与防火墙 |


--

**先读完整报错**，再用 `man ls` 或 `ls --help` 核对用法。加上 `sudo` 也修不好写错的路径。

--

![我都 sudo 了，怎么还在错误的目录？](assets/docs/memes/cat-lost.webp "三花猫拿着地图迷了路")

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

- 副本显示 `2`，因为两行末尾都有换行符。
- 试试 `printf 'first\nsecond' | wc -l`，结果是 `1`。
- **`wc -l` 统计换行符**，第二行末尾没有换行符就不计入。

下一课学习 [在 Linux 下编写 C 程序](/docs/linux-c/)。


--

更多练习见 [Ubuntu 命令行教程](https://ubuntu.com/tutorials/command-line-for-beginners) 和 [GNU wc 手册](https://www.gnu.org/software/coreutils/manual/html_node/wc-invocation.html)。
