---
title: C++ 工程工具链：构建、调试、依赖与代码质量
slug: cpp-toolchain
date: 2025-09-08
updated: 2026-12-13
tags: [工具, C++, 系统工程]
summary: 从最小 CMake 工程开始，按问题选调试工具、管理依赖，再配好 clang-tidy 和 clang-format。
cover: assets/bg/paper.webp
featured: false
draft: false
archived: false
---

在电脑上能编译，换到机器人的 ARM 板子就找不到库。好不容易跑起来，问题又只偶尔出现一次。机器人项目常常要同时处理 DDS、Eigen、OpenCV 和厂商 SDK，工具链直接决定「改一行代码到看见结果」要多久。

刚建仓库可以从 [最小 CMake 工程](#cmake) 和 [依赖管理](#依赖管理) 开始。遇到崩溃、性能或并发问题，直接查 [调试工具对照表](#调试与分析)。准备提交代码时，可以把 [静态检查与格式配置](#代码质量) 和 [十条自检](/posts/cpp-python-code-style/#提交前的-10-条速查) 放在一起用。正文包含完整配置示例。想先跑通构建和测试，可以下载课件里的 [clamp 练习工程（ZIP）](/assets/docs/cpp-build-packages/starter.zip)。

## 构建工具

### CMake

下面用一个小实验说明构建工具的分工。CMake 读取目标、依赖和编译要求，生成 Makefile、Ninja 文件或 IDE 工程。执行 `cmake --build` 时，它再调用对应的后端。这里让一个小程序链接一个库，并用一次单元测试确认结果。

在一个空目录根部写入 `CMakeLists.txt`，源文件与目录名要和下文一致。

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

再放入三个文件。`include/simple_lib.hpp` 声明接口，约定这个例子只接受正频率。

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

`simple_example.cpp` 同时是冒烟测试。500 Hz 应当对应 2 ms，结果不符就返回非零状态。

```cpp
#include <iostream>

#include "simple_lib.hpp"

int main() {
    const double ms = periodMs(500.0);
    std::cout << ms << " ms\n";
    return ms == 2.0 ? 0 : 1;
}
```

在项目根目录用 Bash 运行下面三条命令。这里选用 Ninja 单配置生成器。用 Makefile 时去掉 `-G Ninja`，并在新的构建目录里重新配置。

```bash
cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Debug -DCMAKE_EXPORT_COMPILE_COMMANDS=ON
cmake --build build --parallel
(cd build && ctest --output-on-failure)
```

**试一次可逆的改动。** 把 `target_include_directories` 里的 `PUBLIC` 改为 `PRIVATE` 再构建。库自己还能找到头文件，编译 `simple_example.cpp` 却会报找不到 `simple_lib.hpp`。恢复 `PUBLIC` 后再跑一次测试。这个错误发生在编译阶段，调整链接器的库搜索路径不会解决它。

| [使用要求的可见性](https://cmake.org/cmake/help/latest/command/target_include_directories.html) | 编译本目标时使用 | 传递给下游目标 |
| --- | --- | --- |
| PRIVATE | 是 | 否 |
| PUBLIC | 是 | 是 |
| INTERFACE | 否 | 是 |

这张表适用于头文件搜索路径等编译要求。对于静态库，下游最终链接时可能仍需它的私有依赖。排查缺符号时应另外查看 [链接接口](https://cmake.org/cmake/help/latest/command/target_link_libraries.html) 和实际链接命令。

工程里还有三个容易绕路的地方。

- 只给自己的库加警告选项，避免全局 `CMAKE_CXX_FLAGS` 改变第三方工程的默认行为。
- 显式列出源文件，评审时能看出哪一个目标多了文件。普通 `file(GLOB ...)` 不会因为新增源文件就触发配置更新。即使用了 `CONFIGURE_DEPENDS`，也要考虑[生成器支持和额外检查成本](https://cmake.org/cmake/help/latest/command/file.html#glob)。
- 区分找包和下载。`find_package` 通常查找已安装的配置或查找模块，`FetchContent` 可以在配置时获取源码。依赖服务器不稳定时，给后者准备镜像或本地缓存。

推荐上手路径：[CMake 官方 Tutorial](https://cmake.org/cmake/help/latest/guide/tutorial/index.html)，
配合 [Modern CMake](https://cliutils.gitlab.io/modern-cmake/)（比官方教程更贴近工程实际）。

> 用 AI 起草构建文件时，建议把上面的下游测试也交给它。能否在空目录重建、下游能否只靠链接目标拿到头文件，是两件可以马上验证的事。

### Xmake

[Xmake](https://xmake.io/zh/) 用 Lua 描述构建，语法比 CMake 短得多，
自带包管理（`add_requires("eigen")` 直接拉依赖，不用手写 `FindXXX.cmake`）。
中小型项目、或者不想折腾 `find_package` 的场合很省事。

代价是生态：公司/学校已有的 CMake 工程不会为你重写，
第三方库提供的 `Config.cmake` 它还得兼容，于是往往变成两套构建并存。
**新项目可以选它，接入既有工程不建议。**

### Meson + Ninja

[Meson](https://mesonbuild.com/Syntax.html) 用自己的构建描述语言，写法接近 Python。默认由 [Ninja](https://ninja-build.org/) 执行，也能[选择其他生成后端](https://mesonbuild.com/Running-Meson.html)。比较两种方案时，把首次配置、全量构建和只改一个源文件的增量构建分开计时。

短板同样是生态位：以 CMake 为主的机器人库（DDS 实现、厂商 SDK）
基本都是 CMake 工程，混用时得靠 `cmake` 子项目包装。

> **怎么选**：和周边代码保持一致 > 个人偏好。一个仓库里混两套构建系统，
> 让新人踩的坑比省下的时间多得多。

## 调试与分析

这一组工具经常被混着叫「调试器」，但它们回答的是完全不同的问题：

| 工具 | 回答什么问题 | 典型用途 |
|---|---|---|
| gdb / lldb | 这一时刻，程序的变量和调用栈是什么 | 崩溃现场、逻辑不符预期 |
| rr | 刚才这段执行过程里到底发生了什么 | 难以复现的竞态、只在 CI 挂的 bug |
| ASan | 有没有越界、use-after-free、内存泄漏 | 开发期常开 |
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

限制是它依赖 `perf_event_open`，容器里常被禁；部分内核需要调 `perf_event_paranoid`。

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

[Conan](https://conan.io/) 是独立的包管理器，不绑定构建系统，
支持预编译包下载、多配置（Debug/Release、不同编译器）、交叉编译的 profile 体系更完整。

代价是每个包要维护一份 recipe，遇到没人打包的库得自己写。
**库多且杂、要交叉编译到 ARM 时选 Conan；纯 CMake 工程选 vcpkg 更省事。**

> 如果部署依赖来自系统仓库，记录发行版、镜像、包版本和目标架构。混用多种来源时，在 CMake 配置日志里确认实际加载的库路径，尤其要留意开发机上的同名库。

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

两点经验：

- **先看交换参数的后果。** 示例中关闭了 `bugprone-easily-swappable-parameters`。它会为
  `f(double x, double y)` 这种签名报警，如果两个参数分别表示角度和时间，用不同的量纲类型比单纯关闭诊断更有用。
- **老工程不要一次性全开**。先只对改动的文件跑（`git diff` 出文件列表传给它），
  否则第一天的报告有上万条，没人会看第二眼。

### clang-format

格式化。和 clang-tidy 共用 `.clang-format` / `FormatStyle: file`，
所以 IDE 里保存自动格式化、CI 里检查格式，用的是同一份规则。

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

- `ColumnLimit: 120` 而不是 Google 默认的 80：现代屏幕放得下，模板与
  `Eigen` 表达式在 80 列下会被折得没法读。
- `Standard` 跟随项目使用的语法版本。短 `if` 是否能放在同一行由 [clang-format](https://clang.llvm.org/docs/ClangFormatStyleOptions.html) 控制，需要检查是否写了花括号时，启用 clang-tidy 的 [readability-braces-around-statements](https://clang.llvm.org/extra/clang-tidy/checks/readability/braces-around-statements.html)。
- 表格化的常量数组、手写矩阵等确实依赖人工对齐时，用 `// clang-format off` 和 `// clang-format on` 框住最小范围。

把 `.clang-format` 放在项目根目录，让编辑器和 CI 选择同一个 LLVM 版本。VS Code 可使用 clangd 或 C/C++ 扩展，按「格式化文档」命令检查实际采用的格式化器。CI 可用 `clang-format --dry-run --Werror simple_lib.cpp simple_example.cpp` 检查格式且不写回文件。

### Lizard

[Lizard](https://github.com/terryyin/lizard) 算圈复杂度（CCN）与函数长度，
用来找「该拆但一直没拆」的函数：

```bash
lizard -l cpp -C 15 src/        # 项目源码位于 src/ 时，将 CCN 告警阈值设为 15
```

圈复杂度可以帮助定位分支集中的函数。先看调用最多、最近改动过的部分，确认每条错误路径都有测试，再决定要不要拆函数。上面的 15 是示例告警线，旧项目可以先统计分布，再商定新增代码是否采用 20 等其他阈值。

---

::: tip 工具目标
到这里这套工具链就闭环了：**CMake 描述、Ninja 执行、vcpkg/Conan 供依赖、
gdb/rr 查崩溃、sanitizer 查内存与并发、perf 查性能、clang-tidy/clang-format
加 lizard 守质量**。
:::
::: warn 切记
接入 CI 后，用一次故意改错的本地试验核对检查是否真的生效。把换算里的 `1000.0` 临时改成 `100.0`，构建应当成功，`period_check` 应当失败。改回原值后重新运行，确认测试恢复通过。
:::

<div hidden data-study>
<!-- 前置：能在终端运行命令，知道头文件、源文件和链接库的区别。 -->
<!-- 路线：cpp-build-packages / cpp-python-code-style / cordis-cpp / 控制周期预算 -->
<!-- 摘要@构建工具：用最小工程走完 CMake 配置、编译、链接和 CTest 验证。 -->
<!-- 摘要@调试与分析：区分崩溃现场、内存问题和性能瓶颈，再选调试器或采样工具。 -->
<!-- 摘要@依赖管理：通过工具链文件引入依赖，把构建环境也纳入复现条件。 -->
<!-- 摘要@代码质量：静态检查处理代码问题，格式工具统一排版，复杂度提示值得复查的函数。 -->
<!-- 讲解@cmake_minimum_required：1=声明最低版本并指定兼容的策略版本上限。；3-5=命名工程、标记版本并只开启 C++。；7=导入 CTest 提供的测试选项。；9=把实现文件编成静态库目标。；10=公开 C++17 需求，让依赖这个目标的使用者也获得编译要求。；11-13=分开指定构建目录和安装目录使用的头文件路径。；14-18=根据编译器选择警告参数，PRIVATE 限制它只作用于当前库。；20=把示例的入口文件编成可执行目标。；21=把示例链接到刚才声明的库。；23-25=开启测试时把示例注册为 period_check，CTest 可按名称运行。 -->
<!-- 对比@cmake_minimum_required：cxx_std_17⇒cxx_std_20 -->
</div>
