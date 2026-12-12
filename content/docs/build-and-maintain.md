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

![只改了一行头文件，半个项目都来加班。](assets/docs/memes/cat-build.webp "三花猫扶着摇摇欲坠的积木")

----
## 构建描述的是依赖关系


--

<!--fig:build-flow-->


--

**文件改了，谁需要重建？** 先理清目标依赖哪些文件和库。


--

- 编译器把源代码转换为目标代码。

--

- Make、Ninja 根据依赖决定执行哪些命令。

--

- CMake 根据工程配置生成构建文件。

--

- 包管理器获取并配置第三方依赖。


--

串起来看，**CMake 生成 Makefile，Make 再调用编译器**。

我们先手写一遍规则，再看看 CMake 能替我们做哪些事。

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
## 调试和性能分析分开进行


--

**先验证结果，再优化耗时。**


--

1. 定义负载、数据规模和性能指标。

--

2. 在带调试符号的优化构建上采样。

--

3. 检查 CPU、I/O、锁等待或内存是否是瓶颈。

--

4. 每次优化后复测正确性与耗时分布。


--

如果 `perf` 采样失败，先核对内核、权限和硬件事件支持。

偶尔跑快一次还说明不了问题。**多测几次，比较耗时分布。**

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
## 文档记录接口的责任


--

```cpp
// 输入：非空、以米为单位的测量序列。
// 返回：均值；包含非有限值时报告输入错误。
// 所有权：只读取数据，不保存调用者的地址。
double mean_distance(const std::vector<double>& samples);
```


--

Doxygen 能提取注释，**接口约定要由作者写清楚**。

- 参数用什么单位？出错时怎样报告？
- 能否并发调用？返回的对象能用多久？

再配一个能直接运行的例子，读者就可以亲自验证这些约定。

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
## 环境可复现不止靠容器


--

为了让同事复现这次构建，记下编译器、依赖版本、构建选项、目标架构和测试数据。


--

容器封装了用户空间，但宿主内核、GPU 驱动和硬件时序仍可能不同。

记下镜像来源和版本，把依赖写进工程，再从干净镜像构建一次，检查有没有遗漏手动安装的包。


--

涉及硬件时，报告里要写清楚，测试是在容器中通过的，还是已经在**目标设备**上通过了。

--

![在我电脑上能跑。要不把我电脑也发版？](assets/docs/memes/cat-works.webp "三花猫得意地敲键盘")

----
## 选择范式：从变化方向出发


--

| 方法 | 适合表达 | 需要控制的成本 |
|---|---|---|
| 过程式 | 清晰的步骤和状态更新 | 避免全局状态耦合 |
| 面向对象 | 数据与不变量、可替换行为 | 避免无必要的继承层次 |
| 泛型 | 多种类型共享算法 | 控制模板复杂度与诊断成本 |
| 函数式思想 | 纯计算、不可变数据 | 管理复制与外部副作用 |


--

看清每个模块会怎样变化，再决定采用哪种写法。一个工程可以组合多种方法。

----
## 设计模式用来解决具体变化


--

机器人日志要写到终端、文件或网络。**把写入目的地做成可替换的策略。**


--

```cpp
struct Sink {
    virtual ~Sink() = default;
    virtual void write(const std::string& text) = 0;
};
void report(Sink& sink, const std::string& message) {
    sink.write(message);
}
```


--

这段代码要包含 `<string>`，由具体的 `Sink` 实现 `write`。如果只想替换一个函数，传回调就够了。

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
