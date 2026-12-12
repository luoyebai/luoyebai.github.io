---
title: 指针、数组边界与对象生命周期
slug: pointers
tags: [C, 指针, 内存, 视觉组教程]
summary: 用一个三元素数组练习指针移动，看清尾后位置与越界的区别，再追踪对象何时失效、谁负责释放内存。
featured: false
draft: false
archived: false
order: 3
collection: windows-to-linux
origin: "https://github.com/luoyebai/doc_html/blob/HEAD/视觉组教程/从Windows到Linux/从指针来理解程序的执行/main.md"
---

# 指针：地址之外还有边界


--

数组里只有三个元素。指针向后走第三步时，还能比较位置吗？还能读取数据吗？试着先在纸上画四个刻度，再看结果。


--

练习沿用 [上一课](/docs/linux-c/) 的 C17 编译环境。每次解引用前都要确认三件事，指向哪个对象、当前位置是否有效、对象是否仍然存活。

--

![尾后指针有门牌，敲门可没人。](assets/docs/memes/cat-empty.webp "三花猫盯着空纸箱")

----
## 取地址与解引用


--

```c
#include <stdio.h>
int main(void) {
    int value = 42;
    int *p = &value;
    *p = 43;
    printf("%d\n", value);
    printf("%p\n", (void *)p);
    return 0;
}
```


--

把代码存为 `example.c`。第一行输出 `43`，因为 `*p` 和 `value` 访问同一个对象。第二行用 `%p` 打印转换成 `void *` 的地址，格式和数值都可能随环境改变。

----
## 内存布局是帮助理解的模型


--

<!--fig:memory-layout-->


--

进程通常有代码、静态存储、栈和动态分配区域；具体地址、增长方向与布局依赖平台。


--

C 语言规定对象的存储期和访问规则，不保证某个局部变量一定放在某个栈地址。


--

知道一个数字“看起来像地址”，不代表程序有权通过它访问对象。

----
## 数组不等于指针


--

```c
int a[3] = {10, 20, 30};
int *p = a;             /* 此处数组转换为首元素指针 */
size_t bytes = sizeof a; /* 3 * sizeof(int) */
```


--

数组拥有连续的元素存储；指针变量保存指针值。


--

在 `sizeof a` 和 `&a` 等语境中，数组不会转换为首元素指针。
`&a` 的类型是 `int (*)[3]`，读作“指向含三个 int 的数组的指针”。`a + 1` 跨过一个元素，`&a + 1` 跨过整个数组。


--

给上面的片段包含 `<stddef.h>` 以声明 `size_t`。若一个 `int` 占 4 字节，数组占 12 字节。`sizeof p` 只告诉你指针本身有多大。

----
## 指针运算必须留在同一个数组范围


--

<!--fig:pointer-array-->


--

```c
int a[3] = {10, 20, 30};
int *p = a;
int *end = a + 3;       /* 可以形成尾后指针 */
for (; p != end; ++p) {
    printf("%d\n", *p); /* 只解引用有效元素 */
}
```


--

尾后指针可用于比较与循环终止，**不能解引用**。`a + 4` 本身就越过允许的运算范围。
这个循环只读取 10、20、30，停在 `p == end` 的位置。

----
## 移动指针，哪一步不能再读？

拖动滑块，依次看 `a + 2`、`a + 3`、`a + 4`。这是位置示意图，不会构造或读取真实内存地址。

```js run
const root = demo.root;
root.innerHTML = '<label>偏移量 <input type="range" min="0" max="4" value="2"><output></output></label>' +
  '<div style="display:grid;grid-template-columns:repeat(5,1fr);gap:4px;margin:12px 0"></div>' +
  '<div role="status"></div>';
const values = [10, 20, 30];
const cells = root.querySelector('div');
const range = root.querySelector('input');
const status = root.querySelector('[role=status]');
['10', '20', '30', '尾后', '越界'].forEach((text, i) => {
  const cell = document.createElement('div');
  cell.textContent = text;
  cell.style.cssText = 'padding:10px 0;text-align:center;border-radius:7px;' +
    'border:1px ' + (i < values.length ? 'solid' : 'dashed') + ' var(--border-2)';
  cells.append(cell);
});
function draw() {
  const n = range.valueAsNumber;
  root.querySelector('output').textContent = 'a + ' + n;
  [...cells.children].forEach((cell, i) => {
    cell.style.background = i === n ? 'var(--accent-softer)' : 'transparent';
    cell.style.outline = i === n ? '2px solid var(--accent)' : '';
  });
  status.textContent = n < values.length
    ? '可读元素，*(a + ' + n + ') 的值是 ' + values[n] + '。'
    : n === values.length ? '尾后指针可比较，到这里应停止循环。'
    : '已超出允许范围。即使不解引用，也不能计算这个指针。';
}
range.oninput = draw;
draw();
```

