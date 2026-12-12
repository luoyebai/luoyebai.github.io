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

想看到自己写的第一行启动消息，需要哪些文件？这次只给 QEMU 两份输入。内核负责启动，初始文件系统里装着 BusyBox 和一份由你编写的 `/init`。


--

在 x86_64 Ubuntu 24.04 的 **宿主机 Bash** 中编译并打包。准备网络和足够的磁盘空间。若用虚拟机完成课程，当前 Ubuntu 虚拟机就是本次实验的宿主。只有明确标为“客体”的命令才在 QEMU 内运行。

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

`/init` 的首行会请求 `/bin/sh`，它是 BusyBox 提供的命令入口。实验不接磁盘镜像，客体里的修改关机后会消失。要保留修改，需要在宿主机的 `rootfs` 里改文件并重新打包。

----
## 安装构建依赖

先执行前两行确认架构和剩余空间，再安装工具。本课逐段执行，每段都检查错误，若命令失败就停下来排查，尤其不要在工作目录为空时继续操作。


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

`uname -m` 应显示 `x86_64`。编译工作使用普通用户。`mktemp -d` 每次都会新建目录，请记下打印的绝对路径。后面一直使用同一个终端，若重新打开，先将 `WORK` 设回该路径。

----
## 获取固定版本源码


--

为便于复现实验，固定使用 Linux 6.12.111 与 BusyBox 1.37.0。两次下载都成功后再解包。


--

```bash
cd "$WORK"
wget https://cdn.kernel.org/pub/linux/kernel/v6.x/linux-6.12.111.tar.xz
wget https://busybox.net/downloads/busybox-1.37.0.tar.bz2
tar -xf linux-6.12.111.tar.xz
tar -xf busybox-1.37.0.tar.bz2
```


--

可在 [Kernel.org 的 6.x 发布目录](https://cdn.kernel.org/pub/linux/kernel/v6.x/) 和 [BusyBox 下载页](https://busybox.net/downloads/) 核对文件。本课镜像只用来观察启动过程。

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

`file` 应识别出 Linux 启动镜像。即便是 64 位 x86，产物也在 `arch/x86/boot/bzImage`。如果虚拟机内存紧张，可以将两处 `-j"$(nproc)"` 改为 `-j2` 或 `-j1`。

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

`file` 应显示静态链接，且 `bin/sh` 能指向 BusyBox。若显示动态链接，请回到 `.config` 核对 `CONFIG_STATIC=y` 并重新构建。否则即使镜像里有 `/bin/sh`，也可能因为缺少动态加载器而无法启动。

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

挂载 `devtmpfs` 后，脚本才能从 `/dev/console` 接管输入和输出。最后的 `exec` 用交互 Shell 替换脚本进程，保留 PID 1。这里只提供一个终端，不做服务管理。也可以下载本站的 [init 示例](/assets/docs/mini-linux/code/init)。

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

归档输出放在 `rootfs` **外部**，避免把正在写入的归档又加入自身。
在详细列表中确认 `init` 有执行位、`bin/busybox` 存在、`bin/sh` 的链接目标正确。若从 Windows 复制脚本，记得用 LF 换行。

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

`-nic none` 关闭默认网络设备。看到 `mini-linux: ready` 后，下面这些命令才在 **客体 Shell** 中输入。

```sh
uname -r
echo "$$"
cat /proc/1/comm
ls /sys
```

--

预期内核版本以 `6.12.111` 开头，当前 Shell 的 PID 为 1，`/sys` 下能列出目录。按 **Ctrl+A**，松开后按 **x**，退出模拟器。不要在客体里执行 `exit` 结束 PID 1。

----
## 第二次启动，哪些文件要重做？

| 修改的部分 | 回到宿主机后需要做什么 |
|---|---|
| `rootfs/init` 中的一行输出 | 确认执行权限，重新打包 initramfs |
| BusyBox 增加一条命令 | 重新编译并安装到 rootfs，再打包 |
| 内核开启新的驱动 | 重新编译 bzImage。若驱动编入内核且无需额外文件，可沿用原归档 |

--

练习时只改第一项，保持 `-kernel`、`-initrd` 的路径不变。这样看见新消息，就能确定打包和加载的是同一份归档。

--

![改了 /init，忘了重新打包。开机又是昨天的我。](assets/docs/memes/bot-rebuild.webp "机器人在文件堆里翻找")

----
## 从错误反查链路


--

| 现象 | 检查 |
|---|---|
| 没有串口输出 | `console=ttyS0` 与串口驱动 |
| 找不到 `/init` | 归档目录结构、`rdinit` 参数 |
| 文件存在仍无法执行 | 执行权限、shebang、CRLF、动态加载器 |
| `/proc` 为空 | init 中的挂载是否成功 |


--

在宿主机的 `rootfs/init` 里，找到打印 `ready` 的那一行，紧随其后加入下列语句，再重新打包、启动。

```sh
echo "uptime: $(cut -d' ' -f1 /proc/uptime) s"
```

第一列是客体启动至今经过的秒数。这一行必须放在挂载 `/proc` 之后、`exec /bin/sh` 之前。若放在最后，成功的 `exec` 会令它永远没有执行机会。


--

可查阅 [内核 initramfs 文档](https://docs.kernel.org/filesystems/ramfs-rootfs-initramfs.html)、[proc 文件系统](https://docs.kernel.org/filesystems/proc.html)、[QEMU 启动参数](https://www.qemu.org/docs/master/system/invocation.html) 和 [串口快捷键](https://www.qemu.org/docs/master/system/mux-chardev.html)。
