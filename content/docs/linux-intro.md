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

你拿到一份机器人运行日志。想在不改原件的情况下查看它、复制一份，再核对行数。这节课从打开终端开始，带你走完这几步。


--

示例以 Ubuntu 24.04 LTS 的 Bash 终端为教学环境；其他发行版的软件包命令可能不同。

--

![说好看最后十行，怎么整晚的日志都来了？](assets/docs/memes/cat-logs.webp "三花猫埋在纸堆里")

----
## Linux、发行版与桌面


--

- **Linux 内核**管理进程、内存、设备和文件系统接口。

--

- **发行版**把内核、用户空间工具、包管理器和默认配置组合起来。

--

- **桌面环境**提供图形交互，但服务器也可以不安装桌面。

--

- **Shell**解释命令；终端提供输入和显示窗口。


--

在 Windows Terminal 里既能打开 PowerShell，也能打开 Ubuntu 的 Bash。看起来是同一个窗口，解释命令的程序却不同。

----
## 为什么机器人项目常用 Linux


--

一台没有显示器的机器人也能运行驱动和 ROS 节点。开发者通过终端读日志、编译代码、重复运行测试。


--

选平台时先核对设备驱动和供应商 SDK 支持的发行版、架构与内核版本。


--

Linux 不会自动让程序更安全、更快或满足实时性；这些结果依赖系统配置和软件设计。

----
## 先选择练习方式


--

| 方式 | 适合 | 需要注意 |
|---|---|---|
| 虚拟机 | 学习完整系统与快照恢复 | USB、GPU 和网络行为有差异 |
| WSL 2 | Windows 上使用 Linux 开发工具 | 设备直通、网络和桌面依赖需核对 |
| 原生安装 | 实际硬件与驱动联调 | 先备份，再处理磁盘分区 |


--

本课只用普通文件，虚拟机和 WSL 2 都能完成。已有 Linux 环境的读者可以直接跳到路径练习。

----
## 在 Windows 上进入 Ubuntu

首次安装 WSL 时，按 [微软的安装步骤](https://learn.microsoft.com/windows/wsl/install) 检查系统版本。用管理员权限打开 **PowerShell**，运行 `wsl --install`，按提示重启并创建 Linux 用户。

--

若已有 WSL，先用 `wsl --list --verbose` 查看已装发行版。需要指定版本时，用 `wsl --list --online` 查看名称，再执行 `wsl --install -d 发行版名称`。请替换名称，已有合适版本就直接打开。

--

打开 Ubuntu 终端。在 **Bash** 中确认正在使用的系统和用户。

```bash
cat /etc/os-release
whoami
printf '%s\n' "$HOME"
```

--

如果看到形如 `/home/你的用户名` 的路径，就找到了自己的主目录。接下来的命令都在同一个 Bash 窗口执行。

----
## 路径：知道自己在哪里


--

```bash
pwd
mkdir -p "$HOME/linux-practice/notes"
cd "$HOME/linux-practice"
printf 'hello\n' > notes/hello.txt
ls -l notes
cat notes/hello.txt
```


--

第一次运行会看到 `hello`。执行前确认练习目录里没有同名重要文件，`>` 会覆盖文件，`>>` 才会追加。

--

```text
$HOME/
└── linux-practice/        ← 当前目录
    └── notes/
        └── hello.txt
```

`/` 开头的是绝对路径，`notes/hello.txt` 从当前目录出发。试着依次运行 `cd notes`、`cat ./hello.txt` 和 `cd ..`。其中 `.` 表示当前目录，`..` 表示上层目录。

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

新目录里应找到 `hello.txt` 和 `greeting.txt`，顺序可能不同。给 `'*.txt'` 加引号，Bash 会把匹配规则交给 `find`，避免先在当前目录展开。


--

编辑配置前保留可恢复副本；不要把不理解的删除命令直接复制到终端。

----
## 用户与权限


--

```bash
id
ls -l notes/hello.txt
chmod u+rw notes/hello.txt
```


--

例如 `-rw-r-----` 开头的 `-` 表示普通文件。把余下九位分成 `rw-`、`r--`、`---` 三组，依次表示所有者可读写、同组用户可读、其他用户没有权限。目录的 `x` 表示可遍历。


--

`sudo` 仅用于确实需要管理员权限的操作。日常写代码和编译不需要设置 root 密码或以 root 身份工作。

----
## 软件包与更新


--

Ubuntu / Debian 示例：


--

```bash
sudo apt update
apt show build-essential
sudo apt install build-essential gdb
```


--

`apt update` 刷新可用软件包的索引。`apt show` 用来查看说明。安装后运行 `cc --version` 和 `gdb --version`，为下一课检查工具是否可用。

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

使用 `man ls`、`ls --help` 和完整错误信息查找原因，不要先尝试给所有命令加 `sudo`。

--

![我都 sudo 了，怎么还在错误的目录？](assets/docs/memes/cat-lost.webp "三花猫拿着地图迷了路")

----
## 练习与下一步


--

建立 `linux-practice/logs`，写入两行文本，复制到 `backup.txt`，用 `wc -l` 验证行数。


--

参考答案：


--

```bash
mkdir -p "$HOME/linux-practice/logs"
cd "$HOME/linux-practice/logs"
printf 'first\nsecond\n' > sample.txt
cp sample.txt backup.txt
wc -l backup.txt
```


--

预期行数是 2。试试 `printf 'first\nsecond' | wc -l`，这里第二行没有末尾换行符，结果是 1。`wc -l` 统计的是换行符个数。继续学习 [在 Linux 下编写 C 程序](/docs/linux-c/)。


--

更多练习见 [Ubuntu 命令行教程](https://ubuntu.com/tutorials/command-line-for-beginners) 和 [GNU wc 手册](https://www.gnu.org/software/coreutils/manual/html_node/wc-invocation.html)。
