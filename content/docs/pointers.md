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

试着画出一个只有三个元素的数组，再在末尾多标一个刻度。

**从首元素往后走三步，还能比较位置吗？还能读到数据吗？**


--

继续用 [上一课](/docs/linux-c/) 的 C17 环境做实验。每次解引用前，都先想一想下面三个问题。

- 指向哪个对象？
- 位置在边界内吗？
- 对象还活着吗？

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

把代码存为 `example.c`。运行后，为什么第一行输出的是 `43`？

`*p` 和 `value` 访问的是**同一个对象**。通过指针修改它，再读 `value` 就能看到新值。

第二行把地址转成 `void *` 后用 `%p` 打印。具体格式和数值会随环境变化。

----
## 内存布局是帮助理解的模型


--

<!--fig:memory-layout-->


--

图中画的是常见的进程布局，包含代码区、静态存储区、栈和动态分配区。


--

C 语言规定对象的**存储期和访问规则**。至于栈往哪边增长、局部变量放在哪里，要看具体平台和编译器。


--

所以，即使一个数看起来像地址，也要先确认指针有效、对象还活着。

----
## 数组不等于指针


--

```c
int a[3] = {10, 20, 30};
int *p = a;             /* 此处数组转换为首元素指针 */
size_t bytes = sizeof a; /* 3 * sizeof(int) */
```


--

数组连续存放元素，指针变量存放指针值。


--

**指针加一，跨过多远？**

- `a + 1` 跨过一个 `int`。
- `&a + 1` 跨过整个数组。`&a` 的类型是 `int (*)[3]`。


--

在 `sizeof a` 和 `&a` 里，数组都不会转成首元素指针。

假设每个 `int` 占 4 字节，`sizeof a` 就是 12，而 `sizeof p` 只给出指针本身的大小。

例子中的 `size_t` 由 `<stddef.h>` 声明。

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

循环依次读出 10、20、30。当 `p == end` 时，指针刚好走到 `a + 3`，循环随即停止。

这个尾后位置**能用来比较，不能解引用**。再往前一步，光是计算 `a + 4` 就已经越界了。

----
## 移动指针，哪一步不能再读？

拖动滑块，依次试试 `a + 2`、`a + 3` 和 `a + 4`。

这里只模拟位置，不访问真实内存。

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

**实线框才有元素。** 虚线只标边界，数组没有第四个元素。

----
## 越界时，为什么有时看不出错误


--

**越界读取属于未定义行为。** 这次碰巧读到了期望的值，下次还会如此吗？


--

同一段代码有时能跑，有时会崩溃，还有时要等开启优化才暴露问题。

--

栈保护、页权限和地址消毒器能帮你发现一部分错误。

--

即使关掉优化或加上无限循环，越界访问依然存在。


--

```bash
cc -std=c17 -Wall -Wextra -g -O1 \
  -fsanitize=address,undefined example.c -o example
./example
```


--

要找出原因，先核对**数组长度**和**对象生命周期**。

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

函数一返回，局部变量 `temporary` 的生命周期就结束了。它的地址不能再用来读取那个 7。

如果调用者只需要这个数，**直接返回数值**就好。

`int answer(void) { return 7; }`


--

- `free` 后别再使用或重复释放。
- `realloc` 成功后，改用它返回的新指针。
- 给一个指针赋 `NULL`，不会清掉其他别名里的旧地址。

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

这里固定申请 4 个元素。如果改成由外部传入 `n`，就得多做两项检查。

- 访问 `a[0]` 前，确认 **`n > 0`**。
- 使用 `malloc(n * sizeof *a)` 前，确认 **`n <= SIZE_MAX / sizeof *a`**，防止乘法溢出。

`SIZE_MAX` 由 `<stdint.h>` 提供。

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

调用者要保证前 `count` 个元素可写。传入 0 时，函数不会解引用。

即使形参写成 `int values[]`，它也会被调整为指针。函数内部用 `sizeof values` 算不出数组长度。


--

所以，**在数组定义处算好长度，再传给函数**。

`zero(a, sizeof a / sizeof a[0])`

如果只读数据，形参可用 `const int *`。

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

文件开头加入 `#include <stddef.h>`，再把下面的代码接在函数定义之后。

```c
int main(void) {
    int value = 7;
    int *p = NULL;
    point_to(&p, &value);
    return p == &value && apply(twice, *p) == 14 ? 0 : 1;
}
```

--

- **二级指针**用来改写 `p`。把 `&p` 传给 `point_to`。
- **函数指针**决定调用谁。`apply` 把 `*p` 的值 7 交给 `twice`，得到 14。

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

如果想核对这几道题的依据，可以翻看 [C11 委员会草案 N1570](https://www.open-std.org/jtc1/sc22/wg14/www/docs/n1570.pdf) 的相关章节。

- 6.2.4　对象的生命周期
- 6.5.6　指针运算
- 6.7.6.3　参数类型调整
