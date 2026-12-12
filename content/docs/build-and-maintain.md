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

改动 `sum.h` 后，哪些源文件要重编译？如果有人把加号写成了减号，构建系统会提醒他吗？我们用同一个小工程分别检验这两个问题。


--

先读 [Linux 下的 C 程序](/docs/linux-c/)，准备好 GCC、GNU Make 和 CMake 3.20 或更高版本。第三方库的管理另见 [C++ 的构建与包管理](/docs/cpp-build-packages/)。

--

![只改了一行头文件，半个项目都来加班。](assets/docs/memes/cat-build.webp "三花猫扶着摇摇欲坠的积木")

----
## 构建描述的是依赖关系


--

<!--fig:build-flow-->


--

源文件与头文件变化后，哪些目标需要重建？最终程序链接哪些库？


--

- 编译器：把源代码转换为目标代码。

--

- 构建工具：根据依赖执行命令，例如 Make、Ninja。

--

- 构建配置工具：描述目标并生成构建系统，例如 CMake。

--

- 包管理工具：获取与配置第三方依赖。


--

同一个工程可以用 CMake 生成 Makefile，再由 Make 调用编译器。下面分别尝试手写规则和生成规则。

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

沿用 [Linux 下的 C 程序](/docs/linux-c/) 中的 `sum.h`、`sum.c` 和 `main.c`。在一个新的空目录里执行下面的命令，之后所有构建命令都从这里运行。

```bash
mkdir -p include src tests
cp "$HOME/c-practice/sum.h" include/
cp "$HOME/c-practice/main.c" "$HOME/c-practice/sum.c" src/
```

--

两个构建目录分开存放，互不覆盖。README 要让第一次打开仓库的人能从源码运行到看到 `5`。

----
## 用 Make 描述文件依赖


--

将下面的规则保存到 `Makefile`。命令行开头使用 **Tab**。`-Iinclude` 让编译器在 `include` 目录里查找 `sum.h`。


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

`$@` 表示目标，`$<` 表示首个依赖，`$^` 列出不重复的普通依赖。竖线右侧的 `build` 必须先建好，目录时间戳变化不会单独触发重编译。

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

首次构建后，程序应打印 `5`。`-n` 显示将执行的命令，`-W` 让 Make 假定指定文件刚刚更新，无需真的修改源码。

--

| 假定的改动 | 重新编译 | 重新链接 |
|---|---|---|
| 没有变化 | 无 | 否 |
| `src/sum.c` | `sum.c` | 是 |
| `include/sum.h` | `sum.c` 和 `main.c` | 是 |

--

两个源文件都包含头文件。若将来新增更多头文件，应启用自动依赖跟踪，避免手写列表遗漏依赖。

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

`sum` 把 `include` 声明为 `PUBLIC`，链接它的 `app` 就能找到 `sum.h`。在 Linux 上用默认单配置生成器，应用同样输出 `5`。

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

静态分析、动态检测与模型检查各有边界，不能互相替代。

----
## 调试和性能分析分开进行


--

先确认结果正确，再决定哪里值得优化。


--

1. 定义负载、数据规模和性能指标。

--

2. 在带调试符号的优化构建上采样。

--

3. 检查 CPU、I/O、锁等待或内存是否是瓶颈。

--

4. 每次优化后复测正确性与耗时分布。


--

`perf` 受内核、权限与硬件事件支持影响；权限失败不是程序本身的故障。
不要根据一次耗时就宣布“快了两倍”。

----
## 测试覆盖行为边界


--

- 单元测试：算法与局部接口。

--

- 集成测试：模块接线、文件格式、通信契约。

--

- 回归测试：已修复缺陷的触发条件。

--

- 系统验证：在目标环境下的完整任务。


--

测试应有明确预期，失败时返回非零状态。发布构建里不要只依赖可能被关闭的 `assert`。


--

持续集成服务应从干净目录执行配置、构建和测试，避免依赖开发机残留文件。

----
## 给求和程序加一道回归测试

将下面的文件保存为 `tests/test_sum.c`。测试的退出状态直接反映计算是否正确，发布构建也会检查。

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

先确认运行了 **1 项测试**，并且名称为 `arithmetic`。如果显示 `No tests were found`，检查是否启用了测试并重新执行配置命令。

--

1. 在练习副本里把 `a + b` 暂时改为 `a - b`。
2. 重做构建并运行 CTest。编译仍能成功，但首个样例得到 −1，测试应失败。
3. 恢复加法并重新构建，确认测试重新通过。只有执行了构建，测试的才是刚修改的实现。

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

Doxygen 等工具能提取注释，不能替你决定接口约定。
示例、单位、错误路径、线程安全性与生命周期，通常比重复函数名更有用。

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

以上示例假设已在 Git 仓库中，且构建配置等文件已纳入版本管理。提交前先查看暂存内容，确认包含测试所需的配置。
调查回归可使用 `git bisect`，但需要稳定的通过/失败判据。

----
## 环境可复现不止靠容器


--

记录编译器、依赖版本、构建选项、目标架构与测试数据。


--

容器封装用户空间，不自动固定宿主内核、GPU 驱动或硬件时序。
镜像应记录来源与版本；项目依赖仍应明确声明，构建不要依靠交互式手工安装的残留状态。


--

涉及硬件的测试，在报告中区分“容器内通过”和“目标设备通过”。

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

一个工程可以组合多种方法，不必把所有模块写成同一种形状。

----
## 设计模式用来解决具体变化


--

机器人日志可以写终端、文件或网络：把“写入目的地”作为可替换策略。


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

片段需包含 `<string>` 并由具体 Sink 实现 `write`。小项目也可传回调，不必为了模式添加继承。

----
## 练习：交付一个小工程


--

试着给小库增加 `difference(a, b)`，返回 `a - b`，约定结果在 `int` 范围内。保留求和接口，在 `test_sum.c` 中新增两个交换参数顺序的样例。


--

例如 `difference(2, 5)` 应为 −3，`difference(5, 2)` 应为 3。若两个结果都是 3，检查是否错误地取了绝对值。再逐项验收。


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
