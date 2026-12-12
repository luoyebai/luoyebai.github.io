---
title: 从源码构建 mini Linux
slug: mini-linux
tags: [Linux, 内核, BusyBox, QEMU, 从编程开始的学习]
summary: 用 Linux 6.12.111、静态 BusyBox 和一个 /init 脚本启动 QEMU，逐段核对启动链路。改一行脚本后，只重做需要更新的镜像。
featured: false
draft: false
archived: false
order: 3
collection: learning
origin: "https://github.com/luoyebai/doc_html/blob/HEAD/从编程开始的学习/OS/构建mini_linux/main.md"
---

# 一个最小的 Linux


--

怎样让 QEMU 打印你写的第一行启动消息？先准备**两份文件**。
- 内核镜像负责启动系统。
- 初始文件系统归档里放 BusyBox 和你写的 `/init`。


--

用 x86_64 Ubuntu 24.04 做宿主机，备好网络和磁盘空间。
- 在**宿主机 Bash** 编译、打包。若用 Ubuntu 虚拟机，它就是宿主机。
- 只有标明“客体”的命令才在 QEMU 里运行。

--

![行李只能带两件？那就把 BusyBox 塞进初始文件系统。](assets/docs/memes/bot-busybox.webp "机器人把厚书塞进小背包")

----
## 启动链路


--

```text
QEMU 加载 bzImage
    → 内核初始化设备与内存
    → 解包 initramfs 到 rootfs
    → 执行 /init（PID 1）
    → 挂载虚拟文件系统，进入 Shell
```


--

- `/init` 首行指定 `/bin/sh`，由 BusyBox 提供。
- 本次启动不接磁盘镜像，**客体中的修改会随关机丢失**。
- 要保留修改，回宿主机改 `rootfs` 中的文件，再打包。

----
## 安装构建依赖

1. 先跑前两行，核对 `x86_64` 架构和剩余磁盘空间。
2. 确认后安装工具。

**若任何一步失败或工作目录为空，先停下来排查。**


--

```bash
uname -m
df -h "$HOME"
sudo apt update
sudo apt install build-essential bison flex bc libssl-dev \
  libelf-dev libncurses-dev cpio gzip xz-utils bzip2 wget \
  qemu-system-x86 file
export WORK="$(mktemp -d "$HOME/mini-linux-lab.XXXXXXXX")"
printf '工作目录 %s\n' "$WORK"
cd "$WORK"
```


--

- 安装完成后，用普通用户编译。
- `mktemp -d` 每次都会新建目录，记下打印的绝对路径。
- 后续沿用这个终端。重开终端后，先把 `WORK` 设回原路径。

----
## 获取固定版本源码


--

- 固定版本为 Linux 6.12.111 和 BusyBox 1.37.0。
- **两个压缩包都下载成功后**再解包。


--

```bash
cd "$WORK"
wget https://cdn.kernel.org/pub/linux/kernel/v6.x/linux-6.12.111.tar.xz
wget https://busybox.net/downloads/busybox-1.37.0.tar.bz2
tar -xf linux-6.12.111.tar.xz
tar -xf busybox-1.37.0.tar.bz2
```


--

