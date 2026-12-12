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

想让 QEMU 打印自己写的启动消息，得准备哪些文件？

内核镜像负责启动系统。另一份文件是初始文件系统归档，里面装着 BusyBox 和你写的 `/init`。


--

在 x86_64 Ubuntu 24.04 上准备好网络和磁盘空间。即使 Ubuntu 跑在虚拟机里，它也是这次实验的宿主机。

编译和打包都在**宿主机 Bash** 中完成，只有标明“客体”的命令才在 QEMU 里运行。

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

内核运行 `/init` 时，会按脚本首行的约定，调用 BusyBox 提供的 `/bin/sh`。

这次没接磁盘镜像，**关机后客体中的修改会丢失**。想保留改动，就在宿主机的 `rootfs` 里改文件，再打包。

----
## 安装构建依赖

先运行前两行，确认架构是 `x86_64`、磁盘空间充足，再安装构建工具。

任何一步失败，或发现工作目录为空，都要**先停下来排查**。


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

安装好工具后，用普通账户编译。`mktemp -d` 每次都会新建目录，记下它打印的绝对路径。

后续尽量沿用这个终端。如果重新打开终端，先把 `WORK` 设回刚才的路径。

----
## 获取固定版本源码


--

为了复现实验，这里选用 Linux 6.12.111 和 BusyBox 1.37.0。等两个压缩包都下载成功，再解包。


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

即使编译的是 64 位 x86 内核，镜像路径也是 `arch/x86/boot/bzImage`。用 `file` 确认它是 Linux 启动镜像。

如果虚拟机内存紧张，编译内核和 BusyBox 时都可以把 `-j"$(nproc)"` 改成 `-j2` 或 `-j1`。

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

检查最后两条命令的输出。`file` 应显示**静态链接**，`bin/sh` 应指向 BusyBox。

如果是动态链接，镜像里缺少动态加载器时，`/bin/sh` 即使存在也无法启动。请在 `.config` 里核对 `CONFIG_STATIC=y`，再重新构建。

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

挂载 `devtmpfs` 后，脚本通过 `/dev/console` 接管输入和输出。最后的 `exec` 让交互 Shell 接替脚本，**PID 仍是 1**。

这份 [init 示例](/assets/docs/mini-linux/code/init) 可以直接下载。它只提供终端，不负责管理服务。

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

归档要写在 **`rootfs` 目录外**，免得打包时把正在写入的归档也收进去。

打包后，根据详细列表检查归档。
- `init` 有执行权限。从 Windows 复制的脚本还要确认使用 LF 换行。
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

`-nic none` 关闭了默认网络设备。看到 **`mini-linux: ready`** 后，在客体 Shell 中输入下面的命令。

```sh
uname -r
echo "$$"
cat /proc/1/comm
ls /sys
```

--

- 内核版本应以 `6.12.111` 开头，Shell 的 PID 应为 `1`。
- `/proc/1/comm` 显示进程名，`/sys` 下能列出目录。

想退出模拟器，按 **Ctrl+A**，松开后再按 **x**。别在客体中用 `exit` 结束 PID 1。

----
## 第二次启动，哪些文件要重做？

| 修改的部分 | 回到宿主机后需要做什么 |
|---|---|
| `rootfs/init` 中的一行输出 | 确认执行权限，重新打包 initramfs |
| BusyBox 增加一条命令 | 重新编译并安装到 rootfs，再打包 |
| 内核开启新驱动 | 重编 bzImage。驱动编入内核且无需额外文件时可沿用原归档 |

--

试试只改 `/init` 打印的那句话，再重新打包。启动时沿用原来的 `-kernel` 和 `-initrd` 路径。

如果屏幕上出现了新消息，就说明 QEMU 加载了刚才打包的归档。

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

挂载 `/proc` 后才能读取 `/proc/uptime`。这个文件的第一列就是客体启动至今的秒数。

为什么要把命令写在 **`exec /bin/sh` 之前**？一旦 Shell 接替脚本，后面的命令就没机会执行了。


--

- 内核资料包括 [内核 initramfs 文档](https://docs.kernel.org/filesystems/ramfs-rootfs-initramfs.html) 和 [proc 文件系统](https://docs.kernel.org/filesystems/proc.html)。
- 虚拟机操作见 [QEMU 启动参数](https://www.qemu.org/docs/master/system/invocation.html) 和 [串口快捷键](https://www.qemu.org/docs/master/system/mux-chardev.html)。
