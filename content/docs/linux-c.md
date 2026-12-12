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

打开 [上一课](/docs/linux-intro/) 准备好的 Bash 终端。示例以 Ubuntu 或 Debian 上的 GCC 为准。


--

我们会做两次构建。第一次只有一个源文件，第二次把函数拆到另一个文件里，看看为什么“已经声明过”仍可能无法链接。

--

![头文件说认识这个函数，链接器说让它本人来。](assets/docs/memes/dev-link.webp "程序员试着拼合两块拼图")

----
## 准备工具


--

```bash
sudo apt update
sudo apt install build-essential gdb
mkdir -p "$HOME/c-practice"
cd "$HOME/c-practice"
cc --version
```


--

已有编译器和 GDB 就跳过两条安装命令。余下操作使用普通用户，在 `$HOME/c-practice` 里完成。

----
## 第一个程序


--

保存为 `hello.c`：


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

预期看到 `Hello, C!` 和 `exit status: 0`。`$?` 保存刚才那条命令的退出状态。若中途执行了 `ls`，读到的就是 `ls` 的状态。

----
## 从源码到可执行文件


--

<!--fig:build-flow-->


--

预处理展开头文件与宏；编译形成汇编表示；汇编产生目标文件；链接解析符号并组合程序。


--

```bash
cc -E hello.c -o build/hello.i
cc -S build/hello.i -o build/hello.s
cc -c build/hello.s -o build/hello.o
cc build/hello.o -o build/hello-stages
./build/hello-stages
```


--

下一条命令读取上一条的产物。用 `file build/hello.o build/hello-stages` 查看区别，前者是可重定位目标文件，后者是可执行程序。保留最早带 `-g` 的 `build/hello` 供调试。

----
## 声明、定义与链接


--

`sum.h` 声明接口：


--

```c
#ifndef SUM_H
#define SUM_H
int sum(int a, int b);
#endif
```


--

新建 `sum.c`，这里约定两数之和在 `int` 范围内。

```c
#include "sum.h"
int sum(int a, int b) { return a + b; }
```

----
## 让链接器找到函数

新建 `main.c`。编译器看到了 `sum` 的声明，可以检查调用时的参数和返回类型。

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

正常输出是 `5`。现在单独执行 `cc build/main.o -o build/missing-sum`。报错中会出现 `sum`，因为链接器收到的目标文件里只有对它的调用，缺少定义。

----
## 按错误阶段定位


--

| 阶段 | 例子 | 方向 |
|---|---|---|
| 编译 | 缺分号、类型不匹配 | 查看第一条诊断与源码位置 |
| 链接 | `undefined reference` | 是否提供定义、链接对应库 |
| 加载 | 找不到共享库 | 安装布局与运行时搜索路径 |
| 运行 | 崩溃、错误输出 | 输入、状态、边界与生命周期 |


--

先读最早的错误；后续几十条可能只是同一个错误引起的连锁反应。

--

![漏了一个分号，编译器给我回了篇论文。](assets/docs/memes/dev-semicolon.webp "程序员被成卷的报错淹没")

----
## 用断点观察程序


--

```bash
gdb ./build/hello
```


--

在 GDB 提示符下逐条输入。`break main` 在入口设置断点，`next` 执行一行，`backtrace` 显示当前调用栈。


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

编译时使用 `-g` 保留调试信息；优化可能让变量或语句位置不再直观，初学可以先用 `-O0`。

----
## 检查边界与内存


--

```bash
cc -std=c17 -Wall -Wextra -g -O1 \
  -fsanitize=address,undefined hello.c -o build/hello-check
./build/hello-check
```


--

AddressSanitizer 帮助检测越界、释放后使用等错误；UBSan 检测部分未定义行为。


--

没有报告不代表不存在错误；工具只检查实际执行到的路径，并且各平台支持不同。

----
## 换成一组数，测试空输入


--

新建 `test_values.c`，其中 `n` 是可读元素个数。没有元素时允许传入空指针。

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

每次累加都应在 `int` 范围内。`assert` 可被 `NDEBUG` 禁用，面向外部输入还要单独校验长度和数值范围。

----
## 练习与参考


--

保留前面的 `sum.c` 和 `sum.h`。把 `sum_small` 移到独立的 `values.c`，在 `values.h` 中包含 `<stddef.h>` 并声明函数。让 `values.c` 与 `test_values.c` 都包含 `"values.h"`。


--

`test_values.c` 中仅保留测试入口和必要的头文件。若链接器提示重复定义，检查是否还保留了旧的函数体。


--

```bash
cc -std=c17 -Wall -Wextra -g -c values.c -o build/values.o
cc -std=c17 -Wall -Wextra -g test_values.c build/values.o -o build/test_values
./build/test_values && echo "checks passed"
```


--

接着读 [指针与数组边界](/docs/pointers/)，看看为什么要显式传 `n`。工具用法见 [GCC 编译选项](https://gcc.gnu.org/onlinedocs/gcc/Overall-Options.html)、[GDB 手册](https://sourceware.org/gdb/current/onlinedocs/gdb.html/)、[Clang AddressSanitizer](https://clang.llvm.org/docs/AddressSanitizer.html)。
