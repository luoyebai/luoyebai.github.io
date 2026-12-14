# 在工程根目录运行 make，然后运行 ./build/app。
CC = cc
CFLAGS = -std=c17 -Wall -Wextra -g

.PHONY: all clean
all: build/app

build/app: build/main.o build/sum.o
	$(CC) $^ -o $@

build/%.o: src/%.c include/sum.h | build
	$(CC) -Iinclude $(CFLAGS) -c $< -o $@

build:
	mkdir -p build

clean:
	$(RM) build/app build/main.o build/sum.o
