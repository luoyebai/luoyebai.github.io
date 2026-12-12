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

输入 12，上限 10，结果却还是 12。**谁能抓住这个错误？**

让应用和测试链接同一个库，再故意改错实现。


--

- 准备 C++17 编译器和 CMake 3.20 或更高版本。
- 下载后可离线练习，最后的 fmt 扩展另需依赖。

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

- 包管理器准备依赖，CMake 生成构建规则。
- 真正把源文件编成目标文件的是**编译器**。
- 下载成功后，还要核对架构、ABI 和编译选项。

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

**先看懂 `clamp_value` 的约定。**

- 上下界有序时，把整数限制在闭区间内。
- 上下界反转时，抛出 `std::invalid_argument`。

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

- `lesson_demo` 和 `lesson_tests` 都链接 `lesson`。
- **`PUBLIC`** 让两者继承 `include` 路径和 C++17 要求。
- 两边都能直接写 `#include "lesson/clamp.hpp"`。

----
## 配置、构建、测试


--

```bash
cmake -S . -B build -DCMAKE_BUILD_TYPE=Debug
cmake --build build --config Debug
ctest --test-dir build -C Debug --output-on-failure
```


--

**配置选在哪一步？**

- Ninja 或 Make 单配置构建，配置时指定 `CMAKE_BUILD_TYPE`。
- Visual Studio 多配置构建，构建与测试时再选 Debug。


--

- 单配置运行 `./build/lesson_demo`。
- Visual Studio 通常运行 `build\Debug\lesson_demo.exe`。

**验收**　程序输出 `10`，`clamp_contract` 测试通过。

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

- 只在实现文件中使用，通常选 `PRIVATE`。
- 公开头文件也用到依赖的类型，使用方也得拿到相应配置。

**注意静态库的最终链接。** 即使标了 `PRIVATE`，最终程序也可能需要链接该依赖。

----
## 让测试在 Release 中也有效


--

定义 `NDEBUG` 后，`assert` 会失效。示例用**非零退出码**报告失败。


--

- 常规输入测区间内、低于下界和高于上界。
- 特殊区间测两端相等和上下界反转。


--

1. 把 `src/clamp.cpp` 的 `return high;` 改成 `return value;`。
2. 重新构建，运行 CTest。
3. 预期仅 `above range` 和 `maximum int` 失败。

--

恢复原实现后，**先构建，再测试**。只跑 `ctest` 会重测旧程序。

--

![测试全绿！原来 NDEBUG 给 assert 放了假。](assets/docs/memes/bot-green.webp "冒烟的机器人高举绿色对勾")

----
## 让应用找到并使用 fmt


--

可选练习。在 `CMakeLists.txt` 定义 `lesson_demo` 后加上这两行。


--

```cmake
find_package(fmt CONFIG REQUIRED)
target_link_libraries(lesson_demo PRIVATE fmt::fmt)
```


--

- 在 `src/main.cpp` 保留 `lesson/clamp.hpp`，换掉输出部分。
- 先按后两页任选一种方式准备 fmt，再构建。

--

```cpp
#include <fmt/format.h>
int main() {
    fmt::print("value = {}\n", clamp_value(12, 0, 10));
}
```

--

**预期输出 `value = 10`。** 配置找不到 fmt 时，检查工具链和包搜索路径。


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

- 沿用上一页的 `find_package` 查找 fmt。
- **只写包名锁不住版本。**
- 团队还要记录 baseline、registry 和目标 triplet。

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

- **首次**创建默认配置才运行 `conan profile detect`。
- 沿用配置时，核对架构、编译器和运行库。
- 示例版本先查远端配方。团队项目保存锁文件和配置。

----
## 构建缓存不是源代码


--

换编译器、工具链或 ABI 时，**新建构建目录**，避开旧缓存。


--

要让同事复现这次构建，请一起记录以下信息。


--

- 编译器与标准库版本、目标架构。

--

- 包版本、baseline / lockfile、工具链配置。

--

- Debug / Release、静态或动态链接等选项。

--

- 同一套配置下的测试结果。


--

交叉编译时要分清构建机与目标机。目标程序未必能在构建机上运行。

--

![我换了编译器，CMake 还惦记着前任。](assets/docs/memes/cat-cables.webp "三花猫藏起一团旧线缆")

----
## 练习与参考


--

给库增加 `is_in_range(value, low, high)`。**怎样复用已有检查？**

- 两个端点都算在区间内。
- 上下界反转时，沿用原来的异常约定。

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
