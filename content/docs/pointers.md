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

# 三个元素，往后走三步还有数吗？

--

沿用[上一课的 C17 环境](/docs/linux-c/)。假设有个数组 `int a[] = {10, 20, 30};`。

--

| 位置 | `a` | `a + 1` | `a + 2` | `a + 3` |
|---|---|---|---|---|
| 能读到什么 | 10 | 20 | 30 | 到了尾后，不能读 |

--

`a + 3` 可以用来判断**是不是已经走完了**。拿它去读第四个数，就越界了。

--

每次解引用前，先想想指向的是哪个对象，位置在不在边界内，对象还活不活着。

----
## 柜号是 3，为什么取出来的是 42？

--

波奇记下 **3 号柜**，打开柜门才看见 **42**。指针 `p` 记着位置，`*p` 才是那个位置上的值。

用 `&value` 取地址，交给 `p`。执行 `*p = 43` 后，柜里装的又是多少？

![换了数字，柜号没变](assets/docs/lessons/bocchi-locker.webp "波奇打开 3 号柜，里面有一块写着 42 的数字牌")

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

存成 `example.c`，编译运行。第一行是 **43**，第二行用 `%p` 打印实际地址。柜号 3 只是比喻。

----
## 函数返回了，指针还能用吗？

--

<!--fig:memory-layout-->

--

假设把 `value` 放进另一个函数，写成普通局部变量。函数一返回，`value` 的生命期就结束了。

--

- **调用期间**，函数可以用 `&value` 把这个数交给别的函数去改。
- **返回以后**，调用者就不能再通过原来的地址读它了。要带走这个整数，直接返回它的值。

--

图里是常见的内存布局。对象能用多久看 C 的存储期规则，具体放在哪里由平台和编译器决定。

----
## 数组有三个数，指针知道吗？

--

`a` 把 10、20、30 连着存好。给 `p` 赋值时，`a` 转换成首元素的地址。

```c
int a[3] = {10, 20, 30};
int *p = a;             /* 此处数组转换为首元素指针 */
size_t bytes = sizeof a; /* 3 * sizeof(int) */
```

--

假设 `int` 占 4 字节。`sizeof a` 算整个数组，得到 **12**。`sizeof p` 只算指针本身，推不出有几个数。

--

| 表达式 | 一步跨过什么 | 在本例中 |
|---|---|---|
| `a + 1` | 一个 `int` | 前进 4 字节，指向 20 |
| `&a + 1` | 整个数组 | 前进 12 字节，到达数组末尾之后 |

--

在 `sizeof a` 和 `&a` 里，数组都保留了自己的类型。`&a` 的类型是 `int (*)[3]`。`size_t` 由 `<stddef.h>` 声明。

----
## 能走到末尾之后，为什么不能再读一次？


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

- `a` 到 `a + 2` 都有元素，依次读出 10、20、30。
- `a + 3` 是尾后位置。用它判断循环该停了，不能读 `*end`。
- 再走一步连指针都不能算。`a + 4` 已经越界。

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
## 多走了一步，为什么有时没崩？

--

```c
int a[] = {10, 20, 30};
for (int i = 0; i <= 3; ++i)
    printf("%d\n", a[i]);
```

--

当 `i == 3` 时，程序试图读第四个元素。**越界读取属于未定义行为**，恰好打出一个数字也说明不了它有效。

--

在文件开头写上 `#include <stdio.h>`，把上面这段代码放进 `main` 函数，保存为 `example.c`。用支持以下选项的编译器试一试。

--

```bash
cc -std=c17 -Wall -Wextra -g -O1 \
  -fsanitize=address,undefined example.c -o example
./example
```

--

把条件改成 **`i < 3`** 再编译。现在只会访问下标 0、1、2。

----
## 想把 7 带出函数，返回什么？

--

```c
int *bad(void) {
    int temporary = 7;
    return &temporary;  // 错误示例
}
int answer(void) {
    int temporary = 7;
    return temporary;
}
```

--

`bad` 返回的是地址。函数一结束，局部变量就不在了，不能再通过这个地址去读 7。

--

`answer` 在局部变量消失前把值复制出来。调用者拿到的 **`int`** 可以继续用。

--

`free` 后，指向这块内存的指针都失效了，只给一个赋 `NULL` 没法保护其他指针。`realloc` 成功后也要换用新指针。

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
## 想让函数改掉 p，应该传什么？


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

- 想让函数改写 `p`，就把 **`p` 自己的地址** `&p` 传进去。执行 `*out = value` 后，`p` 指向那个整数，`*p` 就是 7。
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
