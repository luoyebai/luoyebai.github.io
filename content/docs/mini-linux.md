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

![内核加载后，谁来执行 /init 里的第一条命令？](assets/docs/brand/linux.png "Linux 吉祥物 Tux")

----
## 从按下回车到看见提示符

--

```text
QEMU 加载 bzImage
    → 内核初始化设备与内存
    → 解包 initramfs 到 rootfs
    → 执行 /init（PID 1）
    → 挂载虚拟文件系统，进入 Shell
```

--

1. **QEMU** 把内核镜像和初始文件系统归档装进内存。
2. **内核** 解开归档，找到 `/init`。脚本第一行写着 `#!/bin/sh`，所以用 BusyBox 提供的 `/bin/sh` 来读它。
3. **脚本** 挂载目录、接通终端，打印欢迎语，最后让 Shell 接手键盘。

--

这次没有接磁盘镜像。客体关机后，里面改的文件就没了。要保留修改，在宿主机的 `rootfs` 里改完再打包。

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
## 一个 BusyBox，怎么又能当 sh 又能当 ls？

--

Tux 手里的剪刀、扳手共用一个手柄。BusyBox 也把许多工具放进同一个程序里。

`sh` 和 `ls` 都可以指向它。启动时看你叫的是哪个名字，它就执行对应的功能。

![同一个程序，换个名字就换种用法](assets/docs/lessons/tux-busybox.webp "Tux 展开一把共用手柄的多功能工具")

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

检查最后两行。`file` 应显示静态链接，`bin/sh` 应指向 BusyBox。用动态版本时，镜像里少了加载器，有文件也启动不了。

----
## /init 怎样把键盘交给 Shell？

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

1. 挂载 `/dev` 后，用 `/dev/console` 接收输入、显示输出。
2. 看到 `mini-linux: ready`，说明脚本已经执行到了 `echo`。
3. `exec /bin/sh` 让 Shell 接替脚本，**进程号仍是 1**。

--

[下载这份 init](/assets/docs/mini-linux/code/init)。它只负责把终端开起来，不管理后台服务。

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

1. 在宿主机把 `rootfs/init` 里的 `ready` 换成 `hello`。
2. 重做第 8 页的打包步骤，沿用第 9 页的 QEMU 命令。
3. 看到 `mini-linux: hello`，就说明这次读到了新归档。

--

![只改了启动提示，要重新编译内核吗？](assets/docs/brand/bash.svg "Bash 标志")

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
