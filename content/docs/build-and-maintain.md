---
title: 工程的构建与维护
slug: build-and-maintain
tags: [构建, CMake, Makefile, 视觉组教程]
summary: 把求和函数做成一个小库，给同一份源码写出 Make 与 CMake 两种构建方式，再用 CTest 验证一次故意写错的改动。
featured: false
draft: false
archived: false
order: 5
collection: windows-to-linux
origin: "https://github.com/luoyebai/doc_html/blob/HEAD/视觉组教程/从Windows到Linux/工程的构建与维护/main.md"
---

# 工程的构建与维护


--

如果只改了 `sum.h`，哪些源文件需要重新编译？

在同一个工程里，把求和函数的加号改成减号。**构建能发现这个错误吗？**


--

先读 [Linux 下的 C 程序](/docs/linux-c/)，准备 GCC、GNU Make 和 CMake 3.20 或更高版本。

需要第三方库时，再看 [C++ 的构建与包管理](/docs/cpp-build-packages/)。

--

![只改求和函数的头文件，哪些源文件会重新编译？](assets/docs/brand/cmake.svg "CMake 标志")

----
## 只改了一行加法，哪些文件要重编？

--

<!--fig:build-flow-->

--

假设只改了 `sum.c` 的函数体，头文件没动。按后面的规则，重新编译 `sum.c`，再和已有的 `main.o` 链接就够了。

--

1. **CMake** 读工程配置。选用 Makefile 生成器时，它写出 Make 能读的规则。
2. **Make** 对照文件依赖和修改时间，找出过期的目标。选 Ninja 时这一步由 Ninja 做。
3. **编译器和链接器** 按命令生成 `sum.o`，再生成可执行文件。

--

如果用到外部库，还可以让包管理器准备依赖。接下来我们自己写一次 Makefile。

----
## 一个可维护的目录


--

```text
project/
  Makefile
  CMakeLists.txt
  include/sum.h
  src/main.c
  src/sum.c
  tests/test_sum.c
  build/          # 手写 Makefile 的产物
  build-cmake/    # CMake 的独立构建目录
```


--

沿用 [Linux 下的 C 程序](/docs/linux-c/) 中的 `sum.h`、`sum.c` 和 `main.c`。在空目录里运行下面的命令，后续也从这里构建。

```bash
mkdir -p include src tests
cp "$HOME/c-practice/sum.h" include/
cp "$HOME/c-practice/main.c" "$HOME/c-practice/sum.c" src/
```

--

Make 和 CMake **各用一个构建目录**，两份产物就不会互相覆盖。

README 写得清不清楚，可以请同学照着跑一次。最后看到 `5` 了吗？

----
## 用 Make 描述文件依赖


--

把规则保存到 `Makefile`，每行命令开头记得用 **Tab**。

`-Iinclude` 让编译器去 `include` 找 `sum.h`。


--

```makefile
CC = cc
CFLAGS = -std=c17 -Wall -Wextra -g
all: build/app
build/app: build/main.o build/sum.o
	$(CC) $^ -o $@
build/%.o: src/%.c include/sum.h | build
	$(CC) -Iinclude $(CFLAGS) -c $< -o $@
build:
	mkdir -p build
.PHONY: all
```


--

读规则时，`$@` 代表目标，`$<` 代表首个依赖，`$^` 则列出不重复的普通依赖。

竖线后的 `build` 目录必须先创建。只改它的时间戳，不会触发重编译。

----
## 先预测，再看 Make 的决定

```bash
make
./build/app
make -n
make -n -W src/sum.c
make -n -W include/sum.h
```

--

首次构建后，程序应打印 **`5`**。要预演一次修改，可组合两个选项。

- `-n` 只显示将要执行的命令。
- `-W` 让 Make 把指定文件当作刚更新过。

--

| 假定的改动 | 重新编译 | 重新链接 |
|---|---|---|
| 没有变化 | 无 | 否 |
| `src/sum.c` | `sum.c` | 是 |
| `include/sum.h` | `sum.c` 和 `main.c` | 是 |

--