到 [Kernel.org 的 6.x 发布目录](https://cdn.kernel.org/pub/linux/kernel/v6.x/) 和 [BusyBox 下载页](https://busybox.net/downloads/) 核对文件。

本实验的镜像只用于观察启动过程。

----
## 编译内核


--

```bash
cd "$WORK/linux-6.12.111"
make x86_64_defconfig
scripts/config --enable BLK_DEV_INITRD --enable RD_GZIP \
  --enable DEVTMPFS --enable SERIAL_8250 \
  --enable SERIAL_8250_CONSOLE
make olddefconfig
make -j"$(nproc)" bzImage
file arch/x86/boot/bzImage
```


--

- 用 `file` 确认产物是 Linux 启动镜像。
- 即便是 64 位 x86，镜像也在 `arch/x86/boot/bzImage`。
- 虚拟机内存紧张时，内核和 BusyBox 的 `-j"$(nproc)"` 都可改为 `-j2` 或 `-j1`。

----
## 构建静态 BusyBox


--

```bash
cd "$WORK/busybox-1.37.0"
make defconfig
sed -i 's/# CONFIG_STATIC is not set/CONFIG_STATIC=y/' .config
make oldconfig
make -j"$(nproc)"
make CONFIG_PREFIX="$WORK/rootfs" install
file "$WORK/rootfs/bin/busybox"
ls -l "$WORK/rootfs/bin/sh"
```


--

- `file` 应显示**静态链接**，`bin/sh` 应指向 BusyBox。
- 若显示动态链接，在 `.config` 中核对 `CONFIG_STATIC=y`，再重新构建。
- 否则，即使 `/bin/sh` 存在，也可能因缺少动态加载器而无法启动。

----
## 创建 /init


--

```bash
mkdir -p "$WORK/rootfs"/{proc,sys,dev,tmp}
cat > "$WORK/rootfs/init" <<'EOF'
#!/bin/sh
export PATH=/bin:/sbin:/usr/bin:/usr/sbin
mount -t proc proc /proc
mount -t sysfs sysfs /sys
mount -t devtmpfs devtmpfs /dev
exec </dev/console >/dev/console 2>&1
echo 'mini-linux: ready'
exec /bin/sh
EOF
chmod +x "$WORK/rootfs/init"
```


--

- 挂载 `devtmpfs` 后，用 `/dev/console` 接管输入和输出。
- 最后一条 `exec` 用交互 Shell 替换脚本进程，**PID 仍是 1**。
- 这份 [init 示例](/assets/docs/mini-linux/code/init) 可直接下载，只提供终端，不管理服务。

----
## 打包 initramfs


--

```bash
cd "$WORK/rootfs"
find . -print0 | cpio --null -o --format=newc --owner=0:0 \
  | gzip -9 > "$WORK/initramfs.cpio.gz"
gzip -dc "$WORK/initramfs.cpio.gz" | cpio -itv
```


--

把归档写到 **`rootfs` 目录外**，避免把未写完的归档打包进自身。
从详细列表逐项核对。
- `init` 有执行权限。若从 Windows 复制脚本，确认使用 LF 换行。
- `bin/busybox` 已打包，`bin/sh` 的链接目标正确。

----
## 启动并验证


--

```bash
qemu-system-x86_64 \
  -kernel "$WORK/linux-6.12.111/arch/x86/boot/bzImage" \
  -initrd "$WORK/initramfs.cpio.gz" \
  -append 'console=ttyS0 rdinit=/init' \
  -m 256M -nic none -nographic -no-reboot
```


--

`-nic none` 关闭默认网络设备。**等到出现 `mini-linux: ready`**，再在客体 Shell 里输入下面的命令。

```sh
uname -r
echo "$$"
cat /proc/1/comm
ls /sys
```

--

- 内核版本应以 `6.12.111` 开头，Shell 的 PID 应为 `1`。
- `/proc/1/comm` 显示进程名，`/sys` 下能列出目录。
- 按 **Ctrl+A**，松开后按 **x** 退出模拟器。别用 `exit` 结束 PID 1。

----
## 第二次启动，哪些文件要重做？

| 修改的部分 | 回到宿主机后需要做什么 |
|---|---|
| `rootfs/init` 中的一行输出 | 确认执行权限，重新打包 initramfs |
| BusyBox 增加一条命令 | 重新编译并安装到 rootfs，再打包 |
| 内核开启新驱动 | 重编 bzImage。驱动编入内核且无需额外文件时可沿用原归档 |

--

- 只改 `/init` 的输出，重新打包。
- 保持 `-kernel`、`-initrd` 的路径不变。

**看到新消息**，就说明 QEMU 加载了新归档。

--

![改了 /init，忘了重新打包。开机又是昨天的我。](assets/docs/memes/bot-rebuild.webp "机器人在文件堆里翻找")

----
## 从错误反查链路


--

| 现象 | 检查 |
|---|---|
| 没有串口输出 | `console=ttyS0` 与串口驱动 |
| 找不到 `/init` | 归档里是否有顶层 `init`，`rdinit` 是否指向它 |
| 文件存在仍无法执行 | 执行权限、首行解释器路径、CRLF 换行和动态加载器 |
| `/proc` 为空 | `/init` 是否成功挂载 `proc` |


--

回到宿主机，打开 `rootfs/init`。在打印 `ready` 的下一行加入这条命令，再打包、启动。

```sh
echo "uptime: $(cut -d' ' -f1 /proc/uptime) s"
```

- `/proc/uptime` 的第一列是客体启动至今的秒数。
- 要先挂载 `/proc`，才能读取这个文件。
- 命令必须写在 **`exec /bin/sh` 之前**。进程一旦被替换，脚本就不会继续执行。


--

- 内核资料包括 [内核 initramfs 文档](https://docs.kernel.org/filesystems/ramfs-rootfs-initramfs.html) 和 [proc 文件系统](https://docs.kernel.org/filesystems/proc.html)。
- 虚拟机操作见 [QEMU 启动参数](https://www.qemu.org/docs/master/system/invocation.html) 和 [串口快捷键](https://www.qemu.org/docs/master/system/mux-chardev.html)。
