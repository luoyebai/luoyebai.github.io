---
title: 在 Linux 下编写第一个 C 程序
slug: linux-c
tags: [C, Linux, gcc, 视觉组教程]
summary: 从 hello.c 到多文件求和程序，亲手分开编译和链接，读懂缺少定义的报错，再用 GDB 和测试检查程序。
featured: false
draft: false
archived: false
order: 2
collection: windows-to-linux
origin: "https://github.com/luoyebai/doc_html/blob/HEAD/视觉组教程/从Windows到Linux/Linux上的C/main.md"
---

# 在 Linux 下编写 C 程序


--

打开 [上一课](/docs/linux-intro/) 的 Bash 终端，在 Ubuntu 或 Debian 中使用 GCC。


--

先写一个单文件程序，再试着把求和函数拆到另一个文件里。

**函数明明声明过，为什么还会链接失败？**

--

![只有函数声明，链接时还缺哪个目标文件？](assets/docs/brand/linux.png "Linux 吉祥物 Tux")

----
## 准备工具


--
已安装编译器和 GDB 的读者可跳过前两条命令。

```bash
sudo apt update
sudo apt install build-essential gdb
mkdir -p "$HOME/c-practice"
cd "$HOME/c-practice"
cc --version
```


--

看到编译器版本号后，就可以用普通账户在 `$HOME/c-practice` 里写程序了。

----
## 第一个程序


--

把下面的代码保存为 `hello.c`。


--

```c
#include <stdio.h>

int main(void) {
    puts("Hello, C!");
    return 0;
}
```


--

```bash
mkdir -p build
cc -std=c17 -Wall -Wextra -Wpedantic -g hello.c -o build/hello
./build/hello
printf 'exit status: %s\n' "$?"
```


--

程序先打印 `Hello, C!`，下一条命令再显示 `exit status: 0`。

**`$?` 只记录上一条命令的退出状态**。如果中途运行了 `ls`，你读到的就是 `ls` 的状态。

----
## 从源码到可执行文件


--

<!--fig:build-flow-->


--

- **预处理与编译**　展开头文件和宏，再把源码转成汇编代码。
- **汇编与链接**　生成目标文件，再解析符号引用，得到可执行文件。


--

```bash
cc -E hello.c -o build/hello.i
cc -S build/hello.i -o build/hello.s
cc -c build/hello.s -o build/hello.o
cc build/hello.o -o build/hello-stages
./build/hello-stages
```


--

用 `file build/hello.o build/hello-stages` 对比产物。

- `hello.o` 可重定位，**`hello-stages` 才能直接运行**。
- 调试请保留之前用 `-g` 构建的 `build/hello`。

----
## 声明、定义与链接


--

在 `sum.h` 中**声明**函数，写明参数和返回类型。


--

```c
#ifndef SUM_H
#define SUM_H
int sum(int a, int b);
#endif
```


--

在 `sum.c` 中**定义**函数。这里约定两数之和在 `int` 范围内。

```c
#include "sum.h"
int sum(int a, int b) { return a + b; }
```

----
## 让链接器找到函数

把下面的代码保存为 `main.c`。引入 `sum.h` 后，编译器就能检查 `sum` 的参数和返回类型。

```c
#include <stdio.h>
#include "sum.h"
int main(void) {
    printf("%d\n", sum(2, 3));
    return 0;
}
```


--

```bash
cc -std=c17 -Wall -Wextra -c main.c -o build/main.o
cc -std=c17 -Wall -Wextra -c sum.c -o build/sum.o
cc build/main.o build/sum.o -o build/sum-demo
./build/sum-demo
```


--

两个目标文件一起链接，运行结果为 `5`。现在试试只链接一个，执行 `cc build/main.o -o build/missing-sum`。

为什么找不到 `sum`？`main.o` 里只有对它的调用，**函数的定义在 `sum.o` 里**。

----
## 漏了一个文件，错在哪一步？

--

| 阶段 | 现象 | 先查什么 |
|---|---|---|
| 编译 | 缺分号 | 首条诊断的行号 |
| 链接 | `undefined reference` | 缺哪个目标文件或库 |
| 加载 | 缺共享库 | 库的位置和搜索路径 |
| 运行 | 崩溃或算错 | 输入、边界和生命周期 |

--

只链接 `main.o` 就报找不到 `sum`。头文件里有声明，**还缺 `sum.o` 里的实现**。

补上它，再跑 `./build/sum-demo`，输出应该是 `5`。

![把 main.o 和 sum.o 一起链接](assets/docs/lessons/tux-link.webp "Tux 把两块拼图接起来，右边出现运行按钮")

--

`cc build/main.o build/sum.o -o build/sum-demo`

----
## 用断点观察程序


--

```bash
gdb ./build/hello
```


--

在 GDB 提示符下逐条输入下面的命令，看看程序会在哪一行停下来。


--

```text
break main
run
next
backtrace
continue
quit
```


--

`break main` 在入口设置断点。用 `run` 启动程序，等它停下后，用 `next` 执行一行，再用 `backtrace` 查看调用栈。

编译时用 `-g` 保留调试信息。初学时可配合 `-O0`，减少优化对变量和语句位置的影响。

----
## 检查边界与内存


--

```bash
cc -std=c17 -Wall -Wextra -g -O1 \
  -fsanitize=address,undefined hello.c -o build/hello-check
./build/hello-check
```


--

- AddressSanitizer 可发现越界访问、释放后继续使用内存等错误。
- UBSan 可发现部分未定义行为。


--

工具只能检查程序实际走过的路径，各平台支持的功能也有差异。没报错时，不妨换组输入再试。

----
## 换成一组数，测试空输入


--

新建 `test_values.c`，用 `n` 表示可读元素个数。约定只有 `n` 为 0 时才允许传空指针。

```c
#include <assert.h>
#include <stddef.h>
int sum_small(const int *a, size_t n) {
    int total = 0;
    for (size_t i = 0; i < n; ++i) total += a[i];
    return total;
}
int main(void) {
    int values[] = {2, -1, 4};
    assert(sum_small(values, 3) == 5);
    assert(sum_small(NULL, 0) == 0);
    return 0;
}
```


--

```bash
cc -std=c17 -Wall -Wextra test_values.c -o build/test_values
./build/test_values && echo "checks passed"
```

两条断言分别检查数组之和是否为 `5`、空输入是否返回 `0`。

定义 `NDEBUG` 会禁用 `assert`。处理外部输入时还要单独检查长度和数值，确保每次累加都在 `int` 范围内。

----
## 练习与参考


--

保留原来的 `sum.c` 和 `sum.h`，单独拆出数组求和函数。
1. 把 `sum_small` 的函数体移到 `values.c`。
2. 在 `values.h` 里包含 `<stddef.h>` 并声明函数。
3. 在 `values.c` 和 `test_values.c` 中都包含 `"values.h"`。


--

`test_values.c` 只留下测试入口和必要的头文件。如果链接器提示**重复定义**，看看旧函数体还在不在。


--

```bash
cc -std=c17 -Wall -Wextra -g -c values.c -o build/values.o
cc -std=c17 -Wall -Wextra -g test_values.c build/values.o -o build/test_values
./build/test_values && echo "checks passed"
```


--

为什么要显式传入 `n`？接着读 [指针与数组边界](/docs/pointers/)。

查工具用法可看 [GCC 编译选项](https://gcc.gnu.org/onlinedocs/gcc/Overall-Options.html)、[GDB 手册](https://sourceware.org/gdb/current/onlinedocs/gdb.html/) 和 [Clang AddressSanitizer](https://clang.llvm.org/docs/AddressSanitizer.html)。
