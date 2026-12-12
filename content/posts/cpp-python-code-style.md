---
title: C++ / Python 代码规范
slug: cpp-python-code-style
date: 2025-10-12
updated: 2026-10-02
tags: [C++, Python, 系统工程]
summary: 提交前先过十条自检，再按问题查 C++ 所有权与接口设计、Python 类型与异常，以及跨平台注意事项。
cover: assets/uploads/w5opq7-w5opq7-d521b09390.webp
featured: false
draft: false
archived: false
---

## 从这里开始

准备提交代码时，先看 [十条速查](#提交前的-10-条速查)。这份规范参考了 Google C++ Style Guide 与 C++ 核心准则，并根据团队实践改写。评审时碰到具体问题，可以按下表找例子和原因。

| 你要查什么 | 直接进入 |
| --- | --- |
| C++ 的头文件、类、函数与资源管理 | [C++ 代码规范](#c-代码规范) |
| Python 的格式、类型、异常与工程约定 | [Python 代码规范](#python-代码规范) |
| 命名、注释与格式工具 | [命名约定](#命名约定和注释) · [格式检查](#代码格式及相关检查工具) |
| 不同系统和架构的兼容问题 | [平台注意事项](#操作系统架构-平台相关注意事项) |

### 提交前的 10 条速查

1. **头文件自给自足。** 单独 include 也能编译；不要依赖别的头文件恰好先被引入。
2. **所有权写清楚。** 优先值语义与 RAII；借用、转移和释放资源的责任不能靠猜。
3. **接口表达约束。** 用类型、`const` 和必要的检查说明什么可以为空、什么允许修改。
4. **转换要可见。** 注意隐式转换、窄化、符号与无符号混算，尤其是长度和时间戳。
5. **命名统一。** 同一项目保持一套约定，名字体现用途；单位和坐标系写到读者看得到的地方。
6. **Python 用 4 个空格缩进。** 避免混用 Tab；与团队既有格式保持一致。
7. **类型标注描述真实接口。** Python 的标注不会自动检查运行时输入，需要校验时明确写出。
8. **异常要有处理边界。** 不静默吞异常；文件、锁和其他资源用上下文管理器或 RAII 可靠释放。
9. **让工具处理格式。** 使用项目统一的格式和静态检查配置，把评审时间留给行为与边界。
10. **检查平台假设。** 整数宽度、字节序、路径与线程行为都有环境前提；用测试记录这些前提。

这份速查用于提交前自检，具体例外与原因见下方完整说明。C++ 与 Python 各自的工具和语义不应混为一套规则。

## 概述

评审先找会改变结果的问题，再考虑如何把意图说清楚，最后用测量决定哪些地方值得优化。比如一个读取传感器数组的函数，首先要确定它能读多少个元素、能否保存地址，其次才是避免一次复制的代价。

示例以 C++17、GCC 12 或 Clang 15 以上为起点。需要 C++20 的地方单独标注。在 C++17 工程中，我们也使用 [Guidelines Support Library](https://github.com/microsoft/GSL) 提供视图和约束类型。以下多数代码是围绕单条规则的片段，省略了无关声明与工程依赖。注有「错误」或 `bad` 的反例只用于评审。

阅读时请区分三种依据。

- **语言规则。** 例如异常越过 `noexcept` 边界、越界访问或悬空引用，可能直接改变程序行为。
- **团队约定。** 文件后缀、命名和行宽按本项目统一。接入其他工程时先看其贡献指南。
- **有条件的优化。** 复用缓存、调整对象布局或并行执行前，先写明目标平台、输入规模和验收指标。

资料可对照 [C++ Core Guidelines](https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines)、[Google C++ Style Guide](https://google.github.io/styleguide/cppguide.html) 和 [PEP 8](https://peps.python.org/pep-0008/)。已有中文译文包括 [C++ 核心准则](https://github.isocpp.org.cn/CppCoreGuidelines/CppCoreGuidelines#S-tools)、[Google C++ 风格指南](https://zh-google-styleguide.readthedocs.io/en/latest/google-cpp-styleguide/index.html) 和 [PEP 8 中文版](https://peps.pythonlang.cn/pep-0008/)。

---

## C++ 代码规范

### 头文件

#### 所有头文件应该自给自足

本项目的 C 头文件使用 `.h`，C++ 头文件使用 `.hpp`。把待测头文件作为空翻译单元中的唯一一条 `#include`，用项目实际的编译参数做一次语法检查。这样可以找到被其他文件碰巧引入的依赖。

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

- 我们使用 `#pragma once` 而不是 `#define` 防护符来防止重复导入。因为它需要命名，可能宏冲突。

- 这仅仅是为了统一命名规范（无需考虑头文件路径），当然，`#pragma once` 并非 ISO 标准。然而主流编译器都支持 `#pragma once`，因此在工程实践中它几乎可以视为“事实标准”。

#### 前向声明

前向声明先告诉编译器某个类型或名字存在，完整定义可以在后面出现。例如声明一个接收 `B*` 的函数时，通常还不需要知道 `B` 的大小。

**示例**：bad

```cpp
// 在 C++ 源码文件中：
class B;
void FuncInB();
extern int variable_in_b;
ABSL_DECLARE_FLAG(flag_in_b);
```

使用前向声明能节约编译时间，不需要重复编译头文件，缺点是隐藏了依赖关系, 可能会让人忽略头文件变化后必要的重新编译过程，同时对自动分析工具不太友好，编译器也可能因为前向声明导致行为发生变化。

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

若用 `B` 和 `D` 的前向声明替代 `#include`, `test()` 会调用 `f(void*)` 。

尽量避免使用前向声明，应该直接引入你需要的头文件。如果用 PImpl 把实现细节藏到源文件里，可以在接口中前向声明实现类。

#### `#include` 的路径及顺序

头文件的路径应相对于项目源码目录, 不能出现 UNIX 目录别名 (alias) `.` (当前目录) 或 `..` (上级目录). 例如, 应该按如下方式导入 `project/include/xxx/xxx.hpp`，理想情况下，只应该出现 `xxx/xxx.hpp`。

有时平台相关的 (system-specific) 代码需要有条件地导入 (conditional include)，此时可以在其他导入语句后放置条件导入语句. 当然, 尽量保持平台相关的代码简洁且影响范围小。

示例：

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

举例来说, 若两个项目的全局作用域中都有一个叫 `Foo` 的类 (class), 这两个符号 (symbol) 会在编译或运行时发生冲突. 如果每个项目在不同的命名空间中放置代码, `project1::Foo` 和 `project2::Foo` 就是截然不同的符号, 不会冲突。

**示例**：内联命名空间会自动把其中的标识符置入外层作用域

```cpp
namespace outer {
inline namespace inner {
    void foo();
}  // namespace inner
}  // namespace outer
```

部分情景下, 我们必须多次使用完全限定名称 (fully-qualified name) 来引用符号. 此时多层嵌套的命名空间会让代码冗长。

- 禁止使用 *using 指令* 引入命名空间的所有符号。

    ```cpp
    // 禁止: 这会污染命名空间
    using namespace foo;
    ```

- 除了在明显标注为内部使用的命名空间内, 不要让头文件引入命名空间别名 (namespace alias)。这是因为头文件的命名空间中引入的任何东西都是该文件的公开 API。

    ```cpp
    // 在 .cpp 中，用别名缩略常用的名称
    namespace baz = ::foo::bar::baz;
    ```

#### 局部变量

应该尽可能缩小函数变量的作用域 （scope），并在声明的同时初始化。

示例 bad：

```cpp
int i;
i = f();     // 不好: 初始化和声明分离.
```

示例 good：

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

**含义**：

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

接口设计先问一句，调用者拿到这个对象时，哪些条件必须已经成立？

#### 构造函数的内部操作

构造成功后就应能使用对象。构造函数不能直接返回错误码。允许异常的工程可以抛出带上下文的异常，已经构造好的成员会负责各自的清理。把资源交给 RAII 成员，避免先拿到裸句柄、随后又在另一步骤失败。

若项目约定不用异常，可以让工厂函数返回结果和错误信息。两种方式都要让调用者知道创建是否成功，避免把半初始化的对象交给后续代码。

#### `struct`和`class` 的选择

如果类具有不变式，则使用 `class`；如果数据成员可以独立变化，则使用 `struct`。

**原因**：可读性。易于理解。使用 `class` 会提醒程序员注意不变式的必要性。这是一个有用的约定。

不变式是对象成员的逻辑条件，构造函数必须建立该条件，以便公共成员函数可以假定它。在建立不变式后（通常由构造函数），对象的所有成员函数都可以被调用。不变式可以非正式地（例如，在注释中）或更正式地使用 `Expects` 来声明。如果所有数据成员都可以独立于彼此变化，则不可能存在不变式。

示例：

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

如果一个类有任何 `private` 数据，用户就不能在不使用构造函数的情况下完全初始化一个对象。因此，类定义者将提供一个构造函数，并且必须指定其含义。这实际上意味着定义者需要定义一个不变式。

#### 隐式类型转换

> 不要定义隐式类型转换。 定义类型转换运算符和单个参数的构造函数时， 请使用 `explicit` 关键字 (keyword)。

在构造函数或类型转换运算符上添加 `explicit` 关键字，确保使用者必须明确指定目标类型。

示例：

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

结构体、数对还是元组？

如果可以给成员起一个有意义的名字，应该用结构体而不是数对 (pair) 或元组 (tuple)。

虽然使用数对和元组可以免于定义自定义类型，从而节省编写代码的时间, 但是有意义的成员名称通常比 `.first`， `.second` 和 `std::get<X>` 更可读。 C++14 引入了 `std::get<Type>`， 只要某类型的元素唯一， 就可以根据类型而非下标来访问元组元素。 这在一定程度上缓解了问题， 但成员名称通常比类型名称更清晰、更有信息量。

数对和元组适合通用代码， 因为其中的元素没有特定含义。 与现有代码或 API 交互时也可能需要它们。

> 如果你需要一个成员指向某个东西，请使用指针（原始指针或智能指针，如果它不应该是 null，则使用 `gsl::not_null`）而不是引用。

示例：优先使用具体类型而非类层次结构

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

> 通常情况下， 组合（composition）比继承（inheritance）更合适。

**含义**：当子类继承基类时， 子类会包含基类定义的所有数据及操作。 **接口继承** （interface inheritance） 指从纯抽象基类 （pure abstract base class， 不包含状态或方法定义） 继承； 所有其他继承都是 **实现继承** (implementation inheritance)。

接口继承可以强制一个类公开特定 API。 当类没有定义 API 中的方法时， 编译器可以检测到错误。大部分时候只需要接口继承即可，有时 CRTP 可以帮助我们实现静态多态。

尽量不要使用继承，大部分时候用组合好得多。

#### 运算符重载

**含义**：用户可以使用 `operator` 关键字来重载内置运算符， 前提是其中一个参数是用户自定义类型。 用户还可以使用 `operator""` 定义一类新的字面量， 或者定义类型转换函数 (例如 `operator bool()`)。

- 重载运算符可以让用户定义的类型拥有与内置类型相似的行为， 使得代码更简洁直观。 重载运算符相当于特定操作的惯用名称 （例如 `==`, `<`, `=`, `<<`）。 若用户定义的类型符合这些习惯， 则代码更易读， 并便于与使用这些名称的库进行互操作。

- 自定义字面量提供了一种创建自定义类型对象的简洁写法。

示例：制作基本物理单位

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

将相似的声明放在一起。 公有 （public）部分放在最前面。

---

### 函数

#### 函数应当执行单一逻辑

**原因**：执行单一操作的函数更易于理解、测试和复用。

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

**原因**：纯函数更容易推理，有时更容易优化（甚至并行化），有时可以进行记忆化。

示例：

```cpp
template<class T>
auto square(T t) { return t * t; }
```

#### 优先使用简单和惯用的信息传递方式

**原因**：使用“不寻常且巧妙”的技术会引起意外，减慢其他程序员的理解速度，并鼓励错误。如果您确实觉得需要超出常用技术的优化，请进行测量以确保它确实是一种改进，并进行文档/注释，因为改进可能不具有可移植性。

普通参数传递：

![按复制成本、移动成本和参数流向选择传值、引用或返回值](/assets/feishu/cpp-python-code-style/fig-01.webp)

高级参数传递：

![需要保留副本或接管资源时的重载与移动语义选择](/assets/feishu/cpp-python-code-style/fig-02.webp)

#### 要返回多个“输出”值，优先使用结构体

原因：请注意，C++ 确实有多个返回值，通过约定使用类似元组的类型（`struct`、`array`、`tuple` 等），可能还具有调用站点上的结构化绑定（C++17）的额外便利性。如果可能，优先使用命名的 `struct`。否则，`tuple` 在变长模板中很有用。

示例：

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

- 输出参数应被返回值替换。输出参数是函数写入、调用非 `const` 成员函数或作为非 `const` 对象传递的参数。

- `pair` 或 `tuple` 返回类型应尽可能被 `struct` 替换。在变长模板中，`tuple` 常常是不可避免的。

#### 当“无参数”是一个有效选项时，优先使用 `T*` 而不是 `T&`

**原因**：指针（`T*`）可以是 `nullptr`，而引用（`T&`）则不能，没有有效的“空引用”。有时将 `nullptr` 作为“无对象”的替代表示很有用，但如果不是，引用在表示法上更简单，并且可能产生更好的代码。

示例：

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

虽然不是有效的 C++，但有可能构造一个本质上是 `nullptr` 的引用（例如 `T* p = nullptr; T& r = *p;`）。这种错误非常罕见。如果您倾向于使用指针表示法（`->` 和/或 `*` 而不是 `.`），`not_null<T*>` 提供与 `T&` 相同的保证。

#### 异步任务里的 lambda 应该捕获什么

**原因**：指向局部的指针和引用不应超出其作用域。通过引用捕获的 lambda 只是存储局部对象引用的另一种方式，如果不希望它们（或其副本）超出作用域，则不应这样做。

错误示例：

```cpp
int local = 42;

// Want a reference to local.
// Note that after program exits this scope,
// local no longer exists, therefore
// process() call will have undefined behavior!
thread_pool.queue_work([&] { process(local); });
```

良好示例：

```cpp
int local = 42;
// Want a copy of local.
// Since a copy of local is made, it will
// always be available for the call.
thread_pool.queue_work([local] { process(local); });
```

- （简单）当捕获列表包含对本地声明变量的引用时，发出警告。

- （复杂）当捕获列表包含对本地声明变量的引用，并且 lambda 被传递给非 `const` 的非局部上下文时，标记。

---

### C++ 技巧和最佳实践

#### 代码中直接表达思想

**原因**：编译器不会阅读评论(或设计文档),许多程序员(通常)也不会阅读。 代码中表达的内容定义了语义,原则上可以由编译器和其他工具进行检查。

示例：

```cpp
class Date {
public:
    Month month() const;  // 好
    int month();          // 不好
    // ...
};
```

第一个接口明确返回 `Month`，调用者能从类型判断用途。第二个只返回整数，读者要额外查一遍它的取值范围。两行用于比较设计方案，如果都保留在类里，对可修改的对象调用时会优先选择第二个重载。

示例（bad）：这个循环是 `std::find` 的一种受限形式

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

示例（good）：更清晰的意图表达方式应该是

```cpp
void f(vector<string>& v) {
    string val;
    cin >> val;
    // ...
    auto p = find(begin(v), end(v), val);  // 这样更好
    // ...
}
```

一个设计良好的库能够比直接使用语言特性更好地表达意图（要做什么，而不仅仅是如何做）。

示例：

```cpp
// 原接口：2.3 是米每秒还是千米每小时？
void changeSpeed(double s);

// 替换后的接口，沿用前面定义的量纲类型和字面量。
// 不同时保留旧重载，否则传入 double 仍然会成功。
void setVelocity(Velocity v);
setVelocity(23.0_m / 10.0_s);
```

我们可以接受一个普通的（无单位的） `double` 浮点数作为增量，但这很容易出错。如果我们既需要绝对速度又需要增量，我们就应该定义一个 `Delta` 类型。

总结：

- 始终使用 `const` （检查成员函数是否修改其对象；检查函数是否修改通过指针或引用传递的参数）

- 检查显式类型转换，尤其是窄化与有符号、无符号之间的转换

- 检测模仿标准库的代码（难度较高）

#### 使用 ISO 标准 C++ 编写

**原因**：通常而言，编译器实现会支持 ISO 标准的同时带有一定自定义的拓展，为了确保代码的一致性，需要限制代码可使用的标准范围（或是指定编译器，但这可能造成移植性问题）。

- 在某些情况下，扩展程序是必要的，例如访问系统资源。在这种情况下，应将必要的扩展程序的使用限制在特定区域，并使用非核心编码规范来控制它们的使用。如果可能，应构建封装扩展程序的接口，以便在不支持这些扩展程序的系统上禁用它们或将其编译移除。扩展通常缺乏严格定义的语义。即使是常见的、被多个编译器实现的扩展，也可能由于*缺乏*严格的标准定义而表现出略微不同的行为和极端情况。如果大量使用此类扩展，预期的可移植性将会受到影响。

- 在某些情况下，必须限制标准 C++ 语言或库功能的使用，例如，为了避免飞控软件标准要求的动态内存分配。在这种情况下，应根据具体环境，对这些编码指南进行扩展，以控制其使用（或禁用）。

> 本项目以 C++17 为最低语言版本。语言标准、编译器版本和标准库版本要分别记录，必要时在 CI 增加禁止非标准扩展的构建。

#### 表达意图

**原因**：除非明确说明代码的意图（例如，在名称或注释中），否则无法判断代码是否执行了它应该执行的操作。

示例：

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

有时，使用命名算法会更好。如 `for_each` ，因为它直接表达了意图：

```cpp
// C++17，包含 <algorithm> 和 <execution>
std::for_each(v.begin(), v.end(), [](int x) { /* 读 x */ });
std::for_each(std::execution::par, v.begin(), v.end(),
              [](int x) { /* 各次调用相互独立 */ });
```

第二个调用允许实现并行处理，并不承诺一定启动多个线程。先排除跨元素依赖和对共享变量的无同步写入，再对照 [`for_each` 的接口](https://eel.is/c++draft/alg.foreach) 选择执行策略。

程序员应该熟悉：

- [ISO C++ 标准库](https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#sl-the-standard-library)

- 当前项目使用的任何基础库

#### 理想情况下，程序应该是静态类型安全的

**原因**：理想情况下，程序应该完全静态（编译时）类型安全，但这是不可能的。

**问题**：

- unions 联合体：类型系统无法静态验证“当前存的是什么”。

- casts 类型转换：类型转换允许你绕过类型系统，当使用了错误的转换时，可能存在问题。

- array decay：数组退化，指数组类型退化为指针的情况，指针丢失了长度信息，可能导致数组索引越界。

- range errors ：C++ 不强制进行索引范围检查，比如 vector，可以通过 .at 函数进行运行时索引范围检查，但是无法做到静态检查。

- narrowing conversions：该转换丢失信息，可能存在精度丢失、溢出、截断等问题。

对于这些问题，C++ 提供了一些解决方案：

- unions：使用 `variant` （C++ 17 支持）。

- casts：减少使用，某些情况下可以用模板来实现对不同类型的支持。

- array decay：不要使用原始数组，尽量使用 STL 容器。

- range errors：使用 `span`（来自 GSL）。

- 窄化转换要写明是否允许丢失信息。Microsoft GSL 的 `narrow` 会做检查，`narrow_cast` 只把转换意图显式写出。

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

**原因**：避免出现“莫名其妙”的崩溃。避免因错误导致（可能无法识别的）错误结果。

示例：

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

示例：bad，不要重复检查同一个值。不要将结构化数据作为字符串传递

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

日期经过两次验证（通过 `Date` 构造函数），并以字符串（非结构化数据）的形式传递。

读取时已经生成有效的 `Date` 对象，就让 `user1` 接受 `const Date&`。先转成文本再解析会让同一组年、月、日重复经过校验。

**检查的成本也要说清楚。** 一个本来只读单个元素的常数时间接口，如果每次都扫描整个数组，调用代价就从 O(1) 变成 O(n)。适合在接收完整数据时做的检查，可以放在数据进入模块的边界，后续通过类型维护约束。

浮点数还有另一类边界。用平方根恢复一个直角三角形的边长时，理想条件是斜边不短于任一直角边。实际读数带有误差，出现负的被开方数时，应根据测量分辨率判断能否按零处理。先检查各输入是否为有限的非负数，再区分容差内的舍入与明显不可能的测量，不要把所有错误都静默截成零。

#### 不要泄露任何资源

**原因**：即使资源增长缓慢，随着时间的推移，这些资源也会耗尽。这一点对于长期运行的程序尤为重要，也是负责任的编程行为中不可或缺的一部分。

示例：bad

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

**原因**：处理常量比处理变量更容易。不可变的事物不会发生意外变化。有时，不可变性有助于实现更好的优化。通过 `const` 引用读取对象时，其他线程仍可能通过别名写入同一对象。并发读写还需要同步。

保持5个规范即可：

1. 默认情况下，对象是不可变的：

    ```cpp
    for (const int i : c) cout << i << '\n';    // 好： 只读，const

    for (int i : c) cout << i << '\n';          // 不好: 只读，但未加上 const
    ```

    例外：如果局部变量按值返回且移动比复制更便宜，则不应声明为 `const` 因为它可能会强制进行不必要的复制。

    ```cpp
    std::vector<int> f(int i) {
        std::vector<int> v{ i, i, i };  // 允许具名返回值优化，也保留移动的机会
        return v;
    }
    ```

    通过值传递的函数参数很少会被修改，但也很少被声明为 `const` 。为了避免混淆和大量的误报，不要对函数参数强制执行此规则。

2. 默认情况下，将成员函数设为 `const`

    除非成员函数会改变对象的可观察状态，否则应该将其标记为 `const` 。这样做可以更精确地表达设计意图，提高代码可读性，让编译器捕获更多错误，有时还能带来更多优化机会。

    示例：bad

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

3. 默认情况下，将指针和引用传递给 `const`

    为了避免被调用函数意外地改变值。当被调用函数不修改状态时，程序更容易理解。

    ```cpp
    void f(char* p);        // f 是否会修改 *p？（我们需要假设会）
    void g(const char* p);  // g 不修改 *p
    ```

4. 使用 `const` 定义构造后值不会改变的对象

    防止因对象值意外更改而导致的意外情况。

    示例：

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

    由于 `x` 不是 `const` ，我们必须假设它在循环中的某个地方被修改了。

5. 对于可以在编译时计算的值，请使用 `constexpr`

    声明 `constexpr` 变量会要求初始化表达式可以在编译期求值。`constexpr` 函数使用运行期输入时，也可以在运行期执行。

    示例：

    ```cpp
    double x = f(2);            // 可能在运行时执行
    const double y = f(2);      // 可能在运行时执行
    constexpr double z = f(2);  // 除非 f(2) 可以在编译时求值，否则会出错
    ```

#### 将混乱的结构封装起来，而不是散布在代码各处

原因：混乱的代码更容易隐藏 bug，而且编写起来也更困难。一个好的界面使用起来更方便、更安全。混乱的底层代码会滋生更多类似的代码。

示例 bad：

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

这种方法底层、冗长且容易出错。例如，我们“忘记”测试内存耗尽情况并为 `sz` 赋新值。相反，我们可以使用 `vector` ：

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

- 类型命名（class、struct）使用 **大驼峰**

示例：

```cpp
class RobotController;
struct RobotControllerData;
```

#### 变量命名

- 局部变量使用 **小写 + 下划线**

- 私有成员变量使用小写加下划线，**以下划线结尾**

- 普通静态常量沿用所在模块已有约定

- `constexpr` 变量使用 **全大写 + 下划线**

- 枚举项使用 **全大写 + 下划线**

示例：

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

- 函数参数使用 **小写下划线**

- `public` 方法使用 **小驼峰**

- `protected` 方法使用 **小驼峰**

- `private` 方法使用 **小驼峰**

- 全局函数使用 **大驼峰**

示例：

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

- 命名空间命名使用 **小写下划线**

- 模板参数命名使用 **大驼峰**

- 宏定义命名使用 **大写下划线**

示例：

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

原项目模板包含目录结构、基础 `CMakeLists.txt`、常用 CMake 函数和测试模板。压缩包未随原文导出，需要起步示例可以直接看 [最小 CMake 工程](/posts/cpp-toolchain/#cmake)。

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

C++ 那套规范的核心是「正确性优先」，Python 这边要额外加一条：**可读性优先于技巧**。
Python 的语法糖很多，但工程代码是写给下一个接手的人看的。

### 格式与命名

- 一律 **4 空格缩进**，不要 Tab；行宽上限 100 字符（PEP 8 的 79 对现代屏幕太窄，
  内部的 C++ 侧用到 120，这里取 100 作为折中）。
- `snake_case` 给函数、变量、模块；`CapWords` 给类；`UPPER_CASE` 给模块级常量。
- 前导下划线表示内部：`_helper()` 是模块内部函数。`__x` 那种双下划线会触发名字改写，
  工程代码里几乎不需要它，只会让调试和序列化变麻烦。
- 格式化交给 [Ruff](https://docs.astral.sh/ruff/)（或 Black），静态检查也用 Ruff。
  不要为「谁的空格更对」在 review 里争论，让工具决定。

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

- 只捕获**你确实知道怎么处理**的异常。裸 `except:` 连 `KeyboardInterrupt` 和
  `SystemExit` 一起吞掉，Ctrl-C 都停不下来。
- 抛异常要带现场：`raise ValueError(f"关节数不匹配: 期望 {n_dof}, 实际 {q.size}")`，
  而不是 `raise ValueError("bad input")`。
- 文件、串口、socket 一律用 `with`；需要自己管生命周期就用 `contextlib.contextmanager`。
- 不在 `finally` 里 `return` —— 它会静默吞掉正在传播的异常。

### 数值与并发

**明确容差的单位。** 例如验收条件是角度残差绝对值不超过 0.0001 rad。目标值等于零时，只有相对容差通常无法接受任何非零读数。把物理阈值直接写成 [`math.isclose`](https://docs.python.org/3/library/math.html#math.isclose) 的绝对容差。

```python
import math

def near_zero(error_rad: float) -> bool:
    return math.isclose(error_rad, 0.0, rel_tol=0.0, abs_tol=1e-4)

assert near_zero(8e-5)
assert not near_zero(2e-4)
```

**确认工作数组是否会改写原始观测。** 基本切片通常得到视图，高级索引读取会创建副本。`reshape` 能否共享存储取决于布局。下面的例子可以直接看出修改传播到了哪里。

```python
import numpy as np

q = np.array([1., 2., 3., 4.])
view = q[1:3]
copied = q[[1, 2]]
view[0] = 10
copied[1] = 20
print(q.tolist())  # [1.0, 10.0, 3.0, 4.0]
```

如果工作缓冲区需要独立生命周期，在它进入计算时显式调用 `.copy()`。更多例子见 [NumPy 视图与副本](https://numpy.org/doc/stable/user/basics.copies.html)。

**并发选择看实际负载。** 在启用 GIL 的 CPython 中，I/O 等待适合线程，纯 Python 计算可以比较多进程与原生扩展。部分 NumPy 操作会释放 GIL，部分 Python 构建可以禁用 GIL，详见 [线程与性能](https://docs.python.org/3/library/threading.html#gil-and-performance-considerations)。异步函数里遇到阻塞调用时，可评估 `run_in_executor`。

本项目把 Python 用在配置、可视化和离线分析。1 kHz 环路每轮只有 1 ms，选实现时要对照目标板上的唤醒延迟、内存分配与最慢周期，详见 [实时性测量](/posts/realtime-control-loop/)。

### 工程约定

- 本项目的常规包保留 `__init__.py`。通过显式导入整理对外接口，`__all__` 可以约定星号导入的名字，并不禁止访问其他属性。
- 在 `pyproject.toml` 声明依赖范围。交付应用时还要记录解析后的依赖版本、Python 解释器和目标平台，仅写版本下界不足以复现环境。
- 路径、IP、标定参数走配置文件或环境变量，不要硬编码。
- 日志用 `logging` 而不是 `print`。**库代码里不要调 `basicConfig`、不要加 handler** ——
  那是应用层的事；库一配，用的人就没法决定自己的日志去哪儿。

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

提交时附一条能复现的命令和一组预期输出。下次换平台，如果结果变了，就能先判断是构建环境、数据格式还是计算本身发生了变化。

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
