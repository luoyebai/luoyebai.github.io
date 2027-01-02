---
title: 用四个文件试一遍 C++ 的构建和测试
slug: cpp-toolchain
date: 2025-09-08
updated: 2027-01-02
tags: [工具, C++, 系统工程]
summary: 下载四个文件，动手制造两种错误。一次找不到头文件，一次把周期算小了十倍，看看 CMake、编译器和 CTest 各能查出什么。
cover: assets/bg/paper.webp
featured: false
draft: false
archived: false
---

控制器每秒运行 500 次，一秒有 1,000 毫秒，算下来每次隔 2 毫秒。假如有人把换算式里的 `1000.0` 少写了一个零，编译会报错吗？

把这行改成 `100.0 / frequency_hz`。程序顺利编译，运行起来也没崩溃，打印出 **0.2 ms**。直到跑测试，终端里才出现红色的 `period_check ... Failed`。

这行代码合法，恰好算错了我们要的东西。还有一类错误正好相反，算式完全正确，编译器却连写着函数声明的文件都找不到。可以用同一个小工程把两种情况都试一遍。

[下载本文的周期换算工程（ZIP，4 个文件）](/assets/files/period-check.zip)。解压后进入 `period-check` 目录，从 [CMake 实验](#cmake)开始。也可以自己建一个空目录，按下面的文件名依次保存。

已经有项目在排错，可以按现象跳读。换电脑后找不到库，先查[依赖管理](#依赖管理)。程序偶尔崩溃或者跑得慢，翻[调试工具对照表](#调试与分析)。提交代码前再看[静态检查和格式配置](#代码质量)。

## 构建工具

### CMake

打开工程后，先找一下用来换算控制周期的函数。声明、实现和调用各在一个文件里。

| 文件 | 做的事 |
|---|---|
| `include/simple_lib.hpp` | 告诉调用方有一个函数叫 `periodMs` |
| `simple_lib.cpp` | 定义这个函数，输入频率，返回毫秒数 |
| `simple_example.cpp` | 传入 500，检查结果是不是 2 |
| `CMakeLists.txt` | 定义库、可执行程序和一项测试 |

先打开 `CMakeLists.txt`。第一次看可以只找三个名字。`MyLibExample` 是放着换算函数的库，`MyExample` 是使用这个库的程序，`period_check` 是运行这个程序的测试。

```cmake
cmake_minimum_required(VERSION 3.16...3.29)

project(ModernCMakeExample
  VERSION 1.0
  LANGUAGES CXX)

include(CTest)

add_library(MyLibExample STATIC simple_lib.cpp)
target_compile_features(MyLibExample PUBLIC cxx_std_17)
target_include_directories(MyLibExample PUBLIC
  $<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/include>
  $<INSTALL_INTERFACE:include>)
if(MSVC)
  target_compile_options(MyLibExample PRIVATE /W4)
else()
  target_compile_options(MyLibExample PRIVATE -Wall -Wextra)
endif()

add_executable(MyExample simple_example.cpp)
target_link_libraries(MyExample PRIVATE MyLibExample)

if(BUILD_TESTING)
  add_test(NAME period_check COMMAND MyExample)
endif()
```

`include/simple_lib.hpp` 声明接口，约定这个例子只接受正频率。

```cpp
#pragma once
double periodMs(double frequency_hz);
```

`simple_lib.cpp` 实现换算。

```cpp
#include "simple_lib.hpp"

double periodMs(double frequency_hz) {
    return 1000.0 / frequency_hz;
}
```

`simple_example.cpp` 里最后的 `return` 很关键。结果等于 2 就返回 0，其他情况返回 1。CTest 根据这个退出状态判断测试是否通过。

```cpp
#include <iostream>

#include "simple_lib.hpp"

int main() {
    const double ms = periodMs(500.0);
    std::cout << ms << " ms\n";
    return ms == 2.0 ? 0 : 1;
}
```

电脑上要有支持 C++17 的编译器、CMake 和 Ninja。在工程根目录打开 Bash，依次执行下面三行。第一行让 CMake 生成构建规则，第二行调用 Ninja 编译和链接，第三行进入构建目录运行 CTest。

```bash
cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Debug -DCMAKE_EXPORT_COMPILE_COMMANDS=ON
cmake --build build --parallel
(cd build && ctest --output-on-failure)
```

原版应该有一项测试通过。留意输出里的 `1/1`，如果看到 `No tests were found`，这次根本没跑到换算函数。

**第一次，只删掉一个零。** 把 `simple_lib.cpp` 里的 `1000.0` 改成 `100.0`，再跑上面的第二、第三行。构建成功，测试失败。由于打开了 `--output-on-failure`，这时能看到程序打印的 `0.2 ms`。把零补回去，重新构建，确认测试恢复通过。

**第二次，只改一个单词。** 在 `CMakeLists.txt` 里找到 `target_include_directories(MyLibExample PUBLIC`，把这里的 `PUBLIC` 改成 `PRIVATE`，再构建一次。

这回 GCC 在 `simple_example.cpp` 的第 3 行停住了，提示 `simple_lib.hpp: No such file or directory`。奇怪的是，库里的 `simple_lib.cpp` 也包含了同一个头文件，为什么它能编过？

打开 `build/compile_commands.json`，分别搜索这两个源文件。用 GCC 时，`-I` 后面跟的是编译器去哪里找头文件。看看指向工程 `include` 目录的那一项。

| 配置 | 编译库时 | 编译示例程序时 |
|---|---|---|
| 改之前用 `PUBLIC` | 有这条路径 | 有这条路径 |
| 改之后用 `PRIVATE` | 还有 | 没了 |

文件一直在原地。改成 `PRIVATE` 之后，库只给自己保留了头文件路径，使用这个库的程序拿不到它。报错时连源文件都还没编完，改链接器的搜索目录自然没用。把 `PUBLIC` 恢复后再构建一次。

| [使用要求的可见性](https://cmake.org/cmake/help/latest/command/target_include_directories.html) | 编译本目标时使用 | 传递给下游目标 |
| --- | --- | --- |
| PRIVATE | 是 | 否 |
| PUBLIC | 是 | 是 |
| INTERFACE | 否 | 是 |

这张表适用于头文件搜索路径等编译要求。对于静态库，下游最终链接时可能仍需它的私有依赖。排查缺符号时应另外查看 [链接接口](https://cmake.org/cmake/help/latest/command/target_link_libraries.html) 和实际链接命令。

用这个小工程接着练习时，可以试试给库加一条编译警告，看看它有没有出现在示例程序的命令里。这里把警告设成 `PRIVATE`，避免改动整个工程的 `CMAKE_CXX_FLAGS` 牵连其他库。

再试试往目录里放一个新源文件。把文件名写进 `add_library`，构建工具才知道它属于哪个目标。普通的 `file(GLOB ...)` 也不会仅仅因为目录多了文件就重新配置。使用 `CONFIGURE_DEPENDS` 前，可以看一下[生成器支持和额外检查成本](https://cmake.org/cmake/help/latest/command/file.html#glob)。

要再做一道练习，可以试试课件里的 [clamp 工程（ZIP）](/assets/docs/cpp-build-packages/starter.zip)。想从头写一个库，参考 [CMake 官方教程](https://cmake.org/cmake/help/latest/guide/tutorial/index.html)和 [Modern CMake](https://cliutils.gitlab.io/modern-cmake/)。

### Xmake

[Xmake](https://xmake.io/zh/) 用 Lua 写构建配置，也能用 `add_requires("eigen")` 声明第三方依赖。打算在已有工程里引入它，可以先选一个真实的厂商 SDK，试试能否用同一份配置在开发机和目标板上找到头文件、链接库并跑完测试。

### Meson + Ninja

[Meson](https://mesonbuild.com/Syntax.html) 用自己的构建描述语言，写法接近 Python。默认由 [Ninja](https://ninja-build.org/) 执行，也能[选择其他生成后端](https://mesonbuild.com/Running-Meson.html)。比较两种方案时，把首次配置、全量构建和只改一个源文件的增量构建分开计时。

比较时可以沿用前面的例子。改一下换算函数，看看重编译了几个文件。再改公共头文件，看这一次使用它的程序有没有一起重编。后一个问题直接关系到改完接口以后大家跑的是哪一版程序。

## 调试与分析

现在换个故障。换算函数单独跑了十次都得到 2，接进控制程序后却偶尔读到一个很大的数。可以先在函数入口停一次，看看调用方到底传来了多少。要是传进来的频率就已经错了，沿调用栈往前找，比继续盯着除法有用。

| 工具 | 回答什么问题 | 典型用途 |
|---|---|---|
| gdb / lldb | 这一时刻，程序的变量和调用栈是什么 | 崩溃现场、逻辑不符预期 |
| rr | 刚才这段执行过程里到底发生了什么 | 难以复现的竞态、只在 CI 挂的 bug |
| ASan | 有没有越界、释放后继续访问等内存错误 | 开发期常开 |
| UBSan | 有没有未定义行为 | 开发期常开 |
| TSan | 有没有数据竞争 | 多线程模块 |
| perf | 时间花在哪里 | 性能优化，先测量再改 |

### gdb / lldb

- 本地复现可以从 `-g -O0` 或 `-g -Og` 开始。若故障只出现在优化版，保留原来的优化参数与调试符号，接受部分变量已被优化掉的限制。
- `-D_GLIBCXX_DEBUG` 可以帮助排查 libstdc++ 容器误用。它会改变一些容器的布局。跨模块传递这些容器时，要按 [libstdc++ 的要求](https://gcc.gnu.org/onlinedocs/libstdc++/manual/debug_mode_using.html) 统一编译模式。
- GDB 默认的 all-stop 模式下，命中断点会暂停全部线程。再次单步时其他线程可能继续运行。需要限制单步时，可查看 [scheduler-locking](https://sourceware.org/gdb/current/onlinedocs/gdb.html/All_002dStop-Mode.html) 的 `step` 模式。如果一直锁住其他线程，当前线程等待它们释放锁时也可能卡住。
- ROS 2 节点可以用 `ros2 run --prefix 'gdb -ex run --args' 包名 可执行文件名`。把最后两项换成实际名称。

### rr

[rr](https://rr-project.org/) 把一次执行**录制**下来，之后可以正着走、倒着走任意多次。
对偶发故障，先确认平台和运行环境支持录制，再用同一份记录回看故障前后的状态。

```bash
rr record ./my_node
rr replay            # 在这一步里随便回退、随便加断点
```

录制依赖 `perf_event_open`，系统的性能事件访问权限和容器配置都会影响它能否工作。

### sanitizers

在支持对应检测器的 GCC 或 Clang 环境中，为内存检查和线程检查各建一个目录。旧缓存不会互相覆盖，失败时也能单独重跑。

```bash
cmake -S . -B build-asan -DCMAKE_BUILD_TYPE=Debug \
  -DCMAKE_CXX_FLAGS="-fsanitize=address,undefined -fno-omit-frame-pointer"
cmake --build build-asan --parallel
(cd build-asan && ctest --output-on-failure)

cmake -S . -B build-tsan -DCMAKE_BUILD_TYPE=Debug \
  -DCMAKE_CXX_FLAGS="-fsanitize=thread -fno-omit-frame-pointer"
cmake --build build-tsan --parallel
(cd build-tsan && ctest --output-on-failure)
```

这里为了给整个示例工程插桩，特意在独立构建目录使用了全局参数。**ASan 和 TSan 不能同时开**，限制见 [GCC 插桩选项](https://gcc.gnu.org/onlinedocs/gcc/Instrumentation-Options.html)。检测器只能覆盖实际跑过的路径。上面的单线程换算示例能检查工具接入，验证数据竞争还要运行真正并发的测试。实时性测量则另外使用部署配置。

### perf

```bash
perf record -g ./my_node      # 采样 + 记录调用栈
perf report                   # 交互式看热点
perf stat -e cycles,instructions,cache-misses,branch-misses ./my_node
```

先用 `perf list` 核对硬件支持的事件。IPC 是指令数与周期数的比值。即使两轮测试的 IPC 都是 0.6，瓶颈也可能不同。固定输入规模、CPU 和编译参数，先用 `perf report` 找热点，再对照缓存未命中和分支预测失败的变化。跨处理器比较时还要核对事件定义。

## 依赖管理

假设本地能找到 `simple_lib.hpp`，换到另一台电脑，同一行却报找不到 Eigen。先查两件事。那台电脑有没有这份依赖？有的话，编译出错的那个目标拿到它的头文件路径了吗？

前一个问题查安装记录和 CMake 配置日志，后一个问题仍然可以查 `compile_commands.json`。`find_package` 通常在已有位置找包或查找模块，`FetchContent` 可以在配置时取回源码。离线构建时尤其容易在这一步发现依赖没有准备全。

### vcpkg

[vcpkg](https://vcpkg.io/) 可以通过 CMake 工具链文件接入。下面假设当前目录是项目根目录，使用 Linux 和 Bash。

```bash
git clone https://github.com/microsoft/vcpkg
./vcpkg/bootstrap-vcpkg.sh
cmake -S . -B build-vcpkg \
  -DCMAKE_TOOLCHAIN_FILE="$PWD/vcpkg/scripts/buildsystems/vcpkg.cmake"
```

在 `vcpkg.json` 里声明依赖。内置注册表的 `builtin-baseline` 给出版本选择的基线，额外注册表可在 `vcpkg-configuration.json` 里配置。基线、最低版本与显式覆盖的作用各不相同，详见 [vcpkg 版本规则](https://learn.microsoft.com/en-us/vcpkg/users/versioning)。首次从源码编译较慢，尤其在 ARM 板子上，可以评估 `VCPKG_BINARY_SOURCES` 二进制缓存。

### Conan

[Conan](https://conan.io/) 可以用 profile 分开描述负责构建的机器和最终运行程序的机器。比如开发机用 x86，目标板用 ARM，构建时使用的工具要能在开发机上跑，最终链接的库则要与目标板匹配。两份文件里即使写着同一个包名，也未必能用同一个二进制文件。

无论依赖来自哪个包管理器，都可以在构建记录里多留一行实际选中的库路径，再加上发行版、编译器、包版本和目标架构。以后出现「同一份代码，只在某台电脑上编不过」，第一轮就能对照这些差别。

## 代码质量

### clang-tidy

[clang-tidy](https://clang.llvm.org/extra/clang-tidy/) 会结合编译参数理解源码。上面的工程已经打开了 [编译数据库导出](https://cmake.org/cmake/help/latest/variable/CMAKE_EXPORT_COMPILE_COMMANDS.html)。在 Makefile 或 Ninja 生成器下，先确认 `build/compile_commands.json` 里有正在检查的源文件，再从项目根目录执行下面的命令。

```bash
clang-tidy -p build simple_lib.cpp simple_example.cpp
```

如果 IDE 能找到 Eigen，命令行却报头文件缺失，先对照编译数据库中的 `-I`、宏定义和编译器路径。下面是项目的 `.clang-tidy` 示例。检查名和选项会随 LLVM 版本变化，接入前用 `clang-tidy --list-checks` 核对本机启用的规则。

```yaml
FormatStyle: file

Checks: |
  *bugprone*,
  *performance*,
  clang-analyzer-optin.cplusplus.VirtualCall,
  clang-analyzer-optin.performance.Padding,
  cppcoreguidelines-init-variables,
  cppcoreguidelines-prefer-member-initializer,
  cppcoreguidelines-pro-type-static-cast-downcast,
  cppcoreguidelines-slicing,
  google-explicit-constructor,
  llvm-namespace-comment,
  misc-definitions-in-headers,
  misc-misplaced-const,
  misc-non-copyable-objects,
  misc-static-assert,
  misc-throw-by-value-catch-by-reference,
  misc-uniqueptr-reset-release,
  misc-unused-parameters,
  modernize-avoid-bind,
  modernize-loop-convert,
  modernize-make-shared,
  modernize-redundant-void-arg,
  modernize-replace-auto-ptr,
  modernize-use-auto,
  modernize-use-bool-literals,
  modernize-use-default-member-init,
  modernize-use-emplace,
  modernize-use-equals-default,
  modernize-use-equals-delete,
  modernize-use-noexcept,
  modernize-use-nullptr,
  modernize-use-override,
  modernize-use-using,
  readability-avoid-const-params-in-decls,
  readability-braces-around-statements,
  readability-const-return-type,
  readability-container-size-empty,
  readability-delete-null-pointer,
  readability-else-after-return,
  readability-implicit-bool-conversion,
  readability-inconsistent-declaration-parameter-name,
  readability-make-member-function-const,
  readability-misplaced-array-index,
  readability-non-const-parameter,
  readability-qualified-auto,
  readability-redundant-function-ptr-dereference,
  readability-redundant-smartptr-get,
  readability-redundant-string-cstr,
  readability-simplify-subscript-expr,
  readability-static-accessed-through-instance,
  readability-static-definition-in-anonymous-namespace,
  readability-string-compare,
  readability-suspicious-call-argument,
  readability-uniqueptr-delete-release,
  -bugprone-chained-comparison,
  -bugprone-easily-swappable-parameters,
  -bugprone-exception-escape,
  -bugprone-reserved-identifier,
  -bugprone-unused-raii,
  -performance-enum-size,
  -performance-inefficient-string-concatenation,

CheckOptions:
- key:             modernize-use-equals-default.IgnoreMacros
  value:           false
- key:             performance-for-range-copy.WarnOnAllAutoCopies
  value:           true
- key:             performance-inefficient-string-concatenation.StrictMode
  value:           true
- key:             performance-unnecessary-value-param.AllowedTypes
  value:           'exception_ptr$;'
- key:             readability-implicit-bool-conversion.AllowPointerConditions
  value:           true

HeaderFilterRegex: '(^|/)(include|src/headers)/.*\.(h|hpp)$'
```

举个例子，`f(double x, double y)` 的两个参数写反，编译器照样收。上面的配置关掉了 `bugprone-easily-swappable-parameters`。如果两个数一个表示角度，一个表示时间，可以给它们定义不同的类型，让传错参数在编译时就暴露出来。

老工程可以先在刚改过的文件上试一轮。看几条真实报告，挑出对项目有用的规则，再决定哪些检查值得放进持续集成。

### clang-format

同一行代码，在编辑器里保存时换行了，提交检查时却要求合回去，先核对两边读取的 `.clang-format` 路径和 LLVM 版本。上面的 clang-tidy 配置用 `FormatStyle: file`，需要格式化修复结果时也会去读样式文件。

```yaml
# 基于 Google C/C++ Code Style
Language: Cpp
BasedOnStyle: Google
AccessModifierOffset: -1
AlignAfterOpenBracket: Align
AlignConsecutiveAssignments: None
AlignOperands: Align
AllowShortBlocksOnASingleLine: Empty
AllowShortCaseLabelsOnASingleLine: false
AllowShortFunctionsOnASingleLine: Inline
# 控制短 if 能否放在一行。花括号由 clang-tidy 单独检查
AllowShortIfStatementsOnASingleLine: Never
AllowShortLambdasOnASingleLine: Inline
AllowShortLoopsOnASingleLine: false
AlwaysBreakTemplateDeclarations: Yes
BreakBeforeBraces: Custom
BraceWrapping:
  AfterCaseLabel: false
  AfterClass: false
  AfterControlStatement: Never
  AfterEnum: false
  AfterFunction: false
  AfterNamespace: false
  AfterStruct: false
  BeforeCatch: false
  BeforeElse: false
  IndentBraces: false
  SplitEmptyFunction: false
  SplitEmptyNamespace: false
BreakConstructorInitializers: BeforeColon
ColumnLimit: 120
ContinuationIndentWidth: 4
DerivePointerAlignment: false
EmptyLineBeforeAccessModifier: LogicalBlock
FixNamespaceComments: true
IndentCaseLabels: true
IndentWidth: 4
MaxEmptyLinesToKeep: 1
NamespaceIndentation: None
PointerAlignment: Left
ReflowComments: false
SpaceAfterCStyleCast: false
SpaceBeforeCpp11BracedList: false
SpaceBeforeParens: ControlStatements
SpacesBeforeTrailingComments: 2
SpacesInAngles: false
Standard: c++17
TabWidth: 4
UseTab: Never
```

- `ColumnLimit: 120` 给 Eigen 的矩阵表达式留了较长的一行。可以挑一段项目里的实际代码试排。
- `Standard` 跟随项目使用的语法版本。短 `if` 是否能放在同一行由 [clang-format](https://clang.llvm.org/docs/ClangFormatStyleOptions.html) 控制，需要检查是否写了花括号时，启用 clang-tidy 的 [readability-braces-around-statements](https://clang.llvm.org/extra/clang-tidy/checks/readability/braces-around-statements.html)。
- 表格化的常量数组、手写矩阵等确实依赖人工对齐时，用 `// clang-format off` 和 `// clang-format on` 框住最小范围。

把 `.clang-format` 放在项目根目录，让编辑器和 CI 选择同一个 LLVM 版本。VS Code 可使用 clangd 或 C/C++ 扩展，按「格式化文档」命令检查实际采用的格式化器。CI 可用 `clang-format --dry-run --Werror simple_lib.cpp simple_example.cpp` 检查格式且不写回文件。

### Lizard

[Lizard](https://github.com/terryyin/lizard) 能列出函数长度和圈复杂度（CCN）。如果源码在 `src/` 里，可以先找分支比较多的函数。

```bash
lizard -l cpp -C 15 src/        # 项目源码位于 src/ 时，将 CCN 告警阈值设为 15
```

圈复杂度可以帮助定位分支集中的函数。先看调用最多、最近改动过的部分，确认每条错误路径都有测试，再决定要不要拆函数。上面的 15 是示例告警线，旧项目可以先统计分布，再商定新增代码是否采用 20 等其他阈值。

回到最初那个漏写的零。即使格式检查、静态分析、编译都顺利通过，也没有哪一步知道 500 Hz 应该对应 2 ms。知道这个约定的是 `simple_example.cpp` 里的那条判断。

把它放进持续集成后，可以在本地再故意少写一次零，跑一遍同样的命令。能看到 `period_check` 失败，改回去又通过，才知道这条检查真的在工作。还想检查提交前容易漏掉的细节，可以对照[代码规范里的十条自检](/posts/cpp-python-code-style/#提交前的-10-条速查)。

<div hidden data-study>
<!-- 前置：能在终端运行命令，知道头文件、源文件和链接库的区别。 -->
<!-- 路线：cpp-build-packages / cpp-python-code-style / cordis-cpp / 控制周期预算 -->
<!-- 摘要@构建工具：改一次算式，再改一次头文件路径，分清测试失败和编译失败。 -->
<!-- 摘要@调试与分析：区分崩溃现场、内存问题和性能瓶颈，再选调试器或采样工具。 -->
<!-- 摘要@依赖管理：通过工具链文件引入依赖，把构建环境也纳入复现条件。 -->
<!-- 摘要@代码质量：静态检查处理代码问题，格式工具统一排版，复杂度提示值得复查的函数。 -->
<!-- 讲解@cmake_minimum_required：1=声明最低版本并指定兼容的策略版本上限。；3-5=命名工程、标记版本并只开启 C++。；7=导入 CTest 提供的测试选项。；9=把实现文件编成静态库目标。；10=公开 C++17 需求，让依赖这个目标的使用者也获得编译要求。；11-13=分开指定构建目录和安装目录使用的头文件路径。；14-18=根据编译器选择警告参数，PRIVATE 限制它只作用于当前库。；20=把示例的入口文件编成可执行目标。；21=把示例链接到刚才声明的库。；23-25=开启测试时把示例注册为 period_check，CTest 可按名称运行。 -->
<!-- 对比@cmake_minimum_required：cxx_std_17⇒cxx_std_20 -->
</div>