--

图中只有三个实线框代表数组元素。虚线框用于说明边界，尾后没有第四个元素。

----
## 越界时，为什么有时看不出错误


--

越界读取属于未定义行为。即使这次输出恰好符合预期，C 语言也不保证下一次仍有相同结果。


--

- 有时崩溃，有时输出看似正常，有时优化后出现不同结果。

--

- 栈保护、操作系统页权限和地址消毒器是检测手段，不会让越界变成合法。

--

- 加上无限循环或关闭优化，也不能修复越界。


--

```bash
cc -std=c17 -Wall -Wextra -g -O1 \
  -fsanitize=address,undefined example.c -o example
./example
```


--

这些工具不能发现所有错误，仍需检查长度和生命周期。

--

![越界居然没崩？这次的运气可不写进标准。](assets/docs/memes/cat-smoke.webp "三花猫惊恐地看着冒烟的电脑")

----
## 指针有效性依赖对象生命周期


--

```c
/* 错误示意：不能返回局部对象的地址 */
int *bad(void) {
    int temporary = 7;
    return &temporary;
}
```


--

`temporary` 在函数返回时结束生命周期。只需要结果时，直接写 `int answer(void) { return 7; }`。返回值由调用者接收，无需保存已经失效的地址。


--

其他常见失效：`free` 后使用、释放两次、`realloc` 成功后继续使用旧地址。
把一个变量赋成 `NULL`，不会自动清除其他别名中的旧地址。

--

![对象下班了，指针还在打卡。](assets/docs/memes/cat-ghost.webp "三花猫追着幽灵跑")

----
## 动态分配：检查失败，明确归还


--

```c
#include <stdio.h>
#include <stdlib.h>
int main(void) {
    size_t n = 4;
    int *a = calloc(n, sizeof *a);
    if (a == NULL) {
        fputs("allocation failed\n", stderr);
        return 1;
    }
    a[0] = 42;
    printf("%d\n", a[0]);
    free(a);
    return 0;
}
```


--

这段代码固定申请 4 个元素。如果 `n` 来自外部，访问 `a[0]` 前还需确认 `n > 0`。改用 `malloc(n * sizeof *a)` 时，先检查 `n <= SIZE_MAX / sizeof *a`，`SIZE_MAX` 由 `<stdint.h>` 提供。

----
## 传数组时同时传长度


--

```c
#include <stddef.h>
void zero(int *values, size_t count) {
    for (size_t i = 0; i < count; ++i) {
        values[i] = 0;
    }
}
```


--

调用者必须保证前 `count` 个元素可写；`count == 0` 时函数不会解引用。
参数写成 `int values[]` 仍会调整为指针，不能在函数里用 `sizeof values` 推算数组长度。


--

在数组定义处调用 `zero(a, sizeof a / sizeof a[0])`，长度在数组还保留完整类型的位置算好，再传入函数。只读接口可用 `const int *`。

----
## 二级指针与函数指针


--

```c
void point_to(int **out, int *value) {
    *out = value; /* 调用者保证 out 非空；value 的生命周期由调用者管理 */
}

int twice(int x) { return 2 * x; }
int apply(int (*operation)(int), int x) {
    return operation(x); /* operation 必须指向有效函数 */
}
```


--

把以下代码接在这几个定义后面，在文件头加入 `#include <stddef.h>`。

```c
int main(void) {
    int value = 7;
    int *p = NULL;
    point_to(&p, &value);
    return p == &value && apply(twice, *p) == 14 ? 0 : 1;
}
```

--

`&p` 让 `point_to` 能改写调用者的指针。`twice` 交给 `apply` 后，函数会取出 `*p` 的值 7，把它作为参数传给 `twice`。

----
## 练习与参考


--

`int a[2] = {3, 5};` 下，哪些操作合法？


--

| 表达式 | 答案 |
|---|---|
| `a + 2` | 合法的尾后指针 |
| `*(a + 1)` | 合法，值为 5 |
| `*(a + 2)` | 越界解引用，未定义行为 |
| `sizeof a / sizeof a[0]` | 在这里得到元素数 2 |


--

相关条款可查 [C11 委员会草案 N1570](https://www.open-std.org/jtc1/sc22/wg14/www/docs/n1570.pdf)，6.2.4 生命周期、6.5.6 指针运算、6.7.6.3 参数调整。
