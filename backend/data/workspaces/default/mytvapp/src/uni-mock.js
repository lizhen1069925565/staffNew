// uni对象模拟，用于兼容Uniapp API
const uni = {
  // 网络请求
  request(options) {
    return new Promise((resolve, reject) => {
      // 处理GET请求params拼接到URL（修复GET带body的潜在问题）
      let url = options.url;
      if (options.method?.toUpperCase() === 'GET' && options.params) {
        const params = new URLSearchParams(options.params);
        url += (url.includes('?') ? '&' : '?') + params.toString();
      }

      fetch(url, {
        method: options.method || 'GET',
        headers: options.header || options.headers || {}, // 兼容header/headers两种写法
        // 仅非GET/HEAD请求才传body（符合HTTP规范）
        body: ['GET', 'HEAD'].includes(options.method?.toUpperCase()) 
          ? undefined 
          : options.data,
        signal: options.timeout 
          ? AbortSignal.timeout(options.timeout) 
          : undefined // 修复timeout无效的问题
      })
        .then(async (response) => { // 改为async，统一解析一次响应体
          // 核心修复：只解析一次响应体，缓存结果
          let data = null;
          try {
            data = await response.json(); // 仅一次读取流
          } catch (e) {
            // 兼容非JSON响应（如纯文本、空响应）
            data = await response.text();
          }

          // 构造Uniapp格式的响应对象
          const res = {
            statusCode: response.status,
            errMsg: response.ok ? 'request:ok' : 'request:fail',
            data: data // 使用缓存的解析结果
          };

          // 执行success回调
          if (options.success) {
            options.success(res);
          }
          resolve(res);
        })
        .catch(err => {
          const res = {
            statusCode: 0,
            errMsg: `request:fail ${err.message}`,
            data: null
          };

          // 执行fail回调
          if (options.fail) {
            options.fail(res);
          }
          reject(res);
        });
    });
  },

  // 显示加载提示
  showLoading(options) {
    console.log('showLoading:', options);
  },

  // 隐藏加载提示
  hideLoading() {
    console.log('hideLoading');
  },

  // 显示提示
  showToast(options) {
    console.log('showToast:', options);
  },

  // 页面跳转
  navigateTo(options) {
    console.log('navigateTo:', options);
  },

  // 返回上一页
  navigateBack(options) {
    console.log('navigateBack:', options);
  },

  // 进入全屏
  showFullScreen() {
    console.log('showFullScreen');
  },

  // 退出全屏
  exitFullScreen() {
    console.log('exitFullScreen');
  }
};

// 导出uni对象
export default uni;

// 挂载到window对象，供全局使用
if (typeof window !== 'undefined') {
  window.uni = uni;
}