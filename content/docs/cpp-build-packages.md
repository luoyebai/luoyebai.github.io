---
title: C++ 的构建与包管理
slug: cpp-build-packages
tags: [C++, CMake, CTest, 包管理, 视觉组教程]
summary: 从一个整数限幅函数出发，搭起 CMake 库、应用和 CTest 测试。故意改错一行验证测试，再用 vcpkg 或 Conan 给应用接入 fmt。
featured: false
draft: false
archived: false
order: 6
collection: windows-to-linux
---

# C++ 的构建与包管理


--

一个函数负责把输入限制在区间内。上限明明是 10，传入 12 却还是得到 12。**谁能抓住这个错误？**

让应用和测试链接同一个库，再故意改错函数，看看会发生什么。


--

使用 C++17 编译器和 CMake 3.20 或更高版本。下载后，除 fmt 扩展外均可离线练习。

--

![改坏库里的函数，应用和测试会一起发现吗？](assets/docs/brand/cmake.svg "CMake 标志")

----
## 三个阶段分别负责什么


--

```text
配置 configure → 检查环境、建立目标与依赖
生成 generate  → 输出 Ninja / Make / IDE 构建文件
构建 build     → 编译、归档、链接
```


--

包管理器准备依赖，CMake 生成构建规则。把源码变成目标文件的工作由**编译器**完成。

包能下载下来，还得看它的架构、ABI 和编译选项是否与项目兼容。

----
## 获取完整示例


--

下载 [工程 ZIP](/assets/docs/cpp-build-packages/starter.zip) 并解压。进入含 `CMakeLists.txt` 的工程根目录。


--

```text
CMakeLists.txt
include/lesson/clamp.hpp
src/clamp.cpp
src/main.cpp
tests/test_clamp.cpp
```


--

先看库里唯一的函数 **`clamp_value`**。

它把整数限制在闭区间内。如果把上下界写反了，函数就会抛出 `std::invalid_argument`。

----
## 把依赖挂到目标上


--

```cmake
cmake_minimum_required(VERSION 3.20)
project(lesson LANGUAGES CXX)
add_library(lesson src/clamp.cpp)
target_include_directories(lesson PUBLIC include)
target_compile_features(lesson PUBLIC cxx_std_17)
add_executable(lesson_demo src/main.cpp)
target_link_libraries(lesson_demo PRIVATE lesson)
include(CTest)
if(BUILD_TESTING)
  add_executable(lesson_tests tests/test_clamp.cpp)
  target_link_libraries(lesson_tests PRIVATE lesson)
  add_test(NAME clamp_contract COMMAND lesson_tests)
endif()
```


--

`lesson_demo` 和 `lesson_tests` 都链接了 `lesson`。通过 **`PUBLIC`**，它们也继承了头文件路径和 C++17 要求。

因此，应用和测试都可以直接写 `#include "lesson/clamp.hpp"`。

----
## 配置、构建、测试


--

```bash
cmake -S . -B build -DCMAKE_BUILD_TYPE=Debug
cmake --build build --config Debug
ctest --test-dir build -C Debug --output-on-failure
```


--

**什么时候选 Debug？** 这取决于 CMake 使用的生成器。

- Ninja 或 Make 单配置构建，配置时指定 `CMAKE_BUILD_TYPE`。
- Visual Studio 多配置构建，构建与测试时再选 Debug。


--

单配置构建完成后，运行 `./build/lesson_demo`。用 Visual Studio 时，可执行文件通常在 `build\Debug\lesson_demo.exe`。

如果程序输出 **`10`**，而且 `clamp_contract` 通过，就可以继续了。

----
## 一个目标没找到，从哪一步查？

--

| 看到的现象 | 先检查 | 验证办法 |
|---|---|---|
| 源目录缺少 CMakeLists.txt | 当前目录 | 从解压后的工程根目录执行 `cmake -S . -B build` |
| 找不到 clamp.hpp | 头文件搜索路径 | `cmake --build build --verbose` 查看编译命令 |
| 找不到 clamp_value 的定义 | 库实现与链接关系 | 核对 `src/clamp.cpp` 与 `target_link_libraries` |
| CTest 未发现测试 | 测试开关与目录 | `ctest --test-dir build -C Debug -N` 列出登记的测试 |

--

缓存里关掉了测试？先运行 `cmake -S . -B build -DBUILD_TESTING=ON`。

**重新构建后再运行 CTest。**

----
## PRIVATE、PUBLIC、INTERFACE


--

| 关键字 | 当前目标使用 | 消费者继承 |
|---|---|---|
| PRIVATE | 是 | 否 |
| PUBLIC | 是 | 是 |
| INTERFACE | 否 | 是 |


--

只有实现文件用到某个库时，通常选 `PRIVATE`。如果公开头文件也用到了它的类型，调用方就需要相应的配置。

**静态库还要考虑最终链接。** 即使依赖标为 `PRIVATE`，最终程序仍可能需要链接它。

----
## 把上限改坏，哪条测试会报错？

--

打开 `src/clamp.cpp`，把 `return high;` 改成 `return value;`，重新构建，再跑 CTest。

--