两个源文件都包含 `sum.h`。所以只改这一个头文件，**两个源文件都得重编译**。

头文件多起来后，启用自动依赖跟踪，避免手写遗漏。

----
## CMake：围绕目标组织配置


--

<!--fig:cmake-flow-->


--

将下面的配置保存为 `CMakeLists.txt`，然后运行构建命令。

```cmake
cmake_minimum_required(VERSION 3.20)
project(example LANGUAGES C)
add_library(sum src/sum.c)
target_include_directories(sum PUBLIC include)
add_executable(app src/main.c)
target_link_libraries(app PRIVATE sum)
```


--

```bash
cmake -S . -B build-cmake
cmake --build build-cmake
./build-cmake/app
```


--

`sum` 通过 **`PUBLIC`** 公开了 `include` 目录，`app` 只要链接 `sum` 就能找到 `sum.h`。

使用 Linux 默认的单配置生成器时，程序仍应输出 `5`。

----
## 根据症状选择工具


--

| 问题 | 工具 | 提供的证据 |
|---|---|---|
| 编译问题 | 编译器诊断 | 类型、语法、符号 |
| 崩溃或状态错误 | GDB / LLDB | 调用栈、变量、断点 |
| 内存越界 | ASan / UBSan | 执行路径上的非法操作 |
| 可疑代码模式 | clang-tidy / cppcheck | 静态分析诊断 |
| 性能问题 | profiler / perf | 采样热点、计数器 |
| 并发协议性质 | SPIN 等模型检查器 | 有限模型内的反例或验证 |


--

工具能回答的问题各不相同。选工具之前，先想清楚**你要验证哪一种错误**。

----
## 改完代码，程序真的变快了吗？

--

假设旧版跑完一批数据需要 2 秒，新版只用 1 秒。先核对输出。漏算了一半数据也能得到这个成绩。

--

1. 固定输入、数据量和构建选项，多跑几次，记下每次耗时。
2. 用带调试符号的优化版本采样。CPU 忙就看时间花在哪个函数，CPU 闲就查磁盘和锁等待。
3. 只改最费时间的一步，再跑原来的测试和计时，对比结果与耗时分布。

--

`perf` 无法采样时，先检查内核支持、权限和选用的硬件事件。

----
## 测试覆盖行为边界


--

- **单元测试**检查算法与局部接口。

--

- **集成测试**核对模块接线、文件格式和通信约定。

--

- **回归测试**重放曾触发缺陷的输入。

--

- **系统验证**在目标环境跑完整任务。


--

测试要写清预期，失败时**返回非零状态**。

发布构建可能关闭 `assert`，别只靠它判定成败。


--

持续集成要从空目录配置、构建和测试，避免沿用开发机的旧文件。

----
## 给求和程序加一道回归测试

将文件保存为 `tests/test_sum.c`。

测试用**退出状态**报告计算结果，在发布构建中也能发现错误。

```c
#include "sum.h"
int main(void) {
    if (sum(2, 3) != 5) return 1;
    if (sum(-2, 2) != 0) return 2;
    if (sum(0, -3) != -3) return 3;
    return 0;
}
```

--

在 `CMakeLists.txt` 末尾追加下列配置，把测试程序注册给 CTest。

```cmake
enable_testing()
add_executable(test_sum tests/test_sum.c)
target_link_libraries(test_sum PRIVATE sum)
add_test(NAME arithmetic COMMAND test_sum)
```

----
## 验证测试确实能报错

```bash
cmake -S . -B build-cmake
cmake --build build-cmake
ctest --test-dir build-cmake --output-on-failure
```

--

确认 CTest 运行了 **1 项测试**，名字是 `arithmetic`。

若显示 `No tests were found`，先启用测试，再重新配置。

--

1. 在练习副本中，把 `a + b` 改成 `a - b`。
2. 重新构建并跑 CTest。首例得到 −1，应该**编译成功、测试失败**。
3. 恢复加法，重新构建。测试应再次通过。

每次改源码后都要重新构建，否则测的还是旧程序。

----
## 传进 1 和 3，返回的 2 是米还是厘米？

--

