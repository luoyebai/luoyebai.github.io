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

**读到的第一个字节是 `0`，文件是空的吗？**

--

每张卡片代表一个字节。左盘空着，右盘有一张，写着 `0`。

用 C17 和 C++17 各读一次，怎么区分这两种结果和**打开失败**？

![左边空，右边有值](assets/docs/lessons/bocchi-bytes.webp "波奇指着右盘里的 0，左盘是空的")

--

下面假设一个字节有 8 位。读完再看一个问题，**谁来关文件？**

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

调用时传入有效路径和可写的 `out`。**只有返回 1，才能读取结果。**

`fgetc` 的返回值先存进 `int`，排除 `EOF` 后再转成 `unsigned char`。最后还要检查 `fclose` 是否成功。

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

文件流是局部对象。无论正常返回，还是异常引起栈展开，**析构函数都会关闭文件**。

如果业务要求确认写入或关闭成功，就要显式检查结果。仅靠析构无法得知关闭失败。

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

`value.has_value()` 回答**有没有读到字节**，`*value == 0` 才回答**这个字节是不是零**。

----
## 只读一次，传感器要交给函数吗？

--

| 传给函数的参数 | 函数拿到了什么 |
|---|---|
| `Sensor s` | 独立对象，可拷贝或移动 |
| `Sensor& s` | 借用原对象，可以修改 |
| `const Sensor& s` | 通过这个引用只能读 |
| `Sensor* s` | 地址，需约定能否为空 |

--

```cpp
struct Sensor { int reading; };
int inspect(const Sensor& s) { return s.reading; }
```

--

传感器的读数是 7。执行 `int saved = inspect(s);`，函数只借用 `s`，返回一个整数。

读数变了，**`saved` 仍然是 7**。如果留下的是引用，再读时就得保证传感器还在。

![波奇只抄走了读数 7](assets/docs/lessons/bocchi-read.webp "波奇在纸上记下数字 7，传感器仍装在机器人上")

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

`std::sort` 需要随机访问迭代器。要给 `std::list` 排序，调用它自己的 `sort()`。

`vector` 一旦重新分配存储，**原有指针、引用和迭代器都会失效**。

再次访问前，先确认元素仍在，然后从容器中重新获取它。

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

对可复制、可比较的小对象，**按值返回**能避免引用临时对象。


--

`#define MAX(a,b) ((a) > (b) ? (a) : (b))`

设 `i = 2, j = 1`。调用 `MAX(i++, j++)` 时，比较用的是 2 和 1，比较结束后 `i = 3, j = 2`。

因为左边更大，宏会**再执行一次 `i++`**。表达式返回 3，`i` 却已经变成 4。

--

换回相同初值，试试 `max_value(i++, j++)`。

函数对每个实参只求值一次，所以返回 2，最终 `i = 3, j = 2`。

----
## 所有权优先保持简单


--

```cpp
#include <memory>
#include <utility>
struct Sensor { int reading; };
int main() {
    auto sensor = std::make_unique<Sensor>(Sensor{7});
    auto owner = std::move(sensor);
    return !sensor && owner->reading == 7 ? 0 : 1;
}
```


--

**先考虑直接持有值。** 需要动态管理对象时，再看谁负责释放。

- 只有一个所有者，用 `unique_ptr`。
- 多个所有者共同管理，用 `shared_ptr`。
- 只需观察，用 `weak_ptr`，不增加强引用计数。

删除器等因素会影响智能指针的大小与开销。

----
## 哪一行交出了钥匙？

--

把上一页的 `auto owner = std::move(sensor);` 拆成两行试试。

--

```cpp
auto&& ref = std::move(sensor);  // ①
auto owner = std::move(ref);    // ②
```

--

第 ① 行只是把引用 `ref` 绑定到 `sensor` 上。传感器还归 `sensor` 管。

第 ② 行调用 `unique_ptr` 的移动构造函数。现在 **`owner` 持有传感器**，`sensor` 为空。

![只有一把钥匙，交给了机器人](assets/docs/lessons/bocchi-move.webp "波奇摊开空手，机器人接过唯一的钥匙")

--

`std::move` 只做类型转换，保留 `const`。对只读对象用它，可能发生拷贝，也可能编译失败。

----
## constexpr 与泛型的边界


--

```cpp
constexpr int square(int x) { return x * x; }
static_assert(square(4) == 16);
```


--

`static_assert` 要求常量表达式，所以编译时就能验证 `square(4)`。换成用户输入的数字，`square` 也能在运行时计算。

模板能省去部分运行时分派，代价可能是更长的编译时间和更大的程序体积。算法本身的开销依然存在。


--

先熟悉 RAII、`const`、容器和标准算法。等到确实需要适配多种类型或行为时，再考虑模板或继承。

----
## 练习与答案


--

假设 `maximum` 返回较大实参的常量引用。

执行完这两行后，**哪个变量还能安全读取？**

```cpp
int copy = maximum(2, 3);
const int& alias = maximum(2, 3);
```


--

- **`copy` 可以。** 临时对象销毁前，数值 3 已复制出来。
- `alias` 不行。分号处临时对象销毁，引用随即悬垂。

这类小值直接按值返回即可。


--

每个完整示例都有自己的 `main`，请分别编译。

用 `c++ -std=c++17 -Wall -Wextra example.cpp -o example` 编译。运行 `./example`，退出状态为 0 表示检查通过。


--

延伸阅读见 [C++ 核心准则：资源管理](https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#S-resource)、[C++ 工作草案：move](https://eel.is/c++draft/forward)。
