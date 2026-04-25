<template>
  <div class="tv-container">
    <!-- 搜索区域 -->
    <div class="search-section">
      <div
        class="search-input-container"
        :class="{ focused: focusedIndex === -1 }"
      >
        <div class="search-icon">🔍</div>
        <input
          class="search-input"
          type="text"
          placeholder="搜索影视名称"
          v-model="searchQuery.wd"
          @input="onSearchInput"
          @confirm="onSearchConfirm"
          @focus="focusedIndex = -1"
          @blur="focusedIndex = 0"
        />
        <div v-if="searchQuery.wd" class="clear-btn" @click="onClearSearch">
          ✕
        </div>
      </div>
      <button class="search-btn" @click="onSearchConfirm">搜索</button>
    </div>

    <!-- 影视列表区域 -->
    <div class="movie-list">
      <!-- 加载状态 - 只在初始加载或搜索时显示 -->
      <div v-if="loading && movies.length === 0" class="loading-container">
        <div class="loading-spinner"></div>
        <div class="loading-text">加载中...</div>
      </div>

      <!-- 错误状态 -->
      <div v-else-if="error" class="error-container">
        <div class="error-text">{{ errorMessage }}</div>
        <button class="retry-btn" @click="getVideoList(searchQuery)">
          重试
        </button>
      </div>

      <!-- 空状态 -->
      <div v-else-if="movies.length === 0" class="empty-container">
        <div class="empty-text">暂无影视数据</div>
      </div>

      <!-- 影视列表 -->
      <div v-else class="content-list">
        <div
          v-for="(movie, index) in movies"
          :key="movie.vodId"
          class="list-item"
          :class="{ focused: focusedIndex === index }"
          @click="navigateToDetails(movie)"
        >
          <div class="item-image">
            <img :src="img" :alt="movie.vodName" />
          </div>
          <div class="item-info">
            <h3>{{ movie.vodName }}</h3>
            <p>{{ movie.vodTime }}</p>
          </div>
        </div>

        <!-- 加载更多状态 -->
        <div v-if="isLoadingMore" class="loading-more">
          <div class="loading-spinner"></div>
          <div class="loading-text">加载更多...</div>
        </div>

        <!-- 没有更多数据提示 -->
        <div v-if="!hasMore && movies.length > 0" class="no-more">
          <div class="no-more-text">没有更多数据了</div>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
export default {
  data() {
    return {
      img: "/static/zhen.png",
      focusedIndex: 0,
      movies: [], // 影视列表数据
      loading: false, // 初始加载状态
      isLoadingMore: false, // 加载更多状态
      error: false, // 错误状态
      errorMessage: "加载失败，请重试", // 错误信息
      hasMore: true, // 是否还有更多数据
      searchQuery: {
        wd: "",
        page: 1,
        size: 9,
      }, // 搜索查询字符串
    };
  },
  mounted() {
    // 监听键盘事件
    document.addEventListener("keydown", this.handleGlobalKeyDown);
    // 初始加载数据
    this.getVideoList(this.searchQuery);
  },
  beforeUnmount() {
    // 移除键盘事件监听
    document.removeEventListener("keydown", this.handleGlobalKeyDown);
  },
  methods: {
    /**
     * 处理搜索输入
     */
    onSearchInput(e) {
      const value = e.target.value;
      this.searchQuery.wd = value;
    },

    /**
     * 处理搜索确认
     */
    onSearchConfirm() {
      // 搜索时重置为第一页
      this.searchQuery.page = 1;
      this.movies = [];
      this.hasMore = true;
      // 执行搜索
      this.getVideoList(this.searchQuery);
    },

    /**
     * 清空搜索内容
     */
    onClearSearch() {
      this.searchQuery.wd = "";
      this.searchQuery.page = 1;
      this.movies = [];
      this.hasMore = true;
      // 重新获取全部列表
      this.getVideoList(this.searchQuery);
    },

    /**
     * 获取视频列表
     */
    getVideoList(query, isLoadMore = false) {
      // 设置加载状态
      if (isLoadMore) {
        this.isLoadingMore = true;
      } else {
        this.loading = true;
      }
      this.error = false;
      this.errorMessage = "";
      let data = {
        wd: query.wd,
        page: query.page,
        size: query.size,
      };
      // 调用API获取数据
      uni.request({
        url: `http://47.112.30.90/api/video/list`,
        method: "GET",
        params: data,
        timeout: 10000,
        success: (res) => {
          if (res.statusCode === 200) {
            const data = res.data;
            // 处理返回的数据
            const newData = data.list || [];

            // 如果是加载更多，则追加数据，否则替换数据
            if (isLoadMore) {
              this.movies = this.movies.concat(newData);
            } else {
              this.movies = newData;
            }

            // 判断是否还有更多数据
            this.hasMore = newData.length === this.searchQuery.size;
            this.loading = false;
            this.isLoadingMore = false;
            this.error = false;
          } else {
            console.error("视频列表请求失败：", res);
            this.loading = false;
            this.isLoadingMore = false;
            this.error = true;
            this.errorMessage = `请求失败，状态码: ${res.statusCode}`;
          }
        },
        fail: (err) => {
          console.error("视频列表请求失败：", err);
          let errorMsg = "网络错误，无法加载";
          if (err.errMsg && err.errMsg.includes("timeout")) {
            errorMsg = "请求超时，请重试";
          }
          this.loading = false;
          this.isLoadingMore = false;
          this.error = true;
          this.errorMessage = errorMsg;
        },
      });
    },

    /**
     * 跳转到详情页
     */
    navigateToDetails(movie) {
      this.$router.push({
        path: "/details",
        query: {
          id: movie.vodId,
          vodPlayFrom: movie.vodPlayFrom,
        },
      });
    },

    /**
     * 全局键盘事件处理
     */
    handleGlobalKeyDown(e) {
      switch (e.keyCode) {
        case 38: // 上箭头
          if (this.focusedIndex > 0) {
            this.focusedIndex--;
          } else if (this.focusedIndex === 0) {
            this.focusedIndex = this.movies.length - 1;
          }
          break;
        case 40: // 下箭头
          if (this.focusedIndex < this.movies.length - 1) {
            this.focusedIndex++;
          } else if (this.focusedIndex === this.movies.length - 1) {
            this.focusedIndex = 0;
          }
          break;
        case 13: // 回车键
          if (this.focusedIndex === -1) {
            // 搜索框聚焦时回车搜索
            this.onSearchConfirm();
          } else {
            // 列表项聚焦时进入详情页
            this.navigateToDetails(this.movies[this.focusedIndex]);
          }
          break;
        case 8: // 退格键
          if (this.focusedIndex === -1) {
            // 搜索框聚焦时处理退格
            this.searchQuery.wd = this.searchQuery.wd.slice(0, -1);
          }
          break;
        default:
          // 处理字母数字输入
          if (e.key.length === 1 && this.focusedIndex === -1) {
            this.searchQuery.wd += e.key;
          }
          break;
      }
    },
  },
};
</script>

