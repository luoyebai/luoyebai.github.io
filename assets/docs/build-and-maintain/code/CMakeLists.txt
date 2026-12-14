cmake_minimum_required(VERSION 3.20)
project(example LANGUAGES C)
set(CMAKE_C_STANDARD 17)
set(CMAKE_C_STANDARD_REQUIRED ON)
set(CMAKE_C_EXTENSIONS OFF)

add_library(sum src/sum.c)
target_include_directories(sum PUBLIC include)
add_executable(app src/main.c)
target_link_libraries(app PRIVATE sum)

# 完成回归测试一节后，重新运行 cmake -S . -B build-cmake 注册测试。
if(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/tests/test_sum.c")
    enable_testing()
    add_executable(test_sum tests/test_sum.c)
    target_link_libraries(test_sum PRIVATE sum)
    add_test(NAME arithmetic COMMAND test_sum)
endif()
