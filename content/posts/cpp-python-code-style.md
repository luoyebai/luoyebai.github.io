---
title: C++ / Python 代码规范
slug: cpp-python-code-style
date: 2025-10-12
updated: 2027-01-02
tags: [C++, Python, 系统工程]
summary: C++ 回调拿到的是哪一帧？NumPy 切片会不会改到原始数据？沿着一份关节日志查所有权、类型、异常和跨平台读写。
cover: assets/uploads/w5opq7-w5opq7-d521b09390.webp
featured: false
draft: false
archived: false
---

## 从这里开始

假设有一帧关节数据，里面装了 12 个角度。C++ 这边收到数据，丢给另一个线程写日志。Python 那边读日志，取出左前腿的三个数，减去零位，再画条曲线。

代码看着都挺短。现在有两个问题，日志线程真正开始写的时候，原来那块内存里还是这一帧吗？画完左前腿的曲线，原始数组里的值还在吗？

这两个问题一个和 [C++ 的异步回调](#异步任务里的-lambda-应该捕获什么) 有关，一个和 [NumPy 的切片](#数值与并发) 有关。下面是我整理项目代码时用的一份对照表。赶着提交可以先过一遍 [十条速查](#提交前的-10-条速查)，碰到具体的写法再往下翻。

| 你要查什么 | 直接进入 |
| --- | --- |
| C++ 的头文件、类、函数与资源管理 | [C++ 代码规范](#c-代码规范) |
| Python 的格式、类型、异常与工程约定 | [Python 代码规范](#python-代码规范) |
| 命名、注释与格式工具 | [命名约定](#命名约定和注释) · [格式检查](#代码格式及相关检查工具) |
| 不同系统和架构的兼容问题 | [平台注意事项](#操作系统架构-平台相关注意事项) |

### 提交前的 10 条速查

1. 新建一个空的 `.cpp`，只包含这一个头文件，能编译吗？
2. 收到一帧数据，传给下个线程的是副本、所有权，还是一块随时可能被复用的地址？
3. 参数能不能传空？传进去的对象会不会被改？从函数签名能看出来吗？
4. 收到的长度是 −1，转成无符号数后会变成多大？
5. 数字 0.1 表示米还是弧度？速度是相对机身还是相对地面？
6. Python 文件是不是统一用 4 个空格缩进？命名跟旁边的模块一致吗？
7. 写了类型标注，传进来 11 个关节或者一个 `NaN`，哪一行会拦住？
8. 文件打开到一半出错，已经拿到的句柄谁关？异常里能找到出错的文件吗？
9. 用仓库里的配置跑过格式化和静态检查了吗？
10. 开发机发出四个字节，换到目标板，读出的序号还是同一个吗？

## 概述

比如第 2 条。控制线程每毫秒更新一次数组，日志线程两毫秒后才来取，期间这块内存已经有机会被改写两次。就算指针一直有效，最后写下来的时间和数值也可能对不上。这个时候先把「日志要保存哪一帧」说清楚，再量复制 12 个数要花多长时间。

示例以 C++17、GCC 12 或 Clang 15 以上为起点。需要 C++20 的地方单独标注。在 C++17 工程中，我们也使用 [Guidelines Support Library](https://github.com/microsoft/GSL) 提供视图和约束类型。以下多数代码是围绕单条规则的片段，省略了无关声明与工程依赖。注有「错误」或 `bad` 的反例只用于评审。

读的时候把几种情况分开。回调读到了已经销毁的对象，得改代码。头文件叫 `.h` 还是 `.hpp`，跟着项目走。至于为了省一次构造，要不要在一万轮循环之间复用同一个对象，把输入规模、测试平台和耗时摆出来再定。

资料可对照 [C++ Core Guidelines](https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines)、[Google C++ Style Guide](https://google.github.io/styleguide/cppguide.html) 和 [PEP 8](https://peps.python.org/pep-0008/)。已有中文译文包括 [C++ 核心准则社区译本](https://lynnboy.github.io/CppCoreGuidelines-zh-CN/CppCoreGuidelines-zh-CN.html)、[Google C++ 风格指南](https://zh-google-styleguide.readthedocs.io/en/latest/google-cpp-styleguide/index.html) 和 [PEP 8 中文版](https://peps.pythonlang.cn/pep-0008/)。

---

## C++ 代码规范

### 头文件

#### 所有头文件应该自给自足

有这种情况，`controller.cpp` 里一直能用的头文件，换到另一个源文件，只调了一下 `#include` 的顺序，编译器就说找不到 `std::vector`。

把待测头文件放进一个空的 `.cpp`，只留这一行 `#include`，按项目的编译参数做一次语法检查。要是还报错，原先很可能是前面的头文件顺手帮它引入了依赖。本项目 C 头文件用 `.h`，C++ 用 `.hpp`。

例如，`measure.hpp` 的公开接口同时出现了 `std::vector` 和 Eigen 类型，就应在这里包含两者的声明来源。按标准库、平台库、第三方库、项目头文件的顺序分组，跳过用不到的组。

```cpp
#pragma once
#include <vector>

#include <Eigen/Core>

Eigen::VectorXd CreateEigen(const std::vector<int>& values);
```

非内联函数的定义通常放进相应的 `.cpp` 文件，让这个头文件能被多个翻译单元包含。下列防护方式任选一种。

```cpp
// 头文件防护符形式1
#ifndef XXX_HPP
#define XXX_HPP
// ...
#endif // XXX_HPP

// 头文件防护符形式2
#pragma once
```

- 本项目用 `#pragma once` 避免同一头文件在一个翻译单元中被重复包含。传统的 `#ifndef` / `#define` 写法需要给每个头文件取一个唯一的宏名。两个头文件误用同一个宏名时，后包含的文件可能被跳过。

- `#pragma once` 属于编译器扩展。需要严格遵循 ISO C++ 或兼容不支持该指令的工具链时，改用防护宏。两种写法选一种即可。

#### 前向声明

前向声明先告诉编译器某个类型或名字存在，完整定义可以在后面出现。例如声明一个接收 `B*` 的函数时，通常还不需要知道 `B` 的大小。

下面这几行里，连别的模块提供的函数和全局变量都手抄了一遍。对方改了接口，这份声明谁来同步？

```cpp
// 在 C++ 源码文件中：
class B;
void FuncInB();
extern int variable_in_b;
ABSL_DECLARE_FLAG(flag_in_b);
```

前向声明可以缩短编译时间，但也会隐藏依赖关系，增加自动分析的难度。下面的例子说明，前向声明还可能改变重载选择。

```cpp
// b.h:
struct B {};
struct D : B {};

// good_user.cc:
#include "b.h"
void f(B*);
void f(void*);
void test(D* x) {
    f(x);
}  // 调用 f(B*)
```

把 `#include "b.h"` 换成 `struct B; struct D;` 再编译。编译器现在只知道有 B 和 D 这两个类型，看不出 D 继承自 B。于是同一句 `f(x)` 走到了 `f(void*)`，连报错都没有。

这里把 `b.h` 包含进来就好。另一种情况是 PImpl，头文件只留一个指向实现类的指针，构造、销毁等需要知道完整类型的操作放到源文件里，这时用前向声明就很合适。

#### `#include` 的路径及顺序

头文件的包含路径应相对于项目配置的头文件搜索目录，避免使用 `.` 或 `..`。例如，将 `project/include` 加入搜索路径后，包含 `xxx/xxx.hpp` 即可。

需要按平台选择头文件时，把条件包含语句集中放在常规包含语句之后，尽量缩小平台差异影响的范围。

下面这份源文件先包含自己的头文件。这样它漏掉的依赖不容易被后面的 `#include` 补上。

```cpp
#include "foo/public/fooserver.h"
#include "base/port.h"  // 为了 LANG_CXX11.
#ifdef LANG_CXX11
#include <initializer_list>
#endif  // LANG_CXX11
```

通常把包含指令放在文件开头。生成工具输出的代码片段有时需要放在绑定函数内部，例如将 IDL 生成的注册语句引入指定位置。这时给片段标明上下文，并把暂停格式化限制在最小范围内。

```cpp
// 生成的 pybind11 注册语句，依赖当前作用域中的模块对象。
// clang-format off
#include "idl/xxx.pybind.ipp"
// clang-format on
```

---

### 作用域

#### 命名空间

命名空间让不同模块保留简短的局部名称，同时减少全局名字冲突。

如果两个项目在全局作用域中各定义一个同名类 `Foo`，合用时可能发生冲突。为项目划分命名空间后，`project1::Foo` 和 `project2::Foo` 就有了各自的名字。

把 `inner` 写成内联命名空间，看看外面用哪个名字也能找到它的成员。

```cpp
namespace outer {
inline namespace inner {
    void foo();
}  // namespace inner
}  // namespace outer
```

有时需要反复写出符号的完全限定名。命名空间嵌套过深会让代码变得冗长。

- 禁止使用 *using 指令* 引入命名空间的所有符号。

    ```cpp
    // 禁止: 这会污染命名空间
    using namespace foo;
    ```

- 除了明确标注为内部使用的命名空间，避免在头文件中引入命名空间别名。使用这个头文件的代码也会看到这些别名。

    ```cpp
    // 在 .cpp 中，用别名缩略常用的名称
    namespace baz = ::foo::bar::baz;
    ```

#### 局部变量

变量第一次在哪儿用，就尽量在哪儿声明并给初值。下面两个语句之间要是又插进来一个分支，`i` 可能还没赋值就被拿去用了。

```cpp
int i;
i = f();     // 不好: 初始化和声明分离.
```

合到一起就没有这个空档了。

```cpp
int i = f(); // 良好: 声明时初始化。
```

花括号能直接列出初值，但也可能改变重载选择。两个看上去很像的容器声明，元素数量并不一样。

```cpp
std::vector<int> samples{3, 2};   // 两个元素，依次为 3、2
std::vector<int> repeated(3, 2);  // 三个元素，都是 2
```

下面比较局部对象的构造次数。只有在每轮都能正确清理旧状态，并且测量确认构造开销值得优化时，才把对象移出循环。

```cpp

// 低效的实现:
for (int i = 0; i < 1000000; ++i) {
    Foo f;  // 调用 1000000 次构造函数和析构函数
    f.DoSomething(i);
}
// 复用同一个对象时，必须先确认上一轮状态可以保留或已经重置
Foo f;  // 调用 1 次构造函数和析构函数
for (int i = 0; i < 1000000; ++i) {
    f.DoSomething(i);
}
```

#### 静态变量和全局变量及 thread_local 变量

一个程序启动两个采集线程，函数里的缓冲区会有几份？

**存储期**说明存储空间持续多久，**对象生命周期**还取决于初始化与销毁。带静态存储期的变量先进行常量初始化或零初始化，必要时再执行动态初始化。跨翻译单元的动态初始化有顺序问题，避免让一个全局对象的构造过程依赖另一个文件里的全局对象。

函数里带 `static` 或 `thread_local` 的局部变量，如果需要动态初始化，会在控制流第一次经过声明时初始化。只有完成了构造的对象才需要析构，详见 [C++ 局部变量声明规则](https://eel.is/c++draft/stmt.dcl)。

下面的取舍针对长期存在的对象。项目优先使用不需要复杂析构过程的常量。

```cpp
const int KNUM = 10;  // 允许
struct X { int n; };
const X KX[] = {{1}, {2}, {3}};  // 允许
void foo() {
    static const char* const messages[] = {"hello", "world"};  // 允许
}
// 这里的元素是 int，整个数组可在编译期初始化
constexpr std::array<int, 3> KARRAY = {1, 2, 3};

// 不好: 非平凡的析构
const std::string KFOO = "foo";
// 和上面相同的原因, 即使 kBar 是引用 (该规则也适用于生命周期被延长的临时对象)
const std::string& KBAR = StrCat("a", "b", "c");
void bar() {
    // 不好: 非平凡的析构
    static std::map<int, int> data = {{1, 0}, {2, 0}, {3, 0}};
}
```

`thread_local` 让每个线程拥有独立实例。例如两个采集线程各自维护一块解析缓冲区，一个线程清空自己的缓冲区不影响另一个。若把缓冲区地址交给其他线程，读写同步和结束时机仍需单独处理。线程退出后，不能继续使用指向它的局部实例的指针。

文件内私有的状态可以放在源文件的匿名命名空间中。确实要在多个翻译单元共用一份头文件定义时，C++17 可使用 `inline` 变量。它解决定义问题，不会自动同步并发访问。

---

### 类

比如一个对象表示一组电机限位，上限和下限单独看都是合法的浮点数。假如有人把下限改得比上限还高，接下来每次用之前都要重新查一遍吗？

#### 构造函数的内部操作

构造成功后就应能使用对象。构造函数不能直接返回错误码。允许异常的工程可以抛出带上下文的异常，已经构造好的成员会负责各自的清理。把资源交给 RAII 成员，避免先拿到裸句柄、随后又在另一步骤失败。

若项目约定不用异常，可以让工厂函数返回结果和错误信息。两种方式都要让调用者知道创建是否成功，避免把半初始化的对象交给后续代码。

#### `struct`和`class` 的选择

看下面两个例子。`Pair` 里的名字改了，音量照旧就行。日期就不一样了，把 3 月 31 日的月份单独改成 4，结果是个不存在的日期。

像「年月日放在一起必须是个有效日期」这样，对象创建好以后要一直满足的条件，叫作不变式。

```cpp
struct Pair {  // 成员可以独立变化
    string name;
    int volume;
};
// 但是 class
class Date {
public:
    // 验证 {yy, mm, dd} 是否为有效日期并初始化
    Date(int yy, Month mm, char dd);
    // ...
private:
    int y;
    Month m;
    char d;
};
```

这个项目用 `struct` 装可以分别填写的数据，用 `class` 把日期的检查留在构造和修改接口里。C++ 允许两者都有成员函数和私有数据，语言层面主要的差别是默认的成员访问权限和默认的继承权限。

#### 隐式类型转换

看下面两次 `Func` 调用。要是只看到 `{42, 3.14}`，还得跳回函数声明才知道这两个数在构造什么。给构造函数加上 `explicit`，这里就要把 `Foo` 写出来。

```cpp
class Foo {
public:
    explicit Foo(int x, double y);
    // ...
};

void Func(Foo f);

// Func({42, 3.14});  // 错误，复制列表初始化不能选用 explicit 构造函数
Func(Foo{42, 3.14});  // 直接构造后再传入
```

同样的规则也影响多参数构造函数。只有当希望 `MyType m = {1, 2};` 之类的复制列表初始化成为公开接口时，才考虑允许相应的隐式构造。拷贝与移动构造函数通常保留常用写法。可对照 [转换构造函数规则](https://eel.is/c++draft/class.conv.ctor) 检查两种初始化形式。

#### 成员数据类型的选择

如果某个函数返回两个 `double`，下一行看到 `result.first`，它是脚踝的 Roll 还是 Pitch？把成员命名成 `roll_rad`、`pitch_rad`，调用点就交代清楚了。在通用算法和需要兼容原有 API 的地方，`pair` 和 `tuple` 仍然很方便。

成员要指向别处的对象时，再想想它需不需要负责释放，能不能换成另一个对象，能不能留空。只借用可以用普通指针，要求非空可以用 `gsl::not_null`。要一起管理生命周期，再选合适的智能指针。

如果只是保存一个二维点呢？

```cpp
struct Point {
    int x;
    int y;
};

void use() {
    Point original{1, 2};
    Point copy = original;
    copy.x = 3;  // 不会修改 original
}
```

如果只是存储二维点，值类型已经能表达这里的拷贝语义。若确实要处理多种运行时类型，再考虑通过基类引用或指针访问对象。继承本身并不要求在堆上创建对象，动态分配与运行时多态是两个独立的选择。

#### 继承

假设 `RobotController` 需要读 IMU。给它一个 `ImuReader` 成员，调用 `reader.read()` 就能读数据。读数是控制器用到的一项功能，没必要让控制器继承一套串口的打开、关闭和重连接口。

真机和仿真各有一份读取实现，调用方却只关心 `read()`。这时可以把共同操作放到接口里，让 `RealImuReader` 和 `SimImuReader` 各自实现。控制器持有其中一个，就能在同一处换数据来源。

#### 运算符重载

`10.0_m / 1.0_s`，光看这一句就知道结果是速度。下面给长度和时间分别定义字面量，除法的返回类型也就可以写成 `Velocity`。这样做的前提是运算的含义和读者熟悉的算式一致。

```cpp
// v = d / t，假设已定义三个量纲类型，并且 t 非零
constexpr Velocity operator/(Length d, Time t) noexcept {
    return Velocity(d.value() / t.value());
}

constexpr Length operator"" _m(long double v) {
    return Length(static_cast<double>(v));
}

constexpr Time operator"" _s(long double v) {
    return Time(static_cast<double>(v));
}

// 计算速度
auto speed = 10.0_m / 1.0_s;
```

#### 可见性和声明次序

需要维护不变式的类，把相关数据设为私有，提供能维持约束的成员函数。只用于传递独立字段的数据结构可以保留公开成员。

打开头文件先看到 `public` 接口，往下再看实现需要哪些状态。这样读调用方法时不用在私有成员之间来回找。

---

### 函数

#### 函数应当执行单一逻辑

原来的 `read_and_print()` 把读取、校验和打印写死在一起，只能从 `std::cin` 读到 `std::cout`。拆开后，就能用字符串流测试「合法整数」「空输入」和「格式不符」三条路径。

```cpp
#include <istream>
#include <optional>
#include <ostream>

std::optional<int> readInt(std::istream& input) {
    int value{};
    if (!(input >> value)) return std::nullopt;
    return value;
}

void printInt(std::ostream& output, int value) {
    output << value << '\n';
}

bool readAndPrint(std::istream& input, std::ostream& output) {
    const auto value = readInt(input);
    if (!value) return false;
    printInt(output, *value);
    return static_cast<bool>(output);
}
```

这里假定流使用默认的错误标志机制，而且只要求读取第一个整数。`"7x"` 仍会成功读出 7，字符 `x` 留在流里。如果协议要求整行只含一个整数，就要额外检查行尾。读一组值时再考虑模板化，C++17 可用泛型 lambda 或显式的函数模板。

#### 保持函数简短且简单

把前面的读取函数放到实际场景。假设日志记录的是执行周期，单个字段只允许十进制正整数，单位是微秒。把「解析」和「换算」混到日志回调里，空字符串、负数、带后缀、结果超范围的分支就会分散在每个调用点。

```cpp
#include <charconv>
#include <optional>
#include <string_view>
#include <system_error>

std::optional<unsigned> parsePeriodUs(std::string_view field) {
    if (field.empty()) return std::nullopt;
    unsigned value{};
    const auto end = field.data() + field.size();
    const auto parsed = std::from_chars(field.data(), end, value);
    if (parsed.ec != std::errc{} || parsed.ptr != end || value == 0) {
        return std::nullopt;
    }
    return value;
}
```

| 输入 | 预期 | 哪一步负责 |
| --- | --- | --- |
| `"1000"` | 1000 | 完整解析成功 |
| `"1000us"` | 拒绝 | `parsed.ptr` 没到末尾 |
| `"0"` | 拒绝 | 业务要求周期为正 |
| `"-1"` | 拒绝 | 无符号整数解析失败 |

当函数有七八个参数、输出参数需要注释才能分清，或者主要分支已经难以在同一屏中看全，优先寻找能独立命名和测试的小步骤。圈复杂度可以筛出候选函数，行数和参数个数只是提醒评审者多看一眼。

#### 函数如果不能抛出异常，声明 `noexcept`

`noexcept` 是对调用者的承诺。如果异常越过声明为 `noexcept` 的函数边界，程序会调用 [`std::terminate`](https://eel.is/c++draft/except.terminate)。编译器仍允许在函数体里调用可能抛出异常的代码。

```cpp
// 这个纯算术例子适合 noexcept。
constexpr double toSeconds(unsigned period_us) noexcept {
    return period_us / 1'000'000.0;
}

// 读取字符串和扩容都有可能失败，保留调用方处理异常的机会。
std::vector<std::string> collect(std::istream& input) {
    std::vector<std::string> result;
    for (std::string word; input >> word; ) {
        result.push_back(std::move(word));
    }
    return result;
}
```

评审 `collect` 时应检查字符串与容器分配失败怎么处理、输入流是否开启了异常掩码。只有项目明确接受失败即终止的策略，或已在函数内可靠处理所有可能的异常，才适合承诺异常不会离开该函数。

上面第二个函数还依赖 `<vector>`、`<string>`、`<utility>` 和 `<istream>`。

`swap`、移动构造、移动赋值和析构函数值得单独检查。对于能让编译器生成的特殊成员函数，优先保留自动推导出的异常说明。不要为了追求局部优化，给整个模块无差别添加 `noexcept`。

#### 对于通用函数而言，使用 `T*` 或 `T&` 传递参数

选函数参数先看调用结束后谁需要继续持有对象。用一个读取关节状态的例子，`State` 可以是由值、独占指针或共享指针管理的对象。

| 接口 | 可以为空吗 | 被调用方获得什么 |
| --- | --- | --- |
| `double inspect(const State& s)` | 否 | 借用，只通过此引用读取 |
| `void update(State& s)` | 否 | 借用，可以修改对象 |
| `void log(const State* s)` | 可以，需约定空值含义 | 可选借用 |
| `void install(std::unique_ptr<State> s)` | 可以，需说明是否接受 | 接收独占所有权 |
| `void retain(std::shared_ptr<const State> s)` | 可以，需说明是否接受 | 共享对象生命周期 |

下面的 `inspect` 如果要求传入 `const std::unique_ptr<State>&`，就把调用者限制在一种所有权模型里。换成只读引用后，栈对象和智能指针里的对象都能复用同一个实现。

```cpp
#include <memory>

struct State {
    double angle_rad{};
};

double inspect(const State& state) {
    return state.angle_rad;
}

void example() {
    State local{0.25};
    auto owned = std::make_unique<State>(local);
    const auto first = inspect(local);
    const auto second = inspect(*owned);
    // first 和 second 都是 0.25
}
```

传引用不延长所有者的生命周期。若回调把 `&state` 保存到任务队列，等任务执行时原对象可能早已销毁。评审时追问「函数返回后还会用吗」，往往比纠结指针和引用的写法更有用。

传入共享指针的常见理由是异步任务需要保留一份所有权。若只读一个字段，不保存、不转交，按值传递共享指针就多了一次所有权管理。相反，如果函数的职责正是替换调用者的智能指针，参数也应该明确表示这一点。

#### 优先使用纯函数

比如给普通整数 3 求平方，只要结果能表示，每次传 3 就得到 9。写这条测试时不用初始化电机、连网络或清理全局状态。下面这段模板也要看实际传入的类型，自定义的乘法本身可能带有副作用。

```cpp
template<class T>
auto square(T t) { return t * t; }
```

#### 优先使用简单和惯用的信息传递方式

下面两张图可以按调用完以后对象归谁来读。先看第一张，调用方想保留原来的数据，函数只在这一轮里用一下，该怎么传？

![按复制成本、移动成本和参数流向选择传值、引用或返回值](/assets/feishu/cpp-python-code-style/fig-01.webp)

如果函数返回后还要保存一份，或者准备把整个缓冲区交出去，再看这一张。

![需要保留副本或接管资源时的重载与移动语义选择](/assets/feishu/cpp-python-code-style/fig-02.webp)

#### 要返回多个“输出”值，优先使用结构体

下面两个函数都要交回一份数据和一个状态码。看第一个调用，传进去的两个字符串哪个会被覆盖？再看第二个，输入只有一个，状态和数据都装进了 `f_result`。

```cpp
// BAD: output-only parameter documented in a comment
int f(const string& input, /*output only*/ string& output_data) {
    // ...
    output_data = something();
    return status;
}

// GOOD: self-documenting
struct f_result { int status; string data; };

f_result f(const string& input) {
    // ...
    return {status, something()};
}
```

C++17 还可以写 `auto [status, data] = f(input);`。如果调用方已经分配好一大块缓冲区，要求在原地写入，保留输出参数也有理由。这时把容量、实际写入量和失败时原内容会不会变写清楚。

#### 当“无参数”是一个有效选项时，优先使用 `T*` 而不是 `T&`

一条消息里没有附加说明，传 `nullptr` 时希望得到空字符串。这个意思用指针能直接表达。下面的 `print` 则要求传入一个真实存在的容器，哪怕容器里一个元素也没有。

```cpp
string zstring_to_string(zstring p) {
// zstring is a char*; that is a C-style string
    if (!p) return string{};    // p might be nullptr; remember to check
    return string{p};
}

void print(const vector<int>& r) {
    // r refers to a vector<int>; no check needed
}
```

空容器和没有容器是两回事。不要把空指针解引用再传给引用参数。若调用方需要区分「没填」和「填了空字符串」，上面的返回值就不够了，可以考虑 `std::optional<std::string>`。

#### 异步任务里的 lambda 应该捕获什么

回到开头那个日志线程。把这一帧的序号先简化成一个局部变量 `local = 42`。工作线程还没开始跑，提交任务的函数先返回，`local` 已经销毁。下面回调里的 `[&]` 只留下一个引用。

```cpp
int local = 42;

// Want a reference to local.
// Note that after program exits this scope,
// local no longer exists, therefore
// process() call will have undefined behavior!
thread_pool.queue_work([&] { process(local); });
```

对一个整数，直接把当时的值拷进任务就行。

```cpp
int local = 42;
// Want a copy of local.
// Since a copy of local is made, it will
// always be available for the call.
thread_pool.queue_work([local] { process(local); });
```

要是 `local` 换成指向采集缓冲区的指针，按值捕获也只复制了地址。要保存第 42 帧，可以把关节数据连同时间戳做成同一份快照，或者把这一块缓冲区的所有权移交给日志线程。采集端准备写下一帧时，换到另一块可用的缓冲区。两边怎么交接，仍然要做同步。

---

### C++ 技巧和最佳实践

#### 代码中直接表达思想

下面两个 `month()` 都能取到月份。把调用的地方单独拎出来看，哪个接口还需要查一下 0 代表几月？

```cpp
class Date {
public:
    Month month() const;  // 好
    int month();          // 不好
    // ...
};
```

第一个接口明确返回 `Month`，调用者能从类型判断用途。第二个只返回整数，读者要额外查一遍它的取值范围。两行用于比较设计方案，如果都保留在类里，对可修改的对象调用时会优先选择第二个重载。

再看这个循环。目标只是从字符串里找头一个匹配项，结果还要自己挑一个值表示没找到，并且处理 `int` 和 `size()` 类型不同的问题。

```cpp
void f(vector<string>& v) {
    string val;
    cin >> val;
    // ...
    int index = -1;                    // 不好, 可以使用 gsl::index
    for (int i = 0; i < v.size(); ++i) {
        if (v[i] == val) {
            index = i;
            break;
        }
    }
    // ...
}
```

换成 `std::find`，判断 `p == end(v)` 就知道有没有找到。

```cpp
void f(vector<string>& v) {
    string val;
    cin >> val;
    // ...
    auto p = find(begin(v), end(v), val);  // 这样更好
    // ...
}
```

同样的道理放在机器人上，`changeSpeed(2.3)` 有两件事不清楚。单位是什么？是把速度改到 2.3，还是在当前速度上增加 2.3？

```cpp
// 原接口：2.3 是米每秒还是千米每小时？
void changeSpeed(double s);

// 替换后的接口，沿用前面定义的量纲类型和字面量。
// 不同时保留旧重载，否则传入 double 仍然会成功。
void setVelocity(Velocity v);
setVelocity(23.0_m / 10.0_s);
```

从 `setVelocity(23.0_m / 10.0_s)` 看得出目标是 2.3 m/s。如果还需要「在当前速度上再加一点」，可以给增量单独起一个名字和类型，免得两个数在调用处放反。

#### 使用 ISO 标准 C++ 编写

同一份程序，在开发机上 GCC 能编译，换到另一块板子的工具链上报错，可以先把两边的语言标准、标准库版本和编译选项列出来。比如运行时才知道长度的局部数组，有的编译器当作扩展接受，标准 C++ 里却没有这种变长数组。

访问串口、设置线程调度策略这类需要系统支持的代码，单独放在平台接口里。这样换到另一套系统，轨迹计算和数据解析还能原样跑测试。对动态分配有额外限制的目标板，再把这些限制写到对应的构建和测试里。

> 本项目以 C++17 为最低语言版本。语言标准、编译器版本和标准库版本要分别记录，必要时在 CI 增加禁止非标准扩展的构建。

#### 表达意图

下面三个循环都从头走到尾。第一段结束以后还有谁会用到 `i`？如果只是把每个采样点读一遍，第二段就已经写清楚了。第三段去掉 `const`，才允许通过 `x` 把结果写回去。

```cpp
// 正常
gsl::index i = 0;
while (i < v.size()) {
    // ... 操作 v[i] ...
    ++i;
}
// 这里并未明确说明“仅仅”遍历 v 的元素的意图。
// 索引的实现细节被暴露出来（因此可能被误用），
// 而且 i 生命周期超过了循环的作用域，这是否是预期行为尚不确定。读者仅凭这段代码无法判断。

// 更好
for (const auto& x : v) { /* 仅对 v 中元素进行操作 */ }

// 现在，代码中没有明确提及迭代机制，
// 而且循环操作的是 const 元素的引用，因此不会发生意外修改。
// 如果需要修改，请明确说明：
for (auto& x : v) { /* 修改 x */ }
```

如果还想让一批互不依赖的计算有机会并行执行，再看这两个调用。

```cpp
// C++17，包含 <algorithm> 和 <execution>
std::for_each(v.begin(), v.end(), [](int x) { /* 读 x */ });
std::for_each(std::execution::par, v.begin(), v.end(),
              [](int x) { /* 各次调用相互独立 */ });
```

第二个调用允许实现并行处理，并不承诺一定启动多个线程。先排除跨元素依赖和对共享变量的无同步写入，再对照 [`for_each` 的接口](https://eel.is/c++draft/alg.foreach) 选择执行策略。

找现成算法时可以查 [ISO C++ 标准库](https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#sl-the-standard-library)，再看工程里已经依赖的库提供了什么。

#### 理想情况下，程序应该是静态类型安全的

比如机器人状态包里有个计数值，解析后是 300，转成 8 位无符号数再传给下一个函数，读到的就成了 44。写了一个显式的强制转换，编译器知道你想转换，却不知道你能不能接受丢掉高位。

| 代码里出现什么 | 在这个项目里怎么处理 |
| --- | --- |
| 同一块内存可能是几种消息中的一种 | C++17 可以用 `std::variant` 记录当前存的是哪一种，读取前检查活动类型 |
| 一个很大的整数被塞进更窄的字段 | 先验范围。Microsoft GSL 的 `narrow` 会检查转换，`narrow_cast` 只把转换写出来 |
| 数组传成裸指针，函数里找不到长度 | 从已有容器或数组构造 `gsl::span`，C++20 也可以用 `std::span` |
| 下标来自外部数据 | 查下标是否在范围内。视图带长度，仍需保证访问合法 |

下一步就看这项检查能不能提前到编译时。

#### 优先选择编译时检查而非运行时检查

协议字段要求至少 32 个无符号值位，应该在编译期验证类型能否覆盖这个范围。`sizeof` 返回的是字节数。有符号类型还要扣除符号位。直接检查 [`std::numeric_limits` 的 `digits`](https://eel.is/c++draft/numeric.limits.members) 更贴合这里的需求。

```cpp
#include <limits>

using Counter = unsigned long;
static_assert(std::numeric_limits<Counter>::is_integer);
static_assert(!std::numeric_limits<Counter>::is_signed);
static_assert(std::numeric_limits<Counter>::digits >= 32);
```

这里只要求至少 32 位。如果协议要求正好 32 位，并且目标提供 `std::uint32_t`，可以使用 `<cstdint>` 中的固定宽度类型，序列化时仍需指定字节序。

`static_assert` 在编译时检查。运行时的 `assert` 则会受到 `NDEBUG` 影响。不要把读取消息、更新状态、关闭文件等有副作用的操作放在断言表达式里。

#### 尽早捕获运行时错误

回调拿到一个长度 `m`，要把前 `m` 个关节计数都加一。上游说有 20 个，本地数组只留了 10 个位置，这个函数能发现吗？

```cpp
void increment1(int* p, int n) {    // 不好：容易出错
    for (int i = 0; i < n; ++i) ++p[i];
}

void use1(int m) {
    const int n = 10;
    int a[n] = {};
    // ...
    increment1(a, m);   // 可能是笔误，也可能是 m <= n 的写法
                        // 但假设 m == 20
    // ...
}
```

`a` 只有 10 个元素。如果 `m` 是 20，函数收到的只有地址和声称的长度，无法从地址还原数组边界。把这两个参数打包成 `span{a, m}` 也无济于事，[从地址和长度构造视图](https://eel.is/c++draft/span.cons) 的前提正是这段范围已经有效。

下面用 **C++20** 的 `std::span`。先从整个数组推导真实大小，再检查外部传入的长度，最后取得前缀。C++17 工程可用 GSL 的 `span` 做同类封装。

```cpp
#include <cstddef>
#include <span>

void increment2(std::span<int> values) {
    for (int& x : values) ++x;
}

bool use2(int count) {
    int values[10]{};
    std::span<int> all{values};
    if (count < 0 || static_cast<std::size_t>(count) > all.size()) {
        return false;
    }
    increment2(all.first(static_cast<std::size_t>(count)));
    return true;
}
```

测试 `use2(-1)`、`use2(0)`、`use2(10)`、`use2(11)`，预期依次是失败、成功、成功、失败。若业务总是处理整个数组，直接调用 `increment2(values)`，连 `count` 都不需要传。这里的视图只借用数组，在函数返回后不能继续保存。

还有一种情况，前一个函数已经把输入查过一遍，下一个函数却不得不把同一件事再做一遍。看日期在这两个函数之间绕了多远。

```cpp

Date read_date(istream& is);    // 从 istream 读取日期

Date extract_date(const string& s);    // 从字符串中提取日期

void user1(const string& date) {
    auto d = extract_date(date);
    // ...
}

void user2() {
    Date d = read_date(cin);
    // ...
    user1(d.to_string());
    // ...
}
```

`read_date` 先读出日期，`to_string` 又把它变成字符串，`extract_date` 到了下一层还得重新解析。

读取时已经生成有效的 `Date` 对象，就让 `user1` 接受 `const Date&`。先转成文本再解析会让同一组年、月、日重复经过校验。

**检查的成本也要说清楚。** 一个本来只读单个元素的常数时间接口，如果每次都扫描整个数组，调用代价就从 O(1) 变成 O(n)。适合在接收完整数据时做的检查，可以放在数据进入模块的边界，后续通过类型维护约束。

浮点数还有另一类边界。用平方根恢复一个直角三角形的边长时，理想条件是斜边不短于任一直角边。实际读数带有误差，出现负的被开方数时，应根据测量分辨率判断能否按零处理。先检查各输入是否为有限的非负数，再区分容差内的舍入与明显不可能的测量，不要把所有错误都静默截成零。

#### 不要泄露任何资源

每次回放一份日志都要打开文件。正常走到末尾有 `fclose`，文件第一行就读坏了呢？沿着下面的提前返回走一遍。

```cpp
void f(const char* name) {
    FILE* input = fopen(name, "r");
    // ...
    if (something) return;   // 不好：如果某个条件为真，则文件句柄泄漏
    // ...
    fclose(input);
}
```

用 RAII 把资源和所有者的生命周期绑在一起。打开失败时立即检查结果，成功后交给管理对象。普通文件可直接使用 `std::ifstream`，已有 C 接口要求 `FILE*` 时，可以给独占指针配上关闭函数。

```cpp
#include <cstdio>
#include <memory>
#include <stdexcept>

using File = std::unique_ptr<std::FILE, decltype(&std::fclose)>;

File openInput(const char* path) {
    File input{std::fopen(path, "rb"), &std::fclose};
    if (!input) throw std::runtime_error("open input failed");
    return input;
}
```

`openInput` 返回后，所有权转交给调用者。在调用者作用域里提前返回或抛出异常时，仍由 `File` 调用关闭函数。对写文件等必须检查最终刷新结果的场景，还要显式处理关闭失败。互斥锁也遵循相同的思路，可以使用 `std::lock_guard` 管理锁的持有区间。

#### 不要浪费时间和空间

旧写法先用 `strlen` 算长度，再用 `new[]` 分配临时缓冲区，逐字节复制进去，处理后又复制到结果字符串。中间步骤一旦抛出异常，最后的 `delete[]` 还可能被跳过。若目标就是构造一个可改写的字符串，可以直接使用它自己的存储。

```cpp
#include <stdexcept>
#include <string>

struct Record {
    std::string text;
    int sequence{};
    char kind{'a'};
};

Record makeRecord(const char* source) {
    if (!source) throw std::invalid_argument("missing source");
    Record result;
    result.text = source;
    // 在 result.text 上直接修改
    return result;
}
```

`Record` 的成员已经知道如何拷贝和移动，无需手写空的拷贝构造或赋值函数。返回命名局部变量时，编译器有机会消除拷贝。即使没有消除，也应该让类型保留正常的移动语义。

对象布局还受到成员对齐、ABI 和标准库实现影响。比较结构体尺寸时，在实际平台测量 `sizeof` 与 `alignof`。不能从字段列表直接断定一定浪费了多少字节，更不能把某次观测的布局当作可跨平台传输的格式。

#### 优先选择不可变数据而非可变数据

从一个最小的例子看。循环里只想打印数字，下面两段都拷贝了一份整数。差别在于你能不能在循环体里改掉这份局部副本。

```cpp
for (const int i : c) cout << i << '\n';    // 好： 只读，const

for (int i : c) cout << i << '\n';          // 不好: 只读，但未加上 const
```

把 `const` 放在哪里，还要看下一步准备用这个对象做什么。比如下面的 `v` 要按值返回。编译器有机会直接在返回位置构造它。没有消除这次构造时，普通的局部变量还可以移动，`const` 有可能让这里退回复制。

```cpp
std::vector<int> f(int i) {
    std::vector<int> v{ i, i, i };  // 允许具名返回值优化，也保留移动的机会
    return v;
}
```

**成员函数里的 `const`。** 仅仅想读一下坐标，手里的 `pt` 是个常量引用。下面的 `getx()` 明明没改坐标，调用它却会编译失败。试着把签名改成 `int getx() const`。

```cpp
class Point {
    int x, y;
public:
    int getx() { return x; }    // 不好：应该设为常量，因为它不会修改对象的状态
    // ...
};

void f(const Point& pt) {
    int x = pt.getx();          // 错误：编译失败，因为 getx 未标记为 const
}
```

**函数参数里的 `const`。** 看这两个签名，调用者把一段字符交出去，哪个接口承诺不会经由这个指针改写内容？

```cpp
void f(char* p);        // f 是否会修改 *p？（我们需要假设会）
void g(const char* p);  // g 不修改 *p
```

**循环里的 `const`。** 如果要查一次运算最后用了哪个增益，下面两个量中，`y` 可以直接看声明，`x` 还得把循环里每处写入都翻出来。

```cpp
void f() {
    int x = 7;
    const int y = 9;

    for (;;) {
        // ...
    }
    // ...
}
```

**编译时能不能算出来？** `const` 只说明初始化之后不能再改这个量。`constexpr` 变量还要求初值能在编译时求出。假如 `f(2)` 里要读一次传感器，下面最后一行就过不了编译。

```cpp
double x = f(2);            // 可能在运行时执行
const double y = f(2);      // 可能在运行时执行
constexpr double z = f(2);  // 除非 f(2) 可以在编译时求值，否则会出错
```

#### 将混乱的结构封装起来，而不是散布在代码各处

日志一开始只留 100 条。第 101 条到了，可以把缓冲区扩到 200 条。再来第 201 条呢？

```cpp
int sz = 100;
int* p = (int*) malloc(sizeof(int) * sz);
int count = 0;
// ...
for (;;) {
    // ... 将一个整数读入 x，如果到达文件末尾则退出循环 ...
    // ... 检查 x 是否有效 ...
    if (count == sz)
        p = (int*) realloc(p, sizeof(int) * sz * 2);
    p[count++] = x;
    // ...
}
```

这里扩容成功后没有更新 `sz`。`count` 走到 200 时，`sz` 还等于 100，下一次写入就会越界。要是 `realloc` 失败，直接把返回值赋给 `p`，连原来的地址也找不到了。

换成 `std::vector`，`reserve(100)` 预留容量，元素数仍然是 0。后面每读到一个数就用 `push_back` 追加，容器自己记录大小和容量。

```cpp
vector<int> v;
v.reserve(100);
// ...
for (int x; cin >> x; ) {
    // ... 检查 x 是否有效 ...
    v.push_back(x);
}
```

#### 酌情使用辅助工具和支持库

把可以自动判断的规则交给工具，评审时就能多看接口和边界条件。格式与静态检查见 [配置文件](#配置文件)，内存越界和数据竞争的检查选项见 [Sanitizers 的 CMake 示例](/posts/cpp-toolchain/#sanitizers)。

---

### 命名约定和注释

先看一组项目内部的标识符。同一个物理量如果有多个单位，名字里附上单位。阅读网络或传感器接口时，这往往比缩写是否优雅更重要。

```cpp
#include <cstddef>

class RobotController {
public:
    void update(double period_s) {
        last_period_s_ = period_s;
    }

private:
    double last_period_s_{};
};

constexpr std::size_t ROBOT_JOINT_COUNT = 23;
```

类型名用大驼峰，成员函数名用小驼峰，参数和局部变量用小写加下划线，私有成员多一个结尾下划线。历史代码里也有 `kRobotJointCount` 形式的常量，维护同一模块时不要混用多套写法。

#### 类型命名

类和结构体都用大驼峰。

```cpp
class RobotController;
struct RobotControllerData;
```

#### 变量命名

在这段代码里，`joint_size` 是局部量，`joint_index_vec_` 是私有成员，末尾多一个下划线。普通静态常量跟着所在模块走，`constexpr` 常量和枚举项用大写，下划线分词。

```cpp
// constexpr 变量
constexpr auto ROBOT_DEFAULT_JOINT_SIZE = 23;

enum class RobotType {
    TYPE1,
    TYPE2
};

class Robot {
 public:
    void update() {
        // 静态常量（通常视作用范围定，此处与局部变量一致）
        static const auto k_robot_name = "xxx";
        // 局部变量
        const auto joint_size =  joint_index_vec_.size();
        // ...
    }
 private:
    // 私有成员变量
    std::vector<int> joint_index_vec_;
    double target_velocity_{};
};
```

#### 函数命名

类里的方法统一用小驼峰，换到 `protected` 或 `private` 也一样。函数参数用小写加下划线。类外的全局函数像下面的 `InitFSM`，用大驼峰。

```cpp
class FSMBase {
   public:
       bool changeState(int id);
   protected:
       std::string getNowStateName();
   private:
       bool execRun();
};

FSMBase* InitFSM();
```

#### 其他命名

同一个项目里，命名空间用小写加下划线，模板参数用大驼峰，宏用大写加下划线。下面这个宏留给构建选项覆盖。

```cpp
#ifndef SPDLOG_ACTIVE_LEVEL
#define SPDLOG_ACTIVE_LEVEL SPDLOG_LEVEL_TRACE
#endif

namespace robot {
namespace infra {
namespace log {

#define ROBOT_INFO(...)                                                 \
    do {                                                               \
        robot::infra::log::EnsureInitialized();                          \
        SPDLOG_LOGGER_INFO(robot::infra::log::robot_logger, __VA_ARGS__); \
    } while (0)

template <typename... Args>
void Infoout(const std::string& fmt, const Args&... args) {
    EnsureInitialized();
    robot_logger->info(fmt, args...);
}

}  // namespace log
}  // namespace infra
}  // namespace robot
```

---

### CMake 相关模板

搭建项目时，可以先看[最小 CMake 工程](/posts/cpp-toolchain/#cmake)。需要动手练习时，下载 [clamp 练习工程（ZIP）](/assets/docs/cpp-build-packages/starter.zip)，跟着[构建与包管理课件](/docs/cpp-build-packages/)完成编译和测试。

> 原项目的 `examples` 链接已安装的库，默认位置为 `/opt/little_robot`。改过库实现后要重新安装，或者在 `cmake/option.cmake` 里关闭示例构建。这里只描述原项目结构，前面链接的最小工程可以直接测试。

---

### 代码格式及相关检查工具

#### 配置文件

用 [clang-tidy 配置](/posts/cpp-toolchain/#clang-tidy) 做 C++ 静态检查，用 [clang-format 配置](/posts/cpp-toolchain/#clang-format) 统一代码格式。CMake 文件另用 cmake-format 处理。

#### 如何在 VS Code 中使用

把 `.clang-tidy` 和 `.clang-format` 放在项目根目录，核对本地与 CI 的工具版本。下面以 Ubuntu 为例，具体包名取决于发行版和软件源。

```bash
sudo apt install clang-tidy clang-format cmake-format
```

以下三张图是原项目使用的 VS Code 扩展。若已经通过 clangd 等扩展接入了检查和格式化，先确认当前文件的默认格式化器，避免重复触发。

![VS Code 中的 CS 128 Clang-Tidy 静态检查扩展](/assets/feishu/cpp-python-code-style/fig-03.webp)

![VS Code 中用于格式化 C++ 的 Clang-Format 扩展](/assets/feishu/cpp-python-code-style/fig-04.webp)

![VS Code 中用于整理 CMake 文件的 cmake-format 扩展](/assets/feishu/cpp-python-code-style/fig-05.webp)

在 VS Code 命令面板执行「格式化文档」。Linux 默认快捷键通常是 `Ctrl+Shift+I`，自定义键位以后以命令面板显示为准。若 clang-tidy 的诊断和命令行不一致，可从 [编译数据库和检查列表](/posts/cpp-toolchain/#clang-tidy) 查起。

#### 临时禁用格式化

在代码中添加以下注释可临时禁用格式化：

```cpp
// clang-format off
// 这里的代码不会被格式化
void unformatted_code() {
}
// clang-format on
```

---

## Python 代码规范

接着处理刚才那份日志。C++ 写出来的是 12 个关节角，Python 读进来，传给逆运动学函数做初值。现在把文件的最后一个数删掉，再把另一个值换成 `NaN`。函数声明里写了 `np.ndarray`，这两种输入能挡住吗？

### 格式与命名

项目里的 Python 文件用 4 个空格缩进，行宽取 100，C++ 这边取 120。函数、变量和模块用 `snake_case`，类用 `CapWords`，模块常量用 `UPPER_CASE`。比如 `_load_frame()` 的前导下划线提醒调用方，这是模块内部的辅助函数。类里的双下划线名字还会触发名称改写。

格式按工程里的 [Ruff](https://docs.astral.sh/ruff/) 或 Black 配置来，静态检查也可以交给 Ruff。

### 类型标注

公开函数写明参数与返回值。下面是逆运动学求解器的接口示意。`*` 后的迭代次数要求用关键字传入，避免调用方把另一项数字参数误放到这个位置。

```python
from __future__ import annotations

import numpy as np

def solve_ik(
    target: np.ndarray,
    seed: np.ndarray,
    *,
    max_iter: int = 200,
) -> tuple[np.ndarray, bool]:
    """返回关节角数组（rad）与是否收敛的标志。"""
    raise NotImplementedError("由具体机构的求解器实现")
```

`np.ndarray` 没有说明关节数和数值范围。[Python 的类型标注](https://docs.python.org/3/library/typing.html) 不会自动验证实参。类型检查交给 mypy 或 Pyright，运行时边界另写检查。例如，下面的纯 Python 函数要求关节数组长度与模型一致，并且所有读数都是有限值。

```python
import math
from typing import Sequence

def validate_joints(q: Sequence[float], n_dof: int) -> None:
    if n_dof <= 0 or len(q) != n_dof:
        raise ValueError(f"关节数不匹配，模型 {n_dof}，输入 {len(q)}")
    for index, value in enumerate(q):
        if not math.isfinite(value):
            raise ValueError(f"第 {index} 号关节读数非有限，收到 {value!r}")
```

`validate_joints([0.1, 0.2], 2)` 正常返回，换成 `[0.1, float("nan")]` 就能定位索引 1。若输入来自 JSON，还要在转换为数值序列时处理字符串、空值等错误类型。

- 旧版 Python 项目需要核对 [PEP 585](https://peps.python.org/pep-0585/) 的适用范围。Python 3.8 的延迟注解可以让 `list[int]` 出现在注解里，但不会改变运行时求值的普通表达式。
- **不要用可变对象做默认值。** `def f(a=[])` 的默认列表会在多次调用间共享。省略参数时需要新列表，就用 `None` 作为默认值并在函数中创建。

### 异常与资源

假设一次要读五十个日志文件。第十个格式不对，是停下整个任务，还是跳过这个文件继续读？最里面的关节校验函数知道哪个下标错了，外面的批处理程序才知道能不能跳过。

校验函数把期望长度、实际长度或出错下标放进 `ValueError`。外层如果允许跳过，捕获这一类异常时再把文件名和帧号一起记下来。裸 `except:` 连 `KeyboardInterrupt` 和 `SystemExit` 都会捕获，按下 Ctrl+C 也可能被当成坏数据略过。

读文件用 `with open(...) as f`，这样中途抛异常也会关文件。其他资源有上下文管理器就直接用，需要自己写清理流程时可以看 `contextlib.contextmanager`。还有一个容易漏的地方，在 `finally` 里 `return` 可能让原本要往外抛的异常消失。

### 数值与并发

**明确容差的单位。** 例如验收条件是角度残差绝对值不超过 0.0001 rad。目标值等于零时，只有相对容差通常无法接受任何非零读数。把物理阈值直接写成 [`math.isclose`](https://docs.python.org/3/library/math.html#math.isclose) 的绝对容差。

```python
import math

def near_zero(error_rad: float) -> bool:
    return math.isclose(error_rad, 0.0, rel_tol=0.0, abs_tol=1e-4)

assert near_zero(8e-5)
assert not near_zero(2e-4)
```

**原始数据到底变没变？** 把开头那帧数据缩成四个数。`q[1:3]` 和 `q[[1, 2]]` 读出来都是 2 和 3。把前者的第一个数改成 10，后者的第二个数改成 20，先猜一下最后会打印什么。

```python
import numpy as np

q = np.array([1., 2., 3., 4.])
view = q[1:3]
copied = q[[1, 2]]
view[0] = 10
copied[1] = 20
print(q.tolist())  # [1.0, 10.0, 3.0, 4.0]
```

打印出来是 `[1.0, 10.0, 3.0, 4.0]`。切片 `q[1:3]` 得到的视图和原数组用同一块数据，高级索引 `q[[1, 2]]` 读取时拿到的是副本。所以只想在左前腿的数据上试一个零位修正，可以先用 `q[:3].copy()`，再对这三个数原地做减法。`reshape` 是否共享存储还要看布局，详见 [NumPy 视图与副本](https://numpy.org/doc/stable/user/basics.copies.html)。

**并发选择看实际负载。** 在启用 GIL 的 CPython 中，I/O 等待适合线程，纯 Python 计算可以比较多进程与原生扩展。部分 NumPy 操作会释放 GIL，部分 Python 构建可以禁用 GIL，详见 [线程与性能](https://docs.python.org/3/library/threading.html#gil-and-performance-considerations)。异步函数里遇到阻塞调用时，可评估 `run_in_executor`。

本项目把 Python 用在配置、可视化和离线分析。1 kHz 环路每轮只有 1 ms，选实现时要对照目标板上的唤醒延迟、内存分配与最慢周期，详见 [实时性测量](/posts/realtime-control-loop/)。

### 工程约定

本项目的普通包保留 `__init__.py`，公开接口显式导入。`__all__` 能约定星号导入的名字，其他属性仍然可以访问。

如果同一份脚本在另一台机器上画出来的结果不一样，除了比对输入日志，还要对一下解释器、目标平台和实际安装的依赖版本。`pyproject.toml` 里的版本范围只说明允许装哪些版本。文件路径、IP 和标定参数从配置或环境变量读取。

库里用 `logging.getLogger(__name__)` 记下模块和帧号，应用再决定是打到终端还是落到文件。这样换一套采集程序，不用去库里找是谁调用了 `basicConfig` 或多挂了一个输出处理器。

---

## 操作系统/架构 平台相关注意事项

### 总体原则

检查跨平台假设时，从一个具体接口出发。假设协议把序号定义为 **四字节无符号整数，大端序**。在两端都固定输入 `0x01020304`，检查发出的四个字节能否逐一对上。

```python
import struct

wire = struct.pack("!I", 0x01020304)
assert wire == bytes([1, 2, 3, 4])
assert struct.unpack("!I", wire)[0] == 0x01020304
```

这里 `!` 选择网络字节序和标准尺寸，见 [Python struct 文档](https://docs.python.org/3/library/struct.html#byte-order-size-and-alignment)。只做同机的打包与拆包回环，两个方向即便同时写错字节序也可能通过。因此要保留第一条逐字节断言。

| 要核对的假设 | 建议的验证方法 |
| --- | --- |
| 操作系统和文件路径 | 用临时目录测试含空格、中文和不同路径分隔符的文件名 |
| CPU 与 ABI | 在开发机和目标板各构建一次，对比数值、对齐和边界用例 |
| 字节序和字段宽度 | 使用上面的固定字节样本，在不同语言里交叉验证 |
| 指针大小与生命周期 | 不把进程内地址作为持久化 ID，也不把裸指针写进消息 |
| 未定义行为 | 对空输入、上限、越界请求与并发访问做测试，配合 [Sanitizers](/posts/cpp-toolchain/#sanitizers) 检查实际跑到的路径 |

回到开头那一帧。可以做一次很小的回放测试。让日志任务排队，采集端接着更新原数组，最后读文件，看序号和 12 个角度是不是仍然属于同一帧。Python 这边再跑一遍零位修正，确认原始数组没跟着变。把这份输入和预期结果一起留在仓库里，下次换线程模型或者换板子还可以原样再试。

<div hidden data-study>
<!-- 前置：会读基本的 C++ 和 Python 代码。可以带一段准备提交的代码，边查边改。 -->
<!-- 路线：c-to-cpp / cpp-toolchain / git-vis / 接收队列 -->
<!-- 摘要@从这里开始：提交前先核对十条自检，按问题跳到具体例子。 -->
<!-- 摘要@概述：评审依次检查正确性、表达意图和已经测量过的性能问题。 -->
<!-- 摘要@c-代码规范：从名称和接口读出谁拥有资源，检查异常路径、移动语义和对象生命周期。 -->
<!-- 摘要@python-代码规范：让异常、类型标注和数值容差说明边界，重点区分数组视图和副本。 -->
<!-- 摘要@操作系统架构-平台相关注意事项：用固定宽度与约定字节序验证接口，避免把本机内存布局当成线上的格式。 -->
<!-- 讲解@File openInput：1-3=导入文件操作、智能指针和异常类型。；5=让智能指针把关闭文件作为自定义清理动作。；7=调用者只提供路径，返回值带着文件所有权。；8=打开文件后立即和 fclose 配对。；9=打开失败就报告异常，不把空句柄交给后续逻辑。；10=通过返回值移交所有权，最后一个所有者离开作用域时会自动关闭。；11=无论正常返回还是提前退出，都不用在每条路径重复写关闭逻辑。 -->
<!-- 讲解@def near_zero：1=引入标准库中的容差比较。；3=形参名注明误差的单位为弧度。；4=目标值是零，这里直接给出可接受的绝对偏差。；6=输入 0.00008小于给定阈值，应通过测试。；7=第二个值超过阈值，应判为未接近零。 -->
<!-- 对比@def near_zero：abs_tol=1e-4⇒abs_tol=1e-5 -->
<!-- 讲解@copied = q：1=导入 NumPy。；3=从四个数创建一维数组。；4=普通切片返回视图，和原数组共享底层数据。；5=整数列表索引创建副本，虽然初始内容看起来相同。；6=改视图的第一项，也就改了原数组的第二项。；7=对副本赋值不影响原数组。；8=打印原数组时只有第二项变了。对比版本让两次索引都返回副本。 -->
<!-- 对比@copied = q：view = q[1:3]⇒view = q[1:3].copy() -->
<!-- 讲解@wire = struct：1=struct 按指定格式编码与解码字节。；3=感叹号指定网络字节序，I 表示无符号整数。；4=比较确切字节顺序，能发现两端使用了不同约定。；5=按同一格式解码，取返回元组中的第一个值并核对原数。 -->
</div>
