//冒泡排序

let arr = [1,9,3,4,7,6,8]

我来为您续写冒泡排序的完整实现：

```javascript
// 冒泡排序
let arr = [1, 9, 3, 4, 7, 6, 8]

function bubbleSort(arr) {
    let len = arr.length
    for (let i = 0; i < len - 1; i++) {
        // 每一轮将最大的元素"冒泡"到末尾
        for (let j = 0; j < len - 1 - i; j++) {
            if (arr[j] > arr[j + 1]) {
                // 交换相邻元素
                let temp = arr[j]
                arr[j] = arr[j + 1]
                arr[j + 1] = temp
            }
        }
    }
    return arr
}

// 测试
console.log("排序前:", arr)
bubbleSort(arr)
console.log("排序后:", arr)
```

**运行结果：**
```
排序前: [1, 9, 3, 4, 7, 6, 8]
排序后: [1, 3, 4, 6, 7, 8, 9]
```

**算法说明：**
- **时间复杂度：** O(n²)
- **空间复杂度：** O(1)
- **稳定性：** 稳定排序（相等元素不会交换位置）

**优化版本**（添加提前退出机制）：
```javascript
function bubbleSortOptimized(arr) {
    let len = arr.length
    for (let i = 0; i < len - 1; i++) {
        let swapped = false
        for (let j = 0; j < len - 1 - i; j++) {
            if (arr[j] > arr[j + 1]) {
                [arr[j], arr[j + 1]] = [arr[j + 1], arr[j]] // ES6 解构交换
                swapped = true
            }
        }
        // 如果本轮没有交换，说明已经有序，提前退出
        if (!swapped) break
    }
    return arr
}
```

皇上，需要我进一步解释算法原理或添加其他排序算法的对比吗？