<style scoped>
.tv-container {
  width: 100vw;
  height: 100vh;
  background-color: #000;
  color: #fff;
  padding: 20px;
  overflow: hidden;
}

/* 搜索区域样式 */
.search-section {
  display: flex;
  flex-direction: row;
  align-items: center;
  margin-bottom: 40rpx;
  gap: 20px;
}

.search-input-container {
  position: relative;
  flex: 1;
  display: flex;
  align-items: center;
  background-color: #222;
  border: 2px solid #333;
  border-radius: 5px;
  padding: 0 30px;
  height: 60px;
  transition: box-shadow 0.2s, border 0.2s;
}

.search-input-container.focused {
  border-color: #1989fa;
  box-shadow: 0 0 10px rgba(25, 137, 250, 0.5);
}

.search-icon {
  position: absolute;
  left: 10px;
  font-size: 24px;
  color: #999;
}

.search-input {
  flex: 1;
  width: 100%;
  height: 100%;
  font-size: 18px;
  background-color: transparent;
  color: #fff;
  border: none;
  padding-left: 40px;
  outline: none;
}

.clear-btn {
  font-size: 16px;
  color: #999;
  width: 30px;
  height: 30px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background-color: #444;
  cursor: pointer;
}

.search-btn {
  width: 150px;
  height: 60px;
  line-height: 60px;
  padding: 0;
  font-size: 18px;
  border-radius: 5px;
  background-color: #1989fa;
  color: #fff;
  border: none;
  cursor: pointer;
  transition: transform 0.2s, box-shadow 0.2s;
}

.search-btn:hover {
  background-color: #007aff;
  transform: scale(1.05);
  box-shadow: 0 4px 12px rgba(25, 137, 250, 0.4);
}

/* 影视列表区域样式 */
.movie-list {
  background-color: #111;
  border-radius: 10px;
  padding: 20px;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.1);
  min-height: 800px;
}

/* 加载状态样式 */
.loading-container,
.error-container,
.empty-container {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 400px;
}

.loading-spinner {
  width: 40px;
  height: 40px;
  border: 4px solid #f0f0f0;
  border-top-color: #1989fa;
  border-radius: 50%;
  margin-bottom: 30px;
  animation: spin 1s linear infinite;
}

/* 旋转动画 */
@keyframes spin {
  0% {
    transform: rotate(0deg);
  }
  100% {
    transform: rotate(360deg);
  }
}

.loading-text,
.error-text,
.empty-text {
  font-size: 18px;
  color: #999;
}

/* 错误状态样式 */
.error-text {
  color: #ff4d4f;
  margin-bottom: 20px;
}

.retry-btn {
  background-color: #1989fa;
  color: #fff;
  border: none;
  border-radius: 5px;
  padding: 10px 20px;
  font-size: 16px;
  cursor: pointer;
}

/* 影视列表 */
.content-list {
  width: 100%;
  height: calc(100vh - 180px);
  overflow-y: auto;
}

/* 加载更多样式 */
.loading-more {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  width: 100%;
  padding: 30px 0;
  margin-top: 20px;
  border-top: 1px solid #333;
}

/* 没有更多数据样式 */
.no-more {
  display: flex;
  justify-content: center;
  padding: 20px 0;
}

.no-more-text {
  font-size: 14px;
  color: #666;
}

.list-item {
  display: flex;
  align-items: center;
  padding: 15px;
  margin-bottom: 10px;
  background-color: #222;
  border: 2px solid transparent;
  border-radius: 5px;
  transition: all 0.3s ease;
  cursor: pointer;
}

.list-item.focused {
  border-color: #1989fa;
  box-shadow: 0 0 15px rgba(25, 137, 250, 0.5);
  transform: scale(1.02);
  background-color: #333;
}

.item-image {
  width: 120px;
  height: 120px;
  margin-right: 15px;
  overflow: hidden;
  border-radius: 3px;
}

.item-image img {
  width: 100%;
  height: 100%;
}

.item-info {
  flex: 1;
}

.item-info h3 {
  font-size: 20px;
  margin-bottom: 5px;
  color: #fff;
}

.item-info p {
  font-size: 14px;
  color: #ccc;
}
</style>