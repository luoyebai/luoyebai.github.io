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

一个函数把 12 截到上限 10。让应用和测试链接同一个库，再试一次故意写错实现，看看谁能抓住这个错误。


--

准备 C++17 编译器和 CMake 3.20 或更高版本。下载示例后，核心练习可离线完成。最后的 fmt 扩展需要额外依赖。

--

![一个库，两位收件人。应用和测试都要签收。](assets/docs/memes/bot-parcels.webp "机器人抱着一摞包裹")

----
## 三个阶段分别负责什么


--

```text
配置 configure → 检查环境、建立目标与依赖
生成 generate  → 输出 Ninja / Make / IDE 构建文件
构建 build     → 编译、归档、链接
```


--

CMake 不替代编译器；包管理器不替代 CMake。
依赖能下载，不代表架构、ABI、编译选项与当前项目兼容。

----
## 获取完整示例


--

下载 [工程 ZIP](/assets/docs/cpp-build-packages/starter.zip)，解压后进入含 `CMakeLists.txt` 的目录。


--

```text
CMakeLists.txt
include/lesson/clamp.hpp
src/clamp.cpp
src/main.cpp
tests/test_clamp.cpp
```


--

函数 `clamp_value` 将整数限制在闭区间内；区间上下界反转时抛出 `std::invalid_argument`。
练习关注工程组织，不依赖复杂算法。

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

`lesson_demo` 和 `lesson_tests` 都依赖 `lesson`。库把 `include` 目录和 C++17 要求公开后，两个使用方都能直接写 `#include "lesson/clamp.hpp"`。

----
## 配置、构建、测试


--

```bash
cmake -S . -B build -DCMAKE_BUILD_TYPE=Debug
cmake --build build --config Debug
ctest --test-dir build -C Debug --output-on-failure
```


--

Ninja / Make 单配置生成器使用 `CMAKE_BUILD_TYPE`；Visual Studio 等多配置生成器在构建与测试时选配置。


--

单配置运行 `./build/lesson_demo`；Windows Visual Studio 通常运行 `build\Debug\lesson_demo.exe`。
预期输出 `10`，测试报告 `clamp_contract` 通过。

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

若缓存里曾关闭 `BUILD_TESTING`，可重新运行 `cmake -S . -B build -DBUILD_TESTING=ON`。重新构建后再执行 CTest。

----
## PRIVATE、PUBLIC、INTERFACE


--

| 关键字 | 当前目标使用 | 消费者继承 |
|---|---|---|
| PRIVATE | 是 | 否 |
| PUBLIC | 是 | 是 |
| INTERFACE | 否 | 是 |


--

实现文件内部需要的库通常 PRIVATE；公开头文件使用某依赖的类型时，消费者也需要对应使用要求。
静态库最终链接还有传递链接语义，不能把 PRIVATE 简化为“最终程序永远不需要该库”。

----
## 让测试在 Release 中也有效


--

下载示例通过条件判断和非零退出码报告失败，不依赖会受 `NDEBUG` 影响的 assert。


--

测试包含：范围内、低于下界、高于上界、上下界相同、反转区间。


--

暂时把 `src/clamp.cpp` 里的 `return high;` 改为 `return value;`，重新构建、运行 CTest。`above range` 和 `maximum int` 都应失败，其他检查仍应通过。

--

恢复原实现，再构建并测试。只运行 `ctest` 会重跑已有的测试程序，改过的源文件还没有编译进去。

--

![测试全绿！原来 NDEBUG 给 assert 放了假。](assets/docs/memes/bot-green.webp "冒烟的机器人高举绿色对勾")

----
## 让应用找到并使用 fmt


--

下面是可选扩展。把这两行加到 `CMakeLists.txt` 里定义 `lesson_demo` 的语句之后。


--

```cmake
find_package(fmt CONFIG REQUIRED)
target_link_libraries(lesson_demo PRIVATE fmt::fmt)
```


--

在 `src/main.cpp` 中保留 `lesson/clamp.hpp`，把输出代码换成下面的写法。构建前先选后面一种包管理方案准备 fmt。

--

```cpp
#include <fmt/format.h>
int main() {
    fmt::print("value = {}\n", clamp_value(12, 0, 10));
}
```

--

运行后应显示 `value = 10`。如果配置阶段就找不到 fmt，先核对工具链与包配置的搜索路径。


--

一般由 `find_package` 寻找包配置，包管理器负责准备依赖。CMake 也允许[把查找重定向给 FetchContent](https://cmake.org/cmake/help/latest/command/find_package.html#fetchcontent-redirection-mode)，阅读项目配置时要分清两种情况。

----
## vcpkg：用清单声明依赖


--

已安装 vcpkg 并设置 `VCPKG_ROOT` 后，可在项目添加：


--

```json
{"name":"lesson-app","version-string":"0.1.0","dependencies":["fmt"]}
```


--

Bash 示例，使用独立构建目录：


--

```bash
cmake -S . -B build-vcpkg \
  -DCMAKE_TOOLCHAIN_FILE="$VCPKG_ROOT/scripts/buildsystems/vcpkg.cmake"
cmake --build build-vcpkg
```


--

清单保存为 `vcpkg.json`，并配合上一页的 `find_package`。
团队项目还应记录 baseline / registry 和目标 triplet；仅写包名不能锁定完整依赖状态。

----
## Conan 2：显式安装与工具链


--

替代路线：已安装 Conan 2 后，在 `conanfile.txt` 声明依赖与生成器：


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

`conan profile detect` 只在首次准备默认配置时运行。已有配置先核对架构、编译器与运行库。这里的版本用于演示，使用前要核对远端配方。团队构建还需保留锁文件与配置。

----
## 构建缓存不是源代码


--

更换编译器、工具链或 ABI 时使用新的构建目录，避免旧 cache 残留。


--

记录：


--

- 编译器与标准库版本、目标架构。

--

- 包版本、baseline / lockfile、工具链配置。

--

- Debug / Release、静态或动态链接等选项。

--

- 同一套配置下的测试结果。


--

交叉编译还要区分构建机和目标机；构建成功不代表程序可以在宿主运行。

--

![我换了编译器，CMake 还惦记着前任。](assets/docs/memes/cat-cables.webp "三花猫藏起一团旧线缆")

----
## 练习与参考


--

给库增加 `is_in_range(value, low, high)`。上下界包含在范围内，反转区间沿用库原来的异常约定。如何复用已有检查？

--

在头文件的 `#endif` 前加入 `bool is_in_range(int value, int low, int high);`，在 `src/clamp.cpp` 加入下面的定义。

--

```cpp
bool is_in_range(int value, int low, int high) {
    return clamp_value(value, low, high) == value;
}
```

--

把以下断言加在测试程序返回前。区间反转时，调用会把 `clamp_value` 的异常传给上层。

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

最后换一个空的构建目录，从配置走到测试。若保留了 fmt 扩展，别忘了一起传入所选工具链。


--

参考：[CMake 教程](https://cmake.org/cmake/help/latest/guide/tutorial/index.html)、[vcpkg 清单模式](https://learn.microsoft.com/en-us/vcpkg/consume/manifest-mode)、[Conan 2 CMake 教程](https://docs.conan.io/2/tutorial/consuming_packages/build_simple_cmake_project.html)。