先看前三次调用，范围都是 **0 到 10**。输入 5 得到 5，输入 −1 得到 0。第三次输入 12，本该得到 10，结果还是 12。

![前三项里，只有上界检查失败](assets/docs/lessons/bocchi-tests.webp "波奇检查测试清单，前两行打勾，第三行打叉")

--

完整测试有**三项失败**。`above range` 和 `maximum int` 都超过了上限。`single value range` 为什么也会失败？上下限都是 7，输入 99 也该返回 7。

--

示例用非零退出码报告失败，定义 `NDEBUG` 后也有效。恢复 `return high;` 后先**重新构建**，再跑 `ctest`。

----
## 让应用找到并使用 fmt


--

想换一种输出格式？在 `CMakeLists.txt` 里定义 `lesson_demo` 后，加上这两行。


--

```cmake
find_package(fmt CONFIG REQUIRED)
target_link_libraries(lesson_demo PRIVATE fmt::fmt)
```


--

在 `src/main.cpp` 中保留 `lesson/clamp.hpp`，只替换输出部分。构建前，从后两页任选一种方式准备 fmt。

--

```cpp
#include <fmt/format.h>
int main() {
    fmt::print("value = {}\n", clamp_value(12, 0, 10));
}
```

--

运行后应看到 **`value = 10`**。如果配置时找不到 fmt，先检查工具链和包搜索路径。


--

通常由包管理器准备依赖，`find_package` 查找包配置。

也有项目会[把查找重定向给 FetchContent](https://cmake.org/cmake/help/latest/command/find_package.html#fetchcontent-redirection-mode)。

----
## vcpkg：用清单声明依赖


--

安装 vcpkg 并设置 `VCPKG_ROOT`。把以下清单保存为 `vcpkg.json`。


--

```json
{"name":"lesson-app","version-string":"0.1.0","dependencies":["fmt"]}
```


--

在 Bash 中使用独立的构建目录。


--

```bash
cmake -S . -B build-vcpkg \
  -DCMAKE_TOOLCHAIN_FILE="$VCPKG_ROOT/scripts/buildsystems/vcpkg.cmake"
cmake --build build-vcpkg
```


--

现在就能沿用上一页的 `find_package` 查找 fmt 了。

**只写包名锁不住版本。** 要复现构建，团队还需记录 baseline、registry 和目标 triplet。

----
## Conan 2：显式安装与工具链


--

使用 Conan 2 时，在 `conanfile.txt` 声明依赖与生成器。


--

```ini
[requires]
fmt/11.0.2
[generators]
CMakeDeps
CMakeToolchain
```


--

```bash
conan profile detect
conan install . --output-folder=build-conan --build=missing -s build_type=Release
cmake -S . -B build-conan -DCMAKE_TOOLCHAIN_FILE=conan_toolchain.cmake -DCMAKE_BUILD_TYPE=Release
cmake --build build-conan --config Release
```


--

只有**首次创建默认配置**才需要运行 `conan profile detect`。已有配置先核对架构、编译器和运行库。

示例中的版本请对照远端配方确认。团队项目还要保存锁文件和配置。

----
## 换了编译器，为什么还在用原来的？

--

第一次配置时，CMake 会把编译器路径记在构建目录的 `CMakeCache.txt` 里。保留原来的 GCC 构建，给 Clang 单开一个目录。

--

```bash
cmake -S . -B build-clang -DCMAKE_CXX_COMPILER=clang++
cmake --build build-clang
ctest --test-dir build-clang --output-on-failure
```

--

在 Linux 上装好 Clang，试试这三条命令。第一步就能从配置输出里核对编译器和版本。

--

想让同事复现结果，还要记下目标架构、标准库、依赖版本或锁文件、工具链和构建选项。

--

交叉编译时，目标程序未必能在构建机上运行。测试报告里也要标明用的是哪台机器。

----
## 练习与参考


--

给库增加 `is_in_range(value, low, high)`。**怎样复用已有检查？**

区间包含两端。上下界写反时，沿用 `clamp_value` 的异常约定。

--

在头文件的 `#endif` 前声明 `bool is_in_range(int value, int low, int high);`。

再把下面的实现放进 `src/clamp.cpp`。

--

```cpp
bool is_in_range(int value, int low, int high) {
    return clamp_value(value, low, high) == value;
}
```

--

在测试程序返回前补上检查。区间反转时，`clamp_value` 的异常会向上传递。

--

```cpp
check(is_in_range(10, 0, 10), "inclusive high");
check(!is_in_range(11, 0, 10), "outside");
try {
    (void)is_in_range(5, 10, 0);
    check(false, "reversed range did not throw");
} catch (const std::invalid_argument&) {}
```


--

换空目录，从配置重新跑到测试。若使用 fmt，记得传入对应工具链。


--

延伸阅读见 [CMake 教程](https://cmake.org/cmake/help/latest/guide/tutorial/index.html)、[vcpkg 清单模式](https://learn.microsoft.com/en-us/vcpkg/consume/manifest-mode)、[Conan 2 CMake 教程](https://docs.conan.io/2/tutorial/consuming_packages/build_simple_cmake_project.html)。
