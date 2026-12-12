---
title: 从 C 到 C++，让类型说明资源归谁
slug: c-to-cpp
tags: [C, C++, RAII, 编程范式, 视觉组教程]
summary: 用两种语言读取同一文件的首字节，区分空文件、读取失败与正常数据。再练习借用、移动和按值返回。
featured: false
draft: false
archived: false
order: 1
collection: cpp
---

# 从 C 语言到 C++


--

读取一个文件的第一个字节。若文件为空、打开失败，或者成功读到字节 `0`，调用方该怎样区分这三种结果？谁来关闭文件？


--

前两个例子在常见的 8 位字节平台上完成同一个任务。先读 C17，再看 C++17 如何把文件的使用范围和关闭时机放在一起。

--

![我先 return 了，关文件的事交给析构函数。](assets/docs/memes/dev-return.webp "程序员拎包下班")

----
## 从资源清理开始


--

```c
#include <stdio.h>
/* 成功返回 1，空文件返回 0，失败返回 -1 */
int read_first(const char *path, unsigned char *out) {
    FILE *file = fopen(path, "rb");
    if (!file) return -1;
    int value = fgetc(file);
    int failed = ferror(file);
    if (fclose(file) == EOF) failed = 1;
    if (failed) return -1;
    if (value == EOF) return 0;
    *out = (unsigned char)value;
    return 1;
}
```


--

调用者传入有效路径和可写的 `out`，仅返回 1 时读取结果。用 `int` 接收 `fgetc` 的返回值，可以先区分 `EOF`，再把有效字节转为 `unsigned char`。这里也检查了关闭文件是否成功。

----
## RAII：对象负责资源生命周期


--

<!--fig:cpp-raii-->


--

```cpp
#include <fstream>
#include <optional>
#include <stdexcept>
#include <string>
std::optional<unsigned char> read_first(const std::string& path) {
    std::ifstream file(path, std::ios::binary);
    if (!file) throw std::runtime_error("open failed");
    char c;
    if (file.get(c)) return static_cast<unsigned char>(c);
    if (file.eof() && !file.bad()) return std::nullopt;
    throw std::runtime_error("read failed");
}
```


--

普通返回和异常展开时，局部流对象析构并关闭文件。这里依靠析构完成清理，不报告关闭时的错误。若调用者必须知道写入或关闭结果，应显式检查。

----
## 同一份输入，比较两种接口

| 输入 | C 的状态码和输出参数 | C++ 的返回值或异常 |
|---|---|---|
| 首字节为零 | 1，`*out` 为 0 | 有值，所含字节为 0 |
| 空文件 | 0，不写 `*out` | `std::nullopt` |
| 路径不存在 | −1，不写 `*out` | 抛出异常 |

--

```cpp
const auto value = read_first("sample.bin");
if (value.has_value()) {
    // 此处可以用 *value，字节为 0 也会进入这个分支。
}
```

--

`value.has_value()` 检查有没有数据，`*value == 0` 检查数据的内容。需要先确认前者，再判断后者。

----
## 参数类型表达不同责任


--

| 参数 | 常见含义 | 仍需注意 |
|---|---|---|
| `T value` | 持有独立参数对象 | 可能拷贝或移动 |
| `T& value` | 借用可修改对象 | 引用也可能悬垂 |
| `const T& value` | 通过该引用只读 | 不能保证其他别名不会修改 |
| `T* value` | 借用地址，可能为空 | 说明长度、生命周期与可空性 |


--

例如 `void inspect(const Sensor& sensor)` 适合在调用期间读取数据。若要在函数返回后继续使用，先约定谁持有对象以及它要活多久。

--

![借你一把钥匙，没说把房子过户给你。](assets/docs/memes/cat-key.webp "三花猫举着钥匙和锁")

----
## 优先让容器管理存储


--

```cpp
#include <algorithm>
#include <vector>
int main() {
    std::vector<int> values{5, 2, 9, 1};
    std::sort(values.begin(), values.end());
    return values == std::vector<int>{1, 2, 5, 9} ? 0 : 1;
}
```


--

`std::sort` 要求随机访问迭代器；`std::list` 使用自身的 `sort`。
当 `vector` 重新分配存储时，原有指针、引用和迭代器都会失效。需要再次访问时，先确认元素还在，再从容器重新取得它。

----
## 模板代替有副作用的宏


--

```cpp
template<class T>
T max_value(T a, T b) {
    return a > b ? a : b;
}
```


--

这个按值示例适用于可复制且可比较的小类型，不返回临时对象的引用。


--

若宏定义为 `#define MAX(a,b) ((a) > (b) ? (a) : (b))`，初值 `i = 2, j = 1` 时，`MAX(i++, j++)` 先把 i、j 增为 3、2，再执行一次 `i++`。最终 i 变为 4，表达式返回 3。

--

换回相同初值，`max_value(i++, j++)` 对每个参数只求值一次，返回 2，最终 i 和 j 分别为 3 和 2。

----
## 所有权优先保持简单


--

```cpp
#include <memory>
#include <utility>
struct Sensor { int id; };
int main() {
    auto sensor = std::make_unique<Sensor>(Sensor{7});
    auto owner = std::move(sensor);
    return !sensor && owner->id == 7 ? 0 : 1;
}
```


--

优先直接持有值；确需动态生命周期时，用 `unique_ptr` 表达独占。
只有需要共享所有权时才使用 `shared_ptr`；`weak_ptr` 可观察而不增加强引用计数。
智能指针的大小和成本受删除器等因素影响，不能统称“零开销”。

----
## std::move 与资源转移发生在何时


--

回到上一页，`std::move(sensor)` 允许编译器选择接受右值的重载。真正转移所有权的是 `owner` 的移动构造。


--

- 类型没有合适的移动操作时，可能发生复制。

--

- `const` 对象经 `std::move` 后仍带 const，常常不能调用普通移动构造。

--

- 移动后的标准库对象通常有效但值未指定，除非具体接口承诺更多。

--

- 移动后的 `unique_ptr` 明确为空，因此上一页可以检查它。

--

![std::move 只盖了个「可搬」章，搬家还得看移动构造。](assets/docs/memes/dev-move.webp "程序员给一摞文件盖章")

----
## constexpr 与泛型的边界


--

```cpp
constexpr int square(int x) { return x * x; }
static_assert(square(4) == 16);
```


--

`constexpr` 函数满足条件时可用于常量求值，也可以在运行时调用。
模板实例化可以避免某些运行时分派，但编译时间、代码体积和算法成本依然存在。


--

先掌握 RAII、`const`、容器与标准算法，再为确实存在的变化引入模板或接口继承。

----
## 练习与答案


--

假设 `maximum` 返回两个参数中较大的那个的常量引用。下面两种接收方式，哪一种能在下一行继续使用？

```cpp
int copy = maximum(2, 3);
const int& alias = maximum(2, 3);
```


--

`copy` 在临时对象销毁前已复制数值 3。`alias` 引用的临时对象在声明语句结束时销毁，下一行不能再读取它。对于这种小值，按值返回即可。


--

完整示例各自有一个 `main`，请分别保存和编译。用 `c++ -std=c++17 -Wall -Wextra example.cpp -o example` 构建，用 `./example` 运行，退出状态 0 表示检查通过。


--

延伸阅读见 [C++ 核心准则：资源管理](https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#S-resource)、[C++ 工作草案：move](https://eel.is/c++draft/forward)。