```cpp
// 输入：非空、以米为单位的测量序列。
// 返回：均值；包含非有限值时报告输入错误。
// 所有权：只读取数据，不保存调用者的地址。
double mean_distance(const std::vector<double>& samples);
```

--

- 把 **1 米、3 米**传给 `mean_distance({1.0, 3.0})`，平均值应是 **2 米**。
- 试试**空列表和无穷大**。如果约定抛异常，写明异常类型，再给两种情况各配一条测试。
- 调用结束后，**原来的列表能销毁吗？** 可以。函数只在调用期间读数据，返回后不再用它。

--

Doxygen 能提取注释。单位、出错方式和使用期限得由写接口的人说明。

----
## Git：让修改可理解、可回退


--

```bash
git status
git diff
git add src/sum.c tests/test_sum.c
git diff --staged
git commit -m "Cover positive, negative and zero sums"
```


--

把构建配置也纳入 Git。提交前看一遍暂存内容，确认没漏掉测试所需的文件。

想用 `git bisect` 找出哪次提交引入了错误，先准备一个**能稳定判断成败的测试**。

----
## 容器里通过了，板子上为什么跑不起来？

--

同事把容器里的 `app` 拷到开发板上，刚启动就报 `Exec format error`。先看这两条命令的输出。

--

| 在哪儿查 | 命令 | 示例输出 |
|---|---|---|
| 构建容器 | `file ./app` | `ELF 64-bit … x86-64` |
| 开发板 | `uname -m` | `aarch64` |

--

程序是给 x86-64 编的，板子用的是 ARM64。换上目标板的工具链，重新构建，再把新程序放到板子上试一次。

--

**构建时**记下镜像、编译器、依赖和选项。**测试时**写清板型、内核、驱动和结果。

----
## 机器人每天写日志，明天可能改哪一步？

--

把「采样、计算、写日志」拆开看，每一部分会遇到不同的需求。

--

| 新需求 | 可以怎样写 | 常见叫法 |
|---|---|---|
| 每次多采一个通道 | 按顺序加一步读取和检查 | 过程式 |
| 终端随时切到文件 | 约定同一个写入接口，替换输出对象 | 面向对象 |
| 不同数值类型共用求和逻辑 | 让算法接收类型参数 | 泛型 |
| 想单独验证计算结果 | 函数只读输入、返回结果，把写文件留在外面 | 函数式思路 |

--

一个程序可以同时用到这几种写法。下一页只改日志的去向，看看哪几行代码需要动。

----
## 今天在屏幕上看，明天存到文件里

--

波奇手里的线接到哪里，日志就写到哪里。`report` 只管把消息递出去，接收消息的对象叫 `Sink`。

让终端和文件各自实现 `write`。换地方时，把另一个对象交给 `report` 就行。

![换接收端，消息内容不变](assets/docs/lessons/bocchi-output.webp "波奇拿着一根输出线，屏幕和存储设备各有一个兼容的接口")

--

```cpp
#include <string>

struct Sink {
    virtual ~Sink() = default;
    virtual void write(const std::string& text) = 0;
};
void report(Sink& sink, const std::string& message) {
    sink.write(message);
}
```

--

把可替换的写入方式单独拿出来，就是这里的**策略模式**。如果只需换一个函数，传回调也够用。

----
## 练习：交付一个小工程


--

保留求和接口，新增 `difference(a, b)` 返回 `a - b`。约定结果在 `int` 范围内。

在 `test_sum.c` 中**交换实参顺序**，补两个用例。


--

`difference(2, 5)` 应返回 −3。交换参数后，`difference(5, 2)` 应返回 3。

如果两次都得到 3，检查是否误取了绝对值。交付前再逐项验收。


--

1. 在新构建目录中成功配置和构建。

--

2. 修改头文件会触发相关目标重编译。

--

3. 人为改错算法后测试必须失败。

--

4. README 中的命令与实际文件一致。


--

可查阅 [CMake 教程](https://cmake.org/cmake/help/latest/guide/tutorial/index.html)、[GNU Make 手册](https://www.gnu.org/software/make/manual/make.html)、[C++ 核心准则](https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines)。
